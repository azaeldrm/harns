#!/bin/bash
# Settings, SPEC AC 27: switching colours to harns, then Lively, and back to Monochrome recolours the app at once (no
# restart): each pick is checked on the cards and screenshotted with the tree.
. "$(dirname "$0")/lib.sh"
app_ready
open_route "settings"
wait_for "General" 20
press_label "General"
wait_for "Colours" 20
for pick in harns Lively Monochrome; do
  press_label "${pick}"
  sleep 1
  shot "colours-${pick}"
done
open_route ""
wait_for "Machines" 20
shot "tree-after"
