#!/bin/bash
# The native terminal on a scratch bash on homelab-compute (linked by connect-debug): typing reaches it, the key bar
# works, rotating resizes it. Checked from this machine with hc itself.
. "$(dirname "$0")/lib.sh"
ADDR="$(hc run --bg --no-parent --no-notify --name harns-test-term -- bash --norc | python3 -c 'import json,sys;print(json.load(sys.stdin)["address"])')"
trap 'hc kill "${ADDR}" >/dev/null 2>&1; sleep 0.5; hc rm "${ADDR}" >/dev/null 2>&1' EXIT
app_ready
open_route "agent/homelab-compute/${ADDR}"
wait_for "key esc" 30
ad press 'label="Terminal"' >/dev/null 2>&1 || true
ad type 'echo o$((0))k' >/dev/null 2>&1 || fail "couldn't type"
ad keyboard enter >/dev/null 2>&1 || fail "couldn't press Enter"
sleep 3
hc read "${ADDR}" | grep -q "o0k" || fail "typing didn't reach the terminal"
# The key bar: sticky ctrl, then c typed on the keyboard, interrupts a running command
ad type 'sleep 60' >/dev/null 2>&1; ad keyboard enter >/dev/null 2>&1; sleep 1
press_label "key ctrl"
ad type 'c' >/dev/null 2>&1
sleep 2
hc read "${ADDR}" | grep -q "\^C" || fail "ctrl+c from the key bar didn't interrupt"
shot "typed"
COLS_BEFORE="$(hc get "${ADDR}" | python3 -c 'import json,sys;print(json.load(sys.stdin).get("cols"))')"
ad orientation landscape-left >/dev/null 2>&1 || true
sleep 3
COLS_AFTER="$(hc get "${ADDR}" | python3 -c 'import json,sys;print(json.load(sys.stdin).get("cols"))')"
ad orientation portrait >/dev/null 2>&1 || true
shot "landscape-checked"
[ "${COLS_BEFORE}" != "${COLS_AFTER}" ] || fail "rotating didn't resize the terminal (${COLS_BEFORE} cols)"
