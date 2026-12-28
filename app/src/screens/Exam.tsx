import { CaretLeftIcon, CaretRightIcon, CheckIcon, ExamIcon, PlayIcon, SparkleIcon, TimerIcon, XIcon } from '@phosphor-icons/react';
import { blank, examQuestions, examResult, gradesOf, kindOf, mark, openAnswers, plain, readExtra, replyText, saveExam, uuid, type Asked, type ExamAnswer, type Reply } from '@nodario/core';
import { useEffect, useRef, useState } from 'react';
import { app, close, open, say, stack, useBack, useLive } from '../app';
import { ago, t } from '../i18n';
import { judge } from '../lab/judge';
import { stop } from '../lab/run';
import { spot, useHeader } from '../study';
import { Button, cx, IconButton, lineStyle, Sheet, Top } from '../ui';
import { Answer, Given, Text } from './Answer';

type Score = 0 | 0.5 | 1;
/** Un esame in corso. Sta nell'archivio a ogni risposta: se l'app si chiude, si riprende da dove si era. */
export interface ExamDraft { id: string; course: string; name: string; ids: string[]; at: number; ends: number | null; pos: number; replies: Record<string, Reply>; ms: Record<string, number>; grading?: boolean; /** Codice che non si è potuto eseguire: lo giudica la persona. */ byHand?: string[]; scores: Record<string, Score> }
export const examDraft = (): Promise<ExamDraft | null> => app.a.setting<ExamDraft | null>('exam_draft', null);
let writing: Promise<unknown> = Promise.resolve();
const keep = (d: ExamDraft | null) => (writing = writing.catch(() => undefined).then(() => app.a.setSetting('exam_draft', d)));

export function ExamSheet({ course, name, onClose }: { course: string; name: string; onClose: () => void }) {
  const topics = useLive(async () => (await app.a.study.topics(course)).filter((x) => x.questions > 0), [course]), old = useLive(examDraft, []);
  const [off, setOff] = useState<string[]>([]), [size, setSize] = useState(20), [time, setTime] = useState(0), [busy, setBusy] = useState(false);
  const on = topics?.filter((x) => !off.includes(x.id)) ?? [], all = on.reduce((n, x) => n + x.questions, 0), sizes = [...new Set([5, 10, 20, 40].filter((n) => n < all).concat(all))], n = sizes.includes(size) ? size : sizes.filter((x) => x <= size).at(-1) ?? all;
  const start = async () => {
    if (busy) return;
    setBusy(true);
    const list = await examQuestions(app.a, { course, topics: on.map((x) => x.id), size: n });
    if (!list.length) { setBusy(false); return; }
    const now = Date.now();
    await keep({ id: uuid().slice(0, 13), course, name, ids: list.map((q) => q.id), at: now, ends: time ? now + time * 60_000 : null, pos: 0, replies: {}, ms: {}, scores: {} });
    onClose(); open({ name: 'exam' });
  };
  return <Sheet title={t('exam')} onClose={onClose}>
    <p className="p">{t('exam.text')}</p>
    {old && <div className="notice"><span>{t('exam.replace', { name: old.name })}</span></div>}
    <h3 className="sec-h">{t('exam.topics')}</h3>
    <div className="chips wrap">{topics?.map((x) => { const y = !off.includes(x.id); return <button key={x.id} type="button" className={cx('chip text', y && 'on')} aria-pressed={y} onClick={() => setOff(y ? [...off, x.id] : off.filter((z) => z !== x.id))}>{x.name}<small>{x.questions}</small></button>; })}</div>
    {all > 0 && <><h3 className="sec-h">{t('exam.size')}</h3>
      <div className="chips wrap" role="radiogroup" aria-label={t('exam.size')}>{sizes.map((x) => <button key={x} type="button" role="radio" aria-checked={x === n} className={cx('chip text', x === n && 'on')} onClick={() => setSize(x)}>{x === all ? t('exam.all', { n: x }) : x}</button>)}</div></>}
    <h3 className="sec-h">{t('exam.time')}</h3>
    <div className="chips wrap" role="radiogroup" aria-label={t('exam.time')}>{[0, 10, 20, 30, 60, 90].map((x) => <button key={x} type="button" role="radio" aria-checked={x === time} className={cx('chip text', x === time && 'on')} onClick={() => setTime(x)}>{x ? t('in.min', { n: x }) : t('exam.free')}</button>)}</div>
    <p style={{ marginTop: 20 }}><Button kind="primary" className="wide" icon={PlayIcon} disabled={!all || busy} onClick={() => void start()}>{t('exam.start', { n })}</Button></p>
  </Sheet>;
}

const clock = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)), m = Math.floor(s / 60); return `${m}:${String(s % 60).padStart(2, '0')}`; };
/** Il tempo che resta. Gli ultimi cinque minuti e l'ultimo si annunciano anche a chi ascolta lo schermo. */
function Timer({ ends, onEnd }: { ends: number; onEnd: () => void }) {
  const [now, setNow] = useState(Date.now()), end = useRef(onEnd), left = ends - now, m = Math.ceil(left / 60_000);
  end.current = onEnd;
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(id); }, []);
  useEffect(() => { if (left <= 0) end.current(); }, [left <= 0]);
  return <span className={cx('timer', left < 60_000 && 'last')} role="timer"><TimerIcon size={20} weight="bold" aria-hidden />{clock(left)}<span className="sr" aria-live="polite">{m === 5 || m === 1 ? t('exam.left', { n: m }) : ''}</span></span>;
}

/** Risposte di codice non ancora eseguite. */
const codes = (qs: Asked[], d: ExamDraft) => qs.filter((x) => kindOf(x) === 'code' && typeof d.replies[x.id] === 'string' && !blank(d.replies[x.id]) && d.scores[x.id] === undefined && !d.byHand?.includes(x.id));

export function Exam() {
  const [d, setD] = useState<ExamDraft | null>(null), [qs, setQs] = useState<Asked[] | null>(null), [ask, setAsk] = useState<'end' | 'leave' | null>(null);
  const since = useRef(Date.now()), busy = useRef(false), alive = useRef(true), cur = useRef<ExamDraft | null>(null), resumed = useRef(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; stop(); }; }, []);
  useEffect(() => { if (d?.grading && qs && !resumed.current && codes(qs, d).length) { resumed.current = true; void resume.current(); } }, [!!qs]);
  const resume = useRef<() => Promise<void>>(async () => undefined);
  useEffect(() => { void (async () => { await writing; const x = await examDraft(); if (!x) { close(); return; } const l = await app.a.study.session(x.ids.length, { ids: x.ids }); if (!l.length) { await keep(null); app.a.store.notify(); close(); say(t('exam.gone')); return; } setQs(l); setD({ ...x, pos: Math.min(x.pos, l.length - 1) }); since.current = Date.now(); })(); }, []);
  const color = qs?.[0]?.color;
  useHeader(color);
  useBack(!!d && !ask, () => setAsk('leave'));
  if (!d || !qs) return <main className="screen over session" style={lineStyle(color)} />;
  // L'ultima bozza sta in `cur`: mentre il codice si esegue la persona può già giudicare le altre risposte.
  cur.current ??= d;
  const q = qs[d.pos]!, set = (p: Partial<ExamDraft>) => { const x = { ...cur.current!, ...p }; cur.current = x; setD(x); void keep(x); return x; };
  const spent = () => { const x = Math.min(Date.now() - since.current, 600_000); since.current = Date.now(); return { ...d.ms, [q.id]: (d.ms[q.id] ?? 0) + x }; };
  const go = (pos: number) => set({ pos, ms: d.grading ? d.ms : spent() });
  const reply = (r: Reply | null) => { const x = { ...d.replies }; if (r === null) delete x[q.id]; else x[q.id] = r; set({ replies: x }); };
  const done = qs.filter((x) => !blank(d.replies[x.id])).length;
  /** Le risposte che l'app non sa giudicare: aperte e scritte. Una alla volta, accanto alla soluzione. */
  const mine = qs.filter((x) => (kindOf(x) === 'open' || d.byHand?.includes(x.id)) && !blank(d.replies[x.id])), next = mine.find((x) => d.scores[x.id] === undefined);
  const finish = async (x: ExamDraft) => {
    if (busy.current) return;
    busy.current = true;
    try {
      const list = qs.map((y): ExamAnswer => { const r = x.replies[y.id]; return { question_id: y.id, note_id: y.note_id, score: x.scores[y.id] ?? mark(y, r)?.score ?? 0, answer: replyText(r), ms: x.ms[y.id] ?? 0 }; });
      await saveExam(app.a, x.id, list); await keep(null); app.a.store.notify(); app.p.haptic('success');
      stack.set([...stack.value.slice(0, -1), { name: 'result', id: x.id }]);
    } catch (e) { console.warn('esame', (e as Error).message); say(t('saveError')); } finally { busy.current = false; }
  };
  /** Consegnato l'esame, le domande di codice si eseguono una per una con le loro prove. */
  const check = async () => {
    for (let y = codes(qs, cur.current!)[0]; y; y = codes(qs, cur.current!)[0]) {
      const v = await judge(y, cur.current!.replies[y.id] as string).catch(() => null), x = cur.current!;
      if (!alive.current) return;
      set(v && !v.broken ? { scores: { ...x.scores, [y.id]: v.score } } : { byHand: [...(x.byHand ?? []), y.id] });
    }
    after(cur.current!);
  };
  const hand = () => { if (d.grading) return; setAsk(null); (document.activeElement as HTMLElement | null)?.blur(); set({ grading: true, ms: spent() }); void check(); };
  const after = (x: ExamDraft) => { if (!codes(qs, x).length && qs.every((y) => blank(x.replies[y.id]) || x.scores[y.id] !== undefined || (kindOf(y) !== 'open' && !x.byHand?.includes(y.id)))) void finish(x); };
  const score = (s: Score) => { app.p.haptic('light'); const x = set({ scores: { ...cur.current!.scores, [next!.id]: s } }); after(x); };
  const leave = ask === 'leave' && <Sheet title={t('exam.leave')} onClose={() => setAsk(null)}><p className="p">{t(d.ends && !d.grading ? 'exam.leaveTimed' : 'exam.leaveText')}</p><Button kind="primary" className="wide" onClick={() => { setAsk(null); if (!d.grading) void keep({ ...d, ms: spent() }); app.a.store.notify(); close(); }}>{t('exam.later')}</Button><Button kind="ghost" className="wide danger" onClick={() => { void keep(null).then(() => app.a.store.notify()); close(); say(t('exam.dropped'), t('undo'), () => { void keep(d).then(() => app.a.store.notify()); }); }}>{t('exam.drop')}</Button></Sheet>;
  resume.current = check;
  if (d.grading) return (
    <main className="screen over session open" style={lineStyle(color)}>
      <header className="top"><IconButton icon={XIcon} label={t('close')} onClick={() => setAsk('leave')} /><h1>{t('exam.grade')}</h1><span className="ib" aria-hidden /></header>
      {next ? <><div className="ask-side"><small>{t('of', { n: mine.length - mine.filter((x) => d.scores[x.id] === undefined).length + 1, m: mine.length })}</small><div className="prompt md"><Text q={next} src={next.prompt} /></div></div>
        <div className="solution" key={next.id} tabIndex={-1} role="region" aria-label={t('session.solution')}><Given reply={d.replies[next.id] ?? null} code={kindOf(next) === 'code'} /><div className="md body"><Text q={next} src={next.answer} />{readExtra(next.extra).note && <div className="why"><Text q={next} src={readExtra(next.extra).note!} /></div>}</div></div>
        <div className="votes three" role="group" aria-label={t('exam.gradeHow')}>{([[0, 'v1'], [0.5, 'v2'], [1, 'v3']] as const).map(([s, c]) => <button key={s} type="button" className={c} onClick={() => score(s)}><b>{t(`score.${s}`)}</b></button>)}</div></>
        : codes(qs, d).length ? <div className="ask-side" role="status"><div className="prompt">{t('code.judging')}</div><p>{t('exam.codes', { n: codes(qs, d).length })}</p></div> : <div className="ask-side"><Button className="show" onClick={() => void finish(d)}>{t('exam.see')}</Button></div>}
      {leave}
    </main>);
  const last = d.pos === qs.length - 1;
  return (
    <main className="screen over session exam" style={lineStyle(q.color)}>
      <header className="top"><IconButton icon={XIcon} label={t('close')} onClick={() => setAsk('leave')} /><h1 aria-live="polite">{t('of', { n: d.pos + 1, m: qs.length })}</h1>{d.ends ? <Timer ends={d.ends} onEnd={() => { say(t('exam.timeUp')); hand(); }} /> : <span className="ib" aria-hidden />}</header>
      <div className="ride" role="progressbar" aria-label={t('exam.answered')} aria-valuenow={done} aria-valuemax={qs.length}><i style={{ width: `${(done / qs.length) * 100}%` }} /><b style={{ left: `${(done / qs.length) * 100}%` }} /></div>
      <div className="ask-side"><small>{q.topic}</small><div className="prompt md"><Text q={q} src={q.prompt} /></div><Answer key={q.id} q={q} seed={d.id} reply={d.replies[q.id] ?? null} onReply={reply} /></div>
      <div className="foot nav"><IconButton icon={CaretLeftIcon} label={t('exam.prev')} disabled={!d.pos} onClick={() => go(d.pos - 1)} />
        <Button className="show" onClick={() => (last ? setAsk('end') : go(d.pos + 1))}>{last ? t('exam.hand') : blank(d.replies[q.id]) ? t('exam.skip') : t('exam.next')}</Button>
        {last ? <span className="ib" aria-hidden /> : <IconButton icon={CheckIcon} label={t('exam.hand')} onClick={() => setAsk('end')} />}</div>
      {ask === 'end' && <Sheet title={t('exam.hand')} onClose={() => setAsk(null)}>
        <p className="p">{done === qs.length ? t('exam.allDone') : t('exam.missing', { n: qs.length - done })}</p>
        <div className="grid-n">{qs.map((x, i) => <button key={x.id} type="button" className={blank(d.replies[x.id]) ? undefined : 'on'} aria-label={t(blank(d.replies[x.id]) ? 'exam.nEmpty' : 'exam.nDone', { n: i + 1 })} onClick={() => { setAsk(null); go(i); }}>{i + 1}</button>)}</div>
        <p style={{ marginTop: 20 }}><Button kind="primary" className="wide" onClick={hand}>{t('exam.handNow')}</Button></p></Sheet>}
      {leave}
    </main>
  );
}

/** Le risposte aperte si possono far correggere dall'AI: il voto cambia solo se la persona lo accetta. */
export const GradeItem = ({ ids }: { ids: string[] }) => <button type="button" className="item grade-item" onClick={() => open({ name: 'fill', kind: 'grade', reviews: ids })}><SparkleIcon size={24} weight="bold" aria-hidden /><span>{t('grade')}<small>{t('grade.hint', { n: ids.length })}</small></span><CaretRightIcon size={20} weight="bold" aria-hidden /></button>;
export const GradeNote = ({ g }: { g: { good: string; missing: string } }) => <div className="why"><small>{t('grade.said')}</small>{g.good && <p>{plain(g.good)}</p>}{g.missing && <p>{plain(g.missing)}</p>}</div>;
export const percent = (x: number): string => `${Math.round(x * 100)}%`;
export function ExamResult({ id }: { id: string }) {
  const r = useLive(() => examResult(app.a, id), [id]);
  const mine = useLive(async () => { const l = (await examResult(app.a, id))?.list ?? []; return { open: await openAnswers(app.a, l.map((x) => x.review)), notes: new Map((await gradesOf(app.a, l.map((x) => x.q.id))).flatMap((g) => [[g.review, g], [g.newer, g]] as const)) }; }, [id]);
  useHeader(r?.color);
  if (!r) return <main className="screen over"><Top onBack={close} />{r === null && <div className="scroll"><p className="p">{t('exam.gone')}</p></div>}</main>;
  const graded = r.list.filter((x) => x.score === 1 && mine?.notes.has(x.review));
  const wrong = r.list.filter((x) => x.score < 1), right = r.list.length - wrong.length;
  return (
    <main className="screen over" style={lineStyle(r.color)}><div className="scroll flat">
      <header className="chead"><Top onBack={close} title={<small>{r.course}, {ago(r.at)}</small>} /><b className="huge">{percent(r.score)}</b><p>{t('exam.result', { n: right, m: r.list.length })}</p>
        {wrong.length > 0 && <Button className="go wide" icon={PlayIcon} onClick={() => open({ name: 'session', size: wrong.length, ids: wrong.map((x) => x.q.id) })}>{t('exam.redo', { n: wrong.length })}</Button>}</header>
      <div className="pad">
        {!!mine?.open.length && <GradeItem ids={mine.open} />}
        {r.topics.length > 1 && <><h2 className="sec-h">{t('exam.byTopic')}</h2><ul className="meters">{r.topics.map((x) => <li key={x.id}><span>{x.name}<b>{percent(x.score)}</b></span><i aria-hidden><u style={{ width: percent(x.score) }} /></i></li>)}</ul></>}
        <h2 className="sec-h">{wrong.length || r.score < 1 ? t('exam.wrong') : t('exam.perfect')}</h2>
        {[...wrong, ...graded].map(({ q, score, answer, review }) => <article key={q.id} className="card"><small>{q.topic}</small><h2>{plain(q.prompt)}</h2>
          <dl><dt>{t('session.wrote')}</dt><dd>{answer ? kindOf(q) === 'code' ? <pre className="mine" tabIndex={0}>{answer}</pre> : plain(answer) : t('exam.blank')}{score === 0.5 && ` (${t('score.0.5').toLowerCase()})`}</dd><dt>{t('session.solution')}</dt></dl><div className="md"><Text q={q} src={q.answer} /></div>{mine?.notes.has(review) && <GradeNote g={mine.notes.get(review)!} />}
          <Button kind="ghost" icon={CaretRightIcon} onClick={() => open({ name: 'note', id: q.note_id, at: spot(q) })}>{t('q.toNote')}</Button></article>)}
        <p className="p">{t('exam.after')}</p>
      </div></div></main>
  );
}
/** In Oggi, finché c'è un esame lasciato a metà. */
export function ExamPlace() {
  const d = useLive(examDraft, []);
  return d ? <button type="button" className="place to-exam" style={lineStyle('violet')} onClick={() => open({ name: 'exam' })}><i><ExamIcon size={24} weight="fill" /></i><span><b>{t('exam.resume')}</b><small>{d.name}, {t('exam.answeredN', { n: Object.keys(d.replies).length, m: d.ids.length })}</small></span><CaretRightIcon size={20} weight="bold" aria-hidden /></button> : null;
}
