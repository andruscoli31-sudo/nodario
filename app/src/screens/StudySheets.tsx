import { CheckIcon, GraduationCapIcon, MagnifyingGlassIcon, PlusIcon, TrashIcon } from '@phosphor-icons/react';
import { plain, type Asked, type Card, type CourseCard } from '@nodario/core';
import { useEffect, useState } from 'react';
import { app, cats, catOf, close, open, say, useLive } from '../app';
import { t } from '../i18n';
import { COLOR_NAMES, ICON_NAMES, iconOf } from '../palette';
import { spot } from '../study';
import { Bullet, Button, CatChip, cx, lineStyle, Segmented, Sheet, Switch } from '../ui';

/** Crea o modifica un corso. Può partire da una categoria: le sue note entrano negli argomenti, senza spostarsi da lì. */
export function CourseSheet({ course, onClose, onDone }: { course?: CourseCard | Pick<CourseCard, 'id' | 'name' | 'goal' | 'color' | 'icon' | 'archived'>; onClose: () => void; onDone?: (id: string) => void }) {
  const list = cats.use(), used = useLive(() => app.a.study.courses(), []);
  const [name, setName] = useState(course?.name ?? ''), [goal, setGoal] = useState(course?.goal ?? ''), [topics, setTopics] = useState('');
  const [color, setColor] = useState<string | null>(course?.color ?? null), [icon, setIcon] = useState(course?.icon ?? 'school');
  const [from, setFrom] = useState<string | null>(null), [each, setEach] = useState<'each' | 'one' | 'none'>('each'), [look, setLook] = useState(!!course), [busy, setBusy] = useState(false);
  const hue = color ?? COLOR_NAMES.filter((c) => c !== 'red').find((c) => !used?.some((x) => x.color === c)) ?? 'blue';
  const cat = catOf(from);
  const save = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    const s = app.a.study;
    if (course) { await s.updateCourse(course.id, { name: name.trim(), goal: goal.trim() || null, color: hue, icon }); onClose(); return; }
    const notes = cat && each !== 'none' ? (await app.a.list({ category: cat.id }, 100_000)).reverse() : [], typed = topics.split('\n').map((x) => x.trim()).filter(Boolean);
    const single = each === 'one' && notes.length ? [cat!.name] : [], own = each === 'each' ? notes : [];
    const id = await s.createCourse({ name, goal, color: hue, icon, category_id: cat?.id ?? null, topics: [...single, ...own.map((n) => n.title.slice(0, 80) || t(`kind.${n.kind}`)), ...typed] });
    const made = await s.topics(id);
    if (single.length) await s.putNotes(made[0]!.id, notes.map((n) => n.id));
    for (const [i, n] of own.entries()) await s.putNotes(made[i]!.id, [n.id]);
    onClose(); onDone?.(id);
  };
  return (
    <Sheet title={course ? t('course.edit') : t('course.new')} onClose={onClose}>
      <label className="field"><span>{t('course.name')}</span><input className="input" value={name} maxLength={80} placeholder={t('course.namePh')} autoCapitalize="sentences" onChange={(e) => setName(e.target.value)} /></label>
      <label className="field"><span>{t('course.goal')}</span><input className="input" value={goal} maxLength={200} placeholder={t('course.goalPh')} autoCapitalize="sentences" onChange={(e) => setGoal(e.target.value)} /></label>
      {!course && list.length > 0 && <>
        <h3 className="sec-h">{t('course.from')}</h3>
        <div className="chips wrap">{list.map((c) => <CatChip key={c.id} cat={c} count on={from === c.id} onClick={() => { const on = from !== c.id; setFrom(on ? c.id : null); if (on) { if (!name.trim() || list.some((x) => x.name === name)) setName(c.name); setColor(c.color); setIcon(c.icon); } }} />)}</div>
        {cat && cat.count > 0 && <><p className="p">{t('course.fromText', { n: cat.count })}</p><Segmented label={t('course.from')} value={each} onChange={setEach} options={[['each', t('course.each')], ['one', t('course.one')], ['none', t('course.none')]]} /></>}
      </>}
      {!course && <label className="field"><span>{t('course.topics')}</span><textarea className="input" value={topics} placeholder={t('course.topicsPh')} autoCapitalize="sentences" onChange={(e) => setTopics(e.target.value)} /><small>{t('course.topicsHint')}</small></label>}
      {look ? <><h3 className="sec-h">{t('color')}</h3><div className="colors">{COLOR_NAMES.map((c) => <button key={c} type="button" style={lineStyle(c)} aria-label={t(`color.${c}`)} aria-pressed={c === hue} onClick={() => setColor(c)} />)}</div>
        <h3 className="sec-h">{t('icon')}</h3><div className="colors icons">{ICON_NAMES.map((i) => { const I = iconOf(i); return <button key={i} type="button" aria-label={i} aria-pressed={i === icon} onClick={() => setIcon(i)}><I size={24} weight="fill" /></button>; })}</div></>
        : <button type="button" className="item" onClick={() => setLook(true)}><Bullet cat={{ color: hue, icon }} size={36} /><span>{t('course.look')}</span></button>}
      <p style={{ marginTop: 20 }}><Button kind="primary" className="wide" disabled={!name.trim() || busy} onClick={() => void save()}>{course ? t('save') : t('course.create')}</Button></p>
      {course && <>
        <Button kind="ghost" className="wide" onClick={() => { const v = course.archived ? 0 : 1; void app.a.study.updateCourse(course.id, { archived: v }); if (v) { close(); say(t('course.archived'), t('undo'), () => { void app.a.study.updateCourse(course.id, { archived: 0 }); }); } onClose(); }}>{t(course.archived ? 'course.unarchive' : 'course.archive')}</Button>
        <Button kind="ghost" className="wide danger" icon={TrashIcon} onClick={() => { void app.a.study.removeCourse(course.id); onClose(); close(); say(t('course.removed'), t('undo'), () => { void app.a.study.restoreCourse(course.id); }); }}>{t('course.remove')}</Button>
        <p className="p">{t('course.removeText')}</p></>}
    </Sheet>
  );
}

/** Scelta dell'argomento. Con `chosen` se ne possono avere diversi insieme. */
export function PlaceSheet({ chosen, onPick, onClose }: { chosen: string[]; onPick: (topic: string, on: boolean) => void | Promise<void>; onClose: () => void }) {
  const places = useLive(() => app.a.study.places(), []), courses = useLive(() => app.a.study.courses(), []);
  const [make, setMake] = useState(false), [add, setAdd] = useState<string | null>(null), [name, setName] = useState('');
  if (make) return <CourseSheet onClose={() => setMake(false)} />;
  return (
    <Sheet title={t('place')} onClose={onClose} tall={(places?.length ?? 0) > 6}>
      <p className="p">{t('place.text')}</p>
      {courses?.map((c) => <section key={c.id}>
        <h3 className="sec-h"><span className="with-dot"><Bullet cat={c} size={26} />{c.name}</span></h3>
        {places?.filter((p) => p.course_id === c.id).map((p) => { const on = chosen.includes(p.id); return <button key={p.id} type="button" className="item" aria-pressed={on} onClick={() => void onPick(p.id, !on)}><span>{p.name}</span>{on && <CheckIcon size={22} weight="bold" aria-hidden />}</button>; })}
        {add === c.id ? <form className="add-row" onSubmit={(e) => { e.preventDefault(); if (name.trim()) void app.a.study.addTopics(c.id, [name]).then(([id]) => onPick(id!, true)); setAdd(null); setName(''); }}><input className="input" autoFocus value={name} aria-label={t('topic.name')} placeholder={t('topic.name')} autoCapitalize="sentences" onChange={(e) => setName(e.target.value)} /><Button type="submit" disabled={!name.trim()}>{t('add')}</Button></form>
          : <Button kind="ghost" icon={PlusIcon} onClick={() => { setAdd(c.id); setName(''); }}>{t('topic.new')}</Button>}
      </section>)}
      {courses?.length === 0 && <p className="p">{t('place.none')}</p>}
      <p style={{ marginTop: 16 }}><Button className="wide" icon={GraduationCapIcon} onClick={() => setMake(true)}>{t('course.new')}</Button></p>
    </Sheet>
  );
}

/** Domande lasciate a metà: chiudere il foglio per sbaglio non le perde. */
const halves = new Map<string, { prompt: string; answer: string; range?: [number, number] }>();
/** Scrive una domanda nuova su una nota, o ne corregge una. */
export function QuestionSheet({ note, range, quote, q, topic, onClose }: { note?: string; range?: [number, number]; quote?: string; q?: Asked; topic?: string; onClose: () => void }) {
  const key = q ? `q:${q.id}` : `n:${note}`, half = halves.get(key), mine = half && (!range || String(half.range) === String(range)) ? half : undefined, span = range ?? mine?.range;
  const [prompt, setPrompt] = useState(mine?.prompt ?? q?.prompt ?? ''), [answer, setAnswer] = useState(mine?.answer ?? q?.answer ?? quote ?? ''), [place, setPlace] = useState<string | null>(q?.topic_id ?? topic ?? null), [pick, setPick] = useState(false), [busy, setBusy] = useState(false);
  const places = useLive(() => app.a.study.places(), []);
  useEffect(() => { if (!place && note) void app.a.study.topicsOf(note).then((x) => { if (x[0]) setPlace((p) => p ?? x[0]!.id); }); }, [note]);
  const at = places?.find((p) => p.id === place);
  const save = async (again: boolean) => {
    if (busy || !prompt.trim() || !answer.trim() || !place) return;
    setBusy(true); halves.delete(key);
    if (q) { await app.a.study.updateQuestion(q.id, { prompt: prompt.trim(), answer: answer.trim(), topic_id: place }); if (q.stale) await app.a.study.confirm(q.id); onClose(); return; }
    await app.a.study.addQuestion({ note_id: note!, topic_id: place, prompt, answer, range: span });
    app.p.haptic('success'); say(t('q.saved'));
    if (again) { setPrompt(''); setAnswer(''); setBusy(false); } else onClose();
  };
  const shut = () => { if (q ? prompt !== q.prompt || answer !== q.answer : prompt.trim() || (answer.trim() && answer !== quote)) halves.set(key, { prompt, answer, range: span }); else halves.delete(key); onClose(); };
  const drop = () => { halves.delete(key); void app.a.study.removeQuestion(q!.id); onClose(); say(t('q.removed'), t('undo'), () => { void app.a.study.restoreQuestion(q!.id); }); };
  if (pick) return <PlaceSheet chosen={place ? [place] : []} onPick={(id) => { setPlace(id); setPick(false); }} onClose={() => setPick(false)} />;
  // Le domande scritte nella nota si correggono là: il testo della nota resta l'unico originale.
  if (q?.origin === 'inline') return (
    <Sheet title={t('q.edit')} onClose={onClose}>
      <p className="p">{t('q.inline')}</p>
      <div className="qa"><b>{plain(q.prompt)}</b><p>{plain(q.answer)}</p></div>
      <Switch label={t('q.rest')} hint={t('q.restHint')} on={!!q.suspended} onChange={(v) => { void app.a.study.updateQuestion(q.id, { suspended: v ? 1 : 0 }); onClose(); }} />
      <Button kind="primary" className="wide" onClick={() => { onClose(); open({ name: 'note', id: q.note_id, at: spot(q) }); }}>{t('q.toNote')}</Button>
    </Sheet>
  );
  return (
    <Sheet title={q ? t('q.edit') : t('q.new')} onClose={shut}>
      <label className="field"><span>{t('q.prompt')}</span><textarea className="input" autoFocus={!q} value={prompt} placeholder={t('q.promptPh')} autoCapitalize="sentences" onChange={(e) => setPrompt(e.target.value)} /></label>
      <label className="field"><span>{t('q.answer')}</span><textarea className="input" value={answer} placeholder={t('q.answerPh')} autoCapitalize="sentences" onChange={(e) => setAnswer(e.target.value)} />{span && <small>{t('q.fromPassage')}</small>}</label>
      <button type="button" className={cx('item', !at && 'ask')} onClick={() => setPick(true)}><Bullet cat={at} size={32} /><span>{at ? at.name : t('q.where')}{at && <small>{at.course}</small>}</span></button>
      <p style={{ marginTop: 20 }}><Button kind="primary" className="wide" disabled={busy || !prompt.trim() || !answer.trim() || !place} onClick={() => void save(false)}>{t('save')}</Button></p>
      {!q && <Button kind="ghost" className="wide" disabled={busy || !prompt.trim() || !answer.trim() || !place} onClick={() => void save(true)}>{t('q.another')}</Button>}
      {q && <><Switch label={t('q.rest')} hint={t('q.restHint')} on={!!q.suspended} onChange={(v) => { void app.a.study.updateQuestion(q.id, { suspended: v ? 1 : 0 }); onClose(); }} /><Button kind="ghost" className="wide danger" icon={TrashIcon} onClick={drop}>{t('q.remove')}</Button></>}
    </Sheet>
  );
}

/** Sceglie note già in archivio, anche tante insieme. */
export function NotesSheet({ not, category, onAdd, onClose }: { not: string[]; category?: string | null; onAdd: (ids: string[]) => void; onClose: () => void }) {
  const list = cats.use();
  const [q, setQ] = useState(''), [cat, setCat] = useState<string | null>(category ?? null), [on, setOn] = useState<string[]>([]), [found, setFound] = useState<Card[]>();
  useEffect(() => {
    let live = true;
    const id = setTimeout(async () => { const f = cat ? { category: cat } : {}, r = q.trim() ? (await app.a.search(q, f, 60)).map((h) => h.card) : await app.a.list(f, 200); if (live) setFound(r.filter((c) => !not.includes(c.id))); }, q ? 120 : 0);
    return () => { live = false; clearTimeout(id); };
  }, [q, cat]);
  return (
    <Sheet title={t('topic.addNotes')} onClose={onClose} tall>
      <div className="searchbox" style={{ margin: 0 }}><MagnifyingGlassIcon size={22} weight="bold" aria-hidden /><input type="search" value={q} placeholder={t('search.ph')} aria-label={t('search.ph')} onChange={(e) => setQ(e.target.value)} /></div>
      {list.length > 0 && <div className="chips" style={{ paddingTop: 10 }}>{list.map((c) => <CatChip key={c.id} cat={c} on={cat === c.id} onClick={() => setCat(cat === c.id ? null : c.id)} />)}</div>}
      {found?.map((c) => { const x = on.includes(c.id); return <button key={c.id} type="button" className="item" aria-pressed={x} onClick={() => setOn(x ? on.filter((y) => y !== c.id) : [...on, c.id])}><span className={cx('tick', x && 'on')} aria-hidden>{x && <CheckIcon size={18} weight="bold" />}</span><span>{c.title || t(`kind.${c.kind}`)}{c.excerpt && <small className="one">{c.excerpt}</small>}</span></button>; })}
      {found?.length === 0 && <p className="p">{t('search.none')}</p>}
      {on.length > 0 && <div className="sheet-foot"><Button kind="primary" className="wide" onClick={() => { onAdd(on); onClose(); }}>{t('topic.addN', { n: on.length })}</Button></div>}
    </Sheet>
  );
}
