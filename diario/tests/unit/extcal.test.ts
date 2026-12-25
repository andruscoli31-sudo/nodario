import { describe, expect, it } from 'vitest';
import { resolveTZID, wallToInstant, zoneOffset } from '../../src/model/tz';
import { dayNum, expandDays, fromDayNum, parseRRule } from '../../src/model/rrule';
import {
  extOccurrences,
  isDue,
  normalizeFeedUrl,
  parseExternalICS,
  type ExtCalendar,
} from '../../src/model/extcal';
import { fromInstant } from '../../src/model/dates';

const H = 3_600_000;
const NOW = Date.UTC(2026, 11, 9, 12); // 9 dicembre 2026
const iso = (n: number) => {
  const x = fromDayNum(n);
  return `${x.y}-${String(x.m).padStart(2, '0')}-${String(x.d).padStart(2, '0')}`;
};
const days = (rule: string, start: string, n = 20) => {
  const r = parseRRule(rule)!;
  const [y, m, d] = start.split('-').map(Number);
  const out: string[] = [];
  for (const x of expandDays(r, { y: y!, m: m!, d: d! }, () => false, n)) out.push(iso(x));
  return out;
};
const cal = (body: string) =>
  `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nX-WR-CALNAME:Scuola\r\n${body.trim().replace(/\n/g, '\r\n')}\r\nEND:VCALENDAR\r\n`;

describe('fusi orari', () => {
  it('scarti di Roma e New York, d’inverno e d’estate', () => {
    expect(zoneOffset(Date.UTC(2026, 0, 15), 'Europe/Rome')).toBe(1 * H);
    expect(zoneOffset(Date.UTC(2026, 6, 15), 'Europe/Rome')).toBe(2 * H);
    expect(zoneOffset(Date.UTC(2026, 0, 15), 'America/New_York')).toBe(-5 * H);
  });
  it('orario da muro → istante, anche nel giorno del cambio d’ora', () => {
    // 29 marzo 2026, Roma: alle 02:00 si va alle 03:00
    expect(wallToInstant({ y: 2026, m: 3, d: 29, h: 1, mi: 30 }, 'Europe/Rome')).toBe(
      Date.UTC(2026, 2, 29, 0, 30),
    );
    expect(wallToInstant({ y: 2026, m: 3, d: 29, h: 3, mi: 30 }, 'Europe/Rome')).toBe(
      Date.UTC(2026, 2, 29, 1, 30),
    );
    // 02:30 non esiste: si va avanti (03:30)
    expect(wallToInstant({ y: 2026, m: 3, d: 29, h: 2, mi: 30 }, 'Europe/Rome')).toBe(
      Date.UTC(2026, 2, 29, 1, 30),
    );
  });
  it('TZID di Windows, IANA in testo libero, sconosciuti', () => {
    expect(resolveTZID('Europe/Rome')).toBe('Europe/Rome');
    expect(resolveTZID('W. Europe Standard Time')).toBe('Europe/Berlin');
    expect(resolveTZID('/freeassociation.sourceforge.net/Europe/Rome')).toBe('Europe/Rome');
    expect(resolveTZID('Fuso inventato')).toBeNull();
  });
});

describe('RRULE', () => {
  it('settimanale su più giorni, con intervallo e COUNT', () => {
    expect(days('FREQ=WEEKLY;BYDAY=MO,WE;COUNT=5', '2026-12-07')).toEqual([
      '2026-12-07',
      '2026-12-09',
      '2026-12-14',
      '2026-12-16',
      '2026-12-21',
    ]);
    expect(days('FREQ=WEEKLY;INTERVAL=2;COUNT=3', '2026-12-09')).toEqual([
      '2026-12-09',
      '2026-12-23',
      '2027-01-06',
    ]);
  });
  it('mensile: secondo martedì, ultimo venerdì, giorno 31 (salta i mesi corti), ultimo giorno lavorativo', () => {
    expect(days('FREQ=MONTHLY;BYDAY=2TU;COUNT=3', '2026-01-13')).toEqual([
      '2026-01-13',
      '2026-02-10',
      '2026-03-10',
    ]);
    expect(days('FREQ=MONTHLY;BYDAY=-1FR;COUNT=2', '2026-01-30')).toEqual(['2026-01-30', '2026-02-27']);
    expect(days('FREQ=MONTHLY;COUNT=3', '2026-01-31')).toEqual(['2026-01-31', '2026-03-31', '2026-05-31']);
    expect(days('FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1;COUNT=2', '2026-01-30')).toEqual([
      '2026-01-30',
      '2026-02-27',
    ]);
    expect(days('FREQ=MONTHLY;BYMONTHDAY=-1;COUNT=2', '2026-01-31')).toEqual(['2026-01-31', '2026-02-28']);
  });
  it('annuale: compleanno il 29 febbraio, festa il 4° giovedì di novembre', () => {
    expect(days('FREQ=YEARLY;COUNT=2', '2024-02-29')).toEqual(['2024-02-29', '2028-02-29']);
    expect(days('FREQ=YEARLY;BYMONTH=11;BYDAY=4TH;COUNT=2', '2026-11-26')).toEqual([
      '2026-11-26',
      '2027-11-25',
    ]);
  });
  it('giornaliero con BYDAY e la finestra che ferma l’espansione', () => {
    const r = parseRRule('FREQ=DAILY;BYDAY=SA,SU')!;
    const stop = dayNum({ y: 2026, m: 12, d: 20 });
    const out = [...expandDays(r, { y: 2026, m: 12, d: 12 }, (d) => d > stop)].map(iso);
    expect(out).toEqual(['2026-12-12', '2026-12-13', '2026-12-19', '2026-12-20']);
  });
});

describe('lettura di un calendario esterno', () => {
  it('evento in un fuso diverso: stesso istante, ora locale corretta anche dopo il cambio d’ora americano', () => {
    const r = parseExternalICS(
      cal(`
BEGIN:VEVENT
UID:call
DTSTART;TZID=America/New_York:20260302T090000
DTEND;TZID=America/New_York:20260302T100000
RRULE:FREQ=WEEKLY;COUNT=3
SUMMARY:Chiamata con New York
END:VEVENT`),
      Date.UTC(2026, 2, 1),
    );
    expect(r.name).toBe('Scuola');
    const starts = r.events.map((e) => e.start);
    // 2 e 9 marzo: EST (−5); 16 marzo: EDT (−4) → alle 13:00 UTC invece che alle 14:00
    expect(starts).toEqual([Date.UTC(2026, 2, 2, 14), Date.UTC(2026, 2, 9, 13), Date.UTC(2026, 2, 16, 13)]);
    expect(r.events.every((e) => !e.allDay && e.end - e.start === H)).toBe(true);
  });

  it('ricorrenza a Roma attraverso l’ora legale: resta alle 9 «da muro»', () => {
    const r = parseExternalICS(
      cal(`
BEGIN:VEVENT
UID:yoga
DTSTART;TZID=Europe/Rome:20260323T090000
DURATION:PT1H
RRULE:FREQ=WEEKLY;UNTIL=20260406T080000Z
EXDATE;TZID=Europe/Rome:20260330T090000
SUMMARY:Yoga
END:VEVENT`),
      Date.UTC(2026, 2, 1),
    );
    expect(r.events.map((e) => e.start)).toEqual([Date.UTC(2026, 2, 23, 8), Date.UTC(2026, 3, 6, 7)]);
  });

  it('eventi di un giorno intero, occorrenze modificate e annullate, UTC e durata', () => {
    const r = parseExternalICS(
      cal(`
BEGIN:VEVENT
UID:ferie
DTSTART;VALUE=DATE:20261224
DTEND;VALUE=DATE:20261227
SUMMARY:Vacanze
END:VEVENT
BEGIN:VEVENT
UID:corso
DTSTART:20261201T170000Z
DTEND:20261201T180000Z
RRULE:FREQ=WEEKLY;COUNT=3
SUMMARY:Corso
END:VEVENT
BEGIN:VEVENT
UID:corso
RECURRENCE-ID:20261208T170000Z
DTSTART:20261208T190000Z
DTEND:20261208T200000Z
SUMMARY:Corso (spostato)
END:VEVENT
BEGIN:VEVENT
UID:corso
RECURRENCE-ID:20261215T170000Z
STATUS:CANCELLED
DTSTART:20261215T170000Z
END:VEVENT`),
      NOW,
    );
    const ferie = r.events.find((e) => e.uid === 'ferie')!;
    expect(ferie).toMatchObject({ allDay: true, start: '2026-12-24', end: '2026-12-27' });
    const corso = r.events.filter((e) => e.uid === 'corso');
    expect(corso.map((e) => e.title)).toEqual(['Corso', 'Corso (spostato)']);
    expect(corso[1]!.start).toBe(Date.UTC(2026, 11, 8, 19));
  });

  it('finestra: niente del passato remoto, niente oltre due anni; una serie infinita resta limitata', () => {
    const r = parseExternalICS(
      cal(`
BEGIN:VEVENT
UID:vecchio
DTSTART:20100101T100000Z
SUMMARY:Molto vecchio
END:VEVENT
BEGIN:VEVENT
UID:sempre
DTSTART:20200101T100000Z
DTEND:20200101T110000Z
RRULE:FREQ=DAILY
SUMMARY:Ogni giorno
END:VEVENT`),
      NOW,
    );
    expect(r.events.some((e) => e.uid === 'vecchio')).toBe(false);
    const n = r.events.filter((e) => e.uid === 'sempre').length;
    expect(n).toBeGreaterThan(1000);
    expect(n).toBeLessThanOrEqual(366 + 731);
  });

  it('TZID sconosciuto: segnalato e trattato come ora locale', () => {
    const r = parseExternalICS(
      cal(`
BEGIN:VEVENT
UID:x
DTSTART;TZID=Fuso inventato:20261210T100000
SUMMARY:X
END:VEVENT`),
      NOW,
    );
    expect(r.unknownZones).toEqual(['Fuso inventato']);
    expect(r.events[0]!.start).toBe(new Date(2026, 11, 10, 10).getTime());
  });

  it('occorrenze per la vista: ora locale del dispositivo, marcatore esterno, nascoste e calendari spenti esclusi', () => {
    const parsed = parseExternalICS(
      cal(`
BEGIN:VEVENT
UID:a
DTSTART:20261210T100000Z
DTEND:20261210T110000Z
SUMMARY:A
END:VEVENT
BEGIN:VEVENT
UID:b
DTSTART;VALUE=DATE:20261210
SUMMARY:B
END:VEVENT`),
      NOW,
    );
    const c: ExtCalendar = {
      id: 'k',
      name: 'Scuola',
      color: 'verde-3',
      visible: true,
      source: { kind: 'file', fileName: 's.ics' },
      events: parsed.events,
      hidden: [],
      createdAt: 1,
      updatedAt: 1,
    };
    const occ = extOccurrences([c], '2026-12-10', '2026-12-10');
    expect(occ).toHaveLength(2);
    const a = occ.find((o) => o.title === 'A')!;
    expect(a.start).toBe(fromInstant(Date.UTC(2026, 11, 10, 10)));
    expect(a.external).toMatchObject({ calendarName: 'Scuola', allDay: false });
    expect(occ.find((o) => o.title === 'B')!.external!.allDay).toBe(true);
    expect(extOccurrences([{ ...c, hidden: [a.external!.key] }], '2026-12-10', '2026-12-10')).toHaveLength(1);
    expect(extOccurrences([{ ...c, visible: false }], '2026-12-10', '2026-12-10')).toHaveLength(0);
  });

  it('indirizzi e scadenze delle sottoscrizioni', () => {
    expect(normalizeFeedUrl('webcal://example.com/a.ics')).toBe('https://example.com/a.ics');
    expect(normalizeFeedUrl('ftp://x')).toBeNull();
    expect(normalizeFeedUrl('non un indirizzo')).toBeNull();
    const base = {
      id: 'k',
      name: 'x',
      color: 'blu-3',
      visible: true,
      events: [],
      hidden: [],
      createdAt: 1,
      updatedAt: 1,
    };
    const url = { kind: 'url' as const, url: 'https://e.com/a.ics', refreshHours: 6 };
    expect(isDue({ ...base, source: url }, NOW)).toBe(true);
    expect(isDue({ ...base, source: url, lastSync: NOW - 5 * H }, NOW)).toBe(false);
    expect(isDue({ ...base, source: url, lastSync: NOW - 7 * H }, NOW)).toBe(true);
    expect(isDue({ ...base, source: { ...url, refreshHours: 0 } }, NOW)).toBe(false);
    expect(isDue({ ...base, source: { kind: 'file', fileName: 'a' } }, NOW)).toBe(false);
  });
});
