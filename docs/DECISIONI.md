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

## Nodario 2, fase 1 (28 dicembre 2026)

**Aspetto**
- **Linee**, con il ripasso a tutto colore: confronto in `docs/nodario2/design/README.md`.
- **Barra**: Oggi, Corsi, +, Note, Cerca. La Rete è un'altra vista delle note e si apre da lì. Nessun numero rosso sulla barra: lo studio non deve sembrare un debito.
- L'accento grave e il punto mediano vengono dal carattere Roboto: in Overpass non occupano spazio, e nel codice l'accento finiva sopra le lettere.

**Studio**
- **Solo ciò che si sceglie.** Una nota diventa materiale di studio quando la persona la mette in un argomento. Una riga con `::` in una nota qualunque resta testo.
- **Ogni domanda ha una nota e un argomento.** Se la nota va nel cestino, o esce dall'argomento, la domanda si ferma e riprende se la nota torna. Se la nota sta anche in un altro argomento, la domanda passa là. Solo l'eliminazione definitiva della nota porta via le domande.
- **Le domande `::` si correggono nella nota**, che resta l'unico originale. Se il testo cambia poco, la domanda conserva la sua memoria.
- **FSRS** con `ts-fsrs`, libreria libera. La memoria si ricalcola dal registro dei giudizi, che non si riscrive: annullare un giudizio, unire due telefoni e ripristinare un backup danno sempre lo stesso risultato.
- **Quantità a piacere**: poche, giuste, tante, e poi ancora. Il numero al giorno (15 di partenza) è una proposta superabile. Gli arretrati non si mostrano: si riparte dalle domande che si ricordano ancora, alternando gli argomenti. Le nuove sono al massimo un terzo.
- **Un solo ritorno in giornata**, dopo 10 minuti, per ciò che non si sapeva. La giornata cambia alle 4 di notte.
- **La tastiera non si apre da sola** durante il ripasso: scrivere è facoltativo.
- **Corso da una categoria**: un argomento per nota, tutte in uno, o nessuna. Le note restano nella categoria.

**Note**
- **Markdown salvato com'è scritto.** L'app lo mostra formattato ma non lo converte: l'originale resta della persona.
- **Il campo di scrittura non si riscrive mai da fuori**, come nel Diario. La barra scrive come farebbe la tastiera, quindi l'annulla del telefono funziona.
- **Una modifica interrotta** si salva mentre si scrive e torna all'avvio successivo. Se intanto la nota è cambiata altrove, vale quella appena scritta e l'altra resta visibile sulla nota, da scegliere.
- **Le immagini su internet non si caricano da sole**: aprire una nota importata non deve avvisare nessuno. L'HTML dentro le note si vede come testo.
- **Formule matematiche** rimandate: la libreria pesa e nessuno le ha chieste.

**Privato**
- Un argomento che contiene solo note private, o ne porta il titolo, non parte verso il server.

**Importazione**
- Le cartelle diventano categorie, e si può dire di no nell'anteprima. Un testo identico è un doppione e resta fuori; uno con lo stesso titolo arriva accanto, senza sostituire nulla.
- Annullare un'importazione manda nel cestino solo ciò che ha portato, comprese le note modificate nel frattempo: si recuperano da lì per 30 giorni.

**Aggiornamento**
- **Copia prima di migrare**: un normale backup, senza password, dentro la memoria dell'app, senza ricopiare gli allegati. Se non riesce, per esempio per poco spazio, si prosegue: la migrazione aggiunge tabelle e non tocca quelle esistenti.

## Nodario 2, fase 2 (28 dicembre 2026)

**Domande**
- **Cinque tipi, e l'aperta resta la prima.** Richiamare a mente vale più che riconoscere: la scelta è consigliata solo per distinguere cose simili, e la risposta breve corregge gli errori di battitura con un «Quasi».
- **L'app propone il giudizio, la persona decide.** Nessun voto parte da solo.
- **Nessuna migrazione**: tutto sta nelle colonne già previste. Domanda e risposta restano testo leggibile, così un telefono non aggiornato continua a funzionare.

**Esame**
- Soluzioni solo alla fine. Il tempo continua anche con l'app chiusa, come in un esame vero; quando finisce, si consegna da solo.
- Le domande aperte le corregge la persona: sbagliata, a metà, giusta.
- Le risposte valgono anche per il ripasso: ciò che si sbaglia torna presto.

**Progressi e promemoria**
- **Niente serie di giorni da non spezzare**: la percentuale ricordata dice di più e non fa sentire in colpa. Conta solo le risposte date ad almeno un giorno di distanza.
- **Difficile non vuol dire colpa**: l'app consiglia di riscrivere la domanda. «Va bene così» la toglie dall'elenco finché non la si dimentica di nuovo.
- **Promemoria spento in partenza**, uno al giorno al massimo, mai dopo aver studiato. Dopo una settimana senza aprire l'app diventa raro, poi tace. È separato da quelli del Diario e usa un orario non esatto, che non chiede permessi speciali.

**Carte**
- **Anki si legge direttamente**, senza librerie pesanti: un lettore SQLite scritto apposta e `fzstd` per i mazzi nuovi. Ogni mazzo diventa un argomento con una nota che ne raccoglie le carte. I suoni restano fuori.
- L'esportazione per Anki è un file di testo, che Anki apre con Importa. La tabella si rilegge in Nodario con tutti i tipi.
- **Le note private non escono** con le carte: l'app dice quante domande sono rimaste fuori.
- **Annullare un'importazione** lascia le domande che la persona ha scritto da sé su quelle note.
- Un mazzo può essere scritto male, o apposta per bloccare: ci sono limiti a memoria, righe e dimensioni, e un file sospetto viene rifiutato prima di salvare qualcosa.

## Nodario 2, fase 3 (28 dicembre 2026)

**Scelte di Andrea**
- Per un argomento vuoto l'AI scrive una nota breve, circa una pagina, con definizioni ed esempi.
- Le domande approvate entrano subito nel ripasso. L'etichetta «AI, da verificare» resta finché la persona non la toglie.

**Lacune**
- **Poche**: nel corso se ne vedono tre, una per argomento, la più importante. Le altre stanno in «Che cosa manca». Quelle da rifinire sono riunite per tipo.
- Una lacuna ignorata non torna da sola. Le note private non contano come lacune da colmare con un'AI: l'app consiglia di scrivere le domande a mano.

**Ponte**
- **Copia e incolla è la strada principale**, non il ripiego: funziona con qualsiasi AI, gratis. La chiave aggiunge solo «Fallo qui», con la stessa anteprima.
- **Una risposta sbagliata a metà salva la metà giusta.** Ogni elemento si controlla da solo, e la richiesta di correzione riguarda solo ciò che non andava.
- **Una citazione che non si trova non blocca**, ma si vede: la domanda resta legata alla nota, senza passaggio.
- **I doppioni partono spenti**, le somiglianze si segnalano soltanto.
- **Annulla tutto** rimette le proposte in attesa. Una nota arrivata su cui la persona ha già lavorato resta.
- **Una correzione accettata cambia il voto** aggiungendone uno nuovo; annullarla riporta quello di prima.
- Una domanda proposta da un agente su una nota fuori dai corsi chiede in quale argomento metterla.
- Gli appunti del telefono si leggono solo quando si tocca «Incolla la risposta».
- Il tutor non salva la conversazione: ciò che vale la pena di tenere diventa una nota o una domanda.

## Nodario 2, fase 4 (28 dicembre 2026)

**Laboratorio**
- **Un posto solo**, dentro Corsi e dentro ogni corso: la barra in basso resta com'è. In Oggi si vede solo il prossimo passo di un progetto.
- **Il codice di una nota si prova senza toccare la nota.** Guardare non lascia traccia; se si cambia qualcosa, la versione cambiata si salva nel laboratorio.
- **Python sta dentro l'app** (Pyodide). L'APK cresce di qualche megabyte, ma funziona dal primo momento e senza rete. NumPy si scarica solo su richiesta, con il controllo dell'impronta. Le altre librerie non ci sono: l'app lo dice.
- **Dieci secondi al massimo** per ogni esecuzione, poi si ferma. Nella sessione vale lo stesso limite.

**Sicurezza**
- **Due pareti**: un riquadro senza origine e un lavoratore separato, con la rete chiusa da entrambe le parti. Il codice non vede note, chiavi, file né Android. Vale per il codice della persona e per quello di un'AI: tutto è un dato.
- **Gli strumenti sono pagine chiuse.** Salvano fino a un limite nella propria memoria e nient'altro. Chi vuole dati dalla rete resta fuori: è il prezzo per poter incollare codice scritto da altri.

**Domande di codice**
- **L'app esegue, la persona giudica.** Le prove propongono il voto, non lo impongono. Se il motore non parte, si risponde come a una domanda aperta.
- **Una soluzione che non supera le sue prove** non entra da sola: arriva spenta, con il motivo.
- «Stampa invece di restituire» ha un messaggio suo: è lo sbaglio più comune di chi comincia.

**Simulatori**
- **Prima si prevede, poi si guarda.** Le previsioni si contano senza voti e non entrano nel ripasso.
- Sono disegnati per l'app e sempre gli stessi: per tutto il resto ci sono gli strumenti su misura.

**Progetti**
- **Pochi passi, uno alla volta**, ognuno con come capire se è riuscito. Nessuna scadenza.
- Alla fine «Che cosa ho imparato» diventa una nota, ed è quella che si ripassa.
