#!/bin/bash
# Copies this machine's hc into .build/ for the image, and writes a random .env password if there is none.
BASE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
HC_BIN="$(readlink -f "${HOME}/.local/bin/hc")"
[ -x "${HC_BIN}" ] || { echo "hc not found at ~/.local/bin/hc" >&2; exit 1; }
mkdir -p "${BASE_DIR}/.build" || exit 1
cp "${HC_BIN}" "${BASE_DIR}/.build/hc" || exit 1
if [ ! -f "${BASE_DIR}/.env" ]; then
  echo "HARNS_TEST_PASSWORD=$(head -c 18 /dev/urandom | base64 | tr -d '/+=')" > "${BASE_DIR}/.env" || exit 1
  chmod 600 "${BASE_DIR}/.env"
fi
echo "prepared: $("${BASE_DIR}/.build/hc" --version)"
