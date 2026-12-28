import type { Archive, Suggestion } from './archive.ts';
import { asData } from './ai.ts';
import { makeAnchor, reblock, similarity, type Block } from './blocks.ts';
import { hiddenCourse, hiddenNotes, hiddenTopics, type Gap } from './gaps.ts';
import { uuid } from './ids.ts';
import { compose, kindOf, KINDS, readExtra, type Draft, type Kind } from './kinds.ts';
import { plain } from './markdown.ts';
import { PROMPTS, type Lang3, type Level, type Words } from './prompts.ts';
import { fieldList, fieldText, findQuote, FORMAT, leaks, readNote, readProject, readQuestion, readReply, twinKey, type Bad, type Raw, type Why } from './reply.ts';
import { stepChange, type ProjectDraft, type StepDraft } from './labs.ts';
import { ME, type Actor, type Change, type Row } from './store.ts';
import type { Asked, Question, Vote } from './study.ts';
import { fold, groupBy } from './text.ts';

/**
 * Il ponte con l'AI: una richiesta diventa uno o più prompt da copiare; la risposta incollata diventa proposte; solo ciò che la persona approva
 * entra nel corso. Funziona senza rete e senza chiave. Note e categorie private non entrano mai in un prompt.
 */
export type RequestKind = 'gaps' | 'explain' | 'check' | 'grade' | 'project';
export interface Want { count: number; kinds: Kind[]; level: Level; lang: Lang3 }
export const WANT: Want = { count: 10, kinds: KINDS.filter((k) => k !== 'code'), level: 'mid', lang: 'it' };
interface Slice { code: string; id: string; from?: string; to?: string }
interface RoundTopic { code: string; id: string; ask: number; empty?: boolean; slices: Slice[]; focus?: string[]; avoid?: Kind; part?: [number, number] }
export interface Round { state: 'todo' | 'copied' | 'done'; topics: RoundTopic[]; questions: { code: string; id: string }[]; replies: { code: string; review: string }[]; invent?: boolean; hard?: boolean; arrived?: number }
export interface Payload {
  want: Want; gaps: string[]; rounds: Round[];
  /** Note rimaste fuori perché private. */
  hidden: number;
  bad: (Bad & { round: number })[]; cut?: number | null; fixing?: boolean; topic?: string; text?: string; last?: string;
  /** Note il cui identificativo previsto era stato eliminato per sempre: quello nuovo. */
  ids?: Record<string, string>;
}
export type RequestStatus = 'open' | 'done' | 'closed';
interface RequestRow { id: string; created_at: number; updated_at: number; deleted_at: number | null; course_id: string | null; kind: RequestKind; payload: string; status: RequestStatus }
export interface Request extends Omit<RequestRow, 'payload'> { payload: Payload; code: string }
const parse = (r: RequestRow): Request => ({ ...r, payload: JSON.parse(r.payload) as Payload, code: codeOf(r.id) });
const codeOf = (id: string) => id.replaceAll('-', '').slice(0, 6);

/** Il segno di chiusura è uguale in tutte le lingue. */
const data = (label: string, text: string) => asData(label, text, '/');

/** Quanto testo e quante domande stanno in un giro: entra comodo nelle AI gratuite, e la risposta non si interrompe. */
const TEXT = 14_000, ASK = 24, ITEMS = 25, REPLIES = 12;

// ---------- preparare
export interface Plan0 { course: string | null; kind: RequestKind; want: Want; gaps?: Gap[]; topic?: string; notes?: string[]; text?: string; reviews?: string[] }
async function live(a: Archive, ids: string[]): Promise<string[]> {
  const ok = new Set((await a.db.query<{ id: string }>(`SELECT id FROM notes WHERE deleted_at IS NULL AND pending = 0 AND id IN (SELECT value FROM json_each(?))`, [JSON.stringify(ids)])).map((r) => r.id));
  return ids.filter((id) => ok.has(id));
}
/** Il testo da mandare: quello scritto, o quello letto dagli allegati se la nota è quasi vuota. */
const wording = (body: string, extra: string[]): { text: string; own: boolean } => (plain(body).trim().length >= 120 || !extra.length ? { text: body, own: true } : { text: [body, ...extra].filter(Boolean).join('\n').slice(0, 8000), own: false });
interface Piece { id: string; from?: string; to?: string; size: number }
async function pieces(a: Archive, ids: string[]): Promise<Piece[]> {
  const out: Piece[] = [], texts = await a.texts(ids);
  for (const id of ids) {
    const n = (await a.note(id))!, w = wording(n.body, texts.get(id)?.extra ?? []), blocks = JSON.parse(n.blocks) as Block[];
    if (!w.text.trim() && !n.title) continue;
    if (!w.own || w.text.length <= TEXT) { out.push({ id, size: w.text.length }); continue; }
    let from = 0;
    for (let i = 0; i < blocks.length; i++) if (i === blocks.length - 1 || blocks[i + 1]!.end - blocks[from]!.start > TEXT) { out.push({ id, from: blocks[from]!.id, to: blocks[i]!.id, size: Math.min(TEXT, blocks[i]!.end - blocks[from]!.start) }); from = i + 1; }
  }
  return out;
}
/** Le risposte che si possono far correggere fuori: né la nota, né l'argomento, né il corso sono privati. */
async function openReviews(a: Archive, ids: string[]): Promise<{ ok: string[]; hidden: number }> {
  const rows = await a.db.query<{ id: string; note_id: string; topic: string; course: string }>(`SELECT r.id, q.note_id, t.id AS topic, t.course_id AS course FROM reviews r JOIN questions q ON q.id = r.question_id AND q.deleted_at IS NULL JOIN topics t ON t.id = q.topic_id WHERE r.deleted_at IS NULL AND r.answer IS NOT NULL AND r.id IN (SELECT value FROM json_each(?))`, [JSON.stringify(ids)]);
  const secret = await hiddenNotes(a, rows.map((r) => r.note_id)), ok: string[] = [];
  let hidden = 0;
  for (const [course, l] of groupBy(rows, (r) => r.course)) { const shut = await hiddenCourse(a, course), dark = await hiddenTopics(a, course); for (const r of l) if (shut || dark.has(r.topic) || secret.has(r.note_id)) hidden++; else ok.push(r.id); }
  return { ok, hidden };
}
/** Decide che cosa va in ogni giro. Non scrive nulla: la schermata lo rifà a ogni scelta. */
export async function planRequest(a: Archive, o: Plan0): Promise<Payload> {
  const out: Payload = { want: o.want, gaps: (o.gaps ?? []).map((g) => g.key), rounds: [], hidden: 0, bad: [], ...(o.topic ? { topic: o.topic } : {}), ...(o.text ? { text: o.text } : {}) };
  const round = (p: Partial<Round>): Round => ({ state: 'todo', topics: [], questions: [], replies: [], ...p });
  if (o.kind === 'grade') {
    const { ok, hidden } = await openReviews(a, o.reviews ?? []);
    out.hidden = hidden;
    const list = (o.reviews ?? []).filter((id) => ok.includes(id));
    for (let i = 0; i < list.length; i += REPLIES) out.rounds.push(round({ replies: list.slice(i, i + REPLIES).map((review, k) => ({ code: `R${i + k + 1}`, review })) }));
    return out;
  }
  const course = o.course!, dark = await hiddenTopics(a, course);
  if (await hiddenCourse(a, course)) { out.hidden = (await a.db.query<{ n: number }>(`SELECT count(DISTINCT x.note_id) AS n FROM topic_notes x JOIN topics t ON t.id = x.topic_id WHERE t.course_id = ? AND x.deleted_at IS NULL AND t.deleted_at IS NULL`, [course]))[0]!.n; return out; }
  const wanted = new Map<string, { notes: string[]; focus: Set<string>; avoid?: Kind; empty: boolean }>(), left = new Set<string>(), quiz: { id: string; hard: boolean }[] = [];
  const want = async (topic: string, ids: string[], p: { focus?: string[]; avoid?: Kind; empty?: boolean } = {}) => {
    const all = await live(a, ids), secret = await hiddenNotes(a, all), w = wanted.get(topic) ?? { notes: [], focus: new Set<string>(), empty: false };
    for (const id of all) if (secret.has(id) || dark.has(topic)) left.add(id); else if (!w.notes.includes(id)) w.notes.push(id);
    p.focus?.forEach((f) => w.focus.add(f)); w.avoid ??= p.avoid; w.empty = (!!p.empty || o.kind === 'project') && !all.length;
    if (!dark.has(topic) && (w.notes.length || w.empty)) wanted.set(topic, w);
  };
  if (o.kind === 'project' && !o.topic) {
    // Un progetto sul corso intero parte dai nomi degli argomenti: le note non servono e non escono.
    const all = (await a.study.topics(course)).filter((t) => !dark.has(t.id)).slice(0, 60);
    out.rounds.push(round({ topics: all.map((t, i) => ({ code: `A${i + 1}`, id: t.id, ask: 0, slices: [] })) }));
    return out;
  }
  if (o.kind !== 'gaps') await want(o.topic!, o.notes ?? (await a.study.topicNotes(o.topic!)).map((n) => n.id));
  for (const g of o.gaps ?? []) {
    if (g.kind === 'no_topics') out.rounds.push(round({ invent: true }));
    else if (g.kind === 'no_why' || g.kind === 'hard') quiz.push(...g.questions.map((id) => ({ id, hard: g.kind === 'hard' })));
    else if (g.topic_id) {
      const secret = await hiddenNotes(a, g.notes);
      await want(g.topic_id, g.notes, { empty: g.kind === 'no_notes', avoid: g.only, focus: Object.entries(g.parts).flatMap(([n, l]) => (secret.has(n) ? [] : l.map((p) => p.title))) });
      for (const n of (await a.study.topicNotes(g.topic_id)).map((n) => n.id)) if ((await hiddenNotes(a, [n])).size) left.add(n);
    }
  }
  const alone = o.kind !== 'gaps', code = new Map<string, string>();
  let na = 0, nn = 0;
  for (const [id, w] of wanted) {
    const chunks: Piece[][] = [];
    for (const p of await pieces(a, w.notes)) { const last = chunks.at(-1); if (last && last.reduce((n, x) => n + x.size, 0) + p.size <= TEXT) last.push(p); else chunks.push([p]); }
    if (!chunks.length) { if (!w.empty) continue; chunks.push([]); }
    const total = chunks.flat().reduce((n, x) => n + x.size, 0) || 1, count = o.kind === 'check' || o.kind === 'project' ? 0 : o.kind === 'explain' ? 3 : o.want.count, topic = `A${++na}`;
    let given = 0, seen = 0;
    chunks.forEach((c, i) => {
      seen += c.reduce((n, x) => n + x.size, 0);
      const ask = i === chunks.length - 1 ? count - given : Math.max(count ? 1 : 0, Math.min(count - given, Math.round((count * seen) / total) - given));
      given += ask;
      const t: RoundTopic = { code: topic, id, ask: Math.max(count ? 1 : 0, ask), slices: c.map((p) => { const k = p.id; if (!code.has(k)) code.set(k, `N${++nn}`); return { code: code.get(k)!, id: p.id, ...(p.from ? { from: p.from, to: p.to } : {}) }; }), ...(w.empty ? { empty: true } : {}), ...(w.focus.size ? { focus: [...w.focus].slice(0, 12) } : {}), ...(w.avoid ? { avoid: w.avoid } : {}), ...(chunks.length > 1 ? { part: [i + 1, chunks.length] } : {}) };
      // Spiegare un argomento va fatto in un giro solo: oltre la misura si mandano le note più importanti, le prime.
      if (alone && (o.kind === 'explain' || o.kind === 'project') && out.rounds.length) return;
      const size = (r: Round) => r.topics.reduce((n, x) => n + (weight.get(x) ?? 0), 0), mine = c.reduce((n, x) => n + x.size, 0) + (w.empty ? 2500 : 0), last = out.rounds.at(-1);
      weight.set(t, mine);
      if (last && !last.invent && size(last) + mine <= TEXT && last.topics.reduce((n, x) => n + x.ask, 0) + t.ask <= ASK) last.topics.push(t); else out.rounds.push(round({ topics: [t] }));
    });
  }
  // Le domande da spiegare: ognuna una volta, prima le difficili.
  const once = [...new Map([...quiz.filter((q) => q.hard), ...quiz.filter((q) => !q.hard)].reverse().map((q) => [q.id, q])).values()].reverse();
  let nd = 0;
  for (const hard of [true, false]) { const l = once.filter((q) => q.hard === hard), step = hard ? ITEMS / 2 | 0 : ITEMS; for (let i = 0; i < l.length; i += step) out.rounds.push(round({ hard, questions: l.slice(i, i + step).map((q) => ({ code: `D${++nd}`, id: q.id })) })); }
  out.hidden = left.size;
  return out;
}
const weight = new WeakMap<RoundTopic, number>();

// ---------- scrivere il prompt
const q1 = (s: string, n: number) => { const x = plain(s).replace(/\s+/g, ' ').trim(); return x.length > n ? `${x.slice(0, n - 1)}…` : x; };
const sample = (w: Words, r: Round, kind: RequestKind, want: Want, id: string, n: number): string => {
  const s = w.sample, note = r.topics.find((t) => t.slices.length)?.slices[0]!.code ?? `N${r.topics[0]?.code ?? 'A1'}`, topic = r.topics.find((t) => t.slices.length)?.code ?? r.topics[0]?.code ?? 'A1', base = { topic, note };
  const forms: Record<Kind, object> = { open: { ...base, kind: 'open', prompt: s.prompt, answer: s.answer, why: s.why, quote: s.quote }, short: { ...base, kind: 'short', prompt: s.prompt, answer: s.answer, accept: [], why: s.why, quote: s.quote }, cloze: { ...base, kind: 'cloze', text: s.word, why: s.why, quote: s.quote }, choice: { ...base, kind: 'choice', prompt: s.prompt, answer: s.answer, wrong: [s.w, s.w, s.w], why: s.why, quote: s.quote }, order: { ...base, kind: 'order', prompt: s.prompt, steps: [`${s.s} 1`, `${s.s} 2`, `${s.s} 3`], why: s.why, quote: s.quote }, code: { ...base, kind: 'code', lang: 'python', prompt: s.task, start: 'def f(n):\n    ', answer: 'def f(n):\n    return n * 2', tests: [{ run: 'f(2)', want: '4' }, { run: 'f(0)', want: '0' }], why: s.why, quote: s.quote } };
  const questions = want.kinds.map((k) => forms[k]), o: Record<string, unknown> = { format: FORMAT, request: codeOf(id), block: n + 1 };
  if (r.invent) o.topics = [{ name: s.topic }];
  if (kind === 'gaps' && r.topics.some((t) => t.empty)) o.notes = [{ topic: r.topics.find((t) => t.empty)!.code, title: s.title, text: s.text }];
  if (kind === 'explain') { o.feedback = { good: [s.good], wrong: [s.wrong], missing: [s.missing] }; o.questions = [forms.open]; }
  if (kind === 'check') o.remarks = [{ note, quote: s.quote, text: s.remark }];
  if (kind === 'project') o.projects = [{ title: s.project, goal: s.goal, steps: [{ text: `${s.step} 1`, done: s.done }, { text: `${s.step} 2`, done: s.done }] }];
  if (r.replies.length) o.grades = [{ answer: r.replies[0]!.code, score: 0.5, good: s.good, missing: s.missing }];
  if (r.questions.length) { o.explanations = [{ question: r.questions[0]!.code, why: s.why }]; if (r.hard) o.questions = [{ question: r.questions[0]!.code, kind: 'open', prompt: s.prompt, answer: s.answer, why: s.why }]; }
  if (kind === 'gaps' && r.topics.length) o.questions = questions;
  const row = (v: unknown): string => (Array.isArray(v) ? `[\n    ${v.map((x) => JSON.stringify(x)).join(',\n    ')}\n  ]` : JSON.stringify(v));
  return `{\n${Object.entries(o).map(([k, v]) => `  ${JSON.stringify(k)}: ${row(v)}`).join(',\n')}\n}`;
};
/** Il prompt di un giro, con il testo delle note com'è adesso. Ciò che nel frattempo è diventato privato resta fuori. */
export async function promptOf(a: Archive, r: Pick<Request, 'id' | 'kind' | 'course_id' | 'payload'>, n: number): Promise<string> {
  const { payload: p } = r, round = p.rounds[n]!, w = PROMPTS[p.want.lang] ?? PROMPTS.it, course = r.course_id ? await a.study.course(r.course_id) : undefined, out: string[] = [], tasks: string[] = [];
  const shut = r.course_id ? await hiddenCourse(a, r.course_id) : false, dark = r.course_id ? await hiddenTopics(a, r.course_id) : new Set<string>();
  if (shut || ((r.kind === 'explain' || r.kind === 'project') && p.topic && dark.has(p.topic))) throw new Error('PRIVATE_COURSE');
  out.push(w.role);
  if (course && r.kind !== 'grade') out.push([`${w.course}: ${course.name}`, course.goal ? `${w.goal}: ${course.goal}` : ''].filter(Boolean).join('\n'));
  const slices = round.topics.flatMap((t) => t.slices), secret = await hiddenNotes(a, p.rounds.flatMap((x) => x.topics.flatMap((t) => t.slices.map((s) => s.id)))), alive = new Set(await live(a, slices.map((s) => s.id))), texts = await a.texts([...new Set(slices.map((s) => s.id))]), told = new Set<string>();
  out.push(w.data);
  for (const t of round.topics) {
    const x = await a.study.topic(t.id);
    if (!x || x.deleted_at || dark.has(t.id)) continue;
    const l = [`${w.topic} ${t.code}: ${x.name}${t.empty ? ` (${w.empty})` : ''}${t.ask && r.kind === 'gaps' ? `. ${w.ask}: ${t.ask}` : ''}`];
    // I titoletti possono venire da una nota diventata privata: in quel caso si fa senza.
    if (t.focus?.length && !p.rounds.some((x) => x.topics.some((y) => y.id === t.id && y.slices.some((s) => secret.has(s.id))))) l.push(`${w.focus}: ${t.focus.map((f) => `«${f}»`).join(', ')}.`);
    if (t.avoid) l.push(`${w.avoid}: ${t.avoid}.`);
    if (r.kind === 'gaps') {
      const have = (await a.study.topicQuestions(t.id)), no = await hiddenNotes(a, have.map((q) => q.note_id)), ok = have.filter((q) => !no.has(q.note_id));
      if (ok.length) l.push(data(w.have, `${ok.slice(-40).map((q) => `- ${q1(q.prompt, 140)}`).join('\n')}${ok.length > 40 ? `\n- ${w.more} ${ok.length - 40}` : ''}`));
    }
    for (const s of t.slices) {
      const key = `${s.id}${s.from ?? ''}`, note = await a.note(s.id);
      if (!note || secret.has(s.id) || !alive.has(s.id) || told.has(key)) continue;
      told.add(key);
      const blocks = JSON.parse(note.blocks) as Block[], from = blocks.find((b) => b.id === s.from), to = blocks.find((b) => b.id === s.to), title = (await a.card(s.id))?.title ?? '';
      const text = s.from ? note.body.slice(from?.start ?? 0, to?.end ?? note.body.length) : wording(note.body, texts.get(s.id)?.extra ?? []).text;
      l.push(data(`${w.note} ${s.code}`, `${title && !text.trimStart().replace(/^#+\s*/, '').startsWith(title) ? `# ${title}\n` : ''}${text.slice(0, TEXT * 1.5)}`));
    }
    out.push(l.join('\n'));
  }
  if (round.questions.length) {
    const l = await a.study.read(`q.id IN (SELECT value FROM json_each(?))`, [JSON.stringify(round.questions.map((q) => q.id))]), no = await hiddenNotes(a, l.map((q) => q.note_id)), by = new Map(l.map((q) => [q.id, q]));
    out.push(...round.questions.flatMap(({ code, id }) => { const q = by.get(id); return q && !no.has(q.note_id) && !dark.has(q.topic_id!) ? [data(`${w.question} ${code}`, `${w.topic}: ${q.topic}\n${w.question}: ${q.prompt}\n${w.expected}: ${q.answer}`)] : []; }));
  }
  if (round.replies.length) {
    const rows = await a.db.query<{ id: string; note_id: string; prompt: string; answer: string; given: string }>(`SELECT r.id, q.note_id, q.prompt, q.answer, r.answer AS given FROM reviews r JOIN questions q ON q.id = r.question_id WHERE r.id IN (SELECT value FROM json_each(?))`, [JSON.stringify(round.replies.map((x) => x.review))]), ok = new Set((await openReviews(a, rows.map((x) => x.id))).ok), by = new Map(rows.map((x) => [x.id, x]));
    out.push(...round.replies.flatMap(({ code, review }) => { const x = by.get(review); return x && ok.has(x.id) ? [data(code, `${w.question}: ${x.prompt}\n${w.expected}: ${x.answer}\n${w.given}: ${x.given}`)] : []; }));
  }
  if (r.kind === 'explain' && p.text) out.push(data(w.mine, p.text));
  if (r.kind === 'project' && p.text) out.push(`${w.wish}: ${p.text}`);
  if (round.invent) tasks.push(w.invent);
  if (r.kind === 'explain') tasks.push(w.feedback, w.quote);
  if (r.kind === 'check') tasks.push(w.remarks);
  if (r.kind === 'grade') tasks.push(w.grade);
  if (r.kind === 'project') tasks.push(w.project);
  if (round.questions.length) tasks.push(round.hard ? w.hard : w.explain);
  if (r.kind === 'gaps' && round.topics.length) tasks.push(...(round.topics.some((t) => t.empty) ? [w.writeNote] : []), w.writeQuestions, w.level[p.want.level], `${w.kinds}:\n${p.want.kinds.map((k) => `  - ${w.kind[k]}`).join('\n')}`, ...w.quality, w.quote);
  else if (r.kind === 'explain' || round.hard) tasks.push(...w.quality);
  out.push(`${w.tasks}:\n${tasks.map((x, i) => `${i + 1}. ${x}`).join('\n')}`);
  out.push(`${w.out}:\n\`\`\`json\n${sample(w, round, r.kind, p.want, r.id, n)}\n\`\`\`\n${w.outRules.map((x) => `- ${x}`).join('\n')}`);
  return out.join('\n\n');
}
/** Vero se una nota, una domanda, una risposta o un argomento della richiesta intanto è diventato privato. */
async function touchesPrivate(a: Archive, r: Pick<Request, 'id' | 'payload' | 'course_id'>): Promise<boolean> {
  const { rounds, ids } = r.payload, quiz = rounds.flatMap((x) => x.questions.map((q) => q.id)), marks = rounds.flatMap((x) => x.replies.map((q) => q.review)), topics = rounds.flatMap((x) => x.topics.map((t) => t.id));
  const made = (await suggestionsOf(a, r.id)).filter((s) => s.kind === 'study_note').map((s) => ids?.[`an-${s.id}`] ?? `an-${s.id}`), asked = (await a.db.query<{ note_id: string; topic_id: string | null }>(`SELECT note_id, topic_id FROM questions WHERE id IN (SELECT value FROM json_each(?))`, [JSON.stringify(quiz)]));
  if ((await hiddenNotes(a, [...rounds.flatMap((x) => x.topics.flatMap((t) => t.slices.map((s) => s.id))), ...made, ...asked.map((q) => q.note_id)])).size) return true;
  if (marks.length && (await openReviews(a, marks)).hidden) return true;
  const dark = r.course_id ? await hiddenTopics(a, r.course_id) : new Set<string>();
  return [...topics, ...asked.map((q) => q.topic_id ?? '')].some((t) => dark.has(t));
}
/** Che cosa rimandare all'AI quando qualche elemento non va, o la risposta si è interrotta. */
export async function fixPrompt(a: Archive, r: Pick<Request, 'id' | 'payload' | 'kind' | 'course_id'>): Promise<string> {
  if (r.course_id && await hiddenCourse(a, r.course_id)) throw new Error('PRIVATE_COURSE');
  const { payload: p } = r, w = PROMPTS[p.want.lang] ?? PROMPTS.it, n = p.bad[0]?.round ?? p.cut ?? 0, bad = p.bad.filter((b) => b.round === n), quiet = await touchesPrivate(a, r), out: string[] = [];
  // Un elemento può citare una nota diventata privata: allora si dice solo quale rifare. Si corregge un giro per volta.
  if (bad.length) out.push(w.fix, `${w.fixList}:\n${bad.map((b) => `- ${b.section} ${b.n}: ${w.reasons[b.why]}${quiet ? '' : `\n${data(`${b.section} ${b.n}`, b.text)}`}`).join('\n')}`);
  if (p.cut === n) out.push(`${w.fixCut}: «${quiet ? '' : p.last ?? ''}»`);
  out.push(`${w.fixAgain}:\n\`\`\`json\n${sample(w, p.rounds[n]!, r.kind, p.want, r.id, n)}\n\`\`\`\n${w.outRules.map((x) => `- ${x}`).join('\n')}`);
  return out.join('\n\n');
}

// ---------- la richiesta, dal primo prompt all'arrivo
export async function request(a: Archive, id: string): Promise<Request | undefined> { const r = await a.store.get<RequestRow>('requests', id); return r && !r.deleted_at ? parse(r) : undefined; }
/** Le richieste ancora aperte, dalla più recente. */
export async function requests(a: Archive, o: { course?: string; status?: RequestStatus; kind?: RequestKind; topic?: string } = {}): Promise<Request[]> {
  const w = [`r.deleted_at IS NULL`, `(r.course_id IS NULL OR EXISTS (SELECT 1 FROM courses c WHERE c.id = r.course_id AND c.deleted_at IS NULL))`], v: string[] = [];
  for (const [k, x] of [['course_id', o.course], ['status', o.status], ['kind', o.kind]] as const) if (x) { w.push(`r.${k} = ?`); v.push(x); }
  if (o.topic) { w.push(`json_extract(r.payload, '$.topic') = ?`); v.push(o.topic); }
  return (await a.db.query<RequestRow>(`SELECT r.* FROM requests r WHERE ${w.join(' AND ')} ORDER BY r.created_at DESC LIMIT 60`, v)).map(parse);
}
export async function saveRequest(a: Archive, o: { id: string; kind: RequestKind; course: string | null; payload: Payload }): Promise<void> {
  await a.store.mutate([{ entity: 'requests', id: o.id, create: true, patch: { course_id: o.course, kind: o.kind, payload: JSON.stringify(o.payload), status: 'open' } }]);
}
/** Legge, cambia e riscrive la richiesta come un'operazione sola. */
function edit(a: Archive, id: string, fn: (p: Payload, r: Request) => Partial<Pick<Request, 'status'>> | void): Promise<void> {
  return a.serial(async () => {
    const r = await request(a, id);
    if (!r) return;
    const more = fn(r.payload, r) ?? {};
    await a.store.mutate([{ entity: 'requests', id, patch: { payload: JSON.stringify(r.payload), ...more } }]);
  });
}
export const markCopied = (a: Archive, id: string, n: number) => edit(a, id, (p) => { if (p.rounds[n]?.state === 'todo') p.rounds[n]!.state = 'copied'; });
export const markFixing = (a: Archive, id: string) => edit(a, id, (p) => { p.fixing = true; });
/** Chi non vuole correggere gli elementi sbagliati va avanti senza. */
export const dropBad = (a: Archive, id: string) => edit(a, id, (p) => { p.bad = []; p.cut = null; p.fixing = false; });
export async function closeRequest(a: Archive, id: string, on = true): Promise<void> { await a.store.mutate([{ entity: 'requests', id, patch: { status: on ? 'closed' : 'open' } }]); }

type Sug = Omit<Suggestion, 'kind'> & { kind: string };
const suggestionsOf = (a: Archive, id: string): Promise<Sug[]> => a.db.query<Sug>(`SELECT * FROM suggestions WHERE request_id = ? AND deleted_at IS NULL ORDER BY rid`, [id]);
export interface Arrived { status: 'ok' | 'none' | 'other' | 'prompt'; other?: string; added: number; again: number; bad: number; cut: boolean }

/** L'esempio che sta nel prompt, in tutte le lingue: se si incolla il prompt, o tutta la conversazione, non è materiale. */
const SAMPLES = new Set(Object.values(PROMPTS).flatMap((w) => Object.values(w.sample)));
const isSample = (o: Record<string, unknown>, ...keys: string[]): boolean => { const l = keys.flatMap((k) => { const v = o[k]; return Array.isArray(v) ? v : [v]; }).filter((x): x is string => typeof x === 'string' && !!x.trim()); return l.length > 0 && l.every((x) => SAMPLES.has(x.trim())); };
const TELLS: Record<Raw['section'], string[]> = { topics: ['name'], notes: ['title', 'text'], questions: ['prompt', 'text'], explanations: ['why'], remarks: ['text'], grades: ['good', 'missing'], projects: ['title', 'goal'] };

/**
 * Trasforma la risposta incollata in proposte. Nulla entra nel corso: ogni elemento resta in attesa finché la persona non lo approva.
 * Incollare due volte la stessa risposta non la raddoppia.
 */
export async function importReply(a: Archive, id: string, text: string, o: { round?: number; actor?: Actor } = {}): Promise<Arrived> {
  const r0 = await request(a, id), none: Arrived = { status: 'none', added: 0, again: 0, bad: 0, cut: false };
  if (!r0) return none;
  const reading = readReply(text);
  if (!reading.found) return none;
  if (reading.request && reading.request !== r0.code) { const other = (await requests(a)).find((r) => r.code === reading.request); return { ...none, status: 'other', ...(other ? { other: other.id } : {}) }; }
  const own = reading.items.filter((x) => !isSample(x.value, ...TELLS[x.section])), sampled = own.length < reading.items.length || (reading.feedback !== null && isSample(reading.feedback, 'good', 'wrong', 'missing'));
  if (sampled && reading.feedback && isSample(reading.feedback, 'good', 'wrong', 'missing')) reading.feedback = null;
  reading.items = own;
  return a.serial(async () => {
    const r = (await request(a, id))!, p = r.payload, actor: Actor = { ...(o.actor ?? { kind: 'ai', id: 'paste' }), source: `ai:${id}` };
    const said = reading.block !== null && p.rounds[reading.block - 1] ? reading.block - 1 : undefined, at = said ?? o.round ?? (p.fixing ? p.bad[0]?.round ?? p.cut ?? undefined : undefined) ?? Math.max(0, p.rounds.findIndex((x) => x.state === 'copied') >= 0 ? p.rounds.findIndex((x) => x.state === 'copied') : p.rounds.findIndex((x) => x.state !== 'done'));
    const old = await suggestionsOf(a, id), have = old.map((s) => ({ ...s, p: JSON.parse(s.payload) as Record<string, unknown> })), changes: Change[] = [], bad: (Bad & { round: number })[] = reading.bad.map((b) => ({ ...b, round: at })), topics = new Map(p.rounds.flatMap((x) => x.topics).map((t) => [t.code.toLowerCase(), t])), notes = new Map<string, { id: string; topic: string }>(), quiz = new Map(p.rounds.flatMap((x) => x.questions).map((q) => [q.code.toLowerCase(), q.id])), replies = new Map(p.rounds.flatMap((x) => x.replies).map((x) => [x.code.toLowerCase(), x.review]));
    for (const t of p.rounds.flatMap((x) => x.topics)) for (const s of t.slices) if (!notes.has(s.code.toLowerCase())) notes.set(s.code.toLowerCase(), { id: s.id, topic: t.id });
    const names = new Map<string, string>();
    for (const t of new Set([...topics.values()].map((x) => x.id))) { const x = await a.study.topic(t); if (x) names.set(fold(x.name).trim(), t); }
    const bodies = new Map<string, string>(), bodyOf = async (note: string) => { if (!bodies.has(note)) bodies.set(note, (await a.note(note))?.body ?? ''); return bodies.get(note)!; };
    // Note proposte, di adesso o di una risposta precedente: le domande degli argomenti vuoti si appoggiano a loro.
    const drafts = have.filter((s) => s.kind === 'study_note').map((s) => ({ id: `an-${s.id}`, topic: String(s.p.topic), body: String(s.p.body), title: String(s.p.title) }));
    const taken = new Set(have.filter((s) => s.kind === 'question').map((s) => twinKey((s.p.draft as Draft))));
    const course = r.course_id ? await a.study.read(`t.course_id = ?`, [r.course_id]) : [], mine = new Set(course.map((q) => twinKey({ kind: kindOf(q), prompt: q.prompt, answer: q.answer })));
    let added = 0, again = 0, last = '';
    const put = (kind: string, note: string | null, payload: object, status: 'pending' | 'rejected' = 'pending', sid = uuid()) => { changes.push({ entity: 'suggestions', id: sid, create: true, patch: { note_id: note ?? `req:${id}`, kind, dedupe: `${kind}|${sid}`, payload: JSON.stringify(payload), reason: null, confidence: 0.5, status, request_id: id } }); added++; return sid; };
    const topicFor = (o: Record<string, unknown>): string | undefined => { const c = fieldText(o, 'topic', 'argomento').toLowerCase(); return topics.get(c)?.id ?? names.get(fold(c).trim()); };
    const handle = async ({ section, value: v }: Raw): Promise<Why | null> => {
      if (section === 'topics') {
        const name = fieldText(v, 'name', 'nome', 'title', 'topic').replace(/\s+/g, ' ').slice(0, 80);
        if (!name) return 'EMPTY';
        if (have.some((s) => s.kind === 'topic' && fold(String(s.p.name)) === fold(name)) || (r.course_id && (await a.study.topics(r.course_id)).some((t) => fold(t.name) === fold(name)))) { again++; return null; }
        put('topic', null, { name }); have.push({ ...({} as (typeof have)[number]), kind: 'topic', p: { name } }); last = name; return null;
      }
      if (section === 'notes') {
        const n = readNote(v), topic = topicFor(v) ?? ([...topics.values()].filter((t) => t.empty).length === 1 ? [...topics.values()].find((t) => t.empty)!.id : undefined);
        if (typeof n === 'string') return n;
        if (!topic) return 'NO_TOPIC';
        if (drafts.some((d) => d.topic === topic && d.body === n.body)) { again++; return null; }
        n.title ||= (await a.study.topic(topic))!.name;
        const sid = put('study_note', null, { topic, ...n }); drafts.push({ id: `an-${sid}`, topic, body: n.body, title: n.title }); last = n.title; return null;
      }
      if (section === 'questions') {
        const q = readQuestion(v);
        if (typeof q === 'string') return q;
        const from = quiz.get(fieldText(v, 'question').toLowerCase()), src = from ? await a.store.get<Question>('questions', from) : undefined;
        let topic = src?.topic_id ?? topicFor(v), note = src?.note_id;
        if (!note) {
          const c = fieldText(v, 'note', 'nota').toLowerCase(), known = notes.get(c), about = topics.get(c.replace(/^n(?=a\d)/, ''))?.id;
          if (known) { note = known.id; topic ??= known.topic; }
          topic ??= about;
          if (!topic) return 'NO_TOPIC';
          if (!note) {
            const mineToo = [...drafts.filter((d) => d.topic === topic).map((d) => ({ id: d.id, body: d.body })), ...(await Promise.all([...new Set([...topics.values()].filter((t) => t.id === topic).flatMap((t) => t.slices.map((s) => s.id)))].map(async (n) => ({ id: n, body: await bodyOf(n) }))))];
            note = (q.quote && mineToo.find((n) => findQuote(n.body, q.quote))?.id) || (about || mineToo.length === 1 || drafts.some((d) => d.topic === topic) ? mineToo[0]?.id : undefined);
          }
          if (!note) return 'NO_NOTE';
        }
        const key = twinKey(q.draft);
        if (taken.has(key)) { again++; return null; }
        taken.add(key);
        put('question', note.startsWith('an-') ? null : note, { topic, note, draft: q.draft, quote: q.quote }, mine.has(key) ? 'rejected' : 'pending');
        last = q.draft.prompt || q.draft.extra?.text || ''; return null;
      }
      if (section === 'explanations') {
        const question = quiz.get(fieldText(v, 'question', 'domanda', 'code').toLowerCase()), why = fieldText(v, 'why', 'explanation', 'spiegazione', 'text').slice(0, 4000), q = question ? await a.store.get<Question>('questions', question) : undefined;
        if (!q || q.deleted_at) return 'NO_TARGET';
        if (!why) return 'EMPTY';
        // Si riempie solo ciò che è vuoto: una spiegazione già scritta non si tocca.
        if (readExtra(q.extra).note || have.some((s) => s.kind === 'explain' && s.p.question === q.id)) { again++; return null; }
        put('explain', q.note_id, { question: q.id, topic: q.topic_id, why }); have.push({ ...({} as Sug), kind: 'explain', p: { question: q.id } }); last = why; return null;
      }
      if (section === 'remarks') {
        const c = fieldText(v, 'note', 'nota').toLowerCase(), all = [...new Map([...notes.values()].map((n) => [n.id, n])).values()], n = notes.get(c) ?? (all.length === 1 && !/^n\d+$/.test(c) ? all[0] : undefined), body = fieldText(v, 'text', 'remark', 'testo', 'osservazione').slice(0, 2000), quote = fieldText(v, 'quote', 'citazione').slice(0, 1000);
        if (!n) return 'NO_TARGET';
        if (!body) return 'EMPTY';
        if (have.some((s) => s.kind === 'remark' && s.p.text === body)) { again++; return null; }
        put('remark', n.id, { topic: n.topic, note: n.id, quote, text: body }); last = body; return null;
      }
      if (section === 'projects') {
        const x = readProject(v);
        if (typeof x === 'string') return x;
        if (have.some((s) => s.kind === 'project' && fold(String(s.p.title)) === fold(x.title))) { again++; return null; }
        put('project', null, { topic: p.topic ?? topicFor(v), ...x }); have.push({ ...({} as Sug), kind: 'project', p: { title: x.title } }); last = x.title; return null;
      }
      const review = replies.get(fieldText(v, 'answer', 'code', 'risposta').toLowerCase()), row = review ? await a.store.get<{ question_id: string; note_id: string }>('reviews', review) : undefined, n = Number(String(v.score ?? '').replace(',', '.')), score = v.score === undefined || Number.isNaN(n) ? null : n >= 0.75 ? 1 : n > 0.25 ? 0.5 : 0;
      if (!row) return 'NO_TARGET';
      if (score === null || n < 0 || n > 1) return 'NO_SCORE';
      if (have.some((s) => s.kind === 'grade' && s.p.review === review)) { again++; return null; }
      put('grade', row.note_id, { review, question: row.question_id, score, good: fieldText(v, 'good').slice(0, 1500), missing: fieldText(v, 'missing').slice(0, 1500) }); last = fieldText(v, 'answer'); return null;
    };
    const order = ['topics', 'notes', 'questions', 'explanations', 'remarks', 'grades', 'projects'], items = [...reading.items].sort((x, y) => order.indexOf(x.section) - order.indexOf(y.section));
    for (const x of items) { const why = await handle(x); if (why) bad.push({ section: x.section, n: x.n, why, text: JSON.stringify(x.value).slice(0, 1200), round: at }); }
    const f = reading.feedback, good = f && { good: fieldList(f, 'good').slice(0, 12), wrong: fieldList(f, 'wrong').slice(0, 12), missing: fieldList(f, 'missing').slice(0, 12) };
    if (good && r.kind === 'explain' && !have.some((s) => s.kind === 'feedback') && good.good.length + good.wrong.length + good.missing.length) { put('feedback', null, { topic: p.topic, ...good }); added--; if (!added) again++; }
    // Solo l'esempio, o gli stessi elementi che si chiedeva di correggere: negli appunti c'è ancora il prompt.
    if (sampled && !added && !again && !good && bad.every((b) => p.bad.some((x) => x.text === b.text))) return { ...none, status: 'prompt' };
    if (!added && !again && !bad.length && !good) return none;
    // Una risposta prende il posto degli errori del suo giro; quelli degli altri giri restano da correggere.
    p.bad = [...p.bad.filter((b) => b.round !== at), ...bad].slice(0, 60);
    p.fixing = false; p.cut = reading.cut ? at : p.cut === at ? null : p.cut ?? null; if (last) p.last = q1(last, 120);
    const round = p.rounds[at];
    if (round) { round.state = 'done'; round.arrived = (round.arrived ?? 0) + added; }
    changes.push({ entity: 'requests', id, patch: { payload: JSON.stringify(p), status: 'open' } });
    // Prima le proposte, firmate dall'AI; poi il punto a cui si è arrivati, che è della persona.
    const mineLast = changes.pop()!;
    if (changes.length) await a.store.mutate(changes, actor);
    await a.store.mutate([mineLast], { ...ME, source: `ai:${id}` });
    return { status: 'ok', added, again, bad: bad.length, cut: reading.cut };
  });
}

// ---------- controllare
export interface Proposal {
  id: string; kind: 'topic' | 'study_note' | 'question' | 'explain' | 'remark' | 'grade' | 'feedback' | 'project'; status: 'pending' | 'accepted' | 'rejected';
  topic_id: string | null; topic: string;
  title?: string; body?: string; draft?: Draft; quote?: string; note_id?: string; note_title?: string; why?: string; text?: string;
  /** Progetto: l'obiettivo è in `body`. */
  steps?: StepDraft[];
  question?: Asked; score?: 0 | 0.5 | 1; before?: 0 | 0.5 | 1; answer?: string; good?: string; missing?: string; feedback?: { good: string[]; wrong: string[]; missing: string[] };
  /** Che cosa guardare prima di dire sì. `lost`: la citazione non è nella nota. `needs`: serve una nota proposta che è stata scartata. `gone`: argomento o nota eliminati nel frattempo. */
  warn: ('twin' | 'close' | 'lost' | 'leak' | 'needs' | 'gone')[];
}
/** Così com'è non può entrare: aspetta che torni ciò a cui si appoggia. */
export const stuck = (p: Pick<Proposal, 'warn'>): boolean => p.warn.includes('needs') || p.warn.includes('gone');
const SCORE = (rating: number): 0 | 0.5 | 1 => (rating === 1 ? 0 : rating === 2 ? 0.5 : 1);
export async function proposals(a: Archive, id: string): Promise<Proposal[]> {
  const r = await request(a, id);
  if (!r) return [];
  const list = (await suggestionsOf(a, id)).map((s) => ({ s, p: JSON.parse(s.payload) as Record<string, string> & { topic?: string; note?: string; draft?: Draft; quote?: string } })), names = new Map((r.course_id ? await a.db.query<{ id: string; name: string }>(`SELECT id, name FROM topics WHERE course_id = ?`, [r.course_id]) : []).map((t) => [t.id, t.name]));
  const missing = new Set((await a.db.query<{ id: string }>(`SELECT id FROM topics WHERE deleted_at IS NOT NULL AND id IN (SELECT value FROM json_each(?)) UNION SELECT id FROM notes WHERE deleted_at IS NOT NULL AND id IN (SELECT value FROM json_each(?))`, [JSON.stringify([...names.keys()]), JSON.stringify(list.filter((x) => x.s.kind === 'study_note' && x.s.status === 'accepted').map((x) => r.payload.ids?.[`an-${x.s.id}`] ?? `an-${x.s.id}`))])).map((x) => x.id));
  const drafts = new Map(list.filter((x) => x.s.kind === 'study_note').map((x) => [`an-${x.s.id}`, x])), real = [...new Set(list.flatMap((x) => (x.p.note && !String(x.p.note).startsWith('an-') ? [String(x.p.note)] : [])))], bodies = new Map((await a.db.query<{ id: string; body: string }>(`SELECT id, body FROM notes WHERE deleted_at IS NULL AND id IN (SELECT value FROM json_each(?))`, [JSON.stringify(real)])).map((n) => [n.id, n.body])), titles = new Map((await a.cards(real)).map((c) => [c.id, c.title]));
  const texts = await a.texts(real);
  // Le domande nate da questa stessa richiesta non sono doppioni di se stesse.
  const own = new Set(list.map((x) => `aq-${x.s.id}`)), course = (r.course_id ? await a.study.read(`t.course_id = ?`, [r.course_id]) : []).filter((q) => !own.has(q.id)), keys = new Set(course.map((q) => twinKey({ kind: kindOf(q), prompt: q.prompt, answer: q.answer }))), near = groupBy(course, (q) => q.topic_id);
  const asked = new Map((await a.study.read(`q.id IN (SELECT value FROM json_each(?))`, [JSON.stringify(list.flatMap((x) => ('question' in x.p ? [String(x.p.question)] : [])))])).map((q) => [q.id, q])), votes = new Map((await a.db.query<{ id: string; rating: number; answer: string }>(`SELECT id, rating, answer FROM reviews WHERE id IN (SELECT value FROM json_each(?))`, [JSON.stringify(list.flatMap((x) => ('review' in x.p ? [String(x.p.review)] : [])))])).map((v) => [v.id, v]));
  return list.flatMap(({ s, p }): Proposal[] => {
    const topic_id = p.topic ?? null, base = { id: s.id, status: s.status, topic_id, topic: names.get(topic_id ?? '') ?? '', warn: [] as Proposal['warn'] };
    if (s.kind === 'topic') return [{ ...base, kind: 'topic', title: String(p.name) }];
    if (s.status !== 'accepted' && ['study_note', 'question'].includes(s.kind) && (missing.has(topic_id ?? '') || (p.note && missing.has(r.payload.ids?.[p.note] ?? p.note)))) base.warn.push('gone');
    if (s.kind === 'project') return [{ ...base, kind: 'project', title: String(p.title), body: String(p.goal ?? ''), steps: (p as unknown as ProjectDraft).steps }];
    if (s.kind === 'study_note') return [{ ...base, kind: 'study_note', title: String(p.title), body: String(p.body) }];
    if (s.kind === 'feedback') return [{ ...base, kind: 'feedback', feedback: p as unknown as Proposal['feedback'] }];
    if (s.kind === 'remark') { const body = bodies.get(String(p.note)); return body === undefined ? [] : [{ ...base, kind: 'remark', text: String(p.text), quote: p.quote, note_id: String(p.note), note_title: titles.get(String(p.note)), warn: p.quote && !findQuote(body, p.quote) ? ['lost'] : [] }]; }
    if (s.kind === 'explain') { const q = asked.get(String(p.question)); return q ? [{ ...base, kind: 'explain', why: String(p.why), question: q, topic: base.topic || q.topic }] : []; }
    if (s.kind === 'grade') { const q = asked.get(String(p.question)), v = votes.get(String(p.review)); return q && v ? [{ ...base, kind: 'grade', question: q, topic_id: q.topic_id, topic: q.topic, score: p.score as unknown as 0, before: SCORE(v.rating), answer: v.answer, good: String(p.good), missing: String(p.missing) }] : []; }
    if (s.kind !== 'question' || !p.draft) return [];
    const d = p.draft, draft = drafts.get(String(p.note)), body = draft ? String(draft.p.body) : bodies.get(String(p.note));
    if (body === undefined) return [];
    const extra = draft ? [] : texts.get(String(p.note))?.extra ?? [];
    if (draft && draft.s.status === 'rejected') base.warn.push('needs');
    if (keys.has(twinKey(d))) base.warn.push('twin'); else { const say = d.prompt || d.extra?.text || ''; if ((near.get(topic_id) ?? []).slice(-200).some((q) => similarity(q.prompt, say) > 0.88)) base.warn.push('close'); }
    if (p.quote && !findQuote(body, p.quote) && !extra.some((x) => findQuote(x, p.quote!))) base.warn.push('lost');
    if (!p.quote && plain(body).trim()) base.warn.push('lost');
    if (leaks(d)) base.warn.push('leak');
    return [{ ...base, kind: 'question', draft: d, quote: p.quote, note_id: String(p.note), note_title: draft ? String(draft.p.title) : titles.get(String(p.note)) }];
  });
}
export async function setProposals(a: Archive, ids: string[], on: boolean): Promise<void> {
  // Ciò che è già entrato non si tocca da qui: per toglierlo c'è l'annullamento.
  const free = ids.length ? (await a.db.query<{ id: string }>(`SELECT id FROM suggestions WHERE status <> 'accepted' AND id IN (SELECT value FROM json_each(?))`, [JSON.stringify(ids)])).map((x) => x.id) : [];
  if (free.length) await a.store.mutate(free.map((id): Change => ({ entity: 'suggestions', id, patch: { status: on ? 'pending' : 'rejected' } })));
}
/** Corregge una proposta prima di approvarla: domanda, nota, spiegazione o nome dell'argomento. */
export async function editProposal(a: Archive, id: string, patch: { draft?: Draft; topic?: string; title?: string; body?: string; why?: string; name?: string; goal?: string; steps?: StepDraft[] }): Promise<void> {
  const s = await a.store.get<Sug>('suggestions', id);
  if (!s) return;
  if (patch.draft && !compose(patch.draft)) throw new Error('QUESTION_INCOMPLETE');
  await a.store.mutate([{ entity: 'suggestions', id, patch: { payload: JSON.stringify({ ...(JSON.parse(s.payload) as object), ...patch }), status: 'pending' } }]);
}

// ---------- approvare e tornare indietro
export interface Outcome { topics: { id: string; name: string; notes: number; questions: number; explained: number }[]; notes: number; questions: number; explained: number; remarks: number; grades: number; made: number; ids: string[]; projects: { id: string; name: string; steps: number }[] }
/** Scrive tutto ciò che è rimasto scelto, in un'operazione sola: o entra tutto, o niente. Le scritture sono della persona, che ha detto sì. */
export function applyRequest(a: Archive, id: string, only?: string[]): Promise<number> {
  return a.serial(async () => {
    const r = await request(a, id);
    if (!r) return 0;
    const all = await proposals(a, id), go = all.filter((p) => p.status === 'pending' && !stuck(p) && p.kind !== 'feedback' && (!only || only.includes(p.id))), by: Actor = { ...ME, source: `ai:${id}` }, changes: Change[] = [], jobs = [], ids = r.payload.ids ?? {}, now = a.now();
    const have = async <T = Row & { deleted_at: number | null }>(e: Change['entity'], x: string) => a.store.get<T>(e, x), done = (s: string) => changes.push({ entity: 'suggestions', id: s, patch: { status: 'accepted' } });
    const back = async (entity: 'topics' | 'questions' | 'notes', x: string, patch: Row, same = false): Promise<void> => { changes.push(await have(entity, x) ? { entity, id: x, patch: { ...(same ? { title: patch.title! } : patch), deleted_at: null } } : { entity, id: x, create: true, patch }); };
    const course = r.course_id ? await a.study.course(r.course_id) : undefined, places = new Set<string>(), body = new Map<string, { body: string; blocks: Block[] }>();
    let pos = course ? ((await a.db.query<{ p: number | null }>(`SELECT max(position) AS p FROM topics WHERE course_id = ?`, [course.id]))[0]?.p ?? -1) : -1, n = 0;
    const place = async (topic: string, note: string) => {
      const x = `tn-${topic}-${note}`;
      if (places.has(x)) return;
      places.add(x);
      const old = await have('topic_notes', x), at = (await a.db.query<{ p: number | null }>(`SELECT max(position) AS p FROM topic_notes WHERE topic_id = ?`, [topic]))[0]?.p ?? -1;
      if (!old) changes.push({ entity: 'topic_notes', id: x, create: true, patch: { topic_id: topic, note_id: note, position: at + places.size } }); else if (old.deleted_at) changes.push({ entity: 'topic_notes', id: x, patch: { deleted_at: null } });
    };
    for (const p of go.filter((x) => x.kind === 'topic')) { await back('topics', `at-${p.id}`, { course_id: r.course_id, name: p.title!, position: ++pos }); done(p.id); n++; }
    for (const p of go.filter((x) => x.kind === 'study_note')) {
      const want = `an-${p.id}`;
      if ((await a.db.query(`SELECT 1 FROM events WHERE entity = 'notes' AND entity_id = ? AND op = 'purge'`, [ids[want] ?? want])).length) ids[want] = `an-${uuid()}`;
      const note = ids[want] ?? want, blocks = reblock(p.body!), was = await a.note(note), old = was?.body === p.body ? was : undefined;
      body.set(want, old ? { body: old.body, blocks: JSON.parse(old.blocks) as Block[] } : { body: p.body!, blocks });
      await back('notes', note, { kind: 'text', title: p.title!, body: p.body!, blocks: JSON.stringify(blocks), source_url: null, source_key: null, source_app: 'ai', category_id: course?.category_id ?? null, private: 0, pinned: 0, pending: 0, verify: 1 }, !!old);
      if (!was) jobs.push(a.jobStmt(note, 'suggest'), a.jobStmt(note, 'embed'));
      await place(p.topic_id!, note); done(p.id); n++;
    }
    for (const p of go.filter((x) => x.kind === 'question')) {
      const note = ids[p.note_id!] ?? p.note_id!, src = body.get(p.note_id!) ?? body.get(note) ?? (await (async () => { const x = await a.note(note); return x && !x.deleted_at ? { body: x.body, blocks: JSON.parse(x.blocks) as Block[] } : undefined; })()), c = compose(p.draft!);
      // La nota a cui si appoggia può essere stata tolta nel frattempo: senza, la domanda aspetta.
      if (!src || !c || !p.topic_id) continue;
      body.set(note, src);
      const at = p.quote ? findQuote(src.body, p.quote) : null;
      await place(p.topic_id, note);
      await back('questions', `aq-${p.id}`, { note_id: note, topic_id: p.topic_id, ...c, origin: 'manual', anchor: at ? JSON.stringify(makeAnchor(src.body, src.blocks, at[0], at[1])) : null, suspended: 0, verify: 1 });
      done(p.id); n++;
    }
    for (const p of go.filter((x) => x.kind === 'explain')) {
      const q = p.question!, e = readExtra(q.extra);
      if (!e.note) { changes.push({ entity: 'questions', id: q.id, patch: { extra: JSON.stringify({ ...e, note: p.why! }), ...(q.verify ? {} : { verify: 2 }) } }); done(p.id); n++; }
    }
    for (const p of go.filter((x) => x.kind === 'project')) {
      const x = `al-${p.id}`, was = await have('labs', x), old = new Set(was ? (await a.db.query<{ id: string }>(`SELECT id FROM lab_steps WHERE lab_id = ?`, [x])).map((s) => s.id) : []);
      changes.push(was ? { entity: 'labs', id: x, patch: { title: p.title!, body: p.body!, deleted_at: null } } : { entity: 'labs', id: x, create: true, patch: { kind: 'project', title: p.title!, lang: null, body: p.body!, course_id: r.course_id, topic_id: p.topic_id, from_note: null, extra: null, verify: 1 } });
      // Riaccettato dopo una correzione: valgono titolo e passi di adesso, gli appunti già scritti restano.
      p.steps!.forEach((s, i) => { const k = `${x}-${i}`; changes.push(old.delete(k) ? { entity: 'lab_steps', id: k, patch: { text: s.text.trim(), detail: s.detail?.trim() || null, position: i, deleted_at: null } } : stepChange(x, s, i, k)); });
      for (const k of old) changes.push({ entity: 'lab_steps', id: k, patch: { deleted_at: now } });
      done(p.id); n++;
    }
    for (const p of go.filter((x) => x.kind === 'remark')) { done(p.id); n++; }
    for (const p of go.filter((x) => x.kind === 'grade')) {
      const s = JSON.parse((await a.store.get<Sug>('suggestions', p.id))!.payload) as { review: string }, v = (await have<{ id: string; created_at: number; question_id: string; note_id: string; rating: number; answer: string | null; ms: number | null; mode: string; deleted_at: number | null }>('reviews', s.review))!;
      // Il voto di prima non si riscrive: si annulla e ne nasce uno nuovo, con la stessa data.
      if (p.score !== p.before && !v.deleted_at) {
        const rating: Vote = p.score === 0 ? 1 : p.score === 0.5 ? 2 : 3, x = `ag-${p.id}`;
        changes.push({ entity: 'reviews', id: v.id, patch: { deleted_at: now } }, await have('reviews', x) ? { entity: 'reviews', id: x, patch: { deleted_at: null } } : { entity: 'reviews', id: x, create: true, at: v.created_at, patch: { question_id: v.question_id, note_id: v.note_id, rating, answer: v.answer, ms: v.ms, mode: v.mode } });
      }
      done(p.id); n++;
    }
    const over = r.payload.rounds.every((x) => x.state === 'done');
    changes.push({ entity: 'requests', id, patch: { payload: JSON.stringify({ ...r.payload, ...(Object.keys(ids).length ? { ids } : {}) }), status: over ? 'done' : 'open' } });
    await a.store.mutate(changes, by, jobs);
    await a.study.flush(); await a.flushIndex();
    return n;
  });
}
export async function outcome(a: Archive, id: string): Promise<Outcome> {
  const l = (await proposals(a, id)).filter((p) => p.status === 'accepted'), out: Outcome = { topics: [], notes: 0, questions: 0, explained: 0, remarks: 0, grades: 0, made: 0, ids: [], projects: [] };
  for (const p of l) {
    if (p.kind === 'topic') { out.made++; out.topics.push({ id: `at-${p.id}`, name: p.title!, notes: 0, questions: 0, explained: 0 }); continue; }
    if (p.kind === 'project') { out.projects.push({ id: `al-${p.id}`, name: p.title!, steps: p.steps!.length }); continue; }
    if (p.kind === 'remark') out.remarks++; else if (p.kind === 'grade') out.grades++;
    if (!['study_note', 'question', 'explain'].includes(p.kind) || !p.topic_id) continue;
    let t = out.topics.find((x) => x.id === p.topic_id);
    if (!t) out.topics.push((t = { id: p.topic_id, name: p.topic, notes: 0, questions: 0, explained: 0 }));
    if (p.kind === 'study_note') { t.notes++; out.notes++; } else if (p.kind === 'question') { t.questions++; out.questions++; out.ids.push(`aq-${p.id}`); } else { t.explained++; out.explained++; }
  }
  return out;
}
/** Qualcosa che la persona ha fatto su questa nota dopo l'arrivo: etichette, collegamenti, allegati, categoria, puntina, «Va bene». */
const worked = async (a: Archive, note: string, id: string): Promise<boolean> => (await a.db.query(`SELECT 1 FROM events WHERE (note_id = ? OR (entity = 'links' AND json_extract(patch, '$.to_id') = ?)) AND entity NOT IN ('questions','reviews','topic_notes','suggestions','derived') AND actor_kind = 'user' AND coalesce(source, '') NOT LIKE ? LIMIT 1`, [note, note, `ai:${id}%`])).length > 0;
/**
 * «Annulla tutto»: ciò che era entrato esce, e le proposte tornano in attesa. Una nota arrivata su cui la persona ha già lavorato resta:
 * il suo testo e le sue domande non si toccano.
 */
export function undoRequest(a: Archive, id: string): Promise<{ kept: number; ids: string[] }> {
  return a.serial(async () => {
    const r = await request(a, id);
    if (!r) return { kept: 0, ids: [] };
    const list = (await suggestionsOf(a, id)).filter((s) => s.status === 'accepted').map((s) => ({ s, p: JSON.parse(s.payload) as Record<string, string> })), changes: Change[] = [], now = a.now(), out = new Set<string>(), undone: string[] = [], back = (s: string) => { undone.push(s); changes.push({ entity: 'suggestions', id: s, patch: { status: 'pending' } }); };
    let kept = 0;
    const drop = async (entity: 'questions' | 'notes' | 'topics' | 'reviews' | 'labs', x: string) => { const row = await a.store.get<{ deleted_at: number | null }>(entity, x); if (row && !row.deleted_at) changes.push({ entity, id: x, patch: { deleted_at: now } }); };
    for (const { s, p } of list.filter((x) => x.s.kind === 'question')) {
      const q = await a.store.get<Question>('questions', `aq-${s.id}`);
      out.add(`aq-${s.id}`); await drop('questions', `aq-${s.id}`); back(s.id);
      // Se intanto la persona l'aveva corretta, la proposta torna in attesa con le sue parole.
      if (q) changes.push({ entity: 'suggestions', id: s.id, patch: { payload: JSON.stringify({ ...p, draft: { kind: kindOf(q), prompt: q.prompt, answer: q.answer, extra: readExtra(q.extra) } }) } });
    }
    // Una nota che la persona aveva tolto dall'argomento, e che era rientrata con le domande, ne esce di nuovo.
    for (const [topic, note] of new Map(list.filter((x) => x.s.kind === 'question' && !String(x.p.note).startsWith('an-')).map((x) => [`${x.p.topic}-${x.p.note}`, [x.p.topic!, x.p.note!] as const])).values()) {
      const x = `tn-${topic}-${note}`, last = (await a.db.query<{ source: string | null }>(`SELECT source FROM events WHERE entity = 'topic_notes' AND entity_id = ? ORDER BY hlc DESC LIMIT 1`, [x]))[0];
      const others = (await a.db.query<{ id: string }>(`SELECT id FROM questions WHERE note_id = ? AND topic_id = ? AND deleted_at IS NULL`, [note, topic])).some((q) => !out.has(q.id));
      if (last?.source === `ai:${id}` && !others) changes.push({ entity: 'topic_notes', id: x, patch: { deleted_at: now } });
    }
    const left = new Set<string>();
    for (const { s, p } of list.filter((x) => x.s.kind === 'study_note')) {
      const note = r.payload.ids?.[`an-${s.id}`] ?? `an-${s.id}`, n = await a.note(note);
      const mine = n && (n.body !== p.body || n.title !== p.title || (await a.db.query<{ id: string }>(`SELECT id FROM questions WHERE note_id = ? AND deleted_at IS NULL`, [note])).some((q) => !out.has(q.id)) || (await a.study.topicsOf(note)).some((t) => t.id !== p.topic) || await worked(a, note, id));
      if (mine && !n.deleted_at) { kept++; left.add(p.topic!); continue; }
      await drop('notes', note); out.add(note); back(s.id);
    }
    for (const { s, p } of list.filter((x) => x.s.kind === 'explain')) {
      const q = await a.store.get<Question>('questions', p.question!), e = readExtra(q?.extra);
      if (q && e.note === p.why) { const { note: _n, ...rest } = e; changes.push({ entity: 'questions', id: q.id, patch: { extra: Object.keys(rest).length ? JSON.stringify(rest) : null, ...(q.verify === 2 ? { verify: null } : {}) } }); }
      else if (q?.verify === 2) changes.push({ entity: 'questions', id: q.id, patch: { verify: null } });
      back(s.id);
    }
    for (const { s } of list.filter((x) => x.s.kind === 'remark')) back(s.id);
    for (const { s } of list.filter((x) => x.s.kind === 'project')) {
      const x = `al-${s.id}`, row = await a.store.get<{ deleted_at: number | null }>('labs', x);
      const mine = (await a.db.query(`SELECT 1 FROM events WHERE note_id = ? AND actor_kind = 'user' AND coalesce(source, '') NOT LIKE ? UNION ALL SELECT 1 FROM labs l JOIN lab_steps t ON t.id = json_extract(coalesce(l.extra, '{}'), '$.step') WHERE t.lab_id = ? AND l.deleted_at IS NULL LIMIT 1`, [`lab:${x}`, `ai:${id}%`, x])).length > 0;
      if (mine && row && !row.deleted_at) { kept++; continue; }
      await drop('labs', x); back(s.id);
    }
    for (const { s, p } of list.filter((x) => x.s.kind === 'grade')) {
      const mine = await a.store.get<{ deleted_at: number | null }>('reviews', `ag-${s.id}`);
      if (mine && !mine.deleted_at) changes.push({ entity: 'reviews', id: `ag-${s.id}`, patch: { deleted_at: now } }, { entity: 'reviews', id: p.review!, patch: { deleted_at: null } });
      back(s.id);
    }
    for (const { s } of list.filter((x) => x.s.kind === 'topic')) {
      const used = (await a.study.topicNotes(`at-${s.id}`)).some((n) => !out.has(n.id));
      if (used || left.has(`at-${s.id}`)) { kept++; continue; }
      await drop('topics', `at-${s.id}`); back(s.id);
    }
    changes.push({ entity: 'requests', id, patch: { status: 'open' } });
    await a.store.mutate(changes, { ...ME, source: `ai:${id}:undo` });
    await a.study.flush(); await a.flushIndex();
    return { kept, ids: undone };
  });
}

// ---------- ciò che resta visibile dopo
export interface Remark { id: string; text: string; quote: string; at: [number, number] | null }
/** Osservazioni approvate su una nota: si leggono accanto al testo, che non cambia. */
export async function remarksOf(a: Archive, note: string): Promise<Remark[]> {
  const n = await a.note(note);
  return (await a.db.query<Sug>(`SELECT * FROM suggestions WHERE note_id = ? AND kind = 'remark' AND status = 'accepted' AND deleted_at IS NULL ORDER BY rid`, [note])).map((s) => { const p = JSON.parse(s.payload) as { text?: string; value?: string; quote?: string }; return { id: s.id, text: p.text ?? p.value ?? '', quote: p.quote ?? '', at: n && p.quote ? findQuote(n.body, p.quote) : null }; });
}
export const dismissRemark = (a: Archive, id: string, on = true) => a.store.mutate([{ entity: 'suggestions', id, patch: { deleted_at: on ? a.now() : null } }]);
/** Correzioni approvate, per ripasso: voto di prima e voto nuovo portano alla stessa. */
export async function gradesOf(a: Archive, questions: string[]): Promise<{ question: string; answer: string | null; score: 0 | 0.5 | 1; good: string; missing: string; review: string; newer: string }[]> {
  const rows = await a.db.query<{ id: string; payload: string; answer: string | null }>(`SELECT s.id, s.payload, r.answer FROM suggestions s JOIN reviews r ON r.id = json_extract(s.payload, '$.review') WHERE s.kind = 'grade' AND s.status = 'accepted' AND s.deleted_at IS NULL AND r.question_id IN (SELECT value FROM json_each(?))`, [JSON.stringify(questions)]);
  return rows.map((x) => { const p = JSON.parse(x.payload) as { question: string; score: 0 | 0.5 | 1; good: string; missing: string; review: string }; return { ...p, answer: x.answer, newer: `ag-${x.id}` }; });
}
/** Risposte scritte a domande aperte che nessuna AI ha ancora corretto. Quelle private non si contano: non possono uscire. */
export async function openAnswers(a: Archive, reviews?: string[]): Promise<string[]> {
  const rows = await a.db.query<{ id: string; kind: Kind; prompt: string; answer: string; extra: string | null; note_id: string }>(`SELECT r.id, q.kind, q.prompt, q.answer, q.extra, q.note_id FROM reviews r JOIN questions q ON q.id = r.question_id AND q.deleted_at IS NULL WHERE r.deleted_at IS NULL AND r.answer IS NOT NULL ${reviews ? 'AND r.id IN (SELECT value FROM json_each(?))' : ''}
    AND NOT EXISTS (SELECT 1 FROM suggestions s WHERE s.kind = 'grade' AND s.deleted_at IS NULL AND s.status <> 'rejected' AND (json_extract(s.payload, '$.review') = r.id OR 'ag-' || s.id = r.id)) ORDER BY r.created_at DESC, r.id LIMIT 60`, reviews ? [JSON.stringify(reviews)] : []);
  const no = await hiddenNotes(a, rows.map((r) => r.note_id));
  return rows.filter((r) => kindOf(r) === 'open' && !no.has(r.note_id)).map((r) => r.id);
}
/** Le lacune che aspettano già una risposta. */
export async function waiting(a: Archive, course: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const r of await requests(a, { course, status: 'open' })) for (const k of r.payload.gaps) if (!out.has(k)) out.set(k, r.id);
  return out;
}
