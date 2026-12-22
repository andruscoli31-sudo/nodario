# Stato

## Fatto
- Nucleo: archivio, cronologia, ricerca, coda, suggerimenti locali, collegamenti tra passaggi, regole di unione.
- Interfaccia "Linee": note, cattura, nota, ricerca, da rivedere, rete, impostazioni. Italiano, inglese, cinese.
- Android: database, condivisione, OCR, archivio sicuro, widget, scorciatoie, icona. Avvio e condivisione verificati su emulatore.
- Backup, ripristino, esportazione Markdown.
- AI facoltativa (Gemini o servizio compatibile OpenAI), "Chiedi all'archivio", ricerca per significato.
- Server personale facoltativo (Cloudflare gratuito): sincronizzazione, API e MCP con una chiave per agente. Guida in `docs/SERVER.md`.
- Controlli automatici, release firmata pronta (manca la chiave).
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
- Niente. Manca solo ciò che dipende da Andrea: `docs/DA_FARE_ANDREA.md`.

## Mai verificato
- Chiamate vere a Gemini: provate solo con risposte simulate, manca una chiave.
- Pubblicazione del server su Cloudflare: provato solo in locale, con lo stesso motore.
- Telefono Xiaomi vero, Gboard, dettatura, gesti con le dita, widget sulla schermata iniziale.
- Release firmata: la compilazione è provata con una chiave usa e getta, manca quella vera.

## Prossimo passo
- Appena esistono i Secrets della firma, avviare l'azione **Release** e controllare l'APK 0.1.0. Poi correggere ciò che Andrea nota provando l'app sul suo telefono.
