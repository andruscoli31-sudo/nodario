// Quanto passa dal tocco sull'icona alle note sullo schermo, con l'archivio pieno. Argomenti: cartella, orario di partenza del telefono.
import { readFileSync, writeFileSync } from 'node:fs';
const [, , out, t0] = process.argv, file = `${out}/parti-native.json`;
const page = (await (await fetch('http://localhost:9223/json')).json()).find((x) => x.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((ok) => { ws.onopen = ok; });
const answer = new Promise((ok) => { ws.onmessage = (m) => ok(JSON.parse(m.data).result.result.value); });
setTimeout(() => { console.error('La pagina non risponde'); process.exit(1); }, 20_000);
ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { returnByValue: true, expression: `(() => { const m = performance.getEntriesByName('note-visibili')[0]; return { paint: performance.timeOrigin + (m?.startTime ?? NaN), page: Math.round(m?.startTime), rows: document.querySelectorAll('.row').length }; })()` } }));
const r = await answer, all = JSON.parse(readFileSync(file, 'utf8'));
all['apertura con 5.000 note'] = { dal_tocco_ms: Math.round(r.paint - Number(t0)), di_cui_pagina_ms: r.page, righe: r.rows };
console.log(all['apertura con 5.000 note']); writeFileSync(file, JSON.stringify(all, null, 1)); ws.close();
process.exit(r.rows ? 0 : 1);
