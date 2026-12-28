import { CheckIcon, ExclamationMarkIcon } from '@phosphor-icons/react';
import { daysTo, type Asked, type Range, type TopicState, type Vote } from '@nodario/core';
import { useEffect } from 'react';
import { lang, t } from './i18n';
import { lineOf } from './palette';
import { theme } from './theme';
import { cx } from './ui';

const DAY = 86_400_000;
/** Tra quanto torna una domanda, in parole brevi. */
export function until(ms: number): string {
  const d = Math.round(ms / DAY);
  if (ms < DAY / 2) return ms < 3_600_000 ? t('in.min', { n: Math.max(1, Math.round(ms / 60_000)) }) : t('in.hours', { n: Math.round(ms / 3_600_000) });
  if (d < 45) return t('in.days', { n: Math.max(1, d) });
  if (d < 350) return t('in.months', { n: Math.max(2, Math.round(d / 30.4)) });
  return t('in.years', { n: new Intl.NumberFormat(lang(), { maximumFractionDigits: 1 }).format(d / 365) });
}
export const minutes = (n: number, ms: number): number => Math.max(1, Math.round((n * ms) / 60_000));
export const VOTES: [Vote, string][] = [[1, 'vote.1'], [2, 'vote.2'], [3, 'vote.3'], [4, 'vote.4']];

/** «Esame tra 8 giorni», contando le giornate. */
export const examIn = (at: number): string => { const n = daysTo(at, Date.now()); return n <= 0 ? t('exam.today') : n === 1 ? t('exam.tomorrow') : t('exam.in', { n }); };
/** Dove sta oggi nella nota il passaggio da cui nasce la domanda. */
export const spot = (q: Asked): Range | undefined => (q.passage && q.passage.state !== 'lost' ? [q.passage.start, q.passage.end] : undefined);

/** La fermata di un argomento: la forma dice lo stato anche senza colori. */
export const Stop = ({ state, size = 36 }: { state: TopicState; size?: number }) => (
  <span className={cx('tstop', state)} style={{ width: size, height: size }} aria-hidden>{state === 'solid' ? <CheckIcon size={size * 0.56} weight="bold" /> : state === 'slipping' ? <ExclamationMarkIcon size={size * 0.62} weight="bold" /> : null}</span>
);
const over: { key: object; on: string }[] = [];
const paint = () => theme.header(over.at(-1)?.on ?? null);
/** Finché la schermata è aperta, orologio e batteria si adattano al colore della sua testata. */
export function useHeader(color: string | null | undefined, plain?: string): void {
  const on = color === undefined ? null : plain ?? lineOf(color)[1];
  useEffect(() => {
    if (!on) return;
    const x = { key: {}, on };
    over.push(x); paint();
    return () => { over.splice(over.indexOf(x), 1); paint(); };
  }, [on]);
}
