#!/bin/bash
# Gira dentro l'emulatore di GitHub Actions, dalla cartella app/android.
set -e
OUT=app/build/device; mkdir -p $OUT
P=app.nodario.android.prova
shot() { adb exec-out screencap -p > "$OUT/$1.png"; }
trap 'adb logcat -d -t 2000 > '$OUT'/logcat.txt; shot fine || true' EXIT
./gradlew :app:connectedDebugAndroidTest --console=plain
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb shell am start -W -n $P/app.nodario.android.MainActivity | tee $OUT/avvio.txt
sleep 8; shot avvio
adb shell am start -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT "Condiviso-da-un-altra-app" -n $P/app.nodario.android.ShareActivity
sleep 2; shot condivisione
sleep 5
adb shell am start -W -n $P/app.nodario.android.MainActivity
sleep 4; shot dopo-condivisione
adb logcat -d | grep -E 'FATAL EXCEPTION|ANR in app.nodario' && exit 1 || true
