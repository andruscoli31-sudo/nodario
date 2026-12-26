import { useState } from 'preact/hooks';
import { fmtDate, t as tr, useT } from '../../i18n';
import { PALETTE, resolveColor } from '../../model/colors';
import { addDays, fromInstant, hhmm, minutesOf } from '../../model/dates';
import type { ExtCalendar, ParseResult } from '../../model/extcal';
import { closeLayer, openLayer, type Layer as L } from '../../app/nav';
import {
  CalendarError,
  hideExternalEvent,
  importCalendarFile,
  refreshCalendar,
  reimportCalendarFile,
  removeCalendar,
  showAllHidden,
  subscribeCalendar,
  updateCalendar,
} from '../../app/calendars';
import { extCalendars } from '../../app/store';
import { pickFiles } from '../../platform/files';
import { Layer } from '../../ui/components';
import { confirmDialog, toast, undoable } from '../../ui/feedback';
import { Icon } from '../../ui/icons';
import { SHORT_TEXT } from '../../ui/textinput';
import './extcal.css';

const REFRESH = [0, 1, 6, 12, 24];
const CAL_COLORS = PALETTE.filter((s) => s.step === 2 || s.step === 3).map((s) => s.token);

function errorText(e: unknown): string {
  const t = tr();
  const k = e instanceof CalendarError ? e.kind : 'network';
  return t.extcal.errors[k] ?? t.common.error;
}

function reportImport(name: string, r: ParseResult) {
  const t = tr();
  toast(t.extcal.imported(name, r.events.length), 'ok');
  if (r.unknownZones.length) toast(t.extcal.unknownZones(r.unknownZones.join(', ')), 'info', 8000);
  if (r.truncated) toast(t.extcal.truncated, 'info', 8000);
}

/** Sceglie un file .ics e lo importa come calendario esterno (da Calendario o da Impostazioni). */
export async function importIcsFromPicker() {
  const [f] = await pickFiles('.ics,.ical,text/calendar');
  if (!f) return;
  try {
    const { calendar, result } = await importCalendarFile(await f.text(), f.name);
    reportImport(calendar.name, result);
  } catch (e) {
    toast(errorText(e), 'error', 6000);
  }
}

function when(ms: number | undefined): string {
  const t = tr();
  if (!ms) return t.extcal.never;
  const local = fromInstant(ms);
  return t.extcal.lastSync(
    `${fmtDate(local.slice(0, 10), { day: 'numeric', month: 'short' })} ${local.slice(11)}`,
  );
}

/* ================= Strumento «Calendari esterni» ================= */

export function ExtCalendarsTool() {
  const t = useT();
  const list = extCalendars.value;
  return (
    <div class="stack">
      <p class="hint">{t.extcal.hint}</p>
      {list.map((c) => (
        <CalendarCard key={c.id} c={c} />
      ))}
      <button
        type="button"
        class="btn btn-primary"
        data-testid="extcal-import"
        onClick={() => void importIcsFromPicker()}
      >
        <Icon name="upload" size={18} />
        {t.extcal.importFile}
      </button>
      <SubscribeForm />
      <p class="hint">{t.extcal.window}</p>
    </div>
  );
}

function SubscribeForm() {
  const t = useT();
  const [url, setUrl] = useState('');
  const [name, setName] = useState('');
  const [hours, setHours] = useState(6);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const submit = async (e: Event) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setErr('');
    try {
      const { calendar, result } = await subscribeCalendar(url, hours, name);
      reportImport(calendar.name, result);
      setUrl('');
      setName('');
    } catch (x) {
      setErr(errorText(x));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form class="card stack" onSubmit={(e) => void submit(e)} data-testid="extcal-subscribe">
      <h3 class="section-title">{t.extcal.addUrl}</h3>
      <label class="field">
        <span>{t.extcal.url}</span>
        <input
          class="input"
          type="url"
          inputMode="url"
          autoComplete="off"
          autocorrect="off"
          autocapitalize="none"
          spellcheck={false}
          placeholder={t.extcal.urlPlaceholder}
          value={url}
          onInput={(e) => setUrl((e.target as HTMLInputElement).value)}
        />
      </label>
      <label class="field">
        <span>
          {t.extcal.name} <small class="hint">({t.common.optional})</small>
        </span>
        <input
          {...SHORT_TEXT}
          class="input"
          placeholder={t.extcal.namePlaceholder}
          value={name}
          onInput={(e) => setName((e.target as HTMLInputElement).value)}
        />
      </label>
      <label class="field">
        <span>{t.extcal.refresh}</span>
        <select
          class="input"
          value={hours}
          onChange={(e) => setHours(Number((e.target as HTMLSelectElement).value))}
        >
          {REFRESH.map((h) => (
            <option key={h} value={h}>
              {t.extcal.refreshOptions[h]}
            </option>
          ))}
        </select>
      </label>
      <p class="hint">{t.extcal.privacy}</p>
      {err && (
        <p class="error" role="alert">
          {err}
        </p>
      )}
      <button type="submit" class="btn" disabled={busy || !url.trim()}>
        <Icon name="link" size={18} />
        {busy ? t.extcal.subscribing : t.extcal.subscribe}
      </button>
    </form>
  );
}

function CalendarCard({ c }: { c: ExtCalendar }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const isUrl = c.source.kind === 'url';

  const refresh = async () => {
    setBusy(true);
    const before = c.lastSync;
    try {
      const next = await refreshCalendar(c.id);
      if (next)
        toast(
          next.updatedAt > (before ?? 0) && next.events !== c.events
            ? t.extcal.updated(c.name)
            : t.extcal.unchanged(c.name),
          'ok',
        );
    } catch (e) {
      toast(errorText(e), 'error', 6000);
    } finally {
      setBusy(false);
    }
  };
  const chooseAgain = async () => {
    const [f] = await pickFiles('.ics,.ical,text/calendar');
    if (!f) return;
    try {
      const r = await reimportCalendarFile(c.id, await f.text(), f.name);
      if (r) reportImport(r.calendar.name, r.result);
    } catch (e) {
      toast(errorText(e), 'error', 6000);
    }
  };
  const remove = async () => {
    const ok = await confirmDialog({
      title: t.extcal.removeTitle(c.name),
      body: t.extcal.removeBody,
      confirm: t.extcal.remove,
      danger: true,
    });
    if (!ok) return;
    undoable(t.extcal.removed, await removeCalendar(c.id));
  };

  return (
    <article class="card stack extcal-card" aria-labelledby={`xc-${c.id}`} data-testid={`extcal-${c.id}`}>
      <div class="row">
        <span class="dot big" style={{ background: resolveColor(c.color) }} aria-hidden="true" />
        <label class="field grow">
          <span class="visually-hidden" id={`xc-${c.id}`}>
            {c.name}
          </span>
          <input
            {...SHORT_TEXT}
            class="input"
            aria-label={t.extcal.name}
            value={c.name}
            onChange={(e) => {
              const v = (e.target as HTMLInputElement).value.trim();
              if (v) void updateCalendar(c.id, { name: v });
            }}
          />
        </label>
      </div>
      <p class="hint">
        {isUrl
          ? (c.source as { url: string }).url
          : t.extcal.fromFile((c.source as { fileName: string }).fileName)}
        {', '}
        {t.extcal.events(c.events.length)}, {when(c.lastSync)}
      </p>
      {c.lastError && (
        <p class="error" role="alert">
          {t.extcal.errors[c.lastError] ?? t.common.error}
        </p>
      )}
      <label class="check">
        <input
          type="checkbox"
          checked={c.visible}
          onChange={(e) => void updateCalendar(c.id, { visible: (e.target as HTMLInputElement).checked })}
        />
        <span>{t.extcal.visible}</span>
      </label>
      <fieldset class="plain">
        <legend class="label">{t.extcal.color}</legend>
        <div class="sp-grid extcal-colors" role="radiogroup" aria-label={t.extcal.color}>
          {CAL_COLORS.map((tok) => {
            const s = PALETTE.find((x) => x.token === tok)!;
            const lbl = `${t.colors.families[s.family]} ${t.colors.step[s.step - 1]}`;
            return (
              <button
                key={tok}
                type="button"
                role="radio"
                class="sp-swatch"
                aria-checked={c.color === tok}
                aria-label={lbl}
                title={lbl}
                style={{ background: s.hex }}
                onClick={() => void updateCalendar(c.id, { color: tok })}
              />
            );
          })}
        </div>
      </fieldset>
      {isUrl && (
        <label class="field">
          <span>{t.extcal.refresh}</span>
          <select
            class="input"
            value={(c.source as { refreshHours: number }).refreshHours}
            onChange={(e) =>
              void updateCalendar(c.id, { refreshHours: Number((e.target as HTMLSelectElement).value) })
            }
          >
            {REFRESH.map((h) => (
              <option key={h} value={h}>
                {t.extcal.refreshOptions[h]}
              </option>
            ))}
          </select>
        </label>
      )}
      <div class="row wrap">
        {isUrl ? (
          <button type="button" class="btn" disabled={busy} onClick={() => void refresh()}>
            <Icon name="refresh" size={18} />
            {busy ? t.extcal.refreshing : t.extcal.refreshNow}
          </button>
        ) : (
          <button type="button" class="btn" onClick={() => void chooseAgain()}>
            <Icon name="upload" size={18} />
            {t.extcal.chooseAgain}
          </button>
        )}
        {c.hidden.length > 0 && (
          <button type="button" class="btn btn-ghost" onClick={() => void showAllHidden(c.id)}>
            <Icon name="eye" size={18} />
            {t.extcal.hiddenCount(c.hidden.length)}
          </button>
        )}
        <span class="spacer" />
        <button type="button" class="btn btn-ghost" onClick={() => void remove()}>
          <Icon name="trash" size={18} />
          {t.extcal.remove}
        </button>
      </div>
    </article>
  );
}

/* ================= Evento esterno: sola lettura ================= */

export function ExtEventView({ calendarId, eventKey, date }: Extract<L, { type: 'extEvent' }>) {
  const t = useT();
  const c = extCalendars.value.find((x) => x.id === calendarId);
  const e = c?.events.find((x) => x.key === eventKey);
  if (!c || !e) {
    return (
      <Layer title={t.extcal.eventTitle}>
        <p class="empty">{t.common.error}</p>
      </Layer>
    );
  }
  const range = e.allDay
    ? `${fmtDate(e.start, { weekday: 'long', day: 'numeric', month: 'long' })}${
        addDays(e.start, 1) < e.end
          ? ` – ${fmtDate(addDays(e.end, -1), { day: 'numeric', month: 'long' })}`
          : ''
      }, ${t.extcal.allDay}`
    : (() => {
        const s = fromInstant(e.start);
        const en = fromInstant(e.end);
        const sameDay = s.slice(0, 10) === en.slice(0, 10);
        return `${fmtDate(s.slice(0, 10), { weekday: 'long', day: 'numeric', month: 'long' })}, ${hhmm(minutesOf(s))}–${
          sameDay ? '' : fmtDate(en.slice(0, 10), { day: 'numeric', month: 'short' }) + ' '
        }${hhmm(minutesOf(en))}`;
      })();
  const hide = async () => {
    const undo = await hideExternalEvent(c.id, e.key);
    closeLayer();
    undoable(t.extcal.hidden, undo);
  };
  return (
    <Layer title={t.extcal.eventTitle}>
      <div class="stack ext-event" data-testid="ext-event" data-date={date}>
        <h2 class="ext-title">{e.title || '—'}</h2>
        <p class="row ext-from">
          <span class="dot" style={{ background: resolveColor(c.color) }} aria-hidden="true" />
          <span>{t.extcal.from(c.name)}</span>
        </p>
        <p>{range}</p>
        {e.location && (
          <p class="row">
            <Icon name="pin" size={18} />
            <span>{e.location}</span>
          </p>
        )}
        {e.note && <p class="ext-note">{e.note}</p>}
        <p class="hint">{t.extcal.readOnly}</p>
        <div class="row wrap">
          <button type="button" class="btn" onClick={() => void hide()} data-testid="ext-hide">
            <Icon name="eye" size={18} />
            {t.extcal.hide}
          </button>
          <button
            type="button"
            class="btn btn-ghost"
            onClick={() => openLayer({ type: 'tool', name: 'calendars' })}
          >
            <Icon name="calendar" size={18} />
            {t.extcal.manage}
          </button>
        </div>
      </div>
    </Layer>
  );
}
