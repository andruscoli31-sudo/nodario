import { useSignalEffect } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { useT } from '../i18n';
import { layers, openLayer, tab, TABS, type Layer as L, type Tab } from './nav';
import { locked } from './lock';
import { ready, selected, settings, today } from './store';
import { TodayPage } from '../features/today/Today';
import { CalendarPage } from '../features/calendar/Calendar';
import { SchedulePage } from '../features/schedule/Schedule';
import { ToolLayer, ToolsPage } from '../features/tools/Tools';
import { EditorLayer } from '../features/writing/Editor';
import { EventForm } from '../features/events/EventForm';
import { NotePicker } from '../features/links/Links';
import { ExtEventView } from '../features/calendars/ExtCalendars';
import { PhotoViewer } from '../features/photos/PhotoViewer';
import { LockScreen } from '../features/lock/Lock';
import { Onboarding } from '../features/onboarding/Onboarding';
import { Dialogs, Toasts } from '../ui/feedback';
import { Icon, type IconName } from '../ui/icons';

const PAGES: Record<Tab, () => preact.JSX.Element> = {
  today: () => <TodayPage />,
  calendar: () => <CalendarPage />,
  schedule: () => <SchedulePage />,
  tools: () => <ToolsPage />,
};

export function App() {
  const t = useT();
  if (locked.value) return <LockScreen />;
  if (!ready.value) return <p class="boot">{t.app.loading}</p>;
  const top = layers.value.length;
  return (
    <>
      <a class="skip-link" href="#main">
        {t.a11y.skipToContent}
      </a>
      <div class="shell" inert={top > 0 ? true : undefined} aria-hidden={top > 0 ? true : undefined}>
        <Pager />
        <BottomNav />
      </div>
      {layers.value.map((l, i) => (
        <LayerView key={i + l.type} layer={l} />
      ))}
      {!settings.value.onboardingDone && <Onboarding />}
      <Dialogs />
      <Toasts />
    </>
  );
}

function LayerView({ layer }: { layer: L }) {
  switch (layer.type) {
    case 'editor':
      return <EditorLayer date={layer.date} />;
    case 'event':
      return <EventForm {...layer} />;
    case 'tool':
      return <ToolLayer {...layer} />;
    case 'photo':
      return <PhotoViewer date={layer.date} index={layer.index} />;
    case 'notes':
      return <NotePicker {...layer} />;
    case 'extEvent':
      return <ExtEventView {...layer} />;
  }
}

/** Le quattro pagine principali scorrono in orizzontale (H1). */
function Pager() {
  const ref = useRef<HTMLDivElement>(null);
  const syncing = useRef(false);
  useSignalEffect(() => {
    const i = TABS.indexOf(tab.value);
    const el = ref.current;
    if (!el) return;
    const target = i * el.clientWidth;
    if (Math.abs(el.scrollLeft - target) < 2) return;
    syncing.current = true;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollTo({ left: target, behavior: reduce ? 'auto' : 'smooth' });
    setTimeout(() => (syncing.current = false), 400);
  });
  useEffect(() => {
    const el = ref.current!;
    let timer = 0;
    const onScroll = () => {
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (syncing.current) return;
        const i = Math.round(el.scrollLeft / el.clientWidth);
        const next = TABS[i];
        if (next && next !== tab.peek()) tab.value = next;
      }, 120);
    };
    // Solo se cambia la larghezza (rotazione): l'apertura della tastiera cambia l'altezza
    // e non deve spostare la pagina sotto il campo attivo (BUGS.md B-01).
    let width = el.clientWidth;
    const onResize = () => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      el.scrollLeft = TABS.indexOf(tab.peek()) * el.clientWidth;
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize);
    return () => {
      el.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
    };
  }, []);
  return (
    <main id="main" ref={ref} class="pager" tabIndex={-1}>
      {TABS.map((k) => (
        <section
          key={k}
          class="page"
          id={'page-' + k}
          aria-hidden={tab.value !== k}
          inert={tab.value !== k ? true : undefined}
          data-page={k}
        >
          {PAGES[k]()}
        </section>
      ))}
    </main>
  );
}

function BottomNav() {
  const t = useT();
  const item = (k: Tab, icon: IconName, label: string) => (
    <button
      type="button"
      class="tab"
      aria-current={tab.value === k ? 'page' : undefined}
      onClick={() => (tab.value = k)}
      data-testid={'tab-' + k}
    >
      <Icon name={icon} size={22} />
      <span>{label}</span>
    </button>
  );
  return (
    <nav class="bottom-nav" aria-label={t.nav.main}>
      {item('today', 'book', t.nav.today)}
      {item('calendar', 'calendarDays', t.nav.calendar)}
      <button
        type="button"
        class="write-btn"
        onClick={() =>
          openLayer({
            type: 'editor',
            date: tab.value === 'today' || tab.value === 'calendar' ? selected.value : today.value,
          })
        }
        data-testid="write"
      >
        <Icon name="pen" size={24} />
        <span>{t.nav.write}</span>
      </button>
      {item('schedule', 'clock', t.nav.schedule)}
      {item('tools', 'grid', t.nav.tools)}
    </nav>
  );
}
