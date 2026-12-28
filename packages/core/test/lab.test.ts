import { strFromU8, unzipSync } from 'fflate';
import { copyFileSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { addLab, addProject, addSteps, applyRequest, Archive, codeScore, codeTitle, compose, currentProject, fence, importReply, kindOf, lab, labs, langOf, mark, orderSteps, outcome, parseSteps, parseTests, placeName, planRequest, prepareRestore, promptOf, editProposal, proposals, readExtra, readQuestion, setProposals, readTool, removeLab, request, safetyCopy, saveRequest, schemaVersion, SCHEMA_VERSION, showTests, stepCode, steps, toolPrompt, undoRequest, unfence, updateLab, updateStep, uuid, WANT, writeBackup, writeMarkdown, type Draft, type FileStore, type Plan0, type Source } from '../src/index.ts';
import { NodeDriver } from './node-driver.ts';

const src = (b: Uint8Array): Source => ({ size: b.length, read: async (o, n) => b.slice(o, o + n) });
const files = (): FileStore => { const m = new Map<string, Uint8Array>(); let i = 0; return { has: async (s) => m.has(s), size: async (s) => m.get(s)!.length, read: async (s, o, n) => m.get(s)!.slice(o, o + n), write: async (c) => { const p: Uint8Array[] = []; for await (const x of c) p.push(x); const s = `f${i++}`; m.set(s, new Uint8Array(Buffer.concat(p))); return s; } }; };
async function start() {
  let t = Date.UTC(2026, 2, 2, 10); const a = await Archive.open(new NodeDriver(), () => (t += 1000)), s = a.study;
  const course = await s.createCourse({ name: 'Python da zero', color: 'blue', icon: 'code', topics: ['Cicli', 'Segreti'] }), [cicli, segreti] = (await s.topics(course)).map((x) => x.id) as [string, string];
  const note = await a.createNote({ title: 'Cicli', body: 'Un ciclo ripete dei passi finché serve.' }), dark = await a.createNote({ title: 'Segreti', body: 'Segreti: solo mio.', private: true });
  await s.putNotes(cicli, [note]); await s.putNotes(segreti, [dark]);
  return { a, s, course, cicli, segreti, note, dark };
}
const code = (o: Partial<Draft['extra']> = {}, answer = 'def f(n):\n    return n * 2'): Draft => ({ kind: 'code', prompt: 'Scrivi f', answer, extra: { lang: 'python', ...o } });

describe('domande di codice', () => {
  it('conservano rientri, prove e punto di partenza', () => {
    const c = compose(code({ start: '\n\ndef f(n):\n    ', tests: [{ run: ' f(2) ', want: '4' }, { run: '', want: 'x' }], setup: 'x = 1' }))!;
    expect(c.answer).toBe('```python\ndef f(n):\n    return n * 2\n```'); expect(readExtra(c.extra)).toMatchObject({ lang: 'python', start: 'def f(n):\n    ', setup: 'x = 1', tests: [{ run: 'f(2)', want: '4' }] });
    expect(unfence(c.answer)).toBe('def f(n):\n    return n * 2');
    expect(kindOf({ kind: 'code', prompt: 'x', answer: c.answer, extra: c.extra })).toBe('code');
    // Ricomporre ciò che è già a posto non cambia nulla, e una soluzione che contiene un blocco resta intera.
    expect(compose({ ...code(), answer: c.answer, extra: readExtra(c.extra) })!.answer).toBe(c.answer);
    expect(unfence(fence('python', 'a = "```"'))).toBe('a = "```"');
  });
  it('senza linguaggio o senza soluzione non si fanno, e se i dettagli non tornano diventano aperte', () => {
    expect(compose(code({ lang: undefined }))).toBeNull(); expect(compose(code({}, '  \n '))).toBeNull();
    expect(kindOf({ kind: 'code', prompt: 'x', answer: 'y', extra: '{"lang":"python"}' })).toBe('open'); expect(kindOf({ kind: 'code', prompt: 'x', answer: '```\ny\n```', extra: '{"lang":"cobol"}' })).toBe('open');
    expect(mark({ kind: 'code', prompt: 'x', answer: '```python\ny\n```', extra: '{"lang":"python"}' }, ['y'])).toBeNull();
  });
  it('le prove si scrivono una per riga', () => {
    const l = parseTests('vocali("casa") → 2\n\n  f("a -> b") -> "x"\nsenza freccia\ng(1) ⇒ True'); expect(l).toEqual([{ run: 'vocali("casa")', want: '2' }, { run: 'f("a -> b")', want: '"x"' }, { run: 'g(1)', want: 'True' }]);
    expect(parseTests(showTests([l[0]!]))).toEqual([l[0]]);
    expect([codeScore([]), codeScore([true, true]), codeScore([true, false]), codeScore([true, false, false])]).toEqual([0, 1, 0.5, 0]);
    expect(['Python3', 'js', 'SQLite', 'java'].map(langOf)).toEqual(['python', 'javascript', 'sql', undefined]);
  });
});

describe('laboratorio', () => {
  it('codice, strumenti e progetti si creano, si cambiano e si tolgono', async () => {
    const { a, course, cicli, note } = await start(), id = await addLab(a, { kind: 'code', title: ' Vocali ', lang: 'python', body: 'print(1)', topic_id: cicli, from_note: note });
    expect(await lab(a, id)).toMatchObject({ title: 'Vocali', course_id: course, topic_id: cicli, from_note: note, extra: {}, verify: null });
    await updateLab(a, id, { body: 'print(2)', extra: { input: '3' } }); expect(await lab(a, id)).toMatchObject({ body: 'print(2)', extra: { input: '3' }, title: 'Vocali' });
    expect((await labs(a, { course })).map((x) => [x.title, x.course, x.topic])).toEqual([['Vocali', 'Python da zero', 'Cicli']]);
    await removeLab(a, id); expect(await lab(a, id)).toBeUndefined(); await removeLab(a, id, false); expect((await labs(a)).length).toBe(1);
    // La nota d'origine si può eliminare per sempre: il codice resta della persona.
    await a.trash([note]); await a.store.purge(note); expect((await lab(a, id))!.body).toBe('print(2)');
    // Senza il corso il laboratorio non mostra ciò che era suo, e rimettendolo torna tutto.
    await a.study.removeCourse(course); expect(await labs(a)).toEqual([]); await a.study.restoreCourse(course); expect(await labs(a)).toHaveLength(1);
  });
  it('un progetto avanza a passi, e quello in corso è l’ultimo toccato', async () => {
    const { a, course } = await start(), l = parseSteps('1. Dividi il testo | stampa una lista\n- Conta\n\nMostra'); expect(l).toEqual([{ text: 'Dividi il testo', detail: 'stampa una lista' }, { text: 'Conta' }, { text: 'Mostra' }]);
    const p = await addProject(a, { title: 'Conta parole', goal: 'Dire quali usi di più', steps: l, course_id: course }), q = await addProject(a, { title: 'Altro', goal: '', steps: [{ text: 'Uno' }] });
    expect((await currentProject(a))!.id).toBe(q);
    const st = await steps(a, p); expect(st.map((x) => x.text)).toEqual(['Dividi il testo', 'Conta', 'Mostra']);
    await updateStep(a, st[0]!.id, { done: true, note: 'split() basta' }); const now = (await currentProject(a))!; expect([now.id, now.steps.map((x) => x.done)]).toEqual([p, [true, false, false]]);
    await addSteps(a, p, [{ text: 'Pulisci' }]); const more = await steps(a, p); await orderSteps(a, [more[3]!.id, more[0]!.id, more[1]!.id, more[2]!.id]); expect((await steps(a, p)).map((x) => x.text)).toEqual(['Pulisci', 'Dividi il testo', 'Conta', 'Mostra']);
    // Il codice di un passo sta nel progetto, non nell'elenco.
    const c = await addLab(a, { kind: 'code', title: 'Conta', lang: 'python', body: 'x', extra: { step: st[1]!.id } }); expect((await stepCode(a, st.map((x) => x.id))).get(st[1]!.id)!.id).toBe(c); expect((await labs(a)).map((x) => x.title).sort()).toEqual(['Altro', 'Conta parole']);
    for (const x of await steps(a, p)) await updateStep(a, x.id, { done: true }); expect((await currentProject(a))!.id).toBe(q);
  });
  it('entra nel backup, nell’esportazione e si unisce', async () => {
    const { a, course } = await start(), p = await addProject(a, { title: 'Conta parole', goal: 'Contare', steps: [{ text: 'Uno', detail: 'esce 1' }], course_id: course }), [s] = await steps(a, p);
    await addLab(a, { kind: 'code', title: 'Vocali', lang: 'python', body: 'print(1)' }); await addLab(a, { kind: 'tool', title: 'Binario: 2/8', body: '<!doctype html><p>x</p></html>' }); await addLab(a, { kind: 'code', title: 'Per il passo', lang: 'sql', body: 'select 1', extra: { step: s!.id } }); await updateStep(a, s!.id, { done: true, note: 'fatto\nbene' });
    const f = files(), parts: Uint8Array[] = []; await writeBackup(a, f, async (k) => { parts.push(k.slice()); }); const bytes = new Uint8Array(Buffer.concat(parts));
    for (const mode of ['merge', 'replace'] as const) { const b = await Archive.open(new NodeDriver()); await (await prepareRestore(b, files(), src(bytes))).apply(mode); expect((await labs(b)).map((x) => [x.title, x.body, x.steps])).toEqual((await labs(a)).map((x) => [x.title, x.body, x.steps])); expect((await steps(b, p))[0]).toMatchObject({ note: 'fatto\nbene', text: 'Uno' }); }
    const md: Uint8Array[] = []; await writeMarkdown(a, f, async (k) => { md.push(k.slice()); }, { noCategory: 'Senza', files: 'f', links: 'l', extracted: 'e', untitled: 'Nota', courses: 'Corsi', questions: 'Domande', lab: 'Laboratorio', type: (x) => x, kind: (x) => x });
    const z = unzipSync(new Uint8Array(Buffer.concat(md))), names = Object.keys(z).filter((k) => k.startsWith('Laboratorio/')).sort(); expect(names).toHaveLength(4); expect(names.map((x) => x.split('.').at(-1)).sort()).toEqual(['html', 'md', 'py', 'sql']);
    expect(strFromU8(z['Laboratorio/Conta parole.md']!)).toBe('# Conta parole\n\nContare\n\n- [x] Uno\n  esce 1\n\n  fatto\n  bene\n\n');
  });
});

describe('strumenti', () => {
  it('la pagina si trova dentro la risposta', () => {
    const page = '<!doctype html>\n<html><head><title>Bin &amp; dec</title></head><body><script>let a = "```"</script></body></html>';
    expect(readTool(`Ecco:\n\`\`\`html\n${page}\n\`\`\`\nBuono studio!`)).toEqual({ html: page, title: 'Bin & dec', cut: false }); expect(readTool(page)!.html).toBe(page);
    expect(readTool(`Prima:\n${page.replace('Bin', 'Vecchio')}\nMeglio:\n${page}`)!.title).toBe('Bin & dec');
    expect(readTool(page.slice(0, 90))).toMatchObject({ cut: true });
    // Una seconda pagina interrotta non prende il posto di quella intera.
    expect(readTool(`${page}\n\n${page.slice(0, 80)}`)).toMatchObject({ cut: false, html: page });
    expect(readTool('```html\n<div>ciao</div><script>1</script>\n```')).toMatchObject({ html: '<div>ciao</div><script>1</script>', cut: false });
    expect(readTool('Non posso farlo.')).toBeNull(); expect(readTool('```python\nprint(1)\n```')).toBeNull();
  });
  it('il prompt dice che cosa serve in tre lingue, senza luoghi privati', async () => {
    const { a, cicli, segreti, course } = await start(); expect(await placeName(a, cicli, null)).toBe('Python da zero, Cicli'); expect(await placeName(a, segreti, null)).toBe(''); expect(await placeName(a, null, course)).toBe('Python da zero'); expect(await placeName(a, null, null)).toBe('');
    for (const l of ['it', 'en', 'zh'] as const) { const p = toolPrompt(l, { ask: 'un convertitore', place: 'Python' }); for (const x of ['un convertitore', '--line', '<!doctype html>', 'localStorage']) expect(p).toContain(x); }
    const fix = toolPrompt('it', { ask: 'x', html: '<p>1</p>', error: 'a is not defined' }); expect(fix).toContain('```html\n<p>1</p>\n```'); expect(fix).toContain('a is not defined');
    expect([codeTitle('# conta le vocali\nx', 'python'), codeTitle('import re\ndef conta_vocali(t):', 'python'), codeTitle('select * from t', 'sql'), codeTitle('<h1>Ciao</h1>', 'html'), codeTitle(' \n', 'python')]).toEqual(['Conta le vocali', 'Conta vocali', 'Select * from t', 'Ciao', '']);
  });
});

describe('progetti e codice dall’AI', () => {
  const send = async (a: Archive, course: string, o: Partial<Plan0>) => { const id = uuid(), kind = o.kind ?? 'project', p = await planRequest(a, { course, kind, want: WANT, ...o } as Plan0); await saveRequest(a, { id, kind, course, payload: p }); return (await request(a, id))!; };
  const say = (r: { code: string }, o: object) => JSON.stringify({ format: 'nodario/studio@1', request: r.code, block: 1, ...o });
  const project = { title: 'Conta parole', goal: 'Contare', steps: [{ text: 'Dividi', done: 'esce una lista' }, 'Conta'] };
  it('un progetto si propone, si approva e si toglie', async () => {
    const { a, course, cicli } = await start(), r = await send(a, course, { topic: cicli, text: 'qualcosa sui libri' }), t = await promptOf(a, r, 0);
    for (const x of ['progetto pratico', '"projects"', 'finché serve', 'qualcosa sui libri']) expect(t).toContain(x); expect(t).not.toMatch(/"questions"|solo mio/);
    await importReply(a, r.id, say(r, { projects: [project, { title: 'Senza passi', steps: ['uno'] }] }));
    const l = await proposals(a, r.id); expect(l).toHaveLength(1); expect(l[0]).toMatchObject({ kind: 'project', title: 'Conta parole', body: 'Contare', steps: [{ text: 'Dividi', detail: 'esce una lista' }, { text: 'Conta' }] });
    expect((await request(a, r.id))!.payload.bad.map((b) => b.why)).toEqual(['NO_STEPS']); expect(await labs(a)).toEqual([]);
    await applyRequest(a, r.id); const [p] = await labs(a); expect(p).toMatchObject({ title: 'Conta parole', topic_id: cicli, verify: 1, steps: [{ text: 'Dividi', done: false }, { text: 'Conta', done: false }] });
    expect((await outcome(a, r.id)).projects).toEqual([{ id: p!.id, name: 'Conta parole', steps: 2 }]);
    expect((await undoRequest(a, r.id)).kept).toBe(0); expect(await labs(a)).toEqual([]);
    await applyRequest(a, r.id); expect((await labs(a))[0]!.steps).toHaveLength(2);
    // Se ci si è già lavorato non si butta via.
    await updateStep(a, (await steps(a, p!.id))[0]!.id, { done: true }); expect((await undoRequest(a, r.id)).kept).toBe(1); expect(await labs(a)).toHaveLength(1);
  });
  it('sul corso intero escono solo i nomi degli argomenti non privati', async () => {
    const { a, course } = await start(), r = await send(a, course, {}), t = await promptOf(a, r, 0); expect(t).toContain('Cicli'); expect(t).not.toMatch(/Segreti|solo mio|finché serve/);
    await importReply(a, r.id, say(r, { projects: [project] })); expect((await proposals(a, r.id))[0]!.topic_id).toBeFalsy();
  });
  it('una domanda di codice si legge con le sue prove', async () => {
    const { a, course, cicli } = await start(), g = { ...(await import('../src/index.ts')) }, gap = (await g.gaps(a, course)).open.find((x) => x.topic_id === cicli)!;
    const r = await send(a, course, { kind: 'gaps', gaps: [gap], want: { ...WANT, kinds: ['open', 'code'] } }), t = await promptOf(a, r, 0); expect(t).toContain('"tests"');
    expect(await promptOf(a, await send(a, course, { kind: 'gaps', gaps: [gap] }), 0)).not.toContain('"tests"');
    await importReply(a, r.id, say(r, { questions: [{ topic: 'A1', note: 'N1', kind: 'code', lang: 'python', prompt: 'Scrivi doppio', answer: 'def doppio(n):\n    return 2 * n', tests: [{ run: 'doppio(2)', want: 4 }, 'doppio(0) → 0', 'assert doppio(1) == 2'] }, { topic: 'A1', note: 'N1', kind: 'code', lang: 'cobol', prompt: 'x?', answer: 'y' }] }));
    const [p] = await proposals(a, r.id); expect(p!.draft).toMatchObject({ kind: 'code', extra: { lang: 'python', tests: [{ run: 'doppio(2)', want: '4' }, { run: 'doppio(0)', want: '0' }, { run: 'doppio(1)', want: '2' }] } }); expect(unfence(p!.draft!.answer)).toBe('def doppio(n):\n    return 2 * n');
    expect((await request(a, r.id))!.payload.bad.map((b) => b.why)).toEqual(['NO_LANG']);
  });
});

describe('aggiornamento dalla 0.5.0', () => {
  const file = (n: string) => new URL(`./dati/${n}`, import.meta.url).pathname, TABLES = ['notes', 'courses', 'topics', 'topic_notes', 'questions', 'reviews', 'requests', 'suggestions', 'events', 'clocks', 'categories', 'links', 'derived', 'attachments', 'memory'];
  const dump = async (d: NodeDriver) => Object.fromEntries(await Promise.all(TABLES.map(async (t) => [t, await d.query(`SELECT * FROM ${t}`)])));
  it('ogni riga resta identica, la copia di sicurezza si fa e il laboratorio funziona subito', async () => {
    const path = join(mkdtempSync(join(tmpdir(), 'n-')), 'a.db'); copyFileSync(file('archivio-0.5.0.db'), path);
    const d = new NodeDriver(path), before = await dump(d); expect(await schemaVersion(d)).toBe(4); expect(before.notes).toHaveLength(4);
    expect((await safetyCopy(d, files()))!.from).toBe(4); const a = await Archive.open(d); expect(await schemaVersion(d)).toBe(SCHEMA_VERSION); expect(await dump(d)).toEqual(before);
    const [c] = await a.study.courses(); await addProject(a, { title: 'Prova', goal: '', steps: [{ text: 'Uno' }], course_id: c!.id }); expect(await labs(a)).toHaveLength(1); expect((await a.study.read('1 = 1')).length).toBe(3);
  });
  it('un backup della 0.5.0 si ripristina', async () => {
    for (const mode of ['merge', 'replace'] as const) { const a = await Archive.open(new NodeDriver()); await (await prepareRestore(a, files(), src(new Uint8Array(readFileSync(file('backup-0.5.0.zip')))))).apply(mode); expect((await a.counts()).notes).toBe(4); expect((await a.study.read('1 = 1')).length).toBe(3); expect(await labs(a)).toEqual([]); }
  });
  it('un progetto annullato, corretto e riaccettato arriva con le correzioni', async () => {
    const a = await Archive.open(new NodeDriver()), c = await a.study.createCourse({ name: 'C', color: 'blue', icon: 'code', topics: ['T'] }), id = uuid(); await saveRequest(a, { id, kind: 'project', course: c, payload: await planRequest(a, { course: c, kind: 'project', want: WANT } as Plan0) }); const r = (await request(a, id))!;
    await importReply(a, id, JSON.stringify({ format: 'nodario/studio@1', request: r.code, block: 1, projects: [{ title: 'Vecchio', goal: 'g', steps: [{ text: 'uno', done: 'riga\nsotto' }, 'due', 'tre'] }] })); const p = (await proposals(a, id))[0]!; expect(p.steps![0]!.detail).toBe('riga sotto');
    await applyRequest(a, id); await setProposals(a, [p.id], false); expect((await proposals(a, id))[0]!.status).toBe('accepted'); await undoRequest(a, id); await editProposal(a, p.id, { title: 'Nuovo', goal: 'h', steps: [{ text: 'UNO' }, { text: 'DUE' }] }); await applyRequest(a, id);
    expect((await labs(a)).map((x) => [x.title, x.body, x.steps.map((s) => s.text)])).toEqual([['Nuovo', 'h', ['UNO', 'DUE']]]);
  });
  it('prove con frecce, a capo e valori di JSON; il prompt non è uno strumento', () => {
    expect(parseTests("taglia('a->b') → ['a', 'b']\nf(2)->4")).toEqual([{ run: "taglia('a->b')", want: "['a', 'b']" }, { run: 'f(2)', want: '4' }]); expect(showTests([{ run: 'f(\n  2)', want: '4' }])).toBe('f( 2) → 4');
    const q = readQuestion({ kind: 'code', prompt: 'x', answer: 'def f(): pass', lang: 'python', tests: [{ run: 'f()', want: '[true, null, "true"]' }] }); expect(typeof q === 'object' && q.draft.extra?.tests).toEqual([{ run: 'f()', want: '[True, None, "true"]' }]);
    const rule = 'Un documento da <!doctype html> a </html>, tutto insieme.'; expect(readTool(rule)).toBeNull(); expect(readTool(`${rule}\n<!doctype html><html><body><p>ciao, eccomi`)?.cut).toBe(true);
  });
});
