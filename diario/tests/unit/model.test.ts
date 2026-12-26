import { describe, expect, it } from 'vitest';
import { addDays, daysBetween, makeDT, minutesBetween, weekdayMon0 } from '../../src/model/dates';
import { continueList, parseBlocks, toggleBold, toggleLinePrefix } from '../../src/model/format';
import { parseQuickAdd } from '../../src/model/quickadd';
import {
  EventIndex,
  deleteOccurrence,
  editOccurrence,
  layoutLanes,
  occurrencesBetween,
  seriesDatesBetween,
} from '../../src/model/recurrence';
import { hashtagAtCursor, hashtagsIn, hasWholeWord, normalize, wordCount } from '../../src/model/text';
import type { CalEvent } from '../../src/model/types';

const ev = (p: Partial<CalEvent>): CalEvent => ({
  id: 'e1',
  title: 'Lezione',
  note: '',
  start: '2024-01-08T10:00',
  end: '2024-01-08T12:00',
  categoryId: null,
  reminders: [],
  createdAt: 0,
  updatedAt: 0,
  ...p,
});
let n = 0;
const id = () => 'new' + n++;

describe('date', () => {
  it('somma giorni attraverso l’ora legale', () => {
    expect(addDays('2024-03-30', 1)).toBe('2024-03-31');
    expect(addDays('2024-03-31', 1)).toBe('2024-04-01');
    expect(addDays('2024-10-27', 1)).toBe('2024-10-28');
    expect(daysBetween('2024-01-01', '2025-01-01')).toBe(366);
  });
  it('orari oltre la mezzanotte', () => {
    expect(makeDT('2024-01-01', 1440)).toBe('2024-01-02T00:00');
    expect(makeDT('2024-01-01', 1500)).toBe('2024-01-02T01:00');
    expect(minutesBetween('2024-01-01T22:00', '2024-01-02T02:00')).toBe(240);
    expect(weekdayMon0('2024-01-08')).toBe(0);
  });
});

describe('ricorrenze', () => {
  it('settimanale con intervallo e fine (E7)', () => {
    const e = ev({ rule: { freq: 'weekly', interval: 2, until: '2024-02-20' } });
    expect(seriesDatesBetween(e, '2024-01-01', '2024-03-31')).toEqual([
      '2024-01-08',
      '2024-01-22',
      '2024-02-05',
      '2024-02-19',
    ]);
  });
  it('mensile il 31 salta i mesi corti', () => {
    const e = ev({
      start: '2024-01-31T08:00',
      end: '2024-01-31T08:15',
      rule: { freq: 'monthly', interval: 1 },
    });
    expect(seriesDatesBetween(e, '2024-01-01', '2024-06-30')).toEqual([
      '2024-01-31',
      '2024-03-31',
      '2024-05-31',
    ]);
  });
  it('annuale il 29 febbraio solo negli anni bisestili', () => {
    const e = ev({
      start: '2024-02-29T20:00',
      end: '2024-03-01T00:00',
      rule: { freq: 'yearly', interval: 1 },
    });
    expect(seriesDatesBetween(e, '2024-01-01', '2032-12-31')).toEqual([
      '2024-02-29',
      '2028-02-29',
      '2032-02-29',
    ]);
  });
  it('giornaliera su intervalli lunghi è efficiente', () => {
    const e = ev({
      start: '2000-01-01T07:00',
      end: '2000-01-01T08:00',
      rule: { freq: 'daily', interval: 3 },
    });
    const t = performance.now();
    const dates = seriesDatesBetween(e, '2030-01-01', '2030-01-10');
    expect(performance.now() - t).toBeLessThan(20);
    expect(dates.length).toBeGreaterThanOrEqual(3);
  });
  it('impegno che attraversa la mezzanotte compare in entrambi i giorni (bug 13)', () => {
    const e = ev({ start: '2024-05-10T22:00', end: '2024-05-11T02:00' });
    const idx = new EventIndex([e]);
    expect(idx.on('2024-05-10')).toHaveLength(1);
    expect(idx.on('2024-05-11')).toHaveLength(1);
    expect(idx.on('2024-05-12')).toHaveLength(0);
    // la fine esatta a mezzanotte non tocca il giorno dopo
    const f = ev({ id: 'f', start: '2024-05-10T20:00', end: '2024-05-11T00:00' });
    expect(new EventIndex([f]).on('2024-05-11')).toHaveLength(0);
  });
  it('vista giorno e vista settimana coincidono (bug 4)', () => {
    const e = ev({ rule: { freq: 'weekly', interval: 1 } });
    const idx = new EventIndex([e]);
    const week = idx.between('2024-02-05', '2024-02-11');
    const day = idx.on('2024-02-05');
    expect(day).toHaveLength(1);
    expect(week.filter((o) => o.start.startsWith('2024-02-05'))).toEqual(day);
  });
  it('modifica «solo questa» non sposta la serie (A5, bug 6)', () => {
    const e = ev({ rule: { freq: 'weekly', interval: 1 } });
    const r = editOccurrence(
      e,
      '2024-01-15',
      { start: '2024-01-16T09:00', end: '2024-01-16T10:00', title: 'Spostata' },
      'this',
      1,
      id,
    );
    const idx = new EventIndex(r.put);
    expect(idx.on('2024-01-15')).toHaveLength(0);
    expect(idx.on('2024-01-16')[0]).toMatchObject({ title: 'Spostata', start: '2024-01-16T09:00' });
    expect(idx.on('2024-01-08')[0]).toMatchObject({ title: 'Lezione', start: '2024-01-08T10:00' });
    expect(idx.on('2024-01-22')[0]!.start).toBe('2024-01-22T10:00');
  });
  it('modifica «questa e le successive» divide la serie', () => {
    const e = ev({ rule: { freq: 'weekly', interval: 1 }, exceptions: { '2024-01-29': { skip: true } } });
    const r = editOccurrence(
      e,
      '2024-01-22',
      { start: '2024-01-22T14:00', end: '2024-01-22T15:00', title: 'Nuovo orario' },
      'following',
      1,
      id,
    );
    expect(r.put).toHaveLength(2);
    const [old, neu] = r.put as [CalEvent, CalEvent];
    expect(old.rule!.until).toBe('2024-01-21');
    expect(neu.start).toBe('2024-01-22T14:00');
    expect(neu.seriesOf).toBe('e1');
    expect(neu.exceptions).toEqual({ '2024-01-29': { skip: true } });
    const idx = new EventIndex(r.put);
    expect(idx.on('2024-01-15')[0]!.title).toBe('Lezione');
    expect(idx.on('2024-01-22')[0]!.title).toBe('Nuovo orario');
    expect(idx.on('2024-01-29')).toHaveLength(0);
    expect(idx.on('2024-02-05')[0]!.start).toBe('2024-02-05T14:00');
  });
  it('modifica di tutta la serie sposta gli orari dello stesso scarto', () => {
    const e = ev({ rule: { freq: 'daily', interval: 1 } });
    const r = editOccurrence(
      e,
      '2024-01-10',
      { start: '2024-01-10T11:00', end: '2024-01-10T13:30' },
      'all',
      1,
      id,
    );
    expect(r.put[0]).toMatchObject({ start: '2024-01-08T11:00', end: '2024-01-08T13:30' });
  });
  it('eliminazione di una sola occorrenza o delle successive', () => {
    const e = ev({ rule: { freq: 'daily', interval: 1 } });
    const one = deleteOccurrence(e, '2024-01-10', 'this', 1);
    expect(new EventIndex(one.put).on('2024-01-10')).toHaveLength(0);
    expect(new EventIndex(one.put).on('2024-01-11')).toHaveLength(1);
    const fol = deleteOccurrence(e, '2024-01-10', 'following', 1);
    expect(new EventIndex(fol.put).on('2024-01-09')).toHaveLength(1);
    expect(new EventIndex(fol.put).on('2024-01-10')).toHaveLength(0);
    expect(deleteOccurrence(e, '2024-01-08', 'following', 1).remove).toEqual(['e1']);
  });
  it('eccezione spostata in un altro giorno compare nel nuovo giorno', () => {
    const e = ev({
      rule: { freq: 'weekly', interval: 1 },
      exceptions: { '2024-01-15': { override: { start: '2024-01-18T10:00', end: '2024-01-18T11:00' } } },
    });
    expect(occurrencesBetween(e, '2024-01-18', '2024-01-18')).toHaveLength(1);
  });
  it('colonne per impegni sovrapposti', () => {
    const r = layoutLanes([
      { s: 0, e: 60 },
      { s: 30, e: 90 },
      { s: 120, e: 180 },
    ]);
    expect(r.map((x) => [x.lane, x.lanes])).toEqual([
      [0, 2],
      [1, 2],
      [0, 1],
    ]);
  });
});

describe('testo', () => {
  it('normalizza accenti e maiuscole (C8)', () => {
    expect(normalize('Perché CITTÀ')).toBe('perche citta');
  });
  it('parole intere (bug 10)', () => {
    expect(hasWholeWord('Corsa al parco', 'corsa')).toBe(true);
    expect(hasWholeWord('Strada percorsa', 'corsa')).toBe(false);
    expect(hasWholeWord('soccorsa', 'corsa')).toBe(false);
  });
  it('hashtag e conteggio parole', () => {
    expect(hashtagsIn('Oggi #Mare e #mare, poi #città')).toEqual(['#mare', '#città']);
    expect(wordCount("**Ciao** mondo, l'altro giorno")).toBe(4);
    expect(hashtagAtCursor('vado al #ma', 11)).toEqual({ start: 8, prefix: '#ma' });
    expect(hashtagAtCursor('vado al ma', 10)).toBeNull();
  });
});

describe('formattazione (C1)', () => {
  it('blocchi', () => {
    const b = parseBlocks('Ciao **tu**\n- uno\n- due\n> citazione\n1. primo');
    expect(b.map((x) => x.type)).toEqual(['p', 'ul', 'quote', 'ol']);
    expect(b[0]).toEqual({
      type: 'p',
      inline: [
        { text: 'Ciao ', bold: false },
        { text: 'tu', bold: true },
      ],
    });
  });
  it('grassetto e elenchi', () => {
    expect(toggleBold('ciao mondo', 5, 10).text).toBe('ciao **mondo**');
    expect(toggleBold('ciao **mondo**', 7, 12).text).toBe('ciao mondo');
    expect(toggleLinePrefix('a\nb', 0, 3, 'ul').text).toBe('- a\n- b');
    expect(toggleLinePrefix('- a\n- b', 0, 7, 'ul').text).toBe('a\nb');
    expect(continueList('- uno', 5)!.text).toBe('- uno\n- ');
    expect(continueList('- uno\n- ', 8)!.text).toBe('- uno\n');
    expect(continueList('1. uno', 6)!.text).toBe('1. uno\n2. ');
  });
});

describe('inserimento rapido (E3)', () => {
  const today = '2026-12-05'; // sabato
  it('«lezione di cinese martedì 10-12»', () => {
    const r = parseQuickAdd('lezione di cinese martedì 10-12', today)!;
    expect(r).toMatchObject({
      title: 'lezione di cinese',
      start: '2026-12-08T10:00',
      end: '2026-12-08T12:00',
    });
  });
  it('domani alle 15, durata predefinita', () => {
    expect(parseQuickAdd('Dentista domani alle 15', today)).toMatchObject({
      title: 'Dentista',
      start: '2026-12-06T15:00',
      end: '2026-12-06T16:00',
    });
  });
  it('data numerica e orario con minuti', () => {
    expect(parseQuickAdd('Riunione 12/1 9:30-11', today)).toMatchObject({
      title: 'Riunione',
      start: '2027-01-12T09:30',
      end: '2027-01-12T11:00',
    });
  });
  it('ricorrenza «ogni lunedì»', () => {
    const r = parseQuickAdd('Corsa ogni lunedì 7-8', today)!;
    expect(r.rule).toEqual({ freq: 'weekly', interval: 1 });
    expect(r.start).toBe('2026-12-07T07:00');
    expect(r.title).toBe('Corsa');
  });
  it('mese in lettere e oltre la mezzanotte', () => {
    expect(parseQuickAdd('Festa 31 dicembre 22-2', today)).toMatchObject({
      start: '2026-12-31T22:00',
      end: '2027-01-01T02:00',
    });
  });
  it('inglese', () => {
    expect(parseQuickAdd('Gym tomorrow at 18:30', today)).toMatchObject({
      title: 'Gym',
      start: '2026-12-06T18:30',
    });
  });
  it('testo senza data né ora', () => {
    expect(parseQuickAdd('comprare il pane', today)).toBeNull();
  });
});
