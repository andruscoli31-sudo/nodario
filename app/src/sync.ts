import { Remote, SyncError, type Progress, type SyncConfig } from '@nodario/core';
import { app, Observable } from './app';
import { t } from './i18n';

/** Ciò che la schermata mostra mentre si lavora: nessun valore, attesa, oppure quanto è stato inviato. */
export const syncing = new Observable<number | null | false>(false);
export const SECRET = 'sync_key';
export async function remote(c: SyncConfig): Promise<Remote | null> { const k = await app.p.secretGet(SECRET); return k ? new Remote((u, o) => app.p.fetch(u, o), c.url, k) : null; }
/** Chiave lunga e casuale, creata sul telefono. */
export const newKey = (): string => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/[+/=]/g, (c) => ({ '+': '-', '/': '_', '=': '' })[c]!);

const seq = async () => (await app.a.db.query<{ n: number | null }>(`SELECT max(seq) AS n FROM events`))[0]?.n ?? 0;
let seen = -1;
/** Allinea in silenzio. Gli errori restano scritti nello stato, senza interrompere chi sta usando l'app. */
export async function syncNow(onProgress?: Progress): Promise<boolean> {
  if (!(await app.sync.config()).on || syncing.value !== false) return false;
  if (!navigator.onLine) return false;
  syncing.set(null);
  try {
    seen = await seq();
    await app.sync.run((d, n) => { syncing.set(n ? d / n : null); onProgress?.(d, n); });
    void app.q.run();
    return true;
  } catch { return false; } finally { syncing.set(false); }
}
/** Dopo una modifica si aspetta che la persona abbia finito, poi si invia. Ogni cinque minuti si controlla se c'è altro. */
export function watchSync(): void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  app.a.store.listeners.add(() => { clearTimeout(timer); timer = setTimeout(() => { void seq().then((n) => { if (n > seen) void syncNow(); }); }, 6000); });
  setInterval(() => { if (document.visibilityState === 'visible') void syncNow(); }, 300_000);
  addEventListener('online', () => void syncNow());
}
export async function connectServer(address: string, key: string): Promise<void> {
  const raw = address.trim(), u = new URL(/^https?:\/\//.test(raw) ? raw : `https://${raw}`);
  if (u.protocol !== 'https:' && u.hostname !== 'localhost') throw new SyncError('NOT_A_SERVER');
  await new Remote((x, o) => app.p.fetch(x, o), u.origin, key.trim()).hello();
  await app.p.secretSet(SECRET, key.trim());
  await app.sync.enable(u.origin);
  void syncNow();
}
export async function disconnectServer(wipe: boolean): Promise<void> {
  if (wipe) await (await remote(await app.sync.config()))!.wipe();
  await app.sync.disable();
  await app.p.secretSet(SECRET, null);
}
export const syncError = (e: unknown): string => t(`err.SYNC_${e instanceof SyncError ? e.code : 'NOT_A_SERVER'}`);
