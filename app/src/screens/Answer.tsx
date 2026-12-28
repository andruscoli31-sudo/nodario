import { CheckIcon } from '@phosphor-icons/react';
import { gapsOf, kindOf, options, plain, readExtra, type Asked, type Reply } from '@nodario/core';
import { useState } from 'react';
import { app, useLive } from '../app';
import { t } from '../i18n';
import { Markdown } from '../Markdown';
import { cx } from '../ui';
import { openCode } from './Lab';
import { CodeAnswer } from './CodeAnswer';

/**
 * Dove si risponde, a seconda del tipo. I campi di testo partono dal valore salvato e poi non si riscrivono mai:
 * la correzione automatica e la dettatura della tastiera lavorano indisturbate.
 */
export function Answer({ q, seed, reply, onReply }: { q: Asked; seed: string; reply: Reply | null; onReply: (r: Reply | null) => void }) {
  const kind = kindOf(q), list = Array.isArray(reply) ? reply : [];
  if (kind === 'code') return <CodeAnswer q={q} reply={typeof reply === 'string' ? reply : null} onReply={onReply} />;
  if (kind === 'choice') return <div className="picks" role="radiogroup" aria-label={t('answer.choose')}>{options(q, seed).map((o) => <button key={o} type="button" role="radio" aria-checked={reply === o} onClick={() => onReply(reply === o ? null : o)}><i aria-hidden>{reply === o && <CheckIcon size={18} weight="bold" />}</i><span>{plain(o)}</span></button>)}</div>;
  if (kind === 'order') return <Steps all={options(q, seed)} reply={list} onReply={onReply} />;
  if (kind === 'cloze') { const n = gapsOf(readExtra(q.extra).text!).length; return <div className="gaps">{Array.from({ length: n }, (_, i) => { const label = n > 1 ? t('answer.gapN', { n: i + 1 }) : t('answer.gap'); return <label key={i}>{n > 1 && <b aria-hidden>{i + 1}</b>}<input defaultValue={list[i] ?? ''} placeholder={label} aria-label={label} autoCapitalize="none" enterKeyHint="next" onChange={(e) => { const next = Array.from({ length: n }, (_x, j) => (j === i ? e.target.value : list[j] ?? '')); onReply(next.some((x) => x.trim()) ? next : null); }} /></label>; })}</div>; }
  if (kind === 'short') return <div className="gaps"><label><input defaultValue={typeof reply === 'string' ? reply : ''} placeholder={t('answer.short')} aria-label={t('answer.short')} autoCapitalize="none" enterKeyHint="done" onChange={(e) => onReply(e.target.value.trim() ? e.target.value : null)} /></label></div>;
  return <textarea defaultValue={typeof reply === 'string' ? reply : ''} placeholder={t('session.write')} aria-label={t('session.write')} autoCapitalize="sentences" onChange={(e) => onReply(e.target.value.trim() ? e.target.value : null)} />;
}
/** I passi si riconoscono dal posto, non dal testo: in una sequenza lo stesso passo può tornare due volte. */
function Steps({ all, reply, onReply }: { all: string[]; reply: string[]; onReply: (r: Reply | null) => void }) {
  const [on, setOn] = useState<number[]>(() => reply.reduce<number[]>((l, x) => { const i = all.findIndex((o, k) => o === x && !l.includes(k)); return i < 0 ? l : [...l, i]; }, []));
  const tap = (i: number) => { const next = on.includes(i) ? on.filter((x) => x !== i) : [...on, i]; setOn(next); onReply(next.length ? next.map((x) => all[x]!) : null); };
  return <><p className="how">{t('answer.order')}</p><div className="picks">{all.map((o, i) => <button key={i} type="button" aria-pressed={on.includes(i)} onClick={() => tap(i)}><i>{on.includes(i) ? on.indexOf(i) + 1 : ''}</i><span>{plain(o)}</span></button>)}</div></>;
}
/** Il testo di una domanda, con le immagini che stanno nella sua nota. */
export function Text({ q, src }: { q: Pick<Asked, 'note_id'>; src: string }) {
  const files = useLive(async () => (src.includes('![[') ? app.a.attachments(q.note_id) : []), [q.note_id, src]);
  return <Markdown src={src} files={files} onTry={(lang, body) => openCode({ lang, body, note: q.note_id })} />;
}
/** Che cosa si era risposto, con ogni pezzo segnato giusto o sbagliato: il segno si legge anche senza il colore. */
export function Given({ reply, parts, code }: { reply: Reply | null; parts?: (0 | 0.5 | 1)[]; code?: boolean }) {
  if (code && typeof reply === 'string') return <div className="wrote"><b>{t('session.wrote')}</b><pre className="mine" tabIndex={0}>{reply}</pre></div>;
  if (!Array.isArray(reply)) return reply ? <p className="wrote"><b>{t('session.wrote')}</b> {plain(reply)}</p> : null;
  const n = Math.max(parts?.length ?? 0, reply.length), list = Array.from({ length: n }, (_, i) => reply[i]?.trim() || '…');
  return <div className="wrote"><b>{t('session.wrote')}</b><ol>{list.map((x, i) => <li key={i} className={cx(parts?.[i] === 1 ? 'ok' : parts?.[i] === 0.5 ? 'half' : parts && 'no')}>{plain(x)}{parts && <small>{t(parts[i] === 1 ? 'mark.1' : parts[i] === 0.5 ? 'mark.0.5' : 'mark.0')}</small>}</li>)}</ol></div>;
}
