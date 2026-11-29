#!/bin/bash
# Debug path: the emulator app's key (authorized by ssh-diagnostics) links homelab-compute by name, no password.
. "$(dirname "$0")/lib.sh"
open_app
wait_for "Machines" 120
open_route "connect"
wait_for "Machine"
fill_label "Machine" "homelab-compute"
fill_label "User" "azael"
press_label "Link with this app's key"
wait_for "Machines" 60
open_route "settings"
wait_for "machine homelab-compute" 30
wait_for "connected" 40
shot "homelab-compute-connected"
