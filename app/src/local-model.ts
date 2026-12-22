import type { Embedder } from '@nodario/core';
import { app, Observable } from './app';

/** Modello multilingue che gira sul telefono. Si scarica una volta, su richiesta. */
export const LOCAL = 'e5-small-multi';
export const LOCAL_MB = 135;
export const download = new Observable<number | null>(null);
let worker: Worker | null = null, n = 0, idle: ReturnType<typeof setTimeout> | undefined;
const wait = new Map<number, { ok: (v: number[][]) => void; no: (e: Error) => void }>();

function call(m: object): Promise<number[][]> {
  worker ??= (() => {
    const w = new Worker(new URL('./embed.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = ({ data }: MessageEvent<{ id?: number; r?: number[][]; e?: string; p?: number }>) => {
      if (data.p !== undefined) { download.set(data.p); return; }
      const x = wait.get(data.id!)!;
      wait.delete(data.id!);
      if (data.e) x.no(new Error(data.e)); else x.ok(data.r!);
    };
    w.onerror = () => { for (const x of wait.values()) x.no(new Error('MODEL_FAILED')); wait.clear(); worker = null; };
    return w;
  })();
  clearTimeout(idle);
  // Dopo due minuti di inattività si libera la memoria.
  idle = setTimeout(() => { if (!wait.size) { worker?.terminate(); worker = null; } }, 120_000);
  return new Promise((ok, no) => { const id = n++; wait.set(id, { ok, no }); worker!.postMessage({ id, ...m }); });
}
export async function localEmbedder(): Promise<Embedder | null> {
  if (!(await app.a.setting('ai_local_model', false))) return null;
  return { model: LOCAL, local: true, embed: async (texts, kind) => {
    try { return await call({ texts, kind }); } catch (e) {
      // Android può svuotare lo spazio del modello: si torna allo stato "da scaricare", senza scaricare di nascosto.
      if ((e as Error).message === 'MODEL_MISSING') { await app.a.setSetting('ai_local_model', false); app.a.store.notify(); }
      throw e;
    }
  } };
}
export async function getLocal(): Promise<void> {
  download.set(0);
  try { await call({ load: true }); await app.a.setSetting('ai_local_model', true); await app.mean.enqueueMissing(LOCAL); void app.q.run(); } finally { download.set(null); }
}
export async function dropLocal(): Promise<void> {
  worker?.terminate(); worker = null;
  await app.a.setSetting('ai_local_model', false);
  await caches.delete('transformers-cache');
  await app.mean.forget(LOCAL);
  app.a.store.notify();
}
