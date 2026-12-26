import { openLayer } from '../../app/nav';
import type { Occurrence } from '../../model/types';

/** Apre un'occorrenza: il modulo dell'impegno, o la scheda in sola lettura se viene da un calendario esterno. */
export function openOccurrence(o: Occurrence) {
  if (o.external)
    openLayer({
      type: 'extEvent',
      calendarId: o.external.calendarId,
      eventKey: o.external.key,
      date: o.originalDate,
    });
  else openLayer({ type: 'event', eventId: o.eventId, originalDate: o.originalDate });
}
