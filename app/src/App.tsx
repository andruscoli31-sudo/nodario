import { GraduationCapIcon, MagnifyingGlassIcon, NoteIcon, PlusIcon, SunIcon, type Icon } from '@phosphor-icons/react';
import { useEffect } from 'react';
import { app, open, stack, tab, toast, type Tab, type View } from './app';
import { t, useLang } from './i18n';
import { Ask } from './screens/Ask';
import { Explain, Fill, Gaps, RequestView } from './screens/Bridge';
import { Capture } from './screens/Capture';
import { Check } from './screens/Check';
import { Course, Courses, Topic } from './screens/Courses';
import { Exam, ExamResult } from './screens/Exam';
import { Home } from './screens/Home';
import { Network } from './screens/Network';
import { NoteView } from './screens/NoteView';
import { Code, Lab, Project, Tool } from './screens/Lab';
import { Sim } from './screens/Sims';
import { HardPage, Progress } from './screens/Progress';
import { Review } from './screens/Review';
import { Search } from './screens/Search';
import { Session } from './screens/Session';
import { Settings } from './screens/Settings';
import { Today } from './screens/Today';
import { Tutor } from './screens/Tutor';

const TABS: [Tab, Icon, string][] = [['today', SunIcon, 'today'], ['courses', GraduationCapIcon, 'courses'], ['home', NoteIcon, 'home'], ['search', MagnifyingGlassIcon, 'search']];

function Bar() {
  const now = tab.use();
  const b = ([k, I, label]: (typeof TABS)[number]) => {
    const on = now === k || (k === 'home' && now === 'network');
    return <button key={k} type="button" aria-current={on ? 'page' : undefined} onClick={() => tab.set(k)}><I size={25} weight={on ? 'fill' : 'bold'} aria-hidden />{t(label)}</button>;
  };
  return <nav className="bar">{TABS.slice(0, 2).map(b)}<button type="button" className="plus" aria-label={t('capture')} onClick={() => { app.p.haptic('light'); open({ name: 'capture' }); }}><PlusIcon size={32} weight="bold" /></button>{TABS.slice(2).map(b)}</nav>;
}
const Screen = ({ v }: { v: View }) => (v.name === 'capture' ? <Capture topic={v.topic} /> : v.name === 'lab' ? <Lab course={v.course} topic={v.topic} /> : v.name === 'code' ? <Code id={v.id} start={v.start} /> : v.name === 'tool' ? <Tool id={v.id} start={v.start} /> : v.name === 'project' ? <Project id={v.id} /> : v.name === 'sim' ? <Sim id={v.id} topic={v.topic} /> : v.name === 'note' ? <NoteView id={v.id} at={v.at} /> : v.name === 'course' ? <Course id={v.id} /> : v.name === 'topic' ? <Topic id={v.id} /> : v.name === 'session' ? <Session {...v} /> : v.name === 'exam' ? <Exam /> : v.name === 'result' ? <ExamResult id={v.id} /> : v.name === 'progress' ? <Progress course={v.course} /> : v.name === 'hard' ? <HardPage course={v.course} /> : v.name === 'gaps' ? <Gaps course={v.course} /> : v.name === 'fill' ? <Fill {...v} /> : v.name === 'request' ? <RequestView id={v.id} step={v.step} /> : v.name === 'explain' ? <Explain topic={v.topic} /> : v.name === 'tutor' ? <Tutor topic={v.topic} /> : v.name === 'sort' ? <Review /> : v.name === 'check' ? <Check /> : v.name === 'ask' ? <Ask first={v.q} /> : v.name === 'settings' ? <Settings page={v.page} /> : null);

export function App() {
  useLang();
  const now = tab.use();
  const views = stack.use();
  const msg = toast.use();
  useEffect(() => { document.querySelectorAll<HTMLElement>('[data-layer]').forEach((x, i, all) => { x.inert = i < all.length - 1; }); });
  return <>
    <div data-layer>{now === 'today' ? <Today /> : now === 'courses' ? <Courses /> : now === 'home' ? <Home /> : now === 'search' ? <Search /> : <Network />}<Bar /></div>
    {views.map((v, i) => <div data-layer key={i + v.name + ('id' in v ? v.id : '')}><Screen v={v} /></div>)}
    {msg && <div className="toast" role="status" key={msg.key}><span>{msg.text}</span>{msg.action && <button type="button" onClick={() => { toast.set(null); msg.run?.(); }}>{msg.action}</button>}</div>}
  </>;
}
