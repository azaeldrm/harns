#!/bin/bash
# Debug path: the emulator app's key (authorized by ssh-diagnostics) links hilltop-compute by name, no password.
. "$(dirname "$0")/lib.sh"
app_ready
open_route "connect"
wait_for "Machine"
fill_label "Machine" "hilltop-compute"
fill_label "User" "amber"
press_label "Link with this app's key"
wait_gone "Link with this app's key" 60
open_route "settings"
wait_for "Colours" 30
scroll_to "Forget hilltop-compute"
wait_for "connected" 40
shot "hilltop-compute-connected"
