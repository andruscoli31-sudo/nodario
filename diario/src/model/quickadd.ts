import { addDays, makeDT, toISODate, weekdayMon0 } from './dates';
import { normalize } from './text';
import type { ISODate, LocalDateTime, RecurrenceRule } from './types';

/**
 * Inserimento rapido in linguaggio naturale (E3), italiano e inglese.
 * Esempi: «lezione di cinese martedì 10-12», «dentista domani alle 15»,
 * «riunione 12/3 9:30-11», «corsa ogni lunedì 7-8», «cena venerdì 20:30».
 */

export interface QuickAddResult {
  title: string;
  start: LocalDateTime;
  end: LocalDateTime;
  rule?: RecurrenceRule;
  /** Parti riconosciute, per mostrarle all'utente. */
  recognized: string[];
}

const WEEKDAYS: Record<string, number> = {
  lunedi: 0,
  lun: 0,
  monday: 0,
  mon: 0,
  martedi: 1,
  mar: 1,
  tuesday: 1,
  tue: 1,
  mercoledi: 2,
  mer: 2,
  wednesday: 2,
  wed: 2,
  giovedi: 3,
  gio: 3,
  thursday: 3,
  thu: 3,
  venerdi: 4,
  ven: 4,
  friday: 4,
  fri: 4,
  sabato: 5,
  sab: 5,
  saturday: 5,
  sat: 5,
  domenica: 6,
  dom: 6,
  sunday: 6,
  sun: 6,
};

const MONTHS: Record<string, number> = {
  gennaio: 1,
  febbraio: 2,
  marzo: 3,
  aprile: 4,
  maggio: 5,
  giugno: 6,
  luglio: 7,
  agosto: 8,
  settembre: 9,
  ottobre: 10,
  novembre: 11,
  dicembre: 12,
  january: 1,
  february: 2,
  march: 3,
  april: 4,
  may: 5,
  june: 6,
  july: 7,
  august: 8,
  september: 9,
  october: 10,
  november: 11,
  december: 12,
  gen: 1,
  feb: 2,
  apr: 4,
  mag: 5,
  giu: 6,
  lug: 7,
  ago: 8,
  set: 9,
  ott: 10,
  nov: 11,
  dic: 12,
};

const WD_ALT = Object.keys(WEEKDAYS)
  .sort((a, b) => b.length - a.length)
  .join('|');
const MONTH_ALT = Object.keys(MONTHS)
  .sort((a, b) => b.length - a.length)
  .join('|');
const TIME = String.raw`(\d{1,2})(?:[:.](\d{2}))?`;

export function parseQuickAdd(
  input: string,
  today: ISODate = toISODate(new Date()),
  defaultDurationMin = 60,
): QuickAddResult | null {
  let s = ' ' + normalize(input) + ' ';
  const original = input;
  const recognized: string[] = [];
  let date: ISODate | null = null;
  let startMin: number | null = null;
  let endMin: number | null = null;
  let rule: RecurrenceRule | undefined;

  const take = (re: RegExp): RegExpExecArray | null => {
    const m = re.exec(s);
    if (m) {
      recognized.push(m[0].trim());
      s = s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length);
    }
    return m;
  };

  // Ricorrenze
  let m = take(new RegExp(String.raw`\s(?:ogni|every)\s(${WD_ALT})\s`));
  if (m) {
    const wd = WEEKDAYS[m[1]!]!;
    date = nextWeekday(today, wd, true);
    rule = { freq: 'weekly', interval: 1 };
  } else if (take(/\s(ogni giorno|tutti i giorni|every day|daily)\s/)) rule = { freq: 'daily', interval: 1 };
  else if (take(/\s(ogni settimana|every week|weekly)\s/)) rule = { freq: 'weekly', interval: 1 };
  else if (take(/\s(ogni mese|every month|monthly)\s/)) rule = { freq: 'monthly', interval: 1 };
  else if (take(/\s(ogni anno|every year|yearly)\s/)) rule = { freq: 'yearly', interval: 1 };

  // Intervallo orario «10-12», «dalle 10 alle 12», «9:30-11», «from 9 to 11»
  m = take(new RegExp(String.raw`\s(?:dalle\s|from\s)?${TIME}\s?(?:-|–|alle|to|a)\s?${TIME}\s`));
  if (m && validTime(m[1], m[2]) && validTime(m[3], m[4])) {
    startMin = toMin(m[1], m[2]);
    endMin = toMin(m[3], m[4]);
  } else {
    m =
      take(new RegExp(String.raw`\s(?:alle|all'|ore|at|@)\s?${TIME}\s`)) ??
      take(new RegExp(String.raw`\s(\d{1,2})[:.](\d{2})\s`));
    if (m && validTime(m[1], m[2])) startMin = toMin(m[1], m[2]);
  }

  // Date
  if (!date) {
    if (take(/\s(oggi|today)\s/)) date = today;
    else if (take(/\s(dopodomani|day after tomorrow)\s/)) date = addDays(today, 2);
    else if (take(/\s(domani|tomorrow)\s/)) date = addDays(today, 1);
    else if ((m = take(new RegExp(String.raw`\s(?:(prossimo|prossima|next)\s)?(${WD_ALT})\s`)))) {
      date = nextWeekday(today, WEEKDAYS[m[2]!]!, !m[1]);
    } else if ((m = take(new RegExp(String.raw`\s(\d{1,2})\s(${MONTH_ALT})(?:\s(\d{4}))?\s`)))) {
      date = resolveDMY(today, Number(m[1]), MONTHS[m[2]!]!, m[3] ? Number(m[3]) : null);
    } else if ((m = take(/\s(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\s/))) {
      const y = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : null;
      date = resolveDMY(today, Number(m[1]), Number(m[2]), y);
    } else if ((m = take(/\s(?:il|on the)\s(\d{1,2})\s/))) {
      date = resolveDMY(today, Number(m[1]), null, null);
    }
  }
  if (!date && startMin == null && !rule) return null;
  if (!date) date = today;
  if (startMin == null) startMin = 9 * 60;
  if (endMin == null) endMin = startMin + defaultDurationMin;
  if (endMin <= startMin) endMin += 1440; // attraversa la mezzanotte: «22-2»

  const title = cleanTitle(original, recognized) || '';
  return { title, start: makeDT(date, startMin), end: makeDT(date, endMin), rule, recognized };
}

function validTime(h?: string, mi?: string) {
  const H = Number(h),
    M = Number(mi ?? 0);
  return H >= 0 && H <= 24 && M >= 0 && M < 60 && !(H === 24 && M > 0);
}
function toMin(h?: string, mi?: string) {
  return Number(h) * 60 + Number(mi ?? 0);
}

function nextWeekday(today: ISODate, wd: number, allowToday: boolean): ISODate {
  const cur = weekdayMon0(today);
  let diff = (wd - cur + 7) % 7;
  if (diff === 0 && !allowToday) diff = 7;
  return addDays(today, diff);
}

function resolveDMY(today: ISODate, d: number, mo: number | null, y: number | null): ISODate | null {
  const ty = Number(today.slice(0, 4)),
    tm = Number(today.slice(5, 7));
  const month = mo ?? tm;
  let year = y ?? ty;
  const make = (yy: number, mm: number) =>
    `${yy}-${String(mm).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  let k = make(year, month);
  if (!y && k < today) {
    if (mo) year++;
    k = mo ? make(year, month) : make(month === 12 ? ty + 1 : ty, month === 12 ? 1 : month + 1);
  }
  return /^\d{4}-\d{2}-\d{2}$/.test(k) && !isNaN(new Date(k).getTime()) ? k : null;
}

/** Rimuove dal testo originale le parti riconosciute, preservando maiuscole e accenti del titolo. */
function cleanTitle(original: string, recognized: string[]): string {
  const words = original.split(/\s+/);
  const recWords = new Set(recognized.flatMap((r) => r.split(/\s+/)));
  const kept = words.filter((w) => !recWords.has(normalize(w)));
  return kept
    .join(' ')
    .replace(/\s+(di|del|il|alle|on|at)$/i, '')
    .trim();
}
