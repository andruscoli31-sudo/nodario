# Stato

## Fatto
- **Nodario 2, fase 4**, versione 0.6.0: laboratorio con codice eseguibile in riquadro isolato, domande di codice, sette simulatori, strumenti su misura, progetti pratici. Migrazione 5: tabelle `labs` e `lab_steps`. Com'è fatto: fine di `docs/nodario2/DATI.md`.
- **Nodario 2, fase 3**, versione 0.5.0: lacune, prompt da copiare, risposta incollata con controllo e annulla, «Spiegalo tu», controllo delle note, correzione delle risposte aperte, «Fallo qui» e tutor con la chiave, domande e osservazioni proposte dagli agenti. Migrazione 4: tabella `requests`, colonne `request_id` e `verify`.
- **Nodario 2, fase 2**, versione 0.4.0: tipi di domanda, esame di prova, progressi, domande difficili, promemoria, carte da e verso Anki e tabelle. Nessuna migrazione: lo schema è quello della 0.3.0.
- **Nodario 2, fase 1**, versione 0.3.0: Oggi, Corsi, note formattate, domande, ripasso con FSRS, importazione. Piano in `docs/nodario2/PIANO.md`, modello dei dati in `docs/nodario2/DATI.md`, scelte in `docs/DECISIONI.md`.
- **Diario 6** accanto a Nodario, versione 0.2.0: funzioni della 5.1.0, aspetto Almanacco, proposte, sincronizzazione cifrata, AI collegate, ponte con Nodario, widget, importazione guidata. Riepilogo e limiti: `docs/diario/RIEPILOGO.md`.
- Nucleo: archivio, cronologia, ricerca, coda, suggerimenti locali, collegamenti tra passaggi, regole di unione.
- Interfaccia "Linee": note, cattura, nota, ricerca, da smistare, rete, impostazioni. Italiano, inglese, cinese.
- Android: database, condivisione, OCR, archivio sicuro, widget, scorciatoie, icona. Avvio e condivisione verificati su emulatore.
- Backup, ripristino, esportazione Markdown.
- AI facoltativa (Gemini o servizio compatibile OpenAI), "Chiedi all'archivio", ricerca per significato.
- Server personale facoltativo (Cloudflare gratuito): sincronizzazione, API e MCP con una chiave per agente. Guida in `docs/SERVER.md`.
- Controlli automatici, release firmata.
- Rifinitura: pagina dei componenti, accessibilità su tutte le schermate, tre lingue riviste, prove dentro Android.
- Materiali per il Play Store in `docs/play` e informativa sulla privacy in `docs/privacy.html`.

## Misure con 5.000 note
| | Browser, processore rallentato 4 volte | Emulatore Android (GitHub Actions) |
| --- | --- | --- |
| Apertura | 1,2 s | 2,1 / 2,1 / 2,7 s dal tocco (obiettivo 2 s, superato di poco; circa 1,3 s sono l'avvio del processo) |
| Ricerca nel testo | da 23 a 174 ms | da 21 a 168 ms |
| Salvataggio | 20 ms | da 3 a 6 ms |
| Apertura della Rete | 0,9 s | non misurata |
| Fluidità della Rete | 16,7 ms per fotogramma, 33 nel caso peggiore | non misurata |
| Ricerca per significato, sul telefono | non misurata | da 43 a 168 ms, poche note |

## In corso
- Niente. Ciò che dipende da Andrea è in `docs/DA_FARE_ANDREA.md`.

## Mai verificato
- Velocità del laboratorio sullo Xiaomi: la prima accensione di Python richiede qualche secondo, misurata solo nell'emulatore. Lo scaricamento vero di NumPy da dentro l'app.
- Risposte vere di Claude, ChatGPT e Gemini incollate dal telefono: provate risposte costruite a mano, anche tagliate, malformate e ripetute.
- L'aggiornamento sulle note vere di Andrea: provato con un archivio 0.2.0 inventato e, nell'emulatore, con 5.000 note. L'importazione da un'app vera: provata con file costruiti a imitazione di Obsidian e Notion.
- L'ora vera dei promemoria su Xiaomi: con il risparmio batteria acceso l'avviso può tardare.
- Telefono Xiaomi vero: Gboard, dettatura, gesti, impronta, fotocamera, avvio automatico, widget sulla schermata iniziale.
- Server pubblicato su Cloudflare: provato solo in locale, con lo stesso motore.
- Claude e ChatGPT collegati con account veri; chiamate vere a Gemini.
- Importazione dei dati veri di Andrea: provata con archivi inventati.

## Prossimo passo
- Nodario 2, fase 5, quando Andrea la chiede: contenuto in `docs/nodario2/PIANO.md`.
- Correggere ciò che Andrea nota usando le due app. Se scrive che il server è attivo, controllare insieme il primo collegamento di Claude.
