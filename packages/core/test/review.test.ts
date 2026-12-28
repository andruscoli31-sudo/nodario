import { strToU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import { Archive, parseEvent, planImport, preview, Remote, Sync, type ChangeEvent } from '../src/index.ts';
import { NodeDriver } from './node-driver.ts';

const make = () => Archive.open(new NodeDriver());
const course = async (a: Archive, name: string, topics: string[]) => { const id = await a.study.createCourse({ name, color: 'blue', icon: 'code', topics }); return { id, t: (await a.study.topics(id)).map((x) => x.id) }; };
const events = async (a: Archive) => (await a.db.query<never>(`SELECT * FROM events ORDER BY seq`)).map((r) => parseEvent(r) as ChangeEvent);

describe('difetti trovati in revisione', () => {
  it('salvare una modifica non tocca ciò che non è stato toccato e non cancella versioni arrivate intanto', async () => {
    const a = await make(), id = await a.createNote({ body: 'uno' }), was = { title: 'uno', body: 'uno' };
    await a.saveEdit(id, was, { title: 'uno', body: 'due' }); expect(await a.note(id)).toMatchObject({ title: null, body: 'due' });
    await a.saveEdit(id, was, was); expect((await a.note(id))!.body).toBe('due'); expect(await a.conflicts(id)).toHaveLength(0);
    await a.saveEdit(id, was, { title: 'uno', body: 'tre' }); expect((await a.note(id))!.body).toBe('tre');
    const [c] = await a.conflicts(id); expect(c!.lost).toBe('due'); await a.updateNote(id, { body: 'tre e altro' }); await a.resolveConflict(c!.id, 'both'); expect((await a.note(id))!.body).toMatch(/^tre e altro[\s\S]*due$/);
  });
  it('caselle spuntate insieme restano tutte; un punto che non è una casella non si tocca', async () => {
    const a = await make(), id = await a.createNote({ body: '- [ ] a\n- [ ] b\n- [ ] c' });
    await Promise.all([a.setCheck(id, 3, true), a.setCheck(id, 11, true), a.setCheck(id, 19, true), a.setCheck(id, 0, true)]);
    expect((await a.note(id))!.body).toBe('- [x] a\n- [x] b\n- [x] c');
  });
  it('una domanda spostata porta con sé la nota', async () => {
    const a = await make(), s = a.study, { t: [x, y] } = await course(a, 'C', ['1', '2']), n = await a.createNote({ body: 'testo' });
    const q = await s.addQuestion({ note_id: n, topic_id: x!, prompt: 'p', answer: 'r' }); await s.updateQuestion(q, { topic_id: y! });
    expect((await s.topicQuestions(y!)).map((z) => z.id)).toEqual([q]); expect((await s.plan()).fresh).toBe(1);
  });
  it('nota in due argomenti: le domande seguono quello vivo', async () => {
    const a = await make(), s = a.study, p = await course(a, 'P', ['1']), r = await course(a, 'R', ['2']), n = await a.createNote({ body: 'a? :: b\nc? :: d' });
    await s.putNotes(p.t[0]!, [n]); await s.putNotes(r.t[0]!, [n]); expect((await s.plan()).fresh).toBe(2);
    await s.takeNote(p.t[0]!, n); expect((await s.plan()).fresh).toBe(2); expect(await s.topicQuestions(r.t[0]!)).toHaveLength(2);
    await s.putNotes(p.t[0]!, [n]); await s.updateCourse(r.id, { archived: 1 }); await a.updateNote(n, { body: 'a? :: b\nc? :: d\ne? :: f' }); expect((await s.plan()).fresh).toBe(3);
    await s.updateCourse(r.id, { archived: 0 }); await s.removeTopic(p.t[0]!); expect((await s.plan()).fresh).toBe(3);
    await s.removeCourse(r.id); expect((await s.plan()).fresh).toBe(0); expect((await s.removedCourses()).map((c) => c.id)).toEqual([r.id]); await s.restoreCourse(r.id); expect((await s.plan()).fresh).toBe(3);
  });
  it('due salvataggi insieme non lasciano domande doppie', async () => {
    const a = await make(), s = a.study, { t } = await course(a, 'C', ['1']), n = await a.createNote({ body: 'x' }); await s.putNotes(t[0]!, [n]);
    await Promise.all([a.updateNote(n, { body: 'x\n\nuna? :: sì' }), a.updateNote(n, { body: 'x\n\naltra? :: no' })]); expect((await s.questionsOf(n)).map((q) => q.prompt)).toEqual(['altra?']);
  });
  it('la cronologia resta anche dopo centinaia di voti', async () => {
    const a = await make(), s = a.study, { t } = await course(a, 'C', ['1']), n = await a.createNote({ body: 'a? :: b' }); await s.putNotes(t[0]!, [n]); const [q] = await s.questionsOf(n);
    await a.store.mutate(Array.from({ length: 210 }, () => ({ entity: 'reviews' as const, patch: { question_id: q!.id, note_id: n, rating: 3, mode: 'review' } })));
    const h = await a.history(n); expect(h.some((e) => e.entity === 'notes' && e.op === 'create')).toBe(true); expect(h.some((e) => e.entity === 'reviews')).toBe(false);
  });
  it('orologio tornato indietro: il ripasso funziona lo stesso', () => {
    const now = Date.now(), m = { question_id: 'q', due: now + 9e8, stability: 5, difficulty: 5, state: 2, steps: 0, reps: 3, lapses: 0, days: 5, last_at: now + 5 * 864e5 };
    expect(preview(m, now)[3]).toBeGreaterThan(now);
  });
  it('nomi di immagini illeggibili non fermano l’importazione', async () => {
    const a = await make(), src = (x: string) => { const b = strToU8(x); return { size: b.length, read: async (o: number, n: number) => b.slice(o, o + n) }; };
    const p = await planImport(a, [{ name: 'a.md', source: src('![[Sconto 50%.png]] ![x](100%.png) ![x](a%zz.png) ![x](//) ![x](http://[)') }]); expect(p.plan.items).toHaveLength(1);
  });
  it('due telefoni che cambiano la stessa nota arrivano alle stesse domande; i titoli privati non partono', async () => {
    const log: ChangeEvent[] = [], ok = (v: unknown) => ({ status: 200, url: '', type: '', bytes: new TextEncoder().encode(JSON.stringify(v)) });
    const http = async (url: string, o?: { body?: Uint8Array }) => {
      const after = Number(/after=(\d+)/.exec(url)?.[1]);
      if (url.includes('/sync/pull')) return ok(after < log.length ? { events: log.slice(after), next: log.length } : { events: [], next: null });
      if (url.endsWith('/sync/push')) log.push(...JSON.parse(new TextDecoder().decode(o!.body)));
      return ok([]);
    };
    const phone = async () => { const a = await make(), sync = new Sync(a, { has: async () => false } as never, async () => new Remote(http as never, 'http://x', 'k')); await sync.enable('http://x'); return { a, sync }; };
    const [p, q] = [await phone(), await phone()], { t } = await course(p.a, 'C', ['1', 'Diagnosi segreta']), n = await p.a.createNote({ body: 'base? :: sì' }), hid = await p.a.createNote({ body: 'Diagnosi segreta', private: true });
    await p.a.study.putNotes(t[0]!, [n]); await p.a.study.putNotes(t[1]!, [hid]); await p.sync.run(); await q.sync.run(); expect(JSON.stringify(log)).not.toContain('Diagnosi');
    await p.a.updateNote(n, { body: 'base? :: sì\nsolo a? :: a' }); await q.a.updateNote(n, { body: 'base? :: sì\nsolo b? :: b' });
    for (let i = 0; i < 3; i++) { await p.sync.run(); await q.sync.run(); }
    const seen = async (x: Archive) => (await x.study.questionsOf(n)).map((z) => z.prompt).sort(); expect((await p.a.note(n))!.body).toBe((await q.a.note(n))!.body); expect(await seen(p.a)).toEqual(await seen(q.a)); expect(await seen(p.a)).toHaveLength(2);
    const size = (await events(p.a)).length; await p.sync.run(); await q.sync.run(); await p.sync.run(); expect((await events(p.a)).length).toBe(size);
  });
});
