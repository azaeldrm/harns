#!/bin/bash
# Settings › Speech to text on a release build: a pinned speech model (MODEL: "Whisper", the default, or "Whisper on NPU")
# downloads, is checked, and shows as on the phone; the app stays up through it (the engine's native library ships for this ABI).
. "$(dirname "$0")/lib.sh"
app_ready
open_route "settings/voice-input"
wait_for "Speech to text" 30
MODEL="${MODEL:-Whisper}"
scroll_to "${MODEL} model"
shot "voice-before"
press_label "Download ${MODEL}"
sleep 5
snap | grep -qF "Waiting for Wi-Fi" && press_label "Use mobile data ${MODEL}"
# the other model's row shows the same texts, so only this model's own buttons say where it is
for ((i = 0; i < 1200; i += 20)); do
  now="$(snap 2>/dev/null)"
  echo "t+${i}s: $(echo "${now}" | grep -oE '(Downloading [0-9]+%|On this phone · [0-9.]+ [MG]B|Download stopped[^"]*|Waiting for Wi-Fi)' | paste -sd' ')"
  echo "${now}" | grep -qF "Delete ${MODEL}" && break
  echo "${now}" | grep -qF "Try again ${MODEL}" && { shot "voice-failed"; fail "${MODEL}'s download stopped"; }
  sleep 20
done
echo "${now}" | grep -qF "Delete ${MODEL}" || fail "${MODEL} not ready in time"
shot "voice-ready"
