// Materiale grafico per il Play Store, dalla versione di prova servita su :5198 -> docs/play
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const OUT = new URL('../../docs/play/', import.meta.url).pathname; mkdirSync(OUT + 'schermate', { recursive: true });
const CATS = [['Cucina', 'red', 'pot'], ['Cinese', 'yellow', 'translate'], ['Scienza', 'blue', 'atom'], ['Viaggi', 'green', 'map'], ['Libri', 'teal', 'book'], ['Casa', 'pink', 'home'], ['Musica', 'violet', 'music']];
const NOTES = {
  Cucina: ['Pane a lievitazione lenta\nPoco lievito e 18 ore in frigorifero: il sapore cambia del tutto. Idratazione al 70%.', 'Focaccia della nonna\nOlio, acqua e sale emulsionati sopra prima del forno, 230 gradi per 20 minuti.', 'Perché il pane fa la crosta\nLa reazione di Maillard parte sopra i 140 gradi, quando la superficie è asciutta.', 'Tè pu’er 普洱茶\nInvecchia per anni come il vino. Va tenuto in un luogo asciutto e ventilato.', 'Mercato del sabato\nIl banco del formaggio in fondo ha la ricotta fresca solo prima delle nove.', 'Ravioli al vapore 蒸饺\nPiegare il bordo in dodici pieghe, vapore forte per otto minuti.'],
  Cinese: ['I radicali aiutano a ricordare\n水 acqua, 木 legno, 火 fuoco: chi li conosce indovina il significato di metà dei caratteri.', 'Toni: esercizio dello specchio\nRipetere mā má mǎ mà guardando la bocca. Dieci minuti al giorno bastano.', 'Ordinare il tè a Pechino\n我想喝普洱茶, vorrei bere un pu’er. Aggiungere 请 all’inizio per cortesia.', 'Ripasso a intervalli 间隔重复\nRivedere una parola dopo 1, 3, 7 e 21 giorni.', 'Calligrafia: il tratto orizzontale\nSi parte premendo, si alleggerisce, si chiude tornando indietro.'],
  Scienza: ['Il sonno fissa i ricordi\nDurante il sonno profondo l’ippocampo ripete le esperienze del giorno e le passa alla corteccia. Ripassare la sera e dormire bene vale più di una notte sui libri.', 'La curva dell’oblio\nSenza ripasso, dopo un giorno resta circa un terzo di ciò che si è studiato.', 'Fermentazione e temperatura\nOgni dieci gradi in più i lieviti lavorano circa il doppio.', 'Perché il cielo è blu\nLe molecole d’aria diffondono di più le lunghezze d’onda corte.', 'Camminare aiuta a pensare\nUno studio trova più idee originali durante e subito dopo una passeggiata.'],
  Viaggi: ['Yunnan in due settimane\nKunming, Dali, Lijiang e le montagne del tè. Meglio aprile, prima delle piogge.', 'Trieste con la pioggia\nCaffè San Marco al mattino, poi il Magazzino delle Idee.', 'Treno notturno per Vienna\nCuccetta da prenotare 60 giorni prima. Si arriva alle 8 in centro.', 'Lisbona: il tram 28\nPrenderlo al capolinea prima delle otto, oppure farla a piedi.'],
  Libri: ['Come leggere un libro difficile\nPrima l’indice, poi l’ultima pagina di ogni capitolo, infine la lettura vera.', 'La via del tè, Kakuzo Okakura\n«Chi non sente la piccolezza delle cose grandi in sé trascura la grandezza delle cose piccole negli altri.»', 'Libri da finire\nIl giardino segreto, Le città invisibili, Sei pezzi facili.'],
  Casa: ['Filtro della lavatrice\nPulirlo ogni due mesi. Il tappo si svita verso sinistra, sotto c’è acqua.', 'Basilico sul balcone\nTagliare sempre sopra due foglie: raddoppia i rami.', 'Garanzia del forno\nScade a marzo. Lo scontrino è nella foto.'],
  Musica: ['Accordi di Bella ciao\nMi minore, La minore, Si settima. Capotasto al secondo.', 'Studiare a tempo lento\nMetà velocità senza errori, poi quattro battiti in più al giorno.'],
};
const LINKS = [['Pane a lievitazione', 'Fermentazione e', 'deepens'], ['Pane a lievitazione', 'Perché il pane fa', 'related'], ['Il sonno fissa', 'La curva dell', 'deepens'], ['Il sonno fissa', 'Ripasso a intervalli', 'example'], ['Tè pu’er', 'Yunnan in due', 'related'], ['Tè pu’er', 'Ordinare il tè', 'related'], ['La via del tè', 'Tè pu’er', 'source'], ['Studiare a tempo', 'Ripasso a intervalli', 'related'], ['Camminare aiuta', 'Come leggere', 'related'], ['Focaccia', 'Fermentazione e', 'related'], ['La curva dell', 'Ripasso a intervalli', 'source']];
const b = await chromium.launch(), shots = {};
await Promise.all(['light', 'dark'].map(async (scheme) => {
  const p = await (await b.newContext({ viewport: { width: 393, height: 780 }, deviceScaleFactor: 2.3, hasTouch: true, isMobile: true, colorScheme: scheme, locale: 'it-IT' })).newPage(); p.setDefaultTimeout(8000);
  const shot = async (n, ms = 500) => { await p.waitForTimeout(ms); shots[`${n}-${scheme}`] = (await p.screenshot()).toString('base64'); };
  await p.goto('http://localhost:5198/'); await p.waitForSelector('.plus');
  await p.evaluate(async ({ CATS, NOTES, LINKS }) => {
    const { app } = window.nodario, id = {}; let i = 0;
    for (const [name, color, icon] of CATS) id[name] = await app.a.createCategory({ name, color, icon });
    const rows = Object.values(NOTES).map((x) => x.length).reduce((a, c) => Math.max(a, c));
    for (let r = rows - 1; r >= 0; r--) for (const [c, list] of Object.entries(NOTES).reverse()) if (list[r]) { i++; const when = Date.now() - (34 - i) * 9 * 3_600_000; const real = app.a.store.now; app.a.store.now = () => when; try { await app.a.createNote({ body: list[r], category_id: id[c], tags: r === 0 ? { Cucina: ['pane'], Scienza: ['memoria'], Cinese: ['caratteri'] }[c] : [] }); } finally { app.a.store.now = real; } }
    const all = await app.a.list({}, 60), at = (s) => all.find((n) => n.title.startsWith(s)).id;
    for (const [f, t, type] of LINKS) await app.a.link(at(f), at(t), { type });
    await app.a.setDerived(at('Il sonno'), 'summary', 'Dormire bene dopo il ripasso consolida la memoria.', { kind: 'ai', id: 'gemini', model: 'Gemini' });
    await app.a.db.batch([{ sql: "UPDATE jobs SET status = 'done'" }, { sql: 'DELETE FROM suggestions' }]);
    await app.a.suggest({ note_id: at('Camminare'), kind: 'link', payload: { to: at('Il sonno'), type: 'related' }, reason: 'Parlano entrambe di come funziona la mente', confidence: 0.9 }, { kind: 'ai', id: 'gemini', model: 'Gemini' });
    await app.a.flushIndex(); app.a.store.notify();
  }, { CATS, NOTES, LINKS });
  await p.waitForTimeout(500); await shot('note');
  await p.click('.bar button:nth-child(5)'); await shot('rete', 1200);
  await p.click('.bar button:nth-child(2)'); await p.fill('input[type=search]', 'tè'); await shot('cerca');
  await p.click('.bar button:nth-child(4)'); await shot('rivedi');
  await p.click('.bar button:nth-child(1)'); await p.click('.row:has-text("Il sonno fissa")'); await shot('nota');
  await p.evaluate(async () => { const { app, open } = window.nodario; await app.ai.setConfig({ on: true, consentAt: 1, model: 'm' }); const l = await app.a.list({}, 60), at = (s) => l.find((n) => n.title.startsWith(s)).id; app.ai.ask = async () => ({ found: true, sources: [at('Il sonno'), at('Ripasso a'), at('La curva')], text: 'Ripassa a intervalli crescenti: dopo 1, 3, 7 e 21 giorni [2]. Senza ripasso, dopo un giorno resta circa un terzo [3]. Fallo la sera, perché il sonno profondo fissa i ricordi [1].' }); open({ name: 'ask', q: 'Come faccio a ricordare meglio?' }); });
  await p.waitForSelector('.cite'); await shot('chiedi');
}));
const font = '<link rel="stylesheet" href="http://localhost:5198/">';
const css = await (await fetch('http://localhost:5198/')).text(), sheet = /href="([^"]+\.css)"/.exec(css)[1];
const base = `<base href="http://localhost:5198/"><link rel="stylesheet" href="${sheet}">`; void font;
const p = await (await b.newContext({ deviceScaleFactor: 1 })).newPage();
const page = async (w, h, html, file) => { await p.setViewportSize({ width: w, height: h }); await p.goto('http://localhost:5198/licenze-inesistente'); await p.setContent(`${base}<style>body{margin:0;overflow:hidden;font-family:'Overpass Variable'}*{animation:none!important}</style>${html}`, { waitUntil: 'networkidle' }); await p.evaluate(() => document.fonts.ready); writeFileSync(OUT + file, await p.screenshot({ type: 'png' })); };
const list = [['note', 'light', 'Salva tutto in un tocco', '#D92B26', '#fff'], ['rete', 'light', 'Le tue idee, come una metropolitana', '#F5B700', '#0E1B3D'], ['cerca', 'light', 'Ritrova ogni cosa, in ogni lingua', '#0B6BC7', '#fff'], ['nota', 'light', 'Ogni nota porta ad altre note', '#00843D', '#fff'], ['rivedi', 'dark', 'Nodario propone, tu decidi', '#F47B20', '#0E1B3D'], ['chiedi', 'dark', 'Chiedi, e risponde con le tue note', '#0E1B3D', '#fff'], ['rete', 'dark', 'Bella anche di notte', '#7B3FB0', '#fff']];
let i = 0;
for (const [n, s, title, bg, on] of list) {
  // Una linea attraversa tutte le schermate: accanto l'una all'altra formano un percorso.
  await page(1080, 1920, `<div style="position:absolute;inset:0;background:${bg};color:${on}"><svg style="position:absolute;top:372px;left:0" width="1080" height="60"><path d="M0 30H1080" stroke="${on}" stroke-width="16"/><circle cx="540" cy="30" r="21" fill="${bg}" stroke="${on}" stroke-width="12"/></svg><h1 style="position:absolute;top:84px;left:70px;right:70px;height:260px;display:flex;align-items:center;justify-content:center;text-align:center;font-size:92px;line-height:1.08;letter-spacing:-.025em;font-weight:900">${title}</h1><img src="data:image/png;base64,${shots[`${n}-${s}`]}" style="position:absolute;top:470px;left:131px;width:818px;border-radius:56px;box-shadow:0 0 0 12px ${s === 'dark' ? '#2a3869' : '#fff'},0 30px 70px #0005"></div>`, `schermate/${++i}-${n}${s === 'dark' && n === 'rete' ? '-scuro' : ''}.png`);
}
const mark = (size) => `<svg width="${size}" height="${size}" viewBox="21 24 62 62"><path d="M38,70V38L70,70V38" fill="none" stroke="#fff" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/><circle cx="38" cy="38" r="6" fill="#0E1B3D" stroke="#F5B700" stroke-width="5"/><circle cx="70" cy="70" r="8" fill="#fff" stroke="#E5322D" stroke-width="6.5"/></svg>`;
await page(512, 512, `<div style="position:absolute;inset:0;background:#0E1B3D;display:grid;place-items:center">${mark(390)}</div>`, 'icona-512.png');
await page(1024, 500, `<div style="position:absolute;inset:0;background:#0E1B3D;color:#fff"><svg style="position:absolute;inset:0" width="1024" height="500" fill="none" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"><path d="M560 -20V90L700 230H1050" stroke="#D92B26"/><path d="M1050 90H880L640 330V520" stroke="#F5B700"/><path d="M480 420H760L900 280V-20" stroke="#0B6BC7"/><path d="M1050 400H830L740 310" stroke="#00A35A"/><g fill="#fff" stroke="#0E1B3D" stroke-width="7"><circle cx="560" cy="60" r="13"/><circle cx="970" cy="230" r="13"/><circle cx="960" cy="90" r="13"/><circle cx="640" cy="440" r="13"/><circle cx="560" cy="420" r="13"/><circle cx="900" cy="40" r="13"/><circle cx="950" cy="400" r="13"/></g><g fill="#fff" stroke-width="11"><circle cx="740" cy="230" r="25" stroke="#0E1B3D"/><circle cx="900" cy="230" r="21" stroke="#0E1B3D"/></g></svg><div style="position:absolute;left:64px;top:128px;width:440px"><h1 style="font-size:104px;letter-spacing:-.035em;font-weight:900">Nodario</h1><p style="font-size:33px;line-height:1.25;margin-top:14px;color:#c4d0f2">Raccogli, collega,<br>ritrova.</p></div></div>`, 'copertina-1024x500.png');
await b.close();
