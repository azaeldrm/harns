#!/bin/bash
# The Machines tab with real data (machines linked by connect-debug): screenshots in each theme.
. "$(dirname "$0")/lib.sh"
open_app
wait_for "Machines" 120
wait_for "machine homelab-compute" 60
sleep 5
shot "tree-mono"
