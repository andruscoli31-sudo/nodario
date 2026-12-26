import { PALETTE } from '../model/colors';
import {
  isDue,
  normalizeFeedUrl,
  parseExternalICS,
  textHash,
  type ExtCalendar,
  type ParseResult,
} from '../model/extcal';
import { newId } from '../model/ids';
import { FeedError, fetchFeed } from '../platform/http';
import { eventsRev, extCalendars, repo } from './store';

/**
 * Calendari esterni: importazione di file, sottoscrizioni, aggiornamento (seconda mandata, punto 3).
 * Gli impegni dell'utente non vengono mai toccati: tutto sta nello store `calendars`.
 */

export class CalendarError extends Error {
  constructor(
    public kind: 'empty' | 'url' | FeedError['kind'],
    public detail = '',
  ) {
    super(kind);
  }
}

/** Colori proposti per i nuovi calendari: medi, ben distinti, in ordine fisso. */
const SUGGESTED = ['azzurro-3', 'verde-3', 'arancio-3', 'viola-3', 'rosa-3', 'acqua-3', 'ambra-3', 'blu-3'];

function nextColor(): string {
  const used = new Set(extCalendars.peek().map((c) => c.color));
  return (
    SUGGESTED.find((c) => !used.has(c)) ?? PALETTE[(extCalendars.peek().length * 7) % PALETTE.length]!.token
  );
}

async function save(c: ExtCalendar) {
  const list = extCalendars.peek();
  extCalendars.value = list.some((x) => x.id === c.id)
    ? list.map((x) => (x.id === c.id ? c : x))
    : [...list, c];
  eventsRev.value++;
  await repo.put('calendars', c);
}

function parseOrThrow(text: string): ParseResult {
  const r = parseExternalICS(text);
  if (!r.read) throw new CalendarError('empty');
  return r;
}

/** Nuovo calendario da un file .ics (in qualsiasi momento, senza riavvio). */
export async function importCalendarFile(text: string, fileName: string) {
  const r = parseOrThrow(text);
  const now = Date.now();
  const c: ExtCalendar = {
    id: newId('x'),
    name: r.name ?? fileName.replace(/\.(ics|ical|ifb|icalendar)$/i, '') ?? fileName,
    color: nextColor(),
    visible: true,
    source: { kind: 'file', fileName },
    events: r.events,
    hidden: [],
    lastSync: now,
    createdAt: now,
    updatedAt: now,
  };
  await save(c);
  return { calendar: c, result: r };
}

/** Sottoscrizione a un indirizzo ICS. La prima lettura avviene subito, su richiesta dell'utente. */
export async function subscribeCalendar(input: string, refreshHours: number, name?: string) {
  const url = normalizeFeedUrl(input);
  if (!url) throw new CalendarError('url');
  const feed = await fetchFeedOrThrow(url, {});
  const r = parseOrThrow(feed.text ?? '');
  const now = Date.now();
  const c: ExtCalendar = {
    id: newId('x'),
    name: name?.trim() || r.name || new URL(url).hostname,
    color: nextColor(),
    visible: true,
    source: {
      kind: 'url',
      url,
      refreshHours,
      ...(feed.etag ? { etag: feed.etag } : {}),
      ...(feed.lastModified ? { lastModified: feed.lastModified } : {}),
      hash: textHash(feed.text ?? ''),
    },
    events: r.events,
    hidden: [],
    lastSync: now,
    createdAt: now,
    updatedAt: now,
  };
  await save(c);
  return { calendar: c, result: r };
}

async function fetchFeedOrThrow(url: string, cache: { etag?: string; lastModified?: string }) {
  try {
    return await fetchFeed(url, cache);
  } catch (e) {
    if (e instanceof FeedError) throw new CalendarError(e.kind, e.detail);
    throw new CalendarError('network', String(e));
  }
}

/** Sostituisce gli eventi tenendo nascoste le occorrenze che esistono ancora. */
function withEvents(c: ExtCalendar, r: ParseResult, now: number): ExtCalendar {
  const keys = new Set(r.events.map((e) => e.key));
  const next: ExtCalendar = {
    ...c,
    events: r.events,
    hidden: c.hidden.filter((k) => keys.has(k)),
    lastSync: now,
    updatedAt: now,
  };
  delete next.lastError;
  return next;
}

const inFlight = new Map<string, Promise<ExtCalendar | null>>();

/** «Aggiorna ora» (o aggiornamento automatico). Restituisce il calendario aggiornato o null se non serve. */
export function refreshCalendar(id: string): Promise<ExtCalendar | null> {
  const running = inFlight.get(id);
  if (running) return running;
  const p = (async () => {
    const c = extCalendars.peek().find((x) => x.id === id);
    if (!c || c.source.kind !== 'url') return null;
    const src = c.source;
    const now = Date.now();
    try {
      const feed = await fetchFeedOrThrow(src.url, { etag: src.etag, lastModified: src.lastModified });
      const cur = extCalendars.peek().find((x) => x.id === id);
      if (!cur) return null; // rimosso nel frattempo
      const hash = feed.text !== undefined ? textHash(feed.text) : undefined;
      if (feed.status === 'unchanged' || (hash && hash === src.hash)) {
        const next = { ...cur, lastSync: now };
        delete next.lastError;
        await save(next);
        return next;
      }
      const r = parseOrThrow(feed.text ?? '');
      const next = withEvents(cur, r, now);
      next.source = {
        ...src,
        etag: feed.etag,
        lastModified: feed.lastModified,
        hash,
      };
      if (!feed.etag) delete (next.source as { etag?: string }).etag;
      if (!feed.lastModified) delete (next.source as { lastModified?: string }).lastModified;
      await save(next);
      return next;
    } catch (e) {
      const cur = extCalendars.peek().find((x) => x.id === id);
      if (cur) await save({ ...cur, lastError: e instanceof CalendarError ? e.kind : 'network' });
      throw e;
    } finally {
      lastAttempt.set(id, Date.now());
    }
  })();
  inFlight.set(id, p);
  void p.finally(() => inFlight.delete(id)).catch(() => {});
  return p;
}

/** Sostituisce gli eventi di un calendario da file scegliendo di nuovo il file. */
export async function reimportCalendarFile(id: string, text: string, fileName: string) {
  const c = extCalendars.peek().find((x) => x.id === id);
  if (!c) return null;
  const r = parseOrThrow(text);
  const next = withEvents(c, r, Date.now());
  next.source = { kind: 'file', fileName };
  await save(next);
  return { calendar: next, result: r };
}

export async function updateCalendar(
  id: string,
  patch: Partial<Pick<ExtCalendar, 'name' | 'color' | 'visible'>> & { refreshHours?: number },
) {
  const c = extCalendars.peek().find((x) => x.id === id);
  if (!c) return;
  const { refreshHours, ...rest } = patch;
  const next: ExtCalendar = { ...c, ...rest, updatedAt: Date.now() };
  if (refreshHours !== undefined && next.source.kind === 'url')
    next.source = { ...next.source, refreshHours };
  await save(next);
}

/** Rimuove il calendario e i suoi eventi; restituisce la funzione che annulla. */
export async function removeCalendar(id: string): Promise<() => Promise<void>> {
  const c = extCalendars.peek().find((x) => x.id === id);
  if (!c) return async () => {};
  extCalendars.value = extCalendars.peek().filter((x) => x.id !== id);
  eventsRev.value++;
  await repo.delete('calendars', id);
  return async () => {
    await save(c);
  };
}

/** Nasconde una sola occorrenza; restituisce la funzione che annulla. */
export async function hideExternalEvent(calendarId: string, key: string): Promise<() => Promise<void>> {
  const c = extCalendars.peek().find((x) => x.id === calendarId);
  if (!c || c.hidden.includes(key)) return async () => {};
  await save({ ...c, hidden: [...c.hidden, key], updatedAt: Date.now() });
  return async () => {
    const cur = extCalendars.peek().find((x) => x.id === calendarId);
    if (cur) await save({ ...cur, hidden: cur.hidden.filter((k) => k !== key), updatedAt: Date.now() });
  };
}

export async function showAllHidden(calendarId: string) {
  const c = extCalendars.peek().find((x) => x.id === calendarId);
  if (c && c.hidden.length) await save({ ...c, hidden: [], updatedAt: Date.now() });
}

/* ---------------- Aggiornamento automatico mentre l'app è in uso ---------------- */

const lastAttempt = new Map<string, number>();
const RETRY_AFTER_ERROR_MS = 30 * 60_000;

/** Aggiorna, uno alla volta, i calendari sottoscritti il cui intervallo è scaduto. Nessuna rete senza sottoscrizioni. */
export async function refreshDue(now = Date.now()) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  for (const c of extCalendars.peek()) {
    if (!isDue(c, now)) continue;
    const last = lastAttempt.get(c.id);
    if (last && now - last < RETRY_AFTER_ERROR_MS) continue;
    try {
      await refreshCalendar(c.id);
    } catch {
      /* l'errore resta sul calendario (lastError) e si riprova più tardi */
    }
  }
}

let installed = false;
export function installCalendarRefresh() {
  if (installed) return;
  installed = true;
  const tick = () => {
    if (document.visibilityState === 'visible') void refreshDue();
  };
  setTimeout(tick, 5_000);
  setInterval(tick, 15 * 60_000);
  document.addEventListener('visibilitychange', tick);
  window.addEventListener('online', tick);
}
