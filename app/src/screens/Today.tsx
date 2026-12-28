import { ArrowRightIcon, ArrowsClockwiseIcon, CalendarDotsIcon, CaretRightIcon, ChartBarIcon, GearSixIcon, GraduationCapIcon, NotePencilIcon, PlayIcon, QuestionIcon, SignpostIcon, TrayIcon } from '@phosphor-icons/react';
import { blocked, daysTo, hardQuestions } from '@nodario/core';
import { useState } from 'react';
import { app, cats, open, tab, useLive } from '../app';
import { ago, lang, t } from '../i18n';
import { lineOf } from '../palette';
import { examIn, minutes, useHeader } from '../study';
import { Button, IconButton, lineStyle, NoteRow } from '../ui';
import { PendingPlaces } from './Bridge';
import { ExamPlace } from './Exam';
import { ProjectPlace } from './Lab';
import { CourseSheet } from './StudySheets';

const date = () => { const s = new Intl.DateTimeFormat(lang(), { weekday: 'long', day: 'numeric', month: 'long' }).format(Date.now()); return s[0]!.toUpperCase() + s.slice(1); };
/** Le linee dei corsi di oggi passano dietro al numero. */
const Lines = ({ colors }: { colors: string[] }) => {
  const c = (i: number) => lineOf(colors[i % colors.length])[0], n = colors.length;
  return <svg className="hero-map" viewBox="0 0 170 360" aria-hidden preserveAspectRatio="xMaxYMin slice">
    {n > 2 && <path d="M8 -20V44L118 154V400" stroke={c(2)} />}
    <path d="M180 74H112L40 146V400" stroke={c(0)} />
    {n > 1 && <path d="M180 112H134L58 188V400" stroke={c(1)} />}
    <circle cx="40" cy="168" r="11" />{n > 1 && <circle cx="58" cy="214" r="11" />}{n > 2 && <><circle cx="82" cy="118" r="11" /><circle cx="118" cy="160" r="13" /></>}
  </svg>;
};
/** Quando al posto del numero c'è una frase, le linee le corrono sopra senza toccarla. */
const Band = ({ colors }: { colors: string[] }) => {
  const c = (i: number) => lineOf(colors[i % colors.length])[0];
  return <svg className="hero-band" viewBox="0 0 393 84" preserveAspectRatio="xMaxYMid slice" aria-hidden><path d="M-300 66H120L168 18H420" stroke={c(0)} />{colors.length > 1 && <path d="M-300 18H60L108 66H420" stroke={c(1)} />}{colors.length > 2 && <path d="M-300 42H420" stroke={c(2)} />}<circle cx="24" cy="66" r="11" /><circle cx="230" cy="18" r="11" />{colors.length > 1 && <circle cx="300" cy="66" r="11" />}</svg>;
};
export interface LastPlace { note: string; at: number }

export function Today() {
  cats.use();
  useHeader('today', '#fff');
  const [size, setSize] = useState<'few' | 'right' | 'many'>('right'), [make, setMake] = useState(false);
  const plan = useLive(() => app.a.study.plan(), []), courses = useLive(() => app.a.study.courses(), []);
  const sort = useLive(() => app.a.counts().then((c) => c.review), []) ?? 0, stale = useLive(() => app.a.study.stale(), []) ?? 0;
  const recent = useLive(() => app.a.list({}, 5), []);
  const last = useLive(async () => { const l = await app.a.setting<LastPlace | null>('last_place', null), card = l && (await app.a.card(l.note)); if (!card || card.deleted_at) return null; return { card, at: l.at, topic: (await app.a.study.topicsOf(l.note))[0] }; }, []);
  const hard = useLive(async () => (await hardQuestions(app.a)).length, []) ?? 0;
  const soon = courses?.filter((c) => c.exam_at && c.exam_at > Date.now() && daysTo(c.exam_at, Date.now()) <= 14).sort((a, b) => a.exam_at! - b.exam_at!)[0];
  const lack = (useLive(() => blocked(app.a), []) ?? []).find((c) => c.exam_at && c.exam_at > Date.now() && daysTo(c.exam_at, Date.now()) <= 30);
  if (!plan || !courses || !recent) return <main className="screen tabbed"><div className="hero" /></main>;
  const left = plan.due + plan.fresh, enough = plan.right === 0 && left > 0;
  // Le tre misure compaiono solo se sono davvero diverse.
  const sizes = ([['few', plan.few], ['right', plan.right], ['many', plan.many]] as const).filter(([, n], i, all) => n > 0 && all.findIndex((x) => x[1] === n) === i);
  const n = enough ? plan.few : sizes.find(([k]) => k === size)?.[1] ?? sizes.find(([k]) => k === 'right')?.[1] ?? sizes[0]?.[1] ?? 0;
  const none = !courses.length, empty = !none && !left && !plan.ahead && !plan.done;
  const go = (o: { size: number; ahead?: boolean }) => { app.p.haptic('light'); open({ name: 'session', ...o }); };
  const colors = plan.lines.length ? plan.lines.map((l) => l.color) : courses.length ? courses.slice(0, 3).map((c) => c.color) : ['blue', 'pink', 'green'];
  return (
    <main className="screen tabbed today">
      <div className="scroll">
        <section className="hero">
          {left > 0 && !enough && <Lines colors={colors} />}
          <header><div><h1>{t('today')}</h1><p>{date()}</p></div>{!none && <IconButton icon={ChartBarIcon} label={t('progress')} onClick={() => open({ name: 'progress' })} />}<IconButton icon={GearSixIcon} label={t('settings')} onClick={() => open({ name: 'settings' })} /></header>
          {(!left || enough) && <Band colors={colors} />}
          {none ? <div className="hero-main"><h2>{t('today.none')}</h2><p>{t('today.noneText')}</p><Button className="go" icon={GraduationCapIcon} onClick={() => setMake(true)}>{t('course.first')}</Button></div>
            : empty ? <div className="hero-main"><h2>{t('today.empty')}</h2><p>{t('today.emptyText')}</p><Button className="go" icon={ArrowRightIcon} onClick={() => tab.set('courses')}>{t('today.toCourses')}</Button></div>
            : !left ? <div className="hero-main"><h2>{plan.done ? t('today.done') : t('today.rest')}</h2><p>{plan.done ? t('today.doneText', { n: plan.done }) : t('today.restText')}</p>{plan.ahead > 0 && <Button className="go soft" onClick={() => go({ size: Math.min(plan.ahead, 10), ahead: true })}>{t('today.ahead')}</Button>}</div>
            : enough ? <div className="hero-main"><h2>{t('today.enough')}</h2><p>{t('today.doneText', { n: plan.done })}</p><Button className="go soft" onClick={() => go({ size: n })}>{t('today.more', { n })}</Button></div>
            : <div className="hero-main"><b className="huge">{n}</b><p className="huge-of">{t('today.count', { n, m: minutes(n, plan.ms) })}</p>
              {sizes.length > 1 && <div className="sizes" role="radiogroup" aria-label={t('today.size')}>{sizes.map(([k, x]) => <button key={k} type="button" role="radio" aria-checked={x === n} onClick={() => setSize(k)}>{t(`size.${k}`)}<small>{x}</small></button>)}</div>}
              <Button className="go" icon={PlayIcon} onClick={() => go({ size: n })}>{t('today.start')}</Button></div>}
        </section>
        <ExamPlace />
        <PendingPlaces />
        {soon && <button type="button" className="place to-day" style={lineStyle(soon.color)} onClick={() => open({ name: 'course', id: soon.id })}><i><CalendarDotsIcon size={24} weight="fill" /></i><span><b>{soon.name}</b><small>{examIn(soon.exam_at!)}</small></span><CaretRightIcon size={20} weight="bold" aria-hidden /></button>}
        {lack && <button type="button" className="place to-gaps" style={lineStyle(lack.color)} onClick={() => open({ name: 'gaps', course: lack.course_id })}><i><SignpostIcon size={24} weight="fill" /></i><span><b>{t('today.gaps', { n: lack.n })}</b><small>{lack.course}</small></span><CaretRightIcon size={20} weight="bold" aria-hidden /></button>}
        <ProjectPlace />
        {last && <><h2 className="sec-h">{t('today.last')}</h2><button type="button" className="place" style={lineStyle(last.topic?.color ?? cats.value.find((c) => c.id === last.card.category_id)?.color)} onClick={() => open({ name: 'note', id: last.card.id })}><i><NotePencilIcon size={24} weight="fill" /></i><span><b>{last.card.title || t(`kind.${last.card.kind}`)}</b><small>{last.topic ? `${last.topic.course}, ${last.topic.name}` : t('today.opened', { when: ago(last.at) })}</small></span><CaretRightIcon size={20} weight="bold" aria-hidden /></button></>}
        {sort + stale + hard > 0 && <><h2 className="sec-h">{t('sort')}</h2>
          {sort > 0 && <button type="button" className="place to-sort" style={lineStyle('yellow')} onClick={() => open({ name: 'sort' })}><i><TrayIcon size={24} weight="fill" /></i><span><b>{t('today.sort', { n: sort })}</b><small>{t('today.sortText')}</small></span><CaretRightIcon size={20} weight="bold" aria-hidden /></button>}
          {stale > 0 && <button type="button" className="place to-check" style={lineStyle('orange')} onClick={() => open({ name: 'check' })}><i><QuestionIcon size={24} weight="bold" /></i><span><b>{t('today.check', { n: stale })}</b><small>{t('today.checkText')}</small></span><CaretRightIcon size={20} weight="bold" aria-hidden /></button>}
          {hard > 0 && <button type="button" className="place to-hard" style={lineStyle('red')} onClick={() => open({ name: 'hard' })}><i><ArrowsClockwiseIcon size={24} weight="bold" /></i><span><b>{t('today.hard', { n: hard })}</b><small>{t('today.hardText')}</small></span><CaretRightIcon size={20} weight="bold" aria-hidden /></button>}</>}
        <h2 className="sec-h">{t('today.recent')}{recent.length > 0 && <Button kind="ghost" onClick={() => tab.set('home')}>{t('today.all')}</Button>}</h2>
        {recent.length ? <div className="track">{recent.map((c) => <NoteRow key={c.id} card={c} onOpen={() => open({ name: 'note', id: c.id })} />)}</div>
          : <><p className="p">{t('home.emptyText')}</p><Button onClick={() => open({ name: 'capture' })}>{t('home.first')}</Button></>}
      </div>
      {make && <CourseSheet onClose={() => setMake(false)} onDone={(id) => { tab.set('courses'); open({ name: 'course', id }); }} />}
    </main>
  );
}
