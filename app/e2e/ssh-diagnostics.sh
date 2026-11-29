#!/bin/bash
# SSH module on the emulator: the phone's key survives a restart, and links homelab-compute through the dev forwarder
# once scripts/dev-authorize-key.sh has authorized it (recorded in .local/dev-keys.md for removal in Step 18).
. "$(dirname "$0")/lib.sh"
open_app
wait_for "Machines" 120
open_route "dev/diagnostics"
wait_for "Diagnostics"
press_label "Show public key"
KEY_LINE="$(read_line "public key: ssh-ed25519" | grep -oE 'ssh-ed25519 [A-Za-z0-9+/=]+')"
[ -n "${KEY_LINE}" ] || fail "no public key on screen"
KEY_FILE="$(mktemp)"; echo "${KEY_LINE} harns-debug" > "${KEY_FILE}"
"${HARNS_ROOT}/scripts/dev-authorize-key.sh" --target homelab-compute "${KEY_FILE}" || fail "couldn't authorize the key"
press_label "Link homelab-compute"
wait_for "homelab-compute hc: hc 0." 60
shot "linked"
# The key is the same after a restart (sealed seed, Keystore key)
ad close "dev.azaeldrm.harns" >/dev/null 2>&1 || true
open_app
wait_for "Machines" 120
open_route "dev/diagnostics"
wait_for "Diagnostics"
press_label "Show public key"
AGAIN="$(read_line "public key: ssh-ed25519" | grep -oE 'ssh-ed25519 [A-Za-z0-9+/=]+')"
[ "${AGAIN}" = "${KEY_LINE}" ] || fail "public key changed across a restart"
shot "key-after-restart"
