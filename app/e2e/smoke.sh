#!/bin/bash
# Smoke: the dev build opens, loads JavaScript from Metro on hilltop-compute, and shows the Machines tab.
. "$(dirname "$0")/lib.sh"
app_ready
shot "machines"
