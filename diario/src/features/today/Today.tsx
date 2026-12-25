import { useComputed } from '@preact/signals';
import { useRef, useState } from 'preact/hooks';
import { fmtDate, useT } from '../../i18n';
import { addDays, dateOf, daysBetween, minutesOf, hhmm, parseISODate } from '../../model/dates';
import { excerpt, hashtagsIn } from '../../model/text';
import { openLayer, goTab } from '../../app/nav';
import {
  categoryById,
  countdowns,
  daySignal,
  occurrencesOn,
  eventsRev,
  settings,
  photosSignal,
  selected,
  today,
} from '../../app/store';
import { addPhotoFiles } from '../../app/services';
import { pickFiles } from '../../platform/files';
import { isNative } from '../../platform/native';
import { BlobImage, MoodChip, WeatherChip, eventSwatch } from '../../ui/components';
import { Icon } from '../../ui/icons';
import { CounterRow } from '../counters/Counters';
import { visibleSections } from '../../model/sections';
import { openOccurrence } from '../events/open';
import type { NoteKind } from '../../model/types';
import { MemoriesSection } from '../memories/Memories';
import { DaySong } from '../song/Song';
import './today.css';

export function TodayPage() {
  const t = useT();
  const date = selected.value;
  const isToday = date === today.value;
  return (
    <div class="page-inner today">
      <header class="page-head">
        <h1 class="visually-hidden">{t.today.title}</h1>
        <PinnedCountdowns />
        <span class="spacer" />
        {!isToday && (
          <button type="button" class="btn btn-quiet" onClick={() => (selected.value = today.value)}>
            {t.today.backToToday}
          </button>
        )}
        <button
          type="button"
          class="btn btn-ghost btn-icon"
          aria-label={t.settings.title}
          onClick={() => openLayer({ type: 'tool', name: 'settings' })}
        >
          <Icon name="settings" />
        </button>
      </header>
      <TearSheet date={date} />
      <DayBlocks date={date} />
      <Agenda date={date} />
      <MemoriesSection date={date} />
    </div>
  );
}

/* ---------------- Foglio strappabile: la firma dell'app ---------------- */

function TearSheet({ date }: { date: string }) {
  const t = useT();
  const bundle = daySignal(date).value;
  const d = parseISODate(date);
  const [anim, setAnim] = useState<'' | 'tear-next' | 'tear-prev'>('');
  const drag = useRef<{ id: number; y: number; x: number } | null>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  // sezioni nell'ordine scelto (punto 8): il testo d'anteprima è quello della prima sezione visibile che ne ha
  const shown = visibleSections(settings.value);
  const textKinds: Record<string, NoteKind> = {
    note: 'free',
    dream: 'dream',
    reflection: 'reflection',
    learned: 'learned',
    questions: 'answer',
  };
  const text =
    shown
      .filter((id) => id in textKinds)
      .map((id) => bundle?.notes.find((n) => n.kind === textKinds[id] && n.text.trim())?.text)
      .find(Boolean) ?? '';
  const tags = hashtagsIn(text).slice(0, 3);
  const mood = shown.includes('mood') ? bundle?.day?.mood : undefined;
  const weather = shown.includes('weather') ? bundle?.day?.weather : undefined;
  const moodFirst = shown.indexOf('mood') <= shown.indexOf('weather');

  const tear = (step: 1 | -1) => {
    if (anim) return;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    setAnim(step === 1 ? 'tear-next' : 'tear-prev');
    setTimeout(
      () => {
        selected.value = addDays(date, step);
        setAnim('');
        if (sheetRef.current) sheetRef.current.style.transform = '';
      },
      reduce ? 150 : 300,
    );
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openLayer({ type: 'editor', date });
    } else if (e.key === 'ArrowRight' || e.key === 'PageDown') {
      e.preventDefault();
      tear(1);
    } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
      e.preventDefault();
      tear(-1);
    }
  };

  // Trascinamento dall'angolo: verso l'alto = giorno successivo, verso il basso = precedente
  const onDown = (e: PointerEvent) => {
    e.stopPropagation();
    drag.current = { id: e.pointerId, y: e.clientY, x: e.clientX };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    sheetRef.current?.classList.add('dragging');
  };
  const onMove = (e: PointerEvent) => {
    if (!drag.current || drag.current.id !== e.pointerId || !sheetRef.current) return;
    const dy = e.clientY - drag.current.y;
    sheetRef.current.style.transform = `translateY(${dy * 0.5}px) rotate(${dy * -0.02}deg)`;
    sheetRef.current.style.setProperty('--lift', String(Math.min(1, Math.abs(dy) / 120)));
  };
  const onUp = (e: PointerEvent) => {
    if (!drag.current || drag.current.id !== e.pointerId) return;
    const dy = e.clientY - drag.current.y;
    drag.current = null;
    sheetRef.current?.classList.remove('dragging');
    sheetRef.current?.style.removeProperty('--lift');
    if (dy < -60) tear(1);
    else if (dy > 60) tear(-1);
    else if (sheetRef.current) sheetRef.current.style.transform = '';
  };

  const label = `${fmtDate(date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}. ${text ? excerpt(text, 80) : t.today.emptyPreview}`;

  return (
    <section class="stage" aria-label={t.today.title}>
      <div class="under u2" aria-hidden="true" />
      <div class="under u1" aria-hidden="true" />
      <div
        ref={sheetRef}
        class={'sheet ' + anim}
        role="button"
        tabIndex={0}
        aria-label={label}
        aria-describedby="sheet-hint"
        data-testid="sheet"
        onClick={() => openLayer({ type: 'editor', date })}
        onKeyDown={onKey}
      >
        <div class="spiral" aria-hidden="true">
          {Array.from({ length: 9 }, (_, i) => (
            <b key={i} />
          ))}
        </div>
        <div class="sheet-date">
          <div class="s-weekday">{fmtDate(date, { weekday: 'long' })}</div>
          <div class="s-num">{d.getDate()}</div>
          <div class="s-month">{fmtDate(date, { month: 'long', year: 'numeric' })}</div>
        </div>
        <div class="sheet-body">
          <p class={'s-preview' + (text ? '' : ' empty-preview')}>
            {text ? excerpt(text, 220) : t.today.emptyPreview}
          </p>
          {(mood || weather || tags.length > 0) && (
            <div class="row wrap s-chips">
              {moodFirst && mood && <MoodChip level={mood} />}
              {weather && <WeatherChip code={weather.code} temp={weather.temperatureC} />}
              {!moodFirst && mood && <MoodChip level={mood} />}
              {tags.map((g) => (
                <span key={g} class="chip chip-tag">
                  {g}
                </span>
              ))}
            </div>
          )}
        </div>
        <div
          class="dog"
          aria-hidden="true"
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          onClick={(e) => e.stopPropagation()}
        />
      </div>
      <div class="sheet-nav">
        <button
          type="button"
          class="btn btn-ghost btn-icon"
          aria-label={t.today.tearPrev}
          onClick={() => tear(-1)}
        >
          <Icon name="left" />
        </button>
        <p id="sheet-hint" class="hint">
          {t.today.sheetHint}
        </p>
        <button
          type="button"
          class="btn btn-ghost btn-icon"
          aria-label={t.today.tearNext}
          onClick={() => tear(1)}
        >
          <Icon name="right" />
        </button>
      </div>
    </section>
  );
}

/* ---------------- Conti alla rovescia fissati (E6) ---------------- */

function PinnedCountdowns() {
  const t = useT();
  const list = countdowns.value.filter((c) => c.pinned);
  if (!list.length) return null;
  return (
    <ul class="pinned row wrap">
      {list.map((c) => {
        const n = daysBetween(today.value, c.date);
        return (
          <li key={c.id}>
            <button
              type="button"
              class="chip"
              onClick={() => openLayer({ type: 'tool', name: 'countdowns' })}
            >
              <Icon name="hourglass" size={16} />
              <span>
                {c.name} · {t.today.countdownDays(n)}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/* ---------------- Agenda del giorno ---------------- */

function Agenda({ date }: { date: string }) {
  const t = useT();
  const items = useComputed(() => {
    void eventsRev.value;
    return occurrencesOn(selected.value);
  }).value;
  return (
    <section class="today-section" aria-labelledby="agenda-h">
      <div class="row">
        <h2 id="agenda-h" class="section-title">
          {t.today.agenda}
        </h2>
        <span class="spacer" />
        <button type="button" class="btn btn-quiet" onClick={() => goTab('schedule')}>
          {t.today.openSchedule}
        </button>
      </div>
      {!items.length && <p class="empty">{t.today.agendaEmpty}</p>}
      {items.map((o) => {
        const cat = categoryById(o.categoryId);
        const starts = dateOf(o.start) === date;
        return (
          <button
            key={o.eventId + o.originalDate}
            type="button"
            class="event-card"
            style={{ '--cc': o.style ? eventSwatch(o.style)['--cc'] : cat?.color }}
            onClick={() => openOccurrence(o)}
          >
            <span class="cat-bar" aria-hidden="true" style={o.style ? eventSwatch(o.style) : undefined} />
            <span class="time">
              {o.external?.allDay ? t.extcal.allDay : starts ? hhmm(minutesOf(o.start)) : '…'}
            </span>
            <span class="stack" style={{ gap: '2px' }}>
              <span class="title">
                {o.title} {o.recurring && <Icon name="repeat" size={14} label={t.event.recurring} />}
              </span>
              <span class="sub">
                {!o.external?.allDay && `${hhmm(minutesOf(o.start))}–${hhmm(minutesOf(o.end))}`}
                {cat ? ` · ${cat.name}` : ''}
                {o.external && (
                  <span class="ext-mark">
                    {' · '}
                    <Icon name="link" size={12} /> {o.external.calendarName}
                  </span>
                )}
              </span>
            </span>
          </button>
        );
      })}
    </section>
  );
}

/* ---------------- Foto del giorno ---------------- */

/** Blocchi del giorno sotto il foglio, nell'ordine scelto in «Ordine delle sezioni». */
function DayBlocks({ date }: { date: string }) {
  const shown = visibleSections(settings.value);
  return (
    <>
      {shown.map((id) =>
        id === 'counters' ? (
          <CounterRow key={id} date={date} />
        ) : id === 'photos' ? (
          <DayPhotos key={id} date={date} />
        ) : id === 'song' ? (
          <DaySong key={id} date={date} />
        ) : null,
      )}
    </>
  );
}

function DayPhotos({ date }: { date: string }) {
  const t = useT();
  const photos = photosSignal(date).value;
  const add = async (capture?: boolean) => {
    const files = await pickFiles('image/*', !capture, capture ? 'environment' : undefined);
    if (files.length) await addPhotoFiles(date, files);
  };
  return (
    <section class="today-section" aria-labelledby="photos-h">
      <h2 id="photos-h" class="section-title">
        {t.today.photos}
      </h2>
      <div class="photo-grid">
        {photos.map((p, i) => (
          <button
            key={p.id}
            type="button"
            class="photo-tile"
            onClick={() => openLayer({ type: 'photo', date, index: i })}
            aria-label={p.caption || t.photos.of(i + 1, photos.length)}
          >
            <BlobImage blobKey={p.thumbKey} alt="" />
            {p.caption && <span class="cap">{p.caption}</span>}
          </button>
        ))}
        <button type="button" class="add-tile" onClick={() => void add()} data-testid="add-photo">
          <Icon name="plus" />
          {t.today.addPhoto}
        </button>
        {isNative() && (
          <button type="button" class="add-tile" onClick={() => void add(true)}>
            <Icon name="camera" />
            {t.today.takePhoto}
          </button>
        )}
      </div>
    </section>
  );
}
