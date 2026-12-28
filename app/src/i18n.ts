import { app, Observable } from './app';
import { DICT } from './words';

export type Lang = 'it' | 'en' | 'zh';
const current = new Observable<Lang>('it');
const LOCALE: Record<Lang, string> = { it: 'it-IT', en: 'en-GB', zh: 'zh-CN' };
export const lang = (): string => LOCALE[current.value];
export const langCode = (): Lang => current.value;
export const useLang = () => [current.use()] as const;
export const guessLang = (): Lang => { const l = navigator.language.slice(0, 2); return l === 'it' || l === 'zh' ? l : 'en'; };
export function applyLang(l: Lang): void { document.documentElement.lang = l === 'zh' ? 'zh-Hans' : l; current.set(l); }
export async function setLang(l: Lang): Promise<void> { applyLang(l); await app.a.setSetting('lang', l); }

const COL: Record<Lang, number> = { it: 0, en: 1, zh: 2 };
/** `{n}` sostituisce un valore; `{n|uno|molti}` sceglie singolare o plurale. */
export function t(key: string, v: Record<string, string | number> = {}): string {
  const s = DICT[key]?.[COL[current.value]];
  if (s === undefined) { console.error('testo mancante:', key); return key; }
  const fill = (x: string): string => x.replace(/\{(\w+)(?:\|((?:[^{}|]|\{\w+\})*)\|((?:[^{}]|\{\w+\})*))?\}/g, (_, k: string, one?: string, many?: string) => (one === undefined ? String(v[k] ?? '') : fill(v[k] === 1 ? one : many!)));
  return fill(s);
}
const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(lang(), o);
export const dateTime = (ms: number): string => fmt({ day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(ms);
export const ago = (ms: number): string => { const d = new Date(ms); return fmt(d.toDateString() === new Date().toDateString() ? { hour: '2-digit', minute: '2-digit' } : d.getFullYear() === new Date().getFullYear() ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' }).format(ms); };
export function dayLabel(ms: number): string {
  const day = (x: number) => { const d = new Date(x); return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000); };
  const n = day(Date.now()) - day(ms);
  if (n <= 0) return t('today');
  if (n === 1) return t('yesterday');
  const s = n < 7 ? fmt({ weekday: 'long', day: 'numeric' }).format(ms) : fmt({ month: 'long', ...(new Date(ms).getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) }).format(ms);
  return s[0]!.toUpperCase() + s.slice(1);
}
export const bytes = (n: number): string => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : `${new Intl.NumberFormat(lang(), { maximumFractionDigits: 1 }).format(n / 1e6)} MB`);
export const actorName = (kind: string, id: string, model: string | null): string => (kind === 'user' ? t('me') : kind === 'system' ? t('onDevice') : kind === 'agent' ? (id ? t('agentName', { name: id }) : t('anAgent')) : t('aiName', { name: model ?? id }));
export function reasonText(r: string | null): string {
  if (!r) return '';
  if (r.startsWith('shared:')) return t('why.shared', { words: r.slice(7) });
  return r === 'name' ? t('why.name') : r === 'mentioned' ? t('why.mentioned') : r;
}
export const jobError = (e: string | null): string => (e ? (`err.${e}` in DICT ? t(`err.${e}`) : e.startsWith('HTTP') ? t('err.http', { code: e.slice(5) }) : t('err.other')) : '');
