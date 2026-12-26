import { signal } from '@preact/signals';
import type { ISODate } from '../model/types';

/**
 * Navigazione: quattro pagine principali a scorrimento orizzontale e una pila di strati
 * (editor, impegno, strumenti) che salgono dal basso. Il tasto Indietro chiude lo strato in cima.
 */

export type Tab = 'today' | 'calendar' | 'schedule' | 'tools';
export const TABS: Tab[] = ['today', 'calendar', 'schedule', 'tools'];

export type ToolName =
  | 'proposals'
  | 'paste'
  | 'sync'
  | 'agents'
  | 'conflicts'
  | 'stats'
  | 'insights'
  | 'summary'
  | 'year'
  | 'countdowns'
  | 'counters'
  | 'sections'
  | 'calendars'
  | 'hashtags'
  | 'places'
  | 'categories'
  | 'data'
  | 'settings'
  | 'xiaomi'
  | 'changelog';

export type Layer =
  | { type: 'editor'; date: ISODate; focus?: 'note' }
  | {
      type: 'event';
      eventId?: string;
      originalDate?: ISODate;
      date?: ISODate;
      startMin?: number;
      prefill?: { title: string; start: string; end: string; rule?: import('../model/types').RecurrenceRule };
      /** Proposta da correggere prima di accettarla. */
      proposal?: string;
      /** Nota di Nodario da cui nasce l'impegno. */
      note?: { id: string; title: string };
    }
  /** Scelta di una nota di Nodario da collegare a un impegno o a una giornata. */
  | { type: 'notes'; eventId?: string; date?: ISODate }
  | { type: 'tool'; name: ToolName; arg?: string }
  | { type: 'photo'; date: ISODate; index: number }
  | { type: 'extEvent'; calendarId: string; eventKey: string; date: ISODate };

export const tab = signal<Tab>('today');
export const layers = signal<Layer[]>([]);
/** Richiesta di ricerca dall'esterno (es. hashtag). */
export const pendingSearch = signal<string | null>(null);

/** Si è arrivati da Nodario: finiti gli strati, Indietro ci riporta là. */
export const fromNodario = signal(false);

let historyDepth = 0;
/** `history.back()` arriva più tardi: finché manca, i nuovi strati aspettano il loro posto nella cronologia. */
let popsToIgnore = 0;
let toPush = 0;

function push() {
  try {
    history.pushState({ layer: historyDepth + 1 }, '');
    historyDepth++;
  } catch {
    /* ambiente senza history */
  }
}

export function openLayer(l: Layer) {
  layers.value = [...layers.value, l];
  if (popsToIgnore) toPush++;
  else push();
}

/** Chiude lo strato in cima. `fromHistory` evita di tornare indietro due volte. */
export function closeLayer(fromHistory = false) {
  if (!layers.value.length) return false;
  layers.value = layers.value.slice(0, -1);
  if (!fromHistory && toPush) toPush--;
  else if (!fromHistory && historyDepth > 0) {
    historyDepth--;
    popsToIgnore++;
    history.back();
  } else if (fromHistory) historyDepth = Math.max(0, historyDepth - 1);
  return true;
}

export function replaceTopLayer(l: Layer) {
  layers.value = [...layers.value.slice(0, -1), l];
}

export function installHistory() {
  window.addEventListener('popstate', () => {
    if (popsToIgnore) {
      popsToIgnore--;
      if (!popsToIgnore) for (; toPush; toPush--) push();
      return;
    }
    if (layers.value.length) closeLayer(true);
  });
}

export function goTab(t: Tab) {
  fromNodario.value = false;
  tab.value = t;
}
