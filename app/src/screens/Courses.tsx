import { ArchiveIcon, ArrowsClockwiseIcon, ArrowsDownUpIcon, CaretRightIcon, ChartBarIcon, ExamIcon, CheckIcon, DotsSixVerticalIcon, FlaskIcon, ChatCircleDotsIcon, MagnifyingGlassIcon, MicrophoneStageIcon, MinusCircleIcon, PencilSimpleIcon, PlayIcon, PlusIcon, QuestionIcon, TrashIcon, type Icon } from '@phosphor-icons/react';
import { exams, hardQuestions, hiddenCourse, hiddenTopics, plain, type Asked, type TopicCard } from '@nodario/core';
import { useRef, useState } from 'react';
import { app, cats, close, open, say, useBack, useLive } from '../app';
import { ago, t } from '../i18n';
import { iconOf } from '../palette';
import { examIn, minutes, Stop, until, useHeader } from '../study';
import { Button, Empty, IconButton, lineStyle, NoteRow, Sheet, Top } from '../ui';
import { AiTag, GapBox } from './Bridge';
import { LabDoor } from './Lab';
import { ExamSheet, percent } from './Exam';
import { CourseSheet, NotesSheet, QuestionSheet } from './StudySheets';

const stateText = (x: Pick<TopicCard, 'state' | 'questions'>) => (x.state === 'none' ? t('state.none') : t('state.with', { state: t(`state.${x.state}`), n: x.questions }));

export function Courses() {
  const [make, setMake] = useState(false), [old, setOld] = useState(false), [bin, setBin] = useState(false);
  const list = useLive(async () => Promise.all((await app.a.study.courses()).map(async (c) => ({ ...c, due: await app.a.study.plan(c.id).then((p) => (p.due + p.fresh ? p.right || p.few : 0)), stops: (await app.a.study.topics(c.id)).map((x) => x.state) }))), []);
  const past = useLive(() => app.a.study.courses(true), []), gone = useLive(() => app.a.study.removedCourses(), []);
  return (
    <main className="screen tabbed">
      <header className="head"><h1>{t('courses')}</h1>{!!list?.length && <IconButton icon={PlusIcon} label={t('course.new')} onClick={() => setMake(true)} />}</header>
      <div className="scroll">
        {list?.length === 0 && <Empty title={t('courses.empty')} text={t('courses.emptyText')}><Button kind="primary" onClick={() => setMake(true)}>{t('course.first')}</Button><Button icon={FlaskIcon} onClick={() => open({ name: 'lab' })}>{t('lab')}</Button></Empty>}
        {list?.map((c) => { const I = iconOf(c.icon); return (
          <button key={c.id} type="button" className="course" style={lineStyle(c.color)} onClick={() => open({ name: 'course', id: c.id })}>
            <span className="course-top"><I size={28} weight="fill" aria-hidden /><b>{c.name}</b></span>
            {c.goal && <span className="course-goal">{c.goal}</span>}
            {c.stops.length > 0 && <span className="course-line" aria-hidden>{c.stops.slice(0, 14).map((s, i) => <i key={i} className={s} />)}</span>}
            <span className="course-foot"><span>{c.topics ? t('course.solid', { n: c.solid, m: c.topics }) : t('course.noTopics')}</span>{c.due > 0 && <span>{t('course.due', { n: c.due })}</span>}</span>
          </button>); })}
        {!!list?.length && <button type="button" className="course lab-door" onClick={() => open({ name: 'lab' })}><span className="course-top"><FlaskIcon size={28} weight="fill" aria-hidden /><b>{t('lab')}</b></span><span className="course-goal">{t('lab.door')}</span></button>}
        {!!past?.length && <><Button kind="ghost" icon={ArchiveIcon} onClick={() => setOld(!old)}>{t('courses.archived', { n: past.length })}</Button>
          {old && past.map((c) => <div key={c.id} className="item"><span>{c.name}</span><Button kind="ghost" onClick={() => void app.a.study.updateCourse(c.id, { archived: 0 })}>{t('course.unarchive')}</Button></div>)}</>}
        {!!gone?.length && <><Button kind="ghost" icon={TrashIcon} onClick={() => setBin(!bin)}>{t('courses.removed', { n: gone.length })}</Button>
          {bin && gone.map((c) => <div key={c.id} className="item"><span>{c.name}</span><Button kind="ghost" onClick={() => void app.a.study.restoreCourse(c.id)}>{t('restore')}</Button></div>)}</>}
      </div>
      {make && <CourseSheet onClose={() => setMake(false)} onDone={(id) => open({ name: 'course', id })} />}
    </main>
  );
}

function StudyButton({ course, topic }: { course: string; topic?: string }) {
  const plan = useLive(async () => { const p = await app.a.study.plan(course); if (!topic) return { n: p.right || p.few, ms: p.ms, ahead: p.ahead }; const now = await app.a.study.session(20, { course, topic }); return { n: now.length, ms: p.ms, ahead: now.length ? 0 : (await app.a.study.session(10, { course, topic, ahead: true })).length }; }, [course, topic]);
  if (!plan || (!plan.n && !plan.ahead)) return null;
  const ahead = !plan.n, n = plan.n || Math.min(10, plan.ahead);
  return <Button className="go wide" icon={PlayIcon} onClick={() => open({ name: 'session', size: n, course, topic, ahead })}>{ahead ? t('today.ahead') : t('course.start', { n, m: minutes(n, plan.ms) })}</Button>;
}

export function Course({ id }: { id: string }) {
  const d = useLive(async () => { const c = await app.a.study.course(id); if (!c || c.deleted_at) return null; return { c, topics: await app.a.study.topics(id), plan: await app.a.study.plan(id), gone: await app.a.study.removedTopics(id), tests: await exams(app.a, id), hard: (await hardQuestions(app.a, id)).length }; }, [id]);
  const [edit, setEdit] = useState(false), [order, setOrder] = useState<TopicCard[] | null>(null), [name, setName] = useState(''), [bin, setBin] = useState(false), [test, setTest] = useState(false);
  const settle = () => { if (order) void app.a.study.orderTopics(order.map((x) => x.id)); setOrder(null); };
  useHeader(d ? d.c.color : undefined);
  useBack(!!order, settle);
  const drag = useRef<{ i: number; y: number } | null>(null), box = useRef<HTMLOListElement>(null);
  if (d === undefined) return <main className="screen over"><Top onBack={close} /></main>;
  if (d === null) return <main className="screen over"><Top onBack={close} /><div className="scroll"><p className="p">{t('course.gone')}</p></div></main>;
  const { c, topics, plan, gone, tests, hard } = d, solid = topics.filter((x) => x.state === 'solid').length, list = order ?? topics;
  const move = (from: number, to: number) => { if (to < 0 || to >= list.length || from === to) return; const x = [...list]; x.splice(to, 0, x.splice(from, 1)[0]!); setOrder(x); };
  const add = () => { const names = name.split('\n').filter((x) => x.trim()); if (!names.length) return; setName(''); void app.a.study.addTopics(id, names); };
  return (
    <main className="screen over" style={lineStyle(c.color)}>
      <div className="scroll flat">
        <header className="chead">
          <Top onBack={() => (order ? settle() : close())}>
            {order ? <Button kind="ghost" icon={CheckIcon} onClick={settle}>{t('done')}</Button> : <>
              {topics.length > 1 && <IconButton icon={ArrowsDownUpIcon} label={t('topic.order')} onClick={() => setOrder(topics)} />}
              <IconButton icon={PencilSimpleIcon} label={t('course.edit')} onClick={() => setEdit(true)} /></>}
          </Top>
          <h1>{c.name}</h1>{c.goal && <p>{c.goal}</p>}{!!c.exam_at && c.exam_at > Date.now() && <p className="exam-day">{examIn(c.exam_at)}</p>}
          {topics.length > 0 && <dl><div><dt>{t('course.solidOf')}</dt><dd>{t('of', { n: solid, m: topics.length })}</dd></div><div><dt>{t('course.today')}</dt><dd>{plan.due + plan.fresh > 0 ? plan.right || plan.few : 0}</dd></div></dl>}
          {!order && <StudyButton course={id} />}
        </header>
        {!order && <GapBox course={id} />}
        <ol className="stops" ref={box}>{list.map((x, i) => (
          <li key={x.id} className={order ? 'moving' : undefined}>
            {order ? <div className="stop-row"><Stop state={x.state} /><span><b>{x.name}</b></span>
              <button type="button" className="ib grip" aria-label={t('topic.move', { name: x.name })}
                onKeyDown={(e) => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); move(i, i + (e.key === 'ArrowUp' ? -1 : 1)); } }}
                onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { i, y: e.clientY }; app.p.haptic('light'); }}
                onPointerMove={(e) => { if (!drag.current) return; const at = [...box.current!.children].findIndex((li) => { const r = li.getBoundingClientRect(); return e.clientY >= r.top && e.clientY < r.bottom; }); if (at >= 0 && at !== drag.current.i) { move(drag.current.i, at); drag.current.i = at; app.p.haptic('light'); } }}
                onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}><DotsSixVerticalIcon size={26} weight="bold" aria-hidden /></button></div>
              : <button type="button" className="stop-row" onClick={() => open({ name: 'topic', id: x.id })}><Stop state={x.state} /><span><b>{x.name}</b><small className={x.state}>{stateText(x)}</small></span><CaretRightIcon size={20} weight="bold" aria-hidden /></button>}
          </li>))}</ol>
        {!order && <div className="pad">
          {!topics.length && <p className="p">{t('course.topicsEmpty')}</p>}
          <form className="add-row" onSubmit={(e) => { e.preventDefault(); add(); }}><input className="input" value={name} placeholder={t('topic.new')} aria-label={t('topic.new')} autoCapitalize="sentences" enterKeyHint="done" onChange={(e) => setName(e.target.value)} /><IconButton icon={PlusIcon} label={t('add')} type="submit" disabled={!name.trim()} /></form>
          <h2 className="sec-h" style={{ marginTop: 20 }}>{t('course.more')}</h2><LabDoor course={id} />
          {topics.some((x) => x.questions > 0) && <>
            <button type="button" className="item" onClick={() => setTest(true)}><ExamIcon size={24} weight="bold" aria-hidden /><span>{t('exam.do')}<small>{t('exam.doHint')}</small></span><CaretRightIcon size={20} weight="bold" aria-hidden /></button>
            <button type="button" className="item" onClick={() => open({ name: 'progress', course: id })}><ChartBarIcon size={24} weight="bold" aria-hidden /><span>{t('progress')}<small>{t('progress.hint')}</small></span><CaretRightIcon size={20} weight="bold" aria-hidden /></button>
            {hard > 0 && <button type="button" className="item" onClick={() => open({ name: 'hard', course: id })}><ArrowsClockwiseIcon size={24} weight="bold" aria-hidden /><span>{t('hard')}<small>{t('today.hard', { n: hard })}</small></span><CaretRightIcon size={20} weight="bold" aria-hidden /></button>}</>}
          {tests.length > 0 && <><h2 className="sec-h">{t('exam.past')}</h2>{tests.slice(0, 10).map((x) => <button key={x.id} type="button" className="item" onClick={() => open({ name: 'result', id: x.id })}><span>{percent(x.score)}<small>{ago(x.at)}, {t('n.cards', { n: x.n })}</small></span><CaretRightIcon size={20} weight="bold" aria-hidden /></button>)}</>}
          {gone.length > 0 && <><Button kind="ghost" icon={TrashIcon} onClick={() => setBin(!bin)}>{t('topics.removed', { n: gone.length })}</Button>{bin && gone.map((x) => <div key={x.id} className="item"><span>{x.name}</span><Button kind="ghost" onClick={() => void app.a.study.restoreTopic(x.id)}>{t('restore')}</Button></div>)}</>}
        </div>}
      </div>
      {test && <ExamSheet course={id} name={c.name} onClose={() => setTest(false)} />}
      {edit && <CourseSheet course={c} onClose={() => setEdit(false)} />}
    </main>
  );
}

const AI_ICON: Record<string, Icon> = { more: QuestionIcon, explain: MicrophoneStageIcon, checkNotes: MagnifyingGlassIcon, tutor: ChatCircleDotsIcon };
const WITH = ({ k }: { k: string }) => { const I = AI_ICON[k]!; return <I size={24} weight="bold" aria-hidden />; };
export const QuestionRow = ({ q, onClick }: { q: Asked; onClick: () => void }) => (
  <button type="button" className="item" onClick={onClick}><span>{plain(q.prompt)}<small>{q.suspended ? t('q.resting') : q.stale ? t('q.stale') : q.memory ? (q.memory.due <= Date.now() ? t('q.now') : t('q.back', { when: until(q.memory.due - Date.now()) })) : t('q.fresh')}{!!q.verify && `, ${t(q.verify === 2 ? 'ai.tagWhy' : 'ai.tag')}`}</small></span><PencilSimpleIcon size={20} weight="bold" aria-hidden /></button>
);

export function Topic({ id }: { id: string }) {
  cats.use();
  const d = useLive(async () => {
    const x = await app.a.study.topic(id), c = x && (await app.a.study.course(x.course_id));
    if (!x || !c || x.deleted_at || c.deleted_at) return null;
    return { x: (await app.a.study.topics(c.id)).find((y) => y.id === id)!, c, notes: await app.a.study.topicNotes(id), priv: (await hiddenCourse(app.a, c.id)) || (await hiddenTopics(app.a, c.id)).has(id), ai: (await app.ai.config()).on, qs: await app.a.study.topicQuestions(id) };
  }, [id]);
  const [pick, setPick] = useState(false), [ask, setAsk] = useState<{ note: string } | null>(null), [which, setWhich] = useState(false), [q, setQ] = useState<Asked | null>(null), [edit, setEdit] = useState<string | null>(null);
  useHeader(d ? d.c.color : undefined);
  if (d === undefined) return <main className="screen over"><Top onBack={close} /></main>;
  if (d === null) return <main className="screen over"><Top onBack={close} /><div className="scroll"><p className="p">{t('course.gone')}</p></div></main>;
  const { x, c, notes, qs, priv, ai } = d;
  return (
    <main className="screen over" style={lineStyle(c.color)}>
      <div className="scroll flat">
        <header className="chead small">
          <Top onBack={close} title={<small>{c.name}</small>}><IconButton icon={PencilSimpleIcon} label={t('topic.edit')} onClick={() => setEdit(x.name)} /></Top>
          <h1>{x.name}</h1><p>{t(`state.${x.state}.text`)}</p>
          <StudyButton course={c.id} topic={id} />
        </header>
        <div className="pad">
          <h2 className="sec-h">{t('home')}<Button kind="ghost" icon={PlusIcon} onClick={() => setPick(true)}>{t('topic.pick')}</Button></h2>
          {!notes.length && <p className="p">{t('topic.noNotes')}</p>}
          <div className="with-remove">{notes.map((n) => <div key={n.id} className="conn-box"><NoteRow card={n} title={n.verify ? <>{n.title} <AiTag /></> : undefined} onOpen={() => open({ name: 'note', id: n.id })} /><IconButton icon={MinusCircleIcon} label={t('topic.take', { name: n.title })} onClick={() => { void app.a.study.takeNote(id, n.id); say(t('topic.taken'), t('undo'), () => { void app.a.study.putNotes(id, [n.id]); }); }} /></div>)}</div>
          <Button icon={PlusIcon} onClick={() => open({ name: 'capture', topic: { id, name: `${c.name}, ${x.name}` } })}>{t('topic.write')}</Button>
          <h2 className="sec-h" style={{ marginTop: 28 }}>{t('questions')}{notes.length > 0 && <Button kind="ghost" icon={PlusIcon} onClick={() => (notes.length === 1 ? setAsk({ note: notes[0]!.id }) : setWhich(true))}>{t('q.new')}</Button>}</h2>
          {!qs.length && <p className="p">{t('topic.noQuestions')}</p>}
          {qs.map((y) => <QuestionRow key={y.id} q={y} onClick={() => setQ(y)} />)}
          <h2 className="sec-h" style={{ marginTop: 28 }}>{t('lab.practice')}</h2><LabDoor course={c.id} topic={id} />
          <h2 className="sec-h" style={{ marginTop: 28 }}>{t('withAi')}</h2>
          {priv ? <p className="p">{t('gap.locked')}</p> : <>
            {(['more', 'explain', 'checkNotes', ...(ai ? ['tutor'] : [])] as const).map((k) => (k === 'checkNotes' && !notes.length ? null : <button key={k} type="button" className="item" onClick={() => open(k === 'more' ? { name: 'fill', kind: 'gaps', course: c.id, keys: [`more:${id}`] } : k === 'explain' ? { name: 'explain', topic: id } : k === 'tutor' ? { name: 'tutor', topic: id } : { name: 'fill', kind: 'check', course: c.id, topic: id })}><WITH k={k} /><span>{t(k === 'more' ? (notes.length ? 'ai.more' : 'ai.first') : k)}<small>{t(k === 'more' ? (notes.length ? 'ai.moreHint' : 'ai.firstHint') : `${k}.hint`)}</small></span><CaretRightIcon size={20} weight="bold" aria-hidden /></button>))}</>}
        </div>
      </div>
      {pick && <NotesSheet not={notes.map((n) => n.id)} category={c.category_id} onClose={() => setPick(false)} onAdd={(ids) => void app.a.study.putNotes(id, ids)} />}
      {which && <Sheet title={t('q.which')} onClose={() => setWhich(false)}>{notes.map((n) => <button key={n.id} type="button" className="item" onClick={() => { setWhich(false); setAsk({ note: n.id }); }}><span>{n.title}</span></button>)}</Sheet>}
      {ask && <QuestionSheet note={ask.note} topic={id} onClose={() => setAsk(null)} />}
      {q && <QuestionSheet q={q} onClose={() => setQ(null)} />}
      {edit !== null && <Sheet title={t('topic.edit')} onClose={() => setEdit(null)}>
        <label className="field"><span>{t('topic.name')}</span><input className="input" value={edit} autoCapitalize="sentences" onChange={(e) => setEdit(e.target.value)} /></label>
        <Button kind="primary" className="wide" disabled={!edit.trim()} onClick={() => { void app.a.study.renameTopic(id, edit); setEdit(null); }}>{t('save')}</Button>
        <Button kind="ghost" className="wide danger" icon={TrashIcon} onClick={() => { setEdit(null); void app.a.study.removeTopic(id); close(); say(t('topic.removed'), t('undo'), () => { void app.a.study.restoreTopic(id); }); }}>{t('topic.remove')}</Button>
        <p className="p">{t('topic.removeText')}</p></Sheet>}
    </main>
  );
}
