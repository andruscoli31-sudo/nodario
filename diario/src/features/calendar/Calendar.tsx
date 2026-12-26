import { useSignalEffect } from '@preact/signals';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { fmtDate, fmtLong, fmtMedium, useT } from '../../i18n';
import { addDays, todayISO, weekdayMon0 } from '../../model/dates';
import { highlight, type SearchQuery } from '../../model/search';
import { excerpt } from '../../model/text';
import { WEATHER_CODES, type MoodLevel, type WeatherCode } from '../../model/types';
import { goTab, openLayer, pendingSearch, tab } from '../../app/nav';
import {
  categories,
  categoryById,
  contentDates,
  daySignal,
  occurrencesOn,
  eventsRev,
  photosSignal,
  searchIndex,
  searchRev,
  selected,
  shownMonth,
  today,
} from '../../app/store';
import { NoteRow } from '../links/Links';
import { findNotes, openNodario } from '../../platform/nodario';
import type { NodarioNote } from '../../platform/native';
import { Rich } from '../writing/Editor';
import { MoodChip, WeatherChip, moodSwatch, moodVars, eventSwatch } from '../../ui/components';
import { Icon } from '../../ui/icons';
import './calendar.css';
import { SEARCH_TEXT } from '../../ui/textinput';
import { importIcsFromPicker } from '../calendars/ExtCalendars';

export function CalendarPage() {
  const t = useT();
  const [query, setQuery] = useState<SearchQuery>({ text: '' });
  const [showFilters, setShowFilters] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  useSignalEffect(() => {
    const q = pendingSearch.value;
    if (q != null) {
      setQuery({ text: q });
      pendingSearch.value = null;
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  });
  const searching = !!query.text.trim() || searchIndex.hasFilters(query);
  return (
    <div class="page-inner">
      <header class="page-head">
        <h1>{t.calendar.title}</h1>
        <span class="spacer" />
        <button
          type="button"
          class="btn btn-ghost btn-icon"
          aria-label={t.extcal.importFile}
          title={t.extcal.importFile}
          data-testid="calendar-import-ics"
          onClick={() => void importIcsFromPicker()}
        >
          <Icon name="upload" />
        </button>
        <button
          type="button"
          class="btn btn-ghost btn-icon"
          aria-label={t.extcal.title}
          title={t.extcal.title}
          onClick={() => openLayer({ type: 'tool', name: 'calendars' })}
        >
          <Icon name="link" />
        </button>
      </header>
      <div class="search-bar" role="search">
        <Icon name="search" size={20} />
        <label class="visually-hidden" for="search-input">
          {t.common.search}
        </label>
        <input
          {...SEARCH_TEXT}
          ref={inputRef}
          id="search-input"
          type="search"
          class="search-input"
          placeholder={t.search.placeholder}
          value={query.text}
          onInput={(e) => setQuery({ ...query, text: (e.target as HTMLInputElement).value })}
        />
        <button
          type="button"
          class="btn btn-ghost btn-icon"
          aria-label={t.search.filters}
          aria-expanded={showFilters}
          aria-controls="search-filters"
          onClick={() => setShowFilters(!showFilters)}
        >
          <Icon name="sliders" size={20} />
        </button>
      </div>
      {showFilters && <Filters q={query} set={setQuery} />}
      {searching ? <Results q={query} /> : <MonthView />}
    </div>
  );
}

/* ---------------- Filtri (C6) ---------------- */

function Filters({ q, set }: { q: SearchQuery; set: (q: SearchQuery) => void }) {
  const t = useT();
  const toggle = <T,>(arr: T[] | undefined, v: T) =>
    arr?.includes(v) ? arr.filter((x) => x !== v) : [...(arr ?? []), v];
  return (
    <div id="search-filters" class="card filters stack">
      <div class="row">
        <label class="field" style={{ flex: 1 }}>
          <span>{t.search.from}</span>
          <input
            class="input"
            type="date"
            value={q.from ?? ''}
            onInput={(e) => set({ ...q, from: (e.target as HTMLInputElement).value || undefined })}
          />
        </label>
        <label class="field" style={{ flex: 1 }}>
          <span>{t.search.to}</span>
          <input
            class="input"
            type="date"
            value={q.to ?? ''}
            onInput={(e) => set({ ...q, to: (e.target as HTMLInputElement).value || undefined })}
          />
        </label>
      </div>
      <fieldset class="plain">
        <legend class="label">{t.search.mood}</legend>
        <div class="row wrap">
          {([1, 2, 3, 4, 5] as MoodLevel[]).map((m) => (
            <button
              key={m}
              type="button"
              class="chip"
              aria-pressed={!!q.moods?.includes(m)}
              onClick={() => set({ ...q, moods: toggle(q.moods, m) })}
            >
              <span class="dot" style={moodSwatch(m)} />
              {t.mood.levels[m - 1]}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset class="plain">
        <legend class="label">{t.search.weather}</legend>
        <div class="row wrap">
          {WEATHER_CODES.map((w: WeatherCode) => (
            <button
              key={w}
              type="button"
              class="chip"
              aria-pressed={!!q.weather?.includes(w)}
              onClick={() => set({ ...q, weather: toggle(q.weather, w) })}
            >
              <Icon name={w} size={16} />
              {t.weather.codes[w]}
            </button>
          ))}
        </div>
      </fieldset>
      <div class="row wrap">
        <button
          type="button"
          class="chip"
          aria-pressed={!!q.withEvents}
          onClick={() => set({ ...q, withEvents: !q.withEvents })}
        >
          <Icon name="clock" size={16} />
          {t.search.withEvents}
        </button>
        <button
          type="button"
          class="chip"
          aria-pressed={!!q.withPhotos}
          onClick={() => set({ ...q, withPhotos: !q.withPhotos })}
        >
          <Icon name="image" size={16} />
          {t.search.withPhotos}
        </button>
      </div>
      <div class="row">
        <label class="field" style={{ flex: 1 }}>
          <span>{t.search.category}</span>
          <select
            class="input"
            value={q.categoryId ?? ''}
            onChange={(e) => set({ ...q, categoryId: (e.target as HTMLSelectElement).value || undefined })}
          >
            <option value="">{t.search.any}</option>
            {categories.value.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label class="field" style={{ flex: 1 }}>
          <span>{t.search.kind}</span>
          <select
            class="input"
            value={q.kinds?.[0] ?? ''}
            onChange={(e) => {
              const v = (e.target as HTMLSelectElement).value;
              set({ ...q, kinds: v ? [v as 'free'] : undefined });
            }}
          >
            <option value="">{t.search.any}</option>
            {(['free', 'dream', 'reflection', 'learned', 'answer'] as const).map((k) => (
              <option key={k} value={k}>
                {t.noteKinds[k]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <button type="button" class="btn btn-ghost" onClick={() => set({ text: q.text })}>
        {t.search.clear}
      </button>
    </div>
  );
}

/* ---------------- Risultati ---------------- */

function Results({ q }: { q: SearchQuery }) {
  const t = useT();
  void searchRev.value;
  const { res, ms } = useMemo(() => {
    const t0 = performance.now();
    const r = searchIndex.search(q, 300);
    return { res: r, ms: Math.round(performance.now() - t0) };
  }, [q, searchRev.value]);
  const open = (d: string) => {
    selected.value = d;
    openLayer({ type: 'editor', date: d });
  };
  const hasText = !!q.text.trim();
  return (
    <section aria-live="polite" aria-busy="false">
      <p class="hint results-head">
        {hasText ? t.search.results(res.total, q.text.trim()) : t.search.daysFound(res.days.length)}{' '}
        {t.search.took(ms)}
      </p>
      {hasText ? (
        res.hits.length ? (
          <ul class="list hits">
            {res.hits.map((h, i) => (
              <li key={i}>
                <button type="button" class="hit" onClick={() => open(h.date)}>
                  <span class="hit-meta">
                    {fmtLong(h.date)}
                    {h.source.type === 'event'
                      ? `, ${t.search.event}`
                      : h.source.type === 'photo'
                        ? `, ${t.search.photo}`
                        : h.source.kind !== 'free'
                          ? `, ${t.noteKinds[h.source.kind]}`
                          : ''}
                  </span>
                  <span class="hit-text">
                    {highlight(h.text, q.text).map((part, j) =>
                      part.mark ? <mark key={j}>{part.text}</mark> : <span key={j}>{part.text}</span>,
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p class="empty">{t.search.none}</p>
        )
      ) : res.days.length ? (
        <ul class="list hits">
          {res.days.slice(0, 300).map((d) => (
            <li key={d}>
              <DayHit date={d} onOpen={() => open(d)} />
            </li>
          ))}
        </ul>
      ) : (
        <p class="empty">{t.search.none}</p>
      )}
      {hasText && <NodarioHits q={q.text.trim()} />}
    </section>
  );
}

/** Note di Nodario con le stesse parole: sezione a parte, sola lettura, si aprono nell'altra app. */
function NodarioHits({ q }: { q: string }) {
  const t = useT();
  const [list, setList] = useState<NodarioNote[]>([]);
  useEffect(() => {
    let alive = true;
    const id = setTimeout(
      () =>
        void findNotes(q, 10)
          .then((r) => alive && setList(r))
          .catch(() => alive && setList([])),
      250,
    );
    return () => {
      alive = false;
      clearTimeout(id);
    };
  }, [q]);
  if (!list.length) return null;
  return (
    <section class="nodario-hits" data-testid="nodario-hits">
      <h2 class="section-title">{t.links.results}</h2>
      <ul class="list">
        {list.map((n) => (
          <li key={n.id}>
            <button type="button" class="list-btn" onClick={() => void openNodario('note/' + n.id)}>
              <NoteRow n={n} />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function DayHit({ date, onOpen }: { date: string; onOpen: () => void }) {
  const b = daySignal(date).value;
  const text = b?.notes.find((n) => n.text.trim())?.text ?? '';
  return (
    <button type="button" class="hit" onClick={onOpen}>
      <span class="hit-meta">{fmtLong(date)}</span>
      {text && <span class="hit-text">{excerpt(text, 160)}</span>}
    </button>
  );
}

/* ---------------- Mese ---------------- */

function MonthView() {
  const t = useT();
  const sel = selected.value;
  const [ym, setYm] = useState(() => ({ y: Number(sel.slice(0, 4)), m: Number(sel.slice(5, 7)) - 1 }));
  // La tinta dell'app segue il mese sfogliato; tornando altrove, quello del giorno scelto.
  const here = tab.value === 'calendar';
  useEffect(() => {
    shownMonth.value = here ? ym.m + 1 : Number(selected.peek().slice(5, 7));
  }, [ym.m, here, sel]);
  const gridRef = useRef<HTMLDivElement>(null);
  const shift = (n: number) => {
    let m = ym.m + n,
      y = ym.y;
    while (m < 0) {
      m += 12;
      y--;
    }
    while (m > 11) {
      m -= 12;
      y++;
    }
    setYm({ y, m });
  };
  const first = `${ym.y}-${String(ym.m + 1).padStart(2, '0')}-01`;
  const start = addDays(first, -weekdayMon0(first));
  const cells = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  const years = useMemo(() => {
    const base = Number(todayISO().slice(0, 4));
    const ys = new Set<number>([ym.y]);
    for (let y = base - 15; y <= base + 5; y++) ys.add(y);
    return [...ys].sort((a, b) => a - b);
  }, [ym.y]);

  const choose = (d: string) => {
    selected.value = d;
    if (d.slice(0, 7) !== first.slice(0, 7))
      setYm({ y: Number(d.slice(0, 4)), m: Number(d.slice(5, 7)) - 1 });
  };

  // Tastiera: frecce nella griglia (H2: niente div cliccabili, griglia con ruoli corretti)
  const onKey = (e: KeyboardEvent) => {
    const map: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    if (map[e.key] !== undefined) {
      e.preventDefault();
      const d = addDays(sel, map[e.key]!);
      choose(d);
      requestAnimationFrame(() =>
        gridRef.current?.querySelector<HTMLButtonElement>(`[data-date="${d}"]`)?.focus(),
      );
    } else if (e.key === 'PageUp' || e.key === 'PageDown') {
      e.preventDefault();
      shift(e.key === 'PageUp' ? -1 : 1);
    }
  };

  return (
    <>
      <div class="month-nav">
        <button
          type="button"
          class="btn btn-icon"
          aria-label={t.calendar.prevMonth}
          onClick={() => shift(-1)}
        >
          <Icon name="left" />
        </button>
        <label class="visually-hidden" for="cal-month">
          {t.calendar.month}
        </label>
        <select
          id="cal-month"
          class="input"
          value={ym.m}
          onChange={(e) => setYm({ ...ym, m: Number((e.target as HTMLSelectElement).value) })}
        >
          {t.calendar.months.map((m, i) => (
            <option key={i} value={i}>
              {m}
            </option>
          ))}
        </select>
        <label class="visually-hidden" for="cal-year">
          {t.calendar.year}
        </label>
        <select
          id="cal-year"
          class="input"
          value={ym.y}
          onChange={(e) => setYm({ ...ym, y: Number((e.target as HTMLSelectElement).value) })}
        >
          {years.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
        <button type="button" class="btn btn-icon" aria-label={t.calendar.nextMonth} onClick={() => shift(1)}>
          <Icon name="right" />
        </button>
      </div>
      <div class="card month-card">
        <div
          ref={gridRef}
          class="month-grid"
          role="grid"
          aria-label={`${t.calendar.months[ym.m]} ${ym.y}`}
          onKeyDown={onKey}
        >
          <div role="row" class="wd-row">
            {t.calendar.weekdaysShort.map((w) => (
              <span key={w} role="columnheader" class="wd">
                {w}
              </span>
            ))}
          </div>
          {[0, 1, 2, 3, 4, 5].map((r) => (
            <div role="row" class="week-row" key={r}>
              {cells.slice(r * 7, r * 7 + 7).map((d) => (
                <DayCell
                  key={d}
                  date={d}
                  other={d.slice(0, 7) !== first.slice(0, 7)}
                  sel={d === sel}
                  onPick={() => choose(d)}
                />
              ))}
            </div>
          ))}
        </div>
        <p class="hint legend">
          <span class="legend-scale" aria-hidden="true">
            {[1, 2, 3, 4, 5].map((l) => (
              <i key={l} style={moodSwatch(l)} />
            ))}
          </span>
          {t.calendar.legend}
        </p>
      </div>
      <DayPreview date={sel} />
    </>
  );
}

function DayCell({
  date,
  other,
  sel,
  onPick,
}: {
  date: string;
  other: boolean;
  sel: boolean;
  onPick: () => void;
}) {
  const t = useT();
  const b = daySignal(date).value;
  const hasPhotos = photosSignal(date).value.length > 0;
  const has = contentDates.value.has(date);
  void eventsRev.value;
  const busy = occurrencesOn(date).length > 0;
  const mood = b?.day?.mood;
  const isToday = date === today.value;
  const extras = [
    mood ? t.mood.levels[mood - 1] : '',
    b?.notes.some((n) => n.text.trim()) ? t.calendar.hasNotes : '',
    hasPhotos ? t.calendar.hasPhotos : '',
    busy ? t.calendar.hasEvents : '',
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <span role="gridcell" aria-selected={sel}>
      <button
        type="button"
        data-date={date}
        tabIndex={sel ? 0 : -1}
        class={
          'day-cell' +
          (other ? ' other' : '') +
          (sel ? ' sel' : '') +
          (isToday ? ' today' : '') +
          (mood ? ' has-mood' : '')
        }
        style={mood ? { '--tint': `var(--mood-${mood}-tint)`, ...moodVars(mood) } : undefined}
        aria-label={t.calendar.dayLabel(fmtLong(date), extras)}
        aria-current={isToday ? 'date' : undefined}
        onClick={onPick}
        onDblClick={() => openLayer({ type: 'editor', date })}
      >
        <span class="n">{Number(date.slice(8))}</span>
        {(has || busy) && (
          <span class="marks" aria-hidden="true">
            {has && <i class={'mark' + (hasPhotos ? ' photo' : '')} />}
            {busy && <i class="mark ev" />}
          </span>
        )}
      </button>
    </span>
  );
}

function DayPreview({ date }: { date: string }) {
  const t = useT();
  const b = daySignal(date).value;
  void eventsRev.value;
  const events = occurrencesOn(date);
  const notes = b?.notes.filter((n) => n.text.trim()) ?? [];
  return (
    <section class="day-preview" aria-labelledby="dp-h">
      <h2 id="dp-h" class="dp-title">
        {fmtDate(date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
      </h2>
      <div class="row wrap" style={{ margin: '8px 0' }}>
        {b?.day?.mood && <MoodChip level={b.day.mood} />}
        {b?.day?.weather && <WeatherChip code={b.day.weather.code} temp={b.day.weather.temperatureC} />}
      </div>
      {events.length > 0 && (
        <button type="button" class="btn btn-ghost" onClick={() => goTab('schedule')}>
          <Icon name="clock" size={18} />
          {t.common.events(events.length)}
          <span class="ev-swatches" aria-hidden="true">
            {events.slice(0, 6).map((o) => (
              <span
                key={o.eventId + o.originalDate}
                class="ev-sw"
                style={eventSwatch(o.style, categoryById(o.categoryId)?.color)}
              />
            ))}
          </span>
        </button>
      )}
      {notes.length ? (
        notes.map((n) => (
          <div key={n.id} class="dp-note">
            {n.kind !== 'free' && (
              <div class="label">{n.kind === 'answer' ? t.noteKinds.answer : t.noteKinds[n.kind]}</div>
            )}
            <Rich text={n.text} />
          </div>
        ))
      ) : (
        <p class="empty">{t.calendar.noEntry}</p>
      )}
      <button
        type="button"
        class="btn btn-primary btn-block"
        style={{ marginTop: '12px' }}
        onClick={() => openLayer({ type: 'editor', date })}
      >
        {t.calendar.openThisDay}
      </button>
      <span class="visually-hidden">{fmtMedium(date)}</span>
    </section>
  );
}
