# Pubblicare Nodario sul Play Store

Tutto si può fare dal telefono, con Chrome in modalità **Sito desktop**. Requisiti controllati il 22 dicembre 2026 sulle pagine ufficiali collegate qui sotto.

## Prima di decidere
- **Costa 25 dollari**, una volta sola. È la registrazione da sviluppatore di Google e non c'è modo di evitarla. L'app resta gratuita per tutti. ([Google](https://support.google.com/googleplay/android-developer/answer/6112435?hl=en))
- Google chiede un documento d'identità e una carta intestati a te.
- Con un account personale nuovo servono **12 persone** che provino l'app per **14 giorni di fila** prima della pubblicazione aperta. ([Google](https://support.google.com/googleplay/android-developer/answer/14151465?hl=en))
- **Non è obbligatorio.** L'APK scaricato da GitHub funziona già. Nel 2027 Google estenderà a tutti i paesi la verifica di chi distribuisce app fuori dal Play Store. Per usi personali esiste un account gratuito, fino a 20 dispositivi, senza documento. ([Google](https://developer.android.com/developer-verification))

## 1. Account
1. Apri <https://play.google.com/console/signup>, scegli **Personale**, compila e paga.
2. Attendi la conferma dell'identità. Può richiedere qualche giorno.

## 2. Crea l'app
1. Tocca **Crea app**. Nome: dal file `testi/it.md`. Lingua: italiano. Tipo: **App**. Prezzo: **Gratuita**.
2. Accetta le dichiarazioni e conferma.

## 3. Contenuti dell'app
In **Norme e programmi**, **Contenuti dell'app**:

| Domanda | Risposta |
| --- | --- |
| Norme sulla privacy | `https://andruscoli31-sudo.github.io/nodario/privacy.html` |
| Accesso all'app | Tutte le funzioni sono disponibili senza accesso |
| Annunci | No |
| Classificazione dei contenuti | Categoria **Utilità, produttività**; rispondi **No** a tutto |
| Pubblico di destinazione | 18 anni e oltre (evita gli obblighi per i minori) |
| App di notizie, sanitaria, finanziaria, governativa | No |
| Funzioni di AI generativa, se richiesto | Sì: testi su richiesta, con la chiave dell'utente |

### Sicurezza dei dati
La definizione di Google di "raccolta" riguarda i dati che escono dal telefono. Nodario li invia solo se la persona attiva una funzione facoltativa, quindi conviene dichiararlo.

1. L'app raccoglie o condivide dati? **Sì**.
2. Dati crittografati in transito? **Sì**.
3. Si può chiedere l'eliminazione? **Sì**, dall'app.
4. Tipi di dati, tutti **facoltativi**, **non condivisi**, scopo **Funzionalità dell'app**:
   - Messaggi: nessuno.
   - Foto e video, file audio, file e documenti: **raccolti**, solo con AI o sincronizzazione attive.
   - Altri contenuti creati dall'utente: **raccolti**, solo con AI o sincronizzazione attive.
5. Posizione, contatti, identificativi, attività, diagnostica: **nessuno**.

L'invio al fornitore di AI avviene su azione esplicita dell'utente, dopo una spiegazione chiara: Google non lo considera "condivisione".

## 4. Scheda dello Store
1. Copia i testi da `testi/it.md`. Con **Gestisci traduzioni** aggiungi inglese e cinese semplificato.
2. Carica da questa cartella: `icona-512.png`, `copertina-1024x500.png` e le schermate in `schermate/`.
3. Categoria: **Produttività**. Email di contatto: quella che vuoi rendere pubblica.

## 5. Test chiuso (obbligatorio)
1. Scarica il file `.aab` dall'[ultima versione](https://github.com/andruscoli31-sudo/nodario/releases/latest).
2. **Test e rilascio**, **Test chiuso**, **Crea traccia**, **Crea release**. Alla domanda sulla firma scegli di **usare la tua chiave**, se vuoi che la versione Play e quella di GitHub si aggiornino a vicenda. Se scegli quella di Google, chi ha già l'APK dovrà fare un backup, disinstallare e ripristinare.
3. Carica il file `.aab` e invia in revisione.
4. In **Tester** crea un elenco con almeno 12 indirizzi Gmail e manda loro il link. Devono accettare, installare e **restare iscritti 14 giorni di fila**.

## 6. Pubblicazione
1. Dopo 14 giorni, dalla **Dashboard**, tocca **Richiedi accesso alla produzione** e rispondi alle domande su come è andato il test.
2. Google risponde di solito entro 7 giorni.
3. Poi **Produzione**, **Crea release**, scegli lo stesso file e pubblica.
