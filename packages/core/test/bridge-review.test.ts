// Casi trovati rileggendo il ponte con l'AI: ognuno faceva danni prima di essere corretto.
import { describe, expect, it } from 'vitest';
import { Archive, applyRequest, closeRequest, editProposal, fixPrompt, gaps, hiddenTopics, importReply, markFixing, planRequest, promptOf, proposals, readExtra, readReply, Remote, request, saveRequest, Sync, undoRequest, uuid, WANT, type Plan0 } from '../src/index.ts';
import { NodeDriver } from './node-driver.ts';

const LONG = 'Il router collega reti diverse e sceglie la strada di ogni pacchetto guardando la tabella di instradamento. Se la strada cade, ne trova un’altra senza fermare chi sta usando la rete.';
async function start(names = ['Reti', 'File']) {
  let now = new Date('2026-03-02T10:00:00').getTime();
  const a = await Archive.open(new NodeDriver(), () => (now += 1)), s = a.study, course = await s.createCourse({ name: 'Informatica', color: 'blue', icon: 'code', topics: names }), ids = (await s.topics(course)).map((x) => x.id);
  const router = await a.createNote({ title: 'Router', body: LONG }); await s.putNotes(ids[0]!, [router]);
  const send = async (o: Partial<Plan0>, keys: string[] = []) => {
    const id = uuid(), kind = o.kind ?? 'gaps', open = (await gaps(a, course)).open, p = await planRequest(a, { course, kind, want: WANT, ...o, gaps: open.filter((g) => keys.includes(g.key)) } as Plan0);
    await saveRequest(a, { id, kind, course: kind === 'grade' ? null : course, payload: p }); return { id, p, code: (await request(a, id))!.code, text: async (n = 0) => promptOf(a, (await request(a, id))!, n), fix: async () => fixPrompt(a, (await request(a, id))!) };
  };
  return { a, s, course, ids, router, send, no: `no_questions:${ids[0]}` };
}
const reply = (code: string, o: object, block = 1) => JSON.stringify({ format: 'nodario/studio@1', request: code, block, ...o });
const Q = (n: number, o: object = {}) => ({ topic: 'A1', note: 'N1', kind: 'open', prompt: `Perché ${n}?`, answer: `sì ${n}`, why: 'w', quote: 'sceglie la strada di ogni pacchetto', ...o });

describe('incollare', () => {
  it('il prompt incollato per sbaglio non è una risposta, in nessuna lingua e in nessun tipo di richiesta', async () => {
    const { a, ids, send, no } = await start();
    for (const lang of ['it', 'en', 'zh'] as const) for (const o of [{}, { kind: 'explain', topic: ids[0], text: 'Il mio testo' }, { kind: 'check', topic: ids[0] }] as Partial<Plan0>[]) {
      const r = await send({ want: { ...WANT, lang }, ...o }, [no, `no_notes:${ids[1]}`]); expect(await importReply(a, r.id, await r.text())).toMatchObject({ status: 'prompt' });
      expect(await proposals(a, r.id)).toEqual([]); expect((await request(a, r.id))!.payload.rounds[0]!.state).toBe('todo');
    }
    // Tutta la conversazione, prompt compreso: resta solo la risposta.
    const r = await send({}, [no]); expect(await importReply(a, r.id, `${await r.text()}\n\nEcco:\n${reply(r.code, { questions: [Q(1)] })}`)).toMatchObject({ status: 'ok', added: 1, bad: 0 });
    // Anche la richiesta di correzione, e gli errori da correggere restano.
    await importReply(a, r.id, reply(r.code, { questions: [Q(2, { kind: 'choice' })] })); expect(await importReply(a, r.id, await r.fix())).toMatchObject({ status: 'prompt' }); expect((await request(a, r.id))!.payload.bad).toHaveLength(1);
  });
  it('gli errori di un giro restano quando arriva la risposta di un altro', async () => {
    const { a, s, ids, send } = await start(), n = await a.createNote({ title: 'Lunga', body: Array.from({ length: 160 }, (_, i) => `Par ${i}: ${LONG}`).join('\n\n') }); await s.putNotes(ids[1]!, [n]);
    const r = await send({}, [`no_questions:${ids[1]}`]); expect(r.p.rounds.length).toBeGreaterThan(1);
    await importReply(a, r.id, reply(r.code, { questions: [Q(1, { kind: 'choice' })] })); await markFixing(a, r.id); await importReply(a, r.id, reply(r.code, { questions: [Q(2), Q(3)] }, 2).slice(0, -20));
    const q = (await request(a, r.id))!; expect(q.payload.bad).toHaveLength(1); expect(q.payload.cut).toBe(1); expect(await r.fix()).not.toMatch(/interrott/); expect(await r.fix()).toMatch(/"block": 1/);
    await markFixing(a, r.id); await importReply(a, r.id, JSON.stringify({ questions: [Q(1, { kind: 'choice', wrong: ['a', 'b'] })] })); expect((await request(a, r.id))!.payload).toMatchObject({ bad: [], cut: 1 }); expect(await r.fix()).toMatch(/"block": 2/);
  });
  it('un testo scritto apposta non blocca la lettura', () => {
    const quick = (x: string) => { const t = performance.now(); readReply(x); expect(performance.now() - t).toBeLessThan(10_000); }; // prima erano minuti
    quick('{x:'.repeat(600_000)); quick(`{"questions":[{"a" "b" }${' '.repeat(1_000_000)}x`); quick(`{"questions":[${'{"prompt":"x" "y",'.repeat(50_000)}`); quick(`{"questions":[{"a" "b" ${`}${' '.repeat(5000)}`.repeat(300)}`);
    const items = Array.from({ length: 3000 }, (_, i) => `{"kind":"open","prompt":"Che cos'è un "router" ${i}?","answer":"Una ${i}"}`); expect(readReply(`{"questions":[${items.join(',')}]}`).items).toHaveLength(3000);
  });
});
describe('privato', () => {
  it('un argomento che porta il titolo di una nota privata resta fuori, anche tagliato o formattato', async () => {
    const long = `Lettera a una persona cara ${'molto '.repeat(14)}lontana`;
    for (const [name, note] of [['Una prima riga', { body: '**Una prima riga**\n\naltro' }], [long.slice(0, 80), { title: long, body: 'x' }], ['Visita', { title: 'D', body: 'a\n\n## **Visita**  \n\nb' }], ['Visita', { title: 'D', body: 'a\n\n### Visita ###\n\nb' }]] as const) {
      const { a, s, course, ids } = await start([name.trim(), 'File']); await s.putNotes(ids[0]!, [await a.createNote({ ...note, private: true })]); expect((await hiddenTopics(a, course)).has(ids[0]!), name).toBe(true);
    }
    const { a, s, course, ids } = await start(); await s.putNotes(ids[0]!, [await a.createNote({ title: 'D', body: 'Parlo di reti e basta', private: true })]); expect((await hiddenTopics(a, course)).size).toBe(0);
  });
  it('ciò che diventa privato dopo la richiesta non esce più da nessuna parte', async () => {
    const w = await start(), { a, s, ids, router } = w, r = await w.send({}, [w.no]); await importReply(a, r.id, reply(r.code, { questions: [Q(1, { kind: 'choice', quote: 'tabella di instradamento' }), Q(2)] }).slice(0, -3));
    const part = (x: string) => `## ${x}\n${x} ha un ruolo: ${LONG}`, app = await a.createNote({ title: 'Apparati', body: [part('Switch'), part('Diagnosi'), part('Gateway')].join('\n\n') }); await s.putNotes(ids[1]!, [app]); await s.addQuestion({ note_id: app, topic_id: ids[1]!, prompt: 'Lo switch?', answer: 'switch' });
    const f = await w.send({}, [`parts:${ids[1]}`]); expect(await f.text()).toContain('Diagnosi');
    const e = await w.send({ kind: 'explain', topic: ids[0], text: 'MIO RACCONTO' }), q = await s.addQuestion({ note_id: router, topic_id: ids[0]!, prompt: 'D', answer: 'x' }), [rv] = await a.store.mutate([{ entity: 'reviews', patch: { question_id: q, note_id: router, rating: 3, answer: 'MIA RISPOSTA', ms: 1, mode: 'review' } }]), g = await w.send({ kind: 'grade', course: null, reviews: [rv!] });
    expect(await r.fix()).toContain('tabella di instradamento'); expect(await g.text()).toContain('MIA RISPOSTA');
    const cat = await a.createCategory({ name: 'P', color: 'red', icon: 'tag', private: true }); await s.updateCourse(w.course, { category_id: cat }); expect(await g.text()).not.toContain('MIA RISPOSTA'); await expect(r.fix()).rejects.toThrow('PRIVATE_COURSE'); await s.updateCourse(w.course, { category_id: null });
    await a.updateNote(router, { private: true }); await a.updateNote(app, { private: true });
    const fix = await r.fix(); expect(fix).not.toContain('tabella di instradamento'); expect(fix).not.toContain('Perché 2'); expect(await f.text()).not.toContain('Diagnosi'); await expect(e.text()).rejects.toThrow('PRIVATE_COURSE');
  });
  it('spiegazioni e correzioni su una nota diventata privata non partono verso il server', async () => {
    const w = await start(), { a, s, ids, router } = w, qs: string[] = []; for (let i = 0; i < 3; i++) qs.push(await s.addQuestion({ note_id: router, topic_id: ids[0]!, prompt: `D${i}`, answer: 'x' }));
    await s.putNotes(ids[0]!, [await a.createNote({ title: 'Altra', body: LONG })]); const r = await w.send({}, [`no_why:${w.course}`]); await importReply(a, r.id, reply(r.code, { explanations: [{ question: 'D9', why: 'SEGRETO UNO' }, { question: 'D1', why: 'SEGRETO DUE' }] }));
    const [rv] = await a.store.mutate([{ entity: 'reviews', patch: { question_id: qs[0]!, note_id: router, rating: 3, answer: 'mia', ms: 1, mode: 'review' } }]), g = await w.send({ kind: 'grade', course: null, reviews: [rv!] }); await importReply(a, g.id, reply(g.code, { grades: [{ answer: 'R9', score: 0, good: 'SEGRETO TRE' }, { answer: 'R1', score: 0 }] }));
    await a.updateNote(router, { private: true });
    const sent: unknown[] = [], ok = (v: unknown) => ({ status: 200, url: '', type: '', bytes: new TextEncoder().encode(JSON.stringify(v)) });
    const http = async (url: string, o?: { body?: unknown }) => { if (url.includes('/sync/pull')) return ok({ events: [], next: null }); if (url.includes('/withheld') || url.includes('/missing')) return ok([]); if (url.endsWith('/sync/push')) sent.push(typeof o!.body === 'string' ? o!.body : new TextDecoder().decode(o!.body as Uint8Array)); return ok({ ok: true }); };
    const sync = new Sync(a, { has: async () => false } as never, async () => new Remote(http as never, 'http://x', 'k')); await sync.enable('http://x'); await sync.run();
    expect(sent.length).toBeGreaterThan(0); expect(sent.join()).not.toMatch(/SEGRETO/);
  });
});
describe('annullare', () => {
  it('rimettere dopo «Annulla tutto» fa rientrare solo ciò che era stato approvato', async () => {
    const w = await start(), { a, s, ids } = w, r = await w.send({}, [w.no]); await importReply(a, r.id, reply(r.code, { questions: [Q(1)] })); await applyRequest(a, r.id); await importReply(a, r.id, reply(r.code, { questions: [Q(2), Q(3)] }));
    const { ids: back } = await undoRequest(a, r.id); expect(await applyRequest(a, r.id, back)).toBe(1); expect((await s.topicQuestions(ids[0]!)).map((q) => q.prompt)).toEqual(['Perché 1?']); expect((await proposals(a, r.id)).filter((p) => p.status === 'pending')).toHaveLength(2);
  });
  it('se l’argomento non c’è più la proposta aspetta, e rientra quando torna', async () => {
    const w = await start(), { a, s, ids } = w, r = await w.send({}, [w.no]); await importReply(a, r.id, reply(r.code, { questions: [Q(1)] })); await a.store.mutate([{ entity: 'topics', id: ids[0]!, patch: { deleted_at: a.now() } }]);
    expect(await applyRequest(a, r.id)).toBe(0); expect((await proposals(a, r.id))[0]).toMatchObject({ status: 'pending', warn: ['gone'] }); await a.store.mutate([{ entity: 'topics', id: ids[0]!, patch: { deleted_at: null } }]); expect(await applyRequest(a, r.id)).toBe(1); expect(await s.topicQuestions(ids[0]!)).toHaveLength(1);
  });
  it('una nota arrivata con una mia etichetta o un mio collegamento resta; una appena arrivata no', async () => {
    for (const work of [null, 'tag', 'link', 'pin'] as const) {
      const w = await start(), { a, ids } = w, r = await w.send({}, [`no_notes:${ids[1]}`]); await importReply(a, r.id, reply(r.code, { notes: [{ topic: 'A1', title: 'F', text: 'Testo' }] })); await applyRequest(a, r.id); const id = `an-${(await proposals(a, r.id))[0]!.id}`;
      if (work === 'tag') await a.setTags(id, ['mio']); if (work === 'link') await a.link(w.router, id, {}); if (work === 'pin') await a.updateNote(id, { pinned: true });
      expect((await undoRequest(a, r.id)).kept, String(work)).toBe(work ? 1 : 0); expect(!!(await a.note(id))!.deleted_at).toBe(!work);
      if (!work) { await editProposal(a, (await proposals(a, r.id))[0]!.id, { title: 'Titolo mio' }); await applyRequest(a, r.id); expect((await a.note(id))!.title).toBe('Titolo mio'); }
    }
  });
  it('una nota che avevo tolto dall’argomento ne esce di nuovo, e la mia spiegazione resta mia', async () => {
    const w = await start(), { a, s, ids, router } = w, r = await w.send({}, [w.no]); await importReply(a, r.id, reply(r.code, { questions: [Q(1)] })); await s.takeNote(ids[0]!, router); await applyRequest(a, r.id); expect(await s.topicNotes(ids[0]!)).toHaveLength(1); await undoRequest(a, r.id); expect(await s.topicNotes(ids[0]!)).toHaveLength(0);
    await s.putNotes(ids[0]!, [router]); for (let i = 0; i < 3; i++) await s.addQuestion({ note_id: router, topic_id: ids[0]!, prompt: `D${i}`, answer: 'x' });
    const x = await w.send({}, [`no_why:${w.course}`]); await importReply(a, x.id, reply(x.code, { explanations: [{ question: 'D1', why: 'dell’AI' }] })); await applyRequest(a, x.id); const id = x.p.rounds[0]!.questions[0]!.id; expect((await s.question(id))!.verify).toBe(2);
    await s.updateQuestion(id, { draft: { kind: 'open', prompt: 'D', answer: 'x', extra: { note: 'mia' } } }); expect((await s.question(id))!.verify).toBeNull(); await undoRequest(a, x.id); expect(readExtra((await s.question(id))!.extra).note).toBe('mia');
  });
  it('accettare due volte insieme crea una domanda sola', async () => {
    const { a, s, ids, router } = await start(), id = (await a.suggest({ note_id: router, kind: 'question', payload: { kind: 'open', prompt: 'Che cosa fa?', value: 'Che cosa fa?', answer: 'Instrada' } }, { kind: 'agent', id: 'x' }))!;
    await Promise.all([a.accept(id), a.accept(id)]); expect(await s.topicQuestions(ids[0]!)).toHaveLength(1);
  });
  it('una richiesta lasciata perdere si può ancora riaprire incollando', async () => {
    const w = await start(), r = await w.send({}, [w.no]); await closeRequest(w.a, r.id); await importReply(w.a, r.id, reply(r.code, { questions: [Q(1)] })); expect((await request(w.a, r.id))!.status).toBe('open');
  });
});
