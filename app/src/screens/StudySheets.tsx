import { CheckIcon, EyeSlashIcon, GraduationCapIcon, MagnifyingGlassIcon, PlayIcon, PlusIcon, TrashIcon } from '@phosphor-icons/react';
import { compose, fence, gapped, gapsOf, kindOf, KINDS, LANGS, parseTests, plain, readExtra, showTests, unfence, type Asked, type Draft, type Kind, type Lang, type Test, type Card, type CourseCard } from '@nodario/core';
import { useEffect, useRef, useState } from 'react';
import { app, cats, catOf, close, open, say, useLive } from '../app';
import { t } from '../i18n';
import { CodeBox } from '../lab/CodeBox';
import { judge, type Verdict } from '../lab/judge';
import { Tests } from '../lab/Result';
import { COLOR_NAMES, ICON_NAMES, iconOf } from '../palette';
import { spot } from '../study';
import { AiTag } from './Bridge';
import { Bullet, Button, CatChip, cx, lineStyle, Segmented, Sheet, Switch } from '../ui';

/** Il giorno dell'esame si salva come la sua ultima ora: fino a sera l'esame è ancora davanti. */
const examAt = (d: string) => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(d); return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59).getTime() : null; };
const dayInput = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
/** Crea o modifica un corso. Può partire da una categoria: le sue note entrano negli argomenti, senza spostarsi da lì. */
export function CourseSheet({ course, onClose, onDone }: { course?: CourseCard | Pick<CourseCard, 'id' | 'name' | 'goal' | 'color' | 'icon' | 'archived' | 'exam_at'>; onClose: () => void; onDone?: (id: string) => void }) {
  const list = cats.use(), used = useLive(() => app.a.study.courses(), []);
  const [name, setName] = useState(course?.name ?? ''), [goal, setGoal] = useState(course?.goal ?? ''), [topics, setTopics] = useState('');
  const [exam, setExam] = useState(course?.exam_at ? dayInput(course.exam_at) : '');
  const [color, setColor] = useState<string | null>(course?.color ?? null), [icon, setIcon] = useState(course?.icon ?? 'school');
  const [from, setFrom] = useState<string | null>(null), [each, setEach] = useState<'each' | 'one' | 'none'>('each'), [look, setLook] = useState(!!course), [busy, setBusy] = useState(false);
  const hue = color ?? COLOR_NAMES.filter((c) => c !== 'red').find((c) => !used?.some((x) => x.color === c)) ?? 'blue';
  const cat = catOf(from);
  const save = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    const s = app.a.study;
    if (course) { await s.updateCourse(course.id, { name: name.trim(), goal: goal.trim() || null, color: hue, icon, exam_at: examAt(exam) }); onClose(); return; }
    const notes = cat && each !== 'none' ? (await app.a.list({ category: cat.id }, 100_000)).reverse() : [], typed = topics.split('\n').map((x) => x.trim()).filter(Boolean);
    const single = each === 'one' && notes.length ? [cat!.name] : [], own = each === 'each' ? notes : [];
    const id = await s.createCourse({ name, goal, color: hue, icon, category_id: cat?.id ?? null, exam_at: examAt(exam), topics: [...single, ...own.map((n) => n.title.slice(0, 80) || t(`kind.${n.kind}`)), ...typed] });
    const made = await s.topics(id);
    if (single.length) await s.putNotes(made[0]!.id, notes.map((n) => n.id));
    for (const [i, n] of own.entries()) await s.putNotes(made[i]!.id, [n.id]);
    onClose(); onDone?.(id);
  };
  return (
    <Sheet title={course ? t('course.edit') : t('course.new')} onClose={onClose}>
      <label className="field"><span>{t('course.name')}</span><input className="input" value={name} maxLength={80} placeholder={t('course.namePh')} autoCapitalize="sentences" onChange={(e) => setName(e.target.value)} /></label>
      <label className="field"><span>{t('course.goal')}</span><input className="input" value={goal} maxLength={200} placeholder={t('course.goalPh')} autoCapitalize="sentences" onChange={(e) => setGoal(e.target.value)} /></label>
      <label className="field"><span>{t('exam.date')}</span><input className="input" type="date" value={exam} onChange={(e) => setExam(e.target.value)} /><small>{t('exam.dateHint')}</small></label>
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

type Texts = { prompt: string; answer: string; text: string; list: string; note: string; lang: Lang; start: string; setup: string; tests: string; /** Le prove di partenza: se il testo non cambia valgono loro. */ kept?: Test[] };
/** Domande lasciate a metà: chiudere il foglio per sbaglio non le perde. */
const halves = new Map<string, { kind: Kind; x: Texts; range?: [number, number] }>();
const lines = (s: string) => s.split('\n').map((x) => x.replace(/^\s*(?:[-*]|\d+[.)])\s+/, '').trim()).filter(Boolean);
type Written = Pick<Asked, 'kind' | 'prompt' | 'answer' | 'extra'>;
const readTexts = (q?: Written, quote = ''): Texts => { const e = readExtra(q?.extra), k = q ? kindOf(q) : 'open'; return { prompt: k === 'cloze' ? '' : q?.prompt ?? '', answer: k === 'cloze' || k === 'order' ? '' : k === 'code' ? unfence(q!.answer) : q?.answer ?? quote, text: e.text ?? (k === 'open' ? q?.answer ?? quote : quote), list: (k === 'choice' ? e.wrong : k === 'order' ? e.steps : e.accept)?.join('\n') ?? '', note: e.note ?? '', lang: e.lang ?? 'python', start: e.start ?? '', setup: e.setup ?? '', tests: showTests(e.tests), kept: e.tests }; };
const draftOf = (kind: Kind, x: Texts): Draft => ({ kind, prompt: x.prompt, answer: x.answer, extra: { note: x.note, text: x.text, ...(kind === 'code' ? { lang: x.lang, start: x.start, setup: x.setup, tests: x.kept && x.tests === showTests(x.kept) ? x.kept : parseTests(x.tests) } : {}), ...(kind === 'choice' ? { wrong: lines(x.list) } : kind === 'order' ? { steps: lines(x.list) } : { accept: lines(x.list) }) } });
/** Scrive una domanda nuova su una nota, o ne corregge una. Con `draft` corregge una proposta, che non è ancora una domanda. Con `seed` parte da qualcosa di già scritto. */
export function QuestionSheet({ note, range, quote, q, topic, draft: given, seed, onDraft, onClose }: { seed?: Draft; draft?: Draft & { key: string }; onDraft?: (d: Draft) => Promise<void>; note?: string; range?: [number, number]; quote?: string; q?: Asked; topic?: string; onClose: () => void }) {
  const start: Written | undefined = given ? compose(given) as unknown as Written : q, key = given ? `d:${given.key}` : q ? `q:${q.id}` : seed ? `s:${note}:${seed.answer}` : `n:${note}`, half = halves.get(key), mine = half && (!range || String(half.range) === String(range)) ? half : undefined, span = range ?? mine?.range, first = useRef(readTexts(seed ? { ...seed, answer: seed.extra?.lang ? fence(seed.extra.lang, seed.answer) : seed.answer, extra: JSON.stringify(seed.extra ?? {}) } : start, quote));
  const [kind, setKind] = useState<Kind>(mine?.kind ?? seed?.kind ?? (start ? kindOf(start) : 'open')), [x, setX] = useState<Texts>(mine?.x ?? first.current), [place, setPlace] = useState<string | null>(q?.topic_id ?? topic ?? null), [pick, setPick] = useState(false), [busy, setBusy] = useState(false), [why, setWhy] = useState(!!x.note), field = useRef<HTMLTextAreaElement>(null), [round, setRound] = useState(0), [trying, setTrying] = useState(false), [tried, setTried] = useState<Verdict | null>(null);
  const places = useLive(() => app.a.study.places(), []);
  useEffect(() => { if (!place && note) void app.a.study.topicsOf(note).then((l) => { if (l[0]) setPlace((p) => p ?? l[0]!.id); }); }, [note]);
  const at = places?.find((p) => p.id === place), set = (p: Partial<Texts>) => setX((o) => ({ ...o, ...p })), draft = draftOf(kind, x), ready = !busy && (!!given || !!place) && !!compose(draft);
  const save = async (again: boolean) => {
    if (!ready) return;
    setBusy(true); halves.delete(key);
    try {
      if (given) { await onDraft!(draft); onClose(); return; }
      if (q) { await app.a.study.updateQuestion(q.id, { draft, topic_id: place! }); if (q.stale) await app.a.study.confirm(q.id); onClose(); return; }
      await app.a.study.addQuestion({ note_id: note!, topic_id: place!, ...draft, range: span });
    } catch (e) { console.warn('domanda', (e as Error).message); halves.set(key, { kind, x, range: span }); setBusy(false); say(t('saveError')); return; }
    app.p.haptic('success'); say(t('q.saved'));
    if (again) { setX(readTexts()); setRound(round + 1); setTried(null); setBusy(false); } else onClose();
  };
  /** La soluzione deve superare le proprie prove: meglio accorgersene adesso che al ripasso. */
  const attempt = async () => { const c = compose({ ...draft, prompt: draft.prompt || '…' }); if (!c || trying) return; setTrying(true); try { setTried(await judge(c, unfence(c.answer))); } finally { setTrying(false); } };
  const mono = (k: 'start' | 'setup' | 'tests', ph: string, hint?: string) => <label className="field"><span>{t(`q.code.${k}`)}</span><textarea className="input mono" value={x[k]} placeholder={ph} autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false} onChange={(e) => { set({ [k]: e.target.value }); setTried(null); }} />{hint && <small>{hint}</small>}</label>;
  const shut = () => { const o = first.current, changed = (Object.keys(o) as (Exclude<keyof Texts, 'kept'>)[]).some((k) => x[k] !== o[k]) || (!!start && kind !== kindOf(start)); if (changed) halves.set(key, { kind, x, range: span }); else halves.delete(key); onClose(); };
  const drop = () => { halves.delete(key); void app.a.study.removeQuestion(q!.id); onClose(); say(t('q.removed'), t('undo'), () => { void app.a.study.restoreQuestion(q!.id); }); };
  /** Mette le doppie graffe attorno alle parole scelte; se c'erano già, le toglie. */
  const hide = () => {
    const f = field.current;
    if (!f) return;
    let [a, b] = [f.selectionStart, f.selectionEnd];
    const v = f.value;
    if (a === b) { while (a > 0 && /[\p{L}\p{N}_'’]/u.test(v[a - 1]!)) a--; while (b < v.length && /[\p{L}\p{N}_'’]/u.test(v[b]!)) b++; }
    while (a < b && /\s/.test(v[a]!)) a++;
    while (b > a && /\s/.test(v[b - 1]!)) b--;
    if (a === b) { say(t('q.hideHow')); return; }
    const on = v.slice(a - 2, a) === '{{' && v.slice(b, b + 2) === '}}', w = v.slice(a, b).replace(/\{\{|\}\}/g, '');
    set({ text: on ? v.slice(0, a - 2) + w + v.slice(b + 2) : `${v.slice(0, a)}{{${w}}}${v.slice(b)}` });
  };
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
  const area = (k: Exclude<keyof Texts, 'kept'>, label: string, ph: string, hint?: string, focus?: boolean) => <label className="field"><span>{t(label)}</span><textarea className="input" autoFocus={focus} value={x[k]} placeholder={t(ph)} autoCapitalize="sentences" onChange={(e) => set({ [k]: e.target.value })} />{hint && <small>{hint}</small>}</label>;
  const from = span ? t('q.fromPassage') : undefined;
  return (
    <Sheet title={start ? t('q.edit') : t('q.new')} onClose={shut}>
      {!!q?.verify && <AiTag why={q.verify === 2} onOk={() => { void app.a.study.verified(q.id); onClose(); say(t('ai.checked')); }} />}
      <div className="chips wrap" role="radiogroup" aria-label={t('q.kind')}>{KINDS.map((k) => <button key={k} type="button" role="radio" aria-checked={k === kind} className={cx('chip text', k === kind && 'on')} onClick={() => { setKind(k); setTried(null); }}>{t(`kindq.${k}`)}</button>)}</div>
      <p className="p">{t(`kindq.${kind}.text`)}</p>
      {kind === 'cloze' ? <>
        <label className="field"><span>{t('q.cloze')}</span><textarea ref={field} className="input" value={x.text} placeholder={t('q.clozePh')} autoCapitalize="sentences" onChange={(e) => set({ text: e.target.value })} />{from && <small>{from}</small>}</label>
        <Button icon={EyeSlashIcon} onMouseDown={(e) => e.preventDefault()} onClick={hide}>{t('q.hide')}</Button>
        {gapsOf(x.text).length > 0 && <div className="qa"><b>{plain(gapped(x.text))}</b></div>}
      </> : <>
        {area('prompt', 'q.prompt', 'q.promptPh', undefined, !start)}
        {kind === 'code' && <>
          <Segmented label={t('code.lang')} value={x.lang} onChange={(l) => { set({ lang: l }); setTried(null); }} options={LANGS.map((l) => [l, t(`lang.${l}`)])} />
          <div className="field"><span>{t('q.code.answer')}</span><CodeBox key={`${round}${x.lang}`} small initial={x.answer} lang={x.lang} label={t('q.code.answer')} onText={(v) => { set({ answer: v }); setTried(null); }} />{from && <small>{from}</small>}</div>
          {x.lang !== 'sql' && mono('tests', x.lang === 'python' ? 'doppio(4) → 8\ndoppio(0) → 0' : 'doppio(4) → 8', t('q.code.testsHint'))}
          {mono('setup', x.lang === 'sql' ? "create table libri (titolo text);\ninsert into libri values ('Uno');" : '', t(x.lang === 'sql' ? 'q.code.setupSql' : 'q.code.setupHint'))}
          {mono('start', x.lang === 'python' ? 'def doppio(n):' : x.lang === 'sql' ? 'select' : 'function doppio(n) {\n}', t('q.code.startHint'))}
          <Button icon={PlayIcon} disabled={trying || !x.answer.trim()} onClick={() => void attempt()}>{t(trying ? 'code.judging' : 'q.code.try')}</Button>
          {tried && <div className="qa code-check" aria-live="polite"><b>{t(tried.broken ? 'q.code.none' : tried.score === 1 ? 'q.code.ok' : 'q.code.bad')}</b><Tests v={tried} code={x.answer} /></div>}
        </>}
        {kind !== 'order' && kind !== 'code' && area('answer', kind === 'choice' ? 'q.right' : 'q.answer', kind === 'open' ? 'q.answerPh' : 'q.shortPh', from)}
        {kind === 'choice' && area('list', 'q.wrong', 'q.wrongPh', t('q.perLine'))}
        {kind === 'order' && area('list', 'q.steps', 'q.stepsPh', t('q.stepsHint'))}
        {kind === 'short' && area('list', 'q.accept', 'q.acceptPh', t('q.acceptHint'))}
      </>}
      {why ? area('note', 'q.why', 'q.whyPh') : <Button kind="ghost" icon={PlusIcon} onClick={() => setWhy(true)}>{t('q.addWhy')}</Button>}
      {!given && <button type="button" className={cx('item', !at && 'ask')} onClick={() => setPick(true)}><Bullet cat={at} size={32} /><span>{at ? at.name : t('q.where')}{at && <small>{at.course}</small>}</span></button>}
      <p style={{ marginTop: 20 }}><Button kind="primary" className="wide" disabled={!ready} onClick={() => void save(false)}>{t('save')}</Button></p>
      {!start && <Button kind="ghost" className="wide" disabled={!ready} onClick={() => void save(true)}>{t('q.another')}</Button>}
      {q && <><Switch label={t('q.rest')} hint={t('q.restHint')} on={!!q.suspended} onChange={(v) => { void app.a.study.updateQuestion(q.id, { suspended: v ? 1 : 0 }); onClose(); }} /><Button kind="ghost" className="wide danger" icon={TrashIcon} onClick={drop}>{t('q.remove')}</Button></>}
    </Sheet>
  );
}

/** Sceglie note già in archivio, anche tante insieme. */
export function NotesSheet({ not, category, one, onAdd, onClose }: { /** Basta un tocco: se ne sceglie una sola. */ one?: boolean; not: string[]; category?: string | null; onAdd: (ids: string[]) => void; onClose: () => void }) {
  const list = cats.use();
  const [q, setQ] = useState(''), [cat, setCat] = useState<string | null>(category ?? null), [on, setOn] = useState<string[]>([]), [found, setFound] = useState<Card[]>();
  useEffect(() => {
    let live = true;
    const id = setTimeout(async () => { const f = cat ? { category: cat } : {}, r = q.trim() ? (await app.a.search(q, f, 60)).map((h) => h.card) : await app.a.list(f, 200); if (live) setFound(r.filter((c) => !not.includes(c.id))); }, q ? 120 : 0);
    return () => { live = false; clearTimeout(id); };
  }, [q, cat]);
  return (
    <Sheet title={t(one ? 'notes.pick' : 'topic.addNotes')} onClose={onClose} tall>
      <div className="searchbox" style={{ margin: 0 }}><MagnifyingGlassIcon size={22} weight="bold" aria-hidden /><input type="search" value={q} placeholder={t('search.ph')} aria-label={t('search.ph')} onChange={(e) => setQ(e.target.value)} /></div>
      {list.length > 0 && <div className="chips" style={{ paddingTop: 10 }}>{list.map((c) => <CatChip key={c.id} cat={c} on={cat === c.id} onClick={() => setCat(cat === c.id ? null : c.id)} />)}</div>}
      {found?.map((c) => { const x = on.includes(c.id); return <button key={c.id} type="button" className="item" aria-pressed={x} onClick={() => { if (one) { onClose(); onAdd([c.id]); } else setOn(x ? on.filter((y) => y !== c.id) : [...on, c.id]); }}>{!one && <span className={cx('tick', x && 'on')} aria-hidden>{x && <CheckIcon size={18} weight="bold" />}</span>}<span>{c.title || t(`kind.${c.kind}`)}{c.excerpt && <small className="one">{c.excerpt}</small>}</span></button>; })}
      {found?.length === 0 && <p className="p">{t('search.none')}</p>}
      {on.length > 0 && <div className="sheet-foot"><Button kind="primary" className="wide" onClick={() => { onAdd(on); onClose(); }}>{t('topic.addN', { n: on.length })}</Button></div>}
    </Sheet>
  );
}
