import { addDays, daysInMonth, startOfWeek } from './dates';
import type { Counter, Day, ISODate } from './types';

/**
 * Contatori del diario (seconda mandata, punto 4). Logica pura: nessun accesso allo stato.
 * Il valore di un giorno vive nel record del giorno (`Day.counters[id]`), così segue
 * salvataggio, cifratura, backup e fusione dei giorni senza percorsi nuovi (DECISIONS D34).
 */

export type ValueOf = (date: ISODate) => number;

export const DEFAULT_COUNTER_ICON = 'hash';

/** Arrotonda a 3 decimali: passi come 0,1 non accumulano errori di virgola mobile. */
export const roundValue = (v: number) => Math.round(v * 1000) / 1000;

export function counterValue(day: Day | null | undefined, id: string): number {
  return day?.counters?.[id] ?? 0;
}

/** Nuovi contatori del giorno con il valore impostato; lo zero toglie la voce. */
export function withCounterValue(
  counters: Day['counters'],
  id: string,
  value: number,
): Record<string, number> | undefined {
  const next = { ...(counters ?? {}) };
  const v = roundValue(value);
  if (v === 0) delete next[id];
  else next[id] = v;
  return Object.keys(next).length ? next : undefined;
}

/** Un passo in su o in giù. Il valore non scende sotto zero (si conta qualcosa che accade). */
export function stepValue(current: number, step: number, dir: 1 | -1): number {
  return Math.max(0, roundValue(current + dir * step));
}

/** Interpreta un valore scritto a mano («3», «2,5»); null se non è un numero ≥ 0. */
export function parseCounterInput(s: string): number | null {
  const t = s.trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) && n <= 1_000_000 ? roundValue(n) : null;
}

export interface Totals {
  day: number;
  week: number;
  month: number;
  year: number;
}

function sum(valueOf: ValueOf, from: ISODate, to: ISODate) {
  let s = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) s += valueOf(d);
  return roundValue(s);
}

/** Totali del giorno, della settimana (da lunedì), del mese e dell'anno fino a `date` compreso. */
export function totals(valueOf: ValueOf, date: ISODate): Totals {
  return {
    day: valueOf(date),
    week: sum(valueOf, startOfWeek(date), date),
    month: sum(valueOf, date.slice(0, 8) + '01', date),
    year: sum(valueOf, date.slice(0, 5) + '01-01', date),
  };
}

export type HistoryMode = 'week' | 'month';

export interface Bar {
  date: ISODate;
  value: number;
}

/** Barre giornaliere della settimana (lun–dom) o del mese che contengono `date`. */
export function history(valueOf: ValueOf, date: ISODate, mode: HistoryMode): Bar[] {
  const from = mode === 'week' ? startOfWeek(date) : date.slice(0, 8) + '01';
  const n = mode === 'week' ? 7 : daysInMonth(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1);
  return Array.from({ length: n }, (_, i) => {
    const d = addDays(from, i);
    return { date: d, value: valueOf(d) };
  });
}

/** Sposta il periodo mostrato nello storico di una settimana o di un mese. */
export function shiftPeriod(date: ISODate, mode: HistoryMode, dir: 1 | -1): ISODate {
  if (mode === 'week') return addDays(startOfWeek(date), 7 * dir);
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7)) - 1 + dir;
  const yy = y + Math.floor(m / 12);
  const mm = ((m % 12) + 12) % 12;
  return `${yy}-${String(mm + 1).padStart(2, '0')}-01`;
}

/** Contatori attivi nell'ordine scelto. */
export function activeCounters(list: Counter[]): Counter[] {
  return list.filter((c) => c.active).sort((a, b) => a.order - b.order);
}

/** Riordina spostando l'elemento `id` di una posizione; restituisce la lista con `order` ricalcolato. */
export function moveCounter(list: Counter[], id: string, dir: -1 | 1): Counter[] {
  const sorted = [...list].sort((a, b) => a.order - b.order);
  const i = sorted.findIndex((c) => c.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= sorted.length) return sorted;
  [sorted[i], sorted[j]] = [sorted[j]!, sorted[i]!];
  return sorted.map((c, k) => (c.order === k ? c : { ...c, order: k }));
}

/** Valore con unità, nel formato locale («2,5 km»). */
export function fmtCounter(v: number, unit: string, locale: string): string {
  const n = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }).format(v);
  return unit ? `${n} ${unit}` : n;
}

/** Icone proposte per un contatore (nomi di ui/icons). */
export const COUNTER_ICONS = [
  'hash',
  'toilet',
  'coffee',
  'droplet',
  'footprints',
  'dumbbell',
  'bike',
  'cigarette',
  'pill',
  'wine',
  'beer',
  'apple',
  'cookie',
  'moon',
  'bed',
  'heart',
  'smile',
  'book',
  'music',
  'baby',
  'dog',
] as const;
