// Percorsi della fase 2: tipi di domanda, esame, progressi, domande difficili, promemoria, carte da e verso altre app.
import { readFileSync } from 'node:fs';
import { seedKinds, seedStudy } from './studio.mjs';
export function register({ test, db, assert }) {
  const view = (p, v) => p.evaluate((x) => window.nodario.open(x), v), session = (p, ids) => view(p, { name: 'session', size: ids.length, ids });
  const DECK = new URL('../../packages/core/test/mazzi/', import.meta.url).pathname;
  const pickFile = async (p, f) => { const [c] = await Promise.all([p.waitForEvent('filechooser'), p.click('text=Scegli i file >> nth=-1')]); await c.setFiles(f); };

  test('si scrive una domanda di ogni tipo e l’app controlla la risposta', async ({ p }) => {
    const d = await seedStudy(p); await view(p, { name: 'topic', id: d.topic });
    const make = async (kind, fill) => { await p.click('.sec-h >> text=Nuova domanda'); await p.click(`.sheet [role=radio]:text-is("${kind}")`); await fill(p.locator('.sheet textarea')); await p.click('.sheet .primary'); await p.waitForSelector('.sheet', { state: 'detached' }); };
    await make('Risposta breve', async (f) => { await f.nth(0).fill('Che metodo non dà errore?'); await f.nth(1).fill('fetch'); });
    await make('Scelta', async (f) => { await f.nth(0).fill('Quanto costa leggere?'); await f.nth(1).fill('Costante'); await f.nth(2).fill('Lineare\nQuadratico'); });
    await make('Ordine', async (f) => { await f.nth(0).fill('In che ordine?'); await f.nth(1).fill('1. Uno\n2. Due\n3. Tre'); });
    // gli spazi si fanno toccando una parola e premendo il pulsante
    await make('Spazi', async (f) => { await f.nth(0).fill('Una chiave porta a un valore'); await f.nth(0).evaluate((e) => e.setSelectionRange(7, 7)); await p.click('text=Nascondi la parola scelta'); await p.waitForSelector('.sheet .qa:has-text("Una […] porta")'); });
    const ids = await db(p, async (t) => Object.fromEntries((await window.nodario.app.a.study.topicQuestions(t)).map((q) => [q.kind, q.id])), d.topic);
    await session(p, [ids.short, ids.cloze, ids.choice, ids.order]);
    await p.fill('.gaps input', 'FECTH'); await p.click('.session .show'); await p.waitForSelector('.outcome:has-text("Quasi")'); await p.waitForSelector('.v2.hint'); await p.click('.v2');
    await p.fill('.gaps input', 'chiave'); await p.click('.session .show'); await p.waitForSelector('.outcome:text-is("Giusto")'); await p.click('.v3');
    await p.click('.picks >> text=Lineare'); await p.click('.session .show'); await p.waitForSelector('.outcome:has-text("Non è questa")'); await p.click('.v1');
    // annullare riporta anche la risposta data
    await p.click('[aria-label="Annulla l’ultimo giudizio"]'); await p.waitForSelector('.wrote:has-text("Lineare")'); await p.click('.v3');
    for (const x of ['Uno', 'Due', 'Tre']) await p.click(`.picks >> text=${x}`); await p.click('.session .show'); await p.waitForSelector('.outcome:text-is("Giusto")'); await p.waitForSelector('.solution ol'); await p.click('.v3');
    assert.equal(await db(p, (id) => window.nodario.app.a.db.query('SELECT answer FROM reviews WHERE question_id = ? AND deleted_at IS NULL', [id]).then((r) => r[0].answer), ids.order), 'Uno / Due / Tre');
  });
  test('cambiare tipo a una domanda non perde ciò che si era scritto', async ({ p }) => {
    const d = await seedStudy(p); await view(p, { name: 'topic', id: d.topic }); await p.click('.sec-h >> text=Nuova domanda'); await p.fill('.sheet textarea >> nth=0', 'Domanda a metà'); await p.click('.sheet [role=radio]:text-is("Scelta")'); assert.equal(await p.inputValue('.sheet textarea >> nth=0'), 'Domanda a metà');
    assert.ok(await p.locator('.sheet .primary').isDisabled(), 'senza opzioni non si salva'); await p.keyboard.press('Escape'); await p.waitForSelector('.sheet', { state: 'detached' });
    await p.click('.sec-h >> text=Nuova domanda'); assert.equal(await p.inputValue('.sheet textarea >> nth=0'), 'Domanda a metà'); await p.waitForSelector('.sheet [aria-checked=true]:text-is("Scelta")');
  });
  test('esame: si interrompe, si riprende dopo un riavvio, si corregge e dà il risultato', async ({ p }) => {
    const d = await seedStudy(p); await seedKinds(p, d); await db(p, () => window.nodario.app.a.study.courses()); await view(p, { name: 'course', id: d.py }); await p.click('text=Fai un esame di prova'); await p.click('.sheet .chip:text-is("5")'); await p.click('.sheet .chip:has-text("20 min")'); await p.click('.sheet .primary'); await p.waitForSelector('.exam .prompt'); await p.waitForSelector('.timer');
    const answer = async () => { if (await p.locator('.exam textarea').count()) { await p.fill('.exam textarea', 'La mia idea'); return 1; } if (await p.locator('.gaps input').count()) for (const x of await p.locator('.gaps input').all()) await x.fill('boh'); else await p.click('.picks button >> nth=0'); return 0; };
    let mine = await answer(); await p.waitForSelector('.foot .show:has-text("Avanti")'); assert.equal(await p.locator('.solution').count(), 0, 'nessuna soluzione durante l’esame');
    await p.click('.foot .show'); await p.waitForSelector('h1:has-text("2 di 5")'); await p.reload(); await p.click('.to-exam'); await p.waitForSelector('h1:has-text("2 di 5")');
    for (let i = 2; i <= 5; i++) { await p.waitForSelector(`h1:has-text("${i} di 5")`); if (i < 5) mine += await answer(); await p.click('.foot .show'); }
    await p.waitForSelector('.sheet:has-text("Manca una risposta")'); assert.equal(await p.locator('.grid-n .on').count(), 4); await p.click('text=Consegna adesso');
    for (let i = 1; i <= mine; i++) { await p.waitForSelector(`small:text-is("${i} di ${mine}")`); await p.waitForSelector('.wrote:has-text("La mia idea")'); await p.click('.three .v3'); }
    await p.waitForSelector('.chead .huge:has-text("%")'); assert.equal(await db(p, () => window.nodario.app.a.db.query("SELECT count(*) AS n FROM reviews WHERE mode LIKE 'exam:%' AND mode <> 'exam:prova'").then((r) => r[0].n)), 5);
    await p.click('.chead .go'); await p.waitForSelector('.session .prompt'); await p.keyboard.press('Escape'); await p.waitForSelector('.session', { state: 'detached' }); await p.keyboard.press('Escape'); await p.waitForSelector('.today'); await view(p, { name: 'course', id: d.py }); await p.waitForFunction(() => document.querySelectorAll('.pad .item').length >= 4 && [...document.querySelectorAll('.item')].filter((x) => x.textContent.includes('%')).length === 2); await p.keyboard.press('Escape'); assert.equal(await p.locator('.to-exam').count(), 0);
  });
  test('a tempo scaduto l’esame si consegna da solo', async ({ p }) => {
    const d = await seedStudy(p); await db(p, async (d) => { const a = window.nodario.app.a, q = (await a.study.questionsOf(d.list))[0]; await a.setSetting('exam_draft', { id: 'corto', course: d.py, name: 'Python', ids: [q.id], at: Date.now(), ends: Date.now() + 2500, pos: 0, replies: {}, ms: {}, scores: {} }); }, d);
    await view(p, { name: 'exam' }); await p.waitForSelector('.timer.last'); await p.waitForSelector('.chead .huge:text-is("0%")', { timeout: 6000 });
  });
  test('progressi: numeri, tabella e corso scelto', async ({ p }) => {
    const d = await seedStudy(p); await seedKinds(p, d); await p.click('[aria-label="Progressi"]'); await p.waitForSelector('.legend'); await p.waitForSelector('.stat:has-text("%")');
    const n = await db(p, () => window.nodario.core.progress(window.nodario.app.a).then((x) => x.days.at(-1).n)); await p.waitForSelector(`figcaption b:text-is("${n}")`); await p.click('.columns >> nth=0 >> text=Vedi tutti i numeri'); assert.equal(await p.locator('.columns >> nth=0 >> tr').count(), 28);
    await p.click('.chip:has-text("Reti")'); await p.waitForSelector('text=Servono ancora un po’ di ripassi');
  });
  test('domanda difficile: riscritta, non è più nell’elenco', async ({ p }) => {
    const d = await seedStudy(p); await seedKinds(p, d); await p.click('.to-hard'); await p.waitForSelector('.tries:has-text("Dimenticata")'); await p.click('.card .primary'); await p.fill('.sheet textarea >> nth=0', 'Che cosa fa Python se la chiave manca?'); await p.click('.sheet .primary');
    await p.waitForSelector('text=Nessuna domanda difficile'); await p.keyboard.press('Escape'); await p.waitForSelector('.to-hard', { state: 'detached' });
  });
  test('promemoria: si accende, si aggiorna dopo lo studio, e un rifiuto si spiega', async ({ p }) => {
    await seedStudy(p); await view(p, { name: 'settings', page: 'study' }); const list = () => p.evaluate(() => JSON.parse(localStorage.getItem('promemoria') ?? '[]'));
    await p.click('text=Ricordami di ripassare'); await p.waitForSelector('[type=time]'); await p.waitForFunction(() => JSON.parse(localStorage.getItem('promemoria') ?? '[]').length > 5); const before = await list(); assert.match(before[0].title, /^\d+ domande da ripassare$/); assert.equal(new Date(before[1].at).getHours(), 19);
    await p.fill('[type=time]', '23:58'); await p.waitForFunction(() => new Date(JSON.parse(localStorage.getItem('promemoria'))[0].at).getHours() === 23); const today = (await list())[0].at;
    await db(p, async () => { const s = window.nodario.app.a.study, [q] = await s.session(1); await s.grade(q, 3); }); await p.waitForFunction((x) => JSON.parse(localStorage.getItem('promemoria'))[0].at > x, today);
    await p.click('text=Ricordami di ripassare'); await p.waitForFunction(() => localStorage.getItem('promemoria') === '[]'); await p.waitForSelector('[type=time]', { state: 'detached' }); await p.evaluate(() => localStorage.setItem('avvisi', 'no')); await p.click('text=Ricordami di ripassare'); await p.waitForSelector('.notice.bad'); assert.equal(await p.locator('[type=time]').count(), 0);
  });
  test('mazzo di Anki: anteprima, immagini nella domanda, doppioni e annulla', async ({ p }) => {
    await view(p, { name: 'settings', page: 'import' }); await pickFile(p, DECK + 'vecchio.apkg'); await p.click('text=Vai alle carte'); await p.waitForSelector('h1:has-text("Carte")'); await pickFile(p, DECK + 'nuovo.apkg');
    await p.waitForSelector('.facts:has-text("308")'); assert.equal(await db(p, () => window.nodario.app.a.counts().then((c) => c.notes)), 0, 'l’anteprima non salva nulla'); assert.equal(await p.inputValue('.sheet .input'), 'Reti'); await p.click('.sheet .primary'); await p.waitForSelector('.notice:has-text("308")', { timeout: 20000 });
    const id = await db(p, () => window.nodario.app.a.db.query("SELECT id FROM questions WHERE prompt LIKE '%![[%'").then((r) => r[0].id)); await session(p, [id]); await p.waitForFunction(() => document.querySelector('.prompt img')?.naturalWidth === 8); await p.keyboard.press('Escape');
    await pickFile(p, DECK + 'vecchio.apkg'); await p.waitForSelector('.facts:has-text("Già in archivio")'); assert.ok(await p.locator('.sheet .primary').isDisabled()); await p.keyboard.press('Escape'); await p.waitForSelector('.sheet', { state: 'detached' });
    await p.click('.notice >> text=Annulla').catch(() => p.click('.item >> text=Annulla')); await p.waitForSelector('text=Importazione annullata'); assert.equal(await db(p, () => window.nodario.app.a.study.courses().then((c) => c.length)), 0);
  });
  test('la tabella esportata rientra uguale', async ({ p }) => {
    const d = await seedStudy(p); await seedKinds(p, d); await view(p, { name: 'settings', page: 'cards' }); const [f] = await Promise.all([p.waitForEvent('download'), p.click('.item:has-text("Tabella")')]); assert.equal(f.suggestedFilename(), 'nodario-carte.csv'); const text = readFileSync(await f.path());
    const [g] = await Promise.all([p.waitForEvent('download'), p.click('.item:has-text("Per Anki")')]); assert.match(readFileSync(await g.path(), 'utf8'), /^#separator:tab\n#html:true/);
    await pickFile(p, { name: 'mie.csv', mimeType: 'text/csv', buffer: text }); await p.waitForSelector('.sheet .facts'); const n = await db(p, () => window.nodario.app.a.db.query('SELECT count(*) AS n FROM questions WHERE deleted_at IS NULL').then((r) => r[0].n)); assert.equal(Number(await p.textContent('.facts div:has-text("Già in archivio") dd')), n);
  });
}
