import { dateOf, fromInstant, isValidLocalDateTime, makeDT, minutesOf } from './dates';
import { sanitizeStyle, type EventStyle } from './colors';
import type { CalEvent, Frequency, ISODate, LocalDateTime } from './types';

/**
 * Importazione ed esportazione ICS (E4), RFC 5545 per i casi comuni.
 * Gli orari si esportano come «orario fluttuante» (senza fuso), coerente con il modello (D10).
 */

const esc = (s: string) =>
  s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const unesc = (s: string) =>
  s.replace(/\\n/gi, '\n').replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\\\/g, '\\');

const icsDT = (dt: LocalDateTime) => dt.replace(/-/g, '').replace(':', '') + '00';
const icsD = (d: ISODate) => d.replace(/-/g, '');
const FREQ: Record<Frequency, string> = {
  daily: 'DAILY',
  weekly: 'WEEKLY',
  monthly: 'MONTHLY',
  yearly: 'YEARLY',
};

/** Ripiega le righe a 75 ottetti (approssimato a 73 caratteri). */
function fold(line: string): string {
  const out: string[] = [];
  let rest = line;
  while (rest.length > 73) {
    out.push(rest.slice(0, 73));
    rest = ' ' + rest.slice(73);
  }
  out.push(rest);
  return out.join('\r\n');
}

export function toICS(events: CalEvent[], categories: Map<string, string>, now = Date.now()): string {
  const stamp = new Date(now).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Diario//Diario 5//IT', 'CALSCALE:GREGORIAN'];
  for (const e of events) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${e.id}@diario`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${icsDT(e.start)}`,
      `DTEND:${icsDT(e.end)}`,
      `SUMMARY:${esc(e.title)}`,
    );
    if (e.note) lines.push(`DESCRIPTION:${esc(e.note)}`);
    const cat = e.categoryId ? categories.get(e.categoryId) : undefined;
    if (cat) lines.push(`CATEGORIES:${esc(cat)}`);
    // Proprietà estesa (RFC 5545 §3.8.8.2): colore e pattern del diario, ignorata dagli altri calendari
    if (e.style)
      lines.push(`X-DIARIO-STYLE:${[e.style.color, e.style.pattern ?? '', e.style.color2 ?? ''].join(';')}`);
    if (e.rule) {
      let r = `RRULE:FREQ=${FREQ[e.rule.freq]}`;
      if (e.rule.interval > 1) r += `;INTERVAL=${e.rule.interval}`;
      if (e.rule.until) r += `;UNTIL=${icsD(e.rule.until)}T235900`;
      lines.push(r);
      const skips = Object.entries(e.exceptions ?? {})
        .filter(([, v]) => 'skip' in v)
        .map(([k]) => icsDT(makeDT(k, minutesOf(e.start))));
      if (skips.length) lines.push(`EXDATE:${skips.join(',')}`);
    }
    for (const r of e.reminders)
      lines.push(
        'BEGIN:VALARM',
        'ACTION:DISPLAY',
        `DESCRIPTION:${esc(e.title)}`,
        `TRIGGER:-PT${r}M`,
        'END:VALARM',
      );
    lines.push('END:VEVENT');
    // Le occorrenze modificate diventano VEVENT con RECURRENCE-ID
    for (const [k, v] of Object.entries(e.exceptions ?? {})) {
      if (!('override' in v)) continue;
      const o = v.override;
      const origStart = makeDT(k, minutesOf(e.start));
      lines.push(
        'BEGIN:VEVENT',
        `UID:${e.id}@diario`,
        `DTSTAMP:${stamp}`,
        `RECURRENCE-ID:${icsDT(origStart)}`,
        `DTSTART:${icsDT(o.start ?? origStart)}`,
        `DTEND:${icsDT(o.end ?? o.start ?? origStart)}`,
        `SUMMARY:${esc(o.title ?? e.title)}`,
        'END:VEVENT',
      );
    }
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

export interface ParsedICSEvent {
  uid: string;
  title: string;
  note: string;
  start: LocalDateTime;
  end: LocalDateTime;
  category?: string;
  rule?: CalEvent['rule'];
  exdates: ISODate[];
  reminders: number[];
  recurrenceId?: LocalDateTime;
  style?: EventStyle;
}

function parseDT(value: string, params: string): LocalDateTime | null {
  const v = value.trim();
  let m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/.exec(v);
  if (m) {
    if (m[7]) return fromInstant(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!));
    // TZID: senza tabella dei fusi, si interpreta come orario locale (caso più comune per un diario personale).
    void params;
    return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}`;
  }
  m = /^(\d{4})(\d{2})(\d{2})$/.exec(v);
  if (m) return `${m[1]}-${m[2]}-${m[3]}T00:00`;
  return null;
}

export function parseICS(text: string): ParsedICSEvent[] {
  const raw = text
    .replace(/\r\n[ \t]/g, '')
    .replace(/\n[ \t]/g, '')
    .split(/\r?\n/);
  const out: ParsedICSEvent[] = [];
  let cur: (Partial<ParsedICSEvent> & { allDay?: boolean }) | null = null;
  let inAlarm = false;
  for (const line of raw) {
    if (line === 'BEGIN:VEVENT') {
      cur = { exdates: [], reminders: [], note: '', title: '' };
      continue;
    }
    if (!cur) continue;
    if (line === 'BEGIN:VALARM') {
      inAlarm = true;
      continue;
    }
    if (line === 'END:VALARM') {
      inAlarm = false;
      continue;
    }
    if (line === 'END:VEVENT') {
      if (cur.start && isValidLocalDateTime(cur.start)) {
        let end = cur.end && isValidLocalDateTime(cur.end) && cur.end > cur.start ? cur.end : null;
        if (!end)
          end = cur.allDay
            ? makeDT(dateOf(cur.start), 1440)
            : makeDT(dateOf(cur.start), minutesOf(cur.start) + 60);
        out.push({
          uid: cur.uid ?? '',
          title: cur.title ?? '',
          note: cur.note ?? '',
          start: cur.start,
          end,
          category: cur.category,
          rule: cur.rule,
          exdates: cur.exdates ?? [],
          reminders: cur.reminders ?? [],
          recurrenceId: cur.recurrenceId,
          ...(cur.style ? { style: cur.style } : {}),
        });
      }
      cur = null;
      continue;
    }
    const idx = line.indexOf(':');
    if (idx < 0) continue;
    const head = line.slice(0, idx);
    const value = line.slice(idx + 1);
    const [name, ...paramsArr] = head.split(';');
    const params = paramsArr.join(';');
    if (inAlarm) {
      if (name === 'TRIGGER') {
        const m = /^-P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/.exec(value);
        if (m) cur.reminders!.push(Number(m[1] ?? 0) * 1440 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0));
      }
      continue;
    }
    switch (name) {
      case 'UID':
        cur.uid = value;
        break;
      case 'SUMMARY':
        cur.title = unesc(value);
        break;
      case 'DESCRIPTION':
        cur.note = unesc(value);
        break;
      case 'X-DIARIO-STYLE': {
        const [color, pattern, color2] = value.split(';');
        const st = sanitizeStyle({ color, pattern: pattern || undefined, color2: color2 || undefined });
        if (st) cur.style = st;
        break;
      }
      case 'CATEGORIES':
        cur.category = unesc(value.split(',')[0] ?? '');
        break;
      case 'DTSTART':
        cur.start = parseDT(value, params) ?? undefined;
        cur.allDay = /VALUE=DATE/.test(params) || /^\d{8}$/.test(value);
        break;
      case 'DTEND': {
        const e = parseDT(value, params);
        if (e) cur.end = e; // per le date intere DTEND è esclusiva: mezzanotte del giorno dopo, coerente con il modello
        break;
      }
      case 'RECURRENCE-ID':
        cur.recurrenceId = parseDT(value, params) ?? undefined;
        break;
      case 'EXDATE':
        for (const v of value.split(',')) {
          const d = parseDT(v, params);
          if (d) cur.exdates!.push(dateOf(d));
        }
        break;
      case 'RRULE': {
        const p = Object.fromEntries(value.split(';').map((kv) => kv.split('=') as [string, string]));
        const f = ({ DAILY: 'daily', WEEKLY: 'weekly', MONTHLY: 'monthly', YEARLY: 'yearly' } as const)[
          p.FREQ as 'DAILY'
        ];
        if (f) {
          const until = p.UNTIL ? parseDT(p.UNTIL, '') : null;
          cur.rule = {
            freq: f,
            interval: Math.max(1, Number(p.INTERVAL ?? 1) || 1),
            ...(until ? { until: dateOf(until) } : {}),
          };
        }
        break;
      }
    }
  }
  return out;
}

/** Converte gli eventi ICS in impegni; le RECURRENCE-ID diventano eccezioni della serie. */
export function icsToEvents(
  parsed: ParsedICSEvent[],
  categoryFor: (name: string) => string | null,
  newId: () => string,
  now = Date.now(),
): CalEvent[] {
  const byUid = new Map<string, CalEvent>();
  const out: CalEvent[] = [];
  for (const p of parsed.filter((x) => !x.recurrenceId)) {
    const e: CalEvent = {
      id: newId(),
      title: p.title,
      note: p.note,
      start: p.start,
      end: p.end,
      categoryId: p.category ? categoryFor(p.category) : null,
      reminders: [...new Set(p.reminders)].sort((a, b) => a - b),
      createdAt: now,
      updatedAt: now,
    };
    if (p.rule) e.rule = p.rule;
    if (p.style) e.style = p.style;
    if (p.exdates.length)
      e.exceptions = Object.fromEntries(p.exdates.map((d) => [d, { skip: true as const }]));
    out.push(e);
    if (p.uid) byUid.set(p.uid, e);
  }
  for (const p of parsed.filter((x) => x.recurrenceId)) {
    const base = byUid.get(p.uid);
    if (!base) continue;
    base.exceptions = {
      ...(base.exceptions ?? {}),
      [dateOf(p.recurrenceId!)]: { override: { start: p.start, end: p.end, title: p.title } },
    };
  }
  return out;
}
