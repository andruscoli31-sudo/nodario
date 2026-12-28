import { Capacitor } from '@capacitor/core';
import { Ai, Archive, Meaning, Queue, safetyCopy, Sync, type SafetyCopy } from '@nodario/core';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { app, cats, fromDiary, goBack, open, say, stack, tab } from './app';
import { applyLang, guessLang, t, type Lang } from './i18n';
import { handlers, importInbox } from './services';
import { connect } from './ai';
import { autoBackup } from './backup';
import { planReminders } from './remind';
import { remote, syncNow, watchSync } from './sync';
import './styles.css';
import type { EditDraft } from './screens/NoteView';
import { theme } from './theme';

const root = createRoot(document.getElementById('root')!);
/** Solo nel browser di prova: le note che il Diario può vedere. Sul telefono le legge da sé, con le stesse esclusioni. */
async function sharePublic() {
  const out = [];
  for (const c of await app.a.list({}, 200)) if (!(await app.a.isPrivate(c.id))) out.push({ id: c.id, title: c.title, excerpt: (await app.a.note(c.id))!.body.slice(0, 160), at: c.created_at });
  localStorage.setItem('ponte.note', JSON.stringify(out));
}
async function boot() {
  applyLang(guessLang());
  app.p = Capacitor.isNativePlatform() ? await (await import('./platform/native')).nativePlatform() : await (await import('./platform/web')).webPlatform();
  theme.painted = () => { requestAnimationFrame(() => { const c = getComputedStyle(document.body).backgroundColor.match(/\d+/g)?.slice(0, 3); if (c) app.p.bars?.('#' + c.map((x) => Number(x).toString(16).padStart(2, '0')).join('')); }); };
  theme.painted();
  // Prima che una versione nuova tocchi l'archivio se ne mette da parte una copia. Se non riesce si va avanti: l'aggiornamento aggiunge e non toglie.
  const copy = await safetyCopy(app.p.db, app.p.files).catch((e: Error) => { console.warn('copia', e.message); return null; });
  app.a = await Archive.open(app.p.db);
  if (copy) await app.a.setSetting('backup_before', copy);
  // Testo di una modifica interrotta di colpo: torna nella sua nota, e la versione di prima resta nella cronologia.
  const left = await app.a.setting<EditDraft | null>('draft_edit', null);
  if (left) { await app.a.saveEdit(left.id, left.was, left.next); await app.a.setSetting('draft_edit', null); }
  app.ai = new Ai(app.a, connect);
  app.mean = new Meaning(app.a);
  app.sync = new Sync(app.a, app.p.files, remote);
  app.q = new Queue(app.a, handlers);
  applyLang(await app.a.setting<Lang>('lang', guessLang()));
  const refresh = async () => {
    cats.set(await app.a.categories());
    const last = (await app.a.list({}, 1))[0];
    if (!app.p.native) await sharePublic();
    app.p.widget(last && !(await app.a.isPrivate(last.id)) ? last.title : '');
  };
  let timer: ReturnType<typeof setTimeout> | undefined, bell: ReturnType<typeof setTimeout> | undefined;
  const ring = () => planReminders().catch((e: Error) => { console.warn('promemoria', e.message); });
  app.a.store.listeners.add(() => { clearTimeout(timer); timer = setTimeout(() => void refresh(), 80); clearTimeout(bell); bell = setTimeout(() => void ring(), 1500); });
  cats.set(await app.a.categories());
  setTimeout(() => void refresh(), 500); setTimeout(() => void ring(), 4000);
  if (import.meta.env.MODE !== 'production' && location.hash === '#componenti') { const { Kit } = await import('./dev/Kit'); root.render(<Kit />); return; }
  if (import.meta.env.MODE === 'test') { // Segna quando le prime note sono davvero sullo schermo.
    const look = () => (document.querySelector('.row') ? requestAnimationFrame(() => performance.mark('note-visibili')) : requestAnimationFrame(look));
    look();
  }
  root.render(<App />);
  if (import.meta.env.DEV || import.meta.env.MODE === 'test') (window as unknown as { nodario: unknown }).nodario = { app, open, stack, core: await import('@nodario/core'), local: await import('./local-model'), lab: await import('./lab/run'), judge: await import('./lab/judge'), meaning: await import('./meaning') };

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
  app.p.onLaunch((to, diary) => { fromDiary.set(diary); const note = /^note\/([\w-]+)$/.exec(to)?.[1]; if (note) void importInbox().finally(() => stack.set([{ name: 'note', id: note }])); // la nota può essere appena stata chiesta dal Diario
     else if (to === 'capture' && !stack.value.some((v) => v.name === 'capture')) open({ name: 'capture' }); else if (to === 'search') { stack.set([]); tab.set('search'); } else if (to === 'home') { stack.set([]); tab.set('today'); } });
  app.p.onInbox(() => void work());
  // Al ritorno si rilegge ciò che è a schermo: nel frattempo il Diario può aver collegato qualcosa.
  app.p.onResume(() => { for (const f of app.a.store.listeners) (f as () => void)(); void work(); });
  addEventListener('online', () => void app.q.wake());
  await work();
  watchSync();
  setInterval(() => void app.q.run(), 60_000);
  // Pulizie rare e silenziose: note nel cestino da 30 giorni e file non più citati.
  await app.a.emptyTrash(30);
  const before = await app.a.setting<SafetyCopy | null>('backup_before', null);
  await app.p.sweep([...(await app.a.liveFiles()), ...(before ? [before.sha256] : []), ...(await app.a.setting<{ files?: { sha256: string }[] }>('draft', {})).files?.map((f) => f.sha256) ?? []]);
}
boot().catch((e: Error) => {
  console.error(e);
  root.render(<main className="screen"><div className="scroll"><div className="empty"><h2>{t('boot.fail')}</h2><p>{t(e.message.includes('NEWER_DATABASE') ? 'boot.newer' : 'boot.other')}</p><small>{e.message}</small></div></div></main>);
});
