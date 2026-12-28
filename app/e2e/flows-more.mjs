import { readFileSync } from 'node:fs';
export function register({ test, save, db, assert, BASE }) {
  const toBackup = async (p) => { await p.click('[aria-label="Impostazioni"]'); await p.click('.item:has-text("Backup")'); };
  test('backup con password, poi ripristino su un telefono vuoto', async ({ p, c }) => {
    await save(p, 'Ricordo importante 重要\ncon seconda riga #vita');
    await p.click('.plus'); let [ch] = await Promise.all([p.waitForEvent('filechooser'), p.click('[aria-label="Allega un file"]')]); await ch.setFiles({ name: 'foglio.txt', mimeType: 'text/plain', buffer: Buffer.from('contenuto del foglio') });
    await p.waitForSelector('.piece'); await p.click('.capture .save'); await p.waitForSelector('.capture', { state: 'detached' });
    await toBackup(p); await p.click('text=Con password'); await p.fill('.field input >> nth=0', 'segreta-lunga'); await p.fill('.field input >> nth=1', 'segreta-lunga');
    const [d] = await Promise.all([p.waitForEvent('download'), p.click('.sheet >> text=Salva un backup')]);
    const buffer = readFileSync(await d.path()); assert.ok(!buffer.includes('Ricordo'));
    const c2 = await c.browser().newContext({ viewport: { width: 393, height: 852 }, locale: 'it-IT' }); const q = await c2.newPage(); q.setDefaultTimeout(7000);
    await q.goto(p.url()); await q.waitForSelector('.plus'); await toBackup(q);
    [ch] = await Promise.all([q.waitForEvent('filechooser'), q.click('text=Scegli un backup')]); await ch.setFiles({ name: 'x.nodario', mimeType: 'application/octet-stream', buffer });
    await q.fill('.field input', 'sbagliata'); await q.click('.sheet .primary'); await q.waitForSelector('text=La password non è corretta');
    await q.fill('.field input', 'segreta-lunga'); await q.click('.sheet .primary'); await q.waitForSelector('.facts dd:has-text("2")');
    await q.click('text=Aggiungi a ciò che c’è'); await q.waitForSelector('text=Ripristino completato');
    assert.equal(await db(q, async () => { const { app } = window.nodario; const [h] = await app.a.search('foglio'); const [a] = await app.a.attachments(h.card.id); return new TextDecoder().decode(await app.p.readFile(a.sha256)); }), 'contenuto del foglio');
    await c2.close();
  });
  test('esporta in Markdown', async ({ p }) => {
    await save(p, 'Da esportare'); await toBackup(p); const [d] = await Promise.all([p.waitForEvent('download'), p.click('.btn:has-text("Esporta")')]);
    assert.ok(readFileSync(await d.path()).includes('Senza categoria/Da esportare.md'));
  });
  /** Finto Gemini: stessa forma delle risposte vere, nessuna rete. */
  const gemini = async (c, log) => c.route('https://generativelanguage.googleapis.com/**', async (r) => {
    const q = r.request(), h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: h });
    const ok = (b, status = 200) => r.fulfill({ status, headers: h, contentType: 'application/json', body: JSON.stringify(b) });
    if (q.headers()['x-goog-api-key'] !== 'chiave-giusta') return ok({ error: { details: [{ reason: 'API_KEY_INVALID' }] } }, 400);
    if (q.url().includes('/models?')) return ok({ models: [{ name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'] }, { name: 'models/gemini-embedding-2', supportedGenerationMethods: ['embedContent'] }] });
    const b = q.postDataJSON(); log.push(JSON.stringify(b));
    if (q.url().includes('batchEmbed')) return ok({ embeddings: b.requests.map((x) => { const s = x.content.parts[0].text.toLowerCase(); return { values: [/gatt|felin/.test(s) ? 1 : 0.1, /tren|binar/.test(s) ? 1 : 0.1, 0.1] }; }) });
    const text = b.contents[0].parts[0].text;
    const o = text.includes('Domanda:') ? (text.includes('Domanda: come si chiama') ? { found: true, answer: 'Il gatto si chiama Tofu [1].' } : { found: false, answer: '' }) : { title: 'Il gatto Tofu', summary: 'Un gatto che dorme.', category: null, new_category: 'Animali', category_reason: 'parla di un gatto', confidence: 0.9, tags: ['gatto'], links: [] };
    return ok({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(o) }] } }], usageMetadata: { promptTokenCount: 300, candidatesTokenCount: 50 } });
  });
  test('attiva l’AI, propone, risponde con le fonti, rispetta le note private', async ({ p, c }) => {
    const log = []; await gemini(c, log);
    await save(p, 'Vecchia nota salvata prima, non deve partire da sola perché nessuno lo ha chiesto');
    await p.click('[aria-label="Impostazioni"]'); await p.click('.item:has-text("Intelligenza artificiale")');
    await p.fill('input[type=password]', 'chiave-sbagliata'); assert.ok(await p.isDisabled('.primary')); await p.click('.switch:has-text("Ho capito")'); await p.click('.primary');
    await p.waitForSelector('text=La chiave non è valida'); await p.fill('input[type=password]', 'chiave-giusta'); await p.click('.primary'); await p.waitForSelector('text=gemini-3.5-flash-lite'); await p.waitForTimeout(500);
    assert.ok(!log.some((l) => l.includes('Rispondi') || l.includes('Proponi')));
    await p.click('[aria-label="Indietro"] >> nth=-1'); await p.waitForTimeout(150); await p.click('[aria-label="Indietro"] >> nth=-1');
    await db(p, () => window.nodario.app.a.createNote({ body: 'segretissimo gatto', private: true }));
    await save(p, 'Il mio gatto si chiama Tofu e dorme tutto il giorno sul divano vicino alla finestra. '.repeat(6));
    await p.click('.bar button:nth-child(1)'); await p.click('.to-sort'); await p.waitForSelector('.ticket:has-text("Animali")'); await p.click('.deck-btns >> text=Accetta'); await p.keyboard.press('Escape');
    await p.click('.bar button:nth-child(5)'); await p.fill('input[type=search]', 'felino'); await p.waitForSelector('h2:has-text("significato")'); await p.waitForSelector('.row:has-text("Tofu")');
    await p.fill('input[type=search]', 'come si chiama il gatto?'); await p.click('.ask-row'); await p.waitForSelector('.answer:has-text("si chiama Tofu")'); await p.click('.cite'); await p.waitForSelector('text=Un gatto che dorme'); await p.keyboard.press('Escape');
    await p.fill('.askbar input', 'segretissimo?'); await p.click('.send'); await p.waitForSelector('text=Nelle tue note non c’è la risposta');
    assert.ok(!log.some((l) => l.includes('segretissimo gatto')));
    const where = await db(p, async () => JSON.stringify(await window.nodario.app.a.db.query('SELECT * FROM settings')) + JSON.stringify(localStorage)); assert.ok(!where.includes('chiave-giusta'));
  });
  test('chiedi all’archivio senza AI mostra le note vicine', async ({ p }) => {
    await save(p, 'La ricetta della focaccia di Marta'); await p.click('.bar button:nth-child(5)'); await p.fill('input[type=search]', 'dove ho scritto della focaccia?'); await p.click('.ask-row');
    await p.waitForSelector('.screen.over .row:has-text("focaccia")'); await p.waitForSelector('text=Attiva l’AI per avere una risposta');
  });
  test('due telefoni con il server, agente creato, usato e revocato', async ({ p, b }) => {
    const { startServer } = await import('../../server/test/local.mjs'), port = 5197, url = `http://localhost:${port}`, key = 'chiave-del-server-per-le-prove-0123456789';
    const mf = await startServer({ key, port }); await mf.ready;
    const second = await b.newContext({ viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true, locale: 'it-IT', permissions: ['clipboard-read', 'clipboard-write'] });
    const link = async (q, k = key) => { await q.click('[aria-label="Impostazioni"]'); await q.click('.item:has-text("Sincronizzazione")'); await q.fill('input[type=url]', url); await q.fill('.field input >> nth=0', k); await q.click('.over .primary'); };
    const home = async (q) => { await q.click('[aria-label="Indietro"] >> nth=-1'); await q.waitForTimeout(150); await q.click('[aria-label="Indietro"] >> nth=-1'); };
    try {
      await save(p, 'Nota nata sul primo telefono'); await db(p, () => window.nodario.app.a.createNote({ body: 'resta qui', private: true }));
      await link(p, 'chiave-sbagliata-chiave-sbagliata-chiave'); await p.waitForSelector('text=non riconosce la chiave');
      await p.fill('.field input >> nth=0', key); await p.click('.over .primary'); await p.waitForSelector('text=Ultimo allineamento');
      const q = await second.newPage(); await q.goto(BASE); await q.waitForSelector('.plus'); await link(q); await q.waitForSelector('text=Ultimo allineamento'); await home(q);
      await q.waitForSelector('.row:has-text("primo telefono")'); assert.equal(await q.locator('.row:has-text("resta qui")').count(), 0);
      await p.click('text=Nuovo agente'); await p.fill('.sheet .input', 'Assistente'); await p.click('.sheet .switch:has-text("Scrivere")'); await p.click('.sheet .primary'); await p.waitForSelector('.secret');
      const k = await p.locator('.secret code').nth(1).textContent(); await p.click('.sheet [aria-label="Chiudi"]');
      const call = (o) => fetch(`${url}/api/notes`, { headers: { authorization: `Bearer ${k}` }, ...o });
      const seen = await (await call()).json(); assert.equal(seen.length, 1);
      assert.equal((await call({ method: 'POST', body: JSON.stringify({ text: 'Scritta da un assistente' }) })).status, 201);
      await p.click('text=Sincronizza ora'); await p.waitForTimeout(600); await p.click('.item:has-text("Assistente") >> text=Revoca'); await p.click('.item:has-text("Assistente") >> text=Conferma'); await p.waitForSelector('.item:has-text("Assistente")', { state: 'detached' });
      assert.equal((await call()).status, 401);
      await home(p); await p.click('.bar button:nth-child(1)'); await p.click('.to-sort'); await p.waitForSelector('.ticket:has-text("Agente Assistente")'); await p.click('.deck-btns >> text=Accetta'); await p.keyboard.press('Escape'); await p.click('.bar button:nth-child(1)'); await p.waitForSelector('.row:has-text("Scritta da un assistente")');
    } finally { await second.close(); await mf.dispose(); }
  });
}
