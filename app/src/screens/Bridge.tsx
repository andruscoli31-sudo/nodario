import { ArrowsClockwiseIcon, CaretDownIcon, CaretRightIcon, CheckIcon, ClipboardTextIcon, CopyIcon, FlagIcon, EyeIcon, EyeSlashIcon, LightbulbIcon, LockSimpleIcon, NotePencilIcon, PencilSimpleIcon, PlayIcon, PlugsConnectedIcon, QuestionIcon, ShapesIcon, ShareNetworkIcon, SignpostIcon, SparkleIcon, TextboxIcon, TicketIcon, WarningIcon, XIcon, type Icon } from '@phosphor-icons/react';
import { applyRequest, closeRequest, compose, dropBad, editProposal, fixPrompt, fence, gapped, gaps, gapsOf, groupBy, ignoreGap, importReply, KINDS, langOf, markCopied, markFixing, outcome, parseSteps, plain, planRequest, promptOf, proposals, request, requests, saveRequest, stuck, setProposals, undoRequest, unfence, uuid, waiting, WANT, type Draft, type Gap, type GapKind, type Kind, type Lang3, type Level, type Proposal, type Request, type RequestKind, type TopicState, type Want } from '@nodario/core';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { aiError } from '../ai';
import { app, close, open, say, stack, useBack, useLive, type View } from '../app';
import { ago, langCode, t } from '../i18n';
import { sound } from '../lab/judge';
import { Markdown } from '../Markdown';
import { examIn, Stop, useHeader } from '../study';
import { Button, cx, IconButton, lineStyle, Sheet, Top } from '../ui';
import { TextSheet } from './Sheets';
import { QuestionSheet } from './StudySheets';

const ICON: Record<GapKind, Icon> = { no_topics: SignpostIcon, no_notes: NotePencilIcon, no_questions: QuestionIcon, parts: TextboxIcon, one_kind: ShapesIcon, check: WarningIcon, no_why: LightbulbIcon, hard: ArrowsClockwiseIcon };
/** Di queste lacune conta il tipo, non l'argomento: riguardano domande sparse in tutto il corso. */
const wide = (g: Gap) => !g.topic_id && g.kind !== 'no_topics';
const gapTitle = (g: Gap) => (wide(g) ? t(`gap.${g.kind}.title`) : g.title);
const gapText = (g: Gap) => (g.kind === 'parts' && !g.n ? t('gap.parts.notes', { n: g.notes.length }) : g.kind === 'one_kind' ? t('gap.one_kind', { kind: t(`kindq.${g.only ?? 'open'}`).toLowerCase() }) : t(`gap.${g.kind}`, { n: g.n }));
/** «Colma» porta dove quella lacuna si colma davvero: dall'AI, da una richiesta già partita, o a mano se c'è qualcosa di privato. */
function fill(g: Gap, busy?: string): void {
  if (busy) open({ name: 'request', id: busy });
  else if (g.kind === 'check') open({ name: 'check' });
  else if (g.locked) { if (g.topic_id) open({ name: 'topic', id: g.topic_id }); say(t('gap.locked')); }
  else open({ name: 'fill', kind: 'gaps', course: g.course_id, keys: [g.key] });
}
const GapRow = ({ g, busy, first, last, picked, onPick, children }: { g: Gap; busy?: string; first: boolean; last: boolean; picked?: boolean; onPick?: () => void; children?: ReactNode }) => {
  const I = g.locked ? LockSimpleIcon : ICON[g.kind], text = <span>{gapTitle(g)}<small>{busy ? t('gap.waiting') : gapText(g)}</small></span>, dot = <i aria-hidden>{picked ? <CheckIcon size={19} weight="bold" /> : <I size={19} weight="bold" />}</i>;
  return <div className={cx('gap', picked && 'pick', first && 'first', last && 'last')}>{onPick ? <button type="button" className="gap-main" aria-pressed={picked} onClick={onPick}>{dot}{text}</button> : <>{dot}{text}</>}{children}</div>;
};
const load = async (course: string) => ({ ...(await gaps(app.a, course)), busy: await waiting(app.a, course) });

/** Nel corso: le tre cose più importanti che mancano, e basta. */
export function GapBox({ course }: { course: string }) {
  const d = useLive(() => load(course), [course]);
  if (!d?.open.length) return null;
  const top = d.open.slice(0, 3);
  return <div className="pad"><section className="gapbox"><h2>{t('gaps')}</h2>
    {top.map((g, i) => { const busy = d.busy.get(g.key); return <GapRow key={g.key} g={g} busy={busy} first={!i} last={i === top.length - 1}><button type="button" className="fill" aria-label={`${t(busy ? 'gap.resume' : 'gap.fill')}: ${gapTitle(g)}`} onClick={() => fill(g, busy)}>{t(busy ? 'gap.resume' : g.kind === 'check' ? 'gap.look' : 'gap.fill')}</button></GapRow>; })}
    <Button kind="ghost" className="wide" onClick={() => open({ name: 'gaps', course })}>{d.open.length > 3 ? t('gaps.all', { n: d.open.length }) : t('gaps.pick')}</Button>
  </section></div>;
}

export function Gaps({ course }: { course: string }) {
  const d = useLive(async () => { const c = await app.a.study.course(course); return c && !c.deleted_at ? { c, ...(await load(course)), past: (await Promise.all((await requests(app.a, { course })).filter((r) => r.status !== 'closed').map(async (r) => ({ r, o: await outcome(app.a, r.id) })))).filter((x) => x.o.topics.length || x.o.remarks || x.o.projects.length) } : null; }, [course]);
  const [on, setOn] = useState<string[]>([]), [off, setOff] = useState(false);
  useHeader(d ? d.c.color : undefined);
  if (!d) return <main className="screen over"><Top onBack={close} />{d === null && <div className="scroll"><p className="p">{t('course.gone')}</p></div>}</main>;
  const { c, open: list, ignored, busy, past } = d, able = (g: Gap) => !g.locked && g.kind !== 'check' && !busy.has(g.key), chosen = list.filter((g) => on.includes(g.key) && able(g));
  const skip = (g: Gap) => { void ignoreGap(app.a, g.key); setOn(on.filter((k) => k !== g.key)); say(t('gap.ignored'), t('undo'), () => void ignoreGap(app.a, g.key, false)); };
  return (
    <main className="screen over" style={lineStyle(c.color)}>
      <div className="scroll flat"><header className="chead small"><Top onBack={close} title={<small>{c.name}</small>} /><h1>{t('gaps')}</h1><p>{list.length ? t('gaps.text') : t('gaps.none')}</p></header>
        <div className="pad">
          {([1, 2, 3] as const).map((level) => { const l = list.filter((g) => g.level === level); return l.length > 0 && <section key={level}><h2 className="gap-h">{t(`gaps.${level}`)}{level === 1 && !!c.exam_at && c.exam_at > Date.now() && <small>{examIn(c.exam_at).toLowerCase()}</small>}</h2>
            {l.map((g, i) => <GapRow key={g.key} g={g} busy={busy.get(g.key)} first={!i} last={i === l.length - 1} picked={on.includes(g.key) && able(g)} onPick={() => (able(g) ? setOn(on.includes(g.key) ? on.filter((k) => k !== g.key) : [...on, g.key]) : fill(g, busy.get(g.key)))}><IconButton icon={EyeSlashIcon} label={t('gap.ignore', { name: gapTitle(g) })} onClick={() => skip(g)} /></GapRow>)}</section>; })}
          {ignored.length > 0 && <><Button kind="ghost" icon={EyeSlashIcon} aria-expanded={off} onClick={() => setOff(!off)}>{t('gaps.ignored', { n: ignored.length })}</Button>{off && ignored.map((g) => <div key={g.key} className="item"><span>{gapTitle(g)}<small>{gapText(g)}</small></span><IconButton icon={EyeIcon} label={t('gap.back', { name: gapTitle(g) })} onClick={() => void ignoreGap(app.a, g.key, false)} /></div>)}</>}
          {past.length > 0 && <><h2 className="sec-h">{t('gaps.past')}</h2>{past.slice(0, 12).map(({ r, o }) => <button key={r.id} type="button" className="item" onClick={() => open({ name: 'request', id: r.id, step: 'end' })}><span>{o.topics.map((x) => x.name).join(', ') || o.projects.map((x) => x.name).join(', ') || t('remarks')}<small>{ago(r.created_at)}, {tally(o)}</small></span><CaretRightIcon size={20} weight="bold" aria-hidden /></button>)}</>}
        </div></div>
      {list.length > 0 && <div className="footbar"><Button className="main" disabled={!chosen.length} onClick={() => { open({ name: 'fill', kind: 'gaps', course, keys: chosen.map((g) => g.key) }); setOn([]); }}>{chosen.length ? t('gaps.fillN', { n: chosen.length }) : t('gaps.choose')}</Button></div>}
    </main>
  );
}
const tally = (o: { topics?: unknown; notes: number; questions: number; explained: number; made?: number; remarks?: number; grades?: number; projects?: unknown[] }): string => [!!o.projects?.length && t('n.projects', { n: o.projects.length }), o.made && t('n.topics', { n: o.made }), o.notes && t('n.notes', { n: o.notes }), o.questions && t('n.questions', { n: o.questions }), o.explained && t('n.whys', { n: o.explained }), o.remarks && t('n.remarks', { n: o.remarks }), o.grades && t('n.grades', { n: o.grades })].filter(Boolean).join(', ');

// ---------- il percorso: Scegli, Copia, Incolla, Controlla
const STEPS = ['choose', 'copy', 'paste', 'check'] as const;
export const Trip = ({ at }: { at: number }) => <ol className="trip" aria-label={t('trip', { name: t(`trip.${STEPS[at]}`), n: at + 1 })}><u style={{ width: `${at * 25}%` }} aria-hidden />{STEPS.map((x, i) => <li key={x} className={i < at ? 'done' : i === at ? 'now' : undefined} aria-hidden><i>{i < at && <CheckIcon size={16} weight="bold" />}</i>{t(`trip.${x}`)}</li>)}</ol>;
const Chips = <T extends string | number>({ label, hint, all, on, name, onTap, many }: { label: string; hint?: string; all: readonly T[]; on: readonly T[]; name: (x: T) => string; onTap: (x: T) => void; many?: boolean }) => (
  <div className="opt" role={many ? 'group' : 'radiogroup'} aria-label={label}><b>{label}{hint && <small>{hint}</small>}</b><div>{all.map((x) => <button key={x} type="button" className={cx('chip text', on.includes(x) && 'on')} {...(many ? { 'aria-pressed': on.includes(x) } : { role: 'radio', 'aria-checked': on.includes(x) })} onClick={() => onTap(x)}>{name(x)}</button>)}</div></div>
);
export const copyText = async (text: string): Promise<boolean> => { try { await navigator.clipboard.writeText(text); app.p.haptic('light'); return true; } catch { say(t('copy.fail')); return false; } };
/** Codice nelle note: solo allora ha senso proporre domande di codice. */
const hasCode = (body: string | null | undefined) => [...(body ?? '').matchAll(/^\s*(?:`{3,}|~{3,})([\w+-]+)/gm)].some((m) => !!langOf(m[1]));
const swap = (v: View) => stack.set([...stack.value.slice(0, -1), v]);
export const LANGS: Record<Lang3, string> = { it: 'Italiano', en: 'English', zh: '中文' };
export interface FillProps { kind: RequestKind; course?: string; keys?: string[]; topic?: string; notes?: string[]; text?: string; reviews?: string[] }

/** Prepara il prompt. Finché non si copia non resta traccia di nulla. */
export function Fill(o: FillProps) {
  const id = useRef(uuid()).current, [want, setWant] = useState<Want | null>(null), [read, setRead] = useState(false), [busy, setBusy] = useState(false);
  const ai = useLive(() => app.ai.config().then((c) => c.on), []) ?? false;
  const [wish, setWish] = useState('');
  useEffect(() => { void (async () => {
    const w = { ...WANT, lang: langCode(), ...(await app.a.setting<Partial<Want>>('want', {})) };
    // Finché la persona non sceglie, le domande di codice ci sono solo dove le note contengono codice.
    const said = await app.a.setting<boolean | null>('want_code', null), code = said ?? (!!o.course && (await app.a.db.query<{ body: string }>(`SELECT n.body FROM notes n JOIN topic_notes tn ON tn.note_id = n.id AND tn.deleted_at IS NULL JOIN topics x ON x.id = tn.topic_id WHERE x.course_id = ? AND n.deleted_at IS NULL AND (n.body LIKE '%\`\`\`%' OR n.body LIKE '%~~~%')`, [o.course])).some((n) => hasCode(n.body)));
    setWant({ ...w, kinds: KINDS.filter((k) => (k === 'code' ? code : w.kinds.includes(k))) });
  })(); }, []);
  const make = async () => {
    if (!want) return null;
    const c = o.course ? await app.a.study.course(o.course) : undefined, x = o.topic ? await app.a.study.topic(o.topic) : undefined, all = o.course && o.keys?.length ? (await gaps(app.a, o.course)).open : [];
    const more = await Promise.all((o.keys ?? []).filter((k) => k.startsWith('more:')).map(async (k): Promise<Gap> => { const tp = (await app.a.study.topic(k.slice(5)))!, notes = (await app.a.study.topicNotes(tp.id)).map((n) => n.id); return { key: k, kind: notes.length ? 'no_questions' : 'no_notes', level: 2, course_id: tp.course_id, topic_id: tp.id, title: tp.name, n: notes.length, notes, parts: {}, questions: [], locked: false }; }));
    const chosen = [...all.filter((g) => o.keys!.includes(g.key)), ...more], payload = await planRequest(app.a, { ...o, ...(o.kind === 'project' ? { text: wish.trim() || undefined } : {}), course: o.course ?? null, want, gaps: chosen } as never);
    return { c, x, chosen, payload, text: payload.rounds.length ? await promptOf(app.a, { id, kind: o.kind, course_id: o.course ?? null, payload }, 0) : '' };
  }, d = useLive(make, [want, wish]);
  useHeader(d ? d.c?.color ?? 'blue' : undefined);
  const seen = useRef(d); if (d) seen.current = d;
  if (!seen.current || !want) return <main className="screen over"><Top onBack={close} /></main>;
  const { c, x, chosen, payload, text } = seen.current, set = (p: Partial<Want>) => { const w = { ...want, ...p }; setWant(w); void app.a.setSetting('want', { ...w, kinds: w.kinds.filter((k) => k !== 'code') }); if (p.kinds) void app.a.setSetting('want_code', p.kinds.includes('code')); };
  const quiz = o.kind === 'gaps' && payload.rounds.some((r) => r.topics.length), names = chosen.map(gapTitle), title = o.kind === 'gaps' ? names[0] ?? t('gap.fill') : o.kind === 'grade' ? t('grade') : x?.name ?? c?.name ?? '';
  const start = async (p = payload): Promise<void> => { await saveRequest(app.a, { id, kind: o.kind, course: o.course ?? null, payload: p }); if (o.kind === 'explain') await app.a.setSetting(`explain:${o.topic}`, null); };
  // Il desiderio appena scritto può non essere ancora nel testo mostrato: si rifà prima di copiarlo.
  const go = async (send: (text: string) => Promise<boolean>) => { if (busy) return; setBusy(true); try { const x = o.kind === 'project' ? await make() ?? { text, payload } : { text, payload }; if (!(await send(x.text))) return; await start(x.payload); await markCopied(app.a, id, 0); swap({ name: 'request', id }); } catch (e) { console.warn('richiesta', (e as Error).message); say(t('saveError')); } finally { setBusy(false); } };
  const here = async () => { if (busy) return; setBusy(true); try { await start(o.kind === 'project' ? (await make())?.payload : undefined); swap({ name: 'request', id, step: 'run' }); } finally { setBusy(false); } };
  return (
    <main className="screen over" style={lineStyle(c?.color ?? 'blue')}>
      <div className="scroll flat"><header className="chead small"><Top onBack={close} title={<small>{o.kind === 'gaps' ? t('gap.fill') : o.kind === 'grade' ? t('ai') : t(o.kind === 'explain' ? 'explain' : o.kind === 'project' ? 'project.new' : 'checkNotes')}</small>} /><h1>{title}</h1>{names.length > 1 && <p>{t('fill.and', { list: names.slice(1, 4).join(', ') + (names.length > 4 ? '…' : '') })}</p>}<Trip at={0} /></header>
        <div className="pad">
          {o.kind === 'project' && <label className="field"><span>{t('project.wish')}</span><textarea className="input" value={wish} placeholder={t('project.wishPh')} autoCapitalize="sentences" onChange={(e) => setWish(e.target.value)} /><small>{t('project.wishHint')}</small></label>}
          {quiz && <><Chips label={t('want.count')} hint={t('want.each')} all={[5, 10, 15, 20]} on={[want.count]} name={String} onTap={(count) => set({ count })} />
            <Chips many label={t('want.kinds')} all={KINDS} on={want.kinds} name={(k: Kind) => t(`kindq.${k}`)} onTap={(k) => { const l = want.kinds.includes(k) ? want.kinds.filter((y) => y !== k) : KINDS.filter((y) => y === k || want.kinds.includes(y)); if (l.length) set({ kinds: l }); }} />
            <Chips label={t('want.level')} all={['base', 'mid', 'exam'] as const} on={[want.level]} name={(l: Level) => t(`want.${l}`)} onTap={(level) => set({ level })} /></>}
          <Chips label={t('want.lang')} all={['it', 'en', 'zh'] as const} on={[want.lang]} name={(l: Lang3) => LANGS[l]} onTap={(l) => set({ lang: l })} />
          {text ? <section className="pticket"><header><TicketIcon size={22} weight="bold" aria-hidden />{t('prompt')}<small>{payload.rounds.length > 1 ? t('prompt.rounds', { n: payload.rounds.length }) : t('prompt.words', { n: Math.max(100, Math.round(text.length / 600) * 100) })}</small></header><pre aria-hidden>{text.slice(0, 420)}</pre><Button kind="ghost" onClick={() => setRead(true)}>{t('prompt.read')}</Button></section> : <p className="p">{t(payload.hidden ? 'prompt.private' : 'prompt.empty')}</p>}
          {payload.hidden > 0 && !!text && <p className="safe-line"><LockSimpleIcon size={20} weight="bold" aria-hidden /><span>{t('prompt.hidden', { n: payload.hidden })}</span></p>}
          {ai && !!text && <p style={{ marginTop: 12 }}><Button className="wide" icon={PlugsConnectedIcon} disabled={busy} onClick={() => void here()}>{t('here')}</Button></p>}
        </div></div>
      <div className="footbar"><Button aria-label={t('share')} icon={ShareNetworkIcon} disabled={!text || busy} onClick={() => void go(async (text) => { await app.p.shareText(t('prompt'), text); return true; })} /><Button className="main" icon={CopyIcon} disabled={!text || busy} onClick={() => void go(copyText)}>{t('prompt.copy')}</Button></div>
      {read && <Sheet title={t('prompt')} onClose={() => setRead(false)} tall><pre className="full" tabIndex={0}>{text}</pre></Sheet>}
    </main>
  );
}

/** Nome di un giro: di quali argomenti parla, e quale parte se la nota è divisa. */
const useRounds = (r: Request | null | undefined) => useLive(async () => (r ? Promise.all(r.payload.rounds.map(async (x) => (x.invent ? t('round.invent') : x.replies.length ? t('round.replies', { n: x.replies.length }) : x.questions.length ? t(x.hard ? 'round.hard' : 'round.why', { n: x.questions.length }) : (await Promise.all(x.topics.map(async (y) => `${(await app.a.study.topic(y.id))?.name ?? '?'}${y.part ? `, ${t('round.part', { n: y.part[0], m: y.part[1] })}` : ''}`))).join(' + ')))) : []), [r?.id, r?.payload.rounds.length]) ?? [];

export type RequestStep = 'paste' | 'check' | 'end' | 'run';
export function RequestView({ id, step: first }: { id: string; step?: RequestStep }) {
  const d = useLive(async () => { const r = await request(app.a, id); return r ? { r, c: r.course_id ? await app.a.study.course(r.course_id) : undefined, list: await proposals(app.a, id), out: await outcome(app.a, id) } : null; }, [id]);
  const [step, setStep] = useState<RequestStep | null>(first ?? null), color = d?.c?.color ?? d?.list.find((p) => p.question)?.question?.color ?? 'blue';
  // Riaprendola si riparte da dove si era: se è arrivato tutto si controlla, altrimenti si aspetta la risposta.
  const now = step ?? (d ? (d.r.payload.rounds.every((x) => x.state === 'done') ? 'check' : 'paste') : null);
  useHeader(d ? color : undefined);
  if (!d || !now) return <main className="screen over"><Top onBack={close} />{d === null && <div className="scroll"><p className="p">{t('request.gone')}</p></div>}</main>;
  return now === 'end' ? <Arrival r={d.r} out={d.out} color={color} course={d.c?.name} /> : now === 'check' ? <CheckStep r={d.r} list={d.list} color={color} onPaste={() => setStep('paste')} onEnd={() => setStep('end')} /> : <PasteStep r={d.r} list={d.list} color={color} auto={now === 'run'} onCheck={() => setStep('check')} />;
}

function PasteStep({ r, list, color, auto, onCheck }: { r: Request; list: Proposal[]; color: string; auto: boolean; onCheck: () => void }) {
  const names = useRounds(r), { rounds } = r.payload, left = rounds.filter((x) => x.state !== 'done').length, next = rounds.findIndex((x) => x.state === 'copied') >= 0 ? rounds.findIndex((x) => x.state === 'copied') : rounds.findIndex((x) => x.state === 'todo');
  const [hand, setHand] = useState(false), [busy, setBusy] = useState(false), [run, setRun] = useState<string | null>(auto ? '' : null), ai = useLive(() => app.ai.config().then((c) => c.on), []) ?? false, started = useRef(false), news = list.filter((p) => p.status === 'pending' && p.kind !== 'feedback').length;
  const again = async (n: number) => { try { if (await copyText(await promptOf(app.a, r, n))) { await markCopied(app.a, r.id, n); say(t('prompt.copied')); } } catch { say(t('gap.locked')); } };
  const read = async (text: string): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    try {
      const got = await importReply(app.a, r.id, text);
      if (got.status === 'none') { say(t('reply.none')); return false; }
      if (got.status === 'prompt') { say(t('reply.prompt')); return false; }
      if (got.status === 'other') { if (got.other) say(t('reply.other'), t('open'), () => swap({ name: 'request', id: got.other! })); else say(t('reply.unknown')); return false; }
      app.p.haptic('success');
      if (!got.added && got.again) say(t('reply.again')); else say(t('reply.got', { n: got.added }));
      const now = await request(app.a, r.id);
      if (now?.payload.rounds.every((x) => x.state === 'done')) onCheck();
      return true;
    } catch (e) { console.warn('risposta', (e as Error).message); say(t('saveError')); return false; } finally { setBusy(false); }
  };
  const paste = async () => { const text = await app.p.pasted(); if (text?.trim()) { if (!(await read(text))) return; } else setHand(true); };
  const here = async () => { setRun(''); try { await app.ai.fill(r.id, (n, of) => setRun(of > 1 ? t('here.step', { n: n + 1, m: of }) : '')); app.p.haptic('success'); onCheck(); } catch (e) { say(aiError(e)); } finally { setRun(null); } };
  useEffect(() => { if (auto && !started.current) { started.current = true; void here(); } }, []);
  const drop = () => { void closeRequest(app.a, r.id); close(); say(t('request.dropped'), t('undo'), () => void closeRequest(app.a, r.id, false)); };
  return (
    <main className="screen over" style={lineStyle(color)}>
      <div className="scroll flat"><header className="chead small"><Top onBack={close} /><h1>{run === null ? t('paste.title') : t('here.title')}</h1><p>{run === null ? t('paste.text') : t('here.text')}</p><Trip at={2} /></header>
        <div className="pad">
          {(rounds.length > 1 || run !== null) && <><h2 className="gap-h">{rounds.length > 1 ? t('paste.rounds', { n: rounds.length }) : names[0]}</h2>{rounds.length > 1 && <ol className="legs">{rounds.map((x, i) => <li key={i} className={x.state === 'done' ? 'ok' : i === next ? 'now' : undefined}><i aria-hidden>{x.state === 'done' ? <CheckIcon size={20} weight="bold" /> : i + 1}</i><span>{names[i]}<small>{x.state === 'done' ? t('round.arrived', { n: x.arrived ?? 0 }) : t(`round.${x.state}`)}</small></span>{run === null && <IconButton icon={CopyIcon} label={t('round.copy', { n: i + 1 })} onClick={() => void again(i)} />}</li>)}</ol>}</>}
          {run !== null ? <div className="paste busy" role="status"><i><SparkleIcon size={32} weight="bold" /></i><b>{run || t('here.wait')}</b><small>{t('here.leave')}</small></div>
            : <><button type="button" className="paste" disabled={busy} onClick={() => void paste()}><i aria-hidden><ClipboardTextIcon size={32} weight="bold" /></i><b>{t('paste')}</b><small>{t('paste.hint')}</small></button>
              <div className="row-btns center"><Button kind="ghost" onClick={() => setHand(true)}>{t('paste.hand')}</Button>{rounds.length === 1 && <Button kind="ghost" icon={CopyIcon} onClick={() => void again(0)}>{t('prompt.again')}</Button>}{ai && <Button kind="ghost" icon={PlugsConnectedIcon} onClick={() => void here()}>{t('here')}</Button>}</div>
              <p className="safe-line center">{t('paste.wait')}</p></>}
          {run === null && <Button kind="ghost" className="wide danger" onClick={drop}>{t('request.drop')}</Button>}
        </div></div>
      {run === null && (news > 0 || !left) && <div className="footbar"><Button className="main" onClick={onCheck}>{t('paste.check', { n: news })}</Button></div>}
      {hand && <HandSheet onClose={() => setHand(false)} onRead={read} />}
    </main>
  );
}
export const HandSheet = ({ onClose, onRead }: { onClose: () => void; onRead: (text: string) => Promise<boolean> }) => {
  const box = useRef<HTMLTextAreaElement>(null), [any, setAny] = useState(false);
  return <Sheet title={t('paste')} onClose={onClose}><p className="p">{t('paste.handText')}</p><textarea ref={box} className="input reply" autoFocus aria-label={t('paste')} placeholder={t('paste.handPh')} autoCapitalize="none" spellCheck={false} onChange={(e) => setAny(!!e.target.value.trim())} /><p style={{ marginTop: 16 }}><Button kind="primary" className="wide" disabled={!any} onClick={() => void onRead(box.current!.value).then((ok) => { if (ok) onClose(); })}>{t('paste.read')}</Button></p></Sheet>;
};

// ---------- controllare
const answerOf = (d: Draft): ReactNode => (d.kind === 'order' ? <ol>{d.extra?.steps?.map((x, i) => <li key={i}>{plain(x)}</li>)}</ol> : d.kind === 'code' ? <div className="md"><Markdown src={fence(d.extra?.lang ?? '', unfence(d.answer))} files={[]} /></div> : d.kind === 'cloze' ? <p>{gapsOf(d.extra?.text ?? '').join(', ')}</p> : <p>{plain(d.answer)}</p>);
function Prop({ p, bad, onTap, onEdit }: { p: Proposal; bad?: boolean; onTap: () => void; onEdit: () => void }) {
  const on = p.status !== 'rejected' && !stuck(p), done = p.status === 'accepted', d = p.draft, name = p.kind === 'question' ? t(`kindq.${d!.kind}`) : t(`prop.${p.kind}`), title = d ? plain(d.kind === 'cloze' ? gapped(d.extra?.text ?? '') : d.prompt) : p.kind === 'explain' ? plain(p.question!.prompt) : p.kind === 'grade' ? plain(p.question!.prompt) : p.title ?? p.text ?? '';
  const editable = !done && ['question', 'study_note', 'explain', 'topic', 'project'].includes(p.kind);
  return <article className={cx('prop', !on && 'dim')}>
    <header><em className={p.kind === 'study_note' ? 'ai' : undefined}>{name}</em>{p.kind === 'grade' && <em className={`s${(p.score ?? 0) * 2}`}>{p.score === p.before ? t(`score.${p.score}`) : t('grade.from', { a: t(`score.${p.before}`).toLowerCase(), b: t(`score.${p.score}`).toLowerCase() })}</em>}
      {editable && <IconButton icon={PencilSimpleIcon} label={`${t('edit')}: ${title.slice(0, 60)}`} onClick={onEdit} />}
      {done ? <span className="tick on" role="img" aria-label={t('prop.added')}><CheckIcon size={18} weight="bold" /></span> : <button type="button" className="tap" role="checkbox" aria-checked={on} aria-label={title.slice(0, 80)} disabled={stuck(p)} onClick={onTap}><span className={cx('tick', on && 'on')} aria-hidden>{on && <CheckIcon size={18} weight="bold" />}</span></button>}</header>
    <h3>{title}</h3>
    {p.kind === 'project' && <>{p.body && <p>{p.body}</p>}<ol>{p.steps!.map((s, i) => <li key={i}>{s.text}{s.detail && <small className="quiet"> {t('project.ok', { x: s.detail })}</small>}</li>)}</ol></>}
    {d && answerOf(d)}{d?.kind === 'code' && !!d.extra?.tests?.length && <p className="quiet">{t('prop.tests', { list: d.extra.tests.map((x) => x.run).join(', ') })}</p>}{d?.kind === 'choice' && <p className="quiet">{t('prop.wrong', { list: d.extra?.wrong?.map(plain).join(', ') ?? '' })}</p>}{d?.extra?.note && <p className="quiet">{plain(d.extra.note)}</p>}
    {p.kind === 'study_note' && <NoteBody body={p.body!} />}
    {p.kind === 'explain' && <p>{plain(p.why!)}</p>}
    {p.kind === 'grade' && <><p className="quiet">{t('session.wrote')} {plain(p.answer!)}</p>{p.good && <p>{plain(p.good)}</p>}{p.missing && <p>{plain(p.missing)}</p>}</>}
    {p.quote && !p.warn.includes('lost') && <q>{plain(p.quote)}</q>}
    {p.kind !== 'question' && p.kind !== 'remark' ? null : p.note_title && <p className="quiet">{t('prop.from', { name: p.note_title })}</p>}
    {bad && <p className="warn-line"><WarningIcon size={20} weight="bold" aria-hidden /><span>{t('warn.code')}</span></p>}
    {p.warn.map((w) => <p key={w} className="warn-line"><WarningIcon size={20} weight="bold" aria-hidden /><span>{t(`warn.${w}`)}</span></p>)}
  </article>;
}
const NoteBody = ({ body }: { body: string }) => { const [all, setAll] = useState(body.length < 500); return <><div className={cx('md', !all && 'cut')}><Markdown src={all ? body : body.slice(0, 700)} files={[]} /></div>{!all && <Button kind="ghost" icon={CaretDownIcon} onClick={() => setAll(true)}>{t('more')}</Button>}</>; };
export const Feedback = ({ f }: { f: NonNullable<Proposal['feedback']> }) => <section className="feedback">{(['good', 'wrong', 'missing'] as const).map((k) => f[k].length > 0 && <div key={k} className={k}><h3>{k === 'good' ? <CheckIcon size={20} weight="bold" aria-hidden /> : k === 'wrong' ? <XIcon size={20} weight="bold" aria-hidden /> : <QuestionIcon size={20} weight="bold" aria-hidden />}{t(`feedback.${k}`)}</h3><ul className="plain">{f[k].map((x, i) => <li key={i}>{plain(x)}</li>)}</ul></div>)}</section>;

const checks = new Map<string, boolean>();
function CheckStep({ r, list, color, onPaste, onEnd }: { r: Request; list: Proposal[]; color: string; onPaste: () => void; onEnd: () => void }) {
  const [edit, setEdit] = useState<Proposal | null>(null), [busy, setBusy] = useState(false), [seen, setSeen] = useState<string | null>(null), { payload: p } = r;
  const states = useLive(async () => new Map(r.course_id ? (await app.a.study.topics(r.course_id)).map((x) => [x.id, x.state] as const) : []), [r.course_id]) ?? new Map<string, TopicState>();
  const items = list.filter((x) => x.kind !== 'feedback'), feedback = list.find((x) => x.kind === 'feedback')?.feedback, ready = items.filter((x) => x.status === 'pending' && !stuck(x)), twins = items.filter((x) => x.warn.includes('twin')).length, left = p.rounds.filter((x) => x.state !== 'done').length, cut = p.cut !== null && p.cut !== undefined;
  // Una domanda di codice vale solo se la sua soluzione supera le sue prove: si eseguono qui, e chi non passa esce dalla scelta.
  const [fails, setFails] = useState<Record<string, boolean>>({}), [tested, setTested] = useState(''), codes = items.filter((x) => x.kind === 'question' && x.draft?.kind === 'code' && x.status !== 'accepted'), key = (x: Proposal) => x.id + JSON.stringify(x.draft);
  useEffect(() => { let live = true; void (async () => { for (const x of codes) { const k = key(x); if (!checks.has(k)) { const c = compose(x.draft!), ok = c && (await sound(c).catch(() => null)); if (!live) return; if (ok === null) continue; checks.set(k, !!ok); if (!ok && x.status === 'pending') await setProposals(app.a, [x.id], false); } if (!live) return; setFails((f) => ({ ...f, [x.id]: checks.get(k) === false })); } if (live) setTested(codes.map(key).join()); })(); return () => { live = false; }; }, [codes.map(key).join()]);
  const testing = tested !== codes.map(key).join() && codes.some((x) => x.status === 'pending' && !checks.has(key(x)));
  const groups = useMemo(() => [...groupBy(items, (x) => x.topic_id ?? '')], [list]);
  // Togliere la nota nuova toglie anche le domande che si appoggiano a lei: tornano con lei.
  const tap = (x: Proposal) => { app.p.haptic('light'); void setProposals(app.a, [x.id], x.status === 'rejected'); };
  const all = (l: Proposal[], on: boolean) => void setProposals(app.a, l.filter((x) => x.status !== 'accepted').map((x) => x.id), on);
  const add = async () => { if (busy) return; setBusy(true); try { const n = await applyRequest(app.a, r.id); if (n) { app.p.haptic('success'); onEnd(); } } catch (e) { console.warn('aggiungi', (e as Error).message); say(t('saveError')); } finally { setBusy(false); } };
  const fix = async () => { try { const text = await fixPrompt(app.a, r); if (await copyText(text)) { await markFixing(app.a, r.id); setSeen(text); say(t('bad.copied')); } } catch { say(t('gap.locked')); } };
  const nothing = !items.length && !p.bad.length && !cut;
  return (
    <main className="screen over" style={lineStyle(color)}>
      <div className="scroll flat"><header className="chead small"><Top onBack={close} /><h1>{feedback && !items.length ? t('explain') : t('trip.check')}</h1>
        <div className="sums"><div><b>{ready.length}</b>{t('sum.ready', { n: ready.length })}</div>{twins > 0 && <div><b>{twins}</b>{t('sum.twins', { n: twins })}</div>}{p.bad.length > 0 && <div><b>{p.bad.length}</b>{t('sum.bad', { n: p.bad.length })}</div>}</div><Trip at={3} /></header>
        <div className="pad">
          {feedback && <Feedback f={feedback} />}
          {nothing && <p className="p">{t(feedback ? 'check.onlyFeedback' : 'check.nothing')}</p>}
          {items.some((x) => ['question', 'study_note', 'explain', 'project'].includes(x.kind)) && <p className="safe-line"><SparkleIcon size={20} weight="bold" aria-hidden /><span>{t('check.tag')}</span></p>}
          {groups.map(([topic, l]) => { const free = l.filter((x) => x.status !== 'accepted'), full = free.every((x) => x.status === 'pending'); return <section key={topic}>
            <h2 className="at-topic">{topic && <Stop state={states.get(topic) ?? 'none'} size={28} />}<span>{l[0]!.topic || t(l.every((x) => x.kind === 'project') ? 'lab.project' : 'prop.newTopics')}</span>{free.length > 1 && <button type="button" onClick={() => all(l, !full)}>{t(full ? 'check.noneOf' : 'check.allOf')}</button>}</h2>
            {l.map((x) => <Prop key={x.id} p={x} bad={fails[x.id]} onTap={() => tap(x)} onEdit={() => setEdit(x)} />)}</section>; })}
          {(p.bad.length > 0 || cut) && <><h2 className="gap-h">{t('bad.title')}</h2><section className="bad-box">
            {p.bad.map((b, i) => <div key={i}><h3>{t(`bad.${b.section}`, { n: b.n })}</h3><p>{t(`bad.why.${b.why}`)}</p></div>)}
            {cut && <div><h3>{t('bad.cut')}</h3><p>{t('bad.cutText')}</p></div>}
            <Button icon={CopyIcon} onClick={() => void fix()}>{t('bad.copy')}</Button>{(p.fixing || seen) && <Button icon={ClipboardTextIcon} onClick={onPaste}>{t('bad.paste')}</Button>}<Button kind="ghost" onClick={() => void dropBad(app.a, r.id)}>{t('bad.skip')}</Button></section></>}
          {left > 0 && <p style={{ marginTop: 16 }}><Button className="wide" icon={ClipboardTextIcon} onClick={onPaste}>{t('check.more', { n: left })}</Button></p>}
        </div></div>
      <div className="footbar">{ready.length ? <Button className="main" disabled={busy || testing} onClick={() => void add()}>{testing ? t('check.testing') : t(r.kind === 'grade' ? 'check.grade' : r.kind === 'check' ? 'check.keep' : 'check.add', { n: ready.length })}</Button> : <Button className="main" onClick={close}>{t('close')}</Button>}</div>
      {edit?.kind === 'question' && <QuestionSheet draft={{ ...edit.draft!, key: edit.id }} onDraft={(draft) => editProposal(app.a, edit.id, { draft })} onClose={() => setEdit(null)} />}
      {edit?.kind === 'project' && <PlanSheet p={edit} onClose={() => setEdit(null)} />}
      {edit?.kind === 'explain' && <TextSheet title={t('q.why')} value={edit.why!} multiline onClose={() => setEdit(null)} onSave={(why) => { if (why.trim()) void editProposal(app.a, edit.id, { why }); }} />}
      {edit?.kind === 'topic' && <TextSheet title={t('topic.name')} value={edit.title!} onClose={() => setEdit(null)} onSave={(name) => { if (name.trim()) void editProposal(app.a, edit.id, { name: name.trim() }); }} />}
      {edit?.kind === 'study_note' && <TextSheet title={edit.title!} value={edit.body!} multiline onClose={() => setEdit(null)} onSave={(body) => { if (body.trim()) void editProposal(app.a, edit.id, { body }); }} />}
    </main>
  );
}

function PlanSheet({ p, onClose }: { p: Proposal; onClose: () => void }) {
  const [title, setTitle] = useState(p.title!), [goal, setGoal] = useState(p.body ?? ''), [body, setBody] = useState(p.steps!.map((s) => (s.detail ? `${s.text} | ${s.detail}` : s.text)).join('\n')), steps = parseSteps(body);
  return <Sheet title={t('lab.project')} onClose={onClose}>
    <label className="field"><span>{t('project.title')}</span><input className="input" value={title} autoCapitalize="sentences" onChange={(e) => setTitle(e.target.value)} /></label>
    <label className="field"><span>{t('project.goal')}</span><textarea className="input" value={goal} autoCapitalize="sentences" onChange={(e) => setGoal(e.target.value)} /></label>
    <label className="field"><span>{t('project.steps')}</span><textarea className="input" value={body} autoCapitalize="sentences" onChange={(e) => setBody(e.target.value)} /><small>{t('project.stepsHint')}</small></label>
    <Button kind="primary" className="wide" disabled={!title.trim() || !steps.length} onClick={() => { void editProposal(app.a, p.id, { title: title.trim(), goal: goal.trim(), steps }); onClose(); }}>{t('save')}</Button></Sheet>;
}

/** L'arrivo, a tutto colore: che cosa è entrato e dove. Da qui si può ancora tornare indietro. */
function Arrival({ r, out, color, course }: { r: Request; out: Awaited<ReturnType<typeof outcome>>; color: string; course?: string }) {
  const [busy, setBusy] = useState(false), n = out.questions || out.notes || out.explained || out.made || out.remarks || out.grades || out.projects.length, main = out.questions ? 'questions' : out.notes ? 'notes' : out.explained ? 'whys' : out.made ? 'topics' : out.remarks ? 'remarks' : out.grades ? 'grades' : 'projects', rest = tally({ ...out, ...(main === 'questions' ? { questions: 0 } : main === 'notes' ? { notes: 0 } : main === 'whys' ? { explained: 0 } : main === 'topics' ? { made: 0 } : main === 'remarks' ? { remarks: 0 } : main === 'grades' ? { grades: 0 } : { projects: [] }) }), left = r.payload.rounds.some((x) => x.state !== 'done') || r.payload.bad.length > 0;
  useBack(true, close);
  const undo = async () => { if (busy) return; setBusy(true); try { const { kept, ids } = await undoRequest(app.a, r.id); say(t(kept ? 'arrival.kept' : 'arrival.undone', { n: kept }), t('undo'), () => void applyRequest(app.a, r.id, ids)); close(); } catch (e) { console.warn('annulla', (e as Error).message); say(t('saveError')); } finally { setBusy(false); } };
  return (
    <main className="screen over arrival" style={lineStyle(color)}>
      <header className="top"><IconButton icon={XIcon} label={t('close')} onClick={close} /><h1><small>{course}</small></h1></header>
      <div className="arrival-main">{n ? <><b className="huge">{n}</b><h2>{t(`arrival.${main}`, { n })}{rest && `, ${t('and', { x: rest })}`}</h2></> : <h2>{t('arrival.empty')}</h2>}
        {out.projects.length > 0 && <ol>{out.projects.map((x) => <li key={x.id}>{x.name}<small>{t('n.steps', { n: x.steps })}</small></li>)}</ol>}
        {out.topics.length > 0 && <ol>{out.topics.map((x) => <li key={x.id}>{x.name}<small>{tally({ ...x }) || t('arrival.newTopic')}</small></li>)}</ol>}</div>
      <div className="foot">
        {out.ids.length > 0 ? <Button className="wide a" icon={PlayIcon} onClick={() => swap({ name: 'session', size: out.ids.length, ids: out.ids })}>{t('arrival.study')}</Button> : out.projects[0] ? <Button className="wide a" icon={FlagIcon} onClick={() => swap({ name: 'project', id: out.projects[0]!.id })}>{t('arrival.project')}</Button> : <Button className="wide a" onClick={close}>{t('done')}</Button>}
        {left && <Button className="wide b" onClick={() => swap({ name: 'request', id: r.id })}>{t('arrival.more')}</Button>}
        {n > 0 && <Button kind="ghost" className="wide" disabled={busy} onClick={() => void undo()}>{t('arrival.undo')}</Button>}</div>
    </main>
  );
}

/** «Spiegalo tu»: si spiega con parole proprie, l'AI dice che cosa manca. Il testo resta mentre si scrive. */
export function Explain({ topic }: { topic: string }) {
  const key = `explain:${topic}`, d = useLive(async () => { const x = await app.a.study.topic(topic), c = x && await app.a.study.course(x.course_id); return x && c ? { x, c, half: await app.a.setting<string>(key, ''), past: (await Promise.all((await requests(app.a, { kind: 'explain', topic })).map(async (r) => ({ r, f: (await proposals(app.a, r.id)).find((p) => p.kind === 'feedback')?.feedback })))).filter((y) => y.f) } : null; }, [topic]);
  const box = useRef<HTMLTextAreaElement>(null), [n, setN] = useState<number | null>(null), timer = useRef<ReturnType<typeof setTimeout>>(undefined), typed = useRef<string | null>(null);
  useHeader(d ? d.c.color : undefined);
  // Uscendo in qualunque modo si salva ciò che è scritto. Quando il campo non c'è più non si tocca nulla.
  useEffect(() => () => { clearTimeout(timer.current); if (typed.current !== null) void app.a.setSetting(key, typed.current); }, []);
  if (!d) return <main className="screen over"><Top onBack={close} /></main>;
  const size = n ?? (d.half ?? '').trim().length, keep = () => { clearTimeout(timer.current); const text = typed.current; typed.current = null; if (text !== null) void app.a.setSetting(key, text); };
  return (
    <main className="screen over" style={lineStyle(d.c.color)}>
      <div className="scroll flat"><header className="chead small"><Top onBack={() => { keep(); close(); }} title={<small>{d.x.name}</small>} /><h1>{t('explain')}</h1><p>{t('explain.text')}</p></header>
        <div className="pad"><textarea ref={box} className="input tale" defaultValue={d.half ?? ''} aria-label={t('explain')} placeholder={t('explain.ph', { name: d.x.name })} autoCapitalize="sentences" onChange={(e) => { typed.current = e.target.value; setN(e.target.value.trim().length); clearTimeout(timer.current); timer.current = setTimeout(keep, 500); }} onBlur={keep} />
          {d.past.length > 0 && <><h2 className="sec-h">{t('explain.past')}</h2>{d.past.slice(0, 5).map(({ r, f }) => <details key={r.id} className="card"><summary>{ago(r.created_at)}</summary><Feedback f={f!} /><p className="quiet">{r.payload.text}</p></details>)}</>}</div></div>
      <div className="footbar"><Button className="main" disabled={size < 40} onClick={() => { const text = box.current!.value.trim(); keep(); swap({ name: 'fill', kind: 'explain', course: d.c.id, topic, text }); }}>{t(size < 40 ? 'explain.short' : 'explain.go')}</Button></div>
    </main>
  );
}

/** In Oggi: una richiesta lasciata a metà, e gli argomenti ancora vuoti del corso con l'esame più vicino. */
export function PendingPlaces() {
  const l = useLive(async () => Promise.all((await requests(app.a, { status: 'open' })).slice(0, 2).map(async (r) => ({ r, c: r.course_id ? await app.a.study.course(r.course_id) : undefined, n: (await proposals(app.a, r.id)).filter((p) => p.status === 'pending' && p.kind !== 'feedback').length }))), []);
  return <>{l?.map(({ r, c, n }) => <button key={r.id} type="button" className="place to-request" style={lineStyle(c?.color ?? 'blue')} onClick={() => open({ name: 'request', id: r.id })}><i><TicketIcon size={24} weight="fill" /></i><span><b>{n ? t('pending.check', { n }) : t('pending.paste')}</b><small>{[c?.name, r.kind === 'explain' ? t('explain') : r.kind === 'check' ? t('checkNotes') : r.kind === 'project' ? t('lab.project') : r.kind === 'grade' ? t('grade') : ago(r.created_at)].filter(Boolean).join(', ')}</small></span><CaretRightIcon size={20} weight="bold" aria-hidden /></button>)}</>;
}

/** Ciò che viene da un'AI si riconosce finché la persona non dice di averlo controllato. */
export const AiTag = ({ why, onOk }: { why?: boolean; onOk?: () => void }) => <span className="ai-tag"><SparkleIcon size={16} weight="bold" aria-hidden />{t(why ? 'ai.tagWhy' : 'ai.tag')}{onOk && <button type="button" onClick={() => { app.p.haptic('light'); onOk(); }}>{t('ai.ok')}</button>}</span>;
