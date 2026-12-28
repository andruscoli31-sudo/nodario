import { FolderSimpleIcon, GearSixIcon, HashIcon, ShareNetworkIcon, TrashIcon, XIcon } from '@phosphor-icons/react';
import type { Card, Filters } from '@nodario/core';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { app, catOf, cats, focusNote, open, say, tab, useBack, useLive } from '../app';
import { dayLabel, t } from '../i18n';
import { Bullet, Button, CatChip, Empty, IconButton, NoteRow } from '../ui';
import { CategorySheet, TagSheet } from './Sheets';

const PAGE = 40;
export function useNotes(f: Filters, key: string) {
  const [n, setN] = useState(PAGE);
  useEffect(() => setN(PAGE), [key]);
  const notes = useLive(() => app.a.list(f, n), [key, n]);
  const end = useRef<HTMLDivElement>(null);
  const full = (notes?.length ?? 0) < n;
  useEffect(() => {
    if (!end.current || full) return;
    const o = new IntersectionObserver((e) => { if (e[0]!.isIntersecting) setN((x) => x + PAGE); }, { rootMargin: '900px' });
    o.observe(end.current);
    return () => o.disconnect();
  }, [full, notes?.length]);
  return { notes, end };
}

export async function trashNotes(ids: string[]) {
  await app.a.trash(ids);
  app.p.haptic('light');
  say(t('trashed', { n: ids.length }), t('undo'), () => { void app.a.restore(ids); });
}

/** Elenco a tracciato, con selezione multipla e il pizzico che porta alla rete. */
export function Track({ notes, solid, days = true, onZoomOut }: { notes: Card[]; solid?: boolean; days?: boolean; onZoomOut?: (id: string | null) => void }) {
  const [sel, setSel] = useState<string[]>([]);
  const [sheet, setSheet] = useState<'cat' | 'tag' | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useBack(sel.length > 0, () => setSel([]));
  const zoom = useRef(onZoomOut);
  zoom.current = onZoomOut;
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let d0 = 0, mid = 0;
    const dist = (e: TouchEvent) => Math.hypot(e.touches[0]!.clientX - e.touches[1]!.clientX, e.touches[0]!.clientY - e.touches[1]!.clientY);
    const start = (e: TouchEvent) => { if (e.touches.length === 2 && zoom.current) { d0 = dist(e); mid = (e.touches[0]!.clientY + e.touches[1]!.clientY) / 2; el.style.transformOrigin = `50% ${mid - el.getBoundingClientRect().top}px`; } };
    const move = (e: TouchEvent) => {
      if (!d0 || e.touches.length !== 2) return;
      e.preventDefault();
      const k = Math.min(1.04, dist(e) / d0);
      el.style.transform = `scale(${k})`;
      el.style.opacity = String(Math.max(0.15, k * 1.3 - 0.3));
      if (k < 0.62) {
        d0 = 0;
        const row = [...el.querySelectorAll<HTMLElement>('.row')].find((r) => r.getBoundingClientRect().bottom > mid);
        app.p.haptic('light');
        zoom.current?.(row?.dataset.id ?? null);
      }
    };
    const stop = () => { d0 = 0; el.style.transform = ''; el.style.opacity = ''; };
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', stop);
    el.addEventListener('touchcancel', stop);
    return () => { el.removeEventListener('touchstart', start); el.removeEventListener('touchmove', move); el.removeEventListener('touchend', stop); el.removeEventListener('touchcancel', stop); };
  }, []);
  const groups = useMemo(() => {
    const g: { label: string; notes: Card[] }[] = [];
    for (const n of notes) { const label = days ? dayLabel(n.created_at) : ''; if (g.at(-1)?.label !== label) g.push({ label, notes: [] }); g.at(-1)!.notes.push(n); }
    return g;
  }, [notes, days]);
  const flip = (id: string) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  return (
    <div ref={box} className={solid ? 'solid' : undefined}>
      {groups.map((g, i) => (
        <Fragment key={g.label + i}>
          {g.label && <h2 className="day">{g.label}</h2>}
          <div className={i === 0 && !days ? 'track' : undefined}>
            {g.notes.map((n) => <NoteRow key={n.id} card={n} selected={sel.includes(n.id)} onHold={() => flip(n.id)} onOpen={() => (sel.length ? flip(n.id) : open({ name: 'note', id: n.id }))} />)}
          </div>
        </Fragment>
      ))}
      {sel.length > 0 && (
        <div className="picked" role="toolbar" aria-label={t('selected', { n: sel.length })}>
          <IconButton icon={XIcon} label={t('close')} onClick={() => setSel([])} /><b>{sel.length}</b>
          <IconButton icon={FolderSimpleIcon} label={t('category')} onClick={() => setSheet('cat')} />
          <IconButton icon={HashIcon} label={t('tags')} onClick={() => setSheet('tag')} />
          <IconButton icon={TrashIcon} label={t('delete')} onClick={() => { void trashNotes(sel); setSel([]); }} />
        </div>
      )}
      {sheet === 'cat' && <CategorySheet value={null} onClose={() => setSheet(null)} onPick={(id) => { void app.a.store.mutate(sel.map((n) => ({ entity: 'notes', id: n, patch: { category_id: id } }))); setSel([]); }} />}
      {sheet === 'tag' && <TagSheet value={[]} onClose={() => setSheet(null)} onSave={async (tags) => { for (const n of sel) await app.a.setTags(n, [...(await app.a.noteTags(n)).map((x) => x.name), ...tags]); setSel([]); }} />}
    </div>
  );
}

export function Home() {
  const list = cats.use();
  const [cat, setCat] = useState<string | null>(null);
  const { notes, end } = useNotes(cat ? { category: cat } : {}, cat ?? 'all');
  const pinned = useLive(() => app.a.pinned(), []);
  const old = useLive(() => app.a.rediscover(), []);
  const hidden = useLive(() => app.a.setting('rediscover_hidden', 0), []);
  const today = Math.floor(Date.now() / 86_400_000);
  const toNetwork = (id: string | null) => { focusNote.set(id); tab.set('network'); };
  return (
    <main className="screen tabbed">
      <header className="head"><h1>{t('home')}</h1><IconButton icon={ShareNetworkIcon} label={t('network')} onClick={() => tab.set('network')} /><IconButton icon={GearSixIcon} label={t('settings')} onClick={() => open({ name: 'settings' })} /></header>
      <div className="scroll">
        {list.length > 0 && (
          <div className="chips" role="group" aria-label={t('categories')}>
            <button type="button" className={`chip text${cat ? '' : ' on'}`} aria-pressed={!cat} onClick={() => setCat(null)}>{t('all')}</button>
            {list.map((c) => <CatChip key={c.id} cat={c} on={cat === c.id} onClick={() => setCat(cat === c.id ? null : c.id)} />)}
          </div>
        )}
        {notes && notes.length === 0 && !cat && <Empty title={t('home.empty')} text={t('home.emptyText')}><Button kind="primary" onClick={() => open({ name: 'capture' })}>{t('home.first')}</Button></Empty>}
        {notes && notes.length === 0 && cat && <Empty title={t('line.empty')} text={t('line.emptyText')} />}
        {!cat && old && old.length > 0 && hidden !== undefined && hidden !== today && (notes?.length ?? 0) > 5 && (
          <section className="sign">
            <div className="conn-box"><h2 style={{ flex: 1 }}>{t('rediscover')}</h2><IconButton icon={XIcon} label={t('hideToday')} onClick={() => { void app.a.setSetting('rediscover_hidden', today).then(() => app.a.store.notify()); }} /></div>
            <div className="sign-list">{old.map((n) => <button key={n.id} type="button" onClick={() => open({ name: 'note', id: n.id })}><Bullet cat={catOf(n.category_id)} size={26} /><span>{n.title || t(`kind.${n.kind}`)}</span></button>)}</div>
          </section>
        )}
        {!cat && pinned && pinned.length > 0 && <><h2 className="day">{t('pinned')}</h2><Track notes={pinned} days={false} /></>}
        {notes && <Track notes={notes} solid={!!cat} onZoomOut={toNetwork} />}
        <div ref={end} />
        {notes && notes.length > 3 && <p style={{ textAlign: 'center' }}><Button kind="ghost" icon={ShareNetworkIcon} onClick={() => toNetwork(notes.at(-1)?.id ?? null)}>{t('seeNetwork')}</Button></p>}
      </div>
    </main>
  );
}
