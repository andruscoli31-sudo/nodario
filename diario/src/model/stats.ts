import { addDays, daysBetween, minutesBetween, dateOf } from './dates';
import type { EventIndex } from './recurrence';
import { wordCount } from './text';
import type { Category, Day, ISODate, MoodLevel, Note, Photo, WeatherCode } from './types';

/* ---------- Conteggi (C3) ---------- */

export function wordsByDay(notes: Iterable<Note>): Map<ISODate, number> {
  const m = new Map<ISODate, number>();
  for (const n of notes) m.set(n.date, (m.get(n.date) ?? 0) + wordCount(n.text));
  return m;
}

export function wordsByMonth(byDay: Map<ISODate, number>): Map<string, number> {
  const m = new Map<string, number>();
  for (const [d, n] of byDay) m.set(d.slice(0, 7), (m.get(d.slice(0, 7)) ?? 0) + n);
  return m;
}

/* ---------- Statistiche per categoria (D6) ---------- */

export interface CategoryStat {
  categoryId: string | null;
  name: string;
  color: string;
  count: number;
  minutes: number;
}

export function categoryStats(
  index: EventIndex,
  categories: Category[],
  from: ISODate,
  to: ISODate,
  uncategorized: string,
): CategoryStat[] {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const acc = new Map<string | null, CategoryStat>();
  for (const o of index.between(from, to)) {
    if (dateOf(o.start) < from) continue; // conta ogni occorrenza una volta, nel giorno di inizio
    const key = o.categoryId && byId.has(o.categoryId) ? o.categoryId : null;
    let s = acc.get(key);
    if (!s) {
      const c = key ? byId.get(key)! : null;
      s = {
        categoryId: key,
        name: c?.name ?? uncategorized,
        color: c?.color ?? '#8a8478',
        count: 0,
        minutes: 0,
      };
      acc.set(key, s);
    }
    s.count++;
    s.minutes += Math.max(0, minutesBetween(o.start, o.end));
  }
  return [...acc.values()].sort((a, b) => b.minutes - a.minutes || b.count - a.count);
}

export interface Summary {
  days: number;
  daysWithNotes: number;
  words: number;
  moodAvg: number | null;
  moodCount: number;
  photos: number;
  events: number;
}

export function summarize(
  from: ISODate,
  to: ISODate,
  days: Map<ISODate, Day>,
  notesByDay: Map<ISODate, Note[]>,
  photosByDay: Map<ISODate, Photo[]>,
  index: EventIndex,
): Summary {
  let daysWithNotes = 0,
    words = 0,
    moodSum = 0,
    moodCount = 0,
    photos = 0;
  for (let k = from; k <= to; k = addDays(k, 1)) {
    const ns = notesByDay.get(k);
    if (ns?.some((n) => n.text.trim())) daysWithNotes++;
    for (const n of ns ?? []) words += wordCount(n.text);
    const m = days.get(k)?.mood;
    if (m) {
      moodSum += m;
      moodCount++;
    }
    photos += photosByDay.get(k)?.length ?? 0;
  }
  const events = index.between(from, to).filter((o) => dateOf(o.start) >= from).length;
  return {
    days: daysBetween(from, to) + 1,
    daysWithNotes,
    words,
    moodAvg: moodCount ? moodSum / moodCount : null,
    moodCount,
    photos,
    events,
  };
}

/* ---------- Approfondimenti (D1, D2, D4, D5) ---------- */

/** D1: mappa dell'anno, un valore per giorno (null se senza umore). */
export function yearMap(year: number, days: Map<ISODate, Day>): { date: ISODate; mood: MoodLevel | null }[] {
  const out: { date: ISODate; mood: MoodLevel | null }[] = [];
  for (let k = `${year}-01-01`; k <= `${year}-12-31`; k = addDays(k, 1))
    out.push({ date: k, mood: days.get(k)?.mood ?? null });
  return out;
}

/** D2: media mobile a 7 giorni (finestra all'indietro, ignora i giorni senza umore). */
export function movingAverage(
  series: { date: ISODate; mood: number | null }[],
  window = 7,
): { date: ISODate; avg: number | null }[] {
  const out: { date: ISODate; avg: number | null }[] = [];
  let sum = 0,
    n = 0;
  for (let i = 0; i < series.length; i++) {
    const v = series[i]!.mood;
    if (v != null) {
      sum += v;
      n++;
    }
    if (i >= window) {
      const old = series[i - window]!.mood;
      if (old != null) {
        sum -= old;
        n--;
      }
    }
    out.push({ date: series[i]!.date, avg: n ? sum / n : null });
  }
  return out;
}

/** D4: stesso periodo negli anni passati. */
export function samePeriodPastYears(
  from: ISODate,
  to: ISODate,
  years: number,
  fn: (from: ISODate, to: ISODate) => Summary,
): { year: number; summary: Summary }[] {
  const out: { year: number; summary: Summary }[] = [];
  const y = Number(from.slice(0, 4));
  for (let i = 1; i <= years; i++) {
    const f = shiftYear(from, -i);
    const t = shiftYear(to, -i);
    out.push({ year: y - i, summary: fn(f, t) });
  }
  return out;
}

export function shiftYear(k: ISODate, n: number): ISODate {
  const y = Number(k.slice(0, 4)) + n;
  const md = k.slice(5);
  if (md === '02-29' && !(y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0))) return `${y}-02-28`;
  return `${y}-${md}`;
}

/** D5: umore medio per meteo e per categoria, con numero di giorni (solo gruppi con almeno `min` giorni). */
export function moodByWeather(days: Iterable<Day>, min = 3): { code: WeatherCode; avg: number; n: number }[] {
  const acc = new Map<WeatherCode, { s: number; n: number }>();
  for (const d of days) {
    if (!d.mood || !d.weather) continue;
    const a = acc.get(d.weather.code) ?? { s: 0, n: 0 };
    a.s += d.mood;
    a.n++;
    acc.set(d.weather.code, a);
  }
  return [...acc.entries()]
    .filter(([, a]) => a.n >= min)
    .map(([code, a]) => ({ code, avg: a.s / a.n, n: a.n }))
    .sort((a, b) => b.avg - a.avg);
}

export function moodByCategory(
  days: Map<ISODate, Day>,
  index: EventIndex,
  from: ISODate,
  to: ISODate,
  min = 3,
): { categoryId: string | null; avg: number; n: number; baseline: number }[] {
  const acc = new Map<string | null, { s: number; n: number }>();
  let bs = 0,
    bn = 0;
  for (let k = from; k <= to; k = addDays(k, 1)) {
    const mood = days.get(k)?.mood;
    if (!mood) continue;
    bs += mood;
    bn++;
    const cats = new Set(index.on(k).map((o) => o.categoryId));
    for (const c of cats) {
      const a = acc.get(c) ?? { s: 0, n: 0 };
      a.s += mood;
      a.n++;
      acc.set(c, a);
    }
  }
  const baseline = bn ? bs / bn : 0;
  return [...acc.entries()]
    .filter(([, a]) => a.n >= min)
    .map(([categoryId, a]) => ({ categoryId, avg: a.s / a.n, n: a.n, baseline }))
    .sort((a, b) => b.avg - a.avg);
}

/** Coefficiente di correlazione di Pearson (per temperatura e umore). */
export function pearson(xs: number[], ys: number[]): number | null {
  const n = xs.length;
  if (n < 5 || n !== ys.length) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0,
    dx = 0,
    dy = 0;
  for (let i = 0; i < n; i++) {
    num += (xs[i]! - mx) * (ys[i]! - my);
    dx += (xs[i]! - mx) ** 2;
    dy += (ys[i]! - my) ** 2;
  }
  return dx && dy ? num / Math.sqrt(dx * dy) : null;
}

/** D3: note «principali» del periodo: le più lunghe, una per giorno. */
export function topNotes(notesByDay: Map<ISODate, Note[]>, from: ISODate, to: ISODate, n = 3): Note[] {
  const best: Note[] = [];
  for (let k = from; k <= to; k = addDays(k, 1)) {
    const ns = notesByDay.get(k);
    if (!ns?.length) continue;
    const top = ns.reduce((a, b) => (wordCount(b.text) > wordCount(a.text) ? b : a));
    if (top.text.trim()) best.push(top);
  }
  return best.sort((a, b) => wordCount(b.text) - wordCount(a.text)).slice(0, n);
}
