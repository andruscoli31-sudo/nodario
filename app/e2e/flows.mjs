// Percorsi principali, dal punto di vista di chi usa l'app. Vuole la versione "test" servita su BASE.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const { chromium } = createRequire(import.meta.url)('playwright');
const BASE = process.env.BASE ?? 'http://localhost:5198/';
const only = process.argv[2];
const tests = [];
const test = (name, fn) => { if (!only || name.includes(only)) tests.push([name, fn]); };
const phone = { viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true, locale: 'it-IT', permissions: ['microphone'] };
const db = (p, fn, arg) => p.evaluate(fn, arg);
const save = async (p, text) => { await p.click('.plus'); await p.fill('.capture textarea', text); await p.click('.capture .save'); await p.waitForSelector('.capture', { state: 'detached' }); };

test('salva, ritrova, apre', async ({ p }) => {
  await save(p, 'Il tè pu’er 普洱茶 invecchia per anni\nViene dallo Yunnan. #cina');
  await p.waitForSelector('.row:has-text("invecchia")');
  await p.click('.bar button:nth-child(5)');
  for (const q of ['普洱', 'yunnan', 'invecch', 'cina']) { await p.fill('input[type=search]', q); await p.waitForSelector('.row mark'); }
  await p.fill('input[type=search]', 'inesistente'); await p.waitForSelector('text=Nessun risultato');
  await p.fill('input[type=search]', '普洱'); await p.click('.row'); await p.waitForSelector('.body:has-text("Yunnan")'); await p.waitForSelector('.chip:has-text("#cina")');
});
test('Diario: una nota diventa un impegno e un impegno ha la sua nota', async ({ p }) => {
  await save(p, 'Domande per il dentista\nIl dente in basso a sinistra'); await p.waitForTimeout(500);
  await p.click('.row'); await p.click('text=Crea un impegno');
  // nel Diario, primo avvio compreso: il modulo si apre con il titolo della nota già collegata
  await p.getByTestId('ob-start').click(); await p.getByTestId('ob-skip').click();
  await p.waitForSelector('text=Sarà collegato alla nota'); assert.equal(await p.getByTestId('event-title').inputValue(), 'Domande per il dentista');
  await p.getByTestId('event-title').fill('Dentista'); await p.getByTestId('event-save').click();
  await p.waitForFunction(() => (localStorage.getItem('ponte.collegamenti') ?? '').includes('Dentista'));
  await p.goto(BASE); await p.click('.row'); await p.click('.sec:has-text("Nel Diario") >> text=Dentista');
  await p.waitForSelector('.note-link:has-text("Domande per il dentista")');
  // e al contrario: dal Diario una nota nuova, che Nodario salva da sé
  await p.getByTestId('new-note').click(); await p.waitForURL(/#note\//); await p.waitForSelector('.note-title:has-text("Dentista")');
  assert.equal(await db(p, () => window.nodario.app.a.list().then((l) => l.length)), 2);
});
test('Diario: le note private non passano', async ({ p }) => {
  await save(p, 'Segreto da non mostrare'); await p.click('.row'); await p.waitForSelector('text=Crea un impegno'); await p.click('.chip:has-text("Privata")');
  await p.waitForSelector('text=Crea un impegno', { state: 'detached' }); await p.waitForFunction(() => localStorage.getItem('ponte.note') === '[]');
  await p.waitForTimeout(500); assert.equal(await p.locator('text=Crea un impegno').count(), 0); assert.equal(await p.evaluate(() => localStorage.getItem('ponte.note')), '[]');
});
test('la bozza sopravvive a una chiusura improvvisa', async ({ p, c }) => {
  await p.click('.plus'); await p.fill('.capture textarea', 'non perdermi'); await p.waitForTimeout(450);
  await p.close(); const q = await c.newPage(); await q.goto(BASE); await q.waitForSelector('.plus'); await q.click('.plus');
  await q.waitForFunction(() => document.querySelector('.capture textarea')?.value === 'non perdermi');
});
test('avvisa se il link è già presente ma lascia salvare', async ({ p }) => {
  await save(p, 'https://example.com/a?utm_source=x'); await p.click('.plus'); await p.fill('.capture textarea', 'http://www.example.com/a');
  await p.waitForSelector('text=Già in archivio'); await p.click('.capture .save'); await p.waitForSelector('.capture', { state: 'detached' });
  assert.equal(await db(p, () => window.nodario.app.a.list().then((l) => l.length)), 2);
});
test('conserva la pagina: titolo, testo e immagine', async ({ p, c }) => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  await c.route('https://sito.example/**', (r) => r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: h }) : r.request().url().endsWith('.png') ? r.fulfill({ body: png, contentType: 'image/png', headers: h })
    : r.fulfill({ contentType: 'text/html; charset=gbk', headers: h, body: Buffer.concat([Buffer.from('<html><head><title>Salici</title><meta property="og:image" content="/f.png"></head><body><nav>menu</nav><article><h1>Salici</h1><p>'), Buffer.from('c1f8caf7', 'hex'), Buffer.from(` ${'I salici crescono lungo i fiumi e tengono salde le rive. '.repeat(12)}</p><script>window.cattivo=1</script></article></body></html>`)]) }));
  await save(p, 'https://sito.example/articolo'); await p.waitForSelector('.row:has-text("Salici") img'); await p.click('.row:has-text("Salici")');
  await p.waitForSelector('.derived:has-text("柳树 I salici crescono")');
  assert.equal(await p.evaluate(() => window.cattivo), undefined);
});
test('un link senza rete resta salvato e riparte', async ({ p, c }) => {
  await c.setOffline(true); await save(p, 'https://dopo.example/x'); await p.waitForSelector('.row:has-text("dopo.example")'); await p.waitForTimeout(400);
  const j = () => db(p, () => window.nodario.app.a.jobs().then((x) => x.find((y) => y.kind === 'fetch_page')?.status));
  assert.equal(await j(), 'waiting');
  await c.route('https://dopo.example/**', (r) => r.fulfill({ contentType: 'text/html', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: '<title>Tornato</title><p>ok</p>' }));
  await c.setOffline(false); await p.waitForSelector('.row:has-text("Tornato")');
});
test('allega documenti e ne legge il testo', async ({ p }) => {
  const f = join(mkdtempSync(join(tmpdir(), 'n-')), 'appunti.txt'); writeFileSync(f, 'La parola nascosta è zirconio');
  await p.click('.plus'); const [ch] = await Promise.all([p.waitForEvent('filechooser'), p.click('[aria-label="Allega un file"]')]); await ch.setFiles(f);
  await p.waitForSelector('.piece:has-text("appunti.txt")'); await p.click('.capture .save'); await p.waitForSelector('.capture', { state: 'detached' });
  await p.click('.bar button:nth-child(5)'); await p.fill('input[type=search]', 'zirconio'); await p.waitForSelector('.row mark:has-text("zirconio")');
});
test('modifica, cronologia e annulla', async ({ p }) => {
  await save(p, 'prima versione'); await p.click('.row'); await p.click('[aria-label="Modifica"]'); await p.fill('.editor', 'seconda versione'); await p.click('text=Fine'); await p.waitForSelector('.body:has-text("seconda")');
  await p.click('.sec:has-text("Cronologia") >> text=Mostra'); await p.locator('.log [aria-label="Annulla"]').first().click(); await p.waitForSelector('.body:has-text("prima")');
});
test('collega due note e accetta un suggerimento, poi annulla', async ({ p }) => {
  await save(p, 'Alfa'); await save(p, 'Beta'); await p.click('.row:has-text("Alfa")'); await p.click('.sec:has-text("Collegate") >> text=Collega'); await p.click('.sheet .row:has-text("Beta")'); await p.click('.sheet .chip:has-text("Approfondisce")'); await p.click('text=Collega alla nota');
  await p.waitForSelector('.conn:has-text("Beta")'); await p.click('.conn:has-text("Beta")'); await p.waitForSelector('.conn:has-text("Approfondito da")');
  await p.click('[aria-label="Indietro"] >> nth=-1'); await p.waitForTimeout(200); await p.click('[aria-label="Indietro"] >> nth=-1');
  await db(p, async () => { const { app } = window.nodario; const id = (await app.a.list())[0].id; const c = await app.a.createCategory({ name: 'Greco', color: 'blue', icon: 'book' }); await app.a.suggest({ note_id: id, kind: 'category', payload: { category_id: c } }); });
  await p.click('.bar button:nth-child(1)'); await p.click('.to-sort'); await p.waitForSelector('.ticket:has-text("Greco")'); await p.click('.deck-btns >> text=Accetta'); await p.waitForSelector('text=Tutto in ordine');
  const cat = () => db(p, () => window.nodario.app.a.list().then((l) => l[0].category_id)); await p.waitForFunction(() => window.nodario.app.a.list().then((l) => !!l[0].category_id)); await p.waitForSelector('.toast:has-text("Accettat") >> text=Annulla');
  await p.click('.toast >> text=Annulla'); await p.waitForSelector('.ticket:has-text("Greco")'); assert.equal(await cat(), null);
});
test('cestino e ripristino', async ({ p }) => {
  await save(p, 'Da buttare'); await p.click('.row'); await p.click('[aria-label="Elimina"]'); await p.waitForSelector('.row', { state: 'detached' }); await p.click('[aria-label="Impostazioni"]'); await p.click('.item:has-text("Cestino")'); await p.click('.row:has-text("Da buttare")'); await p.click('.top >> text=Ripristina');
  for (let i = 0; i < 3; i++) { await p.keyboard.press('Escape'); await p.waitForTimeout(150); } await p.waitForSelector('.row:has-text("Da buttare")');
});
test('esplora la rete e apre una nota', async ({ p }) => {
  await db(p, async () => { const { app, core } = window.nodario; await core.seedDemo(app.a, 40); });
  await p.click('.bar button:nth-child(4)'); await p.click('[aria-label="Rete"]'); await p.waitForSelector('canvas'); await p.fill('[aria-label="Trova una nota"]', 'farina'); await p.click('.net-hits .item'); await p.waitForSelector('.net-card b'); await p.waitForTimeout(600);
  await p.click('.net-card footer >> text=Vicine'); await p.waitForTimeout(500); await p.click('.net-card > button'); await p.waitForSelector('.screen.over'); await p.keyboard.press('Escape'); await p.waitForSelector('.net-card'); await p.keyboard.press('Escape');
  await p.click('[aria-label="Vista elenco"]'); await p.click('.item >> nth=0'); await p.waitForSelector('.conn');
});
test('le lingue sono complete', async ({ p }) => {
  await p.click('[aria-label="Impostazioni"]'); await p.click('text=English'); await p.waitForSelector('h1:has-text("Settings")'); await p.click('text=中文'); await p.waitForSelector('h1:has-text("设置")');
});
export { test, save, db, BASE };
const extra = await import('./flows-more.mjs').catch((e) => { if (e.code !== 'ERR_MODULE_NOT_FOUND') throw e; });
extra?.register({ test, save, db, assert, BASE });
(await import('./flows-studio.mjs')).register({ test, save, db, assert, BASE });
(await import('./flows-fase2.mjs')).register({ test, save, db, assert, BASE });
(await import('./flows-fase3.mjs')).register({ test, db, assert });
(await import('./flows-fase4.mjs')).register({ test, db, assert });

const b = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
let bad = 0;
// PARTE=1/3 esegue un terzo dei percorsi: più parti insieme finiscono prima.
const [part, of] = (process.env.PARTE ?? '1/1').split('/').map(Number), mine = tests.filter((_, i) => i % of === part - 1), queue = [...mine];
await Promise.all(Array.from({ length: 3 }, async () => {
  for (let x = queue.shift(); x; x = queue.shift()) {
    const [name, fn] = x, errors = [];
    const c = await b.newContext(phone); // Le prove non toccano mai la rete vera.
    await c.route((u) => u.hostname !== new URL(BASE).hostname && u.protocol.startsWith('http'), (r) => r.abort('internetdisconnected'));
    const p = await c.newPage(); p.setDefaultTimeout(7000);
    p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_/.test(m.text())) errors.push(m.text()); });
    try { await p.goto(BASE); await p.waitForSelector('.plus'); await fn({ p, c, b, errors }); assert.deepEqual(errors, []); console.log('✓', name); } catch (e) { bad++; console.log('✗', name, '\n  ', String(e.message).split('\n').slice(0, 6).join('\n   ')); await p.screenshot({ path: join(tmpdir(), `ko-${name.slice(0, 20).replace(/\W/g, '-')}.png`) }).catch(() => {}); }
    await c.close();
  }
}));
await b.close();
console.log(`${mine.length - bad}/${mine.length}`);
process.exit(bad ? 1 : 0);
