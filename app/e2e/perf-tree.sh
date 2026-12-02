#!/bin/bash
# Performance on the emulator: the tree with 30 scratch agents on homelab-compute (linked by connect-debug), half of them
# working (they show, newest first; the plain shells fold away). Logs how long the tree takes to show them all and whether scrolling stays responsive; writes the numbers to
# .local/perf/emulator.md.
. "$(dirname "$0")/lib.sh"
OUT="$(cd "$(dirname "$0")/../.." && pwd)/.local/perf"; mkdir -p "${OUT}"
ADDRS=""
trap 'for a in ${ADDRS}; do hc kill "${a}" >/dev/null 2>&1; done' EXIT
for i in $(seq -w 1 30); do
  a="$(hc run --bg --rm --no-parent --no-notify --name "harns-test-perf-${i}" -- bash --norc | python3 -c 'import json,sys;print(json.load(sys.stdin)["address"])')"
  ADDRS="${ADDRS} ${a}"
  hc label "${a}" "harns.title=perf agent ${i}" >/dev/null
done
sleep 1
n=0; for a in ${ADDRS}; do n=$((n + 1)); [ $((n % 2)) -eq 0 ] && hc send "${a}" "printf '\\e]7501;state=working:app=claude\\a'" >/dev/null; done
app_ready
T0="$(date +%s.%N)"
wait_for "perf agent 30" 60
T1="$(date +%s.%N)"
shot "tree-30"
# the working half sorts newest first (30, 28, … 02); the plain shells fold away, so scroll to the oldest working one
S0="$(date +%s.%N)"; scroll_to "perf agent 02"; S1="$(date +%s.%N)"
shot "tree-30-bottom"
{
  echo "## Tree with 30 agents ($(date -u +%FT%RZ))"
  printf -- "- first agents visible after %.1fs (includes the app's link and snapshot round trips)\n" "$(echo "${T1} - ${T0}" | bc)"
  printf -- "- scrolling to the 15th working agent took %.1fs (snapshot round trips included)\n" "$(echo "${S1} - ${S0}" | bc)"
} >> "${OUT}/emulator.md"
