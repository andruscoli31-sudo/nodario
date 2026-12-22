import type { SqlDriver, Stmt } from './driver.ts';

const META = `id TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, deleted_at INTEGER,
  actor_kind TEXT NOT NULL DEFAULT 'user', actor_id TEXT NOT NULL DEFAULT 'me', model TEXT`;

/** Le migrazioni si aggiungono in fondo e non si modificano mai dopo una pubblicazione. */
export const MIGRATIONS: string[][] = [
  [
    `CREATE TABLE notes (rid INTEGER PRIMARY KEY, ${META},
      kind TEXT NOT NULL DEFAULT 'text', title TEXT, body TEXT NOT NULL DEFAULT '', blocks TEXT NOT NULL DEFAULT '[]',
      source_url TEXT, source_key TEXT, source_app TEXT, category_id TEXT, private INTEGER NOT NULL DEFAULT 0,
      pinned INTEGER NOT NULL DEFAULT 0, pending INTEGER NOT NULL DEFAULT 0)`,
    `CREATE INDEX notes_created ON notes(deleted_at, created_at DESC)`,
    `CREATE INDEX notes_category ON notes(category_id)`,
    `CREATE INDEX notes_source ON notes(source_key) WHERE source_key IS NOT NULL`,
    `CREATE TABLE attachments (rid INTEGER PRIMARY KEY, ${META},
      note_id TEXT NOT NULL, name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL DEFAULT 0, sha256 TEXT NOT NULL,
      width INTEGER, height INTEGER, duration REAL, position INTEGER NOT NULL DEFAULT 0)`,
    `CREATE INDEX attachments_note ON attachments(note_id)`,
    `CREATE INDEX attachments_hash ON attachments(sha256)`,
    // Livello separato: tutto ciò che è estratto o generato, mai mescolato all'originale.
    `CREATE TABLE derived (rid INTEGER PRIMARY KEY, ${META},
      note_id TEXT NOT NULL, attachment_id TEXT, kind TEXT NOT NULL, value TEXT NOT NULL)`,
    `CREATE INDEX derived_note ON derived(note_id, kind)`,
    `CREATE TABLE categories (rid INTEGER PRIMARY KEY, ${META},
      name TEXT NOT NULL, color TEXT NOT NULL, icon TEXT NOT NULL, private INTEGER NOT NULL DEFAULT 0, position INTEGER NOT NULL DEFAULT 0)`,
    `CREATE TABLE tags (rid INTEGER PRIMARY KEY, ${META}, note_id TEXT NOT NULL, name TEXT NOT NULL)`,
    `CREATE INDEX tags_note ON tags(note_id)`,
    `CREATE INDEX tags_name ON tags(name)`,
    `CREATE TABLE links (rid INTEGER PRIMARY KEY, ${META},
      from_id TEXT NOT NULL, to_id TEXT NOT NULL, type TEXT NOT NULL DEFAULT 'related', from_anchor TEXT, to_anchor TEXT, remark TEXT)`,
    `CREATE INDEX links_from ON links(from_id)`,
    `CREATE INDEX links_to ON links(to_id)`,
    `CREATE TABLE suggestions (rid INTEGER PRIMARY KEY, ${META},
      note_id TEXT NOT NULL, kind TEXT NOT NULL, dedupe TEXT NOT NULL, payload TEXT NOT NULL, reason TEXT, confidence REAL NOT NULL DEFAULT 0.5,
      status TEXT NOT NULL DEFAULT 'pending')`,
    `CREATE INDEX suggestions_status ON suggestions(status, note_id)`,
    `CREATE INDEX suggestions_dedupe ON suggestions(dedupe)`,
    // Registro di ogni modifica: serve a cronologia, annullamento, provenienza e sincronizzazione.
    `CREATE TABLE events (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, entity TEXT NOT NULL, entity_id TEXT NOT NULL,
      note_id TEXT, op TEXT NOT NULL, patch TEXT NOT NULL, before TEXT NOT NULL, base TEXT NOT NULL, hlc TEXT NOT NULL, at INTEGER NOT NULL,
      actor_kind TEXT NOT NULL, actor_id TEXT NOT NULL, model TEXT, source TEXT, device TEXT NOT NULL, synced INTEGER NOT NULL DEFAULT 0)`,
    `CREATE INDEX events_note ON events(note_id, seq)`,
    `CREATE INDEX events_unsynced ON events(synced) WHERE synced = 0`,
    `CREATE TABLE clocks (entity TEXT NOT NULL, entity_id TEXT NOT NULL, field TEXT NOT NULL, hlc TEXT NOT NULL,
      PRIMARY KEY (entity, entity_id, field)) WITHOUT ROWID`,
    `CREATE TABLE conflicts (rid INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, entity TEXT NOT NULL, entity_id TEXT NOT NULL, note_id TEXT, field TEXT NOT NULL,
      kept TEXT, lost TEXT, lost_actor TEXT NOT NULL, lost_device TEXT NOT NULL, at INTEGER NOT NULL, resolved INTEGER NOT NULL DEFAULT 0)`,
    `CREATE TABLE jobs (id TEXT PRIMARY KEY, note_id TEXT NOT NULL, target TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'queued',
      attempts INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL DEFAULT 0, error TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
      UNIQUE(note_id, target, kind))`,
    `CREATE INDEX jobs_status ON jobs(status, next_at)`,
    `CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID`,
    `CREATE TABLE positions (note_id TEXT PRIMARY KEY, line TEXT NOT NULL, slot INTEGER NOT NULL) WITHOUT ROWID`,
    `CREATE TABLE vectors (note_id TEXT NOT NULL, model TEXT NOT NULL, hash TEXT NOT NULL, vec TEXT NOT NULL, PRIMARY KEY (note_id, model)) WITHOUT ROWID`,
    `CREATE TABLE usage (id TEXT PRIMARY KEY, at INTEGER NOT NULL, provider TEXT NOT NULL, model TEXT NOT NULL, purpose TEXT NOT NULL, tokens_in INTEGER NOT NULL, tokens_out INTEGER NOT NULL)`,
    `CREATE TABLE dirty (note_id TEXT PRIMARY KEY) WITHOUT ROWID`,
    `CREATE VIRTUAL TABLE fts USING fts5(title, tags, body, extra, tokenize = 'unicode61', prefix = '2 3')`,
    `CREATE VIRTUAL TABLE fts_terms USING fts5vocab(fts, row)`,
  ],
  // L'avvio cerca l'orologio più recente: senza indice leggerebbe tutta la cronologia.
  [`CREATE INDEX events_hlc ON events(hlc)`],
];
export const SCHEMA_VERSION = MIGRATIONS.length;

/** Porta il database all'ultima versione; ogni passo è atomico e registra la versione raggiunta. */
export async function migrate(db: SqlDriver, target = SCHEMA_VERSION): Promise<{ from: number; to: number }> {
  await db.batch([{ sql: `CREATE TABLE IF NOT EXISTS schema_version (id INTEGER PRIMARY KEY CHECK (id = 1), version INTEGER NOT NULL)` }]);
  const from = (await db.query<{ version: number }>(`SELECT version FROM schema_version WHERE id = 1`))[0]?.version ?? 0;
  if (from > SCHEMA_VERSION) throw new Error(`NEWER_DATABASE:${from}`);
  for (let v = from; v < target; v++) {
    const stmts: Stmt[] = MIGRATIONS[v]!.map((sql) => ({ sql }));
    stmts.push({ sql: `INSERT INTO schema_version(id, version) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET version = excluded.version`, params: [v + 1] });
    await db.batch(stmts);
  }
  return { from, to: target };
}
