import type { SqlDriver, Stmt } from '@nodario/core/driver';
import { b64, type KeyEnvelope } from './crypto';

/**
 * Archivio del Diario: un file SQLite tutto suo (`diario.db`), separato da quello di Nodario e
 * fuori dalla memoria della WebView, che Android può svuotare. Le foto sono file accanto al database.
 * Ogni voce è testo: JSON in chiaro, oppure `~` seguito dal contenuto cifrato con la chiave del PIN.
 */
export type { SqlDriver, Stmt };

/** File delle foto. I nomi li sceglie l'archivio: lettere, cifre e punti. */
export interface BlobFiles {
  write(name: string, bytes: Uint8Array): Promise<void>;
  read(name: string): Promise<Uint8Array | null>;
  remove(names: string[]): Promise<void>;
  list(): Promise<string[]>;
}

export interface Env {
  db: SqlDriver;
  files: BlobFiles;
}

/** Le migrazioni si aggiungono in fondo; quelle pubblicate non si toccano. */
const MIGRATIONS: string[][] = [
  [
    // date: solo per le foto, così si leggono quelle di un giorno senza decifrare tutto
    `CREATE TABLE recs(store TEXT NOT NULL, k TEXT NOT NULL, date TEXT, v TEXT NOT NULL, PRIMARY KEY(store, k)) WITHOUT ROWID`,
    `CREATE INDEX recs_date ON recs(store, date) WHERE date IS NOT NULL`,
    `CREATE TABLE blobs(k TEXT PRIMARY KEY, mime TEXT NOT NULL, file TEXT NOT NULL, enc INTEGER NOT NULL, bytes INTEGER NOT NULL) WITHOUT ROWID`,
    `CREATE TABLE meta(k TEXT PRIMARY KEY, v TEXT NOT NULL) WITHOUT ROWID`,
    // Orologio di ogni campo: h = ultima modifica, b = modifica nota al server. Diversi = da inviare.
    `CREATE TABLE clocks(store TEXT NOT NULL, k TEXT NOT NULL, f TEXT NOT NULL, h TEXT NOT NULL, b TEXT NOT NULL DEFAULT '', PRIMARY KEY(store, k, f)) WITHOUT ROWID`,
    `CREATE INDEX clocks_dirty ON clocks(store, k) WHERE h <> b`,
    `CREATE TABLE revs(store TEXT NOT NULL, k TEXT NOT NULL, rev INTEGER NOT NULL, PRIMARY KEY(store, k)) WITHOUT ROWID`,
  ],
];

export async function migrate(db: SqlDriver): Promise<void> {
  const [row] = await db.query<{ user_version: number }>('PRAGMA user_version');
  const from = row?.user_version ?? 0;
  if (from > MIGRATIONS.length) throw new Error('DB_NEWER');
  for (let i = from; i < MIGRATIONS.length; i++)
    await db.batch([...MIGRATIONS[i]!.map((sql) => ({ sql })), { sql: `PRAGMA user_version = ${i + 1}` }]);
}

export type StoreName =
  | 'days'
  | 'events'
  | 'photos'
  | 'categories'
  | 'places'
  | 'countdowns'
  | 'counters'
  | 'calendars'
  | 'proposals'
  | 'links'
  | 'conflicts'
  | 'prefs';

/** Contenuti del diario, esportati e importati con il backup. */
export const RECORD_STORES = [
  'days',
  'events',
  'photos',
  'categories',
  'places',
  'countdowns',
  'counters',
  'calendars',
] as const satisfies StoreName[];

/** Le proposte hanno un percorso proprio con il server: non si uniscono campo per campo. */
export const SYNCED: StoreName[] = [...RECORD_STORES, 'links', 'conflicts', 'prefs'];

export const envelopeToJSON = (e: KeyEnvelope) => ({
  ...e,
  salt: b64.enc(e.salt),
  iv: b64.enc(e.iv),
  wrapped: b64.enc(new Uint8Array(e.wrapped)),
});
export const envelopeFromJSON = (o: ReturnType<typeof envelopeToJSON>): KeyEnvelope => ({
  ...o,
  salt: b64.dec(o.salt),
  iv: b64.dec(o.iv),
  wrapped: b64.dec(o.wrapped).buffer,
});
