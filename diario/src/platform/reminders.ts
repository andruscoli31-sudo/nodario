import { addDays, dateOf, weekdayMon0, fromInstant, timeOf, toInstant, todayISO } from '../model/dates';
import type { EventIndex } from '../model/recurrence';
import type { ISODate } from '../model/types';

/**
 * Pianificazione dei promemoria (bug 3, E5): considera le ricorrenze, gli impegni
 * di tutti i giorni (non solo oggi) e i promemoria multipli. Funzione pura e testata.
 * Su APK il risultato viene consegnato al sistema (notifiche locali programmate);
 * sul web lo controlla un timer finché la pagina è aperta.
 */

export interface PlannedNotification {
  /** Id intero stabile (richiesto da Android): stesso impegno + occorrenza + anticipo → stesso id. */
  id: number;
  at: number;
  /** Ora locale di consegna (senza fuso): al cambio di fuso/ora legale Android ricalcola `at` da qui. */
  local: string;
  title: string;
  body: string;
  eventId?: string;
  date: ISODate;
  kind: NotificationKind;
}

/** Un tipo per canale Android, ognuno con il suo interruttore (punto 5). */
export type NotificationKind = 'reminder' | 'writing' | 'memories' | 'counters';
export const NOTIFICATION_KINDS: NotificationKind[] = ['reminder', 'writing', 'memories', 'counters'];

/** Preavvisi proposti per gli impegni, in minuti (punto 5: preavviso configurabile). */
export const REMINDER_CHOICES = [0, 5, 10, 30, 60, 120, 1440];

export const HORIZON_DAYS = 60;
/** Android limita il numero di allarmi per app: teniamo un margine. */
export const MAX_SCHEDULED = 400;

export function stableId(s: string): number {
  // FNV-1a a 31 bit positivi
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 1) & 0x7fffffff;
}

export function planReminders(
  index: EventIndex,
  now: number,
  texts: { body: (time: string) => string; bodyDayBefore: (time: string) => string; fallbackTitle: string },
  horizonDays = HORIZON_DAYS,
): PlannedNotification[] {
  const from = todayISO(new Date(now));
  const to = addDays(from, horizonDays + 1); // +1: promemoria «il giorno prima» per impegni oltre l'orizzonte
  const out: PlannedNotification[] = [];
  for (const o of index.between(from, to)) {
    if (dateOf(o.start) < from) continue; // iniziato ieri: già passato
    const start = toInstant(o.start);
    for (const before of o.reminders) {
      const at = start - before * 60_000;
      if (at <= now || at > now + horizonDays * 86_400_000) continue;
      out.push({
        id: stableId(`${o.eventId}|${o.originalDate}|${before}`),
        at,
        local: fromInstant(at),
        title: o.title || texts.fallbackTitle,
        body: before >= 1440 ? texts.bodyDayBefore(timeOf(o.start)) : texts.body(timeOf(o.start)),
        eventId: o.eventId,
        date: dateOf(o.start),
        kind: 'reminder',
      });
    }
  }
  return out.sort((a, b) => a.at - b.at).slice(0, MAX_SCHEDULED);
}

/** Notifiche «Oggi nel tempo» (F3): una al giorno, solo nei giorni che hanno ricordi. */
export function planMemories(
  datesWithContent: Set<ISODate>,
  now: number,
  time: string,
  texts: { title: string; body: (n: number) => string },
  horizonDays = 30,
): PlannedNotification[] {
  const out: PlannedNotification[] = [];
  const from = todayISO(new Date(now));
  const [h, m] = time.split(':').map(Number);
  for (let i = 0; i <= horizonDays; i++) {
    const day = addDays(from, i);
    const y = Number(day.slice(0, 4));
    let n = 0;
    for (const d of datesWithContent) if (d.slice(5) === day.slice(5) && Number(d.slice(0, 4)) < y) n++;
    if (!n) continue;
    const at = toInstant(`${day}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
    if (at <= now) continue;
    out.push({
      id: stableId('mem|' + day),
      at,
      local: fromInstant(at),
      title: texts.title,
      body: texts.body(n),
      date: day,
      kind: 'memories',
    });
  }
  return out;
}

function atLocal(day: ISODate, time: string): number {
  const [h, m] = time.split(':').map(Number);
  return toInstant(`${day}T${String(h ?? 0).padStart(2, '0')}:${String(m ?? 0).padStart(2, '0')}`);
}

/**
 * Promemoria per scrivere (punto 5): all'ora scelta, nei giorni della settimana scelti.
 * Se oggi è già stato scritto qualcosa, quello di oggi salta. Gli id dipendono solo dal giorno.
 */
export function planWriting(
  now: number,
  time: string,
  weekdays: number[],
  wroteToday: boolean,
  texts: { title: string; body: string },
  horizonDays = 14,
): PlannedNotification[] {
  const out: PlannedNotification[] = [];
  const from = todayISO(new Date(now));
  const days = new Set(weekdays);
  for (let i = 0; i <= horizonDays; i++) {
    const day = addDays(from, i);
    if (!days.has(weekdayMon0(day))) continue;
    if (i === 0 && wroteToday) continue;
    const at = atLocal(day, time);
    if (at <= now) continue;
    out.push({
      id: stableId('write|' + day),
      at,
      local: fromInstant(at),
      title: texts.title,
      body: texts.body,
      date: day,
      kind: 'writing',
    });
  }
  return out;
}

/**
 * Avviso dei contatori a fine giornata (punto 5): se oggi nessun contatore attivo è stato segnato.
 * Per i giorni futuri l'avviso è programmato e si toglie appena si segna qualcosa (ricalcolo).
 */
export function planCounters(
  now: number,
  time: string,
  updatedToday: boolean,
  texts: { title: string; body: string },
  horizonDays = 14,
): PlannedNotification[] {
  const out: PlannedNotification[] = [];
  const from = todayISO(new Date(now));
  for (let i = 0; i <= horizonDays; i++) {
    const day = addDays(from, i);
    if (i === 0 && updatedToday) continue;
    const at = atLocal(day, time);
    if (at <= now) continue;
    out.push({
      id: stableId('cnt|' + day),
      at,
      local: fromInstant(at),
      title: texts.title,
      body: texts.body,
      date: day,
      kind: 'counters',
    });
  }
  return out;
}

export { weekdayMon0 };
