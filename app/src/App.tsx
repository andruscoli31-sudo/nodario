import { MagnifyingGlassIcon, PlusIcon, StackIcon, TrainSimpleIcon, TrayIcon, type Icon } from '@phosphor-icons/react';
import { useEffect } from 'react';
import { app, open, stack, tab, toast, useLive, type Tab, type View } from './app';
import { t, useLang } from './i18n';
import { Ask } from './screens/Ask';
import { Capture } from './screens/Capture';
import { Home } from './screens/Home';
import { Network } from './screens/Network';
import { NoteView } from './screens/NoteView';
import { Review } from './screens/Review';
import { Search } from './screens/Search';
import { Settings } from './screens/Settings';

const TABS: [Tab, Icon, string][] = [['home', StackIcon, 'home'], ['search', MagnifyingGlassIcon, 'search'], ['review', TrayIcon, 'tab.review'], ['network', TrainSimpleIcon, 'network']];

function Bar() {
  const now = tab.use();
  const n = useLive(() => app.a.counts().then((c) => c.review), []) ?? 0;
  const b = ([k, I, label]: (typeof TABS)[number]) => (
    <button key={k} type="button" aria-current={now === k ? 'page' : undefined} onClick={() => tab.set(k)}><I size={25} weight={now === k ? 'fill' : 'bold'} aria-hidden />{t(label)}{k === 'review' && n > 0 && <span className="badge" aria-label={String(n)}>{n > 99 ? '99+' : n}</span>}</button>
  );
  return <nav className="bar">{TABS.slice(0, 2).map(b)}<button type="button" className="plus" aria-label={t('capture')} onClick={() => { app.p.haptic('light'); open({ name: 'capture' }); }}><PlusIcon size={32} weight="bold" /></button>{TABS.slice(2).map(b)}</nav>;
}
const Screen = ({ v }: { v: View }) => (v.name === 'capture' ? <Capture /> : v.name === 'note' ? <NoteView id={v.id} /> : v.name === 'ask' ? <Ask first={v.q} /> : v.name === 'settings' ? <Settings page={v.page} /> : null);

export function App() {
  useLang();
  const now = tab.use();
  const views = stack.use();
  const msg = toast.use();
  useEffect(() => { document.querySelectorAll<HTMLElement>('[data-layer]').forEach((x, i, all) => { x.inert = i < all.length - 1; }); });
  return <>
    <div data-layer>{now === 'home' ? <Home /> : now === 'search' ? <Search /> : now === 'review' ? <Review /> : <Network />}<Bar /></div>
    {views.map((v, i) => <div data-layer key={i + v.name + ('id' in v ? v.id : '')}><Screen v={v} /></div>)}
    {msg && <div className="toast" role="status" key={msg.key}><span>{msg.text}</span>{msg.action && <button type="button" onClick={() => { toast.set(null); msg.run?.(); }}>{msg.action}</button>}</div>}
  </>;
}
