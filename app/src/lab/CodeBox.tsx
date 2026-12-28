import { ArrowCounterClockwiseIcon, ArrowLineLeftIcon, ArrowLineRightIcon } from '@phosphor-icons/react';
import type { CodeLang } from '@nodario/core';
import { useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from 'react';
import { t } from '../i18n';
import { paint, type Hast } from '../paint';

const KEYS: Record<CodeLang, string[]> = {
  python: ['(', ')', ':', '=', '"', '[', ']', '_', '{', '}', '#', '+', '-', '*', '/', '%', '<', '>', "'", ',', '.'],
  javascript: ['(', ')', '{', '}', '=', '"', ';', '[', ']', '=>', '`', '$', '+', '-', '*', '/', '%', '<', '>', '&', '|', '!', "'", ':', '.', ','],
  sql: ['(', ')', '*', ',', "'", '=', ';', '<', '>', '.', '_', '%', '"', '--'],
  html: ['<', '>', '/', '=', '"', '{', '}', ':', ';', '#', '.', '(', ')', "'", '!', '-', '&'],
};
const OPENS: Record<CodeLang, RegExp> = { python: /[:([{]\s*(?:#.*)?$/, javascript: /[([{]\s*$/, sql: /\(\s*$/, html: /[({]\s*$|<(?!\/|!|br|img|input|meta|link|hr)[a-z][^>]*>\s*$/i };
export interface CodeHandle { goTo(line: number): void; focus(): void }

/**
 * Campo per scrivere codice col telefono: il testo colorato sta dietro, quello vero davanti e trasparente.
 * Come negli altri campi, ciò che si scrive non viene mai riscritto da fuori: la tastiera lavora indisturbata.
 */
export function CodeBox({ initial, lang, onText, label, placeholder, ref, focus, small }: { initial: string; lang: CodeLang; onText: (v: string) => void; label: string; placeholder?: string; ref?: Ref<CodeHandle>; focus?: boolean; small?: boolean }) {
  const box = useRef<HTMLTextAreaElement>(null), first = useRef(initial), [text, setText] = useState(initial), [tree, setTree] = useState<{ of: string; root: Hast } | null>(null), composing = useRef(false), busy = useRef(false);
  useEffect(() => { let live = true; if (text.length < 20_000) void paint().then((l) => { if (live) setTree({ of: text, root: l.highlight(lang === 'html' ? 'xml' : lang, text) as Hast }); }); return () => { live = false; }; }, [text, lang]);
  useEffect(() => { if (focus) box.current?.focus({ preventScroll: true }); }, []);
  const type = (from: number, to: number, s: string) => {
    const el = box.current!; busy.current = true; el.focus({ preventScroll: true }); el.setSelectionRange(from, to);
    if (!(s ? document.execCommand('insertText', false, s) : from === to || document.execCommand('delete'))) { el.setRangeText(s, from, to, 'end'); el.dispatchEvent(new Event('input', { bubbles: true })); }
    busy.current = false;
  };
  const put = (s: string) => { const el = box.current!; type(el.selectionStart, el.selectionEnd, s); };
  const shift = (by: 1 | -1) => {
    const el = box.current!, one = el.selectionStart === el.selectionEnd, unit = lang === 'python' ? '    ' : '  ';
    if (one && by > 0) { const col = el.selectionStart - (el.value.lastIndexOf('\n', el.selectionStart - 1) + 1); put(' '.repeat(unit.length - (col % unit.length))); return; }
    const a = el.value.lastIndexOf('\n', el.selectionStart - 1) + 1; let b = el.value.indexOf('\n', Math.max(a, el.selectionEnd)); if (b < 0) b = el.value.length;
    const tail = el.value.length - el.selectionEnd, old = el.value.slice(a, b), out = old.split('\n').map((x) => (by > 0 ? (x ? unit + x : x) : x.replace(new RegExp(`^(?: {1,${unit.length}}|\\t)`), ''))).join('\n');
    if (out === old) return;
    type(a, b, out);
    const end = Math.max(a, el.value.length - tail); el.setSelectionRange(one ? end : a, end);
  };
  const newline = () => {
    const el = box.current!, at = el.selectionStart, v = el.value;
    if (at !== el.selectionEnd || v[at - 1] !== '\n') return;
    const row = v.slice(v.lastIndexOf('\n', at - 2) + 1, at - 1), pad = /^[ \t]*/.exec(row)![0] + (OPENS[lang].test(row) ? (lang === 'python' ? '    ' : '  ') : '');
    if (pad) type(at, at, pad);
  };
  useImperativeHandle(ref, () => ({
    focus: () => box.current?.focus(),
    goTo: (n) => { const el = box.current!, rows = el.value.split('\n'), a = rows.slice(0, n - 1).reduce((s, r) => s + r.length + 1, 0), wrap = el.closest('.codebox > div')!; el.focus({ preventScroll: true }); el.setSelectionRange(a, a + (rows[n - 1]?.length ?? 0)); wrap.scrollTo({ top: Math.max(0, (el.scrollHeight * (n - 1)) / rows.length - 80) }); },
  }), []);
  // Finché i colori nuovi non sono pronti si mostra il testo semplice: ciò che si vede è sempre ciò che c'è scritto.
  const walk = (n: Hast, k: string): ReactNode => (n.type === 'text' ? n.value : n.type === 'element' ? <span key={k} className={n.properties?.className?.join(' ')}>{n.children?.map((x, i) => walk(x, `${k}.${i}`))}</span> : n.children?.map((x, i) => walk(x, `${k}.${i}`)));
  const keep = (e: React.MouseEvent) => e.preventDefault();
  return (
    <div className={small ? 'codebox small' : 'codebox'}>
      <div><div className="code-stack">
        <pre aria-hidden>{tree?.of === text ? walk(tree.root, 'r') : text}{'\n'}</pre>
        <textarea ref={box} defaultValue={first.current} aria-label={label} placeholder={placeholder} autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false}
          onCompositionStart={() => { composing.current = true; }} onCompositionEnd={() => { composing.current = false; }} onBlur={() => { composing.current = false; }}
          onKeyDown={(e) => { if (e.key === 'Tab' && !e.ctrlKey && !e.altKey) { e.preventDefault(); shift(e.shiftKey ? -1 : 1); } }}
          onInput={(e) => { const n = e.nativeEvent as InputEvent; if (!busy.current && !composing.current && !n.isComposing && (n.inputType === 'insertLineBreak' || n.inputType === 'insertParagraph' || (n.inputType === 'insertText' && n.data === '\n'))) newline(); const v = e.currentTarget.value; setText(v); onText(v); }} />
      </div></div>
      <div className="keys" role="toolbar" aria-label={t('code.keys')}>
        <button type="button" aria-label={t('code.in')} onMouseDown={keep} onClick={() => shift(1)}><ArrowLineRightIcon size={20} weight="bold" aria-hidden /></button><button type="button" aria-label={t('code.out')} onMouseDown={keep} onClick={() => shift(-1)}><ArrowLineLeftIcon size={20} weight="bold" aria-hidden /></button>
        {KEYS[lang].map((k) => <button key={k} type="button" onMouseDown={keep} onClick={() => put(k)}>{k}</button>)}
        <button type="button" aria-label={t('undo')} onMouseDown={keep} onClick={() => { box.current?.focus({ preventScroll: true }); document.execCommand('undo'); }}><ArrowCounterClockwiseIcon size={20} weight="bold" aria-hidden /></button>
      </div>
    </div>
  );
}
