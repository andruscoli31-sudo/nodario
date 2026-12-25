import type { SqlValue, Stmt } from '@nodario/core/driver';
import { b64 } from '../storage/crypto';
import type { Env } from '../storage/db';
import { DiarioNative, isNative } from './native';

/** Archivio del telefono: database e foto passano dal codice Android, fuori dalla WebView. */
function nativeEnv(): Env {
  return {
    db: {
      async query<T>(sql: string, params: SqlValue[] = []) {
        const { cols, rows } = await DiarioNative.query({ sql, params });
        return rows.map((r) => Object.fromEntries(cols.map((c, i) => [c, r[i]]))) as T[];
      },
      batch: (stmts: Stmt[]) =>
        DiarioNative.batch({ stmts: stmts.map((s) => ({ sql: s.sql, params: s.params ?? [] })) }),
    },
    files: {
      write: (name, bytes) => DiarioNative.photoWrite({ name, data: b64.enc(bytes) }),
      read: async (name) => {
        const { data } = await DiarioNative.photoRead({ name });
        return data === undefined || data === null ? null : b64.dec(data);
      },
      remove: (names) => DiarioNative.photoRemove({ names }),
      list: async () => (await DiarioNative.photoList()).names,
    },
  };
}

/** Archivio di prova nel browser: SQLite in un worker, foto nella memoria della pagina. */
async function webEnv(): Promise<Env> {
  const worker = new Worker(new URL('./dbworker.ts', import.meta.url), { type: 'module' });
  const wait = new Map<number, { ok: (v: never) => void; no: (e: Error) => void }>();
  let n = 0;
  worker.onmessage = ({ data }: MessageEvent<{ id: number; r?: never; e?: string }>) => {
    const w = wait.get(data.id)!;
    wait.delete(data.id);
    if (data.e) w.no(new Error(data.e));
    else w.ok(data.r as never);
  };
  const call = <T>(m: object) =>
    new Promise<T>((ok, no) => {
      const id = n++;
      wait.set(id, { ok: ok as never, no });
      worker.postMessage({ id, ...m });
    });
  const cache = await caches.open('diario-foto');
  const url = (name: string) => '/foto/' + name;
  return {
    db: { query: (sql, params) => call({ q: { sql, params } }), batch: (b) => call({ b }) },
    files: {
      write: (name, bytes) => cache.put(url(name), new Response(bytes as BodyInit)),
      read: async (name) => {
        const r = await cache.match(url(name));
        return r ? new Uint8Array(await r.arrayBuffer()) : null;
      },
      remove: async (names) => void (await Promise.all(names.map((x) => cache.delete(url(x))))),
      list: async () => (await cache.keys()).map((r) => r.url.split('/').pop()!),
    },
  };
}

export const openEnv = async (): Promise<Env> => (isNative() ? nativeEnv() : webEnv());
