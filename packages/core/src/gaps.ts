import type { Archive } from './archive.ts';
import { paragraphs } from './blocks.ts';
import { kindOf, readExtra, type Kind } from './kinds.ts';
import { inlineQuestions, maskCode, plain } from './markdown.ts';
import { hardQuestions } from './progress.ts';
import type { Asked } from './study.ts';
import { HIDDEN } from './sync.ts';
import { firstLine, fold, groupBy, terms } from './text.ts';

/**
 * Che cosa manca a un corso per poterlo studiare. Si calcola sul telefono, senza AI, a ogni apertura: una lacuna colmata sparisce da sola.
 * Ogni argomento compare al massimo una volta, con la mancanza più importante.
 */
export type GapKind = 'no_topics' | 'no_notes' | 'no_questions' | 'parts' | 'one_kind' | 'check' | 'no_why' | 'hard';
export interface NotePart { start: number; end: number; title: string }
export interface Gap {
  key: string; kind: GapKind;
  /** 1 blocca lo studio, 2 coperto a metà, 3 da rifinire. */
  level: 1 | 2 | 3;
  course_id: string; topic_id: string | null; title: string; n: number;
  /** Note di cui parla: quelle senza domande, o quelle con parti scoperte. */
  notes: string[]; parts: Record<string, NotePart[]>; questions: string[]; only?: Kind;
  /** Riguarda solo contenuti privati: nessun prompt può parlarne, si colma a mano. */
  locked: boolean;
}
export interface Gaps { open: Gap[]; ignored: Gap[] }
/** Un carattere cinese dice quanto due o tre lettere. */
const size = (s: string) => s.length + (s.match(/\p{Script=Han}/gu)?.length ?? 0) * 2;
const ENOUGH = 120, LONG = 1500, PIECE = 900;

/** Le parti di una nota: una per titolo; quelle lunghe si dividono ai paragrafi. Le righe `domanda :: risposta` non contano come testo da coprire. */
export function noteParts(body: string): NotePart[] {
  const masked = maskCode(body), heads = [...masked.matchAll(/^#{1,6}[ \t]+\S.*$/gm)].map((m) => m.index), cuts = [...new Set([0, ...heads, body.length])], asked = inlineQuestions(body), out: NotePart[] = [];
  const name = (start: number, end: number) => { const l = plain(body.slice(start, end)).split('\n').find((x) => x.trim())?.trim() ?? ''; return l.length > 60 ? `${l.slice(0, 59).trimEnd()}…` : l; };
  const add = (start: number, end: number) => {
    let n = size(plain(body.slice(start, end)).replace(/\s+/g, ' ').trim());
    for (const q of asked) if (q.start >= start && q.end <= end) n -= size(body.slice(q.start, q.end));
    if (n >= ENOUGH) out.push({ start, end, title: name(start, end) });
  };
  for (let i = 0; i < cuts.length - 1; i++) {
    const a = cuts[i]!, b = cuts[i + 1]!;
    if (b - a <= LONG) { add(a, b); continue; }
    let from = a;
    for (const p of paragraphs(body.slice(a, b))) if (a + p.end - from >= PIECE && b - (a + p.end) >= PIECE / 2) { add(from, a + p.end); from = a + p.end; }
    add(from, b);
  }
  return out;
}
/** Le parti di cui nessuna domanda parla. Una domanda senza passaggio vale per la parte con cui ha più parole in comune. */
export function uncovered(body: string, asked: Pick<Asked, 'passage' | 'prompt' | 'answer'>[]): NotePart[] {
  const parts = noteParts(body);
  if (parts.length < 2) return [];
  const hit = new Set<NotePart>(), words = parts.map((p) => new Set(terms(body.slice(p.start, p.end))));
  for (const q of asked) {
    const at = q.passage && q.passage.state !== 'lost' ? q.passage : null;
    if (at) { for (const p of parts) if (at.start < p.end && at.end > p.start) hit.add(p); continue; }
    const mine = new Set(terms(`${q.prompt} ${q.answer}`)), score = words.map((w) => [...mine].filter((t) => w.has(t)).length), best = Math.max(...score);
    if (best > 0) hit.add(parts[score.indexOf(best)]!);
  }
  return parts.filter((p) => !hit.has(p));
}

export const ignoredGaps = (a: Archive): Promise<string[]> => a.setting<string[]>('gaps_off', []);
export async function ignoreGap(a: Archive, key: string, on = true): Promise<void> {
  const l = (await ignoredGaps(a)).filter((k) => k !== key);
  await a.setSetting('gaps_off', on ? [...l, key] : l); a.store.notify();
}
/** Le note di questi argomenti che non possono uscire dal telefono. */
export async function hiddenNotes(a: Archive, ids: string[]): Promise<Set<string>> {
  return new Set((await a.db.query<{ id: string }>(`SELECT n.id FROM notes n WHERE n.id IN (SELECT value FROM json_each(?)) AND ${HIDDEN}`, [JSON.stringify(ids)])).map((r) => r.id));
}
/** Un corso nato da una categoria privata porta spesso nei nomi degli argomenti i titoli delle sue note: resta tutto qui. */
export async function hiddenCourse(a: Archive, id: string): Promise<boolean> {
  return (await a.db.query(`SELECT 1 FROM courses k JOIN categories c ON c.id = k.category_id WHERE k.id = ? AND c.private = 1`, [id])).length > 0;
}
/** Argomenti il cui nome direbbe qualcosa di una nota privata: contengono solo note private, o ne portano il titolo o un titoletto. */
export async function hiddenTopics(a: Archive, courseId: string): Promise<Set<string>> {
  const rows = await a.db.query<{ topic: string; name: string; title: string | null; body: string; given: string | null; open: number }>(`SELECT t.id AS topic, t.name, n.title, n.body,
      (SELECT json_group_array(d.value) FROM derived d WHERE d.note_id = n.id AND d.kind IN ('title','page_title')) AS given,
      EXISTS (SELECT 1 FROM topic_notes y JOIN notes v ON v.id = y.note_id LEFT JOIN categories k ON k.id = v.category_id
        WHERE y.topic_id = t.id AND y.deleted_at IS NULL AND v.deleted_at IS NULL AND v.private = 0 AND coalesce(k.private, 0) = 0) AS open
    FROM topics t JOIN topic_notes x ON x.topic_id = t.id JOIN notes n ON n.id = x.note_id WHERE t.course_id = ? AND ${HIDDEN}`, [courseId]);
  const key = (x: string) => fold(plain(x)).replace(/[^\p{L}\p{N}]+/gu, ' ').trim(), out = new Set<string>();
  for (const r of rows) {
    if (out.has(r.topic)) continue;
    const name = key(r.name), heads = maskCode(r.body).split('\n').filter((l) => /^\s*#{1,6}\s/.test(l));
    // Il nome di un argomento nato da una nota è il suo titolo tagliato a 80 caratteri.
    const said = [r.title ?? '', firstLine(r.body), ...(JSON.parse(r.given ?? '[]') as (string | null)[]).map((x) => x ?? ''), ...heads].flatMap((x) => [key(x), key(x.slice(0, 80)), key(plain(x).slice(0, 80))]);
    if (!r.open || (name && said.includes(name))) out.add(r.topic);
  }
  return out;
}

export async function gaps(a: Archive, courseId: string): Promise<Gaps> {
  const s = a.study, course = await s.course(courseId);
  if (!course || course.deleted_at) return { open: [], ignored: [] };
  const topics = await s.topics(courseId), all = await s.read(`t.course_id = ? AND t.deleted_at IS NULL AND tn.id IS NOT NULL AND n.deleted_at IS NULL`, [courseId]), by = groupBy(all, (q) => q.topic_id);
  const places = await a.db.query<{ topic: string; id: string; body: string }>(`SELECT x.topic_id AS topic, n.id, n.body FROM topic_notes x JOIN topics t ON t.id = x.topic_id JOIN notes n ON n.id = x.note_id
    WHERE t.course_id = ? AND t.deleted_at IS NULL AND x.deleted_at IS NULL AND n.deleted_at IS NULL AND n.pending = 0 ORDER BY x.position, x.created_at, x.id`, [courseId]);
  const ids = [...new Set(places.map((p) => p.id))], shut = await hiddenCourse(a, courseId), secret = shut ? new Set(ids) : await hiddenNotes(a, ids), dark = shut ? new Set(topics.map((x) => x.id)) : await hiddenTopics(a, courseId), texts = await a.texts(ids), mine = groupBy(places, (p) => p.topic), own = groupBy(all, (q) => q.note_id), list: Gap[] = [];
  const add = (kind: GapKind, level: 1 | 2 | 3, g: Partial<Gap> & Pick<Gap, 'title' | 'n'>) => list.push({ key: `${kind}:${g.topic_id ?? courseId}`, kind, level, course_id: courseId, topic_id: null, notes: [], parts: {}, questions: [], locked: shut, ...g });
  if (!topics.length) add('no_topics', 1, { title: course.name, n: 0 });
  for (const x of topics) {
    const notes = mine.get(x.id) ?? [], qs = by.get(x.id) ?? [], at = { topic_id: x.id, title: x.name }, allowed = (l: string[]) => l.filter((id) => !secret.has(id)), closed = (l: string[]) => dark.has(x.id) || (l.length > 0 && !allowed(l).length);
    if (!notes.length) { add('no_notes', 1, { ...at, n: 0, locked: shut || dark.has(x.id) }); continue; }
    if (!qs.length) { const l = notes.map((n) => n.id); add('no_questions', 1, { ...at, n: notes.length, notes: l, locked: closed(l) }); continue; }
    const bare: string[] = [], parts: Record<string, NotePart[]> = {};
    for (const n of notes) {
      const asked = own.get(n.id) ?? [];
      if (!asked.length) { const t = texts.get(n.id); if (size(plain([n.body, ...(t?.extra ?? [])].join('\n')).trim()) >= ENOUGH) bare.push(n.id); continue; }
      const left = uncovered(n.body, asked);
      if (left.length) parts[n.id] = left;
    }
    const holes = Object.values(parts).reduce((k, l) => k + l.length, 0), l = [...bare, ...Object.keys(parts)];
    if (l.length) { add('parts', 2, { ...at, n: holes, notes: l, parts, locked: closed(l) }); continue; }
    const kinds = new Set(qs.map(kindOf));
    if (qs.length >= 4 && kinds.size === 1) { const all_ = notes.map((n) => n.id); add('one_kind', 2, { ...at, n: qs.length, notes: all_, only: [...kinds][0], locked: closed(all_) }); }
  }
  const send = (l: Asked[]) => l.filter((q) => !secret.has(q.note_id) && !dark.has(q.topic_id!)).map((q) => q.id), awake = all.filter((q) => !q.suspended);
  const stale = awake.filter((q) => q.stale);
  if (stale.length) add('check', 3, { title: course.name, n: stale.length, questions: stale.map((q) => q.id) });
  const hard = (await hardQuestions(a, courseId)).map((h) => h.q);
  if (hard.length) { const ok = send(hard); add('hard', 3, { title: course.name, n: hard.length, questions: ok, locked: !ok.length }); }
  // Alle prime domande la spiegazione non serve ancora: si propone solo quando sono abbastanza da studiare davvero.
  const mute = awake.filter((q) => !readExtra(q.extra).note);
  if (mute.length >= 3) { const ok = send(mute); add('no_why', 3, { title: course.name, n: mute.length, questions: ok, locked: !ok.length }); }
  list.sort((p, q) => p.level - q.level);
  const off = new Set(await ignoredGaps(a));
  return { open: list.filter((g) => !off.has(g.key)), ignored: list.filter((g) => off.has(g.key)) };
}
/** Corsi con argomenti che non si possono ancora studiare, da quello con l'esame più vicino. Costa poco: serve alla schermata Oggi. */
export async function blocked(a: Archive): Promise<{ course_id: string; course: string; color: string; exam_at: number | null; n: number }[]> {
  const off = new Set(await ignoredGaps(a)), now = a.now();
  const rows = await a.db.query<{ topic: string; notes: number; course_id: string; course: string; color: string; exam_at: number | null }>(`SELECT t.id AS topic, c.id AS course_id, c.name AS course, c.color, c.exam_at,
      (SELECT count(*) FROM topic_notes x JOIN notes n ON n.id = x.note_id WHERE x.topic_id = t.id AND x.deleted_at IS NULL AND n.deleted_at IS NULL AND n.pending = 0) AS notes
    FROM topics t JOIN courses c ON c.id = t.course_id WHERE t.deleted_at IS NULL AND c.deleted_at IS NULL AND c.archived = 0
      AND NOT EXISTS (SELECT 1 FROM questions q JOIN notes n ON n.id = q.note_id JOIN topic_notes y ON y.topic_id = t.id AND y.note_id = n.id WHERE q.topic_id = t.id AND q.deleted_at IS NULL AND n.deleted_at IS NULL AND n.pending = 0 AND y.deleted_at IS NULL)
    ORDER BY c.position, c.created_at`);
  const soon = (at: number | null) => (at && at > now ? at : Infinity);
  return [...groupBy(rows.filter((r) => !off.has(`${r.notes ? 'no_questions' : 'no_notes'}:${r.topic}`)), (r) => r.course_id).values()].map((l) => ({ course_id: l[0]!.course_id, course: l[0]!.course, color: l[0]!.color, exam_at: l[0]!.exam_at, n: l.length }))
    .sort((x, y) => { const p = soon(x.exam_at), q = soon(y.exam_at); return p === q ? 0 : p - q; });
}
