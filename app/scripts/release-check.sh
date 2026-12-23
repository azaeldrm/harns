#!/bin/bash
# Checks a release APK carries none of harns's debug paths (emulator endpoints, diagnostics and gallery screens, debug
# data scan), keeps sshlib's reflectively loaded ciphers, ships Roar's third-party notices unaltered in assets/notices/,
# keeps native libraries compressed, passes Roar's release APK check, and stays under MAX_MB. Exits 1 naming what failed.
#   app/scripts/release-check.sh [--no-hexagon] [path/to/app-release.apk]
set -euo pipefail

HEXAGON=1
APK=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    --no-hexagon)
      HEXAGON=0
      shift
      ;;
    -h|--help)
      echo "Usage: $0 [--no-hexagon] [path/to/app-release.apk]"
      exit 0
      ;;
    -*)
      echo "Unknown option: $1" >&2
      echo "Usage: $0 [--no-hexagon] [path/to/app-release.apk]" >&2
      exit 1
      ;;
    *)
      if [ -n "${APK}" ]; then
        echo "Unexpected argument: $1" >&2
        echo "Usage: $0 [--no-hexagon] [path/to/app-release.apk]" >&2
        exit 1
      fi
      APK="$1"
      shift
      ;;
  esac
done

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REPO_ROOT="$(cd "${APP_DIR}/.." && pwd)"
APK="${APK:-${APP_DIR}/android/app/build/outputs/apk/release/app-release.apk}"
[ -f "${APK}" ] || { echo "no APK at ${APK}" >&2; exit 1; }

ROAR_DIR="${REPO_ROOT}/node_modules/roar"
if [ ! -d "${ROAR_DIR}" ] && [ -d "${APP_DIR}/node_modules/roar" ]; then
  ROAR_DIR="${APP_DIR}/node_modules/roar"
fi
[ -f "${ROAR_DIR}/scripts/release-apk-check.sh" ] || { echo "missing Roar release check at ${ROAR_DIR}/scripts/release-apk-check.sh" >&2; exit 1; }
[ -f "${ROAR_DIR}/NOTICE" ] || { echo "missing Roar NOTICE at ${ROAR_DIR}/NOTICE" >&2; exit 1; }
[ -f "${ROAR_DIR}/LICENSES.md" ] || { echo "missing Roar LICENSES.md at ${ROAR_DIR}/LICENSES.md" >&2; exit 1; }

WORK="$(mktemp -d)"
trap 'rm -rf "${WORK:?}"' EXIT

unzip -p "${APK}" assets/index.android.bundle > "${WORK}/bundle" || { echo "no JS bundle in ${APK}" >&2; exit 1; }
strings -n 6 "${WORK}/bundle" > "${WORK}/bundle.ascii"
strings -el -n 6 "${WORK}/bundle" > "${WORK}/bundle.utf16"
FOUND=""
for s in "10.0.2.2" "Bootstrap test container" "Scan app data" "Link dev machine" "debugScanDataDir" "harns-test" "Show public key" "Screen title"; do
  if grep -qF -- "${s}" "${WORK}/bundle.ascii" || grep -qF -- "${s}" "${WORK}/bundle.utf16"; then FOUND="${FOUND}\n  ${s}"; fi
done
if [ -n "${FOUND}" ]; then echo -e "debug strings in the release bundle:${FOUND}" >&2; exit 1; fi

# R8 must keep sshlib's crypto under its own names (loaded by Class.forName): without it every sign-in fails.
unzip -p "${APK}" 'classes*.dex' > "${WORK}/classes.dex" || { echo "no dex files in ${APK}" >&2; exit 1; }
for c in "Lcom/trilead/ssh2/crypto/cipher/ChaCha20Poly1305;" "Lcom/trilead/ssh2/crypto/cipher/AesGcm\$AES256;" "Lcom/trilead/ssh2/crypto/cipher/AES\$CTR;"; do
  grep -aqF -- "${c}" "${WORK}/classes.dex" || { echo "release APK lost sshlib's ${c} (R8 keep rules missing)" >&2; exit 1; }
done

# Third-party notices copied by app/plugins/with-roar-notices.js must match the installed Roar package byte-for-byte.
for pair in \
  "assets/notices/roar-NOTICE.txt:${ROAR_DIR}/NOTICE" \
  "assets/notices/roar-LICENSES.md:${ROAR_DIR}/LICENSES.md"; do
  asset="${pair%%:*}"
  src="${pair#*:}"
  unzip -p "${APK}" "${asset}" > "${WORK}/notice" 2>/dev/null || { echo "release APK is missing ${asset}" >&2; exit 1; }
  if ! cmp -s "${WORK}/notice" "${src}"; then
    echo "release APK has altered ${asset} (does not match ${src})" >&2
    exit 1
  fi
done

# Native libraries must be compressed (expo.useLegacyPackaging=true). A stale app/android is the usual cause.
STORED="$(unzip -v "${APK}" | awk '$NF ~ /^lib\/.*\.so$/ && $2 == "Stored" { print "  " $NF }')"
if [ -n "${STORED}" ]; then
  echo "release APK stores $(echo "${STORED}" | wc -l | tr -d '[:space:]') native libraries uncompressed, e.g.:" >&2
  echo "${STORED}" | head -3 >&2
  echo "app/android is stale (expo.useLegacyPackaging=false): in app/, run npx expo prebuild -p android --clean --no-install, then rebuild" >&2
  exit 1
fi

# A good arm64 build is 37 MB (December 2026); a second ABI adds its own native libraries.
MAX_MB="${MAX_MB:-80}"
if [ "${HEXAGON}" -eq 0 ]; then
  MAX_MB="${MAX_MB}" bash "${ROAR_DIR}/scripts/release-apk-check.sh" --no-hexagon "${APK}"
else
  MAX_MB="${MAX_MB}" bash "${ROAR_DIR}/scripts/release-apk-check.sh" "${APK}"
fi

SIZE_BYTES="$(wc -c < "${APK}" | tr -d '[:space:]')"
MAX_BYTES=$(( MAX_MB * 1048576 ))
SIZE_MB=$(( SIZE_BYTES / 1048576 ))
if [ "${SIZE_BYTES}" -gt "${MAX_BYTES}" ]; then
  echo "release APK is ${SIZE_MB} MB (${SIZE_BYTES} bytes), over ${MAX_MB} MB: find what grew (unzip -lv) before shipping it" >&2
  exit 1
fi
echo "release bundle clean: no debug paths, notices verified ($(du -h "${WORK}/bundle" | cut -f1) bundle); APK ${SIZE_MB} MB, native libraries compressed"
