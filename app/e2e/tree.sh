#!/bin/bash
# The Machines tab with real data (machines linked by connect-debug): screenshots in each theme.
. "$(dirname "$0")/lib.sh"
app_ready
wait_for "${DEV_MACHINE}" 60
sleep 5
shot "tree-mono"
