#!/bin/bash
# Usage on homelab-compute (linked by connect-debug): the sheet shows today's tokens, 14 selectable bars, and the
# Limits left table; the tree's strip shows today's tokens too.
. "$(dirname "$0")/lib.sh"
app_ready
wait_for "Usage strip" 30
open_route "usage"
wait_for "fresh tokens" 30
wait_for "Last 14 days" 10
wait_for "Limits left" 10
wait_for "Claude Code" 10
wait_for "Codex" 10
for i in $(seq 1 30); do snap | grep -qE "Today's tokens.*[1-9]" && break; sleep 4; done
snap | grep -qE "[0-9.]+[KMB]? fresh tokens|Today's tokens" || fail "no total"
shot "usage"
open_route ""
wait_for "today" 20
shot "strip"
