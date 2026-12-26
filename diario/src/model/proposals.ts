import { addDays, dateOf, fromInstant, isValidISODate, isValidLocalDateTime, makeDT, minutesBetween } from './dates';
import type { ParsedICSEvent } from './ics';
import { normalize } from './text';
import { isKnownZone, wallToInstant } from './tz';
import type { CalEvent, ISODate, LocalDateTime, Occurrence, RecurrenceRule } from './types';

/**
 * Proposte degli agenti. Logica pura, usata sia dal telefono sia dal server: leggere una richiesta,
 * riconoscere i doppioni, trasformare una proposta accettata in un impegno.
 * Tutto ciò che arriva da fuori è un dato: si pulisce, si accorcia e si mostra come testo semplice.
 */
export type Action = 'add' | 'move' | 'cancel';
export type Certainty = 'alta' | 'media' | 'bassa';
export const UNSURE = ['data', 'ora', 'fine', 'luogo', 'ripetizione', 'titolo'] as const;
export type Unsure = (typeof UNSURE)[number];

export interface Draft {
  action: Action;
  title: string;
  /** «YYYY-MM-DDTHH:mm», oppure solo la data se l'ora non c'è o l'impegno dura tutto il giorno. */
  start: string;
  end?: string;
  allDay?: boolean;
  timezone?: string;
  rule?: RecurrenceRule;
  place?: string;
  note?: string;
  category?: string;
  reminders?: number[];
  /** Da dove viene, a parole: «Email di segreteria@…, 3 gennaio». */
  source?: string;
  /** Perché viene proposto. */
  reason?: string;
  certainty?: Certainty;
  unsure?: Unsure[];
  /** Identificativo della fonte (per esempio l'id dell'email): evita i doppioni. */
  ref?: string;
  /** Solo per spostare o annullare: impegno e data dell'occorrenza. */
  target?: { eventId: string; date?: ISODate };
}

export type ProposalState = 'pending' | 'accepted' | 'rejected' | 'replaced' | 'undone';
export interface Proposal extends Draft {
  id: string;
  /** Nome dell'agente; per ciò che è stato incollato a mano, null. */
  agent: string | null;
  state: ProposalState;
  /** Aggiunto dall'agente senza passare dalla conferma. */
  direct?: boolean;
  /** Proposta precedente sulla stessa cosa, di cui questa è l'aggiornamento. */
  updates?: { id: string; state: ProposalState; start: string; place?: string };
  eventId?: string;
  createdAt: number;
  decidedAt?: number;
  /** Decisione presa qui e non ancora arrivata al server. */
  unsent?: boolean;
  /** Stato che il server conosce, finché la decisione non è arrivata. */
  was?: ProposalState;
}

export const LIMITS = { title: 200, place: 200, note: 4000, category: 60, source: 300, reason: 500, ref: 300, many: 50 };
/** Le proposte rifiutate si ritrovano per 60 giorni; per non riproporle se ne ricorda l'impronta più a lungo. */
export const REJECTED_DAYS = 60;

export class DraftError extends Error {}

type Any = Record<string, unknown>;
// Caratteri invisibili e di controllo: possono nascondere testo o capovolgerlo a schermo.
// eslint-disable-next-line no-control-regex
const HIDDEN = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]|[\u{e0000}-\u{e007f}]/gu;
const clean = (v: unknown, max: number, lines = false): string | undefined => {
  if (typeof v !== 'string' && typeof v !== 'number') return undefined;
  const s = String(v).replace(/\r\n?/g, '\n').replace(HIDDEN, '');
  const t = (lines ? s.replace(/\n{3,}/g, '\n\n') : s.replace(/\s+/g, ' ')).trim();
  return t ? [...t].slice(0, max).join('') : undefined;
};

const pick = (o: Any, ...names: string[]) => {
  for (const n of names) if (o[n] !== undefined && o[n] !== null && o[n] !== '') return o[n];
  return undefined;
};

/** Data o data e ora. Un orario con lo scarto dal meridiano («Z», «+01:00») diventa un istante in UTC. */
function when(v: unknown): { at: string; utc?: boolean } | null {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (isValidISODate(s)) return { at: s };
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?$/i.exec(s);
  if (!m) return null;
  const at = `${m[1]}T${m[2]!.padStart(2, '0')}:${m[3]}`;
  if (!isValidLocalDateTime(at)) return null;
  if (!m[4]) return { at };
  const off = /^z$/i.test(m[4]) ? 0 : (m[4][0] === '-' ? -1 : 1) * (Number(m[4].slice(1, 3)) * 60 + Number(m[4].slice(-2)));
  const [y, mo, d, h, mi] = at.split(/[-T:]/).map(Number) as [number, number, number, number, number];
  return { at: new Date(Date.UTC(y, mo - 1, d, h, mi) - off * 60_000).toISOString().slice(0, 16), utc: true };
}

const FREQ: Record<string, RecurrenceRule['freq']> = {
  day: 'daily', daily: 'daily', giorno: 'daily', week: 'weekly', weekly: 'weekly', settimana: 'weekly',
  month: 'monthly', monthly: 'monthly', mese: 'monthly', year: 'yearly', yearly: 'yearly', anno: 'yearly',
};
const SURE: Record<string, Certainty> = { alta: 'alta', high: 'alta', sicura: 'alta', certain: 'alta', media: 'media', medium: 'media', bassa: 'bassa', low: 'bassa' };
const UNSURE_NAMES: Record<string, Unsure> = {
  data: 'data', date: 'data', day: 'data', ora: 'ora', orario: 'ora', time: 'ora', start: 'ora', fine: 'fine', end: 'fine',
  luogo: 'luogo', place: 'luogo', location: 'luogo', ripetizione: 'ripetizione', repeat: 'ripetizione', recurrence: 'ripetizione', titolo: 'titolo', title: 'titolo',
};

/**
 * Legge una richiesta, da un agente o da un testo incollato. Non inventa nulla: senza un'ora
 * l'impegno resta senza ora, e lo si segna tra le cose da verificare.
 */
export function readDraft(input: unknown): Draft {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new DraftError('Ogni proposta è un oggetto');
  const o = input as Any;
  const action = (pick(o, 'action', 'azione') ?? 'add') as Action;
  if (!['add', 'move', 'cancel'].includes(action)) throw new DraftError('action: add, move oppure cancel');
  const title = clean(pick(o, 'title', 'titolo', 'summary'), LIMITS.title);
  if (!title && action === 'add') throw new DraftError('Manca il titolo (title)');
  const d: Draft = { action, title: title ?? '', start: '' };

  const t = pick(o, 'target') as Any | undefined;
  const eventId = clean(pick(o, 'event_id', 'eventId') ?? t?.eventId, 80);
  const date = pick(o, 'occurrence_date') ?? t?.date;
  if (action !== 'add') {
    if (!eventId) throw new DraftError('Manca event_id: leggilo dall’agenda');
    d.target = { eventId, ...(isValidISODate(date) ? { date } : {}) };
  }

  const s = when(pick(o, 'start', 'inizio', 'date', 'data'));
  if (!s && action !== 'cancel') throw new DraftError('start: serve una data «2027-01-31» o una data e ora «2027-01-31T15:00»');
  const e = when(pick(o, 'end', 'fine'));
  const zone = clean(pick(o, 'timezone', 'fuso'), 60);
  if (zone && !isKnownZone(zone)) throw new DraftError('timezone: serve un nome come Europe/Rome');
  if (s) {
    d.start = s.at;
    const timed = s.at.length > 10;
    const allDay = pick(o, 'all_day', 'allDay', 'tutto_il_giorno') === true;
    if (s.utc) d.timezone = 'UTC';
    else if (zone && timed) d.timezone = zone;
    if (allDay) {
      d.allDay = true;
      d.start = dateOf(s.at);
      delete d.timezone;
      if (e && dateOf(e.at) > d.start) d.end = dateOf(e.at);
    } else if (e && timed && e.at.length > 10 && !!e.utc === !!s.utc) {
      if (e.at <= s.at) throw new DraftError('end deve venire dopo start');
      if (minutesBetween(s.at, e.at) > 60 * 24 * 31) throw new DraftError('Un impegno dura al massimo 31 giorni');
      d.end = e.at;
    } else if (e && !timed && dateOf(e.at) > s.at) d.end = dateOf(e.at);
  }

  const rep = pick(o, 'repeat', 'ripeti', 'recurrence', 'rule');
  if (rep && typeof rep === 'object') {
    const r = rep as Any;
    const freq = FREQ[String(pick(r, 'every', 'ogni', 'freq') ?? '').toLowerCase()];
    if (!freq) throw new DraftError('repeat.every: day, week, month oppure year');
    const until = pick(r, 'until', 'fino_al');
    const n = Number(pick(r, 'interval', 'intervallo') ?? 1);
    d.rule = {
      freq,
      interval: Number.isInteger(n) && n >= 1 && n <= 60 ? n : 1,
      ...(isValidISODate(until) && until >= dateOf(d.start) ? { until } : {}),
    };
  }
  const put = <K extends 'place' | 'note' | 'category' | 'source' | 'reason' | 'ref'>(k: K, v: unknown, lines = false) => {
    const x = clean(v, LIMITS[k], lines);
    if (x) d[k] = x;
  };
  put('place', pick(o, 'place', 'location', 'luogo'));
  put('note', pick(o, 'note', 'notes', 'nota', 'description'), true);
  put('category', pick(o, 'category', 'categoria'));
  put('source', pick(o, 'source', 'fonte'));
  put('reason', pick(o, 'reason', 'motivo'));
  put('ref', pick(o, 'ref', 'riferimento'));
  const rem = pick(o, 'reminders', 'promemoria');
  if (Array.isArray(rem)) {
    const l = [...new Set(rem.map(Number).filter((x) => Number.isInteger(x) && x >= 0 && x <= 60 * 24 * 60))].slice(0, 5);
    if (l.length) d.reminders = l.sort((a, b) => a - b);
  }
  const sure = SURE[String(pick(o, 'certainty', 'certezza') ?? '').toLowerCase()];
  if (sure) d.certainty = sure;
  const uns = pick(o, 'uncertain', 'unsure', 'incerti');
  const set = new Set((Array.isArray(uns) ? uns : []).map((x) => UNSURE_NAMES[String(x).toLowerCase()]).filter((x): x is Unsure => !!x));
  if (d.start.length === 10 && !d.allDay && action !== 'cancel') set.add('ora');
  if (set.size) d.unsure = UNSURE.filter((x) => set.has(x));
  return d;
}

/* ---------------- Doppioni ---------------- */

const STOP = new Set('il lo la i gli le un uno una di a da in con su per tra fra e o del dello della dei degli delle al allo alla ai agli alle dal dallo dalla dai dagli dalle nel nella sul sulla the of at with for and to an on ore visita appuntamento'.split(' '));
const words = (s: string) => {
  const all = normalize(s).match(/[\p{L}\p{N}]+/gu) ?? [];
  const l = all.filter((w) => !STOP.has(w) && !/^\d+$/.test(w));
  return new Set(l.length ? l : all);
};
/** Quanto si somigliano due titoli, da 0 a 1: parole in comune sul titolo più corto. */
export function likeness(a: string, b: string): number {
  const x = words(a), y = words(b);
  if (!x.size || !y.size) return normalize(a) === normalize(b) ? 1 : 0;
  let n = 0;
  for (const w of x) if (y.has(w)) n++;
  return n / Math.min(x.size, y.size);
}
const instant = (at: string, tz?: string): string => {
  if (!tz || at.length === 10) return at;
  const [y, m, d, h, mi] = at.split(/[-T:]/).map(Number) as [number, number, number, number, number];
  return new Date(wallToInstant({ y, m, d, h, mi }, tz)).toISOString().slice(0, 16);
};
const sameStart = (a: Draft, b: Draft) =>
  a.start === b.start && (a.timezone ?? '') === (b.timezone ?? '')
    ? true
    : !!a.timezone && !!b.timezone && instant(a.start, a.timezone) === instant(b.start, b.timezone);
const blank = (s?: string) => normalize(s ?? '').replace(/[^\p{L}\p{N}]+/gu, '');
/** Cambia davvero qualcosa per chi deve presentarsi? Un titolo riscritto o una nota diversa non contano. */
function changed(a: Draft, b: Draft): boolean {
  if (!sameStart(a, b)) return true;
  if (b.end && a.end !== b.end) return true;
  if (b.place && blank(a.place) !== blank(b.place)) return true;
  return !!b.rule && JSON.stringify(a.rule ?? null) !== JSON.stringify(b.rule);
}

export type Verdict = { kind: 'new' } | { kind: 'seen'; id: string } | { kind: 'update'; id: string };

/**
 * Confronta una proposta con quelle già viste, in qualunque stato. Una già vista, accettata o
 * rifiutata non torna; se la fonte ha cambiato orario o luogo, è un aggiornamento.
 */
export function judge(d: Draft, seen: (Draft & Pick<Proposal, 'id' | 'state'>)[]): Verdict {
  let update: string | null = null;
  // Dalla più recente: l'ultima versione conosciuta è quella con cui confrontarsi.
  for (let i = seen.length - 1; i >= 0; i--) {
    const p = seen[i]!;
    if (p.action !== d.action) continue;
    if (d.action !== 'add') {
      if (p.target?.eventId === d.target?.eventId && (p.target?.date ?? '') === (d.target?.date ?? '') && !changed(p, d))
        return { kind: 'seen', id: p.id };
      continue;
    }
    const like = likeness(p.title, d.title);
    const sameRef = !!d.ref && p.ref === d.ref;
    if (sameRef && like >= 0.5) {
      if (!changed(p, d)) return { kind: 'seen', id: p.id };
      if (p.state !== 'replaced') update ??= p.id;
    } else if (like >= 0.6 && sameStart(p, d)) return { kind: 'seen', id: p.id };
  }
  return update ? { kind: 'update', id: update } : { kind: 'new' };
}

/* ---------------- Dal telefono: proposta → impegno ---------------- */

/** Orari della proposta nel fuso di questo telefono. */
export function localTimes(p: Draft): { start: LocalDateTime; end: LocalDateTime; allDay: boolean; guessedEnd: boolean } {
  if (p.start.length === 10) {
    // Le date di fine sono comprese: «dal 3 al 5» finisce alla mezzanotte dopo il 5.
    return { start: `${p.start}T00:00`, end: `${addDays(p.end ?? p.start, 1)}T00:00`, allDay: true, guessedEnd: false };
  }
  const here = (at: string) => {
    if (!p.timezone) return at;
    const [y, m, d, h, mi] = at.split(/[-T:]/).map(Number) as [number, number, number, number, number];
    return fromInstant(wallToInstant({ y, m, d, h, mi }, p.timezone));
  };
  const start = here(p.start);
  return { start, end: p.end ? here(p.end) : makeDT(dateOf(start), Number(start.slice(11, 13)) * 60 + Number(start.slice(14)) + 60), allDay: false, guessedEnd: !p.end };
}

/** L'impegno nasce sempre con lo stesso identificativo: accettare la proposta su due telefoni ne crea uno solo. */
export const eventIdOf = (proposalId: string) => 'e-' + proposalId;

export function toEvent(p: Proposal, categoryId: string | null, reminders: number[], now: number): CalEvent {
  const { start, end, allDay } = localTimes(p);
  return {
    id: eventIdOf(p.id),
    title: p.title,
    note: p.note ?? '',
    start,
    end,
    ...(allDay ? { allDay: true } : {}),
    categoryId,
    ...(p.rule ? { rule: p.rule } : {}),
    ...(p.place ? { place: p.place } : {}),
    reminders: p.reminders ?? reminders,
    origin: {
      proposal: p.id,
      agent: p.agent ?? '',
      ...(p.source ? { source: p.source } : {}),
      ...(p.direct ? { direct: true } : {}),
    },
    createdAt: now,
    updatedAt: now,
  };
}

export interface Warnings {
  past: boolean;
  /** Impegno molto simile già in agenda. */
  similar?: Occurrence;
  overlaps: Occurrence[];
}
export function warnings(p: Proposal, on: (from: ISODate, to: ISODate) => Occurrence[], now: LocalDateTime): Warnings {
  if (p.action === 'cancel') return { past: false, overlaps: [] };
  const { start, end, allDay } = localTimes(p);
  const past = end <= now && !p.rule;
  const near = on(addDays(dateOf(start), -1), addDays(dateOf(end), 1)).filter((o) => o.eventId !== p.target?.eventId && o.eventId !== eventIdOf(p.id));
  const similar = near.find((o) => dateOf(o.start) === dateOf(start) && likeness(o.title, p.title) >= 0.6);
  const overlaps = allDay
    ? []
    : near.filter((o) => o !== similar && !o.allDay && !o.external?.allDay && o.start < end && o.end > start);
  return { past, overlaps, ...(similar ? { similar } : {}) };
}

/* ---------------- Testo incollato ---------------- */

/** Elenco JSON scritto da un'AI: può essere dentro un blocco di codice o in mezzo ad altre parole. */
export function readPasted(text: string): { drafts: Draft[]; errors: string[] } {
  const spots = [text, ...[...text.matchAll(/```[a-z]*\s*([\s\S]*?)```/gi)].map((m) => m[1]!)];
  const a = text.indexOf('['), b = text.lastIndexOf(']'), c = text.indexOf('{'), e = text.lastIndexOf('}');
  if (a >= 0 && b > a) spots.push(text.slice(a, b + 1));
  if (c >= 0 && e > c) spots.push(text.slice(c, e + 1));
  for (const s of spots) {
    let v: unknown;
    try {
      v = JSON.parse(s);
    } catch {
      continue;
    }
    const o = v as Any;
    const list = Array.isArray(v) ? v : ((pick(o, 'proposals', 'proposte', 'events', 'eventi', 'impegni') as unknown[] | undefined) ?? [v]);
    if (!Array.isArray(list)) continue;
    const drafts: Draft[] = [], errors: string[] = [];
    for (const x of list.slice(0, 200))
      try {
        drafts.push(readDraft({ ...(x as Any), action: 'add' }));
      } catch (err) {
        errors.push(err instanceof DraftError ? err.message : 'Voce non leggibile');
      }
    if (drafts.length || errors.length) return { drafts, errors };
  }
  return { drafts: [], errors: [] };
}

export function fromICS(list: ParsedICSEvent[]): Draft[] {
  return list
    .filter((e) => !e.recurrenceId)
    .slice(0, 200)
    .map((e) => {
      const allDay = e.start.endsWith('T00:00') && e.end.endsWith('T00:00');
      return readDraft({
        title: e.title || '—',
        start: allDay ? dateOf(e.start) : e.start,
        end: allDay ? addDays(dateOf(e.end), -1) : e.end,
        all_day: allDay,
        note: e.note,
        category: e.category,
        reminders: e.reminders,
        ref: e.uid,
        ...(e.rule ? { repeat: e.rule } : {}),
      });
    });
}
