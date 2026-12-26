import { Capacitor, registerPlugin } from '@capacitor/core';
import type { SqlValue, Stmt } from '@nodario/core/driver';

/**
 * Ponte verso il plugin Android locale `DiarioNative` (app/android/.../DiarioPlugin.java).
 * Raccoglie in un solo posto tutto ciò che serve davvero di nativo (DECISIONS D15).
 */
export interface NodarioNote {
  id: string;
  title: string;
  excerpt: string;
  at: number;
}
export interface DiarioNativePlugin {
  /** Archivio `diario.db`, separato da quello di Nodario. */
  query(o: { sql: string; params: SqlValue[] }): Promise<{ cols: string[]; rows: SqlValue[][] }>;
  batch(o: { stmts: Stmt[] }): Promise<void>;
  /** File delle foto, in base64. */
  photoWrite(o: { name: string; data: string }): Promise<void>;
  photoRead(o: { name: string }): Promise<{ data?: string | null }>;
  photoRemove(o: { names: string[] }): Promise<void>;
  photoList(): Promise<{ names: string[] }>;
  /** Archivio protetto dalle chiavi di Android. */
  secretGet(o: { name: string }): Promise<{ value?: string | null }>;
  secretSet(o: { name: string; value: string }): Promise<void>;
  /** Server già collegato in Nodario, se c'è. */
  nodarioServer(): Promise<{ url?: string | null; key?: string | null }>;
  /** Note di Nodario, in sola lettura: mai quelle private, nel cestino o da rivedere. */
  notesFind(o: { words: string[]; limit: number }): Promise<{ notes: NodarioNote[] }>;
  notesGet(o: { ids: string[] }): Promise<{ notes: NodarioNote[] }>;
  /** Consegna a Nodario una nota nuova: la salva lui, alla sua prossima apertura. */
  noteCreate(o: { id: string; title: string; text: string }): Promise<void>;
  openNodario(o: { to: string }): Promise<void>;
  /** Voci del Diario collegate a una nota, da mostrare in Nodario. Con il PIN attivo la lista è vuota. */
  publishLinks(o: { links: { note: string; label: string; to: string }[] }): Promise<void>;
  /** Controllo periodico delle proposte ad app chiusa. */
  proposalCheck(o: { on: boolean; url?: string; title?: string; one?: string; many?: string; known?: string }): Promise<void>;
  /** FLAG_SECURE: blocca screenshot e anteprima nelle recenti. */
  setSecure(o: { enabled: boolean }): Promise<void>;
  setBackground(o: { color: string }): Promise<void>;
  /** Testo condiviso verso l'app (G2) e azione di avvio (scorciatoie G3, widget G1). Si consuma una volta. */
  consumeLaunch(): Promise<Launch>;
  /** Apre una schermata di sistema. */
  openSettings(o: {
    target: 'autostart' | 'battery' | 'notifications' | 'exactAlarm' | 'app';
  }): Promise<{ opened: boolean }>;
  /** Apre un link https fuori dall'app (browser o app del servizio). */
  openUrl(o: { url: string }): Promise<void>;
  deviceInfo(): Promise<{ manufacturer: string; sdk: number; xiaomi: boolean }>;
  /** Widget (punto 10): tutto ciò che serve ad app chiusa. Contratto in docs/diario/WIDGET.md. */
  syncWidgets(o: WidgetPayload): Promise<void>;
  /** Tocchi su − e + fatti dal widget: restituiti e tolti dalla coda. */
  consumeCounterDeltas(): Promise<{ deltas: { date: string; id: string; delta: number }[] }>;
  /** Colori dinamici Material You (Android 12+). */
  dynamicColors(): Promise<{ available: boolean; light?: string; dark?: string }>;
  /** Dettatura con il riconoscimento vocale di sistema (C4). */
  dictate(o: { language: string }): Promise<{ text: string }>;
  /** Cassaforte biometrica: chiave del diario protetta dal Keystore con autenticazione biometrica. */
  vaultStatus(): Promise<{ available: boolean; stored: boolean }>;
  vaultStore(o: { key: string; title: string; cancel: string }): Promise<void>;
  vaultLoad(o: { title: string; cancel: string }): Promise<{ key: string }>;
  vaultClear(): Promise<void>;
  addListener(
    event: 'launch',
    fn: (d: Launch) => void,
  ): Promise<{ remove: () => Promise<void> }>;
}

export interface Launch {
  sharedText?: string;
  /** new-note, new-event, today, proposals, oppure event/<id>, day/<data> dall'altra app. */
  action?: string;
  /** Aperto da Nodario. */
  from?: string;
  /** Per un impegno nato da una nota: identificativo e titolo della nota. */
  note?: { id: string; title: string };
}

/** Contratto dei widget, versione 3 (docs/diario/WIDGET.md). */
export interface WidgetPayload {
  texts: {
    agendaTitle: string;
    agendaEmpty: string;
    write: string;
    countersTitle: string;
    countersEmpty: string;
    locked: string;
    minus: string;
    plus: string;
    dateFormat: string;
    locale: string;
    proposalsTitle: string;
    proposalsNone: string;
    proposalsOne: string;
    proposalsMany: string;
    /** Accanto al numero grande. */
    proposalsLabel: string;
    proposalsLabelOne: string;
  };
  /** I prossimi 14 giorni; `time` è vuoto per ciò che dura tutto il giorno. */
  agenda: Record<string, { time: string; title: string; color: string }[]>;
  locked: boolean;
  counters: { id: string; name: string; unit: string; step: number }[];
  counterValues: Record<string, Record<string, number>>;
  /** Proposte in attesa: con il PIN attivo solo il numero, senza titoli. */
  proposals: { count: number; next: string[] };
}

export const isNative = () => Capacitor.isNativePlatform();
export const platformName = () => Capacitor.getPlatform();

export const DiarioNative = registerPlugin<DiarioNativePlugin>('DiarioNative');

/** Apre un link https fuori dall'app: sull'APK con un intent, sul web in una nuova scheda senza referrer. */
export async function openExternal(url: string): Promise<void> {
  if (!url.startsWith('https://')) return;
  if (isNative()) await DiarioNative.openUrl({ url });
  else window.open(url, '_blank', 'noopener,noreferrer');
}
