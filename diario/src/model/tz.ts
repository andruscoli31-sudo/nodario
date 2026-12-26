/**
 * Fusi orari per i calendari esterni (seconda mandata, punto 3; DECISIONS D36).
 * Nessuna tabella propria: si usa il database dei fusi del sistema tramite Intl.
 */

export interface Wall {
  y: number;
  m: number; // 1–12
  d: number;
  h: number;
  mi: number;
  s?: number;
}

const fmtCache = new Map<string, Intl.DateTimeFormat>();

function formatter(tz: string): Intl.DateTimeFormat {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    fmtCache.set(tz, f);
  }
  return f;
}

/** Il fuso è conosciuto dal sistema? */
export function isKnownZone(tz: string): boolean {
  try {
    formatter(tz);
    return true;
  } catch {
    return false;
  }
}

/** Scarto del fuso (ms) in un istante: ora locale del fuso − UTC. */
export function zoneOffset(instant: number, tz: string): number {
  const parts = formatter(tz).formatToParts(new Date(instant));
  const v = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUTC = Date.UTC(v('year'), v('month') - 1, v('day'), v('hour') % 24, v('minute'), v('second'));
  return asUTC - Math.floor(instant / 1000) * 1000;
}

/**
 * Istante di un orario «da muro» in un fuso, in due passaggi. Nel buco del passaggio all'ora legale
 * (le 02:30 che non esistono) si va avanti di un'ora, come fanno i calendari comuni.
 */
export function wallToInstant(w: Wall, tz: string): number {
  const guess = Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi, w.s ?? 0);
  const o1 = zoneOffset(guess, tz);
  const o2 = zoneOffset(guess - o1, tz);
  return guess - (o1 === o2 ? o1 : o2);
}

/** Nomi di fuso di Windows (Outlook, Exchange) più comuni → IANA. */
const WINDOWS: Record<string, string> = {
  'W. Europe Standard Time': 'Europe/Berlin',
  'Romance Standard Time': 'Europe/Paris',
  'Central Europe Standard Time': 'Europe/Budapest',
  'Central European Standard Time': 'Europe/Warsaw',
  'GMT Standard Time': 'Europe/London',
  'Greenwich Standard Time': 'Atlantic/Reykjavik',
  'E. Europe Standard Time': 'Europe/Chisinau',
  'FLE Standard Time': 'Europe/Kiev',
  'GTB Standard Time': 'Europe/Bucharest',
  'Russian Standard Time': 'Europe/Moscow',
  'Eastern Standard Time': 'America/New_York',
  'Central Standard Time': 'America/Chicago',
  'Mountain Standard Time': 'America/Denver',
  'Pacific Standard Time': 'America/Los_Angeles',
  'Tokyo Standard Time': 'Asia/Tokyo',
  'China Standard Time': 'Asia/Shanghai',
  'India Standard Time': 'Asia/Kolkata',
  'AUS Eastern Standard Time': 'Australia/Sydney',
  UTC: 'UTC',
  'Coordinated Universal Time': 'UTC',
};

/**
 * Riconosce il TZID di un file ICS: nome IANA, nome di Windows, o un IANA dentro testo libero
 * («/Europe/Rome», «(GMT+01:00) Europe/Rome»). Null se sconosciuto: allora l'orario è «fluttuante».
 */
export function resolveTZID(tzid: string | undefined): string | null {
  if (!tzid) return null;
  const t = tzid.replace(/^"|"$/g, '').trim();
  if (isKnownZone(t) && /\//.test(t)) return t;
  if (WINDOWS[t]) return WINDOWS[t];
  const m = /([A-Z][A-Za-z]+\/[A-Za-z_]+(?:\/[A-Za-z_]+)?)/.exec(t);
  if (m && isKnownZone(m[1]!)) return m[1]!;
  if (/^(UTC|GMT|Z)$/i.test(t)) return 'UTC';
  return null;
}
