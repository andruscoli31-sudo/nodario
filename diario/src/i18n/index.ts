import { computed, signal } from '@preact/signals';
import { it, type Dict } from './it';
import { en } from './en';
import type { Locale } from '../model/types';

const DICTS: Record<Locale, Dict> = { it, en };

export const locale = signal<Locale>('it');
export const dict = computed<Dict>(() => DICTS[locale.value] ?? it);

/** Testi correnti. Nei componenti: `const t = useT()`. */
export function useT(): Dict {
  return dict.value;
}
export function t(): Dict {
  return dict.value;
}

export function setLocale(l: Locale) {
  locale.value = l;
  document.documentElement.lang = l;
}

export function detectLocale(): Locale {
  return (navigator.language || 'it').toLowerCase().startsWith('it') ? 'it' : 'en';
}

/* Formattatori di data legati alla lingua */
export function fmtDate(iso: string, opts: Intl.DateTimeFormatOptions): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y!, m! - 1, d!).toLocaleDateString(dict.value.locale, opts);
}
export const fmtLong = (iso: string) =>
  fmtDate(iso, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
export const fmtMedium = (iso: string) => fmtDate(iso, { day: 'numeric', month: 'long', year: 'numeric' });
export const fmtShort = (iso: string) => fmtDate(iso, { weekday: 'short', day: 'numeric', month: 'short' });
export const fmtWeekday = (iso: string) => fmtDate(iso, { weekday: 'long' });
export const fmtNum = (n: number, digits = 1) =>
  n.toLocaleString(dict.value.locale, { maximumFractionDigits: digits });
export function fmtBytes(n: number) {
  const u = ['B', 'kB', 'MB', 'GB'];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) {
    n /= 1024;
    i++;
  }
  return `${fmtNum(n, i ? 1 : 0)} ${u[i]}`;
}
