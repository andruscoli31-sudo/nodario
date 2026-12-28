// Il motore del laboratorio in un browser vero: risultati, errori, tempi, e soprattutto che il codice resti chiuso nel suo riquadro. Uso: node app/e2e/lab-engine.mjs [indirizzo]
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const url = process.argv[2] ?? 'http://localhost:5198/', b = await chromium.launch(), outside = [];
let n = 0;
// Ogni gruppo ha la sua pagina e vanno insieme: quello dei cicli infiniti aspetta apposta.
async function it(name, fn) {
  const c = await b.newContext(), p = await c.newPage(); p.on('request', (r) => { if (!/^(http:\/\/localhost|blob:|data:|about:)/.test(r.url())) outside.push(r.url()); }); p.on('pageerror', (e) => { console.log('errore di pagina', e.message); process.exitCode = 1; });
  if (process.env.VEDI) p.on('console', (m) => console.log('  ·', m.text().slice(0, 300)));
  await p.goto(url); await p.waitForFunction(() => window.nodario?.lab);
  const run = (lang, code, o = {}) => p.evaluate((j) => window.nodario.lab.run(j), { lang, code, ...o });
  try { await fn(run, p); n++; console.log('✓', name); } catch (e) { process.exitCode = 1; console.log('✗', name, '\n ', String(e.message).slice(0, 700)); }
  await c.close();
}
const is = (r, o) => { for (const [k, v] of Object.entries(o)) assert.deepEqual(r[k], v, `${k}: ${JSON.stringify(r)}`); };

await Promise.all([
it('Python: uscita, ultimo valore, prove', async (run) => {
  const t = Date.now(); is(await run('python', 'print("ciao è 你好", end="")\n1 + 1'), { out: 'ciao è 你好', value: '2' }); console.log('  prima volta', Date.now() - t, 'ms');
  const r = await run('python', 'def f(n):\n    return [n, n * 2]\ndef g(n):\n    print(n * 2)', { tests: [{ run: 'f(2)', want: '[2, 4]' }, { run: 'f(2)', want: '[2, 5]' }, { run: 'f()', want: '1' }, { run: 'g(3)', want: '6' }, { run: '0.1 + 0.2', want: '0.3' }, { run: '"a" + "b"', want: 'ab' }] });
  assert.deepEqual(r.tests.map((x) => x.ok), [true, false, false, false, true, true], JSON.stringify(r.tests)); assert.match(r.tests[2].error, /TypeError/); assert.equal(r.tests[3].printed, '6'); assert.equal(r.out, '');
}),
it('Python: errori con la riga, input, nomi nuovi ogni volta', async (run) => {
  is(await run('python', 'x = 1\nprint(x)\nprint(1 / 0)'), { out: '1\n', error: 'ZeroDivisionError: division by zero', line: 3 }); is(await run('python', 'print(x)'), { error: "NameError: name 'x' is not defined", line: 1 });
  const s = await run('python', 'x = 1\nfor i in range(3)\n  print(i)'); assert.match(s.error, /^SyntaxError/); assert.equal(s.line, 2);
  is(await run('python', 'n = int(input("Quanti? "))\nprint(n + 1)', { input: '4' }), { out: 'Quanti? 4\n5\n' }); is(await run('python', 'input()'), { error: 'NO_INPUT' }); is(await run('python', 'import pandas'), { error: 'NO_LIB:pandas' }); is(await run('python', 'import sys\nprint(1)\nsys.exit()'), { out: '1\n', error: undefined });
  assert.match((await run('python', 'def f(): return f()\nf()')).error, /RecursionError/); is(await run('python', 'import asyncio\nawait asyncio.sleep(0.01)\n"ok"'), { value: "'ok'" }); is(await run('python', 'print(2)', { setup: 'x = 1' }), { out: '2\n' });
}),
it('JavaScript: uscita, attese, errori, prove', async (run) => {
  is(await run('javascript', 'const a = [1, { b: "x" }];\nconsole.log(a, "ciao", new Map([[1, 2]]));\n1 + 1'), { out: '[1, { b: "x" }] ciao Map(1) {1 => 2}\n', value: '2' });
  is(await run('javascript', 'setTimeout(() => console.log("dopo"), 20); console.log("prima")'), { out: 'prima\ndopo\n' }); is(await run('javascript', 'const v = await Promise.resolve(3);\nconsole.log(v)'), { out: '3\n' }); is(await run('javascript', 'let i = 0; const k = setInterval(() => { console.log(++i); if (i === 3) clearInterval(k); }, 5)'), { out: '1\n2\n3\n' });
  is(await run('javascript', 'const x = 1;\n\nnull.y'), { line: 3 }); is(await run('javascript', 'Promise.reject(new Error("no"))'), { error: 'Error: no' }); const s = await run('javascript', 'let b = 1;\nlet a = ;'); assert.match(s.error, /SyntaxError/); assert.equal(s.line, 2);
  const r = await run('javascript', 'const f = (n) => ({ n, l: [n] });\nfunction g(x) { console.log(x) }', { tests: [{ run: 'f(1)', want: '{ n: 1, l: [1] }' }, { run: 'g(2)', want: '2' }, { run: 'h()', want: '2' }] }); assert.deepEqual(r.tests.map((x) => [x.ok, x.printed ?? '', !!x.error]), [[true, '', false], [false, '2', false], [false, '', true]]);
  is(await run('javascript', 'console.log(prompt("Nome? "))', { input: 'Ada' }), { out: 'Nome? Ada\nAda\n' });
}),
it('SQL: tabelle, più istruzioni, errori', async (run) => {
  const r = await run('sql', "create table t(a, b); -- prova; qui\ninsert into t values (1, 'x;y'), (2, null);\nselect * from t order by a desc;\nselect count(*) as quanti from t"); assert.deepEqual(r.tables, [{ cols: ['a', 'b'], rows: [['2', null], ['1', 'x;y']], more: 0 }, { cols: ['quanti'], rows: [['2']], more: 0 }]);
  const e = await run('sql', 'select 1;\n\nselect * from niente'); assert.match(e.error, /no such table: niente/); assert.equal(e.line, 3); is(await run('sql', 'select * from t'), { line: 1 }); is(await run('sql', 'select n from p', { setup: 'create table p(n); insert into p values (7)' }), { tables: [{ cols: ['n'], rows: [['7']], more: 0 }] });
}),
it('i cicli infiniti si fermano e poi si riparte', async (run, p) => {
  for (const [lang, code] of [['python', 'while True: print("x" * 50)'], ['javascript', 'for (;;) {}'], ['sql', 'with recursive c(x) as (select 1 union all select x + 1 from c) select count(*) from c']]) { await run(lang, lang === 'sql' ? 'select 1' : '1'); const t = Date.now(), r = await run(lang, code); assert.equal(r.error, 'TIMEOUT', JSON.stringify(r).slice(0, 200)); assert.ok(Date.now() - t < 20_000); assert.ok(r.out.length <= 20_000); }
  is(await run('python', 'print(1)'), { out: '1\n' }); const w = p.evaluate(() => window.nodario.lab.run({ lang: 'python', code: 'while True: pass' })); await p.waitForTimeout(600); await p.evaluate(() => window.nodario.lab.stop()); is(await w, { error: 'STOPPED' });
  const c = p.evaluate(() => window.nodario.lab.run({ lang: 'python', code: 'while True: pass' })); await p.evaluate(() => window.nodario.lab.stop()); is(await c, { error: 'STOPPED' }); is(await run('python', '5'), { value: '5' });
}),
it('il codice non raggiunge rete, archivio né app', async (run) => {
  const js = await run('javascript', `const tries = { rete: () => fetch('https://example.com/'), locale: () => fetch('${url}'), socket: () => new Promise((ok, no) => { const w = new WebSocket('wss://example.com'); w.onopen = ok; w.onerror = () => no(new Error('chiuso')); }), db: () => new Promise((ok, no) => { const r = indexedDB.open('x'); r.onsuccess = ok; r.onerror = () => no(r.error); }), file: () => navigator.storage.getDirectory(), copie: () => caches.open('x'), pagina: () => document.title, copione: () => importScripts('${url}'), modulo: () => import('${url}x.js') };
for (const [k, f] of Object.entries(tries)) { try { await f(); console.log(k, 'APERTO'); } catch { console.log(k, 'chiuso'); } }`); assert.doesNotMatch(js.out, /APERTO/, js.out); assert.equal(js.out.trim().split('\n').length, 9, JSON.stringify(js));
  const py = await run('python', `import js\nfrom pyodide.http import pyfetch\nr = []\nfor f in (lambda: pyfetch('https://example.com/'), lambda: js.XMLHttpRequest.new().open('GET', 'https://example.com/')):\n    try:\n        v = f()\n        if hasattr(v, '__await__'): await v\n        r.append('?')\n    except BaseException as e: r.append('chiuso')\nx = js.XMLHttpRequest.new(); x.open('GET', '${url}', False)\ntry:\n    x.send(); r.append('APERTO')\nexcept BaseException: r.append('chiuso')\nprint(r)`); assert.doesNotMatch(py.out, /APERTO/, JSON.stringify(py)); assert.match(py.out, /chiuso/);
  assert.deepEqual(outside, []);
}),
it('ogni esecuzione riparte pulita, e fermare vale anche per chi aspetta', async (run, p) => {
  is(await run('python', 'import builtins, math, random\nbuiltins.sorted = None\nmath.pi = 3\nrandom.choice = 1\nopen("x.txt", "w").write("a")\n1'), { error: undefined }); is(await run('python', 'import math, random, os\n(sorted([2, 1]), math.pi > 3.1, random.choice([5]), os.path.exists("x.txt"))'), { value: '([1, 2], True, 5, False)' });
  const w = await p.evaluate(async () => { const { run, stop, warm } = window.nodario.lab; await run({ lang: 'python', code: 'while True: pass' }).then(() => 0, () => 0); warm('python'); const r = run({ lang: 'python', code: 'print("partito")' }), t = performance.now(); stop(); const x = await r; return [x.error, performance.now() - t < 500, (await run({ lang: 'python', code: '7' })).value]; }); assert.deepEqual(w, ['STOPPED', true, '7']);
}),
it('SQL che modifica: conta come restano le tabelle', async (run, p) => {
  const judge = (answer, code) => p.evaluate(([a, code]) => window.nodario.judge.judge({ answer: '```sql\n' + a + '\n```', extra: JSON.stringify({ lang: 'sql', setup: 'create table libri(t, prezzo); insert into libri values (1, 10), (2, 20)' }) }, code).then((v) => v.score), [answer, code]);
  const up = 'update libri set prezzo = prezzo * 2'; assert.deepEqual([await judge(up, 'update libri set prezzo = prezzo + prezzo;'), await judge(up, 'delete from libri'), await judge(up, 'update libri set prezzo = 0'), await judge(up, 'select 1')], [1, 0, 0, 0]);
  assert.equal(await judge('select t, rank() over (order by prezzo) as r from libri', 'select t, rank() over (order by prezzo) as r from libri order by t desc'), 1); assert.equal(await judge('select t from libri order by t', 'select t from libri order by t desc'), 0);
}),
it('le domande si giudicano da sole', async (run, p) => {
  const judge = (q, code) => p.evaluate(([q, code]) => window.nodario.judge.judge(q, code), [{ answer: q.answer, extra: JSON.stringify(q.extra) }, code]), F = (l, s) => `\`\`\`${l}\n${s}\n\`\`\``;
  const q = { answer: F('python', 'def f(n):\n    return n * 2'), extra: { lang: 'python', tests: [{ run: 'f(2)', want: '4' }, { run: 'f(0)', want: '0' }, { run: 'f(3)', want: '6' }] } };
  assert.equal((await judge(q, 'def f(n): return n + n')).score, 1); assert.equal((await judge(q, 'def f(n): return n ** 2')).score, 0.5); assert.equal((await judge(q, 'def f(n) return')).score, 0); assert.equal((await judge(q, 'def g(n): return n')).score, 0);
  const s = { answer: F('sql', 'select n from p where n > 1'), extra: { lang: 'sql', setup: 'create table p(n); insert into p values (1),(2),(3)' } }; assert.equal((await judge(s, 'select n from p where n >= 2 order by n desc')).score, 1); assert.equal((await judge(s, 'select n from p')).score, 0);
  const o = { answer: F('javascript', 'console.log(1)'), extra: { lang: 'javascript' } }; assert.equal((await judge(o, 'console.log("1 ")')).score, 1); assert.equal((await judge(o, 'console.log(2)')).score, 0);
}),
]);
console.log(n, 'prove riuscite'); await b.close();
