import { computed } from '@preact/signals';
import { fmtShort, t } from '../i18n';
import { addMinutes, dateOf, fromInstant, hhmm, minutesBetween, minutesOf } from '../model/dates';
import { parseICS } from '../model/ics';
import { newId } from '../model/ids';
import {
  eventIdOf,
  fromICS,
  judge,
  localTimes,
  readPasted,
  REJECTED_DAYS,
  toEvent,
  warnings,
  type Draft,
  type Proposal,
} from '../model/proposals';
import type { CalEvent } from '../model/types';
import { flushUndo, undoable } from '../ui/feedback';
import {
  categories,
  createEvent,
  editEvent,
  eventIndex,
  occurrencesBetween,
  proposals,
  removeEvent,
  repo,
  settings,
} from './store';

/**
 * Ciò che un'AI ha proposto e la persona deve decidere. Le decisioni valgono subito, anche senza
 * rete: il server le riceve alla prima sincronizzazione.
 */
export const pending = computed(() =>
  proposals.value
    .filter((p) => p.state === 'pending')
    .sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : a.createdAt - b.createdAt)),
);
/** Decise, dalla più recente. Le rifiutate restano ritrovabili per 60 giorni. */
export const decided = computed(() =>
  proposals.value
    .filter((p) => p.state !== 'pending' && p.state !== 'replaced')
    .filter((p) => p.state !== 'rejected' || (p.decidedAt ?? 0) > Date.now() - REJECTED_DAYS * 86_400_000)
    .sort((a, b) => (b.decidedAt ?? 0) - (a.decidedAt ?? 0)),
);
const key = (p: Proposal) => whenOf(p).start;
/** Quando: dalla proposta o, per un annullamento, dall'impegno che riguarda. */
export function whenOf(p: Proposal): { start: string; end: string; allDay: boolean; guessedEnd: boolean } {
  if (p.start) return localTimes(p);
  const e = p.target && eventIndex.get(p.target.eventId);
  if (!e) return { start: '9999-12-31T00:00', end: '9999-12-31T00:00', allDay: false, guessedEnd: false };
  const move = (at: string) => (p.target!.date ? p.target!.date + at.slice(10) : at);
  return { start: move(e.start), end: move(e.end), allDay: !!e.allDay, guessedEnd: false };
}
export const targetOf = (p: Proposal): CalEvent | undefined => (p.target ? eventIndex.get(p.target.eventId) : undefined);
export const warn = (p: Proposal) => warnings(p, occurrencesBetween, fromInstant(Date.now()));

/** Una riga per il widget. */
export function proposalLine(p: Proposal): string {
  const w = whenOf(p);
  const day = w.start < '9999' ? fmtShort(dateOf(w.start)) : '';
  return `${[day, w.allDay ? '' : hhmm(minutesOf(w.start))].filter(Boolean).join(' ')}  ${p.title}`;
}

const categoryOf = (p: Draft) => {
  const n = p.category?.trim().toLowerCase();
  return n ? (categories.peek().find((c) => c.name.toLowerCase() === n)?.id ?? null) : null;
};
/** L'impegno come sarebbe accettando la proposta così com'è. */
export function asEvent(p: Proposal): CalEvent {
  const ev = targetOf(p);
  if (p.action === 'add' || !ev) return toEvent(p, categoryOf(p), [...settings.peek().defaultReminders], Date.now());
  const { rule: _r, exceptions: _e, ...one } = ev;
  return { ...one, ...newTimes(p, ev), ...(p.place ? { place: p.place } : {}) };
}
/** Nuovi orari; senza una fine dichiarata si mantiene la durata che l'impegno aveva. */
function newTimes(p: Proposal, ev: CalEvent) {
  const w = localTimes(p);
  const end =
    w.guessedEnd && !ev.allDay && !w.allDay ? addMinutes(w.start, minutesBetween(ev.start, ev.end)) : w.end;
  return { start: w.start, end, allDay: w.allDay };
}

async function store(list: Proposal[]) {
  const m = new Map(list.map((p) => [p.id, p]));
  const rest = proposals.peek().map((p) => m.get(p.id) ?? p);
  const known = new Set(rest.map((p) => p.id));
  proposals.value = [...rest, ...list.filter((p) => !known.has(p.id))];
  await repo.putMany('proposals', list);
}
const decide = (p: Proposal, state: Proposal['state']): Proposal => {
  const at = Date.now();
  const next: Proposal = { ...p, state, decidedAt: at };
  if (state === 'pending') delete next.decidedAt;
  if (state === 'accepted' && p.action === 'add') next.eventId = eventIdOf(p.id);
  // Le proposte incollate a mano vivono solo qui: non c'è nessuno a cui dire com'è finita.
  if (p.agent !== null) Object.assign(next, { unsent: true, was: p.was ?? p.state });
  return next;
};

/** Mette in pratica una proposta. Restituisce come tornare indietro, o null se l'impegno non c'è più. */
async function apply(p: Proposal, edited?: CalEvent): Promise<(() => Promise<void>) | null> {
  if (p.action === 'add') {
    const e = edited ?? asEvent(p);
    await createEvent({ ...e, id: eventIdOf(p.id) });
    return async () => void (await removeEvent(eventIdOf(p.id), dateOf(e.start), 'all'));
  }
  const ev = targetOf(p);
  if (!ev) return null;
  const date = p.target!.date ?? dateOf(ev.start);
  const scope = ev.rule && p.target!.date ? 'this' : 'all';
  if (p.action === 'cancel') return removeEvent(ev.id, date, scope);
  return editEvent(
    ev.id,
    date,
    edited
      ? { start: edited.start, end: edited.end, allDay: !!edited.allDay, title: edited.title, note: edited.note, place: edited.place, categoryId: edited.categoryId, reminders: edited.reminders }
      : { ...newTimes(p, ev), ...(p.place ? { place: p.place } : {}) },
    scope,
  );
}

export async function accept(list: Proposal[], edited?: CalEvent): Promise<number> {
  flushUndo();
  const done: Proposal[] = [];
  const undo: (() => Promise<void>)[] = [];
  for (const p of list) {
    const back = await apply(p, edited);
    if (!back) continue;
    undo.push(back);
    done.push(p);
  }
  if (!done.length) return 0;
  await store(done.map((p) => decide(p, 'accepted')));
  undoable(t().proposals.accepted(done.length), async () => {
    for (const u of undo.reverse()) await u();
    await reopen(done, 'accepted');
  });
  return done.length;
}
export async function reject(list: Proposal[]): Promise<void> {
  flushUndo();
  await store(list.map((p) => decide(p, 'rejected')));
  undoable(t().proposals.rejected(list.length), () => reopen(list, 'rejected'));
}
/** Torna alla situazione di prima; se la decisione era già partita, si manda anche il ripensamento. */
async function reopen(list: Proposal[], from: Proposal['state']) {
  await store(
    list.map((p) => {
      const now = proposals.peek().find((x) => x.id === p.id) ?? p;
      return now.agent === null ? { ...p, state: 'pending' } : { ...decide({ ...p, was: now.unsent ? now.was : from }, 'pending') };
    }),
  );
}
/** Una proposta rifiutata torna tra quelle da decidere. */
export const restore = (p: Proposal) => store([decide(p, 'pending')]);

/** Toglie un impegno aggiunto direttamente da un agente (o accettato) e lo segna come annullato. */
export async function takeBack(p: Proposal) {
  const id = p.eventId ?? eventIdOf(p.id);
  const e = eventIndex.get(id);
  const back = e ? await removeEvent(id, dateOf(e.start), 'all') : null;
  await store([decide(p, 'undone')]);
  undoable(t().event.deleted, async () => {
    await back?.();
    await store([decide(p, 'accepted')]);
  });
}

/* ---------------- Testo incollato ---------------- */

export interface Pasted {
  fresh: Draft[];
  seen: number;
  errors: string[];
}
/** Legge la risposta di un'AI (elenco JSON) o un calendario ICS. Non salva nulla. */
export function readText(text: string): Pasted {
  const errors: string[] = [];
  let drafts: Draft[] = [];
  if (/BEGIN:VEVENT/i.test(text)) {
    drafts = fromICS(parseICS(text));
  } else {
    const r = readPasted(text);
    drafts = r.drafts;
    errors.push(...r.errors);
  }
  const seen = [...proposals.peek()];
  const fresh: Draft[] = [];
  let old = 0;
  for (const d of drafts) {
    if (judge(d, seen).kind === 'seen') old++;
    else {
      fresh.push(d);
      seen.push({ ...d, id: newId('i'), agent: null, state: 'pending', createdAt: 0 });
    }
  }
  return { fresh, seen: old, errors };
}
export async function addPasted(list: Draft[], source: string) {
  const at = Date.now();
  await store(
    list.map((d, i) => ({ ...d, source: d.source ?? source, id: newId('i'), agent: null, state: 'pending', createdAt: at + i })),
  );
}
