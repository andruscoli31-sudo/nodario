import '@fontsource-variable/fraunces/opsz.css';
import '@fontsource-variable/overpass';
import './ui/base.css';
import './ui/components.css';
import { effect } from '@preact/signals';
import { render } from 'preact';
import { detectLocale, setLocale, t } from './i18n';
import { App } from './app/App';
import { goTab, installHistory, layers, closeLayer, openLayer, tab } from './app/nav';
import { installAutoLock, locked } from './app/lock';
import {
  eventIndex,
  flushSaves,
  loadAllData,
  loadInitial,
  onSaveError,
  ready,
  selected,
  setRepo,
  settings,
  today,
} from './app/store';
import {
  appendSharedText,
  installAutoBackup,
  installReminderWatchers,
  installWidgetUpdater,
} from './app/services';
import { DiarioNative, isNative } from './platform/native';
import { onNotificationTap } from './platform/notifications';
import { Repo } from './storage/repo';
import { openEnv } from './platform/env';
import { flushUndo, toast } from './ui/feedback';
import { applyTokens } from './ui/tokens';
import { installCalendarRefresh } from './app/calendars';
import { installCompositionTracking, installKeyboardLayout } from './ui/textinput';

declare global {
  interface Window {
    __diario?: Record<string, unknown>;
  }
}

async function boot() {
  applyTokens();
  setLocale(detectLocale());
  const root = document.getElementById('app')!;

  let repo: Repo;
  try {
    repo = await Repo.open(await openEnv());
  } catch (e) {
    console.error(e);
    root.textContent = t().common.readError;
    return;
  }
  setRepo(repo);
  const stored = await repo.getMeta('settings');
  const s = await repo.getSettings();
  if (!stored) s.locale = detectLocale();
  settings.value = s;
  setLocale(s.locale);

  // Tema (chiaro/scuro/sistema) e colori dinamici (Android 12+)
  effect(() => {
    const th = settings.value.theme;
    if (th === 'system') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = th;
  });
  if (isNative())
    effect(() => {
      if (!settings.value.dynamicColor) return applyTokens();
      void DiarioNative.dynamicColors()
        .then((c) => applyTokens(c.available && c.light && c.dark ? { light: c.light, dark: c.dark } : null))
        .catch(() => applyTokens());
    });

  installHistory();
  installCompositionTracking();
  installKeyboardLayout();
  onSaveError(() => toast(t().common.saveError, 'error', 8000));

  if (repo.locked) locked.value = true;
  else {
    try {
      await loadInitial();
    } catch (e) {
      console.error(e);
      toast(t().common.readError, 'error', 10000);
    }
  }
  ready.value = true;
  render(<App />, root);
  document.getElementById('boot')?.remove();

  if (!repo.locked)
    void loadAllData().catch((e) => {
      console.error(e);
      toast(t().common.readError, 'error', 10000);
    });

  // I dati in attesa si scrivono subito quando la pagina viene nascosta o chiusa.
  const flush = () => {
    flushUndo();
    void flushSaves();
  };
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && flush());
  window.addEventListener('pagehide', flush);

  installReminderWatchers();
  installAutoBackup();
  installAutoLock();
  installCalendarRefresh();
  void onNotificationTap((date, kind) => {
    selected.value = date;
    if (kind === 'reminder') goTab('schedule');
    else if (kind === 'writing') openLayer({ type: 'editor', date, focus: 'note' });
    else goTab('today');
  });
  if (isNative()) await bootNative();
  else {
    // Per le prove nel browser: ?action=new-note | new-event
    const action = new URLSearchParams(location.search).get('action');
    if (action) {
      history.replaceState(null, '', location.pathname);
      if (action === 'new-note') openLayer({ type: 'editor', date: selected.peek() });
      if (action === 'new-event') openLayer({ type: 'event', date: selected.peek() });
    }
  }

  // Accesso per i test end-to-end (nessun dato esce dal dispositivo).
  window.__diario = { repo, settings, selected, layers, tab, eventIndex, reloadAll: loadAllData };
}

async function bootNative() {
  installWidgetUpdater();
  void DiarioNative.setSecure({ enabled: settings.peek().secureScreen }).catch(() => {});
  const { App: CapApp } = await import('@capacitor/app');
  void CapApp.addListener('backButton', () => {
    if (layers.peek().length) closeLayer();
    else if (tab.peek() !== 'today') goTab('today');
    else void CapApp.minimizeApp();
  });
  const handle = (d: { sharedText?: string; action?: string }) => {
    const run = () => {
      if (d.sharedText) appendSharedText(d.sharedText);
      // dal widget o dalla scorciatoia: sempre il giorno corrente
      if (d.action === 'new-note' || d.action === 'today') selected.value = today.peek();
      if (d.action === 'new-note') openLayer({ type: 'editor', date: today.peek() });
      if (d.action === 'new-event') openLayer({ type: 'event', date: selected.peek() });
      if (d.action === 'today') goTab('today');
    };
    if (!locked.peek()) run();
    else {
      const stop = effect(() => {
        if (!locked.value) {
          queueMicrotask(() => stop());
          run();
        }
      });
    }
  };
  void DiarioNative.consumeLaunch()
    .then(handle)
    .catch(() => {});
  void DiarioNative.addListener('launch', handle).catch(() => {});
}

void boot();
