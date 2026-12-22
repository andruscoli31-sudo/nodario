import { Capacitor } from '@capacitor/core';
import { Ai, Archive, Meaning, Queue, Sync } from '@nodario/core';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { app, cats, goBack, open, say, stack, tab } from './app';
import { applyLang, guessLang, t, type Lang } from './i18n';
import { handlers, importInbox } from './services';
import { connect } from './ai';
import { autoBackup } from './backup';
import { remote, syncNow, watchSync } from './sync';
import './styles.css';
import './theme';

const root = createRoot(document.getElementById('root')!);
async function boot() {
  applyLang(guessLang());
  app.p = Capacitor.isNativePlatform() ? await (await import('./platform/native')).nativePlatform() : await (await import('./platform/web')).webPlatform();
  app.a = await Archive.open(app.p.db);
  app.ai = new Ai(app.a, connect);
  app.mean = new Meaning(app.a);
  app.sync = new Sync(app.a, app.p.files, remote);
  app.q = new Queue(app.a, handlers);
  applyLang(await app.a.setting<Lang>('lang', guessLang()));
  const refresh = async () => {
    cats.set(await app.a.categories());
    const last = (await app.a.list({}, 1))[0];
    app.p.widget(last && !(await app.a.isPrivate(last.id)) ? last.title : '');
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  app.a.store.listeners.add(() => { clearTimeout(timer); timer = setTimeout(() => void refresh(), 80); });
  cats.set(await app.a.categories());
  setTimeout(() => void refresh(), 500);
  if (import.meta.env.MODE !== 'production' && location.hash === '#componenti') { const { Kit } = await import('./dev/Kit'); root.render(<Kit />); return; }
  if (import.meta.env.MODE === 'test') { // Segna quando le prime note sono davvero sullo schermo.
    const look = () => (document.querySelector('.row') ? requestAnimationFrame(() => performance.mark('note-visibili')) : requestAnimationFrame(look));
    look();
  }
  root.render(<App />);
  if (import.meta.env.DEV || import.meta.env.MODE === 'test') (window as unknown as { nodario: unknown }).nodario = { app, open, core: await import('@nodario/core'), local: await import('./local-model'), meaning: await import('./meaning') };

  const work = async () => {
    const n = await importInbox();
    if (n) say(t('shared', { n }));
    await app.a.flushIndex();
    await app.q.run();
    await syncNow();
    await autoBackup();
  };
  app.p.onBack(goBack);
  window.addEventListener('keydown', (e: KeyboardEvent) => { if (e.key === 'Escape') goBack(); });
  app.p.onLaunch((to) => { if (to === 'capture' && !stack.value.some((v) => v.name === 'capture')) open({ name: 'capture' }); else if (to === 'search') { stack.set([]); tab.set('search'); } else if (to === 'home') { stack.set([]); tab.set('home'); } });
  app.p.onInbox(() => void work());
  app.p.onResume(() => void work());
  addEventListener('online', () => void app.q.wake());
  await work();
  watchSync();
  setInterval(() => void app.q.run(), 60_000);
  // Pulizie rare e silenziose: note nel cestino da 30 giorni e file non più citati.
  await app.a.emptyTrash(30);
  await app.p.sweep([...(await app.a.liveFiles()), ...(await app.a.setting<{ files?: { sha256: string }[] }>('draft', {})).files?.map((f) => f.sha256) ?? []]);
}
boot().catch((e: Error) => {
  console.error(e);
  root.render(<main className="screen"><div className="scroll"><div className="empty"><h2>{t('boot.fail')}</h2><p>{t(e.message.includes('NEWER_DATABASE') ? 'boot.newer' : 'boot.other')}</p><small>{e.message}</small></div></div></main>);
});
