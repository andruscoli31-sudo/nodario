import { useEffect, useRef, useState } from 'preact/hooks';
import { fmtDate, useT } from '../../i18n';
import {
  COUNTER_ICONS,
  activeCounters,
  fmtCounter,
  history,
  moveCounter,
  parseCounterInput,
  shiftPeriod,
  stepValue,
  totals,
  type HistoryMode,
} from '../../model/counters';
import { PALETTE, luminance, mixHex, resolveColor, textOn } from '../../model/colors';
import { addDays, startOfWeek } from '../../model/dates';
import type { Counter, ISODate } from '../../model/types';
import {
  contentDates,
  counterValueOn,
  counters,
  createCounter,
  daySignal,
  deleteCounter,
  saveCounterOrder,
  saveSimple,
  setCounterValue,
  settings,
  today,
  updateSettings,
} from '../../app/store';
import { BarChart } from '../../ui/charts';
import { Segmented } from '../../ui/components';
import { confirmDialog, openDialog, toast, undoable } from '../../ui/feedback';
import { Icon, type IconName } from '../../ui/icons';
import { PROSE, SHORT_TEXT } from '../../ui/textinput';
import './counters.css';

const LONG_PRESS_MS = 550;

/** Colore di un segno (barra, icona): tiene la tinta ma evita gli estremi poco visibili. */
export function counterMark(token: string): string {
  const hex = resolveColor(token);
  const l = luminance(hex);
  if (l > 0.55) return mixHex(hex, '#000000', 0.35);
  if (l < 0.03) return mixHex(hex, '#FFFFFF', 0.25);
  return hex;
}

export function CounterIcon({ c, size = 18 }: { c: Counter; size?: number }) {
  const bg = resolveColor(c.color);
  return (
    <span class="ct-icon" style={{ background: bg, color: textOn(bg) }} aria-hidden="true">
      <Icon name={(c.icon as IconName) ?? 'hash'} size={size} />
    </span>
  );
}

/** Chiede il valore esatto (pressione lunga o tocco sul numero). */
async function askExact(c: Counter, current: number, t: ReturnType<typeof useT>): Promise<number | null> {
  return openDialog<number>(t.counters.exactTitle(c.name), (close) => (
    <ExactBody c={c} current={current} close={close} />
  ));
}

function ExactBody({
  c,
  current,
  close,
}: {
  c: Counter;
  current: number;
  close: (v: number | null) => void;
}) {
  const t = useT();
  const [v, setV] = useState(String(current).replace('.', ','));
  const [err, setErr] = useState(false);
  const ok = () => {
    const n = parseCounterInput(v);
    if (n === null) return setErr(true);
    close(n);
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        ok();
      }}
    >
      <h2>{t.counters.exactTitle(c.name)}</h2>
      <label class="field">
        <span>
          {t.counters.exactLabel}
          {c.unit ? ` (${c.unit})` : ''}
        </span>
        <input
          class="input"
          inputMode="decimal"
          autoComplete="off"
          data-autofocus
          data-testid="counter-exact"
          value={v}
          aria-invalid={err}
          onInput={(e) => setV((e.target as HTMLInputElement).value)}
        />
      </label>
      {err && (
        <p class="error" role="alert">
          {t.counters.invalid}
        </p>
      )}
      <div class="dialog-actions">
        <button type="button" class="btn" onClick={() => close(null)}>
          {t.common.cancel}
        </button>
        <button type="submit" class="btn btn-primary">
          {t.common.save}
        </button>
      </div>
    </form>
  );
}

/** − valore + ; pressione lunga su qualsiasi parte = valore esatto. */
export function CounterStepper({ c, date, compact }: { c: Counter; date: ISODate; compact?: boolean }) {
  const t = useT();
  const locale = t.locale;
  const v = counterValueOn(c.id, date);
  const timer = useRef<number | undefined>(undefined);
  const longFired = useRef(false);
  const stepTxt = fmtCounter(c.step, '', locale);

  const exact = async () => {
    const n = await askExact(c, v, t);
    if (n !== null) setCounterValue(date, c.id, n);
  };
  const press = {
    onPointerDown: () => {
      longFired.current = false;
      clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        longFired.current = true;
        navigator.vibrate?.(15);
        void exact();
      }, LONG_PRESS_MS);
    },
    onPointerUp: () => clearTimeout(timer.current),
    onPointerLeave: () => clearTimeout(timer.current),
    onPointerCancel: () => clearTimeout(timer.current),
    onContextMenu: (e: Event) => e.preventDefault(),
  };
  const click = (fn: () => void) => () => {
    if (longFired.current) {
      longFired.current = false;
      return;
    }
    fn();
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  return (
    <div class={'ct-stepper' + (compact ? ' compact' : '')} data-testid={`counter-${c.id}`}>
      {compact && <CounterIcon c={c} size={16} />}
      <button
        type="button"
        class="btn btn-ghost btn-icon ct-btn"
        aria-label={t.counters.minus(c.name, stepTxt)}
        disabled={v <= 0}
        {...press}
        onClick={click(() => setCounterValue(date, c.id, stepValue(counterValueOn(c.id, date), c.step, -1)))}
      >
        <Icon name="minus" size={18} />
      </button>
      <button
        type="button"
        class="ct-value"
        aria-label={t.counters.valueOf(c.name, fmtCounter(v, c.unit, locale))}
        data-testid="counter-value"
        {...press}
        onClick={click(() => void exact())}
      >
        <b>{fmtCounter(v, '', locale)}</b>
        {c.unit && !compact && <small>{c.unit}</small>}
      </button>
      <button
        type="button"
        class="btn btn-ghost btn-icon ct-btn"
        aria-label={t.counters.plus(c.name, stepTxt)}
        data-testid="counter-plus"
        {...press}
        onClick={click(() => setCounterValue(date, c.id, stepValue(counterValueOn(c.id, date), c.step, 1)))}
      >
        <Icon name="plus" size={18} />
      </button>
    </div>
  );
}

/** Riga compatta per Oggi e per l'editor. Non mostra nulla se non ci sono contatori attivi. */
export function CounterRow({ date }: { date: ISODate }) {
  const t = useT();
  const list = activeCounters(counters.value);
  if (!list.length) return null;
  return (
    <section class="ct-row" aria-label={t.counters.section}>
      {list.map((c) => (
        <div key={c.id} class="ct-row-item" title={c.name}>
          <span class="visually-hidden">{c.name}</span>
          <CounterStepper c={c} date={date} compact />
        </div>
      ))}
    </section>
  );
}

/** Valori del giorno in sola lettura (ricordi, anteprime). */
export function CounterValues({ date }: { date: ISODate }) {
  const t = useT();
  const list = counters.value.map((c) => ({ c, v: counterValueOn(c.id, date) })).filter((x) => x.v !== 0);
  if (!list.length) return null;
  return (
    <span class="ct-values">
      {list.map(({ c, v }) => (
        <span key={c.id} class="ct-value-chip">
          <CounterIcon c={c} size={12} />
          <span>
            <span class="visually-hidden">{c.name}: </span>
            {fmtCounter(v, c.unit, t.locale)}
          </span>
        </span>
      ))}
    </span>
  );
}

/* ================= Strumento «Diario counter» ================= */

export function CountersTool() {
  const t = useT();
  const [editing, setEditing] = useState<Counter | 'new' | null>(null);
  const all = [...counters.value].sort((a, b) => a.order - b.order);
  const active = all.filter((c) => c.active);
  const inactive = all.filter((c) => !c.active);

  // Contatore d'esempio «cacche», una sola volta (DECISIONS D34)
  useEffect(() => {
    if (settings.peek().countersSeeded) return;
    void (async () => {
      await updateSettings({ countersSeeded: true });
      if (counters.peek().length) return;
      await createCounter({
        name: t.counters.exampleName,
        icon: 'toilet',
        color: 'arancio-4',
        step: 1,
        unit: '',
      });
    })();
  }, []);

  const move = (id: string, dir: -1 | 1) => {
    // si sposta tra i soli attivi; gli inattivi restano in fondo
    const next = moveCounter(active, id, dir);
    void saveCounterOrder([...next, ...inactive.map((c, i) => ({ ...c, order: next.length + i }))]).then(() =>
      // il pulsante premuto può diventare disattivo (primo o ultimo): il fuoco resta sul contatore spostato
      requestAnimationFrame(() => {
        const q = (d: number) => document.querySelector<HTMLButtonElement>(`[data-move="${id}:${d}"]`);
        const b = q(dir)?.disabled ? q(-dir) : q(dir);
        b?.focus();
      }),
    );
  };

  const remove = async (c: Counter) => {
    let days = 0;
    for (const d of contentDates.peek()) if (daySignal(d).peek()?.day?.counters?.[c.id] !== undefined) days++;
    const ok = await confirmDialog({
      title: t.counters.deleteTitle(c.name),
      body: t.counters.deleteBody(days),
      confirm: t.common.delete,
      danger: true,
    });
    if (!ok) return;
    const undo = await deleteCounter(c.id);
    undoable(t.counters.deleted, undo);
  };

  return (
    <div class="stack">
      {active.length ? (
        active.map((c, i) => (
          <CounterCard
            key={c.id}
            c={c}
            first={i === 0}
            last={i === active.length - 1}
            onEdit={() => setEditing(c)}
            onMove={(dir) => move(c.id, dir)}
            onToggle={() => void saveSimple('counters', { ...c, active: false })}
            onDelete={() => void remove(c)}
          />
        ))
      ) : (
        <p class="empty">{t.counters.empty}</p>
      )}
      {editing ? (
        <CounterForm initial={editing === 'new' ? null : editing} onDone={() => setEditing(null)} />
      ) : (
        <button
          type="button"
          class="btn btn-primary"
          data-testid="counter-new"
          onClick={() => setEditing('new')}
        >
          <Icon name="plus" size={18} />
          {t.counters.add}
        </button>
      )}
      {inactive.length > 0 && (
        <section class="stack">
          <h3 class="section-title">{t.counters.inactive}</h3>
          <p class="hint">{t.counters.inactiveHint}</p>
          <ul class="list">
            {inactive.map((c) => (
              <li key={c.id} class="ct-inactive">
                <CounterIcon c={c} />
                <span class="grow">{c.name}</span>
                <button
                  type="button"
                  class="btn btn-ghost"
                  onClick={() => void saveSimple('counters', { ...c, active: true })}
                >
                  <Icon name="unarchive" size={18} />
                  {t.counters.activate}
                </button>
                <button
                  type="button"
                  class="btn btn-ghost btn-icon"
                  aria-label={`${t.common.delete} ${c.name}`}
                  onClick={() => void remove(c)}
                >
                  <Icon name="trash" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function CounterCard(p: {
  c: Counter;
  first: boolean;
  last: boolean;
  onEdit: () => void;
  onMove: (dir: -1 | 1) => void;
  onToggle: () => void;
  onDelete: () => void;
}) {
  const t = useT();
  const { c } = p;
  const date = today.value;
  const [mode, setMode] = useState<HistoryMode>('week');
  const [ref, setRef] = useState<ISODate>(date);
  const valueOf = (d: ISODate) => counterValueOn(c.id, d);
  const tot = totals(valueOf, date);
  const bars = history(valueOf, ref, mode).map((b) => ({
    label:
      mode === 'week'
        ? fmtDate(b.date, { weekday: 'narrow' })
        : Number(b.date.slice(8)) % 5 === 1 || b.date.slice(8) === '01'
          ? String(Number(b.date.slice(8)))
          : '',
    value: b.value,
    text: `${fmtDate(b.date, { weekday: 'short', day: 'numeric', month: 'short' })}: ${fmtCounter(b.value, c.unit, t.locale)}`,
    color: counterMark(c.color),
  }));
  const weekStart = startOfWeek(ref);
  const periodLabel =
    mode === 'week'
      ? `${fmtDate(weekStart, { day: 'numeric', month: 'short' })} – ${fmtDate(addDays(weekStart, 6), { day: 'numeric', month: 'short' })}`
      : fmtDate(ref.slice(0, 8) + '01', { month: 'long', year: 'numeric' });
  const atEnd = mode === 'week' ? weekStart >= startOfWeek(date) : ref.slice(0, 7) >= date.slice(0, 7);

  return (
    <article class="card stack ct-card" aria-labelledby={`ct-${c.id}`}>
      <div class="row">
        <CounterIcon c={c} size={20} />
        <h3 id={`ct-${c.id}`} class="grow ct-name">
          {c.name}
        </h3>
        <button
          type="button"
          class="btn btn-ghost btn-icon"
          aria-label={t.counters.moveUp(c.name)}
          data-move={`${c.id}:-1`}
          disabled={p.first}
          onClick={() => p.onMove(-1)}
        >
          <Icon name="up" />
        </button>
        <button
          type="button"
          class="btn btn-ghost btn-icon"
          aria-label={t.counters.moveDown(c.name)}
          data-move={`${c.id}:1`}
          disabled={p.last}
          onClick={() => p.onMove(1)}
        >
          <Icon name="down" />
        </button>
      </div>
      <CounterStepper c={c} date={date} />
      <dl class="ct-totals">
        {(['day', 'week', 'month', 'year'] as const).map((k) => (
          <div key={k}>
            <dt>{t.counters.totals[k]}</dt>
            <dd data-testid={`total-${k}`}>{fmtCounter(tot[k], c.unit, t.locale)}</dd>
          </div>
        ))}
      </dl>
      <Segmented<HistoryMode>
        label={t.counters.history}
        value={mode}
        onChange={(m) => {
          setMode(m);
          setRef(date);
        }}
        options={(['week', 'month'] as HistoryMode[]).map((m) => ({ value: m, label: t.counters.modes[m]! }))}
      />
      <div class="row ct-hist-head">
        <button
          type="button"
          class="btn btn-ghost btn-icon"
          aria-label={t.counters.prev}
          onClick={() => setRef(shiftPeriod(ref, mode, -1))}
        >
          <Icon name="left" />
        </button>
        <span class="hint ct-period grow" aria-live="polite">
          {periodLabel}
        </span>
        <button
          type="button"
          class="btn btn-ghost btn-icon"
          aria-label={t.counters.next}
          disabled={atEnd}
          onClick={() => setRef(shiftPeriod(ref, mode, 1))}
        >
          <Icon name="right" />
        </button>
      </div>
      <BarChart bars={bars} height={110} caption={t.counters.chartCaption(c.name)} />
      <div class="row wrap">
        <button type="button" class="btn btn-ghost" onClick={p.onEdit}>
          <Icon name="pencil" size={18} />
          {t.common.edit}
        </button>
        <button type="button" class="btn btn-ghost" onClick={p.onToggle}>
          <Icon name="archive" size={18} />
          {t.counters.deactivate}
        </button>
        <span class="spacer" />
        <button
          type="button"
          class="btn btn-ghost btn-icon"
          aria-label={`${t.common.delete} ${c.name}`}
          onClick={p.onDelete}
        >
          <Icon name="trash" />
        </button>
      </div>
    </article>
  );
}

const COUNTER_COLORS = PALETTE.filter((s) => s.step === 3 || s.step === 4).map((s) => s.token);

function CounterForm({ initial, onDone }: { initial: Counter | null; onDone: () => void }) {
  const t = useT();
  const [name, setName] = useState(initial?.name ?? '');
  const [icon, setIcon] = useState(initial?.icon ?? 'hash');
  const [color, setColor] = useState(initial?.color ?? 'azzurro-3');
  const [step, setStep] = useState(String(initial?.step ?? 1).replace('.', ','));
  const [unit, setUnit] = useState(initial?.unit ?? '');
  const [err, setErr] = useState('');

  const save = async (e: Event) => {
    e.preventDefault();
    const st = parseCounterInput(step);
    if (!name.trim()) return setErr(t.counters.name);
    if (st === null || st <= 0) return setErr(t.counters.invalid);
    const data = { name: name.trim(), icon, color, step: st, unit: unit.trim() };
    if (initial) await saveSimple('counters', { ...initial, ...data });
    else await createCounter(data);
    toast(t.counters.saved, 'ok');
    onDone();
  };

  return (
    <form class="card stack ct-form" onSubmit={(e) => void save(e)} data-testid="counter-form">
      <label class="field">
        <span>{t.counters.name}</span>
        <input
          {...PROSE}
          class="input"
          value={name}
          maxLength={40}
          placeholder={t.counters.namePlaceholder}
          data-testid="counter-name"
          onInput={(e) => setName((e.target as HTMLInputElement).value)}
        />
      </label>
      <fieldset class="plain">
        <legend class="label">{t.counters.icon}</legend>
        <div class="ct-icon-grid" role="radiogroup" aria-label={t.counters.icon}>
          {COUNTER_ICONS.map((n) => (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={icon === n}
              aria-label={n}
              class="ct-icon-opt"
              onClick={() => setIcon(n)}
            >
              <Icon name={n as IconName} size={20} />
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset class="plain">
        <legend class="label">{t.counters.color}</legend>
        <div class="sp-grid ct-colors" role="radiogroup" aria-label={t.counters.color}>
          {COUNTER_COLORS.map((tok) => {
            const s = PALETTE.find((x) => x.token === tok)!;
            const lbl = `${t.colors.families[s.family]} ${t.colors.step[s.step - 1]}`;
            return (
              <button
                key={tok}
                type="button"
                role="radio"
                class="sp-swatch"
                aria-checked={color === tok}
                aria-label={lbl}
                title={lbl}
                style={{ background: s.hex }}
                onClick={() => setColor(tok)}
              />
            );
          })}
        </div>
      </fieldset>
      <div class="row">
        <label class="field" style={{ flex: 1 }}>
          <span>{t.counters.step}</span>
          <input
            class="input"
            inputMode="decimal"
            value={step}
            data-testid="counter-step"
            onInput={(e) => setStep((e.target as HTMLInputElement).value)}
          />
        </label>
        <label class="field" style={{ flex: 1 }}>
          <span>
            {t.counters.unit} <small class="hint">({t.common.optional})</small>
          </span>
          <input
            {...SHORT_TEXT}
            class="input"
            value={unit}
            maxLength={12}
            placeholder={t.counters.unitPlaceholder}
            onInput={(e) => setUnit((e.target as HTMLInputElement).value)}
          />
        </label>
      </div>
      {err && (
        <p class="error" role="alert">
          {err}
        </p>
      )}
      <div class="row">
        <button type="button" class="btn" onClick={onDone}>
          {t.common.cancel}
        </button>
        <span class="spacer" />
        <button type="submit" class="btn btn-primary" data-testid="counter-save">
          {t.common.save}
        </button>
      </div>
    </form>
  );
}
