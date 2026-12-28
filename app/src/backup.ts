import { BackupError, prepareRestore, writeBackup, writeMarkdown, type Prepared, type Progress } from '@nodario/core';
import { app } from './app';
import { t } from './i18n';

export interface AutoBackup { uri: string; name: string; every: 'day' | 'week'; locked: boolean }
export interface LastBackup { at: number; size: number; seq: number; auto: boolean; error?: string }
const MIME = 'application/octet-stream';
const stamp = () => { const d = new Date(), p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`; };
const seq = async () => (await app.a.db.query<{ n: number | null }>(`SELECT max(seq) AS n FROM events`))[0]?.n ?? 0;

async function build(work: string, password: string | undefined, onProgress?: Progress): Promise<number> {
  let size = 0, first = true;
  await writeBackup(app.a, app.p.files, async (c) => { size += c.length; await app.p.workWrite(work, c, first); first = false; }, { password, onProgress });
  return size;
}
/** Un solo lavoro alla volta: il backup automatico non si sovrappone a uno chiesto a mano. */
let busy: Promise<unknown> = Promise.resolve();
const alone = <T>(fn: () => Promise<T>): Promise<T> => { const p = busy.then(fn, fn); busy = p.catch(() => undefined); return p; };

export const backupNow = (password?: string, onProgress?: Progress): Promise<boolean> => alone(async () => {
  const at = Date.now(), n = await seq(), size = await build('backup', password, onProgress);
  const saved = await app.p.saveAs({ work: 'backup', title: `nodario-${stamp()}.${password ? 'nodario' : 'zip'}`, mime: password ? MIME : 'application/zip' });
  if (saved) { await app.a.setSetting('backup_last', { at, size, seq: n, auto: false } satisfies LastBackup); app.a.store.notify(); }
  return saved;
});
export async function autoBackup(force = false): Promise<void> {
  const cfg = await app.a.setting<AutoBackup | null>('backup_auto', null);
  if (!cfg) return;
  await alone(async () => {
    const last = await app.a.setting<LastBackup | null>('backup_auto_last', null), n = await seq(), at = Date.now();
    const due = !last || !!last.error || (at - last.at > (cfg.every === 'day' ? 1 : 7) * 86_400_000 - 3_600_000 && n > last.seq);
    if (!due && !force) return;
    try {
      const password = cfg.locked ? await app.p.secretGet('backup_password') : null;
      // Mai una copia leggibile se era stata chiesta protetta.
      if (cfg.locked && !password) throw new Error('NO_PASSWORD');
      const size = await build('backup-auto', password ?? undefined);
      await app.p.saveInFolder(cfg.uri, { work: 'backup-auto', title: `nodario-auto-${stamp()}.${password ? 'nodario' : 'zip'}`, mime: password ? MIME : 'application/zip' }, 'nodario-auto-', 4);
      await app.a.setSetting('backup_auto_last', { at, size, seq: n, auto: true } satisfies LastBackup);
    } catch (e) { await app.a.setSetting('backup_auto_last', { at, size: 0, seq: 0, auto: true, error: (e as Error).message } satisfies LastBackup); }
    app.a.store.notify();
  });
}
export const exportMarkdown = (onProgress?: Progress): Promise<boolean> => alone(async () => {
  let first = true;
  await writeMarkdown(app.a, app.p.files, async (c) => { await app.p.workWrite('markdown', c, first); first = false; },
    { noCategory: t('noCategory'), files: t('md.files'), links: t('md.links'), extracted: t('md.extracted'), untitled: t('md.untitled'), courses: t('courses'), questions: t('questions'), lab: t('lab'), type: (x) => t(`link.${x}`), kind: (k) => t(`derived.${k}`) }, onProgress);
  return app.p.saveAs({ work: 'markdown', title: `nodario-markdown-${stamp()}.zip`, mime: 'application/zip' });
});
export async function openBackup(file: { sha256: string; size: number }, password?: string): Promise<Prepared> {
  const f = app.p.files;
  return prepareRestore(app.a, f, { size: file.size, read: (o, n) => f.read(file.sha256, o, n) }, password);
}
export const backupError = (e: unknown): string => (e instanceof BackupError ? t(`backup.err.${e.code}`) : t('backup.err.other', { m: (e as Error).message }));
