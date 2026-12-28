import { Inflate, Zip, ZipDeflate, ZipPassThrough } from 'fflate';
import type { Archive, Attachment, Derived, Note } from './archive.ts';
import type { SqlDriver, SqlValue, Stmt } from './driver.ts';
import { SCHEMA_VERSION, schemaVersion } from './schema.ts';
import { labs, stepCode, steps, type Lab } from './labs.ts';
import { ENTITIES, OWNERLESS, parseEvent, type ChangeEvent, type Entity } from './store.ts';
import { firstLine, fold, groupBy } from './text.ts';

/** Formato descritto in docs/FORMATO-BACKUP.md. */
export const BACKUP_VERSION = 1;
export type Sink = (chunk: Uint8Array) => Promise<void>;
/** Lettura a pezzi: un archivio con molti video non deve mai stare tutto in memoria. */
export interface Source { size: number; read(offset: number, length: number): Promise<Uint8Array> }
export interface FileStore {
  has(sha: string): Promise<boolean>;
  size(sha: string): Promise<number>;
  read(sha: string, offset: number, length: number): Promise<Uint8Array>;
  /** Salva un file a pezzi e restituisce l'impronta calcolata sul contenuto. */
  write(chunks: AsyncIterable<Uint8Array>, name: string, mime: string): Promise<string>;
}
export interface Manifest { format: 'nodario-backup'; version: number; schema: number; created_at: number; notes: number; trashed: number; files: number; bytes: number; missing: number }
export type Progress = (done: number, total: number) => void;
export class BackupError extends Error { constructor(readonly code: 'NOT_A_BACKUP' | 'NEWER_BACKUP' | 'WRONG_PASSWORD' | 'DAMAGED' | 'TOO_BIG' | 'NEEDS_PASSWORD') { super(code); this.name = 'BackupError'; } }

const enc = new TextEncoder(), dec = new TextDecoder();
const PIECE = 1 << 20;
const LIMIT = 3.9 * 2 ** 30;
/** Impostazioni legate a questo telefono: non si copiano su un altro. */
const LOCAL = /^(device_id|sync|backup|agent|ai_|inbox_done|draft|recent_searches|last_|draft_|exam_draft|remind$)/;
const TABLES = [...ENTITIES, 'events', 'clocks', 'conflicts', 'jobs', 'positions', 'settings'] as const;
type Table = (typeof TABLES)[number];

// ---------- scrittura
export class ZipOut {
  private chain: Promise<void> = Promise.resolve();
  private failed: unknown = null;
  private end!: () => void;
  private readonly ended = new Promise<void>((ok) => { this.end = ok; });
  private readonly zip: Zip;
  constructor(sink: Sink) {
    this.zip = new Zip((e, chunk, final) => {
      if (e) this.failed ??= e;
      this.chain = this.chain.then(() => (this.failed ? undefined : sink(chunk))).catch((x: unknown) => { this.failed ??= x; });
      if (final) this.end();
    });
  }
  async drain(): Promise<void> { await this.chain; if (this.failed) throw this.failed; }
  async add(name: string, chunks: AsyncIterable<Uint8Array>, at: number, compress = true): Promise<void> {
    const f = compress ? new ZipDeflate(name, { level: 6 }) : new ZipPassThrough(name);
    f.mtime = new Date(Math.max(at, Date.UTC(1980, 0, 2)));
    this.zip.add(f);
    for await (const c of chunks) { f.push(c); await this.drain(); }
    f.push(new Uint8Array(0), true);
    await this.drain();
  }
  async close(): Promise<void> { this.zip.end(); await this.ended; await this.drain(); }
}
async function* one(s: string): AsyncIterable<Uint8Array> { yield enc.encode(s); }
async function* pieces(files: FileStore, sha: string, size: number): AsyncIterable<Uint8Array> {
  for (let o = 0; o < size; o += PIECE) yield files.read(sha, o, Math.min(PIECE, size - o));
}

/** File cifrato: intestazione leggibile, poi pezzi AES-GCM numerati. L'ultimo è marcato, quindi un file troncato si riconosce. */
const MAGIC = 'NODARIO1';
const SEALED = PIECE + 16;
const HEAD = 8 + 16 + 8 + 4;
const ITER = 600_000;
async function keyFrom(password: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const raw = await crypto.subtle.importKey('raw', enc.encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations }, raw, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
const nonce = (prefix: Uint8Array, i: number) => { const n = new Uint8Array(12); n.set(prefix); new DataView(n.buffer).setUint32(8, i); return n; };
const mark = (last: boolean) => new Uint8Array([last ? 1 : 0]);

export async function seal(password: string, sink: Sink, iterations = ITER): Promise<{ write: Sink; close: () => Promise<void> }> {
  const salt = crypto.getRandomValues(new Uint8Array(16)), prefix = crypto.getRandomValues(new Uint8Array(8));
  const key = await keyFrom(password, salt, iterations);
  const head = new Uint8Array(HEAD);
  head.set(enc.encode(MAGIC)); head.set(salt, 8); head.set(prefix, 24); new DataView(head.buffer).setUint32(32, iterations);
  await sink(head);
  let buf = new Uint8Array(PIECE), n = 0, i = 0;
  const flush = async (last: boolean) => {
    await sink(new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce(prefix, i++), additionalData: mark(last) }, key, buf.subarray(0, n))));
    n = 0;
  };
  return {
    write: async (c) => { for (let o = 0; o < c.length;) { if (n === PIECE) await flush(false); const k = Math.min(PIECE - n, c.length - o); buf.set(c.subarray(o, o + k), n); n += k; o += k; } },
    close: async () => { await flush(true); buf = new Uint8Array(0); },
  };
}
export async function unseal(src: Source, password: string): Promise<Source> {
  const head = await src.read(0, HEAD);
  const iterations = new DataView(head.buffer, head.byteOffset).getUint32(32);
  if (iterations < 1000 || iterations > 10_000_000) throw new BackupError('DAMAGED');
  const key = await keyFrom(password, head.slice(8, 24), iterations), prefix = head.slice(24, 32);
  const body = src.size - HEAD, count = Math.ceil(body / SEALED);
  if (count < 1 || body - (count - 1) * SEALED < 16) throw new BackupError('DAMAGED');
  let at = -1, plain = new Uint8Array(0);
  const load = async (i: number) => {
    if (i === at) return plain;
    const data = await src.read(HEAD + i * SEALED, Math.min(SEALED, body - i * SEALED));
    try { plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce(prefix, i), additionalData: mark(i === count - 1) }, key, data as BufferSource)); } catch {
      if (at >= 0 || i > 0) throw new BackupError('DAMAGED');
      // Se il primo pezzo si apre solo come "non ultimo", la password è giusta e manca il resto del file.
      const cut = count === 1 && await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce(prefix, 0), additionalData: mark(false) }, key, data as BufferSource).then(() => true, () => false);
      throw new BackupError(cut ? 'DAMAGED' : 'WRONG_PASSWORD');
    }
    at = i;
    return plain;
  };
  await load(0);
  await load(count - 1);
  return {
    size: body - count * 16,
    read: async (o, len) => {
      const out = new Uint8Array(len);
      for (let done = 0; done < len;) { const i = Math.floor((o + done) / PIECE), p = await load(i), from = (o + done) % PIECE, c = p.subarray(from, from + len - done); if (!c.length) throw new BackupError('DAMAGED'); out.set(c, done); done += c.length; }
      return out;
    },
  };
}

/** Una tabella, una riga di JSON per volta, senza le colonne che valgono solo su questo telefono. */
async function* lines(db: SqlDriver, t: Table): AsyncIterable<Uint8Array> {
  const key = t === 'events' ? 'seq' : t === 'jobs' ? 'id' : t === 'positions' ? 'note_id' : t === 'settings' ? 'key' : t === 'clocks' ? 'entity, entity_id, field' : 'rid';
  const size = t === 'notes' || t === 'derived' || t === 'events' ? 200 : 1000;
  for (let off = 0; ; off += size) {
    const rows = await db.query<Record<string, SqlValue>>(`SELECT * FROM ${t} ORDER BY ${key} LIMIT ? OFFSET ?`, [size, off]);
    const keep = t === 'settings' ? rows.filter((r) => !LOCAL.test(String(r.key))) : rows;
    if (keep.length) yield enc.encode(keep.map((r) => { const { rid: _r, seq: _s, synced: _y, ...x } = r; return JSON.stringify(x); }).join('\n') + '\n');
    if (rows.length < size) return;
  }
}
export interface SafetyCopy { sha256: string; size: number; at: number; from: number }
/**
 * Copia dell'archivio così com'è, fatta prima che una versione nuova ne cambi la struttura. È un backup normale, da ripristinare
 * come gli altri; gli allegati non si ricopiano perché restano al loro posto nel telefono. Nulla se non c'è niente da aggiornare.
 */
export async function safetyCopy(db: SqlDriver, files: FileStore, now = Date.now()): Promise<SafetyCopy | null> {
  const from = await schemaVersion(db);
  if (!from || from >= SCHEMA_VERSION) return null;
  const have = new Set((await db.query<{ name: string }>(`SELECT name FROM sqlite_master WHERE type = 'table'`)).map((r) => r.name)), out: Uint8Array[] = [];
  const zip = new ZipOut(async (c) => { out.push(c.slice()); });
  for (const t of TABLES) if (have.has(t)) await zip.add(`data/${t}.jsonl`, lines(db, t), now);
  const c = (await db.query<{ n: number; t: number; f: number }>(`SELECT count(*) FILTER (WHERE deleted_at IS NULL) AS n, count(*) FILTER (WHERE deleted_at IS NOT NULL) AS t, (SELECT count(DISTINCT sha256) FROM attachments) AS f FROM notes`))[0]!;
  const m: Manifest = { format: 'nodario-backup', version: BACKUP_VERSION, schema: from, created_at: now, notes: c.n, trashed: c.t, files: 0, bytes: 0, missing: c.f };
  await zip.add('nodario.json', one(JSON.stringify(m, null, 1)), now);
  await zip.close();
  return { sha256: await files.write((async function* () { yield* out; })(), 'prima-dell-aggiornamento.zip', 'application/zip'), size: out.reduce((n, x) => n + x.length, 0), at: now, from };
}
export async function writeBackup(a: Archive, files: FileStore, sink: Sink, o: { password?: string; onProgress?: Progress; iterations?: number } = {}): Promise<Manifest> {
  await a.flushIndex();
  const cover = o.password ? await seal(o.password, sink, o.iterations) : null;
  const zip = new ZipOut(cover ? cover.write : sink);
  const now = a.now();
  // Le tabelle si leggono tutte nello stesso istante logico: nessuna modifica può infilarsi a metà.
  const { need, counts } = await a.store.exclusive(async () => {
    for (const t of TABLES) await zip.add(`data/${t}.jsonl`, lines(a.db, t), now);
    const c = (await a.db.query<{ n: number; t: number }>(`SELECT count(*) FILTER (WHERE deleted_at IS NULL) AS n, count(*) FILTER (WHERE deleted_at IS NOT NULL) AS t FROM notes`))[0]!;
    return { need: [...(await a.liveFiles())], counts: c };
  });
  const have: { sha: string; size: number }[] = [];
  let bytes = 0;
  for (const sha of need) if (await files.has(sha)) { const size = await files.size(sha); have.push({ sha, size }); bytes += size; }
  if (bytes > LIMIT) throw new BackupError('TOO_BIG');
  let done = 0;
  for (const f of have) { await zip.add(`files/${f.sha}`, pieces(files, f.sha, f.size), now, false); done += f.size; o.onProgress?.(done, bytes); }
  const m: Manifest = { format: 'nodario-backup', version: BACKUP_VERSION, schema: SCHEMA_VERSION, created_at: now, notes: counts.n, trashed: counts.t, files: have.length, bytes, missing: need.length - have.length };
  await zip.add('nodario.json', one(JSON.stringify(m, null, 1)), now);
  await zip.close();
  await cover?.close();
  return m;
}

// ---------- lettura
export interface Entry { name: string; offset: number; packed: number; size: number; method: number; at: number | null }
// I nomi con accenti fatti da Windows usano ancora la tabella del DOS.
const DOS: Record<number, string> = { 0x81: 'ü', 0x82: 'é', 0x84: 'ä', 0x85: 'à', 0x87: 'ç', 0x88: 'ê', 0x8a: 'è', 0x8b: 'ï', 0x8c: 'î', 0x8d: 'ì', 0x8e: 'Ä', 0x90: 'É', 0x93: 'ô', 0x94: 'ö', 0x95: 'ò', 0x97: 'ù', 0x99: 'Ö', 0x9a: 'Ü', 0xa0: 'á', 0xa1: 'í', 0xa2: 'ó', 0xa3: 'ú', 0xa4: 'ñ', 0xe1: 'ß' };
const entryName = (b: Uint8Array): string => { try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(b); } catch { return Array.from(b, (x) => (x < 128 ? String.fromCharCode(x) : DOS[x] ?? '_')).join(''); } };
const dosTime = (t: number, d: number): number | null => { const at = new Date(1980 + (d >> 9), ((d >> 5) & 15) - 1, d & 31, t >> 11, (t >> 5) & 63, (t & 31) * 2).getTime(); return d >> 9 && Number.isFinite(at) ? at : null; };
/** Legge l'indice in fondo allo ZIP: così un allegato che è a sua volta uno ZIP non confonde la lettura. */
export async function readZip(src: Source): Promise<Map<string, Entry>> {
  const tail = Math.min(src.size, 66_000);
  if (tail < 22) throw new BackupError('NOT_A_BACKUP');
  const t = await src.read(src.size - tail, tail), v = new DataView(t.buffer, t.byteOffset, t.length);
  let e = tail - 22;
  while (e >= 0 && !(v.getUint32(e, true) === 0x06054b50 && e + 22 + v.getUint16(e + 20, true) === tail)) e--;
  if (e < 0) throw new BackupError('NOT_A_BACKUP');
  const count = v.getUint16(e + 10, true), len = v.getUint32(e + 12, true), start = v.getUint32(e + 16, true);
  if (start + len > src.size) throw new BackupError('DAMAGED');
  const c = await src.read(start, len), d = new DataView(c.buffer, c.byteOffset, c.length);
  const out = new Map<string, Entry>();
  for (let p = 0; p + 46 <= len;) {
    if (d.getUint32(p, true) !== 0x02014b50) throw new BackupError('DAMAGED');
    const nl = d.getUint16(p + 28, true), name = entryName(c.subarray(p + 46, p + 46 + nl));
    out.set(name, { name, at: dosTime(d.getUint16(p + 12, true), d.getUint16(p + 14, true)), method: d.getUint16(p + 10, true), packed: d.getUint32(p + 20, true), size: d.getUint32(p + 24, true), offset: d.getUint32(p + 42, true) });
    p += 46 + nl + d.getUint16(p + 30, true) + d.getUint16(p + 32, true);
  }
  // Il conteggio nello ZIP è a 16 bit: con più di 65.535 file fa fede l'indice.
  if ((out.size & 0xffff) !== count) throw new BackupError('DAMAGED');
  return out;
}
export async function* readEntry(src: Source, e: Entry): AsyncIterable<Uint8Array> {
  const h = await src.read(e.offset, 30), v = new DataView(h.buffer, h.byteOffset, 30);
  if (v.getUint32(0, true) !== 0x04034b50) throw new BackupError('DAMAGED');
  const from = e.offset + 30 + v.getUint16(26, true) + v.getUint16(28, true);
  let out: Uint8Array[] = [], total = 0;
  const inf = e.method === 8 ? new Inflate((c) => { out.push(c); }) : null;
  for (let o = 0; o < e.packed; o += PIECE) {
    const c = await src.read(from + o, Math.min(PIECE, e.packed - o));
    if (inf) { try { inf.push(c, o + PIECE >= e.packed); } catch { throw new BackupError('DAMAGED'); } } else out.push(c);
    for (const x of out) { total += x.length; if (total > e.size) throw new BackupError('DAMAGED'); if (x.length) yield x; }
    out = [];
  }
  if (total !== e.size) throw new BackupError('DAMAGED');
}
async function* readLines(src: Source, e: Entry | undefined): AsyncIterable<Record<string, SqlValue>> {
  if (!e) return;
  const d = new TextDecoder();
  let rest = '';
  const parse = (l: string) => { try { return JSON.parse(l) as Record<string, SqlValue>; } catch { throw new BackupError('DAMAGED'); } };
  for await (const c of readEntry(src, e)) {
    const parts = (rest + d.decode(c, { stream: true })).split('\n');
    rest = parts.pop()!;
    for (const l of parts) if (l) yield parse(l);
  }
  if (rest) yield parse(rest);
}

/** Due categorie con lo stesso nome nate su telefoni diversi diventano una: resta la prima nell'ordine dato. */
export async function joinCategories(a: Archive, order: (x: { id: string }, y: { id: string }) => number): Promise<void> {
  const seen = new Map<string, string>();
  for (const c of (await a.categories()).sort(order)) { const k = fold(c.name).trim(), to = seen.get(k); if (to) await a.removeCategory(c.id, to); else seen.set(k, c.id); }
}
export interface Prepared { manifest: Manifest; fresh: number; changed: number; same: number; apply(mode: 'merge' | 'replace', onProgress?: Progress): Promise<void>; cancel(): Promise<void> }
export const isSealed = async (src: Source): Promise<boolean> => src.size > HEAD && dec.decode(await src.read(0, 8)) === MAGIC;
const stage = (t: string) => `restore_${t}`;

/** Legge il backup in tabelle di appoggio e dice che cosa cambierebbe. Finché non si chiama `apply`, l'archivio non è toccato. */
export async function prepareRestore(a: Archive, files: FileStore, source: Source, password?: string): Promise<Prepared> {
  let src = source;
  if (await isSealed(source)) { if (!password) throw new BackupError('NEEDS_PASSWORD'); src = await unseal(source, password); }
  const zip = await readZip(src);
  const mf = zip.get('nodario.json');
  if (!mf) throw new BackupError('NOT_A_BACKUP');
  let json = '';
  for await (const c of readEntry(src, mf)) json += dec.decode(c, { stream: true });
  let manifest: Manifest;
  try { manifest = JSON.parse(json) as Manifest; } catch { throw new BackupError('DAMAGED'); }
  if (manifest.format !== 'nodario-backup') throw new BackupError('NOT_A_BACKUP');
  if (manifest.version > BACKUP_VERSION || manifest.schema > SCHEMA_VERSION) throw new BackupError('NEWER_BACKUP');

  const db = a.db;
  const drop = (): Stmt[] => TABLES.map((t) => ({ sql: `DROP TABLE IF EXISTS ${stage(t)}` }));
  await db.batch([...drop(), ...TABLES.map((t) => ({ sql: `CREATE TABLE ${stage(t)} AS SELECT * FROM ${t} WHERE 0` }))]);
  const cols = new Map<Table, string[]>();
  let top = '';
  try {
    for (const t of TABLES) {
      const known = (await db.query<{ name: string }>(`SELECT name FROM pragma_table_info('${t}')`)).map((r) => r.name).filter((c) => !['rid', 'seq', 'synced'].includes(c));
      cols.set(t, known);
      let batch: Stmt[] = [];
      const sql = `INSERT INTO ${stage(t)}(${known.join(',')}) VALUES (${known.map(() => '?').join(',')})`;
      for await (const r of readLines(src, zip.get(`data/${t}.jsonl`))) {
        if (t === 'settings' && LOCAL.test(String(r.key))) continue;
        if (t === 'events' && String(r.hlc) > top) top = String(r.hlc);
        batch.push({ sql, params: known.map((c) => r[c] ?? null) });
        if (batch.length >= 300) { await db.batch(batch); batch = []; }
      }
      if (batch.length) await db.batch(batch);
    }
    await db.batch([{ sql: `CREATE INDEX restore_e ON restore_events(id)` }, { sql: `CREATE INDEX restore_n ON restore_events(note_id)` }]);
  } catch (e) { await db.batch(drop()); throw e; }
  const p = (await db.query<{ fresh: number; changed: number; total: number }>(`SELECT count(*) AS total, sum(n.id IS NULL) AS fresh,
    sum(n.id IS NOT NULL AND EXISTS (SELECT 1 FROM restore_events e WHERE e.note_id = r.id AND NOT EXISTS (SELECT 1 FROM events x WHERE x.id = e.id))) AS changed
    FROM restore_notes r LEFT JOIN notes n ON n.id = r.id WHERE r.deleted_at IS NULL`))[0]!;

  const copyFiles = async (onProgress?: Progress) => {
    const list = [...zip.values()].filter((e) => /^files\/[0-9a-f]{64}$/.test(e.name));
    let i = 0;
    for (const e of list) {
      const sha = e.name.slice(6);
      if (!(await files.has(sha))) {
        const mime = (await db.query<{ mime: string }>(`SELECT mime FROM restore_attachments WHERE sha256 = ? LIMIT 1`, [sha]))[0]?.mime ?? 'application/octet-stream';
        if ((await files.write(readEntry(src, e), sha, mime)) !== sha) throw new BackupError('DAMAGED');
      }
      onProgress?.(++i, list.length);
    }
  };
  const move = (t: Table, cond = '1', or = ''): Stmt => {
    const c = cols.get(t)!.join(',');
    return { sql: `INSERT ${or} INTO ${t}(${c}) SELECT ${c} FROM ${stage(t)} WHERE ${cond} ORDER BY rowid` };
  };
  const wake: Stmt[] = [{ sql: `INSERT OR IGNORE INTO dirty(note_id) SELECT id FROM restore_notes WHERE id IN (SELECT id FROM notes)` },
    { sql: `INSERT OR IGNORE INTO dirty_questions(question_id) SELECT DISTINCT question_id FROM reviews` }, { sql: `UPDATE jobs SET status = 'queued', next_at = 0 WHERE status IN ('running','waiting')` }];

  const replace = () => a.store.exclusive(() => db.batch([
    ...TABLES.filter((t) => t !== 'settings').map((t) => ({ sql: `DELETE FROM ${t}` })),
    { sql: `DELETE FROM fts` }, { sql: `DELETE FROM dirty` }, ...['vectors', 'memory', 'dirty_questions', 'names', 'mentions'].map((t) => ({ sql: `DELETE FROM ${t}` })),
    ...TABLES.map((t) => move(t, '1', t === 'settings' ? 'OR REPLACE' : '')), ...wake, ...drop(),
  ]));
  const merge = async () => {
    // Ciò che qui non esiste si copia in blocco; ciò che esiste in entrambi passa dalle regole di unione.
    await a.store.exclusive(async () => {
      const gone = `(SELECT entity_id FROM events WHERE op = 'purge')`;
      const isNew = (t: Entity) => { const own = t === 'notes' ? 'id' : t === 'links' ? 'from_id' : OWNERLESS.includes(t) ? null : 'note_id'; return `id NOT IN (SELECT id FROM ${t})${own ? ` AND (${own} IS NULL OR ${own} NOT IN ${gone})` : ''}${t === 'links' ? ` AND to_id NOT IN ${gone}` : ''}`; };
      await db.batch([
        { sql: `DROP TABLE IF EXISTS restore_new` }, { sql: `CREATE TABLE restore_new(entity TEXT, id TEXT, PRIMARY KEY(entity, id)) WITHOUT ROWID` },
        ...ENTITIES.map((t) => ({ sql: `INSERT OR IGNORE INTO restore_new SELECT '${t}', id FROM ${stage(t)} WHERE ${isNew(t)}` })),
        ...ENTITIES.map((t) => move(t, `id IN (SELECT id FROM restore_new WHERE entity = '${t}')`)),
        move('events', `(entity, entity_id) IN (SELECT entity, id FROM restore_new) AND op <> 'purge'`, 'OR IGNORE'),
        move('clocks', `(entity, entity_id) IN (SELECT entity, id FROM restore_new)`, 'OR IGNORE'),
        move('conflicts', `(entity, entity_id) IN (SELECT entity, id FROM restore_new)`, 'OR IGNORE'),
        move('jobs', `note_id IN (SELECT id FROM restore_new WHERE entity = 'notes')`, 'OR IGNORE'),
        ...wake, { sql: `DROP TABLE restore_new` },
      ]);
    });
    if (top) a.store.clock.observe(top);
    for (let last = ''; ;) {
      const rows = await db.query<never>(`SELECT * FROM restore_events e WHERE hlc > ? AND NOT EXISTS (SELECT 1 FROM events x WHERE x.id = e.id) ORDER BY hlc LIMIT 200`, [last]);
      if (!rows.length) break;
      // Un'eliminazione definitiva contenuta nel backup non cancella ciò che oggi c'è.
      for (const r of rows) { const e = parseEvent(r) as ChangeEvent; if (e.op !== 'purge') await a.store.applyRemote(e, 0); last = e.hlc; }
    }
    await db.batch(drop());
    const isLocal = new Set((await db.query<{ entity_id: string }>(`SELECT DISTINCT entity_id FROM events WHERE entity = 'categories' AND device = ?`, [a.store.clock.device])).map((r) => r.entity_id));
    await joinCategories(a, (x, y) => Number(isLocal.has(y.id)) - Number(isLocal.has(x.id)));
    await a.study.alignAll();
  };
  return {
    manifest, fresh: p.fresh ?? 0, changed: p.changed ?? 0, same: (p.total ?? 0) - (p.fresh ?? 0) - (p.changed ?? 0),
    cancel: () => db.batch(drop()),
    apply: async (mode, onProgress) => {
      try { await copyFiles(onProgress); } catch (e) { await db.batch(drop()); throw e; }
      if (mode === 'replace') { await replace(); if (top) a.store.clock.observe(top); } else await merge();
      a.store.notify();
      await a.flushIndex();
    },
  };
}

// ---------- Markdown
const safe = (s: string) => s.normalize('NFC').replace(/[\\/:*?"<>|#^[\]\p{Cc}]+/gu, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '').slice(0, 80).trim();
const href = (s: string) => s.split('/').map(encodeURIComponent).join('/');
export interface MarkdownWords { noCategory: string; files: string; links: string; extracted: string; untitled: string; courses: string; questions: string; lab: string; type: (t: string) => string; kind: (k: string) => string }
export async function writeMarkdown(a: Archive, files: FileStore, sink: Sink, w: MarkdownWords, onProgress?: Progress): Promise<number> {
  const zip = new ZipOut(sink);
  const cats = new Map((await a.categories()).map((c) => [c.id, c.name]));
  const heads = await a.db.query<{ id: string; category_id: string | null; title: string | null; page: string | null; body: string }>(
    `SELECT id, category_id, title, (SELECT value FROM derived d WHERE d.note_id = notes.id AND d.kind IN ('title','page_title') AND d.deleted_at IS NULL ORDER BY d.kind DESC LIMIT 1) AS page, substr(body, 1, 300) AS body FROM notes WHERE deleted_at IS NULL ORDER BY created_at, id`);
  const used = new Set<string>(), path = new Map<string, string>(), title = new Map<string, string>();
  const unique = (dir: string, base: string, ext: string) => { let p = `${dir}/${base}${ext}`; for (let i = 2; used.has(p.toLowerCase()); i++) p = `${dir}/${base} ${i}${ext}`; used.add(p.toLowerCase()); return p; };
  for (const h of heads) {
    const name = h.title ?? h.page ?? (firstLine(h.body) || w.untitled);
    title.set(h.id, name);
    path.set(h.id, unique(safe(cats.get(h.category_id ?? '') ?? w.noCategory) || w.noCategory, safe(name) || w.untitled, '.md'));
  }
  const filePath = new Map<string, string>();
  const links = await a.allLinks();
  const near = new Map<string, { to: string; type: string }[]>();
  for (const l of links) for (const [x, y] of [[l.from_id, l.to_id], [l.to_id, l.from_id]] as const) { const n = near.get(x); if (n) n.push({ to: y, type: l.type }); else near.set(x, [{ to: y, type: l.type }]); }
  const flat = (x: string) => x.replace(/\s*\n\s*/g, ' ').trim();
  // Quelle scritte nel testo con `::` ci sono già.
  const asked = groupBy(await a.db.query<{ note_id: string; prompt: string; answer: string }>(`SELECT note_id, prompt, answer FROM questions WHERE deleted_at IS NULL AND origin <> 'inline' ORDER BY created_at, id`), (q) => q.note_id);
  for (const c of [...(await a.study.courses()), ...(await a.study.courses(true))]) {
    let md = `# ${c.name}\n${c.goal ? `\n${c.goal}\n` : ''}`;
    for (const x of await a.study.topics(c.id)) md += `\n## ${x.name}\n\n${(await a.study.topicNotes(x.id)).filter((n) => path.has(n.id)).map((n) => `- [${title.get(n.id)!.replace(/[[\]]/g, '')}](../${href(path.get(n.id)!)})\n`).join('')}`;
    await zip.add(unique(w.courses, safe(c.name) || w.untitled, '.md'), one(md), c.updated_at);
  }
  const EXT = { python: '.py', javascript: '.js', sql: '.sql', html: '.html' }, code = (x: Lab, dir: string) => zip.add(unique(dir, safe(x.title) || w.untitled, EXT[x.lang ?? 'html']), one(`${x.body}\n`), x.updated_at);
  for (const x of await labs(a)) {
    if (x.kind !== 'project') { if (x.body.trim()) await code(x, w.lab); continue; }
    const l = await steps(a, x.id), own = await stepCode(a, l.map((s) => s.id));
    let md = `# ${x.title}\n${x.body ? `\n${x.body}\n` : ''}\n`;
    for (const s of l) md += `- [${s.done_at ? 'x' : ' '}] ${flat(s.text)}\n${s.detail ? `  ${flat(s.detail)}\n` : ''}${s.note ? `\n${s.note.split('\n').map((y) => `  ${y}`).join('\n')}\n\n` : ''}`;
    await zip.add(unique(w.lab, safe(x.title) || w.untitled, '.md'), one(md), x.updated_at);
    for (const y of own.values()) await code(y, w.lab);
  }
  let done = 0;
  for (const h of heads) {
    const [n, att, der, tags] = await Promise.all([a.note(h.id), a.attachments(h.id), a.derived(h.id), a.noteTags(h.id)]) as [Note, Attachment[], Derived[], { name: string }[]];
    const y = (v: unknown) => JSON.stringify(v);
    let md = `---\nid: ${n.id}\ntitle: ${y(title.get(h.id))}\ncreated: ${new Date(n.created_at).toISOString()}\nupdated: ${new Date(n.updated_at).toISOString()}\n${n.source_url ? `source: ${y(n.source_url)}\n` : ''}${tags.length ? `tags: [${tags.map((t) => y(t.name)).join(', ')}]\n` : ''}---\n\n${n.title ? `# ${n.title}\n\n` : ''}${n.body}\n`;
    const list: string[] = [];
    for (const f of att) {
      let p = filePath.get(f.sha256);
      if (!p && (await files.has(f.sha256))) {
        const dot = f.name.lastIndexOf('.'), base = dot > 0 ? f.name.slice(0, dot) : f.name, ext = dot > 0 ? '.' + safe(f.name.slice(dot + 1)) : '';
        p = unique(w.files, safe(base) || 'file', ext);
        filePath.set(f.sha256, p);
        await zip.add(p, pieces(files, f.sha256, await files.size(f.sha256)), n.created_at, false);
      }
      if (p) list.push(`${f.mime.startsWith('image/') ? '!' : ''}[${f.name.replace(/[[\]]/g, '')}](../${href(p)})`);
    }
    if (list.length) md += `\n## ${w.files}\n\n${list.join('\n\n')}\n`;
    const ln = near.get(h.id);
    if (ln) md += `\n## ${w.links}\n\n${ln.map((l) => `- ${w.type(l.type)}: [${title.get(l.to)!.replace(/[[\]]/g, '')}](../${href(path.get(l.to)!)})`).join('\n')}\n`;
    const qs = asked.get(h.id);
    if (qs) md += `\n## ${w.questions}\n\n${qs.map((q) => `- ${flat(q.prompt)} :: ${flat(q.answer)}`).join('\n')}\n`;
    const extra = der.filter((d) => !['title', 'page_title', 'page_image'].includes(d.kind));
    if (extra.length) md += `\n## ${w.extracted}\n\n${extra.map((d) => `### ${w.kind(d.kind)}\n\n${d.value}`).join('\n\n')}\n`;
    await zip.add(path.get(h.id)!, one(md), n.updated_at);
    onProgress?.(++done, heads.length);
  }
  await zip.close();
  return heads.length;
}
