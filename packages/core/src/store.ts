import type { SqlDriver, SqlValue, Stmt } from './driver.ts';
import { Clock, uuid } from './ids.ts';

export type Entity = 'notes' | 'attachments' | 'derived' | 'categories' | 'tags' | 'links' | 'suggestions';
export type Row = Record<string, SqlValue>;
export interface Actor { kind: 'user' | 'agent' | 'ai' | 'system'; id: string; model?: string | null; source?: string | null }
export const ME: Actor = { kind: 'user', id: 'me' };
export const SYSTEM: Actor = { kind: 'system', id: 'device' };

export const FIELDS: Record<Entity, readonly string[]> = {
  notes: ['kind', 'title', 'body', 'blocks', 'source_url', 'source_key', 'source_app', 'category_id', 'private', 'pinned', 'pending'],
  attachments: ['note_id', 'name', 'mime', 'size', 'sha256', 'width', 'height', 'duration', 'position'],
  derived: ['note_id', 'attachment_id', 'kind', 'value'],
  categories: ['name', 'color', 'icon', 'private', 'position'],
  tags: ['note_id', 'name'],
  links: ['from_id', 'to_id', 'type', 'from_anchor', 'to_anchor', 'remark'],
  suggestions: ['note_id', 'kind', 'dedupe', 'payload', 'reason', 'confidence', 'status'],
};
/** Campi per cui, in caso di modifiche contemporanee, si conservano e si mostrano entrambe le versioni. */
const CONTENT: Partial<Record<Entity, readonly string[]>> = {
  notes: ['title', 'body'], derived: ['value'], categories: ['name'], links: ['remark'],
};
const ORIGINAL = ['title', 'body', 'blocks', 'kind', 'source_url', 'source_key', 'source_app', 'private'];
const REINDEX: readonly Entity[] = ['notes', 'attachments', 'derived', 'tags'];
export const ENTITIES = Object.keys(FIELDS) as Entity[];

export interface ChangeEvent {
  seq?: number; id: string; entity: Entity; entity_id: string; note_id: string | null; op: 'create' | 'update' | 'purge';
  patch: Row; before: Row; base: Record<string, string>; hlc: string; at: number;
  actor_kind: Actor['kind']; actor_id: string; model: string | null; source: string | null; device: string;
}
interface RawEvent extends Omit<ChangeEvent, 'patch' | 'before' | 'base'> { patch: string; before: string; base: string }
export const parseEvent = (r: RawEvent): ChangeEvent => ({ ...r, patch: JSON.parse(r.patch), before: JSON.parse(r.before), base: JSON.parse(r.base) });

export interface Change { entity: Entity; id?: string; patch: Row; create?: boolean; at?: number }
export class ForbiddenError extends Error { constructor(m: string) { super(m); this.name = 'ForbiddenError'; } }

const noteOf = (e: Entity, id: string, row: Row): string | null =>
  e === 'notes' ? id : e === 'links' ? (row.from_id as string) : e === 'categories' ? null : ((row.note_id as string) ?? null);

const eventStmt = (e: ChangeEvent, synced: number): Stmt => ({
  sql: `INSERT INTO events(id,entity,entity_id,note_id,op,patch,before,base,hlc,at,actor_kind,actor_id,model,source,device,synced) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  params: [e.id, e.entity, e.entity_id, e.note_id, e.op, JSON.stringify(e.patch), JSON.stringify(e.before), JSON.stringify(e.base), e.hlc, e.at,
    e.actor_kind, e.actor_id, e.model, e.source, e.device, synced],
});
const clockStmt = (e: Entity, id: string, f: string, hlc: string): Stmt => ({
  sql: `INSERT INTO clocks(entity,entity_id,field,hlc) VALUES (?,?,?,?) ON CONFLICT(entity,entity_id,field) DO UPDATE SET hlc = excluded.hlc`,
  params: [e, id, f, hlc],
});

/** Unico punto da cui passano tutte le scritture: ogni modifica lascia una traccia nel registro. */
export class Store {
  private chain: Promise<unknown> = Promise.resolve();
  readonly listeners = new Set<() => void>();
  constructor(readonly db: SqlDriver, readonly clock: Clock, readonly now: () => number = Date.now) {}

  /** Una scrittura alla volta: lettura e scrittura non si intrecciano mai con un'altra modifica. */
  exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const p = this.chain.then(fn, fn);
    this.chain = p.catch(() => undefined);
    return p;
  }
  notify(): void { for (const l of this.listeners) l(); }

  async get<T = Row>(entity: Entity, id: string): Promise<T | undefined> {
    return (await this.db.query<T>(`SELECT * FROM ${entity} WHERE id = ?`, [id]))[0];
  }

  /** Applica più modifiche in una sola transazione e restituisce gli identificatori. */
  mutate(changes: Change[], actor: Actor = ME, extra: Stmt[] = []): Promise<string[]> {
    return this.exclusive(async () => {
      const stmts: Stmt[] = [];
      const ids: string[] = [];
      for (const c of changes) {
        const id = c.id ?? uuid();
        ids.push(id);
        await this.build(stmts, { ...c, id, create: c.create ?? !c.id }, actor);
      }
      stmts.push(...extra);
      if (stmts.length) { await this.db.batch(stmts); this.notify(); }
      return ids;
    });
  }

  private async build(out: Stmt[], c: Change & { id: string }, actor: Actor): Promise<void> {
    const allowed = [...FIELDS[c.entity], 'deleted_at'];
    for (const k of Object.keys(c.patch)) if (!allowed.includes(k)) throw new Error(`Campo sconosciuto: ${c.entity}.${k}`);
    const at = c.at ?? this.now();
    const hlc = this.clock.tick();
    const e: ChangeEvent = {
      id: uuid(), entity: c.entity, entity_id: c.id, note_id: null, op: c.create ? 'create' : 'update', patch: {}, before: {}, base: {}, hlc, at,
      actor_kind: actor.kind, actor_id: actor.id, model: actor.model ?? null, source: actor.source ?? null, device: this.clock.device,
    };
    if (c.create) {
      e.patch = Object.fromEntries(Object.entries(c.patch).filter(([, v]) => v !== undefined));
      e.note_id = noteOf(c.entity, c.id, c.patch);
      out.push(this.insert(e));
    } else {
      const row = await this.get(c.entity, c.id);
      if (!row) throw new Error(`Elemento inesistente: ${c.entity}/${c.id}`);
      for (const [k, v] of Object.entries(c.patch)) if (v !== undefined && v !== row[k]) { e.patch[k] = v; e.before[k] = row[k] ?? null; }
      const fields = Object.keys(e.patch);
      if (!fields.length) return;
      this.guard(c.entity, row, fields, actor);
      const clocks = await this.clocks(c.entity, c.id);
      for (const f of fields) if (clocks[f]) e.base[f] = clocks[f];
      e.note_id = noteOf(c.entity, c.id, row);
      out.push({
        sql: `UPDATE ${c.entity} SET ${fields.map((f) => `${f} = ?`).join(', ')}, updated_at = ? WHERE id = ?`,
        params: [...fields.map((f) => e.patch[f]!), at, c.id],
      });
    }
    for (const f of Object.keys(e.patch)) out.push(clockStmt(c.entity, c.id, f, hlc));
    out.push(eventStmt(e, 0));
    this.markDirty(out, e);
  }

  /** Difesa di fondo: né l'AI né un agente possono toccare un originale o eliminare una nota. */
  private guard(entity: Entity, row: Row, fields: string[], actor: Actor): void {
    if (actor.kind === 'user' || actor.kind === 'system' || entity !== 'notes') return;
    if (fields.includes('deleted_at')) throw new ForbiddenError('Un agente non può eliminare una nota');
    if (fields.some((f) => ORIGINAL.includes(f))) throw new ForbiddenError(`Un agente non può modificare l'originale (${String(row.id)})`);
  }

  private insert(e: ChangeEvent): Stmt {
    const cols = Object.keys(e.patch);
    return {
      sql: `INSERT INTO ${e.entity}(id,created_at,updated_at,actor_kind,actor_id,model${cols.map((c) => ',' + c).join('')}) VALUES (?,?,?,?,?,?${',?'.repeat(cols.length)})`,
      params: [e.entity_id, e.at, e.at, e.actor_kind, e.actor_id, e.model, ...cols.map((c) => e.patch[c]!)],
    };
  }
  private markDirty(out: Stmt[], e: ChangeEvent): void {
    if (e.note_id && REINDEX.includes(e.entity)) out.push({ sql: `INSERT OR IGNORE INTO dirty(note_id) VALUES (?)`, params: [e.note_id] });
  }
  private async clocks(entity: Entity, id: string): Promise<Record<string, string>> {
    const rows = await this.db.query<{ field: string; hlc: string }>(`SELECT field, hlc FROM clocks WHERE entity = ? AND entity_id = ?`, [entity, id]);
    return Object.fromEntries(rows.map((r) => [r.field, r.hlc]));
  }

  /**
   * Applica una modifica arrivata da un altro dispositivo. Per ogni campo vince l'orologio più alto,
   * quindi tutti i dispositivi convergono; la versione superata di un testo resta in `conflicts`.
   */
  applyRemote(e: ChangeEvent, synced = 1): Promise<'applied' | 'known' | 'orphan'> {
    return this.exclusive(async () => {
      if (!ENTITIES.includes(e.entity)) return 'orphan';
      if ((await this.db.query(`SELECT 1 FROM events WHERE id = ?`, [e.id])).length) {
        await this.db.batch([{ sql: `UPDATE events SET synced = ? WHERE id = ? AND synced = 0`, params: [synced, e.id] }]);
        return 'known';
      }
      this.clock.observe(e.hlc);
      if (e.note_id && (await this.db.query(`SELECT 1 FROM events WHERE entity = 'notes' AND entity_id = ? AND op = 'purge'`, [e.note_id])).length) return 'known';
      if (e.op === 'purge') {
        await this.db.batch([...purgeStmts(e.entity_id), eventStmt(e, synced)]);
        this.notify();
        return 'applied';
      }
      const allowed = [...FIELDS[e.entity], 'deleted_at'];
      const patch = Object.fromEntries(Object.entries(e.patch).filter(([k]) => allowed.includes(k))) as Row;
      const row = await this.get(e.entity, e.entity_id);
      const stmts: Stmt[] = [];
      if (!row) {
        if (e.op !== 'create') return 'orphan';
        stmts.push(this.insert({ ...e, patch }));
        for (const f of Object.keys(patch)) stmts.push(clockStmt(e.entity, e.entity_id, f, e.hlc));
      } else {
        const clocks = await this.clocks(e.entity, e.entity_id);
        const win: string[] = [];
        for (const f of Object.keys(patch)) {
          const mine = clocks[f];
          const clean = mine === undefined || e.base[f] === mine;
          if (clean || e.hlc > mine) win.push(f);
          if (clean) {
            stmts.push({ sql: `UPDATE conflicts SET resolved = 1 WHERE entity = ? AND entity_id = ? AND field = ? AND at < ?`, params: [e.entity, e.entity_id, f, e.at] });
          } else if (CONTENT[e.entity]?.includes(f) && (row[f] ?? '') !== (patch[f] ?? '')) {
            const wins = e.hlc > mine;
            const loser = wins ? await this.lastWriter(e.entity, e.entity_id, mine) : { actor: e.actor_id, device: e.device };
            stmts.push({
              sql: `INSERT INTO conflicts(id,entity,entity_id,note_id,field,kept,lost,lost_actor,lost_device,at) VALUES (?,?,?,?,?,?,?,?,?,?)`,
              params: [uuid(), e.entity, e.entity_id, e.note_id, f, wins ? patch[f]! : row[f]!, wins ? row[f]! : patch[f]!, loser.actor, loser.device, this.now()],
            });
          }
        }
        if (win.length) {
          stmts.push({
            sql: `UPDATE ${e.entity} SET ${win.map((f) => `${f} = ?`).join(', ')}, updated_at = MAX(updated_at, ?) WHERE id = ?`,
            params: [...win.map((f) => patch[f]!), e.at, e.entity_id],
          });
          for (const f of win) stmts.push(clockStmt(e.entity, e.entity_id, f, e.hlc));
        }
      }
      stmts.push(eventStmt({ ...e, patch }, synced));
      this.markDirty(stmts, e);
      await this.db.batch(stmts);
      this.notify();
      return 'applied';
    });
  }
  private async lastWriter(entity: Entity, id: string, hlc: string): Promise<{ actor: string; device: string }> {
    const r = (await this.db.query<{ actor_id: string; device: string }>(`SELECT actor_id, device FROM events WHERE entity = ? AND entity_id = ? AND hlc = ?`, [entity, id, hlc]))[0];
    return { actor: r?.actor_id ?? 'me', device: r?.device ?? this.clock.device };
  }

  async history(noteId: string, limit = 200): Promise<ChangeEvent[]> {
    return (await this.db.query<RawEvent>(
      `SELECT * FROM events WHERE note_id = ?1 OR (entity = 'links' AND entity_id IN (SELECT id FROM links WHERE to_id = ?1)) ORDER BY hlc DESC LIMIT ?2`,
      [noteId, limit])).map(parseEvent);
  }
  /** Annulla una modifica creando una nuova modifica inversa: la cronologia non si riscrive. */
  async undo(eventId: string): Promise<void> {
    const raw = (await this.db.query<RawEvent>(`SELECT * FROM events WHERE id = ?`, [eventId]))[0];
    if (!raw || raw.op === 'purge') return;
    const e = parseEvent(raw);
    const patch = e.op === 'create' ? { deleted_at: this.now() } : e.before;
    await this.mutate([{ entity: e.entity, id: e.entity_id, patch }], { ...ME, source: `undo:${eventId}` });
  }

  /** Eliminazione definitiva: toglie contenuto, cronologia e indice; resta solo la lapide per gli altri dispositivi. */
  purge(noteId: string, actor: Actor = ME): Promise<void> {
    if (actor.kind !== 'user' && actor.kind !== 'system') throw new ForbiddenError('Solo la persona può eliminare definitivamente');
    return this.exclusive(async () => {
      const e: ChangeEvent = {
        id: uuid(), entity: 'notes', entity_id: noteId, note_id: noteId, op: 'purge', patch: {}, before: {}, base: {}, hlc: this.clock.tick(), at: this.now(),
        actor_kind: actor.kind, actor_id: actor.id, model: null, source: null, device: this.clock.device,
      };
      await this.db.batch([...purgeStmts(noteId), eventStmt(e, 0)]);
      this.notify();
    });
  }
}

function purgeStmts(id: string): Stmt[] {
  const s: Stmt[] = [
    { sql: `DELETE FROM fts WHERE rowid IN (SELECT rid FROM notes WHERE id = ?)`, params: [id] },
    { sql: `DELETE FROM events WHERE entity = 'links' AND entity_id IN (SELECT id FROM links WHERE from_id = ?1 OR to_id = ?1)`, params: [id] },
    { sql: `DELETE FROM events WHERE note_id = ?`, params: [id] },
    { sql: `DELETE FROM links WHERE from_id = ?1 OR to_id = ?1`, params: [id] },
    { sql: `DELETE FROM notes WHERE id = ?`, params: [id] },
  ];
  for (const t of ['attachments', 'derived', 'tags', 'suggestions', 'conflicts', 'jobs', 'positions', 'vectors', 'dirty']) s.push({ sql: `DELETE FROM ${t} WHERE note_id = ?`, params: [id] });
  return s;
}
