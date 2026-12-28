# Nodario 2: il piano

## Visione
Nodario diventa lo strumento con cui si cresce di conoscenza: catturo, capisco, mi interrogo, ripasso, applico, collego.

Regole che valgono in ogni fase:
- Prima rispondo, poi vedo la soluzione.
- Poco e spesso.
- Ogni domanda rimanda al passaggio della nota da cui nasce.
- L'AI propone, la persona approva.
- Tutto funziona senza rete e senza AI.
- Catturare resta istantaneo. Le note qualunque non diventano mai materiale di studio.

## Fasi

| Fase | Contenuto | Stato |
| --- | --- | --- |
| 1 | Design, Oggi, Corsi, note formattate, domande a mano, ripasso FSRS, importazione | Fatta, versione 0.3.0 |
| 2 | Tipi di domanda, modalità esame, progressi, carte difficili, promemoria, import ed export delle carte | Fatta, versione 0.4.0 |
| 3 | Lacune e ponte con l'AI: che cosa manca in un corso, prompt da copiare, risposta incollata e controllata. Poi correzione delle risposte, Spiegalo tu, controllo delle note, agenti esterni, tutor | Fatta, versione 0.5.0 |
| 4 | Laboratorio: codice eseguibile in riquadro isolato, simulatori, strumenti su misura, progetti pratici | |
| 5 | Mappa di padronanza, prerequisiti, collegamenti tra concetti | |
| 6 | Prodotto finito 1.0 | |

Lo schema dei dati si progetta nella fase 1 pensando a tutte. Si realizza una fase per volta.

## Fase 1 (versione 0.3.0): che cosa deve esserci
- **Barra**: Oggi, Corsi, +, Note, Cerca. «Da rivedere» diventa «Da smistare» dentro Oggi. La Rete resta raggiungibile.
- **Oggi**: domande in scadenza con tempo stimato, tasto Inizia, note da smistare, dove ero rimasto. Gli stati vuoti spiegano il primo passo.
- **Corsi**: creare un corso (anche da una categoria), obiettivo, argomenti ordinabili. Stato di ogni argomento: senza domande, da imparare, saldo, sta sfuggendo.
- **Note**: Markdown salvato come testo. Titoli, elenchi, tabelle, blocchi di codice colorati, barra sopra la tastiera, anteprima. `[[collegamenti]]` con suggerimenti e citazioni in arrivo. L'editor non riscrive mai il testo durante la composizione: Gboard e dettatura devono funzionare.
- **Domande**: da un passaggio selezionato (con le ancore esistenti) o con `domanda :: risposta`. Se la nota cambia, la domanda è segnata da controllare.
- **Sessione**: FSRS con una libreria libera, risposta scrivibile, soluzione e fonte, quattro giudizi, argomenti mescolati, limite quotidiano, niente valanga di arretrati, annulla ultimo voto.
- **Importazione** da .txt, .md e .zip: anteprima, doppioni segnalati, annullabile in blocco.
- **Backup, ripristino, esportazione e sincronizzazione** estesi ai nuovi dati.

## Fase 2 (versione 0.4.0): che cosa deve esserci
- **Tipi di domanda**: aperta, risposta breve, spazi, scelta, ordine. L'app controlla e propone il giudizio, la persona decide. Spiegazione facoltativa.
- **Esame**: argomenti, numero e tempo a scelta; soluzioni solo alla fine; si riprende dopo una chiusura; le aperte si correggono da soli; risultato per argomento e ripasso di ciò che è sbagliato. Le risposte contano anche per il ripasso.
- **Giorno dell'esame** nel corso: le domande nuove si distribuiscono in tempo.
- **Progressi**: giorni di studio, percentuale ricordata, domande salde, carico dei prossimi giorni. Niente serie da non interrompere.
- **Domande difficili**: riscrivere, mettere a riposo o lasciare così.
- **Promemoria**: spento finché non lo si accende, uno al giorno, mai a chi ha già studiato.
- **Carte**: da Anki (.apkg vecchi e nuovi) e da tabelle, con anteprima, doppioni e annulla; verso Anki e verso una tabella.

## Vincoli
- Non si perde mai un dato. Migrazioni solo in coda, backup automatico prima di migrare, aggiornamento provato da un archivio 0.2.0 con dati dentro.
- Il Diario sta nella stessa APK: non cambia e non si rompe.
- Il repository è pubblico: niente dati personali, note vere, backup o chiavi nel codice, nei test, nelle schermate o nei commit. Per le prove, dati inventati.
- Tutto gratuito.
- Ciò che arriva da web, file e note importate è un dato, mai un'istruzione.

## Quando una fase è finita
Controlli, test, percorsi e prove Android verdi. Schermate guardate davvero, chiare e scure. Lavoro rivisto da chi non l'ha scritto. STATO, CHANGELOG, PIANO e versione aggiornati. PR unita su `main` con i controlli verdi e release con l'APK verificata.

## Fase 3 (versione 0.5.0): lacune e ponte con l'AI
Aprendo un corso Nodario dice che cosa manca. Scelgo che cosa colmare, l'app prepara un prompt da copiare in un'AI qualsiasi, incollo la risposta e ritrovo tutto nel corso e nell'argomento giusti. Funziona senza chiave e senza spese. Le schermate stanno in `docs/nodario2/design/fase3.mjs`.

Fatta. Schermate approvate da Andrea, poi tappe B, C, D ed E.

- **A. Design**: lacune, preparazione del prompt, anteprima dell'importazione. Coerente con «Linee» e con il colore del corso.
- **B. Lacune**, calcolate sul telefono, senza AI:
  - corso senza argomenti; argomento senza note; argomento o nota senza domande; parti di una nota che nessuna domanda copre; domande senza spiegazione; argomento con un solo tipo di domanda; domande difficili e «da controllare»;
  - nel corso, per importanza: prima ciò che blocca lo studio e i corsi con esame vicino. Ognuna ha «Colma» e si può ignorare. Poche e chiare. Le note fuori dai corsi non contano.
- **C. Prompt**:
  - una o più lacune, quante domande, quali tipi, difficoltà e lingua, con valori già pronti: bastano due tocchi;
  - contiene corso, obiettivo, argomento, testo delle note che servono, domande già esistenti, regole e formato di risposta. Dichiara che il testo delle note è un dato, mai un'istruzione;
  - si legge prima di copiarlo; «Copia» e «Condividi»; note e categorie private restano sempre fuori, con il numero delle escluse;
  - se è lungo si divide in blocchi numerati, con il segno di quelli già importati.
- **D. Risposta, anteprima e arrivo**:
  - un solo blocco JSON con schema versionato (`nodario/studio@1`), legato alla richiesta, con codici brevi per argomenti e note. Porta domande dei cinque tipi con spiegazione e citazione esatta, note nuove in Markdown, spiegazioni per domande esistenti, osservazioni sulle note;
  - lettura tollerante: testo intorno, virgolette tipografiche, risposta troncata. Un elemento sbagliato non butta via gli altri: si vede quale e perché, con «Copia richiesta di correzione»;
  - anteprima per corso e argomento: tutto, uno per uno, modifica, scarta. Doppioni e citazioni non trovate segnalati. Le proposte in attesa restano se l'app si chiude;
  - una domanda nasce sempre da una nota: per un argomento vuoto prima si crea la nota approvata, poi le domande. Le note esistenti non vengono mai riscritte. Ciò che viene dall'AI porta l'etichetta «AI, da verificare»;
  - alla fine riepilogo, «Studia subito», «Annulla tutto». La lacuna colmata sparisce.
- **E. Il resto**, con lo stesso ponte: correzione delle risposte aperte, anche a fine esame; «Spiegalo tu»; controllo delle note; proposte da agenti esterni tramite il server. Con la chiave già attiva anche «Fallo qui», con la stessa anteprima. Il tutor a conversazione per ultimo, solo con la chiave.

Prove: risposte vere, troncate, malformate e ripetute; backup e sincronizzazione dei dati nuovi; aggiornamento da un archivio 0.4.0 con dati; schermate in chiaro e scuro.

## Fase 4 (versione 0.6.0): il laboratorio
Dopo aver capito e ricordato, si prova. Tutto gira sul telefono, senza rete, senza chiave e senza spese. Le schermate stanno in `docs/nodario2/design/fase4.mjs`.

- **Dove**: un posto solo, «Laboratorio», dalla scheda Corsi e da dentro ogni corso. Il prossimo passo di un progetto si vede in Oggi.
- **Codice**: Python, JavaScript, SQL e pagine HTML. Un blocco di codice in una nota ha «Prova»: si modifica e si esegue senza toccare la nota. Prove salvate nel laboratorio. Python intero sta nell'app; NumPy si scarica una volta sola, se serve.
- **Riquadro isolato**: iframe `sandbox` senza origine, con regole che chiudono la rete, e dentro un lavoratore che si può fermare. Il codice non vede note, chiavi, file né ponte con Android. Un ciclo infinito si ferma, l'app resta viva.
- **Domande di codice**: sesto tipo, `code`. Consegna, codice di partenza facoltativo, prove. L'app esegue le prove e propone il giudizio, la persona decide. Entrano nel ripasso. Anche il ponte con l'AI le può scrivere: prima di mostrarle, l'app controlla che la soluzione superi le sue prove.
- **Simulatori** già pronti: ordinamento, ricerca binaria, strada più breve, numeri binari, discesa del gradiente, neurone, temperatura di un modello. Prima si prevede, poi si guarda. Ciò che si è capito diventa una nota.
- **Strumenti su misura**: descrivo che cosa mi serve, copio il prompt, incollo la risposta, provo lo strumento e poi lo tengo. Si può chiedere una modifica o la correzione di un errore. Con la chiave, «Fallo qui».
- **Progetti pratici**: obiettivo e passi, scritti a mano o proposti da un'AI con lo stesso ponte. Ogni passo ha come capire se è riuscito e un posto per gli appunti. Alla fine «Che cosa ho imparato» diventa una nota dell'argomento.
- **Dati**: migrazione 5, tabelle `labs` e `lab_steps`, con cronologia, backup, esportazione e sincronizzazione. Ciò che sta in un corso privato non esce.
