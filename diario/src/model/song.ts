/**
 * Canzone del giorno (seconda mandata, punto 7). Riconosce i link di Spotify e YouTube senza
 * chiamate di rete; qualsiasi altro testo resta com'è, come testo semplice (DECISIONS D39).
 */

export type SongProvider = 'spotify' | 'youtube';

export interface Song {
  /** Link riconosciuto, in forma canonica (https). */
  url?: string;
  provider?: SongProvider;
  /** Testo libero o link non riconosciuto, conservato così com'è. */
  text?: string;
  /** Titolo e autore, letti con oEmbed solo dopo un tocco dell'utente. */
  title?: string;
  author?: string;
}

export interface ParsedSong {
  provider: SongProvider;
  /** Tipo di contenuto: track, album, playlist, episode, show, artist; per YouTube «video». */
  type: string;
  id: string;
  url: string;
  embed: string;
}

const SPOTIFY_TYPES = ['track', 'album', 'playlist', 'episode', 'show', 'artist'];

export function parseSongLink(input: string): ParsedSong | null {
  const s = input.trim();
  // spotify:track:ID
  const uri = /^spotify:(track|album|playlist|episode|show|artist):([A-Za-z0-9]{10,40})$/.exec(s);
  if (uri) return spotify(uri[1]!, uri[2]!);
  let u: URL;
  try {
    u = new URL(/^[a-z]+:\/\//i.test(s) ? s : 'https://' + s);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(u.protocol) || /\s/.test(s)) return null;
  const host = u.hostname
    .toLowerCase()
    .replace(/^www\./, '')
    .replace(/^m\./, '');
  if (host === 'open.spotify.com') {
    const parts = u.pathname.split('/').filter(Boolean);
    // /intl-it/track/ID, /embed/track/ID
    const i = parts.findIndex((p) => SPOTIFY_TYPES.includes(p));
    const id = i >= 0 ? parts[i + 1] : undefined;
    if (i >= 0 && id && /^[A-Za-z0-9]{10,40}$/.test(id)) return spotify(parts[i]!, id);
    return null;
  }
  let vid: string | null = null;
  if (host === 'youtu.be') vid = u.pathname.split('/')[1] ?? null;
  else if (host === 'youtube.com' || host === 'music.youtube.com' || host === 'youtube-nocookie.com') {
    if (u.pathname === '/watch') vid = u.searchParams.get('v');
    else {
      const m = /^\/(?:shorts|embed|live|v)\/([^/?#]+)/.exec(u.pathname);
      vid = m ? m[1]! : null;
    }
  }
  if (vid && /^[A-Za-z0-9_-]{11}$/.test(vid))
    return {
      provider: 'youtube',
      type: 'video',
      id: vid,
      url: `https://www.youtube.com/watch?v=${vid}`,
      embed: `https://www.youtube-nocookie.com/embed/${vid}?autoplay=1`,
    };
  return null;
}

function spotify(type: string, id: string): ParsedSong {
  return {
    provider: 'spotify',
    type,
    id,
    url: `https://open.spotify.com/${type}/${id}`,
    embed: `https://open.spotify.com/embed/${type}/${id}`,
  };
}

/** Da quello che l'utente ha scritto alla canzone da salvare; null se il campo è vuoto. */
export function songFromInput(input: string, prev?: Song): Song | null {
  const s = input.trim();
  if (!s) return null;
  const p = parseSongLink(s);
  if (!p) return { text: s.slice(0, 500) };
  // stesso link: si tengono titolo e autore già letti
  if (prev?.url === p.url) return { ...prev };
  return { url: p.url, provider: p.provider };
}

/** Il valore da mostrare nel campo di modifica. */
export function songInputValue(s: Song | undefined): string {
  return s?.url ?? s?.text ?? '';
}

/** Indirizzo oEmbed del servizio, per leggere titolo e autore (solo dopo un tocco). */
export function oembedUrl(p: ParsedSong): string {
  return p.provider === 'spotify'
    ? `https://open.spotify.com/oembed?url=${encodeURIComponent(p.url)}`
    : `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(p.url)}`;
}

export function isValidSong(v: unknown): v is Song {
  if (!v || typeof v !== 'object') return false;
  const s = v as Record<string, unknown>;
  const str = (x: unknown) => x === undefined || (typeof x === 'string' && x.length <= 2000);
  if (!str(s.url) || !str(s.text) || !str(s.title) || !str(s.author)) return false;
  if (s.provider !== undefined && s.provider !== 'spotify' && s.provider !== 'youtube') return false;
  if (s.url !== undefined && !parseSongLink(s.url as string)) return false;
  return !!(s.url || s.text);
}
