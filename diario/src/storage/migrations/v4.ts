import { isValidISODate, makeDT } from '../../model/dates';
import { defaultSettings } from '../../model/settings';
import {
  SCHEMA_VERSION,
  emptySnapshot,
  type CalEvent,
  type Category,
  type Countdown,
  type Day,
  type Frequency,
  type MoodLevel,
  type Note,
  type NoteKind,
  type Photo,
  type Snapshot,
  type WeatherCode,
} from '../../model/types';
import { countSnapshot, validateSnapshot, type Counts } from '../../model/validate';

/**
 * Migrazione v4 → v5 (funzione pura, nessun effetto collaterale).
 * Accetta:
 *  - il contenuto di localStorage `diario.v1` (stringa JSON o oggetto `{v, saved, days}`);
 *  - l'esportazione della 4.1 (`{format: "diario-v4-export", "diario.v1", "diario.pref", "diario.conti", photos}`);
 *  - un oggetto `{days}` o direttamente la mappa data → giorno.
 * I dati originali non vengono mai modificati: si restituisce una nuova istantanea.
 */

interface V4Event {
  id?: string;
  s?: number;
  e?: number;
  t?: string;
  n?: string;
  c?: string;
  rr?: string;
}
interface V4Day {
  t?: string;
  so?: string;
  ri?: string;
  im?: string;
  m?: number;
  w?: { c?: string; temp?: number | string; note?: string };
  ev?: V4Event[];
  ph?: string[];
}
interface V4Pref {
  theme?: string;
  wLavoro?: string;
  wCorsa?: string;
  accent?: string;
  notif?: boolean;
}
interface V4Conto {
  id?: string;
  name?: string;
  date?: string;
}

export interface V4Counts {
  days: number;
  notes: number;
  events: number;
  recurring: number;
  photos: number;
  countdowns: number;
  words: number;
}

export interface MigrationReport {
  source: 'diario.v1' | 'v4-export' | 'days';
  before: V4Counts;
  after: Counts;
  warnings: string[];
  /** Foto incluse nell'esportazione 4.1 (id → data URL); per diario.v1 vanno lette dal database `diario-foto`. */
  photoDataUrls: Record<string, string>;
}

export class MigrationError extends Error {}

const WEATHER: Record<string, WeatherCode> = {
  sole: 'sun',
  parz: 'partly',
  nuv: 'cloud',
  nebb: 'fog',
  pioggia: 'rain',
  temp: 'storm',
  neve: 'snow',
  vento: 'wind',
};
const FREQ: Record<string, Frequency> = { d: 'daily', w: 'weekly', m: 'monthly', y: 'yearly' };
const KINDS: [keyof V4Day, NoteKind][] = [
  ['t', 'free'],
  ['so', 'dream'],
  ['ri', 'reflection'],
  ['im', 'learned'],
];
const WORDS = /[\p{L}\p{N}][\p{L}\p{N}'’_-]*/gu;

function parseMaybeJSON<T>(v: unknown, what: string): T | null {
  if (v == null || v === '') return null;
  if (typeof v === 'string') {
    try {
      return JSON.parse(v) as T;
    } catch {
      throw new MigrationError(`${what}: JSON non valido`);
    }
  }
  return v as T;
}

export function detectV4(input: unknown): {
  days: Record<string, V4Day>;
  pref: V4Pref | null;
  conti: V4Conto[];
  photos: Record<string, string>;
  source: MigrationReport['source'];
  saved?: number;
} {
  const obj = parseMaybeJSON<Record<string, unknown>>(input, 'File');
  if (!obj || typeof obj !== 'object') throw new MigrationError('Contenuto vuoto o non riconosciuto');
  if (obj.format === 'diario-v4-export') {
    const d = parseMaybeJSON<{ days?: Record<string, V4Day>; saved?: number }>(
      obj['diario.v1'],
      'diario.v1',
    ) ?? { days: {} };
    return {
      days: d.days ?? {},
      pref: parseMaybeJSON<V4Pref>(obj['diario.pref'], 'diario.pref'),
      conti: parseMaybeJSON<V4Conto[]>(obj['diario.conti'], 'diario.conti') ?? [],
      photos: (obj.photos as Record<string, string>) ?? {},
      source: 'v4-export',
      saved: d.saved,
    };
  }
  if (obj.days && typeof obj.days === 'object') {
    return {
      days: obj.days as Record<string, V4Day>,
      pref: null,
      conti: [],
      photos: {},
      source: 'diario.v1',
      saved: typeof obj.saved === 'number' ? obj.saved : undefined,
    };
  }
  const keys = Object.keys(obj);
  if (keys.length === 0 || keys.every(isValidISODate))
    return { days: obj as Record<string, V4Day>, pref: null, conti: [], photos: {}, source: 'days' };
  throw new MigrationError(
    'Formato non riconosciuto: serve il contenuto di diario.v1 o un’esportazione della v4.1',
  );
}

export function countV4(days: Record<string, V4Day>, conti: V4Conto[]): V4Counts {
  const c: V4Counts = {
    days: 0,
    notes: 0,
    events: 0,
    recurring: 0,
    photos: 0,
    countdowns: conti.length,
    words: 0,
  };
  for (const [date, d] of Object.entries(days)) {
    if (!d || typeof d !== 'object' || !isValidISODate(date)) continue; // i giorni con data non valida sono segnalati negli avvisi
    c.days++;
    for (const [f] of KINDS) {
      const t = d[f];
      if (typeof t === 'string' && t.trim()) {
        c.notes++;
        c.words += t.match(WORDS)?.length ?? 0;
      }
    }
    c.events += d.ev?.length ?? 0;
    c.recurring += d.ev?.filter((e) => e.rr && FREQ[e.rr]).length ?? 0;
    c.photos += d.ph?.length ?? 0;
  }
  return c;
}

export function migrateV4(
  input: unknown,
  opts: { now?: number; newId?: () => string } = {},
): { snapshot: Snapshot; report: MigrationReport } {
  const now = opts.now ?? Date.now();
  let seq = 0;
  const newId = opts.newId ?? (() => `m${now.toString(36)}${(seq++).toString(36).padStart(4, '0')}`);
  const src = detectV4(input);
  const warnings: string[] = [];
  const snap = emptySnapshot(now);
  snap.app = 'migrazione v4';
  const before = countV4(src.days, src.conti);

  // Categorie dai colori: nome = titolo più frequente tra gli impegni di quel colore (DECISIONS D13)
  const colorTitles = new Map<string, Map<string, number>>();
  for (const d of Object.values(src.days)) {
    for (const e of d?.ev ?? []) {
      const c = normColor(e.c);
      if (!c) continue;
      const m = colorTitles.get(c) ?? new Map<string, number>();
      const t = (e.t ?? '').trim();
      if (t) m.set(t, (m.get(t) ?? 0) + 1);
      colorTitles.set(c, m);
    }
  }
  const catByColor = new Map<string, Category>();
  let order = 0;
  for (const [color, titles] of colorTitles) {
    const top = [...titles.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    const used = new Set([...catByColor.values()].map((c) => c.name));
    let name = top ? capitalize(top) : `Categoria ${order + 1}`;
    if (used.has(name)) name = `${name} (${order + 1})`;
    const cat: Category = { id: newId(), name, color, order: order++, createdAt: now, updatedAt: now };
    catByColor.set(color, cat);
    snap.categories.push(cat);
  }

  const pref = src.pref;
  const reminders = pref?.notif ? [10] : [];
  const updatedAt = src.saved ?? now;

  for (const [date, d] of Object.entries(src.days).sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (!isValidISODate(date)) {
      warnings.push(
        `Giorno con data non valida ignorato: «${date}» (il contenuto originale resta nel file della v4)`,
      );
      continue;
    }
    if (!d || typeof d !== 'object') continue;
    const createdAt = noonOf(date);
    const day: Day = { date, schema: SCHEMA_VERSION, createdAt, updatedAt };
    const mood = Number(d.m);
    if (mood >= 1 && mood <= 5) day.mood = Math.round(mood) as MoodLevel;
    else if (d.m) warnings.push(`${date}: umore «${String(d.m)}» non valido, ignorato`);
    if (d.w && typeof d.w === 'object') {
      const code = WEATHER[d.w.c ?? ''] ?? (d.w.c ? null : 'sun');
      if (code) {
        day.weather = { code };
        const t = typeof d.w.temp === 'string' ? (d.w.temp.trim() === '' ? NaN : Number(d.w.temp)) : d.w.temp;
        if (typeof t === 'number' && Number.isFinite(t)) day.weather.temperatureC = t;
        if (d.w.note?.trim()) day.weather.note = d.w.note;
      } else warnings.push(`${date}: meteo «${d.w.c}» sconosciuto, ignorato`);
    }
    snap.days.push(day);

    for (const [field, kind] of KINDS) {
      const text = d[field];
      if (typeof text === 'string' && text.trim()) {
        const note: Note = { id: newId(), date, kind, text, createdAt, updatedAt };
        snap.notes.push(note);
      }
    }

    for (const e of d.ev ?? []) {
      let s = Number(e.s);
      let en = Number(e.e);
      if (!Number.isFinite(s)) {
        warnings.push(`${date}: impegno «${e.t ?? ''}» senza orario, impostato alle 09:00`);
        s = 540;
      }
      if (!Number.isFinite(en) || en <= s) {
        warnings.push(`${date}: impegno «${e.t ?? ''}» con fine non valida, durata impostata a 1 ora`);
        en = s + 60;
      }
      const ev: CalEvent = {
        id: e.id ? String(e.id) : newId(),
        title: (e.t ?? '').trim() || 'Impegno',
        note: e.n ?? '',
        start: makeDT(date, s),
        end: makeDT(date, en),
        categoryId: catByColor.get(normColor(e.c) ?? '')?.id ?? null,
        reminders,
        createdAt,
        updatedAt,
      };
      const f = e.rr ? FREQ[e.rr] : undefined;
      if (f) ev.rule = { freq: f, interval: 1 };
      else if (e.rr) warnings.push(`${date}: ricorrenza «${e.rr}» sconosciuta, impegno singolo`);
      if (snap.events.some((x) => x.id === ev.id)) ev.id = newId();
      snap.events.push(ev);
    }

    for (const pid of d.ph ?? []) {
      const ph: Photo = {
        id: String(pid),
        date,
        caption: '',
        width: 0,
        height: 0,
        mime: 'image/jpeg',
        bytes: 0,
        blobKey: String(pid),
        thumbKey: String(pid),
        createdAt,
        updatedAt,
      };
      snap.photos.push(ph);
    }
  }

  for (const c of src.conti) {
    if (!c || !isValidISODate(c.date)) {
      warnings.push(`Conto «${c?.name ?? ''}» con data non valida ignorato`);
      continue;
    }
    const cd: Countdown = {
      id: c.id ? String(c.id) : newId(),
      name: c.name ?? '',
      date: c.date,
      pinned: false,
      createdAt: now,
      updatedAt: now,
    };
    snap.countdowns.push(cd);
  }

  const settings = defaultSettings(now);
  if (pref?.theme === 'light' || pref?.theme === 'dark') settings.theme = pref.theme;
  if (pref?.notif) settings.remindersEnabled = true;
  snap.settings = settings;

  const issues = validateSnapshot(snap);
  if (issues.length)
    throw new MigrationError(
      'Dati convertiti non validi: ' +
        issues
          .slice(0, 3)
          .map((i) => `${i.entity} ${i.id}: ${i.problem}`)
          .join('; '),
    );

  const after = countSnapshot(snap);
  // Verifica senza perdite
  if (
    after.notes !== before.notes ||
    after.events !== before.events ||
    after.photos !== before.photos ||
    after.recurring > before.recurring
  )
    throw new MigrationError(
      `Conteggi non coerenti dopo la conversione (prima ${JSON.stringify(before)}, dopo ${JSON.stringify(after)})`,
    );

  return {
    snapshot: snap,
    report: { source: src.source, before, after, warnings, photoDataUrls: src.photos },
  };
}

function noonOf(date: string) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y!, m! - 1, d!, 12).getTime();
}

function normColor(c: unknown): string | null {
  if (typeof c !== 'string') return null;
  const m = /^#?([0-9a-f]{6})$/i.exec(c.trim());
  return m ? '#' + m[1]!.toLowerCase() : null;
}

function capitalize(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
