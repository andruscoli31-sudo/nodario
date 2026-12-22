import { shortId } from './ids.ts';
import { fold } from './text.ts';

/** Un paragrafo della nota con identificatore stabile. `t` serve a riconoscerlo dopo una modifica. */
export interface Block { id: string; start: number; end: number }
export interface Anchor { block: string | null; quote: string; before: string; after: string }

export function paragraphs(body: string): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  const re = /[^\n]*\S[^\n]*/g;
  for (let m = re.exec(body); m; m = re.exec(body)) out.push({ start: m.index, end: m.index + m[0].length });
  return out;
}
function grams(s: string): Map<string, number> {
  const f = fold(s).replace(/\s+/g, ' ');
  const m = new Map<string, number>();
  for (let i = 0; i < Math.max(1, f.length - 1); i++) m.set(f.slice(i, i + 2), (m.get(f.slice(i, i + 2)) ?? 0) + 1);
  return m;
}
export function similarity(a: string, b: string): number {
  if (a === b) return 1;
  const x = grams(a), y = grams(b);
  let hit = 0, n = 0;
  for (const [g, c] of x) { hit += Math.min(c, y.get(g) ?? 0); n += c; }
  for (const c of y.values()) n += c;
  return n ? (2 * hit) / n : 0;
}

/** Ricalcola i blocchi conservando gli identificatori dei paragrafi uguali o simili. */
export function reblock(body: string, prevBody = '', prev: Block[] = []): Block[] {
  const now = paragraphs(body);
  const ids: (string | undefined)[] = now.map(() => undefined);
  const free = new Set(prev);
  const text = (b: { start: number; end: number }, src: string) => src.slice(b.start, b.end).trim();
  now.forEach((p, i) => {
    for (const b of free) if (text(b, prevBody) === text(p, body)) { ids[i] = b.id; free.delete(b); break; }
  });
  if (free.size && free.size * now.length < 40_000) {
    const pairs: [number, number, Block][] = [];
    now.forEach((p, i) => { if (!ids[i]) for (const b of free) { const s = similarity(text(p, body), text(b, prevBody)); if (s > 0.45) pairs.push([s, i, b]); } });
    pairs.sort((a, b) => b[0] - a[0]);
    for (const [, i, b] of pairs) if (!ids[i] && free.has(b)) { ids[i] = b.id; free.delete(b); }
  }
  return now.map((p, i) => ({ id: ids[i] ?? shortId(), ...p }));
}

export function makeAnchor(body: string, blocks: Block[], start: number, end: number): Anchor {
  return {
    block: blocks.find((b) => start >= b.start && start <= b.end)?.id ?? null,
    quote: body.slice(start, end), before: body.slice(Math.max(0, start - 24), start), after: body.slice(end, end + 24),
  };
}
export type Resolved = { state: 'exact' | 'moved' | 'changed'; start: number; end: number } | { state: 'lost' };

/** Ritrova la porzione citata anche se la nota è cambiata; se non è possibile lo dichiara. */
export function resolveAnchor(body: string, blocks: Block[], a: Anchor): Resolved {
  const block = blocks.find((b) => b.id === a.block);
  if (block) {
    const i = body.slice(block.start, block.end).indexOf(a.quote);
    if (i >= 0) return { state: 'exact', start: block.start + i, end: block.start + i + a.quote.length };
  }
  const all: number[] = [];
  for (let i = body.indexOf(a.quote); a.quote && i >= 0 && all.length < 50; i = body.indexOf(a.quote, i + 1)) all.push(i);
  if (all.length) {
    const score = (i: number) => (body.slice(Math.max(0, i - 24), i) === a.before ? 2 : 0) + (body.slice(i + a.quote.length, i + a.quote.length + 24) === a.after ? 1 : 0);
    const best = all.reduce((x, y) => (score(y) > score(x) ? y : x));
    return { state: 'moved', start: best, end: best + a.quote.length };
  }
  if (block) return { state: 'changed', start: block.start, end: block.end };
  let best = { s: 0.6, b: undefined as Block | undefined };
  for (const b of blocks) { const s = similarity(body.slice(b.start, b.end), a.quote); if (s > best.s) best = { s, b }; }
  return best.b ? { state: 'changed', start: best.b.start, end: best.b.end } : { state: 'lost' };
}
