import { lazy, Suspense } from 'preact/compat';
import { useMemo, useState } from 'preact/hooks';
import type { JSX } from 'preact';
import { fmtDate, fmtLong, fmtMedium, fmtNum, useT } from '../../i18n';
import { addDays, daysBetween, startOfWeek, todayISO } from '../../model/dates';
import {
  categoryStats,
  movingAverage,
  moodByCategory,
  moodByWeather,
  pearson,
  samePeriodPastYears,
  summarize,
  topNotes,
  wordsByMonth,
  yearMap,
} from '../../model/stats';
import { excerpt } from '../../model/text';
import { goTab, openLayer, pendingSearch, type Layer as L, type ToolName } from '../../app/nav';
import {
  categories,
  categoryById,
  contentDates,
  counterValueOn,
  countdowns,
  counters,
  deleteSimple,
  eventIndex,
  eventsRev,
  places,
  saveSimple,
  searchIndex,
  searchRev,
  today,
  wordsByDay,
  wordsRev,
} from '../../app/store';
import { newId } from '../../model/ids';
import { CATEGORY_COLORS } from '../../ui/tokens';
import { BarChart, HBars, LineChart } from '../../ui/charts';
import { CountersTool } from '../counters/Counters';
import { pending } from '../../app/proposals';
import { server } from '../../app/sync';
import { PasteProposals, Proposals } from '../proposals/Proposals';
import { SectionsTool } from '../settings/Sections';
import { ExtCalendarsTool } from '../calendars/ExtCalendars';
import { fmtCounter, roundValue } from '../../model/counters';
import { BlobImage, Layer, Segmented, ToolCard, moodSwatch } from '../../ui/components';
import { confirmDialog, toast, undoable } from '../../ui/feedback';
import { Icon, type IconName } from '../../ui/icons';
import { derived } from './data';
import './tools.css';
import { PROSE } from '../../ui/textinput';

const PlacesTool = lazy(() => import('../places/Places').then((m) => ({ default: m.PlacesTool })));
const SyncTool = lazy(() => import('../sync/Sync').then((m) => ({ default: m.SyncTool })));
const AgentsTool = lazy(() => import('../sync/Agents').then((m) => ({ default: m.AgentsTool })));
const ConflictsTool = lazy(() => import('../sync/Conflicts').then((m) => ({ default: m.ConflictsTool })));
const YearReport = lazy(() => import('./YearReport').then((m) => ({ default: m.YearReport })));
const DataTool = lazy(() => import('../data/Data').then((m) => ({ default: m.DataTool })));
const SettingsTool = lazy(() => import('../settings/Settings').then((m) => ({ default: m.SettingsTool })));
const XiaomiGuide = lazy(() => import('../settings/Settings').then((m) => ({ default: m.XiaomiGuide })));
const Changelog = lazy(() => import('../settings/Settings').then((m) => ({ default: m.Changelog })));

/* ================= Pagina Strumenti ================= */

export function ToolsPage() {
  const t = useT();
  const y = Number(today.value.slice(0, 4));
  const d = derived.value;
  void wordsRev.value;
  const daysThisYear = useMemo(() => {
    let n = 0;
    for (const [k, ns] of d.notesByDay) if (k.startsWith(String(y)) && ns.some((x) => x.text.trim())) n++;
    return n;
  }, [d, y]);
  const mood30 = useMemo(() => {
    let s = 0,
      n = 0;
    for (let k = addDays(today.value, -29); k <= today.value; k = addDays(k, 1)) {
      const m = d.days.get(k)?.mood;
      if (m) {
        s += m;
        n++;
      }
    }
    return n ? t.mood.levels[Math.round(s / n) - 1]! : t.insights.noMood;
  }, [d, today.value, t]);
  const weekWords = useMemo(() => {
    let n = 0;
    const s = startOfWeek(today.value);
    for (let k = s; k <= today.value; k = addDays(k, 1)) n += wordsByDay.get(k) ?? 0;
    return n;
  }, [wordsRev.value, today.value]);
  const nextCd = countdowns.value
    .filter((c) => c.date >= today.value)
    .sort((a, b) => a.date.localeCompare(b.date))[0];
  void searchRev.value;
  const tags = searchIndex
    .hashtagCounts()
    .slice(0, 3)
    .map(({ tag }) => tag)
    .join(' ');

  const items: { name: ToolName; icon: IconName; title: string; preview: string; month?: number }[] = [
    { name: 'proposals', icon: 'inbox', title: t.proposals.title, preview: t.proposals.preview(pending.value.length) },
    { name: 'stats', month: 1, icon: 'chart', title: t.tools.stats, preview: t.tools.statsPreview(daysThisYear) },
    {
      name: 'insights',
      month: 2,
      icon: 'chartLine',
      title: t.tools.insights,
      preview: t.tools.insightsPreview(mood30),
    },
    { name: 'summary', month: 7, icon: 'book', title: t.tools.summary, preview: t.tools.summaryPreview(weekWords) },
    { name: 'year', month: 10, icon: 'sparkles', title: t.tools.year, preview: t.tools.yearPreview(y) },
    {
      name: 'countdowns',
      month: 4,
      icon: 'hourglass',
      title: t.tools.countdowns,
      preview: nextCd
        ? `${nextCd.name} ${t.today.countdownDays(daysBetween(today.value, nextCd.date))}`
        : t.tools.countdownsEmpty,
    },
    {
      name: 'counters',
      month: 8,
      icon: 'plus',
      title: t.counters.tool,
      preview: t.counters.preview(counters.value.filter((c) => c.active).length),
    },
    { name: 'hashtags', month: 11, icon: 'hash', title: t.tools.hashtags, preview: t.tools.hashtagsPreview(tags) },
    {
      name: 'places',
      month: 5,
      icon: 'map',
      title: t.tools.places,
      preview: t.tools.placesPreview(places.value.length),
    },
    {
      name: 'categories',
      month: 6,
      icon: 'tag',
      title: t.tools.categories,
      preview: t.categories.preview(categories.value.length),
    },
    { name: 'sync', month: 7, icon: 'server', title: t.sync.title, preview: t.sync.preview(!!server.value) },
    { name: 'agents', month: 2, icon: 'bot', title: t.agents.title, preview: t.agents.preview },
    { name: 'data', month: 12, icon: 'database', title: t.tools.data, preview: t.tools.dataPreview(t.data.export) },
    { name: 'settings', month: 9, icon: 'settings', title: t.tools.settings, preview: t.tools.settingsPreview },
  ];
  return (
    <div class="page-inner">
      <header class="page-head">
        <h1>{t.tools.title}</h1>
      </header>
      <div class="tool-grid">
        {items.map((i) => (
          <ToolCard
            key={i.name}
            icon={i.icon}
            title={i.title}
            preview={i.preview}
            month={i.month}
            name={i.name}
            onClick={() => openLayer({ type: 'tool', name: i.name })}
          />
        ))}
      </div>
    </div>
  );
}

/* ================= Strato strumento ================= */

export function ToolLayer({ name, arg }: Extract<L, { type: 'tool' }>) {
  const t = useT();
  const titles: Record<ToolName, string> = {
    proposals: t.proposals.title,
    paste: t.proposals.paste,
    sync: t.sync.title,
    agents: t.agents.title,
    conflicts: t.conflicts.title,
    stats: t.tools.stats,
    insights: t.tools.insights,
    summary: t.tools.summary,
    year: t.yearReport.title(Number(arg ?? today.value.slice(0, 4))),
    countdowns: t.countdowns.title,
    counters: t.counters.title,
    sections: t.sections.title,
    calendars: t.extcal.title,
    hashtags: t.hashtags.title,
    places: t.places.title,
    categories: t.categories.title,
    data: t.data.title,
    settings: t.settings.title,
    xiaomi: t.xiaomi.title,
    changelog: t.settings.changelog,
  };
  const body: Record<ToolName, () => JSX.Element> = {
    proposals: () => <Proposals id={arg} />,
    paste: () => <PasteProposals />,
    sync: () => <SyncTool />,
    agents: () => <AgentsTool />,
    conflicts: () => <ConflictsTool />,
    stats: () => <Stats />,
    insights: () => <Insights />,
    summary: () => <SummaryTool />,
    year: () => <YearReport year={Number(arg ?? today.value.slice(0, 4))} />,
    countdowns: () => <Countdowns />,
    counters: () => <CountersTool />,
    sections: () => <SectionsTool />,
    calendars: () => <ExtCalendarsTool />,
    hashtags: () => <Hashtags />,
    places: () => <PlacesTool />,
    categories: () => <Categories />,
    data: () => <DataTool />,
    settings: () => <SettingsTool />,
    xiaomi: () => <XiaomiGuide />,
    changelog: () => <Changelog />,
  };
  return (
    <Layer title={titles[name]}>
      <Suspense fallback={<p class="hint">{t.app.loading}</p>}>{body[name]()}</Suspense>
    </Layer>
  );
}

/* ================= Statistiche (C3, D6) ================= */

type Range = 'week' | 'month' | 'year' | 'all';

function rangeDates(r: Range, ref: string): [string, string] {
  if (r === 'week') return [addDays(ref, -6), ref];
  if (r === 'month') return [ref.slice(0, 8) + '01', ref];
  if (r === 'year') return [ref.slice(0, 5) + '01-01', ref];
  return ['1900-01-01', ref];
}

function firstDate(d: ReturnType<typeof derived.peek>) {
  let min = today.peek();
  for (const k of d.days.keys()) if (k < min) min = k;
  for (const k of d.notesByDay.keys()) if (k < min) min = k;
  return min;
}

function Stats() {
  const t = useT();
  const [range, setRange] = useState<Range>('month');
  const d = derived.value;
  void eventsRev.value;
  const [from0, to] = rangeDates(range, today.value);
  const from = range === 'all' ? firstDate(d) : from0;
  const s = summarize(from, to, d.days, d.notesByDay, d.photosByDay, eventIndex);
  const cats = categoryStats(eventIndex, categories.value, from, to, t.event.noCategory);
  const months = useMemo(() => {
    const m = wordsByMonth(wordsByDay);
    const out = [];
    const base = today.value.slice(0, 7);
    for (let i = 11; i >= 0; i--) {
      const dt = new Date(Number(base.slice(0, 4)), Number(base.slice(5, 7)) - 1 - i, 1);
      const k = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      const v = m.get(k) ?? 0;
      out.push({
        label: t.calendar.months[dt.getMonth()]!.slice(0, 1),
        value: v,
        text: `${t.calendar.months[dt.getMonth()]} ${dt.getFullYear()}: ${t.common.words(v)}`,
      });
    }
    return out;
  }, [wordsRev.value, today.value, t]);
  return (
    <div class="stack">
      <Segmented<Range>
        label={t.stats.range}
        value={range}
        onChange={setRange}
        options={(['week', 'month', 'year', 'all'] as Range[]).map((r) => ({
          value: r,
          label: t.stats.ranges[r]!,
        }))}
      />
      <div class="stat-tiles">
        <Tile v={fmtNum(s.daysWithNotes)} k={t.stats.daysWritten} />
        <Tile v={fmtNum(s.words)} k={t.stats.words} />
        <Tile v={s.moodAvg ? t.mood.levels[Math.round(s.moodAvg) - 1]! : '—'} k={t.stats.moodAvg} />
        <Tile v={fmtNum(s.photos)} k={t.stats.photos} />
        <Tile v={fmtNum(s.events)} k={t.stats.events} />
      </div>
      <section>
        <h3 class="section-title">{t.stats.byCategory}</h3>
        {cats.length ? (
          <HBars
            caption={t.stats.byCategory}
            rows={cats.map((c) => ({
              label: c.name,
              value: c.minutes,
              color: c.color,
              text: `${t.common.hours(c.minutes / 60)}, ${t.common.events(c.count)}`,
            }))}
          />
        ) : (
          <p class="empty">{t.stats.noEvents}</p>
        )}
      </section>
      <section>
        <h3 class="section-title">{t.stats.wordsPerMonth}</h3>
        <BarChart bars={months} caption={t.stats.wordsPerMonth} />
      </section>
      <CounterStats from={from} to={to} />
    </div>
  );
}

/** Totali dei contatori nel periodo: un riquadro per contatore (unità diverse, nessuna scala comune). */
function CounterStats({ from, to }: { from: string; to: string }) {
  const t = useT();
  const list = counters.value;
  if (!list.length) return null;
  const n = Math.max(1, daysBetween(from, to) + 1);
  const rows = list
    .map((c) => {
      let sum = 0;
      for (const d of contentDates.value) if (d >= from && d <= to) sum += counterValueOn(c.id, d);
      return { c, sum: roundValue(sum) };
    })
    .filter((r) => r.sum > 0 || r.c.active);
  return (
    <section data-testid="counter-stats">
      <h3 class="section-title">{t.counters.statsTitle}</h3>
      {rows.some((r) => r.sum > 0) ? (
        <div class="stat-tiles">
          {rows.map(({ c, sum }) => (
            <Tile
              key={c.id}
              v={fmtCounter(sum, c.unit, t.locale)}
              k={`${c.name}, ${t.counters.perDay(fmtCounter(roundValue(sum / n), '', t.locale))}`}
            />
          ))}
        </div>
      ) : (
        <p class="empty">{t.counters.statsEmpty}</p>
      )}
    </section>
  );
}

function Tile({ v, k }: { v: string; k: string }) {
  return (
    <div class="stat-tile">
      <div class="v">{v}</div>
      <div class="k">{k}</div>
    </div>
  );
}

/* ================= Approfondimenti (D1, D2, D4, D5) ================= */

function Insights() {
  const t = useT();
  const d = derived.value;
  void eventsRev.value;
  const [year, setYear] = useState(Number(today.value.slice(0, 4)));
  const map = yearMap(year, d.days);
  const offset = (new Date(year, 0, 1).getDay() + 6) % 7;
  const series = useMemo(() => {
    const out = [];
    for (let k = addDays(today.value, -95); k <= today.value; k = addDays(k, 1))
      out.push({ date: k, mood: d.days.get(k)?.mood ?? null });
    return movingAverage(out, 7).slice(-90);
  }, [d, today.value]);
  const from30 = addDays(today.value, -29);
  const past = samePeriodPastYears(from30, today.value, 3, (f, to) =>
    summarize(f, to, d.days, d.notesByDay, d.photosByDay, eventIndex),
  ).filter((p) => p.summary.moodCount || p.summary.daysWithNotes);
  const now = summarize(from30, today.value, d.days, d.notesByDay, d.photosByDay, eventIndex);
  const byW = moodByWeather(d.days.values());
  const byC = moodByCategory(d.days, eventIndex, addDays(today.value, -364), today.value);
  const temps: number[] = [];
  const moods: number[] = [];
  for (const day of d.days.values())
    if (day.mood && day.weather?.temperatureC != null) {
      temps.push(day.weather.temperatureC);
      moods.push(day.mood);
    }
  const r = pearson(temps, moods);
  const ml = (v: number) => `${t.mood.levels[Math.round(v) - 1]} (${v.toFixed(1)})`;
  return (
    <div class="stack">
      <section>
        <div class="row">
          <h3 class="section-title">{t.insights.yearMap}</h3>
          <span class="spacer" />
          <button
            type="button"
            class="btn btn-icon btn-ghost"
            aria-label={t.yearReport.prev}
            onClick={() => setYear(year - 1)}
          >
            <Icon name="left" />
          </button>
          <span>{year}</span>
          <button
            type="button"
            class="btn btn-icon btn-ghost"
            aria-label={t.yearReport.next}
            onClick={() => setYear(year + 1)}
            disabled={year >= Number(today.value.slice(0, 4))}
          >
            <Icon name="right" />
          </button>
        </div>
        <p class="hint">{t.insights.yearMapHint}</p>
        <div class="year-map" role="img" aria-label={`${t.insights.yearMap} ${year}`}>
          {Array.from({ length: offset }, (_, i) => (
            <i key={'o' + i} style={{ visibility: 'hidden' }} />
          ))}
          {map.map((c) => (
            <i
              key={c.date}
              title={`${fmtLong(c.date)}: ${c.mood ? t.mood.levels[c.mood - 1] : t.mood.none}`}
              style={c.mood ? moodSwatch(c.mood) : undefined}
            />
          ))}
        </div>
        <MoodLegend />
      </section>
      <section>
        <h3 class="section-title">{t.insights.trend}</h3>
        <p class="hint">{t.insights.trendHint}</p>
        {series.some((p) => p.avg != null) ? (
          <LineChart
            caption={t.insights.trend}
            min={1}
            max={5}
            yLabels={[1, 3, 5].map((v) => ({ v, label: t.mood.levels[v - 1]! }))}
            points={series.map((p) => ({
              x: fmtMedium(p.date),
              y: p.avg,
              text: `${fmtMedium(p.date)}: ${p.avg != null ? p.avg.toFixed(1) : '—'}`,
            }))}
          />
        ) : (
          <p class="empty">{t.insights.notEnough}</p>
        )}
      </section>
      <section>
        <h3 class="section-title">{t.insights.compare}</h3>
        <p class="hint">{t.insights.compareHint}</p>
        <table class="compare">
          <thead>
            <tr>
              <th scope="col" />
              <th scope="col">{t.stats.moodAvg}</th>
              <th scope="col">{t.stats.words}</th>
              <th scope="col">{t.stats.daysWritten}</th>
            </tr>
          </thead>
          <tbody>
            {[
              { year: Number(today.value.slice(0, 4)), summary: now, label: t.insights.thisYear },
              ...past.map((p) => ({ ...p, label: String(p.year) })),
            ].map((p) => (
              <tr key={p.year}>
                <th scope="row">{p.label}</th>
                <td>{p.summary.moodAvg ? ml(p.summary.moodAvg) : '—'}</td>
                <td>{fmtNum(p.summary.words)}</td>
                <td>{fmtNum(p.summary.daysWithNotes)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section>
        <h3 class="section-title">{t.insights.correlations}</h3>
        <p class="hint">{t.insights.correlationsHint}</p>
        <h4 class="label">{t.insights.byWeather}</h4>
        {byW.length ? (
          <HBars
            caption={t.insights.byWeather}
            rows={byW.map((w) => ({
              label: t.weather.codes[w.code]!,
              value: w.avg,
              color: `var(--mood-${Math.round(w.avg)})`,
              text: t.insights.avg(w.avg.toFixed(1), w.n),
            }))}
          />
        ) : (
          <p class="empty">{t.insights.notEnough}</p>
        )}
        <h4 class="label">{t.insights.byCategory}</h4>
        {byC.length ? (
          <HBars
            caption={t.insights.byCategory}
            rows={byC.map((c) => ({
              label: categoryById(c.categoryId)?.name ?? t.event.noCategory,
              value: c.avg,
              color: categoryById(c.categoryId)?.color,
              text: t.insights.avg(c.avg.toFixed(1), c.n),
            }))}
          />
        ) : (
          <p class="empty">{t.insights.notEnough}</p>
        )}
        {r != null && <p class="hint">{t.insights.temperature(r.toFixed(2))}</p>}
      </section>
    </div>
  );
}

export function MoodLegend() {
  const t = useT();
  return (
    <ul class="mood-legend">
      {[1, 2, 3, 4, 5].map((l) => (
        <li key={l}>
          <i style={moodSwatch(l)} aria-hidden="true" />
          {t.mood.levels[l - 1]}
        </li>
      ))}
    </ul>
  );
}

/* ================= Riepilogo settimana/mese (D3) ================= */

function SummaryTool() {
  const t = useT();
  const [kind, setKind] = useState<'week' | 'month'>('week');
  const [ref, setRef] = useState(today.value);
  const d = derived.value;
  const from = kind === 'week' ? startOfWeek(ref) : ref.slice(0, 8) + '01';
  const to =
    kind === 'week'
      ? addDays(from, 6)
      : (() => {
          const dt = new Date(Number(ref.slice(0, 4)), Number(ref.slice(5, 7)), 0);
          return `${ref.slice(0, 8)}${String(dt.getDate()).padStart(2, '0')}`;
        })();
  const s = summarize(from, to, d.days, d.notesByDay, d.photosByDay, eventIndex);
  const top = topNotes(d.notesByDay, from, to, 3);
  const photos: { date: string; blobKey: string; thumbKey: string; caption: string }[] = [];
  for (let k = from; k <= to && photos.length < 6; k = addDays(k, 1))
    for (const p of d.photosByDay.get(k) ?? []) if (photos.length < 6) photos.push(p);
  const shift = (n: number) => {
    if (kind === 'week') setRef(addDays(ref, 7 * n));
    else {
      const dt = new Date(Number(ref.slice(0, 4)), Number(ref.slice(5, 7)) - 1 + n, 1);
      setRef(`${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-01`);
    }
  };
  return (
    <div class="stack">
      <Segmented
        label={t.tools.summary}
        value={kind}
        onChange={setKind}
        options={[
          { value: 'week', label: t.summary.week },
          { value: 'month', label: t.summary.month },
        ]}
      />
      <div class="row">
        <button type="button" class="btn btn-icon" aria-label={t.summary.prev} onClick={() => shift(-1)}>
          <Icon name="left" />
        </button>
        <h3 class="grow center">
          {kind === 'week'
            ? `${fmtDate(from, { day: 'numeric', month: 'short' })} – ${fmtDate(to, { day: 'numeric', month: 'short', year: 'numeric' })}`
            : fmtDate(from, { month: 'long', year: 'numeric' })}
        </h3>
        <button
          type="button"
          class="btn btn-icon"
          aria-label={t.summary.next}
          onClick={() => shift(1)}
          disabled={to >= today.value}
        >
          <Icon name="right" />
        </button>
      </div>
      <div class="stat-tiles">
        <Tile v={fmtNum(s.daysWithNotes)} k={t.stats.daysWritten} />
        <Tile v={fmtNum(s.words)} k={t.stats.words} />
        <Tile v={s.moodAvg ? t.mood.levels[Math.round(s.moodAvg) - 1]! : '—'} k={t.stats.moodAvg} />
        <Tile v={fmtNum(s.events)} k={t.stats.events} />
      </div>
      <section>
        <h3 class="section-title">{t.summary.topNotes}</h3>
        {top.length ? (
          top.map((n) => (
            <button
              key={n.id}
              type="button"
              class="summary-note"
              onClick={() => openLayer({ type: 'editor', date: n.date })}
            >
              <span class="hint">{fmtLong(n.date)}</span>
              <span>{excerpt(n.text, 220)}</span>
            </button>
          ))
        ) : (
          <p class="empty">{t.summary.empty}</p>
        )}
      </section>
      {photos.length > 0 && (
        <section>
          <h3 class="section-title">{t.summary.photos}</h3>
          <div class="photo-grid">
            {photos.map((p, i) => (
              <span key={i} class="photo-tile">
                <BlobImage blobKey={p.thumbKey} alt={p.caption || fmtLong(p.date)} />
              </span>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

/* ================= Conti alla rovescia (E6) ================= */

function Countdowns() {
  const t = useT();
  const [name, setName] = useState('');
  const [date, setDate] = useState('');
  const [a, setA] = useState(todayISO());
  const [b, setB] = useState(todayISO());
  const list = [...countdowns.value].sort((x, y) => x.date.localeCompare(y.date));
  const add = async (e: Event) => {
    e.preventDefault();
    if (!name.trim() || !date) return toast(t.countdowns.needData, 'error');
    const now = Date.now();
    await saveSimple('countdowns', {
      id: newId('c'),
      name: name.trim(),
      date,
      pinned: false,
      createdAt: now,
      updatedAt: now,
    });
    setName('');
    setDate('');
  };
  return (
    <div class="stack">
      <form class="card stack" onSubmit={(e) => void add(e)}>
        <label class="field">
          <span>{t.countdowns.name}</span>
          <input
            {...PROSE}
            class="input"
            value={name}
            placeholder={t.countdowns.namePlaceholder}
            onInput={(e) => setName((e.target as HTMLInputElement).value)}
          />
        </label>
        <label class="field">
          <span>{t.countdowns.date}</span>
          <input
            class="input"
            type="date"
            value={date}
            onInput={(e) => setDate((e.target as HTMLInputElement).value)}
          />
        </label>
        <button type="submit" class="btn btn-primary">
          <Icon name="plus" size={18} />
          {t.countdowns.add}
        </button>
      </form>
      {list.length ? (
        <ul class="list">
          {list.map((c) => {
            const n = daysBetween(today.value, c.date);
            return (
              <li key={c.id} class="cd-row">
                <span class="cd-n">{fmtNum(Math.abs(n))}</span>
                <span class="grow stack" style={{ gap: '2px' }}>
                  <b>{c.name}</b>
                  <span class="hint">
                    {fmtLong(c.date)}, {n >= 0 ? t.countdowns.missing : t.countdowns.passed}
                  </span>
                </span>
                <button
                  type="button"
                  class="btn btn-ghost btn-icon"
                  aria-pressed={c.pinned}
                  aria-label={c.pinned ? t.countdowns.unpin : t.countdowns.pin}
                  onClick={() => void saveSimple('countdowns', { ...c, pinned: !c.pinned })}
                >
                  <Icon name={c.pinned ? 'pinOn' : 'pinOff'} />
                </button>
                <button
                  type="button"
                  class="btn btn-ghost btn-icon"
                  aria-label={`${t.common.delete} ${c.name}`}
                  onClick={async () => {
                    const undo = await deleteSimple('countdowns', c.id);
                    undoable(t.countdowns.deleted, undo);
                  }}
                >
                  <Icon name="trash" />
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p class="empty">{t.countdowns.empty}</p>
      )}
      <section class="card stack">
        <h3 class="section-title">{t.countdowns.between}</h3>
        <div class="row two-dates">
          <input
            class="input"
            type="date"
            aria-label={t.search.from}
            value={a}
            onInput={(e) => setA((e.target as HTMLInputElement).value)}
          />
          <input
            class="input"
            type="date"
            aria-label={t.search.to}
            value={b}
            onInput={(e) => setB((e.target as HTMLInputElement).value)}
          />
        </div>
        <p class="big-num" aria-live="polite">
          {a && b ? t.countdowns.result(Math.abs(daysBetween(a, b))) : '—'}
        </p>
      </section>
    </div>
  );
}

/* ================= Hashtag (C2) ================= */

function Hashtags() {
  const t = useT();
  void searchRev.value;
  const tags = searchIndex.hashtagCounts();
  if (!tags.length) return <p class="empty">{t.hashtags.empty}</p>;
  const max = tags[0]!.count;
  return (
    <ul class="tag-cloud">
      {tags.map(({ tag, count: n }) => (
        <li key={tag}>
          <button
            type="button"
            class="chip"
            style={{ fontSize: `${0.85 + (n / max) * 0.5}rem` }}
            aria-label={`${tag}, ${t.common.times(n)}. ${t.hashtags.search}`}
            onClick={() => {
              pendingSearch.value = tag;
              goTab('calendar');
              history.back();
            }}
          >
            {tag} <span class="hint">{n}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/* ================= Categorie (E1) ================= */

function Categories() {
  const t = useT();
  const list = categories.value;
  const add = async () => {
    const now = Date.now();
    const used = new Set(list.map((c) => c.color));
    const color =
      CATEGORY_COLORS.find((c) => !used.has(c)) ?? CATEGORY_COLORS[list.length % CATEGORY_COLORS.length]!;
    await saveSimple('categories', {
      id: newId('k'),
      name: t.categories.newName,
      color,
      order: list.length,
      createdAt: now,
      updatedAt: now,
    });
  };
  return (
    <div class="stack">
      {list.map((c) => (
        <div key={c.id} class="card stack cat-edit" style={{ '--cc': c.color }}>
          <div class="row">
            <span class="dot big" style={{ background: c.color }} aria-hidden="true" />
            <label class="field grow">
              <span class="visually-hidden">{t.categories.name}</span>
              <input
                {...PROSE}
                class="input"
                value={c.name}
                onChange={(e) =>
                  void saveSimple('categories', {
                    ...c,
                    name: (e.target as HTMLInputElement).value.trim() || c.name,
                  })
                }
              />
            </label>
            <button
              type="button"
              class="btn btn-ghost btn-icon"
              aria-label={`${t.common.delete} ${c.name}`}
              onClick={async () => {
                if (
                  !(await confirmDialog({
                    title: t.categories.deleteTitle,
                    body: t.categories.deleteBody,
                    confirm: t.common.delete,
                    danger: true,
                  }))
                )
                  return;
                const undo = await deleteSimple('categories', c.id);
                undoable(t.categories.deleted, undo);
              }}
            >
              <Icon name="trash" />
            </button>
          </div>
          <div class="swatches" role="radiogroup" aria-label={`${t.categories.color}: ${c.name}`}>
            {CATEGORY_COLORS.map((col, i) => (
              <button
                key={col}
                type="button"
                role="radio"
                aria-checked={c.color === col}
                aria-label={t.categories.colorN(i + 1)}
                class="swatch"
                style={{ background: col }}
                onClick={() => void saveSimple('categories', { ...c, color: col })}
              />
            ))}
          </div>
        </div>
      ))}
      <button type="button" class="btn btn-primary" onClick={() => void add()}>
        <Icon name="plus" size={18} />
        {t.categories.add}
      </button>
    </div>
  );
}
