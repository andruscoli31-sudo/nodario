# Formato del backup

Un backup è un normale file ZIP, apribile anche senza Nodario.

| File | Contenuto |
| --- | --- |
| `nodario.json` | versione del formato, data, conteggi |
| `data/<tabella>.jsonl` | una riga JSON per ogni elemento: `notes`, `attachments`, `derived` (testo estratto o generato), `categories`, `tags`, `links`, `suggestions`, `events` (cronologia completa), `clocks`, `conflicts`, `jobs`, `positions` (mappa), `settings`, e lo studio: `courses`, `topics`, `topic_notes` (note di un argomento), `questions`, `reviews` (ogni giudizio dato) |
| `files/<sha256>` | gli allegati; il nome originale è in `attachments.jsonl` |

Le date sono millisecondi dal 1970. La memoria di ogni domanda non è nel backup: si ricalcola da `reviews`. Un backup della 0.2.0, senza le tabelle dello studio, si ripristina. Restano fuori: chiavi, password, identificativo del telefono, consensi e consumi dell'AI. Limite: 3,9 GB di allegati.

## Con password (`.nodario`)

Byte 0-7 `NODARIO1`, 8-23 sale, 24-31 prefisso, 32-35 iterazioni (intero big-endian). Seguono pezzi da 1 MiB cifrati con AES-256-GCM (16 byte di verifica in coda a ogni pezzo).
La chiave è PBKDF2-HMAC-SHA256 della password (UTF-8, NFC). Il nonce del pezzo *i* è prefisso + *i* a 32 bit big-endian. Il dato associato è un byte: 1 per l'ultimo pezzo, 0 per gli altri; così un file troncato si riconosce. Una volta decifrato è lo ZIP descritto sopra.

## Ripristino

- **Aggiungi**: ciò che manca si copia; ciò che esiste in entrambi si unisce campo per campo con la cronologia. Due testi diversi restano entrambi visibili. Le note eliminate definitivamente dal telefono non tornano.
- **Sostituisci**: l'archivio torna com'era. Avviene in una sola transazione: se si interrompe, resta tutto come prima.
