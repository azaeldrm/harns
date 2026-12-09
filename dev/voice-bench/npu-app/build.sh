#!/bin/bash
# npu-app/build.sh <android-npu build dir> <unpacked onnxruntime-android-qnn> <unpacked qnn-runtime> <out dir>: the test app, without Gradle.
# Qualcomm's libraries go into the APK: keep it and the out dir private.
set -euo pipefail
B=$(realpath "$1"); ORT=$(realpath "$2"); QNN=$(realpath "$3"); mkdir -p "$4"; OUT=$(realpath "$4"); HERE=$(realpath "$(dirname "$0")")
SDK=${ANDROID_HOME:-$HOME/Android/Sdk}; T=$SDK/build-tools/36.0.0; JAR=$SDK/platforms/android-36/android.jar
rm -rf "$OUT/apk"; mkdir -p "$OUT/apk/lib/arm64-v8a" "$OUT/classes"
cp "$B/libvoicebench.so" "$ORT/jni/arm64-v8a/libonnxruntime.so" "$OUT/apk/lib/arm64-v8a/"
for l in Htp HtpV75Stub HtpV75Skel System; do cp "$QNN/jni/arm64-v8a/libQnn$l.so" "$OUT/apk/lib/arm64-v8a/"; done
javac --release 17 -classpath "$JAR" -d "$OUT/classes" "$HERE"/src/dev/harns/npubench/*.java
"$T/d8" --min-api 28 --lib "$JAR" --output "$OUT/apk" $(find "$OUT/classes" -name '*.class')
"$T/aapt2" link -I "$JAR" --manifest "$HERE/AndroidManifest.xml" -o "$OUT/base.apk"
(cd "$OUT/apk" && zip -qr "$OUT/base.apk" classes.dex lib)
"$T/zipalign" -f -p 4 "$OUT/base.apk" "$OUT/aligned.apk"
# its own throwaway key, never harns's
[ -f "$OUT/test.keystore" ] || keytool -genkeypair -keystore "$OUT/test.keystore" -storepass throwaway -alias t -keyalg RSA -validity 365 -dname CN=npubench 2>/dev/null
"$T/apksigner" sign --ks "$OUT/test.keystore" --ks-pass pass:throwaway --out "$OUT/npubench.apk" "$OUT/aligned.apk"
"$T/aapt2" dump badging "$OUT/npubench.apk" | grep -E "^package|permission" ; ls -l "$OUT/npubench.apk"
