import { signal } from '@preact/signals';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { fmtDate, fmtLong, useT } from '../../i18n';
import { addDays, addMinutes, dateOf, hhmm, minutesOf, startOfWeek, todayISO } from '../../model/dates';
import { layoutLanes } from '../../model/recurrence';
import { parseQuickAdd } from '../../model/quickadd';
import type { Occurrence } from '../../model/types';
import { openLayer } from '../../app/nav';
import {
  categories,
  categoryById,
  createEvent,
  editEvent,
  eventsRev,
  occurrencesBetween,
  removeEvent,
  selected,
  settings,
  today,
} from '../../app/store';
import { toast, undoable } from '../../ui/feedback';
import { Segmented } from '../../ui/components';
import { Icon } from '../../ui/icons';
import { scopeChoice } from '../events/scope';
import './schedule.css';
import { PROSE } from '../../ui/textinput';
import { resolveStyle, styleCSS } from '../../model/colors';
import { openOccurrence } from '../events/open';
import { EventLine } from '../events/EventLine';
import { pending } from '../../app/proposals';

const HOUR = 48; // px per ora
const SNAP = 15; // minuti

type Mode = 'day' | 'week' | 'grid';
/** Resta com'era finché l'app è aperta. */
const modeSignal = signal<Mode>('day');

export function SchedulePage() {
  const t = useT();
  const mode = modeSignal.value;
  const [filter, setFilter] = useState<string | null>(null);
  const sel = selected.value;
  const step = mode === 'day' ? 1 : 7;
  const first = startOfWeek(sel);
  const last = addDays(first, 6);
  const waiting = pending.value.length;
  return (
    <div class="page-inner schedule">
      <header class="page-head">
        <h1>{t.schedule.title}</h1>
        {waiting > 0 && (
          <button
            type="button"
            class="btn btn-wait"
            aria-label={t.proposals.waiting(waiting)}
            data-testid="schedule-pending"
            onClick={() => openLayer({ type: 'tool', name: 'proposals' })}
          >
            <Icon name="inbox" size={20} />
            {waiting}
          </button>
        )}
        <button type="button" class="btn btn-primary" aria-label={t.schedule.add} onClick={() => openLayer({ type: 'event', date: sel })}>
          <Icon name="plus" size={18} />
          {t.schedule.addShort}
        </button>
      </header>
      <QuickAdd />
      <Segmented<Mode>
        label={t.schedule.title}
        value={mode}
        onChange={(m) => (modeSignal.value = m)}
        options={[
          { value: 'day', label: t.schedule.day },
          { value: 'week', label: t.schedule.week },
          { value: 'grid', label: t.schedule.grid },
        ]}
      />
      <div class="row sched-bar">
        <h2 class="sched-date">
          {mode === 'day'
            ? fmtDate(sel, { weekday: 'long', day: 'numeric', month: 'long' })
            : first.slice(0, 7) === last.slice(0, 7)
              ? `${Number(first.slice(8))}–${fmtDate(last, { day: 'numeric', month: 'long' })}`
              : `${fmtDate(first, { day: 'numeric', month: 'short' })} – ${fmtDate(last, { day: 'numeric', month: 'short' })}`}
        </h2>
        <button
          type="button"
          class="btn btn-ghost btn-icon"
          aria-label={mode === 'day' ? t.schedule.prevDay : t.schedule.prevWeek}
          onClick={() => (selected.value = addDays(sel, -step))}
        >
          <Icon name="left" />
        </button>
        <button
          type="button"
          class="btn"
          onClick={() => (selected.value = today.value)}
          aria-label={t.today.backToToday}
        >
          {t.common.today}
        </button>
        <button
          type="button"
          class="btn btn-ghost btn-icon"
          aria-label={mode === 'day' ? t.schedule.nextDay : t.schedule.nextWeek}
          onClick={() => (selected.value = addDays(sel, step))}
        >
          <Icon name="right" />
        </button>
      </div>
      <CategoryFilter value={filter} onChange={setFilter} />
      {mode === 'day' ? (
        <DayView date={sel} filter={filter} />
      ) : mode === 'week' ? (
        <WeekList date={sel} filter={filter} />
      ) : (
        <WeekView date={sel} filter={filter} />
      )}
    </div>
  );
}

/* ---------------- Settimana a elenco: si legge tutto, anche su uno schermo stretto ---------------- */

function WeekList({ date, filter }: { date: string; filter: string | null }) {
  const t = useT();
  const first = startOfWeek(date);
  const days = Array.from({ length: 7 }, (_, i) => addDays(first, i));
  const occ = useOccurrences(first, days[6]!, filter);
  return (
    <ul class="week-list" data-testid="week-list">
      {days.map((d) => {
        const list = occ.filter((o) =>
          dateOf(o.start) === d || (dateOf(o.start) < d && (isAllDay(o) ? dateOf(o.end) > d : o.end > d + 'T00:00')),
        );
        return (
          <li key={d} class={'wk' + (d === today.value ? ' today' : '')} aria-current={d === today.value ? 'date' : undefined}>
            <button
              type="button"
              class="week-day"
              aria-label={fmtLong(d)}
              onClick={() => {
                selected.value = d;
                modeSignal.value = 'day';
              }}
            >
              <span>{fmtDate(d, { weekday: 'short' })}</span>
              <b>{Number(d.slice(8))}</b>
            </button>
            <div class="week-events">
              {list.length ? (
                list.map((o) => <EventLine key={o.eventId + o.originalDate} o={o} date={d} />)
              ) : (
                <button type="button" class="week-free" aria-label={`${t.schedule.free}, ${t.schedule.add}`} onClick={() => openLayer({ type: 'event', date: d })}>
                  {t.schedule.free}
                </button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
const isAllDay = (o: Occurrence) => !!(o.allDay || o.external?.allDay);

/* ---------------- Aggiunta rapida (E3) ---------------- */

function QuickAdd() {
  const t = useT();
  const [text, setText] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const parsed = useMemo(() => (text.trim().length > 2 ? parseQuickAdd(text, todayISO()) : null), [text]);
  const submit = async (e: Event) => {
    e.preventDefault();
    // Si legge il campo, non lo stato: con Gboard la parola in composizione viene confermata
    // nello stesso istante dell'Invio, prima che lo stato si aggiorni (BUGS.md B-01).
    const v = (inputRef.current?.value ?? text).trim();
    if (!v) return;
    const r = parseQuickAdd(v, todayISO());
    if (!r) {
      toast(t.schedule.quickAddFail);
      openLayer({ type: 'event', date: selected.value, prefill: { title: v, start: '', end: '' } });
      setText('');
      return;
    }
    const ev = await createEvent({
      title: r.title || t.event.defaultTitle,
      note: '',
      start: r.start,
      end: r.end,
      categoryId: null,
      reminders: [...settings.value.defaultReminders],
      ...(r.rule ? { rule: r.rule } : {}),
    });
    setText('');
    selected.value = dateOf(r.start);
    undoable(t.schedule.added(fmtLong(dateOf(r.start)), hhmm(minutesOf(r.start))), async () => {
      await removeEvent(ev.id, dateOf(ev.start), 'all');
    });
  };
  return (
    <form class="quick-add" onSubmit={(e) => void submit(e)}>
      <label class="visually-hidden" for="quick-add">
        {t.schedule.quickAdd}
      </label>
      <div class="search-bar">
        <Icon name="sparkles" size={20} />
        <input
          {...PROSE}
          ref={inputRef}
          id="quick-add"
          class="search-input"
          placeholder={t.schedule.quickAddPlaceholder}
          value={text}
          enterKeyHint="done"
          aria-describedby="quick-add-hint"
          onInput={(e) => setText((e.target as HTMLInputElement).value)}
        />
        <button
          type="submit"
          class="btn btn-ghost btn-icon"
          aria-label={t.schedule.quickAdd}
          disabled={!text.trim()}
        >
          <Icon name="plus" />
        </button>
      </div>
      <p id="quick-add-hint" class="hint" aria-live="polite">
        {parsed
          ? t.schedule.quickAddHint(
              `${parsed.title || t.event.defaultTitle}, ${fmtLong(dateOf(parsed.start))} ${hhmm(minutesOf(parsed.start))}–${hhmm(minutesOf(parsed.end))}${parsed.rule ? ', ' + t.event.repeatOptions[parsed.rule.freq] : ''}`,
            )
          : ' '}
      </p>
    </form>
  );
}

/* ---------------- Filtro per categoria (E1) ---------------- */

function CategoryFilter({ value, onChange }: { value: string | null; onChange: (v: string | null) => void }) {
  const t = useT();
  const cats = categories.value;
  if (!cats.length) return null;
  return (
    <div class="row cat-filter" role="group" aria-label={t.schedule.filter}>
      <button type="button" class="chip" aria-pressed={value === null} onClick={() => onChange(null)}>
        {t.schedule.all}
      </button>
      {cats.map((c) => (
        <button
          key={c.id}
          type="button"
          class="chip"
          aria-pressed={value === c.id}
          onClick={() => onChange(value === c.id ? null : c.id)}
        >
          <span class="dot" style={{ background: c.color }} />
          {c.name}
        </button>
      ))}
    </div>
  );
}

/* ---------------- Utilità ---------------- */

interface Seg {
  o: Occurrence;
  s: number;
  e: number;
  /** Continua dal giorno prima / nel giorno dopo. */
  cont: boolean;
  more: boolean;
}

/** Porzione di un'occorrenza che cade nel giorno k, in minuti 0–1440. */
function segmentOn(o: Occurrence, k: string): Seg | null {
  if (isAllDay(o)) return null; // nella striscia «tutto il giorno»
  const sd = dateOf(o.start);
  const ed = dateOf(o.end);
  const s = sd < k ? 0 : sd === k ? minutesOf(o.start) : null;
  const e = ed > k ? 1440 : ed === k ? minutesOf(o.end) : null;
  if (s === null || e === null || e <= s) return null;
  return { o, s, e, cont: sd < k, more: ed > k };
}

// useMemo e non useComputed: le date arrivano come proprietà, non come segnali.
function useOccurrences(from: string, to: string, filter: string | null) {
  const rev = eventsRev.value;
  return useMemo(() => {
    const all = occurrencesBetween(from, to);
    return filter ? all.filter((o) => o.categoryId === filter) : all;
  }, [from, to, filter, rev]);
}

function nowMinutes() {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
}

function useScrollToMorning(ref: { current: HTMLElement | null }, dep: unknown) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const target = today.value === selected.value ? Math.max(0, nowMinutes() - 90) : 7 * 60;
    el.scrollTop = (target / 60) * HOUR;
  }, [dep]);
}

function Hours() {
  return (
    <div class="hours" aria-hidden="true">
      {Array.from({ length: 24 }, (_, h) => (
        <span key={h} style={{ top: h * HOUR + 'px' }}>
          {hhmm(h * 60)}
        </span>
      ))}
    </div>
  );
}

function NowLine({ date }: { date: string }) {
  const t = useT();
  const [m, setM] = useState(nowMinutes());
  useEffect(() => {
    const id = setInterval(() => setM(nowMinutes()), 60_000);
    return () => clearInterval(id);
  }, []);
  if (date !== today.value) return null;
  return (
    <div
      class="now-line"
      style={{ top: (m / 60) * HOUR + 'px' }}
      role="img"
      aria-label={`${t.schedule.now} ${hhmm(m)}`}
    />
  );
}

/* ---------------- Giorno: colonne per categoria ---------------- */

function DayView({ date, filter }: { date: string; filter: string | null }) {
  const t = useT();
  const occ = useOccurrences(date, date, filter);
  const scroller = useRef<HTMLDivElement>(null);
  useScrollToMorning(scroller, date);
  const segs = occ.map((o) => segmentOn(o, date)).filter((x): x is Seg => !!x);
  // colonne: una per categoria presente, nell'ordine delle categorie; «senza categoria» per ultima
  const cols = useMemo(() => {
    const ids = new Set(segs.map((s) => s.o.categoryId ?? ''));
    const ordered = categories.value.filter((c) => ids.has(c.id)).map((c) => c.id);
    if (ids.has('')) ordered.push('');
    return ordered.length ? ordered : [''];
  }, [segs.map((s) => s.o.categoryId).join(), categories.value]);

  return (
    <>
      {!segs.length && !occ.some(isAllDay) && <p class="empty">{t.schedule.empty}</p>}
      <AllDayStrip days={[date]} occ={occ} />
      {cols.length > 1 && (
        <div class="col-heads" style={{ '--cols': cols.length }} aria-hidden="true">
          {cols.map((c) => (
            <span key={c} style={{ '--cc': categoryById(c)?.color }}>
              {categoryById(c)?.name ?? t.event.noCategory}
            </span>
          ))}
        </div>
      )}
      <div ref={scroller} class="timeline-scroll" aria-label={t.schedule.title}>
        <div class="timeline" style={{ height: 24 * HOUR + 'px' }}>
          <Hours />
          <div class="cols" style={{ '--cols': cols.length }}>
            {cols.map((c) => (
              <DayColumn key={c} date={date} segs={segs.filter((s) => (s.o.categoryId ?? '') === c)} />
            ))}
          </div>
          <NowLine date={date} />
        </div>
      </div>
    </>
  );
}

function DayColumn({ date, segs }: { date: string; segs: Seg[] }) {
  const t = useT();
  const laid = layoutLanes(segs);
  const onSlot = (e: MouseEvent) => {
    if (e.target !== e.currentTarget) return;
    const y = (e as MouseEvent).offsetY;
    const m = Math.floor(((y / HOUR) * 60) / 30) * 30;
    openLayer({ type: 'event', date, startMin: m });
  };
  return (
    <div class="col" onClick={onSlot}>
      {laid.map(({ item, lane, lanes }) => (
        <EventBlock key={item.o.eventId + item.o.originalDate} seg={item} lane={lane} lanes={lanes} />
      ))}
      <button type="button" class="visually-hidden" onClick={() => openLayer({ type: 'event', date })}>
        {t.schedule.add}
      </button>
    </div>
  );
}

function EventBlock({
  seg,
  lane,
  lanes,
  drag,
}: {
  seg: Seg;
  lane: number;
  lanes: number;
  drag?: DragHandlers;
}) {
  const t = useT();
  const cat = categoryById(seg.o.categoryId);
  const st = seg.o.style;
  const backed = st ? resolveStyle(st).backing : false;
  const ext = seg.o.external;
  if (ext) drag = undefined; // gli eventi importati non si spostano
  const h = ((seg.e - seg.s) / 60) * HOUR;
  const label = `${seg.o.title}, ${hhmm(minutesOf(seg.o.start))}–${hhmm(minutesOf(seg.o.end))}${seg.more ? ', ' + t.schedule.endsNextDay : ''}${cat ? ', ' + cat.name : ''}${ext ? `, ${t.extcal.marker}, ${ext.calendarName}` : ''}`;
  return (
    <button
      type="button"
      class={
        'ev-block' +
        (h < 36 ? ' short' : '') +
        (seg.cont ? ' cont' : '') +
        (seg.more ? ' more' : '') +
        (st ? ' styled' : '') +
        (backed ? ' backed' : '') +
        (ext ? ' external' : '')
      }
      style={{
        top: (seg.s / 60) * HOUR + 'px',
        height: Math.max(h, 20) + 'px',
        left: `calc(${(lane / lanes) * 100}% + 2px)`,
        width: `calc(${100 / lanes}% - 4px)`,
        '--cc': cat?.color,
        ...(st ? styleCSS(st) : {}),
      }}
      data-style={st ? st.color + (st.pattern ? ';' + st.pattern : '') : undefined}
      aria-label={label}
      aria-describedby={drag ? 'drag-hint' : undefined}
      onClick={(e) => {
        if (drag?.consumed()) {
          e.preventDefault();
          return;
        }
        openOccurrence(seg.o);
      }}
      onPointerDown={drag ? (e) => drag.down(e, seg) : undefined}
      onKeyDown={drag ? (e) => drag.key(e, seg) : undefined}
    >
      <span class="ev-title">
        {ext && <Icon name="link" size={12} />}
        {seg.o.title}
        {seg.o.recurring && <Icon name="repeat" size={12} />}
      </span>
      {h >= 36 && (
        <span class="ev-time">
          {hhmm(minutesOf(seg.o.start))}–{hhmm(minutesOf(seg.o.end))}
        </span>
      )}
    </button>
  );
}

/* ---------------- Settimana con trascinamento (E2) ---------------- */

interface DragHandlers {
  down: (e: PointerEvent, seg: Seg) => void;
  key: (e: KeyboardEvent, seg: Seg) => void;
  consumed: () => boolean;
}

async function moveOccurrence(o: Occurrence, deltaMin: number, t: ReturnType<typeof useT>) {
  if (!deltaMin) return;
  let scope: 'this' | 'following' | 'all' = 'all';
  if (o.recurring) {
    const s = await scopeChoice(t, 'edit');
    if (!s) return;
    scope = s;
  }
  const undo = await editEvent(
    o.eventId,
    o.originalDate,
    { start: addMinutes(o.start, deltaMin), end: addMinutes(o.end, deltaMin) },
    scope,
  );
  selected.value = dateOf(addMinutes(o.start, deltaMin));
  undoable(t.schedule.moved, undo);
}

function WeekView({ date, filter }: { date: string; filter: string | null }) {
  const t = useT();
  const first = startOfWeek(date);
  const days = Array.from({ length: 7 }, (_, i) => addDays(first, i));
  const occ = useOccurrences(first, days[6]!, filter);
  const scroller = useRef<HTMLDivElement>(null);
  const colsRef = useRef<HTMLDivElement>(null);
  useScrollToMorning(scroller, first);
  const [ghost, setGhost] = useState<{ key: string; dx: number; dy: number } | null>(null);
  const st = useRef<{
    seg: Seg;
    x: number;
    y: number;
    active: boolean;
    timer: number;
    id: number;
    moved: boolean;
  } | null>(null);
  const consumedRef = useRef(false);

  // Con il dito, il trascinamento parte dopo una pressione prolungata; nel frattempo blocca lo scorrimento.
  useEffect(() => {
    const el = scroller.current!;
    const tm = (e: TouchEvent) => {
      if (st.current?.active) e.preventDefault();
    };
    el.addEventListener('touchmove', tm, { passive: false });
    return () => el.removeEventListener('touchmove', tm);
  }, []);

  const colW = () => (colsRef.current?.getBoundingClientRect().width ?? 700) / 7;
  const delta = (dx: number, dy: number) => {
    const days = Math.round(dx / colW());
    const mins = Math.round(((dy / HOUR) * 60) / SNAP) * SNAP;
    return days * 1440 + mins;
  };

  const handlers: DragHandlers = {
    consumed: () => {
      const c = consumedRef.current;
      consumedRef.current = false;
      return c;
    },
    down: (e, seg) => {
      if (e.button !== 0) return;
      const target = e.currentTarget as HTMLElement;
      const s = { seg, x: e.clientX, y: e.clientY, active: false, timer: 0, id: e.pointerId, moved: false };
      st.current = s;
      const activate = () => {
        s.active = true;
        try {
          target.setPointerCapture(s.id);
        } catch {
          /* ignora */
        }
        navigator.vibrate?.(10);
        setGhost({ key: seg.o.eventId + seg.o.originalDate, dx: 0, dy: 0 });
      };
      if (e.pointerType !== 'mouse') s.timer = window.setTimeout(activate, 380);
      const move = (ev: PointerEvent) => {
        const dx = ev.clientX - s.x;
        const dy = ev.clientY - s.y;
        if (!s.active) {
          if (Math.hypot(dx, dy) > 8) {
            if (e.pointerType === 'mouse') activate();
            else {
              clearTimeout(s.timer);
              cleanup();
              return;
            }
          } else return;
        }
        s.moved = true;
        setGhost({ key: seg.o.eventId + seg.o.originalDate, dx, dy });
      };
      const up = (ev: PointerEvent) => {
        clearTimeout(s.timer);
        cleanup();
        if (s.active) {
          setGhost(null);
          if (s.moved) {
            consumedRef.current = true;
            const d = delta(ev.clientX - s.x, ev.clientY - s.y);
            void moveOccurrence(seg.o, d, t);
          } else consumedRef.current = true;
        }
        st.current = null;
      };
      const cancel = () => {
        clearTimeout(s.timer);
        cleanup();
        setGhost(null);
        st.current = null;
      };
      const cleanup = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', cancel);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', cancel);
    },
    // Alternativa da tastiera al trascinamento (H2): Alt + frecce
    key: (e, seg) => {
      if (!e.altKey) return;
      const map: Record<string, number> = {
        ArrowUp: -SNAP,
        ArrowDown: SNAP,
        ArrowLeft: -1440,
        ArrowRight: 1440,
      };
      const d = map[e.key];
      if (d === undefined) return;
      e.preventDefault();
      void moveOccurrence(seg.o, d, t);
    },
  };

  const ghostDelta = ghost ? delta(ghost.dx, ghost.dy) : 0;

  return (
    <>
      <p id="drag-hint" class="hint">
        {t.schedule.dragHint}
      </p>
      <AllDayStrip days={days} occ={occ} />
      <div class="week-heads" aria-hidden="true">
        <span />
        {days.map((d) => (
          <button
            key={d}
            type="button"
            tabIndex={-1}
            class={'wh' + (d === today.value ? ' today' : '') + (d === date ? ' sel' : '')}
            onClick={() => (selected.value = d)}
          >
            <span>{fmtDate(d, { weekday: 'short' })}</span>
            <b>{Number(d.slice(8))}</b>
          </button>
        ))}
      </div>
      <div ref={scroller} class="timeline-scroll">
        <div class="timeline" style={{ height: 24 * HOUR + 'px' }}>
          <Hours />
          <div ref={colsRef} class="cols week" style={{ '--cols': 7 }}>
            {days.map((d) => {
              const segs = occ.map((o) => segmentOn(o, d)).filter((x): x is Seg => !!x);
              return (
                <div
                  key={d}
                  class={'col' + (d === today.value ? ' today' : '')}
                  role="group"
                  aria-label={fmtLong(d)}
                  onClick={(e) => {
                    if (e.target !== e.currentTarget) return;
                    const m = Math.floor((((e as MouseEvent).offsetY / HOUR) * 60) / 30) * 30;
                    openLayer({ type: 'event', date: d, startMin: m });
                  }}
                >
                  {layoutLanes(segs).map(({ item, lane, lanes }) => {
                    const k = item.o.eventId + item.o.originalDate;
                    const dragging = ghost?.key === k;
                    return (
                      <div
                        key={k}
                        class={dragging ? 'dragging' : ''}
                        style={
                          dragging ? { transform: `translate(${ghost!.dx}px, ${ghost!.dy}px)` } : undefined
                        }
                      >
                        <EventBlock seg={item} lane={lane} lanes={lanes} drag={handlers} />
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
          <NowLine date={days.includes(today.value) ? today.value : ''} />
        </div>
      </div>
      {ghost && (
        <div class="drag-tip" role="status">
          {(() => {
            const o = occ.find((x) => x.eventId + x.originalDate === ghost.key);
            if (!o) return null;
            const ns = addMinutes(o.start, ghostDelta);
            return `${fmtDate(dateOf(ns), { weekday: 'short', day: 'numeric' })} ${hhmm(minutesOf(ns))}`;
          })()}
        </div>
      )}
    </>
  );
}

/** Impegni di un giorno intero sopra la griglia oraria. */
function AllDayStrip({ days, occ }: { days: string[]; occ: Occurrence[] }) {
  const t = useT();
  const all = occ.filter(isAllDay);
  if (!all.length) return null;
  return (
    <div class="allday" style={{ '--cols': days.length }} aria-label={t.extcal.allDay} role="group">
      {days.length > 1 && <span class="allday-label">{t.extcal.allDay}</span>}
      <div class="allday-cols">
        {days.map((d) => (
          <div key={d} class="allday-col">
            {all
              .filter((o) => o.start.slice(0, 10) <= d && o.end.slice(0, 10) > d)
              .map((o) => (
                <button
                  key={o.eventId + o.originalDate}
                  type="button"
                  class={'allday-ev' + (o.style ? ' styled' : '') + (o.external ? ' external' : '')}
                  style={{ '--cc': categoryById(o.categoryId)?.color, ...(o.style ? styleCSS(o.style) : {}) }}
                  aria-label={`${o.title}, ${t.extcal.allDay}${o.external ? `, ${t.extcal.marker}, ${o.external.calendarName}` : ''}`}
                  onClick={() => openOccurrence(o)}
                >
                  {o.external && <Icon name="link" size={12} />}
                  <span>{o.title}</span>
                </button>
              ))}
          </div>
        ))}
      </div>
    </div>
  );
}
