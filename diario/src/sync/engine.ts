import type { Proposal } from '../model/proposals';
import type { Photo } from '../model/types';
import { SYNCED, type StoreName } from '../storage/db';
import type { Doc, Repo } from '../storage/repo';
import { newDiaryKey, Sealer, type Server } from './seal';

/**
 * Sincronizzazione del Diario con il server personale. Prima si riceve e si unisce, poi si invia:
 * il server accetta una voce solo se chi la manda ha già visto l'ultima versione, quindi nessuna
 * modifica fatta altrove può essere sovrascritta senza accorgersene.
 */
export type Http = (
  url: string,
  o: { method?: string; headers: Record<string, string>; body?: string | Uint8Array },
) => Promise<{ status: number; bytes: Uint8Array }>;

export type SyncCode = 'OFFLINE' | 'BAD_KEY' | 'NOT_A_SERVER' | 'OLD_SERVER' | 'LIMIT' | 'FULL' | 'SERVER' | 'NEED_CODE' | 'WRONG_CODE' | 'WIPED';
export class SyncError extends Error {
  constructor(readonly code: SyncCode) {
    super(code);
  }
}

export type DiaryPerm = 'diary_read' | 'diary_propose';
export interface DiaryAgent {
  id: string;
  name: string;
  perms: DiaryPerm[];
  /** La stessa chiave serve anche per le note di Nodario. */
  notes: boolean;
  direct: boolean;
  created_at: number;
  last_used: number | null;
}
export interface LogRow {
  at: number;
  agent_id: string;
  agent: string;
  what: 'agenda' | 'propose' | 'direct';
  n: number;
  detail: string | null;
}

const PART = 1 << 20;
const MAX_ITEM = 1_400_000;
const dec = new TextDecoder();

export const cleanUrl = (s: string): string => {
  const t = s.trim().replace(/\/+$/, '');
  try {
    const u = new URL(/^https?:\/\//i.test(t) ? t : 'https://' + t);
    if (u.protocol !== 'https:' && !/^(localhost|127\.0\.0\.1|server)$/.test(u.hostname)) throw new Error();
    return u.origin;
  } catch {
    throw new SyncError('NOT_A_SERVER');
  }
};

export class DiaryRemote {
  constructor(
    private http: Http,
    readonly url: string,
    private key: string,
  ) {}
  async raw(path: string, method = 'GET', body?: string | Uint8Array): Promise<Uint8Array> {
    let r: Awaited<ReturnType<Http>>;
    try {
      r = await this.http(this.url + path, { method, headers: { authorization: `Bearer ${this.key}` }, ...(body !== undefined ? { body } : {}) });
    } catch {
      throw new SyncError('OFFLINE');
    }
    if (r.status >= 200 && r.status < 300) return r.bytes;
    if (r.status === 401) throw new SyncError('BAD_KEY');
    if (r.status === 507) throw new SyncError('FULL');
    if (r.status === 404 && path === '/diary/hello') throw new SyncError('OLD_SERVER');
    throw new SyncError(r.status === 429 || r.status === 503 ? 'LIMIT' : 'SERVER');
  }
  async call<T>(path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST'): Promise<T> {
    const b = await this.raw(path, method, body === undefined ? undefined : JSON.stringify(body));
    try {
      return JSON.parse(dec.decode(b)) as T;
    } catch {
      throw new SyncError('NOT_A_SERVER');
    }
  }
  agents = () => this.call<DiaryAgent[]>('/diary/agents');
  createAgent = (o: { name: string; perms: DiaryPerm[]; direct: boolean }) => this.call<{ id: string; key: string }>('/diary/agents', o);
  updateAgent = (id: string, o: { perms: DiaryPerm[]; direct: boolean }) => this.call('/diary/agents/' + id, o, 'PATCH');
  revokeAgent = (id: string) => this.raw('/diary/agents/' + id, 'DELETE');
  log = () => this.call<LogRow[]>('/diary/log');
  space = () => this.call<{ used: number; limit: number }>('/diary/space');
  wipe = () => this.call('/diary/wipe', {});
}

/**
 * Primo collegamento. Se sul server c'è già un Diario serve la sua chiave (il codice di collegamento):
 * una chiave nuova creerebbe due diari che non si leggono a vicenda.
 */
export async function connect(http: Http, o: { url: string; key: string; diary?: string }): Promise<Server> {
  const s = { url: cleanUrl(o.url), key: o.key.trim() };
  const remote = new DiaryRemote(http, s.url, s.key);
  let { check } = await remote.call<{ check: string | null }>('/diary/hello');
  if (check && !o.diary) throw new SyncError('NEED_CODE');
  const diary = o.diary ?? newDiaryKey();
  const seal = await Sealer.from(diary);
  if (!check) check = (await remote.call<{ check: string }>('/diary/check', await seal.json('check', 1))).check;
  await verify(seal, check);
  return { ...s, diary };
}
async function verify(seal: Sealer, check: string) {
  // Il server conserva il testo così come arriva, virgolette comprese.
  try {
    await seal.openJson('check', check.replace(/^"|"$/g, ''));
  } catch {
    throw new SyncError('WRONG_CODE');
  }
}

export interface Report {
  /** Voci arrivate o cambiate: se più di zero, lo schermo va ricaricato. */
  changed: number;
  waiting: number;
  photosMissing: number;
  /** Voci troppo grandi per il server (calendari esterni enormi): restano solo qui. */
  tooBig: number;
}
interface Pulled {
  items: { id: string; rev: number; kind: string; body: string }[];
  proposals: (Proposal & { rev: number })[];
  next: number;
  more: boolean;
}

const PLAIN: Partial<Record<StoreName, 'event' | 'category'>> = { events: 'event', categories: 'category' };

export async function syncOnce(
  repo: Repo,
  http: Http,
  server: Server,
  o: { photos: boolean; onProgress?: (done: number, total: number) => void },
): Promise<Report> {
  const remote = new DiaryRemote(http, server.url, server.key);
  const seal = await Sealer.from(server.diary);
  const { check } = await remote.call<{ check: string | null }>('/diary/hello');
  if (!check) throw new SyncError('WIPED');
  await verify(seal, check);
  const stores = o.photos ? SYNCED : SYNCED.filter((s) => s !== 'photos');
  const report: Report = { changed: 0, waiting: 0, photosMissing: 0, tooBig: 0 };
  // Elenco dei file preso prima di ricevere: ciò che poi risulta senza foto è stato davvero eliminato.
  const files = o.photos ? await remote.call<{ id: string; parts: number }[]>('/diary/files') : [];

  const pull = async () => {
    for (;;) {
      const after = (await repo.getMeta<number>('sync.cursor')) ?? 0;
      const p = await remote.call<Pulled>(`/diary/pull?after=${after}`);
      if (p.next < after) {
        // Il server è più indietro di noi: è un altro archivio. Si riparte senza perdere nulla di qui.
        await repo.forgetServer();
        await repo.putMeta('sync.cursor', 0);
        continue;
      }
      const items: { store: StoreName; k: string; doc: Doc; rev: number }[] = [];
      for (const r of p.items) {
        if (r.kind === 'x') {
          const x = await seal.openJson<{ s: StoreName; k: string; d: Doc }>(r.id, r.body);
          if (!SYNCED.includes(x.s) || (x.s === 'photos' && !o.photos)) continue;
          items.push({ store: x.s, k: x.k, doc: x.d, rev: r.rev });
        } else {
          const i = r.id.indexOf('/');
          items.push({ store: r.id.slice(0, i) as StoreName, k: r.id.slice(i + 1), doc: JSON.parse(r.body) as Doc, rev: r.rev });
        }
      }
      report.changed += await repo.receive(items);
      for (const { rev: _r, ...q } of p.proposals) {
        const mine = await repo.get('proposals', q.id);
        if (mine?.unsent && q.state !== 'accepted' && q.state !== 'replaced') continue;
        await repo.put('proposals', q);
        report.changed++;
      }
      await repo.putMeta('sync.cursor', p.next);
      if (!p.more) return;
    }
  };

  const skip = new Set<string>();
  let again = true;
  for (let round = 0; again && round < 8; round++) {
    await pull();
    again = false;
    // Le decisioni prese senza rete.
    const mine = (await repo.unsentProposals()).slice(0, 500);
    if (mine.length) {
      await remote.call('/diary/decide', mine.map((p) => ({ id: p.id, state: p.state, was: p.was ?? 'pending', at: p.decidedAt ?? Date.now() })));
      for (const p of mine) {
        const now = await repo.get('proposals', p.id);
        if (now && now.state === p.state && now.decidedAt === p.decidedAt) await repo.put('proposals', { ...now, unsent: undefined, was: undefined });
      }
      again = true;
    }
    for (;;) {
      const dirty = (await repo.dirty(stores, 100 + skip.size)).filter((d) => !skip.has(`${d.store}/${d.k}`));
      if (!dirty.length) break;
      const batch: { store: StoreName; k: string; doc: Doc; id: string }[] = [];
      const items: { id: string; base: number; kind: string; body: string }[] = [];
      let size = 0;
      for (const { store, k } of dirty) {
        const { doc, rev } = await repo.doc(store, k);
        const kind = PLAIN[store] ?? 'x';
        const id = kind === 'x' ? await seal.name(`${store}/${k}`) : `${store}/${k}`;
        const body = kind === 'x' ? await seal.json(id, { s: store, k, d: doc }) : JSON.stringify(doc);
        if (body.length > MAX_ITEM) {
          skip.add(`${store}/${k}`);
          continue;
        }
        if (size && size + body.length > 3_000_000) break;
        size += body.length;
        batch.push({ store, k, doc, id });
        items.push({ id, base: rev, kind, body });
      }
      if (!items.length) continue;
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const ok = new Map((await remote.call<{ ok: { id: string; rev: number }[] }>('/diary/push', { items, tz })).ok.map((x) => [x.id, x.rev]));
      await repo.sent(batch.filter((b) => ok.has(b.id)).map((b) => ({ ...b, rev: ok.get(b.id)! })));
      o.onProgress?.(ok.size, await repo.dirtyCount(stores));
      again = true;
      if (ok.size < items.length) break; // qualcuna è cambiata altrove: si riceve e si riprova
    }
  }
  if (o.photos) await photos(repo, remote, seal, files, report, o.onProgress);
  report.tooBig = skip.size;
  report.waiting = (await repo.dirtyCount(stores)) - skip.size;
  await repo.putMeta('sync.at', Date.now());
  return report;
}

async function photos(
  repo: Repo,
  remote: DiaryRemote,
  seal: Sealer,
  files: { id: string; parts: number }[],
  report: Report,
  onProgress?: (d: number, t: number) => void,
) {
  const list = (await repo.loadAll()).photos;
  const keys = new Map<string, Photo>();
  for (const p of list) for (const k of new Set([p.blobKey, p.thumbKey])) keys.set(k, p);
  const names = new Map<string, string>();
  for (const k of keys.keys()) names.set(await seal.name('foto/' + k), k);
  const there = new Map(files.map((f) => [f.id, f.parts]));
  const have = new Set(await repo.blobKeys());
  for (const f of files) if (!names.has(f.id)) await remote.raw(`/diary/files/${f.id}/0`, 'DELETE');
  let done = 0;
  for (const [id, k] of names) {
    const p = keys.get(k)!;
    if (have.has(k)) {
      // La prima riga dice in quanti pezzi è diviso: un invio interrotto si riconosce e si completa.
      const blob = await repo.getBlob(k);
      if (!blob) continue;
      const sealed = await seal.bytes(new Uint8Array(await blob.arrayBuffer()));
      const parts = Math.ceil(sealed.length / PART) + 1;
      if (there.get(id) !== parts) {
        for (let i = 1; i < parts; i++) await remote.raw(`/diary/files/${id}/${i}`, 'PUT', sealed.slice((i - 1) * PART, i * PART));
        await remote.raw(`/diary/files/${id}/0`, 'PUT', new TextEncoder().encode(String(parts)));
      }
    } else if (there.has(id)) {
      const parts = there.get(id)!;
      const n = Number(dec.decode(await remote.raw(`/diary/files/${id}/0`).catch(() => new Uint8Array())));
      if (n !== parts) report.photosMissing++;
      else {
        const got: Uint8Array[] = [];
        for (let i = 1; i < parts; i++) got.push(await remote.raw(`/diary/files/${id}/${i}`));
        const all = new Uint8Array(got.reduce((a, x) => a + x.length, 0));
        let at = 0;
        for (const x of got) {
          all.set(x, at);
          at += x.length;
        }
        await repo.putBlob(k, new Blob([(await seal.open(all)) as BlobPart], { type: p.mime || 'image/jpeg' }));
        report.changed++;
      }
    } else report.photosMissing++;
    onProgress?.(++done, names.size);
  }
}
