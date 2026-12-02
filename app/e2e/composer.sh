#!/bin/bash
# The composer card and the chat's ⋯ menu, against the stand-in Claude Code in dev/test-sshd (dev/test-sshd/fake/claude,
# started with `hc run --bg ~/.local/bin/claude` in ~/work and labelled harns.title="Stand-in session"): the session's buttons (the effort bolt moves a level per
# tap and types one /effort; a long press lists models; the mode's icon cycles with Shift+Tab; the context heart), the
# send button's long press queues a message, and ⋯ opens Files / Changes / Pull request.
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
wait_for "Effort medium" 30
ad record start "${SHOTS}/composer.mp4" >/dev/null 2>&1 || true
snap | grep -qF "Mode Auto mode" || fail "the mode button isn't there"
snap | grep -qF "70% of context left" || fail "the context heart isn't there"
shot "card"

# the bolt: two quick taps (400 ms apart, as a finger) move medium → high → xhigh, the pop-up says so, and one /effort
# is typed once the taps stop (each agent-device command takes seconds, so the taps go as one repeated press)
out="$(ad press 'label="Effort medium"' --count 2 --interval-ms 400 --settle 2>&1)"
echo "${out}" | grep -qF "Effort: xhigh" || fail "the pop-up didn't say the effort it moved to"
wait_for "Effort set to xhigh" 30
snap | grep -qF "Effort set to high" && fail "an /effort was typed per tap, not once"
snap | grep -qF "Effort xhigh" || fail "the bolt doesn't show xhigh"
shot "effort-set"

# a long press lists the models; picking one types /model
ad longpress 'label="Effort xhigh"' >/dev/null || fail "couldn't long-press the bolt"
wait_for "Sonnet 5.5" 10
shot "model-list"
press_label "Sonnet 5.5"
wait_for "Model set to claude-sonnet-5-5" 30

# the mode: a tap presses Shift+Tab and shows the new mode's name (and icon)
out="$(ad press 'label="Mode Auto mode"' --settle 2>&1)"
wait_for "Mode Ask before edits" 15
shot "mode-set"

# long-press send: queue a message (the stand-in is idle, so it goes at once)
ad fill 'id="composer-input"' "queued hello" >/dev/null || fail "couldn't type in the composer"
ad longpress 'label="Send"' >/dev/null || fail "couldn't long-press send"
wait_for "Queue after this turn" 10
shot "send-menu"
press_label "Queue after this turn"
wait_for "Got it: queued hello" 40
shot "queued-sent"

ad record stop >/dev/null 2>&1 || true

# ⋯: Files, Changes, Pull request, each opening the sheet on its tab
for item in "Files" "Changes" "Pull request"; do
  # a debug build's floating dev-tools button covers most of ⋯; then the visible part of ⋯ is tapped instead
  press_label "More"
  wait_quiet "Pull request" 4 || { ad press 700 116 >/dev/null; wait_for "Pull request" 10; }
  [ "${item}" = "Files" ] && shot "more-menu"
  press_label "${item}"
  sleep 3
  shot "sheet-$(echo "${item}" | tr ' [:upper:]' '-[:lower:]')"
  ad back >/dev/null 2>&1 || true
  sleep 2
done
true
