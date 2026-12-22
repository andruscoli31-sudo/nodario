# Stato

## Fatto
- Nucleo: archivio, cronologia, ricerca, coda, suggerimenti locali, collegamenti tra passaggi, regole di unione.
- Interfaccia "Linee": note, cattura, nota, ricerca, da rivedere, rete, impostazioni. Italiano, inglese, cinese.
- Android: database, condivisione, OCR, archivio sicuro, widget, scorciatoie, icona. Avvio e condivisione verificati su emulatore.
- Backup, ripristino, esportazione Markdown.
- AI facoltativa (Gemini o servizio compatibile OpenAI), "Chiedi all'archivio", ricerca per significato.
- Server personale facoltativo (Cloudflare gratuito): sincronizzazione, API e MCP con una chiave per agente. Guida in `docs/SERVER.md`.
- Controlli automatici, release firmata pronta (manca la chiave).

## In corso
- Fase 10, rifinitura: ramo `claude/rifinitura`.

## Da verificare
- Chiamate vere a Gemini: provate solo con risposte simulate, manca una chiave.
- Modello di significato sul telefono: mai scaricato, `huggingface.co` è bloccato nell'ambiente di sviluppo.
- Pubblicazione del server su Cloudflare: provato solo in locale, con lo stesso motore.
- Telefono Xiaomi vero, Gboard, release firmata.

## Prossimo passo
- Pagina di prova dei componenti, accessibilità, revisione visiva completa, misure; poi materiali per il Play Store.
