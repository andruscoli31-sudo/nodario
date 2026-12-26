import sqlite3InitModule, { type Database } from '@sqlite.org/sqlite-wasm';
import type { SqlValue, Stmt } from '@nodario/core/driver';

/** Archivio per il browser: serve allo sviluppo e alle prove automatiche, con lo stesso SQL del telefono. */
const ready: Promise<Database> = (async () => {
  const sqlite = await sqlite3InitModule();
  // dopo una ricarica la pagina di prima può tenere occupato il file per qualche istante
  const again = { name: 'diario', forceReinitIfPreviouslyFailed: true };
  for (let i = 0; i < 20; i++) {
    try {
      const pool = await sqlite.installOpfsSAHPoolVfs(again);
      return new pool.OpfsSAHPoolDb('/diario.db');
    } catch {
      if (!navigator.storage?.getDirectory) break;
      await new Promise((ok) => setTimeout(ok, 100));
    }
  }
  return new sqlite.oo1.DB(':memory:');
})();
type Msg = { id: number; q?: Stmt; b?: Stmt[] };
self.onmessage = async ({ data: { id, q, b } }: MessageEvent<Msg>) => {
  const bind = (s: Stmt) => (s.params?.length ? s.params : undefined);
  try {
    const db = await ready;
    if (q)
      postMessage({
        id,
        r: db.exec({ sql: q.sql, bind: bind(q), rowMode: 'object', returnValue: 'resultRows' }) as Record<
          string,
          SqlValue
        >[],
      });
    else {
      db.exec('BEGIN');
      try {
        for (const s of b!) db.exec({ sql: s.sql, bind: bind(s) });
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
      postMessage({ id });
    }
  } catch (e) {
    postMessage({ id, e: String(e) });
  }
};
