import { addDays, dateOf, fromInstant, todayISO } from './dates';
import { dayNum, expandDays, fromDayNum, parseRRule, type YMD } from './rrule';
import { resolveTZID, wallToInstant, type Wall } from './tz';
import type { ISODate, Occurrence, Stamped } from './types';

/**
 * Calendari esterni (seconda mandata, punto 3; DECISIONS D36).
 * Un file o un indirizzo ICS diventa un elenco di occorrenze già espanse, in sola lettura,
 * separate dagli impegni dell'utente. Gli orari sono istanti UTC: la conversione all'ora locale
 * avviene a ogni visualizzazione, così un cambio di fuso o di ora legale non richiede ricalcoli.
 */

export type ExtEvent = {
  /** Chiave stabile dell'occorrenza: UID + inizio originale. */
  key: string;
  uid: string;
  title: string;
  note: string;
  location: string;
} & (
  | { allDay: true; start: ISODate; end: ISODate } // fine esclusiva
  | { allDay: false; start: number; end: number } // istanti in ms
);

export type ExtSource =
  | { kind: 'file'; fileName: string }
  | {
      kind: 'url';
      url: string;
      /** Ore tra un aggiornamento e l'altro mentre l'app è in uso; 0 = solo «aggiorna ora». */
      refreshHours: number;
      etag?: string;
      lastModified?: string;
      /** Impronta del contenuto letto l'ultima volta: «nessuna novità» anche senza 304. */
      hash?: string;
    };

export interface ExtCalendar extends Stamped {
  id: string;
  name: string;
  /** Colore predefinito degli eventi (token, vedi colors.ts). */
  color: string;
  visible: boolean;
  source: ExtSource;
  events: ExtEvent[];
  /** Chiavi delle occorrenze nascoste a mano. */
  hidden: string[];
  lastSync?: number;
  lastError?: string;
}

export interface ParseResult {
  events: ExtEvent[];
  /** Nome proposto dal file (X-WR-CALNAME). */
  name?: string;
  /** Eventi letti (prima dell'espansione). */
  read: number;
  /** TZID non riconosciuti, trattati come ora locale. */
  unknownZones: string[];
  /** Occorrenze tagliate perché oltre il limite. */
  truncated: boolean;
}

export const WINDOW_PAST_DAYS = 365;
export const WINDOW_FUTURE_DAYS = 730;
export const MAX_EVENTS = 20_000;

/* ---------------- Lettura delle righe ---------------- */

interface Prop {
  name: string;
  params: Record<string, string>;
  value: string;
}

function unfold(text: string): string[] {
  return text
    .replace(/\r\n[ \t]/g, '')
    .replace(/\n[ \t]/g, '')
    .split(/\r?\n/);
}

function parseLine(line: string): Prop | null {
  // il nome e i parametri finiscono al primo «:» fuori dalle virgolette
  let i = 0;
  let q = false;
  for (; i < line.length; i++) {
    const c = line[i];
    if (c === '"') q = !q;
    else if (c === ':' && !q) break;
  }
  if (i >= line.length) return null;
  const head = line.slice(0, i);
  const value = line.slice(i + 1);
  const parts = head.match(/(?:[^;"]|"[^"]*")+/g) ?? [];
  const name = (parts[0] ?? '').toUpperCase();
  const params: Record<string, string> = {};
  for (const p of parts.slice(1)) {
    const j = p.indexOf('=');
    if (j > 0) params[p.slice(0, j).toUpperCase()] = p.slice(j + 1).replace(/^"|"$/g, '');
  }
  return { name, params, value };
}

const unesc = (s: string) =>
  s.replace(/\\n/gi, '\n').replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\\\/g, '\\');

/* ---------------- Date e orari ---------------- */

type When = { allDay: true; date: YMD } | { allDay: false; wall: Wall; zone: 'utc' | 'floating' | string };

function parseWhen(value: string, params: Record<string, string>, unknown: Set<string>): When | null {
  const v = value.trim();
  let m = /^(\d{4})(\d{2})(\d{2})$/.exec(v);
  if (m || params.VALUE === 'DATE') {
    m = m ?? /^(\d{4})(\d{2})(\d{2})/.exec(v);
    if (!m) return null;
    return { allDay: true, date: { y: +m[1]!, m: +m[2]!, d: +m[3]! } };
  }
  m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/.exec(v);
  if (!m) return null;
  const wall: Wall = { y: +m[1]!, m: +m[2]!, d: +m[3]!, h: +m[4]!, mi: +m[5]!, s: +(m[6] ?? 0) };
  if (m[7]) return { allDay: false, wall, zone: 'utc' };
  if (params.TZID) {
    const tz = resolveTZID(params.TZID);
    if (tz) return { allDay: false, wall, zone: tz };
    unknown.add(params.TZID);
  }
  return { allDay: false, wall, zone: 'floating' };
}

function toInstantOf(w: Wall, zone: string): number {
  if (zone === 'utc') return Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi, w.s ?? 0);
  if (zone === 'floating') return new Date(w.y, w.m - 1, w.d, w.h, w.mi, w.s ?? 0).getTime();
  return wallToInstant(w, zone);
}

const isoOf = (x: YMD): ISODate => `${x.y}-${String(x.m).padStart(2, '0')}-${String(x.d).padStart(2, '0')}`;

/** Durata ISO 8601 (P1D, PT1H30M, P1W) in giorni e millisecondi. */
function parseDuration(v: string): { days: number; ms: number } | null {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(v.trim());
  if (!m) return null;
  const sign = m[1] === '-' ? -1 : 1;
  return {
    days: sign * (Number(m[2] ?? 0) * 7 + Number(m[3] ?? 0)),
    ms: sign * ((Number(m[4] ?? 0) * 60 + Number(m[5] ?? 0)) * 60 + Number(m[6] ?? 0)) * 1000,
  };
}

/** Aggiunge giorni a un orario «da muro» (mantiene l'ora: corretto attraverso l'ora legale). */
function addWallDays(w: Wall, days: number): Wall {
  const n = fromDayNum(dayNum(w) + days);
  return { ...w, y: n.y, m: n.m, d: n.d };
}

/* ---------------- Lettura del calendario ---------------- */

interface RawEvent {
  uid: string;
  title: string;
  note: string;
  location: string;
  start?: When;
  end?: When;
  duration?: { days: number; ms: number };
  rrule?: string;
  exdates: When[];
  rdates: When[];
  recurrenceId?: When;
  cancelled: boolean;
}

export function parseExternalICS(text: string, now = Date.now()): ParseResult {
  const unknown = new Set<string>();
  const raws: RawEvent[] = [];
  let name: string | undefined;
  let cur: RawEvent | null = null;
  let depth = 0; // componenti annidati dentro VEVENT (VALARM)
  for (const line of unfold(text)) {
    if (!line) continue;
    const p = parseLine(line);
    if (!p) continue;
    if (p.name === 'BEGIN') {
      if (p.value.toUpperCase() === 'VEVENT' && !cur) {
        cur = { uid: '', title: '', note: '', location: '', exdates: [], rdates: [], cancelled: false };
        depth = 0;
      } else if (cur) depth++;
      continue;
    }
    if (p.name === 'END') {
      if (cur && depth > 0) depth--;
      else if (cur && p.value.toUpperCase() === 'VEVENT') {
        raws.push(cur);
        cur = null;
      }
      continue;
    }
    if (!cur) {
      if (p.name === 'X-WR-CALNAME') name = unesc(p.value).trim() || undefined;
      continue;
    }
    if (depth > 0) continue;
    switch (p.name) {
      case 'UID':
        cur.uid = p.value.trim();
        break;
      case 'SUMMARY':
        cur.title = unesc(p.value).trim();
        break;
      case 'DESCRIPTION':
        cur.note = unesc(p.value).trim();
        break;
      case 'LOCATION':
        cur.location = unesc(p.value).trim();
        break;
      case 'STATUS':
        cur.cancelled = p.value.trim().toUpperCase() === 'CANCELLED';
        break;
      case 'DTSTART':
        cur.start = parseWhen(p.value, p.params, unknown) ?? undefined;
        break;
      case 'DTEND':
        cur.end = parseWhen(p.value, p.params, unknown) ?? undefined;
        break;
      case 'DURATION':
        cur.duration = parseDuration(p.value) ?? undefined;
        break;
      case 'RRULE':
        cur.rrule = p.value;
        break;
      case 'EXDATE':
        for (const v of p.value.split(',')) {
          const w = parseWhen(v, p.params, unknown);
          if (w) cur.exdates.push(w);
        }
        break;
      case 'RDATE':
        if (p.params.VALUE === 'PERIOD') break;
        for (const v of p.value.split(',')) {
          const w = parseWhen(v, p.params, unknown);
          if (w) cur.rdates.push(w);
        }
        break;
      case 'RECURRENCE-ID':
        cur.recurrenceId = parseWhen(p.value, p.params, unknown) ?? undefined;
        break;
    }
  }

  const today = todayISO(new Date(now));
  const winFrom = addDays(today, -WINDOW_PAST_DAYS);
  const winTo = addDays(today, WINDOW_FUTURE_DAYS);
  const winFromMs = new Date(winFrom + 'T00:00:00').getTime();
  const winToMs = new Date(addDays(winTo, 1) + 'T00:00:00').getTime();
  const winToDay = dayNum(ymdOf(winTo));

  // chiave dell'inizio originale: istante per gli eventi a orario, data per quelli di un giorno intero
  const keyOf = (w: When) => (w.allDay ? isoOf(w.date) : String(toInstantOf(w.wall, w.zone)));

  const overrides = new Map<string, Map<string, RawEvent>>();
  for (const r of raws) {
    if (!r.recurrenceId || !r.uid) continue;
    let m = overrides.get(r.uid);
    if (!m) overrides.set(r.uid, (m = new Map()));
    m.set(keyOf(r.recurrenceId), r);
  }

  const out: ExtEvent[] = [];
  let truncated = false;
  const push = (r: RawEvent, start: When, originalKey: string) => {
    if (out.length >= MAX_EVENTS) {
      truncated = true;
      return;
    }
    const base = {
      key: `${r.uid || 'x'}|${originalKey}`,
      uid: r.uid,
      title: r.title,
      note: r.note,
      location: r.location,
    };
    if (start.allDay) {
      let days = 1;
      if (r.end?.allDay && r.start?.allDay) days = Math.max(1, dayNum(r.end.date) - dayNum(r.start.date));
      else if (r.duration) days = Math.max(1, r.duration.days);
      const s = isoOf(start.date);
      const e = addDays(s, days);
      if (e <= winFrom || s > winTo) return;
      out.push({ ...base, allDay: true, start: s, end: e });
      return;
    }
    const s = toInstantOf(start.wall, start.zone);
    let e: number;
    if (r.end && !r.end.allDay && r.start && !r.start.allDay) {
      // durata «da muro» se stesso fuso (attraversa l'ora legale come l'evento originale), altrimenti esatta
      if (r.end.zone === r.start.zone) {
        const wallDiffDays = dayNum(r.end.wall) - dayNum(r.start.wall);
        const endWall: Wall = {
          ...addWallDays(start.wall, wallDiffDays),
          h: r.end.wall.h,
          mi: r.end.wall.mi,
          s: r.end.wall.s,
        };
        e = toInstantOf(endWall, start.zone);
      } else e = s + (toInstantOf(r.end.wall, r.end.zone) - toInstantOf(r.start.wall, r.start.zone));
    } else if (r.duration) {
      e = toInstantOf(addWallDays(start.wall, r.duration.days), start.zone) + r.duration.ms;
    } else e = s; // RFC: senza fine né durata, l'evento a orario dura zero
    if (e < s) e = s;
    if (Math.max(e, s + 1) <= winFromMs || s >= winToMs) return;
    out.push({ ...base, allDay: false, start: s, end: e });
  };

  for (const r of raws) {
    if (r.recurrenceId || !r.start) continue;
    const ovr = overrides.get(r.uid);
    const emitInstance = (w: When) => {
      const k = keyOf(w);
      const o = ovr?.get(k);
      if (o) {
        if (!o.cancelled && o.start)
          push(
            { ...r, ...pick(o), start: o.start, end: o.end, duration: o.duration ?? r.duration },
            o.start,
            k,
          );
        return;
      }
      if (!r.cancelled) push(r, w, k);
    };
    const rule = r.rrule ? parseRRule(r.rrule) : null;
    const ex = new Set(r.exdates.map(keyOf));
    const exDates = new Set(r.exdates.filter((x) => x.allDay).map((x) => isoOf((x as { date: YMD }).date)));
    const excluded = (w: When) => ex.has(keyOf(w)) || (!w.allDay && exDates.has(isoOf(w.wall))) || false;
    if (!rule) {
      emitInstance(r.start);
    } else {
      const st = r.start;
      const startYMD: YMD = st.allDay ? st.date : st.wall;
      const untilW = rule.until ? parseWhen(rule.until, {}, unknown) : null;
      const untilMs = untilW
        ? untilW.allDay
          ? new Date(isoOf(untilW.date) + 'T23:59:59').getTime()
          : // UNTIL senza «Z» con DTSTART in un fuso: stesso fuso dell'inizio
            toInstantOf(untilW.wall, untilW.zone === 'floating' && !st.allDay ? st.zone : untilW.zone)
        : Infinity;
      const untilDay = untilW ? dayNum(untilW.allDay ? untilW.date : untilW.wall) + 1 : Infinity;
      for (const d of expandDays(rule, startYMD, (day) => day > winToDay || day > untilDay, 5000)) {
        const ymd = fromDayNum(d);
        const w: When = st.allDay ? { allDay: true, date: ymd } : { ...st, wall: { ...st.wall, ...ymd } };
        if (!w.allDay && toInstantOf(w.wall, w.zone) > untilMs) break;
        if (excluded(w)) continue;
        emitInstance(w);
      }
    }
    for (const rd of r.rdates) if (!excluded(rd)) emitInstance(rd);
  }
  // override senza serie (o fuori espansione): restano come eventi singoli
  for (const r of raws) {
    if (!r.recurrenceId || !r.start || r.cancelled) continue;
    const k = keyOf(r.recurrenceId);
    const key = `${r.uid || 'x'}|${k}`;
    if (!out.some((e) => e.key === key)) push(r, r.start, k);
  }
  out.sort(
    (a, b) =>
      (a.allDay ? new Date(a.start + 'T00:00').getTime() : a.start) -
      (b.allDay ? new Date(b.start + 'T00:00').getTime() : b.start),
  );
  return { events: out, name, read: raws.length, unknownZones: [...unknown], truncated };
}

function pick(o: RawEvent): Partial<RawEvent> {
  const x: Partial<RawEvent> = {};
  if (o.title) x.title = o.title;
  if (o.note) x.note = o.note;
  if (o.location) x.location = o.location;
  return x;
}

function ymdOf(d: ISODate): YMD {
  return { y: Number(d.slice(0, 4)), m: Number(d.slice(5, 7)), d: Number(d.slice(8, 10)) };
}

/* ---------------- Visualizzazione ---------------- */

/** Occorrenze dei calendari visibili che toccano i giorni [from, to], nell'ora locale di adesso. */
export function extOccurrences(cals: ExtCalendar[], from: ISODate, to: ISODate): Occurrence[] {
  const out: Occurrence[] = [];
  const fromMs = new Date(from + 'T00:00:00').getTime();
  const toMs = new Date(addDays(to, 1) + 'T00:00:00').getTime();
  for (const c of cals) {
    if (!c.visible) continue;
    const hidden = new Set(c.hidden);
    for (const e of c.events) {
      if (hidden.has(e.key)) continue;
      let start: string, end: string;
      if (e.allDay) {
        if (e.end <= from || e.start > to) continue;
        start = e.start + 'T00:00';
        end = e.end + 'T00:00';
      } else {
        if (Math.max(e.end, e.start + 1) <= fromMs || e.start >= toMs) continue;
        start = fromInstant(e.start);
        end = fromInstant(e.end);
      }
      out.push({
        eventId: `ext:${c.id}:${e.key}`,
        originalDate: dateOf(start),
        start,
        end,
        title: e.title,
        note: [e.location, e.note].filter(Boolean).join('\n'),
        categoryId: null,
        recurring: false,
        reminders: [],
        style: { color: c.color },
        external: { calendarId: c.id, calendarName: c.name, key: e.key, allDay: e.allDay },
      });
    }
  }
  return out;
}

/** Normalizza l'indirizzo di una sottoscrizione (webcal:// → https://). Null se non è http(s). */
export function normalizeFeedUrl(input: string): string | null {
  const s = input.trim().replace(/^webcals?:\/\//i, 'https://');
  try {
    const u = new URL(s);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Impronta veloce di un testo (FNV-1a a 32 bit): basta per riconoscere un calendario identico. */
export function textHash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36) + ':' + s.length.toString(36);
}

/** L'aggiornamento automatico è dovuto? */
export function isDue(c: ExtCalendar, now: number): boolean {
  if (c.source.kind !== 'url' || !c.source.refreshHours) return false;
  return !c.lastSync || now - c.lastSync >= c.source.refreshHours * 3_600_000;
}
