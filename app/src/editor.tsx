import { ArrowLineLeftIcon, ArrowLineRightIcon, BracketsSquareIcon, CheckSquareIcon, CodeIcon, ListBulletsIcon, ListNumbersIcon, QuestionIcon, QuotesIcon, TableIcon, TextBIcon, TextHTwoIcon, TextItalicIcon, type Icon } from '@phosphor-icons/react';
import type { Card } from '@nodario/core';
import { useEffect, useRef, useState } from 'react';
import { app } from './app';
import { t } from './i18n';
import { IconButton } from './ui';

/**
 * Campo di testo con aiuti per la formattazione. Il campo non è mai riscritto da fuori: le tastiere del telefono compongono
 * una parola alla volta e, se il testo cambia sotto di loro, perdono correzione automatica e dettatura.
 */
export interface Editor { box: React.RefObject<HTMLTextAreaElement | null>; hits: Card[]; insert(text: string, back?: number): void; wrap(mark: string): void; lines(mark: string): void; shift(by: 1 | -1): void; pick(c: Card): void; code(lang?: string): boolean; bind: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { ref: React.RefObject<HTMLTextAreaElement | null> } }
const ITEM = /^(\s*(?:>\s*)*)([-*+]|(\d+)([.)]))\s+(\[[ xX]\]\s+)?/;
const inFence = (before: string) => (before.match(/^\s*(```|~~~)/gm)?.length ?? 0) % 2 === 1;

export function useEditor({ initial, onText, not }: { initial: string; onText: (v: string) => void; not?: string }): Editor {
  const box = useRef<HTMLTextAreaElement>(null), composing = useRef(false), busy = useRef(false), asked = useRef('');
  const [hits, setHits] = useState<Card[]>([]);
  const first = useRef(initial);
  /** Come se lo scrivesse la tastiera: resta l'annulla del sistema e l'app riceve il normale evento di scrittura. */
  const type = (from: number, to: number, text: string) => {
    const el = box.current!;
    busy.current = true;
    el.focus({ preventScroll: true });
    el.setSelectionRange(from, to);
    if (!(text ? document.execCommand('insertText', false, text) : from === to || document.execCommand('delete'))) { el.setRangeText(text, from, to, 'end'); el.dispatchEvent(new Event('input', { bubbles: true })); }
    busy.current = false;
  };
  const query = () => { const el = box.current; if (!el || el.selectionStart !== el.selectionEnd) return null; const before = el.value.slice(Math.max(0, el.selectionStart - 80), el.selectionStart); return /\[\[([^[\]\n|]*)$/.exec(before)?.[1] ?? null; };
  const look = () => {
    const q = query(), key = q === null ? '' : `=${q}`;
    if (key === asked.current) return;
    asked.current = key;
    if (q === null) { setHits([]); return; }
    void app.a.titles(q, not, 8).then((r) => { if (asked.current === key) setHits(r.filter((c) => c.title)); });
  };
  /** Dopo un a capo l'elenco continua; su una voce vuota finisce. Agisce a scrittura avvenuta, mai al posto della tastiera. */
  const newline = () => {
    const el = box.current!, at = el.selectionStart, v = el.value;
    if (at !== el.selectionEnd || v[at - 1] !== '\n') return;
    const start = v.lastIndexOf('\n', at - 2) + 1, row = v.slice(start, at - 1);
    if (inFence(v.slice(0, at))) { const pad = /^[ \t]*/.exec(row)![0] + (/[:{[(]\s*$/.test(row) && !/^\s*(```|~~~)/.test(row) ? '    ' : ''); if (pad) type(at, at, pad); return; }
    const m = ITEM.exec(row);
    if (!m) return;
    if (!row.slice(m[0].length).trim()) type(start, at, '');
    else type(at, at, `${m[1]}${m[3] ? `${Number(m[3]) + 1}${m[4]}` : m[2]} ${m[5] ? '[ ] ' : ''}`);
  };
  const span = (): [number, number, string] => { const el = box.current!, a = el.value.lastIndexOf('\n', el.selectionStart - 1) + 1; let b = el.value.indexOf('\n', Math.max(a, el.selectionEnd - (el.selectionEnd > el.selectionStart && el.value[el.selectionEnd - 1] === '\n' ? 1 : 0))); if (b < 0) b = el.value.length; return [a, b, el.value.slice(a, b)]; };
  const rows = (fn: (rows: string[]) => string[]) => {
    const el = box.current!, one = el.selectionStart === el.selectionEnd, tail = el.value.length - el.selectionEnd, [a, b, s] = span(), out = fn(s.split('\n')).join('\n');
    if (out === s) return;
    type(a, b, out);
    if (one) { const p = Math.max(a, el.value.length - tail); el.setSelectionRange(p, p); } else el.setSelectionRange(a, a + out.length);
  };
  return {
    box, hits,
    insert: (text, back = 0) => { const el = box.current!; type(el.selectionStart, el.selectionEnd, text); if (back) { const p = el.selectionStart - back; el.setSelectionRange(p, p); } look(); },
    wrap: (mark) => {
      const el = box.current!, [a, b] = [el.selectionStart, el.selectionEnd], s = el.value.slice(a, b), n = mark.length;
      // Quanti asterischi ci sono intorno: due sono grassetto, uno corsivo, tre entrambi.
      const run = mark[0] === '*' ? Math.min(/\**$/.exec(el.value.slice(0, a))![0].length, /^\**/.exec(el.value.slice(b))![0].length) : 0, on = mark[0] === '*' ? (n === 1 ? run === 1 || run > 2 : run > 1) : el.value.slice(a - n, a) === mark && el.value.slice(b, b + n) === mark;
      if (on) { type(a - n, b + n, s); el.setSelectionRange(a - n, b - n); return; }
      // Gli spazi ai bordi restano fuori: con lo spazio dentro il grassetto non vale.
      const [, l, mid, r] = /^(\s*)([\s\S]*?)(\s*)$/.exec(s)!;
      type(a, b, l! + mark + mid + mark + r);
      const p = a + l!.length + n; el.setSelectionRange(p, p + mid!.length);
    },
    lines: (mark) => rows((r) => {
      const strip = (x: string) => (mark === '> ' ? x.replace(/^>\s?/, '') : mark === '## ' ? x.replace(/^#{1,6}\s+/, '') : x.replace(/^(\s*)(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, '$1'));
      const label = (i: number) => (mark === '1. ' ? `${i + 1}. ` : mark), kind = mark === '1. ' ? /^\s*\d+[.)]\s/ : mark === '- [ ] ' ? /^\s*[-*+]\s+\[[ xX]\]\s/ : mark === '- ' ? /^\s*[-*+]\s+(?!\[[ xX]\]\s)/ : mark === '## ' ? /^##\s/ : /^>/;
      const on = r.some((x) => x.trim()) && r.every((x) => !x.trim() || kind.test(x)), solo = r.length === 1;
      return r.map((x, i) => { if (!x.trim() && !solo) return x; const bare = strip(x), pad = mark[0] === '#' || mark[0] === '>' ? '' : /^\s*/.exec(bare)![0]; return on ? bare : pad + label(i) + bare.slice(pad.length); });
    }),
    shift: (by) => rows((r) => r.map((x) => (by > 0 ? '    ' + x : x.replace(/^( {1,4}|\t)/, '')))),
    /** Vero se ha già fatto; falso se serve prima scegliere il linguaggio. */
    code: function (lang) {
      const el = box.current!, [a, b] = [el.selectionStart, el.selectionEnd], s = el.value.slice(a, b);
      if (lang === undefined) { if (s && !s.includes('\n')) { this.wrap('`'); return true; } return false; }
      const before = a && el.value[a - 1] !== '\n' ? '\n' : '', after = el.value[b] && el.value[b] !== '\n' ? '\n' : '', head = `${before}\`\`\`${lang}\n`;
      type(a, b, `${head}${s.replace(/\n$/, '')}\n\`\`\`${after || '\n'}`);
      const p = a + head.length; el.setSelectionRange(p, p + s.replace(/\n$/, '').length);
      return true;
    },
    pick: (c) => { const el = box.current!, q = query(); if (q === null) return; const at = el.selectionStart, close = el.value.slice(at, at + 2) === ']]' ? 2 : 0; type(at - q.length, at + close, `${c.title.replace(/[[\]|#^\n]+/g, ' ').replace(/\s+/g, ' ').trim()}]]`); setHits([]); asked.current = ''; },
    bind: {
      ref: box, defaultValue: first.current, autoCapitalize: 'sentences', autoCorrect: 'on', spellCheck: true,
      onCompositionStart: () => { composing.current = true; }, onCompositionEnd: () => { composing.current = false; }, onSelect: look, onBlur: () => { composing.current = false; },
      onInput: (e) => {
        const n = e.nativeEvent as InputEvent;
        if (!busy.current && !composing.current && !n.isComposing && (n.inputType === 'insertLineBreak' || n.inputType === 'insertParagraph' || (n.inputType === 'insertText' && n.data === '\n'))) newline();
        onText(e.currentTarget.value); look();
      },
    },
  };
}

const LANGS: [string, string][] = [['python', 'Python'], ['typescript', 'TypeScript'], ['javascript', 'JavaScript'], ['sql', 'SQL'], ['bash', 'Bash'], ['json', 'JSON'], ['html', 'HTML'], ['css', 'CSS'], ['java', 'Java'], ['c', 'C'], ['', '']];
/** La barra sopra la tastiera. I tasti non tolgono il cursore dal testo, così la tastiera resta aperta. */
export function FormatBar({ ed, children }: { ed: Editor; children?: React.ReactNode }) {
  const [langs, setLangs] = useState(false), [last, setLast] = useState('python');
  useEffect(() => { void app.a.setting('last_code', 'python').then(setLast); }, []);
  const keep = (e: React.MouseEvent) => e.preventDefault();
  const B = (icon: Icon, label: string, run: () => void) => <IconButton key={label} icon={icon} label={t(label)} onMouseDown={keep} onClick={run} />;
  const list = [...LANGS].sort((a, b) => Number(b[0] === last) - Number(a[0] === last));
  return <div className="format" role="toolbar" aria-label={t('fmt')}>
    {ed.hits.length > 0 && !langs && <div className="chips" role="group" aria-label={t('fmt.link')}>{ed.hits.map((c) => <button key={c.id} type="button" className="chip text" onMouseDown={keep} onClick={() => ed.pick(c)}><span>{c.title}</span></button>)}</div>}
    {langs && <div className="chips" role="group" aria-label={t('fmt.code')}>{list.map(([k, l]) => <button key={k} type="button" className="chip text" onMouseDown={keep} onClick={() => { ed.code(k); setLangs(false); if (k) { setLast(k); void app.a.setSetting('last_code', k); } }}>{l || t('fmt.plain')}</button>)}</div>}
    <div className="format-row"><div>
      {B(BracketsSquareIcon, 'fmt.link', () => ed.insert('[['))}
      {B(QuestionIcon, 'fmt.question', () => ed.insert(' :: '))}
      {B(CodeIcon, 'fmt.code', () => { if (langs) setLangs(false); else if (!ed.code()) setLangs(true); })}
      {B(TextHTwoIcon, 'fmt.heading', () => ed.lines('## '))}
      {B(TextBIcon, 'fmt.bold', () => ed.wrap('**'))}
      {B(TextItalicIcon, 'fmt.italic', () => ed.wrap('*'))}
      {B(ListBulletsIcon, 'fmt.list', () => ed.lines('- '))}
      {B(ListNumbersIcon, 'fmt.numbers', () => ed.lines('1. '))}
      {B(CheckSquareIcon, 'fmt.check', () => ed.lines('- [ ] '))}
      {B(ArrowLineRightIcon, 'fmt.in', () => ed.shift(1))}
      {B(ArrowLineLeftIcon, 'fmt.out', () => ed.shift(-1))}
      {B(QuotesIcon, 'fmt.quote', () => ed.lines('> '))}
      {B(TableIcon, 'fmt.table', () => ed.insert(`\n| ${t('fmt.col')} 1 | ${t('fmt.col')} 2 |\n| --- | --- |\n|  |  |\n`, 7))}
    </div>{children}</div>
  </div>;
}
