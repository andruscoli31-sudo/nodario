import { CheckIcon, CopyIcon, ImageIcon, PlayIcon } from '@phosphor-icons/react';
import { langOf, parseMarkdown, sourceMap, type CodeLang, type Attachment, type Range } from '@nodario/core';
import type { PhrasingContent, RootContent, TableCell } from 'mdast';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { app, say } from './app';
import { t } from './i18n';
import { paint, type Hast } from './paint';
import { cx } from './ui';

interface Ctx {
  src: string; marks: Range[];
  /** Titolo citato → nota. Chi non c'è si mostra come rimando da creare. */
  names: Map<string, string>;
  files: Attachment[];
  onNote?: (id: string | null, title: string) => void;
  onCheck?: (at: number) => void;
  /** Apre il codice nel laboratorio: la nota resta com'è. */
  onTry?: (lang: CodeLang, code: string) => void;
}
/** Per i tratti in cui il testo mostrato non coincide con quello scritto: dove sta ogni carattere nell'originale. */
const MAPS = new WeakMap<Element, number[]>();
const base = (p: string) => p.replace(/[?#].*$/, '').replace(/^.*[/\\]/, '').toLowerCase();
const decode = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
export const fileFor = (files: Attachment[], path: string): Attachment | undefined => { const n = base(decode(path)); return files.find((f) => f.mime.startsWith('image/') && f.name.toLowerCase() === n); };

/** Un tratto di testo, spezzato dove comincia o finisce un'evidenziazione, con la sua posizione nell'originale. */
function leaf(c: Ctx, value: string, start: number, end: number, key: string, from = 0, to = value.length, map = sourceMap(value, c.src, start, end)): ReactNode[] {
  const at = (i: number) => (map ? map[i]! : start + i), index = (p: number) => { let i = from; while (i < to && at(i) < p) i++; return i; };
  const cuts = [...new Set([from, to, ...c.marks.flatMap(([a, b]) => (b <= at(from) || a > at(Math.max(from, to - 1)) ? [] : [index(a), index(b)]))])].sort((a, b) => a - b);
  return cuts.slice(0, -1).map((a, i) => {
    const b = cuts[i + 1]!, p = at(a);
    return <span key={`${key}.${a}`} data-s={p} className={c.marks.some(([x, y]) => p >= x && p < y) ? 'anchor' : undefined} ref={map ? (el) => { if (el) MAPS.set(el, map.slice(a, b + 1)); } : undefined}>{value.slice(a, b)}</span>;
  });
}
const SPOTS = /(!?)\[\[([^[\]\n|]+)(?:\|([^[\]\n]*))?\]\]|https?:\/\/[^\s<>"'\]]*[^\s<>"'\].,;:!?)]/g;
function text(c: Ctx, value: string, start: number, end: number, key: string): ReactNode[] {
  const map = sourceMap(value, c.src, start, end), out: ReactNode[] = [];
  let last = 0;
  for (const m of value.matchAll(SPOTS)) {
    const to = m.index + m[0].length, k = `${key}-${m.index}`;
    if (!m[0].startsWith('http') && !(m[2] ?? '').replace(/#.*$/, '').trim()) continue;
    if (m.index > last) out.push(...leaf(c, value, start, end, key, last, m.index, map));
    last = to;
    if (m[0].startsWith('http')) { out.push(<a key={k} href={m[0]} target="_blank" rel="noreferrer">{leaf(c, value, start, end, k, m.index, to, map)}</a>); continue; }
    if (m[1]) { out.push(<Picture key={k} c={c} path={m[2]!} alt={m[3] ?? ''} />); continue; }
    const target = m[2]!.replace(/#.*$/, '').trim(), shown = m[3]?.trim() ? value.lastIndexOf(m[3].trim(), to) : m.index + 2;
    out.push(<Wiki key={k} c={c} target={target}>{leaf(c, value, start, end, k, shown, shown + (m[3]?.trim() || m[2]!).length, map)}</Wiki>);
  }
  if (last < value.length) out.push(...leaf(c, value, start, end, key, last, value.length, map));
  return out;
}
const Wiki = ({ c, target, children }: { c: Ctx; target: string; children: ReactNode }) => {
  const id = c.names.get(target) ?? null;
  return c.onNote ? <a role="link" tabIndex={0} className={cx('wiki', !id && 'missing')} onClick={() => c.onNote!(id, target)} onKeyDown={(e) => { if (e.key === 'Enter') c.onNote!(id, target); }}>{children}</a> : <span className="wiki">{children}</span>;
};
const Picture = ({ c, path, alt }: { c: Ctx; path: string; alt: string }) => {
  const f = fileFor(c.files, path), web = /^https?:\/\//i.test(path);
  // Un'immagine in rete non si carica da sola: chi la ospita saprebbe quando si legge la nota.
  const [on, setOn] = useState(false);
  if (f) return <button type="button" className="pic" aria-label={alt || f.name} onClick={() => void app.p.open(f)}><img src={app.p.fileUrl(f.sha256)} alt={alt || f.name} width={f.width ?? undefined} height={f.height ?? undefined} loading="lazy" /></button>;
  if (web && on) return <img src={path} alt={alt} referrerPolicy="no-referrer" />;
  return <button type="button" className="chip text" disabled={!web} onClick={() => setOn(true)}><ImageIcon weight="bold" aria-hidden />{web ? t('md.loadImage') : alt || base(path)}</button>;
};

function Code({ c, value, lang, start, end, k }: { c: Ctx; value: string; lang: string; start: number; end: number; k: string }) {
  const [tree, setTree] = useState<Hast | null>(null), [ok, setOk] = useState(false);
  useEffect(() => {
    let live = true;
    setTree(null);
    if (value.length < 40_000) void paint().then((l) => { if (live) setTree((lang ? (l.registered(lang) ? l.highlight(lang, value) : null) : null) as Hast | null); });
    return () => { live = false; };
  }, [value, lang]);
  const map = useMemo(() => sourceMap(value, c.src, start, end), [value, c.src, start, end]);
  let i = 0;
  const walk = (n: Hast, key: string): ReactNode => {
    if (n.type === 'text') { const a = i; i += n.value!.length; return leaf(c, value, start, end, `${key}-${a}`, a, i, map); }
    const inner = n.children?.map((x, j) => walk(x, `${key}.${j}`));
    return n.type === 'element' ? <span key={key} className={n.properties?.className?.join(' ')}>{inner}</span> : inner;
  };
  const copy = () => { void navigator.clipboard.writeText(value).then(() => { setOk(true); setTimeout(() => setOk(false), 1500); }, () => say(t('copy.fail'))); };
  const runs: CodeLang | undefined = lang === 'html' ? 'html' : langOf(lang);
  return <figure className="code"><figcaption><span>{lang || t('md.code')}</span>{runs && c.onTry && <button type="button" className="try" onClick={() => c.onTry!(runs, value)}><PlayIcon size={16} weight="fill" aria-hidden />{t('lab.try')}</button>}<button type="button" aria-label={t('md.copy')} onClick={copy}>{ok ? <CheckIcon size={20} weight="bold" /> : <CopyIcon size={20} weight="bold" />}</button></figcaption><pre tabIndex={0}><code>{tree ? walk(tree, k) : leaf(c, value, start, end, k, 0, value.length, map)}</code></pre></figure>;
}

type Node = RootContent | PhrasingContent;
const span = (n: Node): [number, number] => [n.position!.start.offset!, n.position!.end.offset!];
function many(c: Ctx, list: Node[], key: string): ReactNode[] { return list.map((n, i) => one(c, n, `${key}.${i}`)); }
function one(c: Ctx, n: Node, k: string): ReactNode {
  const [s, e] = span(n);
  switch (n.type) {
    case 'text': return text(c, n.value, s, e, k);
    case 'paragraph': return <p key={k}>{many(c, n.children, k)}</p>;
    case 'heading': { const H = `h${Math.min(6, n.depth + 1)}` as 'h2', kids: ReactNode = many(c, n.children, k); return <H key={k} className={`h${n.depth}`}>{kids}</H>; }
    case 'strong': return <strong key={k}>{many(c, n.children, k)}</strong>;
    case 'emphasis': return <em key={k}>{many(c, n.children, k)}</em>;
    case 'delete': return <del key={k}>{many(c, n.children, k)}</del>;
    case 'break': return <br key={k} />;
    case 'thematicBreak': return <hr key={k} />;
    case 'inlineCode': { const from = c.src.indexOf(n.value, s); return <code key={k}>{leaf(c, n.value, from < 0 || from >= e ? s : from, from < 0 || from >= e ? e : from + n.value.length, k)}</code>; }
    case 'code': { const nl = c.src.indexOf('\n', s) + 1; return <Code key={k} k={k} c={c} value={n.value} lang={(n.lang ?? '').toLowerCase()} start={nl || e} end={e} />; }
    case 'blockquote': return <blockquote key={k}>{many(c, n.children, k)}</blockquote>;
    case 'list': {
      const box = (x: { checked?: boolean | null; position?: { start: { offset?: number } } }) => (typeof x.checked === 'boolean' ? c.src.indexOf('[', x.position!.start.offset!) + 1 : 0);
      const items = n.children.map((x, i): ReactNode => {
        const key = `${k}.${i}`, at = box(x);
        const inner = x.children.map((y, j): ReactNode => (y.type === 'paragraph' && !x.spread ? <div key={`${key}.${j}`}>{many(c, y.children, `${key}.${j}`)}</div> : one(c, y, `${key}.${j}`)));
        return <li key={key} className={at ? 'task' : undefined}>{at > 0 && <input type="checkbox" checked={!!x.checked} disabled={!c.onCheck} aria-label={t('md.tick')} onChange={() => c.onCheck?.(at)} />}{at ? <div className={x.checked ? 'off' : undefined}>{inner}</div> : inner}</li>;
      });
      return n.ordered ? <ol key={k} start={n.start ?? 1}>{items}</ol> : <ul key={k}>{items}</ul>;
    }
    case 'table': {
      const cell = (x: TableCell, i: number, key: string, H: 'th' | 'td') => <H key={key} style={{ textAlign: n.align?.[i] ?? undefined }}>{many(c, x.children, key)}</H>;
      const [head, ...rows] = n.children;
      return <div key={k} className="table" tabIndex={0}><table><thead><tr>{head!.children.map((x, i) => cell(x, i, `${k}.h${i}`, 'th'))}</tr></thead><tbody>{rows.map((r, j) => <tr key={`${k}.${j}`}>{r.children.map((x, i) => cell(x, i, `${k}.${j}.${i}`, 'td'))}</tr>)}</tbody></table></div>;
    }
    case 'link': {
      const inner = many(c, n.children, k);
      if (/^(https?|mailto|tel):/i.test(n.url)) return <a key={k} href={n.url} target="_blank" rel="noreferrer">{inner}</a>;
      return /\.md(#.*)?$/i.test(n.url) ? <Wiki key={k} c={c} target={decode(n.url.replace(/#.*$/, ''))}>{inner}</Wiki> : <span key={k}>{inner}</span>;
    }
    case 'image': return <Picture key={k} c={c} path={n.url} alt={n.alt ?? ''} />;
    default: return leaf(c, c.src.slice(s, e), s, e, k, 0, e - s, null);
  }
}
/** Se la prima riga può fare da titolo, quanto è lunga: è l'originale stesso, mostrato più grande. */
export function leadOf(body: string): number {
  const first = body.split('\n')[0]!;
  if (!first.trim() || first.length > 140 || /https?:|!\[/.test(first)) return 0;
  const n = parseMarkdown(body.slice(0, 4000)).children[0];
  return n && (n.type === 'paragraph' || n.type === 'heading') && !/^\s*\|/.test(first) ? first.length : 0;
}
const NAMES = new Map<string, string>(), NONE: never[] = [];
export function Markdown({ src, marks = NONE, names = NAMES, files = NONE, lead = 0, onNote, onCheck, onTry }: { src: string; marks?: Range[]; names?: Map<string, string>; files?: Attachment[]; lead?: number; onNote?: Ctx['onNote']; onCheck?: Ctx['onCheck']; onTry?: Ctx['onTry'] }) {
  const [head, tree] = useMemo(() => [lead ? parseMarkdown(src.slice(0, lead)).children[0] : undefined, parseMarkdown(lead ? ' '.repeat(lead) + src.slice(lead) : src)], [src, lead]);
  const c: Ctx = { src, marks, names, files, onNote, onCheck, onTry };
  return <>{head && 'children' in head && <h1 className="lead">{many(c, head.children as PhrasingContent[], 'l')}</h1>}{many(c, tree.children, 'b')}</>;
}
/** Il tratto selezionato, in posizioni del testo originale. */
export function selected(box: HTMLElement): Range | null {
  const s = getSelection();
  if (!s || s.isCollapsed || !s.rangeCount) return null;
  const r = s.getRangeAt(0);
  if (!box.contains(r.commonAncestorContainer) && !r.intersectsNode(box)) return null;
  let a = Infinity, b = -1;
  for (const el of box.querySelectorAll<HTMLElement>('[data-s]')) {
    if (!r.intersectsNode(el)) continue;
    const n = el.firstChild as Text | null, len = n?.length ?? 0, map = MAPS.get(el), at = (i: number) => (map ? map[i]! : Number(el.dataset.s) + i);
    const from = r.startContainer === n ? r.startOffset : 0, to = r.endContainer === n ? r.endOffset : len;
    if (to <= from) continue;
    a = Math.min(a, at(from)); b = Math.max(b, at(to - 1) + 1);
  }
  return b - a > 1 ? [a, b] : null;
}
