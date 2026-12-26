/** Funzioni pure sul testo: normalizzazione (C8), hashtag (C5), conteggio parole (C3). */

const DIACRITICS = /[̀-ͯ]/g;

/** Minuscole, senza accenti né segni diacritici: «Perché» → «perche». */
export function normalize(s: string): string {
  return s.normalize('NFD').replace(DIACRITICS, '').toLowerCase();
}

export const TAG_RE = /#[\p{L}\p{N}_]+/gu;

export function hashtagsIn(text: string): string[] {
  return [...new Set((text.match(TAG_RE) ?? []).map((t) => t.toLowerCase()))];
}

const WORD_RE = /[\p{L}\p{N}][\p{L}\p{N}'’_-]*/gu;

export function wordCount(text: string): number {
  // Esclude i marcatori di formattazione.
  return (text.match(WORD_RE) ?? []).length;
}

export function paragraphsOf(text: string): string[] {
  return text
    .split(/\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Vera se `word` compare come parola intera in `text` (indifferente ad accenti e maiuscole). */
export function hasWholeWord(text: string, word: string): boolean {
  const t = normalize(text);
  const w = normalize(word.trim());
  if (!w) return false;
  let i = t.indexOf(w);
  while (i >= 0) {
    const before = i === 0 ? '' : t[i - 1]!;
    const after = t[i + w.length] ?? '';
    if (!/[\p{L}\p{N}]/u.test(before) && !/[\p{L}\p{N}]/u.test(after)) return true;
    i = t.indexOf(w, i + 1);
  }
  return false;
}

export function excerpt(text: string, max = 140): string {
  const plain = stripFormatting(text).replace(/\s+/g, ' ').trim();
  return plain.length > max ? plain.slice(0, max - 1).trimEnd() + '…' : plain;
}

/** Toglie la formattazione leggera (vedi format.ts) per anteprime e ricerca. */
export function stripFormatting(text: string): string {
  return text
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*[-*]\s+/gm, '')
    .replace(/^\s*\d+[.)]\s+/gm, '');
}

/** Hashtag in corso di scrittura al cursore, per il completamento automatico. */
export function hashtagAtCursor(text: string, cursor: number): { start: number; prefix: string } | null {
  const before = text.slice(0, cursor);
  const m = /(^|\s)(#[\p{L}\p{N}_]*)$/u.exec(before);
  if (!m) return null;
  return { start: cursor - m[2]!.length, prefix: m[2]!.toLowerCase() };
}
