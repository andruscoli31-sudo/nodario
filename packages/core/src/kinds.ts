import { fold } from './text.ts';

/**
 * Aperta: la giudica chi risponde. Le altre le controlla l'app: risposta breve esatta, spazi da riempire, scelta, passi in ordine.
 * `prompt` e `answer` restano sempre testo leggibile da solo; ciò che serve al tipo sta in `extra`.
 */
export type Kind = 'open' | 'short' | 'cloze' | 'choice' | 'order';
export const KINDS: Kind[] = ['open', 'short', 'cloze', 'choice', 'order'];
export interface Extra {
  /** Spiegazione facoltativa, mostrata con la soluzione. */
  note?: string;
  /** Risposta breve: altre forme accettate. */
  accept?: string[];
  /** Spazi: il testo intero, con ciò che va nascosto tra doppie graffe. */
  text?: string;
  /** Scelta: le opzioni sbagliate. */
  wrong?: string[];
  /** Ordine: i passi nell'ordine giusto. */
  steps?: string[];
}
export interface Draft { kind: Kind; prompt: string; answer: string; extra?: Extra }
export type Reply = string | string[];
/** Quanto è giusta una risposta. `parts` segue gli spazi o i passi, uno per uno. */
export interface Marked { score: 0 | 0.5 | 1; parts?: (0 | 0.5 | 1)[] }

const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined);
const list = (v: unknown): string[] | undefined => { const l = Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').map((x) => x.trim()).filter(Boolean) : []; return l.length ? l : undefined; };
const strs = (v: unknown): string[] | undefined => { const l = list(v); return l && [...new Set(l)]; };
/** Può arrivare da un file o da un altro telefono: si tiene solo ciò che si riconosce. */
export function readExtra(raw: string | null | undefined): Extra {
  let x: Record<string, unknown>;
  try { x = JSON.parse(raw ?? '{}') as never; } catch { return {}; }
  if (!x || typeof x !== 'object') return {};
  const out: Extra = { note: str(x.note), accept: strs(x.accept), text: str(x.text), wrong: strs(x.wrong), steps: list(x.steps) };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined)) as Extra;
}
const GAP = /\{\{((?:(?!\{\{)[\s\S])+?)\}\}(?!\})/g;
export const gapsOf = (text: string): string[] => [...text.matchAll(GAP)].map((m) => m[1]!.trim()).filter(Boolean);
export const filled = (text: string): string => text.replace(GAP, (_, g: string) => g.trim());
export function gapped(text: string): string { const n = gapsOf(text).length; let i = 0; return text.replace(GAP, () => (n > 1 ? `[${++i}…]` : '[…]')); }

const numbered = (steps: string[]) => steps.map((s, i) => `${i + 1}. ${s}`).join('\n');
/** Mette in ordine una domanda prima di salvarla. `null` se manca qualcosa per poterla chiedere. */
export function compose(d: Draft): { kind: Kind; prompt: string; answer: string; extra: string | null } | null {
  const e = d.extra ?? {}, keep: Extra = str(e.note) ? { note: e.note!.trim() } : {};
  let prompt = d.prompt.trim(), answer = d.answer.trim();
  if (d.kind === 'cloze') { const text = (e.text ?? '').trim(); if (!gapsOf(text).length) return null; keep.text = text; prompt = gapped(text); answer = filled(text); }
  else if (d.kind === 'order') { const steps = list(e.steps); if (!steps || steps.length < 2) return null; keep.steps = steps; answer = numbered(steps); }
  else if (d.kind === 'choice') { const wrong = strs(e.wrong)?.filter((w) => w !== answer); if (!wrong?.length) return null; keep.wrong = wrong; }
  else if (d.kind === 'short') { const accept = strs(e.accept)?.filter((w) => w !== answer); if (accept?.length) keep.accept = accept; }
  if (!prompt || !answer) return null;
  return { kind: d.kind, prompt, answer, extra: Object.keys(keep).length ? JSON.stringify(keep) : null };
}
type Q = { kind: string; prompt?: string; answer: string; extra: string | null };
/**
 * Il tipo con cui si può davvero chiedere. Se mancano i dati, o se domanda e risposta sono state corrette da un'app più vecchia che
 * non conosce i dettagli, torna una domanda aperta: vale il testo che si legge.
 */
export function kindOf(q: Q): Kind {
  const e = readExtra(q.extra);
  return (q.kind === 'cloze' && e.text && gapsOf(e.text).length && filled(e.text) === q.answer && (q.prompt === undefined || gapped(e.text) === q.prompt)) || (q.kind === 'choice' && e.wrong) || (q.kind === 'order' && (e.steps?.length ?? 0) > 1 && numbered(e.steps!) === q.answer) || q.kind === 'short' ? (q.kind as Kind) : 'open';
}

/** Mescola sempre allo stesso modo a parità di seme, così ridisegnando la schermata nulla si sposta. */
export function shuffle<T>(list: T[], seed: string): T[] {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.codePointAt(0)!, 16777619);
  const next = () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [out[i], out[j]] = [out[j]!, out[i]!]; h += 0x6d2b79f5; }
  return out;
}
/** Opzioni o passi da mostrare, mai già nell'ordine giusto. */
export function options(q: Q & { id: string }, seed = ''): string[] {
  const e = readExtra(q.extra), k = kindOf(q);
  if (k === 'choice') return shuffle([q.answer, ...e.wrong!.filter((w) => w !== q.answer)], q.id + seed);
  if (k !== 'order') return [];
  const s = shuffle(e.steps!, q.id + seed);
  return s.every((x, i) => x === e.steps![i]) ? [...s.slice(1), s[0]!] : s;
}

/** La risposta attesa può avere le barre che proteggono i simboli dalla formattazione: chi risponde non le scrive. */
const unescaped = (s: string) => s.replace(/\\([!-/:-@[-`{-~])/g, '$1');
const bare = (s: string) => fold(s.replace(/[`*]/g, '')).replace(/\s+/g, ' ').replace(/^[\s.,;:!?"'«»“”‘’(]+|[\s.,;:!?"'«»“”‘’)]+$/g, '');
function close(a: string, b: string): boolean {
  if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1 || /\d/.test(a + b)) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const [x, y] = [a.slice(i), b.slice(i)];
  // Una lettera cambiata, mancante, in più, o due scambiate.
  return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1) || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}
/** Maiuscole, accenti e punteggiatura ai bordi non contano; un errore di battitura vale quasi. */
export function compare(given: string, right: string[]): 0 | 0.5 | 1 {
  const g = bare(given);
  right = right.flatMap((r) => (r.includes('\\') ? [r, unescaped(r)] : [r]));
  if (!g) return right.some((r) => r.trim() === given.trim() && given.trim()) ? 1 : 0;
  const all = right.map(bare).filter(Boolean);
  return all.includes(g) ? 1 : all.some((r) => close(g, r)) ? 0.5 : 0;
}
export const blank = (r: Reply | null | undefined): boolean => !r || (typeof r === 'string' ? !r.trim() : r.every((x) => !x.trim()));
/** Controlla una risposta. `null` se è vuota o se la domanda è aperta: lì giudica la persona. */
export function mark(q: Q, reply: Reply | null | undefined): Marked | null {
  const k = kindOf(q), e = readExtra(q.extra);
  if (k === 'open' || blank(reply)) return null;
  const list = Array.isArray(reply) ? reply : [reply!];
  if (k === 'short') return { score: compare(list[0]!, [q.answer, ...(e.accept ?? [])]) };
  if (k === 'choice') return { score: list[0] === q.answer ? 1 : 0 };
  const want = k === 'cloze' ? gapsOf(e.text!) : e.steps!, parts = want.map((w, i) => (k === 'cloze' ? compare(list[i] ?? '', [w]) : list[i] === w ? 1 : 0));
  const sum = parts.reduce<number>((a, b) => a + b, 0);
  return { score: sum === want.length ? 1 : sum * 2 >= want.length ? 0.5 : 0, parts };
}
export const replyText = (r: Reply | null | undefined): string => (blank(r) ? '' : Array.isArray(r) ? r.map((x) => x.trim() || '…').join(' / ') : r!.trim());
