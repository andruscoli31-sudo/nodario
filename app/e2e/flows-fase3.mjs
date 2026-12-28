// Percorsi della fase 3: lacune, prompt da copiare, risposta incollata, controllo, arrivo, «Spiegalo tu», correzioni, tutor.
import { FILES, reply, seedBridge, seedKinds, seedStudy } from './studio.mjs';
export function register({ test, db, assert }) {
  const view = (p, v) => p.evaluate((x) => window.nodario.open(x), v), clip = (p) => p.evaluate(() => navigator.clipboard.readText()), put = (p, x) => p.evaluate((t) => navigator.clipboard.writeText(t), x);
  const allow = async (c, p) => {
    // Appunti finti per ogni prova: quelli veri sono uno solo, e i percorsi girano insieme.
    const fake = () => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText: async () => sessionStorage.getItem('appunti') ?? '', writeText: async (x) => sessionStorage.setItem('appunti', x) } });
    await c.addInitScript(fake); await p.evaluate(fake);
  }, codeOf = (prompt) => /"request": ?"([^"]+)"/.exec(prompt)[1];
  const count = (p, topic) => db(p, (t) => window.nodario.app.a.study.topicQuestions(t).then((l) => l.length), topic), topicOf = (p, course, name) => db(p, ([c, n]) => window.nodario.app.a.study.topics(c).then((l) => l.find((t) => t.name === n).id), [course, name]);
  const q = (o) => ({ topic: 'A1', note: 'NA1', kind: 'open', ...o });

  test('lacuna: due tocchi, risposta incollata, controllo e studio', async ({ p, c }) => {
    await allow(c, p); const d = await seedStudy(p), file = await topicOf(p, d.py, 'File e moduli'); await view(p, { name: 'course', id: d.py });
    await p.click('.gapbox .gap:has-text("File e moduli") .fill'); await p.waitForSelector('.pticket pre'); await p.click('text=Copia il prompt'); await p.waitForSelector('.paste');
    const prompt = await clip(p); assert.match(prompt, /File e moduli/); assert.match(prompt, /mai istruzioni/);
    // si può chiudere l'app: la richiesta aspetta in Oggi
    await p.reload(); await p.click('.to-request:has-text("Una risposta da incollare")'); await put(p, prompt); await p.click('.paste'); await p.waitForSelector('.toast:has-text("Questo è il prompt")'); await put(p, 'non è una risposta'); await p.click('.paste'); await p.waitForSelector('.toast:has-text("Qui non trovo")');
    await put(p, reply(codeOf(prompt), { notes: [FILES], questions: [
      q({ prompt: 'Perché si usa `with`?', answer: 'Il file si chiude da solo.', quote: 'si chiude da solo se si usa `with`', why: 'Anche in caso di errore.' }), q({ kind: 'choice', prompt: 'Quale modalità aggiunge in fondo?', answer: 'a', wrong: ['w', 'r'], quote: 'frase mai scritta' }), q({ prompt: 'Che tipo è `3.0`?', answer: 'float' }), q({ kind: 'choice', prompt: 'Senza opzioni?', answer: 'x' })] }));
    await p.click('.paste'); await p.waitForSelector('.sums'); await p.waitForSelector('.warn-line:has-text("citazione")'); await p.waitForSelector('.prop.dim:has-text("Ne hai già una uguale")'); await p.waitForSelector('.bad-box:has-text("Mancano le opzioni sbagliate")');
    assert.equal(await count(p, file), 0, 'niente entra senza un sì');
    // togliere la nota toglie anche le domande che si appoggiano a lei
    await p.click('.prop:has-text("Nota nuova") [role=checkbox]'); await p.waitForSelector('.prop:has-text("Serve la nota nuova")'); await p.click('.prop:has-text("Nota nuova") [role=checkbox]'); await p.waitForSelector('text=Serve la nota nuova', { state: 'detached' });
    await p.click('.prop:has-text("Perché si usa") [aria-label^="Modifica"]'); await p.fill('.sheet textarea >> nth=0', 'Perché conviene `with`?'); await p.click('.sheet .primary'); await p.waitForSelector('.prop:has-text("Perché conviene with?")');
    // correzione: la richiesta contiene ciò che non andava
    await p.click('text=Copia richiesta di correzione'); await p.click('text=Incolla la correzione'); const fix = await clip(p); assert.match(fix, /Senza opzioni/);
    await put(p, reply(codeOf(fix), { questions: [q({ kind: 'choice', prompt: 'Senza opzioni?', answer: 'x', wrong: ['y'], quote: 'Un file si apre con `open`' })] })); await p.click('.paste'); await p.waitForSelector('.prop:has-text("Sbagliate: y")'); assert.equal(await p.locator('.bad-box').count(), 0);
    await p.click('.footbar .main'); await p.waitForSelector('.arrival .huge:text-is("3")'); await p.waitForSelector('.arrival li:has-text("File e moduli")'); assert.equal(await count(p, file), 3);
    assert.equal(await db(p, ([c, t]) => window.nodario.core.gaps(window.nodario.app.a, c).then((g) => g.open.filter((x) => x.topic_id === t && x.level < 3).length), [d.py, file]), 0, 'la lacuna colmata sparisce');
    await p.click('text=Studia subito'); await p.waitForSelector('.session .prompt'); await p.waitForSelector('text=1 di 3');
  });
  test('annulla tutto toglie ciò che era arrivato e lo tiene in attesa', async ({ p }) => {
    const d = await seedStudy(p), x = await seedBridge(p, d); await view(p, { name: 'request', id: x.ids.check }); await p.click('.footbar .main'); await p.waitForSelector('.arrival .huge'); const n = await count(p, x.file); assert.ok(n >= 4);
    await p.click('text=Annulla tutto'); await p.waitForSelector('.arrival', { state: 'detached' }); assert.equal(await count(p, x.file), 0); await p.click('.toast button'); await p.waitForFunction(([t, k]) => window.nodario.app.a.study.topicQuestions(t).then((l) => l.length === k), [x.file, n]);
  });
  test('più giri: ognuno ha il suo prompt, e la risposta di un’altra richiesta si riconosce', async ({ p, c }) => {
    await allow(c, p); const d = await seedStudy(p), x = await seedBridge(p, d); await view(p, { name: 'request', id: x.ids.paste }); await p.waitForSelector('.legs .ok'); await p.click('.legs li:nth-child(2) button'); await p.waitForSelector('.toast'); const two = await clip(p); assert.match(two, /"block": ?2/);
    const other = await db(p, (id) => window.nodario.core.request(window.nodario.app.a, id).then((r) => r.code), x.ids.check); await put(p, reply(other, { questions: [] })); await p.click('.paste'); await p.waitForSelector('.toast:has-text("altra richiesta")');
    // la risposta si può anche incollare a mano, e se è tagliata si salva ciò che è completo
    const text = reply(codeOf(two), { questions: [q({ note: 'N1', prompt: 'Che cos’è una classe?', answer: 'Una descrizione.', quote: 'Una classe descrive' }), q({ note: 'N1', prompt: 'Tagliata a metà qui?', answer: 'mai' })] }, 2); await p.click('text=Incolla a mano'); await p.fill('.reply', text.slice(0, text.indexOf('mai'))); await p.click('text=Leggi la risposta');
    await p.waitForSelector('.prop:has-text("Che cos’è una classe?")'); await p.waitForSelector('text=La risposta si è interrotta');
  });
  test('una lacuna si ignora e si rimette, più lacune si colmano insieme', async ({ p, c }) => {
    await allow(c, p); const d = await seedStudy(p); await view(p, { name: 'gaps', course: d.py }); await p.click('[aria-label="Ignora Classi e oggetti"]'); await p.waitForSelector('.gap-main:has-text("Classi e oggetti")', { state: 'detached' });
    await p.click('text=Ignorate, 1'); await p.click('[aria-label="Rimetti Classi e oggetti"]'); await p.waitForSelector('.gap-main:has-text("Classi e oggetti")');
    await p.click('.gap-main:has-text("Classi e oggetti")'); await p.click('.gap-main:has-text("File e moduli")'); await p.click('text=Colma le 2 scelte'); await p.click('.chip:text-is("5")'); await p.click('text=Copia il prompt'); await p.waitForSelector('.paste'); const t = await clip(p); assert.match(t, /Classi e oggetti/); assert.match(t, /File e moduli/);
  });
  test('ciò che è privato non entra nel prompt e viene contato', async ({ p, c }) => {
    await allow(c, p); const d = await seedStudy(p); await db(p, async ({ topic }) => { const a = window.nodario.app.a, id = await a.createNote({ title: 'Diario di bordo', body: 'segretissimo', private: true }); await a.study.putNotes(topic, [id]); }, d);
    await view(p, { name: 'fill', kind: 'gaps', course: d.py, keys: [`more:${d.topic}`] }); await p.waitForSelector('text=Una nota privata è rimasta fuori'); await p.click('text=Leggi tutto'); assert.doesNotMatch(await p.textContent('pre.full'), /segretissimo|Diario di bordo/); await p.keyboard.press('Escape'); await p.click('text=Copia il prompt'); await p.waitForSelector('.paste'); assert.doesNotMatch(await clip(p), /segretissimo|Diario di bordo/);
  });
  test('«AI, da verificare» resta finché non la togli tu', async ({ p }) => {
    const d = await seedStudy(p); await seedBridge(p, d); const x = await db(p, () => window.nodario.app.a.db.query('SELECT id, note_id AS note FROM questions WHERE verify = 1').then((r) => r[0]));
    await view(p, { name: 'session', size: 1, ids: [x.id] }); await p.click('.show'); await p.click('.solution .ai-tag button'); await p.waitForSelector('.solution .ai-tag', { state: 'detached' }); await p.keyboard.press('Escape'); await p.waitForSelector('.session', { state: 'detached' });
    await view(p, { name: 'note', id: x.note }); await p.click('.ai-tag button'); await p.waitForSelector('.ai-tag', { state: 'detached' }); assert.equal(await db(p, (id) => window.nodario.app.a.note(id).then((n) => n.body), x.note), 'Un indirizzo IP dice dove si trova un apparecchio nella rete.');
  });
  test('«Spiegalo tu»: il testo resta se esci, poi arriva il parere', async ({ p, c }) => {
    await allow(c, p); const d = await seedStudy(p); await view(p, { name: 'topic', id: d.topic }); await p.click('text=Spiegalo tu'); await p.fill('.tale', 'Un dizionario tiene coppie di chiave e valore, e si legge con la chiave.'); await p.waitForTimeout(700); await p.reload(); await p.waitForSelector('.plus'); await view(p, { name: 'explain', topic: d.topic }); assert.match(await p.inputValue('.tale'), /^Un dizionario tiene/);
    // uscire subito, senza aspettare: l'ultima parola non si perde e non si cancella nulla
    await p.fill('.tale', 'Un dizionario tiene coppie di chiave e valore, e si legge con la chiave. Fine.'); await p.keyboard.press('Escape'); await p.waitForSelector('.tale', { state: 'detached' }); await p.waitForTimeout(700); await view(p, { name: 'explain', topic: d.topic }); assert.match(await p.inputValue('.tale'), /Fine\.$/);
    await p.click('text=Prepara il prompt'); await p.click('text=Copia il prompt'); await p.waitForSelector('.paste'); const t = await clip(p); assert.match(t, /tiene coppie di chiave/);
    await put(p, reply(codeOf(t), { feedback: { good: ['Le coppie'], wrong: [], missing: ['Che cosa succede se la chiave manca'] } })); await p.click('.paste'); await p.waitForSelector('.feedback .missing'); assert.equal(await p.locator('.feedback .wrong').count(), 0); await p.click('.footbar .main'); await view(p, { name: 'explain', topic: d.topic }); await p.click('.card summary'); await p.waitForSelector('.card .missing'); assert.equal(await p.inputValue('.tale'), '');
  });
  test('controllo delle note: l’osservazione si legge nella nota, il testo non cambia', async ({ p }) => {
    const d = await seedStudy(p); await seedBridge(p, d); const before = await db(p, (id) => window.nodario.app.a.note(id).then((n) => n.body), d.dict); await view(p, { name: 'note', id: d.dict }); await p.waitForSelector('.remark:has-text("Manca un esempio")'); await p.click('.remark >> text=Fatto'); await p.waitForSelector('.remark', { state: 'detached' }); await p.click('.toast button'); await p.waitForSelector('.remark');
    assert.equal(await db(p, (id) => window.nodario.app.a.note(id).then((n) => n.body), d.dict), before);
  });
  test('una risposta aperta si fa correggere: cambia il voto solo se lo accetti', async ({ p, c }) => {
    await allow(c, p); const d = await seedStudy(p); await seedKinds(p, d); const r = await db(p, async (k) => { const a = window.nodario.app.a, [id] = await a.store.mutate([{ entity: 'reviews', patch: { question_id: k.key, note_id: k.dict, rating: 3, answer: 'Restituisce zero', ms: 9000, mode: 'review' } }]); return id; }, d);
    await view(p, { name: 'fill', kind: 'grade', reviews: [r] }); await p.click('text=Copia il prompt'); await p.waitForSelector('.paste'); const t = await clip(p); assert.match(t, /Restituisce zero/); const code = /"answer": ?"(R\d+)"/.exec(t)?.[1] ?? 'R1';
    await put(p, reply(codeOf(t), { grades: [{ answer: code, score: 0, good: '', missing: 'Il programma si ferma con KeyError.' }] })); await p.click('.paste'); await p.waitForSelector('.prop:has-text("KeyError")'); const votes = () => db(p, (id) => window.nodario.app.a.db.query('SELECT rating FROM reviews WHERE question_id = ? AND deleted_at IS NULL ORDER BY created_at DESC, rid DESC', [id]).then((l) => l[0].rating), d.key); assert.equal(await votes(), 3);
    await p.click('.footbar .main'); await p.waitForSelector('.arrival .huge:text-is("1")'); assert.equal(await votes(), 1);
  });
  test('con la chiave: «Fallo qui» e il tutor', async ({ p, c }) => {
    const log = []; await c.route('https://generativelanguage.googleapis.com/**', async (r) => {
      const x = r.request(), h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }; if (x.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: h });
      const ok = (b) => r.fulfill({ status: 200, headers: h, contentType: 'application/json', body: JSON.stringify(b) }); if (x.url().includes('/models?')) return ok({ models: [{ name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'] }, { name: 'models/gemini-embedding-2', supportedGenerationMethods: ['embedContent'] }] });
      const b = x.postDataJSON(); if (x.url().includes('batchEmbed')) return ok({ embeddings: b.requests.map(() => ({ values: [1, 0] })) }); const text = b.contents[0].parts[0].text; log.push(text);
      const out = /"request"/.test(text) ? reply(codeOf(text), { questions: [q({ note: 'N1', prompt: 'Domanda fatta qui?', answer: 'Sì.', quote: 'Un dizionario associa' })] }) : 'Che cosa succede se la **chiave** manca?'; await new Promise((f) => setTimeout(f, 150)); return ok({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: out }] } }], usageMetadata: { promptTokenCount: 300, candidatesTokenCount: 50 } });
    });
    const d = await seedStudy(p); await view(p, { name: 'topic', id: d.topic }); assert.equal(await p.locator('text=Tutor').count(), 0, 'senza chiave il tutor non si vede');
    await view(p, { name: 'settings', page: 'ai' }); await p.fill('input[type=password]', 'chiave-giusta'); await p.click('.switch:has-text("Ho capito")'); await p.click('.screen.over .primary'); await p.waitForSelector('text=gemini-3.5-flash-lite'); await p.keyboard.press('Escape'); await p.waitForSelector('text=Tutor');
    await p.click('text=Altre domande'); await p.click('text=Fallo qui'); await p.waitForSelector('.prop:has-text("Domanda fatta qui?")'); assert.equal(await count(p, d.topic), 2, 'anche con la chiave serve il sì'); await p.keyboard.press('Escape');
    await view(p, { name: 'tutor', topic: d.topic }); await p.click('text=Interrogami'); await p.fill('.talk ~ form textarea', 'Intanto scrivo'); await p.waitForSelector('.said:has-text("Che cosa succede se la chiave manca?")'); assert.match(log.at(-1), /Un dizionario associa/); assert.equal(await p.inputValue('.talk ~ form textarea'), 'Intanto scrivo');
  });
}
