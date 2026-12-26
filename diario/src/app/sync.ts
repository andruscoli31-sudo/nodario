import { effect, signal } from '@preact/signals';
import { t } from '../i18n';
import { DiarioNative, isNative } from '../platform/native';
import { http, nodarioServer } from '../platform/nodario';
import { secretGet, secretSet } from '../platform/secrets';
import { connect, DiaryRemote, SyncError, syncOnce, type Report, type SyncCode } from '../sync/engine';
import { fromCode, toCode, type Server } from '../sync/seal';
import { locked } from './lock';
import { pending } from './proposals';
import { flushSaves, loadAllData, repo, settings } from './store';
import { setLocale } from '../i18n';

/**
 * Collegamento facoltativo con il server personale. Chiavi e codice stanno nell'archivio protetto
 * del telefono, mai nel database né nei backup.
 */
const SECRET = 'diario_server';
export interface SyncPrefs {
  photos: boolean;
  /** Controllo periodico delle proposte ad app chiusa. */
  notify: boolean;
}
export const server = signal<Server | null>(null);
export const syncPrefs = signal<SyncPrefs>({ photos: false, notify: false });
export const syncing = signal(false);
export const progress = signal<{ done: number; left: number } | null>(null);
export const syncedAt = signal<number | null>(null);
export const lastReport = signal<Report | null>(null);
export const syncError = signal<SyncCode | null>(null);

export const errorText = (e: unknown): string =>
  t().sync.errors[e instanceof SyncError ? e.code : 'SERVER'];
export const remote = () => new DiaryRemote(http, server.peek()!.url, server.peek()!.key);

async function loadServer() {
  const s = await secretGet(SECRET);
  server.value = s ? fromCode(s) : null;
  syncPrefs.value = { ...syncPrefs.peek(), ...(await repo.getMeta<SyncPrefs>('sync.prefs')) };
  syncedAt.value = (await repo.getMeta<number>('sync.at')) ?? null;
}

let timer: ReturnType<typeof setTimeout> | undefined;
let running: Promise<boolean> | null = null;
const later = (ms: number) => {
  clearTimeout(timer);
  timer = setTimeout(() => void syncNow(), ms);
};

/** Allinea con il server. Gli errori restano scritti nella pagina, senza interrompere chi usa l'app. */
export function syncNow(): Promise<boolean> {
  return (running ??= run().finally(() => (running = null)));
}
async function run(): Promise<boolean> {
  const s = server.peek();
  if (!s || repo.locked) return false;
  if (!navigator.onLine) {
    syncError.value = 'OFFLINE';
    return false;
  }
  syncing.value = true;
  try {
    await flushSaves();
    const r = await syncOnce(repo, http, s, {
      photos: syncPrefs.peek().photos,
      onProgress: (done, left) => (progress.value = { done, left }),
    });
    lastReport.value = r;
    syncError.value = null;
    syncedAt.value = Date.now();
    if (r.changed && !repo.locked) {
      const next = await repo.adoptShared();
      if (next) {
        settings.value = next;
        setLocale(next.locale);
      }
      await loadAllData(true);
    }
    if (r.waiting) later(20_000);
    return true;
  } catch (e) {
    syncError.value = e instanceof SyncError ? e.code : repo.locked ? null : 'SERVER';
    if (!(e instanceof SyncError)) console.error(e);
    return false;
  } finally {
    syncing.value = false;
    progress.value = null;
    void watchProposals();
  }
}

/** Il telefono controlla da solo le proposte nuove, circa una volta all'ora, anche ad app chiusa. */
async function watchProposals() {
  if (!isNative()) return;
  const s = server.peek();
  const on = !!s && syncPrefs.peek().notify;
  await DiarioNative.proposalCheck({
    on,
    ...(on
      ? { url: s.url, known: String(pending.peek().length), title: t().proposals.title, one: t().proposals.notifyOne, many: t().proposals.notifyMany }
      : {}),
  }).catch(() => {});
}

export async function setSyncPrefs(p: Partial<SyncPrefs>) {
  const was = syncPrefs.peek();
  syncPrefs.value = { ...was, ...p };
  await repo.putMeta('sync.prefs', syncPrefs.peek());
  // Le foto già sul server erano state saltate: si rilegge tutto dall'inizio.
  if (p.photos && !was.photos) await repo.putMeta('sync.cursor', 0);
  void watchProposals();
  if (p.photos !== undefined && p.photos !== was.photos) void syncNow();
}

/** Collega con indirizzo e chiave, oppure con il codice preso da un altro telefono. */
export async function connectServer(o: { url: string; key: string } | { code: string }) {
  let next: Server;
  if ('code' in o) {
    const s = fromCode(o.code);
    if (!s) throw new SyncError('WRONG_CODE');
    next = await connect(http, s);
  } else {
    const cur = server.peek();
    next = await connect(http, { ...o, ...(cur ? { diary: cur.diary } : {}) });
  }
  await begin(next);
}
async function begin(s: Server) {
  await repo.forgetServer();
  await repo.putMeta('sync.cursor', 0);
  await secretSet(SECRET, toCode(s));
  server.value = s;
  syncError.value = null;
  void syncNow();
}
/** Il server è stato svuotato: si riparte mandandogli ciò che c'è qui. */
export async function startOver() {
  const s = server.peek();
  if (s) await begin(await connect(http, s));
}
export async function forgetServerHere() {
  clearTimeout(timer);
  await running?.catch(() => {});
  await secretSet(SECRET, null);
  server.value = null;
  syncedAt.value = null;
  syncError.value = null;
  lastReport.value = null;
  await repo.forgetServer();
  await repo.putMeta('sync.cursor', 0);
  void watchProposals();
}
export const recoveryCode = () => toCode(server.peek()!);
export const sameServerAsNodario = nodarioServer;

export function installSync() {
  void loadServer().then(() => syncNow());
  repo.onLocalChange = () => {
    if (server.peek() && !syncing.peek()) later(6000);
  };
  const tick = () => {
    if (document.visibilityState === 'visible' && !locked.peek()) void syncNow();
  };
  setInterval(tick, 300_000);
  document.addEventListener('visibilitychange', tick);
  window.addEventListener('online', tick);
  effect(() => {
    if (!locked.value) later(1500);
  });
}
