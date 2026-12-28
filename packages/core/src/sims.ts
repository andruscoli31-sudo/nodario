import { shuffle } from './kinds.ts';

/**
 * I simulatori, senza interfaccia: ogni passo dice che cosa è appena successo e che cosa si può prevedere. A parità di seme fanno sempre
 * la stessa cosa, così si possono provare e ripetere. Le frasi stanno in `words.ts`: qui ci sono solo le loro chiavi.
 */
export type SimId = 'sort' | 'search' | 'path' | 'binary' | 'gradient' | 'neuron' | 'temperature';
export const SIMS: SimId[] = ['sort', 'search', 'path', 'binary', 'gradient', 'neuron', 'temperature'];
type Values = Record<string, string | number>;
/** Un'opzione che comincia con `@` è una chiave di testo, le altre si mostrano come sono. */
export interface SimAsk { key: string; v?: Values; options: string[]; right: string[] }
export interface Frame<S> { state: S; say: string; v?: Values; ask?: SimAsk }

const rng = (seed: string) => { let h = 2166136261; for (const c of seed) h = Math.imul(h ^ c.codePointAt(0)!, 16777619); return () => { h = (h + 0x6d2b79f5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
/** Fino a quattro opzioni numeriche, con quella giusta dentro, in ordine. */
const near = (right: number, all: number[], seed: string): string[] => [...new Set([right, ...shuffle(all.filter((x) => x !== right), seed)])].slice(0, 4).sort((a, b) => a - b).map(String);

// ---------- ordinamento
export type SortWay = 'bubble' | 'selection' | 'insertion';
export interface SortState { list: number[]; hot: number[]; done: number[] }
export function sortSim(way: SortWay, seed: string, n = 6): Frame<SortState>[] {
  const all = Array.from({ length: 9 }, (_, i) => i + 1);
  let list = shuffle(all, seed).slice(0, n);
  if (list.every((x, i) => !i || list[i - 1]! < x)) list = list.reverse();
  const out: Frame<SortState>[] = [], done: number[] = [];
  const put = (hot: number[], say: string, v?: Values, ask?: SimAsk) => out.push({ state: { list: [...list], hot, done: [...done] }, say, v, ask });
  const swap = (i: number, j: number) => { [list[i], list[j]] = [list[j]!, list[i]!]; };
  if (way === 'bubble') {
    let say = 'sim.sort.bubble', v: Values | undefined;
    for (let end = n - 1; end > 0; end--) {
      let moved = false;
      for (let i = 0; i < end; i++) {
        const a = list[i]!, b = list[i + 1]!, up = a > b;
        put([i, i + 1], say, v, { key: 'sim.sort.swap?', v: { a, b }, options: ['@sim.yes', '@sim.no'], right: [up ? '@sim.yes' : '@sim.no'] });
        if (up) { swap(i, i + 1); moved = true; }
        say = up ? 'sim.sort.swapped' : 'sim.sort.kept'; v = { a, b };
      }
      done.push(end);
      if (!moved) break;
      say = 'sim.sort.bottom'; v = { a: list[end]! };
    }
  } else if (way === 'selection') {
    let say = 'sim.sort.selection', v: Values | undefined;
    for (let i = 0; i < n - 1; i++) {
      const rest = list.slice(i), min = Math.min(...rest), j = list.indexOf(min);
      put([i], say, v, { key: 'sim.sort.which?', v: { n: i + 1 }, options: near(min, rest, seed + i), right: [String(min)] });
      swap(i, j); done.push(i); say = 'sim.sort.picked'; v = { a: min, n: i + 1 };
    }
  } else {
    let say = 'sim.sort.insertion', v: Values | undefined;
    done.push(0);
    for (let i = 1; i < n; i++) {
      const x = list[i]!, k = list.slice(0, i).filter((y) => y > x).length;
      put([i], say, v, { key: 'sim.sort.jump?', v: { a: x }, options: near(k, Array.from({ length: i + 1 }, (_, y) => y), seed + i), right: [String(k)] });
      list.splice(i, 1); list.splice(i - k, 0, x); done.push(i); say = k ? 'sim.sort.jumped' : 'sim.sort.stayed'; v = { a: x, n: k };
    }
  }
  done.splice(0, done.length, ...list.keys());
  put([], 'sim.sort.end', { n: out.length });
  return out;
}

// ---------- ricerca binaria
export interface SearchState { list: number[]; lo: number; hi: number; mid: number; found: boolean }
export function searchSim(seed: string, n = 15): Frame<SearchState>[] {
  const r = rng(seed), list: number[] = [];
  for (let x = 1 + Math.floor(r() * 5); list.length < n; x += 1 + Math.floor(r() * 6)) list.push(x);
  const out: Frame<SearchState>[] = [];
  let at = Math.floor(r() * n), lo = 0, hi = n - 1, say = 'sim.search.start', v: Values = {};
  // Trovarlo al primo colpo non insegna niente.
  if (at === (n - 1) >> 1) at = n - 2;
  const target = list[at]!;
  v = { a: target };
  for (;;) {
    const mid = (lo + hi) >> 1, x = list[mid]!, right = x === target ? '@sim.search.here' : target < x ? '@sim.search.left' : '@sim.search.right';
    out.push({ state: { list, lo, hi, mid, found: false }, say, v, ask: { key: 'sim.search.where?', v: { a: target, b: x }, options: ['@sim.search.left', '@sim.search.here', '@sim.search.right'], right: [right] } });
    if (x === target) { out.push({ state: { list, lo: mid, hi: mid, mid, found: true }, say: 'sim.search.end', v: { a: target, n: out.length, m: mid + 1 } }); return out; }
    if (target < x) hi = mid - 1; else lo = mid + 1;
    say = target < x ? 'sim.search.cutRight' : 'sim.search.cutLeft'; v = { b: x, n: hi - lo + 1 };
  }
}

// ---------- strada più breve
export interface PathNode { id: string; x: number; y: number }
export interface PathState { nodes: PathNode[]; edges: [string, string, number][]; dist: Record<string, number>; from: Record<string, string>; done: string[]; now: string | null; route: string[] }
const PLACES: PathNode[] = [{ id: 'A', x: 40, y: 125 }, { id: 'B', x: 130, y: 45 }, { id: 'C', x: 130, y: 205 }, { id: 'D', x: 245, y: 45 }, { id: 'E', x: 245, y: 205 }, { id: 'F', x: 325, y: 125 }];
const ROADS = ['AB', 'AC', 'BC', 'BD', 'CE', 'DE', 'DF', 'EF'];
export function pathSim(seed: string): Frame<PathState>[] {
  const r = rng(seed), edges = ROADS.map((e): [string, string, number] => [e[0]!, e[1]!, 1 + Math.floor(r() * 9)]), out: Frame<PathState>[] = [];
  const dist: Record<string, number> = { A: 0 }, from: Record<string, string> = {}, done: string[] = [];
  const frame = (say: string, v: Values | undefined, now: string | null, ask?: SimAsk, route: string[] = []) => out.push({ state: { nodes: PLACES, edges, dist: { ...dist }, from: { ...from }, done: [...done], now, route }, say, v, ask });
  const visit = (id: string): number => {
    let better = 0;
    done.push(id);
    for (const [a, b, w] of edges) { const to = a === id ? b : b === id ? a : null; if (!to || done.includes(to)) continue; const d = dist[id]! + w; if (dist[to] === undefined || d < dist[to]!) { dist[to] = d; from[to] = id; better++; } }
    return better;
  };
  visit('A');
  let say = 'sim.path.start', v: Values | undefined, now = 'A';
  while (!done.includes('F')) {
    const wait = Object.keys(dist).filter((x) => !done.includes(x)).sort(), min = Math.min(...wait.map((x) => dist[x]!)), best = wait.filter((x) => dist[x] === min);
    const left = PLACES.map((p) => p.id).filter((x) => !done.includes(x));
    // Quando resta solo l'arrivo si chiede quanto è lunga la strada: la fermata sarebbe ovvia.
    frame(say, v, now, left.length === 1 ? { key: 'sim.path.total?', options: near(min, [min - 2, min - 1, min + 1, min + 2, min + 3].filter((x) => x > 0), seed), right: [String(min)] } : { key: 'sim.path.next?', options: wait.length > 1 ? wait : left.slice(0, 4), right: best });
    now = best[0]!; const via = from[now]!, better = visit(now);
    say = better ? 'sim.path.visit' : 'sim.path.nothing'; v = { a: now, n: dist[now]!, b: via };
  }
  const route = ['F'];
  while (route[0] !== 'A') route.unshift(from[route[0]!]!);
  frame('sim.path.end', { n: dist.F!, list: route.join(' → ') }, 'F', undefined, route);
  return out;
}

// ---------- numeri binari
export const bitsOf = (n: number, size = 8): (0 | 1)[] => Array.from({ length: size }, (_, i) => ((n >> (size - 1 - i)) & 1) as 0 | 1);
export const valueOf = (bits: readonly number[]): number => bits.reduce((n, b) => n * 2 + b, 0);
export const binaryGoal = (seed: string, level: number): number => { const r = rng(seed + level), top = level < 2 ? 15 : level < 5 ? 63 : 255; return 1 + Math.floor(r() * top); };

// ---------- discesa del gradiente
export type Curve = 'bowl' | 'valleys';
export type Descent = 'good' | 'slow' | 'bounce' | 'away' | 'local';
export const CURVES: Record<Curve, { f: (x: number) => number; d: (x: number) => number; low: number }> = {
  bowl: { f: (x) => x * x, d: (x) => 2 * x, low: 0 },
  // Due valli: quella di destra è più bassa.
  valleys: { f: (x) => 0.25 * x ** 4 - 2 * x * x - 0.9 * x + 5.9, d: (x) => x ** 3 - 4 * x - 0.9, low: 2.1052 },
};
export function descend(curve: Curve, rate: number, start: number, steps = 24): { xs: number[]; end: Descent } {
  const { d, low } = CURVES[curve], xs = [start];
  for (let i = 0; i < steps; i++) { const x = xs.at(-1)!, y = x - rate * d(x); xs.push(Math.max(-1e6, Math.min(1e6, y))); if (Math.abs(y) > 12) return { xs, end: 'away' }; }
  const last = xs.at(-1)!, flips = xs.slice(1, -1).filter((x, i) => Math.sign(x - xs[i]!) !== Math.sign(xs[i + 2]! - x) && Math.abs(xs[i + 2]! - x) > 0.05).length;
  if (Math.abs(d(last)) < 0.12 && flips < 5) return { xs, end: Math.abs(last - low) < 0.25 ? 'good' : 'local' };
  return { xs, end: flips >= 4 ? 'bounce' : 'slow' };
}

// ---------- neurone
export type Gate = 'and' | 'or' | 'nand' | 'xor';
export const GATES: Record<Gate, [0 | 1, 0 | 1, 0 | 1, 0 | 1]> = { and: [0, 0, 0, 1], or: [0, 1, 1, 1], nand: [1, 1, 1, 0], xor: [0, 1, 1, 0] };
export const INPUTS: [0 | 1, 0 | 1][] = [[0, 0], [0, 1], [1, 0], [1, 1]];
export const fire = (w: [number, number, number], [a, b]: readonly [number, number]): 0 | 1 => (w[0] * a + w[1] * b + w[2] > 0 ? 1 : 0);

// ---------- temperatura
export const softmax = (scores: number[], t: number): number[] => { const top = Math.max(...scores), e = scores.map((s) => Math.exp((s - top) / Math.max(t, 0.01))), sum = e.reduce((a, b) => a + b, 0); return e.map((x) => x / sum); };
export function draw(p: number[], n: number, seed: string): number[] { const r = rng(seed); return Array.from({ length: n }, () => { let x = r(); const i = p.findIndex((q) => (x -= q) < 0); return i < 0 ? p.length - 1 : i; }); }
