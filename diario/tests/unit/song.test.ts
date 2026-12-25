import { describe, expect, it } from 'vitest';
import { isValidSong, oembedUrl, parseSongLink, songFromInput } from '../../src/model/song';
import { validateSnapshot } from '../../src/model/validate';
import { emptySnapshot } from '../../src/model/types';

describe('canzone del giorno (punto 7)', () => {
  it('riconosce i link di Spotify in tutte le forme comuni', () => {
    const id = '4uLU6hMCjMI75M1A2tKUQC';
    for (const s of [
      `https://open.spotify.com/track/${id}`,
      `https://open.spotify.com/intl-it/track/${id}?si=abc123`,
      `open.spotify.com/track/${id}`,
      `spotify:track:${id}`,
      `https://open.spotify.com/embed/track/${id}`,
    ])
      expect(parseSongLink(s), s).toMatchObject({
        provider: 'spotify',
        type: 'track',
        url: `https://open.spotify.com/track/${id}`,
        embed: `https://open.spotify.com/embed/track/${id}`,
      });
    expect(parseSongLink(`https://open.spotify.com/album/${id}`)?.type).toBe('album');
  });
  it('riconosce i link di YouTube e usa il dominio senza cookie per il lettore', () => {
    const v = 'dQw4w9WgXcQ';
    for (const s of [
      `https://www.youtube.com/watch?v=${v}&t=30`,
      `https://youtu.be/${v}?si=x`,
      `https://m.youtube.com/watch?v=${v}`,
      `https://music.youtube.com/watch?v=${v}&list=RD`,
      `https://www.youtube.com/shorts/${v}`,
    ])
      expect(parseSongLink(s), s).toMatchObject({
        provider: 'youtube',
        url: `https://www.youtube.com/watch?v=${v}`,
        embed: `https://www.youtube-nocookie.com/embed/${v}?autoplay=1`,
      });
  });
  it('i link sconosciuti e il testo libero restano testo', () => {
    expect(parseSongLink('https://soundcloud.com/x/y')).toBeNull();
    expect(parseSongLink('Bella ciao')).toBeNull();
    expect(parseSongLink('https://www.youtube.com/watch?v=corto')).toBeNull();
    expect(songFromInput('https://soundcloud.com/x/y')).toEqual({ text: 'https://soundcloud.com/x/y' });
    expect(songFromInput('  Vasco — Albachiara ')).toEqual({ text: 'Vasco — Albachiara' });
    expect(songFromInput('   ')).toBeNull();
  });
  it('lo stesso link tiene titolo e autore già letti', () => {
    const prev = {
      url: 'https://youtu.be/dQw4w9WgXcQ',
      provider: 'youtube' as const,
      title: 'T',
      author: 'A',
    };
    const url = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
    expect(songFromInput(url, { ...prev, url })).toEqual({ ...prev, url });
    expect(songFromInput('https://youtu.be/aaaaaaaaaaa', { ...prev, url })).toEqual({
      url: 'https://www.youtube.com/watch?v=aaaaaaaaaaa',
      provider: 'youtube',
    });
  });
  it('indirizzi oEmbed', () => {
    expect(oembedUrl(parseSongLink('https://youtu.be/dQw4w9WgXcQ')!)).toBe(
      'https://www.youtube.com/oembed?format=json&url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3DdQw4w9WgXcQ',
    );
    expect(oembedUrl(parseSongLink('spotify:track:4uLU6hMCjMI75M1A2tKUQC')!)).toContain(
      'open.spotify.com/oembed?url=',
    );
  });
  it('validazione nei backup', () => {
    expect(isValidSong({ text: 'x' })).toBe(true);
    expect(isValidSong({ url: 'https://youtu.be/dQw4w9WgXcQ', provider: 'youtube' })).toBe(true);
    expect(isValidSong({ url: 'javascript:alert(1)' })).toBe(false);
    expect(isValidSong({})).toBe(false);
    const snap = emptySnapshot(0);
    snap.days.push({ date: '2026-01-01', schema: 5, createdAt: 0, updatedAt: 0, song: { url: 'ftp://x' } });
    const r = validateSnapshot(snap);
    expect(JSON.stringify(r)).toMatch(/canzone non valida/);
  });
});
