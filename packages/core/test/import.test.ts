import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { Archive, decodeText, frontMatter, imports, planImport, runImport, sha256, undoImport, type FileStore, type Source } from '../src/index.ts';
import { NodeDriver } from './node-driver.ts';

const src = (b: Uint8Array): Source => ({ size: b.length, read: async (o, n) => b.slice(o, o + n) });
class Mem implements FileStore {
  readonly m = new Map<string, Uint8Array>();
  async has(s: string) { return this.m.has(s); } async size(s: string) { return this.m.get(s)!.length; } async read(s: string, o: number, n: number) { return this.m.get(s)!.slice(o, o + n); }
  async write(c: AsyncIterable<Uint8Array>) { const p: Uint8Array[] = []; for await (const x of c) p.push(x); const b = new Uint8Array(Buffer.concat(p)), s = await sha256(b); this.m.set(s, b); return s; }
}
const vault = () => zipSync({
  'Archivio/Reti/Strati.md': strToU8('---\ntitle: Gli strati\ntags: [Reti, base]\ncreated: 2025-05-06\n---\n# Strati\nVedi [[Indirizzi]] ![[schema.png]]'),
  'Archivio/Reti/Sotto/Indirizzi.md': strToU8('---\nautore: finto\n---\nUn nodo.'),
  'Archivio/Codice/Cicli.md': strToU8('```py\nfor x in y: ...\n```\n![](../img/a%20b.png) ![](https://x.example/no.png)'),
  'Archivio/sciolta.txt': strToU8('Già presente  qui'), 'Archivio/copia.txt': strToU8('Un nodo due'), 'Archivio/copia2.txt': strToU8('Un  nodo due'),
  'Archivio/img/schema.png': strToU8('png1'), 'Archivio/img/a b.png': strToU8('png2'), 'Archivio/img/orfana.png': strToU8('png3'),
  'Archivio/.obsidian/app.json': strToU8('{}'), '__MACOSX/Archivio/._x.md': strToU8('x'), 'Archivio/foglio.xlsx': strToU8('x'),
});

describe('importazione', () => {
  it('anteprima, doppioni, cartelle, immagini e annullamento', async () => {
    const a = await Archive.open(new NodeDriver()), f = new Mem(), mine = await a.createNote({ body: 'già presente qui' }), old = await a.createNote({ body: 'Già presente qui' });
    await a.createCategory({ name: 'codice', color: 'red', icon: 'tag' });
    const p = await planImport(a, [{ name: 'vault.zip', source: src(vault()) }]), by = Object.fromEntries(p.plan.items.map((i) => [i.title, i]));
    expect(Object.keys(by).sort()).toEqual(['Cicli', 'Gli strati', 'Indirizzi', 'copia', 'sciolta']);
    expect(by['Gli strati']).toMatchObject({ folder: 'Reti', tags: ['reti', 'base'], body: '# Strati\nVedi [[Indirizzi]] ![[schema.png]]', images: ['Archivio/img/schema.png'], created_at: Date.parse('2025-05-06') });
    expect(by.Indirizzi!.body).toContain('autore: finto'); expect(by.Cicli!.images).toEqual(['Archivio/img/a b.png']);
    expect(by.sciolta!.twin).toBe(old); expect(p.plan.folders).toEqual([{ name: 'Codice', count: 1 }, { name: 'Reti', count: 2 }]); expect(p.plan.skipped).toEqual(['Archivio/foglio.xlsx', 'Archivio/copia2.txt']);
    expect((await a.counts()).notes).toBe(2);
    const r = await runImport(a, f, p, { name: 'vault.zip', folders: true, only: (i) => !i.twin });
    expect(r.notes).toBe(4); expect(f.m.size).toBe(2); expect((await a.categories()).map((c) => [c.name, c.count])).toEqual([['codice', 1], ['Reti', 2]]);
    expect((await a.search('strati'))[0]!.card.title).toBe('Gli strati'); expect(await a.mentions()).toHaveLength(1);
    // Reimportare lo stesso file: tutto risulta già presente.
    expect((await planImport(a, [{ name: 'vault.zip', source: src(vault()) }])).plan.items.every((i) => i.twin)).toBe(true);
    expect(await undoImport(a, r.id)).toBe(4); expect((await a.list()).map((c) => c.id).sort()).toEqual([mine, old].sort()); expect((await a.categories()).map((c) => c.name)).toEqual(['codice']); expect((await imports(a))[0]!.undone).toBe(true); expect((await a.counts()).trashed).toBe(4);
  });
  it('zip dentro zip, nomi di Notion, file sciolti, codifiche', async () => {
    const a = await Archive.open(new NodeDriver()), h = '0123456789abcdef'.repeat(2), inner = zipSync({ [`Corso ${h}/Lezione uno ${h}.md`]: strToU8('testo'), [`Corso ${h}/Due ${h}.md`]: strToU8('altro') });
    const p = await planImport(a, [{ name: 'e.zip', source: src(zipSync({ 'Part-1.zip': inner })) }, { name: 'win.txt', source: src(new Uint8Array([0x63, 0x69, 0x74, 0x74, 0xe0])) }]);
    expect(p.plan.items.map((i) => [i.folder, i.title, i.body])).toEqual([['Corso', 'Lezione uno', 'testo'], ['Corso', 'Due', 'altro'], ['', 'win', 'città']]);
    expect(decodeText(new Uint8Array([0xff, 0xfe, 0x61, 0]))).toBe('a'); expect(frontMatter('---\nnon è: yaml: davvero\n  - [\n---\nx')?.end).toBeDefined(); expect(frontMatter('---\nuna riga qualunque\n---')).toBeNull();
  });
  it('file vuoti, rotti o senza note si rifiutano con un motivo', async () => {
    const a = await Archive.open(new NodeDriver()), code = (n: string, b: Uint8Array) => planImport(a, [{ name: n, source: src(b) }]).then(() => 'ok', (e) => e.code);
    expect(await code('a.zip', strToU8('no'))).toBe('DAMAGED'); expect(await code('a.zip', zipSync({ 'x.png': strToU8('x') }))).toBe('NOTHING'); expect(await code('a.zip', zipSync({ 'nodario.json': strToU8('{}') }))).toBe('IS_BACKUP');
  });
});
