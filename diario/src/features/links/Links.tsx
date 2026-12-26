import { useEffect, useState } from 'preact/hooks';
import { fmtMedium, useT } from '../../i18n';
import type { Id, ISODate } from '../../model/types';
import { toISODate } from '../../model/dates';
import { addLink, linksOf, newNoteFor, removeLink } from '../../app/links';
import { closeLayer, openLayer } from '../../app/nav';
import { findNotes, getNotes, openNodario } from '../../platform/nodario';
import type { NodarioNote } from '../../platform/native';
import { Layer } from '../../ui/components';
import { toast, undoable } from '../../ui/feedback';
import { Icon } from '../../ui/icons';
import { PROSE } from '../../ui/textinput';
import './links.css';

type On = { eventId?: Id; date?: ISODate };
const target = (on: On) => (on.eventId ? { eventId: on.eventId } : { date: on.date! });

/** Note di Nodario collegate a un impegno o a una giornata. */
export function NoteLinks(on: On) {
  const t = useT();
  const list = linksOf(on);
  // Il titolo si rilegge da Nodario; se la nota è diventata privata o non c'è più, il titolo non si mostra.
  const [now, setNow] = useState<Map<string, NodarioNote> | null>(null);
  const ids = list.map((l) => l.noteId).join();
  useEffect(() => {
    let alive = true;
    void getNotes(ids ? ids.split(',') : [])
      .then((n) => alive && setNow(new Map(n.map((x) => [x.id, x]))))
      .catch(() => alive && setNow(null));
    return () => void (alive = false);
  }, [ids]);
  return (
    <section class="note-links" aria-label={t.links.title}>
      <h3 class="label">{t.links.title}</h3>
      {list.map((l) => (
        <div key={l.id} class="note-link">
          <button type="button" class="note-open" onClick={() => void openNodario('note/' + l.noteId)}>
            <Icon name="note" size={20} />
            <span>{now ? now.get(l.noteId)?.title ?? t.links.hidden : l.title || t.links.untitled}</span>
          </button>
          <button
            type="button"
            class="btn btn-ghost btn-icon"
            aria-label={t.links.unlink(l.title)}
            onClick={() => void removeLink(l.id).then((undo) => undoable(t.links.unlinked, undo))}
          >
            <Icon name="x" size={18} />
          </button>
        </div>
      ))}
      <div class="row wrap">
        <button type="button" class="btn" onClick={() => openLayer({ type: 'notes', ...on })} data-testid="link-note">
          <Icon name="link" size={18} />
          {t.links.link}
        </button>
        <button
          type="button"
          class="btn"
          onClick={() => void newNoteFor(target(on)).catch(() => toast(t.common.error, 'error'))}
          data-testid="new-note"
        >
          <Icon name="plus" size={18} />
          {t.links.create}
        </button>
      </div>
    </section>
  );
}

export function NotePicker(on: On) {
  const t = useT();
  const [q, setQ] = useState('');
  const [list, setList] = useState<NodarioNote[] | null>(null);
  useEffect(() => {
    let alive = true;
    const id = setTimeout(
      () =>
        void findNotes(q, 30)
          .then((r) => alive && setList(r))
          .catch(() => alive && setList([])),
      q ? 200 : 0,
    );
    return () => {
      alive = false;
      clearTimeout(id);
    };
  }, [q]);
  return (
    <Layer title={t.links.pick}>
      <div class="search-bar">
        <Icon name="search" size={20} />
        <input
          {...PROSE}
          class="search-input"
          aria-label={t.links.search}
          placeholder={t.links.search}
          value={q}
          onInput={(e) => setQ((e.target as HTMLInputElement).value)}
          data-testid="note-search"
        />
      </div>
      <p class="hint note-hint">{t.links.pickHint}</p>
      {list && !list.length && <p class="empty">{q ? t.links.noneFound : t.links.noNotes}</p>}
      <ul class="list note-list">
        {list?.map((n) => (
          <li key={n.id}>
            <button
              type="button"
              class="list-btn"
              onClick={() => void addLink(n, target(on)).then(() => closeLayer())}
            >
              <NoteRow n={n} />
            </button>
          </li>
        ))}
      </ul>
    </Layer>
  );
}

export function NoteRow({ n }: { n: NodarioNote }) {
  const t = useT();
  return (
    <>
      <Icon name="note" size={20} />
      <span class="note-text">
        <b>{n.title || t.links.untitled}</b>
        {n.excerpt && <span>{n.excerpt}</span>}
        <span class="hint">{fmtMedium(toISODate(new Date(n.at)))}</span>
      </span>
    </>
  );
}
