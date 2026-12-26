/**
 * Espansione delle regole di ricorrenza RFC 5545 (RRULE) per i calendari esterni
 * (seconda mandata, punto 3; DECISIONS D36). Lavora su date «da muro» del fuso dell'evento:
 * il passaggio a istanti (e quindi l'ora legale) lo fa chi chiama, occorrenza per occorrenza.
 *
 * Supportati: FREQ (DAILY, WEEKLY, MONTHLY, YEARLY), INTERVAL, COUNT, UNTIL, BYDAY (anche con
 * ordinale: 2MO, -1FR), BYMONTHDAY (anche negativi), BYMONTH, BYSETPOS, WKST.
 * Ignorati (rari nei calendari personali): BYYEARDAY, BYWEEKNO, BYHOUR, BYMINUTE, BYSECOND, FREQ sotto il giorno.
 */

export type Freq = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';

export interface RRule {
  freq: Freq;
  interval: number;
  count?: number;
  /** Valore grezzo di UNTIL: data (20261231) o data e ora (20261231T225959Z). */
  until?: string;
  byDay?: { wd: number; n?: number }[]; // wd: 0 = lunedì … 6 = domenica
  byMonthDay?: number[];
  byMonth?: number[];
  bySetPos?: number[];
  wkst: number;
}

const WD: Record<string, number> = { MO: 0, TU: 1, WE: 2, TH: 3, FR: 4, SA: 5, SU: 6 };

export function parseRRule(value: string): RRule | null {
  const p: Record<string, string> = {};
  for (const kv of value.split(';')) {
    const i = kv.indexOf('=');
    if (i > 0) p[kv.slice(0, i).toUpperCase()] = kv.slice(i + 1);
  }
  const freq = p.FREQ as Freq;
  if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(freq)) return null;
  const ints = (s?: string) =>
    s
      ?.split(',')
      .map(Number)
      .filter((n) => Number.isInteger(n) && n !== 0);
  const r: RRule = {
    freq,
    interval: Math.max(1, Math.min(999, Number(p.INTERVAL) || 1)),
    wkst: WD[p.WKST ?? 'MO'] ?? 0,
  };
  if (p.COUNT) r.count = Math.max(1, Math.min(100_000, Number(p.COUNT) || 1));
  if (p.UNTIL) r.until = p.UNTIL;
  if (p.BYDAY)
    r.byDay = p.BYDAY.split(',')
      .map((x) => /^([+-]?\d{1,2})?(MO|TU|WE|TH|FR|SA|SU)$/.exec(x.trim()))
      .filter((m): m is RegExpExecArray => !!m)
      .map((m) => ({ wd: WD[m[2]!]!, ...(m[1] ? { n: Number(m[1]) } : {}) }));
  const md = ints(p.BYMONTHDAY);
  if (md?.length) r.byMonthDay = md;
  const bm = ints(p.BYMONTH)?.filter((m) => m >= 1 && m <= 12);
  if (bm?.length) r.byMonth = bm;
  const sp = ints(p.BYSETPOS);
  if (sp?.length) r.bySetPos = sp;
  return r;
}

/* ---- aritmetica sui giorni (numero di giorni dal 1970-01-01, senza fusi) ---- */

export interface YMD {
  y: number;
  m: number; // 1–12
  d: number;
}
const DAY = 86_400_000;
export const dayNum = (x: YMD) => Math.floor(Date.UTC(x.y, x.m - 1, x.d) / DAY);
export const fromDayNum = (n: number): YMD => {
  const dt = new Date(n * DAY);
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
};
/** 0 = lunedì … 6 = domenica */
export const weekday = (n: number) => (((n + 3) % 7) + 7) % 7; // 1970-01-01 era giovedì
const monthLen = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** Giorni di un mese che rispettano BYDAY / BYMONTHDAY (intersezione se ci sono entrambi). */
function daysInMonthFor(r: RRule, y: number, m: number, fallbackDay: number): number[] {
  const len = monthLen(y, m);
  const first = dayNum({ y, m, d: 1 });
  let set: number[] | null = null;
  if (r.byMonthDay) {
    set = r.byMonthDay
      .map((d) => (d > 0 ? d : len + d + 1))
      .filter((d) => d >= 1 && d <= len)
      .map((d) => first + d - 1);
  }
  if (r.byDay) {
    const days: number[] = [];
    for (const { wd, n } of r.byDay) {
      const all: number[] = [];
      for (let i = 0; i < len; i++) if (weekday(first + i) === wd) all.push(first + i);
      if (n === undefined) days.push(...all);
      else {
        const pick = n > 0 ? all[n - 1] : all[all.length + n];
        if (pick !== undefined) days.push(pick);
      }
    }
    set = set ? set.filter((x) => days.includes(x)) : days;
  }
  if (!set) set = fallbackDay <= len ? [first + fallbackDay - 1] : [];
  return [...new Set(set)].sort((a, b) => a - b);
}

function applySetPos(r: RRule, days: number[]): number[] {
  if (!r.bySetPos) return days;
  const out = r.bySetPos
    .map((p) => (p > 0 ? days[p - 1] : days[days.length + p]))
    .filter((x): x is number => x !== undefined);
  return [...new Set(out)].sort((a, b) => a - b);
}

/**
 * Giorni (numeri) delle occorrenze, in ordine, a partire da DTSTART (sempre incluso, come vuole la RFC).
 * `stop(day)` dice quando smettere (oltre la finestra o oltre UNTIL); `max` limita comunque il lavoro.
 */
export function* expandDays(
  r: RRule,
  start: YMD,
  stop: (day: number) => boolean,
  max = 5000,
): Generator<number> {
  const s = dayNum(start);
  let emitted = 0;
  const emit = function* (days: number[]) {
    for (const d of days) {
      if (d <= s) continue;
      if (stop(d)) return true;
      yield d;
      emitted++;
      if ((r.count !== undefined && emitted >= r.count) || emitted >= max) return true;
    }
    return false;
  };
  // DTSTART è sempre la prima occorrenza, anche se non rispetta la regola
  if (stop(s)) return;
  yield s;
  emitted = 1;
  if ((r.count !== undefined && emitted >= r.count) || emitted >= max) return;
  const okMonth = (d: number) => !r.byMonth || r.byMonth.includes(fromDayNum(d).m);
  const others = (days: number[]) => days.filter((d) => d !== s);

  for (let period = 0; period < 200_000; period++) {
    let days: number[] = [];
    if (r.freq === 'DAILY') {
      const d = s + period * r.interval;
      const ymd = fromDayNum(d);
      const okDay = !r.byDay || r.byDay.some((b) => b.wd === weekday(d));
      const okMd =
        !r.byMonthDay || r.byMonthDay.some((x) => (x > 0 ? x : monthLen(ymd.y, ymd.m) + x + 1) === ymd.d);
      if (okDay && okMd && okMonth(d)) days = [d];
      if (stop(d) && d > s) return;
    } else if (r.freq === 'WEEKLY') {
      const weekStart = s - ((weekday(s) - r.wkst + 7) % 7) + period * 7 * r.interval;
      const wds = r.byDay?.map((b) => b.wd) ?? [weekday(s)];
      days = wds
        .map((wd) => weekStart + ((wd - r.wkst + 7) % 7))
        .filter(okMonth)
        .sort((a, b) => a - b);
      days = applySetPos(r, days);
      if (stop(weekStart) && weekStart > s) return;
    } else if (r.freq === 'MONTHLY') {
      const total = start.m - 1 + period * r.interval;
      const y = start.y + Math.floor(total / 12);
      const m = (total % 12) + 1;
      if (stop(dayNum({ y, m, d: 1 })) && dayNum({ y, m, d: 1 }) > s) return;
      if (!r.byMonth || r.byMonth.includes(m)) days = applySetPos(r, daysInMonthFor(r, y, m, start.d));
    } else {
      const y = start.y + period * r.interval;
      if (stop(dayNum({ y, m: 1, d: 1 })) && dayNum({ y, m: 1, d: 1 }) > s) return;
      const months = r.byMonth ?? [start.m];
      for (const m of months) days.push(...daysInMonthFor(r, y, m, start.d));
      days = applySetPos(
        r,
        [...new Set(days)].sort((a, b) => a - b),
      );
    }
    const done = yield* emit(others(days));
    if (done) return;
  }
}
