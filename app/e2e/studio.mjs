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
