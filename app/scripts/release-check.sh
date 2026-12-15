#!/bin/bash
# Checks a release APK carries none of harns's debug paths (SPEC §8, TASKS Step 17): the emulator endpoint map, the
# diagnostics and gallery screens, the debug data scan. Also checks R8 kept sshlib's reflectively loaded ciphers, and that
# QNN's and ONNX Runtime's third-party notices are shipped unaltered in assets/notices/, and that native libraries are
# compressed, the NPU's is there and the APK stays under MAX_MB. Exits 1 naming what it found.
#   app/scripts/release-check.sh [path/to/app-release.apk]
APK="${1:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/android/app/build/outputs/apk/release/app-release.apk}"
[ -f "${APK}" ] || { echo "no APK at ${APK}" >&2; exit 1; }
WORK="$(mktemp -d)"
trap 'rm -rf "${WORK:?}"' EXIT
unzip -p "${APK}" assets/index.android.bundle > "${WORK}/bundle" || { echo "no JS bundle in ${APK}" >&2; exit 1; }
FOUND=""
for s in "10.0.2.2" "Bootstrap test container" "Scan app data" "Link hilltop-compute" "debugScanDataDir" "harns-test" "Show public key" "Screen title"; do
  if strings -n 6 "${WORK}/bundle" | grep -qF -- "${s}" || strings -el -n 6 "${WORK}/bundle" | grep -qF -- "${s}"; then FOUND="${FOUND}\n  ${s}"; fi
done
if [ -n "${FOUND}" ]; then echo -e "debug strings in the release bundle:${FOUND}"; exit 1; fi
# R8 must keep sshlib's crypto under its own names (loaded by Class.forName): without it every sign-in fails.
for c in "Lcom/trilead/ssh2/crypto/cipher/ChaCha20Poly1305;" "Lcom/trilead/ssh2/crypto/cipher/AesGcm\$AES256;" "Lcom/trilead/ssh2/crypto/cipher/AES\$CTR;"; do
  unzip -p "${APK}" 'classes*.dex' | grep -aqF -- "${c}" || { echo "release APK lost sshlib's ${c} (R8 keep rules missing)"; exit 1; }
done
# Third-party notices required alongside the NPU native libraries (QNN AI Stack License §2.b/§10.h, ONNX Runtime).
for pair in \
  "assets/notices/qnn-runtime-2.52.0-NOTICE.txt:0c5e8aad3506d0ab881cabaf0dae8de64e1784dc1ee6c873caf24a78fbf01924" \
  "assets/notices/onnxruntime-1.29.0-ThirdPartyNotices.txt:53d3fa5821ac016ac24dd35775c996efec86e2ae0841e9a3a5e146c0ae916845"; do
  asset="${pair%%:*}"
  want="${pair#*:}"
  unzip -p "${APK}" "${asset}" > "${WORK}/notice" 2>/dev/null || { echo "release APK is missing ${asset}" >&2; exit 1; }
  got="$(sha256sum "${WORK}/notice" | awk '{print $1}')"
  if [ "${got}" != "${want}" ]; then
    echo "release APK has altered ${asset} (got ${got}, want ${want})" >&2
    exit 1
  fi
done
# Native libraries must be compressed (app.json's useLegacyPackaging): stored ones add ~150 MB, and the NPU needs
# libQnnHtpV75Skel.so unpacked on install. A stale app/android (generated, so it keeps an old setting) is the usual cause.
STORED="$(unzip -v "${APK}" | awk '$NF ~ /^lib\/.*\.so$/ && $2 == "Stored" { print "  " $NF }')"
if [ -n "${STORED}" ]; then
  echo "release APK stores $(echo "${STORED}" | wc -l) native libraries uncompressed, e.g.:" >&2
  echo "${STORED}" | head -3 >&2
  echo "app/android is stale (expo.useLegacyPackaging=false): in app/, run npx expo prebuild -p android --clean --no-install, then rebuild" >&2
  exit 1
fi
unzip -l "${APK}" lib/arm64-v8a/libQnnHtpV75Skel.so > /dev/null 2>&1 || { echo "release APK is missing lib/arm64-v8a/libQnnHtpV75Skel.so (the NPU)" >&2; exit 1; }
# Good builds (December 2026): 86-96 MB for arm64, 121 MB with x86_64 too. A stale app/android gave 248 MB.
MAX_MB=150
SIZE_MB=$(( $(wc -c < "${APK}") / 1048576 ))
if [ "${SIZE_MB}" -gt "${MAX_MB}" ]; then echo "release APK is ${SIZE_MB} MB, over ${MAX_MB} MB: find what grew (unzip -lv) before shipping it" >&2; exit 1; fi
echo "release bundle clean: no debug paths, notices verified ($(du -h "${WORK}/bundle" | cut -f1) bundle); APK ${SIZE_MB} MB, native libraries compressed"
