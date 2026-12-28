import type { FileStore, NewAttachment, SqlDriver } from '@nodario/core';

/** `id`: nota chiesta dal Diario, che l'ha già collegata con questo identificativo. */
export interface InboxItem { id?: string; box: string; text: string; subject: string; note: string; app: string | null; at: number; failed: number; files: NewAttachment[] }
export interface Fetched { status: number; url: string; type: string; bytes: Uint8Array }
export interface SaveTarget { work: string; title: string; mime: string }

/** Tutto ciò che dipende dal telefono. L'interfaccia e la logica non sanno su cosa girano. */
export interface Platform {
  readonly native: boolean;
  db: SqlDriver;
  fileUrl(sha: string): string;
  readFile(sha: string): Promise<Uint8Array>;
  hasFile(sha: string): Promise<boolean>;
  /** Salva byte già in memoria (registrazioni, immagini scaricate, ripristino). */
  storeFile(bytes: Uint8Array, name: string, mime: string): Promise<NewAttachment>;
  /** Accesso a pezzi agli allegati, per backup e ripristino. */
  files: FileStore;
  sweep(keep: string[]): Promise<void>;
  pick(types: string[], multiple?: boolean): Promise<NewAttachment[]>;
  camera(video: boolean): Promise<NewAttachment[]>;
  open(a: { sha256: string; name: string; mime: string }, share?: boolean): Promise<void>;
  dictate: ((lang: string) => Promise<string>) | null;
  ocr: ((sha: string, mime: string) => Promise<string>) | null;
  fetch(url: string, o?: { method?: string; headers?: Record<string, string>; body?: string | Uint8Array; timeout?: number }): Promise<Fetched>;
  inbox(): Promise<InboxItem[]>;
  inboxDone(box: string): Promise<void>;
  onInbox(fn: () => void): void;
  secretGet(name: string): Promise<string | null>;
  secretSet(name: string, value: string | null): Promise<void>;
  /** File di lavoro scritto a pezzi e poi consegnato dove decide l'utente. */
  workWrite(name: string, chunk: Uint8Array, reset: boolean): Promise<void>;
  saveAs(t: SaveTarget): Promise<boolean>;
  pickFolder: (() => Promise<{ uri: string; name: string } | null>) | null;
  saveInFolder(uri: string, t: SaveTarget, prefix: string, keep: number): Promise<void>;
  shareText(title: string, text: string): Promise<void>;
  /** Il testo copiato per ultimo; null se il telefono non lo lascia leggere. */
  pasted(): Promise<string | null>;
  haptic(kind: 'light' | 'medium' | 'success'): void;
  widget(last: string): void;
  onBack(fn: () => boolean): void;
  /** `to` è una destinazione come «capture» o «note/<id>»; `diary` dice che si arriva dal Diario. */
  onLaunch(fn: (to: string, diary: boolean) => void): void;
  /** Colore delle strisce dietro orologio e barra dei gesti; solo sul telefono. */
  bars?(color: string): void;
  /** Il Diario, l'altra app dello stesso telefono: ognuna ha il suo archivio, qui passano solo collegamenti. */
  diary: {
    links(note: string): Promise<{ label: string; to: string }[]>;
    open(to: string, note?: { id: string; title: string }): void;
    /** Torna al Diario, da dove si era arrivati. */
    back(): void;
  };
  /** Avvisi già pronti, dal più vicino: sostituiscono quelli di prima. */
  remind(list: { at: number; title: string; text: string }[], channel: string): Promise<void>;
  /** Se il telefono lascia mostrare avvisi; con `ask` lo chiede. */
  canNotify(ask: boolean): Promise<boolean>;
  onResume(fn: () => void): void;
  appSettings(): void;
}
