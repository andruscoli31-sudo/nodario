import { useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { fmtDate, fmtLong, fmtMedium, fmtShort, useT } from '../../i18n';
import { addDays, dateOf, hhmm, minutesOf, todayISO, toISODate } from '../../model/dates';
import type { Proposal } from '../../model/proposals';
import {
  accept,
  addPasted,
  decided,
  pending,
  readText,
  reject,
  restore,
  takeBack,
  targetOf,
  warn,
  whenOf,
  type Pasted,
} from '../../app/proposals';
import { closeLayer, openLayer } from '../../app/nav';
import { eventIndex, proposals, today } from '../../app/store';
import { server } from '../../app/sync';
import { Segmented } from '../../ui/components';
import { toast } from '../../ui/feedback';
import { Icon } from '../../ui/icons';
import { PROSE } from '../../ui/textinput';
import { copyText } from '../../platform/clipboard';
import './proposals.css';

type T = ReturnType<typeof useT>;

/** «Email di mario@…» e simili: ciò che raggruppa le proposte arrivate insieme. */
const sourceOf = (p: Proposal, t: T) => p.source ?? (p.agent ? t.proposals.from(p.agent) : t.proposals.pasted);

function timeText(p: Proposal, t: T): string {
  const w = whenOf(p);
  if (w.allDay) return p.allDay || p.action === 'cancel' ? t.proposals.allDay : t.proposals.noTime;
  const end = dateOf(w.end) === dateOf(w.start) ? hhmm(minutesOf(w.end)) : `${fmtShort(dateOf(w.end))} ${hhmm(minutesOf(w.end))}`;
  return w.guessedEnd ? hhmm(minutesOf(w.start)) : `${hhmm(minutesOf(w.start))}–${end}`;
}
export function whenText(start: string, allDay: boolean) {
  return fmtShort(dateOf(start)) + (allDay ? '' : ', ' + hhmm(minutesOf(start)));
}

export function Proposals({ id }: { id?: string }) {
  const p = id ? proposals.value.find((x) => x.id === id) : undefined;
  return p ? <Detail p={p} /> : <List />;
}

function List() {
  const t = useT();
  const [view, setView] = useState<'pending' | 'decided'>('pending');
  const [group, setGroup] = useState(false);
  const [chosen, setChosen] = useState<Set<string> | null>(null);
  const list = pending.value;
  const picked = list.filter((p) => chosen?.has(p.id));
  const toggle = (id: string) => {
    const s = new Set(chosen);
    if (!s.delete(id)) s.add(id);
    setChosen(s);
  };
  const act = async (fn: (l: Proposal[]) => Promise<unknown>) => {
    await fn(picked);
    setChosen(null);
  };
  const groups = new Map<string, Proposal[]>();
  for (const p of list) {
    const k = group ? sourceOf(p, t) : '';
    groups.set(k, [...(groups.get(k) ?? []), p]);
  }
  return (
    <div class="proposals">
      <p class="lead">{t.proposals.promise}</p>
      <Segmented
        label={t.proposals.view}
        value={view}
        onChange={setView}
        options={[
          { value: 'pending', label: t.proposals.pending(list.length) },
          { value: 'decided', label: t.proposals.decided },
        ]}
      />
      {view === 'decided' ? (
        <Decided />
      ) : !list.length ? (
        <div class="nothing">
          <span class="nothing-icon" aria-hidden="true">
            <Icon name="inbox" size={34} />
          </span>
          <h3>{t.proposals.empty}</h3>
          <p>{t.proposals.emptyBody}</p>
          <button type="button" class="btn btn-primary" onClick={() => openLayer({ type: 'tool', name: 'agents' })}>
            <Icon name="bot" size={18} />
            {t.proposals.connect}
          </button>
          <PasteButton />
        </div>
      ) : (
        <>
          {list.length > 1 && (
            <div class="row wrap prop-tools">
              <button
                type="button"
                class="chip"
                aria-pressed={!!chosen}
                onClick={() => setChosen(chosen ? null : new Set())}
                data-testid="select-many"
              >
                <Icon name="check" size={18} />
                {chosen ? t.proposals.selectDone : t.proposals.select}
              </button>
              <button type="button" class="chip" aria-pressed={group} onClick={() => setGroup(!group)}>
                <Icon name="mail" size={18} />
                {t.proposals.group}
              </button>
            </div>
          )}
          {[...groups].map(([k, l]) => (
            <section key={k} aria-label={k || t.proposals.view}>
              {k && (
                <div class="group-head">
                  <h3>{k}</h3>
                  <button type="button" class="btn btn-quiet" onClick={() => void reject(l)}>
                    {t.proposals.rejectSource}
                  </button>
                </div>
              )}
              <ul class="tickets">
                {l.map((p) => (
                  <Ticket key={p.id} p={p} chosen={chosen ? chosen.has(p.id) : null} onChoose={() => toggle(p.id)} />
                ))}
              </ul>
            </section>
          ))}
          <p class="hint center">{t.proposals.swipe}</p>
          <PasteButton />
          {chosen && (
            <div class="choose-bar" role="group" aria-label={t.proposals.select}>
              <span>{t.proposals.selected(picked.length)}</span>
              <button
                type="button"
                class="btn btn-quiet"
                onClick={() => setChosen(new Set(picked.length === list.length ? [] : list.map((p) => p.id)))}
              >
                {t.proposals.selectAll}
              </button>
              <span class="spacer" />
              <button type="button" class="btn" disabled={!picked.length} onClick={() => void act(reject)}>
                {t.proposals.reject}
              </button>
              <button
                type="button"
                class="btn btn-primary"
                disabled={!picked.length}
                onClick={() => void act(accept)}
                data-testid="accept-chosen"
              >
                {t.proposals.accept}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function PasteButton() {
  const t = useT();
  return (
    <button
      type="button"
      class="btn btn-block paste-btn"
      onClick={() => openLayer({ type: 'tool', name: 'paste' })}
      data-testid="paste-open"
    >
      <Icon name="copy" size={18} />
      {t.proposals.paste}
    </button>
  );
}

/** La matrice con la data, come su un biglietto. */
function Stub({ p }: { p: Proposal }) {
  const t = useT();
  const w = whenOf(p);
  const d = dateOf(w.start);
  if (d >= '9999') return <div class="stub" aria-hidden="true">—</div>;
  return (
    <div class="stub" aria-hidden="true">
      <span>{fmtDate(d, { weekday: 'short' })}</span>
      <b>{Number(d.slice(8))}</b>
      <span>{fmtDate(d, d.slice(0, 4) === today.value.slice(0, 4) ? { month: 'short' } : { month: 'short', year: '2-digit' })}</span>
      <strong>{w.allDay ? (p.allDay || p.action === 'cancel' ? t.proposals.allDayShort : t.proposals.noTimeShort) : hhmm(minutesOf(w.start))}</strong>
    </div>
  );
}

function Notices({ p }: { p: Proposal }) {
  const t = useT();
  const w = warn(p);
  const gone = p.action !== 'add' && !targetOf(p);
  const lines = [
    gone && t.proposals.targetGone,
    w.past && t.proposals.past,
    w.similar && t.proposals.similar(w.similar.title),
    w.overlaps.length > 0 && t.proposals.overlaps(w.overlaps[0]!.title, w.overlaps.length - 1),
    p.unsure?.length && t.proposals.check(p.unsure.map((u) => t.proposals.unsure[u]).join(', ')),
  ].filter(Boolean);
  return (
    <>
      {lines.map((l) => (
        <p key={l as string} class="notice">
          <Icon name="alert" size={18} />
          <span>{l}</span>
        </p>
      ))}
    </>
  );
}

/** Per spostamenti e annullamenti: che cosa cambia rispetto a com'è adesso. */
function Change({ p }: { p: Proposal }) {
  const t = useT();
  const ev = targetOf(p);
  const from = ev && whenText(p.target?.date ? p.target.date + ev.start.slice(10) : ev.start, !!ev.allDay);
  return (
    <>
      {p.action !== 'add' && (
        <p class="change">
          <b>{t.proposals.actions[p.action]}</b>
          {p.action === 'move' ? from && ` ${t.proposals.moves(from)}` : ` ${t.proposals.cancels}`}
        </p>
      )}
      {p.updates && (
        <p class="change">
          <b>{t.proposals.updates}</b> {t.proposals.updatesFrom(whenText(p.updates.start, p.updates.start.length === 10))}
        </p>
      )}
    </>
  );
}

function Ticket({ p, chosen, onChoose }: { p: Proposal; chosen: boolean | null; onChoose: () => void }) {
  const t = useT();
  const ref = useRef<HTMLLIElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; on: boolean } | null>(null);
  const [dx, setDx] = useState(0);
  const moved = useRef(false);

  // Scorrimento: a destra accetta, a sinistra rifiuta. I pulsanti fanno la stessa cosa.
  const down = (e: PointerEvent) => {
    if (chosen !== null || e.pointerType === 'mouse') return;
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, on: false };
    moved.current = false;
  };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const x = e.clientX - d.x;
    if (!d.on) {
      if (Math.abs(x) < 12 || Math.abs(x) < Math.abs(e.clientY - d.y) * 1.3) return;
      d.on = true;
      moved.current = true;
      ref.current!.setPointerCapture(e.pointerId);
    }
    setDx(x);
  };
  const up = (e: PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d?.on) return;
    const x = e.type === 'pointercancel' ? 0 : e.clientX - d.x;
    setDx(0);
    if (x > 110) void accept([p]);
    else if (x < -110) void reject([p]);
  };
  const open = () => {
    if (moved.current) return void (moved.current = false);
    if (chosen !== null) onChoose();
    else openLayer({ type: 'tool', name: 'proposals', arg: p.id });
  };
  return (
    <li
      ref={ref}
      class={'ticket-wrap' + (dx > 0 ? ' yes' : dx < 0 ? ' no' : '')}
      data-testid="ticket"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
    >
      {dx !== 0 && <span class="swipe-label">{dx > 0 ? t.proposals.accept : t.proposals.reject}</span>}
      <article class={'ticket' + (chosen ? ' chosen' : '')} style={dx ? { transform: `translateX(${dx}px)` } : undefined}>
        <Stub p={p} />
        <div class="ticket-body">
          {chosen !== null && (
            <label class="check pick">
              <input type="checkbox" checked={chosen} onChange={onChoose} />
              <span class="visually-hidden">{t.proposals.selectOne(p.title)}</span>
            </label>
          )}
          <button type="button" class="ticket-open" onClick={open} aria-label={t.proposals.details(p.title)}>
            <span class={'ticket-title' + (p.action === 'cancel' ? ' struck' : '')}>{p.title}</span>
            {p.place && <span class="ticket-place">{p.place}</span>}
            <span class="ticket-source">{sourceOf(p, t)}</span>
          </button>
          <Change p={p} />
          <Notices p={p} />
          {chosen === null && <Actions p={p} />}
        </div>
      </article>
    </li>
  );
}

function Actions({ p, after }: { p: Proposal; after?: () => void }) {
  const t = useT();
  const gone = p.action !== 'add' && !targetOf(p);
  return (
    <div class="ticket-actions">
      <button
        type="button"
        class="btn btn-primary"
        disabled={gone}
        onClick={() => {
          after?.();
          void accept([p]);
        }}
        data-testid="accept"
      >
        {t.proposals.accept}
      </button>
      {p.action !== 'cancel' && !gone && (
        <button
          type="button"
          class="btn"
          onClick={() => {
            after?.();
            openLayer({ type: 'event', proposal: p.id });
          }}
          data-testid="edit-proposal"
        >
          {t.proposals.edit}
        </button>
      )}
      <button
        type="button"
        class="btn btn-ghost"
        onClick={() => {
          after?.();
          void reject([p]);
        }}
        data-testid="reject"
      >
        {t.proposals.reject}
      </button>
    </div>
  );
}

/* ---------------- Dettaglio ---------------- */

function Detail({ p }: { p: Proposal }) {
  const t = useT();
  const w = whenOf(p);
  const row = (k: string, v: ComponentChildren) =>
    v ? (
      <div>
        <dt>{k}</dt>
        <dd>{v}</dd>
      </div>
    ) : null;
  const last = w.allDay ? addDays(dateOf(w.end), -1) : dateOf(w.end);
  return (
    <div class="stack proposal-detail" data-testid="proposal-detail">
      <div class="ticket big">
        <Stub p={p} />
        <div class="ticket-body">
          <h3 class="ticket-title">{p.title}</h3>
          <p class="ticket-when">
            {w.start < '9999' && fmtLong(dateOf(w.start))}
            {last !== dateOf(w.start) && ` – ${fmtMedium(last)}`}
            {w.start < '9999' && <span>{timeText(p, t)}</span>}
          </p>
          <Change p={p} />
        </div>
      </div>
      <Notices p={p} />
      {w.guessedEnd && !w.allDay && <p class="hint">{t.proposals.guessedEnd}</p>}
      <dl class="facts">
        {row(t.proposals.place, p.place)}
        {row(t.proposals.repeat, p.rule && t.event.repeatOptions[p.rule.freq] + (p.rule.until ? `, ${t.event.until.toLowerCase()} ${fmtMedium(p.rule.until)}` : ''))}
        {row(t.proposals.category, p.category)}
        {row(t.proposals.zone, p.timezone)}
        {row(t.proposals.note, p.note)}
        {row(t.proposals.source, p.source)}
        {row(t.proposals.reason, p.reason)}
        {row(t.proposals.who, [p.agent ?? t.proposals.pasted, p.certainty && t.proposals.certainty[p.certainty].toLowerCase()].filter(Boolean).join(', '))}
        {row(t.proposals.when, fmtMedium(toISODate(new Date(p.createdAt))))}
      </dl>
      {(p.note || p.reason || p.source) && <p class="hint">{t.proposals.textIsData}</p>}
      {p.state === 'pending' ? <Actions p={p} after={() => closeLayer()} /> : <DecidedActions p={p} after={() => closeLayer()} />}
    </div>
  );
}

/* ---------------- Già decise ---------------- */

function DecidedActions({ p, after }: { p: Proposal; after?: () => void }) {
  const t = useT();
  const id = p.eventId ?? 'e-' + p.id;
  const e = p.action === 'add' && p.state === 'accepted' ? eventIndex.get(id) : undefined;
  if (p.state === 'rejected')
    return (
      <button
        type="button"
        class="btn"
        onClick={() => {
          after?.();
          void restore(p).then(() => toast(t.proposals.restored, 'ok'));
        }}
        data-testid="restore"
      >
        <Icon name="undo" size={18} />
        {t.proposals.restore}
      </button>
    );
  if (!e) return null;
  return (
    <div class="ticket-actions">
      <button type="button" class="btn" onClick={() => openLayer({ type: 'event', eventId: id, originalDate: dateOf(e.start) })}>
        {t.proposals.openEvent}
      </button>
      <button
        type="button"
        class="btn btn-ghost"
        onClick={() => {
          after?.();
          void takeBack(p);
        }}
        data-testid="take-back"
      >
        {t.proposals.takeBack}
      </button>
    </div>
  );
}

function Decided() {
  const t = useT();
  const list = decided.value;
  if (!list.length) return <p class="empty">{t.proposals.emptyDecided}</p>;
  return (
    <ul class="tickets">
      {list.slice(0, 200).map((p) => (
        <li key={p.id} class="ticket-wrap" data-testid="decided">
          <article class="ticket quiet">
            <Stub p={p} />
            <div class="ticket-body">
              <button
                type="button"
                class="ticket-open"
                aria-label={t.proposals.details(p.title)}
                onClick={() => openLayer({ type: 'tool', name: 'proposals', arg: p.id })}
              >
                <span class={'state ' + p.state}>
                  <Icon name={p.state === 'accepted' ? 'check' : p.state === 'undone' ? 'undo' : 'x'} size={16} />
                  {p.direct && p.state === 'accepted' ? t.proposals.direct(p.agent ?? '') : t.proposals.states[p.state]}
                </span>
                <span class="ticket-title">{p.title}</span>
                <span class="ticket-source">{sourceOf(p, t)}</span>
              </button>
              <DecidedActions p={p} />
            </div>
          </article>
        </li>
      ))}
    </ul>
  );
}

/* ---------------- Incolla la risposta di un'AI ---------------- */

export function PasteProposals() {
  const t = useT();
  const [text, setText] = useState('');
  const [got, setGot] = useState<Pasted | null>(null);
  const [copied, setCopied] = useState(false);
  return (
    <div class="stack">
      <p class="lead">{t.proposals.pasteHint}</p>
      <button
        type="button"
        class="btn"
        onClick={() => void copyText(t.proposals.request(fmtLong(todayISO()))).then(setCopied)}
      >
        <Icon name={copied ? 'check' : 'copy'} size={18} />
        {copied ? t.sync.copied : t.proposals.copyRequest}
      </button>
      <label class="field">
        <span>{t.proposals.pasteHere}</span>
        <textarea
          {...PROSE}
          autocorrect="off"
          autocapitalize="none"
          spellcheck={false}
          class="input mono"
          rows={8}
          value={text}
          onInput={(e) => {
            setText((e.target as HTMLTextAreaElement).value);
            setGot(null);
          }}
          data-testid="paste-text"
        />
      </label>
      {!got && (
        <button
          type="button"
          class="btn btn-primary"
          disabled={!text.trim()}
          onClick={() => setGot(readText(text))}
          data-testid="paste-read"
        >
          {t.proposals.read}
        </button>
      )}
      {got && (
        <div class="card stack" role="status" data-testid="paste-result">
          {!got.fresh.length && !got.seen && !got.errors.length ? (
            <p>{t.proposals.nothing}</p>
          ) : (
            <p>
              <b>{t.proposals.found(got.fresh.length)}</b>
              {got.seen > 0 && `. ${t.proposals.already(got.seen)}`}
              {got.errors.length > 0 && `. ${t.proposals.errors(got.errors.length)}: ${got.errors[0]}`}
            </p>
          )}
          {got.fresh.length > 0 && (
            <>
              <ul class="found">
                {got.fresh.slice(0, 50).map((d, i) => (
                  <li key={i}>
                    <span>{whenText(d.start.length === 10 ? d.start + 'T00:00' : d.start, d.start.length === 10)}</span>
                    <b>{d.title}</b>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                class="btn btn-primary"
                onClick={() => void addPasted(got.fresh, t.proposals.pasted).then(() => closeLayer())}
                data-testid="paste-add"
              >
                {t.proposals.put}
              </button>
            </>
          )}
        </div>
      )}
      {!server.value && <p class="hint">{t.agents.needServer}</p>}
    </div>
  );
}
