import { CheckIcon, DownloadSimpleIcon, XIcon } from '@phosphor-icons/react';
import { useState } from 'react';
import { say } from '../app';
import { lang as locale, t } from '../i18n';
import { Button } from '../ui';
import type { Verdict } from './judge';
import { numpy, type Out, type Table } from './run';

const HINTS = ['NameError', 'IndentationError', 'SyntaxError', 'TypeError', 'IndexError', 'KeyError', 'ZeroDivisionError', 'ValueError', 'AttributeError', 'RecursionError', 'ReferenceError'];
const OURS = ['TIMEOUT', 'STOPPED', 'ENGINE', 'NO_INPUT'];
/** Un errore detto per intero dal linguaggio, più una riga che spiega che cosa guardare. */
export function RunError({ o, code, onLine, onAgain }: { o: Pick<Out, 'error' | 'line'>; code: string; onLine?: (n: number) => void; onAgain?: () => void }) {
  const [busy, setBusy] = useState(false), e = o.error!, lib = e.startsWith('NO_LIB:') ? e.slice(7) : null, kind = HINTS.find((h) => e.startsWith(h));
  const get = async () => { setBusy(true); try { await numpy(true); onAgain?.(); } catch { say(t('lab.numpyFail')); } finally { setBusy(false); } };
  if (lib === 'numpy') return <div className="run-error"><p>{t('lab.numpy')}</p><Button icon={DownloadSimpleIcon} disabled={busy} onClick={() => void get()}>{t(busy ? 'lab.numpyBusy' : 'lab.numpyGet')}</Button></div>;
  if (lib) return <div className="run-error"><p>{t('lab.noLib', { name: lib })}</p></div>;
  if (OURS.includes(e)) return <div className="run-error"><p>{t(`lab.err.${e}`)}</p></div>;
  const row = o.line ? code.split('\n')[o.line - 1]?.trim() : undefined;
  return <div className="run-error"><b>{e}</b>{!!o.line && (onLine ? <button type="button" onClick={() => onLine(o.line!)}>{t('lab.line', { n: o.line })}{row && <code>{row}</code>}</button> : <p>{t('lab.line', { n: o.line })}{row && <code>{row}</code>}</p>)}{kind && <p>{t(`lab.hint.${kind}`)}</p>}</div>;
}
export const Rows = ({ x }: { x: Table }) => <><div className="table" tabIndex={0}><table><thead><tr>{x.cols.map((c, i) => <th key={i}>{c}</th>)}</tr></thead><tbody>{x.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c ?? <i>NULL</i>}</td>)}</tr>)}</tbody></table></div><small>{t('lab.rows', { n: x.rows.length + x.more })}</small></>;
const secs = (ms: number) => t('lab.secs', { n: new Intl.NumberFormat(locale(), { maximumFractionDigits: 1 }).format(ms / 1000) });
export function Result({ o, live, code, onLine, onAgain }: { o: Out | null; live?: string; code: string; onLine?: (n: number) => void; onAgain?: () => void }) {
  if (!o) return <><h2>{t('lab.running')}</h2>{live && <pre>{live}</pre>}</>;
  const nothing = !o.out && !o.value && !o.error && !o.tables.length;
  return <><h2>{t(o.error ? 'lab.failed' : 'lab.output')}{o.ms >= 100 && <small>{secs(o.ms)}</small>}</h2>
    {o.out && <pre tabIndex={0}>{o.out}</pre>}{o.cut && <p className="p">{t('lab.cut')}</p>}{o.value && <pre className="value">{o.value}</pre>}{o.tables.map((x, i) => <Rows key={i} x={x} />)}{o.error && <RunError o={o} code={code} onLine={onLine} onAgain={onAgain} />}{nothing && <p className="p">{t('lab.silent')}</p>}</>;
}
/** L'esito di una domanda di codice, prova per prova: il segno si legge anche senza colore. */
export function Tests({ v, code }: { v: Verdict; code: string }) {
  return <>{v.lines.length > 0 && <ul className="tests">{v.lines.map((x, i) => <li key={i} className={x.ok ? 'ok' : 'no'}><i aria-hidden>{x.ok ? <CheckIcon size={16} weight="bold" /> : <XIcon size={16} weight="bold" />}</i><span><span className="sr">{t(x.ok ? 'mark.1' : 'mark.0')} </span>{x.name ? <code>{x.name}</code> : <b>{t(x.ok ? 'lab.sameOut' : 'lab.otherOut')}</b>}
    <small>{x.ok ? x.want : x.error ? x.error : x.printed ? t('lab.printed', { x: x.printed }) : t('lab.wanted', { a: x.want, b: x.got || t('lab.none') })}</small></span></li>)}</ul>}{v.run.error && !v.broken && <RunError o={v.run} code={code} />}{v.run.out && v.lines.length > 0 && !!v.lines[0]!.name && <details className="said-out"><summary>{t('lab.output')}</summary><pre>{v.run.out}</pre></details>}</>;
}
