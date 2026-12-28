import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import { Archive, BackupError, MIGRATIONS, prepareRestore, seedDemo, sha256, writeBackup, writeMarkdown, type FileStore, type Source } from '../src/index.ts';
import { NodeDriver } from './node-driver.ts';

const open = () => Archive.open(new NodeDriver());
class Mem implements FileStore {
  readonly m = new Map<string, Uint8Array>();
  async put(b: Uint8Array) { const s = await sha256(b); this.m.set(s, b); return s; }
  async has(s: string) { return this.m.has(s); }
  async size(s: string) { return this.m.get(s)!.length; }
  async read(s: string, o: number, n: number) { return this.m.get(s)!.slice(o, o + n); }
  async write(c: AsyncIterable<Uint8Array>) { const p: Uint8Array[] = []; for await (const x of c) p.push(x); return this.put(new Uint8Array(Buffer.concat(p))); }
}
const src = (b: Uint8Array): Source => ({ size: b.length, read: async (o, n) => b.slice(o, o + n) });
const save = async (a: Archive, f: FileStore, password?: string) => { const p: Uint8Array[] = []; const m = await writeBackup(a, f, async (c) => { p.push(c.slice()); }, { password, iterations: 2000 }); return { m, bytes: new Uint8Array(Buffer.concat(p)) }; };
const code = (p: Promise<unknown>) => p.then(() => 'ok', (e: BackupError) => e.code);

/** Contenuto confrontabile: tutto ciò che conta, senza numeri di riga locali. */
const dump = async (a: Archive) => Object.fromEntries(await Promise.all(['notes', 'attachments', 'derived', 'categories', 'tags', 'links', 'suggestions', 'events', 'conflicts', 'positions'].map(async (t) => [t, (await a.db.query<Record<string, unknown>>(`SELECT * FROM ${t}`)).map(({ rid: _r, seq: _s, synced: _y, ...x }) => JSON.stringify(x)).sort()])));

async function rich() {
  const a = await open(), f = new Mem();
  // Un allegato che è a sua volta uno ZIP, uno vuoto e uno più grande di un pezzo.
  const inner = await f.put(zipSync({ 'a.txt': strToU8('PK\x03\x04 dentro') }, { level: 0 })), nil = await f.put(new Uint8Array(0));
  const big = new Uint8Array(2_600_000).map((_, i) => (i * 7919) >> 5), bigSha = await f.put(big);
  const c = await a.createCategory({ name: 'Tè', color: 'green', icon: 'leaf' });
  const n1 = await a.createNote({ body: '普洱茶 «vecchio» 🍵\nseconda riga', tags: ['cina'], category_id: c, attachments: [{ name: 'doc.docx', mime: 'application/zip', size: 1, sha256: inner }, { name: 'nulla', mime: 'text/plain', size: 0, sha256: nil }] });
  const n2 = await a.createNote({ body: 'Seconda', attachments: [{ name: 'film.mp4', mime: 'video/mp4', size: big.length, sha256: bigSha }] });
  await a.updateNote(n1, { body: '普洱茶 «vecchio» 🍵\nriga corretta' });
  await a.setDerived(n1, 'summary', 'riassunto', { kind: 'ai', id: 'gemini', model: 'm' });
  await a.link(n1, n2, { type: 'source', fromRange: [0, 3] });
  const t = await a.createNote({ body: 'nel cestino' }); await a.trash([t]);
  await a.setSetting('lang', 'zh'); await a.setSetting('ai_consent', { yes: 1 });
  return { a, f, n1, n2, t, c };
}

describe('backup', () => {
  it.each([undefined, 'pàsswörd 密码'])('su un’installazione vuota restituisce tutto identico (password: %s)', async (pw) => {
    const { a, f, n1 } = await rich();
    const { m, bytes } = await save(a, f, pw);
    expect(m).toMatchObject({ notes: 2, trashed: 1, files: 3, missing: 0 });
    for (const mode of ['merge', 'replace'] as const) {
      const b = await open(), g = new Mem(), device = b.store.clock.device;
      const p = await prepareRestore(b, g, src(bytes), pw);
      expect([p.fresh, p.changed, p.same]).toEqual([2, 0, 0]);
      expect((await b.list()).length).toBe(0);
      await p.apply(mode);
      expect(await dump(b)).toEqual(await dump(a));
      expect([...g.m.keys()].sort()).toEqual([...f.m.keys()].sort());
      expect((await b.search('普洱'))[0]!.card.id).toBe(n1);
      expect((await b.history(n1)).length).toBe((await a.history(n1)).length);
      expect(b.store.clock.device).toBe(device);
      expect(await b.setting('ai_consent', null)).toBeNull();
      expect(await b.db.query(`SELECT name FROM sqlite_master WHERE name LIKE 'restore_%'`)).toEqual([]);
      // Dopo il ripristino si continua a lavorare e ad annullare.
      const e = (await b.history(n1)).find((x) => 'body' in x.before)!;
      await b.store.undo(e.id);
      expect((await b.note(n1))!.body).toContain('seconda riga');
    }
  });
  it('riconosce password errata, file estranei, troncati o alterati', async () => {
    const { a, f } = await rich();
    const { bytes } = await save(a, f, 'giusta'), plain = (await save(a, f)).bytes;
    const go = (b: Uint8Array, pw?: string) => { const x = open(); return code(x.then(async (y) => (await prepareRestore(y, new Mem(), src(b), pw)).apply('replace'))); };
    expect(await go(bytes)).toBe('NEEDS_PASSWORD');
    expect(await go(bytes, 'sbagliata')).toBe('WRONG_PASSWORD');
    expect(await go(bytes.slice(0, -1000), 'giusta')).toBe('DAMAGED');
    expect(await go(bytes.slice(0, 36 + (1 << 20) + 16), 'giusta')).toBe('DAMAGED');
    const alt = bytes.slice(); alt[1_500_000]! ^= 1;
    expect(await go(alt, 'giusta')).toBe('DAMAGED');
    expect(await go(strToU8('ciao '.repeat(50)))).toBe('NOT_A_BACKUP');
    expect(await go(zipSync({ 'x.txt': strToU8('x') }))).toBe('NOT_A_BACKUP');
    expect(await go(zipSync({ 'nodario.json': strToU8(JSON.stringify({ format: 'nodario-backup', version: 99, schema: 1 })) }))).toBe('NEWER_BACKUP');
    const bad = plain.slice(); bad[1_400_000]! ^= 1;
    expect(await go(bad)).toBe('DAMAGED');
    expect(Buffer.from(bytes).includes(Buffer.from('riassunto'))).toBe(false);
  });
  it('un backup danneggiato non tocca l’archivio', async () => {
    const { a, f } = await rich();
    const { bytes } = await save(a, f); bytes[1_400_000]! ^= 1;
    const b = await open(); await b.createNote({ body: 'resto qui' });
    expect(await code((await prepareRestore(b, new Mem(), src(bytes))).apply('replace'))).toBe('DAMAGED');
    expect((await b.list()).map((x) => x.title)).toEqual(['resto qui']);
  });
  it('unisce senza perdere nulla e mostra i conflitti', async () => {
    const { a, f, n1, n2, t } = await rich();
    const { bytes } = await save(a, f);
    const b = await open(), g = new Mem();
    await (await prepareRestore(b, g, src(bytes))).apply('replace');
    // Le due copie prendono strade diverse.
    await b.updateNote(n1, { body: 'versione B' }); await b.updateNote(n2, { pinned: true });
    await b.createCategory({ name: 'TÈ ', color: 'red', icon: 'tag' });
    const nb = await b.createNote({ body: 'solo in B' });
    await new Promise((ok) => setTimeout(ok, 3));
    await a.updateNote(n1, { body: 'versione A' }); await a.updateNote(n2, { title: 'titolo da A' }); await a.store.purge(t);
    const gone = await b.createNote({ body: 'eliminata davvero in B' });
    const other = await save(a, f); await b.store.purge(gone);
    const p = await prepareRestore(b, g, src(other.bytes));
    expect([p.fresh, p.changed, p.same]).toEqual([0, 2, 0]);
    await p.apply('merge');
    expect((await b.note(n1))!.body).toBe('versione A');
    expect(await b.conflicts(n1)).toMatchObject([{ field: 'body', kept: 'versione A', lost: 'versione B' }]);
    expect(await b.note(n2)).toMatchObject({ pinned: 1, title: 'titolo da A' });
    expect((await b.note(nb))!.body).toBe('solo in B');
    expect(await b.note(t)).toBeTruthy();
    // Ripetere la stessa unione non cambia più nulla.
    const before = await dump(b);
    const q = await prepareRestore(b, g, src(other.bytes)); expect(q.changed).toBe(0); await q.apply('merge');
    expect(await dump(b)).toEqual(before);
  });
  it('categorie con lo stesso nome nate su telefoni diversi si uniscono', async () => {
    const { a, f, n1 } = await rich();
    const { bytes } = await save(a, f);
    const b = await open(); const mine = await b.createCategory({ name: 'te', color: 'red', icon: 'tag' });
    await (await prepareRestore(b, new Mem(), src(bytes))).apply('merge');
    expect((await b.categories()).map((c) => c.id)).toEqual([mine]);
    expect((await b.note(n1))!.category_id).toBe(mine);
  });
  it('un ripristino interrotto lascia l’archivio com’era e si può rifare', async () => {
    const { a, f } = await rich(); const { bytes } = await save(a, f);
    const raw = new NodeDriver(); const b = await Archive.open(raw); await b.createNote({ body: 'mia' });
    await prepareRestore(b, new Mem(), src(bytes));
    const again = await Archive.open(raw);
    expect((await again.list()).length).toBe(1);
    await (await prepareRestore(again, new Mem(), src(bytes))).apply('merge');
    expect((await again.list()).length).toBe(3);
  });
  it('5.000 note: salva e ripristina in tempi accettabili', async () => {
    const a = await open(); await seedDemo(a, 5000);
    let t = performance.now(); const { bytes } = await save(a, new Mem(), 'x'); const w = performance.now() - t;
    const b = await open(); t = performance.now(); await (await prepareRestore(b, new Mem(), src(bytes), 'x')).apply('merge'); const r = performance.now() - t;
    console.log(`backup ${Math.round(w)} ms, ripristino ${Math.round(r)} ms, ${(bytes.length / 1e6).toFixed(1)} MB`);
    expect((await b.counts()).notes).toBe(5000);
  }, 60_000);
});
it('l’aggiornamento da ogni versione precedente conserva i dati', async () => {
  // Ogni versione pubblicata resta qui: per ora c'è solo la prima.
  for (let v = 1; v <= MIGRATIONS.length; v++) {
    const { migrate } = await import('../src/schema.ts');
    const d = new NodeDriver(); await migrate(d, v);
    await d.batch([{ sql: `INSERT INTO notes(id,created_at,updated_at,body) VALUES ('n',1,1,'vecchia nota')` }, { sql: `INSERT INTO dirty VALUES ('n')` }]);
    const a = await Archive.open(d); await a.flushIndex();
    expect((await a.search('vecchia')).length).toBe(1);
  }
});
it('esporta in Markdown con collegamenti e allegati che funzionano', async () => {
  const { a, f, n1 } = await rich();
  await a.createNote({ body: 'Seconda' }); await a.createNote({ body: '../../etc: "passwd"?' });
  const p: Uint8Array[] = [];
  const n = await writeMarkdown(a, f, async (c) => { p.push(c.slice()); }, { noCategory: 'Senza categoria', files: 'allegati', links: 'Collegamenti', extracted: 'Estratto', untitled: 'Nota', courses: 'Corsi', questions: 'Domande', lab: 'Laboratorio', type: (t) => t, kind: (k) => k });
  expect(n).toBe(4);
  const z = unzipSync(new Uint8Array(Buffer.concat(p)));
  expect(Object.keys(z).every((k) => !k.includes('..') && k.split('/').length === 2)).toBe(true);
  expect(Object.keys(z).filter((k) => k.startsWith('Senza categoria/Seconda')).length).toBe(2);
  const [name, md] = Object.entries(z).filter(([k]) => k.startsWith('Tè/')).map(([k, v]) => [k, strFromU8(v)])[0]!;
  expect(md).toContain('普洱茶 «vecchio» 🍵\nriga corretta'); expect(md).toContain('tags: ["cina"]'); expect(md).toContain(n1);
  for (const m of md!.matchAll(/\]\(\.\.\/([^)]+)\)/g)) expect(Object.keys(z), name).toContain(decodeURIComponent(m[1]!));
  expect([...md!.matchAll(/\]\(/g)].length).toBe(3);
});
