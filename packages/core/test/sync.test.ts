import { describe, expect, it } from 'vitest';
import { Archive, parseEvent, seedDemo, type ChangeEvent } from '../src/index.ts';
import { NodeDriver } from './node-driver.ts';

const T = ['notes', 'attachments', 'derived', 'categories', 'tags', 'links', 'suggestions', 'events', 'clocks', 'dirty'];
const dump = async (a: Archive) => Object.fromEntries(await Promise.all([...T, 'conflicts'].map(async (t) => [t, (await a.db.query<Record<string, unknown>>(`SELECT * FROM ${t}`)).map(({ rid: _r, seq: _s, synced: _y, ...x }) => { if (t === 'conflicts') { delete x.id; delete x.at; } return JSON.stringify(x); }).sort()])));
const events = async (a: Archive) => (await a.db.query<never>(`SELECT * FROM events ORDER BY seq`)).map((r) => { const { seq: _s, synced: _y, ...e } = parseEvent(r) as ChangeEvent & { seq?: number; synced?: number }; return e as ChangeEvent; });

describe('modifiche arrivate a blocchi', () => {
  it('danno lo stesso archivio di quelle arrivate una alla volta, anche con conflitti ed eliminazioni', async () => {
    const src = await Archive.open(new NodeDriver());
    await seedDemo(src, 60);
    const ids = (await src.list({}, 60)).map((n) => n.id);
    for (const [i, id] of ids.entries()) if (i % 3 === 0) { await src.updateNote(id, { body: `riscritta ${i}` }); await src.updateNote(id, { body: `riscritta ancora ${i}`, tags: ['b'] } as never); }
    await src.trash([ids[1]!, ids[2]!]); await src.restore([ids[2]!]); await src.store.purge(ids[4]!);
    const first = await events(src);
    // Due archivi già divergenti su una nota comune.
    const [a, b] = [await Archive.open(new NodeDriver()), await Archive.open(new NodeDriver())];
    for (const x of [a, b]) for (const e of first.slice(0, 80)) await x.store.applyRemote(e);
    const mine = first.find((e) => e.entity === 'notes' && e.op === 'create')!.entity_id;
    await a.updateNote(mine, { body: 'scritta altrove' });
    for (const e of (await events(a)).slice(-1)) await b.store.applyRemote(e, 0);
    const all = [...first, ...first.slice(0, 30)];
    for (const e of all) await a.store.applyRemote(e);
    await b.store.applyMany(all);
    expect(await dump(b)).toEqual(await dump(a));
    expect((await b.db.query(`SELECT 1 FROM conflicts`)).length).toBeGreaterThan(0);
  });
  it('una modifica incoerente non blocca le altre', async () => {
    const src = await Archive.open(new NodeDriver()), id = await src.createNote({ body: 'buona' }), good = await events(src), to = await Archive.open(new NodeDriver());
    const bad = { ...good[0]!, id: 'x', entity: 'tags' as const, entity_id: 'y', patch: { note_id: null, name: null } } as never;
    await to.store.applyMany([bad, ...good]);
    expect((await to.note(id))!.body).toBe('buona');
  });
});
