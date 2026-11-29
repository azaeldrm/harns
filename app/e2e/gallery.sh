#!/bin/bash
# Design system on the emulator: the gallery in each theme, and 30 orbs at once for a look at their cost.
. "$(dirname "$0")/lib.sh"
open_app
wait_for "Machines" 120
open_route "dev/gallery"
wait_for "Colours" 60
for theme in mono harns lively; do
  press_label "${theme}"
  sleep 2
  shot "gallery-${theme}"
  ad scroll down >/dev/null 2>&1; sleep 1; shot "gallery-${theme}-2"
  ad scroll up >/dev/null 2>&1; ad scroll up >/dev/null 2>&1
done
press_label "mono"
open_route "dev/gallery?load=1"
wait_for "Orb load test" 30
sleep 3
shot "orb-load"
