import { App } from '@capacitor/app';
import { Capacitor, CapacitorHttp, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { Share } from '@capacitor/share';
import type { NewAttachment, SqlDriver, SqlValue, Stmt } from '@nodario/core';
import { fromBase64, toBase64 } from './base64';
import type { InboxItem, Platform } from './types';

interface Files { files: NewAttachment[] }
interface NodarioPlugin {
  query(o: { sql: string; params: SqlValue[] }): Promise<{ cols: string[]; rows: SqlValue[][] }>;
  batch(o: { stmts: Stmt[] }): Promise<void>;
  dirs(): Promise<{ files: string }>;
  pasted(): Promise<{ text?: string }>;
  inbox(): Promise<{ items: InboxItem[] }>;
  inboxDone(o: { box: string }): Promise<void>;
  pick(o: { types: string[]; multiple: boolean }): Promise<Files>;
  camera(o: { video: boolean }): Promise<Files>;
  append(o: { name: string; data: string; reset: boolean }): Promise<void>;
  commit(o: { work: string; name: string; mime: string }): Promise<NewAttachment>;
  sweep(o: { keep: string[] }): Promise<{ removed: number }>;
  has(o: { sha256: string }): Promise<{ has: boolean; size: number }>;
  readAt(o: { sha256: string; offset: number; length: number }): Promise<{ data: string }>;
  open(o: { sha256: string; name: string; mime: string; share: boolean }): Promise<void>;
  saveAs(o: { work: string; title: string; mime: string }): Promise<{ saved: boolean }>;
  pickFolder(): Promise<{ uri?: string; name?: string }>;
  saveInFolder(o: { uri: string; work: string; title: string; mime: string; prefix: string; keep: number }): Promise<void>;
  ocr(o: { sha256: string; mime: string }): Promise<{ text: string }>;
  dictate(o: { lang: string }): Promise<{ text: string }>;
  secretSet(o: { name: string; value: string }): Promise<void>;
  secretGet(o: { name: string }): Promise<{ value?: string | null }>;
  widget(o: { last: string }): Promise<void>;
  appSettings(): Promise<void>;
  remind(o: { list: { at: number; title: string; text: string }[]; channel: string }): Promise<void>;
  canNotify(o: { ask: boolean }): Promise<{ ok: boolean }>;
  diaryLinks(o: { note: string }): Promise<{ links: { label: string; to: string }[] }>;
  setBackground(o: { color: string }): Promise<void>;
  diaryOpen(o: { to: string; note?: string; title?: string }): Promise<void>;
  addListener(e: 'inbox', fn: () => void): Promise<PluginListenerHandle>;
}
const N = registerPlugin<NodarioPlugin>('Nodario');
const CHUNK = 384 * 1024;

const db: SqlDriver = {
  async query<T>(sql: string, params: SqlValue[] = []) {
    const { cols, rows } = await N.query({ sql, params });
    return rows.map((r) => Object.fromEntries(cols.map((c, i) => [c, r[i]]))) as T[];
  },
  batch: (stmts) => N.batch({ stmts: stmts.map((s) => ({ sql: s.sql, params: s.params ?? [] })) }),
};

export async function nativePlatform(): Promise<Platform> {
  const base = Capacitor.convertFileSrc((await N.dirs()).files);
  const fileUrl = (sha: string) => `${base}/${sha}`;
  const write = async (name: string, bytes: Uint8Array, reset: boolean) => {
    if (reset && !bytes.length) await N.append({ name, data: '', reset });
    for (let i = 0; i < bytes.length; i += CHUNK) await N.append({ name, data: toBase64(bytes.subarray(i, i + CHUNK)), reset: reset && i === 0 });
  };
  let n = 0;
  return {
    native: true, db, fileUrl,
    readFile: async (sha) => {
      const r = await fetch(fileUrl(sha));
      if (!r.ok) throw new Error('FILE_MISSING');
      return new Uint8Array(await r.arrayBuffer());
    },
    hasFile: async (sha256) => (await N.has({ sha256 })).has,
    storeFile: async (bytes, name, mime) => { const work = `mem-${Date.now()}-${n++}`; await write(work, bytes, true); return N.commit({ work, name, mime }); },
    files: {
      has: async (sha256) => (await N.has({ sha256 })).has,
      size: async (sha256) => (await N.has({ sha256 })).size,
      read: async (sha256, offset, length) => {
        const out = new Uint8Array(length);
        for (let o = 0; o < length; o += CHUNK) out.set(fromBase64((await N.readAt({ sha256, offset: offset + o, length: Math.min(CHUNK, length - o) })).data), o);
        return out;
      },
      write: async (chunks, name, mime) => { const work = `mem-${Date.now()}-${n++}`; await write(work, new Uint8Array(0), true); for await (const c of chunks) await write(work, c, false); return (await N.commit({ work, name, mime })).sha256; },
    },
    sweep: async (keep) => { await N.sweep({ keep }); },
    pick: async (types, multiple = true) => (await N.pick({ types, multiple })).files,
    camera: async (video) => (await N.camera({ video })).files,
    open: (a, share = false) => N.open({ sha256: a.sha256, name: a.name, mime: a.mime, share }),
    dictate: async (lang) => (await N.dictate({ lang })).text,
    ocr: async (sha256, mime) => (await N.ocr({ sha256, mime })).text,
    fetch: async (url, o = {}) => {
      const r = await CapacitorHttp.request({ url, method: o.method ?? 'GET', headers: o.headers, ...(o.body instanceof Uint8Array ? { data: toBase64(o.body), dataType: 'file' as const } : { data: o.body }), responseType: 'arraybuffer', connectTimeout: 15_000, readTimeout: o.timeout ?? 25_000 });
      const h = Object.fromEntries(Object.entries(r.headers).map(([k, v]) => [k.toLowerCase(), v]));
      return { status: r.status, url: r.url, type: h['content-type'] ?? '', // Solo le risposte riuscite arrivano codificate; quelle di errore sono testo semplice.
        bytes: typeof r.data === 'string' ? (r.status < 400 ? fromBase64(r.data) : new TextEncoder().encode(r.data)) : new TextEncoder().encode(JSON.stringify(r.data)) };
    },
    inbox: async () => (await N.inbox()).items,
    inboxDone: (box) => N.inboxDone({ box }),
    onInbox: (fn) => { void N.addListener('inbox', fn); },
    secretGet: async (name) => (await N.secretGet({ name })).value ?? null,
    secretSet: (name, value) => N.secretSet({ name, value: value ?? '' }),
    workWrite: write,
    saveAs: async (t) => (await N.saveAs(t)).saved,
    pickFolder: async () => { const r = await N.pickFolder(); return r.uri ? { uri: r.uri, name: r.name ?? '' } : null; },
    saveInFolder: (uri, t, prefix, keep) => N.saveInFolder({ uri, ...t, prefix, keep }),
    shareText: async (title, text) => { try { await Share.share({ title, text }); } catch { /* annullato dall'utente */ } },
    pasted: async () => { try { return (await N.pasted()).text ?? null; } catch { return null; } },
    haptic: (k) => { void (k === 'success' ? Haptics.notification({ type: NotificationType.Success }) : Haptics.impact({ style: k === 'medium' ? ImpactStyle.Medium : ImpactStyle.Light })).catch(() => undefined); },
    widget: (last) => { void N.widget({ last }); },
    onBack: (fn) => { void App.addListener('backButton', () => { if (!fn()) void App.minimizeApp(); }); },
    onLaunch: (fn) => {
      const go = (u?: string) => { const m = u && /^nodario:\/\/([\w/-]+)(\?da=diario)?/.exec(u); if (m) fn(m[1]!, !!m[2]); };
      void App.getLaunchUrl().then((r) => go(r?.url));
      void App.addListener('appUrlOpen', (e) => go(e.url));
    },
    bars: (color) => { void N.setBackground({ color }).catch(() => undefined); },
    diary: {
      links: async (note) => (await N.diaryLinks({ note })).links,
      open: (to, note) => { void N.diaryOpen({ to, note: note?.id, title: note?.title }); },
      back: () => { void App.minimizeApp(); },
    },
    remind: (list, channel) => N.remind({ list, channel }), canNotify: async (ask) => (await N.canNotify({ ask })).ok,
    onResume: (fn) => { void App.addListener('resume', fn); },
    appSettings: () => { void N.appSettings(); },
  };
}
