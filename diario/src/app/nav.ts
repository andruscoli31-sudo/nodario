import { signal } from '@preact/signals';
import type { ISODate } from '../model/types';

/**
 * Navigazione: quattro pagine principali a scorrimento orizzontale e una pila di strati
 * (editor, impegno, strumenti) che salgono dal basso. Il tasto Indietro chiude lo strato in cima.
 */

export type Tab = 'today' | 'calendar' | 'schedule' | 'tools';
export const TABS: Tab[] = ['today', 'calendar', 'schedule', 'tools'];

export type ToolName =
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
    }
  | { type: 'tool'; name: ToolName; arg?: string }
  | { type: 'photo'; date: ISODate; index: number }
  | { type: 'extEvent'; calendarId: string; eventKey: string; date: ISODate };

export const tab = signal<Tab>('today');
export const layers = signal<Layer[]>([]);
/** Richiesta di ricerca dall'esterno (es. hashtag). */
export const pendingSearch = signal<string | null>(null);

let historyDepth = 0;

export function openLayer(l: Layer) {
  layers.value = [...layers.value, l];
  try {
    history.pushState({ layer: layers.value.length }, '');
    historyDepth++;
  } catch {
    /* ambiente senza history */
  }
}

/** Chiude lo strato in cima. `fromHistory` evita di tornare indietro due volte. */
export function closeLayer(fromHistory = false) {
  if (!layers.value.length) return false;
  layers.value = layers.value.slice(0, -1);
  if (!fromHistory && historyDepth > 0) {
    historyDepth--;
    ignoreNextPop = true;
    history.back();
  } else if (fromHistory) historyDepth = Math.max(0, historyDepth - 1);
  return true;
}

export function replaceTopLayer(l: Layer) {
  layers.value = [...layers.value.slice(0, -1), l];
}

let ignoreNextPop = false;
export function installHistory() {
  window.addEventListener('popstate', () => {
    if (ignoreNextPop) {
      ignoreNextPop = false;
      return;
    }
    if (layers.value.length) closeLayer(true);
  });
}

export function goTab(t: Tab) {
  tab.value = t;
}
