import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { fmtMedium, useT } from '../../i18n';
import {
  pickMemories,
  MEMORY_KINDS,
  type Memory,
  type MemoryKind,
  type MemorySources,
} from '../../model/memories';
import { fmtCounter } from '../../model/counters';
import { openLayer } from '../../app/nav';
import {
  contentDates,
  counters,
  daySignal,
  eventIndex,
  eventsRev,
  photosSignal,
  settings,
  updateSettings,
  wordsByDay,
  wordsRev,
} from '../../app/store';
import { BlobImage, MoodChip, WeatherChip } from '../../ui/components';
import { Icon } from '../../ui/icons';
import { CounterIcon } from '../counters/Counters';
import type { ISODate } from '../../model/types';
import './memories.css';

/** Ricordi mostrati di recente come «a caso» (stato dell'interfaccia, non dati del diario). */
const RECENT_KEY = 'diario.memories.recent';
function readRecent(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(-20) : [];
  } catch {
    return [];
  }
}
function pushRecent(key: string) {
  try {
    localStorage.setItem(
      RECENT_KEY,
      JSON.stringify([...readRecent().filter((k) => k !== key), key].slice(-20)),
    );
  } catch {
    /* archiviazione non disponibile: la varietà vale solo per questa apertura */
  }
}

/** Fonti dei ricordi lette dallo store (senza sottoscrizioni: la scelta si rifà a ogni apertura). */
export function storeSources(): MemorySources {
  return {
    dates: contentDates.peek(),
    day: (d) => daySignal(d).peek()?.day,
    notes: (d) => daySignal(d).peek()?.notes ?? [],
    photos: (d) =>
      photosSignal(d)
        .peek()
        .map((p) => ({ id: p.id, thumbKey: p.thumbKey, ...(p.caption ? { caption: p.caption } : {}) })),
    events: (d) =>
      eventIndex
        .on(d)
        .filter((o) => o.start.slice(0, 10) === d)
        .map((o) => ({ id: `${o.eventId}:${o.originalDate}`, title: o.title, start: o.start })),
    counters: counters.peek(),
    words: wordsByDay,
    song: (d) => {
      const s = daySignal(d).peek()?.day?.song;
      if (!s) return null;
      const title = s.title ? (s.author ? `${s.title} · ${s.author}` : s.title) : (s.text ?? s.url);
      return { url: s.url ?? s.text ?? '', ...(title ? { title } : {}) };
    },
  };
}

/** Rinnova la scelta quando l'app torna in primo piano («a ogni apertura»). */
function useOpenCount(): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    const on = () => document.visibilityState === 'visible' && setN((x) => x + 1);
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);
  return n;
}

export function MemoriesSection({ date }: { date: ISODate }) {
  const t = useT();
  const s = settings.value;
  const kinds = s.memoryKinds;
  const pinned = s.pinnedMemories;
  const opens = useOpenCount();
  const [shuffle, setShuffle] = useState(0);
  // dipendenze: i dati cambiano → nuova scelta
  const dataRev = `${contentDates.value.size}|${eventsRev.value}|${wordsRev.value}|${counters.value.length}`;
  const list = useMemo(() => {
    const m = pickMemories(date, storeSources(), { kinds, pinned, recent: readRecent() });
    const r = m.find((x) => x.reason === 'random');
    if (r) pushRecent(r.key);
    return m;
  }, [date, kinds.join(), pinned.join(), opens, shuffle, dataRev]);

  const ref = useRef<HTMLDivElement>(null);
  const onKey = (e: KeyboardEvent) => {
    const el = ref.current;
    if (!el || (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft')) return;
    e.preventDefault();
    el.scrollBy({ left: (e.key === 'ArrowRight' ? 1 : -1) * el.clientWidth * 0.8, behavior: 'smooth' });
  };
  const toggleKind = (k: MemoryKind | null) => {
    if (k === null) return void updateSettings({ memoryKinds: [] });
    const next = kinds.includes(k) ? kinds.filter((x) => x !== k) : [...kinds, k];
    void updateSettings({ memoryKinds: next.length === MEMORY_KINDS.length ? [] : next });
  };
  const anyContent = contentDates.value.size > 0;

  return (
    <section class="today-section memories-section" aria-labelledby="mem-h" data-testid="memories">
      <div class="row memories-head">
        <h2 id="mem-h" class="section-title grow">
          {t.memories.title}
        </h2>
        <button
          type="button"
          class="btn btn-ghost btn-icon"
          aria-label={t.memories.shuffle}
          title={t.memories.shuffle}
          data-testid="memories-shuffle"
          onClick={() => setShuffle((x) => x + 1)}
        >
          <Icon name="shuffle" />
        </button>
      </div>
      <div class="memory-filters" role="group" aria-label={t.memories.filter}>
        <button type="button" class="chip" aria-pressed={!kinds.length} onClick={() => toggleKind(null)}>
          {t.memories.all}
        </button>
        {MEMORY_KINDS.map((k) => (
          <button
            key={k}
            type="button"
            class="chip"
            aria-pressed={kinds.includes(k)}
            data-testid={`memories-kind-${k}`}
            onClick={() => toggleKind(k)}
          >
            {t.memories.kinds[k]}
          </button>
        ))}
      </div>
      {!list.length ? (
        <p class="empty">{anyContent && kinds.length ? t.memories.emptyFiltered : t.memories.empty}</p>
      ) : (
        <div
          ref={ref}
          class="carousel memories"
          tabIndex={0}
          role="region"
          aria-label={t.memories.title}
          onKeyDown={onKey}
        >
          {list.map((m) => (
            <MemoryCard key={m.key} m={m} pinned={pinned.includes(m.key)} />
          ))}
        </div>
      )}
    </section>
  );
}

function MemoryCard({ m, pinned }: { m: Memory; pinned: boolean }) {
  const t = useT();
  const when = m.reason === 'onThisDay' ? t.today.yearsAgo(m.yearsAgo ?? 0) : t.memories.reasons[m.reason];
  const togglePin = () => {
    const cur = settings.peek().pinnedMemories;
    void updateSettings({
      pinnedMemories: pinned ? cur.filter((k) => k !== m.key) : [m.key, ...cur].slice(0, 50),
    });
  };
  return (
    <article
      class={'memory-card kind-' + m.kind}
      data-testid="memory-card"
      data-kind={m.kind}
      data-reason={m.reason}
    >
      <button
        type="button"
        class="memory-open"
        onClick={() => openLayer({ type: 'editor', date: m.date })}
        aria-label={`${when}, ${fmtMedium(m.date)}: ${t.memories.kinds[m.kind]}. ${t.memories.open}`}
      >
        {m.kind === 'photo' && <BlobImage blobKey={m.thumbKey} alt={m.caption ?? ''} class="memory-img" />}
        <span class="memory-when">
          <b>{when}</b> · {fmtMedium(m.date)}
        </span>
        <MemoryBody m={m} />
      </button>
      <button
        type="button"
        class="memory-pin btn-icon"
        aria-pressed={pinned}
        aria-label={pinned ? t.memories.unpin : t.memories.pin}
        title={pinned ? t.memories.unpin : t.memories.pin}
        data-testid="memory-pin"
        onClick={togglePin}
      >
        <Icon name="pinOn" size={18} />
      </button>
    </article>
  );
}

function MemoryBody({ m }: { m: Memory }) {
  const t = useT();
  switch (m.kind) {
    case 'photo':
      return m.caption ? <span class="memory-text">{m.caption}</span> : null;
    case 'sentence':
      return <q class="memory-text memory-quote">{m.text}</q>;
    case 'event':
      return (
        <span class="memory-text memory-line">
          <Icon name="calendar" size={18} />
          <span>
            {m.title} · {m.time}
          </span>
        </span>
      );
    case 'mood':
      return (
        <span class="memory-text memory-line">
          <span>{t.memories.moodWas}</span> <MoodChip level={m.mood} />
        </span>
      );
    case 'weather':
      return (
        <span class="memory-text memory-line">
          <span>{t.memories.weatherWas}</span>
          <WeatherChip code={m.weather.code} temp={m.weather.temperatureC} />
        </span>
      );
    case 'song':
      return (
        <span class="memory-text memory-line">
          <Icon name="music" size={18} />
          <span>{m.title || t.memories.kinds.song}</span>
        </span>
      );
    case 'counter': {
      const c = counters.peek().find((x) => x.id === m.counterId);
      return (
        <span class="memory-text memory-line">
          {c && <CounterIcon c={c} size={14} />}
          <span>
            {m.name}: {fmtCounter(m.value, m.unit, t.locale)}
          </span>
        </span>
      );
    }
    case 'words':
      return <span class="memory-text">{t.memories.wordsBody(m.words.toLocaleString(t.locale))}</span>;
  }
}
