import { ChatCircleDotsIcon, MagnifyingGlassIcon, SlidersHorizontalIcon, XIcon } from '@phosphor-icons/react';
import type { Filters, Hit, NoteKind } from '@nodario/core';
import { highlight } from '@nodario/core';
import { useEffect, useRef, useState } from 'react';
import { app, cats, open, useLive } from '../app';
import { t } from '../i18n';
import { find } from '../meaning';
import { Button, CatChip, Empty, IconButton, KindIcon, Marked, NoteRow, Segmented, Sheet } from '../ui';
import { Track, useNotes } from './Home';

const KINDS: NoteKind[] = ['text', 'link', 'image', 'audio', 'video', 'file'];
type When = 'any' | 'week' | 'month' | 'year';
const DAYS = { any: 0, week: 7, month: 31, year: 366 };
interface State { q: string; f: Filters; when: When }
// Resta quando si apre una nota e si torna indietro.
let kept: State = { q: '', f: {}, when: 'any' };

export function Search() {
  const list = cats.use();
  const [s, setS] = useState(kept);
  kept = s;
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [more, setMore] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const tags = useLive(() => app.a.tags(), []) ?? [];
  const recent = useLive(() => app.a.setting<string[]>('recent_searches', []), []) ?? [];
  const f: Filters = { ...s.f, ...(s.when !== 'any' ? { from: Math.floor(Date.now() / 86_400_000 - DAYS[s.when]) * 86_400_000 } : {}) };
  const key = JSON.stringify(f);
  const filters = Object.keys(f).length;
  const rev = useLive(() => app.a.counts().then((c) => c.notes), []);
  useEffect(() => { if (!s.q && !filters) input.current?.focus(); }, []);
  useEffect(() => {
    let live = true;
    if (!s.q.trim()) { setHits(null); return; }
    const id = setTimeout(() => { void find(s.q, f, (h) => { if (live) setHits(h); }, () => live); }, 60);
    return () => { live = false; clearTimeout(id); };
  }, [s.q, key, rev]);
  const set = (p: Partial<Filters>) => setS({ ...s, f: Object.fromEntries(Object.entries({ ...s.f, ...p }).filter(([, v]) => v !== undefined && v !== '')) });
  const remember = () => { const q = s.q.trim(); if (q.length > 1) void app.a.setSetting('recent_searches', [q, ...recent.filter((x) => x !== q)].slice(0, 8)); };
  const go = (id: string) => { remember(); open({ name: 'note', id }); };
  const exact = hits?.filter((h) => h.where !== 'meaning') ?? [], near = hits?.filter((h) => h.where === 'meaning') ?? [];
  const row = (h: Hit) => <NoteRow key={h.card.id} card={h.card} onOpen={() => go(h.card.id)} title={h.card.title ? <Marked text={h.card.title} ranges={highlight(h.card.title, s.q)} /> : undefined} body={h.snippet && h.where !== 'title' && !h.snippet.text.startsWith(h.card.title.slice(0, 24)) ? <Marked {...h.snippet} /> : h.card.excerpt ? <Marked text={h.card.excerpt} ranges={highlight(h.card.excerpt, s.q)} /> : undefined} />;
  return (
    <main className="screen tabbed">
      <header className="head"><h1>{t('search')}</h1><IconButton icon={ChatCircleDotsIcon} label={t('ask')} onClick={() => open({ name: 'ask' })} /></header>
      <div className="searchbox"><MagnifyingGlassIcon size={22} weight="bold" aria-hidden /><input ref={input} type="search" value={s.q} placeholder={t('search.ph')} aria-label={t('search.ph')} enterKeyHint="search" autoCapitalize="none" onChange={(e) => setS({ ...s, q: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') { remember(); e.currentTarget.blur(); } }} />
        {s.q && <IconButton icon={XIcon} label={t('clear')} onClick={() => { setS({ ...s, q: '' }); input.current?.focus(); }} />}<IconButton icon={SlidersHorizontalIcon} label={t('filters')} on={filters > 0} onClick={() => setMore(true)} /></div>
      <div className="scroll">
        <div className="chips" role="group" aria-label={t('kind')}>{KINDS.map((k) => <button key={k} type="button" className={`chip text${s.f.kind === k ? ' on' : ''}`} aria-pressed={s.f.kind === k} onClick={() => set({ kind: s.f.kind === k ? undefined : k })}><KindIcon kind={k} />{t(`kind.${k}`)}</button>)}</div>
        {!s.q.trim() && !filters && <>
          {recent.length > 0 && <><h2 className="sec-h">{t('search.recent')}</h2><div className="chips wrap">{recent.map((x) => <button key={x} type="button" className="chip text" onClick={() => setS({ ...s, q: x })}>{x}</button>)}</div></>}
          {tags.length > 0 && <><h2 className="sec-h">{t('tags')}</h2><div className="chips wrap">{tags.slice(0, 30).map((x) => <button key={x.name} type="button" className="chip text" onClick={() => set({ tag: x.name })}>#{x.name}<small>{x.count}</small></button>)}</div></>}
          {!recent.length && !tags.length && <p className="p">{t('search.hint')}</p>}
        </>}
        {!s.q.trim() && filters > 0 && <Filtered f={f} k={key} />}
        {s.q.trim().length > 3 && <button type="button" className="ask-row" onClick={() => { remember(); open({ name: 'ask', q: s.q.trim() }); }}><ChatCircleDotsIcon size={24} weight="bold" aria-hidden /><span>{t('ask')}<small>«{s.q.trim()}»</small></span></button>}
        {hits && <p className="p" role="status">{hits.length ? t('results', { n: hits.length }) : ''}</p>}
        {hits && !hits.length && <Empty title={t('search.none')} text={t('search.noneText')}>{filters > 0 && <Button onClick={() => setS({ q: s.q, f: {}, when: 'any' })}>{t('clearFilters')}</Button>}</Empty>}
        <div>{exact.map(row)}</div>
        {near.length > 0 && <><h2 className="sec-h">{t('search.meaning')}</h2><div>{near.map(row)}</div></>}
      </div>
      {more && <Sheet title={t('filters')} onClose={() => setMore(false)}>
        <h3 className="sec-h">{t('category')}</h3>
        <div className="chips wrap">{list.map((c) => <CatChip key={c.id} cat={c} on={s.f.category === c.id} onClick={() => set({ category: s.f.category === c.id ? undefined : c.id })} />)}<CatChip on={s.f.category === 'none'} onClick={() => set({ category: s.f.category === 'none' ? undefined : 'none' })} /></div>
        <h3 className="sec-h">{t('when')}</h3>
        <Segmented label={t('when')} value={s.when} onChange={(when) => setS({ ...s, when })} options={[['any', t('when.any')], ['week', t('when.week')], ['month', t('when.month')], ['year', t('when.year')]]} />
        {tags.length > 0 && <><h3 className="sec-h">{t('tags')}</h3><div className="chips wrap">{tags.slice(0, 20).map((x) => <button key={x.name} type="button" className={`chip text${s.f.tag === x.name ? ' on' : ''}`} aria-pressed={s.f.tag === x.name} onClick={() => set({ tag: s.f.tag === x.name ? undefined : x.name })}>#{x.name}</button>)}</div></>}
        <label className="field"><span>{t('source')}</span><input className="input" value={s.f.source ?? ''} placeholder="wikipedia.org" autoCapitalize="none" onChange={(e) => set({ source: e.target.value.trim() })} /></label>
        <h3 className="sec-h">{t('createdBy')}</h3>
        <Segmented label={t('createdBy')} value={s.f.actor ?? 'any'} onChange={(v) => set({ actor: v === 'any' ? undefined : v })} options={[['any', t('when.any')], ['user', t('me')], ['agent', t('agents')]] as ['any' | 'user' | 'agent', string][]} />
        <p style={{ marginTop: 20 }} className="row-btns"><Button kind="ghost" onClick={() => setS({ q: s.q, f: {}, when: 'any' })}>{t('clearFilters')}</Button><Button kind="primary" onClick={() => setMore(false)}>{t('showResults')}</Button></p>
      </Sheet>}
    </main>
  );
}
function Filtered({ f, k }: { f: Filters; k: string }) {
  const { notes, end } = useNotes(f, k);
  return <>{notes?.length === 0 && <Empty title={t('search.none')} text={t('search.noneText')} />}{notes && <Track notes={notes} />}<div ref={end} /></>;
}
