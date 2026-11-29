#!/bin/bash
# Debug path: the emulator app's key (authorized by ssh-diagnostics) links homelab-compute by name, no password.
. "$(dirname "$0")/lib.sh"
app_ready
open_route "connect"
wait_for "Machine"
fill_label "Machine" "homelab-compute"
fill_label "User" "azael"
press_label "Link with this app's key"
wait_gone "Link with this app's key" 60
open_route "settings"
wait_for "Colours" 30
scroll_to "Forget homelab-compute"
wait_for "connected" 40
shot "homelab-compute-connected"
