import type { Archive } from './archive.ts';
import { cleanTags } from './archive.ts';
import { readEntry, readZip, type Entry, type FileStore, type Progress, type Source } from './backup.ts';
import { reblock } from './blocks.ts';
import type { Stmt } from './driver.ts';
import { uuid } from './ids.ts';
import { frontMatter, maskCode } from './markdown.ts';
import type { Actor, Change } from './store.ts';
import { canonicalUrl, fold } from './text.ts';

/** Nota pronta da importare. `twin` è una nota già in archivio con lo stesso testo, `namesake` una con lo stesso titolo. */
export interface ImportItem { path: string; folder: string; title: string; body: string; tags: string[]; created_at: number | null; url: string | null; images: string[]; twin: string | null; namesake: string | null }
export interface ImportPlan { items: ImportItem[]; folders: { name: string; count: number }[]; skipped: string[]; images: number }
export interface ImportRecord { id: string; at: number; name: string; notes: number; cards?: number; undone?: boolean }
export class ImportError extends Error { constructor(readonly code: 'NOTHING' | 'DAMAGED' | 'TOO_BIG' | 'IS_BACKUP' | 'IS_CARDS' | 'NO_CARDS') { super(code); this.name = 'ImportError'; } }

const TEXT = /\.(md|markdown|txt)$/i, IMAGE = /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i, ZIP = /\.zip$/i;
const HIDDEN = /(^|\/)(__MACOSX|\.[^/]+|node_modules)(\/|$)/;
const MAX_TEXT = 4 * 2 ** 20, MAX_IMAGE = 30 * 2 ** 20, MAX_INNER = 300 * 2 ** 20, MAX_FILES = 20_000;
export const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', svg: 'image/svg+xml' };
export const base = (p: string) => p.slice(p.lastIndexOf('/') + 1), dir = (p: string) => p.slice(0, p.lastIndexOf('/') + 1);
/** Notion aggiunge ai nomi un codice di 32 cifre: non fa parte del titolo. */
const clean = (s: string) => s.replace(/\s+[0-9a-f]{32}$/i, '').trim();
const same = (s: string) => s.replace(/\s+/g, ' ').trim();

export function decodeText(b: Uint8Array): string {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
  let s: string;
  try { s = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(b); } catch { s = new TextDecoder('windows-1252').decode(b); }
  return s.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\0/g, '');
}
export async function whole(src: Source, e: Entry): Promise<Uint8Array> {
  const out = new Uint8Array(e.size);
  let o = 0;
  for await (const c of readEntry(src, e)) { out.set(c, o); o += c.length; }
  return out;
}
interface Found { path: string; size: number; at: number | null; read: () => Promise<Uint8Array> }
async function open(name: string, src: Source, deep = 0): Promise<Found[]> {
  if (!ZIP.test(name)) return [{ path: name, size: src.size, at: null, read: () => src.read(0, src.size) }];
  let zip;
  try { zip = await readZip(src); } catch { throw new ImportError('DAMAGED'); }
  if (zip.has('nodario.json')) throw new ImportError('IS_BACKUP');
  if (zip.size > MAX_FILES) throw new ImportError('TOO_BIG');
  const list = [...zip.values()].map((e) => ({ ...e, name: e.name.replaceAll('\\', '/') })).filter((e) => !e.name.endsWith('/') && !HIDDEN.test(e.name));
  const inner = list.filter((e) => ZIP.test(e.name));
  // Alcune app mettono uno ZIP dentro lo ZIP: si apre un solo livello, e solo se fuori non ci sono note.
  if (!deep && inner.length && !list.some((e) => TEXT.test(e.name))) {
    const out: Found[] = [];
    for (const e of inner) { if (e.size > MAX_INNER) throw new ImportError('TOO_BIG'); const b = await whole(src, e); out.push(...(await open(e.name, { size: b.length, read: async (o, n) => b.subarray(o, o + n) }, 1))); }
    return out;
  }
  return list.map((e) => ({ path: e.name, size: e.size, at: e.at, read: () => whole(src, e) }));
}
/** La cartella che contiene tutto non è una categoria: di solito è il nome dell'archivio. */
function root(paths: string[]): string {
  const first = paths[0]?.split('/')[0];
  return first && paths.every((p) => p.startsWith(first + '/')) && paths.some((p) => p.split('/').length > 2) ? first + '/' : '';
}
const list = (v: string | string[] | undefined): string[] => (Array.isArray(v) ? v : v ? v.split(/[,;]\s*|\s+(?=#)/) : []);
const KNOWN = ['title', 'tags', 'tag', 'created', 'date', 'updated', 'modified', 'source', 'url'];

/** Legge i file scelti e dice che cosa diventerebbero. L'archivio non viene toccato. */
export async function planImport(a: Archive, files: { name: string; source: Source }[]): Promise<{ plan: ImportPlan; found: Map<string, Found> }> {
  const all: Found[] = [];
  if (files.length && files.every((f) => /\.(apkg|colpkg|csv|tsv)$/i.test(f.name))) throw new ImportError('IS_CARDS');
  for (const f of files) all.push(...(await open(f.name, f.source)));
  const texts = all.filter((f) => TEXT.test(f.path)), skipped = all.filter((f) => !TEXT.test(f.path) && !IMAGE.test(f.path)).map((f) => f.path);
  if (!texts.length) throw new ImportError('NOTHING');
  const found = new Map(all.filter((f) => IMAGE.test(f.path) && f.size <= MAX_IMAGE).map((f) => [f.path, f])), byName = new Map([...found.keys()].map((p) => [base(p).toLowerCase(), p]));
  const top = root(texts.map((f) => f.path));
  const have = new Map<string, string>();
  for (let last = 0; ;) {
    const rows = await a.db.query<{ rid: number; id: string; body: string }>(`SELECT rid, id, body FROM notes WHERE deleted_at IS NULL AND rid > ? ORDER BY rid LIMIT 200`, [last]);
    if (!rows.length) break;
    for (const r of rows) { have.set(same(r.body), r.id); last = r.rid; }
  }
  const items: ImportItem[] = [], here = new Set<string>();
  for (const f of texts) {
    if (f.size > MAX_TEXT) { skipped.push(f.path); continue; }
    const raw = decodeText(await f.read()), fm = frontMatter(raw), d = fm?.data ?? {};
    // Le proprietà che Nodario non conosce restano nel testo: importare non butta via nulla.
    const body = (fm && Object.keys(d).every((k) => KNOWN.includes(k)) ? raw.slice(fm.end) : raw).replace(/^\n+|\s+$/g, '');
    const text = (k: string) => (typeof d[k] === 'string' ? (d[k] as string).trim() : ''), when = Date.parse(text('created') || text('date'));
    const title = text('title') || clean(base(f.path).replace(TEXT, '')), key = same(body);
    if (!key && !title) { skipped.push(f.path); continue; }
    if (key && here.has(key)) { skipped.push(f.path); continue; }
    here.add(key);
    const images = new Set<string>(), masked = maskCode(body);
    for (const m of masked.matchAll(/!\[\[([^\]\n|]+)(?:\|[^\]\n]*)?\]\]|!\[[^\]\n]*\]\(<?([^)>\n]+?)>?(?:\s+"[^"]*")?\)/g)) {
      let p = (m[1] ?? m[2]!).trim();
      try { p = decodeURIComponent(p); } catch { /* resta com'è */ }
      // Un nome che non si riesce a leggere vale come immagine mancante: non deve fermare le altre note.
      let full = '';
      try { const near = new URL(p.replace(/[?#].*$/, ''), `https://x/${dir(f.path).split('/').map(encodeURIComponent).join('/')}`); if (near.hostname === 'x') full = decodeURIComponent(near.pathname.slice(1)); } catch { /* si cerca solo per nome */ }
      const hit = found.has(full) ? full : /^https?:/i.test(p) ? undefined : byName.get(base(p).toLowerCase());
      if (hit) images.add(hit);
    }
    const inside = f.path.slice(top.length), url = text('source') || text('url');
    items.push({ path: f.path, folder: inside.includes('/') ? clean(inside.split('/')[0]!) : '', title, body, tags: cleanTags([...list(d.tags), ...list(d.tag)]), created_at: Number.isFinite(when) ? when : f.at, url: /^https?:\/\//.test(url) ? url : null, images: [...images], twin: key ? have.get(key) ?? null : null, namesake: null });
  }
  if (!items.length) throw new ImportError('NOTHING');
  const names = await a.resolveNames(items.map((i) => i.title));
  for (const i of items) if (!i.twin) i.namesake = names.get(i.title) ?? null;
  const count = new Map<string, number>();
  for (const i of items) if (i.folder) count.set(i.folder, (count.get(i.folder) ?? 0) + 1);
  return { plan: { items, folders: [...count].map(([name, n]) => ({ name, count: n })).sort((x, y) => x.name.localeCompare(y.name)), skipped, images: new Set(items.flatMap((i) => i.images)).size }, found };
}

const COLORS = ['blue', 'pink', 'green', 'orange', 'violet', 'teal', 'yellow', 'brown', 'sky', 'lime', 'slate', 'red'];
/** Salva le note scelte. Tutto porta lo stesso segno, così si può togliere in un colpo solo. */
export async function runImport(a: Archive, files: FileStore, p: { plan: ImportPlan; found: Map<string, Found> }, o: { name: string; folders: boolean; category?: string | null; only?: (i: ImportItem) => boolean; onProgress?: Progress }): Promise<ImportRecord> {
  const id = uuid().slice(0, 13), by: Actor = { kind: 'user', id: 'me', source: `import:${id}` }, items = p.plan.items.filter(o.only ?? (() => true)), now = a.now();
  // Prima le immagini: se manca lo spazio ci si ferma senza aver scritto nemmeno una nota.
  const sha = new Map<string, { sha256: string; size: number; mime: string }>(), need = [...new Set(items.flatMap((i) => i.images))];
  for (const [n, path] of need.entries()) {
    const f = p.found.get(path)!, mime = MIME[path.slice(path.lastIndexOf('.') + 1).toLowerCase()]!, bytes = await f.read();
    sha.set(path, { sha256: await files.write((async function* () { yield bytes; })(), base(path), mime), size: bytes.length, mime });
    o.onProgress?.(n + 1, need.length + items.length);
  }
  const cat = new Map<string, string>();
  if (o.folders) {
    const have = await a.categories();
    let pos = have.reduce((m, c) => Math.max(m, c.position), -1), hue = have.length;
    const made: Change[] = [];
    for (const name of new Set(items.map((i) => i.folder).filter(Boolean))) {
      const old = have.find((c) => fold(c.name) === fold(name)), cid = old?.id ?? uuid();
      cat.set(name, cid);
      if (!old) made.push({ entity: 'categories', id: cid, create: true, patch: { name, color: COLORS[hue++ % COLORS.length]!, icon: 'book', private: 0, position: ++pos } });
    }
    if (made.length) await a.store.mutate(made, by);
  }
  // Prima di cominciare si annota l'importazione: se l'app si chiude a metà, si può comunque annullare.
  const rec: ImportRecord = { id, at: now, name: o.name, notes: items.length };
  await a.setSetting('imports', [rec, ...(await imports(a))].slice(0, 30));
  for (let i = 0; i < items.length; i += 60) {
    const changes: Change[] = [], jobs: Stmt[] = [];
    const job = (note: string, kind: string, target = ''): void => { jobs.push({ sql: `INSERT OR IGNORE INTO jobs(id,note_id,target,kind,created_at,updated_at) VALUES (?,?,?,?,?,?)`, params: [uuid(), note, target, kind, now, now] }); };
    for (const [k, x] of items.slice(i, i + 60).entries()) {
      const note = uuid(), at = Math.min(now, x.created_at ?? now - i - k);
      changes.push({ entity: 'notes', id: note, create: true, at, patch: { kind: 'text', title: x.title || null, body: x.body, blocks: JSON.stringify(reblock(x.body)), source_url: x.url, source_key: x.url && canonicalUrl(x.url), source_app: 'import', category_id: cat.get(x.folder) ?? o.category ?? null, private: 0, pinned: 0, pending: 0 } });
      for (const name of x.tags) changes.push({ entity: 'tags', create: true, at, patch: { note_id: note, name } });
      for (const [position, path] of x.images.entries()) { const f = sha.get(path)!, aid = uuid(); changes.push({ entity: 'attachments', id: aid, create: true, at, patch: { note_id: note, name: base(path), mime: f.mime, size: f.size, sha256: f.sha256, position } }); if (f.mime !== 'image/svg+xml') job(note, 'ocr', aid); }
      job(note, 'embed');
    }
    await a.store.mutate(changes, by, jobs);
    o.onProgress?.(need.length + Math.min(items.length, i + 60), need.length + items.length);
  }
  await a.flushIndex();
  return rec;
}
export const imports = (a: Archive): Promise<ImportRecord[]> => a.setting<ImportRecord[]>('imports', []);
/** Annulla un'importazione: le note vanno nel cestino, le categorie nate con lei spariscono se sono rimaste vuote. */
export async function undoImport(a: Archive, id: string): Promise<number> {
  const made = await a.db.query<{ entity: string; id: string }>(`SELECT entity, entity_id AS id FROM events WHERE source = ? AND op = 'create' AND entity IN ('notes','categories')`, [`import:${id}`]);
  const live = (await a.db.query<{ id: string }>(`SELECT id FROM notes WHERE deleted_at IS NULL AND id IN (SELECT value FROM json_each(?))`, [JSON.stringify(made.filter((m) => m.entity === 'notes').map((m) => m.id))])).map((r) => r.id);
  // Su una nota nata dalle carte la persona può aver scritto domande sue: allora restano, con la nota, e va via solo ciò che è arrivato.
  const asked = await a.db.query<{ id: string; note: string; mine: number }>(`SELECT q.id, q.note_id AS note, NOT EXISTS (SELECT 1 FROM events e WHERE e.entity = 'questions' AND e.entity_id = q.id AND e.op = 'create' AND e.source = ?) AS mine
    FROM questions q WHERE q.deleted_at IS NULL AND q.note_id IN (SELECT value FROM json_each(?))`, [`import:${id}`, JSON.stringify(live)]);
  const came = new Set(asked.filter((q) => !q.mine).map((q) => q.note)), keep = new Set(asked.filter((q) => q.mine && came.has(q.note)).map((q) => q.note)), out = asked.filter((q) => !q.mine && keep.has(q.note));
  if (live.length > keep.size) await a.trash(live.filter((n) => !keep.has(n)));
  for (let i = 0; i < out.length; i += 300) await a.store.mutate(out.slice(i, i + 300).map((q) => ({ entity: 'questions', id: q.id, patch: { deleted_at: a.now() } })));
  for (const c of await a.categories()) if (!c.count && made.some((m) => m.entity === 'categories' && m.id === c.id)) await a.store.mutate([{ entity: 'categories', id: c.id, patch: { deleted_at: a.now() } }]);
  // Corsi e argomenti nati dalle carte: se dentro non è entrato altro, vanno via anche loro.
  const born = await a.db.query<{ entity: 'topics' | 'courses'; id: string }>(`SELECT entity, entity_id AS id FROM events WHERE source = ? AND op = 'create' AND entity IN ('topics','courses') ORDER BY entity DESC`, [`import:${id}`]);
  for (const b of born) {
    const kept = await a.db.query(b.entity === 'topics' ? `SELECT 1 FROM topic_notes x JOIN notes n ON n.id = x.note_id AND n.deleted_at IS NULL WHERE x.topic_id = ? AND x.deleted_at IS NULL LIMIT 1` : `SELECT 1 FROM topics WHERE course_id = ? AND deleted_at IS NULL LIMIT 1`, [b.id]);
    if (!kept.length) await a.store.mutate([{ entity: b.entity, id: b.id, patch: { deleted_at: a.now() } }]);
  }
  await a.setSetting('imports', (await imports(a)).map((r) => (r.id === id ? { ...r, undone: true } : r)));
  a.store.notify();
  return live.length - keep.size;
}
