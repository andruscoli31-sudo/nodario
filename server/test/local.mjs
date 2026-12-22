// Il server vero, eseguito in locale con lo stesso motore di Cloudflare. Serve alle prove e allo sviluppo.
import { build } from 'esbuild';
import { Miniflare } from 'miniflare';
import { readdirSync, readFileSync } from 'node:fs';
const at = (p) => new URL(p, import.meta.url).pathname;
export async function startServer({ key, port }) {
  const out = await build({ entryPoints: [at('../src/index.ts')], bundle: true, format: 'esm', write: false, conditions: ['workerd', 'worker', 'import'], external: ['node:*', 'cloudflare:*'] });
  const mf = new Miniflare({ modules: true, script: out.outputFiles[0].text, compatibilityDate: '2026-07-01', d1Databases: ['DB'], bindings: { OWNER_KEY: key }, ...(port ? { port } : {}) });
  const db = await mf.getD1Database('DB');
  for (const f of readdirSync(at('../migrations')).sort()) for (const s of readFileSync(at(`../migrations/${f}`), 'utf8').split(';\n').filter((x) => x.trim())) await db.prepare(s).run();
  return mf;
}
