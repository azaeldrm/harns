#!/bin/bash
# One budgeted, logged Expo cloud-device session that runs agent-device flows from app/e2e/ against the current
# EAS development build, then always stops the session.
#
#   app/scripts/cloud-validate.sh [--dry-run] [--minutes N] [--build-id ID | --apk PATH] [--metro-port P] FLOW [FLOW...]
#
# --apk installs a locally built APK (assembleDebug for the dev client) on a blank device instead of an EAS build.
#
# FLOW is app/e2e/<flow>.sh (or "all" for every flow listed in app/e2e/ALL). Requires HARNS_DEV_MACHINES
# (comma-separated SSH host names, at most 20; first is linked by the flows) and optional HARNS_DEV_USER (default:
# current user). The build id defaults to the last line of .local/builds.md; the Metro port to $METRO_PORT, else
# .local/run/metro.port. Shots go to .local/shots/<flow>/.
# CLOUD_DEVICE_HELPER is the script that starts and stops the device (start, exec, stop); it isn't part of this repository.
# Every session is logged in .local/cloud-log.md; a session that would pass the 20-hour budget is refused.
BASE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
APP_DIR="${BASE_DIR}/app"
LOCAL="${BASE_DIR}/.local"
CLOUD="${CLOUD_DEVICE_HELPER:-${HOME}/.claude/skills/expo-cloud-device/scripts/cloud-device.sh}"
LOG="${LOCAL}/cloud-log.md"
MINUTES=30
DRY_RUN=""
BUILD_ID=""
APK=""
METRO_PORT="${METRO_PORT:-$(cat "${LOCAL}/run/metro.port" 2>/dev/null)}"
FLOWS=()
while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) DRY_RUN=1; shift ;;
    --minutes) MINUTES="$2"; shift 2 ;;
    --build-id) BUILD_ID="$2"; shift 2 ;;
    --apk) APK="$(cd "$(dirname "$2")" && pwd)/$(basename "$2")"; shift 2 ;;
    --metro-port) METRO_PORT="$2"; shift 2 ;;
    -*) echo "unknown option $1" >&2; exit 1 ;;
    *) FLOWS+=("$1"); shift ;;
  esac
done
[ ${#FLOWS[@]} -gt 0 ] || { echo "usage: $0 [--dry-run] [--minutes N] [--build-id ID] [--metro-port P] FLOW..." >&2; exit 1; }
if [ "${FLOWS[0]}" = "all" ]; then mapfile -t FLOWS < <(grep -v '^\s*#' "${APP_DIR}/e2e/ALL" | sed '/^\s*$/d'); fi
for f in "${FLOWS[@]}"; do [ -f "${APP_DIR}/e2e/${f}.sh" ] || { echo "no flow app/e2e/${f}.sh" >&2; exit 1; }; done
[ -n "${BUILD_ID}" ] || [ -n "${APK}" ] || BUILD_ID="$(grep -oE '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}' "${LOCAL}/builds.md" 2>/dev/null | tail -1)"
[ "${MINUTES}" -le 115 ] || { echo "a session can't exceed 115 minutes" >&2; exit 1; }

DEV_MACHINES=()
IFS=',' read -r -a _raw_machines <<< "${HARNS_DEV_MACHINES:-}"
for _m in "${_raw_machines[@]}"; do
  _m="${_m#"${_m%%[![:space:]]*}"}"
  _m="${_m%"${_m##*[![:space:]]}"}"
  [ -n "${_m}" ] && DEV_MACHINES+=("${_m}")
done
unset _raw_machines _m
if [ ${#DEV_MACHINES[@]} -eq 0 ]; then
  echo "HARNS_DEV_MACHINES is not set (comma-separated SSH host names, e.g. HARNS_DEV_MACHINES=devbox,devbox-gpu)" >&2
  exit 1
fi
if [ ${#DEV_MACHINES[@]} -gt 20 ]; then
  echo "HARNS_DEV_MACHINES lists ${#DEV_MACHINES[@]} machines (at most 20)" >&2
  exit 1
fi
HARNS_DEV_USER="${HARNS_DEV_USER:-$(id -un)}"
EXPO_PUBLIC_HARNS_DEV_MACHINES="${EXPO_PUBLIC_HARNS_DEV_MACHINES:-${HARNS_DEV_MACHINES}}"
EXPO_PUBLIC_HARNS_DEV_USER="${EXPO_PUBLIC_HARNS_DEV_USER:-${HARNS_DEV_USER}}"
export HARNS_DEV_MACHINES HARNS_DEV_USER EXPO_PUBLIC_HARNS_DEV_MACHINES EXPO_PUBLIC_HARNS_DEV_USER

ALLOW=()
for ((i = 0; i < ${#DEV_MACHINES[@]}; i++)); do
  ALLOW+=(--allow "localhost:$((2201 + i))")
done
ALLOW+=(--allow localhost:2222)
[ -n "${METRO_PORT}" ] && ALLOW+=(--allow "localhost:${METRO_PORT}")
BUILD=(--build-id "${BUILD_ID:-<none>}"); [ -n "${APK}" ] && BUILD=()
START=(bash "${CLOUD}" start --platform android "${BUILD[@]}" "${ALLOW[@]}" --minutes "${MINUTES}" --name "harns: ${FLOWS[*]}")

node "${APP_DIR}/scripts/cloud-log.mjs" check "${LOG}" "${MINUTES}" || exit 2
if [ -n "${DRY_RUN}" ]; then
  echo "dry run: would run flows: ${FLOWS[*]}"
  echo "dry run: ${START[*]}"
  exit 0
fi
[ -f "${CLOUD}" ] || { echo "no cloud device helper at ${CLOUD}: set CLOUD_DEVICE_HELPER" >&2; exit 1; }
[ -n "${BUILD_ID}" ] || [ -n "${APK}" ] || { echo "no EAS build id (record one in .local/builds.md or pass --build-id)" >&2; exit 1; }
[ -n "${METRO_PORT}" ] || { echo "no Metro port (start Metro with expo-session, then write .local/run/metro.port)" >&2; exit 1; }
"${BASE_DIR}/scripts/dev-forward.sh" status >/dev/null || "${BASE_DIR}/scripts/dev-forward.sh" start || exit 1

STARTED_AT="$(date -u +%Y-%m-%dT%H:%MZ)"; T0=$(date +%s); SESSION=""; RESULT="started"
finish() {
  if [ -n "${SESSION}" ]; then bash "${CLOUD}" stop "${SESSION}" >/dev/null 2>&1; echo "session ${SESSION} stopped"; fi
  local used=$(( ( $(date +%s) - T0 + 59 ) / 60 ))
  node "${APP_DIR}/scripts/cloud-log.mjs" append "${LOG}" "${STARTED_AT}" "${SESSION:-none}" "${used}" "${FLOWS[*]}" "${RESULT}"
}
trap finish EXIT
trap 'RESULT="interrupted"; exit 130' INT TERM

OUT="$(cd "${APP_DIR}" && "${START[@]}" 2>&1)"; echo "${OUT}" | grep -v -i "token\|https://.*ngrok"
SESSION="$(echo "${OUT}" | grep -oE 'Ready: session [0-9a-f-]{36}' | awk '{print $3}')"
[ -n "${SESSION}" ] || { RESULT="start failed"; exit 1; }

export CLOUD_SESSION="${SESSION}" CLOUD_HELPER="${CLOUD}" HARNS_ROOT="${BASE_DIR}" METRO_PORT HARNS_DEV_MACHINES HARNS_DEV_USER
if [ -n "${APK}" ]; then
  echo "installing ${APK##*/}"
  bash "${CLOUD}" exec "${SESSION}" -- npx --yes agent-device@latest install dev.azaeldrm.harns "${APK}" --platform android || { RESULT="install failed"; exit 1; }
fi
FAILED=()
for f in "${FLOWS[@]}"; do
  export SHOTS="${LOCAL}/shots/${f}"; mkdir -p "${SHOTS}"
  echo "── flow ${f}"
  if bash "${APP_DIR}/e2e/${f}.sh"; then echo "PASS ${f}"; else echo "FAIL ${f}"; FAILED+=("${f}"); fi
done
RESULT="$([ ${#FAILED[@]} -eq 0 ] && echo "pass" || echo "fail: ${FAILED[*]}")"
[ ${#FAILED[@]} -eq 0 ]
