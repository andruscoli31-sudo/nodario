import { expect, it } from 'vitest';
import { binaryGoal, bitsOf, CURVES, descend, draw, fire, GATES, INPUTS, pathSim, searchSim, softmax, sortSim, valueOf, type Frame } from '../src/index.ts';

const seeds = Array.from({ length: 60 }, (_, i) => `s${i}`);
const fair = (l: Frame<unknown>[]) => { for (const [i, f] of l.entries()) { expect(!!f.ask).toBe(i < l.length - 1); if (f.ask) { expect(new Set(f.ask.options).size).toBe(f.ask.options.length); expect(f.ask.options.length).toBeGreaterThan(1); expect(f.ask.right.length).toBeGreaterThan(0); for (const r of f.ask.right) expect(f.ask.options).toContain(r); } } };
it('gli ordinamenti finiscono in ordine e ogni domanda ha la sua risposta', () => {
  for (const way of ['bubble', 'selection', 'insertion'] as const) for (const s of seeds) {
    const l = sortSim(way, s); fair(l); const { list, done } = l.at(-1)!.state; expect(list).toEqual([...list].sort((a, b) => a - b)); expect(done).toHaveLength(6); expect(sortSim(way, s)).toEqual(l);
    expect(l[0]!.state.list).not.toEqual(list);
    // Ciò che si vede dopo è davvero quello che si doveva prevedere.
    if (way === 'bubble') l.slice(0, -1).forEach((f, i) => expect(JSON.stringify(f.state.list) !== JSON.stringify(l[i + 1]!.state.list)).toBe(f.ask!.right[0] === '@sim.yes'));
  }
});
it('la ricerca binaria trova sempre il numero in pochi passi', () => { for (const s of seeds) { const l = searchSim(s); fair(l); expect(l.length).toBeLessThanOrEqual(5); expect(l.length).toBeGreaterThan(2); const e = l.at(-1)!; expect(e.state.found).toBe(true); expect(e.state.list[e.state.mid]).toBe(e.v!.a); } });
it('la strada trovata è davvero la più breve', () => {
  for (const s of seeds) {
    const l = pathSim(s); fair(l); const { edges, dist, route } = l.at(-1)!.state;
    const best = (at: string, seen: string[]): number => (at === 'F' ? 0 : Math.min(Infinity, ...edges.flatMap(([a, b, w]) => { const to = a === at ? b : b === at ? a : null; return to && !seen.includes(to) ? [w + best(to, [...seen, to])] : []; })));
    expect(dist.F).toBe(best('A', ['A'])); expect(route.slice(1).reduce((n, x, i) => n + edges.find(([a, b]) => (a === x && b === route[i]) || (b === x && a === route[i]))![2], 0)).toBe(dist.F);
  }
});
it('binario, gradiente, neurone e temperatura', () => {
  expect([valueOf(bitsOf(42)), bitsOf(5, 4)]).toEqual([42, [0, 1, 0, 1]]); for (const s of seeds) expect(binaryGoal(s, 0)).toBeLessThan(16);
  expect([descend('bowl', 0.2, -3).end, descend('bowl', 0.01, -3).end, descend('bowl', 0.98, -3).end, descend('bowl', 1.2, -3).end, descend('valleys', 0.05, -3).end, descend('valleys', 0.05, 3).end]).toEqual(['good', 'slow', 'bounce', 'away', 'local', 'good']);
  expect(CURVES.valleys.f(2.1)).toBeLessThan(CURVES.valleys.f(-1.9)); expect(Math.abs(CURVES.valleys.d(CURVES.valleys.low))).toBeLessThan(0.01);
  const ok = (w: [number, number, number], g: keyof typeof GATES) => INPUTS.every((x, i) => fire(w, x) === GATES[g][i]); expect([ok([1, 1, -1.5], 'and'), ok([1, 1, -0.5], 'or'), ok([-1, -1, 1.5], 'nand'), ok([1, 1, -0.5], 'xor')]).toEqual([true, true, true, false]);
  // Nessun neurone da solo fa lo XOR con i pesi che si possono scegliere.
  for (let a = -2; a <= 2; a += 0.5) for (let b = -2; b <= 2; b += 0.5) for (let c = -2; c <= 2; c += 0.5) expect(ok([a, b, c], 'xor')).toBe(false);
  const cold = softmax([3, 2, 1], 0.2), hot = softmax([3, 2, 1], 2); expect(cold[0]).toBeGreaterThan(0.99); expect(hot[0]).toBeLessThan(0.6); expect(hot.reduce((x, y) => x + y)).toBeCloseTo(1); expect(draw(cold, 20, 'x').every((i) => i === 0)).toBe(true); expect(new Set(draw(hot, 60, 'x')).size).toBe(3);
});
