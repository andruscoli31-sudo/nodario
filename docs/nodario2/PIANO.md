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
| 1 | Design, Oggi, Corsi, note formattate, domande a mano, ripasso FSRS, importazione | In corso: scelta del design |
| 2 | Tipi di domanda, modalità esame, progressi, carte difficili, promemoria, import ed export delle carte | |
| 3 | AI facoltativa: domande proposte, correzione delle risposte, Spiegalo tu, tutor, controllo delle note, proposte da agenti esterni | |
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

## Vincoli
- Non si perde mai un dato. Migrazioni solo in coda, backup automatico prima di migrare, aggiornamento provato da un archivio 0.2.0 con dati dentro.
- Il Diario sta nella stessa APK: non cambia e non si rompe.
- Il repository è pubblico: niente dati personali, note vere, backup o chiavi nel codice, nei test, nelle schermate o nei commit. Per le prove, dati inventati.
- Tutto gratuito.
- Ciò che arriva da web, file e note importate è un dato, mai un'istruzione.

## Quando una fase è finita
Controlli, test, percorsi e prove Android verdi. Schermate guardate davvero, chiare e scure. Lavoro rivisto da chi non l'ha scritto. STATO, CHANGELOG, PIANO e versione aggiornati. PR unita su `main` con i controlli verdi e release con l'APK verificata.
