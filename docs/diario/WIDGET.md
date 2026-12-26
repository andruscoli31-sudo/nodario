# Widget del Diario

Contratto tra la pagina (TypeScript) e i widget (Java, `RemoteViews`). Chi cambia un lato cambia anche l'altro e questo file.

- **Ad app chiusa** i widget non aprono l'archivio: leggono ciò che il Diario ha scritto prima nelle preferenze `diario_native`, chiave `w2_payload`.
- **Niente rete.** L'unico controllo periodico è `ProposalWorker`, che chiede al server solo quante proposte aspettano, circa una volta all'ora.
- **Con il PIN attivo** la pagina non scrive alcun contenuto: niente impegni, nomi di contatori o titoli di proposte. Resta il numero delle proposte.
- **A mezzanotte** un allarme non esatto li ridisegna. L'agenda copre 14 giorni; i valori dei contatori ripartono da zero.

| Widget | Classe | Misura iniziale | Contenuto | Tocco |
|---|---|---|---|---|
| Agenda | `AgendaWidget` | 4 x 2 | Foglio di oggi con la tinta del mese, impegni con il loro colore, quanti ne restano fuori | Apre Oggi; la matita apre la giornata |
| Scrivi | `WriteWidget` | 1 x 1 | Matita | Apre la giornata di oggi |
| Contatori | `CountersWidget` | 4 x 2 | Nome, valore di oggi, − e + | − e + funzionano subito; il resto apre Oggi |
| Proposte | `ProposalsWidget` | 4 x 1 | Quante aspettano e le prossime per data | Apre Proposte |

Le righe mostrate dipendono dall'altezza scelta sulla schermata iniziale.

## Dati

Il tipo completo è `WidgetPayload` in `diario/src/platform/native.ts`; lo compone `widgetPayload()` in `diario/src/app/services.ts`. I testi arrivano già nella lingua del Diario; `res/values*/strings.xml` serve solo finché il Diario non è mai stato aperto. Le dodici tinte in `WidgetStore` sono le stesse di `diario/src/ui/tokens.ts`.

I tocchi su − e + finiscono in coda (`w2_deltas`). Il Diario la legge e la svuota in un passaggio solo, all'apertura e al ritorno in primo piano, poi applica i valori alla data del tocco.

## Prove

- `diario/tests/unit/widget.test.ts`: dati inviati, PIN compreso.
- `app/android/app/src/test/.../WidgetTest.java`: disegno vero in chiaro, scuro e caratteri grandi, mezzanotte, contatori, PIN, notifica. Immagini in `app/android/app/build/widget`.
- `WidgetDeviceTest.java`: widget ospitati davvero dentro l'emulatore.
