// Schermate della fase 3 disegnate prima del codice, con i fogli di stile veri dell'app e dati inventati. Uso: node docs/nodario2/design/fase3.mjs <cartella>
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const out = process.argv[2], root = fileURLToPath(new URL('../../../', import.meta.url)), require = createRequire(root + 'app/package.json');
mkdirSync(out, { recursive: true });
const { createElement } = require('react'), { renderToStaticMarkup } = require('react-dom/server'), icons = await import(require.resolve('@phosphor-icons/react').replace(/dist\/.*/, 'dist/ssr/index.es.js'));
const I = (n, size = 22, weight = 'bold') => renderToStaticMarkup(createElement(icons[n + 'Icon'] ?? icons[n], { size, weight }));
const nm = root + 'node_modules/';
const css = readFileSync(root + 'app/src/styles.css', 'utf8').replace("@import '@fontsource-variable/overpass';", `@import 'file://${nm}@fontsource-variable/overpass/index.css';`).replace('@fontsource/roboto', `file://${nm}@fontsource/roboto`);
const own = `
body{overflow:hidden}.screen{animation:none!important}.sheet{animation:none!important}
.gaps3{margin:var(--s4) 0 var(--s2);background:var(--surface);border:1px solid var(--hair);border-radius:22px;padding:var(--s4) var(--s4) var(--s3)}
.gaps3 h2{font-size:1.25rem;display:flex;align-items:center;gap:var(--s2)}.gaps3 h2 small{margin-left:auto;font-weight:600;color:var(--muted)}
.gap{position:relative;display:flex;align-items:center;gap:var(--s3);min-height:72px;padding:var(--s2) 0 var(--s2) 0}
.gap::before{content:'';position:absolute;left:15px;top:0;bottom:0;width:8px;background:color-mix(in srgb,var(--line) 26%,var(--ground))}
.gap.first::before{top:50%}.gap.last::before{bottom:50%}
.gap>i{position:relative;flex:none;width:38px;height:38px;border-radius:50%;display:grid;place-items:center;background:var(--surface);border:3px dashed var(--line);color:var(--ink)}
.gap.pick>i{background:var(--line);border-style:solid;color:var(--on)}
.gap>span{flex:1;min-width:0;line-height:1.3;font-weight:700}.gap small{display:block;color:var(--muted);font-weight:400;font-size:.875rem}
.fill{min-height:44px;padding:3px var(--s4) 0;border-radius:22px;background:var(--line);color:var(--on);font-weight:700;display:inline-flex;align-items:center}
.gh{display:flex;align-items:baseline;gap:var(--s2);margin:var(--s5) 0 var(--s1);font-size:1.0625rem;font-weight:800}.gh small{font-weight:500;color:var(--muted)}
.trip{display:flex;list-style:none;margin:var(--s3) 0 0;padding:0;position:relative}.trip::before{content:'';position:absolute;left:12.5%;right:12.5%;top:11px;height:6px;border-radius:3px;background:color-mix(in srgb,var(--on) 32%,transparent)}
.trip u{position:absolute;left:12.5%;top:11px;height:6px;border-radius:3px;background:var(--on)}
.trip li{flex:1;display:flex;flex-direction:column;align-items:center;gap:4px;font-size:.875rem;font-weight:600;position:relative;color:color-mix(in srgb,var(--on) 86%,var(--line))}.trip i{box-sizing:border-box;width:28px;height:28px;border-radius:50%;background:var(--line);border:5px solid color-mix(in srgb,var(--on) 60%,var(--line));display:grid;place-items:center}
.trip .done i{background:var(--on);color:var(--line);border-color:var(--on)}.trip .now{color:var(--on);font-weight:800}.trip .now i{border-color:var(--on)}
.opt{margin:var(--s4) 0 0}.opt>b{display:flex;justify-content:space-between;margin-bottom:var(--s2)}.opt>b small{font-weight:500;color:var(--muted)}.opt .chips{margin:0;padding:0;gap:6px;flex-wrap:wrap;overflow:visible;display:flex}
.opt .chip.text{padding:3px 14px 0}.opt .chip.on{background:var(--line);color:var(--on)}
.tick3{margin-top:var(--s5);border-radius:20px;background:var(--surface);border:1px solid var(--hair);overflow:hidden;position:relative}
.tick3>header{display:flex;align-items:center;gap:var(--s2);padding:var(--s3) var(--s4);font-weight:800;border-bottom:2px dashed var(--hair)}.tick3>header small{margin-left:auto;font-weight:500;color:var(--muted)}
.tick3 pre{margin:0;padding:var(--s3) var(--s4) var(--s2);font:500 .875rem/1.5 ui-monospace,'Roboto Mono',monospace;white-space:pre-wrap;color:var(--muted);max-height:128px;overflow:hidden;mask-image:linear-gradient(#000 60%,transparent)}
.tick3 .btn{margin:0 var(--s2) var(--s1)}
.foot3{flex:none;display:flex;gap:var(--s2);padding:var(--s3) var(--s4) var(--s5);background:var(--ground);border-top:1px solid var(--hair)}.foot3 .btn{min-height:58px;border-radius:18px;font-size:1.0625rem}.foot3 .main3{flex:1;background:var(--line);color:var(--on)}
.safe3{display:flex;gap:var(--s2);align-items:center;margin-top:var(--s3);color:var(--muted);font-size:.9375rem;line-height:1.35}
.blk{display:flex;align-items:center;gap:var(--s3);min-height:64px;border-bottom:1px solid var(--hair)}.blk>i{flex:none;width:38px;height:38px;border-radius:50%;display:grid;place-items:center;font-weight:800;font-style:normal;background:var(--sunk);padding-top:2px}.blk.ok>i{background:var(--s);color:var(--surface);padding:0}.blk.now>i{background:var(--line);color:var(--on)}.blk>span{flex:1;font-weight:700;line-height:1.3}.blk small{display:block;font-weight:400;color:var(--muted)}
.paste{margin-top:var(--s5);width:100%;border:3px dashed var(--line);border-radius:24px;padding:var(--s5) var(--s4);display:grid;justify-items:center;gap:var(--s2);text-align:center;background:color-mix(in srgb,var(--line) 9%,var(--surface))}.paste>i{width:64px;height:64px;border-radius:50%;background:var(--line);color:var(--on);display:grid;place-items:center}.paste b{font-size:1.25rem}.paste small{color:var(--muted);font-size:.9375rem}
.sum3{display:flex;gap:var(--s5);margin-top:var(--s1);padding-bottom:var(--s2)}.sum3 div{line-height:1.15;font-size:.875rem}.sum3 b{display:block;font-size:1.75rem;font-weight:800}
.where{display:flex;align-items:center;gap:var(--s3);margin:var(--s4) 0 var(--s3);font-size:1.1875rem;font-weight:800}.where button{margin-left:auto;font-size:.9375rem;font-weight:700;min-height:44px}
.where .tstop{width:28px;height:28px}
.prop{position:relative;background:var(--surface);border:1px solid var(--hair);border-radius:20px;padding:var(--s3) var(--s4);margin:0 0 var(--s3)}
.prop header{display:flex;align-items:center;gap:var(--s2);margin-bottom:6px}.prop header em{font-style:normal;font-size:.8125rem;font-weight:700;padding:3px 10px 1px;border-radius:10px;background:var(--sunk)}.prop header em.ai{background:var(--note);color:var(--note-ink)}
.prop .on3{margin-left:auto;width:34px;height:34px;border-radius:50%;display:grid;place-items:center;background:var(--line);color:var(--on)}.prop .off3{margin-left:auto;width:34px;height:34px;border-radius:50%;border:3px solid var(--hair)}
.prop h3{font-size:1.125rem;line-height:1.3}.prop p{line-height:1.4;margin-top:4px}.prop q{display:block;quotes:none;margin-top:var(--s2);padding-left:var(--s3);border-left:4px solid var(--line);color:var(--muted);font-size:.9375rem;line-height:1.4}
.prop .warn3{display:flex;gap:6px;align-items:center;margin-top:var(--s2);color:var(--warn);font-weight:700;font-size:.9375rem;line-height:1.3}.prop.dim{background:none;border-style:dashed}.prop.dim h3{color:var(--muted)}
.bad3{background:var(--surface);border:1.5px solid var(--signal-ink);border-radius:20px;padding:var(--s4);margin-top:var(--s2)}.bad3 p{margin-top:4px;color:var(--muted);line-height:1.4}.bad3 .btn{margin-top:var(--s3);width:100%}
.fin{color:var(--on);background:var(--line);height:100%;display:flex;flex-direction:column;padding:0 var(--s5) var(--s5)}.fin .top{margin:0 calc(var(--s5)*-1)}.fin .huge{margin-top:var(--s5)}.fin h2{font-size:1.75rem;margin-top:var(--s2)}
.fin ol{list-style:none;margin:var(--s5) 0 auto;padding:0;position:relative}.fin ol::before{content:'';position:absolute;left:10px;top:14px;bottom:52px;width:8px;background:var(--on);border-radius:4px}.fin li{position:relative;padding:0 0 var(--s4) 44px;font-weight:700;line-height:1.3}.fin li small{display:block;font-weight:500;font-size:.9375rem;opacity:.9}.fin li::before{content:'';position:absolute;left:0;top:0;box-sizing:border-box;width:28px;height:28px;border-radius:50%;background:var(--line);border:6px solid var(--on)}.stop-row .tstop{width:36px;height:36px;font-weight:800}
.fin .btn{width:100%;min-height:58px;border-radius:18px;font-size:1.0625rem}.fin .a{background:var(--on);color:var(--line)}
`;
const top = (title, right = '') => `<div class="top"><button class="ib">${I('CaretLeft', 26)}</button><h1>${title}</h1>${right}</div>`;
const trip = (n) => `<ol class="trip"><u style="width:${n * 25}%"></u>${['Scegli', 'Copia', 'Incolla', 'Controlla'].map((x, i) => `<li class="${i < n ? 'done' : i === n ? 'now' : ''}"><i>${i < n ? I('Check', 16) : ''}</i>${x}</li>`).join('')}</ol>`;
const stop = (s) => `<span class="tstop ${s}">${s === 'solid' ? I('Check', 16) : s === 'slipping' ? '!' : ''}</span>`;
const gap = (icon, title, sub, btn = '<button class="fill">Colma</button>', cls = '') => `<div class="gap ${cls}"><i>${I(icon, 19)}</i><span>${title}<small>${sub}</small></span>${btn}</div>`;
const chips = (l, on) => `<div class="chips">${l.map((x) => `<button class="chip text ${on.includes(x) ? 'on' : ''}">${x}</button>`).join('')}</div>`;
const skip = `<button class="ib" style="color:var(--muted)">${I('EyeSlash', 22)}</button>`;
const prop = ({ kind, ask, ans, cite, warn, dim, note, on = true }) => `<article class="prop ${dim ? 'dim' : ''}"><header><em class="${note ? 'ai' : ''}">${kind}</em><span class="${on ? 'on3' : 'off3'}">${on ? I('Check', 18) : ''}</span></header><h3>${ask}</h3>${ans ? `<p>${ans}</p>` : ''}${cite ? `<q>${cite}</q>` : ''}${warn ? `<p class="warn3">${I('Warning', 20)}<span>${warn}</span></p>` : ''}</article>`;
const screens = {
  '1-corso': `<div class="scroll flat"><header class="chead">${top('', `<button class="ib">${I('PencilSimple', 24)}</button>`)}<h1>Python da zero</h1><p class="exam-day">Esame tra 9 giorni</p><dl><div><dt>argomenti saldi</dt><dd>1 di 6</dd></div><div><dt>domande per oggi</dt><dd>7</dd></div></dl><button class="btn go">${I('Play', 22)}Ripassa 7, circa 3 min</button></header>
    <div class="pad" style="padding:0 var(--s4)"><section class="gaps3"><h2>Che cosa manca</h2>${gap('NotePencil', 'File e moduli', 'Non ha ancora note', undefined, 'first')}${gap('Question', 'Classi e oggetti', '2 note, nessuna domanda')}${gap('Textbox', 'Dizionari', '3 parti senza domande', '<button class="fill">Colma</button>', 'last')}<button class="btn ghost wide">Vedi tutte, 7${I('CaretRight', 18)}</button></section></div>
    <ol class="stops">${[['slipping', 'Variabili e tipi', 'Sta sfuggendo, 2 domande'], ['solid', 'Liste e tuple', 'Saldo, 2 domande']].map(([s, a, b]) => `<li><button class="stop-row">${stop(s)}<span><b>${a}</b><small class="${s}">${b}</small></span>${I('CaretRight', 20)}</button></li>`).join('')}</ol></div>`,
  '2-lacune': `<header class="chead small">${top('Python da zero')}<h1>Che cosa manca</h1><p>Tocca quelle da colmare insieme. Le altre possono aspettare.</p></header><div class="scroll" style="padding-bottom:0">
    <p class="gh">Blocca lo studio <small>esame tra 9 giorni</small></p>${gap('Check', 'File e moduli', 'Non ha ancora note', skip, 'pick first')}${gap('Check', 'Classi e oggetti', '2 note, nessuna domanda', skip, 'pick last')}
    <p class="gh">Coperto a metà</p>${gap('Textbox', 'Dizionari', '3 parti senza domande', skip, 'first')}${gap('Shapes', 'Liste e tuple', 'Solo domande aperte', skip, 'last')}
    <p class="gh">Da rifinire</p>${gap('Lightbulb', 'Senza spiegazione', '8 domande', skip, 'first')}${gap('ArrowsClockwise', 'Difficili', '2 domande ti sfuggono spesso', skip, 'last')}</div><div class="foot3"><button class="btn main3">Colma le 2 scelte</button></div>`,
  '3-prepara': `<header class="chead small">${top('Colma')}<h1>File e moduli</h1><p>e Classi e oggetti</p>${trip(1)}</header><div class="scroll" style="padding-bottom:var(--s4)">
    <div class="opt"><b>Quante domande <small>per argomento</small></b>${chips(['5', '10', '15', '20'], ['10'])}</div><div class="opt"><b>Tipi</b>${chips(['Aperta', 'Breve', 'Spazi', 'Scelta', 'Ordine'], ['Aperta', 'Breve', 'Spazi', 'Scelta', 'Ordine'])}</div><div class="opt"><b>Difficoltà</b>${chips(['Base', 'Media', 'Da esame'], ['Media'])}</div><div class="opt"><b>Lingua</b>${chips(['Italiano', 'English', '中文'], ['Italiano'])}</div>
    <section class="tick3"><header>${I('Ticket', 22)}Il tuo prompt<small>2 pagine</small></header><pre>Prepara materiale di studio per il corso «Python da zero». Obiettivo: scrivere da solo piccoli programmi utili.
Argomento A1: File e moduli. Non ha note: scrivine una…</pre><button class="btn ghost">Leggi tutto</button></section><p class="safe3">${I('LockSimple', 20)}<span>1 nota privata è rimasta fuori.</span></p></div><div class="foot3"><button class="btn" aria-label="Condividi">${I('ShareNetwork', 24)}</button><button class="btn main3">${I('Copy', 22)}Copia il prompt</button></div>`,
  '4-incolla': `<header class="chead small">${top('Colma')}<h1>Ora chiedi alla tua AI</h1><p>Incolla il prompt in Claude, ChatGPT o Gemini, poi torna qui con la risposta.</p>${trip(2)}</header><div class="scroll"><p class="gh">Le note sono tante: tre giri</p>
    <div class="blk ok"><i>${I('Check', 20)}</i><span>File e moduli<small>Arrivate 10 domande</small></span></div><div class="blk now"><i>2</i><span>Classi e oggetti, prima parte<small>Copiato, manca la risposta</small></span><button class="ib">${I('Copy', 24)}</button></div><div class="blk"><i>3</i><span>Classi e oggetti, seconda parte<small>Da copiare</small></span><button class="ib">${I('Copy', 24)}</button></div>
    <button class="paste"><i>${I('ClipboardText', 32)}</i><b>Incolla la risposta</b><small>Tutta intera, anche con il testo intorno</small></button><p class="safe3" style="justify-content:center">Puoi chiudere: ti aspetto a questo punto.</p></div>`,
  '5-anteprima': `<header class="chead small">${top('Controlla')}<div class="sum3"><div><b>12</b>pronte</div><div><b>1</b>doppione</div><div><b>1</b>da correggere</div></div>${trip(3)}</header><div class="scroll" style="padding-bottom:var(--s4)"><div class="where">${stop('learning')}File e moduli<button>Scegli tutto</button></div><p class="safe3" style="margin:0 0 var(--s3)">${I('Sparkle', 20)}<span>Tutto resta segnato «AI, da verificare».</span></p>
    ${prop({ kind: 'Nota nuova', note: true, ask: 'Leggere e scrivere file', ans: 'Un file si apre con open e si chiude da solo se si usa with…' })}${prop({ kind: 'Aperta', ask: 'Perché conviene aprire un file con with?', ans: 'Perché si chiude da solo, anche se c’è un errore.', cite: 'si chiude da solo se si usa with' })}${prop({ kind: 'Scelta', ask: 'Quale modalità aggiunge in fondo al file?', ans: 'a', warn: 'La citazione non è nella nota: controlla.' })}${prop({ kind: 'Aperta', ask: 'Che cosa fa import?', dim: true, on: false, warn: 'Ne hai già una uguale' })}</div><div class="foot3"><button class="btn main3">Aggiungi 12</button></div>`,
  '6-correggi': `<header class="chead small">${top('Controlla')}<div class="sum3"><div><b>12</b>pronte</div><div><b>1</b>doppione</div><div><b>1</b>da correggere</div></div>${trip(3)}</header><div class="scroll" style="padding-bottom:var(--s4)"><div class="where">${stop('learning')}Classi e oggetti<button>Scegli tutto</button></div>${prop({ kind: 'Spazi', ask: 'Un […] è un esemplare di una classe', ans: 'oggetto', cite: 'Un oggetto è un esemplare di una classe' })}${prop({ kind: 'Ordine', ask: 'In che ordine nasce un oggetto?', ans: '1. Definisci la classe<br>2. Chiami il suo nome<br>3. Parte __init__', cite: 'Quando chiami la classe parte __init__' })}
    <p class="gh">Non si può usare</p><section class="bad3"><h3>Domanda 7, Scelta</h3><p>Mancano le opzioni sbagliate. Le altre domande vanno bene lo stesso.</p><button class="btn">${I('Copy', 20)}Copia richiesta di correzione</button></section></div><div class="foot3"><button class="btn main3">Aggiungi 12</button></div>`,
  '7-arrivate': `<div class="fin"><div class="top"><button class="ib">${I('X', 26)}</button><h1></h1></div><b class="huge">12</b><h2>domande nuove, e una nota</h2><ol><li>File e moduli<small>1 nota, 10 domande</small></li><li>Classi e oggetti<small>2 domande</small></li></ol><button class="btn a">${I('Play', 22)}Studia subito</button><button class="btn ghost" style="margin-top:var(--s2)">Annulla tutto</button></div>`,
};
const { chromium } = require('playwright'), b = await chromium.launch();
for (const theme of ['light', 'dark']) {
  const p = await (await b.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2 })).newPage();
  for (const [name, html] of Object.entries(screens)) {
    const f = `${out}/${name}-${theme}.html`;
    writeFileSync(f, `<!doctype html><html lang="it" data-theme="${theme}"><meta charset="utf-8"><style>${css}${own}</style><body><div id="root"><main class="screen over" style="--line:#0b6bc7;--on:#fff">${html}</main></div></body></html>`);
    await p.goto('file://' + f); await p.evaluate(() => document.fonts.ready); await p.screenshot({ path: `${out}/${name}-${theme}.png` });
  }
}
await b.close();
