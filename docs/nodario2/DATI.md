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

## Il posto delle fasi successive

| Fase | Dove va |
| --- | --- |
| 3 | Domande proposte in `suggestions`, mai in `questions` senza un sì. Correzione della risposta in `derived` |
| 4 | Esercizi di codice come `kind`, con prove e linguaggio in `extra` |
| 5 | Prerequisiti: collegamenti tra argomenti, in una tabella nuova |
| 6 | Nessun dato nuovo previsto |

Le migrazioni si aggiungono in fondo a `packages/core/src/schema.ts`.
