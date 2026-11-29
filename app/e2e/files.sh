#!/bin/bash
# Files and attach on homelab-compute (linked by connect-debug): a scratch git repo with one change shows in Changes
# with its diff; the attach sheet offers all four sources.
. "$(dirname "$0")/lib.sh"
REPO="$(mktemp -d /tmp/harns-test-repo.XXXXXX)"
git -C "${REPO}" init -q && printf 'one\ntwo\n' > "${REPO}/notes.md" && git -C "${REPO}" add . && git -C "${REPO}" -c user.name=t -c user.email=t@t commit -qm init
printf 'one\nTWO\nthree\n' > "${REPO}/notes.md"
ADDR="$(hc run --bg --no-parent --no-notify --cwd "${REPO}" --name harns-test-files -- bash --norc | python3 -c 'import json,sys;print(json.load(sys.stdin)["address"])')"
trap 'hc kill "${ADDR}" >/dev/null 2>&1; sleep 0.5; hc rm "${ADDR}" >/dev/null 2>&1; rm -rf "${REPO}"' EXIT
app_ready
open_route "files?machine=homelab-compute&address=${ADDR}"
wait_for "Changes · 1" 30
press_label "change notes.md"
wait_for "hunk 1" 20
snap | grep -qF "+TWO" || fail "the diff doesn't show the added line"
shot "diff"
open_route "attach?machine=homelab-compute&address=${ADDR}"
for row in "Photos & screenshots" "Camera" "Files" "Paste from clipboard"; do wait_for "${row}" 15; done
shot "attach"
