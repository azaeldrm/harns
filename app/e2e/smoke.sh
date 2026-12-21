#!/bin/bash
# Smoke: the dev build opens, loads JavaScript from Metro on the dev host, and shows the Machines tab.
. "$(dirname "$0")/lib.sh"
app_ready
shot "machines"
