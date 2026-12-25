import { useEffect, useState } from 'preact/hooks';
import { useT } from '../../i18n';
import { oembedUrl, parseSongLink, songFromInput, songInputValue, type Song } from '../../model/song';
import { daySignal, patchDayMeta, flushSaves } from '../../app/store';
import { fetchJson } from '../../platform/http';
import { openExternal } from '../../platform/native';
import { Icon } from '../../ui/icons';
import { toast } from '../../ui/feedback';
import { PROSE } from '../../ui/textinput';
import type { ISODate } from '../../model/types';
import './song.css';

/**
 * Canzone del giorno (punto 7). Niente parte verso Spotify o YouTube finché l'utente non tocca
 * «Ascolta qui» (che carica il lettore e, se manca, legge titolo e autore con oEmbed) o «Apri nel browser».
 */

function useOnline(): boolean {
  const [on, setOn] = useState(typeof navigator === 'undefined' ? true : navigator.onLine !== false);
  useEffect(() => {
    const up = () => setOn(true);
    const down = () => setOn(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);
  return on;
}

async function loadTitle(date: ISODate, song: Song) {
  const p = song.url ? parseSongLink(song.url) : null;
  if (!p || song.title) return;
  const j = await fetchJson(oembedUrl(p));
  const title = typeof j?.title === 'string' ? j.title.slice(0, 300) : '';
  const author = typeof j?.author_name === 'string' ? j.author_name.slice(0, 200) : '';
  if (!title) return;
  const cur = daySignal(date).peek()?.day?.song;
  if (!cur || cur.url !== song.url) return; // cambiata nel frattempo
  patchDayMeta(date, { song: { ...cur, title, ...(author ? { author } : {}) } });
  await flushSaves();
}

/** Scheda della canzone: titolo o link, «Ascolta qui» (lettore solo al tocco), «Apri nel browser». */
export function SongCard({ date, song }: { date: ISODate; song: Song }) {
  const t = useT();
  const online = useOnline();
  const [playing, setPlaying] = useState(false);
  const p = song.url ? parseSongLink(song.url) : null;
  useEffect(() => setPlaying(false), [song.url]);

  if (!p)
    return (
      <div class="song-card" data-testid="song-card" data-kind="text">
        <div class="song-head">
          <Icon name="music" size={20} />
          <span class="song-text">{song.text}</span>
        </div>
      </div>
    );
  const name = song.title ? (song.author ? `${song.title} · ${song.author}` : song.title) : null;
  const service = t.song.providers[p.provider];
  return (
    <div class="song-card" data-testid="song-card" data-kind={p.provider}>
      <div class="song-head">
        <Icon name="music" size={20} />
        <span class="song-title">
          {name ?? <span class="song-link">{song.url}</span>}
          <span class="song-service">{service}</span>
        </span>
      </div>
      {playing && (
        <iframe
          class={'song-frame ' + p.provider}
          src={p.embed}
          title={t.song.player(name ?? service)}
          allow="autoplay; encrypted-media; picture-in-picture"
          referrerpolicy="no-referrer"
          data-testid="song-frame"
        />
      )}
      <div class="song-actions">
        {!playing && (
          <button
            type="button"
            class="btn"
            disabled={!online}
            data-testid="song-play"
            onClick={() => {
              setPlaying(true);
              void loadTitle(date, song);
            }}
          >
            <Icon name="play" size={18} />
            {t.song.play}
          </button>
        )}
        <button
          type="button"
          class="btn btn-ghost"
          data-testid="song-open"
          onClick={() => void openExternal(p.url).catch(() => toast(t.song.openFailed, 'error'))}
        >
          <Icon name="external" size={18} />
          {t.song.openBrowser}
        </button>
      </div>
      {!playing && <p class="hint">{online ? t.song.privacy(service) : t.song.offline}</p>}
    </div>
  );
}

/** Sezione dell'editor: un campo per il link (o il testo) e l'anteprima. */
export function EditorSong({ date }: { date: ISODate }) {
  const t = useT();
  const song = daySignal(date).value?.day?.song;
  const [value, setValue] = useState(songInputValue(song));
  useEffect(() => setValue(songInputValue(song)), [date, song?.url, song?.text]);
  const commit = (v: string) => {
    const next = songFromInput(v, song);
    if (JSON.stringify(next ?? null) === JSON.stringify(song ?? null)) return;
    patchDayMeta(date, { song: next ?? undefined });
    void flushSaves();
  };
  return (
    <section class="ed-block" aria-labelledby="ed-song" data-testid="editor-song">
      <h3 id="ed-song" class="section-title">
        {t.song.title}
      </h3>
      <div class="row song-input">
        <label class="field grow">
          <span class="visually-hidden">{t.song.label}</span>
          <input
            {...PROSE}
            class="input"
            type="text"
            inputMode="url"
            data-testid="song-input"
            placeholder={t.song.placeholder}
            value={value}
            onInput={(e) => setValue((e.target as HTMLInputElement).value)}
            onBlur={(e) => commit((e.target as HTMLInputElement).value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.isComposing) {
                e.preventDefault();
                commit((e.target as HTMLInputElement).value);
              }
            }}
          />
        </label>
        {song && (
          <button
            type="button"
            class="btn btn-ghost btn-icon"
            aria-label={t.song.remove}
            title={t.song.remove}
            data-testid="song-remove"
            onClick={() => {
              setValue('');
              patchDayMeta(date, { song: undefined });
              void flushSaves();
            }}
          >
            <Icon name="x" size={18} />
          </button>
        )}
      </div>
      {song?.text && <p class="hint">{t.song.asText}</p>}
      {song && <SongCard date={date} song={song} />}
    </section>
  );
}

/** Blocco in Oggi: la canzone del giorno, se c'è. */
export function DaySong({ date }: { date: ISODate }) {
  const t = useT();
  const song = daySignal(date).value?.day?.song;
  if (!song) return null;
  return (
    <section class="today-section" aria-labelledby="today-song">
      <h2 id="today-song" class="section-title">
        {t.song.title}
      </h2>
      <SongCard date={date} song={song} />
    </section>
  );
}
