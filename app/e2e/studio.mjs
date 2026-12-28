// Dati di studio inventati per prove e schermate: tre corsi, note formattate, domande e ripassi dei giorni scorsi.
export const seedStudy = (p) => p.evaluate(async () => {
  const { app } = window.nodario, a = app.a, s = a.study, DAY = 86_400_000, now = Date.now();
  const cat = await a.createCategory({ name: 'Informatica', color: 'blue', icon: 'code' });
  const note = (title, body, days) => a.createNote({ title, body, category_id: cat, created_at: now - days * DAY });
  const dict = await note('Dizionari', `Un dizionario associa una **chiave** a un *valore*. Si crea con le graffe.

\`\`\`python
voti = {"Ada": 9, "Leo": 7}
print(voti["Ada"])   # 9
print(voti.get("Mia", 0))
\`\`\`

Leggere una chiave che manca ferma il programma con \`KeyError\`, mentre \`get\` restituisce un valore di riserva.

## Quando usarlo

- Per contare le parole di un testo
- Per cercare *subito* un elemento
- [x] Provato con [[Liste e tuple]]
- [ ] Da provare con [[Insiemi]]

| Operazione | Costo |
| --- | ---: |
| Lettura | costante |
| Ricerca di un valore | lineare |

Come si scorre un dizionario? :: Con \`for chiave, valore in voti.items()\``, 3);
  const list = await note('Liste e tuple', 'Una lista si può cambiare, una tupla no. Vedi anche [[Dizionari]].\n\nChe differenza c’è tra lista e tupla? :: La tupla non si può modificare dopo averla creata.\nCome si aggiunge un elemento in fondo? :: Con `append`.', 9);
  const vars = await note('Variabili e tipi', 'Una variabile è un nome dato a un valore.\n\nChe tipo è `3.0`? :: `float`\nChe cosa fa `type(x)`? :: Dice il tipo di `x`.', 12);
  const fun = await note('Funzioni', 'Una funzione raccoglie istruzioni da riusare.\n\nChe cosa restituisce una funzione senza `return`? :: `None`\nA che cosa servono i parametri? :: A passare valori alla funzione.', 2);
  const py = await s.createCourse({ name: 'Python da zero', goal: 'Scrivere da solo piccoli programmi utili', color: 'blue', icon: 'code', category_id: cat, topics: ['Variabili e tipi', 'Liste e tuple', 'Dizionari', 'Funzioni', 'File e moduli', 'Classi e oggetti'] });
  const ai = await s.createCourse({ name: 'Modelli linguistici', goal: 'Capire come rispondono e dove sbagliano', color: 'pink', icon: 'bulb', topics: ['Token', 'Contesto', 'Valutazione'] });
  const net = await s.createCourse({ name: 'Reti', color: 'green', icon: 'plane', topics: ['Strati', 'Indirizzi'] });
  const tp = await s.topics(py), ta = await s.topics(ai), tn = await s.topics(net);
  await s.putNotes(tp[0].id, [vars]); await s.putNotes(tp[1].id, [list]); await s.putNotes(tp[2].id, [dict]); await s.putNotes(tp[3].id, [fun]);
  const token = await note('Che cos’è un token', 'Il testo viene spezzato in pezzi chiamati token.\n\nUn token è sempre una parola? :: No, spesso è un pezzo di parola.\nPerché contano i token? :: Perché il contesto e il costo si misurano in token.', 5); await s.putNotes(ta[0].id, [token]);
  const strati = await note('Il modello a strati', 'Ogni strato parla solo con i vicini.\n\nQuale strato si occupa degli indirizzi IP? :: Lo strato di rete.', 6); await s.putNotes(tn[0].id, [strati]);
  const n = await a.note(dict), i = n.body.indexOf('Leggere una chiave');
  const key = await s.addQuestion({ note_id: dict, topic_id: tp[2].id, prompt: 'Che cosa succede se leggi un dizionario con una chiave che non esiste?', answer: 'Python si ferma con `KeyError`. Con `get` ricevi `None`, oppure il valore che scegli tu.\n\n```python\nvoti = {"Ada": 9}\nvoti.get("Leo", 0)  # 0\n```', range: [i, i + 112] });
  const vote = (q, r, days) => a.store.mutate([{ entity: 'reviews', at: Math.round(now - days * DAY), patch: { question_id: q.id, note_id: q.note_id, rating: r, answer: null, ms: 24000, mode: 'review' } }]);
  for (const q of await s.questionsOf(vars)) { await vote(q, 3, 40); await vote(q, 3, 37); await vote(q, 4, 25); }
  for (const q of await s.questionsOf(list)) { await vote(q, 3, 30); await vote(q, 3, 27); await vote(q, 3, 12); }
  for (const q of await s.questionsOf(dict)) { await vote(q, 3, 30); await vote(q, 1, 26); await vote(q, 3, 25.9); }
  for (const q of await s.questionsOf(token)) await vote(q, 2, 4);
  await a.flushIndex(); await s.flush();
  return { dict, list, vars, fun, py, ai, net, topic: tp[2].id, key };
});

/** Domande di ogni tipo, un esame fatto, una domanda che sfugge e una data d'esame. Va dopo seedStudy. */
export const seedKinds = (p, d) => p.evaluate(async (d) => {
  const { app, core } = window.nodario, a = app.a, s = a.study, DAY = 86_400_000, now = Date.now(), topic = d.topic, note_id = d.dict;
  const add = (kind, prompt, answer, extra) => s.addQuestion({ note_id, topic_id: topic, kind, prompt, answer, extra });
  const ids = {
    short: await add('short', 'Con quale metodo leggi una chiave senza rischiare un errore?', 'get', { accept: ['.get', 'get()'], note: 'Se la chiave manca, `get` restituisce `None`.' }),
    cloze: await add('cloze', '', '', { text: 'Un dizionario associa una {{chiave}} a un {{valore}}' }),
    choice: await add('choice', 'Quanto costa leggere un elemento per chiave?', 'Tempo costante', { wrong: ['Tempo lineare', 'Dipende dalla lunghezza della chiave', 'Tempo quadratico'] }),
    order: await add('order', 'In che ordine conti le parole di un testo?', '', { steps: ['Crea un dizionario vuoto', 'Dividi il testo in parole', 'Aggiungi uno al conto di ogni parola'] }),
  };
  const at = (q, r, days) => a.store.mutate([{ entity: 'reviews', at: Math.round(now - days * DAY), patch: { question_id: q, note_id, rating: r, answer: null, ms: 24000, mode: 'review' } }]);
  for (const [r, days] of [[3, 34], [1, 28], [3, 27.9], [1, 20], [3, 19.9], [1, 9], [3, 8.9]]) await at(d.key, r, days);
  const list = await core.examQuestions(a, { course: d.py, size: 8, seed: 'a' });
  await core.saveExam(a, 'prova', list.map((q, i) => ({ question_id: q.id, note_id: q.note_id, score: [1, 1, 0, 1, 0.5, 1, 1, 0][i], answer: i === 2 ? '' : 'La mia risposta di prova', ms: 20000 })));
  await s.updateCourse(d.py, { exam_at: now + 9 * DAY }); await s.flush();
  return ids;
}, d);

/** Il blocco che risponderebbe un'AI, con il testo intorno come capita davvero. */
export const reply = (code, o, block = 1) => `Ecco il materiale!\n\n\`\`\`json\n${JSON.stringify({ format: 'nodario/studio@1', request: code, block, ...o }, null, 2)}\n\`\`\`\n\nBuono studio.`;
export const FILES = { topic: 'A1', title: 'Leggere e scrivere file', text: '# Leggere e scrivere file\n\nUn file si apre con `open` e si chiude da solo se si usa `with`.\n\nLa modalità `a` aggiunge in fondo, `w` ricomincia da zero.' };
/** Richieste all'AI in ogni stato. Va dopo seedStudy: `check` ha proposte da controllare, `paste` aspetta due giri, `done` è già arrivata. */
export const seedBridge = (p, d) => p.evaluate(async ({ d, FILES }) => {
  const { app, core } = window.nodario, a = app.a, s = a.study;
  await s.updateCourse(d.py, { exam_at: Date.now() + 9 * 86_400_000 });
  const topics = await s.topics(d.py), classi = topics.find((t) => t.name === 'Classi e oggetti').id, file = topics.find((t) => t.name === 'File e moduli').id;
  const par = (x) => `${x}. Una classe descrive come sono fatti i suoi oggetti e che cosa sanno fare. Un oggetto è un esemplare di una classe, con i suoi valori. `, long = await a.createNote({ title: 'Classi e oggetti', body: Array.from({ length: 130 }, (_, i) => par(`Appunto ${i + 1}`)).join('\n\n') });
  await s.putNotes(classi, [long]);
  const make = async (id, o) => { const all = (await core.gaps(a, o.course ?? d.py)).open; await core.saveRequest(a, { id, kind: o.kind ?? 'gaps', course: o.kind === 'grade' ? null : o.course ?? d.py, payload: await core.planRequest(a, { course: d.py, kind: 'gaps', want: core.WANT, ...o, gaps: all.filter((g) => o.keys?.includes(g.key)) }) }); return (await core.request(a, id)).code; };
  const answer = (code, o, block = 1) => JSON.stringify({ format: 'nodario/studio@1', request: code, block, ...o });
  const q = (o) => ({ topic: 'A1', note: 'NA1', kind: 'open', why: 'È la forma più sicura.', ...o });
  const done = await make('aaaa1111-arrivata', { course: d.net, keys: (await core.gaps(a, d.net)).open.filter((g) => g.kind === 'no_notes').map((g) => g.key) });
  await core.importReply(a, 'aaaa1111-arrivata', answer(done, { notes: [{ topic: 'A1', title: 'Indirizzi IP', text: 'Un indirizzo IP dice dove si trova un apparecchio nella rete.' }], questions: [q({ prompt: 'A che cosa serve un indirizzo IP?', answer: 'A dire dove si trova un apparecchio nella rete.', quote: 'dice dove si trova un apparecchio' })] })); await core.applyRequest(a, 'aaaa1111-arrivata');
  const check = await make('bbbb2222-controlla', { keys: [`no_notes:${file}`] });
  await core.importReply(a, 'bbbb2222-controlla', answer(check, { notes: [FILES], questions: [
    q({ prompt: 'Perché conviene aprire un file con `with`?', answer: 'Perché si chiude da solo, anche se c’è un errore.', quote: 'si chiude da solo se si usa `with`' }),
    q({ kind: 'choice', prompt: 'Quale modalità aggiunge in fondo al file?', answer: 'a', wrong: ['w', 'r', 'x'], quote: 'la lettera a sta per append' }),
    q({ kind: 'cloze', text: 'La modalità {{w}} ricomincia da zero', quote: '`w` ricomincia da zero' }), q({ kind: 'order', prompt: 'In che ordine si lavora con un file?', steps: ['Si apre', 'Si legge o si scrive', 'Si chiude'], quote: 'Un file si apre con `open`' }),
    q({ prompt: 'Che tipo è `3.0`?', answer: '`float`', quote: 'Un file si apre' }), q({ kind: 'choice', prompt: 'Che cosa fa import?', answer: 'Carica un modulo' }) ] }));
  const paste = await make('cccc3333-incolla', { keys: [`no_questions:${classi}`] });
  await core.importReply(a, 'cccc3333-incolla', answer(paste, { questions: [q({ note: 'N1', prompt: 'Che rapporto c’è tra classe e oggetto?', answer: 'L’oggetto è un esemplare della classe.', quote: 'Un oggetto è un esemplare di una classe' })] })); await core.markCopied(a, 'cccc3333-incolla', 1);
  const spiega = await make('dddd4444-spiega', { kind: 'explain', topic: d.topic, text: 'Un dizionario tiene coppie, si legge con la chiave.' });
  await core.importReply(a, 'dddd4444-spiega', answer(spiega, { feedback: { good: ['Hai colto che ogni valore si trova con la sua chiave.'], wrong: ['Le coppie si creano con le graffe, non con le tonde.'], missing: ['Che cosa succede se la chiave manca.', 'La differenza con get.'] }, questions: [q({ note: 'N1', prompt: 'Che cosa restituisce `get` se la chiave manca?', answer: 'Un valore di riserva.', quote: 'restituisce un valore di riserva' })] }));
  const oss = await make('eeee5555-osserva', { kind: 'check', topic: d.topic });
  await core.importReply(a, 'eeee5555-osserva', answer(oss, { remarks: [{ note: 'N1', quote: 'Per contare le parole di un testo', text: 'Manca un esempio: mostra come si conta davvero.' }] })); await core.applyRequest(a, 'eeee5555-osserva');
  return { file, classi, long, ids: { done: 'aaaa1111-arrivata', check: 'bbbb2222-controlla', paste: 'cccc3333-incolla', explain: 'dddd4444-spiega' } };
}, { d, FILES });
