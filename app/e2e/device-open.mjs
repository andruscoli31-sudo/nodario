// Quanto passa dal tocco sull'icona alle note sullo schermo, con l'archivio pieno. Argomenti: cartella, orario di partenza del telefono;
// con "riempi" al posto dell'orario mette prima 5.000 note e un corso, con "conta" controlla che dopo l'aggiornamento ci sia ancora tutto, identico.
import { readFileSync, writeFileSync } from 'node:fs';
const [, , out, t0] = process.argv, file = `${out}/parti-native.json`;
const page = (await (await fetch('http://localhost:9223/json')).json()).find((x) => x.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((ok) => { ws.onopen = ok; });
const answer = new Promise((ok) => { ws.onmessage = (m) => ok(JSON.parse(m.data).result.result.value); });
if (t0 === 'riempi' || t0 === 'conta') {
  const sum = `const s = async () => { const q = (x) => window.nodario.app.a.db.query(x), r = [await q("SELECT id, title, body, created_at FROM notes ORDER BY id"), await q("SELECT id, name FROM courses ORDER BY id"), await q("SELECT id, topic_id, note_id, kind, prompt, answer FROM questions ORDER BY id"), await q("SELECT question_id, rating, created_at FROM reviews ORDER BY id"), await q("SELECT question_id, due, stability, reps, lapses FROM memory ORDER BY question_id")]; const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(r))); return r.map((x) => x.length).join(' ') + ' ' + [...new Uint8Array(h)].join(''); };`;
  setTimeout(() => { console.error('Riempimento troppo lento'); process.exit(1); }, 120_000);
  ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { awaitPromise: true, returnByValue: true, expression: `(async () => { ${sum} const { app, core } = window.nodario; ${t0 === 'riempi' ? `await core.seedDemo(app.a, 5000); await app.a.flushIndex(); const st = app.a.study, c = await st.createCourse({ name: 'Prova', color: 'blue', icon: 'code', topics: ['Uno'] }), [x] = await st.topics(c), n = await app.a.createNote({ body: 'Strati\\n\\nChi instrada? :: Il router\\nChi traduce i nomi? :: Il DNS' }); await st.putNotes(x.id, [n]); for (const y of await st.session(5)) await st.grade(y, 3);` : ''} return s(); })()` } }));
  const now = await answer; console.log('note e impronta:', now);
  if (t0 === 'riempi') { writeFileSync(`${out}/archivio-vecchio.txt`, now); process.exit(0); }
  const same = now === readFileSync(`${out}/archivio-vecchio.txt`, 'utf8'); console.log(same ? 'Aggiornamento: note, corsi, domande e ripassi ci sono tutti, identici' : 'Aggiornamento: ARCHIVIO DIVERSO'); process.exit(same ? 0 : 1);
}
setTimeout(() => { console.error('La pagina non risponde'); process.exit(1); }, 20_000);
ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { returnByValue: true, expression: `(() => { const m = performance.getEntriesByName('note-visibili')[0]; return { paint: performance.timeOrigin + (m?.startTime ?? NaN), page: Math.round(m?.startTime), rows: document.querySelectorAll('.row').length }; })()` } }));
const r = await answer, all = JSON.parse(readFileSync(file, 'utf8'));
(all['apertura con 5.000 note'] ??= []).push({ dal_tocco_ms: Math.round(r.paint - Number(t0)), di_cui_pagina_ms: r.page, righe: r.rows });
console.log(all['apertura con 5.000 note'].at(-1)); writeFileSync(file, JSON.stringify(all, null, 1)); ws.close();
process.exit(r.rows ? 0 : 1);
