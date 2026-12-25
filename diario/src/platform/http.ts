import { CapacitorHttp } from '@capacitor/core';
import { isNative } from './native';

/**
 * Lettura di un calendario sottoscritto (seconda mandata, punto 3). È l'unica chiamata di rete
 * dei calendari e parte solo per una sottoscrizione creata dall'utente (DECISIONS D36).
 * Sull'APK usa il client HTTP nativo (nessun limite CORS); sul web usa fetch, e molti server
 * di calendario lo rifiutano: l'errore lo spiega e suggerisce di importare il file.
 */

export interface FeedResult {
  status: 'ok' | 'unchanged';
  text?: string;
  etag?: string;
  lastModified?: string;
}

export class FeedError extends Error {
  constructor(
    public kind: 'network' | 'http' | 'cors' | 'tooBig' | 'notIcs',
    public detail = '',
  ) {
    super(kind + (detail ? ': ' + detail : ''));
  }
}

const MAX_BYTES = 10 * 1024 * 1024;
const TIMEOUT_MS = 20_000;

export async function fetchFeed(
  url: string,
  cache: { etag?: string; lastModified?: string } = {},
): Promise<FeedResult> {
  // Intestazioni condizionali solo sull'APK: sul web farebbero partire una richiesta preliminare CORS
  // che molti server rifiutano; lì ci pensa la cache del browser (cache: 'no-cache' rivalida con l'ETag).
  const headers: Record<string, string> = {};
  if (cache.etag) headers['If-None-Match'] = cache.etag;
  if (cache.lastModified) headers['If-Modified-Since'] = cache.lastModified;

  let status: number;
  let text = '';
  let h: (name: string) => string | undefined;
  if (isNative()) {
    try {
      const r = await CapacitorHttp.get({
        url,
        headers,
        responseType: 'text',
        connectTimeout: TIMEOUT_MS,
        readTimeout: TIMEOUT_MS,
      });
      status = r.status;
      text = typeof r.data === 'string' ? r.data : '';
      const lower = Object.fromEntries(
        Object.entries(r.headers ?? {}).map(([k, v]) => [k.toLowerCase(), String(v)]),
      );
      h = (n) => lower[n];
    } catch (e) {
      throw new FeedError('network', String((e as Error)?.message ?? e));
    }
  } else {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
    try {
      const r = await fetch(url, {
        signal: ctl.signal,
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        cache: 'no-cache',
      });
      status = r.status;
      if (status === 200) text = await r.text();
      h = (n) => r.headers.get(n) ?? undefined;
    } catch (e) {
      // sul web un TypeError senza risposta è quasi sempre il blocco CORS del server
      throw new FeedError(e instanceof TypeError ? 'cors' : 'network', String((e as Error)?.message ?? e));
    } finally {
      clearTimeout(timer);
    }
  }
  if (status === 304) return { status: 'unchanged' };
  if (status < 200 || status >= 300) throw new FeedError('http', String(status));
  if (text.length > MAX_BYTES) throw new FeedError('tooBig');
  if (!/BEGIN:VCALENDAR/i.test(text.slice(0, 4096))) throw new FeedError('notIcs');
  return { status: 'ok', text, etag: h('etag'), lastModified: h('last-modified') };
}

/**
 * Lettura di un piccolo JSON (oEmbed della canzone del giorno, punto 7). Parte solo dopo un tocco
 * dell'utente; senza cookie né referrer. Restituisce null se non si può leggere: chi chiama ripiega
 * su «apri nel browser».
 */
export async function fetchJson(url: string, timeoutMs = 8000): Promise<Record<string, unknown> | null> {
  try {
    let text: string;
    if (isNative()) {
      const r = await CapacitorHttp.get({
        url,
        responseType: 'text',
        connectTimeout: timeoutMs,
        readTimeout: timeoutMs,
      });
      if (r.status !== 200) return null;
      text = typeof r.data === 'string' ? r.data : JSON.stringify(r.data);
    } else {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), timeoutMs);
      try {
        const r = await fetch(url, {
          signal: ctl.signal,
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
        });
        if (r.status !== 200) return null;
        text = await r.text();
      } finally {
        clearTimeout(timer);
      }
    }
    if (text.length > 256 * 1024) return null;
    const v = JSON.parse(text) as unknown;
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
