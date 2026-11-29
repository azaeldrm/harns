#!/bin/bash
# New agent: a real Claude Code started on homelab-compute in ~ with a tiny prompt, then closed again.
. "$(dirname "$0")/lib.sh"
BEFORE="$(hc ls | python3 -c 'import json,sys;print(" ".join(t["address"] for t in json.load(sys.stdin)["terminals"] if "/" not in t["address"]))')"
app_ready
open_route "new"
wait_for "What should it work on?" 30
fill_label "Task" "Reply with just the word OK, nothing else."
press_label "pick homelab-compute" >/dev/null 2>&1 || { ad press 'label="homelab-compute"' >/dev/null 2>&1; press_label "pick homelab-compute"; }
wait_for "Folder on homelab-compute" 20
press_label "pick ~"
press_label "Start"
wait_for "Conversation" 60
shot "started"
sleep 5
NEW="$(hc ls | python3 -c "import json,sys;b=set('${BEFORE}'.split());print(' '.join(t['address'] for t in json.load(sys.stdin)['terminals'] if '/' not in t['address'] and t['address'] not in b))")"
[ -n "${NEW}" ] || fail "no new terminal on homelab-compute"
for a in ${NEW}; do hc kill "${a}" >/dev/null 2>&1; sleep 0.5; hc rm "${a}" >/dev/null 2>&1; done
