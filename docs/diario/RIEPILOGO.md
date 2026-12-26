# Diario 6 dentro Nodario: riepilogo

Due app separate, **Nodario** e **Diario**, in un solo file da installare. Funzionano senza rete, senza account e senza server. Un server gratuito, facoltativo, serve a usare il Diario su più telefoni e a ricevere proposte dalle AI.

- [Schermate](schermate/README.md)
- [Tutorial passo per passo](TUTORIAL.md)
- [Cose da fare](../DA_FARE_ANDREA.md)
- [Decisioni prese](../DECISIONI.md) e [scelta dell'aspetto](design/README.md)

## Che cosa c'è di nuovo

- **Aspetto «Almanacco»**: il foglio da strappare resta, con una tinta diversa per ogni mese. La settimana mostra i titoli per intero.
- **Proposte**: un'AI legge le email con i suoi strumenti e propone impegni. Li accetti, li modifichi o li rifiuti. Quello che non è scritto nella fonte compare come «Da verificare», mai inventato.
- **Senza server**: si può incollare la risposta di qualsiasi AI.
- **Nodario e Diario collegati**: una nota per un impegno, un impegno da una nota, note nella ricerca del Diario.
- **Più telefoni**: note, umore, sogni, luoghi e foto partono cifrati. Il server legge solo gli impegni e le categorie.
- **Widget** ridisegnati, più quello delle proposte.

## Le funzioni della 5.1.0

| Funzione | C'è | Prova automatica |
| --- | --- | --- |
| Foglio del giorno, note, #hashtag, ricerca | Sì | `v5.spec`, `search.test` |
| Sogni, riflessioni, cosa ho imparato, domande personali | Sì | `import510.spec`, `sections.spec`, `sections.test` |
| Umore a cinque colori con simboli, meteo | Sì | `v5.spec`, `a11y.spec`, `contrast.test` |
| Impegni, categorie, ricorrenze ed eccezioni | Sì | `v5.spec`, `model.test` |
| 48 tinte, colori personali, sei motivi | Sì | `colors.spec`, `colors.test` |
| Inserimento rapido a parole | Sì | `keyboard.spec`, `model.test` |
| Calendari esterni, file e indirizzi | Sì | `extcal.spec`, `extcal.test` |
| Quattro tipi di notifiche | Sì | `notifications.spec`, `reminders.test`, promemoria vero nell'emulatore |
| Contatori − e + | Sì | `counters.spec`, `counters.test`, `WidgetTest` |
| Conto alla rovescia | Sì | `import510.spec`, schermate |
| Canzone del giorno | Sì | `song.spec`, `song.test` |
| Ricordi | Sì | `memories.spec`, `memories.test` |
| Foto | Sì | `import510.spec`, emulatore |
| Luoghi sulla mappa | Sì | `import510.spec` per i dati; la mappa vera chiede la rete e non ha una prova automatica |
| Statistiche, resoconto annuale | Sì | `counters.spec` per le statistiche; il resoconto è guardato nelle schermate |
| Ordine e visibilità delle sezioni | Sì | `sections.spec`, `sections.test` |
| PIN, cifratura | Sì | `v5.spec`, `storage.test` |
| Impronta | Sì | solo compilata: serve un dito vero |
| Backup ZIP e cifrato | Sì | `v5.spec`, `import510.spec` |
| Italiano e inglese | Sì | il controllo dei tipi obbliga ad avere ogni testo in entrambe |
| Correzione automatica e dettatura (B-01) | Sì | `keyboard.spec`, `keyboard.test`; la tastiera Gboard vera no |

Tolti solo l'uso come sito installabile e la lettura diretta della versione 4, che nell'app non servono.

## Che cosa è stato provato, e dove

@@PROVE@@

## Che cosa non è stato provato

- Nessuna prova su un telefono Xiaomi vero: avvio automatico, risparmio batteria, Gboard, dettatura, impronta, fotocamera, gesti con le dita, widget sulla schermata iniziale di HyperOS.
- Il server non è mai stato pubblicato su Cloudflare: gira in locale con lo stesso motore.
- Claude e ChatGPT non sono stati collegati con account veri. Il percorso è provato con un programma che usa lo stesso linguaggio (MCP). I passi e i limiti dei piani vengono dalle guide ufficiali lette il 25 dicembre 2026.
- La lettura delle tue email: la fa l'AI con i suoi strumenti, fuori dal Diario.
- I dati veri: l'importazione è provata con archivi inventati, prodotti dal codice della 5.1.0. Per questo il vecchio Diario va tenuto finché non hai controllato.

## Limiti da conoscere

- L'avviso delle proposte controlla circa una volta all'ora: può arrivare in ritardo.
- ChatGPT scrive nel Diario solo con i piani Business, Enterprise ed Edu.
- Nelle impostazioni del telefono le due app hanno una voce sola, «Nodario»: permessi e disinstallazione valgono per entrambe.
- Chi perde il codice di recupero non può riaprire dal server ciò che è cifrato. Sul telefono resta tutto.
