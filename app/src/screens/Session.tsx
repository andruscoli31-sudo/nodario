import { ApproximateEqualsIcon, ArrowCounterClockwiseIcon, CaretRightIcon, CheckIcon, PencilSimpleIcon, SparkleIcon, XIcon } from '@phosphor-icons/react';
import { kindOf, mark, openAnswers, plain, preview, readExtra, replyText, SOON, type Asked, type Reply, type Vote } from '@nodario/core';
import { useEffect, useRef, useState } from 'react';
import { judge, type Verdict } from '../lab/judge';
import { Tests } from '../lab/Result';
import { stop } from '../lab/run';
import { app, close, open, say, useLive } from '../app';
import { t } from '../i18n';
import { spot, until, useHeader, VOTES } from '../study';
import { Button, cx, IconButton, lineStyle } from '../ui';
import { Answer, Given, Text } from './Answer';
import { AiTag } from './Bridge';
import { QuestionSheet } from './StudySheets';

interface Step { q: Asked; again: boolean }
interface Done { step: Step; review: string; rating: Vote; reply: Reply | null; queue: Step[]; count: number }
/** Prima si risponde, poi si vede la soluzione. Ogni giudizio è già salvato: uscire a metà non perde nulla. */
export function Session({ size, course, topic, ahead, ids }: { size: number; course?: string; topic?: string; ahead?: boolean; ids?: string[] }) {
  const [queue, setQueue] = useState<Step[] | null>(null), [total, setTotal] = useState(0), [count, setCount] = useState(0), [log, setLog] = useState<Done[]>([]);
  const [open_, setOpen] = useState(false), [edit, setEdit] = useState(false), [reply, setReply] = useState<Reply | null>(null), [verdict, setVerdict] = useState<Verdict | null>(null), [judging, setJudging] = useState(false);
  const started = useRef(Date.now()), busy = useRef(false), sheet = useRef<HTMLDivElement>(null);
  const load = async (n: number, o: { ahead?: boolean; ids?: string[] } = { ahead, ids }) => { const l = await app.a.study.session(n, { course, topic, ...o }); setLog([]); setCount(0); setTotal(l.length); setQueue(l.map((q) => ({ q, again: false }))); setOpen(false); started.current = Date.now(); };
  useEffect(() => { void load(size); }, []);
  const step = queue?.[0];
  // Se intanto la nota è stata corretta, si vede subito il testo nuovo.
  const now_ = useLive(async () => (step ? await app.a.study.question(step.q.id) : undefined), [step?.q.id]);
  const q = step && now_?.id === step.q.id ? { ...now_, color: now_.color || step.q.color, topic: now_.topic || step.q.topic, memory: step.q.memory } : step?.q;
  useHeader(q ? q.color : queue ? 'done' : undefined, q ? undefined : '#fff');
  const show = async () => {
    (document.activeElement as HTMLElement | null)?.blur();
    if (judging) { stop(); return; }
    // Il codice si giudica da sé: prima girano le sue prove, poi si vede la soluzione.
    if (q && kindOf(q) === 'code' && typeof reply === 'string') { setJudging(true); try { setVerdict(await judge(q, reply)); } catch (e) { console.warn('prove', (e as Error).message); setVerdict(null); } finally { setJudging(false); } }
    setOpen(true);
  };
  useEffect(() => { if (open_) sheet.current?.focus({ preventScroll: true }); }, [open_]);
  const vote = async (rating: Vote) => {
    if (busy.current || !queue || !step) return;
    busy.current = true;
    app.p.haptic('light');
    try {
    const now = Date.now(), { review, memory } = await app.a.study.grade(step.q, rating, { answer: replyText(reply), ms: Math.min(now - started.current, 600_000), mode: ahead ? 'ahead' : 'review' });
    const rest = queue.slice(1);
    // Ciò che non si sapeva torna tra poco, ma non subito: qualche domanda più in là, o in fondo.
    if (memory.due - now < SOON) rest.splice(Math.min(rest.length, 4), 0, { q: { ...step.q, memory }, again: true });
    setLog([...log, { step, review, rating, reply, queue, count }]);
    setCount(count + (step.again ? 0 : 1)); setQueue(rest); setOpen(false); setReply(null); setVerdict(null); started.current = Date.now();
    } catch (e) { console.warn('voto', (e as Error).message); say(t('saveError')); } finally { busy.current = false; }
  };
  const undo = async () => {
    const d = log.at(-1);
    if (!d || busy.current) return;
    busy.current = true;
    try { await app.a.study.ungrade(d.review); setLog(log.slice(0, -1)); setCount(d.count); setQueue(d.queue); setReply(d.reply); setVerdict(null); setOpen(true); }
    catch (e) { console.warn('annulla', (e as Error).message); say(t('saveError')); } finally { busy.current = false; }
  };
  const refresh = async () => { setEdit(false); if (!queue || !q) return; const x = await app.a.study.question(q.id); setQueue(x && !x.suspended ? [{ ...queue[0]!, q: x }, ...queue.slice(1)] : queue.slice(1)); if (!x || x.suspended) { setTotal((n) => n - (step!.again ? 0 : 1)); setOpen(false); setReply(null); setVerdict(null); started.current = Date.now(); } };
  if (!queue) return <main className="screen over session" />;
  if (!q) return <End log={log} course={course} topic={topic} more={(n) => void load(n, { ahead: false })} />;
  const kind = kindOf(q), seed = String(log.length), marked = open_ ? mark(q, reply) : null, extra = readExtra(q.extra), checked = kind === 'code' && verdict && !verdict.broken ? verdict : null, result = marked?.score ?? checked?.score, hint = result === undefined ? 0 : result === 1 ? 3 : result ? 2 : 1;
  const next = preview(q.memory, Date.now()), done = total ? count / total : 0;
  return (
    <main className={cx('screen over session', open_ && 'open')} style={lineStyle(q.color)}>
      <header className="top"><IconButton icon={XIcon} label={t('close')} onClick={close} /><h1 aria-live="polite">{step!.again ? t('session.again') : t('of', { n: count + 1, m: total })}</h1><IconButton icon={ArrowCounterClockwiseIcon} label={t('session.undo')} disabled={!log.length || judging} onClick={() => void undo()} /></header>
      <div className="ride" role="progressbar" aria-label={t('session.progress')} aria-valuenow={count} aria-valuemax={total}><i style={{ width: `${done * 100}%` }} /><b style={{ left: `${done * 100}%` }} /></div>
      <div className="ask-side">
        <small>{q.topic}</small>
        <div className="prompt md"><Text q={q} src={q.prompt} /></div>
        {!open_ && <Answer key={`${q.id}${log.length}${queue.length}`} q={q} seed={seed} reply={reply} onReply={(r) => { if (!judging) setReply(r); }} />}
      </div>
      {!open_ ? <div className="foot"><Button className="show wide" onClick={() => void show()}>{judging ? t('code.judging') : t(kind !== 'open' && reply ? 'session.check' : 'session.show')}</Button></div> : <>
        <div className="solution" ref={sheet} tabIndex={-1} aria-label={t('session.solution')} role="region">
          {result !== undefined && <p className={`outcome m${result * 2}`} role="status">{result === 1 ? <CheckIcon size={22} weight="bold" aria-hidden /> : result ? <ApproximateEqualsIcon size={22} weight="bold" aria-hidden /> : <XIcon size={22} weight="bold" aria-hidden />}{checked && checked.lines.length > 1 ? t('code.passed', { n: checked.lines.filter((x) => x.ok).length, m: checked.lines.length }) : t(`mark.${result}`)}</p>}
          {verdict?.broken && <p className="p">{t('code.broken')}</p>}{verdict && typeof reply === 'string' && <><Tests v={verdict} code={reply} />{result !== 1 && <Button className="wide" icon={PencilSimpleIcon} onClick={() => { setOpen(false); setVerdict(null); }}>{t('code.fix')}</Button>}</>}
          <Given reply={reply} parts={marked?.parts} code={kind === 'code'} />
          <div className="md body"><Text q={q} src={q.answer} />{extra.note && <div className="why"><Text q={q} src={extra.note} /></div>}</div>
          {!!q.verify && <AiTag why={q.verify === 2} onOk={() => void app.a.study.verified(q.id)} />}
          <button type="button" className="from" onClick={() => open({ name: 'note', id: q.note_id, at: spot(q) })}><span><b>{t('session.from', { name: q.note_title })}</b>{q.passage?.quote && <q>{plain(q.passage.quote).slice(0, 180)}</q>}</span><CaretRightIcon size={20} weight="bold" aria-hidden /></button>
          <Button kind="ghost" icon={PencilSimpleIcon} onClick={() => setEdit(true)}>{t('q.edit')}</Button>
        </div>
        <div className="votes" role="group" aria-label={t('session.vote')}>{VOTES.map(([v, k]) => <button key={v} type="button" className={cx(`v${v}`, v === hint && 'hint')} aria-describedby={v === hint ? 'hint' : undefined} onClick={() => void vote(v)}><b>{t(k)}</b><small>{until(next[v] - Date.now())}</small></button>)}{hint > 0 && <span id="hint" hidden>{t('session.hint')}</span>}</div>
      </>}
      {edit && <QuestionSheet q={q} onClose={() => void refresh()} />}
    </main>
  );
}
function End({ log, course, topic, more }: { log: Done[]; course?: string; topic?: string; more: (n: number) => void }) {
  const left = useLive(async () => (await app.a.study.session(5, { course, topic })).length, []) ?? 0;
  const firsts = log.filter((d) => !d.step.again), knew = firsts.filter((d) => d.rating > 1).length, topics = [...new Set(firsts.map((d) => d.step.q.topic))];
  const mine = useLive(() => openAnswers(app.a, log.map((d) => d.review)), []);
  return (
    <main className="screen over session end">
      <header className="top"><IconButton icon={XIcon} label={t('close')} onClick={close} /><h1 /></header>
      <div className="ask-side">
        {firsts.length ? <><b className="huge">{firsts.length}</b><h2>{t('end.done', { n: firsts.length })}</h2><p>{knew === firsts.length ? t('end.all') : t('end.knew', { n: knew, m: firsts.length })}</p>{topics.length > 0 && <p>{t('end.topics', { list: topics.slice(0, 5).join(', ') })}</p>}</> : <h2>{t('end.nothing')}</h2>}
      </div>
      <div className="foot">{!!mine?.length && <Button className="wide more" icon={SparkleIcon} onClick={() => open({ name: 'fill', kind: 'grade', reviews: mine })}>{t('grade')}</Button>}<Button className="go wide" onClick={close}>{t('end.enough')}</Button>{left > 0 && <Button className="wide more" onClick={() => more(left)}>{t('today.more', { n: left })}</Button>}</div>
    </main>
  );
}
