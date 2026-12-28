// Accessibilità: ogni schermata in chiaro e scuro, poi con testo ingrandito. Fallisce se trova problemi seri.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url), { chromium } = require('playwright'), axe = require.resolve('axe-core/axe.min.js');
const BASE = process.env.BASE ?? 'http://localhost:5198/', out = process.argv[2];
import { seedLab } from './lab.mjs';
import { seedBridge, seedKinds, seedStudy } from './studio.mjs';
const b = await chromium.launch(), only = process.env.SOLO, [part, of] = (process.env.PARTE ?? '1/1').split('/').map(Number);
let bad = 0;
const go = (page) => async (p) => p.evaluate((n) => window.nodario.open({ name: 'settings', page: n }), page);
const view = (v, wait) => async (p, d) => { await p.evaluate((x) => window.nodario.open(x), v(d)); await p.waitForSelector(wait); };
const screens = {
  oggi: async () => {}, note: async (p) => { await p.click('.bar button:nth-child(4)'); }, cerca: async (p) => { await p.click('.bar button:nth-child(5)'); await p.fill('input[type=search]', 'forno'); await p.waitForSelector('.row'); }, rivedere: async (p) => { await p.click('.bar button:nth-child(1)'); await p.click('.to-sort'); }, rete: async (p) => { await p.click('.bar button:nth-child(4)'); await p.click('[aria-label="Rete"]'); await p.waitForTimeout(500); },
  cattura: async (p) => { await p.click('.plus'); }, nota: async (p) => { await p.click('.row >> nth=2'); await p.waitForTimeout(300); }, chiedi: async (p) => p.evaluate(() => window.nodario.open({ name: 'ask' })),
  impostazioni: go(), categorie: go('categories'), ai: go('ai'), backup: go('backup'), sync: go('sync'), cestino: go('trash'), licenze: go('licenses'), studio: go('study'), importa: go('import'),
  corsi: async (p) => { await p.click('.bar button:nth-child(2)'); await p.waitForSelector('.course'); }, corso: view((d) => ({ name: 'course', id: d.py }), '.stops li'), ordina: async (p, d) => { await screens.corso(p, d); await p.click('[aria-label="Riordina gli argomenti"]'); }, argomento: view((d) => ({ name: 'topic', id: d.topic }), '.with-remove'),
  domanda: async (p, d) => { await screens.argomento(p, d); await p.click('text=Nuova domanda'); }, 'nuovo corso': async (p, d) => { await screens.corsi(p, d); await p.click('[aria-label="Nuovo corso"]'); }, formattata: view((d) => ({ name: 'note', id: d.dict }), '.hljs-string'), modifica: async (p, d) => { await screens.formattata(p, d); await p.click('.over [aria-label="Modifica"]'); await p.waitForSelector('.editor'); },
  ripasso: view(() => ({ name: 'session', size: 5 }), '.show'), soluzione: async (p, d) => { await view((x) => ({ name: 'session', size: 1, ids: [x.key] }), '.show')(p, d); await p.fill('.ask-side textarea', 'la mia risposta'); await p.click('.show'); }, fine: view(() => ({ name: 'session', size: 5, topic: 'nessuno' }), '.end'), controlla: async (p) => { await p.click('.to-check'); await p.waitForSelector('.card'); },
  progressi: view(() => ({ name: 'progress' }), '.legend'), difficili: view(() => ({ name: 'hard' }), '.tries'), risultato: view(() => ({ name: 'result', id: 'prova' }), '.meters'), carte: go('cards'),
  breve: view((d) => ({ name: 'session', size: 1, ids: [d.k.short] }), '.gaps'), spazi: async (p, d) => { await view(() => ({ name: 'session', size: 1, ids: [d.k.cloze] }), '.gaps')(p, d); await p.fill('.gaps input >> nth=0', 'chiave'); await p.click('.show'); await p.waitForSelector('.outcome'); }, scelta: async (p, d) => { await view(() => ({ name: 'session', size: 1, ids: [d.k.choice] }), '.picks')(p, d); await p.click('.picks button'); }, passi: async (p, d) => { await view(() => ({ name: 'session', size: 1, ids: [d.k.order] }), '.picks')(p, d); await p.click('.picks button'); },
  'nuovo esame': async (p, d) => { await screens.corso(p, d); await p.click('text=Fai un esame di prova'); await p.waitForSelector('.sheet .chip'); }, esame: async (p, d) => { await screens['nuovo esame'](p, d); await p.click('.sheet .chip:has-text("20 min")'); await p.click('.sheet .primary'); await p.waitForSelector('.exam .prompt'); }, consegna: async (p, d) => { await screens.esame(p, d); await p.click('.foot [aria-label="Consegna"]'); },
  'corso con lacune': view((d) => ({ name: 'course', id: d.py }), '.gapbox'), lacune: async (p, d) => { await view((x) => ({ name: 'gaps', course: x.py }), '.gap')(p, d); await p.click('.gap-main'); }, prepara: view((d) => ({ name: 'fill', kind: 'gaps', course: d.py, keys: [`more:${d.topic}`] }), '.pticket pre'), prompt: async (p, d) => { await screens.prepara(p, d); await p.click('.pticket .btn'); await p.waitForSelector('pre.full'); },
  incolla: view((d) => ({ name: 'request', id: d.x.ids.paste }), '.legs'), 'incolla a mano': async (p, d) => { await screens.incolla(p, d); await p.click('text=Incolla a mano'); }, proposte: view((d) => ({ name: 'request', id: d.x.ids.check }), '.bad-box'), arrivo: view((d) => ({ name: 'request', id: d.x.ids.done, step: 'end' }), '.arrival li'), spiega: view((d) => ({ name: 'explain', topic: d.topic }), '.tale'), parere: view((d) => ({ name: 'request', id: d.x.ids.explain }), '.feedback'), osservazioni: view((d) => ({ name: 'note', id: d.dict }), '.remark'), 'nota dell’AI': async (p) => { const id = await p.evaluate(() => window.nodario.app.a.db.query('SELECT note_id AS id FROM questions WHERE verify = 1').then((r) => r[0].id)); await view(() => ({ name: 'note', id }), '.ai-tag')(p); }, tutor: view((d) => ({ name: 'tutor', topic: d.topic }), '.talk'),
  promemoria: async (p) => { await go('study')(p); await p.evaluate(() => window.nodario.app.a.setSetting('remind', { on: true, time: '19:00' })); await p.evaluate(() => window.nodario.app.a.store.notify()); await p.waitForSelector('[type=time]'); },
  laboratorio: view(() => ({ name: 'lab' }), '.sims'), codice: async (p, d) => { await view((x) => ({ name: 'code', id: x.l.code }), '.codebox')(p, d); await p.click('.labfoot .main'); await p.waitForSelector('.console pre', { timeout: 25_000 }); }, 'domanda dal codice': async (p, d) => { await view((x) => ({ name: 'code', id: x.l.code }), '.codebox')(p, d); await p.click('.labfoot .btn'); await p.click('text=Crea una nota con questo codice'); await p.waitForSelector('.sheet .code-stack'); },
  'errore nel codice': async (p) => { await p.evaluate(() => window.nodario.open({ name: 'code', start: { lang: 'javascript', body: 'const a = 1;\nb.c' } })); await p.click('.labfoot .main'); await p.waitForSelector('.run-error', { timeout: 25_000 }); }, tabella: async (p) => { await p.evaluate(() => window.nodario.open({ name: 'code', start: { lang: 'sql', body: 'select 1 as uno, null as due' } })); await p.click('.labfoot .main'); await p.waitForSelector('.console .table', { timeout: 25_000 }); },
  strumento: view((d) => ({ name: 'tool', id: d.l.tool }), 'iframe.page-frame'), 'nuovo strumento': view(() => ({ name: 'tool' }), '.footbar'), progetto: view((d) => ({ name: 'project', id: d.l.project }), '.legs4'), 'domanda di codice': view((d) => ({ name: 'session', size: 1, ids: [d.l.q] }), '.code-answer'), 'codice giudicato': async (p, d) => { await screens['domanda di codice'](p, d); await p.fill('.code-answer textarea', 'def doppio(n): return 4'); await p.click('.foot .show'); await p.waitForSelector('.tests', { timeout: 25_000 }); }, 'prepara progetto': view((d) => ({ name: 'fill', kind: 'project', course: d.py }), '.pticket'),
  ...Object.fromEntries(['sort', 'search', 'path', 'binary', 'gradient', 'neuron', 'temperature'].map((id) => [`simulatore ${id}`, view(() => ({ name: 'sim', id }), '.stage')])),
  componenti: async (p) => { await p.goto(BASE + '#componenti'); await p.reload(); await p.waitForSelector('.top'); await p.waitForTimeout(400); },
};
await Promise.all([['light', 1], ['dark', 1], ['light', 1.6]].map(async ([scheme, zoom]) => {
  const c = await b.newContext({ viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true, colorScheme: scheme, locale: 'it-IT', reducedMotion: 'reduce' });
  await c.route((u) => u.hostname !== new URL(BASE).hostname && u.protocol.startsWith('http'), (r) => r.abort());
  const p = await c.newPage(); p.setDefaultTimeout(6000);
  await p.goto(BASE); await p.waitForSelector('.plus');
  await p.evaluate(async () => { const { app, core } = window.nodario; await core.seedDemo(app.a, 60); });
  const d = await seedStudy(p); d.k = await seedKinds(p, d); d.x = await seedBridge(p, d); d.l = await seedLab(p, d);
  await p.evaluate(async (id) => { const a = window.nodario.app.a, n = await a.note(id); await a.updateNote(id, { body: n.body.replace('ferma il programma con', 'fa partire un errore chiamato') }); await window.nodario.core.suggestLocally(a, id); }, d.dict);
  for (const [name, fn] of Object.entries(screens).filter(([n], i) => (!only || new RegExp(only).test(n)) && i % of === part - 1)) {
    await p.goto(BASE); await p.reload(); await p.waitForSelector('.row');
    if (zoom !== 1) await p.addStyleTag({ content: `:root{font-size:${1.0625 * zoom}rem!important}` });
    try {
      await fn(p, d); await p.waitForTimeout(250);
      await p.addScriptTag({ path: axe });
      const v = await p.evaluate(() => window.axe.run(document, { iframes: false, runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'], rules: { 'meta-viewport': { enabled: false } } }).then((r) => r.violations.map((x) => `${x.id} ×${x.nodes.length}: ${x.nodes.slice(0, 2).map((n) => n.target.join(' ') + (n.any[0]?.data?.contrastRatio ? ` ${n.any[0].data.contrastRatio}` : '')).join(' | ')}`)));
      // Con il testo grande nulla deve uscire dallo schermo o venire tagliato di lato.
      const wide = await p.evaluate(() => [...document.querySelectorAll('.screen:last-of-type button, .screen:last-of-type p, .screen:last-of-type h1, .screen:last-of-type h2, .screen:last-of-type label')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > innerWidth + 2 && !e.closest('.chips, .keys, .tools, .format, .tools-row, .deck, .under, .code, .table'); }).slice(0, 3).map((e) => `fuori schermo: ${e.className || e.tagName} "${e.textContent.slice(0, 30)}"`));
      for (const m of [...v, ...wide]) { bad++; console.log(`✗ ${name} ${scheme} ${zoom}: ${m}`); }
    } catch (e) { bad++; console.log(`✗ ${name} ${scheme} ${zoom}: ${e.message.split('\n')[0]}`); }
    if (out) await p.screenshot({ path: `${out}/${name}-${scheme}${zoom === 1 ? '' : '-grande'}.png` });
  }
}));
await b.close();
console.log(bad ? `${bad} problemi` : 'nessun problema');
process.exit(bad ? 1 : 0);
