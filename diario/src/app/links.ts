import { effect } from '@preact/signals';
import { fmtMedium, t } from '../i18n';
import { dateOf } from '../model/dates';
import { newId } from '../model/ids';
import type { Id, ISODate, Link } from '../model/types';
import { uuid } from '@nodario/core/ids';
import { createNote, openNodario, publishLinks } from '../platform/nodario';
import { locked } from './lock';
import { deleteSimple, eventIndex, eventsRev, links, repo, saveSimple, settings } from './store';

/** Collegamenti tra il Diario e le note di Nodario. Nessuna delle due app cambia i dati dell'altra. */
type On = { eventId: Id } | { date: ISODate };

export const linksOf = (on: { eventId?: Id; date?: ISODate }): Link[] =>
  links.value.filter((l) => (on.eventId ? l.eventId === on.eventId : l.date === on.date && !l.eventId));

export async function addLink(note: { id: string; title: string }, on: On) {
  if (linksOf(on).some((l) => l.noteId === note.id)) return;
  await saveSimple('links', { id: newId('l'), noteId: note.id, title: note.title, ...on, createdAt: Date.now(), updatedAt: Date.now() });
}
export const removeLink = (id: Id) => deleteSimple('links', id);

/** Prepara una nota nuova, la collega e apre Nodario su di lei. */
export async function newNoteFor(on: On) {
  const ev = 'eventId' in on ? eventIndex.get(on.eventId) : undefined;
  const title = ev ? `${ev.title}, ${fmtMedium(dateOf(ev.start))}` : fmtMedium((on as { date: ISODate }).date);
  const id = uuid();
  await createNote({ id, title, text: '' });
  await addLink({ id, title }, on);
  await openNodario('note/' + id);
}

/** Fa sapere a Nodario quali note sono collegate. Con il PIN attivo non esce nulla. */
export function installLinks() {
  let timer = 0;
  effect(() => {
    void eventsRev.value;
    void settings.value.locale;
    const list = locked.value || settings.value.lock.enabled || repo.encrypted ? [] : links.value;
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      const out = list.flatMap((l) => {
        if (!l.eventId) return l.date ? [{ note: l.noteId, label: t().links.dayLabel(fmtMedium(l.date)), to: 'day/' + l.date }] : [];
        const e = eventIndex.get(l.eventId);
        return e ? [{ note: l.noteId, label: `${e.title}, ${fmtMedium(dateOf(e.start))}`, to: 'event/' + e.id }] : [];
      });
      void publishLinks(out).catch(() => {});
    }, 800);
  });
}
