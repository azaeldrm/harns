#!/bin/bash
# Settings › Voice input on a release build: a pinned speech model (MODEL: "Whisper", the default, or "Cohere nano")
# downloads, is checked, and shows as on the phone; the app stays up through it (the engine's native library ships for this ABI).
. "$(dirname "$0")/lib.sh"
app_ready
open_route "settings"
wait_for "Colours" 30
MODEL="${MODEL:-Whisper}"
scroll_to "${MODEL} model"
shot "voice-before"
press_label "Download ${MODEL}"
sleep 5
snap | grep -qF "Waiting for Wi-Fi" && press_label "Use mobile data ${MODEL}"
for ((i = 0; i < 1200; i += 20)); do
  line="$(snap 2>/dev/null | grep -oE '(Downloading [0-9]+%|On this phone · [0-9.]+ [MG]B|Download stopped[^"]*|Waiting for Wi-Fi)' | head -1)"
  echo "t+${i}s: ${line}"
  case "${line}" in "On this phone · "*) break ;; "Download stopped"*) shot "voice-failed"; fail "download stopped: ${line}" ;; esac
  sleep 20
done
echo "${line}" | grep -q "On this phone · " || fail "model not ready in time"
shot "voice-ready"
