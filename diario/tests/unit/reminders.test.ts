import { describe, expect, it } from 'vitest';
import { EventIndex } from '../../src/model/recurrence';
import {
  planCounters,
  planMemories,
  planReminders,
  planWriting,
  stableId,
  weekdayMon0,
} from '../../src/platform/reminders';
import { defaultSettings, withDefaults } from '../../src/model/settings';
import type { CalEvent } from '../../src/model/types';

const texts = {
  body: (t: string) => `Alle ${t}`,
  bodyDayBefore: (t: string) => `Domani alle ${t}`,
  fallbackTitle: 'Impegno',
};
const ev = (p: Partial<CalEvent>): CalEvent => ({
  id: 'e',
  title: 'Yoga',
  note: '',
  start: '2026-12-01T18:00',
  end: '2026-12-01T19:00',
  categoryId: null,
  reminders: [10],
  createdAt: 0,
  updatedAt: 0,
  ...p,
});
const at = (s: string) => new Date(s).getTime();

describe('promemoria (bug 3)', () => {
  it('include le ricorrenze e i giorni futuri, non solo gli impegni di oggi', () => {
    const idx = new EventIndex([ev({ rule: { freq: 'weekly', interval: 1 } })]);
    const now = at('2026-12-05T12:00');
    const p = planReminders(idx, now, texts);
    // martedì 1/12 settimanale: 8/12, 15/12, ... per 60 giorni → 9 occorrenze
    expect(p.length).toBe(9);
    expect(new Date(p[0]!.at).toString()).toContain('Dec 08 2026 17:50');
    expect(p[0]!.body).toBe('Alle 18:00');
  });
  it('promemoria multipli e «il giorno prima»', () => {
    const idx = new EventIndex([
      ev({ start: '2026-12-10T09:00', end: '2026-12-10T10:00', reminders: [10, 60, 1440] }),
    ]);
    const p = planReminders(idx, at('2026-12-05T12:00'), texts);
    expect(p.map((x) => x.body)).toEqual(['Domani alle 09:00', 'Alle 09:00', 'Alle 09:00']);
  });
  it('salta le eccezioni e i promemoria già passati', () => {
    const idx = new EventIndex([
      ev({
        start: '2026-12-05T12:05',
        end: '2026-12-05T13:00',
        rule: { freq: 'daily', interval: 1, until: '2026-12-07' },
        exceptions: { '2026-12-06': { skip: true } },
      }),
    ]);
    const p = planReminders(idx, at('2026-12-05T12:00'), texts);
    expect(p.map((x) => x.date)).toEqual(['2026-12-07']); // oggi 11:55 è passato, il 6 è saltato
  });
  it('id stabili per ricalcoli successivi', () => {
    expect(stableId('a|2026-12-05|10')).toBe(stableId('a|2026-12-05|10'));
    expect(stableId('a|2026-12-05|10')).not.toBe(stableId('a|2026-12-05|60'));
    expect(stableId('x')).toBeGreaterThanOrEqual(0);
  });
  it('ricordi solo nei giorni con date passate', () => {
    const p = planMemories(
      new Set(['2024-12-06', '2025-12-06', '2026-12-06', '2025-01-01']),
      at('2026-12-05T12:00'),
      '20:00',
      { title: 'T', body: (n) => `${n}` },
    );
    expect(p.find((x) => x.date === '2026-12-06')!.body).toBe('2');
    expect(p.find((x) => x.date === '2027-01-01')!.body).toBe('1');
  });
});

describe('notifiche della seconda mandata (punto 5)', () => {
  const tx = { title: 'T', body: 'B' };
  it('lunedì = 0', () => {
    expect(weekdayMon0('2026-12-07')).toBe(0); // lunedì
    expect(weekdayMon0('2026-12-13')).toBe(6); // domenica
  });
  it('scrivere: solo nei giorni scelti, all’ora scelta, e salta oggi se hai già scritto', () => {
    const now = at('2026-12-07T08:00'); // lunedì
    const p = planWriting(now, '21:30', [0, 2], false, tx, 13);
    expect(p.map((x) => x.date)).toEqual(['2026-12-07', '2026-12-09', '2026-12-14', '2026-12-16']);
    expect(new Date(p[0]!.at).getHours()).toBe(21);
    expect(p[0]!.local).toBe('2026-12-07T21:30');
    expect(p.every((x) => x.kind === 'writing')).toBe(true);
    const done = planWriting(now, '21:30', [0, 2], true, tx, 13);
    expect(done[0]!.date).toBe('2026-12-09');
    // id stabili e diversi da quelli dei contatori dello stesso giorno
    expect(planWriting(now + 60_000, '21:30', [0, 2], false, tx, 13)[0]!.id).toBe(p[0]!.id);
    expect(planCounters(now, '21:30', false, tx, 1)[0]!.id).not.toBe(p[0]!.id);
  });
  it('scrivere: l’ora già passata oggi non si programma', () => {
    const p = planWriting(at('2026-12-07T22:00'), '21:30', [0, 1, 2, 3, 4, 5, 6], false, tx, 2);
    expect(p.map((x) => x.date)).toEqual(['2026-12-08', '2026-12-09']);
  });
  it('contatori: un avviso al giorno; oggi salta se è già stato segnato qualcosa', () => {
    const now = at('2026-12-07T08:00');
    const p = planCounters(now, '22:00', false, tx, 3);
    expect(p.map((x) => x.date)).toEqual(['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10']);
    expect(new Set(p.map((x) => x.date)).size).toBe(p.length);
    expect(planCounters(now, '22:00', true, tx, 3)[0]!.date).toBe('2026-12-08');
  });
  it('ricordi: mai più di una notifica al giorno', () => {
    const dates = new Set(['2020-12-07', '2021-12-07', '2022-12-07', '2023-12-08']);
    const p = planMemories(dates, at('2026-12-07T08:00'), '09:00', { title: 'T', body: (n) => String(n) }, 5);
    expect(p.map((x) => x.date)).toEqual(['2026-12-07', '2026-12-08']);
    expect(p[0]!.body).toBe('3');
  });
  it('impostazioni: valori predefiniti spenti, orari e giorni ripuliti', () => {
    const d = defaultSettings(0);
    expect([d.writeReminder, d.counterReminder, d.remindersEnabled, d.memoriesNotification]).toEqual([
      false,
      false,
      false,
      false,
    ]);
    const s = withDefaults(
      { writeReminderTime: '25:00', writeReminderDays: [6, 1, 1, 9, -1], counterReminderTime: '23:15' },
      0,
    );
    expect(s.writeReminderTime).toBe(d.writeReminderTime);
    expect(s.writeReminderDays).toEqual([1, 6]);
    expect(s.counterReminderTime).toBe('23:15');
    // impostazioni della prima mandata senza i campi nuovi
    expect(withDefaults({ remindersEnabled: true } as never, 0).writeReminderDays).toHaveLength(7);
  });
});
