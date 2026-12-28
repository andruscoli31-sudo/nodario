import { CaretDownIcon, CaretRightIcon, CheckIcon, ClipboardTextIcon, CodeIcon, CopyIcon, DotsThreeVerticalIcon, FlagIcon, FlaskIcon, MagicWandIcon, NotePencilIcon, PencilSimpleIcon, PlayIcon, PlugsConnectedIcon, PlusIcon, QuestionIcon, ShieldCheckIcon, SparkleIcon, StopIcon, TerminalWindowIcon, TrashIcon, WrenchIcon, type Icon } from '@phosphor-icons/react';
import { addLab, addProject, addSteps, codeTitle, currentProject, fence, hiddenCourse, lab, labHidden, labs, orderSteps, parseSteps, placeName, readTool, removeLab, SIMS, stepCode, steps, toolPrompt, updateLab, updateStep, type CodeLang, type Draft, type Lab as LabItem, type LabCard, type LabKind, type LabStep, type SimId } from '@nodario/core';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { aiError } from '../ai';
import { app, close, open, say, useBack, useLive } from '../app';
import { ago, langCode, t } from '../i18n';
import { CodeBox, type CodeHandle } from '../lab/CodeBox';
import { PageFrame, type PageError } from '../lab/PageFrame';
import { Result } from '../lab/Result';
import { isWarm, run, stop, warm, type Out } from '../lab/run';
import { lineOf } from '../palette';
import { useHeader } from '../study';
import { Button, cx, IconButton, lineStyle, Sheet, Top } from '../ui';
import { copyText, HandSheet, Trip } from './Bridge';
import { TextSheet } from './Sheets';
import { SIM_COLOR, SimArt } from './Sims';
import { NotesSheet, PlaceSheet, QuestionSheet } from './StudySheets';

export interface CodeStart { lang?: CodeLang; body?: string; title?: string; note?: string; topic?: string | null; course?: string | null; step?: string }
export const openCode = (start: CodeStart): void => open({ name: 'code', start });
const COLOR: Record<LabKind, string> = { code: 'yellow', tool: 'pink', project: 'sky' };
const ICON: Record<LabKind, Icon> = { code: CodeIcon, tool: WrenchIcon, project: FlagIcon };
const CODE: CodeLang[] = ['python', 'javascript', 'sql', 'html'];
const Dots = ({ l }: { l: LabCard['steps'] }) => <span className="dots" aria-hidden>{l.slice(0, 12).map((s) => <i key={s.id} className={s.done ? 'ok' : undefined} />)}</span>;
export const nextStep = (p: LabCard) => p.steps.find((s) => !s.done);

/** In Oggi: il passo che viene, del progetto a cui si sta lavorando. */
export function ProjectPlace() {
  const p = useLive(() => currentProject(app.a), []);
  return p ? <button type="button" className="place to-project" style={lineStyle(p.color ?? COLOR.project)} onClick={() => open({ name: 'project', id: p.id })}><i><FlagIcon size={24} weight="fill" /></i><span><b>{nextStep(p)!.text}</b><small>{p.title}</small></span><CaretRightIcon size={20} weight="bold" aria-hidden /></button> : null;
}
export const LabDoor = ({ course, topic }: { course?: string; topic?: string }) => <button type="button" className="item to-lab" onClick={() => open({ name: 'lab', course, topic })}><FlaskIcon size={24} weight="bold" aria-hidden /><span>{t('lab')}<small>{t('lab.doorHint')}</small></span><CaretRightIcon size={20} weight="bold" aria-hidden /></button>;

export function Lab({ course, topic }: { course?: string; topic?: string }) {
  const d = useLive(async () => ({ c: course ? await app.a.study.course(course) : undefined, x: topic ? await app.a.study.topic(topic) : undefined, all: await labs(app.a, { course }), now: course ? undefined : await currentProject(app.a), sims: await app.a.setting<Record<string, { ok: number; n: number }>>('sims', {}) }), [course, topic]);
  const [make, setMake] = useState(false), color = d?.c?.color ?? 'blue';
  useHeader(d ? (d.c ? color : 'lab') : undefined, d?.c ? undefined : '#fff');
  if (!d) return <main className="screen over"><Top onBack={close} /></main>;
  const now = d.now ?? d.all.find((p) => p.kind === 'project' && nextStep(p)), mine = d.all.filter((x) => x.id !== now?.id), at = { course: course ?? null, topic: topic ?? null };
  return (
    <main className="screen over lab" style={lineStyle(d.c?.color)}>
      <div className="scroll flat"><header className={d.c ? 'chead' : 'lhead'}><Top onBack={close} title={d.c && <small>{d.x ? `${d.c.name}, ${d.x.name}` : d.c.name}</small>} /><h1>{t('lab')}</h1><p>{t('lab.text')}</p>
        <div className="make">{(['code', 'tool', 'project'] as const).map((k) => { const I = ICON[k]; return <button key={k} type="button" style={lineStyle(COLOR[k])} onClick={() => (k === 'project' ? setMake(true) : k === 'code' ? openCode(at) : open({ name: 'tool', start: at }))}><I size={30} weight="bold" aria-hidden />{t(`lab.${k}`)}</button>; })}</div></header>
        <div className="pad">
          {now && <button type="button" className="goon" style={lineStyle(now.color ?? 'green')} onClick={() => open({ name: 'project', id: now.id })}><small>{[t('lab.project'), now.course].filter(Boolean).join(', ')}</small><b>{now.title}</b><Dots l={now.steps} /><span>{t('lab.next', { x: nextStep(now)!.text })}</span></button>}
          {mine.length > 0 && <><h2 className="sec-h">{t('lab.mine')}</h2>{mine.slice(0, 60).map((x) => <LabRow key={x.id} x={x} here={!!course} />)}</>}
          {!mine.length && !now && <p className="p" style={{ marginTop: 20 }}>{t('lab.empty')}</p>}
          <h2 className="sec-h">{t('sims')}</h2><p className="p" style={{ marginTop: 0 }}>{t('sims.text')}</p>
          <div className="sims">{SIMS.map((s) => <button key={s} type="button" style={lineStyle(SIM_COLOR[s])} onClick={() => open({ name: 'sim', id: s, topic })}><SimArt id={s} /><b>{t(`sim.${s}`)}</b>{!!d.sims[s]?.n && <small>{t('sim.right', { n: d.sims[s]!.ok, m: d.sims[s]!.n })}</small>}</button>)}</div>
        </div></div>
      {make && <NewProject course={course} topic={topic} onClose={() => setMake(false)} />}
    </main>
  );
}
function LabRow({ x, here }: { x: LabCard; here: boolean }) {
  const I = ICON[x.kind], done = x.steps.filter((s) => s.done).length, kind = x.kind === 'code' ? t(`lang.${x.lang}`) : x.kind === 'tool' ? t(x.body ? 'lab.tool' : 'tool.waiting') : done === x.steps.length ? t('project.done') : t('project.at', { n: done, m: x.steps.length });
  return <button type="button" className="place lab-row" style={lineStyle(COLOR[x.kind])} onClick={() => open({ name: x.kind, id: x.id })}><i><I size={24} weight="bold" /></i><span><b>{x.title || t(`lab.${x.kind}`)}</b><small>{[kind, here ? x.topic : x.course, ago(x.updated_at)].filter(Boolean).join(', ')}</small></span><CaretRightIcon size={20} weight="bold" aria-hidden /></button>;
}
/** Ciò che si può fare con una cosa del laboratorio, uguale per tutte. */
function Menu({ x, onClose, children, onName }: { x: LabItem; onClose: () => void; children?: ReactNode; onName: () => void }) {
  const [move, setMove] = useState(false), at = useLive(async () => { const p = x.topic_id ? await app.a.study.topic(x.topic_id) : undefined, c = x.course_id ? await app.a.study.course(x.course_id) : undefined; return [c?.name, p?.name].filter(Boolean).join(', '); }, [x.topic_id, x.course_id]);
  if (move) return <PlaceSheet chosen={x.topic_id ? [x.topic_id] : []} onPick={(topic) => { void (async () => { await updateLab(app.a, x.id, { topic_id: topic, course_id: (await app.a.study.topic(topic))!.course_id }); })(); onClose(); }} onClose={() => setMove(false)} />;
  return <Sheet title={x.title || t(`lab.${x.kind}`)} onClose={onClose}>
    {children}
    <button type="button" className="item" onClick={onName}><PencilSimpleIcon size={24} weight="bold" aria-hidden /><span>{t('lab.rename')}</span></button>
    <button type="button" className="item" onClick={() => setMove(true)}><FlagIcon size={24} weight="bold" aria-hidden /><span>{t('lab.place')}<small>{at || t('lab.noPlace')}</small></span></button>
    <Button kind="ghost" className="wide danger" icon={TrashIcon} onClick={() => { onClose(); void removeLab(app.a, x.id); close(); say(t('lab.removed'), t('undo'), () => void removeLab(app.a, x.id, false)); }}>{t('lab.remove')}</Button></Sheet>;
}

// ---------- codice
const SAMPLE = "create table libri (titolo text, anno integer);\ninsert into libri values ('Uno', 1984), ('Due', 2001);\n\nselect titolo from libri where anno > 1990;";
export function Code({ id: given, start }: { id?: string; start?: CodeStart }) {
  const [first, setFirst] = useState<{ x?: LabItem; lang: CodeLang; body: string; sample?: true } | null | undefined>(undefined);
  useEffect(() => { void (async () => {
    if (given) { const x = await lab(app.a, given); setFirst(x ? { x, lang: x.lang ?? 'python', body: x.body } : null); return; }
    const old = start?.step ? (await stepCode(app.a, [start.step])).get(start.step) : undefined;
    if (old) { setFirst({ x: old, lang: old.lang ?? 'python', body: old.body }); return; }
    const lang = start?.lang ?? await app.a.setting<CodeLang>('lab_lang', 'python');
    setFirst({ lang, body: start?.body ?? '' });
  })(); }, []);
  if (first === null) return <main className="screen over"><Top onBack={close} /><div className="scroll"><p className="p">{t('lab.gone')}</p></div></main>;
  return first ? <Bench key={first.x?.id ?? (first.sample ? 'sample' : 'new')} first={first} start={start ?? {}} onSample={() => setFirst({ lang: 'sql', body: SAMPLE, sample: true })} /> : <main className="screen over" />;
}
/** I codici aperti adesso: due schermate non scrivono mai sullo stesso. */
const opened = new Set<string>();
function Bench({ first, start, onSample }: { first: { x?: LabItem; lang: CodeLang; body: string }; start: CodeStart; onSample: () => void }) {
  const id = useRef(first.x?.id), [lang, setLang] = useState(first.lang), body = useRef(first.body), [any, setAny] = useState(!!first.body.trim()), [title, setTitle] = useState(first.x?.title ?? start.title ?? '');
  const [out, setOut] = useState<Out | null>(null), [live, setLive] = useState<string | null>(null), [page, setPage] = useState<string | null>(null), [err, setErr] = useState<PageError | null>(null), [input, setInput] = useState(first.x?.extra.input ?? ''), [needs, setNeeds] = useState(!!first.x?.extra.input);
  const [sheet, setSheet] = useState<'lang' | 'menu' | 'name' | 'ask' | 'pick' | null>(null), [ask, setAsk] = useState<{ note: string; draft: Draft } | null>(null), box = useRef<CodeHandle>(null), saved = useRef({ body: first.body, lang: first.lang, title, input: first.x?.extra.input ?? '' }), line = useRef<Promise<void>>(Promise.resolve()), used = useRef(false);
  const x = useLive(async () => (id.current ? await lab(app.a, id.current) : undefined), [id.current]);
  const note = first.x ? first.x.from_note : start.note, from = useLive(async () => (note ? await app.a.card(note) : undefined), [note]);
  // Il nome segue il codice finché la persona non ne sceglie uno.
  const auto = useRef(!title || title === codeTitle(first.body, first.lang)), now = useRef({ lang, title, input }); now.current = { lang, title, input };
  useHeader('yellow'); useEffect(() => { warm(lang === 'html' ? 'sql' : lang); }, [lang]);
  /** Un codice nuovo si tiene solo se è stato scritto o eseguito: aprirne uno da una nota per guardarlo non lascia traccia. */
  const save = () => (line.current = line.current.then(async () => {
    const { lang: l, input: i } = now.current, text = body.current, s = saved.current;
    if (!id.current && (!text.trim() || (text === first.body && !used.current))) return;
    const name = (auto.current ? codeTitle(text, l) : now.current.title) || t(`lang.${l}`);
    if (id.current && s.body === text && s.lang === l && s.input === i && s.title === name) return;
    if (id.current) await updateLab(app.a, id.current, { body: text, lang: l, title: name, extra: { ...first.x?.extra, ...(start.step ? { step: start.step } : {}), input: i } });
    else {
      const same = note ? (await app.a.db.query<{ id: string }>(`SELECT id FROM labs WHERE deleted_at IS NULL AND from_note = ? AND lang = ? AND body = ? LIMIT 1`, [note, l, text]))[0] : undefined;
      id.current = same && !opened.has(same.id) ? same.id : await addLab(app.a, { kind: 'code', title: name, lang: l, body: text, from_note: note ?? null, topic_id: start.topic ?? null, course_id: start.course ?? null, extra: { step: start.step, input: i } });
    }
    opened.add(id.current); saved.current = { body: text, lang: l, input: i, title: name }; if (auto.current) setTitle(name);
  }).catch((e: Error) => { console.warn('codice', e.message); say(t('saveError')); }));
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined), last = useRef(save); last.current = save;
  const later = () => { clearTimeout(timer.current); timer.current = setTimeout(() => void last.current(), 900); };
  useEffect(() => { if (id.current) opened.add(id.current); const f = () => { if (document.hidden) void last.current(); }; document.addEventListener('visibilitychange', f); return () => { document.removeEventListener('visibilitychange', f); clearTimeout(timer.current); void last.current().then(() => { if (id.current) opened.delete(id.current); }); stop(); }; }, []);
  useBack(page !== null, () => setPage(null));
  const go = async () => {
    if (live !== null) { stop(); return; }
    (document.activeElement as HTMLElement | null)?.blur(); app.p.haptic('light'); used.current = true; void save();
    if (lang === 'html') { setErr(null); setPage(body.current); return; }
    setLive(''); setOut(null);
    const r = await run({ lang, code: body.current, input }, setLive);
    if (r.error === 'NO_INPUT') setNeeds(true);
    setOut(r); setLive(null);
  };
  const choose = (l: CodeLang) => { setLang(l); setOut(null); setSheet(null); void app.a.setSetting('lab_lang', l); if (!body.current.trim()) auto.current = true; now.current.lang = l; void save(); };
  const draft = (): Draft => ({ kind: 'code', prompt: '', answer: body.current, extra: { lang: lang as 'python' } });
  const toQuestion = () => { if (note) setAsk({ note, draft: draft() }); else setSheet('ask'); };
  const newNote = async () => { setSheet(null); await save(); const topic = x?.topic_id ?? start.topic, cid = x?.course_id ?? start.course ?? (topic ? (await app.a.study.topic(topic))?.course_id : null), n = await app.a.createNote({ title: title || t(`lang.${lang}`), body: fence(lang, body.current), category_id: cid ? (await app.a.study.course(cid))?.category_id ?? null : null, private: !!id.current && await labHidden(app.a, id.current) }); if (topic) await app.a.study.putNotes(topic, [n]); setAsk({ note: n, draft: draft() }); };
  const wants = lang === 'python' ? /\binput\s*\(/ : lang === 'javascript' ? /\bprompt\s*\(/ : null, showIn = needs || (!!wants && any && wants.test(body.current)), on = lineOf('yellow');
  return (
    <main className="screen over bench" style={lineStyle('yellow')}>
      <header className="chead small"><Top onBack={() => (page !== null ? setPage(null) : close())} title={title || t('code.new')}><IconButton icon={DotsThreeVerticalIcon} label={t('lab.more')} disabled={!x} onClick={() => setSheet('menu')} /></Top>
        <div className="under"><button type="button" className="lang" onClick={() => setSheet('lang')} aria-label={t('code.langIs', { name: t(`lang.${lang}`) })}>{t(`lang.${lang}`)}<CaretDownIcon size={16} weight="bold" aria-hidden /></button>{from && <button type="button" className="link" onClick={() => open({ name: 'note', id: from.id })}>{t('code.from', { name: from.title })}</button>}</div></header>
      {page !== null ? <><PageFrame html={page} title={title} line={on[0]} on={on[1]} onError={setErr} />{err && <PageFault e={err} />}<div className="labfoot"><Button className="main" icon={CodeIcon} onClick={() => setPage(null)}>{t('code.back')}</Button></div></> : <>
        <CodeBox ref={box} initial={first.body} lang={lang} label={t('lab.code')} placeholder={t(`code.ph.${lang}`)} focus={!first.body} onText={(v) => { body.current = v; if (!!v.trim() !== any) setAny(!!v.trim()); later(); }} />
        {(out || live !== null || showIn) && <section className="console" aria-live="polite">
          {showIn && <label className="field"><span>{t('code.input')}</span><textarea className="input" defaultValue={input} rows={1} autoCapitalize="none" spellCheck={false} onChange={(e) => { setInput(e.target.value); later(); }} /></label>}
          {live !== null && !isWarm(lang as 'python') && !live && <p className="p">{t('lab.warming')}</p>}{(out || live !== null) && <Result o={out} live={live ?? undefined} code={body.current} onLine={(n) => box.current?.goTo(n)} onAgain={() => void go()} />}</section>}
        <div className="labfoot">{lang !== 'html' && <Button aria-label={t('code.toQuestion')} title={t('code.toQuestion')} icon={QuestionIcon} disabled={!any} onClick={toQuestion} />}<Button className="main" icon={live !== null ? StopIcon : PlayIcon} disabled={!any} onClick={() => void go()}>{t(live !== null ? 'code.stop' : lang === 'html' ? 'code.show' : 'code.run')}</Button></div></>}
      {sheet === 'lang' && <Sheet title={t('code.lang')} onClose={() => setSheet(null)}>{CODE.map((l) => <button key={l} type="button" className="item" aria-pressed={l === lang} onClick={() => choose(l)}><TerminalWindowIcon size={24} weight="bold" aria-hidden /><span>{t(`lang.${l}`)}<small>{t(`lang.${l}.text`)}</small></span>{l === lang && <CheckIcon size={20} weight="bold" aria-hidden />}</button>)}
        {!any && lang === 'sql' && <Button className="wide" onClick={() => { setSheet(null); onSample(); }}>{t('code.sample')}</Button>}</Sheet>}
      {sheet === 'menu' && x && <Menu x={x} onClose={() => setSheet(null)} onName={() => setSheet('name')}><button type="button" className="item" onClick={() => { setSheet(null); void copyText(body.current).then((ok) => ok && say(t('prompt.copied'))); }}><CopyIcon size={24} weight="bold" aria-hidden /><span>{t('code.copy')}</span></button></Menu>}
      {sheet === 'name' && <TextSheet title={t('lab.rename')} value={title} onClose={() => setSheet(null)} onSave={(v) => { auto.current = !v.trim(); now.current.title = v.trim(); setTitle(v.trim()); void save(); }} />}
      {sheet === 'ask' && <Sheet title={t('code.toQuestion')} onClose={() => setSheet(null)}><p className="p">{t('code.askText')}</p>
        <button type="button" className="item" onClick={() => void newNote()}><NotePencilIcon size={24} weight="bold" aria-hidden /><span>{t('code.askNew')}<small>{t('code.askNewHint')}</small></span></button>
        <button type="button" className="item" onClick={() => setSheet('pick')}><CheckIcon size={24} weight="bold" aria-hidden /><span>{t('code.askOld')}</span></button></Sheet>}
      {sheet === 'pick' && <NotesSheet not={[]} one onClose={() => setSheet(null)} onAdd={(l) => setAsk({ note: l[0]!, draft: draft() })} />}
      {ask && <QuestionSheet note={ask.note} topic={x?.topic_id ?? start.topic ?? undefined} seed={ask.draft} onClose={() => setAsk(null)} />}
    </main>
  );
}
const PageFault = ({ e, children }: { e: PageError; children?: ReactNode }) => <div className="run-error in-page" role="status"><b>{e.text === 'LOOP' || e.text === 'BRIDGE' ? t(`lab.page.${e.text}`) : e.text}</b>{children}</div>;

// ---------- strumenti
export function Tool({ id: given, start }: { id?: string; start?: { course: string | null; topic: string | null } }) {
  const [id, setId] = useState(given), x = useLive(async () => (id ? (await lab(app.a, id)) ?? null : undefined), [id]);
  const [next, setNext] = useState<{ html: string; title: string } | null>(null), [err, setErr] = useState<PageError | null>(null), [sheet, setSheet] = useState<'menu' | 'name' | 'change' | 'hand' | 'code' | null>(null), [busy, setBusy] = useState(false), [wait, setWait] = useState(false), [text, setText] = useState(''), [again, setAgain] = useState(0);
  const ai = useLive(() => app.ai.config().then((c) => c.on), []) ?? false, sent = useRef('');
  useHeader('pink'); useBack(wait && !!x?.body && !next, () => setWait(false)); useBack(!!next, () => { setNext(null); setErr(null); });
  if (id && x === undefined) return <main className="screen over" />;
  if (x === null) return <main className="screen over"><Top onBack={close} /><div className="scroll"><p className="p">{t('lab.gone')}</p></div></main>;
  const prompt = async (o: { change?: string; error?: string } = {}) => toolPrompt(langCode(), { ask: x?.extra.ask || text, place: await placeName(app.a, x ? x.topic_id : start?.topic, x ? x.course_id : start?.course), ...(o.change || o.error ? { html: next?.html ?? x!.body, ...o } : {}) });
  const create = async () => { const n = await addLab(app.a, { kind: 'tool', title: text.trim().split('\n')[0]!.slice(0, 60), body: '', course_id: start?.course, topic_id: start?.topic, extra: { ask: text.trim() } }); setId(n); return n; };
  const take = (reply: string): boolean => {
    // Il prompt copiato può contenere una pagina, quella da cambiare: non è mai la risposta.
    if (reply.trim() === sent.current.trim()) { say(t('reply.prompt')); return false; }
    const r = readTool(reply);
    if (!r) { say(t('tool.none')); return false; }
    if (r.cut) { say(t('tool.cut')); return false; }
    app.p.haptic('success'); setErr(null); setNext(r); setWait(false); return true;
  };
  const paste = async () => { sent.current ||= await prompt(); const s = await app.p.pasted(); if (s?.trim()) take(s); else setSheet('hand'); };
  const send = async (p: string, here: boolean) => {
    if (busy) return;
    setBusy(true);
    try { sent.current = p; if (here) { setWait(true); take(await app.ai.tool(p)); } else if (await copyText(p)) { say(t('prompt.copied')); setWait(true); } } catch (e) { say(aiError(e)); } finally { setBusy(false); }
  };
  const keep = async () => { const was = x!, n = next!; await updateLab(app.a, was.id, { body: n.html, title: was.body ? was.title : n.title || was.title, verify: 1 }); setNext(null); setWait(false); app.p.haptic('success'); say(t('tool.kept'), t('undo'), () => void updateLab(app.a, was.id, { body: was.body, title: was.title })); };
  const first = async (here: boolean) => { const p = await prompt(); await create(); await send(p, here); };
  const line = lineOf('pink'), head = (title: string, sub: string, menu = true) => <header className="chead small"><Top onBack={() => (next ? (setNext(null), setErr(null)) : wait && x?.body ? setWait(false) : close())}>{menu && x && <IconButton icon={DotsThreeVerticalIcon} label={t('lab.more')} onClick={() => setSheet('menu')} />}</Top><h1>{title}</h1><p>{sub}</p>{!x?.body && <Trip at={next ? 3 : x ? 2 : 0} />}</header>;
  const safe = <p className="safe-line"><ShieldCheckIcon size={20} weight="bold" aria-hidden /><span>{t('tool.safe')}</span></p>;
  const menus = x && <>
    {sheet === 'menu' && <Menu x={x} onClose={() => setSheet(null)} onName={() => setSheet('name')}>{!!x.body && <><button type="button" className="item" onClick={() => setSheet('code')}><CodeIcon size={24} weight="bold" aria-hidden /><span>{t('tool.source')}</span></button><button type="button" className="item" onClick={() => { setSheet(null); void app.a.setSetting(`tool:${x.id}`, {}).then(() => { say(t('tool.cleared')); setAgain((n) => n + 1); }); }}><SparkleIcon size={24} weight="bold" aria-hidden /><span>{t('tool.clear')}<small>{t('tool.clearHint')}</small></span></button></>}</Menu>}
    {sheet === 'name' && <TextSheet title={t('lab.rename')} value={x.title} onClose={() => setSheet(null)} onSave={(v) => { if (v.trim()) void updateLab(app.a, x.id, { title: v }); }} />}
    {sheet === 'code' && <Sheet title={t('tool.source')} onClose={() => setSheet(null)} tall><pre className="full" tabIndex={0}>{x.body}</pre></Sheet>}
    {sheet === 'change' && <ChangeSheet ai={ai} busy={busy} onClose={() => setSheet(null)} onGo={(change, here) => { setSheet(null); void prompt({ change }).then((p) => send(p, here)); }} />}</>;
  const hand = sheet === 'hand' && <HandSheet onClose={() => setSheet(null)} onRead={async (s) => take(s)} />;
  if (next) return <main className="screen over bench" style={lineStyle('pink')}>{head(next.title || x!.title, t('tool.try'), false)}<PageFrame html={next.html} title={next.title} line={line[0]} on={line[1]} onError={setErr} />{err ? <PageFault e={err}><Button icon={CopyIcon} onClick={() => void prompt({ error: err.text }).then((p) => { setNext(null); setErr(null); void send(p, false); })}>{t('tool.fix')}</Button></PageFault> : safe}<div className="labfoot"><Button onClick={() => { setNext(null); setErr(null); }}>{t('tool.drop')}</Button><Button className="main" icon={CheckIcon} onClick={() => void keep()}>{t('tool.keep')}</Button></div></main>;
  if (x?.body && !wait) return <main className="screen over bench" style={lineStyle('pink')}>{head(x.title, t('tool.mine'))}<PageFrame key={`${x.updated_at}-${again}`} html={x.body} title={x.title} line={line[0]} on={line[1]} store={`tool:${x.id}`} onError={setErr} />{err ? <PageFault e={err}><Button icon={CopyIcon} onClick={() => void prompt({ error: err.text }).then((p) => { setErr(null); void send(p, false); })}>{t('tool.fix')}</Button></PageFault> : safe}<div className="labfoot"><Button className="main" icon={MagicWandIcon} onClick={() => setSheet('change')}>{t('tool.change')}</Button></div>{menus}</main>;
  if (x) return (
    <main className="screen over" style={lineStyle('pink')}><div className="scroll flat">{head(t('paste.title'), t('paste.text'))}
      <div className="pad">{busy && wait ? <div className="paste busy" role="status"><i><SparkleIcon size={32} weight="bold" /></i><b>{t('here.wait')}</b></div> : <><button type="button" className="paste" onClick={() => void paste()}><i aria-hidden><ClipboardTextIcon size={32} weight="bold" /></i><b>{t('paste')}</b><small>{t('tool.pasteHint')}</small></button>
        <div className="row-btns center"><Button kind="ghost" onClick={() => setSheet('hand')}>{t('paste.hand')}</Button><Button kind="ghost" icon={CopyIcon} onClick={() => void (sent.current ? Promise.resolve(sent.current) : prompt()).then((p) => send(p, false))}>{t('prompt.again')}</Button>{ai && <Button kind="ghost" icon={PlugsConnectedIcon} onClick={() => void (sent.current ? Promise.resolve(sent.current) : prompt()).then((p) => send(p, true))}>{t('here')}</Button>}</div></>}
        {x.extra.ask && <div className="qa"><b>{t('tool.asked')}</b><p>{x.extra.ask}</p></div>}{safe}</div></div>{menus}{hand}</main>);
  return (
    <main className="screen over" style={lineStyle('pink')}><div className="scroll flat">{head(t('tool.new'), t('tool.newText'))}
      <div className="pad"><label className="field"><span>{t('tool.what')}</span><textarea className="input" autoFocus value={text} placeholder={t('tool.ph')} autoCapitalize="sentences" onChange={(e) => setText(e.target.value)} /></label>
        <h2 className="sec-h">{t('tool.ideas')}</h2><div className="chips wrap">{[1, 2, 3, 4].map((i) => <button key={i} type="button" className="chip text" onClick={() => setText(t(`tool.idea${i}.text`))}>{t(`tool.idea${i}`)}</button>)}</div>
        {ai && <p style={{ marginTop: 16 }}><Button className="wide" icon={PlugsConnectedIcon} disabled={busy || text.trim().length < 8} onClick={() => void first(true)}>{t('here')}</Button></p>}{safe}</div></div>
      <div className="footbar"><Button className="main" icon={CopyIcon} disabled={busy || text.trim().length < 8} onClick={() => void first(false)}>{t('prompt.copy')}</Button></div></main>);
}
function ChangeSheet({ ai, busy, onGo, onClose }: { ai: boolean; busy: boolean; onGo: (text: string, here: boolean) => void; onClose: () => void }) {
  const [v, setV] = useState(''), off = busy || v.trim().length < 4;
  return <Sheet title={t('tool.change')} onClose={onClose}><p className="p">{t('tool.changeText')}</p><textarea className="input" autoFocus value={v} aria-label={t('tool.change')} placeholder={t('tool.changePh')} autoCapitalize="sentences" onChange={(e) => setV(e.target.value)} /><p style={{ marginTop: 16 }}><Button kind="primary" className="wide" icon={CopyIcon} disabled={off} onClick={() => onGo(v.trim(), false)}>{t('prompt.copy')}</Button></p>{ai && <Button className="wide" icon={PlugsConnectedIcon} disabled={off} onClick={() => onGo(v.trim(), true)}>{t('here')}</Button>}</Sheet>;
}

// ---------- progetti
function NewProject({ course, topic, onClose }: { course?: string; topic?: string; onClose: () => void }) {
  const list = useLive(async () => Promise.all((await app.a.study.courses()).map(async (c) => ({ c, off: await hiddenCourse(app.a, c.id) || !(await app.a.study.topics(c.id)).length }))), []), [step, setStep] = useState<'how' | 'which' | 'hand'>('how'), [title, setTitle] = useState(''), [goal, setGoal] = useState(''), [body, setBody] = useState('');
  const able = list?.filter((x) => !x.off) ?? [], ask = (c: string) => { onClose(); open({ name: 'fill', kind: 'project', course: c, topic }); }, l = parseSteps(body);
  const save = async () => { const id = await addProject(app.a, { title, goal, steps: l, course_id: course ?? null, topic_id: topic ?? null }); onClose(); open({ name: 'project', id }); };
  if (step === 'which') return <Sheet title={t('project.which')} onClose={onClose}>{able.map(({ c }) => <button key={c.id} type="button" className="item" onClick={() => ask(c.id)}><span>{c.name}</span><CaretRightIcon size={20} weight="bold" aria-hidden /></button>)}</Sheet>;
  if (step === 'hand') return <Sheet title={t('project.new')} onClose={onClose}>
    <label className="field"><span>{t('project.title')}</span><input className="input" autoFocus value={title} placeholder={t('project.titlePh')} autoCapitalize="sentences" onChange={(e) => setTitle(e.target.value)} /></label>
    <label className="field"><span>{t('project.goal')}</span><textarea className="input" value={goal} placeholder={t('project.goalPh')} autoCapitalize="sentences" onChange={(e) => setGoal(e.target.value)} /></label>
    <label className="field"><span>{t('project.steps')}</span><textarea className="input" value={body} placeholder={t('project.stepsPh')} autoCapitalize="sentences" onChange={(e) => setBody(e.target.value)} /><small>{t('project.stepsHint')}</small></label>
    <Button kind="primary" className="wide" disabled={!title.trim() || !l.length} onClick={() => void save()}>{t('save')}</Button></Sheet>;
  return <Sheet title={t('project.new')} onClose={onClose}><p className="p">{t('project.text')}</p>
    {(course ? able.some((x) => x.c.id === course) : able.length > 0) && <button type="button" className="item" onClick={() => (course ? ask(course) : able.length === 1 ? ask(able[0]!.c.id) : setStep('which'))}><SparkleIcon size={24} weight="bold" aria-hidden /><span>{t('project.ai')}<small>{t('project.aiHint')}</small></span><CaretRightIcon size={20} weight="bold" aria-hidden /></button>}
    <button type="button" className="item" onClick={() => setStep('hand')}><PencilSimpleIcon size={24} weight="bold" aria-hidden /><span>{t('project.hand')}<small>{t('project.handHint')}</small></span><CaretRightIcon size={20} weight="bold" aria-hidden /></button></Sheet>;
}
export function Project({ id }: { id: string }) {
  const d = useLive(async () => { const x = await lab(app.a, id); if (!x) return null; const l = await steps(app.a, id); return { x, l, code: await stepCode(app.a, l.map((s) => s.id)), c: x.course_id ? await app.a.study.course(x.course_id) : undefined, topic: x.topic_id ? await app.a.study.topic(x.topic_id) : undefined }; }, [id]);
  const [sheet, setSheet] = useState<'menu' | 'name' | 'goal' | null>(null), [shown, setShown] = useState<string | null>(null), [edit, setEdit] = useState<LabStep | null>(null), [add, setAdd] = useState(''), color = d?.c?.color ?? 'green';
  useHeader(d ? color : undefined);
  if (d === undefined) return <main className="screen over"><Top onBack={close} /></main>;
  if (d === null) return <main className="screen over"><Top onBack={close} /><div className="scroll"><p className="p">{t('lab.gone')}</p></div></main>;
  const { x, l, code, c, topic } = d, now = l.find((s) => !s.done_at), cur = shown && l.some((s) => s.id === shown) ? shown : now?.id;
  const done = (s: LabStep) => { app.p.haptic(s.done_at ? 'light' : 'success'); setShown(null); void updateStep(app.a, s.id, { done: !s.done_at }); };
  const move = (i: number, by: number) => { const ids = l.map((s) => s.id); ids.splice(i + by, 0, ids.splice(i, 1)[0]!); void orderSteps(app.a, ids); setEdit(null); };
  return (
    <main className="screen over" style={lineStyle(color)}>
      <div className="scroll flat"><header className="chead small"><Top onBack={close} title={c && <small>{topic ? `${c.name}, ${topic.name}` : c.name}</small>}><IconButton icon={DotsThreeVerticalIcon} label={t('lab.more')} onClick={() => setSheet('menu')} /></Top><h1>{x.title}</h1>{x.body && <p>{x.body}</p>}{!now && l.length > 0 && <p className="exam-day">{t('project.done')}</p>}</header>
        <ol className="legs4">{l.map((s) => { const on = s.id === cur, work = code.get(s.id); return <li key={s.id} className={cx(!!s.done_at && 'ok', on && 'now')}>
          <button type="button" className="knob" role="checkbox" aria-checked={!!s.done_at} aria-label={t('project.tick', { name: s.text })} onClick={() => done(s)}><i>{!!s.done_at && <CheckIcon size={18} weight="bold" aria-hidden />}</i></button>
          {on ? <div><b>{s.text}</b>{s.detail && <p>{t('project.ok', { x: s.detail })}</p>}
            <StepNote key={s.id} s={s} />
            <div className="btns"><Button icon={CodeIcon} onClick={() => open(work ? { name: 'code', id: work.id } : { name: 'code', start: { step: s.id, title: s.text.slice(0, 60), topic: x.topic_id, course: x.course_id } })}>{t(work ? 'project.codeMore' : 'project.code')}</Button><Button className="did" icon={CheckIcon} onClick={() => done(s)}>{t(s.done_at ? 'project.undo' : 'project.did')}</Button></div>
            <Button kind="ghost" icon={PencilSimpleIcon} onClick={() => setEdit(s)}>{t('project.editStep')}</Button></div>
            : <button type="button" className="leg" onClick={() => setShown(s.id)}><b>{s.text}</b>{!!s.done_at && <small>{t('project.doneAt', { when: ago(s.done_at) })}</small>}{s.note && <small>{s.note}</small>}</button>}</li>; })}
          <li className="last"><span className="knob" aria-hidden><i><NotePencilIcon size={18} weight="bold" /></i></span><button type="button" className="leg" onClick={() => open({ name: 'capture', ...(topic && c ? { topic: { id: topic.id, name: `${c.name}, ${topic.name}` } } : {}) })}><b>{t('project.learnt')}</b><small>{topic ? t('project.learntIn', { name: topic.name }) : t('project.learntNote')}</small></button></li></ol>
        <div className="pad"><form className="add-row" onSubmit={(e) => { e.preventDefault(); const n = parseSteps(add); if (n.length) { setAdd(''); void addSteps(app.a, id, n); } }}><input className="input" value={add} placeholder={t('project.newStep')} aria-label={t('project.newStep')} autoCapitalize="sentences" enterKeyHint="done" onChange={(e) => setAdd(e.target.value)} /><IconButton icon={PlusIcon} label={t('add')} type="submit" disabled={!add.trim()} /></form></div></div>
      {sheet === 'menu' && <Menu x={x} onClose={() => setSheet(null)} onName={() => setSheet('name')}><button type="button" className="item" onClick={() => setSheet('goal')}><FlagIcon size={24} weight="bold" aria-hidden /><span>{t('project.goal')}<small>{x.body}</small></span></button></Menu>}
      {sheet === 'name' && <TextSheet title={t('lab.rename')} value={x.title} onClose={() => setSheet(null)} onSave={(v) => { if (v.trim()) void updateLab(app.a, id, { title: v }); }} />}
      {sheet === 'goal' && <TextSheet title={t('project.goal')} value={x.body} multiline onClose={() => setSheet(null)} onSave={(body) => void updateLab(app.a, id, { body })} />}
      {edit && <StepSheet s={edit} i={l.findIndex((s) => s.id === edit.id)} n={l.length} onMove={move} onClose={() => setEdit(null)} />}
    </main>
  );
}
/** Gli appunti di un passo si salvano mentre si scrivono, e uscendo in qualunque modo. */
function StepNote({ s }: { s: LabStep }) {
  const typed = useRef<string | null>(null), timer = useRef<ReturnType<typeof setTimeout>>(undefined), keep = () => { clearTimeout(timer.current); const v = typed.current; typed.current = null; if (v !== null) void updateStep(app.a, s.id, { note: v }); };
  useEffect(() => { const f = () => { if (document.hidden) keep(); }; document.addEventListener('visibilitychange', f); return () => { document.removeEventListener('visibilitychange', f); keep(); }; }, []);
  return <textarea className="input" defaultValue={s.note ?? ''} aria-label={t('project.note')} placeholder={t('project.note')} autoCapitalize="sentences" onBlur={keep} onChange={(e) => { typed.current = e.target.value; clearTimeout(timer.current); timer.current = setTimeout(keep, 1500); }} />;
}
function StepSheet({ s, i, n, onMove, onClose }: { s: LabStep; i: number; n: number; onMove: (i: number, by: number) => void; onClose: () => void }) {
  const [text, setText] = useState(s.text), [detail, setDetail] = useState(s.detail ?? '');
  return <Sheet title={t('project.editStep')} onClose={onClose}>
    <label className="field"><span>{t('project.step')}</span><textarea className="input" value={text} autoCapitalize="sentences" onChange={(e) => setText(e.target.value)} /></label>
    <label className="field"><span>{t('project.how')}</span><textarea className="input" value={detail} placeholder={t('project.howPh')} autoCapitalize="sentences" onChange={(e) => setDetail(e.target.value)} /></label>
    <Button kind="primary" className="wide" disabled={!text.trim()} onClick={() => { void updateStep(app.a, s.id, { text, detail }); onClose(); }}>{t('save')}</Button>
    <div className="btns"><Button disabled={!i} onClick={() => onMove(i, -1)}>{t('project.up')}</Button><Button disabled={i === n - 1} onClick={() => onMove(i, 1)}>{t('project.down')}</Button></div>
    <Button kind="ghost" className="wide danger" icon={TrashIcon} onClick={() => { onClose(); void updateStep(app.a, s.id, { gone: true }); say(t('project.stepGone'), t('undo'), () => void updateStep(app.a, s.id, { gone: false })); }}>{t('project.removeStep')}</Button></Sheet>;
}
export type { SimId };
