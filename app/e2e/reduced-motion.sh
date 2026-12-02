#!/bin/bash
# Reduced motion, SPEC AC 28: with Android's "Remove animations" on, no screen moves. Two screenshots of each screen
# 1.5 s apart must be identical; first, with animations on, the New agent screen's logo must make them differ (so the
# check can see motion at all). Animations are turned back on at the end.
. "$(dirname "$0")/lib.sh"
SAME="$(cd "$(dirname "$0")/.." && pwd)/scripts/same-screen.mjs"
# Two shots 1.5 s apart match below the status bar (whose clock and icons change by themselves)
still() { shot "$1-a"; sleep 1.5; shot "$1-b"; node "${SAME}" "${SHOTS}/$1-a.png" "${SHOTS}/$1-b.png" | sed "s/^/  $1: /"; return "${PIPESTATUS[0]}"; }
# Whether anything moved over ~3 s (the shaping orb holds each shape a moment, so two shots alone can match)
moves() { shot "$1-a"; sleep 1.5; shot "$1-b"; sleep 1.5; shot "$1-c"; ! node "${SAME}" "${SHOTS}/$1-a.png" "${SHOTS}/$1-b.png" >/dev/null || ! node "${SAME}" "${SHOTS}/$1-b.png" "${SHOTS}/$1-c.png" >/dev/null; }
trap 'ad settings animations on >/dev/null 2>&1' EXIT
ad settings animations on >/dev/null 2>&1 || true
app_ready
open_route "new"
wait_for "What should it work on?" 20
sleep 1
if ! moves "motion-check"; then
  # once (run 15) the orb's canvas drew nothing at all; reopen the screen and say so in the log, so a repeat shows
  echo "note: the New agent orb didn't move (or draw) on first open; reopening the screen"
  open_route ""; open_route "new"; wait_for "What should it work on?" 20; sleep 1
  moves "motion-check-again" || fail "the logo didn't move with animations on: this check can't see motion"
fi
ad settings animations off >/dev/null 2>&1 || fail "couldn't turn animations off"
sleep 2
MOVED=""
for route in "new" "" "past" "usage" "settings"; do
  open_route "${route}"
  sleep 3
  still "still-${route:-tree}" || MOVED="${MOVED} ${route:-tree}"
done
[ -z "${MOVED}" ] || fail "still moving with animations off:${MOVED}"
