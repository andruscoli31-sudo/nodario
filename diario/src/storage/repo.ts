import { Clock, uuid } from '@nodario/core/ids';
import type {
  CalEvent,
  Category,
  Conflict,
  Countdown,
  Counter,
  Day,
  Link,
  Photo,
  Place,
  Settings,
  Snapshot,
} from '../model/types';
import { SCHEMA_VERSION } from '../model/types';
import { withDefaults } from '../model/settings';
import type { ExtCalendar } from '../model/extcal';
import type { Proposal } from '../model/proposals';
import {
  b64,
  exportRawKey,
  generateDEK,
  importRawKey,
  openBytes,
  openJSON,
  sealBytes,
  sealJSON,
  unwrapDEK,
  wrapDEK,
  type KeyEnvelope,
} from './crypto';
import {
  RECORD_STORES,
  SYNCED,
  envelopeFromJSON,
  envelopeToJSON,
  migrate,
  type Env,
  type SqlDriver,
  type Stmt,
  type StoreName,
} from './db';
import { roundValue } from '../model/counters';
import { DEL, countOn, isSilent, join, same, split, type Bundle, type Fields } from './fields';
import type { SqlValue } from '@nodario/core/driver';

/** Contenuto di un giorno come salvato: un record per giorno (DECISIONS D9). */
export type DayBundle = Bundle;

export interface LoadedData {
  days: DayBundle[];
  events: CalEvent[];
  photos: Photo[];
  categories: Category[];
  places: Place[];
  countdowns: Countdown[];
  counters: Counter[];
  calendars: ExtCalendar[];
  proposals: Proposal[];
  links: Link[];
  conflicts: Conflict[];
  prefs: SharedPrefs[];
}
const LOADED = [...RECORD_STORES, 'proposals', 'links', 'conflicts', 'prefs'] as const;
export type EntityOf<S extends StoreName> = LoadedData[S][number];

const keyOf = (store: StoreName, v: { date?: string; id?: string }) => (store === 'days' ? v.date! : v.id!);

export class LockedError extends Error {
  constructor() {
    super('Diario bloccato');
  }
}

/** Voce come viaggia verso il server: ogni campo con il proprio orologio. */
export type Doc = Record<string, [unknown, string]>;
interface RecRow {
  store: string;
  k: string;
  date: string | null;
  v: string;
}
/** Preferenze che seguono il diario su ogni telefono; tema, notifiche e PIN restano di ciascuno. */
const SHARED = ['prompts', 'customColors', 'sections', 'pinnedMemories', 'memoryKinds'] as const;
export interface SharedPrefs extends Pick<Settings, (typeof SHARED)[number]> {
  id: 'shared';
  createdAt: number;
  updatedAt: number;
}
const sharedOf = (s: Settings) => Object.fromEntries(SHARED.map((k) => [k, s[k]])) as Pick<Settings, (typeof SHARED)[number]>;
const MANY = 400;

function groupBy<T>(list: T[], key: (x: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const x of list) {
    const l = m.get(key(x));
    if (l) l.push(x);
    else m.set(key(x), [x]);
  }
  return m;
}

/**
 * Repository: unico punto che legge e scrive l'archivio.
 * Se è attivo il PIN, cifra e decifra in modo trasparente. Ogni scrittura registra quali campi sono
 * cambiati e quando: la sincronizzazione parte da lì, senza che il resto dell'app se ne occupi.
 */
export class Repo {
  private dek: CryptoKey | null = null;
  private envelope: KeyEnvelope | null = null;
  private clock!: Clock;
  private tail: Promise<unknown> = Promise.resolve();
  /** Chiamata dopo ogni scrittura fatta su questo telefono. */
  onLocalChange: () => void = () => {};

  private constructor(private env: Env) {}
  private get db(): SqlDriver {
    return this.env.db;
  }

  static async open(env: Env): Promise<Repo> {
    await migrate(env.db);
    const r = new Repo(env);
    const c = await r.getMeta<ReturnType<typeof envelopeToJSON>>('crypto');
    if (c) r.envelope = envelopeFromJSON(c);
    await r.startClock();
    return r;
  }

  private async startClock() {
    let dev = await this.getMeta<string>('device');
    if (!dev) await this.putMeta('device', (dev = uuid().replace(/-/g, '').slice(0, 12)));
    this.clock = new Clock(dev);
    const [last] = await this.db.query<{ h: string | null }>('SELECT max(h) AS h FROM clocks');
    if (last?.h) this.clock.observe(last.h);
  }
  get device() {
    return this.clock.device;
  }

  /** Una scrittura alla volta: leggere il vecchio e scrivere il nuovo non deve intrecciarsi. */
  private queue<T>(work: () => Promise<T>): Promise<T> {
    const p = this.tail.then(work, work);
    this.tail = p.catch(() => undefined);
    return p;
  }

  get encrypted() {
    return !!this.envelope;
  }
  get locked() {
    return !!this.envelope && !this.dek;
  }

  /* ---------- Chiavi ---------- */

  async unlock(pin: string) {
    if (!this.envelope) return;
    this.dek = await unwrapDEK(this.envelope, pin);
  }
  /** Sblocco con la chiave grezza restituita dalla cassaforte biometrica. */
  async unlockWithRawKey(raw: Uint8Array) {
    this.dek = await importRawKey(raw);
  }
  /** Chiave grezza per la cassaforte biometrica: richiede il PIN. */
  async rawKeyForBiometric(pin: string): Promise<Uint8Array> {
    if (!this.envelope) throw new Error('Cifratura non attiva');
    return exportRawKey(await unwrapDEK(this.envelope, pin, true));
  }
  lock() {
    if (this.envelope) this.dek = null;
  }

  /** Attiva il PIN e cifra tutto (anche le foto). Riprendibile: i record misti si leggono comunque. */
  async enableEncryption(pin: string, onProgress?: (done: number, total: number) => void) {
    if (this.envelope) throw new Error('Cifratura già attiva');
    const dek = await generateDEK();
    const env = await wrapDEK(dek, pin);
    const raw = await importRawKey(await exportRawKey(dek));
    await this.queue(async () => {
      // Prima la chiave (così un'interruzione non lascia dati cifrati senza chiave), poi i dati.
      await this.putMeta('crypto', envelopeToJSON(env));
      this.envelope = env;
      this.dek = raw;
      await this.recodeAll(onProgress);
    });
  }

  async changePin(oldPin: string, newPin: string) {
    if (!this.envelope) throw new Error('Cifratura non attiva');
    const dek = await unwrapDEK(this.envelope, oldPin, true);
    const env = await wrapDEK(dek, newPin);
    await this.putMeta('crypto', envelopeToJSON(env));
    this.envelope = env;
  }

  /** Disattiva il PIN: decifra tutto e poi elimina la chiave. */
  async disableEncryption(pin: string, onProgress?: (done: number, total: number) => void) {
    if (!this.envelope) return;
    const env = this.envelope;
    const key = await unwrapDEK(env, pin);
    await this.queue(async () => {
      this.dek = null;
      this.envelope = null;
      try {
        await this.recodeAll(onProgress, key);
      } catch (e) {
        this.envelope = env;
        this.dek = key;
        throw e;
      }
      await this.db.batch([{ sql: `DELETE FROM meta WHERE k = 'crypto'` }]);
    });
  }

  /** Un PIN attivato a metà (telefono spento durante la cifratura) si completa al primo sblocco. */
  async finishEncryption() {
    if (!this.envelope || !this.dek) return;
    const [r] = await this.db.query<{ n: number }>(
      `SELECT (SELECT count(*) FROM recs WHERE v NOT LIKE '~%') + (SELECT count(*) FROM blobs WHERE enc = 0) AS n`,
    );
    if (r?.n) await this.queue(() => this.recodeAll());
  }

  /** Ricodifica tutti i record secondo lo stato attuale (cifrato o no), a blocchi. */
  private async recodeAll(onProgress?: (done: number, total: number) => void, readKey = this.dek) {
    const keys = await this.db.query<{ store: string; k: string }>('SELECT store, k FROM recs');
    const blobs = await this.db.query<{ k: string }>('SELECT k FROM blobs');
    const total = keys.length + blobs.length;
    let done = 0;
    for (let i = 0; i < keys.length; i += 50) {
      const out: Stmt[] = [];
      for (const { store, k } of keys.slice(i, i + 50)) {
        const [r] = await this.db.query<RecRow>('SELECT * FROM recs WHERE store = ? AND k = ?', [store, k]);
        if (!r) continue;
        const v = await this.encode(await this.decode(r.v, readKey));
        out.push({ sql: 'UPDATE recs SET v = ? WHERE store = ? AND k = ?', params: [v, store, k] });
      }
      await this.db.batch(out);
      done += Math.min(50, keys.length - i);
      onProgress?.(done, total);
    }
    for (const { k } of blobs) {
      const [r] = await this.blobRows([k]);
      const b = r && r.enc !== (this.envelope ? 1 : 0) ? await this.readBlob(r, readKey) : null;
      if (r && b) {
        await this.db.batch([await this.saveBlob(k, b)]);
        await this.env.files.remove([r.file]);
      }
      onProgress?.(++done, total);
    }
  }

  /* ---------- Codifica ---------- */

  private async encode(v: unknown): Promise<string> {
    if (!this.envelope) return JSON.stringify(v);
    if (!this.dek) throw new LockedError();
    const s = await sealJSON(this.dek, v);
    const all = new Uint8Array(12 + s.ct.byteLength);
    all.set(s.iv);
    all.set(new Uint8Array(s.ct), 12);
    return '~' + b64.enc(all);
  }
  private async decode<T>(v: string, key = this.dek): Promise<T> {
    if (v[0] !== '~') return JSON.parse(v) as T;
    if (!key) throw new LockedError();
    const all = b64.dec(v.slice(1));
    return openJSON<T>(key, { iv: all.slice(0, 12), ct: all.slice(12).buffer });
  }

  private blobRows(keys: string[]) {
    return this.db.query<{ k: string; mime: string; file: string; enc: number }>(
      'SELECT * FROM blobs WHERE k IN (SELECT value FROM json_each(?))',
      [JSON.stringify(keys)],
    );
  }
  private async readBlob(r: { mime: string; file: string; enc: number }, key = this.dek): Promise<Blob | null> {
    const raw = await this.env.files.read(r.file);
    if (!raw) return null;
    if (!r.enc) return new Blob([raw as BlobPart], { type: r.mime });
    if (!key) throw new LockedError();
    const data = await openBytes(key, { iv: raw.slice(0, 12), ct: raw.slice(12).buffer });
    return new Blob([data], { type: r.mime });
  }
  /** Scrive il file e restituisce la riga che lo rende visibile: prima il contenuto, poi il riferimento. */
  private async saveBlob(k: string, blob: Blob): Promise<Stmt> {
    let bytes = new Uint8Array(await blob.arrayBuffer());
    if (this.envelope) {
      if (!this.dek) throw new LockedError();
      const s = await sealBytes(this.dek, bytes);
      bytes = new Uint8Array(12 + s.ct.byteLength);
      bytes.set(s.iv);
      bytes.set(new Uint8Array(s.ct), 12);
    }
    const file = uuid();
    await this.env.files.write(file, bytes);
    return {
      sql: 'INSERT OR REPLACE INTO blobs(k, mime, file, enc, bytes) VALUES(?, ?, ?, ?, ?)',
      params: [k, blob.type || 'image/jpeg', file, this.envelope ? 1 : 0, blob.size],
    };
  }

  /* ---------- Lettura ---------- */

  private async one<T>(store: StoreName, k: string): Promise<T | null> {
    const [r] = await this.db.query<{ v: string }>('SELECT v FROM recs WHERE store = ? AND k = ?', [store, k]);
    return r ? this.decode<T>(r.v) : null;
  }
  private async many(store: StoreName, keys: string[]): Promise<Map<string, unknown>> {
    const out = new Map<string, unknown>();
    for (let i = 0; i < keys.length; i += MANY) {
      const rows = await this.db.query<{ k: string; v: string }>(
        'SELECT k, v FROM recs WHERE store = ? AND k IN (SELECT value FROM json_each(?))',
        [store, JSON.stringify(keys.slice(i, i + MANY))],
      );
      await Promise.all(rows.map(async (r) => out.set(r.k, await this.decode(r.v))));
    }
    return out;
  }

  async get<S extends StoreName>(store: S, k: string): Promise<EntityOf<S> | null> {
    return this.one<EntityOf<S>>(store, k);
  }

  async loadDay(date: string): Promise<DayBundle | null> {
    const b = await this.one<DayBundle>('days', date);
    return b && plain(b);
  }

  async loadAll(): Promise<LoadedData> {
    if (this.locked) throw new LockedError();
    const out = Object.fromEntries(LOADED.map((s) => [s, []])) as unknown as Record<string, unknown[]>;
    const rows = await this.db.query<{ store: string; v: string }>('SELECT store, v FROM recs ORDER BY store, k');
    const vals = await Promise.all(rows.map((r) => this.decode(r.v)));
    rows.forEach((r, i) => {
      if (r.store !== 'days') out[r.store]?.push(vals[i]);
      else if (!isEmptyBundle(vals[i] as DayBundle)) out.days!.push(plain(vals[i] as DayBundle));
    });
    return out as unknown as LoadedData;
  }

  /** Decisioni sulle proposte prese senza rete, dalla più vecchia. */
  async unsentProposals(): Promise<Proposal[]> {
    const rows = await this.db.query<{ v: string }>(`SELECT v FROM recs WHERE store = 'proposals'`);
    const all = await Promise.all(rows.map((r) => this.decode<Proposal>(r.v)));
    return all.filter((p) => p.unsent).sort((a, b) => (a.decidedAt ?? 0) - (b.decidedAt ?? 0));
  }

  async photosOn(date: string): Promise<Photo[]> {
    const rows = await this.db.query<{ v: string }>(`SELECT v FROM recs WHERE store = 'photos' AND date = ?`, [
      date,
    ]);
    return Promise.all(rows.map((r) => this.decode<Photo>(r.v)));
  }

  async getBlob(key: string): Promise<Blob | null> {
    const [r] = await this.blobRows([key]);
    return r ? this.readBlob(r) : null;
  }
  async blobKeys(): Promise<string[]> {
    return (await this.db.query<{ k: string }>('SELECT k FROM blobs')).map((r) => r.k);
  }

  /* ---------- Scrittura ---------- */

  /**
   * Prepara le istruzioni per portare una voce da `old` a `next` (null = non c'è).
   * `stamp` è l'orologio da usare per i campi cambiati; se il campo ne ha già uno più alto
   * lo si supera di poco, perché chi scrive adesso ha visto quel valore.
   */
  private async change(
    store: StoreName,
    k: string,
    old: unknown,
    next: unknown,
    stamp: string,
    clocks: { f: string; h: string }[],
  ): Promise<Stmt[]> {
    const out: Stmt[] = [];
    let before: Fields = old ? split(store, old) : {};
    if (store === 'days' && next) {
      const b = next as DayBundle;
      const parts = countOn((old as DayBundle | null)?.parts ?? {}, b.day?.counters, stamp.slice(22));
      next = { ...b, parts };
    }
    let after: Fields = next ? split(store, next) : {};
    if (store !== 'days') {
      const gone = clocks.some((c) => c.f === DEL);
      if (!next) {
        // Un'eliminazione cambia solo il proprio segno: gli orologi degli altri campi restano com'erano.
        before = {};
        after = { [DEL]: 1 };
      } else if (!old && gone) after[DEL] = 0;
    }
    if (SYNCED.includes(store)) {
      const changed = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(
        (f) => !same(before[f], after[f]),
      );
      if (changed.length)
        out.push({
          sql: `INSERT INTO clocks(store, k, f, h) SELECT ?, ?, value, ? FROM json_each(?) WHERE true
            ON CONFLICT DO UPDATE SET h = CASE WHEN excluded.h > h THEN excluded.h ELSE h || '+' END`,
          params: [store, k, stamp, JSON.stringify(changed)],
        });
    }
    const drop = !next || (store === 'days' && isEmptyBundle(next as DayBundle) && !hasParts(next as DayBundle));
    out.push(drop ? { sql: 'DELETE FROM recs WHERE store = ? AND k = ?', params: [store, k] } : await this.row(store, k, next));
    return out;
  }
  private async row(store: StoreName, k: string, v: unknown): Promise<Stmt> {
    return {
      sql: 'INSERT OR REPLACE INTO recs(store, k, date, v) VALUES(?, ?, ?, ?)',
      params: [store, k, store === 'photos' ? (v as Photo).date : null, await this.encode(v)],
    };
  }
  private async clocksOf(store: StoreName, k: string) {
    return this.db.query<{ f: string; h: string; b: string }>(
      'SELECT f, h, b FROM clocks WHERE store = ? AND k = ?',
      [store, k],
    );
  }
  private async write(store: StoreName, items: { k: string; v: unknown }[], extra: Stmt[] = []) {
    if (this.locked) throw new LockedError();
    const out: Stmt[] = [];
    for (const { k, v } of items) {
      const old = await this.one(store, k);
      if (!v && !old) continue;
      out.push(...(await this.change(store, k, old, v, this.clock.tick(), await this.clocksOf(store, k))));
    }
    await this.db.batch([...out, ...extra]);
    this.onLocalChange();
  }

  async put<S extends StoreName>(store: S, v: EntityOf<S>) {
    await this.putMany(store, [v]);
  }
  async putMany<S extends StoreName>(store: S, list: EntityOf<S>[]) {
    await this.queue(() => this.write(store, list.map((v) => ({ k: keyOf(store, v as { id?: string }), v }))));
  }
  async delete(store: StoreName, key: string) {
    await this.queue(() => this.write(store, [{ k: key, v: null }]));
  }

  /** Rimette al loro posto alcuni campi di una voce (dai conflitti). Falso se la voce non c'è più. */
  async applyFields(store: StoreName, k: string, values: Fields): Promise<boolean> {
    return this.queue(async () => {
      const old = await this.one<unknown>(store, k);
      if (!old && store !== 'days') return false;
      const f = { ...split(store, old ?? { date: k, day: null, notes: [] }) };
      for (const [name, v] of Object.entries(values)) {
        if (v === null || v === undefined) delete f[name];
        else f[name] = v;
      }
      const next = join(store, k, f) as { updatedAt?: number };
      if (store !== 'days') next.updatedAt = Date.now();
      await this.write(store, [{ k, v: next }]);
      return true;
    });
  }

  /** Salva un giorno; se è vuoto (niente umore, meteo, luoghi, note) lo elimina. Le foto hanno uno store proprio, quindi non si perdono mai (bug A1). */
  async putDay(b: DayBundle, base?: DayBundle | null): Promise<DayBundle> {
    if (base === undefined) {
      await this.put('days', b);
      return b;
    }
    // Nel frattempo può essere arrivata una modifica da un altro telefono: si scrive solo ciò che è
    // cambiato rispetto a `base`, la versione da cui la persona è partita.
    return this.queue(async () => {
      const old = await this.one<DayBundle>('days', b.date);
      const was = split('days', { ...(base ?? { date: b.date, day: null, notes: [] }), parts: undefined });
      const now = split('days', { ...b, parts: undefined });
      const f = split('days', { ...(old ?? { date: b.date, day: null, notes: [] }), parts: undefined });
      for (const k of new Set([...Object.keys(was), ...Object.keys(now)]))
        if (!same(was[k], now[k])) {
          if (now[k] === undefined) delete f[k];
          else f[k] = now[k];
        }
      const next = join('days', b.date, f) as DayBundle;
      const counters: Record<string, number> = { ...(old?.day?.counters ?? {}) };
      const a = base?.day?.counters ?? {}, c = b.day?.counters ?? {};
      for (const k of new Set([...Object.keys(a), ...Object.keys(c)])) counters[k] = roundValue((counters[k] ?? 0) + (c[k] ?? 0) - (a[k] ?? 0));
      for (const k of Object.keys(counters)) if (counters[k]! <= 0) delete counters[k];
      if (Object.keys(counters).length) {
        const t = b.day?.updatedAt ?? Date.now();
        next.day = { ...(next.day ?? { date: b.date, schema: SCHEMA_VERSION, createdAt: t, updatedAt: t }), counters };
      }
      await this.write('days', [{ k: b.date, v: next }]);
      return plain(next);
    });
  }

  async putPhoto(meta: Photo, full: Blob, thumb: Blob | null) {
    await this.queue(async () => {
      const blobs = [await this.saveBlob(meta.blobKey, full)];
      if (thumb && meta.thumbKey !== meta.blobKey) blobs.push(await this.saveBlob(meta.thumbKey, thumb));
      await this.write('photos', [{ k: meta.id, v: meta }], blobs);
    });
  }
  /** File di una foto già presente (arrivato da un altro telefono). */
  async putBlob(key: string, blob: Blob) {
    await this.queue(async () => this.db.batch([await this.saveBlob(key, blob)]));
  }

  /** Elimina definitivamente metadati e file di una foto (dopo la scadenza dell'annullamento). */
  async deletePhoto(p: Photo) {
    await this.queue(async () => {
      const files = (await this.blobRows([p.blobKey, p.thumbKey])).map((r) => r.file);
      await this.write('photos', [{ k: p.id, v: null }], [
        { sql: 'DELETE FROM blobs WHERE k IN (?, ?)', params: [p.blobKey, p.thumbKey] },
      ]);
      await this.env.files.remove(files);
    });
  }

  /** Blob senza metadati (orfani). */
  async orphanBlobs(): Promise<string[]> {
    const rows = await this.db.query<{ v: string }>(`SELECT v FROM recs WHERE store = 'photos'`);
    const photos = await Promise.all(rows.map((r) => this.decode<Photo>(r.v)));
    const used = new Set(photos.flatMap((p) => [p.blobKey, p.thumbKey]));
    return (await this.blobKeys()).filter((k) => !used.has(k));
  }
  /** Toglie i file scritti a metà e quelli delle foto eliminate altrove. */
  async sweep() {
    if (this.locked) return;
    await this.queue(async () => {
      const orphans = await this.orphanBlobs();
      if (orphans.length)
        await this.db.batch([
          { sql: 'DELETE FROM blobs WHERE k IN (SELECT value FROM json_each(?))', params: [JSON.stringify(orphans)] },
        ]);
      const used = new Set((await this.db.query<{ file: string }>('SELECT file FROM blobs')).map((r) => r.file));
      const extra = (await this.env.files.list()).filter((f) => !used.has(f));
      if (extra.length) await this.env.files.remove(extra);
    });
  }

  /* ---------- Impostazioni (sempre in chiaro: servono prima dello sblocco) ---------- */

  async getSettings(): Promise<Settings> {
    return withDefaults(await this.getMeta<Settings>('settings'));
  }
  async putSettings(s: Settings) {
    await this.putMeta('settings', s);
    if (this.locked) return;
    const cur = await this.one<SharedPrefs>('prefs', 'shared');
    if (same(sharedOf(cur ? withDefaults(cur as unknown as Partial<Settings>) : withDefaults(null)), sharedOf(s))) return;
    await this.put('prefs', { ...sharedOf(s), id: 'shared', createdAt: cur?.createdAt ?? Date.now(), updatedAt: Date.now() });
  }
  /** Porta nelle impostazioni le preferenze arrivate da un altro telefono. */
  async adoptShared(): Promise<Settings | null> {
    const cur = await this.one<SharedPrefs>('prefs', 'shared');
    const s = await this.getSettings();
    if (!cur || same(sharedOf(cur as unknown as Settings), sharedOf(s))) return null;
    const { id: _i, createdAt: _c, updatedAt: _u, ...rest } = cur;
    const next = withDefaults({ ...s, ...rest });
    await this.putMeta('settings', next);
    return next;
  }
  async getMeta<T>(k: string): Promise<T | undefined> {
    const [r] = await this.db.query<{ v: string }>('SELECT v FROM meta WHERE k = ?', [k]);
    return r ? (JSON.parse(r.v) as T) : undefined;
  }
  async putMeta(k: string, v: unknown) {
    await this.db.batch([
      v === undefined || v === null
        ? { sql: 'DELETE FROM meta WHERE k = ?', params: [k] }
        : { sql: 'INSERT OR REPLACE INTO meta(k, v) VALUES(?, ?)', params: [k, JSON.stringify(v)] },
    ]);
  }

  /* ---------- Istantanee: esportazione, importazione, migrazione ---------- */

  async snapshot(app: string): Promise<Snapshot> {
    const all = await this.loadAll();
    return {
      format: 'diario-snapshot',
      schema: 5,
      exportedAt: Date.now(),
      app,
      days: all.days.map((b) => b.day).filter((d): d is Day => !!d),
      notes: all.days.flatMap((b) => b.notes),
      events: all.events,
      photos: all.photos,
      categories: all.categories,
      places: all.places,
      countdowns: all.countdowns,
      counters: all.counters,
      calendars: all.calendars,
      links: all.links,
      settings: await this.getSettings(),
    };
  }

  /**
   * Scrive un'istantanea in un'unica transazione (migrazione e importazione); se qualcosa fallisce,
   * non viene scritto nulla. mode 'replace' svuota prima gli store; 'merge' aggiunge e sovrascrive per id.
   *
   * I campi importati portano la data che avevano nel backup, con la stessa firma su ogni telefono:
   * importare lo stesso backup su due telefoni non raddoppia i contatori e non riporta indietro le
   * modifiche fatte dopo.
   */
  async writeSnapshot(s: Snapshot, blobs: Map<string, Blob>, mode: 'replace' | 'merge', settings = true) {
    await this.queue(async () => {
      if (this.locked) throw new LockedError();
      const notesByDay = groupBy(s.notes, (n) => n.date);
      const dayMap = new Map(s.days.map((d) => [d.date, d]));
      const dates = [...new Set([...dayMap.keys(), ...notesByDay.keys()])];
      const out: Stmt[] = [];
      const written: string[] = [];
      const add = async (store: StoreName, list: { k: string; v: unknown; at: number }[]) => {
        const have = await this.many(
          store,
          list.map((x) => x.k),
        );
        const clocks = groupBy(
          await this.db.query<{ k: string; f: string; h: string }>(
            'SELECT k, f, h FROM clocks WHERE store = ?',
            [store],
          ),
          (c) => c.k,
        );
        for (const { k, v, at } of list) {
          const old = have.get(k) ?? null;
          // la foto si unisce solo se il file c'è: qui arriva già filtrata
          const stamp = `${String(at || 1).padStart(15, '0')}-00000-import`;
          out.push(...(await this.change(store, k, old, v, stamp, clocks.get(k) ?? [])));
        }
      };
      if (mode === 'replace') {
        const tick = this.clock.tick();
        for (const st of RECORD_STORES) {
          const incoming = new Set(st === 'days' ? dates : (s[st] ?? []).map((x) => x.id));
          const rows = await this.db.query<{ k: string; v: string }>('SELECT k, v FROM recs WHERE store = ?', [st]);
          for (const r of rows) {
            if (incoming.has(r.k)) continue;
            const old = await this.decode(r.v);
            const empty = st === 'days' ? { date: r.k, day: null, notes: [] } : null;
            out.push(...(await this.change(st, r.k, old, empty, tick, [])));
          }
        }
      }
      const existing = await this.many('days', dates);
      await add(
        'days',
        dates.map((date) => {
          const prev = mode === 'merge' ? (existing.get(date) as DayBundle | undefined) : undefined;
          const incoming = notesByDay.get(date) ?? [];
          const day = dayMap.get(date) ?? prev?.day ?? null;
          const notes = prev ? mergeById(prev.notes, incoming) : incoming;
          return { k: date, v: { date, day, notes }, at: Math.max(day?.updatedAt ?? 0, ...incoming.map((n) => n.updatedAt)) };
        }),
      );
      for (const st of [...RECORD_STORES.filter((x) => x !== 'days'), 'links'] as const)
        await add(
          st,
          (s[st] ?? []).map((v) => ({ k: v.id, v, at: v.updatedAt })),
        );
      const old = mode === 'replace' ? await this.db.query<{ k: string; file: string }>('SELECT k, file FROM blobs') : await this.blobRows([...blobs.keys()]);
      try {
        if (mode === 'replace') out.push({ sql: 'DELETE FROM blobs' });
        for (const [k, b] of blobs) {
          const st = await this.saveBlob(k, b);
          written.push(st.params![2] as string);
          out.push(st);
        }
        if (settings && s.settings)
          out.push({
            sql: `INSERT OR REPLACE INTO meta(k, v) VALUES('settings', ?)`,
            params: [JSON.stringify(withDefaults(s.settings))],
          });
        await this.db.batch(out);
      } catch (e) {
        await this.env.files.remove(written).catch(() => {});
        throw e;
      }
      await this.env.files.remove(old.map((r) => r.file)).catch(() => {});
    });
    this.onLocalChange();
  }

  /** Reset completo (bug A2): tutto, compresi chiave di cifratura, impostazioni e collegamento al server. */
  /** Spazio occupato da database e foto. */
  async usedBytes(): Promise<number> {
    const [r] = await this.db.query<{ n: number }>(
      `SELECT (SELECT coalesce(sum(length(v)), 0) FROM recs) + (SELECT coalesce(sum(bytes), 0) FROM blobs) AS n`,
    );
    return r?.n ?? 0;
  }

  async wipeAll() {
    await this.queue(async () => {
      await this.db.batch(['recs', 'blobs', 'meta', 'clocks', 'revs'].map((t) => ({ sql: `DELETE FROM ${t}` })));
      this.envelope = null;
      this.dek = null;
      await this.env.files.remove(await this.env.files.list());
    });
    await this.startClock();
  }

  async counts() {
    const out: Record<string, number> = Object.fromEntries(RECORD_STORES.map((s) => [s, 0]));
    for (const r of await this.db.query<{ store: string; n: number }>(
      'SELECT store, count(*) AS n FROM recs GROUP BY store',
    ))
      out[r.store] = r.n;
    const [b] = await this.db.query<{ n: number }>('SELECT count(*) AS n FROM blobs');
    out.blobs = b?.n ?? 0;
    return out;
  }

  /* ---------- Sincronizzazione ---------- */

  /** Voci con almeno un campo da inviare. */
  async dirty(stores: StoreName[], limit: number): Promise<{ store: StoreName; k: string }[]> {
    return this.db.query(
      `SELECT DISTINCT store, k FROM clocks WHERE h <> b AND store IN (SELECT value FROM json_each(?)) LIMIT ?`,
      [JSON.stringify(stores), limit],
    );
  }
  async dirtyCount(stores: StoreName[]): Promise<number> {
    const [r] = await this.db.query<{ n: number }>(
      `SELECT count(*) AS n FROM (SELECT DISTINCT store, k FROM clocks WHERE h <> b AND store IN (SELECT value FROM json_each(?)))`,
      [JSON.stringify(stores)],
    );
    return r?.n ?? 0;
  }
  /** Voce completa di orologi, da inviare. */
  async doc(store: StoreName, k: string): Promise<{ doc: Doc; rev: number }> {
    const v = await this.one(store, k);
    const fields = v ? split(store, v) : {};
    const doc: Doc = {};
    for (const c of await this.clocksOf(store, k)) {
      if (c.f === DEL) doc[DEL] = [v ? 0 : 1, c.h];
      else if (v || store === 'days') doc[c.f] = [fields[c.f] ?? null, c.h];
    }
    const [r] = await this.db.query<{ rev: number }>('SELECT rev FROM revs WHERE store = ? AND k = ?', [store, k]);
    return { doc, rev: r?.rev ?? 0 };
  }
  /** Il server ha accettato `doc`: quei campi non sono più da inviare, salvo modifiche fatte nel frattempo. */
  async sent(items: { store: StoreName; k: string; doc: Doc; rev: number }[]) {
    const out: Stmt[] = [];
    for (const { store, k, doc, rev } of items) {
      out.push({
        sql: `UPDATE clocks SET b = j.h FROM (SELECT json_extract(value, '$[0]') AS f, json_extract(value, '$[1]') AS h FROM json_each(?)) AS j
          WHERE clocks.store = ? AND clocks.k = ? AND clocks.f = j.f`,
        params: [JSON.stringify(Object.entries(doc).map(([f, x]) => [f, x[1]])), store, k],
      });
      if (doc[DEL]?.[0] === 1)
        out.push({ sql: `UPDATE clocks SET b = h WHERE store = ? AND k = ? AND f <> ?`, params: [store, k, DEL] });
      out.push(this.revStmt(store, k, rev));
    }
    await this.queue(() => this.db.batch(out));
  }
  private revStmt(store: StoreName, k: string, rev: number): Stmt {
    return { sql: 'INSERT OR REPLACE INTO revs(store, k, rev) VALUES(?, ?, ?)', params: [store, k, rev] };
  }

  /**
   * Unisce le voci arrivate dal server, campo per campo. Se lo stesso campo è cambiato qui e altrove
   * vince la modifica più recente e l'altra resta leggibile tra i conflitti. Un'eliminazione vince
   * sulle modifiche fatte senza saperlo, e la versione persa si può ripristinare.
   * Restituisce le voci cambiate.
   */
  async receive(items: { store: StoreName; k: string; doc: Doc; rev: number }[]): Promise<number> {
    let changed = 0;
    await this.queue(async () => {
      if (this.locked) throw new LockedError();
      for (const it of items) if (await this.merge(it.store, it.k, it.doc, it.rev)) changed++;
    });
    return changed;
  }

  private async merge(store: StoreName, k: string, remote: Doc, rev: number): Promise<boolean> {
    const [seen] = await this.db.query<{ rev: number }>('SELECT rev FROM revs WHERE store = ? AND k = ?', [store, k]);
    if (seen && seen.rev === rev) return false;
    const old = await this.one<unknown>(store, k);
    const mine = old ? split(store, old) : {};
    const clocks = new Map((await this.clocksOf(store, k)).map((c) => [c.f, c]));
    const out: Stmt[] = [];
    const fields: Fields = { ...mine };
    const lost: { f: string; mine: unknown; theirs: unknown; kept: 'mine' | 'theirs' }[] = [];
    const theirs: Fields = {};
    const set = (f: string, h: string, b: string) =>
      out.push({
        sql: 'INSERT OR REPLACE INTO clocks(store, k, f, h, b) VALUES(?, ?, ?, ?, ?)',
        params: [store, k, f, h, b],
      });
    const isDirty = (c?: { h: string; b: string }) => !!c && c.h !== c.b;
    const wasGone = clocks.has(DEL) && !old;
    let gone = wasGone;
    let editedThere = false;

    for (const [f, [v, h]] of Object.entries(remote)) {
      this.clock.observe(h);
      if (f !== DEL) theirs[f] = v;
      const c = clocks.get(f);
      if (c && c.h === h) {
        if (c.b !== h) set(f, h, h);
        continue;
      }
      if (f !== DEL && !isSilent(f, store) && c?.b !== h) editedThere = true;
      if (!isDirty(c)) {
        if (c && c.h > h) {
          set(f, c.h, h); // il server è rimasto indietro: si rimanda la nostra
          continue;
        }
        if (f === DEL) gone = v === 1;
        else fields[f] = v;
        set(f, h, h);
        continue;
      }
      if (h === c!.b) continue; // cambiato solo qui
      const wins = h > c!.h;
      if (f === DEL) {
        if (wins) gone = v === 1;
        set(f, wins ? h : c!.h, h);
      } else {
        if (!same(fields[f], v) && !isSilent(f, store) && !wasGone && !(wins && fromBackup(c!.h)))
          lost.push({ f, mine: fields[f] ?? null, theirs: v, kept: wins ? 'theirs' : 'mine' });
        if (wins) fields[f] = v;
        set(f, wins ? h : c!.h, h);
      }
    }
    // Campi che il server non ha (server svuotato o nuovo): si rimandano.
    for (const [f, c] of clocks) if (!(f in remote) && c.b && !(remote[DEL]?.[0] === 1)) set(f, c.h, '');

    // Una voce ripristinata altrove torna intera, anche nei campi che qui non risultano cambiati.
    if (wasGone && !gone) for (const [f, v] of Object.entries(theirs)) if (!(f in fields)) fields[f] = v;

    if (store !== 'days' && gone) {
      const editedHere = [...clocks].some(([f, c]) => f !== DEL && !isSilent(f, store) && isDirty(c) && !fromBackup(c.h));
      if (!wasGone && old && editedHere) await this.addConflict(out, store, k, { deleted: old });
      else if (wasGone && isDirty(clocks.get(DEL)) && editedThere && remote[DEL]?.[0] !== 1)
        await this.addConflict(out, store, k, { deleted: join(store, k, theirs) });
      if (!wasGone) out.push({ sql: `UPDATE clocks SET b = h WHERE store = ? AND k = ? AND f <> ?`, params: [store, k, DEL] });
      out.push({ sql: 'DELETE FROM recs WHERE store = ? AND k = ?', params: [store, k] });
    } else {
      if (lost.length && store !== 'conflicts' && store !== 'prefs') await this.addConflict(out, store, k, { fields: lost });
      const next = join(store, k, fields);
      if (store === 'days' && isEmptyBundle(next as DayBundle) && !hasParts(next as DayBundle))
        out.push({ sql: 'DELETE FROM recs WHERE store = ? AND k = ?', params: [store, k] });
      else out.push(await this.row(store, k, next));
    }
    out.push(this.revStmt(store, k, rev));
    await this.db.batch(out);
    return true;
  }

  private async addConflict(
    out: Stmt[],
    store: StoreName,
    k: string,
    what: Pick<Conflict, 'fields' | 'deleted'>,
  ) {
    const now = Date.now();
    const c: Conflict = { id: 'x' + uuid(), store: store as Conflict['store'], key: k, ...what, createdAt: now, updatedAt: now };
    out.push(...(await this.change('conflicts', c.id, null, c, this.clock.tick(), [])));
  }

  /** Dimentica ciò che il server sa: serve quando ci si collega a un altro server o se ne riparte da zero. */
  async forgetServer() {
    await this.queue(() => this.db.batch([{ sql: `UPDATE clocks SET b = ''` }, { sql: 'DELETE FROM revs' }]));
  }

  /** Accesso diretto per le prove. */
  raw<T = Record<string, SqlValue>>(sql: string, params: SqlValue[] = []) {
    return this.db.query<T>(sql, params);
  }
}

/** Il valore viene da un backup: se altrove è stato cambiato dopo, non è una modifica persa. */
const fromBackup = (h: string) => h.endsWith('-import');
const plain = ({ parts: _p, ...b }: DayBundle): DayBundle => b;
/** Restano contributi da ricordare anche se il totale è zero (un telefono ha aggiunto, l'altro tolto). */
const hasParts = (b: DayBundle) => Object.values(b.parts ?? {}).some((by) => Object.values(by).some((n) => n !== 0));

export function isEmptyBundle(b: DayBundle): boolean {
  const d = b.day;
  const dayEmpty =
    !d ||
    (!d.mood &&
      !d.weather &&
      !(d.placeIds && d.placeIds.length) &&
      !d.song &&
      !Object.values(d.counters ?? {}).some((v) => v !== 0));
  return dayEmpty && !b.notes.some((n) => n.text.trim());
}

function mergeById<T extends { id: string; updatedAt: number }>(a: T[], b: T[]): T[] {
  const m = new Map(a.map((x) => [x.id, x]));
  for (const x of b) {
    const cur = m.get(x.id);
    if (!cur || x.updatedAt >= cur.updatedAt) m.set(x.id, x);
  }
  return [...m.values()];
}
