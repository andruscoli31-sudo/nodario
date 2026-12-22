import { CaretLeftIcon, ImageIcon, LinkIcon, MicrophoneIcon, PaperclipIcon, TextAlignLeftIcon, VideoCameraIcon, XIcon, type Icon } from '@phosphor-icons/react';
import type { Card, NoteKind, Range } from '@nodario/core';
import { useEffect, useRef, useState, type ButtonHTMLAttributes, type CSSProperties, type ReactNode } from 'react';
import { app, cats, catOf, useBack, type Cat } from './app';
import { ago, t } from './i18n';
import { iconOf, lineOf } from './palette';

export const lineStyle = (c?: string | null): CSSProperties => { const [bg, on] = lineOf(c); return { '--line': bg, '--on': on } as CSSProperties; };
export const cx = (...c: (string | false | null | undefined)[]): string => c.filter(Boolean).join(' ');

type B = ButtonHTMLAttributes<HTMLButtonElement>;
export const Button = ({ kind = 'plain', icon: I, children, className, ...p }: B & { kind?: 'plain' | 'primary' | 'ghost' | 'danger'; icon?: Icon }) => (
  <button type="button" className={cx('btn', kind, className)} {...p}>{I && <I size={20} weight="bold" aria-hidden />}{children && <span>{children}</span>}</button>
);
export const IconButton = ({ icon: I, label, className, on, ...p }: B & { icon: Icon; label: string; on?: boolean }) => (
  <button type="button" className={cx('ib', on && 'on', className)} aria-label={label} aria-pressed={on} title={label} {...p}><I size={24} weight={on ? 'fill' : 'bold'} aria-hidden /></button>
);

/** Il bollo della linea: cerchio pieno con l'icona della categoria. */
export const Bullet = ({ cat, size = 28 }: { cat?: Pick<Cat, 'color' | 'icon'>; size?: number }) => {
  const I = iconOf(cat?.icon);
  return <span className={cx('bullet', !cat && 'none')} style={{ ...lineStyle(cat?.color), width: size, height: size }} aria-hidden>{cat && <I size={size * 0.6} weight="fill" />}</span>;
};
export const CatChip = ({ cat, on, onClick, count }: { cat?: Cat; on?: boolean; onClick?: () => void; count?: boolean }) => (
  <button type="button" className={cx('chip', on && 'on')} style={lineStyle(cat?.color)} aria-pressed={on} onClick={onClick}><Bullet cat={cat} size={24} />{cat?.name ?? t('noCategory')}{count && cat && <small>{cat.count}</small>}</button>
);

const KIND: Record<NoteKind, Icon> = { text: TextAlignLeftIcon, link: LinkIcon, image: ImageIcon, audio: MicrophoneIcon, video: VideoCameraIcon, file: PaperclipIcon };
export const KindIcon = ({ kind, size = 16 }: { kind: NoteKind; size?: number }) => { const I = KIND[kind]; return <I size={size} weight="bold" aria-label={t(`kind.${kind}`)} />; };

export const Marked = ({ text, ranges }: { text: string; ranges: Range[] }) => {
  const out: ReactNode[] = [];
  let i = 0;
  for (const [s, e] of ranges) { out.push(text.slice(i, s), <mark key={s}>{text.slice(s, e)}</mark>); i = e; }
  out.push(text.slice(i));
  return <>{out}</>;
};

const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
export const NoteRow = ({ card, onOpen, onHold, selected, body, title }: { card: Card; onOpen: () => void; onHold?: () => void; selected?: boolean; body?: ReactNode; title?: ReactNode }) => {
  cats.use();
  const cat = catOf(card.category_id);
  const hold = useHold(onHold);
  const img = card.thumb ?? card.page_image;
  return (
    <button type="button" className={cx('row', selected && 'sel')} style={lineStyle(cat?.color)} {...hold.bind} onClick={() => { if (!hold.fired()) onOpen(); }} aria-pressed={selected} data-id={card.id}>
      <span className={cx('stop', !cat && 'none')} aria-hidden />
      <span className="row-main">
        <span className="row-title">{title ?? (card.title || t(`kind.${card.kind}`))}</span>
        {(body ?? card.excerpt) && <span className="row-body">{body ?? card.excerpt}</span>}
        <span className="row-meta">
          <KindIcon kind={card.kind} size={15} />
          {cat && <b>{cat.name}</b>}
          <span>{card.source_url ? host(card.source_url) : ago(card.created_at)}</span>
          {card.tags.slice(0, 2).map((x) => <span key={x}>#{x}</span>)}
          {card.busy > 0 && <span className="busy">{t('working')}</span>}
        </span>
      </span>
      {img && <img className="row-img" src={app.p.fileUrl(img)} alt="" loading="lazy" decoding="async" onError={(e) => { e.currentTarget.hidden = true; }} />}
    </button>
  );
};

/** Pressione lunga che non interferisce con lo scorrimento. */
export function useHold(fn?: () => void, ms = 420) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const at = useRef([0, 0]);
  const done = useRef(false);
  const stop = () => clearTimeout(timer.current);
  return {
    fired: () => { const f = done.current; done.current = false; return f; },
    bind: fn ? {
      onPointerDown: (e: React.PointerEvent) => { done.current = false; at.current = [e.clientX, e.clientY]; stop(); timer.current = setTimeout(() => { done.current = true; app.p.haptic('medium'); fn(); }, ms); },
      onPointerMove: (e: React.PointerEvent) => { if (Math.hypot(e.clientX - at.current[0]!, e.clientY - at.current[1]!) > 9) stop(); },
      onPointerUp: stop, onPointerCancel: stop, onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    } : {},
  };
}

export const Sheet = ({ title, onClose, children, tall }: { title: string; onClose: () => void; children: ReactNode; tall?: boolean }) => {
  const [out, setOut] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const y = useRef(0), dy = useRef(0);
  const leave = () => { setOut(true); setTimeout(onClose, 170); };
  useBack(true, leave);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    if (!box.current!.contains(document.activeElement)) box.current!.focus();
    return () => prev?.focus({ preventScroll: true });
  }, []);
  return (
    <div className={cx('scrim', out && 'out')} onClick={(e) => { if (e.target === e.currentTarget) leave(); }}>
      <div className={cx('sheet', tall && 'tall')} role="dialog" aria-modal="true" aria-label={title} ref={box} tabIndex={-1}>
        <header
          onPointerDown={(e) => { if ((e.target as HTMLElement).closest('button')) return; y.current = e.clientY; e.currentTarget.setPointerCapture(e.pointerId); }}
          onPointerMove={(e) => { if (!y.current) return; dy.current = Math.max(0, e.clientY - y.current); box.current!.style.translate = `0 ${dy.current}px`; }}
          onPointerUp={() => { y.current = 0; if (dy.current > 90) leave(); else box.current!.style.translate = ''; dy.current = 0; }}>
          <h2>{title}</h2><IconButton icon={XIcon} label={t('close')} onClick={leave} />
        </header>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  );
};
export const Top = ({ title, onBack, children, line }: { title?: ReactNode; onBack: () => void; children?: ReactNode; line?: string | null }) => (
  <header className={cx('top', line !== undefined && 'lined')} style={lineStyle(line)}><IconButton icon={CaretLeftIcon} label={t('back')} onClick={onBack} /><h1>{title}</h1>{children}</header>
);
export const Empty = ({ title, text, children }: { title: string; text: string; children?: ReactNode }) => (
  <div className="empty">
    <svg viewBox="0 0 240 90" aria-hidden><path d="M10 70H80L130 20H230" /><circle cx="80" cy="70" r="9" /><circle className="hub" cx="130" cy="20" r="13" /></svg>
    <h2>{title}</h2><p>{text}</p>{children}
  </div>
);
export const Switch = ({ label, hint, on, onChange, disabled }: { label: string; hint?: string; on: boolean; onChange: (v: boolean) => void; disabled?: boolean }) => (
  <label className="switch"><span>{label}{hint && <small>{hint}</small>}</span><input type="checkbox" role="switch" checked={on} disabled={disabled} onChange={(e) => onChange(e.target.checked)} /></label>
);
export const Segmented = <T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) => (
  <div className="seg" role="radiogroup" aria-label={label}>{options.map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={k === value} onClick={() => onChange(k)}>{l}</button>)}</div>
);
