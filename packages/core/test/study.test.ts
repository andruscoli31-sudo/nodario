import { describe, expect, it } from 'vitest';
import { Archive, dayEnd, dayStart, inlineQuestions, maskCode, mix, nameKey, noteLinks, parseMarkdown, plain, preview, replay, sourceMap, type Vote } from '../src/index.ts';
import { NodeDriver } from './node-driver.ts';

const DAY = 86_400_000;
const at = (s: string) => new Date(s).getTime();
async function start(when = '2026-03-02T10:00:00') {
  const t = { now: at(when) }, a = await Archive.open(new NodeDriver(), () => (t.now += 1));
  const course = await a.study.createCourse({ name: 'Reti', color: 'blue', icon: 'code', goal: 'capire Internet', topics: ['Strati', 'Indirizzi'] });
  const [t1, t2] = (await a.study.topics(course)).map((x) => x.id) as [string, string];
  return { a, t, course, t1, t2, s: a.study };
}

describe('testo formattato', () => {
  it('riconosce le domande scritte e non il codice', () => {
    const b = '- [ ] Che cos’è TCP? :: un protocollo\nstd::vector v\n`a :: b`\n```\nx :: y\n```\nchi usa `::` :: C++\na[::2] ::\n| a :: b | c |\n  2) Porta 80 :: `http`';
    expect(inlineQuestions(b).map((q) => [q.prompt, q.answer])).toEqual([['Che cos’è TCP?', 'un protocollo'], ['chi usa `::`', 'C++'], ['Porta 80', '`http`']]);
    expect(maskCode(b).length).toBe(b.length);
  });
  it('trova i collegamenti, anche quelli di altre app', () => {
    expect(noteLinks('vedi [[Rete Ferroviaria|la rete]] e ![[foto.png]], [x](Cartella/Nota%20uno%20' + 'a'.repeat(32) + '.md) `[[no]]`').map((l) => nameKey(l.target))).toEqual(['rete ferroviaria', 'nota uno']);
    expect(nameKey('Però: Così')).toBe('pero cosi');
  });
  it('le note vecchie non cambiano aspetto per caso', () => {
    const kinds = (s: string) => parseMarkdown(s).children.map((c) => c.type);
    expect(kinds('testo\n---')).toEqual(['paragraph', 'thematicBreak']);
    expect(kinds('    rientrato')).toEqual(['paragraph']);
    expect(kinds('<b>ciao</b>')).toEqual(['paragraph']);
    expect(kinds('#cina')).toEqual(['paragraph']);
    expect(kinds('| a | b |\n|---|---|\n| 1 | 2 |')).toEqual(['table']);
  });
  it('sa dove sta nell’originale ogni carattere mostrato', () => {
    const src = '> a \\* b\n>   c', p = parseMarkdown(src).children[0]! as never as { children: { children: { value: string; position: { start: { offset: number }; end: { offset: number } } }[] }[] };
    const tx = p.children[0]!.children[0]!, m = sourceMap(tx.value, src, tx.position.start.offset, tx.position.end.offset)!;
    for (let i = 0; i < tx.value.length; i++) expect(src[m[i]!]).toBe(tx.value[i]);
  });
  it('anteprime e titoli senza segni', () => { expect(plain('---\na: b\n---\n# **Uno** [[x|due]]\n- [ ] *tre* `q`\n```js\nz\n```').trim()).toBe('Uno due\ntre q\n\nz'); });
});

describe('corsi e domande', () => {
  it('una nota qualunque non diventa mai materiale di studio', async () => {
    const { a, s, t1 } = await start(), id = await a.createNote({ body: 'capitale :: Roma' });
    expect(await s.questionsOf(id)).toEqual([]);
    await s.putNotes(t1, [id]);
    expect((await s.questionsOf(id)).map((q) => [q.prompt, q.topic])).toEqual([['capitale', 'Strati']]);
    expect((await s.plan()).fresh).toBe(1);
  });
  it('le domande nel testo tengono la loro storia quando il testo cambia', async () => {
    const { a, s, t1 } = await start(), id = await a.createNote({ body: 'Titolo\nche cosa fa il TCP :: consegna in ordine\naltro :: due' });
    await s.putNotes(t1, [id]);
    const q = (await s.questionsOf(id))[0]!;
    await s.grade(q, 3);
    await a.updateNote(id, { body: 'Titolo\nnuova riga\nche cosa fa il TCP? :: consegna tutto in ordine' });
    const now = await s.questionsOf(id);
    expect(now).toHaveLength(1);
    expect(now[0]).toMatchObject({ id: q.id, answer: 'consegna tutto in ordine', memory: { reps: 1 } });
    // L'annullamento dalla cronologia riporta anche le domande.
    const e = (await a.history(id)).find((x) => x.entity === 'notes' && x.op === 'update')!;
    await a.undo(e.id);
    expect((await s.questionsOf(id)).map((x) => x.answer).sort()).toEqual(['consegna in ordine', 'due']);
  });
  it('se il passaggio cambia la domanda è da controllare, se torna com’era no', async () => {
    const { a, s, t1 } = await start(), body = 'Strati\nOgni strato parla solo con i vicini.\nFine', id = await a.createNote({ body });
    const i = body.indexOf('parla'), q = await s.addQuestion({ note_id: id, topic_id: t1, prompt: 'Con chi parla uno strato?', answer: 'con i vicini', range: [i, i + 23] });
    await a.updateNote(id, { body: 'Premessa\n' + body });
    expect(await s.stale()).toBe(0);
    expect((await s.question(q))!.passage).toMatchObject({ state: 'exact' });
    await a.updateNote(id, { body: body.replace('solo con i vicini', 'anche con quelli lontani') });
    expect((await s.toCheck()).map((x) => [x.id, x.stale])).toEqual([[q, 'changed']]);
    await s.confirm(q);
    expect(await s.stale()).toBe(0);
    expect((await s.question(q))!.passage!.quote).toContain('lontani');
    await a.updateNote(id, { body: 'tutto diverso' }); expect((await s.question(q))!.stale).toBe('lost');
    await a.updateNote(id, { body: body.replace('solo con i vicini', 'anche con quelli lontani') }); expect((await s.question(q))!.stale).toBeNull();
  });
  it('cestinare, spostare e togliere mette le domande in attesa senza perderle', async () => {
    const { a, s, t1, t2, course } = await start(), id = await a.createNote({ body: 'uno :: 1' });
    await s.putNotes(t1, [id]);
    const n = async () => (await s.plan()).fresh;
    await a.trash([id]); expect(await n()).toBe(0); await a.restore([id]); expect(await n()).toBe(1);
    await s.takeNote(t1, id); expect(await n()).toBe(0);
    await s.putNotes(t2, [id]); expect(await n()).toBe(1); expect((await s.questionsOf(id))[0]!.topic).toBe('Indirizzi');
    await s.removeCourse(course); expect(await n()).toBe(0); expect(await s.courses()).toEqual([]); await s.restoreCourse(course); expect(await n()).toBe(1);
    await s.updateCourse(course, { archived: 1 }); expect(await n()).toBe(0);
    await a.store.purge(id); expect(await a.db.query(`SELECT * FROM questions`)).toEqual([]); expect(await a.db.query(`SELECT * FROM topic_notes`)).toEqual([]);
  });
  it('un agente e l’AI non possono creare domande né corsi', async () => {
    const { a, t1 } = await start();
    for (const kind of ['ai', 'agent'] as const) await expect(a.store.mutate([{ entity: 'questions', patch: { topic_id: t1, prompt: 'x' } }], { kind, id: 'x' })).rejects.toThrow('propone');
  });
  it('gli stati degli argomenti', async () => {
    const { a, t, s, t1, course } = await start(), id = await a.createNote({ body: 'uno :: 1\ndue :: 2' });
    const state = async () => (await s.topics(course))[0]!.state;
    expect(await state()).toBe('none');
    await s.putNotes(t1, [id]); expect(await state()).toBe('learning');
    for (let i = 0; i < 4; i++) { for (const q of await s.questionsOf(id)) await s.grade(q, 3); t.now = Math.max(...(await s.questionsOf(id)).map((q) => q.memory!.due)); }
    t.now -= DAY; expect(await state()).toBe('solid');
    expect((await s.courses())[0]).toMatchObject({ solid: 1, topics: 2, questions: 2 });
    t.now += 700 * DAY; expect(await state()).toBe('slipping');
  });
});

describe('ripasso', () => {
  it('i quattro voti hanno distanze crescenti e «Non la sapevo» torna subito', () => {
    const now = at('2026-03-02T10:00:00'), p = preview(null, now);
    expect(p[1] - now).toBe(600_000); expect(p[3]).toBeGreaterThan(now + DAY); expect(p[1]).toBeLessThan(p[2]); expect(p[2]).toBeLessThan(p[3]); expect(p[3]).toBeLessThan(p[4]);
  });
  it('annullare un voto riporta la domanda com’era', async () => {
    const { a, s, t1 } = await start(), id = await a.createNote({ body: 'uno :: 1' }); await s.putNotes(t1, [id]);
    const q = (await s.questionsOf(id))[0]!; await s.grade(q, 3); const before = (await s.question(q.id))!.memory;
    const g = await s.grade(q, 1, { answer: 'boh', ms: 1200 }); expect(g.memory.reps).toBe(2);
    await s.ungrade(g.review); expect((await s.question(q.id))!.memory).toEqual(before); expect((await a.db.query(`SELECT * FROM reviews`)).length).toBe(2);
  });
  it('la giornata comincia alle 4', () => {
    expect(new Date(dayStart(at('2026-03-02T02:00:00'))).getDate()).toBe(1); expect(dayEnd(at('2026-03-02T02:00:00'))).toBe(at('2026-03-02T04:00:00')); expect(dayEnd(at('2026-03-02T05:00:00'))).toBe(at('2026-03-03T04:00:00'));
  });
  it('mescola gli argomenti', () => {
    const l = mix(['a', 'a', 'a', 'b', 'b', 'c'].map((topic_id, i) => ({ topic_id, i }))).map((x) => x.topic_id);
    expect(l.every((x, i) => i === 0 || x !== l[i - 1])).toBe(true);
  });
  it('dopo tre settimane di assenza propone la misura di sempre, non una valanga', async () => {
    const { a, t, s, t1, t2 } = await start(), mk = async (topic: string, k: string) => { const id = await a.createNote({ body: Array.from({ length: 30 }, (_, i) => `${k}${i} :: ${i}`).join('\n') }); await s.putNotes(topic, [id]); };
    await mk(t1, 'a'); await mk(t2, 'b');
    let p = await s.plan(); expect(p).toMatchObject({ due: 0, fresh: 60, right: 8, few: 5, many: 30, done: 0 });
    const first = await s.session(p.right); expect(first).toHaveLength(8);
    for (const q of await s.session(60)) await s.grade(q, 3);
    p = await s.plan(); expect(p).toMatchObject({ done: 60, right: 0, few: 0, ahead: 60 });
    expect(await s.session(10, { ahead: true })).toHaveLength(10);
    t.now += 21 * DAY; p = await s.plan(); expect(p.due).toBe(60); expect(p.right).toBe(15); expect(p.few).toBe(5);
    const l = await s.session(p.right); expect(l.every((q, i) => i === 0 || q.topic_id !== l[i - 1]!.topic_id)).toBe(true);
    await s.setDaily(40); expect((await s.plan()).right).toBe(40);
  });
  it('due telefoni con gli stessi voti hanno la stessa memoria', async () => {
    const votes = ([3, 1, 2, 4, 3] as Vote[]).map((rating, i) => ({ rating, at: at('2026-03-02T10:00:00') + i * 3 * DAY }));
    expect(replay('x', votes)).toEqual(replay('x', structuredClone(votes)));
  });
});

describe('collegamenti nel testo', () => {
  it('portano alla nota anche dopo averla rinominata, e la nota sa chi la cita', async () => {
    const a = await Archive.open(new NodeDriver()), n = await a.createNote({ title: 'Rete Ferroviaria', body: 'testo' }), c = await a.createNote({ body: 'Appunti\n- vedi [[rete ferroviaria]] domani' });
    expect((await a.resolveNames(['Rete ferroviaria', 'mai vista'])).get('Rete ferroviaria')).toBe(n);
    expect((await a.citedBy(n)).map((x) => [x.card.id, x.line])).toEqual([[c, 'vedi rete ferroviaria domani']]);
    await a.updateNote(n, { title: 'Ferrovie' });
    expect((await a.resolveNames(['Rete ferroviaria'])).size).toBe(1); expect(await a.citedBy(n)).toHaveLength(1); expect(await a.list({ isolated: true })).toHaveLength(0);
    // Una nota che oggi si chiama davvero così ha la precedenza.
    const real = await a.createNote({ title: 'Rete ferroviaria', body: '' }); expect((await a.resolveNames(['Rete ferroviaria'])).get('Rete ferroviaria')).toBe(real); expect(await a.citedBy(n)).toHaveLength(0);
    expect((await a.titles('ferr'))[0]!.id).toBe(n); expect((await a.titles('')).length).toBe(3);
  });
});
