#!/bin/bash
# Password once against the throwaway dev/test-sshd (10.0.2.2:2222), then proof the password never reached app data.
. "$(dirname "$0")/lib.sh"
set -a; . "${HARNS_ROOT}/dev/test-sshd/.env"; set +a
"${HARNS_ROOT}/dev/test-sshd/reset.sh" >/dev/null
open_app
wait_for "Machines" 120
open_route "dev/diagnostics"
wait_for "Diagnostics"
fill_label "Test password" "${HARNS_TEST_PASSWORD}"
press_label "Bootstrap test container"
wait_for "bootstrap: ok; key login says key-ok" 60
shot "bootstrapped"
fill_label "Scan text" "${HARNS_TEST_PASSWORD}"
press_label "Scan app data"
wait_for "files containing it: 0" 30
shot "scan-clean"
"${HARNS_ROOT}/dev/test-sshd/reset.sh" >/dev/null
