import type { Http } from '../sync/engine';
import { b64 } from '../storage/crypto';
import { CapacitorHttp } from '@capacitor/core';
import { DiarioNative, isNative, type NodarioNote } from './native';

/**
 * Le due app sullo stesso telefono. Il Diario legge le note di Nodario e non le cambia mai: per
 * crearne una la consegna a Nodario, che la salva da sé. Nel browser di prova lo scambio passa dalla
 * memoria della pagina.
 */
const NOTES = 'ponte.note';
const web = <T>(k: string, or: T): T => {
  try {
    return (JSON.parse(localStorage.getItem(k) ?? 'null') as T) ?? or;
  } catch {
    return or;
  }
};
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export async function findNotes(query: string, limit = 20): Promise<NodarioNote[]> {
  const words = fold(query).split(/[^\p{L}\p{N}]+/u).filter(Boolean).slice(0, 8);
  if (isNative()) return (await DiarioNative.notesFind({ words, limit })).notes;
  return web<NodarioNote[]>(NOTES, [])
    .filter((n) => words.every((w) => fold(n.title + ' ' + n.excerpt).includes(w)))
    .slice(0, limit);
}
export async function getNotes(ids: string[]): Promise<NodarioNote[]> {
  if (!ids.length) return [];
  if (isNative()) return (await DiarioNative.notesGet({ ids })).notes;
  return web<NodarioNote[]>(NOTES, []).filter((n) => ids.includes(n.id));
}
export async function createNote(n: { id: string; title: string; text: string }): Promise<void> {
  if (isNative()) return DiarioNative.noteCreate(n);
  localStorage.setItem('ponte.nuove', JSON.stringify([...web<unknown[]>('ponte.nuove', []), n]));
}
export async function openNodario(to: string): Promise<void> {
  if (isNative()) return DiarioNative.openNodario({ to });
  location.href = new URL('../#' + to, location.href).href;
}
export async function publishLinks(links: { note: string; label: string; to: string }[]): Promise<void> {
  if (isNative()) return DiarioNative.publishLinks({ links });
  localStorage.setItem('ponte.collegamenti', JSON.stringify(links));
}
export async function nodarioServer(): Promise<{ url: string; key: string } | null> {
  const r = isNative() ? await DiarioNative.nodarioServer() : web<{ url?: string; key?: string }>('ponte.server', {});
  return r.url && r.key ? { url: r.url, key: r.key } : null;
}

export const http: Http = async (url, o) => {
  if (!isNative()) {
    const r = await fetch(url, { method: o.method, headers: o.headers, body: o.body as BodyInit, credentials: 'omit', referrerPolicy: 'no-referrer' });
    return { status: r.status, bytes: new Uint8Array(await r.arrayBuffer()) };
  }
  const r = await CapacitorHttp.request({
    url,
    method: o.method ?? 'GET',
    headers: { ...(typeof o.body === 'string' ? { 'content-type': 'application/json' } : {}), ...o.headers },
    ...(o.body instanceof Uint8Array ? { data: b64.enc(o.body), dataType: 'file' as const } : { data: o.body }),
    responseType: 'arraybuffer',
    connectTimeout: 15_000,
    readTimeout: 40_000,
  });
  // Solo le risposte riuscite arrivano codificate; quelle di errore sono testo semplice.
  const bytes =
    typeof r.data === 'string' && r.status < 400 ? b64.dec(r.data) : new TextEncoder().encode(typeof r.data === 'string' ? r.data : JSON.stringify(r.data));
  return { status: r.status, bytes };
};
