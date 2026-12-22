import { expect, it } from 'vitest';
import { Archive, seedDemo } from '../src/index.ts';
import { NodeDriver } from './node-driver.ts';

it('5.000 note: ricerca entro 200 ms', async () => {
  const a = await Archive.open(new NodeDriver());
  const ids = await seedDemo(a, 5000);
  const time = async (f: () => Promise<unknown>) => { const s = performance.now(); await f(); return +(performance.now() - s).toFixed(1); };
  const out: Record<string, number> = { indice: await time(() => a.flushIndex()), elenco: await time(() => a.list()) };
  for (const q of ['farina', 'perch', '汉字', 'grafia', 'neuroni sonno', 'inesistente']) { out[q] = await time(() => a.search(q)); expect(out[q]).toBeLessThan(200); }
  out.simili = await time(() => a.similar(ids[42]!));
  out.riscoperta = await time(() => a.rediscover());
  console.log(JSON.stringify(out));
  expect(out.simili).toBeLessThan(300);
}, 60_000);
