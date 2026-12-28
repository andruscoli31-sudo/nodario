# Server personale

È facoltativo. Serve per due cose: usare lo stesso archivio su più telefoni e dare accesso ad assistenti esterni. L'app funziona anche senza.

Costa zero: usa il piano gratuito di Cloudflare, che non chiede una carta. Se superi i limiti gratuiti il server si ferma fino al giorno dopo, senza addebiti, e le note restano sul telefono.

**Da sapere:** le note sul server sono leggibili da chi entra nel tuo account Cloudflare. Le note private non vengono inviate, se non lo scegli tu.

## Attivarlo dal telefono (circa 10 minuti, una volta sola)

### 1. Account Cloudflare
1. Apri <https://dash.cloudflare.com/sign-up>, registrati e conferma l'email.
2. Apri <https://dash.cloudflare.com/?to=/:account/workers-and-pages>. Se ti chiede di scegliere un nome per il tuo indirizzo `workers.dev`, sceglilo.

### 2. Permesso per pubblicare
1. Apri <https://dash.cloudflare.com/profile/api-tokens> e tocca **Create Token**.
2. Accanto a **Edit Cloudflare Workers** tocca **Use template**.
3. Sotto **Permissions** tocca **Add more** e scegli **Account**, **D1**, **Edit**.
4. In **Account Resources** scegli il tuo account. In **Zone Resources** scegli **All zones**.
5. Tocca **Continue to summary**, poi **Create Token**, poi **Copy**.
6. Apri <https://github.com/andruscoli31-sudo/nodario/settings/secrets/actions/new>. In **Name** scrivi `CLOUDFLARE_API_TOKEN`, in **Secret** incolla. Tocca **Add secret**.

### 3. Chiave del server
1. In Nodario apri **Impostazioni**, **Sincronizzazione e agenti**. Tocca **Crea una chiave**, poi **Copia**. Lascia aperta la schermata.
2. Apri di nuovo <https://github.com/andruscoli31-sudo/nodario/settings/secrets/actions/new>. In **Name** scrivi `NODARIO_CHIAVE`, in **Secret** incolla. Tocca **Add secret**.
3. Conserva la chiave anche in un gestore di password: serve per collegare un altro telefono.

### 4. Pubblicazione
1. Apri <https://github.com/andruscoli31-sudo/nodario/actions/workflows/server.yml>, tocca **Run workflow** e conferma.
2. Dopo circa 3 minuti apri l'esecuzione: in fondo trovi **Server pronto** con un indirizzo.
3. Torna in Nodario, incolla l'indirizzo e tocca **Collega**.

Per aggiornare il server ripeti solo il passo 4.

## Collegare un assistente
In Nodario, nella stessa schermata, tocca **Nuovo agente**, scegli i permessi e crea la chiave.

- Se l'assistente accetta server MCP con una chiave: usa l'**indirizzo MCP** e la **chiave** (come `Authorization: Bearer`).
- Se accetta solo un indirizzo: usa l'**indirizzo con la chiave dentro**. Trattalo come una password.

### Il Diario
Il Diario usa lo stesso server: nel Diario, **Strumenti**, **Sincronizzazione**, **Usa il server di Nodario**. Se avevi già il server, prima ripeti il passo 4 per aggiornarlo. Le AI del Diario si collegano da **Strumenti**, **AI collegate**: hanno permessi propri, e le chiavi già create per le note non vedono il Diario. Guida: [tutorial](diario/TUTORIAL.md).

Il server legge gli impegni e le categorie. Note, umore, sogni, luoghi, foto e tutto il resto del Diario arrivano già cifrati.

### Che cosa può fare un agente con le note
Un agente non può modificare gli originali, eliminare o vedere le note private. Ciò che scrive arriva in **Da rivedere**, se non decidi altrimenti. Puoi revocare la chiave in ogni momento.

## Limiti
- Allegati: fino a 100 MB l'uno e circa 330 MB in tutto. Oltre, restano solo sul telefono.
- Un agente può fare al massimo 3.000 richieste al giorno.

## API per chi programma
Tutte le richieste vogliono `Authorization: Bearer <chiave dell'agente>`.

| Richiesta | Permesso | Che cosa fa |
| --- | --- | --- |
| `GET /api/search?q=&limit=` | leggere | cerca nelle note |
| `GET /api/notes?limit=` | leggere | note recenti |
| `GET /api/notes/<id>` | leggere | una nota completa |
| `GET /api/categories` | tutti | categorie accessibili |
| `POST /api/notes` | scrivere | `{ text, title?, category_id?, tags?, url? }` |
| `POST /api/proposals` | proporre | `{ note_id, kind, value, link_type?, reason? }` |
| `GET /api/diary/agenda?from=&to=` | leggere gli impegni | impegni in un periodo, data di oggi e fuso |
| `GET /api/diary/proposals` | proporre impegni | esito di ciò che ha proposto |
| `POST /api/diary/proposals` | proporre impegni | uno o più impegni, spostamenti o annullamenti |

`kind`: `category`, `new_category`, `tag`, `link`, `title`, `summary`, `note`. `link_type`: `related`, `deepens`, `contradicts`, `source`, `example`.
MCP: `POST /mcp`, trasporto Streamable HTTP senza sessione. Strumenti: `search_notes`, `get_note`, `recent_notes`, `list_categories`, `create_note`, `propose` (anche `question`, una domanda di ripasso con `question_kind`, `answer`, `wrong`, `steps`, `why`, `quote`, e `remark`, un'osservazione sulla nota); per il Diario `diary_agenda`, `diary_propose_events`, `diary_propose_move`, `diary_propose_cancel`, `diary_proposals`.
