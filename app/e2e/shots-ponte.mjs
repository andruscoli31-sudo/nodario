// Fotografa le lacune e il ponte con l'AI: node app/e2e/shots-ponte.mjs <cartella> [chiaro|scuro] [it-IT|en-GB|zh-CN]. Vuole la versione "test" su BASE.
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { seedBridge, seedStudy } from './studio.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const OUT = process.argv[2] ?? '/tmp/shots', BASE = process.env.BASE ?? 'http://localhost:5198/', themes = process.argv[3] === 'chiaro' ? ['light'] : process.argv[3] === 'scuro' ? ['dark'] : ['light', 'dark'];
mkdirSync(OUT, { recursive: true });
const b = await chromium.launch(), errors = [];
for (const theme of themes) {
  const c = await b.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: Number(process.env.SCALA ?? 1), hasTouch: true, isMobile: true, colorScheme: theme, locale: process.argv[4] ?? 'it-IT', reducedMotion: 'reduce' }), p = await c.newPage();
  p.setDefaultTimeout(8000); p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await p.goto(BASE); await p.waitForSelector('.hero-main'); const d = await seedStudy(p), x = await seedBridge(p, d);
  const shot = async (n, y) => { if (y !== undefined) await p.evaluate((v) => document.querySelector('[data-layer]:last-of-type .scroll, .arrival-main').scrollTo(0, v), y); await p.waitForTimeout(350); await p.screenshot({ path: `${OUT}/${n}-${theme}.png` }); };
  const at = async (n, v, wait, y) => { await p.evaluate((o) => { window.nodario.stack?.set([]); window.nodario.open(o); }, v); await p.waitForSelector(wait); await shot(n, 0); if (y) await shot(`${n}b`, y); await p.keyboard.press('Escape'); await p.waitForTimeout(150); };
  await p.waitForSelector('.to-request'); await shot('01-oggi', 420);
  await at('02-corso', { name: 'course', id: d.py }, '.gapbox', 500); await at('03-lacune', { name: 'gaps', course: d.py }, '.gap', 700);
  await at('04-prepara', { name: 'fill', kind: 'gaps', course: d.net, keys: [`more:${await p.evaluate((id) => window.nodario.app.a.study.topics(id).then((l) => l[0].id), d.net)}`] }, '.pticket', 700);
  await at('05-incolla', { name: 'request', id: x.ids.paste }, '.paste', 700); await at('06-controlla', { name: 'request', id: x.ids.check }, '.prop', 700); await at('06-controlla-c', { name: 'request', id: x.ids.check }, '.prop', 1500); await at('06-controlla-d', { name: 'request', id: x.ids.check }, '.prop', 5000);
  await at('07-arrivo', { name: 'request', id: x.ids.done, step: 'end' }, '.arrival li'); await at('08-spiega', { name: 'explain', topic: d.topic }, '.tale'); await at('09-feedback', { name: 'request', id: x.ids.explain }, '.feedback', 600);
  await at('10-argomento', { name: 'topic', id: d.topic }, '.with-remove', 5000); await at('11-nota', { name: 'note', id: d.dict }, '.hljs-string', 1500);
  const ip = await p.evaluate(() => window.nodario.app.a.db.query(`SELECT q.id, q.note_id AS note FROM questions q WHERE q.verify = 1`).then((r) => r[0])); await at('12-nota-ai', { name: 'note', id: ip.note }, '.ai-tag');
  await p.evaluate((v) => window.nodario.open(v), { name: 'session', size: 1, ids: [ip.id] }); await p.click('.show'); await p.waitForSelector('.solution .ai-tag'); await shot('13-soluzione'); await p.click('.solution >> text=Modifica domanda').catch(() => p.click('.solution .btn.ghost')); await p.waitForSelector('.sheet .ai-tag'); await shot('14-domanda');
  await p.evaluate((v) => window.nodario.open(v), { name: 'tutor', topic: d.topic }); await p.waitForSelector('.talk'); await shot('15-tutor');
  await c.close();
}
await b.close(); console.log(errors.length ? errors.slice(0, 20) : 'nessun errore'); process.exit(errors.length ? 1 : 0);
