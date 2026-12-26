import { useComputed } from '@preact/signals';
import { useEffect, useRef, useState } from 'preact/hooks';
import { fmtLong, useT, locale } from '../../i18n';
import {
  continueList,
  parseBlocks,
  toggleBold,
  toggleLinePrefix,
  type Block,
  type Edit,
  type Inline,
} from '../../model/format';
import { hashtagAtCursor, wordCount } from '../../model/text';
import type { NoteKind } from '../../model/types';
import { openLayer } from '../../app/nav';
import {
  daySignal,
  flushSaves,
  noteText,
  patchDayMeta,
  photosSignal,
  places,
  saveState,
  searchIndex,
  searchRev,
  setNoteText,
  settings,
  wordsInMonth,
  wordsRev,
  wordsByDay,
  counters,
} from '../../app/store';
import { addPhotoFiles } from '../../app/services';
import { pickFiles } from '../../platform/files';
import { DiarioNative, isNative } from '../../platform/native';
import { BlobImage, Layer, MoodMeter, WeatherPicker } from '../../ui/components';
import { NoteLinks } from '../links/Links';
import { CounterRow } from '../counters/Counters';
import { sectionHasData, visibleSections, type SectionId } from '../../model/sections';

import { Icon } from '../../ui/icons';
import { confirmDialog, toast } from '../../ui/feedback';
import './editor.css';
import { EditorSong } from '../song/Song';
import { PROSE, imeSafeValue, isComposing } from '../../ui/textinput';

const DICTATION_OK = 'diario5.dictationNotice';

export function EditorLayer({ date }: { date: string }) {
  const t = useT();
  const bundle = daySignal(date).value;
  const s = settings.value;
  const day = bundle?.day;
  const order = s.sections.order;
  const visible = new Set(visibleSections(s));
  const customPrompts = s.prompts.filter((p) => !p.builtin && p.enabled);
  const promptLabel = (k: 'dream' | 'reflection' | 'learned') =>
    s.prompts.find((p) => p.builtin === k)?.text || t.noteKinds[k]!;
  const [revealed, setRevealed] = useState<SectionId[]>([]);
  const hiddenWithData = order.filter(
    (id) =>
      !visible.has(id) && !revealed.includes(id) && sectionHasData(id, bundle, photosSignal(date).value),
  );
  const words = useComputed(() => {
    void wordsRev.value;
    return { day: wordsByDay.get(date) ?? 0, month: wordsInMonth(date) };
  }).value;
  const state = saveState.value;

  return (
    <Layer
      title={fmtLong(date)}
      closeIcon="x"
      onClose={() => flushSaves()}
      done={t.common.done}
      footer={
        <>
          <span>{t.editor.wordsToday(words.day)}</span>
          <span>{t.editor.wordsMonth(words.month)}</span>
          <span class="spacer" />
          <span role="status" class={state === 'error' ? 'error-text' : ''}>
            {state === 'saving'
              ? t.common.saving
              : state === 'error'
                ? t.common.saveError
                : t.editor.draftSaved}
          </span>
        </>
      }
      bodyClass="editor-body"
    >
      {order.map((id) => {
        if (!visible.has(id) && !revealed.includes(id)) return null;
        switch (id) {
          case 'mood':
            return (
              <section key="mood" class="ed-block" aria-labelledby="ed-mood">
                <h3 id="ed-mood" class="section-title">
                  {t.mood.question}
                </h3>
                <MoodMeter value={day?.mood} onChange={(v) => patchDayMeta(date, { mood: v })} />
              </section>
            );
          case 'note':
            return (
              <NoteArea
                key="note"
                date={date}
                kind="free"
                label={t.noteKinds.free!}
                placeholder={t.editor.notePlaceholder}
                big
              />
            );
          case 'weather':
            return (
              <section key="weather" class="ed-block" aria-labelledby="ed-weather">
                <h3 id="ed-weather" class="section-title">
                  {t.weather.title}
                </h3>
                <WeatherPicker
                  value={day?.weather?.code}
                  onChange={(code) =>
                    patchDayMeta(date, { weather: code ? { ...(day?.weather ?? {}), code } : undefined })
                  }
                />
                {day?.weather && (
                  <div class="row" style={{ marginTop: '8px' }}>
                    <label class="field" style={{ flex: '0 0 120px' }}>
                      <span>{t.weather.temperature}</span>
                      <input
                        class="input"
                        type="number"
                        inputMode="decimal"
                        value={day.weather.temperatureC ?? ''}
                        onInput={(e) => {
                          const v = (e.target as HTMLInputElement).value;
                          const w = { ...day.weather! };
                          if (v === '' || isNaN(Number(v))) delete w.temperatureC;
                          else w.temperatureC = Number(v);
                          patchDayMeta(date, { weather: w });
                        }}
                      />
                    </label>
                    <label class="field" style={{ flex: 1 }}>
                      <span class="visually-hidden">{t.weather.note}</span>
                      <span aria-hidden="true">&nbsp;</span>
                      <input
                        {...PROSE}
                        class="input"
                        placeholder={t.weather.note}
                        value={day.weather.note ?? ''}
                        onInput={(e) =>
                          patchDayMeta(date, {
                            weather: { ...day.weather!, note: (e.target as HTMLInputElement).value },
                          })
                        }
                      />
                    </label>
                  </div>
                )}
              </section>
            );
          case 'counters':
            return <EditorCounters key={id} date={date} />;
          case 'dream':
          case 'reflection':
          case 'learned':
            return (
              <NoteArea
                key={id}
                date={date}
                kind={id}
                label={promptLabel(id)}
                placeholder={t.promptDefaults[id]!}
              />
            );
          case 'questions':
            return customPrompts.length ? (
              <div key={id}>
                <h3 class="section-title" style={{ marginTop: '28px' }}>
                  {t.editor.prompts}
                </h3>
                {customPrompts.map((p) => (
                  <NoteArea
                    key={p.id}
                    date={date}
                    kind="answer"
                    promptId={p.id}
                    label={p.text}
                    placeholder={p.text}
                  />
                ))}
              </div>
            ) : null;
          case 'song':
            return <EditorSong key={id} date={date} />;
          case 'photos':
            return <Gallery key={id} date={date} />;
          case 'places':
            return <DayPlaces key={id} date={date} />;
        }
      })}
      <div class="ed-block">
        <NoteLinks date={date} />
      </div>
      {hiddenWithData.length > 0 && (
        <div class="ed-hidden row wrap" data-testid="hidden-sections">
          <span class="hint">{t.sections.hiddenWithData}</span>
          {hiddenWithData.map((id) => (
            <button key={id} type="button" class="chip" onClick={() => setRevealed([...revealed, id])}>
              <Icon name="eye" size={16} />
              {t.sections.names[id]}
            </button>
          ))}
        </div>
      )}
    </Layer>
  );
}

/* ---------------- Area di testo con formattazione (C1), hashtag (C5), dettatura (C4) ---------------- */

function NoteArea({
  date,
  kind,
  promptId,
  label,
  placeholder,
  big,
}: {
  date: string;
  kind: NoteKind;
  promptId?: string;
  label: string;
  placeholder: string;
  big?: boolean;
}) {
  const t = useT();
  const value = noteText(daySignal(date).value, kind, promptId);
  const ref = useRef<HTMLTextAreaElement>(null);
  const [preview, setPreview] = useState(false);
  const [suggest, setSuggest] = useState<{ start: number; items: string[]; active: number } | null>(null);
  const [listening, setListening] = useState(false);
  const recRef = useRef<{ stop: () => void } | null>(null);
  const ruled = settings.value.ruledPaper;
  const id = `na-${kind}-${promptId ?? ''}`;

  const write = (text: string) => setNoteText(date, kind, text, promptId);

  const applyEdit = (ed: Edit) => {
    write(ed.text);
    requestAnimationFrame(() => {
      const el = ref.current;
      if (!el) return;
      el.value = ed.text;
      el.setSelectionRange(ed.selStart, ed.selEnd);
      el.focus();
    });
  };

  const fmt = (op: 'bold' | 'ul' | 'ol' | 'quote') => {
    const el = ref.current!;
    const a = el.selectionStart,
      b = el.selectionEnd;
    applyEdit(op === 'bold' ? toggleBold(el.value, a, b) : toggleLinePrefix(el.value, a, b, op));
  };

  const updateSuggest = () => {
    const el = ref.current!;
    const h = hashtagAtCursor(el.value, el.selectionStart);
    if (!h || h.prefix.length < 2) return setSuggest(null);
    void searchRev.value;
    const items = searchIndex
      .hashtagCounts()
      .map((x) => x.tag)
      .filter((g) => g.startsWith(h.prefix) && g !== h.prefix)
      .slice(0, 5);
    setSuggest(items.length ? { start: h.start, items, active: 0 } : null);
  };

  const pick = (tag: string) => {
    const el = ref.current!;
    const end = el.selectionStart;
    const text = el.value.slice(0, suggest!.start) + tag + ' ' + el.value.slice(end);
    const pos = suggest!.start + tag.length + 1;
    setSuggest(null);
    applyEdit({ text, selStart: pos, selEnd: pos });
  };

  const onKeyDown = (e: KeyboardEvent) => {
    // Durante la composizione (Gboard, dettatura) i tasti appartengono alla tastiera.
    if (isComposing(e)) return;
    if (suggest) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const d = e.key === 'ArrowDown' ? 1 : -1;
        setSuggest({
          ...suggest,
          active: (suggest.active + d + suggest.items.length) % suggest.items.length,
        });
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        pick(suggest.items[suggest.active]!);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setSuggest(null);
        return;
      }
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
      e.preventDefault();
      fmt('bold');
    } else if (e.key === 'Enter' && !e.shiftKey) {
      const el = ref.current!;
      if (el.selectionStart !== el.selectionEnd) return;
      const ed = continueList(el.value, el.selectionStart);
      if (ed) {
        e.preventDefault();
        applyEdit(ed);
      }
    }
  };

  const dictate = async () => {
    if (listening) {
      recRef.current?.stop();
      return;
    }
    // La dettatura usa il servizio vocale del sistema o del browser, che può inviare l'audio
    // al suo fornitore: lo diciamo una volta, prima del primo uso (docs/privacy.md).
    if (localStorage.getItem(DICTATION_OK) !== '1') {
      const ok = await confirmDialog({
        title: t.editor.dictatePrivacyTitle,
        body: t.editor.dictatePrivacyBody,
        confirm: t.editor.dictate,
      });
      if (!ok) return;
      localStorage.setItem(DICTATION_OK, '1');
    }
    const lang = locale.value === 'it' ? 'it-IT' : 'en-GB';
    const insert = (txt: string) => {
      if (!txt) return;
      const el = ref.current!;
      const pos = el.selectionEnd ?? el.value.length;
      const sep = pos > 0 && !/\s$/.test(el.value.slice(0, pos)) ? ' ' : '';
      const text = el.value.slice(0, pos) + sep + txt + el.value.slice(pos);
      applyEdit({ text, selStart: pos + sep.length + txt.length, selEnd: pos + sep.length + txt.length });
    };
    if (isNative()) {
      setListening(true);
      try {
        insert((await DiarioNative.dictate({ language: lang })).text);
      } catch {
        toast(t.editor.dictateUnavailable, 'error');
      } finally {
        setListening(false);
      }
      return;
    }
    const SR =
      (
        window as unknown as {
          SpeechRecognition?: new () => SpeechRec;
          webkitSpeechRecognition?: new () => SpeechRec;
        }
      ).SpeechRecognition ??
      (window as unknown as { webkitSpeechRecognition?: new () => SpeechRec }).webkitSpeechRecognition;
    if (!SR) return toast(t.editor.dictateUnavailable, 'error');
    const rec = new SR();
    rec.lang = lang;
    rec.interimResults = false;
    rec.continuous = true;
    rec.onresult = (ev) => {
      for (let i = ev.resultIndex; i < ev.results.length; i++)
        if (ev.results[i]!.isFinal) insert(ev.results[i]![0]!.transcript.trim());
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recRef.current = rec;
    setListening(true);
    rec.start();
  };
  useEffect(() => () => recRef.current?.stop(), []);
  const canDictate = isNative() || 'webkitSpeechRecognition' in window || 'SpeechRecognition' in window;

  return (
    <section class="ed-block note-area" aria-labelledby={id + '-l'}>
      <div class="row note-head">
        <h3 id={id + '-l'} class="section-title" style={{ margin: 0 }}>
          {label}
        </h3>
        <span class="spacer" />
        <span class="kbd-hint">{t.common.words(wordCount(value))}</span>
      </div>
      <div class="fmt-bar" role="toolbar" aria-label={t.editor.format} aria-controls={id}>
        <button
          type="button"
          class="btn btn-ghost btn-icon"
          aria-label={t.editor.bold}
          title={t.editor.bold}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => fmt('bold')}
          disabled={preview}
        >
          <Icon name="bold" size={20} />
        </button>
        <button
          type="button"
          class="btn btn-ghost btn-icon"
          aria-label={t.editor.list}
          title={t.editor.list}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => fmt('ul')}
          disabled={preview}
        >
          <Icon name="list" size={20} />
        </button>
        <button
          type="button"
          class="btn btn-ghost btn-icon"
          aria-label={t.editor.numbered}
          title={t.editor.numbered}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => fmt('ol')}
          disabled={preview}
        >
          <Icon name="listOrdered" size={20} />
        </button>
        <button
          type="button"
          class="btn btn-ghost btn-icon"
          aria-label={t.editor.quote}
          title={t.editor.quote}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => fmt('quote')}
          disabled={preview}
        >
          <Icon name="quote" size={20} />
        </button>
        {canDictate && (
          <button
            type="button"
            class={'btn btn-ghost btn-icon' + (listening ? ' listening' : '')}
            aria-pressed={listening}
            aria-label={listening ? t.editor.dictateStop : t.editor.dictate}
            onClick={() => void dictate()}
            disabled={preview}
          >
            <Icon name={listening ? 'micOff' : 'mic'} size={20} />
          </button>
        )}
        <span class="spacer" />
        <button
          type="button"
          class="btn btn-ghost"
          aria-pressed={preview}
          onClick={() => setPreview(!preview)}
        >
          <Icon name={preview ? 'pen' : 'eye'} size={18} />
          {preview ? t.editor.write : t.editor.preview}
        </button>
      </div>
      {listening && (
        <p class="hint" role="status">
          {t.editor.dictating}
        </p>
      )}
      {preview ? (
        <div class={'note-preview paper' + (ruled ? ' ruled' : '')}>
          <Rich text={value} />
        </div>
      ) : (
        <div class="ta-wrap">
          <textarea
            {...PROSE}
            ref={ref}
            id={id}
            class={'note-input paper' + (ruled ? ' ruled' : '') + (big ? ' big' : '')}
            placeholder={placeholder}
            value={imeSafeValue(ref.current, value)}
            aria-labelledby={id + '-l'}
            aria-autocomplete="list"
            aria-expanded={!!suggest}
            aria-controls={suggest ? id + '-sug' : undefined}
            aria-activedescendant={suggest ? `${id}-sug-${suggest.active}` : undefined}
            onInput={(e) => {
              write((e.target as HTMLTextAreaElement).value);
              if (!(e as InputEvent).isComposing) updateSuggest();
            }}
            onCompositionEnd={() => updateSuggest()}
            onKeyDown={onKeyDown}
            onBlur={() => setTimeout(() => setSuggest(null), 150)}
            data-testid={`note-${kind}${promptId ? '-' + promptId : ''}`}
          />
          {suggest && (
            <ul id={id + '-sug'} class="tag-suggest" role="listbox" aria-label={t.editor.tagSuggestions}>
              {suggest.items.map((g, i) => (
                <li
                  key={g}
                  id={`${id}-sug-${i}`}
                  role="option"
                  aria-selected={i === suggest.active}
                  onMouseDown={(e) => (e.preventDefault(), pick(g))}
                >
                  {g}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

interface SpeechRec {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start(): void;
  stop(): void;
  onresult:
    | ((e: {
        resultIndex: number;
        results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>;
      }) => void)
    | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
}

/** Disegna la formattazione leggera senza HTML (solo nodi e textContent). */
export function Rich({ text }: { text: string }) {
  const blocks = parseBlocks(text);
  const inl = (xs: Inline[]) =>
    xs.map((x, i) => (x.bold ? <strong key={i}>{x.text}</strong> : <span key={i}>{x.text}</span>));
  return (
    <>
      {blocks.map((b: Block, i) => {
        if (b.type === 'p') return <p key={i}>{inl(b.inline)}</p>;
        if (b.type === 'quote') return <blockquote key={i}>{inl(b.inline)}</blockquote>;
        const L = b.type === 'ul' ? 'ul' : 'ol';
        return (
          <L key={i}>
            {b.items.map((it, j) => (
              <li key={j}>{inl(it)}</li>
            ))}
          </L>
        );
      })}
    </>
  );
}

/* ---------------- Galleria del giorno con didascalie (F1) ---------------- */

function Gallery({ date }: { date: string }) {
  const t = useT();
  const photos = photosSignal(date).value;
  const add = async (capture?: boolean) => {
    const files = await pickFiles('image/*', !capture, capture ? 'environment' : undefined);
    if (files.length) await addPhotoFiles(date, files);
  };
  return (
    <section class="ed-block" aria-labelledby="ed-gallery">
      <h3 id="ed-gallery" class="section-title">
        {t.photos.gallery}
      </h3>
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
        <button type="button" class="add-tile" onClick={() => void add()}>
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

/* ---------------- Luoghi del giorno (G7) ---------------- */

function DayPlaces({ date }: { date: string }) {
  const t = useT();
  const day = daySignal(date).value?.day;
  const ids = day?.placeIds ?? [];
  const all = places.value;
  const [picking, setPicking] = useState(false);
  const linked = all.filter((p) => ids.includes(p.id));
  const rest = all.filter((p) => !ids.includes(p.id));
  return (
    <section class="ed-block" aria-labelledby="ed-places">
      <h3 id="ed-places" class="section-title">
        {t.editor.places}
      </h3>
      <div class="row wrap">
        {linked.map((p) => (
          <button
            key={p.id}
            type="button"
            class="chip on"
            aria-pressed="true"
            onClick={() => patchDayMeta(date, { placeIds: ids.filter((x) => x !== p.id) })}
          >
            <Icon name="pin" size={16} />
            {p.name}
            <Icon name="x" size={14} />
          </button>
        ))}
        <button
          type="button"
          class="chip"
          onClick={() =>
            rest.length ? setPicking(!picking) : openLayer({ type: 'tool', name: 'places', arg: 'new' })
          }
          aria-expanded={picking}
        >
          <Icon name="plus" size={16} />
          {t.editor.addPlace}
        </button>
      </div>
      {picking && (
        <div class="row wrap" style={{ marginTop: '8px' }} role="group" aria-label={t.places.pick}>
          {rest.map((p) => (
            <button
              key={p.id}
              type="button"
              class="chip"
              onClick={() => {
                patchDayMeta(date, { placeIds: [...ids, p.id] });
                setPicking(false);
              }}
            >
              {p.name}
            </button>
          ))}
          <button
            type="button"
            class="chip"
            onClick={() => openLayer({ type: 'tool', name: 'places', arg: 'new' })}
          >
            {t.places.add}
          </button>
        </div>
      )}
    </section>
  );
}

/** Sezione «Diario counter» dell'editor: compare solo se c'è almeno un contatore attivo. */
function EditorCounters({ date }: { date: string }) {
  const t = useT();
  if (!counters.value.some((c) => c.active)) return null;
  return (
    <section class="ed-block" aria-labelledby="ed-counters">
      <h3 id="ed-counters" class="section-title">
        {t.counters.section}
      </h3>
      <CounterRow date={date} />
    </section>
  );
}
