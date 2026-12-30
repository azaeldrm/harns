#!/bin/bash
# Debug path: the emulator app's key (authorized by ssh-diagnostics) links the first dev machine by name, no password.
. "$(dirname "$0")/lib.sh"
app_ready
open_route "connect"
wait_for "Machine"
fill_label "Machine" "${DEV_MACHINE}"
fill_label "User" "${DEV_USER}"
press_label "Link with this app's key"
wait_gone "Link with this app's key" 60
open_route "settings/machines"
wait_for "Add machine" 30
scroll_to "Forget ${DEV_MACHINE}"
wait_for "connected" 40
shot "${DEV_MACHINE}-connected"
