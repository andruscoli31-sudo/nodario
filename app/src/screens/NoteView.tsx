import { ArrowCounterClockwiseIcon, ArrowSquareOutIcon, CalendarPlusIcon, CheckIcon, FolderSimpleIcon, HashIcon, LinkSimpleIcon, LockSimpleIcon, LockSimpleOpenIcon, PaperclipIcon, PencilSimpleIcon, PushPinIcon, ShareNetworkIcon, TrashIcon, XIcon } from '@phosphor-icons/react';
import { resolveAnchor, type Anchor, type Attachment, type Block, type ChangeEvent, type Derived, type Range } from '@nodario/core';
import { useEffect, useRef, useState } from 'react';
import { app, cats, catOf, close, focusNote, open, say, stack, tab, useBack, useLive } from '../app';
import { similarNotes } from '../meaning';
import { actorName, bytes, dateTime, jobError, reasonText, t } from '../i18n';
import { Bullet, Button, cx, IconButton, lineStyle, Top } from '../ui';
import { trashNotes } from './Home';
import { suggestionLabel } from './Review';
import { CategorySheet, LinkSheet, TagSheet, TextSheet } from './Sheets';

/** Testo della nota con link toccabili e passaggi collegati evidenziati. */
function Body({ text, marks, lead }: { text: string; marks: Range[]; lead: number }) {
  const cuts = [...new Set([0, text.length, lead, ...marks.flat(), ...[...text.matchAll(/https?:\/\/[^\s<>"']+/g)].flatMap((m) => [m.index, m.index + m[0].length])])].sort((a, b) => a - b);
  return <>{cuts.slice(0, -1).map((s, i) => {
    const part = text.slice(s, cuts[i + 1]);
    const inner = /^https?:\/\//.test(part) ? <a key={s} href={part} target="_blank" rel="noreferrer">{part}</a> : part;
    const on = marks.some(([x, y]) => s >= x && s < y);
    return on || s < lead ? <span key={s} className={cx(on && 'anchor', s < lead && 'lead')}>{inner}</span> : inner;
  })}</>;
}
const Media = ({ x }: { x: Attachment }) => {
  const [lost, setLost] = useState(false);
  const src = app.p.fileUrl(x.sha256);
  if (!lost && x.mime.startsWith('image/')) return <button type="button" aria-label={x.name} onClick={() => void app.p.open(x)}><img src={src} alt={x.name} width={x.width ?? undefined} height={x.height ?? undefined} onError={() => setLost(true)} style={{ height: 'auto' }} /></button>;
  if (!lost && x.mime.startsWith('video/')) return <video src={src} controls preload="metadata" onError={() => setLost(true)} />;
  return <>{x.mime.startsWith('audio/') && !lost && <audio src={src} controls preload="metadata" />}
    <button type="button" className="file" onClick={() => { void app.p.open(x).catch(() => say(t('fileMissing'))); }}><PaperclipIcon size={22} weight="bold" /><span>{x.name}<small>{bytes(x.size)}{lost ? `, ${t('fileMissing')}` : ''}</small></span></button></>;
};

const DerivedBox = ({ d, onEdit }: { d: Derived; onEdit: () => void }) => {
  const [all, setAll] = useState(false);
  return (
    <div className="derived">
      <header><span><b>{t(`derived.${d.kind}`)}</b>, {actorName(d.actor_kind, d.actor_id, d.model)}</span>
        <IconButton icon={PencilSimpleIcon} label={t('edit')} onClick={onEdit} /><IconButton icon={TrashIcon} label={t('delete')} onClick={() => { void app.a.removeDerived(d.id); say(t('removed'), t('undo'), () => { void app.a.store.mutate([{ entity: 'derived', id: d.id, patch: { deleted_at: null } }]); }); }} /></header>
      <p className={all ? undefined : 'cut'}>{all ? d.value : d.value.slice(0, 1200)}</p>
      {d.value.length > 280 && <Button kind="ghost" onClick={() => setAll(!all)}>{all ? t('less') : t('more')}</Button>}
    </div>
  );
};
const eventText = (e: ChangeEvent): string => {
  if (e.op === 'create') return t(`event.create.${e.entity}`);
  if (e.source?.startsWith('undo:')) return t('event.undo');
  const f = Object.keys(e.patch).filter((k) => !['blocks', 'source_key'].includes(k));
  if (f.includes('deleted_at')) return t(e.patch.deleted_at ? `event.delete.${e.entity}` : 'event.restore');
  return t('event.update', { what: f.map((k) => t(`field.${k}`)).join(', ') });
};

export function NoteView({ id }: { id: string }) {
  cats.use();
  const data = useLive(async () => {
    const n = await app.a.note(id);
    if (!n) return null;
    const [card, files, der, tags, links, near, sugg, jobs, conflicts] = await Promise.all([app.a.card(id), app.a.attachments(id), app.a.derived(id), app.a.noteTags(id), app.a.linksOf(id), similarNotes(id), app.a.suggestions(id), app.a.jobs(id), app.a.conflicts(id)]);
    const linked = new Set(links.map((l) => l.other.id));
    return { n, card: card!, files, der, tags, links, near: await app.a.cards(near.filter((x) => !linked.has(x))), sugg, jobs, conflicts, diary: await app.p.diary.links(id).catch(() => []), priv: await app.a.isPrivate(id) };
  }, [id]);
  const [edit, setEdit] = useState<{ title: string; body: string } | null>(null);
  const [sheet, setSheet] = useState<'cat' | 'tags' | 'link' | null>(null);
  const [fix, setFix] = useState<Derived | null>(null);
  const [linkTo, setLinkTo] = useState<{ range: [number, number] } | null>(null);
  const [sel, setSel] = useState<[number, number] | null>(null);
  const [log, setLog] = useState<ChangeEvent[] | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const draft = useRef(edit);
  draft.current = edit;

  const commit = async () => {
    const e = draft.current;
    if (!e || !data) return;
    setEdit(null);
    await app.a.updateNote(id, { ...(e.body !== data.n.body ? { body: e.body } : {}), ...(e.title !== data.card.title ? { title: e.title } : {}) });
    void app.q.run();
  };
  useBack(!!edit, () => void commit());
  useEffect(() => { const f = () => { if (document.hidden && draft.current) void commit(); }; document.addEventListener('visibilitychange', f); return () => document.removeEventListener('visibilitychange', f); });
  useEffect(() => {
    const f = () => {
      const s = getSelection();
      if (!s || s.isCollapsed || !body.current || !body.current.contains(s.anchorNode) || !body.current.contains(s.focusNode)) { setSel(null); return; }
      const r = s.getRangeAt(0), pre = r.cloneRange();
      pre.selectNodeContents(body.current);
      pre.setEnd(r.startContainer, r.startOffset);
      const a = pre.toString().length, len = r.toString().length;
      setSel(len > 1 ? [a, a + len] : null);
    };
    document.addEventListener('selectionchange', f);
    return () => document.removeEventListener('selectionchange', f);
  }, []);

  if (data === undefined) return <main className="screen over"><Top onBack={close} /><div className="scroll"><div className="loading" /></div></main>;
  if (data === null) return <main className="screen over"><Top onBack={close} /><div className="scroll"><p className="p">{t('noteGone')}</p></div></main>;
  const { n, card, files, der, tags, links, near, sugg, jobs, conflicts, priv, diary } = data;
  const cat = catOf(n.category_id);
  const blocks = JSON.parse(n.blocks) as Block[];
  const marks = links.flatMap((l): Range[] => { const a = l.outgoing ? l.link.from_anchor : l.link.to_anchor; if (!a) return []; const r = resolveAnchor(n.body, blocks, JSON.parse(a) as Anchor); return r.state === 'lost' ? [] : [[r.start, r.end]]; });
  const texts = der.filter((d) => d.kind !== 'page_image' && d.kind !== 'page_html');
  const pageImage = der.find((d) => d.kind === 'page_image');
  const active = jobs.filter((j) => j.kind !== 'suggest' && j.kind !== 'embed' && !(j.kind === 'ai_enrich' && j.status === 'waiting'));
  // Quando il titolo è la prima riga, si mostra una volta sola: è l'originale stesso a fare da titolo.
  const first = n.body.split('\n')[0]!;
  const lead = !n.title && !der.some((d) => d.kind === 'title' || d.kind === 'page_title') && first.trim() && first.length <= 140 && !/https?:/.test(first) ? first.length : 0;
  const redundant = n.body.trim() === n.source_url;
  return (
    <main className="screen over" style={lineStyle(cat?.color)}>
      <Top onBack={() => { if (edit) void commit(); else close(); }} line={cat?.color ?? null} title={cat?.name}>
        {edit ? <Button kind="ghost" icon={CheckIcon} onClick={() => void commit()}>{t('done')}</Button> : n.deleted_at ? <Button kind="ghost" onClick={() => { void app.a.restore([id]); say(t('restored')); }}>{t('restore')}</Button> : <>
          <IconButton icon={PushPinIcon} label={t('pin')} on={!!n.pinned} onClick={() => void app.a.updateNote(id, { pinned: !n.pinned })} />
          <IconButton icon={PencilSimpleIcon} label={t('edit')} onClick={() => setEdit({ title: card.title, body: n.body })} />
          <IconButton icon={TrashIcon} label={t('delete')} onClick={() => { void trashNotes([id]); close(); }} /></>}
      </Top>
      <div className="scroll">
        {edit ? <>
          <label className="field"><span>{t('title')}</span><input className="input" value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} /></label>
          <textarea className="editor" autoFocus value={edit.body} aria-label={t('text')} onChange={(e) => setEdit({ ...edit, body: e.target.value })} />
        </> : <>
          {!lead && <h1 className="note-title">{card.title || t(`kind.${n.kind}`)}</h1>}
          <p className="meta" style={lead ? { marginTop: 16 } : undefined}><span>{dateTime(n.created_at)}</span>{n.actor_kind !== 'user' && <span>{actorName(n.actor_kind, n.actor_id, n.model)}</span>}{n.source_app && <span>{t('fromApp', { app: n.source_app.split('.').filter((x) => !['com', 'android', 'org', 'app', 'apps', 'google'].includes(x)).at(0) ?? n.source_app })}</span>}{priv && <span>{t('private')}</span>}</p>
          <div className="chips wrap" style={{ marginTop: 10 }}>
            <button type="button" className="chip" style={lineStyle(cat?.color)} onClick={() => setSheet('cat')}><Bullet cat={cat} size={24} />{cat?.name ?? t('category')}<FolderSimpleIcon weight="bold" /></button>
            {tags.map((x) => <button key={x.id} type="button" className="chip text" onClick={() => setSheet('tags')}>#{x.name}</button>)}
            <button type="button" className="chip text" onClick={() => setSheet('tags')}><HashIcon weight="bold" />{tags.length ? '' : t('tags')}</button>
            <button type="button" className="chip text" aria-pressed={!!n.private} onClick={() => { void app.a.updateNote(id, { private: !n.private }); say(n.private ? t('privateOff') : t('privateOn')); }}>{n.private ? <LockSimpleIcon weight="fill" /> : <LockSimpleOpenIcon weight="bold" />}{t('private')}</button>
          </div>
          {conflicts.map((c) => <div key={c.id} className="derived"><header><span><b>{t('conflict')}</b></span></header><p className="p">{t('conflictText')}</p><p className="cut">{c.lost}</p><div className="row-btns"><Button onClick={() => void app.a.resolveConflict(c.id, 'both')}>{t('keepBoth')}</Button><Button kind="ghost" onClick={() => void app.a.resolveConflict(c.id, 'lost')}>{t('useThis')}</Button><Button kind="ghost" onClick={() => void app.a.resolveConflict(c.id, 'kept')}>{t('discard')}</Button></div></div>)}
          {pageImage && <div className="media"><img src={app.p.fileUrl(pageImage.value)} alt="" onError={(e) => { e.currentTarget.hidden = true; }} /></div>}
          {!redundant && n.body && <div className="body" ref={body}><Body text={n.body} marks={marks} lead={lead} /></div>}
          {n.source_url && <a className="file" href={n.source_url} target="_blank" rel="noreferrer" style={{ textDecoration: 'none', color: 'inherit', marginTop: 12 }}><ArrowSquareOutIcon size={22} weight="bold" /><span>{t('openPage')}<small>{n.source_url}</small></span></a>}
          {files.length > 0 && <div className="media">{files.map((x) => <Media key={x.id} x={x} />)}</div>}
          {active.map((j) => <div key={j.id} className="notice" style={{ margin: '8px 0' }}><span>{t(`job.${j.kind}`)}: {j.status === 'failed' ? jobError(j.error) : j.status === 'waiting' ? `${t('job.waiting')} ${jobError(j.error)}` : t(`job.${j.status}`)}</span>{(j.status === 'failed' || j.status === 'waiting') && <button type="button" onClick={() => { void app.a.enqueue(id, j.kind, j.target).then(() => app.q.run()); }}>{t('retry')}</button>}</div>)}

          {sugg.length > 0 && <section className="sec"><h2>{t('suggestions')}</h2>{sugg.map((s) => <div key={s.id} className="proposal"><SuggestionLine s={s} /><IconButton icon={XIcon} label={t('reject')} onClick={() => void app.a.reject(s.id)} /><IconButton icon={CheckIcon} label={t('accept')} onClick={() => { app.p.haptic('light'); void app.a.accept(s.id); }} /></div>)}</section>}
          {texts.length > 0 && <section className="sec"><h2>{t('derived')}</h2>{texts.map((d) => <DerivedBox key={d.id} d={d} onEdit={() => setFix(d)} />)}</section>}

          <section className="sec"><h2>{t('connected')}<Button kind="ghost" icon={LinkSimpleIcon} onClick={() => setSheet('link')}>{t('link')}</Button></h2>
            {links.map((l) => <div key={l.link.id} className="conn-box"><button type="button" className="conn" style={lineStyle(catOf(l.other.category_id)?.color)} onClick={() => open({ name: 'note', id: l.other.id })}><small>{t(l.outgoing ? `link.${l.link.type}` : `linkIn.${l.link.type}`)}</small><b>{l.other.title || t(`kind.${l.other.kind}`)}</b>{l.here && <q>{l.here.state === 'lost' ? t('anchorLost') : t('anchorHere')} «{l.here.quote.slice(0, 120)}»</q>}{l.there && <q>{l.there.state === 'lost' ? t('anchorLost') : t('anchorThere')} «{l.there.quote.slice(0, 120)}»</q>}</button><IconButton icon={XIcon} label={t('unlink')} onClick={() => { void app.a.unlink(l.link.id); say(t('unlinked'), t('undo'), () => { void app.a.store.mutate([{ entity: 'links', id: l.link.id, patch: { deleted_at: null } }]); }); }} /></div>)}
            {near.length > 0 && <p className="p">{t('similar')}</p>}
            {near.map((c) => <button key={c.id} type="button" className="conn near" style={lineStyle(catOf(c.category_id)?.color)} onClick={() => open({ name: 'note', id: c.id })}><b>{c.title || t(`kind.${c.kind}`)}</b></button>)}
            {links.length + near.length === 0 && <p className="p">{t('connected.none')}</p>}
            <Button kind="ghost" icon={ShareNetworkIcon} onClick={() => { focusNote.set(id); stack.set([]); tab.set('network'); }}>{t('seeNetwork')}</Button>
          </section>
          {(!priv || diary.length > 0) && <section className="sec"><h2>{t('diary')}{!priv && <Button kind="ghost" icon={CalendarPlusIcon} onClick={() => app.p.diary.open('new-event', { id, title: card.title })}>{t('diary.new')}</Button>}</h2>
            {diary.map((d) => <button key={d.to} type="button" className="conn near" onClick={() => app.p.diary.open(d.to)}><b>{d.label}</b></button>)}
            {!diary.length && <p className="p">{t('diary.none')}</p>}
          </section>}
          <section className="sec"><h2>{t('history')}{!log && <Button kind="ghost" onClick={() => void app.a.history(id).then(setLog)}>{t('show')}</Button>}</h2>
            {log?.map((e, i) => <div key={e.id} className="log"><span>{eventText(e)}<small>{actorName(e.actor_kind, e.actor_id, e.model)}, {dateTime(e.at)}{e.source && !e.source.startsWith('undo:') ? `, ${reasonSource(e.source)}` : ''}</small></span>{i < log.length - 1 && <IconButton icon={ArrowCounterClockwiseIcon} label={t('undo')} onClick={() => { void app.a.store.undo(e.id).then(() => app.a.history(id)).then(setLog); say(t('undone')); }} />}</div>)}
          </section>
        </>}
      </div>
      {sel && !edit && <div className="selbar"><Button icon={LinkSimpleIcon} onPointerDown={(e) => e.preventDefault()} onClick={() => { setLinkTo({ range: sel }); getSelection()?.removeAllRanges(); }}>{t('linkPassage')}</Button></div>}
      {sheet === 'cat' && <CategorySheet value={n.category_id} onClose={() => setSheet(null)} onPick={(c) => void app.a.updateNote(id, { category_id: c })} />}
      {sheet === 'tags' && <TagSheet value={tags.map((x) => x.name)} onClose={() => setSheet(null)} onSave={(x) => app.a.setTags(id, x)} />}
      {sheet === 'link' && <LinkSheet from={id} onClose={() => setSheet(null)} />}
      {linkTo && <LinkSheet from={id} range={linkTo.range} onClose={() => setLinkTo(null)} />}
      {fix && <TextSheet title={t(`derived.${fix.kind}`)} value={fix.value} multiline={!fix.kind.includes('title')} onClose={() => setFix(null)} onSave={(v) => void app.a.store.mutate([{ entity: 'derived', id: fix.id, patch: { value: v } }])} />}
    </main>
  );
}
const reasonSource = (s: string): string => (s.startsWith('share:') ? t('fromApp', { app: s.slice(6) }) : s.startsWith('suggestion:') ? t('fromSuggestion') : s === 'share' ? t('fromShare') : s === 'diary' ? t('fromDiary') : s);
export function SuggestionLine({ s }: { s: import('@nodario/core').Suggestion }) {
  const l = useLive(() => suggestionLabel(s), [s.id, cats.use()]);
  return <><Bullet cat={l?.cat} size={26} /><span className={cx(!l && 'busy')}>{l?.text}<small>{reasonText(s.reason)}{s.actor_kind !== 'system' ? `, ${actorName(s.actor_kind, s.actor_id, s.model)}` : ''}</small></span></>;
}
