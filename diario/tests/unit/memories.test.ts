import { describe, expect, it } from 'vitest';
import {
  memoryFromKey,
  pickMemories,
  sentencesOf,
  topWordDays,
  weekLastYear,
  type MemorySources,
} from '../../src/model/memories';
import type { Counter, Day, Note } from '../../src/model/types';

const day = (date: string, p: Partial<Day> = {}): Day => ({
  date,
  schema: 5,
  createdAt: 0,
  updatedAt: 0,
  ...p,
});
const note = (date: string, text: string, id = 'n-' + date): Note => ({
  id,
  date,
  kind: 'free',
  text,
  createdAt: 0,
  updatedAt: 0,
});
const counter: Counter = {
  id: 'c1',
  name: 'Caffè',
  icon: 'coffee',
  color: 'marrone-4',
  step: 1,
  unit: 'tazze',
  active: true,
  order: 0,
  createdAt: 0,
  updatedAt: 0,
};

function sources(p: {
  days?: Day[];
  notes?: Note[];
  photos?: Record<string, { id: string; thumbKey: string }[]>;
  events?: Record<string, { id: string; title: string; start: string }[]>;
  words?: Record<string, number>;
}): MemorySources {
  const days = new Map((p.days ?? []).map((d) => [d.date, d]));
  const dates = new Set([
    ...days.keys(),
    ...(p.notes ?? []).map((n) => n.date),
    ...Object.keys(p.photos ?? {}),
    ...Object.keys(p.events ?? {}),
  ]);
  return {
    dates,
    day: (d) => days.get(d),
    notes: (d) => (p.notes ?? []).filter((n) => n.date === d),
    photos: (d) => p.photos?.[d] ?? [],
    events: (d) => p.events?.[d] ?? [],
    counters: [counter],
    words: new Map(Object.entries(p.words ?? {})),
  };
}
const seq = (...v: number[]) => {
  let i = 0;
  return () => v[i++ % v.length]!;
};
const LONG = 'Oggi siamo andati al mare con la nonna e abbiamo mangiato il gelato.';

describe('ricordi dinamici (punto 4)', () => {
  it('frasi: tagliate, senza formattazione, né troppo corte né troppo lunghe', () => {
    expect(sentencesOf('**Ciao.** ' + LONG + ' Ok!')).toEqual([LONG]);
    expect(sentencesOf('')).toEqual([]);
  });

  it('settimana dell’anno scorso: da lunedì a domenica', () => {
    const w = weekLastYear('2026-12-09');
    expect(w).toHaveLength(7);
    expect(w).toContain('2025-12-09');
    expect(w[0]).toBe('2025-12-08'); // lunedì
  });

  it('giornate più scritte: 10% più alto con una soglia minima', () => {
    const words: Record<string, number> = {};
    for (let i = 1; i <= 20; i++) words[`2025-01-${String(i).padStart(2, '0')}`] = i * 20;
    const top = topWordDays(new Map(Object.entries(words)));
    expect([...top].sort()).toEqual(['2025-01-19', '2025-01-20']);
    expect(topWordDays(new Map([['2025-01-01', 40]])).size).toBe(0);
  });

  it('sceglie stessa data negli anni, un anno fa, un mese fa, settimana dell’anno scorso, uno a caso', () => {
    const src = sources({
      days: [
        day('2023-12-09', { mood: 5 }),
        day('2025-12-09', { weather: { code: 'snow' } }),
        day('2026-11-09', { mood: 2 }),
        day('2025-12-11', { mood: 4 }),
        day('2024-03-01', { mood: 3 }),
      ],
      notes: [note('2025-12-09', LONG)],
      photos: { '2023-12-09': [{ id: 'p1', thumbKey: 't1' }] },
    });
    const m = pickMemories('2026-12-09', src, { random: seq(0) });
    const by = (r: string) => m.filter((x) => x.reason === r);
    expect(by('yearAgo').map((x) => x.date)).toEqual(['2025-12-09']);
    expect(by('onThisDay').map((x) => [x.date, x.yearsAgo, x.kind])).toEqual([['2023-12-09', 3, 'photo']]);
    expect(by('monthAgo').map((x) => x.date)).toEqual(['2026-11-09']);
    expect(by('weekLastYear').map((x) => x.date)).toEqual(['2025-12-11']);
    expect(by('random').map((x) => x.date)).toEqual(['2024-03-01']);
    // varietà: un anno fa non ripete la foto, prende la frase
    expect(by('yearAgo')[0]!.kind).toBe('sentence');
    // mai date future né oggi
    expect(m.every((x) => x.date < '2026-12-09')).toBe(true);
  });

  it('filtri per tipo', () => {
    const src = sources({
      days: [day('2025-12-09', { mood: 5, weather: { code: 'sun' }, counters: { c1: 3 } })],
      notes: [note('2025-12-09', LONG)],
      events: { '2025-12-09': [{ id: 'e1', title: 'Dentista', start: '2025-12-09T15:00' }] },
    });
    const kinds = (k: Parameters<typeof pickMemories>[2]) =>
      pickMemories('2026-12-09', src, k).map((x) => x.kind);
    expect(kinds({ kinds: ['event'] })).toEqual(['event']);
    expect(kinds({ kinds: ['counter'] })).toEqual(['counter']);
    expect(kinds({ kinds: ['weather', 'mood'] })).toEqual(['mood']);
    expect(kinds({ kinds: ['photo'] })).toEqual([]);
    const ev = pickMemories('2026-12-09', src, { kinds: ['event'] })[0]!;
    expect(ev.kind === 'event' && ev.time).toBe('15:00');
  });

  it('ricordi fissati: sempre in testa, con lo stesso contenuto; spariscono se il contenuto non c’è più', () => {
    const two = 'Una seconda frase abbastanza lunga da essere ricordata.';
    const src = sources({ notes: [note('2024-05-05', LONG + ' ' + two)] });
    const key = 'sentence|2024-05-05|n-2024-05-05:1';
    const m = pickMemories('2026-12-09', src, { pinned: [key], random: seq(0.99) });
    expect(m[0]).toMatchObject({ key, reason: 'pinned', kind: 'sentence', text: two });
    expect(m.filter((x) => x.date === '2024-05-05')).toHaveLength(1); // non ricompare come «a caso»
    expect(memoryFromKey('sentence|2024-05-05|n-2024-05-05:7', src, new Set())).toBeNull();
    expect(memoryFromKey('photo|2024-05-05|p9', src, new Set())).toBeNull();
  });

  it('regola di varietà: il ricordo a caso evita quelli mostrati di recente', () => {
    const src = sources({ days: [day('2024-01-01', { mood: 3 }), day('2024-02-01', { mood: 3 })] });
    const first = pickMemories('2026-12-09', src, { random: seq(0) }).find((x) => x.reason === 'random')!;
    const second = pickMemories('2026-12-09', src, { random: seq(0), recent: [first.key] }).find(
      (x) => x.reason === 'random',
    )!;
    expect(second.date).not.toBe(first.date);
  });

  it('a ogni apertura può cambiare la frase scelta', () => {
    const many = Array.from(
      { length: 6 },
      (_, i) => `Frase numero ${i} abbastanza lunga da contare davvero.`,
    ).join(' ');
    const src = sources({ notes: [note('2025-12-09', many)] });
    const a = pickMemories('2026-12-09', src, { random: seq(0), kinds: ['sentence'] })[0]!;
    const b = pickMemories('2026-12-09', src, { random: seq(0.9), kinds: ['sentence'] })[0]!;
    expect(a.key).not.toBe(b.key);
  });

  it('canzoni del giorno tra i ricordi', () => {
    const src = {
      ...sources({ days: [day('2025-12-09', { mood: 3 })] }),
      song: (d: string) =>
        d === '2025-12-09' ? { url: 'https://youtu.be/dQw4w9WgXcQ', title: 'Titolo' } : null,
    };
    const m = pickMemories('2026-12-09', src, { kinds: ['song'] });
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ kind: 'song', title: 'Titolo', reason: 'yearAgo' });
  });
});
