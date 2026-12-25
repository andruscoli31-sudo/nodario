import { useMemo, useState } from 'preact/hooks';
import { fmtLong, useT } from '../../i18n';
import { addDays, dateOf, hhmm, makeDT, minutesBetween, minutesOf, todayISO } from '../../model/dates';
import { occurrenceAt } from '../../model/recurrence';
import type { CalEvent, Frequency, RecurrenceRule } from '../../model/types';
import { closeLayer, type Layer as L } from '../../app/nav';
import {
  categories,
  createEvent,
  editEvent,
  eventIndex,
  removeEvent,
  selected,
  settings,
} from '../../app/store';
import { Layer } from '../../ui/components';
import { toast, undoable } from '../../ui/feedback';
import { Icon } from '../../ui/icons';
import { scopeChoice } from './scope';
import { PROSE } from '../../ui/textinput';
import { REMINDER_CHOICES } from '../../platform/reminders';
import { ensureNotifications } from '../../app/services';
import { StylePicker } from '../../ui/ColorPicker';
import type { EventStyle } from '../../model/colors';

type Props = Extract<L, { type: 'event' }>;

const toMin = (v: string) => {
  const [h, m] = v.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

export function EventForm(p: Props) {
  const t = useT();
  const existing = p.eventId ? eventIndex.get(p.eventId) : undefined;
  const occ = existing && p.originalDate ? occurrenceAt(existing, p.originalDate) : null;
  const init = useMemo(() => initial(p, existing, occ), []);
  const [title, setTitle] = useState(init.title);
  const [date, setDate] = useState(init.date);
  const [start, setStart] = useState(init.start);
  const [end, setEnd] = useState(init.end);
  const [nextDay, setNextDay] = useState(init.nextDay);
  const [categoryId, setCategoryId] = useState<string | null>(init.categoryId);
  const [freq, setFreq] = useState<Frequency | 'none'>(init.rule?.freq ?? 'none');
  const [interval, setInterval_] = useState(init.rule?.interval ?? 1);
  const [until, setUntil] = useState(init.rule?.until ?? '');
  const [reminders, setReminders] = useState<number[]>(init.reminders);
  const [note, setNote] = useState(init.note);
  const [style, setStyle] = useState<EventStyle | null>(init.style ?? null);
  const [error, setError] = useState('');

  const startDT = makeDT(date, toMin(start));
  const endDT = makeDT(nextDay ? addDays(date, 1) : date, toMin(end));
  const dur = minutesBetween(startDT, endDT);

  const save = async () => {
    if (dur <= 0) return setError(t.event.invalidEnd);
    if (dur > 7 * 1440) return setError(t.event.tooLong);
    const rule: RecurrenceRule | undefined =
      freq === 'none'
        ? undefined
        : { freq, interval: Math.max(1, Math.min(99, interval || 1)), ...(until ? { until } : {}) };
    const data = {
      title: title.trim() || t.event.defaultTitle,
      note,
      start: startDT,
      end: endDT,
      categoryId,
      reminders: [...reminders].sort((a, b) => a - b),
    };
    // primo impegno con un promemoria: è la prima funzione che ha bisogno delle notifiche
    if (data.reminders.length && !settings.peek().notifAsked)
      void ensureNotifications({ remindersEnabled: true });
    if (!existing) {
      await createEvent({ ...data, ...(rule ? { rule } : {}), ...(style ? { style } : {}) });
      selected.value = date;
      toast(t.event.saved, 'ok');
      closeLayer();
      return;
    }
    const ruleChanged = JSON.stringify(rule ?? null) !== JSON.stringify(existing.rule ?? null);
    let scope: 'this' | 'following' | 'all' = 'all';
    if (existing.rule) {
      const s = await scopeChoice(t, 'edit', !ruleChanged);
      if (!s) return;
      scope = s;
    }
    const undo = await editEvent(
      existing.id,
      p.originalDate ?? dateOf(existing.start),
      {
        ...data,
        ...(JSON.stringify(style ?? null) !== JSON.stringify(init.style ?? null) ? { style } : {}),
        ...(ruleChanged ? { rule: rule ?? null } : {}),
      },
      scope,
    );
    selected.value = date;
    undoable(t.event.saved, undo);
    closeLayer();
  };

  const del = async () => {
    if (!existing) return closeLayer();
    let scope: 'this' | 'following' | 'all' = 'all';
    if (existing.rule) {
      const s = await scopeChoice(t, 'delete');
      if (!s) return;
      scope = s;
    }
    const undo = await removeEvent(existing.id, p.originalDate ?? dateOf(existing.start), scope);
    undoable(t.event.deleted, undo);
    closeLayer();
  };

  const toggleRem = (m: number) =>
    setReminders(reminders.includes(m) ? reminders.filter((x) => x !== m) : [...reminders, m]);

  return (
    <Layer
      title={existing ? t.event.edit : t.event.new}
      closeIcon="x"
      actions={
        <button type="button" class="btn btn-primary" onClick={() => void save()} data-testid="event-save">
          {t.common.save}
        </button>
      }
      footer={
        existing ? (
          <button type="button" class="btn btn-danger btn-block" onClick={() => void del()}>
            <Icon name="trash" size={18} />
            {t.common.delete}
          </button>
        ) : undefined
      }
    >
      <form
        class="stack event-form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <label class="field">
          <span>{t.event.title}</span>
          <input
            {...PROSE}
            class="input"
            data-autofocus={existing ? undefined : true}
            value={title}
            placeholder={t.event.titlePlaceholder}
            onInput={(e) => setTitle((e.target as HTMLInputElement).value)}
            data-testid="event-title"
          />
        </label>
        <label class="field">
          <span>{t.event.date}</span>
          <input
            class="input"
            type="date"
            required
            value={date}
            onInput={(e) => setDate((e.target as HTMLInputElement).value || date)}
          />
        </label>
        <div class="row">
          <label class="field" style={{ flex: 1 }}>
            <span>{t.event.start}</span>
            <input
              class="input"
              type="time"
              step={300}
              required
              value={start}
              data-testid="event-start"
              onInput={(e) => {
                const v = (e.target as HTMLInputElement).value;
                if (!v) return;
                // mantiene la durata spostando la fine
                const d = toMin(end) + (nextDay ? 1440 : 0) - toMin(start);
                const ne = toMin(v) + (d > 0 ? d : 60);
                setStart(v);
                setEnd(hhmm(ne % 1440));
                setNextDay(ne >= 1440);
              }}
            />
          </label>
          <label class="field" style={{ flex: 1 }}>
            <span>{t.event.end}</span>
            <input
              class="input"
              type="time"
              step={300}
              required
              value={end}
              data-testid="event-end"
              onInput={(e) => {
                const v = (e.target as HTMLInputElement).value;
                if (!v) return;
                setEnd(v);
                // fine prima dell'inizio: probabilmente oltre la mezzanotte (A4)
                if (toMin(v) <= toMin(start)) setNextDay(true);
              }}
            />
          </label>
        </div>
        <label class="check">
          <input
            type="checkbox"
            checked={nextDay}
            onChange={(e) => setNextDay((e.target as HTMLInputElement).checked)}
            data-testid="event-nextday"
          />
          <span>
            {t.event.endsNextDay}
            {nextDay && <span class="hint"> · {fmtLong(addDays(date, 1))}</span>}
          </span>
        </label>
        {error && (
          <p class="error" role="alert">
            {error}
          </p>
        )}
        <fieldset class="plain">
          <legend class="label">{t.event.category}</legend>
          <div class="row wrap">
            <button
              type="button"
              class="chip"
              aria-pressed={categoryId === null}
              onClick={() => setCategoryId(null)}
            >
              {t.event.noCategory}
            </button>
            {categories.value.map((c) => (
              <button
                key={c.id}
                type="button"
                class="chip"
                aria-pressed={categoryId === c.id}
                onClick={() => setCategoryId(c.id)}
              >
                <span class="dot" style={{ background: c.color }} />
                {c.name}
              </button>
            ))}
          </div>
        </fieldset>
        <StylePicker
          value={style}
          onChange={setStyle}
          categoryColor={categories.value.find((c) => c.id === categoryId)?.color}
          previewTitle={title.trim() || t.event.defaultTitle}
        />
        <div class="row wrap">
          <label class="field" style={{ flex: '1 1 160px' }}>
            <span>{t.event.repeat}</span>
            <select
              class="input"
              value={freq}
              onChange={(e) => setFreq((e.target as HTMLSelectElement).value as Frequency | 'none')}
              data-testid="event-repeat"
            >
              {(['none', 'daily', 'weekly', 'monthly', 'yearly'] as const).map((f) => (
                <option key={f} value={f}>
                  {t.event.repeatOptions[f]}
                </option>
              ))}
            </select>
          </label>
          {freq !== 'none' && (
            <label class="field" style={{ flex: '0 1 140px' }}>
              <span>
                {t.event.every} ({t.event.intervalUnit[freq]})
              </span>
              <input
                class="input"
                type="number"
                min={1}
                max={99}
                inputMode="numeric"
                value={interval}
                onInput={(e) => setInterval_(Number((e.target as HTMLInputElement).value))}
              />
            </label>
          )}
        </div>
        {freq !== 'none' && (
          <label class="field">
            <span>
              {t.event.until} <span class="hint">({t.common.optional})</span>
            </span>
            <input
              class="input"
              type="date"
              min={date}
              value={until}
              onInput={(e) => setUntil((e.target as HTMLInputElement).value)}
            />
            {!until && <span class="hint">{t.event.untilNone}</span>}
          </label>
        )}
        <fieldset class="plain">
          <legend class="label">{t.event.reminders}</legend>
          {[...new Set([...REMINDER_CHOICES, ...reminders])]
            .sort((a, b) => a - b)
            .map((m) => (
              <label key={m} class="check">
                <input type="checkbox" checked={reminders.includes(m)} onChange={() => toggleRem(m)} />
                <span>{t.event.reminderOptions[m] ?? t.event.reminderCustom(m)}</span>
              </label>
            ))}
        </fieldset>
        <label class="field">
          <span>{t.event.note}</span>
          <textarea
            {...PROSE}
            class="input"
            rows={3}
            value={note}
            placeholder={t.event.notePlaceholder}
            onInput={(e) => setNote((e.target as HTMLTextAreaElement).value)}
          />
        </label>
        <button type="submit" hidden />
      </form>
    </Layer>
  );
}

function initial(p: Props, ev: CalEvent | undefined, occ: ReturnType<typeof occurrenceAt>) {
  if (ev) {
    const s = occ?.start ?? ev.start;
    const e = occ?.end ?? ev.end;
    return {
      title: occ?.title ?? ev.title,
      date: dateOf(s),
      start: hhmm(minutesOf(s)),
      end: hhmm(minutesOf(e)),
      nextDay: dateOf(e) > dateOf(s),
      categoryId: occ?.categoryId ?? ev.categoryId,
      style: occ ? occ.style : ev.style,
      rule: ev.rule,
      reminders: ev.reminders,
      note: occ?.note ?? ev.note,
    };
  }
  if (p.prefill && p.prefill.start) {
    return {
      title: p.prefill.title,
      date: dateOf(p.prefill.start),
      start: hhmm(minutesOf(p.prefill.start)),
      end: hhmm(minutesOf(p.prefill.end)),
      nextDay: dateOf(p.prefill.end) > dateOf(p.prefill.start),
      categoryId: null,
      style: undefined as EventStyle | undefined,
      rule: p.prefill.rule,
      reminders: [...settings.value.defaultReminders],
      note: '',
    };
  }
  const now = new Date();
  const date = p.date ?? todayISO();
  const sm = p.startMin ?? Math.min(22 * 60, (now.getHours() + 1) * 60);
  const em = sm + 60;
  return {
    title: p.prefill?.title ?? '',
    date,
    start: hhmm(sm),
    end: hhmm(em % 1440),
    nextDay: em >= 1440,
    categoryId: null as string | null,
    style: undefined as EventStyle | undefined,
    rule: undefined as RecurrenceRule | undefined,
    reminders: [...settings.value.defaultReminders],
    note: '',
  };
}
