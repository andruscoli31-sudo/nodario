import { batch, signal, type Signal } from '@preact/signals';
import { newId } from '../model/ids';
import {
  EventIndex,
  compareOcc,
  deleteOccurrence,
  editOccurrence,
  type EditResult,
  type EditScope,
  type EventPatch,
} from '../model/recurrence';
import { SearchIndex } from '../model/search';
import { wordCount } from '../model/text';
import { todayISO } from '../model/dates';
import {
  SCHEMA_VERSION,
  type CalEvent,
  type Category,
  type Countdown,
  type Counter,
  type Day,
  type ISODate,
  type Note,
  type Occurrence,
  type NoteKind,
  type Photo,
  type Place,
  type Settings,
} from '../model/types';
import { defaultSettings } from '../model/settings';
import { counterValue, withCounterValue } from '../model/counters';
import { extOccurrences, type ExtCalendar } from '../model/extcal';
import { Repo, isEmptyBundle, type DayBundle } from '../storage/repo';

/**
 * Stato dell'app. Ogni giorno ha il proprio segnale: un componente si ridisegna solo
 * quando cambia il giorno che legge (nessuna ridisegnatura dell'intero diario).
 */

export let repo: Repo;
export function setRepo(r: Repo) {
  repo = r;
}

export const ready = signal(false);
export const settings = signal<Settings>(defaultSettings());
export const today = signal<ISODate>(todayISO());
export const selected = signal<ISODate>(todayISO());
export const saveState = signal<'idle' | 'saving' | 'saved' | 'error'>('idle');

const daySignals = new Map<ISODate, Signal<DayBundle | null>>();
const photoSignals = new Map<ISODate, Signal<Photo[]>>();
/** Date con contenuto (per marcatori e ricordi). */
export const contentDates = signal<Set<ISODate>>(new Set());
export const eventIndex = new EventIndex();
export const eventsRev = signal(0);
export const categories = signal<Category[]>([]);
export const places = signal<Place[]>([]);
export const countdowns = signal<Countdown[]>([]);
/** Calendari esterni, in sola lettura (punto 3 della seconda mandata). */
export const extCalendars = signal<ExtCalendar[]>([]);
/** Contatori del diario, in ordine (punto 4 della seconda mandata). */
export const counters = signal<Counter[]>([]);
export const searchIndex = new SearchIndex();
export const searchRev = signal(0);
/** Parole per giorno (C3). */
export const wordsByDay = new Map<ISODate, number>();
export const wordsRev = signal(0);
const photosById = new Map<string, Photo>();

export function daySignal(date: ISODate): Signal<DayBundle | null> {
  let s = daySignals.get(date);
  if (!s) daySignals.set(date, (s = signal<DayBundle | null>(null)));
  return s;
}
export function photosSignal(date: ISODate): Signal<Photo[]> {
  let s = photoSignals.get(date);
  if (!s) photoSignals.set(date, (s = signal<Photo[]>([])));
  return s;
}
export function allBundles(): DayBundle[] {
  const out: DayBundle[] = [];
  for (const s of daySignals.values()) if (s.peek()) out.push(s.peek()!);
  return out;
}
export function allPhotos(): Photo[] {
  return [...photosById.values()];
}
export function photoById(id: string) {
  return photosById.get(id);
}

/* ---------------- Caricamento ---------------- */

/** Carica subito il giorno di oggi (avvio veloce), poi tutto il resto. */
export async function loadInitial() {
  const t = today.peek();
  const b = await repo.loadDay(t);
  if (b) daySignal(t).value = b;
  const ph = await repo.photosOn(t);
  photosSignal(t).value = ph;
}

/**
 * Giorni modificati in memoria mentre `loadAllData` legge l'archivio: la copia letta dal
 * disco è più vecchia e non deve sostituirli (BUGS.md B-01: il campo veniva riscritto sotto
 * la tastiera e il testo appena scritto spariva).
 */
const editedWhileLoading = new Set<ISODate>();
let loadingAll = false;

export async function loadAllData() {
  loadingAll = true;
  editedWhileLoading.clear();
  let all: Awaited<ReturnType<typeof repo.loadAll>>;
  try {
    all = await repo.loadAll();
  } finally {
    loadingAll = false;
  }
  batch(() => {
    const dates = new Set<ISODate>();
    for (const disk of all.days) {
      const keep =
        editedWhileLoading.has(disk.date) || pendingDays.has(disk.date) || savingDays.has(disk.date);
      const b = keep ? (daySignal(disk.date).peek() ?? disk) : disk;
      daySignal(b.date).value = b;
      if (!isEmptyBundle(b)) dates.add(b.date);
      indexBundle(b);
    }
    const byDay = new Map<ISODate, Photo[]>();
    for (const p of all.photos) {
      photosById.set(p.id, p);
      const l = byDay.get(p.date);
      if (l) l.push(p);
      else byDay.set(p.date, [p]);
      searchIndex.setPhoto(p);
      dates.add(p.date);
    }
    for (const [d, l] of byDay) photosSignal(d).value = l.sort((a, b) => a.createdAt - b.createdAt);
    for (const e of all.events) {
      eventIndex.add(e);
      searchIndex.setEvent(e);
    }
    categories.value = all.categories.sort((a, b) => a.order - b.order);
    places.value = all.places.sort((a, b) => a.name.localeCompare(b.name));
    countdowns.value = all.countdowns.sort((a, b) => a.date.localeCompare(b.date));
    counters.value = all.counters.sort((a, b) => a.order - b.order);
    extCalendars.value = all.calendars.sort((a, b) => a.createdAt - b.createdAt);
    contentDates.value = dates;
    eventsRev.value++;
    searchRev.value++;
    wordsRev.value++;
  });
}

/** Svuota lo stato in memoria (dopo reset o importazione con sostituzione). */
export function resetMemory() {
  batch(() => {
    for (const s of daySignals.values()) s.value = null;
    for (const s of photoSignals.values()) s.value = [];
    photosById.clear();
    for (const e of eventIndex.all()) eventIndex.remove(e.id);
    searchIndex.clear();
    categories.value = [];
    places.value = [];
    countdowns.value = [];
    counters.value = [];
    extCalendars.value = [];
    contentDates.value = new Set();
    wordsByDay.clear();
    eventsRev.value++;
    searchRev.value++;
    wordsRev.value++;
  });
}

function indexBundle(b: DayBundle) {
  if (b.day) searchIndex.setDay(b.day);
  let w = 0;
  for (const n of b.notes) {
    searchIndex.setNote(n);
    w += wordCount(n.text);
  }
  if (w) wordsByDay.set(b.date, w);
  else wordsByDay.delete(b.date);
}

/* ---------------- Salvataggio con ritardo, per giorno ---------------- */

const pendingDays = new Map<ISODate, ReturnType<typeof setTimeout>>();
/** Giorni la cui scrittura su disco è in corso. */
const savingDays = new Set<ISODate>();
let saveErrorHandler: (e: unknown) => void = () => {};
export function onSaveError(fn: (e: unknown) => void) {
  saveErrorHandler = fn;
}

function scheduleDaySave(date: ISODate, delay = 300) {
  clearTimeout(pendingDays.get(date));
  saveState.value = 'saving';
  pendingDays.set(
    date,
    setTimeout(() => void persistDay(date), delay),
  );
}

async function persistDay(date: ISODate) {
  pendingDays.delete(date);
  const b = daySignal(date).peek();
  if (!b) return;
  savingDays.add(date);
  try {
    await repo.putDay(b);
    if (!pendingDays.size) saveState.value = 'saved';
  } catch (e) {
    saveState.value = 'error';
    saveErrorHandler(e);
  } finally {
    savingDays.delete(date);
  }
}

/** Scrive subito tutto ciò che è in attesa (chiusura editor, pagina nascosta). */
export async function flushSaves() {
  const dates = [...pendingDays.keys()];
  for (const d of dates) clearTimeout(pendingDays.get(d));
  await Promise.all(dates.map(persistDay));
}

/* ---------------- Giorni e note ---------------- */

function emptyBundle(date: ISODate): DayBundle {
  return { date, day: null, notes: [] };
}

export function updateDay(date: ISODate, fn: (b: DayBundle) => DayBundle) {
  if (loadingAll) editedWhileLoading.add(date);
  const s = daySignal(date);
  const next = fn(s.peek() ?? emptyBundle(date));
  s.value = next;
  indexBundle(next);
  const has = !isEmptyBundle(next) || photosSignal(date).peek().length > 0;
  const set = contentDates.peek();
  if (has !== set.has(date)) {
    const n = new Set(set);
    if (has) n.add(date);
    else n.delete(date);
    contentDates.value = n;
  }
  searchRev.value++;
  wordsRev.value++;
  scheduleDaySave(date);
}

export function patchDayMeta(
  date: ISODate,
  patch: Partial<Pick<Day, 'mood' | 'weather' | 'placeIds' | 'song'>>,
) {
  updateDay(date, (b) => {
    const now = Date.now();
    const day: Day = {
      ...(b.day ?? { date, schema: SCHEMA_VERSION, createdAt: now, updatedAt: now }),
      ...patch,
      updatedAt: now,
    };
    for (const k of Object.keys(patch) as (keyof typeof patch)[]) if (patch[k] === undefined) delete day[k];
    return { ...b, day };
  });
}

/** Testo di una sezione (libera, sogno, …, o risposta a una domanda guida). Crea la nota se manca. */
export function setNoteText(date: ISODate, kind: NoteKind, text: string, promptId?: string) {
  updateDay(date, (b) => {
    const now = Date.now();
    const idx = b.notes.findIndex((n) => n.kind === kind && (kind !== 'answer' || n.promptId === promptId));
    const notes = [...b.notes];
    if (idx >= 0) notes[idx] = { ...notes[idx]!, text, updatedAt: now };
    else {
      const n: Note = { id: newId('n'), date, kind, text, createdAt: now, updatedAt: now };
      if (promptId) n.promptId = promptId;
      notes.push(n);
    }
    return { ...b, notes };
  });
}

export function noteText(b: DayBundle | null, kind: NoteKind, promptId?: string) {
  return b?.notes.find((n) => n.kind === kind && (kind !== 'answer' || n.promptId === promptId))?.text ?? '';
}

/* ---------------- Impegni ---------------- */

function applyEventChanges(res: EditResult) {
  for (const id of res.remove) {
    eventIndex.remove(id);
    searchIndex.removeSource('event', id);
  }
  for (const e of res.put) {
    eventIndex.add(e);
    searchIndex.setEvent(e);
  }
  eventsRev.value++;
  searchRev.value++;
}

async function persistEventChanges(res: EditResult) {
  try {
    for (const id of res.remove) await repo.delete('events', id);
    if (res.put.length) await repo.putMany('events', res.put);
  } catch (e) {
    saveErrorHandler(e);
  }
}

export async function createEvent(e: Omit<CalEvent, 'id' | 'createdAt' | 'updatedAt'>): Promise<CalEvent> {
  const now = Date.now();
  const ev: CalEvent = { ...e, id: newId('e'), createdAt: now, updatedAt: now };
  const res = { put: [ev], remove: [] };
  applyEventChanges(res);
  await persistEventChanges(res);
  return ev;
}

/** Modifica un'occorrenza secondo l'ambito e restituisce la funzione che annulla. */
export async function editEvent(
  id: string,
  originalDate: ISODate,
  patch: EventPatch,
  scope: EditScope,
): Promise<() => Promise<void>> {
  const ev = eventIndex.get(id);
  if (!ev) return async () => {};
  const res = editOccurrence(ev, originalDate, patch, scope, Date.now(), () => newId('e'));
  applyEventChanges(res);
  await persistEventChanges(res);
  const created = res.put.filter((e) => e.id !== ev.id).map((e) => e.id);
  return async () => {
    const restore = { put: [ev], remove: created };
    applyEventChanges(restore);
    await persistEventChanges(restore);
  };
}

/** Elimina e restituisce la funzione che annulla. */
export async function removeEvent(
  id: string,
  originalDate: ISODate,
  scope: EditScope,
): Promise<() => Promise<void>> {
  const ev = eventIndex.get(id);
  if (!ev) return async () => {};
  const res = deleteOccurrence(ev, originalDate, scope, Date.now());
  applyEventChanges(res);
  await persistEventChanges(res);
  return async () => {
    const restore = { put: [ev], remove: [] };
    applyEventChanges(restore);
    await persistEventChanges(restore);
  };
}

/* ---------------- Foto ---------------- */

export async function addPhoto(meta: Photo, full: Blob, thumb: Blob) {
  await repo.putPhoto(meta, full, thumb);
  photosById.set(meta.id, meta);
  const s = photosSignal(meta.date);
  s.value = [...s.peek(), meta];
  searchIndex.setPhoto(meta);
  markContent(meta.date, true);
}

export async function updatePhoto(p: Photo) {
  const next = { ...p, updatedAt: Date.now() };
  await repo.put('photos', next);
  photosById.set(p.id, next);
  const s = photosSignal(p.date);
  s.value = s.peek().map((x) => (x.id === p.id ? next : x));
  searchIndex.setPhoto(next);
  searchRev.value++;
}

/** Nasconde la foto subito; i file si eliminano solo quando scade l'annullamento. */
export function hidePhoto(p: Photo): { undo: () => void; commit: () => Promise<void> } {
  const s = photosSignal(p.date);
  const before = s.peek();
  s.value = before.filter((x) => x.id !== p.id);
  photosById.delete(p.id);
  searchIndex.removeSource('photo', p.id);
  if (!s.peek().length) markContent(p.date, !isEmptyBundle(daySignal(p.date).peek() ?? emptyBundle(p.date)));
  return {
    undo: () => {
      s.value = before;
      photosById.set(p.id, p);
      searchIndex.setPhoto(p);
      markContent(p.date, true);
    },
    commit: () => repo.deletePhoto(p),
  };
}

function markContent(date: ISODate, has: boolean) {
  const set = contentDates.peek();
  if (has === set.has(date)) return;
  const n = new Set(set);
  if (has) n.add(date);
  else n.delete(date);
  contentDates.value = n;
}

/* ---------------- Entità semplici ---------------- */

type Simple = 'categories' | 'places' | 'countdowns' | 'counters';
const simpleSignals = { categories, places, countdowns, counters } as const;

export async function saveSimple<S extends Simple>(
  store: S,
  item: (typeof simpleSignals)[S]['value'][number],
) {
  const sig = simpleSignals[store] as Signal<{ id: string }[]>;
  const now = Date.now();
  const v = { ...item, updatedAt: now };
  const list = sig.peek();
  sig.value = list.some((x) => x.id === v.id) ? list.map((x) => (x.id === v.id ? v : x)) : [...list, v];
  await repo.put(store, v as never);
  if (store === 'categories') eventsRev.value++;
}

export async function deleteSimple(store: Simple, id: string): Promise<() => Promise<void>> {
  const sig = simpleSignals[store] as Signal<{ id: string }[]>;
  const before = sig.peek();
  const item = before.find((x) => x.id === id);
  sig.value = before.filter((x) => x.id !== id);
  await repo.delete(store, id);
  if (store === 'categories') eventsRev.value++;
  return async () => {
    if (!item) return;
    sig.value = before;
    await repo.put(store, item as never);
    if (store === 'categories') eventsRev.value++;
  };
}

export function categoryById(id: string | null | undefined) {
  return id ? categories.value.find((c) => c.id === id) : undefined;
}

/* ---------------- Impostazioni ---------------- */

export async function updateSettings(patch: Partial<Settings>) {
  const next = { ...settings.peek(), ...patch, updatedAt: Date.now() };
  settings.value = next;
  await repo.putSettings(next);
}

/** Parole nel mese di `date`. */
export function wordsInMonth(date: ISODate): number {
  void wordsRev.value;
  const m = date.slice(0, 7);
  let n = 0;
  for (const [d, w] of wordsByDay) if (d.startsWith(m)) n += w;
  return n;
}

/* ---------------- Contatori del diario (seconda mandata, punto 4) ---------------- */

/** Valore di un contatore in un giorno; reattivo (legge i segnali del giorno). */
export function counterValueOn(id: string, date: ISODate): number {
  if (!contentDates.value.has(date)) return 0;
  return counterValue(daySignal(date).value?.day, id);
}

export function setCounterValue(date: ISODate, id: string, value: number) {
  updateDay(date, (b) => {
    const now = Date.now();
    const base: Day = b.day ?? { date, schema: SCHEMA_VERSION, createdAt: now, updatedAt: now };
    const day: Day = { ...base, updatedAt: now };
    const c = withCounterValue(base.counters, id, value);
    if (c) day.counters = c;
    else delete day.counters;
    return { ...b, day };
  });
  // un tocco su + o − è già una modifica completa: si scrive subito, senza attendere la pausa di scrittura
  void flushSaves();
}

export async function createCounter(
  data: Pick<Counter, 'name' | 'icon' | 'color' | 'step' | 'unit'>,
): Promise<Counter> {
  const now = Date.now();
  const c: Counter = {
    ...data,
    id: newId('c'),
    active: true,
    order: counters.peek().reduce((m, x) => Math.max(m, x.order + 1), 0),
    createdAt: now,
    updatedAt: now,
  };
  await saveSimple('counters', c);
  return c;
}

/** Salva un nuovo ordine (solo i contatori cambiati vengono riscritti). */
export async function saveCounterOrder(next: Counter[]) {
  const prev = new Map(counters.peek().map((c) => [c.id, c.order]));
  for (const c of next) if (prev.get(c.id) !== c.order) await saveSimple('counters', c);
  counters.value = [...counters.peek()].sort((a, b) => a.order - b.order);
}

/**
 * Elimina un contatore e i suoi valori nei giorni. Restituisce la funzione che annulla
 * (contatore e valori tornano com'erano).
 */
export async function deleteCounter(id: string): Promise<() => Promise<void>> {
  const values = new Map<ISODate, number>();
  for (const date of contentDates.peek()) {
    const v = daySignal(date).peek()?.day?.counters?.[id];
    if (v !== undefined) values.set(date, v);
  }
  const undoDef = await deleteSimple('counters', id);
  for (const date of values.keys()) setCounterValue(date, id, 0);
  await flushSaves();
  return async () => {
    await undoDef();
    counters.value = [...counters.peek()].sort((a, b) => a.order - b.order);
    for (const [date, v] of values) setCounterValue(date, id, v);
    await flushSaves();
  };
}

/* ---------------- Occorrenze per le viste: impegni propri + calendari esterni ---------------- */

/**
 * Tutte le occorrenze tra due giorni, per Programma, Oggi, Calendario e widget.
 * Quelle dei calendari esterni hanno `external` e non si modificano. Reattiva su `eventsRev`.
 */
export function occurrencesBetween(from: ISODate, to: ISODate): Occurrence[] {
  void eventsRev.value;
  const own = eventIndex.between(from, to);
  const cals = extCalendars.value;
  if (!cals.length) return own;
  return [...own, ...extOccurrences(cals, from, to)].sort(compareOcc);
}

export const occurrencesOn = (date: ISODate) => occurrencesBetween(date, date);
