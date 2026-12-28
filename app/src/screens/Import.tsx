import { CheckIcon, FileArrowDownIcon } from '@phosphor-icons/react';
import { ImportError, imports, planImport, runImport, undoImport, type ImportItem, type ImportRecord } from '@nodario/core';
import { useState } from 'react';
import { app, cats, say, stack, tab, useLive } from '../app';
import { dateTime, t } from '../i18n';
import { Button, CatChip, cx, Sheet, Switch } from '../ui';
import { Bar } from './Backup';
import { ToCards } from './Cards';

type Ready = Awaited<ReturnType<typeof planImport>> & { name: string };
export function Import() {
  const past = (useLive(() => imports(app.a), []) ?? []).filter((r) => r.cards === undefined), list = cats.use();
  const [work, setWork] = useState<{ label: string; at: number | null } | null>(null), [error, setError] = useState<string>(), [deck, setDeck] = useState(false), [ready, setReady] = useState<Ready | null>(null), [done, setDone] = useState<ImportRecord | null>(null);
  const [folders, setFolders] = useState(true), [cat, setCat] = useState<string | null>(null), [twins, setTwins] = useState(false), [off, setOff] = useState<string[]>([]), [all, setAll] = useState(false);
  const fail = (e: unknown) => { setDeck(e instanceof ImportError && e.code === 'IS_CARDS'); setError(e instanceof ImportError ? t(`import.err.${e.code}`) : t('import.err.other', { m: (e as Error).message })); if (!(e instanceof ImportError)) console.warn(e); };
  const choose = async () => {
    setError(undefined); setDone(null);
    try {
      const f = await app.p.pick(['*/*'], true);
      if (!f.length) return;
      setWork({ label: t('import.reading'), at: null });
      const r = await planImport(app.a, f.map((x) => ({ name: x.name, source: { size: x.size, read: (o: number, n: number) => app.p.files.read(x.sha256, o, n) } })));
      setReady({ ...r, name: f.length === 1 ? f[0]!.name : t('import.many', { n: f.length }) }); setOff([]); setTwins(false); setAll(false); setFolders(true); setCat(null);
    } catch (e) { fail(e); } finally { setWork(null); }
  };
  const wanted = (i: ImportItem) => !off.includes(i.path) && (twins || !i.twin), items = ready?.plan.items ?? [], n = items.filter(wanted).length, dup = items.filter((i) => i.twin).length, named = items.filter((i) => i.namesake && wanted(i)).length;
  const run = async () => {
    const r = ready!; setReady(null); setWork({ label: t('import.saving'), at: 0 });
    try { const rec = await runImport(app.a, app.p.files, r, { name: r.name, folders, category: cat, only: wanted, onProgress: (d, m) => setWork({ label: t('import.saving'), at: m ? d / m : null }) }); setDone(rec); app.p.haptic('success'); void app.q.run(); } catch (e) { fail(e); } finally { setWork(null); }
  };
  const undo = async (r: ImportRecord) => { setWork({ label: t('import.undoing'), at: null }); const k = await undoImport(app.a, r.id); setWork(null); setDone(null); say(t('import.undone', { n: k })); };
  return <>
    <p className="p">{t('import.text')}</p>
    {work ? <Bar label={work.label} value={work.at} /> : <Button kind="primary" icon={FileArrowDownIcon} onClick={() => void choose()}>{t('import.choose')}</Button>}
    {error && <div className="notice bad" role="alert" style={{ margin: '12px 0' }}><span>{error}</span></div>}
    {error && deck && <ToCards />}
    {done && <div className="notice" role="status" style={{ margin: '16px 0' }}><span>{t('import.done', { n: done.notes })}</span><button type="button" onClick={() => { stack.set([]); tab.set('home'); }}>{t('see')}</button><button type="button" onClick={() => void undo(done)}>{t('undo')}</button></div>}
    <h2 className="sec-h">{t('import.how')}</h2>
    <ul className="plain"><li>{t('import.how1')}</li><li>{t('import.how2')}</li><li>{t('import.how3')}</li></ul>
    {past.length > 0 && <><h2 className="sec-h">{t('import.past')}</h2>{past.map((r) => <div key={r.id} className="item"><span>{r.name}<small>{t('n.notes', { n: r.notes })}, {dateTime(r.at)}</small></span>{r.undone ? <small>{t('import.gone')}</small> : <Button kind="ghost" disabled={!!work} onClick={() => void undo(r)}>{t('undo')}</Button>}</div>)}</>}
    {ready && <Sheet title={t('import.preview')} onClose={() => setReady(null)} tall>
      <p className="p">{ready.name}</p>
      <dl className="facts"><div><dt>{t('import.notes')}</dt><dd>{n}</dd></div>{ready.plan.images > 0 && <div><dt>{t('import.images')}</dt><dd>{ready.plan.images}</dd></div>}{dup > 0 && <div><dt>{t('import.twins')}</dt><dd>{dup}</dd></div>}{ready.plan.skipped.length > 0 && <div><dt>{t('import.skipped')}</dt><dd>{ready.plan.skipped.length}</dd></div>}</dl>
      {dup > 0 && <Switch label={t('import.withTwins')} hint={t('import.withTwinsHint')} on={twins} onChange={setTwins} />}
      {named > 0 && <p className="p">{t('import.named', { n: named })}</p>}
      {ready.plan.folders.length > 0 && <><Switch label={t('import.folders')} hint={ready.plan.folders.slice(0, 6).map((f) => `${f.name} (${f.count})`).join(', ')} on={folders} onChange={setFolders} /></>}
      {(!folders || !ready.plan.folders.length || items.some((i) => !i.folder)) && list.length > 0 && <><h3 className="sec-h">{t('import.category')}</h3><div className="chips wrap"><CatChip on={!cat} onClick={() => setCat(null)} />{list.map((c) => <CatChip key={c.id} cat={c} on={cat === c.id} onClick={() => setCat(c.id)} />)}</div></>}
      <h3 className="sec-h">{t('import.list')}</h3>
      {items.slice(0, all ? undefined : 40).map((i) => { const on = wanted(i); return <button key={i.path} type="button" className="item" aria-pressed={on} disabled={!!i.twin && !twins} onClick={() => setOff(on ? [...off, i.path] : off.filter((x) => x !== i.path))}><span className={cx('tick', on && 'on')} aria-hidden>{on && <CheckIcon size={18} weight="bold" />}</span><span>{i.title}<small>{i.twin ? t('import.isTwin') : i.namesake ? t('import.isNamesake') : i.folder || t('import.noFolder')}</small></span></button>; })}
      {!all && items.length > 40 && <Button kind="ghost" onClick={() => setAll(true)}>{t('import.all', { n: items.length })}</Button>}
      {ready.plan.skipped.length > 0 && <><h3 className="sec-h">{t('import.skippedList')}</h3><p className="p">{ready.plan.skipped.slice(0, 30).join(', ')}{ready.plan.skipped.length > 30 ? '…' : ''}</p></>}
      <div className="sheet-foot"><Button kind="primary" className="wide" disabled={!n} onClick={() => void run()}>{t('import.go', { n })}</Button></div>
    </Sheet>}
  </>;
}
