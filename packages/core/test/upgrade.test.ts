import { copyFileSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Archive, exams, gaps, prepareRestore, safetyCopy, schemaVersion, SCHEMA_VERSION, sha256, writeBackup, type FileStore, type Source } from '../src/index.ts';
import { NodeDriver } from './node-driver.ts';

// `dati/` è stato creato dal codice della 0.2.0 pubblicata, con dati inventati.
const file = (n: string) => new URL(`./dati/${n}`, import.meta.url).pathname;
const src = (b: Uint8Array): Source => ({ size: b.length, read: async (o, n) => b.slice(o, o + n) });
const store = (): FileStore & { m: Map<string, Uint8Array> } => { const m = new Map<string, Uint8Array>(); return { m, has: async (s) => m.has(s), size: async (s) => m.get(s)!.length, read: async (s, o, n) => m.get(s)!.slice(o, o + n), write: async (c) => { const p: Uint8Array[] = []; for await (const x of c) p.push(x); const b = new Uint8Array(Buffer.concat(p)), s = await sha256(b); m.set(s, b); return s; } }; };
const OLD = ['notes', 'attachments', 'derived', 'categories', 'tags', 'links', 'suggestions', 'events', 'clocks', 'conflicts', 'positions'];
/** Colonne arrivate dopo: vuote in un archivio aggiornato. */
const NEW = ['verify', 'request_id'];
const dump = async (d: NodeDriver, tables = OLD) => Object.fromEntries(await Promise.all(tables.map(async (t) => [t, (await d.query<Record<string, unknown>>(`SELECT * FROM ${t}`)).map(({ rid: _r, seq: _s, synced: _y, ...x }) => { for (const k of NEW) if (x[k] === null) delete x[k]; return JSON.stringify(x); }).sort()])));

describe('aggiornamento dalla 0.2.0', () => {
  it('ogni riga resta identica e tutto continua a funzionare', async () => {
    const path = join(mkdtempSync(join(tmpdir(), 'n-')), 'a.db'); copyFileSync(file('archivio-0.2.0.db'), path);
    const d = new NodeDriver(path), before = await dump(d); expect(before.notes!.length).toBe(44); expect(await schemaVersion(d)).toBe(2);
    const a = await Archive.open(d); expect(await schemaVersion(d)).toBe(SCHEMA_VERSION); expect(await dump(d)).toEqual(before);
    const [hit] = await a.search('modello a strati'); expect(hit!.card.title).toBe('Reti: il modello a strati'); expect((await a.linksOf(hit!.card.id))[0]!.here!.state).toBe('exact');
    expect((await a.resolveNames(['indirizzi'])).size).toBe(1);
    expect((await a.study.plan()).fresh).toBe(0);
    const c = await a.study.createCourse({ name: 'Prova', color: 'blue', icon: 'code', topics: ['Uno'] }); await a.study.putNotes((await a.study.topics(c))[0]!.id, [hit!.card.id]); expect((await a.study.plan()).fresh).toBe(1);
    // Riaprire non rifà nulla.
    d.raw.close(); const again = await Archive.open(new NodeDriver(path)); expect((await again.study.plan()).fresh).toBe(1);
  });
  it('prima di aggiornare si mette da parte una copia, che si ripristina', async () => {
    const path = join(mkdtempSync(join(tmpdir(), 'n-')), 'a.db'); copyFileSync(file('archivio-0.2.0.db'), path);
    const d = new NodeDriver(path), f = store(), c = (await safetyCopy(d, f))!; expect(c.from).toBe(2); expect(await schemaVersion(d)).toBe(2);
    const old = await Archive.open(d), a = await Archive.open(new NodeDriver()), p = await prepareRestore(a, f, src(f.m.get(c.sha256)!)); await p.apply('replace');
    expect(await dump(a.db as NodeDriver)).toEqual(await dump(d)); expect((await a.counts()).notes).toBe((await old.counts()).notes);
    expect(await safetyCopy(d, f)).toBeNull(); expect(await safetyCopy(new NodeDriver(), f)).toBeNull();
  });
  it('un backup della 0.2.0 si ripristina', async () => {
    const bytes = new Uint8Array(readFileSync(file('backup-0.2.0.zip')));
    for (const mode of ['merge', 'replace'] as const) {
      const a = await Archive.open(new NodeDriver()), f = store(), p = await prepareRestore(a, f, src(bytes)); expect([p.fresh, p.manifest.schema]).toEqual([43, 2]); await p.apply(mode);
      expect((await a.counts()).notes).toBe(43); expect(f.m.size).toBe(1); expect((await a.search('strati')).length).toBeGreaterThan(0);
    }
  });
});
describe('aggiornamento dalla 0.4.0', () => {
  const STUDY = [...OLD, 'courses', 'topics', 'topic_notes', 'questions', 'reviews'];
  it('corsi, domande, ripassi ed esami restano identici, e le lacune funzionano subito', async () => {
    const path = join(mkdtempSync(join(tmpdir(), 'n-')), 'a.db'); copyFileSync(file('archivio-0.4.0.db'), path);
    const d = new NodeDriver(path), f = store(), before = await dump(d, STUDY), memory = await d.query('SELECT * FROM memory ORDER BY question_id'); expect([before.reviews!.length, before.questions!.length, await schemaVersion(d)]).toEqual([6, 2, 3]);
    expect((await safetyCopy(d, f))!.from).toBe(3);
    const a = await Archive.open(d); expect(await schemaVersion(d)).toBe(SCHEMA_VERSION); expect(await dump(d, STUDY)).toEqual(before); expect(await d.query('SELECT * FROM memory ORDER BY question_id')).toEqual(memory);
    expect((await a.counts()).review).toBe(1); const [c] = await a.study.courses(); expect((await exams(a, c!.id))).toHaveLength(1);
    expect((await gaps(a, c!.id)).open.map((g) => [g.kind, g.title])).toEqual([['no_notes', 'Vuoto']]);
  });
  it('un backup della 0.4.0 si ripristina', async () => {
    const bytes = new Uint8Array(readFileSync(file('backup-0.4.0.zip')));
    for (const mode of ['merge', 'replace'] as const) { const a = await Archive.open(new NodeDriver()); await (await prepareRestore(a, store(), src(bytes))).apply(mode); expect((await a.counts()).notes).toBe(3); expect((await a.study.plan()).fresh).toBe(0); const [c] = await a.study.courses(); expect((await a.study.read(`t.course_id = ?`, [c!.id])).map((q) => q.memory?.reps)).toEqual([3, 3]); expect((await gaps(a, c!.id)).open).toHaveLength(1); }
  });
});
describe('backup dello studio', () => {
  it('corsi, domande e ripassi tornano identici e si uniscono', async () => {
    let t = Date.UTC(2026, 2, 2, 10); const now = () => (t += 5), a = await Archive.open(new NodeDriver(), now), f = store();
    const c = await a.study.createCourse({ name: 'Reti', color: 'blue', icon: 'code', topics: ['Uno', 'Due'] }), [t1] = await a.study.topics(c), n = await a.createNote({ body: 'uno :: 1\ndue :: 2' }); await a.study.putNotes(t1!.id, [n]);
    const qs = await a.study.questionsOf(n); await a.study.grade(qs[0]!, 3, { answer: 'uno' }); const bad = await a.study.grade(qs[1]!, 1); await a.study.ungrade(bad.review);
    const save = async (x: Archive) => { const p: Uint8Array[] = []; await writeBackup(x, f, async (k) => { p.push(k.slice()); }); return new Uint8Array(Buffer.concat(p)); };
    const all = [...OLD, 'courses', 'topics', 'topic_notes', 'questions', 'reviews'], bytes = await save(a), b = await Archive.open(new NodeDriver(), now);
    await (await prepareRestore(b, f, src(bytes))).apply('merge');
    expect(await dump(b.db as NodeDriver, all)).toEqual(await dump(a.db as NodeDriver, all)); expect(await b.study.questionsOf(n)).toEqual(await a.study.questionsOf(n)); expect(await b.study.plan()).toEqual(await a.study.plan());
    // Ripassi fatti su due telefoni: contano tutti, e il risultato è lo stesso da entrambe le parti.
    t += 5 * 86_400_000; await a.study.grade(qs[0]!, 3); await b.study.grade(qs[1]!, 4);
    const [xa, xb] = [await save(a), await save(b)]; await (await prepareRestore(b, f, src(xa))).apply('merge'); await (await prepareRestore(a, f, src(xb))).apply('merge');
    expect((await a.study.questionsOf(n)).map((q) => q.memory)).toEqual((await b.study.questionsOf(n)).map((q) => q.memory)); expect((await a.study.questionsOf(n)).map((q) => q.memory!.reps)).toEqual([2, 1]);
    await (await prepareRestore(b, f, src(bytes))).apply('replace'); expect((await b.study.questionsOf(n)).map((q) => q.memory?.reps)).toEqual([1, undefined]);
  });
});
