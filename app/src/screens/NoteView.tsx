import { ArrowCounterClockwiseIcon, ArrowSquareOutIcon, CalendarPlusIcon, CheckIcon, EyeIcon, FolderSimpleIcon, GraduationCapIcon, HashIcon, LinkSimpleIcon, LockSimpleIcon, LockSimpleOpenIcon, PaperclipIcon, PencilSimpleIcon, PlusIcon, PushPinIcon, QuestionIcon, ShareNetworkIcon, SparkleIcon, TrashIcon, XIcon } from '@phosphor-icons/react';
import { openCode } from './Lab';
import { dismissRemark, noteLinks, plain, readExtra, remarksOf, resolveAnchor, wikiLinks, type Anchor, type Asked, type Attachment, type Block, type ChangeEvent, type Conflict, type Derived, type Range } from '@nodario/core';
import { useEffect, useRef, useState } from 'react';
import { FormatBar, useEditor } from '../editor';
import { fileFor, leadOf, Markdown, selected } from '../Markdown';
import { app, cats, catOf, close, focusNote, open, say, stack, tab, useBack, useLive } from '../app';
import { similarNotes } from '../meaning';
import { actorName, bytes, dateTime, jobError, reasonText, t } from '../i18n';
import { Bullet, Button, cx, IconButton, lineStyle, Sheet, Top } from '../ui';
import { AiTag } from './Bridge';
import { QuestionRow } from './Courses';
import { trashNotes } from './Home';
import { needsPlace, suggestionLabel } from './Review';
import { CategorySheet, LinkSheet, TagSheet, TextSheet } from './Sheets';
import { PlaceSheet, QuestionSheet } from './StudySheets';
import type { LastPlace } from './Today';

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
const read = (id: string) => app.a.history(id);
const eventText = (e: ChangeEvent): string => {
  if (e.op === 'create') return t(`event.create.${e.entity}`);
  if (e.source?.startsWith('undo:')) return t('event.undo');
  const f = Object.keys(e.patch).filter((k) => !['blocks', 'source_key', 'anchor', 'position', 'block', 'origin'].includes(k));
  if (f.includes('deleted_at')) return t(e.patch.deleted_at ? `event.delete.${e.entity}` : 'event.restore');
  return t('event.update', { what: f.map((k) => t(`field.${k}`)).join(', ') });
};

/** Modifica in corso, messa al sicuro mentre si scrive. `was` è ciò da cui si è partiti. */
export interface EditDraft { id: string; was: { title: string; body: string }; next: { title: string; body: string } }
function Edit({ id, title, body, files, names, onClose }: { id: string; title: string; body: string; files: Attachment[]; names: Map<string, string>; onClose: () => void }) {
  const was = useRef({ title, body }), next = useRef({ title, body }), timer = useRef<ReturnType<typeof setTimeout>>(undefined), [look, setLook] = useState<string | null>(null);
  const keep = () => { clearTimeout(timer.current); timer.current = setTimeout(() => void app.a.setSetting('draft_edit', { id, was: was.current, next: next.current } satisfies EditDraft), 400); };
  const put = (p: { title?: string; body?: string }) => { next.current = { ...next.current, ...p }; keep(); };
  const ed = useEditor({ initial: body, not: id, onText: (v) => put({ body: v }) });
  const save = async () => {
    clearTimeout(timer.current);
    const from = was.current, to = next.current;
    was.current = to; // il prossimo salvataggio riparte da qui
    if (from.title === to.title && from.body === to.body) return;
    try { await app.a.saveEdit(id, from, to); } catch (e) { was.current = from; say(t('saveError')); throw e; }
    if (next.current === to) await app.a.setSetting('draft_edit', null);
    void app.q.run();
  };
  const leave = () => { save().then(onClose, (e: Error) => console.warn('modifica', e.message)); };
  useBack(true, () => { if (look !== null) setLook(null); else leave(); });
  // Se l'app passa in secondo piano si salva, ma si resta dov'era: al ritorno si continua a scrivere.
  const saver = useRef(save); saver.current = save;
  useEffect(() => { const f = () => { if (document.hidden) void saver.current().catch(() => undefined); }; document.addEventListener('visibilitychange', f); return () => { document.removeEventListener('visibilitychange', f); clearTimeout(timer.current); }; }, []);
  useEffect(() => { ed.box.current?.focus(); }, []);
  return <main className="screen over editing">
    <Top onBack={leave} title={look !== null ? t('preview') : ''}><IconButton icon={EyeIcon} label={t('preview')} on={look !== null} onMouseDown={(e) => e.preventDefault()} onClick={() => setLook(look === null ? next.current.body : null)} /><Button kind="ghost" icon={CheckIcon} onClick={leave}>{t('done')}</Button></Top>
    {look !== null && <div className="scroll"><div className="body md"><Markdown src={look} files={files} names={names} /></div></div>}
    <div className="edit-box" hidden={look !== null}><input className="edit-title" defaultValue={title} placeholder={t('title')} aria-label={t('title')} autoCapitalize="sentences" onChange={(e) => put({ title: e.target.value })} /><textarea className="editor" {...ed.bind} aria-label={t('text')} /></div>
    {look === null && <FormatBar ed={ed} />}
  </main>;
}

/** Di una domanda si mostra ciò che la persona aveva scritto, non come è conservato. */
const lostText = (c: Conflict): string | null => { if (c.field !== 'extra') return c.lost; const e = readExtra(c.lost); return [e.text ?? e.steps?.join('\n') ?? e.wrong?.join('\n') ?? e.accept?.join('\n'), e.note].filter(Boolean).join('\n\n') || '…'; };
export function NoteView({ id, at }: { id: string; at?: Range }) {
  cats.use();
  const data = useLive(async () => {
    const n = await app.a.note(id);
    if (!n) return null;
    const [card, files, der, tags, links, near, sugg, jobs, conflicts, cited, topics, asked] = await Promise.all([app.a.card(id), app.a.attachments(id), app.a.derived(id), app.a.noteTags(id), app.a.linksOf(id), similarNotes(id), app.a.suggestions(id), app.a.jobs(id), app.a.conflicts(id), app.a.citedBy(id), app.a.study.topicsOf(id), app.a.study.questionsOf(id)]);
    const linked = new Set([...links.map((l) => l.other.id), ...cited.map((c) => c.card.id)]);
    return { n, card: card!, files, der, tags, links, near: await app.a.cards(near.filter((x) => !linked.has(x))), sugg, jobs, conflicts, cited, topics, asked, remarks: await remarksOf(app.a, id), names: await app.a.resolveNames(noteLinks(n.body).map((l) => l.target)), diary: await app.p.diary.links(id).catch(() => []), priv: await app.a.isPrivate(id) };
  }, [id]);
  const [edit, setEdit] = useState(false);
  const [placing, setPlacing] = useState<string | null>(null);
  const [sheet, setSheet] = useState<'cat' | 'tags' | 'link' | 'place' | null>(null);
  const [fix, setFix] = useState<Derived | null>(null);
  const [linkTo, setLinkTo] = useState<{ range: Range } | null>(null);
  const [ask, setAsk] = useState<{ range?: Range; quote?: string } | null>(null);
  const [q, setQ] = useState<Asked | null>(null);
  const [look, setLook] = useState<string | null>(null);
  const [absent, setAbsent] = useState<string | null>(null);
  const [sel, setSel] = useState<Range | null>(null);
  const [log, setLog] = useState<ChangeEvent[] | null>(null);
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => { void app.a.setSetting('last_place', { note: id, at: Date.now() } satisfies LastPlace); }, [id]);
  useEffect(() => {
    const f = () => setSel(body.current ? selected(body.current) : null);
    document.addEventListener('selectionchange', f);
    return () => document.removeEventListener('selectionchange', f);
  }, []);
  const there = !!data;
  // Arrivando da una domanda, la nota si apre sul suo passaggio.
  useEffect(() => { if (at && there) requestAnimationFrame(() => body.current?.querySelector('.anchor')?.scrollIntoView({ block: 'center' })); }, [there]);

  if (data === undefined) return <main className="screen over"><Top onBack={close} /><div className="scroll"><div className="loading" /></div></main>;
  if (data === null) return <main className="screen over"><Top onBack={close} /><div className="scroll"><p className="p">{t('noteGone')}</p></div></main>;
  const { n, card, files, der, tags, links, near, sugg, jobs, conflicts, priv, diary, cited, topics, asked, remarks, names } = data;
  if (edit) return <Edit id={id} title={card.title} body={n.body} files={files} names={names} onClose={() => setEdit(false)} />;
  const cat = catOf(n.category_id);
  const blocks = JSON.parse(n.blocks) as Block[];
  const spotAt = remarks.find((r) => r.id === look)?.at, marks: Range[] = spotAt ? [spotAt] : at ? [at] : links.flatMap((l): Range[] => { const a = l.outgoing ? l.link.from_anchor : l.link.to_anchor; if (!a) return []; const r = resolveAnchor(n.body, blocks, JSON.parse(a) as Anchor); return r.state === 'lost' ? [] : [[r.start, r.end]]; });
  const texts = der.filter((d) => d.kind !== 'page_image' && d.kind !== 'page_html');
  const pageImage = der.find((d) => d.kind === 'page_image');
  const active = jobs.filter((j) => j.kind !== 'suggest' && j.kind !== 'embed' && !(j.kind === 'ai_enrich' && j.status === 'waiting'));
  // Quando il titolo è la prima riga, si mostra una volta sola: è l'originale stesso a fare da titolo.
  const lead = !n.title && !der.some((d) => d.kind === 'title' || d.kind === 'page_title') ? leadOf(n.body) : 0;
  // Un'immagine già mostrata nel testo non si ripete in fondo.
  const inside = new Set([...wikiLinks(n.body).filter((l) => l.embed).map((l) => l.target), ...[...n.body.matchAll(/!\[[^\]\n]*\]\(<?([^)>\n]+?)>?(?:\s+"[^"]*")?\)/g)].map((m) => m[1]!)].map((p) => fileFor(files, p)?.id)), outside = files.filter((x) => !inside.has(x.id));
  const goTo = (to: string | null, title: string) => { if (to) open({ name: 'note', id: to }); else setAbsent(title); };
  const check = (p: number) => { const on = n.body[p] !== ' '; app.p.haptic('light'); void app.a.setCheck(id, p, !on); };
  const redundant = n.body.trim() === n.source_url;
  return (
    <main className="screen over" style={lineStyle(cat?.color)}>
      <Top onBack={close} line={cat?.color ?? null} title={cat?.name}>
        {n.deleted_at ? <Button kind="ghost" onClick={() => { void app.a.restore([id]); say(t('restored')); }}>{t('restore')}</Button> : <>
          <IconButton icon={PushPinIcon} label={t('pin')} on={!!n.pinned} onClick={() => void app.a.updateNote(id, { pinned: !n.pinned })} />
          <IconButton icon={PencilSimpleIcon} label={t('edit')} onClick={() => setEdit(true)} />
          <IconButton icon={TrashIcon} label={t('delete')} onClick={() => { void trashNotes([id]); close(); }} /></>}
      </Top>
      <div className="scroll">
          {!lead && <h1 className="note-title">{card.title || t(`kind.${n.kind}`)}</h1>}
          <p className="meta" style={lead ? { marginTop: 16 } : undefined}><span>{dateTime(n.created_at)}</span>{n.actor_kind !== 'user' && <span>{actorName(n.actor_kind, n.actor_id, n.model)}</span>}{n.source_app && n.source_app !== 'ai' && <span>{t('fromApp', { app: n.source_app.split('.').filter((x) => !['com', 'android', 'org', 'app', 'apps', 'google'].includes(x)).at(0) ?? n.source_app })}</span>}{priv && <span>{t('private')}</span>}</p>
          <div className="chips wrap" style={{ marginTop: 10 }}>
            <button type="button" className="chip" style={lineStyle(cat?.color)} onClick={() => setSheet('cat')}><Bullet cat={cat} size={24} />{cat?.name ?? t('category')}<FolderSimpleIcon weight="bold" /></button>
            {tags.map((x) => <button key={x.id} type="button" className="chip text" onClick={() => setSheet('tags')}>#{x.name}</button>)}
            <button type="button" className="chip text" aria-label={t('tags')} onClick={() => setSheet('tags')}><HashIcon weight="bold" />{tags.length ? '' : t('tags')}</button>
            <button type="button" className="chip text" aria-pressed={!!n.private} onClick={() => { void app.a.updateNote(id, { private: !n.private }); say(n.private ? t('privateOff') : t('privateOn')); }}>{n.private ? <LockSimpleIcon weight="fill" /> : <LockSimpleOpenIcon weight="bold" />}{t('private')}</button>
            {topics.length ? topics.map((x) => <button key={x.id} type="button" className="chip" style={lineStyle(x.color)} onClick={() => open({ name: 'topic', id: x.id })}><Bullet cat={{ color: x.color, icon: 'school' }} size={24} />{x.name}</button>) : null}
            <button type="button" className="chip text" aria-label={t('place')} onClick={() => setSheet('place')}><GraduationCapIcon weight="bold" />{topics.length ? '' : t('place.short')}</button>
          </div>
          {!!n.verify && <AiTag onOk={() => void app.a.store.mutate([{ entity: 'notes', id, patch: { verify: null } }])} />}
          {conflicts.map((c) => <div key={c.id} className="derived"><header><span><b>{t('conflict')}</b></span></header><p className="p">{t('conflictText')}</p><p className="cut">{lostText(c)}</p><div className="row-btns">{c.field !== 'extra' && <Button onClick={() => void app.a.resolveConflict(c.id, 'both')}>{t('keepBoth')}</Button>}<Button kind="ghost" onClick={() => void app.a.resolveConflict(c.id, 'lost')}>{t('useThis')}</Button><Button kind="ghost" onClick={() => void app.a.resolveConflict(c.id, 'kept')}>{t('discard')}</Button></div></div>)}
          {pageImage && <div className="media"><img src={app.p.fileUrl(pageImage.value)} alt="" onError={(e) => { e.currentTarget.hidden = true; }} /></div>}
          {!redundant && n.body && <div className="body md" ref={body}><Markdown src={n.body} marks={marks} lead={lead} names={names} files={files} onNote={goTo} onCheck={n.deleted_at ? undefined : check} onTry={(lang, code) => openCode({ lang, body: code, note: id, topic: topics[0]?.id })} /></div>}
          {n.source_url && <a className="file" href={n.source_url} target="_blank" rel="noreferrer" style={{ textDecoration: 'none', color: 'inherit', marginTop: 12 }}><ArrowSquareOutIcon size={22} weight="bold" /><span>{t('openPage')}<small>{n.source_url}</small></span></a>}
          {outside.length > 0 && <div className="media">{outside.map((x) => <Media key={x.id} x={x} />)}</div>}
          {active.map((j) => <div key={j.id} className="notice" style={{ margin: '8px 0' }}><span>{t(`job.${j.kind}`)}: {j.status === 'failed' ? jobError(j.error) : j.status === 'waiting' ? `${t('job.waiting')} ${jobError(j.error)}` : t(`job.${j.status}`)}</span>{(j.status === 'failed' || j.status === 'waiting') && <button type="button" onClick={() => { void app.a.enqueue(id, j.kind, j.target).then(() => app.q.run()); }}>{t('retry')}</button>}</div>)}

          {sugg.length > 0 && <section className="sec"><h2>{t('suggestions')}</h2>{sugg.map((s) => <div key={s.id} className="proposal"><SuggestionLine s={s} /><IconButton icon={XIcon} label={t('reject')} onClick={() => void app.a.reject(s.id)} /><IconButton icon={CheckIcon} label={t('accept')} onClick={() => { app.p.haptic('light'); void needsPlace(s).then((no) => (no ? setPlacing(s.id) : app.a.accept(s.id))); }} /></div>)}</section>}
          {texts.length > 0 && <section className="sec"><h2>{t('derived')}</h2>{texts.map((d) => <DerivedBox key={d.id} d={d} onEdit={() => setFix(d)} />)}</section>}

          {remarks.length > 0 && <section className="sec"><h2>{t('remarks')}</h2><p className="p">{t('remarks.text')}</p>{remarks.map((r) => <div key={r.id} className="remark"><p>{plain(r.text)}</p>{r.quote && <button type="button" disabled={!r.at} onClick={() => { setLook(r.id); requestAnimationFrame(() => requestAnimationFrame(() => body.current?.querySelector('.anchor')?.scrollIntoView({ block: 'center', behavior: 'smooth' }))); }}><q>{plain(r.quote).slice(0, 200)}</q>{!r.at && <small>{t('remark.gone')}</small>}</button>}<Button kind="ghost" icon={CheckIcon} onClick={() => { void dismissRemark(app.a, r.id); say(t('remark.done'), t('undo'), () => void dismissRemark(app.a, r.id, false)); }}>{t('remark.ok')}</Button></div>)}</section>}
          {(topics.length > 0 || asked.length > 0) && <section className="sec"><h2>{t('questions')}<Button kind="ghost" icon={PlusIcon} onClick={() => setAsk({})}>{t('q.new')}</Button></h2>
            {!asked.length && <p className="p">{t('q.none')}</p>}
            {asked.map((x) => <QuestionRow key={x.id} q={x} onClick={() => setQ(x)} />)}
            {topics[0] && !priv && !n.deleted_at && <Button kind="ghost" icon={SparkleIcon} onClick={() => open({ name: 'fill', kind: 'check', course: topics[0]!.course_id, topic: topics[0]!.id, notes: [id] })}>{t('checkNotes.one')}</Button>}
          </section>}
          <section className="sec"><h2>{t('connected')}<Button kind="ghost" icon={LinkSimpleIcon} onClick={() => setSheet('link')}>{t('link')}</Button></h2>
            {links.map((l) => <div key={l.link.id} className="conn-box"><button type="button" className="conn" style={lineStyle(catOf(l.other.category_id)?.color)} onClick={() => open({ name: 'note', id: l.other.id })}><small>{t(l.outgoing ? `link.${l.link.type}` : `linkIn.${l.link.type}`)}</small><b>{l.other.title || t(`kind.${l.other.kind}`)}</b>{l.here && <q>{l.here.state === 'lost' ? t('anchorLost') : t('anchorHere')} «{l.here.quote.slice(0, 120)}»</q>}{l.there && <q>{l.there.state === 'lost' ? t('anchorLost') : t('anchorThere')} «{l.there.quote.slice(0, 120)}»</q>}</button><IconButton icon={XIcon} label={t('unlink')} onClick={() => { void app.a.unlink(l.link.id); say(t('unlinked'), t('undo'), () => { void app.a.store.mutate([{ entity: 'links', id: l.link.id, patch: { deleted_at: null } }]); }); }} /></div>)}
            {cited.length > 0 && <p className="p">{t('cited')}</p>}
            {cited.map((c) => <button key={c.card.id} type="button" className="conn cited" style={lineStyle(catOf(c.card.category_id)?.color)} onClick={() => open({ name: 'note', id: c.card.id })}><b>{c.card.title || t(`kind.${c.card.kind}`)}</b>{c.line && <q>{c.line}</q>}</button>)}
            {near.length > 0 && <p className="p">{t('similar')}</p>}
            {near.map((c) => <button key={c.id} type="button" className="conn near" style={lineStyle(catOf(c.category_id)?.color)} onClick={() => open({ name: 'note', id: c.id })}><b>{c.title || t(`kind.${c.kind}`)}</b></button>)}
            {links.length + near.length + cited.length === 0 && <p className="p">{t('connected.none')}</p>}
            <Button kind="ghost" icon={ShareNetworkIcon} onClick={() => { focusNote.set(id); stack.set([]); tab.set('network'); }}>{t('seeNetwork')}</Button>
          </section>
          {(!priv || diary.length > 0) && <section className="sec"><h2>{t('diary')}{!priv && <Button kind="ghost" icon={CalendarPlusIcon} onClick={() => app.p.diary.open('new-event', { id, title: card.title })}>{t('diary.new')}</Button>}</h2>
            {diary.map((d) => <button key={d.to} type="button" className="conn near" onClick={() => app.p.diary.open(d.to)}><b>{d.label}</b></button>)}
            {!diary.length && <p className="p">{t('diary.none')}</p>}
          </section>}
          <section className="sec"><h2>{t('history')}{!log && <Button kind="ghost" onClick={() => void read(id).then(setLog)}>{t('show')}</Button>}</h2>
            {log?.map((e, i) => <div key={e.id} className="log"><span>{eventText(e)}<small>{actorName(e.actor_kind, e.actor_id, e.model)}, {dateTime(e.at)}{e.source && !e.source.startsWith('undo:') ? `, ${reasonSource(e.source)}` : ''}</small></span>{i < log.length - 1 && <IconButton icon={ArrowCounterClockwiseIcon} label={t('undo')} onClick={() => { void app.a.undo(e.id).then(() => read(id)).then(setLog); say(t('undone')); }} />}</div>)}
          </section>
      </div>
      {sel && <div className="selbar"><Button icon={QuestionIcon} onMouseDown={(e) => e.preventDefault()} onClick={() => { const s = getSelection()!.toString(), raw = n.body.slice(...sel); setAsk({ range: sel, quote: (raw.includes('\n') ? raw : s).trim() }); getSelection()?.removeAllRanges(); }}>{t('q.fromHere')}</Button><Button icon={LinkSimpleIcon} onMouseDown={(e) => e.preventDefault()} onClick={() => { setLinkTo({ range: sel }); getSelection()?.removeAllRanges(); }}>{t('link')}</Button></div>}
      {sheet === 'cat' && <CategorySheet value={n.category_id} onClose={() => setSheet(null)} onPick={(c) => void app.a.updateNote(id, { category_id: c })} />}
      {sheet === 'tags' && <TagSheet value={tags.map((x) => x.name)} onClose={() => setSheet(null)} onSave={(x) => app.a.setTags(id, x)} />}
      {sheet === 'link' && <LinkSheet from={id} onClose={() => setSheet(null)} />}
      {placing && <PlaceSheet chosen={[]} onClose={() => setPlacing(null)} onPick={async (topic) => { setPlacing(null); await app.a.accept(placing, { topic }); }} />}
      {sheet === 'place' && <PlaceSheet chosen={topics.map((x) => x.id)} onClose={() => setSheet(null)} onPick={async (x, on) => { await (on ? app.a.study.putNotes(x, [id]) : app.a.study.takeNote(x, id)); app.p.haptic('light'); }} />}
      {ask && <QuestionSheet note={id} range={ask.range} quote={ask.quote} onClose={() => setAsk(null)} />}
      {q && <QuestionSheet q={q} onClose={() => setQ(null)} />}
      {absent && <Sheet title={absent} onClose={() => setAbsent(null)}><p className="p">{t('wiki.none')}</p><Button kind="primary" className="wide" onClick={() => { const title = absent; setAbsent(null); void app.a.createNote({ title, body: '', category_id: n.category_id, private: !!n.private }).then((x) => open({ name: 'note', id: x })); }}>{t('wiki.make')}</Button></Sheet>}
      {linkTo && <LinkSheet from={id} range={linkTo.range} onClose={() => setLinkTo(null)} />}
      {fix && <TextSheet title={t(`derived.${fix.kind}`)} value={fix.value} multiline={!fix.kind.includes('title')} onClose={() => setFix(null)} onSave={(v) => void app.a.store.mutate([{ entity: 'derived', id: fix.id, patch: { value: v } }])} />}
    </main>
  );
}
const reasonSource = (s: string): string => (s.startsWith('share:') ? t('fromApp', { app: s.slice(6) }) : s.startsWith('suggestion:') ? t('fromSuggestion') : s === 'share' ? t('fromShare') : s === 'diary' ? t('fromDiary') : s.startsWith('ai:') ? t('fromAi') : s);
export function SuggestionLine({ s }: { s: import('@nodario/core').Suggestion }) {
  const l = useLive(() => suggestionLabel(s), [s.id, cats.use()]);
  return <><Bullet cat={l?.cat} size={26} /><span className={cx(!l && 'busy')}>{l?.text}<small>{reasonText(s.reason)}{s.actor_kind !== 'system' ? `, ${actorName(s.actor_kind, s.actor_id, s.model)}` : ''}</small></span></>;
}
