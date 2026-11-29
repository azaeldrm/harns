#!/bin/bash
# The background watcher and needs-you notifications on homelab-compute (linked by connect-debug), SPEC AC 20:
#  1. an agent working + the app in the background → the persistent "harns · watching" notification;
#  2. after WATCH_WAIT seconds (10 min by default) a second agent blocks on a (real Claude Code) permission prompt →
#     a "needs you" notification with Yes / No arrives, which proves the links stayed up; the time it took is logged;
#  3. Yes answers it through the prompt (keys reach the terminal) and clears the notification;
#  4. a third agent blocks; Open lands in its screen.
# The scratch agents are bash printing hc status records (OSC 7501) and harns-layout's real Claude Code prompt fixture.
. "$(dirname "$0")/lib.sh"
WATCH_WAIT="${WATCH_WAIT:-600}"
FIXTURE="$(cd "$(dirname "$0")/.." && pwd)/src/ui/chat/fixtures/claude-perm.txt"
scratch() { hc run --bg --rm --no-parent --no-notify --name "$1" -- bash --norc | python3 -c 'import json,sys;print(json.load(sys.stdin)["address"])'; }
record() { hc send "$1" "printf '\\e]7501;$2\\a'" >/dev/null; }
shade() { ad gesture pan 360 4 0 1100 >/dev/null 2>&1 || true; sleep 1; }
close_shade() { ad back >/dev/null 2>&1 || true; }
W="$(scratch harns-test-work)"; B=""; C=""
trap 'for a in ${W} ${B} ${C}; do hc kill "${a}" >/dev/null 2>&1; done' EXIT
sleep 0.8; record "${W}" "state=working:app=harns-test"

ad settings permission grant notifications >/dev/null 2>&1 || true
app_ready
wait_for "homelab-compute" 30
sleep 3
ad home >/dev/null 2>&1 || fail "couldn't go home"
sleep 4
shade
wait_for "watching" 20
shot "watching"
close_shade

echo "waiting ${WATCH_WAIT}s in the background"
sleep "${WATCH_WAIT}"

B="$(scratch harns-test-prompt)"; sleep 0.8
hc label "${B}" "harns.title=harns test prompt" >/dev/null
hc send "${B}" "clear; cat '${FIXTURE}'" >/dev/null; sleep 1
T0="$(date +%s.%N)"; record "${B}" "state=blocked:kind=permission:app=claude"
shade
wait_quiet "harns test prompt needs you" 30 || { close_shade; dump_trace; fail "no needs-you notification within 30 s"; }
T1="$(date +%s.%N)"
printf 'needs-you seen %.1fs after the agent blocked (includes the shade and snapshot round trips)\n' "$(echo "${T1} - ${T0}" | bc)"
shot "needs-you"
BEFORE="$(hc read "${B}" --lines 0 | md5sum)"
press_label "Yes"
sleep 4
[ "$(hc read "${B}" --lines 0 | md5sum)" != "${BEFORE}" ] || fail "Yes didn't reach the agent"
snap | grep -qF "harns test prompt needs you" && fail "the notification stayed after answering"
close_shade

C="$(scratch harns-test-open)"; sleep 0.8
hc label "${C}" "harns.title=harns test open" >/dev/null
record "${C}" "state=blocked:kind=question:app=harns-test"
shade
wait_for "harns test open needs you" 30
press_label "Open"
wait_for "harns test open" 30
snap | grep -qE "key esc|Needs you" || fail "Open didn't land in the agent"
shot "opened"
