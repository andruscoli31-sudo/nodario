import { ArchiveIcon, ExportIcon, FolderOpenIcon, UploadSimpleIcon } from '@phosphor-icons/react';
import { BackupError, type Prepared, type SafetyCopy } from '@nodario/core';
import { useState } from 'react';
import { app, say, useLive } from '../app';
import { autoBackup, backupError, backupNow, exportMarkdown, openBackup, type AutoBackup, type LastBackup } from '../backup';
import { bytes, dateTime, t } from '../i18n';
import { Button, Segmented, Sheet, Switch } from '../ui';

export const Bar = ({ value, label }: { value: number | null; label: string }) => <div className="progress" role="progressbar" aria-label={label} aria-valuenow={value === null ? undefined : Math.round(value * 100)}><p>{label}</p><i className={value === null ? 'wait' : undefined} style={value === null ? undefined : { width: `${value * 100}%` }} /></div>;

/** Due campi uguali quando si crea, uno solo quando si apre. */
function Password({ create, busy, error, onDone, action }: { create: boolean; busy: boolean; error?: string; action: string; onDone: (p: string) => void }) {
  const [a, setA] = useState(''), [b, setB] = useState(''), [show, setShow] = useState(false);
  const short = create && a.length > 0 && a.length < 8, differ = create && b.length > 0 && a !== b;
  return <form onSubmit={(e) => { e.preventDefault(); onDone(a); }}>
    {create && <p className="p">{t('pw.warn')}</p>}
    <label className="field"><span>{t('pw')}</span><input type={show ? 'text' : 'password'} value={a} autoComplete="off" autoFocus onChange={(e) => setA(e.target.value)} /></label>
    {create && <label className="field"><span>{t('pw.again')}</span><input type={show ? 'text' : 'password'} value={b} autoComplete="off" onChange={(e) => setB(e.target.value)} /></label>}
    <Switch label={t('pw.show')} on={show} onChange={setShow} />
    {(short || differ || error) && <p className="p bad" role="alert">{short ? t('pw.short') : differ ? t('pw.differ') : error}</p>}
    <Button kind="primary" className="wide" type="submit" disabled={busy || !a || (create && (a.length < 8 || a !== b))}>{busy ? t('wait') : action}</Button>
  </form>;
}

export function Backup() {
  const last = useLive(() => app.a.setting<LastBackup | null>('backup_last', null), []);
  const auto = useLive(() => app.a.setting<AutoBackup | null>('backup_auto', null), []);
  const autoLast = useLive(() => app.a.setting<LastBackup | null>('backup_auto_last', null), []);
  const before = useLive(() => app.a.setting<SafetyCopy | null>('backup_before', null), []);
  const [work, setWork] = useState<{ label: string; at: number | null } | null>(null);
  const [ask, setAsk] = useState<null | 'save' | 'auto' | { sha256: string; size: number }>(null);
  const [error, setError] = useState<string>();
  const [ready, setReady] = useState<Prepared | null>(null);
  const [sure, setSure] = useState(false);
  const run = async (label: string, fn: (p: (d: number, n: number) => void) => Promise<void>) => {
    setWork({ label, at: null }); setError(undefined);
    try { await fn((d, n) => setWork({ label, at: n ? d / n : null })); } catch (e) { setError(backupError(e)); if (!(e instanceof BackupError)) console.warn(e); } finally { setWork(null); }
  };
  const save = (pw?: string) => run(t('backup.saving'), async (p) => { setAsk(null); if (await backupNow(pw, p)) { app.p.haptic('success'); say(t('backup.done')); } });
  const openFile = async (f: { sha256: string; size: number }, pw?: string) => {
    setWork({ label: t('backup.reading'), at: null }); setError(undefined);
    try { setReady(await openBackup(f, pw)); setAsk(null); } catch (e) {
      if (e instanceof BackupError && (e.code === 'NEEDS_PASSWORD' || e.code === 'WRONG_PASSWORD')) { setAsk(f); if (e.code === 'WRONG_PASSWORD') setError(backupError(e)); } else { setAsk(null); setError(backupError(e)); }
    } finally { setWork(null); }
  };
  const apply = (mode: 'merge' | 'replace') => { const r = ready!; setReady(null); setSure(false); void run(t('backup.restoring'), async (p) => { await r.apply(mode, p);
    // Dopo una sostituzione il server avrebbe un archivio diverso: si ricollega solo se lo si chiede.
    const cut = mode === 'replace' && (await app.sync.config()).on;
    if (cut) await app.sync.disable();
    void app.q.wake(); app.p.haptic('success'); say(t(cut ? 'sync.cut' : 'backup.restored')); }); };
  const setAuto = async (v: AutoBackup | null) => { await app.a.setSetting('backup_auto', v); app.a.store.notify(); };
  const m = ready?.manifest;
  return <>
    {work ? <Bar label={work.label} value={work.at} /> : <p className="p">{last ? t('backup.last', { when: dateTime(last.at), size: bytes(last.size) }) : t('backup.never')}</p>}
    {error && !ask && <div className="notice bad" role="alert"><span>{error}</span></div>}
    <div className="btns"><Button kind="primary" icon={ArchiveIcon} disabled={!!work} onClick={() => void save()}>{t('backup.now')}</Button><Button disabled={!!work} onClick={() => { setError(undefined); setAsk('save'); }}>{t('backup.locked')}</Button></div>
    <p className="p">{t('backup.what')}</p>

    <h2 className="sec-h">{t('backup.auto')}</h2>
    {app.p.pickFolder ? <>
      <Switch label={t('backup.auto.on')} hint={auto ? t('backup.auto.in', { name: auto.name || '/' }) : t('backup.auto.hint')} on={!!auto} onChange={(v) => void (async () => {
        if (!v) return setAuto(null);
        const f = await app.p.pickFolder!();
        if (f) { await setAuto({ ...f, every: 'week', locked: false }); await run(t('backup.saving'), () => autoBackup(true)); }
      })()} />
      {auto && <>
        <Segmented label={t('backup.auto')} value={auto.every} options={[['week', t('backup.week')], ['day', t('backup.day')]]} onChange={(every) => void setAuto({ ...auto, every })} />
        <Switch label={t('backup.auto.locked')} hint={t('backup.auto.lockedHint')} on={auto.locked} onChange={(v) => { if (v) { setError(undefined); setAsk('auto'); } else void app.p.secretSet('backup_password', null).then(() => setAuto({ ...auto, locked: false })); }} />
        <Button icon={FolderOpenIcon} onClick={() => void app.p.pickFolder!().then((f) => { if (f) void setAuto({ ...auto, ...f }).then(() => autoBackup(true)); })}>{t('backup.folder')}</Button>
        {autoLast && <p className={autoLast.error ? 'p bad' : 'p'}>{autoLast.error ? t('backup.auto.failed') : t('backup.last', { when: dateTime(autoLast.at), size: bytes(autoLast.size) })}</p>}
      </>}
    </> : <p className="p">{t('backup.auto.phone')}</p>}

    <h2 className="sec-h">{t('backup.restore')}</h2>
    <p className="p">{t('backup.restoreText')}</p>
    <Button icon={UploadSimpleIcon} disabled={!!work} onClick={() => void app.p.pick(['*/*'], false).then((f) => { if (f[0]) void openFile(f[0]); })}>{t('backup.choose')}</Button>

    <h2 className="sec-h">{t('md')}</h2>
    <p className="p">{t('md.text')}</p>
    <Button icon={ExportIcon} disabled={!!work} onClick={() => void run(t('md.saving'), async (p) => { if (await exportMarkdown(p)) say(t('md.done')); })}>{t('md.export')}</Button>

    {before && <><h2 className="sec-h">{t('backup.before')}</h2><p className="p">{t('backup.beforeText', { when: dateTime(before.at), size: bytes(before.size) })}</p>
      <Button icon={ArchiveIcon} disabled={!!work} onClick={() => void run(t('backup.saving'), async () => { await app.p.workWrite('before', await app.p.files.read(before.sha256, 0, before.size), true); if (await app.p.saveAs({ work: 'before', title: 'nodario-prima-dell-aggiornamento.zip', mime: 'application/zip' })) say(t('backup.done')); })}>{t('backup.beforeSave')}</Button></>}

    {ask && <Sheet title={t('pw.title')} onClose={() => { setAsk(null); setError(undefined); }}><Password create={typeof ask === 'string'} busy={!!work} error={error} action={ask === 'save' ? t('backup.now') : ask === 'auto' ? t('save') : t('openIt')} onDone={(pw) => {
      if (ask === 'save') void save(pw); else if (ask === 'auto') void app.p.secretSet('backup_password', pw).then(() => setAuto({ ...auto!, locked: true })).then(() => { setAsk(null); return autoBackup(true); }); else void openFile(ask, pw);
    }} /></Sheet>}
    {ready && m && <Sheet title={t('backup.preview')} onClose={() => { void ready.cancel(); setReady(null); setSure(false); }}>
      <p className="p">{t('backup.madeOn', { when: dateTime(m.created_at) })}</p>
      <dl className="facts"><div><dt>{t('backup.fresh')}</dt><dd>{ready.fresh}</dd></div><div><dt>{t('backup.changed')}</dt><dd>{ready.changed}</dd></div><div><dt>{t('backup.same')}</dt><dd>{ready.same}</dd></div><div><dt>{t('backup.files')}</dt><dd>{m.files}{m.bytes ? `, ${bytes(m.bytes)}` : ''}</dd></div></dl>
      {m.missing > 0 && <p className="p">{t('backup.missing', { n: m.missing })}</p>}
      {sure ? <><p className="p bad" role="alert">{t('backup.sure')}</p><div className="btns"><Button onClick={() => setSure(false)}>{t('cancel')}</Button><Button kind="danger" onClick={() => apply('replace')}>{t('backup.replace')}</Button></div></> : <>
        <Button kind="primary" className="wide" onClick={() => apply('merge')}>{t('backup.merge')}</Button><p className="p">{t('backup.mergeText')}</p>
        <Button className="wide" onClick={() => setSure(true)}>{t('backup.replace')}</Button><p className="p">{t('backup.replaceText')}</p></>}
    </Sheet>}
  </>;
}
