#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

: "${ANDROID_PLATFORM:?Set ANDROID_PLATFORM to the SDK platform directory}"
: "${APK_BUILD_TOOLS:?Set APK_BUILD_TOOLS to the SDK build-tools directory}"

build="$(mktemp -d)"
trap 'rm -rf "$build"' EXIT
mkdir -p "$build/classes" "$build/dex" dist

"$APK_BUILD_TOOLS/aapt2" compile --dir app/res -o "$build/resources.zip"
"$APK_BUILD_TOOLS/aapt2" link -I "$ANDROID_PLATFORM/android.jar" \
  --manifest app/AndroidManifest.xml -A app/assets \
  -o "$build/unsigned.apk" "$build/resources.zip"

source=app/java/com/tableledger/poker/MainActivity.java
if command -v javac >/dev/null; then
  javac --release 8 -classpath "$ANDROID_PLATFORM/android.jar" -d "$build/classes" "$source"
else
  : "${ECJ_JAR:?Set ECJ_JAR when javac is unavailable}"
  java -jar "$ECJ_JAR" -source 8 -target 8 -proc:none \
    -classpath "$ANDROID_PLATFORM/android.jar" -d "$build/classes" "$source"
fi
(cd "$build/classes" && zip -qr "$build/classes.jar" .)
"$APK_BUILD_TOOLS/d8" --min-api 24 --lib "$ANDROID_PLATFORM/android.jar" \
  --output "$build/dex" "$build/classes.jar"
zip -q -j "$build/unsigned.apk" "$build/dex/classes.dex"
"$APK_BUILD_TOOLS/zipalign" -f 4 "$build/unsigned.apk" "$build/aligned.apk"

keystore="${APK_KEYSTORE:-signing/dev.jks}"
if [[ -z "${APK_KEYSTORE:-}" ]]; then
  if [[ ! -f "$keystore" ]]; then
    mkdir -p signing
    (umask 077
      keytool -genkeypair -keystore "$keystore" -storepass android -keypass android \
        -alias tableledger -keyalg RSA -keysize 2048 -validity 10000 \
        -dname "CN=Table Ledger Development")
  fi
else
  : "${APK_KEY_PASSWORD:?Set APK_KEY_PASSWORD to an apksigner password source}"
fi

"$APK_BUILD_TOOLS/apksigner" sign --ks "$keystore" \
  --ks-key-alias "${APK_KEY_ALIAS:-tableledger}" --ks-pass "${APK_KEY_PASSWORD:-pass:android}" \
  --out dist/TableLedger.apk "$build/aligned.apk"
"$APK_BUILD_TOOLS/apksigner" verify --verbose --print-certs dist/TableLedger.apk
