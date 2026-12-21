#!/bin/bash
# SSH module on the emulator: the phone's key survives a restart, and links the dev machine through the dev forwarder
# once scripts/dev-authorize-key.sh has authorized it (recorded in .local/dev-keys.md for removal).
. "$(dirname "$0")/lib.sh"
app_ready
open_route "dev/diagnostics"
wait_for "Diagnostics"
press_label "Show public key"
KEY_LINE="$(read_key)"
[ -n "${KEY_LINE}" ] || fail "no public key on screen"
KEY_FILE="$(mktemp)"; echo "${KEY_LINE} harns-debug" > "${KEY_FILE}"
"${HARNS_ROOT}/scripts/dev-authorize-key.sh" --target "${DEV_MACHINE}" "${KEY_FILE}" || fail "couldn't authorize the key"
press_label "Link dev machine"
# the emulator's tunnel sometimes answers with something that isn't SSH ("server sent a too long line"); press again
if ! wait_quiet "${DEV_MACHINE} hc: hc 0." 45; then
  echo "note: linking failed through the tunnel; pressing Link again" >&2
  press_label "Link dev machine"
  wait_for "${DEV_MACHINE} hc: hc 0." 60
fi
shot "linked"
# The key is the same after a restart (sealed seed, Keystore key)
ad close "${APP_ID}" >/dev/null 2>&1 || true
app_ready
open_route "dev/diagnostics"
wait_for "Diagnostics"
press_label "Show public key"
AGAIN="$(read_key)"
[ "${AGAIN}" = "${KEY_LINE}" ] || fail "public key changed across a restart"
shot "key-after-restart"
