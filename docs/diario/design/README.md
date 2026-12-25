# Design del Diario 6

Tre direzioni, disegnate sulle stesse tre schermate (Oggi, Programma, Proposte) con gli stessi dati inventati.
Si rifanno con `node docs/diario/design/direzioni.mjs <cartella>`.

| | A. Almanacco | B. Due inchiostri | C. Parete |
|---|---|---|---|
| Idea | Il calendario da parete a fogli: banda del colore del mese, blocco di fogli, angolo che si solleva | Manifesto a due colori sovrapposti, linea del giorno da metropolitana | Mattonelle colorate, una per ogni cosa della giornata |
| Il foglio da strappare resta protagonista (peso 3) | 5: è un vero foglio, con la perforazione e l'angolo | 3: c'è il numero, manca l'oggetto | 2: diventa una mattonella fra tante |
| La settimana si legge su un telefono (3) | 5: una riga per giorno, titoli interi, tutti e sette i giorni in vista | 4: chiara ma i giorni si confondono tra le ore | 3: due colonne, l'ordine si perde |
| Parente di Nodario ma subito distinguibile (2) | 5: stesso carattere, colori e forme diversi | 2: linea, blu e rosso sono già di Nodario | 4 |
| Colore piacevole, poco beige (2) | 5: cambia con il mese | 4 | 4: tanto colore, stanca nell'uso quotidiano e copre quello delle categorie |
| Proposte: si decide senza errori (3) | 5: data come un biglietto, tre azioni con il nome | 4 | 2: una alla volta, niente confronto né scelta multipla |
| Regge testi lunghi, schermo scuro, caratteri grandi (2) | 4 | 3: la fusione dei due inchiostri non esiste al buio | 3 |
| **Totale su 75** | **73** | **51** | **43** |

**Scelta: A, Almanacco.** Correzioni rispetto al bozzetto, da portare nell'app:

- «Rifiuta» ha la parola, non solo la croce: è un'azione importante.
- L'orario incerto è scritto sotto il titolo («Orario da verificare»), mai nascosto.
- Il colore della banda cambia con il mese (dodici tinte, tutte con testo bianco leggibile). Chi preferisce un colore fisso trova i sei motivi di prima.
- Mattone per la sola azione «Scrivi», giallo per ciò che aspetta una decisione. Gli altri colori sono delle categorie.
- La griglia a ore resta come terza vista, per vedere i buchi della giornata.

Le schermate dell'app finita, in chiaro e in scuro, sono in [`../schermate`](../schermate).
