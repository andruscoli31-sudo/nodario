// Dentro Android vero (emulatore): archivio, file, chiavi, testo nelle foto, rete, server, backup, modello di significato.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { startServer } from '../../server/test/local.mjs';
const out = process.argv[2], key = 'chiave-del-server-per-le-prove-0123456789', report = {};
const mf = await startServer({ key, port: 5197 }); await mf.ready;
const page = (await (await fetch('http://localhost:9223/json')).json()).find((x) => x.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
let n = 0; const wait = new Map(); ws.onmessage = (m) => { const d = JSON.parse(m.data); wait.get(d.id)?.(d); };
/** Esegue una funzione dentro l'app e ne restituisce il risultato. */
const inside = async (fn, arg, ms = 60_000) => {
  const id = ++n, answer = new Promise((ok, no) => { wait.set(id, ok); setTimeout(() => no(new Error('tempo scaduto')), ms); });
  ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression: `(${fn})(${JSON.stringify(arg ?? null)})`, awaitPromise: true, returnByValue: true, userGesture: true } }));
  const r = (await answer).result; if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'errore'); return r.result.value;
};
let bad = 0;
const test = async (name, fn) => { const t = Date.now(); try { report[name] = (await fn()) ?? 'ok'; console.log('✓', name, JSON.stringify(report[name]), `${Date.now() - t} ms`); } catch (e) { bad++; report[name] = `NO: ${e.message}`; console.log('✗', name, e.message); } };

await test('archivio e ricerca', async () => { const r = await inside(async () => { const { app } = window.nodario; const id = await app.a.createNote({ body: 'Il tè pu’er 普洱茶 riposa' }); return [(await app.a.search('普洱'))[0]?.card.id === id, (await app.a.search('ripo'))[0]?.card.id === id]; }); assert.deepEqual(r, [true, true]); });
await test('file grandi, letti a pezzi', async () => { const r = await inside(async () => { const { app } = window.nodario; const b = new Uint8Array(2_500_000).map((_, i) => (i * 31) >> 3); const f = await app.p.storeFile(b, 'x.bin', 'application/octet-stream'); const part = await app.p.files.read(f.sha256, 1_000_000, 1_200_000); return { same: part.every((x, i) => x === b[1_000_000 + i]), size: await app.p.files.size(f.sha256), len: part.length }; }); assert.deepEqual(r, { same: true, size: 2_500_000, len: 1_200_000 }); });
await test('cassaforte delle chiavi', async () => { assert.deepEqual(await inside(async () => { const { p } = window.nodario.app; await p.secretSet('prova', 'segreto è 密'); const a = await p.secretGet('prova'); await p.secretSet('prova', null); return [a, await p.secretGet('prova')]; }), ['segreto è 密', null]); });
await test('testo nelle immagini', async () => { const t = await inside(async () => { const { app } = window.nodario; const c = new OffscreenCanvas(900, 400), x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 900, 400); x.fillStyle = '#000'; x.font = '70px sans-serif'; x.fillText('Biglietto Trieste', 40, 130); x.fillText('你好世界', 40, 280); const f = await app.p.storeFile(new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer()), 'b.png', 'image/png'); return app.p.ocr(f.sha256, 'image/png'); }); assert.match(t, /Trieste/); assert.match(t.replace(/\s/g, ''), /你好世界/); });
await test('risposte di errore dei siti', async () => { const r = await inside(async () => { const r = await window.nodario.app.p.fetch('http://localhost:5197/inesistente'); return [r.status, new TextDecoder().decode(r.bytes).includes('Non trovato')]; }); assert.deepEqual(r, [404, true]); });
await test('sincronizzazione con il server', async () => {
  const sha = await inside(async (k) => { const { app } = window.nodario; const f = await app.p.storeFile(new Uint8Array(1 << 20).fill(9), 'allegato.bin', 'application/zip'); await app.a.createNote({ body: 'Con allegato', attachments: [f] }); await app.p.secretSet('sync_key', k); await app.sync.enable('http://localhost:5197'); await app.sync.run(); return f.sha256; }, key);
  const h = { authorization: `Bearer ${key}` }, b = new Uint8Array(await (await fetch(`http://localhost:5197/sync/files/${sha}/0`, { headers: h })).arrayBuffer());
  assert.equal(b.length, 1 << 20); assert.ok(b.every((x) => x === 9));
  const a = await (await fetch('http://localhost:5197/sync/agents', { method: 'POST', headers: h, body: JSON.stringify({ name: 'Prova', perms: ['write'] }) })).json();
  await fetch('http://localhost:5197/api/notes', { method: 'POST', headers: { authorization: `Bearer ${a.key}` }, body: JSON.stringify({ text: 'Dall’agente' }) });
  assert.equal(await inside(async () => { const { app } = window.nodario; await app.sync.run(); const r = await app.a.db.query("SELECT body FROM notes WHERE pending = 1"); await app.sync.disable(); return r[0]?.body; }), 'Dall’agente');
});
await test('backup con password e ripristino', async () => { const r = await inside(async () => { const { app, core } = window.nodario; const p = []; await core.writeBackup(app.a, app.p.files, async (c) => { p.push(c.slice()); }, { password: 'pàssword 密码' }); const f = await app.p.storeFile(new Uint8Array(await new Blob(p).arrayBuffer()), 'b.nodario', 'application/octet-stream'); const src = { size: f.size, read: (o, n) => app.p.files.read(f.sha256, o, n) }; const wrong = await core.prepareRestore(app.a, app.p.files, src, 'no').then(() => 'aperto', (e) => e.code); const x = await core.prepareRestore(app.a, app.p.files, src, 'pàssword 密码'); const o = { wrong, fresh: x.fresh, same: x.same > 0 }; await x.cancel(); return o; }, null, 90_000); assert.deepEqual(r, { wrong: 'WRONG_PASSWORD', fresh: 0, same: true }); });
await test('modello di significato sul telefono', async () => {
  const t = Date.now(); await inside(() => window.nodario.local.getLocal(), null, 240_000); const download = Date.now() - t;
  const r = await inside(async () => { const { app, meaning } = window.nodario; const id = await app.a.createNote({ body: 'Il mio gatto dorme sul divano tutto il giorno' }); await app.a.createNote({ body: 'Ricetta della focaccia con olio e sale grosso' }); await app.a.createNote({ body: 'Orari dei treni per Trieste' }); await app.a.createNote({ body: 'Appunti di fisica quantistica' }); const e = await meaning.embedder(); for (const n of await app.a.list({}, 50)) await app.mean.index(n.id, e); const t = performance.now(), q = await app.mean.search('un felino che riposa', e, 5), ms = performance.now() - t, zh = await app.mean.search('一只睡觉的猫', e, 5); return { first: q[0]?.id === id, zh: zh[0]?.id === id, ricerca_ms: Math.round(ms) }; }, null, 180_000);
  assert.ok(r.first); assert.ok(r.zh); return { scaricamento_ms: download, ricerca_ms: r.ricerca_ms };
});
await test('studio: corso, domande, voto, importazione', async () => {
  const r = await inside(async () => {
    const { app, core } = window.nodario, a = app.a, s = a.study, c = await s.createCourse({ name: 'Prova', color: 'blue', icon: 'code', topics: ['Uno'] }), [x] = await s.topics(c);
    const id = await a.createNote({ body: 'Strati\n\nChi instrada? :: Il router\nChi traduce i nomi? :: Il DNS' }); await s.putNotes(x.id, [id]);
    const l = await s.session(10), g = await s.grade(l[0], 3, { answer: null, ms: 900, mode: 'review' }), left = (await s.session(10)).length; await s.ungrade(g.review); const back = (await s.session(10)).length;
    const f = await app.p.storeFile(new TextEncoder().encode('# Importata\n\nTesto con `codice`'), 'i.md', 'text/markdown'), p = await core.planImport(a, [{ name: 'i.md', source: { size: f.size, read: (o, n) => app.p.files.read(f.sha256, o, n) } }]);
    const rec = await core.runImport(a, app.p.files, p, { name: 'i.md', folders: true }), undone = await core.undoImport(a, rec.id); await s.removeCourse(c);
    return [l.length, left, back, rec.notes, undone];
  }); assert.deepEqual(r, [2, 1, 2, 1, 1]);
});
await test('fase 2: mazzo di Anki, esame, tipi di domanda, promemoria', async () => {
  const deck = readFileSync(new URL('../../packages/core/test/mazzi/nuovo.apkg', import.meta.url)).toString('base64');
  const r = await inside(async (deck) => {
    const { app, core } = window.nodario, a = app.a, f = await app.p.storeFile(Uint8Array.from(atob(deck), (c) => c.charCodeAt(0)), 'nuovo.apkg', 'application/octet-stream');
    const p = await core.planCards(a, [{ name: f.name, source: { size: f.size, read: (o, n) => app.p.files.read(f.sha256, o, n) } }]), rec = await core.runCards(a, app.p.files, p, { name: 'nuovo', create: { name: 'Mazzo', color: 'green', icon: 'code' }, about: 'Dal mazzo', history: true, untitled: 'Carte' });
    const c = (await a.study.courses()).find((x) => x.name === 'Mazzo'), l = await core.examQuestions(a, { course: c.id, size: 10 }); await core.saveExam(a, 'p', l.map((q) => ({ question_id: q.id, note_id: q.note_id, score: 1, answer: 'x', ms: 10 })));
    const got = await core.examResult(a, 'p'), pr = await core.progress(a, c.id), hard = (await core.hardQuestions(a)).length, bell = (await core.reminders(a, '19:00')).length > 0;
    await app.p.remind([{ at: Date.now() + 86_400_000, title: 'Prova', text: 'x' }], 'Ripasso'); await app.p.remind([], 'Ripasso'); const can = typeof (await app.p.canNotify(false));
    await core.undoImport(a, rec.id); return [rec.cards, l.length, got.score, pr.days.at(-1).n, hard, bell, can, (await a.study.courses()).some((x) => x.id === c.id)];
  }, deck); assert.deepEqual(r, [308, 10, 1, 10, 0, true, 'boolean', false]);
});
await test('fase 3: lacuna, prompt negli appunti, risposta letta, annulla tutto', async () => {
  const r = await inside(async () => {
    const { app, core } = window.nodario, a = app.a, s = a.study, c = await s.createCourse({ name: 'Lacune', color: 'red', icon: 'code', topics: ['Vuoto'] }), [t] = await s.topics(c), open = (await core.gaps(a, c)).open;
    await core.saveRequest(a, { id: 'prova-android', kind: 'gaps', course: c, payload: await core.planRequest(a, { course: c, kind: 'gaps', want: core.WANT, gaps: open }) }); const rq = await core.request(a, 'prova-android'), prompt = await core.promptOf(a, rq, 0);
    // Gli appunti di Android si leggono dal lato nativo: «Condividi» e «Copia» delle altre app finiscono lì.
    const text = JSON.stringify({ format: core.FORMAT, request: rq.code, block: 1, notes: [{ topic: 'A1', title: 'Città', text: 'Perché è così: 汉字.' }], questions: [{ topic: 'A1', note: 'NA1', kind: 'open', prompt: 'Perché?', answer: 'È così.', quote: 'è così' }] });
    const box = document.createElement('textarea'); box.value = text; document.body.append(box); box.select(); document.execCommand('copy'); box.remove(); const read = await app.p.pasted();
    const got = await core.importReply(a, rq.id, read ?? ''), n = await core.applyRequest(a, rq.id), made = (await s.topicQuestions(t.id)).length; await core.undoRequest(a, rq.id); const left = (await s.topicQuestions(t.id)).length; await s.removeCourse(c);
    return [open.length > 0, prompt.includes('Vuoto'), read === text, got.added, n, made, left];
  }); assert.deepEqual(r, [true, true, true, 2, 2, 1, 0]);
});
await test('fase 4: Python, JavaScript e SQL sul telefono', async () => {
  const r = await inside(async () => {
    const { lab, judge } = window.nodario, t = performance.now(), a = await lab.run({ lang: 'python', code: 'print("è 汉字")\n2 ** 70' }), first = Math.round(performance.now() - t), u = performance.now(), b = await lab.run({ lang: 'python', code: '1 / 0' }), again = Math.round(performance.now() - u);
    const js = await lab.run({ lang: 'javascript', code: 'console.log([1, 2])' }), sql = await lab.run({ lang: 'sql', code: 'create table t(a); insert into t values (7); select a from t' }), loop = await lab.run({ lang: 'python', code: 'while True: pass' });
    const j = await judge.judge({ answer: '```python\ndef f(n):\n    return n * 2\n```', extra: JSON.stringify({ lang: 'python', tests: [{ run: 'f(2)', want: '4' }] }) }, 'def f(n): return n + n');
    return { first, again, got: [a.out, a.value, b.error, b.line, js.out, sql.tables[0]?.rows[0][0], loop.error, j.score] };
  }, null, 120_000); assert.deepEqual(r.got, ['è 汉字\n', '1180591620717411303424', 'ZeroDivisionError: division by zero', 1, '[1, 2]\n', '7', 'TIMEOUT', 1]); return { prima_volta_ms: r.first, poi_ms: r.again };
});
await test('fase 4: uno strumento funziona e non esce dal riquadro', async () => {
  const r = await inside(async () => {
    const { app, core, stack } = window.nodario, wait = (ms) => new Promise((ok) => setTimeout(ok, ms)), said = []; addEventListener('message', (e) => { if (e.data?.prova) said.push(e.data.prova); });
    const id = await core.addLab(app.a, { kind: 'tool', title: 'Prova', body: '<!doctype html><html><a id="l" href="https://example.com/link">x</a><script>const say = (x) => parent.postMessage({ prova: x }, "*"); say("vivo"); fetch("https://example.com/").then(() => say("RETE"), () => say("chiuso")); document.getElementById("l").click(); setTimeout(() => { location.href = "https://example.com/via"; }, 300); setTimeout(() => { location.href = "intent://example.com#Intent;scheme=https;end"; }, 600);</script></html>' });
    window.nodario.open({ name: 'tool', id }); await wait(4000); const here = document.visibilityState, frames = document.querySelectorAll('iframe.page-frame').length; stack.set([]); await core.removeLab(app.a, id); return [said, here, frames, location.hostname];
  }); assert.deepEqual(r, [['vivo', 'chiuso'], 'visible', 1, 'localhost']);
});
await test('5.000 note', () => inside(async () => { const { app, core } = window.nodario; await core.seedDemo(app.a, 5000); await app.a.flushIndex(); const r = {}; for (const q of ['farina', 'perch', '汉字', 'grafia', 'neuroni sonno']) { const t = performance.now(); await app.a.search(q); r[q] = Math.round(performance.now() - t); } const t = performance.now(); await app.a.createNote({ body: 'misura' }); r.salvataggio = Math.round(performance.now() - t); return r; }, null, 240_000));
writeFileSync(`${out}/parti-native.json`, JSON.stringify(report, null, 1));
ws.close(); await mf.dispose();
process.exit(bad ? 1 : 0);
