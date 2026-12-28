// Percorsi dello studio: corsi, domande, ripasso, scrittura con la tastiera del telefono, importazione.
import { strToU8, zipSync } from 'fflate';
import { seedStudy } from './studio.mjs';
export function register({ test, save, db, assert, BASE }) {
  const bar = (p, n) => p.click(`.bar button:nth-child(${n})`), view = (p, v) => p.evaluate((x) => window.nodario.open(x), v);
  const course = async (p) => { await p.click('text=Crea il primo corso'); await p.fill('.sheet .input >> nth=0', 'Prova'); await p.fill('.sheet textarea', 'Primo\nSecondo\nTerzo'); await p.click('.sheet >> text=Crea il corso'); await p.waitForSelector('.stops li'); };
  /** Seleziona un pezzo di testo nella nota aperta, come farebbe il dito. */
  const select = (p, text) => p.evaluate((x) => { const w = document.createTreeWalker(document.querySelector('.over .body.md'), NodeFilter.SHOW_TEXT); for (let n = w.nextNode(); n; n = w.nextNode()) { const i = n.data.indexOf(x); if (i >= 0) { getSelection().setBaseAndExtent(n, i, n, i + x.length); return; } } throw new Error('testo assente: ' + x); }, text);

  test('un corso da zero: argomenti, nota con domande, ripasso e annulla', async ({ p }) => {
    await course(p); assert.equal(await p.locator('.stops li').count(), 3);
    await p.click('.stop-row:has-text("Primo")'); await p.click('text=Scrivi una nota qui'); await p.fill('.capture textarea', 'Strati\n\nChi instrada i pacchetti? :: Il router\nA che serve il DNS? :: A tradurre i nomi'); await p.click('.capture .save'); await p.waitForSelector('.capture', { state: 'detached' });
    await p.waitForSelector('.item:has-text("Chi instrada")'); for (let i = 0; i < 2; i++) { await p.keyboard.press('Escape'); await p.waitForTimeout(200); }
    await bar(p, 1); await p.waitForSelector('.huge:has-text("2")'); assert.equal(await p.evaluate(() => getComputedStyle(document.querySelector('.btn.go')).backgroundColor), 'rgb(245, 183, 0)'); await p.click('.btn.go'); await p.waitForSelector('.prompt');
    assert.ok(!(await p.evaluate(() => document.activeElement?.tagName === 'TEXTAREA')), 'la tastiera non si apre da sola');
    assert.equal(await p.locator('.solution').count(), 0); const one = await p.textContent('.prompt');
    await p.fill('.ask-side textarea', 'la mia risposta'); await p.click('.show'); await p.waitForSelector('.wrote:has-text("la mia risposta")'); await p.waitForSelector('.from:has-text("Strati")');
    await p.click('.v1'); await p.waitForFunction((x) => document.querySelector('.prompt')?.textContent !== x, one);
    // annulla: torna la stessa domanda, con la risposta scritta e nessun voto rimasto
    await p.click('[aria-label="Annulla l’ultimo giudizio"]'); await p.waitForFunction((x) => document.querySelector('.prompt')?.textContent === x, one); await p.waitForSelector('.wrote:has-text("la mia risposta")');
    await p.click('.v1'); await p.click('.show'); await p.click('.v3'); await p.waitForSelector('h1:has-text("Di nuovo")'); assert.equal(await p.textContent('.prompt'), one, 'ciò che non sapevi torna prima della fine');
    await p.click('.show'); await p.click('.v3'); await p.waitForSelector('.end .huge:has-text("2")'); await p.click('text=Per ora basta così'); await p.waitForSelector('.hero:has-text("Per oggi è tutto")');
    assert.equal(await db(p, () => window.nodario.app.a.db.query('SELECT COUNT(*) AS n FROM reviews WHERE deleted_at IS NULL').then((r) => r[0].n)), 3);
  });
  test('uscire a metà ripasso non perde i giudizi', async ({ p }) => {
    await seedStudy(p); const n = await db(p, () => window.nodario.app.a.study.plan().then((x) => x.right)); await p.waitForSelector(`.huge:text-is("${n}")`); await p.click('.btn.go'); await p.click('.show'); await p.click('.v3'); await p.waitForSelector('.show'); await p.keyboard.press('Escape');
    await p.waitForFunction((x) => Number(document.querySelector('.huge')?.textContent) === x - 1, n);
    await p.click('.sizes button >> nth=0'); const few = Number(await p.textContent('.huge')); assert.ok(few < n); await p.click('.btn.go'); await p.waitForSelector(`h1:has-text("1 di ${few}")`);
  });
  test('domanda da un passaggio, poi la nota cambia e si controlla', async ({ p }) => {
    const d = await seedStudy(p); await view(p, { name: 'note', id: d.fun }); await p.waitForSelector('.over .body.md'); await select(p, 'raccoglie istruzioni'); await p.click('.selbar >> text=Domanda');
    assert.equal(await p.inputValue('.sheet textarea >> nth=1'), 'raccoglie istruzioni'); await p.fill('.sheet textarea >> nth=0', 'Che cosa fa una funzione?'); await p.click('.sheet .primary'); await p.waitForSelector('.item:has-text("Che cosa fa una funzione?")');
    await db(p, async (id) => { const a = window.nodario.app.a, n = await a.note(id); await a.updateNote(id, { body: n.body.replace('raccoglie istruzioni', 'mette insieme istruzioni') }); }, d.fun);
    await p.keyboard.press('Escape'); await p.click('.to-check'); await p.waitForSelector('.card:has-text("mette insieme")'); await p.click('.card .primary'); await p.waitForSelector('.card', { state: 'detached' });
    // la fonte porta al passaggio, evidenziato
    await view(p, { name: 'session', size: 80 }); for (let i = 0; i < 20 && !(await p.locator('.prompt:has-text("Che cosa fa una funzione")').count()); i++) { await p.click('.show'); await p.click('.v4'); await p.waitForSelector('.show'); }
    await p.click('.show'); await p.click('.from'); await p.waitForSelector('.anchor:has-text("istruzioni")');
  });
  test('corso da una categoria, ordine degli argomenti, elimina e annulla', async ({ p }) => {
    await seedStudy(p); await bar(p, 2); await p.click('[aria-label="Nuovo corso"]'); await p.click('.sheet .chip:has-text("Informatica")'); await p.fill('.sheet .input >> nth=0', 'Da categoria'); await p.click('.sheet >> text=Crea il corso');
    await p.waitForSelector('.chead h1:has-text("Da categoria")'); await p.waitForFunction(() => document.querySelectorAll('.stops li').length === 6);
    await p.click('[aria-label="Riordina gli argomenti"]'); const names = () => p.locator('.stops b').allTextContents(), was = await names();
    await p.locator('.grip').first().focus(); await p.keyboard.press('ArrowDown'); await p.click('.chead >> text=Fine'); await p.waitForFunction((x) => document.querySelectorAll('.stops b')[1]?.textContent === x, was[0]); assert.equal((await names())[0], was[1]);
    await p.click('[aria-label="Modifica corso"]'); await p.click('.sheet .danger'); await p.waitForSelector('.course:has-text("Da categoria")', { state: 'detached' }); await p.click('.toast >> text=Annulla'); await p.waitForSelector('.course:has-text("Da categoria")');
    assert.equal(await db(p, () => window.nodario.app.a.counts().then((c) => c.notes)), 6);
  });
  test('la tastiera del telefono non viene mai interrotta', async ({ p, c }) => {
    await p.addInitScript(() => { window.ime = { on: false, sets: 0 }; const d = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value'); Object.defineProperty(HTMLTextAreaElement.prototype, 'value', { ...d, set(v) { if (window.ime.on) window.ime.sets++; d.set.call(this, v); } }); addEventListener('compositionstart', () => { window.ime.on = true; }, true); addEventListener('compositionend', () => { window.ime.on = false; }, true); });
    await p.goto(BASE); await save(p, 'Prima riga'); await p.click('.row'); await p.click('[aria-label="Modifica"]'); await p.waitForSelector('.editor');
    const cdp = await c.newCDPSession(p), box = p.locator('.editor'), compose = async (w, end = w) => { for (let i = 1; i <= w.length; i++) { await cdp.send('Input.imeSetComposition', { text: w.slice(0, i), selectionStart: i, selectionEnd: i }); await p.waitForTimeout(15); } if (end) await cdp.send('Input.insertText', { text: end }); };
    await box.evaluate((e) => e.setSelectionRange(e.value.length, e.value.length)); await p.keyboard.press('Enter'); await p.keyboard.type('- ');
    await compose('perche', 'perché'); await p.keyboard.type(' '); await p.waitForTimeout(500); // qui parte il salvataggio della bozza
    await db(p, () => window.nodario.app.a.createNote({ body: 'arriva altro mentre scrivi' })); await compose('dettatura'); await p.keyboard.press('Enter'); await compose('seconda');
    assert.equal(await box.inputValue(), 'Prima riga\n- perché dettatura\n- seconda');
    // un tasto della barra mentre la parola è ancora sottolineata
    await p.keyboard.type(' '); await compose('ultima', ''); await p.click('.format [aria-label="Elenco"]'); await p.keyboard.type('!'); const v = await box.inputValue(); assert.ok(v.includes('seconda ultima'), v);
    assert.equal(await p.evaluate(() => window.ime.sets), 0); await p.click('text=Fine'); await p.waitForSelector('.over .body:has-text("ultima")');
  });
  test('formattazione: grassetto, codice, casella e anteprima', async ({ p }) => {
    await save(p, 'Appunti'); await p.click('.row'); await p.click('[aria-label="Modifica"]'); const box = p.locator('.editor'); await box.fill('');
    await p.keyboard.type('una parola'); await box.evaluate((e) => e.setSelectionRange(4, 10)); await p.click('.format [aria-label="Grassetto"]'); assert.equal(await box.inputValue(), 'una **parola**'); await p.click('.format [aria-label="Corsivo"]'); assert.equal(await box.inputValue(), 'una ***parola***'); await p.click('.format [aria-label="Corsivo"]'); assert.equal(await box.inputValue(), 'una **parola**');
    await box.evaluate((e) => e.setSelectionRange(e.value.length, e.value.length)); await p.keyboard.press('Enter'); await p.click('.format [aria-label="Codice"]'); await p.click('.format .chip:has-text("Python")'); await p.keyboard.type('def f():'); await p.keyboard.press('Enter'); await p.keyboard.type('return 1');
    assert.equal(await box.inputValue(), 'una **parola**\n```python\ndef f():\n    return 1\n```\n'); await p.keyboard.press('Control+End'); await p.keyboard.press('Enter'); await p.click('.format [aria-label="Cose da spuntare"]'); await p.keyboard.type('fatto');
    await p.click('[aria-label="Anteprima"]'); await p.waitForSelector('.md strong:has-text("parola")'); await p.waitForSelector('.hljs-keyword:has-text("def")'); await p.keyboard.press('Escape'); await p.click('text=Fine');
    await p.click('.over .task input'); await p.waitForFunction(() => window.nodario.app.a.list().then(async (l) => (await window.nodario.app.a.note(l[0].id)).body.includes('- [x] fatto')));
  });
  test('collegamenti tra note con le doppie parentesi', async ({ p }) => {
    await save(p, 'Alberi binari'); await save(p, 'Ricerca\n'); await p.click('.row:has-text("Ricerca")'); await p.click('[aria-label="Modifica"]'); await p.keyboard.press('Control+End'); await p.keyboard.type('\nUsa gli '); await p.click('.format [aria-label="Collega una nota"]'); await p.keyboard.type('albe'); await p.click('.format .chip:has-text("Alberi binari")'); await p.keyboard.type(' e i [[Grafi]]');
    await p.click('text=Fine'); await p.click('.wiki.missing:has-text("Grafi")'); await p.click('text=Crea la nota'); await p.waitForSelector('.note-title:has-text("Grafi")'); await p.waitForSelector('.cited:has-text("Ricerca")'); await p.keyboard.press('Escape');
    await p.waitForSelector('.wiki.missing', { state: 'detached' }); await p.click('.wiki:has-text("Alberi")'); await p.waitForSelector('.cited:has-text("Ricerca")');
  });
  test('una modifica interrotta di colpo si ritrova', async ({ p, c }) => {
    await save(p, 'Testo iniziale'); await p.click('.row'); await p.click('[aria-label="Modifica"]'); await p.fill('.editor', 'Testo iniziale e il seguito'); await p.waitForTimeout(700); await p.close();
    const q = await c.newPage(); await q.goto(BASE); await q.waitForSelector('.row:has-text("e il seguito")');
  });
  test('importa uno zip, segnala i doppioni, annulla tutto', async ({ p }) => {
    const out = []; p.on('request', (r) => { if (r.url().includes('spia.example')) out.push(r.url()); });
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    const zip = Buffer.from(zipSync({ 'Archivio/Reti/Strati.md': strToU8('# Strati\n\nVedi [[Router]] ![[schema.png]]\n\n<img src=x onerror="window.cattivo=1"> <script>window.cattivo=1</script>\n\n![fuori](https://spia.example/a.png) [clic](javascript:window.cattivo=1)'), 'Archivio/Reti/Router.md': strToU8('Un router instrada'), 'Archivio/Reti/schema.png': new Uint8Array(png), 'Archivio/Cucina/Pane.txt': strToU8('Farina e acqua'), 'Archivio/foglio.xlsx': strToU8('x') }));
    await save(p, 'Mia nota di prima');
    const go = async () => { await p.waitForSelector('text=Scegli i file'); const [ch] = await Promise.all([p.waitForEvent('filechooser'), p.click('text=Scegli i file')]); await ch.setFiles({ name: 'archivio.zip', mimeType: 'application/zip', buffer: zip }); await p.waitForSelector('.sheet-foot'); };
    await p.click('[aria-label="Impostazioni"]'); await p.click('.item:has-text("Importa note")'); await go(); await p.waitForSelector('.sheet:has-text("foglio.xlsx")'); await p.click('.sheet-foot button'); await p.waitForSelector('.notice:has-text("3 note importate")');
    await p.click('.notice button >> nth=0'); await p.waitForSelector('.chip:has-text("Reti")'); await p.click('.row:has-text("Strati")'); await p.waitForSelector('.pic img, .md img'); await p.click('.wiki:has-text("Router")'); await p.waitForSelector('.note-title:has-text("Router")');
    assert.equal(await p.evaluate(() => window.cattivo), undefined); assert.deepEqual(out, []); assert.equal(await p.locator('a[href^="javascript"]').count(), 0);
    for (let i = 0; i < 2; i++) { await p.keyboard.press('Escape'); await p.waitForTimeout(200); } await view(p, { name: 'settings', page: 'import' });
    await go(); assert.ok(await p.isDisabled('.sheet-foot button'), 'la seconda volta sono tutti doppioni'); await p.keyboard.press('Escape'); await p.waitForSelector('.sheet', { state: 'detached' });
    await p.click('.item:has-text("archivio.zip") >> text=Annulla'); await p.waitForSelector('.item:has-text("archivio.zip"):has-text("Annullata")');
    assert.deepEqual(await db(p, () => window.nodario.app.a.list().then((l) => l.map((x) => x.title))), ['Mia nota di prima']); assert.equal(await db(p, () => window.nodario.app.a.categories().then((l) => l.length)), 0);
  });
  /** Finge che l'app passi in secondo piano e torni. */
  const away = (p) => p.evaluate(async () => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); await new Promise((r) => setTimeout(r, 300)); delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); });
  test('uscire e tornare mentre si modifica non inventa titoli e non cancella versioni', async ({ p }) => {
    await save(p, 'Prima riga vecchia'); await p.click('.row'); await p.click('[aria-label="Modifica"]'); await p.fill('.editor', 'Riga nuova'); await away(p); await p.click('text=Fine'); await p.waitForSelector('.over .body:has-text("Riga nuova")');
    assert.equal(await db(p, async () => { const a = window.nodario.app.a; return (await a.note((await a.list())[0].id)).title; }), null);
    await p.click('[aria-label="Modifica"]'); await db(p, async () => { const a = window.nodario.app.a; await a.updateNote((await a.list())[0].id, { body: 'arrivata da fuori' }); }); await p.click('text=Fine'); await p.waitForSelector('.over .body:has-text("arrivata da fuori")');
    await p.click('[aria-label="Modifica"]'); await db(p, async () => { const a = window.nodario.app.a; await a.updateNote((await a.list())[0].id, { body: 'altra versione' }); }); await p.fill('.editor', 'la mia'); await p.click('text=Fine'); await p.waitForSelector('.derived:has-text("altra versione")'); await p.waitForSelector('.over .body.md:has-text("la mia")');
  });
  test('la bozza si salva anche se intanto cambia altro, titolo compreso', async ({ p, c }) => {
    await save(p, 'Testo'); await p.click('.row'); await p.click('[aria-label="Modifica"]'); await p.fill('.edit-title', 'Titolo nuovo'); await p.fill('.editor', 'Testo lungo'); await p.waitForTimeout(150); await db(p, () => { window.nodario.app.a.createNote({ body: 'altro' }); }); await p.waitForTimeout(900); await p.close();
    const q = await c.newPage(); await q.goto(BASE); await q.click('.row:has-text("Titolo nuovo")'); await q.waitForSelector('.over .body:has-text("Testo lungo")');
  });
  test('correggere la nota durante il ripasso aggiorna la soluzione', async ({ p }) => {
    await course(p); await db(p, async () => { const { a } = window.nodario.app, s = a.study, [c] = await s.courses(), [t] = await s.topics(c.id); await s.putNotes(t.id, [await a.createNote({ body: 'Quanto fa? :: sbagliato' })]); });
    await view(p, { name: 'session', size: 5 }); await p.click('.show'); await p.waitForSelector('.solution:has-text("sbagliato")'); await p.click('.from'); await p.click('.over [aria-label="Modifica"]'); await p.fill('.editor', 'Quanto fa? :: giusto'); await p.click('text=Fine'); await p.waitForSelector('.editor', { state: 'detached' }); await p.keyboard.press('Escape'); await p.waitForSelector('.solution:has-text("giusto")');
  });
  test('niente si perde per un tocco sbagliato: domanda a metà, ordine, argomento, corso eliminato', async ({ p }) => {
    await course(p); await p.click('[aria-label="Riordina gli argomenti"]'); await p.locator('.grip').first().focus(); await p.keyboard.press('ArrowDown'); await p.keyboard.press('Escape'); await p.waitForFunction(() => document.querySelector('.stops b')?.textContent === 'Secondo');
    await p.click('.stop-row:has-text("Primo")'); await p.click('text=Scrivi una nota qui'); await p.waitForSelector('.capture .chip:has-text("Primo")'); await p.keyboard.press('Escape'); await p.waitForSelector('.capture', { state: 'detached' });
    await view(p, { name: 'capture' }); await p.waitForSelector('.capture textarea'); assert.equal(await p.locator('.capture .chip:has-text("Primo")').count(), 0); await p.fill('.capture textarea', 'Lista della spesa'); await p.click('.capture .save'); await p.waitForSelector('.capture', { state: 'detached' });
    const id = await db(p, async () => { const { a } = window.nodario.app, [c] = await a.study.courses(), [t] = await a.study.topics(c.id), [n] = await a.list(); if ((await a.study.topicsOf(n.id)).length) throw new Error('nota finita nel corso'); await a.study.putNotes(t.id, [n.id]); return t.id; });
    await view(p, { name: 'topic', id }); await p.click('text=Nuova domanda'); await p.fill('.sheet textarea >> nth=0', 'Scritta a metà'); await p.keyboard.press('Escape'); await p.waitForSelector('.sheet', { state: 'detached' }); await p.click('text=Nuova domanda'); assert.equal(await p.inputValue('.sheet textarea >> nth=0'), 'Scritta a metà');
    await p.keyboard.press('Escape'); await p.waitForSelector('.sheet', { state: 'detached' }); await db(p, async () => { const s = window.nodario.app.a.study; await s.removeCourse((await s.courses())[0].id); }); await p.goto(BASE); await bar(p, 2); await p.click('text=Un corso eliminato'); await p.click('text=Ripristina'); await p.waitForSelector('.course:has-text("Prova")');
  });
}
