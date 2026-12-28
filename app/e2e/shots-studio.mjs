// Fotografa le schermate dello studio: node app/e2e/shots-studio.mjs <cartella> [chiaro|scuro] [filtro]. Vuole la versione "test" su BASE.
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { seedKinds, seedStudy } from './studio.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const OUT = process.argv[2] ?? '/tmp/shots', BASE = process.env.BASE ?? 'http://localhost:5198/', only = process.argv[4];
const themes = process.argv[3] === 'chiaro' ? ['light'] : process.argv[3] === 'scuro' ? ['dark'] : ['light', 'dark'];
mkdirSync(OUT, { recursive: true });
const b = await chromium.launch(), errors = [];
for (const theme of themes) {
  const c = await b.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: Number(process.env.SCALA ?? 1), hasTouch: true, isMobile: true, colorScheme: theme, locale: 'it-IT' }), p = await c.newPage();
  p.setDefaultTimeout(8000);
  p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const shot = async (n) => { if (!only || n.includes(only)) { await p.waitForTimeout(450); await p.screenshot({ path: `${OUT}/${n}-${theme}.png` }); } };
  const view = (v) => p.evaluate((x) => window.nodario.open(x), v), back = () => p.keyboard.press('Escape'), bar = (n) => p.click(`.bar button:nth-child(${n})`);
  await p.goto(BASE); await p.waitForSelector('.hero-main'); await shot('01-oggi-vuoto');
  await bar(2); await shot('02-corsi-vuoto'); await bar(1);
  const d = await seedStudy(p); await p.waitForSelector('.huge');
  if (process.env.SOLO !== '2') {
  await view({ name: 'note', id: d.dict }); await p.waitForSelector('.hljs-string'); await shot('10-nota');
  await p.evaluate(() => document.querySelector('.screen.over .scroll').scrollTo(0, 620)); await shot('11-nota-sotto');
  await p.evaluate(() => document.querySelector('.screen.over .scroll').scrollTo(0, 1500)); await shot('12-nota-fondo');
  await p.click('.over [aria-label="Modifica"]'); await p.waitForSelector('.editor'); await shot('13-modifica');
  await p.evaluate(() => { const e = document.querySelector('.editor'); e.setSelectionRange(e.value.length, e.value.length); }); await p.keyboard.type('\nVedi [[lis'); await p.waitForSelector('.format .chips'); await shot('14-collega'); await p.keyboard.type('te e tuple]]');
  await p.click('.format [aria-label="Codice"]'); await shot('15-linguaggi'); await back(); await p.waitForSelector('.editor', { state: 'detached' }); await back();
  await p.waitForSelector('.place'); await shot('03-oggi');
  await bar(2); await p.waitForSelector('.course'); await shot('04-corsi');
  await view({ name: 'course', id: d.py }); await p.waitForSelector('.stops li'); await shot('05-corso');
  await p.click('[aria-label="Riordina gli argomenti"]'); await shot('06-riordina'); await back();
  await view({ name: 'topic', id: d.topic }); await p.waitForSelector('.with-remove'); await shot('07-argomento');
  await p.click('text=Nuova domanda'); await p.waitForSelector('.sheet'); await shot('08-domanda'); await back(); await p.waitForSelector('.sheet', { state: 'detached' }); await back(); await back();
  await p.click('[aria-label="Nuovo corso"]'); await p.waitForSelector('.sheet'); await p.click('.sheet .chip'); await shot('09-nuovo-corso'); await back(); await p.waitForSelector('.sheet', { state: 'detached' });
  await bar(1); await p.click('.btn.go'); await p.waitForSelector('.prompt'); await shot('20-ripasso');
  for (let i = 0; i < 12 && !(await p.locator('.prompt:has-text("chiave che non esiste")').count()); i++) { await p.click('.show'); await p.click('.v3'); await p.waitForSelector('.show, .end'); if (await p.locator('.end').count()) break; }
  await p.fill('.ask-side textarea', 'Dà errore. Con get invece no.'); await p.click('.show'); await shot('21-soluzione');
  for (let i = 0; i < 30; i++) { await p.click('.v3'); await p.waitForSelector('.show, .end'); if (await p.locator('.end').count()) break; await p.click('.show'); }
  await shot('22-fine'); await back(); await p.waitForSelector('.today'); await shot('23-oggi-dopo');
  await p.evaluate(async (id) => { const a = window.nodario.app.a, n = await a.note(id); await a.updateNote(id, { body: n.body.replace('ferma il programma con', 'fa partire un errore chiamato') }); }, d.dict);
  await p.waitForSelector('.to-check'); await p.evaluate(() => document.querySelector('.to-check').scrollIntoView()); await shot('24-oggi-sotto'); await p.click('.to-check'); await p.waitForSelector('.card'); await shot('25-controlla'); await back();
  await bar(4); await p.waitForSelector('.row'); await shot('30-note');
  await view({ name: 'capture' }); await p.waitForSelector('.capture textarea'); await p.fill('.capture textarea', 'Un’idea veloce'); await p.click('[aria-label="Formattazione"]'); await shot('31-cattura'); await back(); await p.waitForSelector('.capture', { state: 'detached' });
  await view({ name: 'settings' }); await shot('40-impostazioni'); await view({ name: 'settings', page: 'study' }); await shot('41-studio'); await back();
  await view({ name: 'settings', page: 'import' });
  const [f] = await Promise.all([p.waitForEvent('filechooser'), p.click('text=Scegli i file')]);
  await f.setFiles([{ name: 'Ricette.md', mimeType: 'text/markdown', buffer: Buffer.from('# Ricette\n\nTagliatelle al ragù') }, { name: 'Liste e tuple.txt', mimeType: 'text/plain', buffer: Buffer.from('Altro testo') }, { name: 'foto.pdf', mimeType: 'application/pdf', buffer: Buffer.from('x') }]);
  await p.waitForSelector('.sheet'); await shot('42-importa');
  await back(); await p.waitForSelector('.sheet', { state: 'detached' }); await back(); await back();
  }
  const k = await seedKinds(p, d), session = (id) => view({ name: 'session', size: 1, ids: [id] });
  await bar(1); await p.waitForSelector('.to-hard'); await p.evaluate(() => document.querySelector('.scroll').scrollTo(0, 420)); await shot('50-oggi');
  await session(k.short); await p.fill('.gaps input', 'gett'); await shot('51-breve'); await p.click('.show'); await shot('52-breve-esito'); await back();
  await session(k.cloze); await p.fill('.gaps input >> nth=0', 'chiave'); await p.fill('.gaps input >> nth=1', 'numero'); await shot('53-spazi'); await p.click('.show'); await shot('54-spazi-esito'); await back();
  await session(k.choice); await p.click('.picks button >> nth=1'); await shot('55-scelta'); await p.click('.show'); await shot('56-scelta-esito'); await back();
  await session(k.order); await p.click('.picks button >> nth=2'); await p.click('.picks button >> nth=0'); await shot('57-ordine'); await back();
  await view({ name: 'course', id: d.py }); await p.waitForSelector('.exam-day'); await shot('60-corso'); await p.evaluate(() => document.querySelector('.over .scroll').scrollTo(0, 2000)); await shot('61-corso-sotto');
  await p.click('text=Fai un esame di prova'); await p.waitForSelector('.sheet .chip'); await shot('62-esame-scelta'); await p.click('.sheet .chip:has-text("20 min")'); await p.click('.sheet .primary'); await p.waitForSelector('.exam .prompt'); await shot('63-esame');
  while (!(await p.locator('.ask-side textarea').count())) { await p.click('.foot .show'); await p.waitForTimeout(100); }
  await p.fill('.ask-side textarea', 'Una risposta scritta');
  await p.click('.foot [aria-label="Consegna"]'); await p.waitForSelector('.grid-n'); await shot('64-consegna'); await p.click('.sheet .primary'); await p.waitForTimeout(400); await shot('65-correzione'); await back(); await p.click('.sheet .danger'); await p.waitForSelector('.exam-day'); await back();
  await view({ name: 'result', id: 'prova' }); await p.waitForSelector('.meters'); await shot('66-risultato'); await p.evaluate(() => document.querySelector('.over .scroll').scrollTo(0, 700)); await shot('67-risultato-sotto'); await back();
  await view({ name: 'progress' }); await p.waitForSelector('.legend'); await shot('70-progressi'); await p.evaluate(() => document.querySelector('.over .scroll').scrollTo(0, 2000)); await shot('71-progressi-sotto'); await back();
  await view({ name: 'hard' }); await p.waitForSelector('.tries'); await shot('72-difficili'); await back();
  await view({ name: 'topic', id: d.topic }); await p.click('text=Nuova domanda'); await p.waitForSelector('.sheet'); await p.click('.sheet .chip:has-text("Spazi")'); await p.fill('.sheet textarea', 'Il router instrada i {{pacchetti}} verso altre reti'); await shot('80-nuova-spazi'); await p.click('.sheet .chip:has-text("Scelta")'); await shot('81-nuova-scelta'); await back(); await p.waitForSelector('.sheet', { state: 'detached' }); await back();
  await view({ name: 'settings', page: 'study' }); await p.click('text=Ricordami di ripassare'); await p.waitForSelector('[type=time]'); await p.evaluate(() => document.querySelector('.over .scroll').scrollTo(0, 2000)); await shot('82-promemoria'); await back();
  await view({ name: 'settings', page: 'cards' }); await p.waitForSelector('.item'); await shot('83-carte');
  const [g] = await Promise.all([p.waitForEvent('filechooser'), p.click('text=Scegli i file')]); await g.setFiles(new URL('../../packages/core/test/mazzi/nuovo.apkg', import.meta.url).pathname); await p.waitForSelector('.sheet .facts'); await shot('84-carte-anteprima');
  await p.evaluate(() => document.querySelector('.sheet-body').scrollTo(0, 5000)); await shot('85-carte-anteprima-sotto'); await p.click('.sheet .primary'); await p.waitForSelector('.notice'); await shot('86-carte-fatto');
  await c.close();
}
await b.close();
console.log(errors.length ? errors.slice(0, 20) : 'nessun errore'); process.exit(errors.length ? 1 : 0);
