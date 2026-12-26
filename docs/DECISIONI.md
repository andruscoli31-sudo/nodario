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
- **Server che non interpreta**: conserva le modifiche in ordine e le riconsegna; l'unione la fanno i telefoni, con le stesse regole di sempre.
- **Allegati nel database** (330 MB) e non in R2: il piano gratuito dei Worker basta così, senza un altro servizio da attivare. Il codice usa R2 se viene collegato.
- **Note rese private**: spariscono dal server, che ricorda solo il loro identificativo per non farsele rimandare da un altro telefono.
- **Agenti**: il server guarda i permessi a ogni richiesta; il telefono scarta comunque ogni modifica di un agente che non sia una nota nuova, un tag o una proposta.
- **Pubblicazione del server** con un'azione di GitHub avviata a mano: è l'unica strada percorribile da telefono senza un PC.
- **Ricerca**: prima le parole intere, poi quelle che iniziano così; chi scrive un accento trova prima le parole accentate.
- **APK solo per processori ARM** (tutti i telefoni in commercio): 29 MB. La versione per l'emulatore si compila a parte.
- **Prove dentro Android** collegandosi alla pagina dell'app nella versione di prova; nella versione definitiva quell'accesso è chiuso.

## Diario 6 dentro Nodario (26 dicembre 2026)

**Struttura**
- **Due app, una sola APK**: due attività Android con icona, finestra, archivio, foto e chiavi separati. Così una non può rompere l'altra. Nelle impostazioni del telefono restano una voce sola, «Nodario».
- **Il Diario resta in Preact**, compilato a parte, accanto a Nodario in React. Riscriverlo avrebbe messo a rischio funzioni già provate, per esempio la correzione automatica di Gboard.
- **Tolti** l'uso come sito installabile e la lettura diretta dei dati della versione 4: nell'app Android non servono. Resta l'importazione dei suoi file.
- **Archivio** in SQLite (`diario.db`), mai nella WebView, che Android può svuotare.
- **Backup** in `Documenti/Diario 6`: non si mescolano con quelli del vecchio Diario.
- **Importazione**: si riprendono anche le preferenze, tranne PIN, blocco delle schermate e colori del sistema, che vanno scelti di nuovo.
- **Permesso della fotocamera non dichiarato**: Android lascia scattare con l'app del telefono; dichiararlo l'avrebbe tolto a Nodario.

**Aspetto**
- **Almanacco**, scelto tra tre direzioni: confronto in `docs/diario/design/README.md`. Ogni mese ha la sua tinta; il mattone resta solo per «Scrivi», il giallo per ciò che aspetta una risposta.
- Gli impegni nella vista a orari possono essere più bassi di 44 px, perché l'altezza è la durata. L'elenco settimanale apre gli stessi impegni con righe piene.

**Servizio**
- **Un solo server**, quello di Nodario. Impegni e categorie sono leggibili, perché servono alle AI. Tutto il resto parte cifrato con una chiave che il server non conosce, contenuta nel codice di recupero.
- **Sincronizzazione**: ogni voce ha una versione; se due telefoni la cambiano, il telefono unisce campo per campo e, quando non si può, tiene la più recente e mostra l'altra. Un'eliminazione vince su una modifica, ma la versione persa si può ripristinare.
- **Foto** solo se richiesto. Un calendario esterno oltre 1,4 MB resta sul telefono.
- **Proposte**: righe a parte, mai impegni. Si decide anche senza rete. Se su due telefoni una proposta viene accettata e rifiutata, vince l'accettazione. Le rifiutate restano 60 giorni.
- **Permessi del Diario separati**: le chiavi esistenti non li ottengono.
- **Niente OAuth**: Claude accetta una chiave nell'intestazione o nell'indirizzo; ChatGPT accetta l'indirizzo con la chiave, ma solo nei piani Business, Enterprise ed Edu. Per gli altri c'è «Incolla la risposta di un'AI».
- **Avviso delle proposte** con un controllo circa ogni ora: chiede al server solo quante sono. Un avviso immediato avrebbe richiesto un servizio di Google.

**Tra le due app**
- Ognuna legge dall'altra solo il minimo e non scrive mai nel suo archivio. Una nota nuova creata dal Diario passa dalla stessa cartella delle condivisioni.
- Con il PIN attivo il Diario non mostra nulla in Nodario né nei widget, nemmeno i nomi dei contatori.
- Una nota diventata privata o eliminata compare nel Diario come «Nota privata o eliminata».
- **Promemoria su Android**: nella 5.1.0 non venivano programmati (il componente delle notifiche era atteso come una promessa). Corretto e provato dentro l'emulatore. Senza il permesso «Sveglie e promemoria» arrivano lo stesso, con qualche minuto di tolleranza.
