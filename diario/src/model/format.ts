/**
 * Formattazione semplice (C1): **grassetto**, elenchi "- " e "1. ", citazioni "> ".
 * Il testo resta testo semplice leggibile; il rendering produce nodi strutturati
 * (mai HTML): i componenti li disegnano con textContent, quindi niente iniezioni.
 */

export type Inline = { text: string; bold: boolean };
export type Block =
  | { type: 'p'; inline: Inline[] }
  | { type: 'quote'; inline: Inline[] }
  | { type: 'ul'; items: Inline[][] }
  | { type: 'ol'; items: Inline[][] };

export function parseInline(s: string): Inline[] {
  const out: Inline[] = [];
  const re = /\*\*(.+?)\*\*/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push({ text: s.slice(last, m.index), bold: false });
    out.push({ text: m[1]!, bold: true });
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push({ text: s.slice(last), bold: false });
  return out;
}

export function parseBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trimEnd();
    if (!line.trim()) continue;
    let m: RegExpExecArray | null;
    if ((m = /^\s*[-*]\s+(.*)$/.exec(line))) {
      const prev = blocks[blocks.length - 1];
      if (prev?.type === 'ul') prev.items.push(parseInline(m[1]!));
      else blocks.push({ type: 'ul', items: [parseInline(m[1]!)] });
    } else if ((m = /^\s*\d+[.)]\s+(.*)$/.exec(line))) {
      const prev = blocks[blocks.length - 1];
      if (prev?.type === 'ol') prev.items.push(parseInline(m[1]!));
      else blocks.push({ type: 'ol', items: [parseInline(m[1]!)] });
    } else if ((m = /^\s*>\s?(.*)$/.exec(line))) {
      blocks.push({ type: 'quote', inline: parseInline(m[1]!) });
    } else {
      blocks.push({ type: 'p', inline: parseInline(line) });
    }
  }
  return blocks;
}

/** Operazioni della barra di formattazione su una textarea (puro: testo + selezione → testo + selezione). */
export interface Edit {
  text: string;
  selStart: number;
  selEnd: number;
}

export function toggleBold(text: string, a: number, b: number): Edit {
  const sel = text.slice(a, b);
  if (sel.startsWith('**') && sel.endsWith('**') && sel.length >= 4) {
    const inner = sel.slice(2, -2);
    return { text: text.slice(0, a) + inner + text.slice(b), selStart: a, selEnd: a + inner.length };
  }
  if (text.slice(a - 2, a) === '**' && text.slice(b, b + 2) === '**') {
    return { text: text.slice(0, a - 2) + sel + text.slice(b + 2), selStart: a - 2, selEnd: b - 2 };
  }
  const inner = sel || '';
  return {
    text: text.slice(0, a) + '**' + inner + '**' + text.slice(b),
    selStart: a + 2,
    selEnd: a + 2 + inner.length,
  };
}

/** Aggiunge o toglie un prefisso di riga ("- ", "> ", "1. ") alle righe selezionate. */
export function toggleLinePrefix(text: string, a: number, b: number, kind: 'ul' | 'ol' | 'quote'): Edit {
  const lineStart = text.lastIndexOf('\n', a - 1) + 1;
  let lineEnd = text.indexOf('\n', b);
  if (lineEnd < 0) lineEnd = text.length;
  const lines = text.slice(lineStart, lineEnd).split('\n');
  const re = kind === 'ul' ? /^- / : kind === 'ol' ? /^\d+\. / : /^> /;
  const allHave = lines.every((l) => re.test(l));
  const next = lines.map((l, i) => {
    if (allHave) return l.replace(re, '');
    const clean = l.replace(/^(- |\d+\. |> )/, '');
    return (kind === 'ul' ? '- ' : kind === 'ol' ? `${i + 1}. ` : '> ') + clean;
  });
  const block = next.join('\n');
  return {
    text: text.slice(0, lineStart) + block + text.slice(lineEnd),
    selStart: lineStart,
    selEnd: lineStart + block.length,
  };
}

/** Invio dentro un elenco: continua l'elenco; su voce vuota, lo chiude. */
export function continueList(text: string, cursor: number): Edit | null {
  const lineStart = text.lastIndexOf('\n', cursor - 1) + 1;
  const line = text.slice(lineStart, cursor);
  const m = /^(- |(\d+)\. |> )(.*)$/.exec(line);
  if (!m) return null;
  if (!m[3]!.trim()) {
    const t = text.slice(0, lineStart) + text.slice(cursor);
    return { text: t, selStart: lineStart, selEnd: lineStart };
  }
  const prefix = m[2] ? `${Number(m[2]) + 1}. ` : m[1]!;
  const ins = '\n' + prefix;
  return {
    text: text.slice(0, cursor) + ins + text.slice(cursor),
    selStart: cursor + ins.length,
    selEnd: cursor + ins.length,
  };
}
