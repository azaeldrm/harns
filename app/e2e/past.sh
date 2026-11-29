#!/bin/bash
# Past sessions on homelab-compute (linked by connect-debug), SPEC AC 25-26: the list shows this machine's sessions,
# search narrows it, and tapping a Claude Code session last written over a day ago (never one still running) reopens
# it with `claude --resume` in its chat; the resumed terminal is killed after.
. "$(dirname "$0")/lib.sh"
PAST="$(cd "$(dirname "$0")/../.." && pwd)/core/scripts/past_sessions.py"
PICK="$(python3 "${PAST}" 200 0 | python3 -c '
import json, os, sys, time
cut = (time.time() - 86400) * 1000
for s in json.load(sys.stdin):
    if s.get("a") == "claude" and s.get("title") and s["at"] < cut and os.path.isdir(s.get("cwd", "")):
        print(s["id"] + "\t" + s["title"][:40]); break')"
[ -n "${PICK}" ] || fail "no Claude Code session older than a day on this machine to resume"
ID="${PICK%%$'\t'*}"; TITLE="${PICK#*$'\t'}"
WORD="$(echo "${TITLE}" | grep -oE '[A-Za-z]{5,}' | head -1)"
BEFORE="$(hc ls | python3 -c 'import json,sys;print(" ".join(t["address"] for t in json.load(sys.stdin)["terminals"] if "/" not in t["address"]))')"
cleanup() {
  for a in $(hc ls | python3 -c "import json,sys;b=set('${BEFORE}'.split());print(' '.join(t['address'] for t in json.load(sys.stdin)['terminals'] if '/' not in t['address'] and t['address'] not in b))"); do hc kill "${a}" >/dev/null 2>&1; done
}
trap cleanup EXIT
app_ready
open_route "past"
wait_for "Past sessions" 20
wait_for "homelab-compute" 60
shot "list"
fill_label "Search sessions" "${WORD}"
wait_for "session ${TITLE}" 20
shot "search"
press_label "session ${TITLE}"
wait_for "Conversation" 60
shot "resumed"
sleep 3
hc ls | python3 -c "
import json,sys
b=set('${BEFORE}'.split())
new=[t for t in json.load(sys.stdin)['terminals'] if '/' not in t['address'] and t['address'] not in b]
argv=[' '.join(t.get('argv') or []) for t in new]
sys.exit(0 if any('--resume' in a and '${ID}' in a for a in argv) else 1)" || fail "no terminal running claude --resume ${ID}"
