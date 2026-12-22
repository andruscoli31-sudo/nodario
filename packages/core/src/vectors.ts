import type { Archive } from './archive.ts';
import { sha256 } from './text.ts';

/** Trasforma testi in vettori: sul telefono con un modello scaricato, oppure tramite il fornitore AI. */
export interface Embedder { model: string; local: boolean; embed(texts: string[], kind: 'query' | 'passage'): Promise<number[][]> }
const CHUNK = 1100, MAX = 4;
export function chunks(text: string): string[] {
  const out: string[] = [];
  let rest = text.replace(/https?:\/\/\S+/g, ' ').replace(/\s+/g, ' ').trim();
  while (rest && out.length < MAX) {
    let cut = rest.length <= CHUNK ? rest.length : Math.max(rest.lastIndexOf('. ', CHUNK) + 1, rest.lastIndexOf('。', CHUNK) + 1);
    if (cut < CHUNK / 2) cut = Math.min(rest.length, CHUNK);
    out.push(rest.slice(0, cut).trim()); rest = rest.slice(cut).trim();
  }
  return out;
}
const pack = (v: number[]): Int8Array => { let n = 0; for (const x of v) n += x * x; n = Math.sqrt(n) || 1; let m = 0; for (const x of v) m = Math.max(m, Math.abs(x / n)); return Int8Array.from(v, (x) => Math.round((x / n / (m || 1)) * 127)); };
const b64 = (b: Int8Array): string => { let s = ''; for (const x of b) s += String.fromCharCode(x & 255); return btoa(s); };
const unb64 = (s: string): Int8Array => Int8Array.from(atob(s), (c) => c.charCodeAt(0));

/** Indice per significato: poche migliaia di vettori si confrontano tutti, senza strutture complicate. */
export class Meaning {
  private cache: { model: string; notes: Map<string, Int8Array[]> } | null = null;
  constructor(private readonly a: Archive) {}
  private async load(model: string): Promise<Map<string, Int8Array[]>> {
    if (this.cache?.model === model) return this.cache.notes;
    const notes = new Map<string, Int8Array[]>();
    for (let last = ''; ;) {
      const rows = await this.a.db.query<{ note_id: string; vec: string }>(`SELECT note_id, vec FROM vectors WHERE model = ? AND note_id > ? ORDER BY note_id LIMIT 1000`, [model, last]);
      for (const r of rows) { notes.set(r.note_id, r.vec.split(' ').map(unb64)); last = r.note_id; }
      if (rows.length < 1000) break;
    }
    this.cache = { model, notes };
    return notes;
  }
  async index(noteId: string, e: Embedder): Promise<void> {
    const n = await this.a.note(noteId);
    if (!n || n.deleted_at || (!e.local && await this.a.isPrivate(noteId))) return;
    const parts = chunks(await this.a.fullText(noteId, 6000));
    if (!parts.length) return;
    const hash = await sha256(new TextEncoder().encode(parts.join('\n')));
    if ((await this.a.db.query(`SELECT 1 FROM vectors WHERE note_id = ? AND model = ? AND hash = ?`, [noteId, e.model, hash])).length) return;
    const v = (await e.embed(parts, 'passage')).map(pack);
    await this.a.db.batch([{ sql: `INSERT INTO vectors(note_id,model,hash,vec) VALUES (?,?,?,?) ON CONFLICT(note_id,model) DO UPDATE SET hash = excluded.hash, vec = excluded.vec`, params: [noteId, e.model, hash, v.map(b64).join(' ')] }]);
    if (this.cache?.model === e.model) this.cache.notes.set(noteId, v);
  }
  private async rank(q: Int8Array[], model: string, limit: number, not?: string): Promise<{ id: string; score: number }[]> {
    const len = (v: Int8Array) => { let s = 0; for (const x of v) s += x * x; return Math.sqrt(s) || 1; };
    const ql = q.map(len), out: { id: string; score: number }[] = [];
    for (const [id, vs] of await this.load(model)) {
      if (id === not) continue;
      let best = -1;
      for (const v of vs) { const vl = len(v); q.forEach((x, k) => { if (x.length !== v.length) return; let d = 0; for (let i = 0; i < x.length; i++) d += x[i]! * v[i]!; best = Math.max(best, d / vl / ql[k]!); }); }
      out.push({ id, score: best });
    }
    // La scala dei punteggi cambia da modello a modello: conta quanto una nota si stacca dalle altre.
    const mean = out.reduce((t, x) => t + x.score, 0) / (out.length || 1), dev = Math.sqrt(out.reduce((t, x) => t + (x.score - mean) ** 2, 0) / (out.length || 1));
    out.sort((x, y) => y.score - x.score);
    return out.length < 12 ? out.slice(0, Math.min(3, limit)) : out.filter((x) => x.score > mean + 1.6 * dev).slice(0, limit);
  }
  async search(text: string, e: Embedder, limit = 30): Promise<{ id: string; score: number }[]> { return this.rank((await e.embed([text], 'query')).map(pack), e.model, limit); }
  async similar(id: string, model: string, limit = 8): Promise<{ id: string; score: number }[]> { const v = (await this.load(model)).get(id); return v ? this.rank(v, model, limit, id) : []; }
  async count(model: string): Promise<number> { return (await this.a.db.query<{ n: number }>(`SELECT count(*) AS n FROM vectors v JOIN notes n ON n.id = v.note_id WHERE v.model = ? AND n.deleted_at IS NULL`, [model]))[0]!.n; }
  /** Mette in coda le note ancora senza vettore. */
  async enqueueMissing(model: string): Promise<void> {
    await this.a.db.batch([{ sql: `INSERT INTO jobs(id,note_id,target,kind,created_at,updated_at) SELECT lower(hex(randomblob(16))), id, '', 'embed', created_at, ?1 FROM notes n WHERE deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM vectors v WHERE v.note_id = n.id AND v.model = ?2)
      ON CONFLICT(note_id,target,kind) DO UPDATE SET status = 'queued', attempts = 0, next_at = 0, error = NULL`, params: [this.a.now(), model] }]);
    this.a.store.notify();
  }
  async forget(model: string): Promise<void> { await this.a.db.batch([{ sql: `DELETE FROM vectors WHERE model = ?`, params: [model] }]); if (this.cache?.model === model) this.cache = null; }
}
/** Unisce due classifiche senza confrontare punteggi di natura diversa. */
export function fuse(lists: { id: string }[][], k = 20): Map<string, number> {
  const m = new Map<string, number>();
  for (const l of lists) l.forEach((x, i) => m.set(x.id, (m.get(x.id) ?? 0) + 1 / (k + i)));
  return m;
}
