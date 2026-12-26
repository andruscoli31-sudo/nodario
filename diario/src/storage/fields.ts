import type { StoreName } from './db';
import type { CalEvent, Day, Note, OccurrenceException } from '../model/types';
import { roundValue } from '../model/counters';

/**
 * Ogni voce si divide in campi, e ogni campo ha il proprio orologio: due telefoni che cambiano
 * cose diverse dello stesso impegno o della stessa giornata non si ostacolano.
 * `join(split(x))` restituisce x.
 */
export type Fields = Record<string, unknown>;
type Any = Record<string, unknown>;
/** Contributo di ogni dispositivo ai contatori del giorno: id contatore → dispositivo → valore. */
export type Parts = Record<string, Record<string, number>>;
export interface Bundle {
  date: string;
  day: Day | null;
  notes: Note[];
  parts?: Parts;
}

export const DEL = '_del';
/** Campi che non generano conflitti: date di servizio, eliminazione, contributi dei contatori. */
export const isSilent = (f: string, store?: StoreName) =>
  f === 'at' ||
  f === 'd.at' ||
  f === DEL ||
  f.startsWith('c.') ||
  // Un calendario esterno si aggiorna da solo su ogni telefono: contano solo le scelte della persona.
  (store === 'calendars' && !['name', 'color', 'visible', 'hidden'].includes(f));

export function split(store: StoreName, v: unknown): Fields {
  const out: Fields = {};
  if (store === 'days') {
    const b = v as Bundle;
    if (b.day) {
      const { date: _d, counters: _c, schema: _s, createdAt, updatedAt, ...rest } = b.day;
      out['d.at'] = [createdAt, updatedAt];
      for (const [k, x] of Object.entries(rest)) out['d.' + k] = x;
    }
    for (const [c, by] of Object.entries(b.parts ?? {}))
      for (const [dev, n] of Object.entries(by)) out[`c.${c}.${dev}`] = n;
    for (const { date: _d, ...n } of b.notes) out['n.' + n.id] = n;
    return clean(out);
  }
  const { id: _i, createdAt, updatedAt, ...rest } = v as Any;
  out.at = [createdAt, updatedAt];
  if (store === 'events') {
    const { start, end, allDay, exceptions, ...ev } = rest as unknown as CalEvent;
    out.when = allDay ? [start, end, true] : [start, end];
    for (const [d, x] of Object.entries(exceptions ?? {})) out['x.' + d] = x;
    Object.assign(out, ev);
  } else Object.assign(out, rest);
  return clean(out);
}

const clean = (o: Fields) => {
  for (const k of Object.keys(o)) if (o[k] === undefined || o[k] === null) delete o[k];
  return o;
};

export function join(store: StoreName, k: string, f: Fields): unknown {
  if (store === 'days') {
    const parts: Parts = {};
    const notes: Note[] = [];
    const day: Any = {};
    for (const [key, v] of Object.entries(f)) {
      if (v === null || v === undefined) continue;
      if (key.startsWith('d.')) day[key.slice(2)] = v;
      else if (key.startsWith('n.')) notes.push({ ...(v as Note), date: k });
      else if (key.startsWith('c.')) {
        const i = key.lastIndexOf('.');
        (parts[key.slice(2, i)] ??= {})[key.slice(i + 1)] = v as number;
      }
    }
    const counters = totals(parts);
    const { at, ...rest } = day;
    const [createdAt, updatedAt] = (at as [number, number] | undefined) ?? [Date.now(), Date.now()];
    const has = at !== undefined || Object.keys(rest).length > 0 || Object.keys(counters).length > 0;
    const b: Bundle = {
      date: k,
      day: has
        ? ({
            ...rest,
            date: k,
            schema: 5,
            createdAt,
            updatedAt,
            ...(Object.keys(counters).length ? { counters } : {}),
          } as Day)
        : null,
      notes: notes.sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1)),
    };
    if (Object.keys(parts).length) b.parts = parts;
    return b;
  }
  const { at, when, ...rest } = f;
  const [createdAt, updatedAt] = (at as [number, number] | undefined) ?? [Date.now(), Date.now()];
  const out: Any = { id: k, createdAt, updatedAt };
  if (store === 'events') {
    const [start, end, allDay] = (when as [string, string, boolean?]) ?? [];
    Object.assign(out, { start, end, note: '', title: '', reminders: [], categoryId: null });
    if (allDay) out.allDay = true;
    const ex: Record<string, OccurrenceException> = {};
    for (const [key, v] of Object.entries(rest)) {
      if (v === null || v === undefined) continue;
      if (key.startsWith('x.')) ex[key.slice(2)] = v as OccurrenceException;
      else out[key] = v;
    }
    if (Object.keys(ex).length) out.exceptions = ex;
  } else for (const [key, v] of Object.entries(rest)) if (v !== null && v !== undefined) out[key] = v;
  return out;
}

/** Somma dei contributi: due telefoni che contano lo stesso giorno si sommano, non si sovrascrivono. */
export function totals(parts: Parts): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [c, by] of Object.entries(parts)) {
    const n = Math.max(0, roundValue(Object.values(by).reduce((a, x) => a + x, 0)));
    if (n) out[c] = n;
  }
  return out;
}

/** Nuovi contributi quando il totale del giorno passa a quello di `next`: la differenza è di questo dispositivo. */
export function countOn(prev: Parts, next: Day['counters'], dev: string): Parts {
  const parts: Parts = structuredClone(prev);
  const was = totals(prev);
  for (const c of new Set([...Object.keys(was), ...Object.keys(next ?? {})])) {
    const delta = roundValue((next?.[c] ?? 0) - (was[c] ?? 0));
    if (!delta) continue;
    const by = (parts[c] ??= {});
    // Un totale sotto zero si legge come zero: la differenza parte da lì.
    const raw = roundValue(Object.values(by).reduce((a, x) => a + x, 0));
    by[dev] = roundValue((by[dev] ?? 0) + delta - Math.min(0, raw));
  }
  return parts;
}

/** Confronto indipendente dall'ordine delle chiavi. */
export function same(a: unknown, b: unknown): boolean {
  return stable(a ?? null) === stable(b ?? null);
}
function stable(v: unknown): string {
  if (Array.isArray(v)) return '[' + v.map((x) => stable(x ?? null)).join() + ']';
  if (v && typeof v === 'object')
    return (
      '{' +
      Object.keys(v)
        .filter((k) => (v as Any)[k] !== undefined)
        .sort()
        .map((k) => JSON.stringify(k) + ':' + stable((v as Any)[k]))
        .join() +
      '}'
    );
  return JSON.stringify(v) ?? 'null';
}
