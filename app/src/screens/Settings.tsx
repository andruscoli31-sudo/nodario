import { ArchiveIcon, ArrowsClockwiseIcon, CardsIcon, CaretRightIcon, CloudIcon, FileArrowDownIcon, GraduationCapIcon, PaletteIcon, PlusIcon, ScrollIcon, SparkleIcon, StackIcon, TrashIcon, type Icon } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { app, cats, close, open, say, useLive, type Cat } from '../app';
import { jobError, setLang, t, useLang, type Lang } from '../i18n';
import licenses from '../licenses.json';
import { theme, type Theme } from '../theme';
import { planReminders, remindSetting, type RemindSetting } from '../remind';
import { Bullet, Button, Empty, NoteRow, Segmented, Switch, Top } from '../ui';
import { AiPage } from './AiPage';
import { Backup } from './Backup';
import { Cards } from './Cards';
import { Import } from './Import';
import { SyncPage } from './SyncPage';
import { CategoryEditor } from './Sheets';

const Item = ({ icon: I, label, hint, onClick }: { icon: Icon; label: string; hint?: string; onClick: () => void }) => <button type="button" className="item" onClick={onClick}><I size={24} weight="bold" aria-hidden /><span>{label}{hint && <small>{hint}</small>}</span><CaretRightIcon weight="bold" aria-hidden /></button>;

function Main() {
  const [lang] = useLang();
  const mode = theme.use();
  const c = useLive(() => app.a.counts(), []);
  const jobs = useLive(() => app.a.jobs().then((j) => j.filter((x) => x.kind !== 'embed' && x.kind !== 'ai_enrich')), []);
  const ai = useLive(() => app.ai.config(), []);
  const sync = useLive(() => app.sync.config(), []);
  const go = (page: string) => open({ name: 'settings', page });
  return <>
    <Item icon={StackIcon} label={t('categories')} hint={t('n.categories', { n: cats.use().length })} onClick={() => go('categories')} />
    <Item icon={GraduationCapIcon} label={t('study')} hint={t('study.hint')} onClick={() => go('study')} />
    <Item icon={FileArrowDownIcon} label={t('import')} hint={t('import.hint')} onClick={() => go('import')} />
    <Item icon={CardsIcon} label={t('cards')} hint={t('cards.hint')} onClick={() => go('cards')} />
    <Item icon={SparkleIcon} label={t('ai')} hint={ai?.on ? t('ai.onHint') : t('ai.offHint')} onClick={() => go('ai')} />
    <Item icon={ArchiveIcon} label={t('backup')} hint={t('backup.hint')} onClick={() => go('backup')} />
    <Item icon={CloudIcon} label={t('sync')} hint={sync?.on ? t('ai.onHint') : t('sync.offHint')} onClick={() => go('sync')} />
    <Item icon={ArrowsClockwiseIcon} label={t('queue')} hint={jobs?.length ? t('queue.n', { n: jobs.length }) : t('queue.none')} onClick={() => go('queue')} />
    <Item icon={TrashIcon} label={t('trash')} hint={t('trash.hint', { n: c?.trashed ?? 0 })} onClick={() => go('trash')} />
    <h2 className="sec-h" style={{ marginTop: 20 }}><span><PaletteIcon size={0} aria-hidden />{t('look')}</span></h2>
    <Segmented<Theme> label={t('look')} value={mode} onChange={(v) => theme.choose(v)} options={[['auto', t('theme.auto')], ['light', t('theme.light')], ['dark', t('theme.dark')]]} />
    <h2 className="sec-h">{t('language')}</h2>
    <Segmented<Lang> label={t('language')} value={lang} onChange={(l) => void setLang(l)} options={[['it', 'Italiano'], ['en', 'English'], ['zh', '中文']]} />
    <div style={{ marginTop: 24 }}><Item icon={ScrollIcon} label={t('licenses')} onClick={() => go('licenses')} /></div>
    <p className="p">Nodario {__VERSION__}, {t('n.notes', { n: c?.notes ?? 0 })}</p>
  </>;
}
function Categories() {
  const list = cats.use();
  const [edit, setEdit] = useState<Cat | 'new' | null>(null);
  return <>{list.map((c) => <button key={c.id} type="button" className="item" onClick={() => setEdit(c)}><Bullet cat={c} size={36} /><span>{c.name}<small>{t('n.notes', { n: c.count })}{c.private ? `, ${t('private')}` : ''}</small></span><CaretRightIcon weight="bold" aria-hidden /></button>)}
    {!list.length && <p className="p">{t('cat.none')}</p>}
    <p style={{ marginTop: 16 }}><Button className="wide" icon={PlusIcon} onClick={() => setEdit('new')}>{t('cat.new')}</Button></p>
    {edit && <CategoryEditor cat={edit === 'new' ? undefined : edit} onClose={() => setEdit(null)} />}</>;
}
function Trash() {
  const notes = useLive(() => app.a.list({ trashed: true }, 200), []);
  const [sure, setSure] = useState(false);
  if (notes && !notes.length) return <Empty title={t('trash.empty')} text={t('trash.emptyText')} />;
  return <><p className="p">{t('trash.text')}</p>
    {sure ? <div className="notice" style={{ margin: 0 }}><span>{t('trash.sure', { n: notes?.length ?? 0 })}</span><button type="button" onClick={() => setSure(false)}>{t('cancel')}</button><button type="button" style={{ color: 'var(--signal-ink)' }} onClick={() => { setSure(false); void app.a.emptyTrash().then((n) => say(t('trash.done', { n }))); }}>{t('delete')}</button></div> : <Button className="danger" icon={TrashIcon} onClick={() => setSure(true)}>{t('trash.clear')}</Button>}
    <div style={{ marginTop: 12 }}>{notes?.map((n) => <NoteRow key={n.id} card={n} onOpen={() => open({ name: 'note', id: n.id })} />)}</div></>;
}
function QueuePage() {
  const jobs = useLive(async () => { const j = (await app.a.jobs()).filter((x) => x.kind !== 'embed' && x.kind !== 'ai_enrich' && x.kind !== 'suggest'); const c = new Map((await app.a.cards([...new Set(j.map((x) => x.note_id))])).map((x) => [x.id, x])); return j.map((x) => ({ j: x, c: c.get(x.note_id) })); }, []);
  return <><p className="p">{t('queue.text')}</p><Button icon={ArrowsClockwiseIcon} onClick={() => void app.a.db.batch([{ sql: `UPDATE jobs SET status = 'queued', attempts = 0, next_at = 0 WHERE status = 'failed'` }]).then(() => app.q.wake())}>{t('retryAll')}</Button>
    {jobs?.map(({ j, c }) => <button key={j.id} type="button" className="item" onClick={() => open({ name: 'note', id: j.note_id })}><span>{c?.title}<small>{t(`job.${j.kind}`)}: {t(`job.${j.status}`)} {j.error ? jobError(j.error) : ''}</small></span></button>)}
    {jobs?.length === 0 && <p className="p">{t('queue.none')}</p>}</>;
}
const Licenses = () => <><p className="p">{t('licenses.text')}</p>{licenses.map((l) => <div key={l.name} className="log"><span>{l.name}<small>{l.license}</small></span></div>)}</>;

function StudyPage() {
  const n = useLive(() => app.a.study.daily(), []), r = useLive(remindSetting, []), [no, setNo] = useState(false);
  // Il permesso si può togliere anche dopo, dalle impostazioni del telefono: allora il promemoria è acceso ma muto, e va detto.
  useEffect(() => { if (r?.on) void app.p.canNotify(false).then((ok) => setNo(!ok)); }, [r?.on]);
  const set = async (x: RemindSetting) => {
    if (x.on && !(await app.p.canNotify(true))) { setNo(true); x = { ...x, on: false }; } else if (x.on) setNo(false);
    await app.a.setSetting('remind', x); app.a.store.notify(); await planReminders().catch((e: Error) => { console.warn('promemoria', e.message); });
  };
  return <><p className="p">{t('study.text')}</p><h2 className="sec-h">{t('study.daily')}</h2>
    <div className="chips wrap" role="radiogroup" aria-label={t('study.daily')}>{[5, 10, 15, 20, 30, 50, 80].map((x) => <button key={x} type="button" role="radio" aria-checked={x === n} className={`chip text${x === n ? ' on' : ''}`} onClick={() => void app.a.study.setDaily(x)}>{x}</button>)}</div>
    <p className="p">{t('study.dailyText')}</p>
    {r && <><h2 className="sec-h">{t('remind')}</h2><Switch label={t('remind.on')} hint={t('remind.hint')} on={r.on} onChange={(on) => void set({ ...r, on })} />
      {r.on && <label className="field"><span>{t('remind.time')}</span><input className="input" type="time" value={r.time} onChange={(e) => { if (e.target.value) void set({ ...r, time: e.target.value }); }} /></label>}
      {no && <div className="notice bad" role="alert"><span>{t('remind.denied')}</span><button type="button" onClick={() => app.p.appSettings()}>{t('settings')}</button></div>}
      {r.on && <p className="p">{t('remind.phone')}</p>}</>}<h2 className="sec-h">{t('study.how')}</h2><p className="p">{t('study.howText')}</p></>;
}
const PAGES: Record<string, () => React.ReactNode> = { ai: AiPage, backup: Backup, categories: Categories, trash: Trash, queue: QueuePage, sync: SyncPage, study: StudyPage, import: Import, cards: Cards, licenses: Licenses };
export function Settings({ page }: { page?: string }) {
  useLang();
  const P = page ? PAGES[page]! : Main;
  return <main className="screen over"><Top title={t(page ?? 'settings')} onBack={close} /><div className="scroll" tabIndex={page === 'licenses' ? 0 : undefined}><P /></div></main>;
}
