import { sha256, type NewAttachment, type SqlDriver } from '@nodario/core';
import type { Platform } from './types';

const FILES = 'nodario-files';

export async function webPlatform(): Promise<Platform> {
  const worker = new Worker(new URL('./dbworker.ts', import.meta.url), { type: 'module' });
  const wait = new Map<number, { ok: (v: never) => void; no: (e: Error) => void }>();
  let n = 0;
  worker.onmessage = ({ data }: MessageEvent<{ id: number; r?: never; e?: string }>) => {
    const w = wait.get(data.id)!;
    wait.delete(data.id);
    if (data.e) w.no(new Error(data.e)); else w.ok(data.r as never);
  };
  const call = <T>(m: object) => new Promise<T>((ok, no) => { const id = n++; wait.set(id, { ok: ok as never, no }); worker.postMessage({ id, ...m }); });
  const db: SqlDriver = { query: (sql, params) => call({ q: { sql, params } }), batch: (b) => call({ b }) };

  const cache = await caches.open(FILES);
  const urls = new Map<string, string>();
  for (const k of await cache.keys()) { const sha = new URL(k.url).pathname.slice(1); urls.set(sha, URL.createObjectURL(await (await cache.match(k))!.blob())); }
  const storeFile = async (bytes: Uint8Array, name: string, mime: string): Promise<NewAttachment> => {
    const sha = await sha256(bytes);
    if (!urls.has(sha)) {
      const blob = new Blob([bytes as BlobPart], { type: mime });
      await cache.put('/' + sha, new Response(blob));
      urls.set(sha, URL.createObjectURL(blob));
    }
    return { name, mime, size: bytes.length, sha256: sha };
  };
  const work = new Map<string, Uint8Array[]>();
  const download = (blob: Blob, name: string) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); };
  const choose = (accept: string, multiple: boolean, capture = false) => new Promise<NewAttachment[]>((ok) => {
    const i = document.createElement('input');
    i.type = 'file'; i.accept = accept; i.multiple = multiple;
    if (capture) i.capture = 'environment';
    i.oncancel = () => ok([]);
    i.onchange = async () => ok(await Promise.all([...i.files!].map(async (f) => storeFile(new Uint8Array(await f.arrayBuffer()), f.name, f.type || 'application/octet-stream'))));
    i.click();
  });
  return {
    native: false, db, storeFile,
    fileUrl: (sha) => urls.get(sha) ?? '',
    readFile: async (sha) => { const r = await cache.match('/' + sha); if (!r) throw new Error('FILE_MISSING'); return new Uint8Array(await r.arrayBuffer()); },
    hasFile: async (sha) => urls.has(sha),
    files: {
      has: async (sha) => urls.has(sha),
      size: async (sha) => (await (await cache.match('/' + sha))!.blob()).size,
      read: async (sha, o, len) => new Uint8Array(await (await (await cache.match('/' + sha))!.blob()).slice(o, o + len).arrayBuffer()),
      write: async (chunks, name, mime) => { const p: BlobPart[] = []; for await (const c of chunks) p.push(c.slice() as BlobPart); return (await storeFile(new Uint8Array(await new Blob(p).arrayBuffer()), name, mime)).sha256; },
    },
    sweep: async (keep) => { for (const s of [...urls.keys()]) if (!keep.includes(s)) { urls.delete(s); await cache.delete('/' + s); } },
    pick: (types, multiple = true) => choose(types.join(','), multiple),
    camera: (video) => choose(video ? 'video/*' : 'image/*', false, true),
    open: async (a) => { window.open(urls.get(a.sha256)); },
    dictate: null, ocr: null,
    fetch: async (url, o = {}) => {
      const r = await fetch(url, { method: o.method, headers: o.headers, body: o.body as BodyInit | undefined, signal: AbortSignal.timeout(o.timeout ?? 25_000) });
      return { status: r.status, url: r.url || url, type: r.headers.get('content-type') ?? '', bytes: new Uint8Array(await r.arrayBuffer()) };
    },
    inbox: async () => [...JSON.parse(localStorage.getItem('inbox') ?? '[]'), ...(JSON.parse(localStorage.getItem('ponte.nuove') ?? '[]') as { id: string; title: string; text: string }[]).map((x) => ({ id: x.id, box: 'diario-' + x.id, text: x.text, subject: x.title, note: '', app: null, at: Date.now(), failed: 0, files: [] }))],
    inboxDone: async (box) => { localStorage.setItem('ponte.nuove', JSON.stringify((JSON.parse(localStorage.getItem('ponte.nuove') ?? '[]') as { id: string }[]).filter((x) => 'diario-' + x.id !== box))); localStorage.setItem('inbox', JSON.stringify((JSON.parse(localStorage.getItem('inbox') ?? '[]') as { box: string }[]).filter((x) => x.box !== box))); },
    // Nel browser di prova lo scambio con il Diario passa dalla memoria della pagina.
    diary: {
      links: async (note) => (JSON.parse(localStorage.getItem('ponte.collegamenti') ?? '[]') as { note: string; label: string; to: string }[]).filter((x) => x.note === note),
      open: (to, note) => { location.href = `diario/index.html?${new URLSearchParams({ action: to, ...(note ? { note: note.id, title: note.title } : {}) })}`; },
      back: () => { history.back(); },
    },
    onInbox: (fn) => window.addEventListener('focus', fn),
    secretGet: async (k) => sessionStorage.getItem('secret:' + k),
    secretSet: async (k, v) => { if (v) sessionStorage.setItem('secret:' + k, v); else sessionStorage.removeItem('secret:' + k); },
    workWrite: async (name, chunk, reset) => { if (reset) work.set(name, []); work.get(name)!.push(chunk.slice()); },
    saveAs: async (t) => { download(new Blob(work.get(t.work) as BlobPart[], { type: t.mime }), t.title); work.delete(t.work); return true; },
    pickFolder: null, saveInFolder: async () => undefined,
    shareText: async (_t, text) => { await navigator.clipboard.writeText(text); },
    pasted: async () => { try { return await navigator.clipboard.readText(); } catch { return null; } },
    haptic: () => undefined, widget: () => undefined,
    onBack: () => undefined,
    onLaunch: (fn) => { if (location.hash.length > 1) fn(location.hash.slice(1), location.hash.includes('/')); },
    remind: async (list) => { localStorage.setItem('promemoria', JSON.stringify(list)); }, canNotify: async () => localStorage.getItem('avvisi') !== 'no',
    onResume: (fn) => document.addEventListener('visibilitychange', () => { if (!document.hidden) fn(); }),
    appSettings: () => undefined,
  };
}
