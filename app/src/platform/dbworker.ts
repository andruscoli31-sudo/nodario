import sqlite3InitModule, { type Database } from '@sqlite.org/sqlite-wasm';
import type { SqlValue, Stmt } from '@nodario/core';

/** Database per il browser: serve allo sviluppo e alle prove automatiche, con lo stesso SQL dell'app. */
const ready: Promise<Database> = (async () => {
  const sqlite = await sqlite3InitModule();
  try {
    const pool = await sqlite.installOpfsSAHPoolVfs({ name: 'nodario' });
    return new pool.OpfsSAHPoolDb('/nodario.db');
  } catch { return new sqlite.oo1.DB(':memory:'); }
})();
type Msg = { id: number; q?: Stmt; b?: Stmt[] };
self.onmessage = async ({ data: { id, q, b } }: MessageEvent<Msg>) => {
  try {
    const db = await ready;
    if (q) postMessage({ id, r: db.exec({ sql: q.sql, bind: q.params?.length ? q.params : undefined, rowMode: 'object', returnValue: 'resultRows' }) as Record<string, SqlValue>[] });
    else {
      db.exec('BEGIN');
      try { for (const s of b!) db.exec({ sql: s.sql, bind: s.params?.length ? s.params : undefined }); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
      postMessage({ id });
    }
  } catch (e) { postMessage({ id, e: String(e) }); }
};
