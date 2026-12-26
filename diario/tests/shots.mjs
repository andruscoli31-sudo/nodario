// Schermate del Diario con dati inventati: node diario/tests/shots.mjs <cartella> [chiaro|scuro] [filtro]
// Serve la versione compilata: npx vite preview --outDir <cartella> --port 4173
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { NOW, answer, demo } from './fixtures/demo.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const [out = '/tmp/schermate', mode = 'chiaro', filter = ''] = process.argv.slice(2);
const base = process.env.BASE ?? 'http://localhost:4173/';
const scale = Number(process.env.SCALE ?? 2);
const font = Number(process.env.FONT ?? 1);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: Number(process.env.W ?? 393), height: 852 },
  deviceScaleFactor: scale,
  locale: 'it-IT',
  timezoneId: 'Europe/Rome',
  colorScheme: mode === 'scuro' ? 'dark' : 'light',
  reducedMotion: 'reduce',
  hasTouch: true,
});
const page = await ctx.newPage();
page.setDefaultTimeout(4000);
page.on('pageerror', (e) => console.log('ERRORE', e.message));
page.on('console', (m) => m.type() === 'error' && console.log('console:', m.text().slice(0, 300)));
await page.clock.setFixedTime(new Date(NOW));
await page.addInitScript((notes) => localStorage.setItem('ponte.note', notes), JSON.stringify([
  { id: 'nota1', title: 'Cosa chiedere al dentista', excerpt: 'Il dente in basso a sinistra, la notte.', at: Date.parse(NOW) },
  { id: 'nota2', title: 'Itinerario a Trieste', excerpt: 'Castello, Molo Audace, caffè storici.', at: Date.parse(NOW) },
]));
if (font !== 1) await page.addInitScript((f) => document.addEventListener('DOMContentLoaded', () => (document.documentElement.style.fontSize = 16 * f + 'px')), font);
await page.goto(base);
const id = (x) => page.getByTestId(x);
let n = 0;
const wait = (ms = 450) => page.waitForTimeout(ms);
const back = async () => { await page.keyboard.press('Escape'); await wait(350); };
const shot = async (name, full = false) => {
  n++;
  if (filter && !name.includes(filter)) return;
  await wait();
  await page.screenshot({ path: `${out}/${String(n).padStart(2, '0')}-${name}.png`, fullPage: full });
  const wide = await page.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > innerWidth + 1 && !e.closest('[data-scrollx], .visually-hidden, svg') && getComputedStyle(e).position !== 'fixed'; }).slice(0, 3).map((e) => e.className || e.tagName));
  if (wide.length) console.log(name, 'esce dallo schermo:', wide);
};
const tool = async (name) => { await id('tab-tools').click(); await page.locator(`[data-tool="${name}"]`).click(); await wait(); };
const scrollTop = () => page.evaluate(() => { for (const e of document.querySelectorAll('.layer-body, .overlay-body, main')) e.scrollTop = 0; });
await wait(800);
await shot('primo-avvio');
await id('ob-start').click();
await shot('primo-avvio-dati');
await id('ob-skip').click();
await wait();
await shot('oggi-vuoto');
await page.evaluate(async (s) => { await window.__diario.repo.writeSnapshot(s, new Map(), 'replace').catch((e) => { throw e; }); await window.__diario.reloadAll(true); }, demo);
await wait();
await tool('proposals');
await shot('proposte-vuoto');
await id('paste-open').click();
await id('paste-text').fill(JSON.stringify(answer, null, 1));
await id('paste-read').click();
await shot('incolla');
await id('paste-add').click();
await wait(700);
await scrollTop();
await shot('proposte');
await page.locator('.ticket-open').nth(1).click();
await shot('proposta-dettaglio');
await id('edit-proposal').last().click();
await shot('proposta-modifica');
await back(); await back();
await id('tab-today').click();
await page.evaluate(() => scrollTo(0, 0));
await shot('oggi', false);
await page.mouse.move(200, 500);
const scroll = (to) => page.evaluate((x) => { const p = document.querySelector('.today').closest('.page'); p.scrollTop = typeof x === 'number' ? x : document.querySelector(x).offsetTop - 12; }, to);
await scroll(520);
await shot('oggi-sotto');
await scroll('.memories-section');
await shot('ricordi');
await scroll(0);
await id('write').click();
await shot('giornata');
await back();
await id('tab-calendar').click();
await shot('calendario');
await page.locator('#search-input').fill('dentista');
await shot('ricerca');
await page.locator('#search-input').fill('');
await id('tab-schedule').click();
await shot('programma-giorno');
await page.getByRole('radio', { name: 'Settimana' }).or(page.getByRole('tab', { name: 'Settimana' })).or(page.getByRole('button', { name: 'Settimana', exact: true })).first().click();
await shot('programma-settimana');
await page.getByRole('radio', { name: 'Griglia' }).or(page.getByRole('tab', { name: 'Griglia' })).or(page.getByRole('button', { name: 'Griglia', exact: true })).first().click();
await shot('programma-griglia');
await page.evaluate(() => window.__diario.openLayer?.({ type: 'event', eventId: 'e1', originalDate: '2027-03-11' }));
await shot('impegno');
await back();
await id('tab-tools').click();
await shot('strumenti');
for (const [name, label] of [['sync', 'sincronizzazione'], ['agents', 'ai-collegate'], ['conflicts', 'modifiche'], ['stats', 'statistiche'], ['insights', 'tendenze'], ['countdowns', 'conto'], ['counters', 'contatori'], ['places', 'luoghi'], ['year', 'anno'], ['calendars', 'calendari-esterni'], ['categories', 'categorie'], ['sections', 'sezioni'], ['data', 'dati'], ['settings', 'impostazioni']]) {
  if (filter && !label.includes(filter)) { n++; continue; }
  await page.evaluate((t) => window.__diario.openLayer({ type: 'tool', name: t }), name);
  await wait(700);
  await shot(label);
  await back();
}
await browser.close();
