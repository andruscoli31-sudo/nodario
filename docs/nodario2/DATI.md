# Dati dello studio

Le tabelle con cronologia passano da `Store.mutate`: autore, valore precedente e orologio per ogni campo. Si sincronizzano e stanno nel backup. Le altre si ricalcolano e si possono svuotare.

| Tabella | Che cosa contiene | Cronologia |
| --- | --- | --- |
| `courses` | nome, obiettivo, colore, icona, categoria di partenza, archiviato, `exam_at` | sì |
| `topics` | gli argomenti di un corso, in ordine | sì |
| `topic_notes` | quali note stanno in quale argomento | sì |
| `questions` | domanda e risposta, nota, argomento, `kind`, `extra`, `origin` (a mano o `::`), ancora al passaggio, `stale`, `suspended` | sì |
| `reviews` | un giudizio: voto da 1 a 4, risposta scritta, tempo, `mode`. Non si riscrive; se annullato porta una data | sì |
| `memory` | quando torna ogni domanda, secondo FSRS. Nasce da `reviews` | no |
| `dirty_questions` | domande con la memoria da ricalcolare | no |
| `names`, `mentions` | titoli delle note e `[[collegamenti]]` scritti nel testo | no |

Una domanda si studia solo se sono vivi la nota, l'argomento, il corso e il legame tra nota e argomento.

Un corso o un argomento eliminato porta una data e si recupera; ciò che contiene resta al suo posto.

## Fase 2: nessuna tabella nuova
- **Tipi**: `kind` vale `open`, `short`, `cloze`, `choice`, `order`. I dettagli stanno in `extra`: `note` (spiegazione), `accept` (altre risposte valide), `text` (frase con gli spazi `{{…}}`), `wrong` (opzioni sbagliate), `steps` (passi). `prompt` e `answer` restano sempre leggibili da soli: un telefono con la 0.3.0 mostra la domanda come aperta. Se testo e dettagli non combaciano, vale il testo.
- **Esame**: ogni risposta è un giudizio con `mode` `exam:<id>`. Il risultato si ricalcola da lì. L'esame in corso è nell'impostazione `exam_draft`, solo su quel telefono.
- **Progressi e domande difficili** si contano da `reviews` e `memory`. Difficile: almeno 3 dimenticanze nelle ultime 8 risposte. «Va bene così» sta nell'impostazione `calm`, fuori dalla domanda, che non cambia.
- **Ripassi importati**: `mode` `import`. Servono alla memoria e non contano nei progressi.
- **Promemoria**: impostazione `remind`, solo di quel telefono; gli orari pronti stanno nelle preferenze Android `promemoria`.

## Fase 3: migrazione 4
- **`requests`**: una richiesta all'AI. `kind` vale `gaps`, `explain`, `check`, `grade`; `status` vale `open`, `done`, `closed`; `payload` tiene lacune, scelte, giri con i codici brevi, elementi non leggibili, testo di «Spiegalo tu». Ha cronologia, sincronizzazione e backup.
- **`suggestions.request_id`**: le proposte nate da una richiesta. Tipi in più: `topic`, `study_note`, `question`, `explain`, `remark`, `grade`, `feedback`. Non passano da «Da smistare»: hanno la loro schermata.
- **`questions.verify`**: 1 se la domanda viene da un'AI e non è ancora stata controllata, 2 se da un'AI viene solo la spiegazione. Anche `notes.verify` vale 1 per una nota scritta da un'AI, con `source_app` `ai`.
- **Identificativi**: `at-`, `an-`, `aq-`, `ag-` seguiti dalla proposta, per argomento, nota, domanda e voto. Così accettare due volte non crea doppioni, nemmeno da due telefoni.
- Osservazioni, correzioni e pareri restano proposte accettate: la nota e la risposta data non cambiano. Una correzione accettata aggiunge un giudizio nuovo e segna annullato il precedente.
- **Risposta**: un blocco JSON `nodario/studio@1`, letto da `reply.ts`. I codici (`A1`, `N1`, `NA1`, `D1`, `R1`) valgono solo dentro la richiesta.
- **Lacune**: si ricalcolano ogni volta in `gaps.ts`. Quelle ignorate stanno nelle impostazioni.
- **Privato**: una richiesta che tocca note private non parte verso il server, e nemmeno le sue proposte.

## Fase 4: migrazione 5
- **`labs`**: ciò che si costruisce nel laboratorio. `kind` vale `code`, `tool` (una pagina HTML), `project`; `lang`, `body`, corso e argomento, `from_note` (la nota da cui viene il codice), `extra` (dati in ingresso, richiesta fatta all'AI, passo del progetto), `verify`. Cronologia, sincronizzazione, backup ed esportazione.
- **`lab_steps`**: i passi di un progetto, con come capire se è riuscito, appunti e data di fine.
- **Domande di codice**: `kind` `code`. `answer` è la soluzione in un blocco di codice, sempre leggibile; `extra` tiene `lang`, `tests` (`run` e `want`), `setup`, `start`. Un telefono con la 0.5.0 la mostra come aperta.
- **Progetti dall'AI**: richiesta con `kind` `project`, proposta di tipo `project`. Una domanda di codice proposta si esegue prima di mostrarla: se la soluzione non supera le sue prove parte spenta.
- **Impostazioni**: `sims` conta le previsioni nei simulatori, `tool:<id>` è la memoria di uno strumento.
- **Privato**: un lavoro legato a un corso o a una nota privati non parte verso il server, e il codice di un passo segue il suo progetto. Se la nota privata si elimina per sempre, il codice nato da lei porta `extra.hidden`.
- **NumPy** sta nella cache della pagina, non nell'archivio: se manca si riscarica.

## Il laboratorio, dall'esterno all'interno
`run.ts` manda il codice a `box.html`, un iframe `sandbox="allow-scripts"` senza origine e con la rete chiusa, che lo passa a un lavoratore per linguaggio (`js`, `py`, `sql`). Dopo dieci secondi il lavoratore si butta e se ne fa uno nuovo. Le pagine HTML passano da `page.ts`, che aggiunge regole, aspetto e un freno ai cicli infiniti; con l'app parlano solo per salvare la propria memoria e mostrare un avviso, sempre preceduto da «La pagina dice». Non possono contenere altri riquadri, che riavrebbero WebRTC. Il freno copre gli script scritti nella pagina e gli attributi come `onclick`; uno script costruito mentre la pagina gira può ancora bloccare l'app finché non la si chiude: alla riapertura si parte da Oggi. Il codice può falsificare l'esito delle proprie prove: inganna solo chi lo ha scritto. Su Android `MainActivity` blocca gli indirizzi aperti dai riquadri.

## Il posto delle fasi successive

| Fase | Dove va |
| --- | --- |
| 5 | Prerequisiti: collegamenti tra argomenti, in una tabella nuova |
| 6 | Nessun dato nuovo previsto |

Le migrazioni si aggiungono in fondo a `packages/core/src/schema.ts`.
