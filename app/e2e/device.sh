#!/bin/bash
# Gira dentro l'emulatore di GitHub Actions, dalla cartella app/android.
set -e
OUT=app/build/device; mkdir -p $OUT
P=app.nodario.android.prova
shot() { adb exec-out screencap -p > "$OUT/$1.png"; }
trap 'adb logcat -d -t 2000 > '$OUT'/logcat.txt; shot fine || true' EXIT
# Se si blocca un'app di sistema dell'emulatore, la sua finestra ruba il primo piano e Android nega gli appunti. I blocchi della nostra app si cercano nel registro, in fondo.
adb shell settings put global hide_error_dialogs 1
adb install -r -t app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk && adb install -r app/build/outputs/apk/debug/app-debug.apk
adb shell am instrument -w $P.test/androidx.test.runner.AndroidJUnitRunner | tee $OUT/strumentazione.txt; grep -q '^OK' $OUT/strumentazione.txt
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb shell am start -W -n $P/app.nodario.android.MainActivity | tee $OUT/avvio.txt
sleep 8; shot avvio
adb shell am start -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT "Condiviso-da-un-altra-app" -n $P/app.nodario.android.ShareActivity
sleep 2; shot condivisione
sleep 5
adb shell am start -W -n $P/app.nodario.android.MainActivity
sleep 4; shot dopo-condivisione
# Le parti native, usate dall'app vera.
adb reverse tcp:5197 tcp:5197
adb forward tcp:9223 localabstract:webview_devtools_remote_$(adb shell pidof $P | tr -d '\r')
node ../e2e/device.mjs $OUT; shot parti-native
# Il Diario: importazione, passaggi tra le due app, server, proposte, promemoria. Poi i widget con quei dati.
node ../e2e/device-diario.mjs $OUT $P
adb shell am instrument -w -e class app.nodario.android.WidgetDeviceTest -e atteso Visita $P.test/androidx.test.runner.AndroidJUnitRunner | tee $OUT/widget.txt; grep -q '^OK' $OUT/widget.txt
for w in Agenda Counters Proposals Write; do adb pull /sdcard/Android/data/$P/files/widget-${w}Widget.png $OUT/ || true; done
adb shell cmd uimode night yes; adb shell am start -W -n $P/app.nodario.android.DiarioActivity; sleep 5; shot diario-scuro; adb shell cmd uimode night no
adb shell am force-stop $P

# Aggiornamento dalla 0.5.0 con 5.000 note e un corso già studiato, poi apertura, nella versione compressa come quella definitiva ma con l'accesso per le prove.
R=app.nodario.android
collega() { adb forward tcp:9223 localabstract:webview_devtools_remote_$(adb shell pidof $R | tr -d '\r'); }
adb install app/build/vecchia.apk; adb shell am start -W -n $R/app.nodario.android.MainActivity; sleep 5; collega; node ../e2e/device-open.mjs $OUT riempi
adb shell am force-stop $R; adb install -r app/build/prova-release.apk; adb shell cmd package compile -m speed-profile -f $R
adb shell am start -W -n $R/app.nodario.android.MainActivity; sleep 12; collega; node ../e2e/device-open.mjs $OUT conta; shot aggiornata-dalla-0.5.0
for _ in 1 2 3; do
  adb shell am force-stop $R; sleep 2; T0=$(adb shell date +%s%3N | tr -d '\r'); adb shell am start -n $R/app.nodario.android.MainActivity; sleep 7
  collega; node ../e2e/device-open.mjs $OUT "$T0"
done
adb uninstall $R

# La versione definitiva: compressa e firmata, come quella che si scarica.
adb install app/build/outputs/apk/release/app-release.apk
vede() { for _ in 1 2 3 4 5 6 7 8 9 10; do adb shell uiautomator dump /sdcard/v.xml >/dev/null 2>&1 || true; adb shell cat /sdcard/v.xml | grep -q "$1" && return 0; sleep 2; done; echo "Non si vede: $1"; return 1; }
adb shell am start -W -n $R/app.nodario.android.MainActivity | tee $OUT/avvio-definitiva.txt; sleep 5
adb shell am start -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT "Nota-della-versione-definitiva" -n $R/app.nodario.android.ShareActivity; sleep 4
adb shell am start -W -n $R/app.nodario.android.MainActivity; vede Nota-della-versione-definitiva; shot definitiva
# Un aggiornamento installato sopra non perde nulla, nemmeno in modalità aereo.
adb install -r app/build/outputs/apk/release/app-release.apk; adb shell cmd connectivity airplane-mode enable
adb shell am start -W -n $R/app.nodario.android.MainActivity; vede Nota-della-versione-definitiva; shot aggiornata-senza-rete
# Anche il Diario si apre nella versione definitiva, senza rete; con lo schermo protetto l'immagine è nera, come deve.
adb shell am start -W -n $R/app.nodario.android.DiarioActivity; vede 'Comincia\|Start'; shot definitiva-diario
adb shell cmd connectivity airplane-mode disable
adb logcat -d | grep -E 'FATAL EXCEPTION|ANR in app.nodario' && exit 1 || true
