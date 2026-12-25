import { addDays, daysBetween, weekdayMon0 } from './dates';
import { shiftYear } from './stats';
import { counterValue } from './counters';
import { stripFormatting } from './text';
import type { Counter, Day, ISODate, MoodLevel, Note, Weather } from './types';

/**
 * Ricordi dinamici (seconda mandata, punto 4). Funzione pura: dati i contenuti del diario e la data
 * di oggi, sceglie quali ricordi mostrare. Le fonti sono foto, frasi delle note, impegni, umore, meteo,
 * canzoni, valori dei contatori e giornate in cui si è scritto di più. Le date scelte sono la stessa
 * data negli anni passati, un mese fa, un anno fa, questa settimana l'anno scorso, più un ricordo a caso
 * con una regola di varietà. A ogni apertura la scelta cambia (frasi e ricordo a caso), le date fisse no.
 */

export type MemoryKind = 'photo' | 'sentence' | 'event' | 'mood' | 'weather' | 'song' | 'counter' | 'words';
export const MEMORY_KINDS: MemoryKind[] = [
  'photo',
  'sentence',
  'event',
  'song',
  'mood',
  'weather',
  'counter',
  'words',
];

export type MemoryReason = 'onThisDay' | 'monthAgo' | 'yearAgo' | 'weekLastYear' | 'random' | 'pinned';

interface Base {
  /** Chiave stabile: tipo | data | riferimento. Serve per fissare e per la regola di varietà. */
  key: string;
  date: ISODate;
  reason: MemoryReason;
  /** Per «stessa data»: quanti anni fa. */
  yearsAgo?: number;
}
export type Memory = Base &
  (
    | { kind: 'photo'; photoId: string; thumbKey: string; caption?: string }
    | { kind: 'sentence'; text: string }
    | { kind: 'event'; title: string; time: string }
    | { kind: 'mood'; mood: MoodLevel }
    | { kind: 'weather'; weather: Weather }
    | { kind: 'song'; url: string; title?: string }
    | {
        kind: 'counter';
        counterId: string;
        name: string;
        value: number;
        unit: string;
        icon: string;
        color: string;
      }
    | { kind: 'words'; words: number }
  );

export interface MemoryPhoto {
  id: string;
  thumbKey: string;
  caption?: string;
}
export interface MemoryEvent {
  id: string;
  title: string;
  start: string;
}

/** Accesso ai dati, così la funzione resta pura e testabile. */
export interface MemorySources {
  /** Date con contenuto, qualsiasi ordine. */
  dates: Iterable<ISODate>;
  day(date: ISODate): Day | null | undefined;
  notes(date: ISODate): Note[];
  photos(date: ISODate): MemoryPhoto[];
  events(date: ISODate): MemoryEvent[];
  counters: Counter[];
  words: Map<ISODate, number>;
  song?(date: ISODate): { url: string; title?: string } | null | undefined;
}

export interface PickOptions {
  /** Tipi da mostrare; vuoto = tutti. */
  kinds?: MemoryKind[];
  /** Chiavi fissate: sempre in testa, se esistono ancora. */
  pinned?: string[];
  /** Chiavi mostrate di recente come «a caso»: si evitano (regola di varietà). */
  recent?: string[];
  /** Numero casuale in [0, 1): `Math.random` nell'app, deterministico nei test. */
  random?: () => number;
  max?: number;
}

/* ---------------- Frasi ---------------- */

/** Frasi «da ricordo»: né troppo corte né troppo lunghe, senza formattazione. */
export function sentencesOf(text: string): string[] {
  const plain = stripFormatting(text).replace(/\s+/g, ' ').trim();
  if (!plain) return [];
  const parts = plain.match(/[^.!?…]+[.!?…]*["»”)]?/g) ?? [plain];
  return parts.map((s) => s.trim()).filter((s) => s.length >= 25 && s.length <= 220);
}

/* ---------------- Giornate in cui si è scritto di più ---------------- */

/** Le giornate più scritte: il 10% più alto, almeno 150 parole (soglia fissa per diari piccoli). */
export function topWordDays(words: Map<ISODate, number>): Set<ISODate> {
  const vals = [...words.values()].filter((n) => n > 0).sort((a, b) => b - a);
  if (!vals.length) return new Set();
  const cut = Math.max(150, vals[Math.max(0, Math.ceil(vals.length * 0.1) - 1)]!);
  return new Set([...words].filter(([, n]) => n >= cut).map(([d]) => d));
}

/* ---------------- Ricordi di una data ---------------- */

const pickOne = <T>(list: T[], rnd: () => number): T | undefined => list[Math.floor(rnd() * list.length)];

/** Tutti i ricordi possibili di una data, uno per tipo (il riferimento sceglie quale foto, frase, …). */
export function memoriesOn(
  date: ISODate,
  src: MemorySources,
  rnd: () => number,
  top: Set<ISODate>,
  reason: MemoryReason,
): Memory[] {
  const out: Memory[] = [];
  const base = (kind: MemoryKind, ref: string) => ({ key: `${kind}|${date}|${ref}`, date, reason });
  const photo = pickOne(src.photos(date), rnd);
  if (photo)
    out.push({
      ...base('photo', photo.id),
      kind: 'photo',
      photoId: photo.id,
      thumbKey: photo.thumbKey,
      ...(photo.caption ? { caption: photo.caption } : {}),
    });
  const sentences = src
    .notes(date)
    .flatMap((n) => sentencesOf(n.text).map((s, i) => ({ s, ref: `${n.id}:${i}` })));
  const sentence = pickOne(sentences, rnd);
  if (sentence) out.push({ ...base('sentence', sentence.ref), kind: 'sentence', text: sentence.s });
  const ev = pickOne(src.events(date), rnd);
  if (ev) out.push({ ...base('event', ev.id), kind: 'event', title: ev.title, time: ev.start.slice(11, 16) });
  const song = src.song?.(date);
  if (song?.url)
    out.push({
      ...base('song', ''),
      kind: 'song',
      url: song.url,
      ...(song.title ? { title: song.title } : {}),
    });
  const d = src.day(date);
  if (d?.mood) out.push({ ...base('mood', ''), kind: 'mood', mood: d.mood });
  if (d?.weather) out.push({ ...base('weather', ''), kind: 'weather', weather: d.weather });
  const counters = src.counters.filter((c) => counterValue(d ?? undefined, c.id) !== 0);
  const c = pickOne(counters, rnd);
  if (c)
    out.push({
      ...base('counter', c.id),
      kind: 'counter',
      counterId: c.id,
      name: c.name,
      value: counterValue(d ?? undefined, c.id),
      unit: c.unit,
      icon: c.icon,
      color: c.color,
    });
  if (top.has(date)) out.push({ ...base('words', ''), kind: 'words', words: src.words.get(date) ?? 0 });
  return out;
}

/** Ricostruisce un ricordo fissato dalla sua chiave; null se il contenuto non c'è più. */
export function memoryFromKey(key: string, src: MemorySources, top: Set<ISODate>): Memory | null {
  const date = key.split('|')[1];
  if (!date) return null;
  return memoriesOnAll(date, src, top).find((m) => m.key === key) ?? null;
}

/** Come `memoriesOn`, ma con tutte le varianti (ogni foto, ogni frase, …): per i ricordi fissati. */
function memoriesOnAll(date: ISODate, src: MemorySources, top: Set<ISODate>): Memory[] {
  const out: Memory[] = [];
  const n = Math.max(
    1,
    src.photos(date).length,
    src.events(date).length,
    src.counters.length,
    src.notes(date).reduce((a, x) => a + sentencesOf(x.text).length, 0),
  );
  // ogni indice i sceglie l'i-esimo elemento di ogni elenco
  for (let i = 0; i < n; i++) {
    const rnd = () => (i + 0.5) / n;
    for (const m of memoriesOn(date, src, rnd, top, 'pinned'))
      if (!out.some((o) => o.key === m.key)) out.push(m);
  }
  return out;
}

/* ---------------- Scelta ---------------- */

const KIND_ORDER: MemoryKind[] = [
  'photo',
  'sentence',
  'song',
  'event',
  'words',
  'mood',
  'counter',
  'weather',
];

function monthAgo(today: ISODate): ISODate {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  const d = Number(today.slice(8, 10));
  const py = m === 1 ? y - 1 : y;
  const pm = m === 1 ? 12 : m - 1;
  const last = new Date(Date.UTC(py, pm, 0)).getUTCDate();
  return `${py}-${String(pm).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

/** La settimana (lunedì–domenica) che contiene la stessa data dell'anno scorso. */
export function weekLastYear(today: ISODate): ISODate[] {
  const ref = shiftYear(today, -1);
  const mon = addDays(ref, -weekdayMon0(ref));
  return Array.from({ length: 7 }, (_, i) => addDays(mon, i));
}

export function pickMemories(today: ISODate, src: MemorySources, opt: PickOptions = {}): Memory[] {
  const rnd = opt.random ?? Math.random;
  const allowed = new Set(opt.kinds?.length ? opt.kinds : MEMORY_KINDS);
  const max = opt.max ?? 8;
  const dates = new Set([...src.dates].filter((d) => d < today));
  const top = topWordDays(src.words);
  const out: Memory[] = [];
  const usedDates = new Set<ISODate>();
  const kindCount = new Map<MemoryKind, number>();

  const take = (m: Memory) => {
    out.push(m);
    usedDates.add(m.date);
    kindCount.set(m.kind, (kindCount.get(m.kind) ?? 0) + 1);
  };
  /** Varietà: per ogni data, il tipo meno usato finora (a parità, l'ordine di KIND_ORDER). */
  const best = (date: ISODate, reason: MemoryReason, extra: Partial<Base> = {}): Memory | null => {
    const list = memoriesOn(date, src, rnd, top, reason).filter((m) => allowed.has(m.kind));
    if (!list.length) return null;
    list.sort(
      (a, b) =>
        (kindCount.get(a.kind) ?? 0) - (kindCount.get(b.kind) ?? 0) ||
        KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind),
    );
    return { ...list[0]!, ...extra };
  };

  // 1. fissati
  for (const key of opt.pinned ?? []) {
    const m = memoryFromKey(key, src, top);
    if (m && allowed.has(m.kind)) take({ ...m, reason: 'pinned' });
  }

  // 2. stessa data negli anni passati (dal più recente); un anno fa ha la sua etichetta
  const y = Number(today.slice(0, 4));
  const md = today.slice(5);
  const sameDate = [...dates]
    .filter((d) => d.slice(5) === md || (md === '02-28' && d.slice(5) === '02-29'))
    .sort()
    .reverse();
  for (const d of sameDate) {
    if (usedDates.has(d)) continue;
    const ya = y - Number(d.slice(0, 4));
    const m = best(d, ya === 1 ? 'yearAgo' : 'onThisDay', { yearsAgo: ya });
    if (m) take(m);
  }
  // 3. un anno fa (se la data esatta è vuota, il giorno con contenuto più vicino entro 3 giorni)
  const yearAgo = shiftYear(today, -1);
  if (!out.some((m) => m.reason === 'yearAgo')) {
    for (const off of [0, -1, 1, -2, 2, -3, 3]) {
      const d = addDays(yearAgo, off);
      if (!dates.has(d) || usedDates.has(d)) continue;
      const m = best(d, 'yearAgo', { yearsAgo: 1 });
      if (m) {
        take(m);
        break;
      }
    }
  }
  // 4. un mese fa
  const ma = monthAgo(today);
  if (dates.has(ma) && !usedDates.has(ma)) {
    const m = best(ma, 'monthAgo');
    if (m) take(m);
  }
  // 5. questa settimana l'anno scorso: un giorno a caso tra quelli con contenuto
  const week = weekLastYear(today).filter((d) => dates.has(d) && !usedDates.has(d));
  const wd = pickOne(week, rnd);
  if (wd) {
    const m = best(wd, 'weekLastYear');
    if (m) take(m);
  }
  // 6. a caso: più vecchio di 30 giorni, non già scelto, non mostrato di recente, di un tipo poco presente
  const recent = new Set(opt.recent ?? []);
  const pool = [...dates].filter((d) => daysBetween(d, today) > 30 && !usedDates.has(d));
  let fallback: Memory | null = null;
  for (let tries = 0; tries < 12 && pool.length; tries++) {
    const d = pool.splice(Math.floor(rnd() * pool.length), 1)[0]!;
    const m = best(d, 'random');
    if (!m || recent.has(m.key) || [...recent].some((k) => k.split('|')[1] === d)) continue;
    // varietà: meglio un tipo non già più presente; se non c'è alternativa, va bene lo stesso
    const most = Math.max(0, ...kindCount.values());
    if (most > 0 && (kindCount.get(m.kind) ?? 0) === most) {
      fallback ??= m;
      continue;
    }
    fallback = m;
    break;
  }
  if (fallback) take(fallback);
  return out.slice(0, Math.max(max, opt.pinned?.length ?? 0));
}
