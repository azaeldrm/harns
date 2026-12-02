#!/bin/bash
# Signs in to dev/test-sshd and opens the stand-in Claude Code (see composer.sh), leaving the session there for
# step-by-step checks.
. "$(dirname "$0")/lib.sh"
set -a; . "${HARNS_ROOT}/dev/test-sshd/.env"; set +a
"${HARNS_ROOT}/dev/test-sshd/reset.sh" >/dev/null
app_ready
open_route "connect"
wait_for "Your machines"
fill_label "Machine" "harns-test"
fill_label "User" "harnstest"
fill_label "Password" "${HARNS_TEST_PASSWORD}"
press_label "Connect this machine"
wait_gone "Connect this machine" 60
open_route ""
wait_for "agent Stand-in session" 60
shot "tree"
press_label "agent Stand-in session"
wait_for "stand-in Claude Code" 40
