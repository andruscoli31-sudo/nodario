# Il nuovo Diario, passo per passo

Tutto dal telefono. Ogni passo è una sola azione. Le parti 1, 2 e 3 bastano per usare il Diario; le altre sono facoltative.

- [1. Salva i dati del vecchio Diario](#1-salva-i-dati-del-vecchio-diario)
- [2. Installa la nuova versione](#2-installa-la-nuova-versione)
- [3. Importa e controlla](#3-importa-e-controlla)
- [4. Permessi Xiaomi e widget](#4-permessi-xiaomi-e-widget)
- [5. Crea il server gratuito](#5-crea-il-server-gratuito)
- [6. Collega Claude](#6-collega-claude)
- [7. ChatGPT e altre AI](#7-chatgpt-e-altre-ai)
- [8. Un secondo telefono](#8-un-secondo-telefono)
- [9. Nodario e Diario insieme](#9-nodario-e-diario-insieme)

## 1. Salva i dati del vecchio Diario

1. Apri il **vecchio Diario**.
2. In basso tocca **Strumenti**.
3. Tocca **Dati e backup**.
4. Tocca **Esporta tutto (ZIP)**. Si apre la condivisione di Android.
5. Scegli **Google Drive** e poi **Salva**. Così hai una copia fuori dal telefono.

**Che cosa vedi:** una copia del file resta anche nella cartella **Documenti** del telefono.

**Se non va:** se la condivisione non si apre, il file è comunque in **Documenti**. Cercalo con l'app **Gestione file**.

## 2. Installa la nuova versione

Il Diario è dentro Nodario: un solo file, due icone.

1. Apri <https://github.com/andruscoli31-sudo/nodario/releases/latest>
2. Sotto **Assets** tocca il file che comincia con `nodario-v` e finisce con `.apk`.
3. Quando è scaricato, toccalo.
4. Tocca **Aggiorna** (o **Installa**, se non avevi Nodario).

**Che cosa vedi:** le icone **Nodario**, blu, e **Diario**, gialla. Le note di Nodario sono al loro posto. Il vecchio Diario resta installato accanto.

**Se non va:**
- *Il telefono chiede il permesso di installare:* tocca **Impostazioni**, attiva **Consenti da questa fonte**, torna indietro.
- *Vedi solo Nodario:* cerca **Diario** nell'elenco delle app.
- *«App non installata»:* **non disinstallare Nodario**, perderesti le note. Scarica di nuovo il file e riprova.

## 3. Importa e controlla

1. Apri il **nuovo Diario**, quello con l'icona gialla.
2. Tocca **Inizia**.
3. Tocca **Scegli il file**.
4. Scegli lo ZIP della parte 1. Se era cifrato, scrivi la sua frase.
5. Leggi i conteggi, poi tocca **Importa e fondi**.

**Che cosa vedi:** una tabella con le voci del backup e quelle arrivate, e la scritta **Le voci del backup ci sono tutte.**

6. Tocca **Apri il Diario**.
7. Controlla di persona: una giornata vecchia, una foto, un impegno che si ripete, i contatori, i colori.
8. Nel vecchio Diario spegni i promemoria (**Strumenti**, **Impostazioni**, **Notifiche**), altrimenti arrivano doppi.

Quando sei sicuro che ci sia tutto, puoi disinstallare il vecchio Diario. Non c'è fretta.

**Se non va:**
- *«Qualche numero non torna»:* tieni il vecchio Diario e ripeti l'importazione. Rifarla non crea doppioni.
- *Hai toccato «Parto da zero»:* vai in **Strumenti**, **Dati e backup**, **Importa**.
- *Avevi un PIN:* per sicurezza non viene copiato. Impostalo di nuovo in **Strumenti**, **Impostazioni**, **Blocco con PIN**.

## 4. Permessi Xiaomi e widget

I telefoni Xiaomi spengono le app per risparmiare batteria. Senza questi permessi i promemoria possono non arrivare.

1. Nel Diario apri **Strumenti**, **Impostazioni**.
2. In **Notifiche** tocca **Guida per telefoni Xiaomi**.
3. Tocca **Apri avvio automatico** e attiva **Nodario**. Il Diario compare con questo nome, perché le due app si installano insieme.
4. Torna nel Diario, tocca **Apri risparmio batteria** e scegli **Nessuna restrizione**.
5. Torna nel Diario, tocca **Apri impostazioni notifiche** e consenti tutto.

**Per provare:** crea un impegno tra cinque minuti con un promemoria, chiudi l'app e aspetta.

**Per i widget:**
1. Tieni premuto uno spazio vuoto della schermata iniziale.
2. Tocca **Widget** e cerca **Nodario**.
3. Trascina quello che vuoi: agenda, **Scrivi**, contatori, proposte.

**Se non va:** se il widget resta vuoto, apri una volta il Diario. Con il PIN attivo i widget nascondono i contenuti: è voluto.

## 5. Crea il server gratuito

Serve solo per usare il Diario su due telefoni o per far scrivere un'AI nel Diario. È un piccolo programma tuo, sul tuo account Cloudflare: gratis, senza carta di credito. È lo stesso di Nodario: se l'hai già creato, passa al punto 5.9.

**Da sapere:** note, umore, sogni, luoghi e foto del Diario partono già cifrati e il server non li legge. Gli impegni invece sono leggibili dal server, perché servono all'AI.

1. Crea l'account: <https://dash.cloudflare.com/sign-up>. Conferma l'email.
2. Apri <https://dash.cloudflare.com/?to=/:account/workers-and-pages>. Se ti chiede un nome per l'indirizzo `workers.dev`, scegline uno.
3. Apri <https://dash.cloudflare.com/profile/api-tokens>, tocca **Create Token** e, accanto a **Edit Cloudflare Workers**, **Use template**.
4. Sotto **Permissions** tocca **Add more** e scegli **Account**, **D1**, **Edit**. In **Account Resources** scegli il tuo account, in **Zone Resources** scegli **All zones**.
5. Tocca **Continue to summary**, **Create Token**, **Copy**. Hai copiato un permesso: è come una password.
6. Apri <https://github.com/andruscoli31-sudo/nodario/settings/secrets/actions/new>. In **Name** scrivi `CLOUDFLARE_API_TOKEN`, in **Secret** incolla, tocca **Add secret**.
7. In **Nodario** apri **Impostazioni**, **Sincronizzazione e agenti**, tocca **Crea una chiave**, poi **Copia**. Conservala anche in un posto sicuro.
8. Apri di nuovo il link del punto 6. In **Name** scrivi `NODARIO_CHIAVE`, in **Secret** incolla, tocca **Add secret**.
9. Apri <https://github.com/andruscoli31-sudo/nodario/actions/workflows/server.yml>, tocca **Run workflow**, poi il pulsante verde **Run workflow**.
10. Dopo circa 3 minuti tocca la riga apparsa. In fondo trovi **Server pronto** e un indirizzo: copialo.
11. In Nodario incolla l'indirizzo e tocca **Collega**.
12. Nel **Diario** apri **Strumenti**, **Sincronizzazione**, **Usa il server di Nodario**.
13. Tocca **Mostra il codice** e conservalo fuori dal telefono, per esempio in un gestore di password. È il **codice di recupero**: senza, un telefono nuovo non può aprire ciò che è cifrato.

**Che cosa vedi:** la scritta **Tutto inviato**.

**Se non va:**
- *L'esecuzione è rossa:* toccala. Il messaggio dice quale dei due valori manca o non va bene. Correggilo e ripeti il punto 9.
- *«Il server va aggiornato»:* ripeti il punto 9.
- *«La chiave non è giusta»:* quella nell'app deve essere uguale a `NODARIO_CHIAVE`.

## 6. Collega Claude

Funziona con tutti i piani di Claude, anche gratuito (con quello gratuito puoi aggiungere un solo collegamento di questo tipo). Verificato il 25 dicembre 2026 sulla [guida ufficiale](https://support.claude.com/en/articles/11175166).

1. Nel Diario apri **Strumenti**, **AI collegate**, **Collega un'AI**.
2. Scegli **Claude**. Lascia i due permessi accesi: può leggere gli impegni e può proporne.
3. Tocca **Crea la chiave**. Resta su questa schermata: la chiave si vede solo adesso.
4. Tocca **Copia** accanto a **Indirizzo**.
5. Nel browser apri <https://claude.ai/customize/connectors>. Usa il sito, non l'app: la guida ufficiale non dice se si possa fare dall'app Android.
6. Tocca **+ Add**, poi **Add custom connector**.
7. Incolla l'indirizzo e tocca **Continue**. Come nome scrivi `Diario`.
8. In **Sign-in method** scegli **API key**. Se ti chiede il nome dell'intestazione, scrivi `authorization`.
9. Come valore scrivi `Bearer`, uno spazio, e incolla la **Chiave** copiata dal Diario.
10. Tocca **Add**.

**La prima richiesta.** Per leggere le email Claude ha bisogno del collegamento a Gmail: aggiungilo nella stessa pagina, se non c'è. Poi scrivi:

> Leggi le email degli ultimi 7 giorni e proponi al Diario gli impegni con data certa.

Claude chiede il permesso di usare il Diario: consenti. Funziona anche a voce, per esempio «giovedì alle 15 ho il dentista».

**Che cosa vedi:** nel Diario, in **Oggi**, una striscia gialla con il numero delle proposte. Se non c'è ancora, apri **Strumenti**, **Sincronizzazione**, **Sincronizza ora**. Per ognuna scegli **Accetta**, **Modifica** o **Rifiuta**. Niente entra nel calendario finché non decidi tu.

**Se non va:**
- *Non vedi la scelta della chiave:* nel Diario copia **Indirizzo con la chiave dentro**, incolla quello al punto 7 e scegli **No sign-in**. Trattalo come una password.
- *Hai sbagliato la chiave:* in Claude il collegamento non si corregge. Toglilo e rifallo.
- *Vuoi fermare tutto:* Diario, **AI collegate**, **Togli l'accesso**. Smette subito.

## 7. ChatGPT e altre AI

**Che cosa può fare ChatGPT, verificato il 25 dicembre 2026** ([guida 1](https://help.openai.com/en/articles/12584461), [guida 2](https://help.openai.com/en/articles/11487775)): può scrivere in un servizio tuo come il Diario **solo con i piani Business, Enterprise ed Edu**, e solo dal sito. Con Free, Go, Plus e Pro no.

**Con qualsiasi piano, e senza server:**
1. Nel Diario apri **Strumenti**, **Proposte**, **Incolla la risposta di un'AI**.
2. Tocca **Copia la richiesta per l'AI**.
3. Apri ChatGPT (o un'altra AI che possa leggere le tue email) e incolla la richiesta.
4. Copia tutta la risposta.
5. Torna nel Diario, incollala e tocca **Leggi il testo**.
6. Tocca **Metti tra le proposte** e decidi una per una.

**Se non va:** se il Diario non trova impegni, chiedi all'AI: «Rispondi solo con l'elenco JSON, senza altro testo». Se l'AI non legge le email, copiale tu nella richiesta.

**Con un piano Business, Enterprise o Edu:** la schermata **AI collegate**, scegliendo ChatGPT, mostra i passi. Quel collegamento non è stato provato con un account vero.

## 8. Un secondo telefono

Prima serve il server della parte 5.

1. Sul telefono di sempre: Diario, **Strumenti**, **Sincronizzazione**, **Mostra il codice**, **Copia il codice**.
2. Passa il codice all'altro telefono senza lasciarlo in giro: chi lo ha può leggere il tuo Diario.
3. Sull'altro telefono installa l'app come nella parte 2.
4. Apri **Diario**, **Inizia**, **Parto da zero**.
5. Apri **Strumenti**, **Sincronizzazione**, **Ho un codice da un altro telefono**. Incolla e tocca **Collega con il codice**.

**Che cosa vedi:** le tue giornate arrivano in pochi minuti. Le foto arrivano solo se attivi **Sincronizza anche le foto**.

Se cambi la stessa cosa su due telefoni, il Diario tiene la modifica più recente e ti mostra l'altra in **Modifiche da rivedere**.

## 9. Nodario e Diario insieme

Funziona senza server e senza rete.

- **Da un impegno a una nota:** apri l'impegno, cerca **Note di Nodario**, tocca **Collega una nota** o **Crea una nota**. Con Indietro torni al Diario.
- **Da una nota a un impegno:** in Nodario apri la nota, in basso trovi **Nel Diario** e **Crea un impegno**.
- **Cercare:** la ricerca del Diario mostra a parte anche le note di Nodario.

Le note private di Nodario non compaiono nel Diario. Con il PIN attivo nel Diario, in Nodario non compare nulla di suo.
