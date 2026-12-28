import { State } from 'ts-fsrs';
import type { Archive } from './archive.ts';
import { uuid } from './ids.ts';
import { shuffle } from './kinds.ts';
import type { Change } from './store.ts';
import { dayEnd, dayStart, LAPSES, type Asked, type Light, type Vote } from './study.ts';
import { groupBy } from './text.ts';

const DAY = 86_400_000;

// ---------- esame
// Un esame non ha una tabella sua: è il gruppo di voti con lo stesso `mode`, quindi viaggia, si salva e si annulla come ogni ripasso.
export interface ExamCard { id: string; at: number; course_id: string; course: string; color: string; n: number; score: number; ms: number }
export interface ExamAnswer { question_id: string; note_id: string; score: 0 | 0.5 | 1; answer: string; ms: number }
export interface ExamResult extends ExamCard { topics: { id: string; name: string; n: number; score: number }[]; list: { q: Asked; review: string; score: 0 | 0.5 | 1; answer: string }[] }
const VOTE: Record<string, Vote> = { 0: 1, 0.5: 2, 1: 3 };
const scoreOf = (rating: number): 0 | 0.5 | 1 => (rating === 1 ? 0 : rating === 2 ? 0.5 : 1);
const POINTS = `sum(CASE r.rating WHEN 1 THEN 0 WHEN 2 THEN 0.5 ELSE 1 END)`;

/** Domande per un esame: ogni argomento ha il suo spazio, qualunque sia il numero scelto. */
export async function examQuestions(a: Archive, o: { course: string; topics?: string[]; size: number; seed?: string }): Promise<Asked[]> {
  const seed = o.seed ?? uuid(), all = (await a.study.light('AND t.course_id = ?', [o.course])).filter((q) => !o.topics || o.topics.includes(q.topic_id));
  const groups = shuffle([...groupBy(all, (q) => q.topic_id)].map(([k, l]) => shuffle(l, seed + k)), seed), out: Light[] = [];
  for (let i = 0; out.length < Math.min(o.size, all.length); i++) for (const g of groups) if (g[i] && out.length < o.size) out.push(g[i]!);
  return a.study.session(out.length, { ids: shuffle(out, seed).map((q) => q.id) });
}
/** Registra l'esame in un colpo solo. Rifarlo con lo stesso identificativo non aggiunge nulla. */
export async function saveExam(a: Archive, id: string, answers: ExamAnswer[]): Promise<void> {
  const mode = `exam:${id}`;
  if ((await a.db.query(`SELECT 1 FROM reviews WHERE mode = ? LIMIT 1`, [mode])).length) return;
  const live = new Set((await a.db.query<{ id: string }>(`SELECT id FROM questions WHERE id IN (SELECT value FROM json_each(?))`, [JSON.stringify(answers.map((x) => x.question_id))])).map((x) => x.id));
  const list = answers.filter((x) => live.has(x.question_id));
  if (list.length) await a.store.mutate(list.map((x): Change => ({ entity: 'reviews', id: `rv-${id}-${x.question_id}`, create: true, patch: { question_id: x.question_id, note_id: x.note_id, rating: VOTE[x.score]!, answer: x.answer.trim() || null, ms: Math.round(x.ms), mode } })));
  await a.study.flush();
}
/** Un esame sta nel corso da cui viene la maggior parte delle domande, anche se qualcuna intanto è stata spostata. */
export async function exams(a: Archive, course?: string): Promise<ExamCard[]> {
  const rows = await a.db.query<ExamCard & { gone: number }>(`SELECT substr(r.mode, 6) AS id, min(r.created_at) AS at, count(*) AS n, ${POINTS} AS score, coalesce(sum(r.ms), 0) AS ms, c.id AS course_id, c.name AS course, c.color, c.deleted_at IS NOT NULL AS gone
    FROM reviews r JOIN questions q ON q.id = r.question_id JOIN topics t ON t.id = q.topic_id JOIN courses c ON c.id = t.course_id
    WHERE r.mode LIKE 'exam:%' AND r.deleted_at IS NULL GROUP BY r.mode, c.id ORDER BY n DESC, c.id`);
  return [...groupBy(rows, (r) => r.id).values()].flatMap((l) => {
    const { gone, ...main } = l[0]!, n = l.reduce((s, r) => s + r.n, 0);
    return gone || (course && main.course_id !== course) ? [] : [{ ...main, n, at: Math.min(...l.map((r) => r.at)), ms: l.reduce((s, r) => s + r.ms, 0), score: l.reduce((s, r) => s + r.score, 0) / n }];
  }).sort((x, y) => y.at - x.at);
}
export async function examResult(a: Archive, id: string): Promise<ExamResult | null> {
  const head = (await exams(a)).find((x) => x.id === id);
  if (!head) return null;
  const rows = await a.db.query<{ id: string; q: string; rating: number; answer: string | null }>(`SELECT id, question_id AS q, rating, answer FROM reviews WHERE mode = ? AND deleted_at IS NULL ORDER BY rating, id`, [`exam:${id}`]);
  const full = new Map((await a.study.read(`q.id IN (SELECT value FROM json_each(?))`, [JSON.stringify(rows.map((r) => r.q))])).map((q) => [q.id, q]));
  const list = rows.flatMap((r) => { const q = full.get(r.q); return q ? [{ q, review: r.id, score: scoreOf(r.rating), answer: r.answer ?? '' }] : []; });
  const topics = [...groupBy(list, (x) => x.q.topic_id ?? '')].map(([k, l]) => ({ id: k, name: l[0]!.q.topic, n: l.length, score: l.reduce((s, x) => s + x.score, 0) / l.length })).sort((x, y) => x.score - y.score);
  return { ...head, topics, list };
}

// ---------- progressi
export interface Progress28 {
  /** Domande diverse affrontate in ogni giornata, dalla più vecchia a oggi. */
  days: { at: number; n: number }[];
  studied: number; answers: number;
  fresh: number; learning: number; solid: number;
  /** Quante si ricordavano ancora a distanza di almeno un giorno, negli ultimi 30 giorni. */
  recall: { n: number; right: number };
  /** Quante domande tornano nei prossimi sette giorni; oggi comprende quelle rimaste. */
  next: { at: number; n: number }[];
}
const plus = (at: number, d: number) => { const x = new Date(at); x.setDate(x.getDate() + d); return x.getTime(); };
export async function progress(a: Archive, course?: string): Promise<Progress28> {
  const now = a.now(), today = dayStart(now), from = plus(today, -27), all = await a.study.light(course ? 'AND c.id = ?' : '', course ? [course] : []);
  const mine = course ? `AND question_id IN (SELECT q.id FROM questions q JOIN topics t ON t.id = q.topic_id WHERE t.course_id = ?)` : '', args = course ? [course] : [];
  const rows = await a.db.query<{ q: string; at: number }>(`SELECT question_id AS q, created_at AS at FROM reviews WHERE deleted_at IS NULL AND created_at >= ? ${mine}`, [from, ...args]);
  const by = groupBy(rows, (r) => dayStart(r.at)), days = Array.from({ length: 28 }, (_, i) => { const at = plus(from, i); return { at, n: new Set(by.get(at)?.map((r) => r.q)).size }; });
  const recall = (await a.db.query<{ n: number; right: number | null }>(`SELECT count(*) AS n, sum(rating > 1) AS right FROM (SELECT rating, created_at, lag(created_at) OVER (PARTITION BY question_id ORDER BY created_at, id) AS prev FROM reviews WHERE deleted_at IS NULL ${mine}) WHERE created_at >= ? AND created_at - prev >= ${DAY * 0.8}`, [...args, now - 30 * DAY]))[0]!;
  const solid = all.filter((q) => q.due !== null && q.state === State.Review && q.reps > 1 && q.stability >= 7).length, fresh = all.filter((q) => q.due === null).length;
  const next = Array.from({ length: 7 }, (_, i) => { const at = plus(today, i), end = plus(today, i + 1); return { at, n: all.filter((q) => q.due !== null && q.due < end && (i === 0 || q.due >= at)).length }; });
  return { days, studied: days.filter((d) => d.n).length, answers: days.reduce((s, d) => s + d.n, 0), fresh, solid, learning: all.length - fresh - solid, recall: { n: recall.n, right: recall.right ?? 0 }, next };
}

// ---------- domande difficili
export interface Hard { q: Asked; votes: Vote[]; missed: number }
/** Domande dimenticate almeno tre volte tra le ultime otto risposte: di solito è la domanda a essere scritta male, non la memoria. */
export async function hardQuestions(a: Archive, course?: string): Promise<Hard[]> {
  const some = (await a.study.light(`AND m.lapses >= ${LAPSES}${course ? ' AND c.id = ?' : ''}`, course ? [course] : [])).map((q) => q.id);
  if (!some.length) return [];
  const ids = JSON.stringify(some), calmed = await a.study.calmed(), votes = groupBy(await a.db.query<{ q: string; rating: Vote; at: number }>(`SELECT question_id AS q, rating, created_at AS at FROM reviews WHERE deleted_at IS NULL AND question_id IN (SELECT value FROM json_each(?)) ORDER BY created_at, id`, [ids]), (v) => v.q);
  return (await a.study.read(`q.id IN (SELECT value FROM json_each(?))`, [ids])).flatMap((q) => {
    const calm = calmed[q.id] ?? 0, last = (votes.get(q.id) ?? []).filter((v) => v.at > calm).slice(-8).map((v) => v.rating), missed = last.filter((v) => v === 1).length;
    return missed >= LAPSES ? [{ q, votes: last, missed }] : [];
  }).sort((x, y) => y.missed - x.missed);
}

// ---------- promemoria
export interface Reminder { at: number; n: number; ms: number }
/**
 * I prossimi promemoria, già decisi: uno al giorno per una settimana, poi uno alla settimana. Chi non apre l'app per un po' non va inseguito.
 * Niente avviso se non c'è nulla da ripassare, o se per oggi si è già studiato.
 */
export async function reminders(a: Archive, time: string): Promise<Reminder[]> {
  const now = a.now(), [h, m] = time.split(':').map(Number) as [number, number], p = await a.study.plan(), all = await a.study.light(), out: Reminder[] = [];
  for (const i of [0, 1, 2, 3, 4, 5, 6, 13, 20, 27]) {
    const d = new Date(now); d.setDate(d.getDate() + i); d.setHours(h, m, 0, 0);
    const at = d.getTime();
    if (at <= now || (p.done > 0 && dayStart(at) === dayStart(now))) continue;
    const end = dayEnd(at), n = Math.min(p.daily, all.filter((q) => q.due !== null && q.due < end).length + Math.min(p.fresh, Math.ceil(p.daily / 3)));
    if (n) out.push({ at, n, ms: n * p.ms });
  }
  return out;
}
