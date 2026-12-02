#!/bin/bash
# New agent and chat: a real Claude Code started on homelab-compute in ~ with a tiny prompt; its reply shows in the
# chat (read by harns from the session log); then it is closed again.
. "$(dirname "$0")/lib.sh"
BEFORE="$(hc ls | python3 -c 'import json,sys;print(" ".join(t["address"] for t in json.load(sys.stdin)["terminals"] if "/" not in t["address"]))')"
app_ready
open_route "new"
wait_for "What should it work on?" 30
fill_only_field "Reply with seven squared, as digits only."
press_label "Choose machine"
wait_for "Start on" 15
press_label "pick homelab-compute"
wait_for "Folder on homelab-compute" 20
# a folder Claude Code already trusts (in a fresh folder, like ~ on this machine, it first asks to trust it)
press_label "pick /srv/homelab/docker"
press_label "Start"
wait_for "Conversation" 60
# the reply comes back through harns's reader into the chat (the answer isn't in the prompt)
wait_for "49" 120
shot "started"
sleep 5
NEW="$(hc ls | python3 -c "import json,sys;b=set('${BEFORE}'.split());print(' '.join(t['address'] for t in json.load(sys.stdin)['terminals'] if '/' not in t['address'] and t['address'] not in b))")"
[ -n "${NEW}" ] || fail "no new terminal on homelab-compute"
for a in ${NEW}; do hc kill "${a}" >/dev/null 2>&1; sleep 0.5; hc rm "${a}" >/dev/null 2>&1; done
