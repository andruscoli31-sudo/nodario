# Stato

## Fatto
- **Diario 6** accanto a Nodario, versione 0.2.0: funzioni della 5.1.0, aspetto Almanacco, proposte, sincronizzazione cifrata, AI collegate, ponte con Nodario, widget, importazione guidata. Riepilogo e limiti: `docs/diario/RIEPILOGO.md`.
- Nucleo: archivio, cronologia, ricerca, coda, suggerimenti locali, collegamenti tra passaggi, regole di unione.
- Interfaccia "Linee": note, cattura, nota, ricerca, da rivedere, rete, impostazioni. Italiano, inglese, cinese.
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
- Telefono Xiaomi vero: Gboard, dettatura, gesti, impronta, fotocamera, avvio automatico, widget sulla schermata iniziale.
- Server pubblicato su Cloudflare: provato solo in locale, con lo stesso motore.
- Claude e ChatGPT collegati con account veri; chiamate vere a Gemini.
- Importazione dei dati veri di Andrea: provata con archivi inventati.

## Prossimo passo
- Correggere ciò che Andrea nota usando le due app. Se scrive che il server è attivo, controllare insieme il primo collegamento di Claude.
