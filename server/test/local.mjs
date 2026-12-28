// Il server vero, eseguito in locale con lo stesso motore di Cloudflare. Serve alle prove e allo sviluppo.
import { build } from 'esbuild';
import { Miniflare } from 'miniflare';
import { readdirSync, readFileSync } from 'node:fs';
const at = (p) => new URL(p, import.meta.url).pathname;
// Le tabelle si creano, e le prove le leggono, da dentro il server: l'accesso diretto al database di Miniflare è sincrono e ogni tanto fallisce.
const ENTRY = `import app from '../src/index.ts'; export * from '../src/index.ts';
export default { ...app, async fetch(q, env, ctx) { if (new URL(q.url).pathname !== '/prova/sql') return app.fetch(q, env, ctx); let r; for (const s of await q.json()) r = await env.DB.prepare(s).all(); return Response.json(r?.results ?? []); } };`;
export async function startServer({ key, port }) {
  const out = await build({ stdin: { contents: ENTRY, resolveDir: at('.'), loader: 'ts' }, bundle: true, format: 'esm', write: false, conditions: ['workerd', 'worker', 'import'], external: ['node:*', 'cloudflare:*'] });
  const mf = new Miniflare({ modules: true, script: out.outputFiles[0].text, compatibilityDate: '2026-07-01', d1Databases: ['DB'], bindings: { OWNER_KEY: key }, ...(port ? { port } : {}) });
  const sql = readdirSync(at('../migrations')).sort().flatMap((f) => readFileSync(at(`../migrations/${f}`), 'utf8').split(';\n').filter((x) => x.trim()));
  await query(mf, sql);
  return mf;
}
/** Esegue i comandi nel database del server di prova e dà le righe dell'ultimo. */
export async function query(mf, sql) {
  const r = await mf.dispatchFetch('http://prova/prova/sql', { method: 'POST', body: JSON.stringify([sql].flat()) });
  if (!r.ok) throw new Error(await r.text());
  return r.json();
}
