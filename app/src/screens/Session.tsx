import { ArrowCounterClockwiseIcon, CaretRightIcon, PencilSimpleIcon, XIcon } from '@phosphor-icons/react';
import { plain, preview, SOON, type Asked, type Vote } from '@nodario/core';
import { useEffect, useRef, useState } from 'react';
import { app, close, open, say, useLive } from '../app';
import { t } from '../i18n';
import { Markdown } from '../Markdown';
import { spot, until, useHeader, VOTES } from '../study';
import { Button, cx, IconButton, lineStyle } from '../ui';
import { QuestionSheet } from './StudySheets';

interface Step { q: Asked; again: boolean }
interface Done { step: Step; review: string; rating: Vote; answer: string; queue: Step[]; count: number }
/** Prima si risponde, poi si vede la soluzione. Ogni giudizio è già salvato: uscire a metà non perde nulla. */
export function Session({ size, course, topic, ahead }: { size: number; course?: string; topic?: string; ahead?: boolean }) {
  const [queue, setQueue] = useState<Step[] | null>(null), [total, setTotal] = useState(0), [count, setCount] = useState(0), [log, setLog] = useState<Done[]>([]);
  const [open_, setOpen] = useState(false), [edit, setEdit] = useState(false), [wrote, setWrote] = useState(''), [first, setFirst] = useState('');
  const started = useRef(Date.now()), field = useRef<HTMLTextAreaElement>(null), busy = useRef(false), sheet = useRef<HTMLDivElement>(null);
  const load = async (n: number, o: { ahead?: boolean } = { ahead }) => { const l = await app.a.study.session(n, { course, topic, ...o }); setLog([]); setCount(0); setTotal(l.length); setQueue(l.map((q) => ({ q, again: false }))); setOpen(false); started.current = Date.now(); };
  useEffect(() => { void load(size); }, []);
  const step = queue?.[0];
  // Se intanto la nota è stata corretta, si vede subito il testo nuovo.
  const now_ = useLive(async () => (step ? await app.a.study.question(step.q.id) : undefined), [step?.q.id]);
  const q = step && now_?.id === step.q.id ? { ...now_, color: now_.color || step.q.color, topic: now_.topic || step.q.topic, memory: step.q.memory } : step?.q;
  useHeader(q ? q.color : queue ? 'done' : undefined, q ? undefined : '#fff');
  const show = () => { setWrote(field.current?.value.trim() ?? ''); field.current?.blur(); setOpen(true); };
  useEffect(() => { if (open_) sheet.current?.focus({ preventScroll: true }); }, [open_]);
  const vote = async (rating: Vote) => {
    if (busy.current || !queue || !step) return;
    busy.current = true;
    app.p.haptic('light');
    try {
    const now = Date.now(), { review, memory } = await app.a.study.grade(step.q, rating, { answer: wrote, ms: Math.min(now - started.current, 600_000), mode: ahead ? 'ahead' : 'review' });
    const rest = queue.slice(1);
    // Ciò che non si sapeva torna tra poco, ma non subito: qualche domanda più in là, o in fondo.
    if (memory.due - now < SOON) rest.splice(Math.min(rest.length, 4), 0, { q: { ...step.q, memory }, again: true });
    setLog([...log, { step, review, rating, answer: wrote, queue, count }]);
    setCount(count + (step.again ? 0 : 1)); setQueue(rest); setOpen(false); setWrote(''); setFirst(''); started.current = Date.now();
    } catch (e) { console.warn('voto', (e as Error).message); say(t('saveError')); } finally { busy.current = false; }
  };
  const undo = async () => {
    const d = log.at(-1);
    if (!d || busy.current) return;
    busy.current = true;
    await app.a.study.ungrade(d.review);
    setLog(log.slice(0, -1)); setCount(d.count); setQueue(d.queue); setWrote(d.answer); setFirst(d.answer); setOpen(true); busy.current = false;
  };
  const refresh = async () => { setEdit(false); if (!queue || !q) return; const x = await app.a.study.question(q.id); setQueue(x && !x.suspended ? [{ ...queue[0]!, q: x }, ...queue.slice(1)] : queue.slice(1)); if (!x || x.suspended) setTotal((n) => n - (step!.again ? 0 : 1)); };
  if (!queue) return <main className="screen over session" />;
  if (!q) return <End log={log} course={course} topic={topic} more={(n) => void load(n, { ahead: false })} />;
  const next = preview(q.memory, Date.now()), done = total ? count / total : 0;
  return (
    <main className={cx('screen over session', open_ && 'open')} style={lineStyle(q.color)}>
      <header className="top"><IconButton icon={XIcon} label={t('close')} onClick={close} /><h1 aria-live="polite">{step!.again ? t('session.again') : t('of', { n: count + 1, m: total })}</h1><IconButton icon={ArrowCounterClockwiseIcon} label={t('session.undo')} disabled={!log.length} onClick={() => void undo()} /></header>
      <div className="ride" role="progressbar" aria-label={t('session.progress')} aria-valuenow={count} aria-valuemax={total}><i style={{ width: `${done * 100}%` }} /><b style={{ left: `${done * 100}%` }} /></div>
      <div className="ask-side">
        <small>{q.topic}</small>
        <div className="prompt md"><Markdown src={q.prompt} /></div>
        {!open_ && <textarea key={`${q.id}${log.length}`} ref={field} defaultValue={first} placeholder={t('session.write')} aria-label={t('session.write')} autoCapitalize="sentences" />}
      </div>
      {!open_ ? <div className="foot"><Button className="show wide" onClick={show}>{t('session.show')}</Button></div> : <>
        <div className="solution" ref={sheet} tabIndex={-1} aria-label={t('session.solution')} role="region">
          {wrote && <p className="wrote"><b>{t('session.wrote')}</b> {wrote}</p>}
          <div className="md body"><Markdown src={q.answer} /></div>
          <button type="button" className="from" onClick={() => open({ name: 'note', id: q.note_id, at: spot(q) })}><span><b>{t('session.from', { name: q.note_title })}</b>{q.passage?.quote && <q>{plain(q.passage.quote).slice(0, 180)}</q>}</span><CaretRightIcon size={20} weight="bold" aria-hidden /></button>
          <Button kind="ghost" icon={PencilSimpleIcon} onClick={() => setEdit(true)}>{t('q.edit')}</Button>
        </div>
        <div className="votes" role="group" aria-label={t('session.vote')}>{VOTES.map(([v, k]) => <button key={v} type="button" className={`v${v}`} onClick={() => void vote(v)}><b>{t(k)}</b><small>{until(next[v] - Date.now())}</small></button>)}</div>
      </>}
      {edit && <QuestionSheet q={q} onClose={() => void refresh()} />}
    </main>
  );
}
function End({ log, course, topic, more }: { log: Done[]; course?: string; topic?: string; more: (n: number) => void }) {
  const left = useLive(async () => (await app.a.study.session(5, { course, topic })).length, []) ?? 0;
  const firsts = log.filter((d) => !d.step.again), knew = firsts.filter((d) => d.rating > 1).length, topics = [...new Set(firsts.map((d) => d.step.q.topic))];
  return (
    <main className="screen over session end">
      <header className="top"><IconButton icon={XIcon} label={t('close')} onClick={close} /><h1 /></header>
      <div className="ask-side">
        {firsts.length ? <><b className="huge">{firsts.length}</b><h2>{t('end.done', { n: firsts.length })}</h2><p>{knew === firsts.length ? t('end.all') : t('end.knew', { n: knew, m: firsts.length })}</p>{topics.length > 0 && <p>{t('end.topics', { list: topics.slice(0, 5).join(', ') })}</p>}</> : <h2>{t('end.nothing')}</h2>}
      </div>
      <div className="foot"><Button className="go wide" onClick={close}>{t('end.enough')}</Button>{left > 0 && <Button className="wide more" onClick={() => more(left)}>{t('today.more', { n: left })}</Button>}</div>
    </main>
  );
}
