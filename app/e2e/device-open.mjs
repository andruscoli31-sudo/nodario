// Quanto passa dal tocco sull'icona alle note sullo schermo, con l'archivio pieno. Argomenti: cartella, orario di partenza del telefono.
import { readFileSync, writeFileSync } from 'node:fs';
const [, , out, t0] = process.argv, file = `${out}/parti-native.json`;
const page = (await (await fetch('http://localhost:9223/json')).json()).find((x) => x.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((ok) => { ws.onopen = ok; });
const answer = new Promise((ok) => { ws.onmessage = (m) => ok(JSON.parse(m.data).result.result.value); });
ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { awaitPromise: true, returnByValue: true, expression: `new Promise((ok) => new PerformanceObserver((l) => ok({ paint: performance.timeOrigin + l.getEntries().at(-1).startTime, page: Math.round(l.getEntries().at(-1).startTime), rows: document.querySelectorAll('.row').length })).observe({ type: 'largest-contentful-paint', buffered: true }))` } }));
const r = await answer, all = JSON.parse(readFileSync(file, 'utf8'));
all['apertura con 5.000 note'] = { dal_tocco_ms: Math.round(r.paint - Number(t0)), di_cui_pagina_ms: r.page, righe: r.rows };
console.log(all['apertura con 5.000 note']); writeFileSync(file, JSON.stringify(all, null, 1)); ws.close();
if (!r.rows) process.exit(1);
