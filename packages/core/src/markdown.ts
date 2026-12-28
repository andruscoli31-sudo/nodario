import type { Root } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmStrikethroughFromMarkdown } from 'mdast-util-gfm-strikethrough';
import { gfmTableFromMarkdown } from 'mdast-util-gfm-table';
import { gfmTaskListItemFromMarkdown } from 'mdast-util-gfm-task-list-item';
import { gfmStrikethrough } from 'micromark-extension-gfm-strikethrough';
import { gfmTable } from 'micromark-extension-gfm-table';
import { gfmTaskListItem } from 'micromark-extension-gfm-task-list-item';
import { fold, unmark } from './text.ts';

/**
 * Le note sono testo semplice da sempre: si riconosce solo la formattazione voluta.
 * Restano fuori il codice fatto con quattro spazi, i titoli sottolineati con `---` e l'HTML, che nelle note vecchie comparirebbero per caso.
 */
const OFF = { disable: { null: ['codeIndented', 'setextUnderline', 'htmlFlow', 'htmlText', 'definition'] } };
export function parseMarkdown(src: string): Root {
  return fromMarkdown(src, {
    extensions: [gfmTable(), gfmStrikethrough({ singleTilde: false }), gfmTaskListItem(), OFF],
    mdastExtensions: [gfmTableFromMarkdown(), gfmStrikethroughFromMarkdown(), gfmTaskListItemFromMarkdown()],
  });
}
/** Il testo mostrato può differire da quello scritto (rientri, caratteri protetti): per ogni carattere mostrato, dove sta nell'originale. */
export function sourceMap(value: string, src: string, start: number, end: number): number[] | null {
  if (src.slice(start, end) === value) return null;
  const at: number[] = [];
  let p = start;
  for (const ch of value) {
    let q = p;
    while (q < end && !src.startsWith(ch, q)) q++;
    if (q >= end) q = Math.min(p, end);
    for (let k = 0; k < ch.length; k++) at.push(Math.min(end, q + k));
    p = Math.min(end, q + ch.length);
  }
  at.push(end);
  return at;
}

const blank = (s: string) => s.replace(/[^\n]/g, ' ');
/** Lo stesso testo, lungo uguale, con il codice sostituito da spazi: lì dentro `::` e `[[` non vogliono dire nulla. */
export function maskCode(body: string): string {
  if (!/[`~]/.test(body)) return body;
  let out = '', fence: string | null = null;
  for (const line of body.split(/(?<=\n)/)) {
    const m = /^\s*(?:[>\-*+]\s+|\d+[.)]\s+)*(`{3,}|~{3,})([^\n]*)/.exec(line);
    if (fence) { out += blank(line); if (m && m[1]!.startsWith(fence) && !m[2]!.trim()) fence = null; continue; }
    if (m && !(m[1]![0] === '`' && m[2]!.includes('`'))) { fence = m[1]!; out += blank(line); continue; }
    out += line.replace(/(`+)(?!`)([^\n]*?[^`\n])\1(?!`)/g, blank);
  }
  return out;
}

export interface WikiLink { start: number; end: number; target: string; label: string; embed: boolean }
/** `[[Titolo]]`, `[[Titolo|testo mostrato]]` e `![[figura.png]]`. La parte dopo `#` indica un punto della nota e qui si ignora. */
export function wikiLinks(body: string, masked = maskCode(body)): WikiLink[] {
  if (!masked.includes('[[')) return [];
  const out: WikiLink[] = [];
  for (const m of masked.matchAll(/(!?)\[\[([^[\]\n|]+)(?:\|([^[\]\n]*))?\]\]/g)) {
    const target = m[2]!.replace(/#.*$/, '').trim();
    if (target) out.push({ start: m.index, end: m.index + m[0].length, target, label: m[3]?.trim() || m[2]!.trim(), embed: !!m[1] });
  }
  return out;
}
/** Tutti i rimandi ad altre note: quelli tra parentesi quadre e i collegamenti a file `.md` di altre app. */
export function noteLinks(body: string): WikiLink[] {
  const masked = maskCode(body), out = wikiLinks(body, masked).filter((l) => !l.embed);
  if (masked.includes('](')) for (const m of masked.matchAll(/(?<!!)\[([^\]\n]*)\]\(<?([^):\n>]+\.md)(?:#[^)\n]*)?>?\)/gi)) { let target = m[2]!; try { target = decodeURIComponent(target); } catch { /* resta com'è */ } out.push({ start: m.index, end: m.index + m[0].length, target, label: m[1] || target, embed: false }); }
  return out;
}
/** Chiave con cui un titolo e un collegamento si riconoscono: senza accenti, maiuscole, cartelle ed estensione. */
export const nameKey = (s: string): string => fold(s.replace(/\.(md|markdown|txt)$/i, '').replace(/^.*\//, '').replace(/\s+[0-9a-f]{32}$/i, '')).replace(/[\\:*?"<>|#^[\]]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);

export interface InlineQuestion { start: number; end: number; prompt: string; answer: string }
/** Righe `domanda :: risposta`. Servono gli spazi attorno a `::`, così `std::vector` e `a[::2]` restano testo. */
export function inlineQuestions(body: string): InlineQuestion[] {
  if (!body.includes(' :: ')) return [];
  const out: InlineQuestion[] = [], masked = maskCode(body);
  for (let start = 0; start <= body.length;) {
    let end = body.indexOf('\n', start);
    if (end < 0) end = body.length;
    const row = body.slice(start, end), sep = [...row.matchAll(/(?<=\s)::(?=\s)/g)].find((m) => masked.startsWith('::', start + m.index)), cut = sep ? start + sep.index : -1;
    if (cut >= 0 && !/^\s*\|/.test(row)) {
      const prompt = body.slice(start, cut).replace(/^\s*(?:(?:[>\-*+]|\d+[.)]|#{1,6}|\[[ xX]\])\s+)*/, '').trim(), answer = body.slice(cut + 2, end).trim();
      if (prompt && answer) out.push({ start, end, prompt, answer });
    }
    start = end + 1;
  }
  return out;
}

export interface FrontMatter { data: Record<string, string | string[]>; end: number }
/** Intestazione `---` in cima ai file di altre app: solo coppie semplici ed elenchi, tutto il resto si lascia com'è. */
export function frontMatter(src: string): FrontMatter | null {
  const m = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(src);
  if (!m) return null;
  const data: Record<string, string | string[]> = {}, bare = (s: string) => s.trim().replace(/^(["'])([\s\S]*)\1$/, '$2');
  let key = '';
  for (const line of m[1]!.split(/\r?\n/)) {
    const pair = /^([\p{L}\p{N}_ -]+):\s*(.*)$/u.exec(line), item = /^\s*-\s+(.*)$/.exec(line);
    if (item && key) { const v = data[key]; data[key] = [...(Array.isArray(v) ? v : v ? [v] : []), bare(item[1]!)]; continue; }
    if (!pair) { if (line.trim() && !line.trim().startsWith('#')) return null; continue; }
    key = pair[1]!.trim().toLowerCase();
    const v = pair[2]!.trim(), list = /^\[(.*)\]$/.exec(v);
    data[key] = list ? list[1]!.split(',').map(bare).filter(Boolean) : bare(v);
  }
  return { data, end: m[0].length };
}

/** Testo leggibile senza i segni di formattazione, per anteprime e titoli. */
export function plain(md: string): string {
  const fm = md.startsWith('---') ? frontMatter(md) : null;
  return (fm ? md.slice(fm.end) : md).split('\n').map((l) => (/^\s*(`{3,}|~{3,})/.test(l) || /^\s*\|?[\s:|-]*-{3,}[\s:|-]*$/.test(l) ? ''
    : unmark(l.replace(/^\s*(?:(?:[>\-*+]|#{1,6})\s+)*(?:\[[ xX]\]\s+)?/, '').replace(/^\s*\|(.*)\|\s*$/, (_, r: string) => r.replaceAll('|', ' '))))).join('\n');
}
