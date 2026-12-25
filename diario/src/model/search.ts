import { dateOf } from './dates';
import { hashtagsIn, normalize, paragraphsOf, stripFormatting } from './text';
import type { CalEvent, Day, ISODate, MoodLevel, Note, NoteKind, Photo, WeatherCode } from './types';

/** Ricerca avanzata (C6), sugli impegni (C7), indifferente ad accenti e maiuscole (C8). */

export interface SearchQuery {
  text: string;
  from?: ISODate;
  to?: ISODate;
  moods?: MoodLevel[];
  weather?: WeatherCode[];
  withEvents?: boolean;
  withPhotos?: boolean;
  categoryId?: string;
  kinds?: NoteKind[];
}

export type HitSource =
  | { type: 'note'; kind: NoteKind; noteId: string }
  | { type: 'event'; eventId: string }
  | { type: 'photo'; photoId: string };

export interface SearchHit {
  date: ISODate;
  source: HitSource;
  /** Paragrafo (o titolo + nota dell'impegno) che contiene la corrispondenza. */
  text: string;
}

interface IndexedPara {
  date: ISODate;
  source: HitSource;
  text: string;
  norm: string;
  tags: string[];
}

export class SearchIndex {
  private paras: IndexedPara[] = [];
  private byNote = new Map<string, IndexedPara[]>();
  private days = new Map<ISODate, Day>();
  private eventDays = new Map<ISODate, Set<string>>(); // data → categorie (o '' se nessuna)
  private photoDays = new Set<ISODate>();

  clear() {
    this.paras = [];
    this.byNote.clear();
    this.days.clear();
    this.eventDays.clear();
    this.photoDays.clear();
  }

  setDay(d: Day) {
    this.days.set(d.date, d);
  }
  removeDay(date: ISODate) {
    this.days.delete(date);
  }

  setNote(n: Note) {
    this.removeSource('note', n.id);
    const list = paragraphsOf(stripFormatting(n.text)).map<IndexedPara>((p) => ({
      date: n.date,
      source: { type: 'note', kind: n.kind, noteId: n.id },
      text: p,
      norm: normalize(p),
      tags: hashtagsIn(p),
    }));
    this.byNote.set('n:' + n.id, list);
    this.paras.push(...list);
  }

  setEvent(e: CalEvent) {
    this.removeSource('event', e.id);
    const text = [e.title, e.note].filter(Boolean).join(' — ');
    const date = dateOf(e.start);
    const p: IndexedPara = {
      date,
      source: { type: 'event', eventId: e.id },
      text,
      norm: normalize(text),
      tags: hashtagsIn(text),
    };
    this.byNote.set('e:' + e.id, [p]);
    this.paras.push(p);
    const set = this.eventDays.get(date) ?? new Set();
    set.add(e.categoryId ?? '');
    this.eventDays.set(date, set);
  }

  setPhoto(ph: Photo) {
    this.photoDays.add(ph.date);
    this.removeSource('photo', ph.id);
    if (!ph.caption.trim()) return;
    const p: IndexedPara = {
      date: ph.date,
      source: { type: 'photo', photoId: ph.id },
      text: ph.caption,
      norm: normalize(ph.caption),
      tags: hashtagsIn(ph.caption),
    };
    this.byNote.set('p:' + ph.id, [p]);
    this.paras.push(p);
  }

  rebuildPhotoDays(photos: Iterable<Photo>) {
    this.photoDays = new Set([...photos].map((p) => p.date));
  }
  rebuildEventDays(events: Iterable<CalEvent>) {
    this.eventDays.clear();
    for (const e of events) {
      const d = dateOf(e.start);
      const set = this.eventDays.get(d) ?? new Set();
      set.add(e.categoryId ?? '');
      this.eventDays.set(d, set);
    }
  }

  removeSource(type: 'note' | 'event' | 'photo', id: string) {
    const key = type[0] + ':' + id;
    const old = this.byNote.get(key);
    if (!old) return;
    this.byNote.delete(key);
    const drop = new Set(old);
    this.paras = this.paras.filter((p) => !drop.has(p));
  }

  /** Conteggio hashtag (C5), ordinati per frequenza. */
  hashtagCounts(): { tag: string; count: number }[] {
    const m = new Map<string, number>();
    for (const p of this.paras) for (const t of p.tags) m.set(t, (m.get(t) ?? 0) + 1);
    return [...m.entries()]
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
  }

  private dayMatches(date: ISODate, q: SearchQuery): boolean {
    if (q.from && date < q.from) return false;
    if (q.to && date > q.to) return false;
    if (q.moods?.length || q.weather?.length) {
      const d = this.days.get(date);
      if (q.moods?.length && !(d?.mood && q.moods.includes(d.mood))) return false;
      if (q.weather?.length && !(d?.weather && q.weather.includes(d.weather.code))) return false;
    }
    if (q.withEvents && !this.eventDays.has(date)) return false;
    if (q.categoryId && !this.eventDays.get(date)?.has(q.categoryId)) return false;
    if (q.withPhotos && !this.photoDays.has(date)) return false;
    return true;
  }

  hasFilters(q: SearchQuery) {
    return !!(
      q.from ||
      q.to ||
      q.moods?.length ||
      q.weather?.length ||
      q.withEvents ||
      q.withPhotos ||
      q.categoryId ||
      q.kinds?.length
    );
  }

  search(q: SearchQuery, limit = 500): { hits: SearchHit[]; total: number; days: ISODate[] } {
    const terms = tokenize(q.text);
    const hits: SearchHit[] = [];
    let total = 0;
    const dayCache = new Map<ISODate, boolean>();
    const dayOk = (d: ISODate) => {
      let v = dayCache.get(d);
      if (v === undefined) dayCache.set(d, (v = this.dayMatches(d, q)));
      return v;
    };
    if (!terms.length) {
      // Solo filtri: elenca i giorni che corrispondono.
      const all = new Set<ISODate>([
        ...this.days.keys(),
        ...this.eventDays.keys(),
        ...this.photoDays,
        ...this.paras.map((p) => p.date),
      ]);
      const days = [...all].filter(dayOk).sort().reverse();
      return { hits: [], total: days.length, days };
    }
    const days = new Set<ISODate>();
    for (const p of this.paras) {
      if (q.kinds?.length && !(p.source.type === 'note' && q.kinds.includes(p.source.kind))) continue;
      if (!matches(p, terms)) continue;
      if (!dayOk(p.date)) continue;
      total++;
      days.add(p.date);
      if (hits.length < limit) hits.push({ date: p.date, source: p.source, text: p.text });
    }
    hits.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    return { hits, total, days: [...days].sort().reverse() };
  }
}

type Term = { tag: boolean; value: string };

export function tokenize(text: string): Term[] {
  return text
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((t) =>
      t.startsWith('#') && t.length > 1
        ? { tag: true, value: t.toLowerCase() }
        : { tag: false, value: normalize(t) },
    );
}

function matches(p: IndexedPara, terms: Term[]): boolean {
  for (const t of terms) {
    if (t.tag ? !p.tags.includes(t.value) : !p.norm.includes(t.value)) return false;
  }
  return true;
}

/** Spezza il testo nei tratti che corrispondono ai termini, per l'evidenziazione (rispetta gli accenti originali). */
export function highlight(text: string, query: string): { text: string; mark: boolean }[] {
  const terms = tokenize(query)
    .map((t) => (t.tag ? normalize(t.value) : t.value))
    .filter(Boolean);
  if (!terms.length) return [{ text, mark: false }];
  // normalize() su ogni carattere mantiene la lunghezza per i caratteri latini comuni
  const chars = [...text];
  const normChars = chars.map((c) => normalize(c));
  const norm = normChars.join('');
  const map: number[] = [];
  normChars.forEach((n, i) => {
    for (let j = 0; j < n.length; j++) map.push(i);
  });
  const marked = new Array<boolean>(chars.length).fill(false);
  for (const t of terms) {
    let i = norm.indexOf(t);
    while (i >= 0) {
      for (let j = i; j < i + t.length; j++) marked[map[j]!] = true;
      i = norm.indexOf(t, i + t.length);
    }
  }
  const out: { text: string; mark: boolean }[] = [];
  chars.forEach((c, i) => {
    const last = out[out.length - 1];
    if (last && last.mark === marked[i]) last.text += c;
    else out.push({ text: c, mark: marked[i]! });
  });
  return out;
}
