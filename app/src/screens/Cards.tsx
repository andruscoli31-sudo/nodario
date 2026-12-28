import { CardsIcon, FileArrowDownIcon, FileArrowUpIcon, TableIcon } from '@phosphor-icons/react';
import { deckNames, exportCards, ImportError, imports, plain, planCards, runCards, undoImport, type CardImport, type ImportRecord } from '@nodario/core';
import { useState } from 'react';
import { app, open, say, stack, tab, useLive } from '../app';
import { dateTime, t } from '../i18n';
import { COLOR_NAMES } from '../palette';
import { Bullet, Button, cx, lineStyle, Segmented, Sheet, Switch } from '../ui';
import { Bar } from './Backup';

type Ready = CardImport & { name: string };
/** Carte da e verso altre app. Prima di salvare si vede che cosa arriva, e poi si può tornare indietro in un colpo. */
export function Cards() {
  const past = (useLive(() => imports(app.a), []) ?? []).filter((r) => r.cards !== undefined), courses = useLive(() => app.a.study.courses(), []);
  const [work, setWork] = useState<{ label: string; at: number | null } | null>(null), [error, setError] = useState<string>(), [done, setDone] = useState<ImportRecord | null>(null), [ready, setReady] = useState<Ready | null>(null);
  const [where, setWhere] = useState<'new' | 'old'>('new'), [name, setName] = useState(''), [course, setCourse] = useState<string | null>(null), [twins, setTwins] = useState(false), [flip, setFlip] = useState(false), [history, setHistory] = useState(true), [out, setOut] = useState<string | null>(null);
  const fail = (e: unknown) => { setError(e instanceof ImportError ? t(e.code === 'DAMAGED' ? 'cards.err.DAMAGED' : `import.err.${e.code}`) : t('import.err.other', { m: (e as Error).message })); if (!(e instanceof ImportError)) console.warn(e); };
  const choose = async () => {
    setError(undefined); setDone(null);
    try {
      const f = await app.p.pick(['*/*'], true);
      if (!f.length) return;
      setWork({ label: t('import.reading'), at: null });
      const r = await planCards(app.a, f.map((x) => ({ name: x.name, source: { size: x.size, read: (o: number, n: number) => app.p.files.read(x.sha256, o, n) } })));
      setReady({ ...r, name: f.length === 1 ? f[0]!.name : t('import.many', { n: f.length }) });
      const own = deckNames(r.plan.decks.map((d) => d.name)).course, same = courses?.find((c) => c.name.trim().toLowerCase() === own.toLowerCase());
      setName(own); setWhere(same ? 'old' : 'new'); setCourse(same?.id ?? null); setTwins(false); setFlip(false); setHistory(true);
    } catch (e) { fail(e); } finally { setWork(null); }
  };
  const plan = ready?.plan, dup = plan?.items.filter((i) => i.twin).length ?? 0, n = plan ? plan.items.length - (twins ? 0 : dup) : 0, names = plan ? deckNames(plan.decks.map((d) => d.name)).topics : null, free = plan?.items.some((i) => i.kind === 'open');
  const run = async () => {
    const r = ready!;
    setReady(null); setWork({ label: t('import.saving'), at: 0 });
    const color = COLOR_NAMES.filter((c) => c !== 'red').find((c) => !courses?.some((x) => x.color === c)) ?? 'blue';
    try {
      const rec = await runCards(app.a, app.p.files, r, { name: r.name, course: where === 'old' ? course! : undefined, create: { name: name.trim(), color, icon: 'school' }, about: t('cards.about', { name: r.name }), untitled: t('cards'), twins, flip, history, onProgress: (d, m) => setWork({ label: t('import.saving'), at: m ? d / m : null }) });
      setDone(rec); app.p.haptic('success'); void app.q.run();
    } catch (e) { fail(e); } finally { setWork(null); }
  };
  const undo = async (r: ImportRecord) => { setWork({ label: t('import.undoing'), at: null }); try { await undoImport(app.a, r.id); setDone(null); say(t('cards.undone')); } catch (e) { fail(e); } finally { setWork(null); } };
  const send = async (format: 'anki' | 'table') => {
    const { text, n: k, left } = await exportCards(app.a, format, out ?? undefined);
    if (!k) { say(left ? t('cards.private', { n: left }) : t('cards.nothing')); return; }
    await app.p.workWrite('carte', new TextEncoder().encode(text), true);
    const who = out ? courses?.find((c) => c.id === out)?.name.replace(/[^\p{L}\p{N} -]/gu, '').trim() : '';
    if (await app.p.saveAs({ work: 'carte', title: `${who || 'nodario-carte'}.${format === 'anki' ? 'txt' : 'csv'}`, mime: format === 'anki' ? 'text/plain' : 'text/csv' })) say([t('cards.saved', { n: k }), left ? t('cards.private', { n: left }) : ''].filter(Boolean).join('. '));
  };
  return <>
    <p className="p">{t('cards.text')}</p>
    {work ? <Bar label={work.label} value={work.at} /> : <Button kind="primary" icon={FileArrowDownIcon} onClick={() => void choose()}>{t('import.choose')}</Button>}
    {error && <div className="notice bad" role="alert" style={{ margin: '12px 0' }}><span>{error}</span></div>}
    {done && <div className="notice" role="status" style={{ margin: '16px 0' }}><span>{t('cards.done', { n: done.cards! })}</span><button type="button" onClick={() => { stack.set([]); tab.set('courses'); }}>{t('see')}</button><button type="button" onClick={() => void undo(done)}>{t('undo')}</button></div>}
    <details className="more-info"><summary>{t('cards.how')}</summary><ul className="plain"><li>{t('cards.how1')}</li><li>{t('cards.how2')}</li><li>{t('cards.how3')}</li></ul></details>
    <h2 className="sec-h">{t('cards.export')}</h2><p className="p">{t('cards.exportText')}</p>
    {(courses?.length ?? 0) > 1 && <div className="chips wrap" role="radiogroup" aria-label={t('courses')}><button type="button" role="radio" aria-checked={!out} className={cx('chip text', !out && 'on')} onClick={() => setOut(null)}>{t('cards.everything')}</button>{courses!.map((c) => <button key={c.id} type="button" role="radio" aria-checked={out === c.id} className={cx('chip', out === c.id && 'on')} style={lineStyle(c.color)} onClick={() => setOut(c.id)}><Bullet cat={c} size={24} />{c.name}</button>)}</div>}
    <button type="button" className="item" onClick={() => void send('anki').catch(fail)}><FileArrowUpIcon size={24} weight="bold" aria-hidden /><span>{t('cards.toAnki')}<small>{t('cards.toAnkiHint')}</small></span></button>
    <button type="button" className="item" onClick={() => void send('table').catch(fail)}><TableIcon size={24} weight="bold" aria-hidden /><span>{t('cards.toTable')}<small>{t('cards.toTableHint')}</small></span></button>
    {past.length > 0 && <><h2 className="sec-h">{t('import.past')}</h2>{past.map((r) => <div key={r.id} className="item"><span>{r.name}<small>{t('n.cards', { n: r.cards! })}, {dateTime(r.at)}</small></span>{r.undone ? <small>{t('import.gone')}</small> : <Button kind="ghost" disabled={!!work} onClick={() => void undo(r)}>{t('undo')}</Button>}</div>)}</>}
    {ready && plan && <Sheet title={t('import.preview')} onClose={() => setReady(null)} tall>
      <p className="p">{ready.name}</p>
      <dl className="facts"><div><dt>{t('questions')}</dt><dd>{n}</dd></div>{plan.images > 0 && <div><dt>{t('import.images')}</dt><dd>{plan.images}</dd></div>}{dup > 0 && <div><dt>{t('import.twins')}</dt><dd>{dup}</dd></div>}{plan.skipped > 0 && <div><dt>{t('cards.skipped')}</dt><dd>{plan.skipped}</dd></div>}</dl>
      {plan.sounds > 0 && <p className="p">{t('cards.sounds')}</p>}
      <h3 className="sec-h">{t('cards.where')}</h3>
      {!!courses?.length && <Segmented label={t('cards.where')} value={where} onChange={(v) => { setWhere(v); if (v === 'old' && !course) setCourse(courses[0]!.id); }} options={[['new', t('course.new')], ['old', t('cards.inCourse')]]} />}
      {where === 'new' ? <label className="field"><span>{t('course.name')}</span><input className="input" value={name} maxLength={80} placeholder={t('course.namePh')} autoCapitalize="sentences" onChange={(e) => setName(e.target.value)} /></label>
        : <div className="chips wrap" style={{ marginTop: 10 }}>{courses!.map((c) => <button key={c.id} type="button" className={cx('chip', course === c.id && 'on')} aria-pressed={course === c.id} style={lineStyle(c.color)} onClick={() => setCourse(c.id)}><Bullet cat={c} size={24} />{c.name}</button>)}</div>}
      {plan.votes > 0 && !flip && <Switch label={t('cards.history')} hint={t('cards.historyHint')} on={history} onChange={setHistory} />}
      {dup > 0 && <Switch label={t('import.withTwins')} on={twins} onChange={setTwins} />}
      {free && <Switch label={t('cards.flip')} hint={t('cards.flipHint')} on={flip} onChange={setFlip} />}
      <h3 className="sec-h">{t('course.topics')}</h3>
      {plan.decks.slice(0, 60).map((d) => <div key={d.name} className="item"><span>{names!.get(d.name) || t('cards')}<small>{t('n.cards', { n: d.count })}</small></span></div>)}
      <h3 className="sec-h">{t('cards.sample')}</h3>
      {plan.items.filter((i) => twins || !i.twin).slice(0, 5).map((i, k) => <div key={k} className="qa"><b>{plain(flip && i.kind === 'open' ? i.answer : i.prompt).slice(0, 200)}</b><p>{plain(flip && i.kind === 'open' ? i.prompt : i.answer).slice(0, 200)}</p></div>)}
      <div className="sheet-foot"><Button kind="primary" className="wide" disabled={!n || (where === 'old' && !course)} onClick={() => void run()}>{t('cards.go', { n })}</Button></div>
    </Sheet>}
  </>;
}
export const ToCards = () => <Button icon={CardsIcon} onClick={() => open({ name: 'settings', page: 'cards' })}>{t('cards.open')}</Button>;
