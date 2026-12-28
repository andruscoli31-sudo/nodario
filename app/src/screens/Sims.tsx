import { ArrowCounterClockwiseIcon, CheckIcon, NotePencilIcon, SkipForwardIcon, TargetIcon, XIcon } from '@phosphor-icons/react';
import { binaryGoal, bitsOf, CURVES, descend, draw, fire, GATES, INPUTS, pathSim, searchSim, softmax, sortSim, uuid, valueOf, type Curve, type Descent, type Frame, type Gate, type PathState, type SearchState, type SimId, type SortState, type SortWay } from '@nodario/core';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { app, close, open, useLive } from '../app';
import { lang, t } from '../i18n';
import { useHeader } from '../study';
import { Button, cx, lineStyle, Segmented, Top } from '../ui';

export const SIM_COLOR: Record<SimId, string> = { sort: 'red', search: 'blue', path: 'teal', binary: 'green', gradient: 'violet', neuron: 'pink', temperature: 'orange' };
const LINE = { fill: 'none', stroke: 'currentColor', strokeWidth: 7, strokeLinecap: 'round', strokeLinejoin: 'round' } as const, DOT = { fill: 'var(--line)', stroke: 'currentColor', strokeWidth: 5 } as const;
const bars = (h: number[], hot: number[]) => h.map((x, i) => <rect key={i} x={8 + i * 20} y={84 - x} width="15" height={x} rx="4" fill="currentColor" opacity={hot.includes(i) ? 1 : 0.5} />);
/** Il disegno di ogni simulatore, uguale nell'elenco e nel nome. */
export const SimArt = ({ id }: { id: SimId }) => <svg viewBox="0 0 172 92" aria-hidden>{id === 'sort' ? bars([60, 24, 46, 70, 34, 54, 18, 40], [2, 3]) : id === 'temperature' ? bars([72, 40, 26, 16, 12, 8, 6, 5], [0])
  : id === 'search' ? <>{Array.from({ length: 8 }, (_, i) => <rect key={i} x={8 + i * 20} y="34" width="15" height="28" rx="4" fill="currentColor" opacity={i < 4 ? 0.35 : i === 5 ? 1 : 0.65} />)}<path d="M114 10v10" {...LINE} /><path d="M92 78H164" {...LINE} /></>
  : id === 'path' ? <><path d="M24 66H104L148 26" {...LINE} opacity=".4" /><path d="M24 66L70 26L148 26" {...LINE} />{[[24, 66], [70, 26], [104, 66], [148, 26]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="10" {...DOT} />)}</>
  : id === 'binary' ? [1, 0, 1, 1].map((b, i) => <g key={i}><rect x={10 + i * 40} y="24" width="32" height="46" rx="10" fill={b ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="5" /><text x={26 + i * 40} y="56" textAnchor="middle" fontWeight="800" fontSize="24" fill={b ? 'var(--line)' : 'currentColor'}>{b}</text></g>)
  : id === 'gradient' ? <><path d="M8 12C44 100 110 104 164 16" {...LINE} /><circle cx="50" cy="66" r="10" fill="currentColor" /></>
  : <><path d="M24 22L92 46M24 70L92 46M92 46H150" {...LINE} /><circle cx="24" cy="22" r="10" {...DOT} /><circle cx="24" cy="70" r="10" {...DOT} /><circle cx="92" cy="46" r="17" fill="currentColor" /><circle cx="150" cy="46" r="10" {...DOT} /></>}</svg>;

/** Quante previsioni giuste, per simulatore: serve solo a chi le fa. Le scritture vanno in fila, così nessuna si perde. */
let tail: Promise<unknown> = Promise.resolve();
const count = (id: SimId, ok: boolean) => { app.p.haptic(ok ? 'success' : 'light'); tail = tail.then(async () => { const all = await app.a.setting<Record<string, { ok: number; n: number }>>('sims', {}), x = all[id] ?? { ok: 0, n: 0 }; await app.a.setSetting('sims', { ...all, [id]: { ok: x.ok + Number(ok), n: x.n + 1 } }); app.a.store.notify(); }).catch(() => undefined); };
const dec = (x: number, min = 0) => new Intl.NumberFormat(lang(), { minimumFractionDigits: min, maximumFractionDigits: 3 }).format(x);
const say = (key: string, v: Record<string, string | number> = {}) => t(key, v), option = (o: string) => (o[0] === '@' ? t(o.slice(1)) : o);

export function Sim({ id, topic }: { id: SimId; topic?: string }) {
  useHeader(SIM_COLOR[id]);
  const [seed, setSeed] = useState(() => uuid()), again = () => setSeed(uuid()), done = useLive(async () => (await app.a.setting<Record<string, { ok: number; n: number }>>('sims', {}))[id], [id]), Body = BODY[id];
  const learnt = async () => { const x = topic ? await app.a.study.topic(topic) : undefined, c = x && await app.a.study.course(x.course_id); open({ name: 'capture', ...(x && c ? { topic: { id: x.id, name: `${c.name}, ${x.name}` } } : {}) }); };
  return (
    <main className="screen over sim" style={lineStyle(SIM_COLOR[id])}>
      <header className="chead small"><Top onBack={close} title={t(`sim.${id}`)} /></header>
      <Body key={seed} seed={seed} again={again} foot={<><details className="more"><summary>{t('sim.what')}</summary><p>{t(`sim.${id}.text`)}</p></details>{!!done?.n && <p className="safe-line"><TargetIcon size={20} weight="bold" aria-hidden /><span>{t('sim.total', { n: done.ok, m: done.n })}</span></p>}<Button className="wide" icon={NotePencilIcon} onClick={() => void learnt()}>{t('sim.learnt')}</Button></>} />
    </main>
  );
}
interface Props { seed: string; again: () => void; foot: ReactNode }
const Guess = ({ options, right, value, shown, onPick, label }: { options: string[]; right: string[]; value: string | null; shown: boolean; onPick: (o: string) => void; label: string }) => (
  <div className={cx('guess', options.length !== 3 && options.some((o) => option(o).length > 8) && 'long')} role="radiogroup" aria-label={label}>{options.map((o) => <button key={o} type="button" role="radio" aria-checked={o === value} disabled={shown} className={cx(o === value && 'on', shown && right.includes(o) && 'right')} onClick={() => onPick(o)}>{shown && right.includes(o) && <CheckIcon size={18} weight="bold" aria-hidden />}{shown && o === value && !right.includes(o) && <XIcon size={18} weight="bold" aria-hidden />}{option(o)}</button>)}</div>
);

/** Per i simulatori a passi: si vede la situazione, si prevede il passo dopo, poi si guarda. */
function Player<S>({ id, frames, draw: Stage, again, foot, top }: { id: SimId; frames: Frame<S>[]; draw: (p: { s: S }) => ReactNode; again: () => void; foot: ReactNode; top?: ReactNode }) {
  const [at, setAt] = useState(0), [guess, setGuess] = useState<string | null>(null), [was, setWas] = useState<boolean | null>(null), f = frames[at]!, over = at === frames.length - 1, score = useRef({ ok: 0, n: 0 });
  const next = () => { if (f.ask && guess !== null) { const ok = f.ask.right.includes(guess); score.current = { ok: score.current.ok + Number(ok), n: score.current.n + 1 }; count(id, ok); setWas(ok); } else { setWas(null); app.p.haptic('light'); } setGuess(null); setAt(at + 1); };
  return <><div className="stage"><Stage s={f.state} /><p className="say4" aria-live="polite">{was !== null && <b className={was ? 'yes' : 'no'}>{was ? <CheckIcon size={20} weight="bold" aria-hidden /> : <XIcon size={20} weight="bold" aria-hidden />}{t(was ? 'sim.yesRight' : 'sim.noWrong')}</b>}{say(f.say, f.v)}</p></div>
    <div className="scroll">{f.ask ? <><h2 className="gap-h">{say(f.ask.key, f.ask.v)}</h2><Guess label={say(f.ask.key, f.ask.v)} options={f.ask.options} right={f.ask.right} value={guess} shown={false} onPick={(o) => setGuess(o === guess ? null : o)} /></> : <h2 className="gap-h">{score.current.n ? t('sim.score', { n: score.current.ok, m: score.current.n }) : t('sim.over')}</h2>}{top}{foot}</div>
    <div className="labfoot"><Button aria-label={t('sim.again')} title={t('sim.again')} icon={ArrowCounterClockwiseIcon} onClick={again} /><Button className="main" icon={over ? ArrowCounterClockwiseIcon : SkipForwardIcon} onClick={over ? again : next}>{t(over ? 'sim.again' : guess === null ? 'sim.step' : 'sim.look')}</Button></div></>;
}

function Sort({ seed, again, foot }: Props) {
  const [way, setWay] = useState<SortWay>('bubble'), frames = useMemo(() => sortSim(way, seed), [way, seed]);
  const draw_ = ({ s }: { s: SortState }) => <svg viewBox="0 0 360 170" role="img" aria-label={t('sim.sort.now', { list: s.list.join(', ') })}>{s.list.map((x, i) => <g key={x} className="slide" style={{ transform: `translateX(${22 + i * 54}px)` }}><rect x="0" y={150 - 24 - x * 12} width="44" height={24 + x * 12} rx="10" fill="currentColor" opacity={s.hot.includes(i) ? 1 : 0.55} /><text x="22" y="142" textAnchor="middle" fontWeight="800" fontSize="18" fill="var(--line)">{x}</text>{s.done.includes(i) && <circle cx="22" cy="162" r="4" fill="currentColor" />}</g>)}</svg>;
  return <Player key={way} id="sort" frames={frames} draw={draw_} again={again} foot={foot} top={<><h2 className="gap-h">{t('sim.sort.way')}</h2><Segmented label={t('sim.sort.way')} value={way} onChange={setWay} options={(['bubble', 'selection', 'insertion'] as const).map((w) => [w, t(`sim.way.${w}`)])} /></>} />;
}
function Search({ seed, again, foot }: Props) {
  const frames = useMemo(() => searchSim(seed), [seed]), seen = (s: SearchState) => frames.slice(0, frames.findIndex((f) => f.state === s) + 1).map((f) => f.state.mid);
  // I numeri si scoprono solo quando si guardano: è quello che vede davvero chi cerca.
  return <Player id="search" frames={frames} again={again} foot={foot} draw={({ s }) => { const l = seen(s), x = (i: number) => 9 + i * 23; return <svg viewBox="0 0 360 150" role="img" aria-label={t('sim.search.now', { n: s.hi - s.lo + 1, x: s.list[s.mid]! })}>{s.list.map((_v, i) => <rect key={i} x={x(i)} y={i === s.mid ? 78 : 84} width="19" height={i === s.mid ? 48 : 36} rx="6" fill="currentColor" opacity={i === s.mid ? 1 : i < s.lo || i > s.hi ? 0.2 : 0.55} />)}
    {[...new Set(l)].map((i) => <text key={i} x={x(i) + 9.5} y={i === s.mid ? 52 : 74} textAnchor="middle" fontWeight="800" fontSize={i === s.mid ? 32 : 15} fill="currentColor" opacity={i === s.mid ? 1 : 0.8}>{s.list[i]}</text>)}<path d={`M${x(s.lo) + 3} 138H${x(s.hi) + 16}`} {...LINE} /></svg>; }} />;
}
function Path({ seed, again, foot }: Props) {
  const frames = useMemo(() => pathSim(seed), [seed]);
  return <Player id="path" frames={frames} again={again} foot={foot} draw={({ s }: { s: PathState }) => {
    const p = (id: string) => s.nodes.find((n) => n.id === id)!, tree = (a: string, b: string) => (s.route.length ? s.route.some((x, i) => (x === a && s.route[i + 1] === b) || (x === b && s.route[i + 1] === a)) : (s.from[b] === a && s.done.includes(b)) || (s.from[a] === b && s.done.includes(a)));
    return <svg viewBox="0 0 360 262" role="img" aria-label={t('sim.path.now', { list: s.done.map((x) => `${x} ${s.dist[x]}`).join(', ') })}>
      {s.edges.map(([a, b]) => { const [m, n] = [p(a), p(b)]; return <path key={a + b} d={`M${m.x} ${m.y}L${n.x} ${n.y}`} {...LINE} strokeWidth={tree(a, b) ? 9 : 6} opacity={tree(a, b) ? 1 : 0.42} />; })}
      {s.edges.map(([a, b, w]) => { const [m, n] = [p(a), p(b)], dx = n.x - m.x, dy = n.y - m.y, d = Math.hypot(dx, dy), k = m.x === n.x ? 1 : (m.y + n.y) / 2 < 125 ? 1 : -1; return <text key={a + b} x={(m.x + n.x) / 2 + (dy / d) * 17 * k} y={(m.y + n.y) / 2 - (dx / d) * 17 * k + 6} textAnchor="middle" fontWeight="800" fontSize="17" fill="currentColor">{w}</text>; })}
      {s.nodes.map((n) => { const on = s.done.includes(n.id), low = n.y > 125; return <g key={n.id}><circle cx={n.x} cy={n.y} r="17" fill={on ? 'currentColor' : 'var(--line)'} stroke="currentColor" strokeWidth={5} strokeDasharray={!on && s.dist[n.id] === undefined ? '4 5' : undefined} /><text x={n.x} y={n.y + 6} textAnchor="middle" fontWeight="800" fontSize="17" fill={on ? 'var(--line)' : 'currentColor'}>{n.id}</text>{s.dist[n.id] !== undefined && <text x={n.x} y={low ? n.y + 41 : n.y - 27} textAnchor="middle" fontWeight="800" fontSize="16" fill="currentColor">= {s.dist[n.id]}</text>}</g>; })}</svg>; }} />;
}

const Slide = ({ label, value, min, max, step, onChange, shown }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; shown?: string }) => <label className="range"><span>{label}<b>{shown ?? value}</b></span><input type="range" min={min} max={max} step={step} value={value} aria-valuetext={shown} style={{ '--at': `${((value - min) / (max - min)) * 100}%` } as React.CSSProperties} onChange={(e) => onChange(Number(e.target.value))} /></label>;

function Binary({ seed, foot }: Props) {
  const [level, setLevel] = useState(0), goal = useMemo(() => binaryGoal(seed, level), [seed, level]), size = level < 2 ? 4 : level < 5 ? 6 : 8, [bits, setBits] = useState<number[]>(() => bitsOf(0, 4)), value = valueOf(bits), ok = value === goal, told = useRef(-1), helped = useRef(false), [peek, setPeek] = useState(false);
  useEffect(() => { if (ok && told.current !== level) { told.current = level; if (!helped.current) count('binary', true); } }, [ok, level]);
  const next = () => { const n = level + 1, s = n < 2 ? 4 : n < 5 ? 6 : 8; setLevel(n); setBits(bitsOf(0, s)); helped.current = false; setPeek(false); };
  const show = () => { if (!helped.current && !ok) { helped.current = true; count('binary', false); } setBits(bitsOf(goal, size)); setPeek(true); };
  return <><div className="stage"><p className="goal4">{t('sim.binary.goal')}<b>{goal}</b></p><div className="bits">{bits.map((b, i) => <button key={i} type="button" aria-pressed={!!b} aria-label={t('sim.binary.bit', { n: 2 ** (size - 1 - i) })} onClick={() => { app.p.haptic('light'); setBits(bits.map((x, j) => (j === i ? 1 - x : x))); }}><small>{2 ** (size - 1 - i)}</small><b>{b}</b></button>)}</div>
    <p className="say4" aria-live="polite">{ok ? <><b className="yes"><CheckIcon size={20} weight="bold" aria-hidden />{t(peek ? 'sim.binary.this' : 'sim.yesRight')}</b>{bits.flatMap((b, i) => (b ? [2 ** (size - 1 - i)] : [])).join(' + ')} = {goal}</> : value ? t(value > goal ? 'sim.binary.over' : 'sim.binary.under', { n: value, d: Math.abs(goal - value) }) : t('sim.binary.start')}</p></div>
    <div className="scroll">{foot}</div><div className="labfoot"><Button disabled={ok} onClick={show}>{t('sim.show')}</Button><Button className="main" icon={SkipForwardIcon} disabled={!ok} onClick={next}>{t('sim.binary.next')}</Button></div></>;
}

const RATES: Record<Curve, number[]> = { bowl: [0.01, 0.05, 0.1, 0.2, 0.35, 0.5, 0.7, 0.9, 0.98, 1.05], valleys: [0.002, 0.005, 0.01, 0.02, 0.05, 0.08, 0.12, 0.2, 0.3, 0.45] };
function Gradient({ seed, again, foot }: Props) {
  const [curve, setCurve] = useState<Curve>('bowl'), [rate, setRate] = useState(1), [start, setStart] = useState(-3), [guess, setGuess] = useState<Descent | null>(null), [at, setAt] = useState<number | null>(null), r = RATES[curve][rate]!, run = useMemo(() => descend(curve, r, start), [curve, r, start]), over = at !== null && at >= run.xs.length - 1;
  useEffect(() => { if (at === null || over) return; const id = setTimeout(() => setAt(at + 1), at < 6 ? 420 : 140); return () => clearTimeout(id); }, [at, over]);
  useEffect(() => { if (over && guess) count('gradient', guess === run.end); }, [over]);
  const X = (x: number) => 180 + x * 48, top = curve === 'bowl' ? 12.5 : 15, Y = (y: number) => 186 - (Math.max(-1, Math.min(top * 1.4, y)) / top) * 160, { f } = CURVES[curve], reset = () => { setAt(null); setGuess(null); };
  const line = Array.from({ length: 73 }, (_, i) => -3.6 + i * 0.1).filter((x) => f(x) < top * 1.15).map((x) => `${X(x)} ${Y(f(x))}`).join('L'), seen = run.xs.slice(0, (at ?? 0) + 1), x = seen.at(-1)!, ends: Descent[] = curve === 'bowl' ? ['good', 'slow', 'bounce', 'away'] : ['good', 'local', 'slow', 'away'];
  return <><div className="stage"><svg viewBox="0 0 360 206" role="img" aria-label={t('sim.gradient.now', { x: x.toFixed(2) })}><path d={`M${line}`} {...LINE} />{seen.slice(0, -1).map((p, i) => <circle key={i} cx={X(p)} cy={Y(f(p))} r="5" fill="currentColor" opacity=".55" />)}<circle className="ball" cx={Math.max(-20, Math.min(380, X(x)))} cy={Y(f(x))} r="13" {...DOT} /></svg>
    <p className="say4" aria-live="polite">{over ? <>{guess && <b className={guess === run.end ? 'yes' : 'no'}>{guess === run.end ? <CheckIcon size={20} weight="bold" aria-hidden /> : <XIcon size={20} weight="bold" aria-hidden />}{t(guess === run.end ? 'sim.yesRight' : 'sim.noWrong')}</b>}{t(`sim.gradient.${run.end}.say`)}</> : at !== null ? t('sim.gradient.going', { n: at }) : t('sim.gradient.ask')}</p></div>
    <div className="scroll"><Slide label={t('sim.gradient.rate')} value={rate} min={0} max={9} step={1} shown={dec(r)} onChange={(v) => { setRate(v); reset(); }} />
      <h2 className="gap-h">{t('sim.guess')}</h2><Guess label={t('sim.guess')} options={ends.map((e) => `@sim.gradient.${e}`)} right={[`@sim.gradient.${run.end}`]} value={guess && `@sim.gradient.${guess}`} shown={at !== null} onPick={(o) => setGuess(o.split('.').at(-1) as Descent)} />
      <h2 className="gap-h">{t('sim.gradient.curve')}</h2><Segmented label={t('sim.gradient.curve')} value={curve} onChange={(c) => { setCurve(c); setRate(c === 'bowl' ? 1 : 4); setStart(-3); reset(); }} options={[['bowl', t('sim.gradient.bowl')], ['valleys', t('sim.gradient.valleys')]]} />
      {curve === 'valleys' && <Segmented label={t('sim.gradient.from')} value={String(start) as '-3' | '3'} onChange={(v) => { setStart(Number(v)); reset(); }} options={[['-3', t('sim.gradient.left')], ['3', t('sim.gradient.right')]]} />}{foot}</div>
    <div className="labfoot"><Button aria-label={t('sim.again')} title={t('sim.again')} icon={ArrowCounterClockwiseIcon} onClick={() => (at === null ? again() : reset())} /><Button className="main" icon={SkipForwardIcon} disabled={at !== null && !over} onClick={() => (over ? reset() : setAt(0))}>{t(over ? 'sim.retry' : 'sim.look')}</Button></div><span hidden>{seed}</span></>;
}

const num = (x: number) => dec(x).replace('-', '−');
function Neuron({ foot }: Props) {
  const [gate, setGate] = useState<Gate>('and'), [w, setW] = useState<[number, number, number]>([0, 0, 0]), [quit, setQuit] = useState(false), out = INPUTS.map((x) => fire(w, x)), right = out.map((y, i) => y === GATES[gate][i]), n = right.filter(Boolean).length, ok = n === 4, told = useRef(new Set<Gate>());
  useEffect(() => { if (ok && !told.current.has(gate)) { told.current.add(gate); count('neuron', true); } }, [ok, gate]);
  const set = (i: number) => (v: number) => setW(w.map((x, j) => (j === i ? v : x)) as [number, number, number]), pick = (g: Gate) => { setGate(g); setQuit(false); }, X = (v: number) => 90 + v * 110, Y = (v: number) => 150 - v * 110;
  // Il lato dove il neurone si accende, disegnato a puntini: si legge anche senza colori.
  const area = Array.from({ length: 14 * 11 }, (_, i) => [(i % 14) * 0.15 - 0.45, Math.floor(i / 14) * 0.15 - 0.25] as const).filter((p) => fire(w, p));
  const giveUp = () => { setQuit(true); const yes = gate === 'xor'; if (!told.current.has(gate)) { told.current.add(gate); count('neuron', yes); } };
  return <><div className="stage"><svg viewBox="0 0 360 190" role="img" aria-label={t('sim.neuron.now', { n })}>{area.map(([a, b], i) => <circle key={i} cx={X(a)} cy={Y(b)} r="3" fill="currentColor" opacity=".6" />)}{INPUTS.map(([a, b], i) => <g key={i}><circle cx={X(a)} cy={Y(b)} r="17" fill={GATES[gate][i] ? 'currentColor' : 'var(--line)'} stroke="currentColor" strokeWidth="5" /><text x={X(a)} y={Y(b) + 6} textAnchor="middle" fontWeight="800" fontSize="17" fill={GATES[gate][i] ? 'var(--line)' : 'currentColor'}>{GATES[gate][i]}</text></g>)}
      <g fontWeight="800" fontSize="16" fill="currentColor">{INPUTS.map(([a, b], i) => <text key={i} x="262" y={42 + i * 36}>{a} {b} → {out[i]} {right[i] ? '✓' : '✗'}</text>)}</g></svg>
    <p className="say4" aria-live="polite">{ok ? <><b className="yes"><CheckIcon size={20} weight="bold" aria-hidden />{t('sim.neuron.ok', { name: t(`sim.gate.${gate}`) })}</b>{t('sim.neuron.okText')}</> : quit ? <><b className={gate === 'xor' ? 'yes' : 'no'}>{gate === 'xor' ? <CheckIcon size={20} weight="bold" aria-hidden /> : <XIcon size={20} weight="bold" aria-hidden />}{t(gate === 'xor' ? 'sim.yesRight' : 'sim.noWrong')}</b>{t(gate === 'xor' ? 'sim.neuron.xor' : 'sim.neuron.can')}</> : t('sim.neuron.ask', { n })}</p></div>
    <div className="scroll"><h2 className="gap-h">{t('sim.neuron.goal')}</h2><Segmented label={t('sim.neuron.goal')} value={gate} onChange={pick} options={(['and', 'or', 'nand', 'xor'] as const).map((g) => [g, t(`sim.gate.${g}`)])} />
      <Slide label={t('sim.neuron.w1')} value={w[0]} min={-2} max={2} step={0.5} shown={num(w[0])} onChange={set(0)} /><Slide label={t('sim.neuron.w2')} value={w[1]} min={-2} max={2} step={0.5} shown={num(w[1])} onChange={set(1)} /><Slide label={t('sim.neuron.bias')} value={w[2]} min={-2} max={2} step={0.5} shown={num(w[2])} onChange={set(2)} />{foot}</div>
    <div className="labfoot"><Button aria-label={t('sim.again')} title={t('sim.again')} icon={ArrowCounterClockwiseIcon} onClick={() => { setW([0, 0, 0]); setQuit(false); }} />{ok ? <Button className="main" icon={SkipForwardIcon} onClick={() => { pick(({ and: 'or', or: 'nand', nand: 'xor', xor: 'and' } as const)[gate]); setW([0, 0, 0]); }}>{t('sim.neuron.next')}</Button> : <Button className="main" disabled={quit} onClick={giveUp}>{t('sim.neuron.never')}</Button>}</div></>;
}

const SCORES = [3.2, 2.4, 1.9, 1.1, 0.3];
function Temperature({ seed, foot }: Props) {
  const [temp, setTemp] = useState(1), [guess, setGuess] = useState<string | null>(null), [shown, setShown] = useState(false), [round, setRound] = useState(0), [pick, setPick] = useState<number[]>([]);
  // Le domande girano: alza, abbassa, e che cosa succede quasi a zero.
  const asks = [{ to: 2, right: 'down' }, { to: 0.2, right: 'up' }, { to: 0.7, right: 'up' }, { to: 1.5, right: 'down' }] as const, ask = asks[round % asks.length]!, p = softmax(SCORES, temp), words = SCORES.map((_, i) => t(`sim.word${i + 1}`)), pc = (x: number) => `${x > 0 && x < 0.01 ? '<1' : Math.round(x * 100)}%`;
  const look = () => { if (shown) { setRound(round + 1); setTemp(1); setGuess(null); setShown(false); setPick([]); return; } if (guess) count('temperature', guess.endsWith(ask.right)); setTemp(ask.to); setShown(true); };
  return <><div className="stage"><p className="phrase">{t('sim.phrase')} …</p><ul className="chances" aria-label={t('sim.temperature.list')}>{words.map((w, i) => <li key={w}><span>{w}</span><i aria-hidden><u style={{ width: `${Math.max(1, p[i]! * 100)}%` }} /></i><b>{pc(p[i]!)}</b></li>)}</ul>
    <p className="say4" aria-live="polite">{pick.length ? <>{t('sim.temperature.drawn', { n: new Set(pick).size })} {pick.map((i) => words[i]).join(', ')}.</> : shown ? <>{guess && <b className={guess.endsWith(ask.right) ? 'yes' : 'no'}>{guess.endsWith(ask.right) ? <CheckIcon size={20} weight="bold" aria-hidden /> : <XIcon size={20} weight="bold" aria-hidden />}{t(guess.endsWith(ask.right) ? 'sim.yesRight' : 'sim.noWrong')}</b>}{t(ask.right === 'up' ? 'sim.temperature.cold' : 'sim.temperature.hot')}</> : t('sim.temperature.ask', { a: num(1), b: dec(ask.to), w: words[0]! })}</p></div>
    <div className="scroll">{!shown && <><h2 className="gap-h">{t('sim.guess')}</h2><Guess label={t('sim.guess')} options={['@sim.temperature.up', '@sim.temperature.same', '@sim.temperature.down']} right={[]} value={guess} shown={false} onPick={(o) => setGuess(o === guess ? null : o)} /></>}
      {shown && <><Slide label={t('sim.temperature')} value={temp} min={0.1} max={3} step={0.1} shown={dec(temp, 1)} onChange={(v) => { setTemp(v); setPick([]); }} /><p style={{ marginTop: 16 }}><Button className="wide" onClick={() => setPick(draw(p, 10, seed + temp + pick.join('') + pick.length))}>{t('sim.temperature.draw')}</Button></p></>}{foot}</div>
    <div className="labfoot"><Button className="main" icon={SkipForwardIcon} onClick={look}>{t(shown ? 'sim.temperature.next' : 'sim.look')}</Button></div></>;
}
const BODY: Record<SimId, (p: Props) => ReactNode> = { sort: Sort, search: Search, path: Path, binary: Binary, gradient: Gradient, neuron: Neuron, temperature: Temperature };
