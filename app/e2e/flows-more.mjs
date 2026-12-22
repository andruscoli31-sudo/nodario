import { readFileSync } from 'node:fs';
export function register({ test, save, db, assert }) {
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
}
