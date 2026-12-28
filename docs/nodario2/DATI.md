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

## Il posto delle fasi successive

| Fase | Dove va |
| --- | --- |
| 2 | Tipi di domanda in `kind`, dettagli in `extra` (JSON). Esame: `mode` in `reviews` e `exam_at` in `courses`. Progressi: si contano da `reviews`. Carte difficili: `lapses` in `memory` |
| 3 | Domande proposte in `suggestions`, mai in `questions` senza un sì. Correzione della risposta in `derived` |
| 4 | Esercizi di codice come `kind`, con prove e linguaggio in `extra` |
| 5 | Prerequisiti: collegamenti tra argomenti, in una tabella nuova |
| 6 | Nessun dato nuovo previsto |

Le migrazioni si aggiungono in fondo a `packages/core/src/schema.ts`.
