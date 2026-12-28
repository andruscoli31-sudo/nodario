import { hardQuestions, plain, progress, type Asked } from '@nodario/core';
import { useState, type CSSProperties } from 'react';
import { app, close, open, say, useLive } from '../app';
import { lang, t } from '../i18n';
import { spot } from '../study';
import { Button, Bullet, cx, Empty, lineStyle, Top } from '../ui';
import { percent } from './Exam';
import { QuestionSheet } from './StudySheets';

const day = (at: number, o: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long' }) => new Intl.DateTimeFormat(lang(), o).format(at + 12 * 3_600_000);
/** Colonne di un solo colore. Si scorre col dito, con le frecce o col puntatore per leggere un giorno; sotto c'è sempre la tabella. */
function Columns({ data, label, start, marks }: { data: { at: number; n: number }[]; label: string; start: number; marks: (at: number, i: number) => string }) {
  const [on, setOn] = useState(start), top = Math.max(1, ...data.map((d) => d.n)), x = data[on]!;
  return <figure className="columns">
    <figcaption><b>{x.n}</b> {t('progress.on', { n: x.n, day: day(x.at) })}</figcaption>
    <div className="plot" style={{ '--n': data.length } as CSSProperties}>{data.map((d, i) => <span key={d.at} className={cx(i === on && 'on')} aria-hidden><i style={{ height: d.n ? `max(4px, ${(d.n / top) * 100}%)` : 0 }} /></span>)}
      <input type="range" min={0} max={data.length - 1} value={on} aria-label={label} aria-valuetext={`${day(x.at)}: ${x.n}`} onChange={(e) => setOn(Number(e.target.value))} onPointerMove={(e) => { if (e.pointerType === 'mouse') { const r = e.currentTarget.getBoundingClientRect(); setOn(Math.min(data.length - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * data.length)))); } }} /></div>
    <div className="axis" aria-hidden>{data.map((d, i) => <span key={d.at}>{marks(d.at, i)}</span>)}</div>
    <details><summary>{t('progress.table')}</summary><table><tbody>{data.map((d) => <tr key={d.at}><th scope="row">{day(d.at)}</th><td>{d.n}</td></tr>)}</tbody></table></details>
  </figure>;
}
export function Progress({ course }: { course?: string }) {
  const courses = useLive(() => app.a.study.courses(), []), [only, setOnly] = useState<string | undefined>(course);
  const p = useLive(() => progress(app.a, only), [only]);
  const all = p ? p.fresh + p.learning + p.solid : 0, parts = p ? ([['solid', p.solid], ['learning', p.learning], ['fresh', p.fresh]] as const) : [];
  return (
    <main className="screen over"><Top title={t('progress')} onBack={close} /><div className="scroll">
      {(courses?.length ?? 0) > 1 && <div className="chips" role="radiogroup" aria-label={t('courses')}><button type="button" role="radio" aria-checked={!only} className={cx('chip text', !only && 'on')} onClick={() => setOnly(undefined)}>{t('all')}</button>{courses!.map((c) => <button key={c.id} type="button" role="radio" aria-checked={only === c.id} className={cx('chip', only === c.id && 'on')} style={lineStyle(c.color)} onClick={() => setOnly(c.id)}><Bullet cat={c} size={24} />{c.name}</button>)}</div>}
      {p && !all && !p.answers && <Empty title={t('progress.empty')} text={t('progress.emptyText')} />}
      {p && (all > 0 || p.answers > 0) && <>
        <h2 className="sec-h">{t('progress.days')}</h2><p className="p">{t('progress.daysText', { n: p.studied })}</p>
        <Columns key={`d${only}`} data={p.days} start={27} label={t('progress.days')} marks={(at, i) => (i % 7 === 6 ? day(at, { day: 'numeric', month: 'short' }) : '')} />
        <h2 className="sec-h">{t('progress.recall')}</h2>
        {p.recall.n >= 5 ? <><b className="stat">{percent(p.recall.right / p.recall.n)}</b><p className="p">{t('progress.recallText', { n: p.recall.right, m: p.recall.n })}</p></> : <p className="p">{t('progress.recallFew')}</p>}
        <h2 className="sec-h">{t('progress.memory')}</h2>
        <div className="stack" aria-hidden>{parts.map(([k, n]) => n > 0 && <i key={k} className={k} style={{ flexGrow: n }} />)}</div>
        <ul className="legend">{parts.map(([k, n]) => <li key={k}><i className={k} aria-hidden /><span><b>{n} {t(`mem.${k}`)}</b><small>{t(`mem.${k}.text`)}</small></span></li>)}</ul>
        <h2 className="sec-h">{t('progress.next')}</h2><p className="p">{t('progress.nextText')}</p>
        <Columns key={`n${only}`} data={p.next} start={0} label={t('progress.next')} marks={(at) => day(at, { weekday: 'short' })} />
      </>}
    </div></main>
  );
}

/** Domande che sfuggono spesso. Qui non si insiste: si riscrivono, si lasciano com'erano o si mettono a riposo. */
export function HardPage({ course }: { course?: string }) {
  const list = useLive(() => hardQuestions(app.a, course), [course]), [edit, setEdit] = useState<Asked | null>(null);
  const rest = (q: Asked) => { void app.a.study.updateQuestion(q.id, { suspended: 1 }); say(t('hard.rested'), t('undo'), () => { void app.a.study.updateQuestion(q.id, { suspended: 0 }); }); };
  return (
    <main className="screen over"><Top title={t('hard')} onBack={close} /><div className="scroll">
      {list?.length === 0 && <Empty title={t('hard.empty')} text={t('hard.emptyText')} />}
      {!!list?.length && <><p className="p">{t('hard.text')}</p><ul className="plain tips"><li>{t('hard.tip1')}</li><li>{t('hard.tip2')}</li><li>{t('hard.tip3')}</li></ul></>}
      {list?.map(({ q, votes, missed }) => <article key={q.id} className="card">
        <small>{q.course}, {q.topic}</small><h2>{plain(q.prompt)}</h2><p>{plain(q.answer).slice(0, 300)}</p>
        <p className="tries"><span aria-hidden>{votes.map((v, i) => <i key={i} className={v === 1 ? 'no' : 'ok'} />)}</span>{t('hard.missed', { n: missed, m: votes.length })}</p>
        <div className="btns"><Button kind="primary" onClick={() => setEdit(q)}>{t('hard.rewrite')}</Button><Button onClick={() => void app.a.study.calm(q.id)}>{t('hard.keep')}</Button><Button kind="ghost" onClick={() => open({ name: 'note', id: q.note_id, at: spot(q) })}>{t('q.toNote')}</Button><Button kind="ghost" onClick={() => rest(q)}>{t('q.rest')}</Button></div>
      </article>)}
    </div>{edit && <QuestionSheet q={edit} onClose={() => setEdit(null)} />}</main>
  );
}
