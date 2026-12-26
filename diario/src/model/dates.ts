import type { ISODate, LocalDateTime } from './types';

export const pad = (n: number) => String(n).padStart(2, '0');

export const toISODate = (d: Date): ISODate =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function parseISODate(k: ISODate): Date {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y!, m! - 1, d!);
}

export const todayISO = (now: Date = new Date()) => toISODate(now);

export function addDays(k: ISODate, n: number): ISODate {
  // Calcolo in UTC per evitare i salti dell'ora legale.
  const [y, m, d] = k.split('-').map(Number);
  const t = new Date(Date.UTC(y!, m! - 1, d! + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

/** Giorni da a a b (b - a). */
export function daysBetween(a: ISODate, b: ISODate): number {
  const [y1, m1, d1] = a.split('-').map(Number);
  const [y2, m2, d2] = b.split('-').map(Number);
  return Math.round((Date.UTC(y2!, m2! - 1, d2!) - Date.UTC(y1!, m1! - 1, d1!)) / 86_400_000);
}

/** 0 = lunedì … 6 = domenica */
export function weekdayMon0(k: ISODate): number {
  return (parseISODate(k).getDay() + 6) % 7;
}

export function startOfWeek(k: ISODate): ISODate {
  return addDays(k, -weekdayMon0(k));
}

export function daysInMonth(year: number, month0: number): number {
  return new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
}

export function isValidISODate(k: unknown): k is ISODate {
  if (typeof k !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(k)) return false;
  const [y, m, d] = k.split('-').map(Number);
  return m! >= 1 && m! <= 12 && d! >= 1 && d! <= daysInMonth(y!, m! - 1);
}

export function isValidLocalDateTime(v: unknown): v is LocalDateTime {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) return false;
  const [h, mi] = v.slice(11).split(':').map(Number);
  return isValidISODate(v.slice(0, 10)) && h! <= 23 && mi! <= 59;
}

export const dateOf = (dt: LocalDateTime): ISODate => dt.slice(0, 10);
export const timeOf = (dt: LocalDateTime): string => dt.slice(11, 16);
export const minutesOf = (dt: LocalDateTime): number =>
  Number(dt.slice(11, 13)) * 60 + Number(dt.slice(14, 16));
export const hhmm = (min: number) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;

export function makeDT(date: ISODate, minutes: number): LocalDateTime {
  const extra = Math.floor(minutes / 1440);
  const m = ((minutes % 1440) + 1440) % 1440;
  return `${addDays(date, extra)}T${hhmm(m)}`;
}

/** Minuti tra due orari locali, contando i giorni di calendario (non i salti di ora legale). */
export function minutesBetween(a: LocalDateTime, b: LocalDateTime): number {
  return daysBetween(dateOf(a), dateOf(b)) * 1440 + minutesOf(b) - minutesOf(a);
}

export function addMinutes(dt: LocalDateTime, n: number): LocalDateTime {
  return makeDT(dateOf(dt), minutesOf(dt) + n);
}

/** Istante reale (ms) di un orario locale nel fuso del dispositivo. */
export function toInstant(dt: LocalDateTime): number {
  const [y, mo, d] = dt.slice(0, 10).split('-').map(Number);
  return new Date(y!, mo! - 1, d!, Number(dt.slice(11, 13)), Number(dt.slice(14, 16))).getTime();
}

export function fromInstant(ms: number): LocalDateTime {
  const d = new Date(ms);
  return `${toISODate(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function monthKey(k: ISODate) {
  return k.slice(0, 7);
}
