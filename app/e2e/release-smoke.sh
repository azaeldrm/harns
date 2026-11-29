#!/bin/bash
# The release APK (no dev client, no Metro): it opens on the empty Machines screen with Connect, and the debug routes
# lead nowhere. Run with --build-id of the uploaded release build.
. "$(dirname "$0")/lib.sh"
ad open "${APP_ID}" --platform android >/dev/null || fail "couldn't open the app"
wait_for "Connect a machine" 60
shot "release-home"
press_label "Connect a machine"
wait_for "Connect this machine" 20
shot "release-connect"
snap | grep -qF "Diagnostics" && fail "a debug entry shows in the release build"
ad open "harns://dev/diagnostics" --platform android >/dev/null 2>&1 || true
sleep 3
snap | grep -qF "Show public key" && fail "the diagnostics screen opened in the release build"
true
