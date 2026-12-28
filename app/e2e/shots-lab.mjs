// Fotografa il laboratorio: node app/e2e/shots-lab.mjs <cartella> [chiaro|scuro] [it-IT|en-GB|zh-CN]. Vuole la versione "test" su BASE. SOLO=testo sceglie le schermate.
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { seedLab } from './lab.mjs';
import { seedStudy } from './studio.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const OUT = process.argv[2] ?? '/tmp/shots', BASE = process.env.BASE ?? 'http://localhost:5198/', themes = process.argv[3] === 'chiaro' ? ['light'] : process.argv[3] === 'scuro' ? ['dark'] : ['light', 'dark'], only = process.env.SOLO;
mkdirSync(OUT, { recursive: true });
const b = await chromium.launch(), errors = [];
for (const theme of themes) {
  const c = await b.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: Number(process.env.SCALA ?? 1), hasTouch: true, isMobile: true, colorScheme: theme, locale: process.argv[4] ?? 'it-IT', reducedMotion: 'reduce' }), p = await c.newPage();
  p.setDefaultTimeout(25_000); p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await p.goto(BASE); await p.waitForSelector('.hero-main'); const d = await seedStudy(p), x = await seedLab(p, d);
  const snap = async (n) => { await p.waitForTimeout(350); await p.screenshot({ path: `${OUT}/${n}-${theme}.png` }); };
  const at = async (n, v, wait, act) => {
    if (only && !new RegExp(only).test(n)) return;
    try { await p.evaluate((o) => window.nodario.open(o), v); await p.waitForSelector(wait); await snap(n); if (act) await act((k) => snap(`${n}${k}`)); } catch (e) { errors.push(`${n}: ${e.message.slice(0, 200)}`); await snap(`${n}-errore`); }
    await p.evaluate(() => { while (document.querySelector('.scrim')) { document.querySelector('.scrim .sheet header .ib').click(); break; } }); await p.waitForTimeout(250); await p.evaluate(() => window.nodario.stack.set([])); await p.waitForTimeout(100);
  };
  const down = (y) => p.evaluate((v) => [...document.querySelectorAll('.screen.over')].at(-1).querySelector('.scroll').scrollTo(0, v), y), go = () => p.click('.labfoot .main');
  if (!only || only === 'oggi') { await p.evaluate(() => document.querySelector('.scroll').scrollTo(0, 350)); await snap('00-oggi'); await p.evaluate(() => document.querySelector('.scroll').scrollTo(0, 0)); }
  await at('01-lab', { name: 'lab' }, '.sims', async (s) => { await down(700); await s('b'); }); await at('02-corso', { name: 'lab', course: d.py }, '.sims');
  await at('03-codice', { name: 'code', id: x.code }, '.codebox', async (s) => { await go(); await p.waitForSelector('.console pre'); await s('b'); await p.click('.labfoot .btn'); await p.waitForSelector('.sheet'); await s('c'); });
  await at('04-errore', { name: 'code', start: { lang: 'python', body: 'def doppio(n):\n    return n * 2\n\nprint(dopio(4))' } }, '.codebox', async (s) => { await go(); await p.waitForSelector('.run-error'); await s('b'); await p.click('.lang'); await p.waitForSelector('.sheet'); await s('c'); });
  await at('05-sql', { name: 'code', start: { lang: 'sql', body: "create table libri (titolo text, anno integer);\ninsert into libri values ('Uno', 1984), ('Due', 2001), ('Tre', null);\n\nselect * from libri;" } }, '.codebox', async (s) => { await go(); await p.waitForSelector('.console .table'); await s('b'); });
  await at('06-numpy', { name: 'code', start: { lang: 'python', body: 'import numpy as np\nprint(np.arange(3))' } }, '.codebox', async (s) => { await go(); await p.waitForSelector('.run-error'); await s('b'); });
  await at('07-pagina', { name: 'code', start: { lang: 'html', body: '<h1>Ciao</h1>\n<button onclick="alert(1)">Premi</button>' } }, '.codebox', async (s) => { await go(); await p.waitForSelector('iframe.page-frame'); await s('b'); });
  await at('08-strumento', { name: 'tool', id: x.tool }, 'iframe.page-frame', async (s) => { await p.click('.labfoot .main'); await p.waitForSelector('.sheet'); await s('b'); });
  await at('09-nuovo', { name: 'tool', start: { course: d.py, topic: null } }, '.footbar', async (s) => { await p.click('.chips.wrap .chip'); await p.click('.footbar .main'); await p.waitForSelector('.paste'); await s('b'); });
  await at('10-progetto', { name: 'project', id: x.project }, '.legs4', async (s) => { await down(600); await s('b'); });
  await at('11-nota', { name: 'note', id: x.note }, '.try');
  await at('12-domanda', { name: 'session', size: 1, ids: [x.q] }, '.code-answer', async (s) => { await p.fill('.code-answer textarea', 'def doppio(n):\n    if n == "a": print("aa")\n    else: return n * 2'); await p.click('.foot .show'); await p.waitForSelector('.tests'); await s('b'); });
  await at('13-foglio', { name: 'note', id: x.note }, '.try', async (s) => { await p.evaluate((id) => [...document.querySelectorAll('.item, .btn')].find((e) => /doppio/.test(e.textContent))?.click() ?? id, x.q); await p.waitForTimeout(500); await s('b'); });
  await at('14-prepara', { name: 'fill', kind: 'project', course: d.py }, '.pticket');
  for (const s of ['sort', 'search', 'path', 'binary', 'gradient', 'neuron', 'temperature']) await at(`2-${s}`, { name: 'sim', id: s, topic: d.topic }, '.stage', async (k) => {
    if (s === 'binary') { await p.click('.bits button'); await k('b'); await p.click('.labfoot .btn'); } else if (s === 'neuron') await p.click('.labfoot .main'); else { await p.click('.guess button'); if (s === 'sort') await k('a'); await go(); }
    if (s === 'gradient') await p.waitForSelector('.say4 b', { timeout: 20_000 }); if (s === 'path' || s === 'search') for (let i = 0; i < 8 && await p.locator('.guess').count(); i++) await go(); await k('c'); await down(900); await k('d');
  });
  await c.close();
}
await b.close(); console.log(errors.length ? errors.slice(0, 20) : 'nessun errore'); process.exit(errors.length ? 1 : 0);
