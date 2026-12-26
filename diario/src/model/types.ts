/**
 * Modello dati v5. Entità separate, nomi leggibili, identificativi stabili
 * e date di creazione/modifica, così che in futuro si possa aggiungere una
 * sincronizzazione cifrata senza migrare i dati.
 *
 * Date: `ISODate` = "YYYY-MM-DD" (giorno di calendario locale).
 * Orari: `LocalDateTime` = "YYYY-MM-DDTHH:mm" (orario locale senza fuso, vedi DECISIONS D10).
 * Istanti: `Timestamp` = millisecondi Unix (creazione/modifica).
 */

import type { EventStyle } from './colors';

export const SCHEMA_VERSION = 5;

export type ISODate = string;
export type LocalDateTime = string;
export type Timestamp = number;
export type Id = string;

export interface Stamped {
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type MoodLevel = 1 | 2 | 3 | 4 | 5;

export const WEATHER_CODES = ['sun', 'partly', 'cloud', 'fog', 'rain', 'storm', 'snow', 'wind'] as const;
export type WeatherCode = (typeof WEATHER_CODES)[number];

export interface Weather {
  code: WeatherCode;
  temperatureC?: number;
  note?: string;
}

/** Giorno: metadati di una data. */
export interface Day extends Stamped {
  date: ISODate;
  mood?: MoodLevel;
  weather?: Weather;
  placeIds?: Id[];
  /** Valori dei contatori del giorno (punto 4 della seconda mandata): id contatore → valore. */
  counters?: Record<Id, number>;
  /** Canzone del giorno (punto 7): una al giorno. */
  song?: import('./song').Song;
  /** Versione dello schema con cui il record è stato scritto. */
  schema: number;
}

export type NoteKind = 'free' | 'dream' | 'reflection' | 'learned' | 'answer';

/** Nota: testo libero o risposta a una domanda guida (C2). */
export interface Note extends Stamped {
  id: Id;
  date: ISODate;
  kind: NoteKind;
  /** Solo per kind === 'answer': id della domanda guida. */
  promptId?: Id;
  /** Testo con formattazione leggera (vedi model/format.ts). */
  text: string;
}

export type Frequency = 'daily' | 'weekly' | 'monthly' | 'yearly';

export interface RecurrenceRule {
  freq: Frequency;
  /** Ogni N giorni/settimane/mesi/anni. Predefinito 1. */
  interval: number;
  /** Ultimo giorno incluso (E7). */
  until?: ISODate;
}

/** Modifica di una singola occorrenza. */
export interface OccurrenceOverride {
  start?: LocalDateTime;
  end?: LocalDateTime;
  title?: string;
  note?: string;
  categoryId?: Id | null;
  style?: EventStyle | null;
}

export type OccurrenceException = { skip: true } | { override: OccurrenceOverride };

/** Impegno. `start`/`end` sono quelli della prima occorrenza; `end` può cadere il giorno dopo (oltre la mezzanotte). */
export interface CalEvent extends Stamped {
  id: Id;
  title: string;
  note: string;
  start: LocalDateTime;
  end: LocalDateTime;
  categoryId: Id | null;
  rule?: RecurrenceRule;
  /** Chiave: data originale dell'occorrenza (ISODate). */
  exceptions?: Record<ISODate, OccurrenceException>;
  /** Minuti di anticipo dei promemoria (es. 10, 60, 1440). */
  reminders: number[];
  /** Se la serie nasce da una divisione «questa e le successive», id della serie originale. */
  seriesOf?: Id;
  /** Colore e pattern scelti per l'impegno (token, vedi model/colors.ts). Senza: colore della categoria. */
  style?: EventStyle;
  /** Tutto il giorno: `start` e `end` sono due mezzanotti, la seconda esclusa. */
  allDay?: boolean;
  /** Luogo scritto a parole (diverso dai luoghi sulla mappa, che sono privati). */
  place?: string;
  /** Impegno nato da una proposta: chi l'ha fatta e da dove viene. */
  origin?: { proposal: Id; agent: string; source?: string; direct?: boolean };
}

/** Un campo cambiato su due telefoni, o una voce eliminata su uno e modificata sull'altro. */
export interface Conflict extends Stamped {
  id: Id;
  store: 'days' | 'events' | 'photos' | 'categories' | 'places' | 'countdowns' | 'counters' | 'calendars' | 'links' | 'prefs';
  key: string;
  /** Per ogni campo: il valore di questo telefono, quello dell'altro e quale è rimasto. */
  fields?: { f: string; mine: unknown; theirs: unknown; kept: 'mine' | 'theirs' }[];
  /** Versione completa di una voce che risulta eliminata: si può ripristinare. */
  deleted?: unknown;
}

/** Collegamento tra il Diario e una nota di Nodario. Vive nel Diario; la nota non viene toccata. */
export interface Link extends Stamped {
  id: Id;
  noteId: string;
  /** Titolo della nota quando è stata collegata: resta leggibile anche se la nota non c'è più. */
  title: string;
  eventId?: Id;
  date?: ISODate;
}

/** Occorrenza calcolata (non salvata). */
export interface Occurrence {
  eventId: Id;
  /** Data originale dell'occorrenza nella serie: chiave per le eccezioni. */
  originalDate: ISODate;
  start: LocalDateTime;
  end: LocalDateTime;
  title: string;
  note: string;
  place?: string;
  allDay?: boolean;
  origin?: CalEvent['origin'];
  categoryId: Id | null;
  recurring: boolean;
  reminders: number[];
  style?: EventStyle;
  /** Occorrenza di un calendario esterno: sola lettura (punto 3 della seconda mandata). */
  external?: { calendarId: Id; calendarName: string; key: string; allDay: boolean };
}

export interface Photo extends Stamped {
  id: Id;
  date: ISODate;
  caption: string;
  width: number;
  height: number;
  mime: string;
  bytes: number;
  /** Chiave del blob a piena risoluzione nello store `blobs`. */
  blobKey: Id;
  /** Chiave della miniatura nello store `blobs`. */
  thumbKey: Id;
}

export interface Category extends Stamped {
  id: Id;
  name: string;
  color: string;
  order: number;
}

export interface Place extends Stamped {
  id: Id;
  name: string;
  lat: number;
  lng: number;
  note: string;
}

export interface Countdown extends Stamped {
  id: Id;
  name: string;
  date: ISODate;
  /** Fissato in cima a Oggi (E6). */
  pinned: boolean;
}

/** Contatore del diario (es. caffè, cacche, km): un valore per giorno, salvato nel giorno. */
export interface Counter extends Stamped {
  id: Id;
  name: string;
  /** Nome di un'icona di ui/icons. */
  icon: string;
  /** Token di colore (vedi model/colors.ts). */
  color: string;
  /** Passo dei pulsanti − e + (predefinito 1). */
  step: number;
  /** Unità facoltativa, es. «km». */
  unit: string;
  /** Disattivato: non compare in Oggi, ma la storia resta. */
  active: boolean;
  order: number;
}

export interface GuidePrompt {
  id: Id;
  /** Testo della domanda; se vuoto si usa l'etichetta tradotta di `builtin`. */
  text: string;
  builtin?: 'dream' | 'reflection' | 'learned';
  enabled: boolean;
}

export type ThemePref = 'system' | 'light' | 'dark';
export type Locale = 'it' | 'en';

export interface Settings {
  id: 'settings';
  schema: number;
  theme: ThemePref;
  dynamicColor: boolean;
  locale: Locale;
  ruledPaper: boolean;
  photoQuality: 'small' | 'medium' | 'high';
  prompts: GuidePrompt[];
  defaultReminders: number[];
  remindersEnabled: boolean;
  memoriesNotification: boolean;
  memoriesNotificationTime: string; // "HH:mm"
  /** Promemoria per scrivere: ora e giorni della settimana (lunedì = 0). */
  writeReminder: boolean;
  writeReminderTime: string;
  writeReminderDays: number[];
  /** Avviso a fine giornata se i contatori non sono stati segnati. */
  counterReminder: boolean;
  counterReminderTime: string;
  /** Ricordi (punto 4): tipi mostrati (vuoto = tutti) e ricordi fissati (chiavi `tipo|data|rif`). */
  memoryKinds: import('./memories').MemoryKind[];
  pinnedMemories: string[];
  /** Il permesso per le notifiche è già stato chiesto una volta (si chiede alla prima funzione che serve). */
  notifAsked?: boolean;
  lock: {
    enabled: boolean;
    autoLockMinutes: number;
    biometric: boolean;
  };
  secureScreen: boolean;
  backup: {
    enabled: boolean;
    everyDays: number;
    lastAt?: Timestamp;
  };
  /** Colori personalizzati (esadecimali) aggiunti alla tavolozza dall'utente. */
  customColors: string[];
  /** Ordine delle sezioni del giorno e sezioni nascoste (punto 8). */
  sections: import('./sections').SectionPrefs;
  /** Il contatore d'esempio è già stato proposto (non si ricrea dopo un'eliminazione). */
  countersSeeded?: boolean;
  onboardingDone: boolean;
  /** Ultima versione di cui l'utente ha visto le novità. */
  lastSeenVersion?: string;
  updatedAt: Timestamp;
}

/** Istantanea completa: formato di esportazione, importazione e migrazione. */
export interface Snapshot {
  format: 'diario-snapshot';
  schema: number;
  exportedAt: Timestamp;
  app: string;
  days: Day[];
  notes: Note[];
  events: CalEvent[];
  photos: Photo[];
  categories: Category[];
  places: Place[];
  countdowns: Countdown[];
  counters: Counter[];
  /** Calendari esterni importati o sottoscritti (punto 3). */
  calendars: import('./extcal').ExtCalendar[];
  /** Collegamenti alle note di Nodario (dalla 6). */
  links?: Link[];
  settings: Settings | null;
}

export function emptySnapshot(now: Timestamp = Date.now()): Snapshot {
  return {
    format: 'diario-snapshot',
    schema: SCHEMA_VERSION,
    exportedAt: now,
    app: '',
    days: [],
    notes: [],
    events: [],
    photos: [],
    categories: [],
    places: [],
    countdowns: [],
    counters: [],
    calendars: [],
    settings: null,
  };
}
