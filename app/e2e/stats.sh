#!/bin/bash
# The Stats tab on the dev machine (linked by connect-debug): the parts that are on by default, today's tokens once the
# first reading lands, and a tapped column's detail.
. "$(dirname "$0")/lib.sh"
app_ready
open_route "stats"
for part in "TODAY" "LIMITS LEFT" "ACTIVITY" "MODELS" "MACHINES"; do wait_for "${part}" 30; done
for i in $(seq 1 30); do snap | grep -qE "this year" && ! snap | grep -qE "[^0-9.]0 this year" && break; sleep 4; done
shot "stats"
snap | grep -qE "[0-9.]+[KMB]? tokens" || fail "no day's tokens"
