// Il Diario dentro Android vero (emulatore): importazione dalla 5.1.0, passaggio con Nodario, server e AI con un client MCP vero, promemoria.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { startServer } from '../../server/test/local.mjs';
const [, , out, P] = process.argv, key = 'chiave-del-server-per-le-prove-0123456789', report = {};
const old = new URL('../../diario/tests/fixtures/v510/', import.meta.url), counts = JSON.parse(readFileSync(new URL('conteggi.json', old), 'utf8'));
const adb = (...a) => execFileSync('adb', a, { encoding: 'utf8', maxBuffer: 1 << 28 });
const sh = (...a) => adb('shell', ...a);
const pause = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
const until = async (what, fn, ms = 25_000) => { const end = Date.now() + ms; let last; while (Date.now() < end) { try { last = await fn(); if (last) return last; } catch (e) { last = e.message; } await pause(400); } throw new Error(`mai successo: ${what} (${JSON.stringify(last)})`); };
const shot = (n) => writeFileSync(`${out}/diario-${n}.png`, execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1 << 28 }));
const start = (activity) => sh('am', 'start', '-W', '-n', `${P}/app.nodario.android.${activity}`);
const front = () => /topResumedActivity=.*?\/(\S+)/.exec(sh('dumpsys', 'activity', 'activities'))?.[1] ?? '';

/** Pagina di una delle due app, trovata dal suo indirizzo. */
async function page(match) {
  adb('forward', 'tcp:9224', `localabstract:webview_devtools_remote_${sh('pidof', P).trim()}`);
  const t = await until(`pagina ${match}`, async () => (await (await fetch('http://localhost:9224/json')).json()).find((x) => x.type === 'page' && match(x.url)));
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  let n = 0; const wait = new Map(); ws.onmessage = (m) => { const d = JSON.parse(m.data); wait.get(d.id)?.(d); };
  const run = async (fn, arg) => {
    const id = ++n, answer = new Promise((ok, no) => { wait.set(id, ok); setTimeout(() => no(new Error('tempo scaduto')), 60_000); });
    ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression: `(${fn})(${JSON.stringify(arg ?? null)})`, awaitPromise: true, returnByValue: true, userGesture: true } }));
    const r = (await answer).result; if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'errore'); return r.result.value;
  };
  const see = (sel, text) => until(`${sel} ${text ?? ''}`, () => run(([s, x]) => [...document.querySelectorAll(s)].some((e) => e.getClientRects().length && (!x || x.split('|').some((y) => e.textContent.includes(y)))), [sel, text]));
  const tap = async (sel, text) => { await see(sel, text); await run(([s, x]) => [...document.querySelectorAll(s)].findLast((e) => e.getClientRects().length && (!x || e.textContent.includes(x))).click(), [sel, text]); };
  const type = async (sel, v) => { await see(sel); await run(([s, x]) => { const e = document.querySelector(s); e.focus(); document.execCommand('selectAll'); document.execCommand('insertText', false, x); }, [sel, v]); };
  return { run, see, tap, type, close: () => ws.close() };
}
const id = (x) => `[data-testid="${x}"]`;
const isDiary = (u) => u.includes('/diario/'), isNodario = (u) => !u.includes('/diario/');
/** La striscia dietro l'orologio ha lo stesso colore della pagina: si legge dall'immagine vera dello schermo. */
const stripes = async (n) => {
  const [bar, body] = await d.run(async (b64) => { const i = new Image(); i.src = 'data:image/png;base64,' + b64; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0); return [[...g.getImageData(i.width / 2, 8, 1, 1).data], getComputedStyle(document.body).backgroundColor.match(/\d+/g).map(Number)]; }, readFileSync(`${out}/diario-${n}.png`).toString('base64'));
  assert.ok([0, 1, 2].every((k) => Math.abs(bar[k] - body[k]) <= 3), `striscia ${bar} invece di ${body}`);
};
let bad = 0;
const test = async (name, fn) => { const t = Date.now(); try { report[name] = (await fn()) ?? 'ok'; console.log('✓', name, JSON.stringify(report[name]), `${Date.now() - t} ms`); } catch (e) { bad++; report[name] = `NO: ${e.message}`; console.log('✗', name, e.message); try { shot(`errore-${bad}`); } catch { /* senza immagine */ } } };
const state = (p) => p.run(async () => { const s = await window.__diario.repo.snapshot(''); let foto = 0; for (const x of s.photos) foto += (await window.__diario.repo.getBlob(x.blobKey))?.size > 0 ? 1 : 0; return { ...Object.fromEntries(['days', 'notes', 'events', 'photos', 'categories', 'places', 'countdowns', 'counters', 'calendars'].map((k) => [k, s[k].length])), foto }; });

const mf = await startServer({ key, port: 5197 }); await mf.ready;
adb('reverse', 'tcp:5197', 'tcp:5197');
sh('pm', 'grant', P, 'android.permission.POST_NOTIFICATIONS'); sh('appops', 'set', P, 'SCHEDULE_EXACT_ALARM', 'allow');
let d;
/** Di norma il Diario vieta gli screenshot: qui servono. */
const visible = async () => { await d.run(() => window.Capacitor.Plugins.DiarioNative.setSecure({ enabled: false })); await pause(4000); };

await test('due icone e due finestre', async () => {
  const l = sh('cmd', 'package', 'query-activities', '--brief', '-a', 'android.intent.action.MAIN', '-c', 'android.intent.category.LAUNCHER');
  assert.ok(l.includes(`${P}/app.nodario.android.MainActivity`) && l.includes(`${P}/app.nodario.android.DiarioActivity`), l);
  start('MainActivity'); start('DiarioActivity');
  await until('due finestre nelle recenti', () => { const r = sh('dumpsys', 'activity', 'recents'); return r.includes(`${P}.diario`) && new RegExp(`${P}(?!\\.diario)[ }]`).test(r); });
});
await test('importa il backup cifrato della 5.1.0', async () => {
  d = await page(isDiary); await pause(1500); await d.see(id('ob-start')); await visible(); shot('primo-avvio');
  await d.tap(id('ob-start'));
  // il selettore di file di Android non si comanda da qui: il file arriva alla pagina come se fosse stato scelto
  await d.run(([b64]) => { const click = HTMLInputElement.prototype.click; HTMLInputElement.prototype.click = function () { if (this.type !== 'file') return click.call(this); HTMLInputElement.prototype.click = click; const t = new DataTransfer(); t.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'diario.diario')); this.files = t.files; this.dispatchEvent(new Event('change')); }; }, [readFileSync(new URL('backup-cifrato.diario', old)).toString('base64')]);
  await d.tap(id('import-file')); await d.type('input[type=password]', 'frase di prova'); await d.tap('[role=alertdialog] .btn-primary');
  await d.see(id('import-preview'), '3 foto|3 photos'); await d.tap(id('import-apply')); await d.see('*', 'Le voci del backup ci sono tutte.|Every item in the backup is here.'); shot('importazione'); await d.tap(id('ob-open')); await d.see(id('sheet'));
  assert.deepEqual(await state(d), { ...counts, foto: counts.photos }); return counts;
});
await test('i dati restano dopo la chiusura forzata', async () => {
  d.close(); sh('am', 'force-stop', P); start('DiarioActivity'); d = await page(isDiary); await d.see(id('sheet')); await visible(); shot('oggi'); await stripes('oggi');
  assert.deepEqual(await state(d), { ...counts, foto: counts.photos });
});
await test('note di Nodario nel Diario, mai le private', async () => {
  start('MainActivity'); const n = await page(isNodario); await until('Nodario pronto', () => n.run(() => !!window.nodario?.app?.a));
  await n.run(async () => { const { a } = window.nodario.app; await a.createNote({ body: 'Domande per il perito\nSul tetto' }); await a.createNote({ body: 'Perito, cosa segreta', private: true }); });
  const r = await d.run(() => window.Capacitor.Plugins.DiarioNative.notesFind({ words: ['perito'], limit: 9 })); assert.deepEqual(r.notes.map((x) => x.title), ['Domande per il perito']); n.close();
});
await test('da un impegno a una nota nuova, e Indietro riporta al Diario', async () => {
  start('DiarioActivity'); await d.run(() => window.__diario.openLayer({ type: 'event', eventId: [...window.__diario.eventIndex.all()][0].id, originalDate: [...window.__diario.eventIndex.all()][0].start.slice(0, 10) }));
  await d.tap(id('new-note')); await until('Nodario davanti', () => front().includes('MainActivity')); const n = await page(isNodario); await n.see('.note-title, .body'); shot('nota-da-impegno');
  await until('voce collegata nella nota', () => n.run(() => [...document.querySelectorAll('.sec')].some((x) => /Nel Diario|In the Diary/.test(x.textContent) && x.querySelector('.conn'))), 8000).catch(async () => { sh('input', 'keyevent', 'KEYCODE_HOME'); start('MainActivity'); await n.see('.sec .conn'); });
  sh('input', 'keyevent', 'KEYCODE_BACK'); await until('Diario davanti', () => front().includes('DiarioActivity')); n.close();
});
await test('un’AI propone, accetto, il server e il widget lo sanno', async () => {
  await d.run(() => { while (window.__diario.layers.value.length) window.__diario.layers.value = window.__diario.layers.value.slice(0, -1); });
  await d.run(() => window.__diario.openLayer({ type: 'tool', name: 'sync' })); await d.type(id('sync-url'), 'http://localhost:5197'); await d.type(id('sync-key'), key); await d.tap(id('sync-connect')); await d.see('*', 'Tutto inviato|Everything sent');
  const h = { authorization: `Bearer ${key}` }, made = await (await fetch('http://localhost:5197/diary/agents', { method: 'POST', headers: h, body: JSON.stringify({ name: 'Claude di prova', perms: ['diary_read', 'diary_propose'] }) })).json();
  const mcp = new Client({ name: 'prova', version: '1.0.0' }); await mcp.connect(new StreamableHTTPClientTransport(new URL('http://localhost:5197/mcp'), { requestInit: { headers: { authorization: `Bearer ${made.key}` } } }));
  const tools = (await mcp.listTools()).tools, propose = tools.find((t) => /propo/.test(t.name) && !/esito|status|list/.test(t.name)), field = Object.keys(propose.inputSchema.properties).find((k) => /prop|event|items/.test(k));
  const today = sh('date', '+%Y-%m-%d').trim();
  const r = await mcp.callTool({ name: propose.name, arguments: { [field]: [{ title: 'Visita dal perito', start: `${today}T21:00`, end: `${today}T22:00`, source: 'Email di prova', reason: 'Appuntamento confermato', ref: 'mail-1' }] } }); assert.ok(!r.isError, JSON.stringify(r));
  await d.run(() => window.__diario.syncNow()); await d.run(() => window.__diario.openLayer({ type: 'tool', name: 'proposals' })); await d.see(id('ticket'), 'Visita dal perito'); await pause(3000); shot('proposte'); await stripes('proposte');
  await d.tap(id('accept')); await until('impegno accettato', () => d.run(() => [...window.__diario.eventIndex.all()].some((e) => e.title === 'Visita dal perito')));
  await d.run(() => window.__diario.syncNow()); assert.equal((await (await fetch('http://localhost:5197/diary/pending', { headers: h })).json()).count, 0); await mcp.close();
});
await test('un promemoria arriva ad app chiusa', async () => {
  await d.run(async () => { const w = window.__diario, x = new Date(Date.now() + 75_000), p = (n) => String(n).padStart(2, '0'), at = (y) => `${y.getFullYear()}-${p(y.getMonth() + 1)}-${p(y.getDate())}T${p(y.getHours())}:${p(y.getMinutes())}`; w.settings.value = { ...w.settings.value, remindersEnabled: true }; const e = { id: 'e-promemoria', title: 'Suona adesso', note: '', start: at(x), end: at(new Date(x.getTime() + 3.6e6)), categoryId: null, reminders: [0], createdAt: Date.now(), updatedAt: Date.now() }; await w.repo.put('events', e); await w.reloadAll(true); });
  await until('promemoria programmato', async () => (await d.run(() => window.Capacitor.Plugins.LocalNotifications.getPending())).notifications.some((x) => x.title.includes('Suona adesso')), 15_000);
  await pause(1500); d.close(); sh('input', 'keyevent', 'KEYCODE_HOME'); sh('am', 'kill', P); const t = Date.now();
  await until('notifica sullo schermo', () => sh('dumpsys', 'notification', '--noredact').includes('Suona adesso'), 150_000); sh('cmd', 'statusbar', 'expand-notifications'); await pause(1500); shot('promemoria'); sh('cmd', 'statusbar', 'collapse'); return `${Math.round((Date.now() - t) / 1000)} s`;
});
writeFileSync(`${out}/diario.json`, JSON.stringify(report, null, 1));
await mf.dispose();
process.exit(bad ? 1 : 0);
