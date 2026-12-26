import type { ComponentChildren } from 'preact';
import { styleCSS, type EventStyle } from '../model/colors';
import { useEffect, useRef, useState } from 'preact/hooks';
import { useT } from '../i18n';
import { closeLayer } from '../app/nav';
import { repo } from '../app/store';
import { WEATHER_CODES, type MoodLevel, type WeatherCode } from '../model/types';
import { Icon, type IconName } from './icons';
import { trapFocus } from './feedback';
import { MOOD_SYMBOLS } from './tokens';

/* ================= Strato a tutto schermo che sale dal basso ================= */

export function Layer(props: {
  title: string;
  children: ComponentChildren;
  actions?: ComponentChildren;
  footer?: ComponentChildren;
  onClose?: () => void | Promise<void>;
  closeLabel?: string;
  closeIcon?: IconName;
  bodyClass?: string;
  id?: string;
  /** Etichetta di un pulsante principale che chiude lo strato (es. «Fatto»). */
  done?: string;
}) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const [closing, setClosing] = useState(false);
  const close = async () => {
    await props.onClose?.();
    setClosing(true);
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    setTimeout(() => closeLayer(), reduce ? 150 : 240);
  };
  useEffect(() => {
    const el = ref.current!;
    const prev = document.activeElement as HTMLElement | null;
    (el.querySelector<HTMLElement>('[data-autofocus]') ?? el.querySelector<HTMLElement>('h2'))?.focus();
    // In ascolto sul documento, non sullo strato: se l'elemento col fuoco sparisce
    // (un contatore disattivato, un pulsante che diventa disattivo) Esc e Tab funzionano ancora.
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || document.querySelector('.dialog-backdrop')) return;
      const all = document.querySelectorAll('.sheet-layer');
      if (all[all.length - 1] !== el) return; // solo lo strato in cima
      if (e.key === 'Escape') {
        e.preventDefault();
        void close();
      } else if (e.key === 'Tab') trapFocus(el, e);
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      prev?.focus?.();
    };
  }, []);
  return (
    <div
      ref={ref}
      id={props.id}
      class={'sheet-layer' + (closing ? ' closing' : '')}
      role="dialog"
      aria-modal="true"
      aria-label={props.title}
    >
      <div class="layer-head">
        <button
          type="button"
          class="btn btn-ghost btn-icon"
          onClick={() => void close()}
          aria-label={props.closeLabel ?? t.common.close}
        >
          <Icon name={props.closeIcon ?? 'arrowLeft'} />
        </button>
        <h2 tabIndex={-1}>{props.title}</h2>
        {props.actions ??
          (props.done ? (
            <button type="button" class="btn btn-primary" onClick={() => void close()}>
              {props.done}
            </button>
          ) : (
            <span style={{ width: 44 }} />
          ))}
      </div>
      <div class={'layer-body ' + (props.bodyClass ?? '')}>
        <div class="inner">{props.children}</div>
      </div>
      {props.footer && <div class="layer-foot">{props.footer}</div>}
    </div>
  );
}

/* ================= Umorometro: cinque cerchi con etichetta (A7, H2) ================= */

export function MoodMeter({
  value,
  onChange,
}: {
  value: MoodLevel | undefined;
  onChange: (v: MoodLevel | undefined) => void;
}) {
  const t = useT();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKey = (e: KeyboardEvent) => {
    // Senza valore si parte dal cerchio che ha il focus (H2: radiogroup)
    const focused = refs.current.findIndex((r) => r === document.activeElement) + 1;
    const cur = value ?? (focused || 3);
    let next: number | null = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = value ? Math.min(5, cur + 1) : cur;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = value ? Math.max(1, cur - 1) : cur;
    else if (e.key === 'Home') next = 1;
    else if (e.key === 'End') next = 5;
    else if (/^[1-5]$/.test(e.key)) next = Number(e.key);
    else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      onChange(undefined);
      return;
    }
    if (next !== null) {
      e.preventDefault();
      onChange(next as MoodLevel);
      refs.current[next - 1]?.focus();
    }
  };
  return (
    <div class="mood-meter" role="radiogroup" aria-label={t.mood.question} onKeyDown={onKey}>
      {[1, 2, 3, 4, 5].map((l) => {
        const on = value === l;
        return (
          <button
            key={l}
            ref={(el) => {
              refs.current[l - 1] = el;
            }}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on || (!value && l === 3) ? 0 : -1}
            class={'mood-opt' + (on ? ' on' : '')}
            style={moodVars(l)}
            onClick={() => onChange(on ? undefined : (l as MoodLevel))}
          >
            <span class="mood-circle" aria-hidden="true">
              <span class="mood-sym">{MOOD_SYMBOLS[l - 1]}</span>
            </span>
            <span class="mood-label">{t.mood.levels[l - 1]}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Variabili CSS di un livello d'umore: colore, anello (tema scuro) e testo sopra il colore. */
export const moodVars = (l: number) => ({
  '--mc': `var(--mood-${l})`,
  '--mring': `var(--mood-${l}-ring)`,
  '--mon': `var(--mood-${l}-on)`,
});

/** Quadratino o pallino d'umore: sfondo pieno con anello, visibile in entrambi i temi. */
export const moodSwatch = (l: number) => ({
  background: `var(--mood-${l})`,
  boxShadow: `inset 0 0 0 1px var(--mood-${l}-ring)`,
});

export function MoodChip({ level }: { level: MoodLevel }) {
  const t = useT();
  return (
    <span class="chip mood-chip" style={moodVars(level)}>
      <span class="mood-dot" aria-hidden="true">
        <span class="mood-sym">{MOOD_SYMBOLS[level - 1]}</span>
      </span>
      {t.mood.levels[level - 1]}
    </span>
  );
}

export function WeatherChip({ code, temp }: { code: WeatherCode; temp?: number }) {
  const t = useT();
  return (
    <span class="chip">
      <Icon name={code} size={18} />
      {t.weather.codes[code]}
      {temp !== undefined && `, ${temp}°`}
    </span>
  );
}

export function WeatherPicker({
  value,
  onChange,
}: {
  value: WeatherCode | undefined;
  onChange: (v: WeatherCode | undefined) => void;
}) {
  const t = useT();
  return (
    <div class="weather-grid" role="group" aria-label={t.weather.title}>
      {WEATHER_CODES.map((c) => (
        <button
          key={c}
          type="button"
          class="weather-opt"
          aria-pressed={value === c}
          onClick={() => onChange(value === c ? undefined : c)}
        >
          <Icon name={c} size={26} />
          <span>{t.weather.codes[c]}</span>
        </button>
      ))}
    </div>
  );
}

/* ================= Immagini con URL revocati (A3) ================= */

/** Carica un blob dal database solo quando l'elemento è visibile, e revoca l'URL quando sparisce. */
export function BlobImage({
  blobKey,
  alt,
  class: cls,
  eager,
}: {
  blobKey: string;
  alt: string;
  class?: string;
  eager?: boolean;
}) {
  const ref = useRef<HTMLImageElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    let made: string | null = null;
    const load = async () => {
      const b = await repo.getBlob(blobKey).catch(() => null);
      if (!alive || !b) return;
      made = URL.createObjectURL(b);
      setUrl(made);
    };
    let obs: IntersectionObserver | null = null;
    if (eager || !('IntersectionObserver' in window)) void load();
    else {
      obs = new IntersectionObserver(
        (ents) => {
          if (ents.some((e) => e.isIntersecting)) {
            obs?.disconnect();
            void load();
          }
        },
        { rootMargin: '200px' },
      );
      obs.observe(ref.current!);
    }
    return () => {
      alive = false;
      obs?.disconnect();
      if (made) URL.revokeObjectURL(made);
    };
  }, [blobKey]);
  return <img ref={ref} src={url ?? undefined} alt={alt} class={cls} data-loaded={url ? '1' : '0'} />;
}

/* ================= Varie ================= */

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div class="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          class={o.value === value ? 'on' : ''}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function ToolCard({
  icon,
  title,
  preview,
  month,
  name,
  onClick,
}: {
  icon: IconName;
  title: string;
  preview: string;
  /** Tinta dell'almanacco; senza, il giallo di ciò che attende. */
  month?: number;
  name?: string;
  onClick: () => void;
}) {
  return (
    <button type="button" class="tool-card" onClick={onClick} data-tool={name}>
      <span
        class="tool-icon"
        style={month ? { '--tc': `var(--m${month})`, '--tc-on': `var(--m${month}-on)` } : { '--tc': 'var(--wait)', '--tc-on': 'var(--wait-ink)' }}
      >
        <Icon name={icon} size={24} />
      </span>
      <span class="tool-title">{title}</span>
      <span class="tool-preview">{preview}</span>
    </button>
  );
}

export function Progress({ done, total, label }: { done: number; total: number; label: string }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div class="stack" style={{ gap: '6px' }}>
      <span class="hint">{label}</span>
      <div
        class="progress"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-label={label}
      >
        <i style={{ width: pct + '%' }} />
      </div>
    </div>
  );
}

/** Campione di colore di un impegno: stile proprio (tinta o motivo) o colore della categoria. */
export function eventSwatch(style: EventStyle | undefined, categoryColor?: string) {
  if (style) {
    const css = styleCSS(style);
    return { background: css.background, '--cc': css['--ev-bg'] };
  }
  return { '--cc': categoryColor };
}
