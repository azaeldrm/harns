#!/bin/bash
# Connect screen, password once, against the throwaway dev/test-sshd ("harns-test" → 10.0.2.2:2222): a wrong password
# shows the error and adds nothing; the right one lands on Machines with the machine added.
. "$(dirname "$0")/lib.sh"
set -a; . "${HARNS_ROOT}/dev/test-sshd/.env"; set +a
"${HARNS_ROOT}/dev/test-sshd/reset.sh" >/dev/null
app_ready
open_route "connect"
wait_for "Your machines"
fill_label "Machine" "harns-test"
fill_label "User" "harnstest"
fill_label "Password" "not-the-password"
press_label "Connect this machine"
wait_for "Wrong user or password" 40
shot "wrong-password"
# A filled field no longer reports its placeholder as its label, so the right attempt starts from a fresh form.
open_route ""
open_route "connect"
wait_for "Your machines"
fill_label "Machine" "harns-test"
fill_label "User" "harnstest"
fill_label "Password" "${HARNS_TEST_PASSWORD}"
press_label "Connect this machine"
wait_gone "Connect this machine" 60
open_route "settings/machines"
wait_for "Add machine" 30
scroll_to "Forget harns-test"
shot "added"
press_label "Forget harns-test"
"${HARNS_ROOT}/dev/test-sshd/reset.sh" >/dev/null
