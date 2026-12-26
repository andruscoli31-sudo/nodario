import { SystemBars, SystemBarsStyle } from '@capacitor/core';
import '@fontsource-variable/fraunces/opsz.css';
import '@fontsource-variable/overpass';
import './ui/base.css';
import './ui/components.css';
import { effect, signal } from '@preact/signals';
import { render } from 'preact';
import { detectLocale, setLocale, t } from './i18n';
import { App } from './app/App';
import { fromNodario, goTab, installHistory, layers, closeLayer, openLayer, tab } from './app/nav';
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
  shownMonth,
} from './app/store';
import {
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
import { installSync, syncNow } from './app/sync';
import { installLinks } from './app/links';
import { launch } from './app/launch';
import { installCalendarRefresh } from './app/calendars';
import { installCompositionTracking, installKeyboardLayout } from './ui/textinput';

declare global {
  interface Window {
    __diario?: Record<string, unknown>;
  }
}

async function boot() {
  applyTokens(shownMonth.peek());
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
  if (isNative()) {
    // Orologio e batteria leggibili anche quando l'aspetto scelto non è quello del telefono.
    effect(() => {
      const th = settings.value.theme;
      void SystemBars.setStyle({ style: th === 'dark' ? SystemBarsStyle.Dark : th === 'light' ? SystemBarsStyle.Light : SystemBarsStyle.Default }).catch(() => {});
    });
  }
  effect(() => {
    // La tinta segue il mese che si sta guardando; con i colori di sistema quella di Android.
    shownMonth.value = Number(selected.value.slice(5, 7));
  });
  const dynamic = signal<{ light: string; dark: string } | null>(null);
  effect(() => applyTokens(shownMonth.value, dynamic.value));
  if (isNative()) {
    let last = '';
    const paint = () =>
      requestAnimationFrame(() => {
        const rgb = getComputedStyle(document.body).backgroundColor.match(/\d+/g)?.slice(0, 3);
        const color = rgb && '#' + rgb.map((x) => Number(x).toString(16).padStart(2, '0')).join('');
        if (color && color !== last) void DiarioNative.setBackground({ color: (last = color) }).catch(() => {});
      });
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', paint);
    effect(() => {
      void shownMonth.value;
      void dynamic.value;
      void settings.value.theme;
      paint();
    });
  }
  if (isNative())
    effect(() => {
      if (!settings.value.dynamicColor) dynamic.value = null;
      else
        void DiarioNative.dynamicColors()
          .then((c) => {
            if (settings.peek().dynamicColor) dynamic.value = c.available && c.light && c.dark ? { light: c.light, dark: c.dark } : null;
          })
          .catch(() => {});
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
  installSync();
  installLinks();
  void onNotificationTap((date, kind) => {
    selected.value = date;
    if (kind === 'reminder') goTab('schedule');
    else if (kind === 'writing') openLayer({ type: 'editor', date, focus: 'note' });
    else goTab('today');
  });
  if (isNative()) await bootNative();
  else {
    // Nel browser di prova si arriva dall'altra app, o dalle prove, con ?action=…
    const q = new URLSearchParams(location.search);
    const action = q.get('action');
    if (action) {
      history.replaceState(null, '', location.pathname);
      launch({ action, note: q.get('note') ? { id: q.get('note')!, title: q.get('title') ?? '' } : undefined });
    }
  }

  // Accesso per i test end-to-end (nessun dato esce dal dispositivo).
  window.__diario = { repo, settings, selected, layers, tab, eventIndex, reloadAll: loadAllData, syncNow, openLayer };
}

async function bootNative() {
  installWidgetUpdater();
  void DiarioNative.setSecure({ enabled: settings.peek().secureScreen }).catch(() => {});
  const { App: CapApp } = await import('@capacitor/app');
  void CapApp.addListener('backButton', () => {
    if (layers.peek().length) closeLayer();
    else if (fromNodario.value) {
      fromNodario.value = false;
      void CapApp.minimizeApp();
    } else if (tab.peek() !== 'today') goTab('today');
    else void CapApp.minimizeApp();
  });
  void DiarioNative.consumeLaunch()
    .then(launch)
    .catch(() => {});
  void DiarioNative.addListener('launch', launch).catch(() => {});
}

void boot();
