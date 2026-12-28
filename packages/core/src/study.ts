import { createEmptyCard, forgetting_curve, fsrs, generatorParameters, State, type Card as Fsrs, type Grade } from 'ts-fsrs';
import type { Archive, Card } from './archive.ts';
import { makeAnchor, resolveAnchor, type Anchor, type Block, type Resolved } from './blocks.ts';
import type { SqlValue, Stmt } from './driver.ts';
import { uuid } from './ids.ts';
import { compose, type Draft, type Kind, readExtra } from './kinds.ts';
import { inlineQuestions } from './markdown.ts';
import type { Change } from './store.ts';
import { groupBy } from './text.ts';

interface Meta { id: string; created_at: number; updated_at: number; deleted_at: number | null }
export interface Course extends Meta { name: string; goal: string | null; color: string; icon: string; category_id: string | null; position: number; archived: 0 | 1; exam_at: number | null }
export interface Topic extends Meta { course_id: string; name: string; position: number }
export type Stale = 'changed' | 'lost';
export interface Question extends Meta {
  note_id: string; topic_id: string | null; kind: Kind; prompt: string; answer: string; extra: string | null; origin: 'manual' | 'inline'; block: string | null; anchor: string | null; stale: Stale | null; suspended: 0 | 1;
  /** Viene da un'AI e non è ancora stata verificata: 1 tutta, 2 solo la spiegazione. */
  verify?: 1 | 2 | null;
}
export interface Memory { question_id: string; due: number; stability: number; difficulty: number; state: State; steps: number; reps: number; lapses: number; days: number; last_at: number }
/** Non la sapevo, a fatica, bene, facile. */
export type Vote = 1 | 2 | 3 | 4;
export type TopicState = 'none' | 'learning' | 'solid' | 'slipping';
export interface TopicCard extends Topic { state: TopicState; questions: number; seen: number; due: number; risk: number; notes: number }
export interface CourseCard extends Course { topics: number; solid: number; slipping: number; questions: number; due: number }
export interface Asked extends Question { topic: string; course_id: string; course: string; color: string; icon: string; note_title: string; memory: Memory | null; passage: (Resolved & { quote: string }) | null }
/** Che cosa si può fare oggi. `few`, `right` e `many` sono le tre misure tra cui scegliere. */
export interface Plan { due: number; fresh: number; done: number; daily: number; few: number; right: number; many: number; ahead: number; ms: number; news: number; lines: { course_id: string; name: string; color: string; n: number }[] }

const DAY = 86_400_000;
/** Quante volte bisogna averla dimenticata perché una domanda possa essere difficile. */
export const LAPSES = 3;
// Una sola tappa di dieci minuti: ciò che non si sapeva torna nella stessa sessione, il resto va subito ai giorni.
const P = generatorParameters({ enable_fuzz: true, learning_steps: ['10m'], relearning_steps: ['10m'] });
const F = fsrs(P);
/** Quanti giorni mancano a una data, contando le giornate di studio. */
export const daysTo = (at: number, now: number): number => Math.round((dayStart(at) - dayStart(now)) / DAY);
export const DAILY = 15, FEW = 5;
/** Quanto prima della scadenza una domanda può tornare nella stessa sessione. */
export const SOON = 20 * 60_000;

/** La giornata di studio finisce alle 4 di notte, ora del telefono. */
export function dayStart(now: number): number { const d = new Date(now); d.setHours(4, 0, 0, 0); if (d.getTime() > now) d.setDate(d.getDate() - 1); return d.getTime(); }
export function dayEnd(now: number): number { const d = new Date(dayStart(now)); d.setDate(d.getDate() + 1); return d.getTime(); }

const toMemory = (id: string, c: Fsrs): Memory => ({ question_id: id, due: c.due.getTime(), stability: c.stability, difficulty: c.difficulty, state: c.state, steps: c.learning_steps, reps: c.reps, lapses: c.lapses, days: c.scheduled_days, last_at: c.last_review!.getTime() });
const toCard = (m: Memory | null, now: number): Fsrs => (m ? { due: new Date(m.due), stability: m.stability, difficulty: m.difficulty, elapsed_days: 0, scheduled_days: m.days, learning_steps: m.steps, reps: m.reps, lapses: m.lapses, state: m.state, last_review: new Date(m.last_at) } : createEmptyCard(new Date(now)));
/** Ripercorre i voti dal primo all'ultimo: due telefoni con gli stessi voti arrivano sempre allo stesso risultato. */
export function replay(id: string, votes: { rating: number; at: number }[]): Memory | null {
  let c: Fsrs | null = null;
  for (const v of votes) { const at = new Date(v.at); c = F.next(c ?? createEmptyCard(at), at, v.rating as Grade).card; }
  return c && toMemory(id, c);
}
/** Quando tornerebbe la domanda con ciascuno dei quattro voti. */
export function preview(m: Memory | null, now: number): Record<Vote, number> {
  // Se l'orologio del telefono è tornato indietro, l'ultimo voto sembra nel futuro: si parte da lì.
  const c = toCard(m, now), at = new Date(Math.max(now, m?.last_at ?? now));
  return Object.fromEntries(([1, 2, 3, 4] as const).map((v) => [v, F.next(c, at, v as Grade).card.due.getTime()])) as Record<Vote, number>;
}
/** Probabilità di ricordare adesso, da 0 a 1. */
export const recall = (m: Pick<Memory, 'stability' | 'last_at'>, now: number): number => forgetting_curve(P.w, Math.max(0, (now - m.last_at) / DAY), m.stability);

export type Light = { id: string; topic_id: string; course_id: string; exam: number | null; due: number | null; stability: number; state: State; reps: number; lapses: number; last_at: number; place: number; born: number };
export function topicState(list: Pick<Light, 'due' | 'stability' | 'state' | 'reps' | 'lapses' | 'last_at'>[], now: number): { state: TopicState; seen: number; risk: number } {
  const seen = list.filter((q) => q.due !== null), learnt = seen.filter((q) => q.reps > 1);
  const risk = learnt.filter((q) => q.state === State.Relearning || recall(q, now) < 0.8).length;
  if (!list.length) return { state: 'none', seen: 0, risk: 0 };
  if (risk && risk * 4 >= seen.length) return { state: 'slipping', seen: seen.length, risk };
  const firm = seen.filter((q) => q.state === State.Review && q.reps > 1).map((q) => q.stability).sort((a, b) => a - b);
  return { state: firm.length === list.length && firm[firm.length >> 1]! >= 7 ? 'solid' : 'learning', seen: seen.length, risk };
}
/** Alterna gli argomenti: due domande vicine dello stesso argomento capitano solo se non c'è altro. */
export function mix<T extends { topic_id: string | null }>(list: T[]): T[] {
  const groups = new Map<string, T[]>(), out: T[] = [];
  for (const x of list) { const k = x.topic_id ?? ''; const g = groups.get(k); if (g) g.push(x); else groups.set(k, [x]); }
  let last = '';
  while (out.length < list.length) {
    let best = '';
    for (const [k, g] of groups) if (g.length && k !== last && (!best || g.length > groups.get(best)!.length)) best = k;
    if (!best) best = last;
    out.push(groups.get(best)!.shift()!);
    last = best;
  }
  return out;
}

// Una domanda si studia solo se tutto ciò che la contiene è vivo: nota, argomento, corso e il posto della nota nell'argomento.
const LIVE = `questions q JOIN notes n ON n.id = q.note_id AND n.deleted_at IS NULL AND n.pending = 0 JOIN topics t ON t.id = q.topic_id AND t.deleted_at IS NULL
  JOIN courses c ON c.id = t.course_id AND c.deleted_at IS NULL JOIN topic_notes tn ON tn.topic_id = t.id AND tn.note_id = n.id AND tn.deleted_at IS NULL LEFT JOIN memory m ON m.question_id = q.id`;
const ACTIVE = `q.deleted_at IS NULL AND q.suspended = 0`;

/** Corsi, domande e ripassi. Ogni scrittura passa da `Store.mutate`; `memory` è solo una copia veloce del registro dei voti. */
export class Study {
  constructor(private readonly a: Archive) {}
  private get db() { return this.a.db; }
  private get now() { return this.a.now(); }

  // ---------- corsi e argomenti
  async createCourse(c: { name: string; color: string; icon: string; goal?: string; category_id?: string | null; topics?: string[]; exam_at?: number | null }, source?: string): Promise<string> {
    const id = uuid(), pos = (await this.db.query<{ p: number | null }>(`SELECT max(position) AS p FROM courses`))[0]?.p ?? -1;
    await this.a.store.mutate([{ entity: 'courses', id, create: true, patch: { name: c.name.trim(), goal: c.goal?.trim() || null, color: c.color, icon: c.icon, category_id: c.category_id ?? null, position: pos + 1, archived: 0, exam_at: c.exam_at ?? null } },
      ...(c.topics ?? []).map((name, position): Change => ({ entity: 'topics', patch: { course_id: id, name, position } }))], { kind: 'user', id: 'me', source });
    return id;
  }
  updateCourse(id: string, patch: { name?: string; goal?: string | null; color?: string; icon?: string; category_id?: string | null; archived?: 0 | 1; exam_at?: number | null }) { return this.a.store.mutate([{ entity: 'courses', id, patch }]); }
  /** Il corso si toglie, le note e le domande restano: rimettendolo tutto torna com'era. */
  async removeCourse(id: string): Promise<void> {
    const topics = await this.db.query<{ id: string }>(`SELECT id FROM topics WHERE course_id = ? AND deleted_at IS NULL`, [id]);
    await this.a.store.mutate([{ entity: 'courses', id, patch: { deleted_at: this.now } }]);
    for (const x of topics) await this.settle(x.id);
  }
  restoreCourse(id: string) { return this.a.store.mutate([{ entity: 'courses', id, patch: { deleted_at: null } }]); }
  course(id: string) { return this.a.store.get<Course>('courses', id); }
  topic(id: string) { return this.a.store.get<Topic>('topics', id); }
  async addTopics(courseId: string, names: string[]): Promise<string[]> {
    const pos = (await this.db.query<{ p: number | null }>(`SELECT max(position) AS p FROM topics WHERE course_id = ?`, [courseId]))[0]?.p ?? -1;
    return this.a.store.mutate(names.map((n) => n.trim()).filter(Boolean).map((name, i): Change => ({ entity: 'topics', patch: { course_id: courseId, name, position: pos + 1 + i } })));
  }
  renameTopic(id: string, name: string) { return this.a.store.mutate([{ entity: 'topics', id, patch: { name: name.trim() } }]); }
  async removeTopic(id: string): Promise<void> { await this.a.store.mutate([{ entity: 'topics', id, patch: { deleted_at: this.now } }]); await this.settle(id); }
  /** Corsi e argomenti eliminati, i più recenti prima. Si possono sempre riprendere. */
  removedCourses(): Promise<Course[]> { return this.db.query(`SELECT * FROM courses WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC`); }
  removedTopics(courseId: string): Promise<Topic[]> { return this.db.query(`SELECT * FROM topics WHERE course_id = ? AND deleted_at IS NOT NULL ORDER BY deleted_at DESC`, [courseId]); }
  /** Un argomento non c'è più: le domande delle note che stanno anche altrove passano là, le altre aspettano. */
  private async settle(topicId: string): Promise<void> {
    for (const x of await this.db.query<{ note_id: string }>(`SELECT DISTINCT note_id FROM questions WHERE topic_id = ? AND deleted_at IS NULL`, [topicId])) await this.align(x.note_id);
  }
  restoreTopic(id: string) { return this.a.store.mutate([{ entity: 'topics', id, patch: { deleted_at: null } }]); }
  orderTopics(ids: string[]) { return this.a.store.mutate(ids.map((id, position): Change => ({ entity: 'topics', id, patch: { position } }))); }

  async light(where = '', params: SqlValue[] = []): Promise<Light[]> {
    await this.flush();
    return this.db.query<Light>(`SELECT q.id, q.topic_id, t.course_id, c.exam_at AS exam, m.due, m.stability, m.state, m.reps, m.lapses, m.last_at, t.position AS place, q.created_at AS born FROM ${LIVE} WHERE ${ACTIVE} AND c.archived = 0 ${where}`, params);
  }
  private isDue = (q: Light, end: number) => q.due !== null && q.due < end;
  async courses(archived = false): Promise<CourseCard[]> {
    const [list, topics, qs] = [await this.db.query<Course>(`SELECT * FROM courses WHERE deleted_at IS NULL AND archived = ? ORDER BY position, created_at`, [archived ? 1 : 0]),
      await this.db.query<{ id: string; course_id: string }>(`SELECT id, course_id FROM topics WHERE deleted_at IS NULL`), await this.light()];
    const now = this.now, end = dayEnd(now), by = groupBy(qs, (q) => q.topic_id);
    return list.map((c) => {
      const mine = topics.filter((x) => x.course_id === c.id), states = mine.map((x) => topicState(by.get(x.id) ?? [], now).state), own = mine.flatMap((x) => by.get(x.id) ?? []);
      return { ...c, topics: mine.length, solid: states.filter((s) => s === 'solid').length, slipping: states.filter((s) => s === 'slipping').length, questions: own.length, due: own.filter((q) => this.isDue(q, end)).length };
    });
  }
  async topics(courseId: string): Promise<TopicCard[]> {
    const list = await this.db.query<Topic & { notes: number }>(`SELECT t.*, (SELECT count(*) FROM topic_notes x JOIN notes n ON n.id = x.note_id WHERE x.topic_id = t.id AND x.deleted_at IS NULL AND n.deleted_at IS NULL AND n.pending = 0) AS notes
      FROM topics t WHERE t.course_id = ? AND t.deleted_at IS NULL ORDER BY t.position, t.created_at, t.id`, [courseId]);
    const now = this.now, end = dayEnd(now), by = groupBy(await this.light(`AND t.course_id = ?`, [courseId]), (q) => q.topic_id);
    return list.map((x) => { const qs = by.get(x.id) ?? []; return { ...x, ...topicState(qs, now), questions: qs.length, due: qs.filter((q) => this.isDue(q, end)).length }; });
  }
  /** Tutti gli argomenti dei corsi attivi, per scegliere dove mettere una nota. */
  places(): Promise<{ id: string; name: string; course_id: string; course: string; color: string; icon: string }[]> {
    return this.db.query(`SELECT t.id, t.name, c.id AS course_id, c.name AS course, c.color, c.icon FROM topics t JOIN courses c ON c.id = t.course_id WHERE t.deleted_at IS NULL AND c.deleted_at IS NULL AND c.archived = 0 ORDER BY c.position, c.created_at, t.position, t.created_at`);
  }

  // ---------- note negli argomenti
  topicsOf(noteId: string): Promise<{ id: string; name: string; course_id: string; course: string; color: string; archived: 0 | 1 }[]> {
    return this.db.query(`SELECT t.id, t.name, c.id AS course_id, c.name AS course, c.color, c.archived FROM topic_notes x JOIN topics t ON t.id = x.topic_id JOIN courses c ON c.id = t.course_id
      WHERE x.note_id = ? AND x.deleted_at IS NULL AND t.deleted_at IS NULL AND c.deleted_at IS NULL ORDER BY c.archived, x.created_at, x.id`, [noteId]);
  }
  async topicNotes(topicId: string): Promise<Card[]> {
    const r = await this.db.query<{ id: string }>(`SELECT x.note_id AS id FROM topic_notes x JOIN notes n ON n.id = x.note_id WHERE x.topic_id = ? AND x.deleted_at IS NULL AND n.deleted_at IS NULL AND n.pending = 0 ORDER BY x.position, x.created_at, x.id`, [topicId]);
    return this.a.cards(r.map((x) => x.id));
  }
  /** Mette le note in un argomento. Da qui le loro righe `domanda :: risposta` diventano domande. */
  putNotes(topicId: string, noteIds: string[], source?: string): Promise<void> { return this.a.serial(() => this.put(topicId, noteIds, source)); }
  private async put(topicId: string, noteIds: string[], source?: string): Promise<void> {
    const pos = (await this.db.query<{ p: number | null }>(`SELECT max(position) AS p FROM topic_notes WHERE topic_id = ?`, [topicId]))[0]?.p ?? -1;
    const changes: Change[] = [];
    for (const [i, note] of noteIds.entries()) {
      const id = `tn-${topicId}-${note}`, old = await this.a.store.get<{ deleted_at: number | null }>('topic_notes', id);
      if (old) { if (old.deleted_at) changes.push({ entity: 'topic_notes', id, patch: { deleted_at: null } }); } else changes.push({ entity: 'topic_notes', id, create: true, patch: { topic_id: topicId, note_id: note, position: pos + 1 + i } });
      const n = await this.a.note(note);
      if (n) changes.push(...(await this.fromText(note, n.body, JSON.parse(n.blocks) as Block[], topicId)));
    }
    if (changes.length) await this.a.store.mutate(changes, { kind: 'user', id: 'me', source });
  }
  /** La nota esce dall'argomento; le sue domande passano in un altro in cui sta, o aspettano, con la loro storia, che ci torni. */
  async takeNote(topicId: string, noteId: string): Promise<void> { await this.a.store.mutate([{ entity: 'topic_notes', id: `tn-${topicId}-${noteId}`, patch: { deleted_at: this.now } }]); await this.align(noteId); }

  // ---------- domande
  /**
   * Che cosa cambia nelle domande quando cambia il testo della nota: le righe `domanda :: risposta` si allineano al testo,
   * quelle legate a un passaggio si segnano da controllare se quel passaggio non c'è più com'era.
   */
  async fromText(noteId: string, body: string, blocks: Block[], topicId?: string): Promise<Change[]> {
    // I posti dove la nota si studia davvero; quelli dei corsi archiviati contano solo se non ce ne sono altri.
    const all_ = await this.topicsOf(noteId), active = all_.filter((t) => !t.archived), homes = new Set((active.length || topicId ? active : all_).map((t) => t.id));
    if (topicId) homes.add(topicId);
    const topic = topicId ?? [...homes][0];
    const moved = (q: Question): Record<string, SqlValue> => (topic && !homes.has(q.topic_id ?? '') ? { topic_id: topic } : {});
    const all = await this.db.query<Question>(`SELECT * FROM questions WHERE note_id = ?`, [noteId]), have = new Map(all.map((q) => [q.id, q]));
    const out: Change[] = [], seen = new Set<string>();
    if (topic) {
      for (const q of inlineQuestions(body)) {
        const block = blocks.find((b) => b.start >= q.start && b.end <= q.end);
        if (!block) continue;
        // Identificatore ricavato dal paragrafo: due telefoni che leggono lo stesso testo creano la stessa domanda.
        const id = `q-${noteId}-${block.id}`, old = have.get(id);
        seen.add(id);
        if (!old) out.push({ entity: 'questions', id, create: true, patch: { note_id: noteId, topic_id: topic, kind: 'open', prompt: q.prompt, answer: q.answer, origin: 'inline', block: block.id, suspended: 0 } });
        else if (old.deleted_at || old.prompt !== q.prompt || old.answer !== q.answer || moved(old).topic_id) out.push({ entity: 'questions', id, patch: { prompt: q.prompt, answer: q.answer, deleted_at: null, ...moved(old) } });
      }
      for (const q of all) if (q.origin === 'inline' && !q.deleted_at && !seen.has(q.id)) out.push({ entity: 'questions', id: q.id, patch: { deleted_at: this.now } });
    }
    for (const q of all) if (q.origin === 'manual' && !q.deleted_at && moved(q).topic_id) out.push({ entity: 'questions', id: q.id, patch: moved(q) });
    for (const q of all) if (q.origin === 'manual' && !q.deleted_at && q.anchor) {
      const { state } = resolveAnchor(body, blocks, JSON.parse(q.anchor) as Anchor), stale = state === 'changed' || state === 'lost' ? state : null;
      if (stale !== q.stale) out.push({ entity: 'questions', id: q.id, patch: { stale } });
    }
    return out;
  }
  /** Riallinea le domande al testo attuale, per esempio dopo un annullamento. */
  align(noteId: string): Promise<void> {
    return this.a.serial(async () => {
      const n = await this.a.note(noteId);
      if (!n) return;
      const c = await this.fromText(noteId, n.body, JSON.parse(n.blocks) as Block[]);
      if (c.length) await this.a.store.mutate(c, { kind: 'system', id: 'device' });
    });
  }
  /** Dopo un'unione tra telefoni o con un backup: domande e testo sono arrivati da strade diverse e si rimettono d'accordo. */
  async alignAll(noteIds?: string[]): Promise<void> {
    const list = await this.db.query<{ id: string }>(`SELECT DISTINCT note_id AS id FROM topic_notes WHERE ${noteIds ? 'note_id IN (SELECT value FROM json_each(?))' : '1'}`, noteIds ? [JSON.stringify(noteIds)] : []);
    for (const x of list) await this.align(x.id);
  }
  /** Una domanda nasce sempre da una nota e sta in un argomento; se la nota non c'è ancora, ci entra. */
  async addQuestion(q: { note_id: string; topic_id: string; prompt: string; answer: string; range?: [number, number]; kind?: Kind; extra?: Draft['extra']; verify?: 1 }, source?: string): Promise<string> {
    const c = compose({ kind: q.kind ?? 'open', prompt: q.prompt, answer: q.answer, extra: q.extra });
    if (!c) throw new Error('QUESTION_INCOMPLETE');
    const n = (await this.a.note(q.note_id))!;
    const anchor = q.range ? JSON.stringify(makeAnchor(n.body, JSON.parse(n.blocks) as Block[], q.range[0], q.range[1])) : null;
    if (!(await this.topicsOf(q.note_id)).some((t) => t.id === q.topic_id)) await this.putNotes(q.topic_id, [q.note_id], source);
    return (await this.a.store.mutate([{ entity: 'questions', patch: { note_id: q.note_id, topic_id: q.topic_id, ...c, origin: 'manual', anchor, suspended: 0, ...(q.verify ? { verify: 1 } : {}) } }], { kind: 'user', id: 'me', source }))[0]!;
  }
  /** Se cambia argomento, ci entra anche la sua nota: senza, la domanda non si studierebbe più. */
  async updateQuestion(id: string, patch: { draft?: Draft; topic_id?: string; suspended?: 0 | 1 }): Promise<void> {
    const q = await this.a.store.get<Question>('questions', id);
    if (q && patch.topic_id && !(await this.topicsOf(q.note_id)).some((t) => t.id === patch.topic_id)) await this.putNotes(patch.topic_id!, [q.note_id]);
    const { draft, ...rest } = patch;
    let c: ReturnType<typeof compose> | undefined;
    if (draft) {
      c = compose(draft);
      if (!c) throw new Error('QUESTION_INCOMPLETE');
    }
    await this.a.store.mutate([{ entity: 'questions', id, patch: { ...rest, ...c, ...(q?.verify === 2 && c && readExtra(c.extra).note !== readExtra(q.extra).note ? { verify: null } : {}) } }]);
    // Riscrivere una domanda che sfuggiva spesso le dà una nuova possibilità.
    if (draft && ((await this.db.query<{ lapses: number }>(`SELECT lapses FROM memory WHERE question_id = ?`, [id]))[0]?.lapses ?? 0) >= LAPSES) await this.calm(id);
  }
  /** «Va bene così»: gli errori fatti finora non la fanno più contare tra le difficili. Resta fuori dalla domanda, che non cambia. */
  async calm(id: string): Promise<void> { await this.a.setSetting('calm', { ...(await this.calmed()), [id]: this.now }); this.a.store.notify(); }
  calmed(): Promise<Record<string, number>> { return this.a.setting<Record<string, number>>('calm', {}); }
  /** La persona ha controllato: l'etichetta «AI, da verificare» va via. */
  verified(id: string) { return this.a.store.mutate([{ entity: 'questions', id, patch: { verify: null } }]); }
  removeQuestion(id: string) { return this.a.store.mutate([{ entity: 'questions', id, patch: { deleted_at: this.now } }]); }
  restoreQuestion(id: string) { return this.a.store.mutate([{ entity: 'questions', id, patch: { deleted_at: null } }]); }
  /** «Va bene così»: la domanda si aggancia al passaggio com'è adesso. */
  async confirm(id: string): Promise<void> {
    const q = await this.a.store.get<Question>('questions', id), n = q && (await this.a.note(q.note_id));
    if (!q || !n) return;
    const blocks = JSON.parse(n.blocks) as Block[], r = q.anchor ? resolveAnchor(n.body, blocks, JSON.parse(q.anchor) as Anchor) : null;
    await this.a.store.mutate([{ entity: 'questions', id, patch: { stale: null, anchor: r && r.state !== 'lost' ? JSON.stringify(makeAnchor(n.body, blocks, r.start, r.end)) : null } }]);
  }
  async read(where: string, params: SqlValue[] = [], order = 'q.created_at, q.id'): Promise<Asked[]> {
    await this.flush();
    type Row = Question & { topic: string | null; course_id: string | null; course: string | null; color: string | null; icon: string | null; body: string; blocks: string; m_due: number | null; stability: number; difficulty: number; state: State; steps: number; reps: number; lapses: number; days: number; last_at: number };
    const rows = await this.db.query<Row>(`SELECT q.*, t.name AS topic, c.id AS course_id, c.name AS course, c.color, c.icon, n.body, n.blocks, m.due AS m_due, m.stability, m.difficulty, m.state, m.steps, m.reps, m.lapses, m.days, m.last_at
      FROM ${LIVE.replaceAll(/ JOIN (topics|courses|topic_notes)/g, ' LEFT JOIN $1')} WHERE q.deleted_at IS NULL AND ${where} ORDER BY ${order}`, params);
    const titles = new Map((await this.a.cards([...new Set(rows.map((r) => r.note_id))])).map((c) => [c.id, c.title]));
    return rows.map(({ body, blocks, m_due, stability, difficulty, state, steps, reps, lapses, days, last_at, ...q }) => {
      const anchor = q.anchor ? (JSON.parse(q.anchor) as Anchor) : null, bl = JSON.parse(blocks) as Block[], own = q.block ? bl.find((b) => b.id === q.block) : undefined;
      return {
        ...q, topic: q.topic ?? '', course: q.course ?? '', course_id: q.course_id ?? '', color: q.color ?? '', icon: q.icon ?? '', note_title: titles.get(q.note_id) ?? '',
        memory: m_due === null ? null : { question_id: q.id, due: m_due, stability, difficulty, state, steps, reps, lapses, days, last_at },
        passage: anchor ? { quote: anchor.quote, ...resolveAnchor(body, bl, anchor) } : own ? { quote: '', state: 'exact' as const, start: own.start, end: own.end } : null,
      };
    });
  }
  async question(id: string): Promise<Asked | undefined> { return (await this.read('q.id = ?', [id]))[0]; }
  questionsOf(noteId: string): Promise<Asked[]> { return this.read('q.note_id = ?', [noteId]); }
  topicQuestions(topicId: string): Promise<Asked[]> { return this.read('q.topic_id = ? AND tn.id IS NOT NULL', [topicId]); }
  /** Domande il cui passaggio è cambiato: si mostrano da smistare finché non si decide. */
  toCheck(): Promise<Asked[]> { return this.read('q.stale IS NOT NULL AND tn.id IS NOT NULL', [], 'q.updated_at DESC'); }
  async stale(): Promise<number> { return (await this.db.query<{ n: number }>(`SELECT count(*) AS n FROM ${LIVE} WHERE q.deleted_at IS NULL AND q.stale IS NOT NULL`))[0]!.n; }

  // ---------- ripasso
  /** Ricalcola la memoria delle domande con voti nuovi, annullati o arrivati da un altro telefono. */
  flush(): Promise<void> { return this.a.store.exclusive(() => this.refresh()); }
  private async refresh(): Promise<void> {
    for (;;) {
      const ids = (await this.db.query<{ id: string }>(`SELECT question_id AS id FROM dirty_questions LIMIT 200`)).map((r) => r.id);
      if (!ids.length) return;
      const votes = groupBy(await this.db.query<{ q: string; rating: number; at: number }>(`SELECT question_id AS q, rating, created_at AS at FROM reviews WHERE deleted_at IS NULL AND question_id IN (SELECT value FROM json_each(?)) ORDER BY created_at, id`, [JSON.stringify(ids)]), (v) => v.q);
      const s: Stmt[] = [];
      for (const id of ids) {
        const m = replay(id, votes.get(id) ?? []);
        s.push(m ? { sql: `INSERT OR REPLACE INTO memory(question_id,due,stability,difficulty,state,steps,reps,lapses,days,last_at) VALUES (?,?,?,?,?,?,?,?,?,?)`, params: [id, m.due, m.stability, m.difficulty, m.state, m.steps, m.reps, m.lapses, m.days, m.last_at] } : { sql: `DELETE FROM memory WHERE question_id = ?`, params: [id] },
          { sql: `DELETE FROM dirty_questions WHERE question_id = ?`, params: [id] });
      }
      await this.db.batch(s);
    }
  }
  async grade(q: { id: string; note_id: string }, rating: Vote, o: { answer?: string; ms?: number; mode?: 'review' | 'ahead' } = {}): Promise<{ review: string; memory: Memory }> {
    const review = (await this.a.store.mutate([{ entity: 'reviews', patch: { question_id: q.id, note_id: q.note_id, rating, answer: o.answer?.trim() || null, ms: o.ms === undefined ? null : Math.round(o.ms), mode: o.mode ?? 'review' } }]))[0]!;
    await this.flush();
    return { review, memory: (await this.db.query<Memory>(`SELECT * FROM memory WHERE question_id = ?`, [q.id]))[0]! };
  }
  /** Il voto sbagliato si annulla: resta nel registro ma non conta più. */
  async ungrade(review: string): Promise<void> { await this.a.store.mutate([{ entity: 'reviews', id: review, patch: { deleted_at: this.now } }]); await this.flush(); }
  daily(): Promise<number> { return this.a.setting('study_daily', DAILY); }
  async setDaily(n: number): Promise<void> { await this.a.setSetting('study_daily', n); this.a.store.notify(); }

  private async pool(courseId?: string) {
    const now = this.now, end = dayEnd(now), start = dayStart(now), all = await this.light(courseId ? 'AND c.id = ?' : '', courseId ? [courseId] : []);
    // Se se ne sono accumulate tante, prima quelle ancora vive nella memoria: salvarle costa poco, le altre aspettano senza far numero.
    // A parità (a gruppi di cinque punti) si alternano gli argomenti, così anche una sessione corta tocca cose diverse.
    const rank = (q: Light) => (q.state === State.Review ? Math.ceil((1 - recall(q, now)) * 20) + 1 : 0);
    const due = [...groupBy(all.filter((q) => this.isDue(q, end)).sort((a, b) => rank(a) - rank(b) || (a.id < b.id ? -1 : 1)), rank).values()].flatMap(mix);
    // Con un esame vicino le domande mai viste passano avanti, a un ritmo che le fa vedere tutte due giorni prima.
    const soon = (q: Light) => (q.exam && q.exam > now ? q.exam : Infinity);
    const fresh = all.filter((q) => q.due === null).sort((a, b) => (soon(a) === soon(b) ? 0 : soon(a) - soon(b)) || a.place - b.place || a.born - b.born || (a.id < b.id ? -1 : 1));
    const ahead = all.filter((q) => q.due !== null && q.due >= end).sort((a, b) => recall(a, now) - recall(b, now));
    const t = (await this.db.query<{ done: number; first: number }>(`SELECT count(DISTINCT question_id) AS done, count(DISTINCT CASE WHEN NOT EXISTS (SELECT 1 FROM reviews o WHERE o.question_id = r.question_id AND o.deleted_at IS NULL AND o.created_at < ?1) THEN question_id END) AS first FROM reviews r WHERE r.deleted_at IS NULL AND r.created_at >= ?1`, [start]))[0]!;
    const daily = await this.daily(), rush = [...groupBy(fresh.filter((q) => soon(q) < Infinity), soon)].reduce((n, [at, l]) => n + Math.ceil(l.length / Math.max(1, daysTo(at, now) - 2)), 0);
    return { all, due, fresh, ahead, daily, done: t.done, rush: rush > 0, news: Math.max(0, Math.max(3, Math.ceil(daily / 2), rush) - t.first) };
  }
  async plan(courseId?: string): Promise<Plan> {
    const p = await this.pool(courseId), avail = p.due.length + p.fresh.length;
    const right = Math.max(0, Math.min(p.daily - p.done, p.due.length + Math.min(p.fresh.length, p.news)));
    const times = (await this.db.query<{ ms: number }>(`SELECT ms FROM reviews WHERE deleted_at IS NULL AND ms IS NOT NULL AND mode IN ('review','ahead') ORDER BY created_at DESC LIMIT 100`)).map((r) => Math.min(r.ms, 120_000)).sort((a, b) => a - b);
    const chosen = this.pick(p, right || Math.min(FEW, avail)), names = new Map((await this.db.query<{ id: string; name: string; color: string }>(`SELECT id, name, color FROM courses`)).map((c) => [c.id, c]));
    return {
      news: p.news,
      due: p.due.length, fresh: p.fresh.length, done: p.done, daily: p.daily, few: Math.min(FEW, avail), right, many: Math.min(avail, Math.max(p.daily * 2, FEW * 4)), ahead: p.ahead.length,
      ms: times.length >= 5 ? Math.max(8000, times[times.length >> 1]!) : 30_000,
      lines: [...groupBy(chosen, (q) => q.course_id)].map(([id, l]) => ({ course_id: id, name: names.get(id)!.name, color: names.get(id)!.color, n: l.length })).sort((a, b) => b.n - a.n),
    };
  }
  /** Tra le scadute e le nuove: le nuove prendono al massimo un terzo dei posti, o quelli che avanzano. */
  private pick(p: { due: Light[]; fresh: Light[]; news: number; daily: number; rush: boolean }, size: number): Light[] {
    const cap = size > p.daily ? size : Math.max(p.news, size <= FEW ? FEW : 0);
    const room = Math.max(0, size - p.due.length), news = Math.min(p.fresh.length, Math.max(room, Math.min(cap, Math.floor(size / (p.rush ? 2 : 3)))));
    return mix([...p.due.slice(0, size - news), ...p.fresh.slice(0, news)]);
  }
  /** Le domande di una sessione, già mescolate. `ahead` anticipa quelle dei prossimi giorni, dalle più deboli. */
  async session(size: number, o: { course?: string; topic?: string; ahead?: boolean; not?: string[]; ids?: string[] } = {}): Promise<Asked[]> {
    if (o.ids) { const all = new Map((await this.read(`q.id IN (SELECT value FROM json_each(?)) AND q.suspended = 0`, [JSON.stringify(o.ids)])).map((q) => [q.id, q])); return o.ids.flatMap((id) => all.get(id) ?? []).slice(0, size); }
    const p = await this.pool(o.course), ok = (q: Light) => (!o.topic || q.topic_id === o.topic) && !o.not?.includes(q.id);
    const chosen = o.ahead ? mix(p.ahead.filter(ok).slice(0, size)) : this.pick({ ...p, due: p.due.filter(ok), fresh: p.fresh.filter(ok) }, size);
    const full = new Map((await this.read(`q.id IN (SELECT value FROM json_each(?))`, [JSON.stringify(chosen.map((q) => q.id))])).map((q) => [q.id, q]));
    return chosen.map((q) => full.get(q.id)!).filter(Boolean);
  }
}
