import { useT } from '../../i18n';
import { dateOf, hhmm, minutesOf } from '../../model/dates';
import type { ISODate, Occurrence } from '../../model/types';
import { categoryById } from '../../app/store';
import { eventSwatch } from '../../ui/components';
import { Icon } from '../../ui/icons';
import { openOccurrence } from './open';

/** Un impegno in elenco. Il titolo va a capo e non si taglia mai. */
export function EventLine({ o, date, detailed }: { o: Occurrence; date: ISODate; detailed?: boolean }) {
  const t = useT();
  const cat = categoryById(o.categoryId);
  const allDay = o.allDay || o.external?.allDay;
  const sub = detailed
    ? [!allDay && `${hhmm(minutesOf(o.start))}–${hhmm(minutesOf(o.end))}`, o.place, cat?.name].filter(Boolean).join(', ')
    : '';
  return (
    <button
      type="button"
      class="event-card"
      style={{ '--cc': o.style ? eventSwatch(o.style)['--cc'] : cat?.color }}
      onClick={() => openOccurrence(o)}
    >
      <span class="cat-bar" aria-hidden="true" style={o.style ? eventSwatch(o.style) : undefined} />
      <span class="time">{allDay ? (
          <>
            <span aria-hidden="true">{t.event.allDayShort}</span>
            <span class="visually-hidden">{t.event.allDay}</span>
          </>
        ) : dateOf(o.start) === date ? hhmm(minutesOf(o.start)) : '…'}</span>
      <span class="title">
        {o.title} {o.recurring && <Icon name="repeat" size={14} label={t.event.recurring} />}
        {o.origin?.direct && <Icon name="bot" size={15} label={t.event.fromAgent(o.origin.agent)} />}
      </span>
      {(sub || (detailed && o.external)) && (
        <span class="sub">
          {sub}
          {o.external && (
            <span class="ext-mark">
              {sub && ', '}
              <Icon name="link" size={12} /> {o.external.calendarName}
            </span>
          )}
        </span>
      )}
    </button>
  );
}
