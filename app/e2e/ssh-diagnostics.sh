#!/bin/bash
# SSH module on the emulator: the phone's key survives a restart, and links homelab-compute through the dev forwarder
# once scripts/dev-authorize-key.sh has authorized it (recorded in .local/dev-keys.md for removal in Step 18).
. "$(dirname "$0")/lib.sh"
app_ready
open_route "dev/diagnostics"
wait_for "Diagnostics"
press_label "Show public key"
KEY_LINE="$(read_key)"
[ -n "${KEY_LINE}" ] || fail "no public key on screen"
KEY_FILE="$(mktemp)"; echo "${KEY_LINE} harns-debug" > "${KEY_FILE}"
"${HARNS_ROOT}/scripts/dev-authorize-key.sh" --target homelab-compute "${KEY_FILE}" || fail "couldn't authorize the key"
press_label "Link homelab-compute"
# the emulator's tunnel sometimes answers with something that isn't SSH ("server sent a too long line"); press again
if ! wait_quiet "homelab-compute hc: hc 0." 45; then
  echo "note: linking failed through the tunnel; pressing Link again" >&2
  press_label "Link homelab-compute"
  wait_for "homelab-compute hc: hc 0." 60
fi
shot "linked"
# The key is the same after a restart (sealed seed, Keystore key)
ad close "dev.azaeldrm.harns" >/dev/null 2>&1 || true
app_ready
open_route "dev/diagnostics"
wait_for "Diagnostics"
press_label "Show public key"
AGAIN="$(read_key)"
[ "${AGAIN}" = "${KEY_LINE}" ] || fail "public key changed across a restart"
shot "key-after-restart"
