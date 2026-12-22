# Cose che puoi fare solo tu

Tutto si fa dal telefono.

## 1. Attivare le pagine del progetto (1 minuto)
1. Apri <https://github.com/andruscoli31-sudo/nodario/settings/pages>
2. In **Branch** scegli `main`, accanto scegli la cartella `/docs`, tocca **Save**.
3. Aspetta due minuti.

## 2. Creare la chiave di firma (5 minuti, una volta sola)
Serve per pubblicare l'APK installabile e i suoi aggiornamenti.
1. Apri <https://andruscoli31-sudo.github.io/nodario/firma.html>
2. Tocca **Crea la chiave**, poi **Scarica la copia** e conserva il file su Google Drive. Se lo perdi, non potrai più aggiornare l'app.
3. Segui il punto 3 della pagina: copi due valori in GitHub con i nomi `FIRMA_CHIAVE` e `FIRMA_PASSWORD`.
4. Apri <https://github.com/andruscoli31-sudo/nodario/actions/workflows/release.yml>, tocca **Run workflow** e conferma.
5. Dopo circa 10 minuti trovi l'APK in <https://github.com/andruscoli31-sudo/nodario/releases/latest>
