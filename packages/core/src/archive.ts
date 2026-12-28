import { compose, readExtra, type Draft } from './kinds.ts';
import { makeAnchor, reblock, resolveAnchor, type Anchor, type Block, type Resolved } from './blocks.ts';
import type { SqlDriver, SqlValue, Stmt } from './driver.ts';
import { Clock, uuid } from './ids.ts';
import { migrate } from './schema.ts';
import { ME, Store, SYSTEM, type Actor, type Change, type ChangeEvent } from './store.ts';
import { nameKey, noteLinks, plain } from './markdown.ts';
import { findQuote, readQuestion } from './reply.ts';
import { Study } from './study.ts';
import { canonicalUrl, findUrl, firstLine, fold, ftsQuery, indexable, queryParts, snippet, terms, type Snippet } from './text.ts';

export type NoteKind = 'text' | 'link' | 'image' | 'audio' | 'video' | 'file';
export type LinkType = 'related' | 'deepens' | 'contradicts' | 'source' | 'example';
export const LINK_TYPES: LinkType[] = ['related', 'deepens', 'contradicts', 'source', 'example'];
export type DerivedKind = 'title' | 'summary' | 'ocr' | 'doc_text' | 'transcript' | 'page_title' | 'page_text' | 'page_image' | 'page_html';
export type JobKind = 'fetch_page' | 'ocr' | 'doc_text' | 'transcribe' | 'suggest' | 'ai_enrich' | 'embed';

interface Meta { id: string; created_at: number; updated_at: number; deleted_at: number | null; actor_kind: Actor['kind']; actor_id: string; model: string | null }
export interface Note extends Meta {
  rid: number; kind: NoteKind; title: string | null; body: string; blocks: string; source_url: string | null; source_key: string | null; source_app: string | null;
  category_id: string | null; private: 0 | 1; pinned: 0 | 1; pending: 0 | 1; verify?: 1 | null;
}
export interface Attachment extends Meta { note_id: string; name: string; mime: string; size: number; sha256: string; width: number | null; height: number | null; duration: number | null; position: number }
export interface Derived extends Meta { note_id: string; attachment_id: string | null; kind: DerivedKind; value: string }
export interface Category extends Meta { name: string; color: string; icon: string; private: 0 | 1; position: number }
export interface Link extends Meta { from_id: string; to_id: string; type: LinkType; from_anchor: string | null; to_anchor: string | null; remark: string | null }
export type SuggestionKind = 'category' | 'new_category' | 'tag' | 'link' | 'title' | 'summary' | 'note' | 'question' | 'remark';
/** Proposte nate da una richiesta all'AI: si controllano nella loro schermata, non in «Da smistare». */
export type BridgeKind = SuggestionKind | 'topic' | 'study_note' | 'explain' | 'grade' | 'feedback';
export interface Suggestion extends Meta { note_id: string; request_id?: string | null; kind: SuggestionKind; dedupe: string; payload: string; reason: string | null; confidence: number; status: 'pending' | 'accepted' | 'rejected' }
export interface Job { id: string; note_id: string; target: string; kind: JobKind; status: 'queued' | 'running' | 'done' | 'failed' | 'waiting'; attempts: number; next_at: number; error: string | null }
export interface Conflict { id: string; entity: string; entity_id: string; note_id: string | null; field: string; kept: string | null; lost: string | null; lost_actor: string; lost_device: string; at: number }

export interface Card {
  id: string; kind: NoteKind; title: string; excerpt: string; created_at: number; updated_at: number; deleted_at: number | null; category_id: string | null;
  private: 0 | 1; pinned: 0 | 1; pending: 0 | 1; verify: 1 | null; source_url: string | null; thumb: string | null; thumb_mime: string | null; page_image: string | null; attachments: number; first_name: string | null;
  tags: string[]; busy: number; failed: number;
}
export interface NewAttachment { name: string; mime: string; size: number; sha256: string; width?: number | null; height?: number | null; duration?: number | null }
export interface NewNote {
  id?: string; body?: string; title?: string | null; kind?: NoteKind; source_url?: string | null; source_app?: string | null; category_id?: string | null;
  tags?: string[]; attachments?: NewAttachment[]; private?: boolean; created_at?: number; pending?: boolean; verify?: boolean;
}
export interface Filters { kind?: NoteKind; category?: string | 'none'; tag?: string; from?: number; to?: number; source?: string; actor?: Actor['kind']; trashed?: boolean; isolated?: boolean }
export interface Hit { card: Card; score: number; snippet: Snippet | null; where: 'title' | 'tags' | 'body' | 'extra' | 'meaning' }

const TITLE = `COALESCE(n.title, (SELECT value FROM derived d WHERE d.note_id = n.id AND d.kind = 'title' AND d.deleted_at IS NULL LIMIT 1),
  (SELECT value FROM derived d WHERE d.note_id = n.id AND d.kind = 'page_title' AND d.deleted_at IS NULL LIMIT 1))`;
const CARD = `SELECT n.id, n.kind, n.created_at, n.updated_at, n.deleted_at, n.category_id, n.private, n.pinned, n.pending, n.verify, n.source_url, ${TITLE} AS title, substr(n.body, 1, 700) AS body,
  (SELECT a.sha256 FROM attachments a WHERE a.note_id = n.id AND a.deleted_at IS NULL AND a.mime LIKE 'image/%' ORDER BY a.position LIMIT 1) AS thumb,
  (SELECT a.mime FROM attachments a WHERE a.note_id = n.id AND a.deleted_at IS NULL AND a.mime LIKE 'image/%' ORDER BY a.position LIMIT 1) AS thumb_mime,
  (SELECT value FROM derived d WHERE d.note_id = n.id AND d.kind = 'page_image' AND d.deleted_at IS NULL LIMIT 1) AS page_image,
  (SELECT count(*) FROM attachments a WHERE a.note_id = n.id AND a.deleted_at IS NULL) AS attachments,
  (SELECT a.name FROM attachments a WHERE a.note_id = n.id AND a.deleted_at IS NULL ORDER BY a.position LIMIT 1) AS first_name,
  (SELECT substr(value, 1, 300) FROM derived d WHERE d.note_id = n.id AND d.kind IN ('summary','page_text','transcript','ocr','doc_text') AND d.deleted_at IS NULL ORDER BY d.kind = 'summary' DESC LIMIT 1) AS extra,
  (SELECT group_concat(name, char(31)) FROM tags t WHERE t.note_id = n.id AND t.deleted_at IS NULL) AS tags,
  (SELECT count(*) FROM jobs j WHERE j.note_id = n.id AND j.status IN ('queued','running') AND j.kind NOT IN ('suggest','embed','ai_enrich')) AS busy,
  (SELECT count(*) FROM jobs j WHERE j.note_id = n.id AND j.status = 'failed') AS failed
  FROM notes n`;
type CardRow = Omit<Card, 'title' | 'excerpt' | 'tags'> & { title: string | null; body: string; extra: string | null; tags: string | null };

function toCard({ body, extra, tags, title, ...r }: CardRow): Card {
  const fromBody = title === null ? firstLine(body) : '';
  const name = title ?? (fromBody || r.source_url?.replace(/^https?:\/\/(www\.)?/, '') || r.first_name || '');
  // L'anteprima continua da dove finisce il titolo, senza ripeterlo e senza segni di formattazione.
  let rest = plain(body).trim();
  const lines = rest.split('\n'), head = lines[0]!.trim(), cut = fromBody.endsWith('…') && head.startsWith(fromBody.slice(0, -1));
  if (cut) rest = '…' + [head.slice(fromBody.length - 1).trim(), ...lines.slice(1)].join('\n'); else if (fromBody || head === name) rest = lines.slice(1).join('\n').trim();
  if (rest === r.source_url) rest = '';
  return { ...r, title: name, excerpt: (rest || extra || '').replace(/\s+/g, ' ').slice(0, 260), tags: tags ? tags.split('\u001f') : [] };
}
const kindOf = (n: NewNote): NoteKind => {
  if (n.kind) return n.kind;
  const m = n.attachments?.[0]?.mime;
  if (m) return m.startsWith('image/') ? 'image' : m.startsWith('audio/') ? 'audio' : m.startsWith('video/') ? 'video' : 'file';
  const url = n.source_url ?? findUrl(n.body ?? '');
  return url && (n.body ?? '').trim().length <= url.length + 200 ? 'link' : 'text';
};
const IMG = /^image\//;
const DOC = /pdf|text\/|json|xml|markdown|wordprocessingml|presentationml|spreadsheetml|opendocument|epub/;

export class Archive {
  readonly store: Store;
  readonly study: Study = new Study(this);
  private flushing: Promise<void> | null = null;
  private constructor(readonly db: SqlDriver, clock: Clock, readonly now: () => number) { this.store = new Store(db, clock, now); }

  static async open(db: SqlDriver, now: () => number = Date.now): Promise<Archive> {
    await migrate(db);
    let device = (await db.query<{ value: string }>(`SELECT value FROM settings WHERE key = 'device_id'`))[0]?.value;
    if (!device) { device = uuid().slice(0, 8); await db.batch([{ sql: `INSERT INTO settings(key,value) VALUES ('device_id',?)`, params: [device] }]); }
    const clock = new Clock(device, now);
    const last = (await db.query<{ h: string | null }>(`SELECT max(hlc) AS h FROM events`))[0]?.h;
    if (last) clock.observe(last);
    // Un lavoro rimasto "in corso" significa che l'app è stata chiusa: si riprende.
    await db.batch([{ sql: `UPDATE jobs SET status = 'queued' WHERE status = 'running'` }]);
    return new Archive(db, clock, now);
  }

  // ---------- impostazioni locali
  async setting<T>(key: string, fallback: T): Promise<T> {
    const r = (await this.db.query<{ value: string }>(`SELECT value FROM settings WHERE key = ?`, [key]))[0];
    if (!r) return fallback;
    try { return JSON.parse(r.value) as T; } catch { return fallback; }
  }
  async setSetting(key: string, value: unknown): Promise<void> {
    await this.db.batch([{ sql: `INSERT INTO settings(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`, params: [key, JSON.stringify(value)] }]);
  }

  // ---------- note
  async createNote(n: NewNote, actor: Actor = ME): Promise<string> {
    const id = n.id ?? uuid();
    const body = n.body ?? '';
    const url = n.source_url ?? findUrl(body);
    const kind = kindOf(n);
    const at = n.created_at;
    const changes: Change[] = [{
      entity: 'notes', id, create: true, at,
      patch: {
        kind, title: n.title?.trim() || null, body, blocks: JSON.stringify(reblock(body)), source_url: url, source_key: url ? canonicalUrl(url) : null,
        source_app: n.source_app ?? null, category_id: n.category_id ?? null, private: n.private ? 1 : 0, pinned: 0, pending: n.pending ? 1 : 0, ...(n.verify ? { verify: 1 } : {}),
      },
    }];
    for (const name of cleanTags(n.tags ?? [])) changes.push({ entity: 'tags', create: true, at, patch: { note_id: id, name } });
    const jobs: Stmt[] = [];
    if (url) jobs.push(this.jobStmt(id, 'fetch_page'));
    n.attachments?.forEach((a, position) => {
      const aid = uuid();
      changes.push({ entity: 'attachments', id: aid, create: true, at, patch: { note_id: id, name: a.name, mime: a.mime, size: a.size, sha256: a.sha256, width: a.width ?? null, height: a.height ?? null, duration: a.duration ?? null, position } });
      const k = jobFor(a.mime);
      if (k) jobs.push(this.jobStmt(id, k, aid));
    });
    jobs.push(this.jobStmt(id, 'suggest'), this.jobStmt(id, 'ai_enrich'), this.jobStmt(id, 'embed'));
    await this.store.mutate(changes, actor, jobs);
    return id;
  }
  // Leggere una nota, calcolare che cosa cambia e scriverlo è un'operazione sola: due di fila non si pestano i piedi.
  private turn: Promise<unknown> = Promise.resolve();
  serial<T>(fn: () => Promise<T>): Promise<T> { const p = this.turn.then(fn, fn); this.turn = p.catch(() => undefined); return p; }
  updateNote(id: string, patch: Parameters<Archive['change']>[1], actor: Actor = ME): Promise<void> { return this.serial(() => this.change(id, patch, actor)); }
  /**
   * Salva una modifica cominciata su `was`. Ciò che non è stato toccato non si scrive. Se nel frattempo il testo è cambiato
   * altrove, vale quello appena scritto e l'altra versione resta visibile sulla nota, da scegliere.
   */
  saveEdit(id: string, was: { title: string; body: string }, next: { title: string; body: string }): Promise<void> {
    return this.serial(async () => {
      const n = await this.note(id), patch: { title?: string; body?: string } = {};
      if (!n) return;
      if (next.title !== was.title) patch.title = next.title;
      if (next.body !== was.body && next.body !== n.body) patch.body = next.body;
      if (!Object.keys(patch).length) return;
      await this.change(id, patch, ME);
      if (patch.body === undefined || n.body === was.body) return;
      await this.db.batch([{ sql: `INSERT INTO conflicts(id,entity,entity_id,note_id,field,kept,lost,lost_actor,lost_device,at) VALUES (?,'notes',?,?,'body',?,?,?,?,?)`, params: [uuid(), id, id, next.body, n.body, 'user', this.store.clock.device, this.now()] }]);
      this.store.notify();
    });
  }
  /** Spunta o libera una casella `[ ]` nel testo com'è adesso, non com'era sullo schermo. */
  setCheck(id: string, at: number, on: boolean): Promise<void> {
    return this.serial(async () => {
      const b = (await this.note(id))?.body;
      if (b && /^\[[ xX]\]$/.test(b.slice(at - 1, at + 2))) await this.change(id, { body: b.slice(0, at) + (on ? 'x' : ' ') + b.slice(at + 1) }, ME);
    });
  }
  private async change(id: string, patch: { title?: string | null; body?: string; category_id?: string | null; private?: boolean; pinned?: boolean; pending?: boolean }, actor: Actor): Promise<void> {
    const p: Record<string, SqlValue> = {};
    const extra: Stmt[] = [], more: Change[] = [];
    if (patch.title !== undefined) p.title = patch.title?.trim() || null;
    if (patch.category_id !== undefined) p.category_id = patch.category_id;
    for (const k of ['private', 'pinned', 'pending'] as const) if (patch[k] !== undefined) p[k] = patch[k] ? 1 : 0;
    if (patch.body !== undefined) {
      const n = await this.note(id);
      if (!n) return;
      p.body = patch.body;
      const blocks = reblock(patch.body, n.body, JSON.parse(n.blocks) as Block[]);
      p.blocks = JSON.stringify(blocks);
      if (patch.body !== n.body && (actor.kind === 'user' || actor.kind === 'system')) more.push(...(await this.study.fromText(id, patch.body, blocks)));
      extra.push(this.jobStmt(id, 'suggest'), this.jobStmt(id, 'embed'));
    }
    await this.store.mutate([{ entity: 'notes', id, patch: p }, ...more], actor, extra);
  }
  /** Torna indietro da una modifica della cronologia e riallinea le domande al testo ritrovato. */
  async undo(eventId: string): Promise<void> {
    await this.store.undo(eventId);
    const e = (await this.db.query<{ entity: string; entity_id: string }>(`SELECT entity, entity_id FROM events WHERE id = ?`, [eventId]))[0];
    if (e?.entity === 'notes') await this.study.align(e.entity_id);
  }
  async addAttachments(noteId: string, list: NewAttachment[]): Promise<void> {
    const n = (await this.attachments(noteId)).length;
    const jobs: Stmt[] = [];
    const changes = list.map((a, i): Change => {
      const id = uuid();
      const k = jobFor(a.mime);
      if (k) jobs.push(this.jobStmt(noteId, k, id));
      return { entity: 'attachments', id, create: true, patch: { note_id: noteId, name: a.name, mime: a.mime, size: a.size, sha256: a.sha256, width: a.width ?? null, height: a.height ?? null, duration: a.duration ?? null, position: n + i } };
    });
    await this.store.mutate(changes, ME, jobs);
  }
  note(id: string): Promise<Note | undefined> { return this.store.get<Note>('notes', id); }
  attachments(noteId: string): Promise<Attachment[]> { return this.db.query<Attachment>(`SELECT * FROM attachments WHERE note_id = ? AND deleted_at IS NULL ORDER BY position`, [noteId]); }
  derived(noteId: string): Promise<Derived[]> { return this.db.query<Derived>(`SELECT * FROM derived WHERE note_id = ? AND deleted_at IS NULL ORDER BY rid`, [noteId]); }
  async card(id: string): Promise<Card | undefined> { return (await this.cards([id]))[0]; }
  async cards(ids: string[]): Promise<Card[]> {
    const out = new Map<string, Card>();
    for (let i = 0; i < ids.length; i += 90) {
      const part = ids.slice(i, i + 90);
      for (const r of await this.db.query<CardRow>(`${CARD} WHERE n.id IN (${part.map(() => '?').join(',')})`, part)) out.set(r.id, toCard(r));
    }
    return ids.map((i) => out.get(i)).filter((c): c is Card => !!c);
  }
  async list(f: Filters = {}, limit = 40, before?: { at: number; id: string }): Promise<Card[]> {
    const w = where(f);
    if (before) { w.sql += ` AND (n.created_at < ? OR (n.created_at = ? AND n.id < ?))`; w.params.push(before.at, before.at, before.id); }
    return (await this.db.query<CardRow>(`${CARD} WHERE ${w.sql} ORDER BY n.created_at DESC, n.id DESC LIMIT ?`, [...w.params, limit])).map(toCard);
  }
  async pinned(): Promise<Card[]> { return (await this.db.query<CardRow>(`${CARD} WHERE n.deleted_at IS NULL AND n.pinned = 1 AND n.pending = 0 ORDER BY n.updated_at DESC LIMIT 20`)).map(toCard); }
  async counts(): Promise<{ notes: number; trashed: number; review: number }> {
    return (await this.db.query<{ notes: number; trashed: number; review: number }>(`SELECT (SELECT count(*) FROM notes WHERE deleted_at IS NULL AND pending = 0) AS notes,
      (SELECT count(*) FROM notes WHERE deleted_at IS NOT NULL) AS trashed, (SELECT count(*) FROM suggestions s JOIN notes n ON n.id = s.note_id WHERE s.status = 'pending' AND s.request_id IS NULL AND s.deleted_at IS NULL AND n.deleted_at IS NULL)
      + (SELECT count(*) FROM notes WHERE pending = 1 AND deleted_at IS NULL) AS review`))[0]!;
  }
  /** Stesso link o stesso file già presente: si avvisa, non si blocca. */
  async duplicates(q: { url?: string | null; sha256?: string[]; not?: string }): Promise<Card[]> {
    const ids = new Set<string>();
    if (q.url) for (const r of await this.db.query<{ id: string }>(`SELECT id FROM notes WHERE source_key = ? AND deleted_at IS NULL`, [canonicalUrl(q.url)])) ids.add(r.id);
    for (const h of q.sha256 ?? []) for (const r of await this.db.query<{ id: string }>(`SELECT DISTINCT a.note_id AS id FROM attachments a JOIN notes n ON n.id = a.note_id WHERE a.sha256 = ? AND a.deleted_at IS NULL AND n.deleted_at IS NULL`, [h])) ids.add(r.id);
    if (q.not) ids.delete(q.not);
    return this.cards([...ids]);
  }
  async isPrivate(id: string): Promise<boolean> {
    return !!(await this.db.query<{ p: number }>(`SELECT (n.private OR COALESCE(c.private, 0)) AS p FROM notes n LEFT JOIN categories c ON c.id = n.category_id WHERE n.id = ?`, [id]))[0]?.p;
  }

  // ---------- cestino
  trash(ids: string[], actor: Actor = ME) { return this.store.mutate(ids.map((id) => ({ entity: 'notes', id, patch: { deleted_at: this.now() } })), actor); }
  restore(ids: string[]) { return this.store.mutate(ids.map((id) => ({ entity: 'notes', id, patch: { deleted_at: null } }))); }
  async emptyTrash(olderThanDays = 0): Promise<number> {
    const rows = await this.db.query<{ id: string }>(`SELECT id FROM notes WHERE deleted_at IS NOT NULL AND deleted_at <= ?`, [this.now() - olderThanDays * 86_400_000]);
    // Il codice nato da una nota privata resta privato anche quando la nota non c'è più a dirlo.
    const labs = await this.db.query<{ id: string; extra: string | null }>(`SELECT l.id, l.extra FROM labs l JOIN notes n ON n.id = l.from_note LEFT JOIN categories c ON c.id = n.category_id WHERE n.id IN (SELECT value FROM json_each(?)) AND (n.private = 1 OR coalesce(c.private, 0) = 1)`, [JSON.stringify(rows.map((r) => r.id))]);
    if (labs.length) await this.store.mutate(labs.map((l) => ({ entity: 'labs' as const, id: l.id, patch: { extra: JSON.stringify({ ...(JSON.parse(l.extra ?? '{}') as object), hidden: 1 }) } })), SYSTEM);
    for (const r of rows) await this.store.purge(r.id, SYSTEM);
    return rows.length;
  }
  /** Impronte dei file ancora usati, comprese le note nel cestino. */
  async liveFiles(): Promise<Set<string>> {
    const a = await this.db.query<{ h: string }>(`SELECT DISTINCT sha256 AS h FROM attachments UNION SELECT DISTINCT value FROM derived WHERE kind = 'page_image'`);
    return new Set(a.map((r) => r.h));
  }

  // ---------- livello derivato
  /** Scrive un'elaborazione; se la persona ha già corretto quel dato, la sua versione resta. */
  async setDerived(noteId: string, kind: DerivedKind, value: string, actor: Actor = SYSTEM, attachmentId: string | null = null): Promise<void> {
    const old = (await this.db.query<Derived>(`SELECT * FROM derived WHERE note_id = ? AND kind = ? AND attachment_id IS ? ORDER BY rid DESC LIMIT 1`, [noteId, kind, attachmentId]))[0];
    if (old && actor.kind !== 'user') {
      const last = (await this.db.query<{ actor_kind: string }>(`SELECT actor_kind FROM events WHERE entity = 'derived' AND entity_id = ? ORDER BY hlc DESC LIMIT 1`, [old.id]))[0];
      if (last?.actor_kind === 'user') return;
    }
    if (old) await this.store.mutate([{ entity: 'derived', id: old.id, patch: { value, deleted_at: null } }], actor);
    else await this.store.mutate([{ entity: 'derived', patch: { note_id: noteId, attachment_id: attachmentId, kind, value } }], actor);
  }
  removeDerived(id: string) { return this.store.mutate([{ entity: 'derived', id, patch: { deleted_at: this.now() } }]); }

  // ---------- categorie e tag
  categories(): Promise<(Category & { count: number })[]> {
    return this.db.query(`SELECT c.*, (SELECT count(*) FROM notes n WHERE n.category_id = c.id AND n.deleted_at IS NULL AND n.pending = 0) AS count FROM categories c WHERE c.deleted_at IS NULL ORDER BY c.position, c.created_at`);
  }
  async createCategory(c: { name: string; color: string; icon: string; private?: boolean }, actor: Actor = ME): Promise<string> {
    const same = (await this.categories()).find((x) => fold(x.name) === fold(c.name.trim()));
    if (same) return same.id;
    const pos = (await this.db.query<{ p: number | null }>(`SELECT max(position) AS p FROM categories`))[0]?.p ?? -1;
    return (await this.store.mutate([{ entity: 'categories', patch: { name: c.name.trim(), color: c.color, icon: c.icon, private: c.private ? 1 : 0, position: pos + 1 } }], actor))[0]!;
  }
  updateCategory(id: string, patch: { name?: string; color?: string; icon?: string; private?: 0 | 1; position?: number }) { return this.store.mutate([{ entity: 'categories', id, patch }]); }
  /** Unisce o elimina una categoria: le note restano sempre, spostate o senza categoria. */
  async removeCategory(id: string, mergeInto: string | null = null): Promise<void> {
    const notes = await this.db.query<{ id: string }>(`SELECT id FROM notes WHERE category_id = ?`, [id]);
    const courses = await this.db.query<{ id: string }>(`SELECT id FROM courses WHERE category_id = ?`, [id]);
    await this.store.mutate([...notes.map((n): Change => ({ entity: 'notes', id: n.id, patch: { category_id: mergeInto } })), ...courses.map((c): Change => ({ entity: 'courses', id: c.id, patch: { category_id: mergeInto } })), { entity: 'categories', id, patch: { deleted_at: this.now() } }]);
  }
  tags(): Promise<{ name: string; count: number }[]> {
    return this.db.query(`SELECT t.name, count(*) AS count FROM tags t JOIN notes n ON n.id = t.note_id WHERE t.deleted_at IS NULL AND n.deleted_at IS NULL GROUP BY t.name ORDER BY count DESC, t.name`);
  }
  noteTags(id: string): Promise<{ id: string; name: string }[]> { return this.db.query(`SELECT id, name FROM tags WHERE note_id = ? AND deleted_at IS NULL ORDER BY rid`, [id]); }
  async setTags(noteId: string, names: string[], actor: Actor = ME): Promise<void> {
    const want = cleanTags(names);
    const have = await this.noteTags(noteId);
    const changes: Change[] = [];
    for (const t of have) if (!want.includes(t.name)) changes.push({ entity: 'tags', id: t.id, patch: { deleted_at: this.now() } });
    for (const name of want) if (!have.some((t) => t.name === name)) changes.push({ entity: 'tags', patch: { note_id: noteId, name } });
    if (changes.length) await this.store.mutate(changes, actor);
  }

  // ---------- collegamenti
  async link(from: string, to: string, o: { type?: LinkType; fromRange?: [number, number]; toRange?: [number, number]; remark?: string } = {}, actor: Actor = ME): Promise<string | null> {
    if (from === to) return null;
    const type = o.type ?? 'related';
    if (!o.fromRange && !o.toRange) {
      const same = (await this.db.query<{ id: string }>(`SELECT id FROM links WHERE deleted_at IS NULL AND type = ? AND from_anchor IS NULL AND to_anchor IS NULL AND ((from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?))`, [type, from, to, to, from]))[0];
      if (same) return same.id;
    }
    const anchor = async (id: string, r?: [number, number]) => {
      if (!r) return null;
      const n = await this.note(id);
      return n ? JSON.stringify(makeAnchor(n.body, JSON.parse(n.blocks) as Block[], r[0], r[1])) : null;
    };
    return (await this.store.mutate([{ entity: 'links', patch: { from_id: from, to_id: to, type, from_anchor: await anchor(from, o.fromRange), to_anchor: await anchor(to, o.toRange), remark: o.remark ?? null } }], actor))[0]!;
  }
  updateLink(id: string, patch: { type?: LinkType; remark?: string | null }) { return this.store.mutate([{ entity: 'links', id, patch }]); }
  unlink(id: string) { return this.store.mutate([{ entity: 'links', id, patch: { deleted_at: this.now() } }]); }
  async linksOf(id: string): Promise<{ link: Link; other: Card; outgoing: boolean; here: (Resolved & { quote: string }) | null; there: (Resolved & { quote: string }) | null }[]> {
    const links = await this.db.query<Link>(`SELECT l.* FROM links l WHERE (l.from_id = ?1 OR l.to_id = ?1) AND l.deleted_at IS NULL ORDER BY l.created_at DESC`, [id]);
    const cards = new Map((await this.cards([...new Set(links.map((l) => (l.from_id === id ? l.to_id : l.from_id)))])).map((c) => [c.id, c]));
    const out = [];
    const res = async (noteId: string, a: string | null) => {
      if (!a) return null;
      const n = await this.note(noteId);
      const anchor = JSON.parse(a) as Anchor;
      return { quote: anchor.quote, ...(n ? resolveAnchor(n.body, JSON.parse(n.blocks) as Block[], anchor) : { state: 'lost' as const }) };
    };
    for (const l of links) {
      const outgoing = l.from_id === id;
      const other = cards.get(outgoing ? l.to_id : l.from_id);
      if (!other || other.deleted_at) continue;
      out.push({ link: l, other, outgoing, here: await res(id, outgoing ? l.from_anchor : l.to_anchor), there: await res(other.id, outgoing ? l.to_anchor : l.from_anchor) });
    }
    return out;
  }
  allLinks(): Promise<{ id: string; from_id: string; to_id: string; type: LinkType }[]> {
    return this.db.query(`SELECT l.id, l.from_id, l.to_id, l.type FROM links l JOIN notes a ON a.id = l.from_id JOIN notes b ON b.id = l.to_id WHERE l.deleted_at IS NULL AND a.deleted_at IS NULL AND b.deleted_at IS NULL AND a.pending = 0 AND b.pending = 0`);
  }

  // ---------- `[[collegamenti]]` scritti nel testo
  /** Le note a cui portano questi titoli. Vale il titolo di oggi, poi quelli avuti in passato: rinominare non rompe nulla. */
  async resolveNames(titles: string[]): Promise<Map<string, string>> {
    await this.flushIndex();
    const keys = [...new Set(titles.map(nameKey))], out = new Map<string, string>();
    const rows = await this.db.query<{ key: string; id: string }>(`SELECT m.key, m.note_id AS id FROM names m JOIN notes n ON n.id = m.note_id AND n.deleted_at IS NULL AND n.pending = 0 WHERE m.key IN (SELECT value FROM json_each(?)) ORDER BY m.rank, n.created_at, n.id`, [JSON.stringify(keys)]);
    const best = new Map<string, string>();
    for (const r of rows) if (!best.has(r.key)) best.set(r.key, r.id);
    for (const x of titles) { const id = best.get(nameKey(x)); if (id) out.set(x, id); }
    return out;
  }
  /** Coppie di note unite da un `[[collegamento]]`. */
  async mentions(noteId?: string): Promise<{ from_id: string; to_id: string }[]> {
    await this.flushIndex();
    const rows = await this.db.query<{ from_id: string; key: string; to_id: string }>(`SELECT m.note_id AS from_id, m.key, k.note_id AS to_id FROM mentions m JOIN notes f ON f.id = m.note_id AND f.deleted_at IS NULL AND f.pending = 0
      JOIN names k ON k.key = m.key JOIN notes n ON n.id = k.note_id AND n.deleted_at IS NULL AND n.pending = 0 ${noteId ? 'WHERE m.note_id = ?1 OR m.key IN (SELECT key FROM names WHERE note_id = ?1)' : ''} ORDER BY k.rank, n.created_at, n.id`, noteId ? [noteId] : []);
    const seen = new Set<string>(), pairs = new Map<string, { from_id: string; to_id: string }>();
    for (const r of rows) { const k = `${r.from_id}|${r.key}`; if (seen.has(k)) continue; seen.add(k); if (r.from_id !== r.to_id) pairs.set(`${r.from_id}|${r.to_id}`, { from_id: r.from_id, to_id: r.to_id }); }
    return [...pairs.values()];
  }
  /** Note che citano questa, con la riga in cui lo fanno. */
  async citedBy(id: string): Promise<{ card: Card; line: string }[]> {
    const from = (await this.mentions(id)).filter((m) => m.to_id === id).map((m) => m.from_id);
    if (!from.length) return [];
    const keys = new Set((await this.db.query<{ key: string }>(`SELECT key FROM names WHERE note_id = ?`, [id])).map((r) => r.key)), texts = await this.texts(from);
    return (await this.cards(from)).map((card) => {
      const body = texts.get(card.id)!.body, l = noteLinks(body).find((x) => keys.has(nameKey(x.target)));
      return { card, line: l ? plain(body.slice(body.lastIndexOf('\n', l.start) + 1, (body.indexOf('\n', l.end) + 1 || body.length + 1) - 1)).trim().slice(0, 240) : '' };
    });
  }
  /** Titoli da proporre mentre si scrive `[[`. */
  async titles(q: string, not = '', limit = 6): Promise<Card[]> {
    await this.flushIndex();
    const key = nameKey(q), esc = key.replace(/[%_\\]/g, '\\$&');
    const r = await this.db.query<{ id: string }>(key ? `SELECT n.id FROM names m JOIN notes n ON n.id = m.note_id WHERE m.key LIKE ?1 ESCAPE '\\' AND n.id <> ?3 AND n.deleted_at IS NULL AND n.pending = 0 GROUP BY n.id ORDER BY min(m.key NOT LIKE ?2 ESCAPE '\\'), min(m.rank), min(length(m.key)), n.updated_at DESC LIMIT ?4`
      : `SELECT id FROM notes WHERE ?1 = ?1 AND ?2 = ?2 AND id <> ?3 AND deleted_at IS NULL AND pending = 0 ORDER BY updated_at DESC LIMIT ?4`, [`%${esc}%`, `${esc}%`, not, limit]);
    return this.cards(r.map((x) => x.id));
  }

  // ---------- suggerimenti
  /** Registra una proposta, ma mai una già rifiutata o già presente. */
  async suggest(s: { note_id: string; kind: SuggestionKind; payload: Record<string, unknown>; reason?: string; confidence?: number }, actor: Actor = SYSTEM): Promise<string | null> {
    const dedupe = dedupeKey(s.note_id, s.kind, s.payload);
    if ((await this.db.query(`SELECT 1 FROM suggestions WHERE dedupe = ? AND deleted_at IS NULL LIMIT 1`, [dedupe])).length) return null;
    return (await this.store.mutate([{ entity: 'suggestions', patch: { note_id: s.note_id, kind: s.kind, dedupe, payload: JSON.stringify(s.payload), reason: s.reason ?? null, confidence: s.confidence ?? 0.5, status: 'pending' } }], actor))[0]!;
  }
  suggestions(noteId?: string, limit = 100): Promise<Suggestion[]> {
    return this.db.query(`SELECT s.* FROM suggestions s JOIN notes n ON n.id = s.note_id WHERE s.status = 'pending' AND s.request_id IS NULL AND s.deleted_at IS NULL AND n.deleted_at IS NULL ${noteId ? 'AND s.note_id = ?' : ''} ORDER BY n.created_at DESC, s.confidence DESC LIMIT ?`, noteId ? [noteId, limit] : [limit]);
  }
  suggestedLinks(): Promise<{ id: string; note_id: string; payload: string; reason: string | null; confidence: number }[]> {
    return this.db.query(`SELECT s.id, s.note_id, s.payload, s.reason, s.confidence FROM suggestions s JOIN notes n ON n.id = s.note_id WHERE s.kind = 'link' AND s.status = 'pending' AND s.deleted_at IS NULL AND n.deleted_at IS NULL`);
  }
  private readonly deciding = new Set<string>();
  /** Due tocchi veloci valgono uno solo. */
  async accept(id: string, override?: Record<string, unknown>): Promise<void> {
    if (this.deciding.has(id)) return;
    this.deciding.add(id);
    try { await this.settle(id, override); } finally { this.deciding.delete(id); }
  }
  private async settle(id: string, override?: Record<string, unknown>): Promise<void> {
    const s = await this.store.get<Suggestion>('suggestions', id);
    if (!s || s.status !== 'pending') return;
    const p = { ...(JSON.parse(s.payload) as Record<string, string>), ...override } as Record<string, string>;
    const by: Actor = { ...ME, source: `suggestion:${id}` };
    if (s.kind === 'category') await this.updateNote(s.note_id, { category_id: p.category_id! }, by);
    if (s.kind === 'new_category') await this.updateNote(s.note_id, { category_id: await this.createCategory({ name: p.name!, color: p.color ?? 'red', icon: p.icon ?? 'tag' }, by) }, by);
    if (s.kind === 'tag') await this.setTags(s.note_id, [...(await this.noteTags(s.note_id)).map((t) => t.name), p.name!], by);
    if (s.kind === 'link') await this.link(s.note_id, p.to!, { type: (p.type as LinkType) ?? 'related', remark: s.reason ?? undefined }, by);
    if (s.kind === 'title' || s.kind === 'summary') await this.setDerived(s.note_id, s.kind, p.value!, { kind: s.actor_kind, id: s.actor_id, model: s.model, source: `suggestion:${id}` });
    if (s.kind === 'question') {
      const q = readQuestion(p), n = await this.note(s.note_id), topic = p.topic ?? (await this.study.topicsOf(s.note_id)).find((t) => !t.archived)?.id;
      if (!n) return;
      if (typeof q === 'string') throw new Error('QUESTION_INCOMPLETE');
      if (!topic) throw new Error('NO_PLACE');
      // L'argomento l'ha scelto la persona: annullare la domanda non toglie la nota, che può averne altre.
      if (p.topic) await this.study.putNotes(topic, [s.note_id]);
      await this.study.addQuestion({ note_id: s.note_id, topic_id: topic, ...q.draft, range: (q.quote && findQuote(n.body, q.quote)) || undefined, verify: 1 }, by.source ?? undefined);
    }
    if (s.kind === 'note') await this.updateNote(s.note_id, { body: `${(await this.note(s.note_id))!.body}\n\n${p.value}`.trim() }, by);
    await this.store.mutate([{ entity: 'suggestions', id, patch: { status: 'accepted' } }], by);
    // Scelta la categoria, le proposte alternative per la stessa nota non servono più.
    if (s.kind === 'category' || s.kind === 'new_category') {
      const rest = await this.db.query<{ id: string }>(`SELECT id FROM suggestions WHERE note_id = ? AND kind IN ('category','new_category') AND status = 'pending' AND deleted_at IS NULL`, [s.note_id]);
      if (rest.length) await this.store.mutate(rest.map((r) => ({ entity: 'suggestions', id: r.id, patch: { deleted_at: this.now() } })), SYSTEM);
    }
  }
  /** Torna indietro da una decisione: annulla tutto ciò che l'accettazione aveva cambiato. */
  async undecide(id: string): Promise<void> {
    const ev = await this.db.query<{ id: string }>(`SELECT id FROM events WHERE source = ? ORDER BY hlc DESC`, [`suggestion:${id}`]);
    for (const e of ev) await this.store.undo(e.id);
    await this.store.mutate([{ entity: 'suggestions', id, patch: { status: 'pending', deleted_at: null } }]);
  }
  reject(id: string) { return this.store.mutate([{ entity: 'suggestions', id, patch: { status: 'rejected' } }]); }

  // ---------- conflitti
  conflicts(noteId?: string): Promise<Conflict[]> { return this.db.query(`SELECT * FROM conflicts WHERE resolved = 0 ${noteId ? 'AND note_id = ?' : ''} ORDER BY at DESC`, noteId ? [noteId] : []); }
  async resolveConflict(id: string, choice: 'kept' | 'lost' | 'both'): Promise<void> {
    const c = (await this.db.query<Conflict>(`SELECT * FROM conflicts WHERE id = ?`, [id]))[0];
    if (!c) return;
    const value = choice === 'lost' ? c.lost : choice === 'both' ? `${(c.entity === 'notes' && c.field === 'body' ? (await this.note(c.entity_id))?.body : null) ?? c.kept ?? ''}\n\n———\n\n${c.lost ?? ''}` : c.kept;
    if (c.entity === 'questions' && c.field === 'extra') {
      // I dettagli di una domanda sono dati, non testo: due versioni non si uniscono, e domanda e risposta li seguono.
      const q = await this.store.get<{ kind: Draft['kind']; prompt: string; answer: string }>('questions', c.entity_id);
      if (q && choice === 'lost') await this.store.mutate([{ entity: 'questions', id: c.entity_id, patch: compose({ kind: q.kind, prompt: q.prompt, answer: q.answer, extra: readExtra(c.lost) }) ?? { extra: c.lost } }]);
    } else if (choice !== 'kept') {
      if (c.entity === 'notes') await this.updateNote(c.entity_id, c.field === 'body' ? { body: value ?? '' } : { title: value });
      else await this.store.mutate([{ entity: c.entity as 'derived', id: c.entity_id, patch: { [c.field]: value } }]);
    }
    await this.db.batch([{ sql: `UPDATE conflicts SET resolved = 1 WHERE id = ?`, params: [id] }]);
    this.store.notify();
  }

  // ---------- coda
  jobStmt(noteId: string, kind: JobKind, target = ''): Stmt {
    const t = this.now();
    return {
      sql: `INSERT INTO jobs(id,note_id,target,kind,created_at,updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT(note_id,target,kind) DO UPDATE SET status = 'queued', attempts = 0, next_at = 0, error = NULL, updated_at = excluded.updated_at`,
      params: [uuid(), noteId, target, kind, t, t],
    };
  }
  enqueue(noteId: string, kind: JobKind, target = '') { return this.db.batch([this.jobStmt(noteId, kind, target)]).then(() => this.store.notify()); }
  jobs(noteId?: string): Promise<Job[]> { return this.db.query(`SELECT * FROM jobs WHERE ${noteId ? 'note_id = ? AND' : ''} status <> 'done' ORDER BY updated_at DESC LIMIT 200`, noteId ? [noteId] : []); }
  /** Dopo una sincronizzazione o un ripristino crea i lavori mancanti per le note arrivate da fuori. */
  async ensureJobs(noteIds: string[]): Promise<void> {
    for (let i = 0; i < noteIds.length; i += 100) await this.db.batch((await Promise.all(noteIds.slice(i, i + 100).map((id) => this.missingJobs(id)))).flat());
  }
  private async missingJobs(noteId: string): Promise<Stmt[]> {
    const [n, atts, der] = [await this.note(noteId), await this.attachments(noteId), await this.derived(noteId)];
    if (!n || n.deleted_at) return [];
    const s: Stmt[] = [this.jobStmt(noteId, 'embed')];
    if (n.source_url && !der.some((d) => d.kind === 'page_text' || d.kind === 'page_title')) s.push(this.jobStmt(noteId, 'fetch_page'));
    for (const a of atts) { const k = jobFor(a.mime); if (k && !der.some((d) => d.attachment_id === a.id)) s.push(this.jobStmt(noteId, k, a.id)); }
    return s;
  }

  // ---------- indice e ricerca
  /** Aggiorna l'indice per le note cambiate. Se l'app si chiude a metà, riprende dalla lista `dirty`. */
  flushIndex(): Promise<void> {
    this.flushing ??= this.doFlush().finally(() => { this.flushing = null; });
    return this.flushing;
  }
  private async doFlush(): Promise<void> {
    for (;;) {
      const ids = (await this.db.query<{ note_id: string }>(`SELECT note_id FROM dirty LIMIT 90`)).map((r) => r.note_id);
      if (!ids.length) return;
      const q = ids.map(() => '?').join(',');
      const [notes, der, tags, att, old] = await Promise.all([
        this.db.query<{ rid: number; id: string; title: string | null; body: string; source_url: string | null; deleted_at: number | null }>(`SELECT rid,id,title,body,source_url,deleted_at FROM notes WHERE id IN (${q})`, ids),
        this.db.query<{ note_id: string; kind: DerivedKind; value: string }>(`SELECT note_id,kind,value FROM derived WHERE deleted_at IS NULL AND kind NOT IN ('page_image','page_html') AND note_id IN (${q})`, ids),
        this.db.query<{ note_id: string; name: string }>(`SELECT note_id,name FROM tags WHERE deleted_at IS NULL AND note_id IN (${q})`, ids),
        this.db.query<{ note_id: string; name: string }>(`SELECT note_id,name FROM attachments WHERE deleted_at IS NULL AND note_id IN (${q})`, ids),
        this.db.query<{ id: string; t: string | null; b: string | null }>(`SELECT note_id AS id, json_extract(before, '$.title') AS t, substr(json_extract(before, '$.body'), 1, 600) AS b FROM events WHERE entity = 'notes' AND op = 'update' AND note_id IN (${q}) AND (json_extract(before, '$.title') IS NOT NULL OR json_extract(before, '$.body') IS NOT NULL) ORDER BY hlc DESC LIMIT 1500`, ids),
      ]);
      const stmts: Stmt[] = [];
      for (const n of notes) {
        stmts.push({ sql: `DELETE FROM fts WHERE rowid = ?`, params: [n.rid] });
        // Nomi e collegamenti: quelli avuti in passato restano validi, ma cedono il posto a chi si chiama così adesso.
        const mine = der.filter((d) => d.note_id === n.id), told = mine.find((d) => d.kind === 'title') ?? mine.find((d) => d.kind === 'page_title'), now = nameKey(n.title ?? told?.value ?? firstLine(n.body, 200));
        const past = old.filter((x) => x.id === n.id).map((x) => nameKey(x.t ?? firstLine(x.b ?? '', 200)));
        const names = new Set([now, nameKey(firstLine(n.body, 200)), ...past].filter(Boolean));
        stmts.push({ sql: `DELETE FROM names WHERE note_id = ?`, params: [n.id] }, { sql: `DELETE FROM mentions WHERE note_id = ?`, params: [n.id] });
        for (const k of names) stmts.push({ sql: `INSERT OR IGNORE INTO names(key,note_id,rank) VALUES (?,?,?)`, params: [k, n.id, k === now ? 0 : 1] });
        for (const l of noteLinks(n.body)) stmts.push({ sql: `INSERT OR IGNORE INTO mentions(note_id,key,label) VALUES (?,?,?)`, params: [n.id, nameKey(l.target), l.target] });
        const pick = (k: DerivedKind[]) => mine.filter((d) => k.includes(d.kind)).map((d) => d.value).join('\n');
        stmts.push({
          sql: `INSERT INTO fts(rowid,title,tags,body,extra) VALUES (?,?,?,?,?)`,
          params: [n.rid, indexable([n.title ?? firstLine(n.body), pick(['title', 'page_title'])].join('\n')), indexable(tags.filter((t) => t.note_id === n.id).map((t) => t.name).join('\n')),
            indexable(n.body), indexable([pick(['summary', 'ocr', 'doc_text', 'transcript', 'page_text']), ...att.filter((a) => a.note_id === n.id).map((a) => a.name), n.source_url ?? ''].join('\n'))],
        });
      }
      for (const id of ids) stmts.push({ sql: `DELETE FROM dirty WHERE note_id = ?`, params: [id] });
      await this.db.batch(stmts);
    }
  }

  async search(q: string, f: Filters = {}, limit = 60): Promise<Hit[]> {
    await this.flushIndex();
    const parts = queryParts(q);
    if (!parts.length) return [];
    const w = where(f);
    const rows = await this.db.query<{ id: string; s: number }>(
      `SELECT n.id, bm25(fts, 8.0, 5.0, 3.0, 1.0) AS s FROM fts JOIN notes n ON n.rid = fts.rowid WHERE fts MATCH ? AND ${w.sql} ORDER BY s LIMIT ?`, [ftsQuery(parts), ...w.params, limit]);
    const score = new Map(rows.map((r) => [r.id, -r.s]));
    // La parola intera viene prima di quella che ne contiene solo l'inizio: "tè" non deve cedere il posto a "temperatura".
    const whole = await this.db.query<{ id: string; s: number }>(
      `SELECT n.id, bm25(fts, 8.0, 5.0, 3.0, 1.0) AS s FROM fts JOIN notes n ON n.rid = fts.rowid WHERE fts MATCH ? AND ${w.sql} ORDER BY s LIMIT ?`, [ftsQuery(parts.map((p) => ({ ...p, phrase: true }))), ...w.params, limit]);
    for (const r of whole) score.set(r.id, 1000 - r.s);
    // Parole parziali anche nel mezzo ("grafia" trova "calligrafia"): solo se i risultati sono pochi.
    if (score.size < 8 && parts.some((p) => p.text.length > 2)) {
      const like = parts.map(() => `(fts.title || ' ' || fts.tags || ' ' || fts.body || ' ' || fts.extra) LIKE ?`).join(' AND ');
      for (const r of await this.db.query<{ id: string }>(`SELECT n.id FROM fts JOIN notes n ON n.rid = fts.rowid WHERE ${like} AND ${w.sql} LIMIT ?`, [...parts.map((p) => `%${p.text}%`), ...w.params, limit]))
        if (!score.has(r.id)) score.set(r.id, 0);
    }
    const found = await this.hits(score, q), typed = q.trim().toLowerCase();
    if (typed === fold(typed)) return found.slice(0, limit);
    // Chi scrive un accento lo cerca: a parità di parola vince chi ce l'ha.
    const has = (h: Hit) => h.score >= 900 && `${h.card.title} ${h.snippet?.text ?? ''}`.toLowerCase().normalize('NFC').includes(typed.normalize('NFC')) ? 0 : 1;
    return found.map((h, i) => ({ h, i })).sort((x, y) => has(x.h) - has(y.h) || x.i - y.i).map((x) => x.h).slice(0, limit);
  }
  /** Tra gli identificatori dati, quelli che rispettano i filtri. */
  async matching(ids: string[], f: Filters = {}): Promise<Set<string>> {
    const w = where(f);
    return new Set((await this.db.query<{ id: string }>(`SELECT n.id FROM notes n WHERE ${w.sql} AND n.id IN (${ids.map(() => '?').join(',') || "''"})`, [...w.params, ...ids])).map((r) => r.id));
  }
  /** Trasforma i punteggi in risultati con il passaggio che contiene le parole cercate. */
  async hits(score: Map<string, number>, q: string): Promise<Hit[]> {
    const ids = [...score.keys()].sort((a, b) => score.get(b)! - score.get(a)!);
    const cards = await this.cards(ids);
    const texts = await this.texts(ids);
    return cards.map((card) => {
      const t = texts.get(card.id)!;
      const tag = snippet(card.tags.join(', '), q);
      const body = snippet(t.body, q);
      if (body.ranges.length) return { card, score: score.get(card.id)!, snippet: body, where: 'body' as const };
      const extra = t.extra.map((x) => snippet(x, q)).find((x) => x.ranges.length);
      if (extra) return { card, score: score.get(card.id)!, snippet: extra, where: 'extra' as const };
      if (tag.ranges.length) return { card, score: score.get(card.id)!, snippet: tag, where: 'tags' as const };
      return { card, score: score.get(card.id)!, snippet: null, where: snippet(card.title, q).ranges.length ? 'title' as const : 'meaning' as const };
    });
  }
  async texts(ids: string[]): Promise<Map<string, { body: string; extra: string[] }>> {
    const out = new Map(ids.map((i) => [i, { body: '', extra: [] as string[] }]));
    for (let i = 0; i < ids.length; i += 90) {
      const part = ids.slice(i, i + 90);
      const q = part.map(() => '?').join(',');
      for (const r of await this.db.query<{ id: string; body: string }>(`SELECT id, body FROM notes WHERE id IN (${q})`, part)) out.get(r.id)!.body = r.body;
      for (const r of await this.db.query<{ id: string; value: string }>(`SELECT note_id AS id, value FROM derived WHERE deleted_at IS NULL AND kind IN ('summary','ocr','doc_text','transcript','page_text') AND note_id IN (${q})`, part)) out.get(r.id)!.extra.push(r.value);
    }
    return out;
  }
  /** Tutto il testo noto di una nota, per confronti e per l'AI. */
  async fullText(id: string, max = 20_000): Promise<string> {
    const c = await this.card(id);
    const t = (await this.texts([id])).get(id)!;
    return [c?.title ?? '', c?.tags.join(' ') ?? '', t.body, ...t.extra].filter(Boolean).join('\n').slice(0, max);
  }

  /** Note simili per parole rare in comune: funziona sul dispositivo, senza modelli. */
  async similar(id: string, limit = 8): Promise<{ id: string; score: number; shared: string[] }[]> { return this.near(await this.fullText(id), limit, id); }
  /** Note vicine a un testo qualsiasi. `loose` serve alle domande: basta una parola in comune. */
  async near(raw: string, limit = 8, not = '', loose = false): Promise<{ id: string; score: number; shared: string[] }[]> {
    await this.flushIndex();
    const count = new Map<string, number>();
    const text = raw.replace(/https?:\/\/\S+/g, ' ');
    const words = queryParts(text).flatMap((p) => p.phrase ? p.text.split(' ') : [p.text]);
    if (!words.length) return [];
    for (const t of terms(text)) count.set(t, (count.get(t) ?? 0) + 1);
    const top = [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 80).map(([t]) => t);
    if (!top.length) return [];
    const total = (await this.db.query<{ n: number }>(`SELECT count(*) AS n FROM notes`))[0]!.n;
    const single = top.filter((t) => !t.includes(' '));
    const df = new Map<string, number>();
    if (single.length) for (const r of await this.db.query<{ term: string; doc: number }>(`SELECT term, doc FROM fts_terms WHERE term IN (${single.map(() => '?').join(',')})`, single)) df.set(r.term, r.doc);
    const weight = (t: string) => (t.includes(' ') ? Math.log(1 + total / 4) : Math.log(1 + total / Math.max(1, df.get(t) ?? 1))) * (1 + Math.log(count.get(t)!));
    const best = top.filter((t) => t.includes(' ') || ((df.get(t) ?? 0) > (loose ? 0 : 1) && (df.get(t) ?? 0) <= Math.max(6, total * (loose ? 0.5 : 0.2)))).sort((a, b) => weight(b) - weight(a)).slice(0, 14);
    if (!best.length) return [];
    const rows = await this.db.query<{ id: string; t: string }>(
      `SELECT n.id, substr(fts.title || ' ' || fts.tags || ' ' || fts.body || ' ' || fts.extra, 1, 20000) AS t FROM fts JOIN notes n ON n.rid = fts.rowid WHERE fts MATCH ? AND n.id <> ? AND n.deleted_at IS NULL AND n.pending = 0 ORDER BY bm25(fts, 4.0, 4.0, 2.0, 1.0) LIMIT 40`,
      [best.map((t) => `"${t}"`).join(' OR '), not]);
    const max = best.reduce((s, t) => s + weight(t), 0);
    return rows.map((r) => {
      const hay = ` ${r.t.replace(/\s+/g, ' ')} `;
      const shared = best.filter((t) => hay.includes(` ${t} `));
      return { id: r.id, score: shared.reduce((s, t) => s + weight(t), 0) / max, shared: shared.map((t) => t.replaceAll(' ', '')) };
    }).filter((r) => r.shared.length > (loose ? 0 : 1)).sort((a, b) => b.score - a.score).slice(0, limit);
  }

  /** Ogni giorno le stesse poche note vecchie, scelte tra quelle vicine a ciò che si è salvato di recente. */
  async rediscover(day = Math.floor(this.now() / 86_400_000), limit = 3): Promise<Card[]> {
    const old = this.now() - 21 * 86_400_000;
    const recent = await this.db.query<{ id: string }>(`SELECT id FROM notes WHERE deleted_at IS NULL AND pending = 0 ORDER BY created_at DESC LIMIT 5`);
    const picked = new Set<string>();
    for (const r of recent) {
      if (picked.size >= limit - 1) break;
      const sim = await this.similar(r.id, 12);
      const cands = await this.db.query<{ id: string }>(`SELECT id FROM notes WHERE created_at < ? AND id IN (${sim.map(() => '?').join(',') || "''"})`, [old, ...sim.map((s) => s.id)]);
      const c = cands[day % Math.max(1, cands.length)];
      if (c) picked.add(c.id);
    }
    const n = (await this.db.query<{ n: number }>(`SELECT count(*) AS n FROM notes WHERE deleted_at IS NULL AND pending = 0 AND created_at < ?`, [old]))[0]!.n;
    for (let i = 0; n && i < 6 && picked.size < Math.min(limit, n); i++) {
      const off = ((day * 7919 + i * 104729) >>> 0) % n;
      const r = (await this.db.query<{ id: string }>(`SELECT id FROM notes WHERE deleted_at IS NULL AND pending = 0 AND created_at < ? ORDER BY created_at LIMIT 1 OFFSET ?`, [old, off]))[0];
      if (r) picked.add(r.id);
    }
    return this.cards([...picked]);
  }
  history(id: string): Promise<ChangeEvent[]> { return this.store.history(id); }
}

export function jobFor(mime: string): JobKind | null {
  if (IMG.test(mime)) return 'ocr';
  if (mime.startsWith('audio/')) return 'transcribe';
  return DOC.test(mime) ? 'doc_text' : null;
}
export function cleanTags(t: string[]): string[] {
  return [...new Set(t.map((x) => x.replace(/^#+/, '').trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 60)).filter(Boolean))];
}
export function dedupeKey(note: string, kind: SuggestionKind, p: Record<string, unknown>): string {
  if (kind === 'link') return `link|${[note, String(p.to)].sort().join('|')}`;
  return `${kind}|${note}|${fold(String(p.category_id ?? p.name ?? p.value ?? p.prompt ?? '')).slice(0, 200)}`;
}
function where(f: Filters): { sql: string; params: SqlValue[] } {
  const s = [f.trashed ? 'n.deleted_at IS NOT NULL' : 'n.deleted_at IS NULL AND n.pending = 0'];
  const p: SqlValue[] = [];
  if (f.kind) { s.push('n.kind = ?'); p.push(f.kind); }
  if (f.category === 'none') s.push('n.category_id IS NULL');
  else if (f.category) { s.push('n.category_id = ?'); p.push(f.category); }
  if (f.tag) { s.push('EXISTS (SELECT 1 FROM tags t WHERE t.note_id = n.id AND t.deleted_at IS NULL AND t.name = ?)'); p.push(f.tag); }
  if (f.from) { s.push('n.created_at >= ?'); p.push(f.from); }
  if (f.to) { s.push('n.created_at < ?'); p.push(f.to); }
  if (f.source) { s.push(`(n.source_key LIKE ? OR n.source_app = ?)`); p.push(`${f.source}%`, f.source); }
  if (f.actor) { s.push('n.actor_kind = ?'); p.push(f.actor); }
  if (f.isolated) s.push('NOT EXISTS (SELECT 1 FROM links l WHERE l.deleted_at IS NULL AND (l.from_id = n.id OR l.to_id = n.id)) AND NOT EXISTS (SELECT 1 FROM mentions m JOIN names k ON k.key = m.key AND k.note_id <> m.note_id WHERE m.note_id = n.id OR k.note_id = n.id)');
  return { sql: s.join(' AND '), params: p };
}
