import { expect, it } from 'vitest';
import { Archive, buildMetro, findRoute, seedDemo, slotToStop } from '../src/index.ts';
import { NodeDriver } from './node-driver.ts';

const open = () => Archive.open(new NodeDriver());
it('i posti riempiono le fermate senza buchi', () => {
  let last = { stop: 0, k: -1 };
  for (let s = 0; s < 6000; s++) { const n = slotToStop(s); expect(n.stop === last.stop ? n.k === last.k + 1 : n.stop === last.stop + 1 && n.k === 0).toBe(true); last = n; }
});
it('le note non si sovrappongono e non si spostano quando se ne aggiungono altre', async () => {
  const a = await open();
  await seedDemo(a, 1200);
  const m = await buildMetro(a);
  const cell = new Map<string, number>();
  let close = 0;
  for (const n of m.notes) { const k = `${Math.round(n.x / 12)},${Math.round(n.y / 12)}`; if (cell.has(k)) close++; cell.set(k, 1); }
  expect(close).toBeLessThan(m.notes.length * 0.01);
  await a.createCategory({ name: 'Nuova', color: 'lime', icon: 'tag' });
  const c = (await a.categories()).at(-1)!;
  for (let i = 0; i < 30; i++) await a.createNote({ body: `n${i}`, category_id: i % 2 ? c.id : null });
  await a.trash([m.notes[5]!.id]);
  const m2 = await buildMetro(a);
  for (const n of m2.notes) { const o = m.byId.get(n.id); if (o) expect([n.x, n.y]).toEqual([o.x, o.y]); }
});
it('trova il percorso più breve, usa la linea se serve, ammette quando non c’è', async () => {
  const a = await open();
  const c = await a.createCategory({ name: 'C', color: 'red', icon: 'tag' });
  const [x, y, z, w, solo] = [await a.createNote({ body: 'x' }), await a.createNote({ body: 'y', category_id: c }), await a.createNote({ body: 'z', category_id: c }), await a.createNote({ body: 'w' }), await a.createNote({ body: 'solo' })];
  await a.link(x, y); await a.link(z, w, { type: 'source' });
  let m = await buildMetro(a);
  expect(findRoute(m, x, w)!.map((s) => [s.id, s.via])).toEqual([[x, 'start'], [y, 'link'], [z, 'line'], [w, 'link']]);
  expect(findRoute(m, x, solo)).toBeNull();
  await a.link(x, w);
  m = await buildMetro(a);
  expect(findRoute(m, x, w)!.length).toBe(2);
});
