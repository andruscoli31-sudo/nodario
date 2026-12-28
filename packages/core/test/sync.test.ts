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
describe('studio e sincronizzazione', () => {
  it('le domande di note private e i corsi di categorie private non partono', async () => {
    const { Sync, Remote } = await import('../src/index.ts'), sent: { entity: string; entity_id: string; patch: Record<string, unknown> }[] = [], ok = (v: unknown) => ({ status: 200, url: '', type: '', bytes: new TextEncoder().encode(JSON.stringify(v)) });
    const http = async (url: string, o?: { body?: string | Uint8Array }) => { if (url.includes('/sync/pull')) return ok({ events: [], next: null }); if (url.includes('/withheld') || url.includes('/missing')) return ok([]); if (url.endsWith('/sync/push')) sent.push(...JSON.parse(new TextDecoder().decode(o!.body as Uint8Array))); return ok({ ok: true }); };
    const a = await Archive.open(new NodeDriver()), s = a.study, secret = await a.createCategory({ name: 'Riservata', color: 'red', icon: 'tag', private: true });
    const [c1, c2] = [await s.createCourse({ name: 'Aperto', color: 'blue', icon: 'tag', topics: ['A'] }), await s.createCourse({ name: 'Chiuso', color: 'red', icon: 'tag', category_id: secret, topics: ['Nascosto'] })];
    const [t1, t2] = [(await s.topics(c1))[0]!.id, (await s.topics(c2))[0]!.id], open = await a.createNote({ body: 'uno :: visibile' }), hidden = await a.createNote({ body: 'due :: segreto', private: true }), inside = await a.createNote({ body: 'tre :: segreto', category_id: secret });
    await s.putNotes(t1, [open, hidden]); await s.putNotes(t2, [inside]); for (const n of [open, hidden, inside]) await s.grade((await s.questionsOf(n))[0]!, 3, { answer: n === open ? 'visibile' : 'segreto' });
    const sync = new Sync(a, { has: async () => false } as never, async () => new Remote(http as never, 'http://x', 'k')); await sync.enable('http://x'); await sync.run();
    const all = JSON.stringify(sent); expect(all).toContain('visibile'); for (const w of ['segreto', 'Chiuso', 'Nascosto', 'Riservata', hidden, inside]) expect(all).not.toContain(w);
    expect(sent.map((e) => e.entity)).toEqual(expect.arrayContaining(['courses', 'topics', 'topic_notes', 'questions', 'reviews'])); expect(await sync.pending()).toBe(0);
    // Un altro telefono riceve tutto e arriva alla stessa memoria.
    const b = await Archive.open(new NodeDriver()); await b.store.applyMany(sent as never); expect((await b.study.questionsOf(open))[0]!.memory).toEqual((await s.questionsOf(open))[0]!.memory);
  });
  it('le richieste all’AI viaggiano con le loro proposte, tranne quelle che toccano qualcosa di privato', async () => {
    const { Sync, Remote, planRequest, saveRequest, request, importReply, applyRequest, proposals, requests, gaps, WANT } = await import('../src/index.ts'), ok = (v: unknown) => ({ status: 200, url: '', type: '', bytes: new TextEncoder().encode(JSON.stringify(v)) });
    let sent: { entity: string; entity_id: string }[] = []; const forgot: string[] = [];
    const http = async (url: string, o?: { body?: string | Uint8Array }) => { if (url.includes('/sync/pull')) return ok({ events: [], next: null }); if (url.includes('/withheld')) return ok(forgot); if (url.includes('/missing')) return ok([]); if (url.endsWith('/sync/forget')) { forgot.push(...JSON.parse(String(o!.body))); return ok({ ok: true }); } if (url.endsWith('/sync/push')) sent.push(...JSON.parse(typeof o!.body === 'string' ? o!.body : new TextDecoder().decode(o!.body))); return ok({ ok: true }); };
    const a = await Archive.open(new NodeDriver()), s = a.study, cat = await a.createCategory({ name: 'Riservata', color: 'red', icon: 'tag', private: true }), c = await s.createCourse({ name: 'Aperto', color: 'blue', icon: 'tag', topics: ['Uno', 'Due'] }), [t1, t2] = (await s.topics(c)).map((x) => x.id) as [string, string];
    const n = await a.createNote({ body: 'Il router sceglie la strada.' }), hush = await a.createNote({ body: 'zitto', private: true }); await s.putNotes(t1, [n]); await s.putNotes(t2, [hush, n]);
    const make = async (id: string, o: object) => { await saveRequest(a, { id, kind: 'gaps', course: c, payload: await planRequest(a, { course: c, kind: 'gaps', want: WANT, ...o } as never), ...('kind' in o ? { kind: o.kind as never } : {}) }); return (await request(a, id))!.code; };
    const code = await make('11111111-a', { gaps: (await gaps(a, c)).open.slice(0, 1) }); await importReply(a, '11111111-a', JSON.stringify({ format: 'nodario/studio@1', request: code, block: 1, notes: [{ topic: 'A1', title: 'Arrivata', text: 'Testo arrivato' }], questions: [{ topic: 'A1', note: 'N1', kind: 'open', prompt: 'Che cosa sceglie?', answer: 'La strada', quote: 'sceglie la strada' }] })); await applyRequest(a, '11111111-a');
    await make('22222222-b', { kind: 'explain', topic: t2, text: 'mia spiegazione riservata' });
    const sync = new Sync(a, { has: async () => false } as never, async () => new Remote(http as never, 'http://x', 'k')); await sync.enable('http://x'); await sync.run(); const all = JSON.stringify(sent);
    expect(all).toContain('11111111-a'); expect(all).toContain('Testo arrivato'); expect(all).not.toMatch(/mia spiegazione|22222222/); expect(await sync.pending()).toBe(0);
    const b = await Archive.open(new NodeDriver()); await b.store.applyMany(sent as never); expect(await proposals(b, '11111111-a')).toEqual(await proposals(a, '11111111-a')); expect(await requests(b)).toHaveLength(1); expect((await b.study.topicQuestions(t1)).map((q) => q.verify)).toEqual([1]);
    // La nota diventa privata: la richiesta che la citava si ritira anche dal server.
    await a.updateNote(n, { private: true }); sent = []; await sync.run(); expect(forgot).toEqual(expect.arrayContaining([n, 'req:11111111-a'])); expect(JSON.stringify(sent)).not.toMatch(/11111111-a|Testo arrivato"/);
    await a.updateNote(n, { private: false }); await s.updateCourse(c, { category_id: cat }); sent = []; await sync.run(); expect(JSON.stringify(sent)).not.toContain('Testo arrivato","'); expect(await sync.pending()).toBe(0);
  });
  it('il laboratorio viaggia, tranne ciò che nasce da qualcosa di privato', async () => {
    const { Sync, Remote, addLab, addProject, steps, updateStep, labs } = await import('../src/index.ts'), ok = (v: unknown) => ({ status: 200, url: '', type: '', bytes: new TextEncoder().encode(JSON.stringify(v)) });
    let sent: { entity: string }[] = []; const forgot: string[] = [];
    const http = async (url: string, o?: { body?: string | Uint8Array }) => { if (url.includes('/sync/pull')) return ok({ events: [], next: null }); if (url.includes('/withheld')) return ok(forgot); if (url.includes('/missing')) return ok([]); if (url.endsWith('/sync/forget')) { forgot.push(...JSON.parse(String(o!.body))); return ok({ ok: true }); } if (url.endsWith('/sync/push')) sent.push(...JSON.parse(typeof o!.body === 'string' ? o!.body : new TextDecoder().decode(o!.body))); return ok({ ok: true }); };
    const a = await Archive.open(new NodeDriver()), s = a.study, cat = await a.createCategory({ name: 'Riservata', color: 'red', icon: 'tag', private: true });
    const c = await s.createCourse({ name: 'Aperto', color: 'blue', icon: 'tag', topics: ['Uno', 'Due'] }), shut = await s.createCourse({ name: 'Chiuso', color: 'red', icon: 'tag', category_id: cat }), [t1, t2] = (await s.topics(c)).map((x) => x.id) as [string, string];
    const n = await a.createNote({ body: 'Il router sceglie.' }), hush = await a.createNote({ body: 'zitto', private: true }); await s.putNotes(t1, [n]); await s.putNotes(t2, [hush]);
    await addLab(a, { kind: 'code', title: 'Aperto uno', lang: 'python', body: 'print("visibile")', topic_id: t1, from_note: n }); const p = await addProject(a, { title: 'Progetto aperto', goal: '', steps: [{ text: 'Passo aperto' }], course_id: c });
    await addLab(a, { kind: 'code', title: 'x', lang: 'python', body: 'segreto 1', from_note: hush }); await addLab(a, { kind: 'tool', title: 'x', body: 'segreto 2', course_id: shut }); await addProject(a, { title: 'segreto 3', goal: '', steps: [{ text: 'segreto 4' }], topic_id: t2 });
    const sync = new Sync(a, { has: async () => false } as never, async () => new Remote(http as never, 'http://x', 'k')); await sync.enable('http://x'); await sync.run(); const all = JSON.stringify(sent);
    for (const w of ['visibile', 'Progetto aperto', 'Passo aperto']) expect(all).toContain(w); expect(all).not.toContain('segreto'); expect(await sync.pending()).toBe(0);
    const b = await Archive.open(new NodeDriver()); await b.store.applyMany(sent as never); expect((await labs(b)).map((x) => x.title).sort()).toEqual(['Aperto uno', 'Progetto aperto']);
    // Il corso diventa privato: progetto e passi si ritirano, e ciò che si scrive dopo non parte più.
    await s.updateCourse(c, { category_id: cat }); await updateStep(a, (await steps(a, p))[0]!.id, { note: 'appunto segreto' }); sent = []; await sync.run(); expect(forgot).toContain(`lab:${p}`); expect(JSON.stringify(sent)).not.toContain('segreto');
  });  it('nel laboratorio il privato resta privato: nota eliminata per sempre, codice di un passo', async () => {
    const { labHidden, addLab, addProject, steps, updateLab } = await import('../src/index.ts'), a = await Archive.open(new NodeDriver()), s = a.study, cat = await a.createCategory({ name: 'Riservata', color: 'red', icon: 'tag', private: true });
    const shut = await s.createCourse({ name: 'Chiuso', color: 'red', icon: 'tag', category_id: cat }), hush = await a.createNote({ body: 'zitto', private: true }), free = await a.createNote({ body: 'aperta' });
    const x = await addLab(a, { kind: 'code', title: 'x', body: 'segreto', from_note: hush, extra: { input: '3' } }), y = await addLab(a, { kind: 'code', title: 'y', body: 'libero', from_note: free });
    await a.trash([hush, free]); expect(await a.emptyTrash()).toBe(2); expect(await a.note(hush)).toBeUndefined(); expect([await labHidden(a, x), await labHidden(a, y)]).toEqual([true, false]);
    const p = await addProject(a, { title: 'P', goal: '', steps: [{ text: 'uno' }] }), z = await addLab(a, { kind: 'code', title: 'z', body: 'del passo', extra: { step: (await steps(a, p))[0]!.id } }); expect(await labHidden(a, z)).toBe(false);
    await updateLab(a, p, { course_id: shut }); expect([await labHidden(a, p), await labHidden(a, z)]).toEqual([true, true]);
  });
});
