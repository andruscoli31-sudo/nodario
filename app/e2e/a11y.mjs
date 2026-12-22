// Accessibilità: ogni schermata in chiaro e scuro, poi con testo ingrandito. Fallisce se trova problemi seri.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url), { chromium } = require('playwright'), axe = require.resolve('axe-core/axe.min.js');
const BASE = process.env.BASE ?? 'http://localhost:5198/', out = process.argv[2];
const b = await chromium.launch();
let bad = 0;
const go = (page) => async (p) => p.evaluate((n) => window.nodario.open({ name: 'settings', page: n }), page);
const screens = {
  note: async () => {}, cerca: async (p) => { await p.click('.bar button:nth-child(2)'); await p.fill('input[type=search]', 'forno'); await p.waitForSelector('.row'); }, rivedere: async (p) => { await p.click('.bar button:nth-child(4)'); }, rete: async (p) => { await p.click('.bar button:nth-child(5)'); await p.waitForTimeout(500); },
  cattura: async (p) => { await p.click('.plus'); }, nota: async (p) => { await p.click('.row >> nth=2'); await p.waitForTimeout(300); }, chiedi: async (p) => p.evaluate(() => window.nodario.open({ name: 'ask' })),
  impostazioni: async (p) => p.click('.head button >> nth=-1'), categorie: go('categories'), ai: go('ai'), backup: go('backup'), sync: go('sync'), cestino: go('trash'), licenze: go('licenses'),
  componenti: async (p) => { await p.goto(BASE + '#componenti'); await p.reload(); await p.waitForSelector('.top'); await p.waitForTimeout(400); },
};
await Promise.all([['light', 1], ['dark', 1], ['light', 1.6]].map(async ([scheme, zoom]) => {
  const c = await b.newContext({ viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true, colorScheme: scheme, locale: 'it-IT', reducedMotion: 'reduce' });
  await c.route((u) => u.hostname !== new URL(BASE).hostname && u.protocol.startsWith('http'), (r) => r.abort());
  const p = await c.newPage(); p.setDefaultTimeout(6000);
  await p.goto(BASE); await p.waitForSelector('.plus');
  await p.evaluate(async () => { const { app, core } = window.nodario; await core.seedDemo(app.a, 60); });
  for (const [name, fn] of Object.entries(screens)) {
    await p.goto(BASE); await p.reload(); await p.waitForSelector('.row');
    if (zoom !== 1) await p.addStyleTag({ content: `:root{font-size:${1.0625 * zoom}rem!important}` });
    try {
      await fn(p); await p.waitForTimeout(250);
      await p.addScriptTag({ path: axe });
      const v = await p.evaluate(() => window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'], rules: { 'meta-viewport': { enabled: false } } }).then((r) => r.violations.map((x) => `${x.id} ×${x.nodes.length}: ${x.nodes.slice(0, 2).map((n) => n.target.join(' ') + (n.any[0]?.data?.contrastRatio ? ` ${n.any[0].data.contrastRatio}` : '')).join(' | ')}`)));
      // Con il testo grande nulla deve uscire dallo schermo o venire tagliato di lato.
      const wide = await p.evaluate(() => [...document.querySelectorAll('.screen:last-of-type button, .screen:last-of-type p, .screen:last-of-type h1, .screen:last-of-type h2, .screen:last-of-type label')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > innerWidth + 2 && !e.closest('.chips, .tools, .deck, .under'); }).slice(0, 3).map((e) => `fuori schermo: ${e.className || e.tagName} "${e.textContent.slice(0, 30)}"`));
      for (const m of [...v, ...wide]) { bad++; console.log(`✗ ${name} ${scheme} ${zoom}: ${m}`); }
    } catch (e) { bad++; console.log(`✗ ${name} ${scheme} ${zoom}: ${e.message.split('\n')[0]}`); }
    if (out) await p.screenshot({ path: `${out}/${name}-${scheme}${zoom === 1 ? '' : '-grande'}.png` });
  }
}));
await b.close();
console.log(bad ? `${bad} problemi` : 'nessun problema');
process.exit(bad ? 1 : 0);
