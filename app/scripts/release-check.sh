#!/bin/bash
# Checks a release APK carries none of harns's debug paths (SPEC §8, TASKS Step 17): the emulator endpoint map, the
# diagnostics and gallery screens, the debug data scan. Also checks R8 kept sshlib's reflectively loaded ciphers. Greps the Hermes bundle's strings; exits 1 naming what it found.
#   app/scripts/release-check.sh [path/to/app-release.apk]
APK="${1:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/android/app/build/outputs/apk/release/app-release.apk}"
[ -f "${APK}" ] || { echo "no APK at ${APK}" >&2; exit 1; }
WORK="$(mktemp -d)"
trap 'rm -rf "${WORK:?}"' EXIT
unzip -p "${APK}" assets/index.android.bundle > "${WORK}/bundle" || { echo "no JS bundle in ${APK}" >&2; exit 1; }
FOUND=""
for s in "10.0.2.2" "Bootstrap test container" "Scan app data" "Link homelab-compute" "debugScanDataDir" "harns-test" "Show public key" "Screen title"; do
  if strings -n 6 "${WORK}/bundle" | grep -qF -- "${s}" || strings -el -n 6 "${WORK}/bundle" | grep -qF -- "${s}"; then FOUND="${FOUND}\n  ${s}"; fi
done
if [ -n "${FOUND}" ]; then echo -e "debug strings in the release bundle:${FOUND}"; exit 1; fi
# R8 must keep sshlib's crypto under its own names (loaded by Class.forName): without it every sign-in fails.
for c in "Lcom/trilead/ssh2/crypto/cipher/ChaCha20Poly1305;" "Lcom/trilead/ssh2/crypto/cipher/AesGcm\$AES256;" "Lcom/trilead/ssh2/crypto/cipher/AES\$CTR;"; do
  unzip -p "${APK}" 'classes*.dex' | grep -aqF -- "${c}" || { echo "release APK lost sshlib's ${c} (R8 keep rules missing)"; exit 1; }
done
echo "release bundle clean: no debug paths ($(du -h "${WORK}/bundle" | cut -f1) bundle)"
