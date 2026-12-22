# Decisioni

- **Nome e identificativo**: Nodario, `app.nodario.android` (scelta di Andrea). La versione di prova usa `.prova` e convive con quella vera.
- **Gratuita** (richiesta di Andrea): niente servizi a pagamento obbligatori, niente pubblicità, niente acquisti.
- **Capacitor + React** invece di Kotlin: l'interfaccia si può provare e fotografare nell'ambiente di sviluppo; le parti native si provano su emulatore in GitHub Actions.
- **SQLite incluso nell'app** (`androidx.sqlite:sqlite-bundled`) tramite un piccolo plugin nostro: stessa versione con FTS5 su ogni telefono. Scartato SQLite dentro la WebView: Android può cancellarne i dati quando manca spazio.
- **Ricerca**: testo normalizzato senza accenti e caratteri cinesi separati uno per uno; una parola cinese diventa una frase esatta. Così funzionano anche parole di due caratteri, che l'indice a trigrammi non trova.
- **Ogni modifica è un evento** con valore precedente e orologio logico per campo. Lo stesso registro serve a cronologia, annullamento, provenienza e sincronizzazione. Nei conflitti vince l'orologio più alto e l'altra versione resta visibile.
- **Condivisione**: un'attività nativa leggera salva subito in una cartella, senza avviare l'interfaccia. Se il telefono si spegne, il contenuto è già al sicuro.
- **Rete come mappa della metropolitana**, non come grafo a molle: la posizione dipende solo da categoria e ordine di arrivo. Risultato stabile, leggibile e veloce anche con migliaia di note.
- **Suggerimenti senza AI**: parole rare in comune con le note già ordinate. Le correzioni diventano gli esempi successivi.
- **OCR con ML Kit incluso** (latino e cinese): gratuito e sul telefono. Non è open source; è indicato nelle licenze.
- **Fornitore AI**: Gemini per primo, perché ha una fascia gratuita. OpenAI, che Andrea riteneva equivalente, è solo a pagamento.
- **Backup automatico di Android disattivato**: le note non vanno nel cloud di Google senza una scelta esplicita.
- **Avviso di sicurezza noto**: `npm audit` segnala `plist`, usato solo dallo strumento Capacitor per iOS. Non entra nell'app.
- **Chiave AI** solo nell'archivio sicuro del telefono; i messaggi del ponte Capacitor non finiscono nei registri.
- **Note già salvate**: attivando l'AI non partono da sole. Serve un tocco a parte.
- **Ricerca per significato**: se il modello sul telefono è scaricato ha la precedenza, perché è gratuito e non invia nulla. È `multilingual-e5-small`, circa 135 MB, facoltativo.
