import { describe, expect, it } from 'vitest';
import { addDays } from '../../src/model/dates';
import { parseICS, toICS, icsToEvents } from '../../src/model/ics';
import { EventIndex } from '../../src/model/recurrence';
import { SearchIndex, highlight } from '../../src/model/search';
import { categoryStats, movingAverage, moodByWeather, shiftYear, yearMap } from '../../src/model/stats';
import type { CalEvent, Day, Note, WeatherCode } from '../../src/model/types';
import { WEATHER_CODES } from '../../src/model/types';

const WORDS =
  'casa lavoro mare città perché amici libro musica pioggia sole treno caffè cinese corsa montagna'.split(
    ' ',
  );

function generate(nDays: number) {
  const days: Day[] = [];
  const notes: Note[] = [];
  let k = '2012-01-01';
  for (let i = 0; i < nDays; i++, k = addDays(k, 1)) {
    days.push({
      date: k,
      mood: ((i % 5) + 1) as 1,
      weather: { code: WEATHER_CODES[i % 8] as WeatherCode },
      schema: 5,
      createdAt: 0,
      updatedAt: 0,
    });
    const text =
      Array.from({ length: 80 }, (_, j) => WORDS[(i * 7 + j * 3) % WORDS.length]).join(' ') +
      (i % 50 === 0 ? ' #viaggio' : '') +
      '\nSecondo paragrafo ' +
      i;
    notes.push({ id: 'n' + i, date: k, kind: 'free', text, createdAt: 0, updatedAt: 0 });
    if (i % 3 === 0)
      notes.push({
        id: 'd' + i,
        date: k,
        kind: 'dream',
        text: 'Sogno numero ' + i + ' con il Perché',
        createdAt: 0,
        updatedAt: 0,
      });
  }
  return { days, notes };
}

describe('ricerca', () => {
  const { days, notes } = generate(5000);
  const idx = new SearchIndex();
  days.forEach((d) => idx.setDay(d));
  notes.forEach((n) => idx.setNote(n));
  const ev: CalEvent = {
    id: 'e',
    title: 'Lezione di Cinese',
    note: 'Aula Perù',
    start: '2020-02-02T10:00',
    end: '2020-02-02T11:00',
    categoryId: 'c1',
    reminders: [],
    createdAt: 0,
    updatedAt: 0,
  };
  idx.setEvent(ev);

  it('5.000 giorni in meno di 200 ms', () => {
    const queries = ['città', 'CITTA', 'perche mare', '#viaggio', 'zzz-nessuno', 'secondo paragrafo 4999'];
    for (const text of queries) {
      const t = performance.now();
      idx.search({ text });
      const dt = performance.now() - t;
      expect(dt).toBeLessThan(200);
    }
    // con filtri
    const t = performance.now();
    idx.search({ text: 'mare', moods: [4, 5], weather: ['rain'], from: '2015-01-01', to: '2020-12-31' });
    expect(performance.now() - t).toBeLessThan(200);
  });

  it('indifferente ad accenti e maiuscole (C8)', () => {
    const a = idx.search({ text: 'perche' }).total;
    const b = idx.search({ text: 'PERCHÉ' }).total;
    expect(a).toBeGreaterThan(0);
    expect(a).toBe(b);
  });

  it('cerca nei titoli e nelle note degli impegni (C7)', () => {
    const r = idx.search({ text: 'cinese aula peru' });
    expect(r.hits.some((h) => h.source.type === 'event')).toBe(true);
  });

  it('hashtag esatto', () => {
    const r = idx.search({ text: '#viaggio' });
    expect(r.days).toHaveLength(100);
  });

  it('filtri umore, meteo, intervallo, tipo (C6)', () => {
    const r = idx.search({ text: 'sogno', moods: [1], kinds: ['dream'] });
    expect(r.total).toBeGreaterThan(0);
    for (const h of r.hits) expect(days.find((d) => d.date === h.date)!.mood).toBe(1);
    const r2 = idx.search({ text: '', from: '2012-01-01', to: '2012-01-31', weather: ['sun'] });
    expect(r2.days.length).toBe(4);
  });

  it('conteggio hashtag (C5)', () => {
    expect(idx.hashtagCounts()[0]).toEqual({ tag: '#viaggio', count: 100 });
  });

  it('aggiornamento mirato: modificare una nota aggiorna solo quella', () => {
    const before = idx.search({ text: 'unicorno' }).total;
    idx.setNote({ ...notes[0]!, text: 'Un unicorno' });
    expect(idx.search({ text: 'unicorno' }).total).toBe(before + 1);
    idx.removeSource('note', notes[0]!.id);
    expect(idx.search({ text: 'unicorno' }).total).toBe(before);
  });

  it('evidenziazione con accenti originali', () => {
    expect(highlight('La città è bella', 'citta')).toEqual([
      { text: 'La ', mark: false },
      { text: 'città', mark: true },
      { text: ' è bella', mark: false },
    ]);
  });
});

describe('statistiche', () => {
  it('per categoria, non per parola nel titolo (D6)', () => {
    const e = (id: string, cat: string | null, s: string, en: string): CalEvent => ({
      id,
      title: 'percorsa',
      note: '',
      start: s,
      end: en,
      categoryId: cat,
      reminders: [],
      createdAt: 0,
      updatedAt: 0,
    });
    const idx = new EventIndex([
      e('1', 'run', '2024-01-01T07:00', '2024-01-01T08:00'),
      { ...e('2', 'work', '2024-01-01T09:00', '2024-01-01T17:00'), rule: { freq: 'daily', interval: 1 } },
      e('3', null, '2024-01-02T22:00', '2024-01-03T01:00'),
    ]);
    const cats = [
      { id: 'run', name: 'Corsa', color: '#7aa55a', order: 0, createdAt: 0, updatedAt: 0 },
      { id: 'work', name: 'Lavoro', color: '#c4704f', order: 1, createdAt: 0, updatedAt: 0 },
    ];
    const s = categoryStats(idx, cats, '2024-01-01', '2024-01-03', 'Senza categoria');
    expect(s.find((x) => x.name === 'Lavoro')).toMatchObject({ count: 3, minutes: 1440 });
    expect(s.find((x) => x.name === 'Corsa')).toMatchObject({ count: 1, minutes: 60 });
    expect(s.find((x) => x.categoryId === null)).toMatchObject({ count: 1, minutes: 180 });
  });

  it('media mobile, mappa dell’anno, umore per meteo', () => {
    const series = [5, null, 1, 3, 3, 3, 3, 3, 3].map((m, i) => ({
      date: addDays('2024-01-01', i),
      mood: m,
    }));
    const ma = movingAverage(series, 3);
    expect(ma[0]!.avg).toBe(5);
    expect(ma[2]!.avg).toBe(3);
    expect(ma[3]!.avg).toBe(2);
    expect(yearMap(2024, new Map())).toHaveLength(366);
    const days: Day[] = [1, 2, 3].map((i) => ({
      date: '2024-01-0' + i,
      mood: 5,
      weather: { code: 'sun' },
      schema: 5,
      createdAt: 0,
      updatedAt: 0,
    }));
    expect(moodByWeather(days)).toEqual([{ code: 'sun', avg: 5, n: 3 }]);
    expect(shiftYear('2024-02-29', -1)).toBe('2023-02-28');
  });
});

describe('ICS (E4)', () => {
  it('andata e ritorno con ricorrenza, eccezioni e promemoria', () => {
    const e: CalEvent = {
      id: 'x1',
      title: 'Lezione, cinese; base',
      note: 'riga 1\nriga 2',
      start: '2024-01-08T10:00',
      end: '2024-01-08T12:00',
      categoryId: 'c',
      rule: { freq: 'weekly', interval: 2, until: '2024-06-30' },
      exceptions: {
        '2024-01-22': { skip: true },
        '2024-02-05': { override: { start: '2024-02-06T10:00', end: '2024-02-06T12:00', title: 'Spostata' } },
      },
      reminders: [10, 60],
      createdAt: 0,
      updatedAt: 0,
    };
    const ics = toICS([e], new Map([['c', 'Studio']]));
    expect(ics).toContain('RRULE:FREQ=WEEKLY;INTERVAL=2;UNTIL=20240630T235900');
    const parsed = parseICS(ics);
    expect(parsed).toHaveLength(2);
    let n = 0;
    const back = icsToEvents(
      parsed,
      (name) => (name === 'Studio' ? 'c' : null),
      () => 'id' + n++,
    );
    expect(back).toHaveLength(1);
    expect(back[0]).toMatchObject({
      title: e.title,
      note: e.note,
      start: e.start,
      end: e.end,
      rule: e.rule,
      categoryId: 'c',
      reminders: [10, 60],
    });
    expect(back[0]!.exceptions!['2024-01-22']).toEqual({ skip: true });
    expect(back[0]!.exceptions!['2024-02-05']).toEqual({
      override: { start: '2024-02-06T10:00', end: '2024-02-06T12:00', title: 'Spostata' },
    });
  });
  it('legge orari UTC e giornate intere', () => {
    const ics =
      'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:a\r\nDTSTART;VALUE=DATE:20240301\r\nDTEND;VALUE=DATE:20240302\r\nSUMMARY:Gita\r\nEND:VEVENT\r\nEND:VCALENDAR';
    const p = parseICS(ics);
    expect(p[0]).toMatchObject({ start: '2024-03-01T00:00', end: '2024-03-02T00:00', title: 'Gita' });
  });
});
