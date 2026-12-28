import { readFileSync } from 'node:fs';
import { createZstdCompress } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { Archive, compare, compose, dayStart, daysTo, deckNames, examQuestions, examResult, exams, exportCards, gapped, gapsOf, hardQuestions, htmlToMarkdown, imports, kindOf, mark, options, parseTable, planCards, progress, readExtra, reminders, runCards, saveExam, undoImport, ZipOut, type FileStore, type Question } from '../src/index.ts';
import { NodeDriver } from './node-driver.ts';

const DAY = 86_400_000, at = (s: string) => new Date(s).getTime();
async function start(when = '2026-03-02T10:00:00') {
  const t = { now: at(when) }, a = await Archive.open(new NodeDriver(), () => (t.now += 1)), s = a.study;
  const course = await s.createCourse({ name: 'Reti', color: 'blue', icon: 'code', topics: ['Strati', 'Indirizzi'] }), [t1, t2] = (await s.topics(course)).map((x) => x.id) as [string, string];
  const note = await a.createNote({ body: 'Il modello ha sette strati.' }), many = async (n: number, topic = t1) => { const ids: { id: string; note_id: string }[] = []; for (let i = 0; i < n; i++) ids.push({ note_id: note, id: await s.addQuestion({ note_id: note, topic_id: topic, prompt: `D${topic.slice(-3)} ${i}`, answer: `R${i}` }) }); return ids; };
  return { a, s, t, course, t1, t2, note, many };
}
function memory(): FileStore & { all: Map<string, Uint8Array> } {
  const all = new Map<string, Uint8Array>();
  return { all, has: async (s) => all.has(s), size: async (s) => all.get(s)!.length, read: async (s, o, n) => all.get(s)!.slice(o, o + n), write: async (c) => { const p: number[] = []; for await (const x of c) p.push(...x); const s = `f${p.length}`; all.set(s, new Uint8Array(p)); return s; } };
}
const src = (b: Uint8Array) => ({ size: b.length, read: async (o: number, n: number) => b.slice(o, o + n) });
const file = (name: string, text?: string) => ({ name, source: src(text === undefined ? new Uint8Array(readFileSync(new URL(`./mazzi/${name}`, import.meta.url))) : new TextEncoder().encode(text)) });
const q = (kind: string, answer: string, extra: object = {}) => ({ id: 'x', kind, answer, extra: JSON.stringify(extra) });

describe('tipi di domanda', () => {
  it('controlla le risposte brevi senza essere pignolo né distratto', () => {
    expect([compare(' il ROUTER. ', ['Il router']), compare('perche', ['perché']), compare('roter', ['router']), compare('ruoter', ['router']), compare('switch', ['router'])]).toEqual([1, 1, 0.5, 0.5, 0]);
    // Numeri e parole corte: un segno diverso è un'altra risposta.
    expect([compare('8081', ['8080']), compare('tcp', ['udp']), compare('', ['x']), compare('::', ['::'])]).toEqual([0, 0, 0, 1]);
    expect(mark(q('short', 'uno', { accept: ['1'] }), '1')).toEqual({ score: 1 });
  });
  it('spazi, scelta e ordine', () => {
    const text = 'Il {{router}} usa {{IP}}';
    expect([gapsOf(text), gapped(text), gapped('un {{solo}}')]).toEqual([['router', 'IP'], 'Il [1…] usa [2…]', 'un […]']);
    expect(mark(q('cloze', 'Il router usa IP', { text }), ['router', 'TCP'])).toEqual({ score: 0.5, parts: [1, 0] });
    const o = q('order', '1. a\n2. b\n3. c', { steps: ['a', 'b', 'c'] });
    expect(mark(o, ['a', 'b', 'c'])!.score).toBe(1);
    expect(mark(o, ['c', 'a', 'b'])!.score).toBe(0);
    for (const seed of 'abcdefghij') expect(options(o, seed)).not.toEqual(['a', 'b', 'c']);
    const c = q('choice', 'sì', { wrong: ['no', 'forse'] });
    expect([...options(c, '1')].sort()).toEqual(['forse', 'no', 'sì']);
    expect(options(c, '1')).toEqual(options(c, '1'));
    expect([mark(c, 'no')!.score, mark(c, 'sì')!.score, mark(c, ''), mark(q('open', 'x'), 'x')]).toEqual([0, 1, null, null]);
  });
  it('senza i dati del tipo torna una domanda aperta', () => {
    expect([kindOf(q('cloze', 'a')), kindOf(q('choice', 'a', { wrong: [] })), kindOf(q('order', 'a', { steps: ['x'] })), kindOf(q('futuro', 'a')), kindOf({ kind: 'cloze', answer: '', extra: '[rotto' })]).toEqual(Array(5).fill('open'));
    expect(readExtra('{"wrong":[1,"b","b"],"text":7,"boh":1}')).toEqual({ wrong: ['b'] });
    expect([compose({ kind: 'cloze', prompt: '', answer: '', extra: { text: 'niente spazi' } }), compose({ kind: 'choice', prompt: 'a', answer: 'b', extra: { wrong: ['b'] } }), compose({ kind: 'order', prompt: 'a', answer: '', extra: { steps: ['x'] } }), compose({ kind: 'open', prompt: ' ', answer: 'b' })]).toEqual([null, null, null, null]);
    expect(compose({ kind: 'cloze', prompt: 'x', answer: 'y', extra: { text: 'Il {{router}}', wrong: ['z'] } })).toEqual({ kind: 'cloze', prompt: 'Il […]', answer: 'Il router', extra: '{"text":"Il {{router}}"}' });
  });
  it('si salvano e si cambiano', async () => {
    const { a, s, note, t1 } = await start();
    const id = await s.addQuestion({ note_id: note, topic_id: t1, kind: 'order', prompt: 'Ordine?', answer: '', extra: { steps: ['uno', 'due'] } });
    expect((await s.question(id))!.answer).toBe('1. uno\n2. due');
    await s.updateQuestion(id, { draft: { kind: 'short', prompt: 'Primo?', answer: 'uno' } });
    expect(await a.store.get<Question>('questions', id)).toMatchObject({ kind: 'short', answer: 'uno', extra: null });
    await expect(s.addQuestion({ note_id: note, topic_id: t1, kind: 'choice', prompt: 'x', answer: 'y' })).rejects.toThrow('QUESTION_INCOMPLETE');
  });
});

describe('esame', () => {
  it('prende da tutti gli argomenti e si registra una volta sola', async () => {
    const { a, s, course, t1, t2, many } = await start();
    await many(20); await many(3, t2);
    const ask = await examQuestions(a, { course, size: 8, seed: 's' });
    expect(ask).toHaveLength(8);
    expect(ask.filter((x) => x.topic_id === t2)).toHaveLength(3);
    expect((await examQuestions(a, { course, topics: [t1], size: 99 })).every((x) => x.topic_id === t1)).toBe(true);
    const ans = ask.map((x, i) => ({ question_id: x.id, note_id: x.note_id, score: ([0, 0.5, 1] as const)[i % 3]!, answer: 'mia', ms: 1000 }));
    await saveExam(a, 'e1', ans); await saveExam(a, 'e1', ans);
    const r = (await examResult(a, 'e1'))!;
    expect(r).toMatchObject({ n: 8, course: 'Reti', ms: 8000 });
    expect(r.score).toBeCloseTo(3.5 / 8);
    expect(r.topics.reduce((n, x) => n + x.n, 0)).toBe(8);
    // Vale anche per il ripasso: ciò che si è sbagliato torna presto.
    expect((await s.question(ans[0]!.question_id))!.memory!.reps).toBeGreaterThan(0);
    expect(await exams(a, course)).toHaveLength(1);
    expect(await examResult(a, 'mai')).toBeNull();
  });
  it('una data vicina fa vedere tutte le domande in tempo', async () => {
    const { a, s, t, course, many } = await start();
    await many(60);
    const calm = (await s.plan()).news;
    await s.updateCourse(course, { exam_at: t.now + 8 * DAY });
    const p = await s.plan();
    expect(daysTo(t.now + 8 * DAY, t.now)).toBe(8);
    expect(p.news).toBe(10);
    expect(p.news).toBeGreaterThan(calm);
    await s.updateCourse(course, { exam_at: t.now - DAY });
    expect((await s.plan()).news).toBe(calm);
    expect((await a.study.courses())[0]!.exam_at).toBeLessThan(t.now);
  });
});

describe('progressi, difficili e promemoria', () => {
  it('conta i giorni e la memoria', async () => {
    const { a, s, t, course, many } = await start(), ids = await many(3);
    await s.grade(ids[0]!, 3); await s.grade(ids[1]!, 1); await s.grade(ids[1]!, 3);
    t.now += 2 * DAY;
    await s.grade(ids[0]!, 3); await s.grade(ids[1]!, 1);
    const p = await progress(a, course);
    expect(p.days).toHaveLength(28);
    expect([p.days.at(-1)!.n, p.days.at(-3)!.n, p.studied, p.answers]).toEqual([2, 2, 2, 4]);
    expect(p.days.at(-1)!.at).toBe(dayStart(t.now));
    expect(p.recall).toEqual({ n: 2, right: 1 });
    expect(p.fresh + p.learning + p.solid).toBe(3);
    expect(p.next).toHaveLength(7);
  });
  it('trova le domande che sfuggono, e le lascia in pace quando si sistemano', async () => {
    const { a, s, t, many } = await start(), [id, ok] = await many(2) as [{ id: string; note_id: string }, { id: string; note_id: string }];
    for (let i = 0; i < 4; i++) { await s.grade(id, 3); await s.grade(ok, 3); t.now += 20 * DAY; await s.grade(id, 1); t.now += DAY; }
    const h = await hardQuestions(a);
    expect(h.map((x) => x.q.id)).toEqual([id.id]);
    expect(h[0]!.missed).toBeGreaterThanOrEqual(3);
    await s.updateQuestion(id.id, { draft: { kind: 'open', prompt: 'Riscritta', answer: 'x' } });
    expect(await hardQuestions(a)).toEqual([]);
    expect((await s.question(id.id))!.memory!.reps).toBeGreaterThan(0);
  });
  it('avvisa solo se c’è da ripassare e solo se oggi non si è studiato', async () => {
    const { a, s, t, many } = await start();
    expect(await reminders(a, '19:00')).toEqual([]);
    const [id] = await many(4);
    const r = await reminders(a, '19:00');
    expect(r).toHaveLength(10);
    expect(new Date(r[0]!.at).getHours()).toBe(19);
    expect(r[0]!.n).toBe(4);
    expect(await reminders(a, '08:00')).toHaveLength(9);
    await s.grade(id!, 3);
    expect(dayStart((await reminders(a, '19:00'))[0]!.at)).toBeGreaterThan(dayStart(t.now));
  });
});

describe('carte da altre app', () => {
  it('dall’HTML al testo, senza formattazione inventata', () => {
    expect(htmlToMarkdown('<b>Uno</b> due&nbsp;<i> tre</i><div>2 * 3 * 4</div>')).toBe('**Uno** due *tre*\n2 \\* 3 \\* 4');
    expect(htmlToMarkdown('snake_case <script>x()</script><b></b>&lt;b&gt;')).toBe('snake_case <b>');
    expect(htmlToMarkdown('<ul><li>a</li><li>b</li></ul>')).toBe('- a\n- b');
  });
  it('le tabelle con virgolette e a capo', () => { expect(parseTable('a,"b ""c""\nd"\ne,f', ',')).toEqual([['a', 'b "c"\nd'], ['e', 'f']]); });
  it.each(['nuovo.apkg', 'vecchio.apkg'])('mazzo vero di Anki: %s', async (name) => {
    const { a } = await start(), files = memory(), p = await planCards(a, [file(name)]);
    expect(p.plan).toMatchObject({ images: 1, sounds: 1, votes: 4, skipped: 0 });
    expect(p.plan.decks.map((d) => d.count)).toEqual([2, 6, 300]);
    const big = p.plan.items.find((i) => i.prompt === '学习')!;
    expect(big.answer).toBe(`xuéxí, studiare. ${'Testo lungo. '.repeat(900)}`.trim());
    const rec = await runCards(a, files, p, { name, create: { name: 'Mie reti', color: 'green', icon: 'code' }, about: 'Dal mazzo.', history: true, untitled: 'Carte' });
    expect(rec.cards).toBe(308);
    const c = (await a.study.courses()).find((x) => x.name === 'Mie reti')!, tops = await a.study.topics(c.id);
    expect(tops.map((x) => x.name)).toEqual(['Strati', 'Nomi', 'Molte']);
    const osi = (await a.study.topicQuestions(tops[0]!.id)).find((x) => x.prompt.includes('OSI'))!;
    expect(osi.memory!.reps).toBe(4);
    expect((await a.db.query<{ n: number }>(`SELECT count(*) AS n FROM attachments WHERE deleted_at IS NULL`))[0]!.n).toBe(1);
    expect((await a.study.plan()).done).toBe(0);
    expect((await planCards(a, [file(name)])).plan.items.every((i) => i.twin)).toBe(true);
    await undoImport(a, rec.id);
    expect((await a.study.courses()).map((x) => x.name)).toEqual(['Reti']);
    expect((await imports(a))[0]!.undone).toBe(true);
  });
  it('annullare non porta via ciò che si è aggiunto dopo', async () => {
    const { a, note } = await start(), p = await planCards(a, [file('x.csv', 'a,b\nc,d')]), rec = await runCards(a, memory(), p, { name: 'x', create: { name: 'Nuovo', color: 'red', icon: 'code' }, about: 'x', untitled: 'Carte' });
    const c = (await a.study.courses()).find((x) => x.name === 'Nuovo')!, tp = (await a.study.topics(c.id))[0]!;
    await a.study.putNotes(tp.id, [note]);
    await undoImport(a, rec.id);
    expect((await a.study.courses()).some((x) => x.id === c.id)).toBe(true);
    expect(await a.study.topicQuestions(tp.id)).toEqual([]);
  });
  it('file rovinati o vuoti si dicono, non si importano', async () => {
    const { a } = await start(), b = new Uint8Array(readFileSync(new URL('./mazzi/vecchio.apkg', import.meta.url)));
    await expect(planCards(a, [{ name: 'a.apkg', source: src(b.slice(0, 5000)) }])).rejects.toMatchObject({ code: 'DAMAGED' });
    await expect(planCards(a, [file('a.csv', 'solo una colonna')])).rejects.toMatchObject({ code: 'NO_CARDS' });
  });
  it('esce e rientra senza perdere i tipi; Anki riceve HTML', async () => {
    const { a, s, course, t1, note } = await start(), add = (kind: string, prompt: string, answer: string, extra = {}) => s.addQuestion({ note_id: note, topic_id: t1, kind: kind as never, prompt, answer, extra });
    await add('open', 'Che fa `a < b`, "sai"?', '**Confronta**\ndue; valori', { note: 'perché sì' });
    await add('cloze', '', '', { text: 'Il {{router}}, sì' }); await add('choice', 'Q', 'sì', { wrong: ['no'] }); await add('order', 'O', '', { steps: ['a', 'b'] }); await add('short', 'S', 'uno', { accept: ['1'] });
    const csv = (await exportCards(a, 'table')).text, other = (await start()).a, p = await planCards(other, [file('mie.csv', csv)]);
    await runCards(other, memory(), p, { name: 'm', create: { name: 'X', color: 'red', icon: 'code' }, about: 'x', untitled: 'Carte' });
    const read = async (x: Archive) => x.db.query(`SELECT kind, prompt, answer, extra FROM questions WHERE deleted_at IS NULL ORDER BY prompt`);
    expect(await read(other)).toEqual(await read(a));
    const anki = (await exportCards(a, 'anki', course)).text;
    expect(anki).toContain('#deck column:3');
    expect(anki).toContain('<code>a &lt; b</code>');
    expect(anki).toContain('<b>Confronta</b><br>due; valori<br><br>perché sì');
  });
  it('dà un nome a corso e argomenti', () => {
    expect(deckNames(['Reti::Strati', 'Reti::Nomi'])).toEqual({ course: 'Reti', topics: new Map([['Reti::Strati', 'Strati'], ['Reti::Nomi', 'Nomi']]) });
    expect(deckNames(['Reti']).topics.get('Reti')).toBe('Reti');
    expect(deckNames(['A', 'B'])).toEqual({ course: '', topics: new Map([['A', 'A'], ['B', 'B']]) });
  });
});

describe('ciò che la revisione ha trovato', () => {
  it('due telefoni cambiano la stessa domanda: nulla sparisce in silenzio', async () => {
    const { a, s, note, t1 } = await start(), b = await Archive.open(new NodeDriver(), () => at('2026-03-02T11:00:00'));
    const id = await s.addQuestion({ note_id: note, topic_id: t1, kind: 'cloze', prompt: '', answer: '', extra: { text: 'Il {{router}} instrada' } });
    const send = async (x: Archive, y: Archive) => { for (const e of await x.db.query<{ patch: string }>('SELECT * FROM events ORDER BY hlc')) await y.store.applyRemote({ ...e, patch: JSON.parse(e.patch) } as never, 0); };
    await send(a, b);
    await s.updateQuestion(id, { draft: { kind: 'cloze', prompt: '', answer: '', extra: { text: 'Lo {{switch}} commuta' } } });
    await b.study.calm(id); await b.study.updateQuestion(id, { draft: { kind: 'cloze', prompt: '', answer: '', extra: { text: 'Il {{router}} instrada', note: 'mia' } } });
    await send(a, b); await send(b, a);
    const [x, y] = [await a.store.get<Question>('questions', id), await b.store.get<Question>('questions', id)] as [Question, Question];
    expect([x.prompt, x.answer, x.extra]).toEqual([y.prompt, y.answer, y.extra]);
    expect((await a.conflicts(note)).some((c) => c.field === 'extra')).toBe(true);
    // Testo e dettagli di due versioni diverse: vale ciò che si legge.
    expect(kindOf(x)).toBe('open');
  });
  it('una correzione fatta da un telefono non aggiornato non viene ignorata', () => {
    const c = compose({ kind: 'cloze', prompt: '', answer: '', extra: { text: 'La porta è {{80}}' } })!;
    expect([kindOf(c), kindOf({ ...c, answer: 'La porta è 443' }), kindOf({ ...c, prompt: 'La […] sicura' })]).toEqual(['cloze', 'open', 'open']);
  });
  it('i passi ripetuti restano, le risposte con simboli si riconoscono', () => {
    const steps = ['SYN', 'ACK', 'Dati', 'ACK', 'FIN'], c = compose({ kind: 'order', prompt: 'Ordine?', answer: '', extra: { steps } })!;
    expect(readExtra(c.extra).steps).toEqual(steps); expect(mark(c, steps)?.score).toBe(1);
    expect(['__init__', '*p', 'a[[0]]', 'C:\\dir'].map((x) => compare(x, [htmlToMarkdown(x)]))).toEqual([1, 1, 1, 1]);
  });
  it('la tabella di Nodario rientra uguale anche con codice, HTML e simboli', async () => {
    const { a, s, note, t1 } = await start();
    for (const [prompt, answer] of [['Cosa fa `<br>`?', '**capo**'], ['Un <div>?', '[sound:x] resta'], ['Che cos’è {{c1::x}}?', 'uno spazio']] as const) await s.addQuestion({ note_id: note, topic_id: t1, prompt, answer });
    const { text } = await exportCards(a, 'table'), p = await planCards(a, [file('mie.csv', text)]);
    expect(p.plan.items.map((i) => [i.kind, i.twin])).toEqual([['open', true], ['open', true], ['open', true]]);
    expect((await planCards(a, [file('x.csv', 'Tipo,Risposta,Domanda,Dati\nshort,b\nopen,r,d,')])).plan).toMatchObject({ skipped: 1, items: [{ prompt: 'd' }] });
  });
  it('le note private non escono con le carte', async () => {
    const { a, note, many } = await start(); await many(2); await a.updateNote(note, { private: true });
    expect(await exportCards(a, 'anki')).toMatchObject({ n: 0, left: 2 });
  });
  it('HTML e spazi scritti per rallentare non rallentano', async () => {
    const { a } = await start(), slow = performance.now();
    for (const x of ['<img src=a ', '<!--', '<a', '<pre>', '&a', '<b>x', '[sound:', '![[']) htmlToMarkdown(x.repeat(30_000));
    for (const x of ['{{c1::a', '{{c1::a::', '::', '}}']) await planCards(a, [file('x.tsv', `${'{{c1::'}${x.repeat(30_000)}}}\tb`)]).catch(() => undefined);
    expect(performance.now() - slow).toBeLessThan(4000);
    expect(htmlToMarkdown('<!-- via -->a <b>b</b><pre>x &lt; 1<br>y</pre><img alt="a<b" src="f%20g.png">5 < 6')).toBe('a **b**\n```\nx < 1\ny\n```\n![[f g.png]]5 < 6');
  });
  it('un mazzo che si gonfia, o con righe finte, viene rifiutato', async () => {
    const { a } = await start(), deck = async (db: Uint8Array) => { const out: Uint8Array[] = [], z = new ZipOut(async (c) => { out.push(c.slice()); }); await z.add('collection.anki21b', (async function* () { yield db; })(), 0); await z.close(); const all = new Uint8Array(Buffer.concat(out)); return { name: 'x.apkg', source: src(all) }; };
    const z = createZstdCompress(), parts: Buffer[] = []; z.on('data', (c: Buffer) => parts.push(c)); const end = new Promise((ok) => z.on('end', ok));
    for (let i = 0; i < 260; i++) z.write(Buffer.alloc(2 ** 20)); z.end(); await end;
    await expect(planCards(a, [await deck(new Uint8Array(Buffer.concat(parts)))])).rejects.toThrow('TOO_BIG');
    // Una pagina che indica mille volte la stessa riga.
    const b = new Uint8Array(65_536), v = new DataView(b.buffer); b.set(new TextEncoder().encode('SQLite format 3\0')); v.setUint16(16, 1); b[100] = 13; v.setUint16(103, 20_000);
    for (let i = 0; i < 20_000; i++) v.setUint16(108 + i * 2, 41_000); b.set([0x81, 0xa0, 0x00, 1, 2, 0], 41_000);
    await expect(planCards(a, [await deck(b)])).rejects.toThrow('DAMAGED');
  });
  it('spazi annidati, in un altro campo, e figure da coprire', async () => {
    const { a } = await start(), p = await planCards(a, [file('x.tsv', '#separator:tab\n{{c1::A {{c2::b}} c::aiuto}} d\tnota\nTitolo\tIl {{c1::router}} va\n{{c1::image-occlusion:rect:left=.1}}\tx')]);
    expect(p.plan.items.map((i) => i.extra?.text)).toEqual(['{{A b c}} d', 'A {{b}} c d', 'Il {{router}} va']); expect(p.plan.skipped).toBe(1);
  });
  it('un esame resta intero se una domanda cambia corso', async () => {
    const { a, s, many } = await start(), l = await many(4), other = await s.createCourse({ name: 'Altro', color: 'red', icon: 'code', topics: ['Z'] }), [z] = await s.topics(other);
    await saveExam(a, 'e', l.map((x, i) => ({ question_id: x.id, note_id: x.note_id, score: i ? 1 : 0, answer: 'x', ms: 1 })));
    await s.updateQuestion(l[0]!.id, { topic_id: z!.id });
    expect((await exams(a)).map((e) => [e.id, e.n, e.score])).toEqual([['e', 4, 0.75]]); expect(await exams(a, other)).toEqual([]);
    expect((await examResult(a, 'e'))!.list).toHaveLength(4);
  });
  it('annullare le carte lascia le domande scritte dalla persona', async () => {
    const { a, s, course } = await start(), rec = await runCards(a, memory(), await planCards(a, [file('m.csv', 'Domanda,Risposta\nuno,due\ntre,quattro')]), { name: 'm', course, about: 'x', untitled: 'Carte' });
    const [q0] = await a.db.query<Question>(`SELECT * FROM questions`), mine = await s.addQuestion({ note_id: q0!.note_id, topic_id: q0!.topic_id!, prompt: 'mia', answer: 'sì' });
    await undoImport(a, rec.id);
    expect((await s.session(10)).map((x) => x.id)).toEqual([mine]);
  });
});
