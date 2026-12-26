import type { ExtCalendar } from './extcal';
import { isValidISODate, isValidLocalDateTime } from './dates';
import {
  WEATHER_CODES,
  type CalEvent,
  type Category,
  type Countdown,
  type Counter,
  type Day,
  type Note,
  type Photo,
  type Place,
  type Snapshot,
} from './types';
import { isValidSong } from './song';
import { sanitizeStyle } from './colors';

/** Validazione dei dati in ingresso (importazione, migrazione). Restituisce gli errori invece di lanciare. */

export interface ValidationIssue {
  entity: string;
  id: string;
  problem: string;
}

const isStr = (v: unknown): v is string => typeof v === 'string';
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function validateDay(d: Day): string | null {
  if (!isValidISODate(d.date)) return 'data non valida';
  if (d.mood !== undefined && ![1, 2, 3, 4, 5].includes(d.mood)) return 'umore non valido';
  if (d.weather && !WEATHER_CODES.includes(d.weather.code)) return 'meteo non valido';
  if (d.song !== undefined && !isValidSong(d.song)) return 'canzone non valida';
  if (d.counters !== undefined) {
    if (!d.counters || typeof d.counters !== 'object') return 'contatori non validi';
    for (const v of Object.values(d.counters)) if (!isNum(v)) return 'valore contatore non valido';
  }
  return null;
}
export function validateNote(n: Note): string | null {
  if (!isStr(n.id) || !n.id) return 'id mancante';
  if (!isValidISODate(n.date)) return 'data non valida';
  if (!['free', 'dream', 'reflection', 'learned', 'answer'].includes(n.kind)) return 'tipo non valido';
  if (!isStr(n.text)) return 'testo non valido';
  return null;
}
export function validateEvent(e: CalEvent): string | null {
  if (!isStr(e.id) || !e.id) return 'id mancante';
  if (!isValidLocalDateTime(e.start) || !isValidLocalDateTime(e.end)) return 'orario non valido';
  if (e.end <= e.start) return 'la fine precede l’inizio';
  if (e.rule && !['daily', 'weekly', 'monthly', 'yearly'].includes(e.rule.freq))
    return 'ricorrenza non valida';
  if (e.rule?.until && !isValidISODate(e.rule.until)) return 'data di fine non valida';
  if (!Array.isArray(e.reminders)) return 'promemoria non validi';
  if (e.style !== undefined && !sanitizeStyle(e.style)) return 'colore non valido';
  return null;
}
export function validatePhoto(p: Photo): string | null {
  if (!isStr(p.id) || !isValidISODate(p.date)) return 'foto non valida';
  if (!isStr(p.blobKey) || !isStr(p.thumbKey)) return 'riferimento al file mancante';
  return null;
}
export function validateCategory(c: Category): string | null {
  return isStr(c.id) && isStr(c.name) && /^#[0-9a-f]{6}$/i.test(c.color) ? null : 'categoria non valida';
}
export function validatePlace(p: Place): string | null {
  return isStr(p.id) && isNum(p.lat) && isNum(p.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180
    ? null
    : 'luogo non valido';
}
export function validateCountdown(c: Countdown): string | null {
  return isStr(c.id) && isValidISODate(c.date) ? null : 'conto non valido';
}

export function validateCounter(c: Counter): string | null {
  return isStr(c.id) && c.id && isStr(c.name) && isNum(c.step) && c.step > 0 && typeof c.active === 'boolean'
    ? null
    : 'contatore non valido';
}

export function validateCalendar(c: ExtCalendar): string | null {
  if (!isStr(c.id) || !c.id || !isStr(c.name) || !Array.isArray(c.events) || !Array.isArray(c.hidden))
    return 'calendario non valido';
  const src = c.source as { kind?: string; url?: unknown } | undefined;
  if (!src || (src.kind !== 'file' && src.kind !== 'url')) return 'origine del calendario non valida';
  if (src.kind === 'url' && (typeof src.url !== 'string' || !/^https?:\/\//.test(src.url)))
    return 'indirizzo non valido';
  for (const e of c.events) {
    const ok = e.allDay ? isValidISODate(e.start) && isValidISODate(e.end) : isNum(e.start) && isNum(e.end);
    if (!ok || !isStr(e.key)) return 'evento del calendario non valido';
  }
  return null;
}

export function validateSnapshot(s: Snapshot): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const check = <T extends { id?: string; date?: string }>(
    entity: string,
    list: T[],
    fn: (x: T) => string | null,
  ) => {
    if (!Array.isArray(list)) {
      issues.push({ entity, id: '', problem: 'elenco mancante' });
      return;
    }
    for (const x of list) {
      const p = fn(x);
      if (p) issues.push({ entity, id: String(x.id ?? x.date ?? '?'), problem: p });
    }
  };
  if (s.format !== 'diario-snapshot')
    issues.push({ entity: 'snapshot', id: '', problem: 'formato sconosciuto' });
  check('day', s.days, validateDay);
  check('note', s.notes, validateNote);
  check('event', s.events, validateEvent);
  check('photo', s.photos, validatePhoto);
  check('category', s.categories, validateCategory);
  check('place', s.places, validatePlace);
  check('countdown', s.countdowns, validateCountdown);
  check('counter', s.counters ?? [], validateCounter);
  check('calendar', s.calendars ?? [], validateCalendar);
  return issues;
}

export interface Counts {
  days: number;
  notes: number;
  events: number;
  recurring: number;
  photos: number;
  categories: number;
  places: number;
  countdowns: number;
  counters: number;
  calendars: number;
  words: number;
}

export function countSnapshot(s: Snapshot): Counts {
  return {
    days: new Set([
      ...s.days.map((d) => d.date),
      ...s.notes.map((n) => n.date),
      ...s.photos.map((p) => p.date),
    ]).size,
    notes: s.notes.length,
    events: s.events.length,
    recurring: s.events.filter((e) => e.rule).length,
    photos: s.photos.length,
    categories: s.categories.length,
    places: s.places.length,
    countdowns: s.countdowns.length,
    counters: (s.counters ?? []).length,
    calendars: (s.calendars ?? []).length,
    words: s.notes.reduce((a, n) => a + (n.text.match(/[\p{L}\p{N}][\p{L}\p{N}'’_-]*/gu)?.length ?? 0), 0),
  };
}
