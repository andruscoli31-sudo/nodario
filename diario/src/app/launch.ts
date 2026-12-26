import { effect } from '@preact/signals';
import { dateOf, isValidISODate } from '../model/dates';
import type { Launch } from '../platform/native';
import { eventIndex, eventsRev, loaded, selected, today } from './store';
import { fromNodario, goTab, openLayer } from './nav';
import { locked } from './lock';
import { appendSharedText } from './services';

/** Ciò che apre il Diario da fuori: widget, scorciatoie, condivisione, notifiche, l'altra app. */
export function launch(d: Launch) {
  if (!d.action && !d.sharedText) return;
  const stop = effect(() => {
    if (locked.value || !loaded.value) return;
    queueMicrotask(() => {
      stop();
      go(d);
    });
  });
}
function go({ action = '', sharedText, note, from }: Launch) {
  fromNodario.value = from === 'nodario';
  if (sharedText) appendSharedText(sharedText);
  const [what, id = ''] = action.split('/');
  // dal widget o dalla scorciatoia: sempre il giorno corrente
  if (what === 'new-note' || what === 'today') selected.value = today.peek();
  if (what === 'new-note') openLayer({ type: 'editor', date: today.peek() });
  else if (what === 'new-event') openLayer({ type: 'event', date: selected.peek(), ...(note ? { note } : {}) });
  else if (what === 'today') goTab('today');
  else if (what === 'proposals') openLayer({ type: 'tool', name: 'proposals' });
  else if (what === 'day' && isValidISODate(id)) {
    selected.value = id;
    openLayer({ type: 'editor', date: id });
  } else if (what === 'event') {
    void eventsRev.value;
    const e = eventIndex.get(id);
    if (!e) return goTab('schedule');
    selected.value = dateOf(e.start);
    openLayer({ type: 'event', eventId: id, originalDate: dateOf(e.start) });
  }
}
