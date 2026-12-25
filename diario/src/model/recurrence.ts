import { addDays, dateOf, daysBetween, daysInMonth, makeDT, minutesBetween, minutesOf } from './dates';
import type { CalEvent, ISODate, Occurrence, OccurrenceOverride, RecurrenceRule } from './types';
import type { EventStyle } from './colors';

/** La data `k` è una data di serie (prima di eccezioni) per l'impegno? */
export function isSeriesDate(ev: Pick<CalEvent, 'start' | 'rule'>, k: ISODate): boolean {
  const first = dateOf(ev.start);
  if (!ev.rule) return k === first;
  if (k < first) return false;
  const { freq, until } = ev.rule;
  const interval = Math.max(1, ev.rule.interval || 1);
  if (until && k > until) return false;
  const [y0, m0, d0] = first.split('-').map(Number) as [number, number, number];
  const [y, m, d] = k.split('-').map(Number) as [number, number, number];
  switch (freq) {
    case 'daily':
      return daysBetween(first, k) % interval === 0;
    case 'weekly': {
      const diff = daysBetween(first, k);
      return diff % 7 === 0 && (diff / 7) % interval === 0;
    }
    case 'monthly': {
      // Se il giorno non esiste nel mese (es. 31), l'occorrenza è saltata (come RFC 5545).
      if (d !== d0) return false;
      const months = (y - y0) * 12 + (m - m0);
      return months % interval === 0;
    }
    case 'yearly': {
      if (m !== m0 || d !== d0) return false; // 29 febbraio: solo negli anni bisestili
      return (y - y0) % interval === 0;
    }
  }
}

function durationMin(ev: CalEvent) {
  return Math.max(0, minutesBetween(ev.start, ev.end));
}

/** Occorrenza dell'impegno con data originale `k`, eccezioni applicate (null se saltata o inesistente). */
export function occurrenceAt(ev: CalEvent, k: ISODate): Occurrence | null {
  if (!isSeriesDate(ev, k)) return null;
  const ex = ev.exceptions?.[k];
  if (ex && 'skip' in ex) return null;
  const startMin = minutesOf(ev.start);
  const base: Occurrence = {
    eventId: ev.id,
    originalDate: k,
    start: makeDT(k, startMin),
    end: makeDT(k, startMin + durationMin(ev)),
    title: ev.title,
    note: ev.note,
    categoryId: ev.categoryId,
    recurring: !!ev.rule,
    ...(ev.style ? { style: ev.style } : {}),
    ...(ev.place ? { place: ev.place } : {}),
    ...(ev.allDay ? { allDay: true } : {}),
    ...(ev.origin ? { origin: ev.origin } : {}),
    reminders: ev.reminders,
  };
  if (ex && 'override' in ex) {
    const o = ex.override;
    const out: Occurrence = {
      ...base,
      start: o.start ?? base.start,
      end: o.end ?? base.end,
      title: o.title ?? base.title,
      note: o.note ?? base.note,
      categoryId: o.categoryId === undefined ? base.categoryId : o.categoryId,
    };
    // Un'occorrenza spostata a un orario preciso non è più «tutto il giorno».
    if (base.allDay && !(out.start.endsWith('T00:00') && out.end.endsWith('T00:00'))) delete out.allDay;
    if (o.style !== undefined) {
      if (o.style) out.style = o.style;
      else delete out.style;
    }
    return out;
  }
  return base;
}

/** Tutte le date originali della serie tra from e to (inclusi). Efficiente anche su intervalli lunghi. */
export function seriesDatesBetween(ev: CalEvent, from: ISODate, to: ISODate): ISODate[] {
  const first = dateOf(ev.start);
  const out: ISODate[] = [];
  if (!ev.rule) {
    if (first >= from && first <= to) out.push(first);
    return out;
  }
  const end = ev.rule.until && ev.rule.until < to ? ev.rule.until : to;
  let start = from > first ? from : first;
  if (start > end) return out;
  const interval = Math.max(1, ev.rule.interval || 1);
  switch (ev.rule.freq) {
    case 'daily':
    case 'weekly': {
      const step = ev.rule.freq === 'daily' ? interval : interval * 7;
      const off = daysBetween(first, start);
      const rem = ((off % step) + step) % step;
      if (rem) start = addDays(start, step - rem);
      for (let k = start; k <= end; k = addDays(k, step)) out.push(k);
      return out;
    }
    case 'monthly':
    case 'yearly': {
      const [y0, m0, d0] = first.split('-').map(Number) as [number, number, number];
      const stepM = ev.rule.freq === 'monthly' ? interval : interval * 12;
      const [ys, ms] = start.split('-').map(Number) as [number, number];
      let idx = Math.max(0, Math.floor(((ys - y0) * 12 + (ms - m0)) / stepM) - 1);
      for (; ; idx++) {
        const total = m0 - 1 + idx * stepM;
        const y = y0 + Math.floor(total / 12);
        const m = (total % 12) + 1;
        const k = `${y}-${String(m).padStart(2, '0')}-${String(d0).padStart(2, '0')}`;
        if (k > end) break;
        if (d0 <= daysInMonth(y, m - 1) && k >= start) out.push(k);
      }
      return out;
    }
  }
}

/**
 * Occorrenze che toccano l'intervallo [from, to]: anche quelle iniziate il giorno prima
 * che attraversano la mezzanotte, e quelle spostate da un'eccezione.
 */
export function occurrencesBetween(ev: CalEvent, from: ISODate, to: ISODate): Occurrence[] {
  const span = Math.ceil(durationMin(ev) / 1440);
  const dates = seriesDatesBetween(ev, addDays(from, -Math.max(1, span)), to);
  const out: Occurrence[] = [];
  const seen = new Set<ISODate>();
  for (const k of dates) {
    seen.add(k);
    const o = occurrenceAt(ev, k);
    if (o && touches(o, from, to)) out.push(o);
  }
  // Eccezioni spostate dentro l'intervallo da una data originale esterna.
  for (const [k, ex] of Object.entries(ev.exceptions ?? {})) {
    if (seen.has(k) || !('override' in ex) || !ex.override.start) continue;
    const o = occurrenceAt(ev, k);
    if (o && touches(o, from, to)) out.push(o);
  }
  return out.sort(compareOcc);
}

export function touches(o: Pick<Occurrence, 'start' | 'end'>, from: ISODate, to: ISODate) {
  const s = dateOf(o.start);
  // la fine esatta a mezzanotte non tocca il giorno dopo
  const endDay = o.end.endsWith('T00:00') && o.end > o.start ? addDays(dateOf(o.end), -1) : dateOf(o.end);
  return s <= to && endDay >= from;
}

export function compareOcc(a: Occurrence, b: Occurrence) {
  return a.start < b.start ? -1 : a.start > b.start ? 1 : a.end < b.end ? -1 : a.end > b.end ? 1 : 0;
}

/* ---------------- Modifiche alle serie (A5) ---------------- */

export type EditScope = 'this' | 'following' | 'all';

export interface EventPatch {
  title?: string;
  note?: string;
  categoryId?: Id | null;
  start?: string; // LocalDateTime della occorrenza modificata
  end?: string;
  rule?: RecurrenceRule | null;
  reminders?: number[];
  allDay?: boolean;
  place?: string;
  /** Colore/motivo: null lo toglie (torna al colore della categoria). */
  style?: EventStyle | null;
}
type Id = string;

export interface EditResult {
  /** Impegni da salvare (aggiornati o nuovi). */
  put: CalEvent[];
  /** Id da eliminare. */
  remove: Id[];
}

/**
 * Applica una modifica a un'occorrenza.
 * - 'this': eccezione solo per quella data.
 * - 'following': la serie finisce il giorno prima; nasce una nuova serie da quella data.
 * - 'all': la modifica vale per tutta la serie (orari spostati dello stesso scarto).
 */
export function editOccurrence(
  ev: CalEvent,
  originalDate: ISODate,
  patch: EventPatch,
  scope: EditScope,
  now: number,
  newId: () => Id,
): EditResult {
  if (!ev.rule || scope === 'all') {
    const next: CalEvent = { ...ev, updatedAt: now };
    if (patch.title !== undefined) next.title = patch.title;
    if (patch.note !== undefined) next.note = patch.note;
    if (patch.categoryId !== undefined) next.categoryId = patch.categoryId;
    if (patch.reminders !== undefined) next.reminders = patch.reminders;
    if (patch.allDay !== undefined) {
      if (patch.allDay) next.allDay = true;
      else delete next.allDay;
    }
    if (patch.place !== undefined) {
      if (patch.place) next.place = patch.place;
      else delete next.place;
    }
    if (patch.style !== undefined) {
      if (patch.style) next.style = patch.style;
      else delete next.style;
    }
    if (patch.start && patch.end) {
      // sposta la serie dello stesso scarto applicato all'occorrenza
      const occ = occurrenceAt({ ...ev, exceptions: {} }, originalDate);
      const shift = occ ? minutesBetween(occ.start, patch.start) : 0;
      const dur = minutesBetween(patch.start, patch.end);
      const newStart = ev.rule ? shiftDT(ev.start, shift) : patch.start;
      next.start = newStart;
      next.end = shiftDT(newStart, dur);
      if (ev.rule && shift !== 0 && ev.exceptions) {
        // le eccezioni sono legate alle date originali: se la serie cambia giorno, si spostano con lei
        const dayShift = daysBetween(dateOf(ev.start), dateOf(newStart));
        if (dayShift) {
          const moved: NonNullable<CalEvent['exceptions']> = {};
          for (const [k, v] of Object.entries(ev.exceptions)) moved[addDays(k, dayShift)] = v;
          next.exceptions = moved;
        }
      }
    }
    if (patch.rule !== undefined) {
      if (patch.rule) next.rule = patch.rule;
      else delete next.rule;
    }
    return { put: [next], remove: [] };
  }

  if (scope === 'this') {
    const override: OccurrenceOverride = {};
    if (patch.title !== undefined) override.title = patch.title;
    if (patch.note !== undefined) override.note = patch.note;
    if (patch.categoryId !== undefined) override.categoryId = patch.categoryId;
    if (patch.style !== undefined) override.style = patch.style;
    if (patch.start) override.start = patch.start;
    if (patch.end) override.end = patch.end;
    const prev = ev.exceptions?.[originalDate];
    const merged = prev && 'override' in prev ? { ...prev.override, ...override } : override;
    return {
      put: [
        {
          ...ev,
          exceptions: { ...(ev.exceptions ?? {}), [originalDate]: { override: merged } },
          updatedAt: now,
        },
      ],
      remove: [],
    };
  }

  // 'following'
  const first = dateOf(ev.start);
  if (originalDate <= first) return editOccurrence(ev, originalDate, patch, 'all', now, newId);
  const { before, after } = splitExceptions(ev.exceptions, originalDate);
  const oldSeries: CalEvent = {
    ...ev,
    rule: { ...ev.rule, until: addDays(originalDate, -1) },
    exceptions: before,
    updatedAt: now,
  };
  const startMin = minutesOf(ev.start);
  const dur = durationMin(ev);
  const base: CalEvent = {
    ...ev,
    id: newId(),
    start: makeDT(originalDate, startMin),
    end: makeDT(originalDate, startMin + dur),
    exceptions: after,
    seriesOf: ev.seriesOf ?? ev.id,
    createdAt: now,
    updatedAt: now,
  };
  const applied = editOccurrence(base, originalDate, patch, 'all', now, newId).put[0]!;
  if (patch.rule === undefined) applied.rule = ev.rule; // mantiene l'until originale
  return { put: [oldSeries, applied], remove: [] };
}

function shiftDT(dt: string, minutes: number) {
  return makeDT(dateOf(dt), minutesOf(dt) + minutes);
}

function splitExceptions(ex: CalEvent['exceptions'], at: ISODate) {
  const before: NonNullable<CalEvent['exceptions']> = {};
  const after: NonNullable<CalEvent['exceptions']> = {};
  for (const [k, v] of Object.entries(ex ?? {})) (k < at ? before : after)[k] = v;
  return { before, after };
}

/** Elimina un'occorrenza secondo l'ambito. */
export function deleteOccurrence(
  ev: CalEvent,
  originalDate: ISODate,
  scope: EditScope,
  now: number,
): EditResult {
  if (!ev.rule || scope === 'all') return { put: [], remove: [ev.id] };
  if (scope === 'this') {
    return {
      put: [
        { ...ev, exceptions: { ...(ev.exceptions ?? {}), [originalDate]: { skip: true } }, updatedAt: now },
      ],
      remove: [],
    };
  }
  if (originalDate <= dateOf(ev.start)) return { put: [], remove: [ev.id] };
  const { before } = splitExceptions(ev.exceptions, originalDate);
  return {
    put: [
      { ...ev, rule: { ...ev.rule, until: addDays(originalDate, -1) }, exceptions: before, updatedAt: now },
    ],
    remove: [],
  };
}

/* ---------------- Indice per data (debito tecnico: eventsOn) ---------------- */

/**
 * Indice degli impegni: i non ricorrenti per data di inizio (più eventuale
 * giorno successivo se attraversano la mezzanotte), i ricorrenti in una lista
 * separata. Cercare gli impegni di un giorno costa O(impegni del giorno + serie).
 */
export class EventIndex {
  private single = new Map<ISODate, CalEvent[]>();
  private recurring: CalEvent[] = [];
  private byId = new Map<Id, CalEvent>();

  constructor(events: Iterable<CalEvent> = []) {
    for (const e of events) this.add(e);
  }

  get(id: Id) {
    return this.byId.get(id);
  }
  all() {
    return [...this.byId.values()];
  }
  get size() {
    return this.byId.size;
  }

  add(e: CalEvent) {
    if (this.byId.has(e.id)) this.remove(e.id);
    this.byId.set(e.id, e);
    if (e.rule || (e.exceptions && Object.keys(e.exceptions).length)) {
      this.recurring.push(e);
      return;
    }
    for (const k of this.daysTouched(e)) {
      const list = this.single.get(k);
      if (list) list.push(e);
      else this.single.set(k, [e]);
    }
  }

  remove(id: Id) {
    const e = this.byId.get(id);
    if (!e) return;
    this.byId.delete(id);
    const i = this.recurring.indexOf(e);
    if (i >= 0) {
      this.recurring.splice(i, 1);
      return;
    }
    for (const k of this.daysTouched(e)) {
      const list = this.single.get(k);
      if (!list) continue;
      const j = list.indexOf(e);
      if (j >= 0) list.splice(j, 1);
      if (!list.length) this.single.delete(k);
    }
  }

  private daysTouched(e: CalEvent): ISODate[] {
    const out: ISODate[] = [];
    const s = dateOf(e.start);
    const last = e.end.endsWith('T00:00') && e.end > e.start ? addDays(dateOf(e.end), -1) : dateOf(e.end);
    for (let k = s; k <= last && out.length < 366; k = addDays(k, 1)) out.push(k);
    return out;
  }

  /** Occorrenze che toccano il giorno k. */
  on(k: ISODate): Occurrence[] {
    return this.between(k, k);
  }

  between(from: ISODate, to: ISODate): Occurrence[] {
    const out: Occurrence[] = [];
    const seen = new Set<Id>();
    for (let k = from; k <= to; k = addDays(k, 1)) {
      for (const e of this.single.get(k) ?? []) {
        if (seen.has(e.id)) continue;
        seen.add(e.id);
        out.push(...occurrencesBetween(e, from, to));
      }
    }
    for (const e of this.recurring) out.push(...occurrencesBetween(e, from, to));
    return out.sort(compareOcc);
  }
}

/** Disposizione in colonne degli impegni sovrapposti (per timeline). */
export function layoutLanes<T extends { s: number; e: number }>(
  items: T[],
): { item: T; lane: number; lanes: number }[] {
  const sorted = [...items].sort((a, b) => a.s - b.s || a.e - b.e);
  const result: { item: T; lane: number; lanes: number }[] = [];
  let group: { item: T; lane: number; lanes: number }[] = [];
  let laneEnds: number[] = [];
  let groupEnd = -Infinity;
  const flush = () => {
    for (const g of group) g.lanes = Math.max(1, laneEnds.length);
    result.push(...group);
    group = [];
    laneEnds = [];
  };
  for (const it of sorted) {
    if (it.s >= groupEnd) flush();
    let lane = laneEnds.findIndex((end) => end <= it.s);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(it.e);
    } else laneEnds[lane] = it.e;
    group.push({ item: it, lane, lanes: 1 });
    groupEnd = Math.max(groupEnd, it.e);
  }
  flush();
  return result;
}
