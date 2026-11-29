#!/bin/bash
# Debug path: the emulator app's key (authorized by ssh-diagnostics) links hilltop-compute by name, no password.
. "$(dirname "$0")/lib.sh"
open_app
wait_for "Machines" 120
open_route "connect"
wait_for "Machine"
fill_label "Machine" "hilltop-compute"
fill_label "User" "amber"
press_label "Link with this app's key"
wait_for "Machines" 60
open_route "settings"
wait_for "machine hilltop-compute" 30
wait_for "connected" 40
shot "hilltop-compute-connected"
