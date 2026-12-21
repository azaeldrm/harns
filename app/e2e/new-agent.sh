#!/bin/bash
# New agent and chat: a real Claude Code started on the dev machine in HARNS_DEV_FOLDER (default ~) with a tiny prompt;
# its reply shows in the chat (read by harns from the session log); then it is closed again.
. "$(dirname "$0")/lib.sh"
DEV_FOLDER="${HARNS_DEV_FOLDER:-~}"
BEFORE="$(hc ls | python3 -c 'import json,sys;print(" ".join(t["address"] for t in json.load(sys.stdin)["terminals"] if "/" not in t["address"]))')"
app_ready
open_route "new"
wait_for "What should it work on?" 30
fill_only_field "Reply with seven squared, as digits only."
press_label "Choose machine"
wait_for "Start on" 15
press_label "pick ${DEV_MACHINE}"
wait_for "Folder on ${DEV_MACHINE}" 20
# defaults to ~ (always listed); set HARNS_DEV_FOLDER to a folder Claude Code already trusts if ~ prompts to trust it
press_label "pick ${DEV_FOLDER}"
press_label "Start"
wait_for "Conversation" 60
# the reply comes back through harns's reader into the chat (the answer isn't in the prompt)
wait_for "49" 120
shot "started"
sleep 5
NEW="$(hc ls | python3 -c "import json,sys;b=set('${BEFORE}'.split());print(' '.join(t['address'] for t in json.load(sys.stdin)['terminals'] if '/' not in t['address'] and t['address'] not in b))")"
[ -n "${NEW}" ] || fail "no new terminal on ${DEV_MACHINE}"
for a in ${NEW}; do hc kill "${a}" >/dev/null 2>&1; sleep 0.5; hc rm "${a}" >/dev/null 2>&1; done
