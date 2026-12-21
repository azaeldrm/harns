#!/bin/bash
# Helpers for agent-device flows on the Expo cloud device started by app/scripts/cloud-validate.sh.
# Env: CLOUD_SESSION, CLOUD_HELPER, SHOTS, HARNS_ROOT, METRO_PORT, HARNS_DEV_MACHINES, HARNS_DEV_USER (optional).
APP_ID="dev.azaeldrm.harns"

# First configured dev machine from HARNS_DEV_MACHINES (comma-separated SSH host names) and SSH user.
DEV_MACHINE=""
IFS=',' read -r -a _harns_dev_machines <<< "${HARNS_DEV_MACHINES:-}"
for _m in "${_harns_dev_machines[@]}"; do
  _m="${_m#"${_m%%[![:space:]]*}"}"
  _m="${_m%"${_m##*[![:space:]]}"}"
  if [ -n "${_m}" ]; then DEV_MACHINE="${_m}"; break; fi
done
unset _harns_dev_machines _m
if [ -z "${DEV_MACHINE}" ]; then
  echo "HARNS_DEV_MACHINES is not set (comma-separated SSH host names, e.g. HARNS_DEV_MACHINES=devbox,devbox-gpu)" >&2
  exit 1
fi
DEV_USER="${HARNS_DEV_USER:-$(id -un)}"

# Runs one agent-device command on the cloud device.
ad() { bash "${CLOUD_HELPER}" exec "${CLOUD_SESSION}" -- npx --yes agent-device@latest "$@"; }

# Fails the flow with a message (and a screenshot for the record).
fail() { echo "flow failed: $*" >&2; shot "failure" >/dev/null 2>&1; exit 1; }

# Saves a screenshot as $SHOTS/<name>.png.
shot() { ad screenshot "${SHOTS}/$1.png"; }

# The whole accessibility snapshot as text (refs like @e3), static text included: `-i` lists only what can be acted on,
# and a repeated unfiltered Android snapshot comes back as a short "unchanged" note unless forced.
snap() { ad snapshot --force-full; }

# Waits until the snapshot contains TEXT (default 30 s). The dev client's developer menu can open over the app after a
# launch or a deep link; whenever it shows, it's dismissed.
wait_for() {
  local text="$1" secs="${2:-30}" i s
  for ((i = 0; i < secs; i += 2)); do
    s="$(snap 2>/dev/null)"
    if echo "${s}" | grep -qE "This is the developer menu|Toggle performance monitor"; then { ad press 'label="Continue"' >/dev/null 2>&1 || ad back >/dev/null 2>&1 || true; }; sleep 1; continue; fi
    dismiss_dialogs "${s}" && continue
    if echo "${s}" | grep -qF "YouTube" && echo "${s}" | grep -qF "Gmail"; then
      # the launcher shows harns's own icon too, so ask which app is in front
      local front; front="$(ad appstate 2>/dev/null | tr '\n' ' ')"
      if ! echo "${front}" | grep -qF "${APP_ID}"; then
        echo "note: harns wasn't in front while waiting for \"${text}\" (${front:0:160}); reopening it" >&2
        open_app; sleep 3; continue
      fi
    fi
    echo "${s}" | grep -qiF -- "${text}" && return 0
    sleep 2
  done
  fail "\"${text}\" didn't appear within ${secs}s"
}

# Presses the element whose label is LABEL.
# Dismisses the dev client's developer menu if it has opened over the app (it can after any launch or deep link).
clear_menu() {
  local s; s="$(snap 2>/dev/null)"
  dismiss_dialogs "${s}" && return 0
  echo "${s}" | grep -qE "This is the developer menu|Toggle performance monitor" || return 0
  { ad press 'label="Continue"' >/dev/null 2>&1 || ad back >/dev/null 2>&1 || true; }
  sleep 1
}

# harns asks once for notifications and the battery exemption (the first time an agent is busy with the app open);
# Android's dialogs for those cover the app, so a flow that meets one allows it. Returns 0 when it dismissed one.
dismiss_dialogs() {
  if echo "$1" | grep -qE "Allow harns to send you notifications|always run in background|to always run in the background|Stop optimizing battery usage"; then
    # system dialogs don't always take a label press; find clicks the visible text
    ad press 'text="Allow"' >/dev/null 2>&1 || ad press 'label="Allow"' >/dev/null 2>&1 || ad find text "Allow" >/dev/null 2>&1 || true
    sleep 1
    return 0
  fi
  return 1
}

press_label() { clear_menu; ad press "label=\"$1\"" || fail "couldn't press \"$1\""; }

# Opens the dev client on this machine's Metro (the cloud device reaches it as localhost:$METRO_PORT).
open_app() {
  ad open "exp+harns://expo-development-client/?url=http%3A%2F%2Flocalhost%3A${METRO_PORT}" --platform android \
    || ad open "${APP_ID}" --platform android || fail "couldn't open the app"
}

# Opens a route of the loaded app (expo-router deep link, scheme "harns").
# A link sent while the developer menu is open doesn't reach the app's router, so it's sent again once the menu is gone.
open_route() {
  ad open "harns://$1" --platform android >/dev/null || fail "couldn't open route $1"
  sleep 2
  local s; s="$(snap 2>/dev/null)"
  if echo "${s}" | grep -qE "This is the developer menu|Toggle performance monitor"; then
    { ad press 'label="Continue"' >/dev/null 2>&1 || ad back >/dev/null 2>&1 || true; }
    sleep 1
    ad open "harns://$1" --platform android >/dev/null || fail "couldn't open route $1"
  elif dismiss_dialogs "${s}"; then
    ad open "harns://$1" --platform android >/dev/null || fail "couldn't open route $1"
  fi
}

# Types TEXT into the element labelled LABEL.
# Android reports an empty field's placeholder as its label but a filled one by its text, so the field's testID
# ("field-<label>", lower case, spaces as dashes; Android's resource id) is tried when the label misses.
fill_label() {
  clear_menu
  local id; id="field-$(echo "$1" | tr '[:upper:] ' '[:lower:]-')"
  ad fill "label=\"$1\"" "$2" >/dev/null 2>&1 || ad fill "id=\"${id}\"" "$2" || fail "couldn't fill \"$1\""
}

# The phone's public key from Diagnostics after "Show public key", joined from its short "key part N" labels (one long
# label comes back truncated in a snapshot).
read_key() {
  local s body i p
  wait_for "key part 1 " 30
  s="$(snap)"
  body=""
  for ((i = 1; i < 12; i++)); do
    p="$(echo "${s}" | grep -oE "key part ${i} [A-Za-z0-9+/=]+" | head -1 | awk '{print $4}')"
    [ -n "${p}" ] || break
    body="${body}${p}"
  done
  [ -n "${body}" ] && echo "ssh-ed25519 ${body}"
}

# Types TEXT into the screen's only text field (for a field whose placeholder differs from its label: Android reports
# the placeholder, so a label selector misses it).
fill_only_field() { clear_menu; ad fill 'editable=true' "$1" || fail "couldn't fill the text field"; }

# Like wait_for, but returns 1 instead of failing the flow.
wait_quiet() {
  local text="$1" secs="${2:-30}" i
  for ((i = 0; i < secs; i += 2)); do snap 2>/dev/null | grep -qiF -- "${text}" && return 0; sleep 2; done
  return 1
}

# Waits until TEXT is gone from the screen (default 60 s).
wait_gone() {
  local i
  for ((i = 0; i < ${2:-60}; i += 2)); do snap 2>/dev/null | grep -qF -- "$1" || return 0; sleep 2; done
  fail "\"$1\" still on screen after ${2:-60}s"
}

# Presses LABEL where the press leaves the app (a notification's actions close the shade): agent-device reports that as
# a failure, so the press's effect is checked by the caller instead.
press_away() { ad press "label=\"$1\"" >/dev/null 2>&1 || true; }

# Debug builds: prints the watcher/notifier/link trace from Diagnostics into the flow's log.
dump_trace() {
  open_route "dev/diagnostics"
  wait_quiet "Show trace" 20 || return 0
  ad press 'label="Show trace"' >/dev/null 2>&1 || true
  sleep 1
  scroll_to "trace " >/dev/null 2>&1 || true
  echo "── app trace"; snap 2>/dev/null | grep -oE 'trace [0-9:]{8} [^"]*' | sed 's/^trace /  /'
}

# Scrolls down (up to 8 times) until TEXT is on screen: snapshots leave out what's below the fold.
scroll_to() {
  local i
  for ((i = 0; i < 8; i++)); do snap 2>/dev/null | grep -qF -- "$1" && return 0; ad scroll down >/dev/null 2>&1; sleep 1; done
  snap 2>/dev/null | grep -qF -- "$1" || fail "\"$1\" isn't on the screen, even scrolled"
}

# Prints the first snapshot line containing TEXT (after waiting for it).
read_line() { wait_for "$1" "${2:-30}" >/dev/null; snap | grep -F -- "$1" | head -1; }

# Opens the app and gets it ready: dismisses the dev client's first-launch developer menu if it shows, then waits for
# the app's own top bar ("harns").
app_ready() {
  ad settings permission grant notifications >/dev/null 2>&1 || true
  open_app
  local i
  for ((i = 0; i < 60; i += 2)); do
    local s; s="$(snap 2>/dev/null)"
    if echo "${s}" | grep -qE "This is the developer menu|Toggle performance monitor"; then { ad press 'label="Continue"' >/dev/null 2>&1 || ad back >/dev/null 2>&1 || true; }; fi
    echo "${s}" | grep -qE "No machines yet|machine |Connect a machine|New agent" && return 0
    sleep 2
  done
  wait_for "harns" 60
}
