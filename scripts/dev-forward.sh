#!/bin/bash
# Dev SSH forwarder for the Expo cloud emulator: 127.0.0.1:2201-2203 → homelab, homelab-compute, homelab-media port 22.
# Usage: scripts/dev-forward.sh start | stop | status
BASE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUN_DIR="${BASE_DIR}/.local/run"
PID_FILE="${RUN_DIR}/dev-forward.pid"
LOG_FILE="${RUN_DIR}/dev-forward.log"
mkdir -p "${RUN_DIR}" || exit 1

running() { [ -f "${PID_FILE}" ] && kill -0 "$(cat "${PID_FILE}")" 2>/dev/null; }

case "${1:-status}" in
  start)
    if running; then echo "dev-forward already running (pid $(cat "${PID_FILE}"))"; exit 0; fi
    nohup node "${BASE_DIR}/scripts/dev-forward.mjs" >"${LOG_FILE}" 2>&1 &
    echo $! >"${PID_FILE}"
    sleep 0.5
    running || { echo "dev-forward failed to start:"; cat "${LOG_FILE}"; exit 1; }
    cat "${LOG_FILE}"
    ;;
  stop)
    running && kill "$(cat "${PID_FILE}")" && echo "dev-forward stopped" || echo "dev-forward not running"
    rm -f "${PID_FILE}"
    ;;
  status)
    if running; then echo "dev-forward running (pid $(cat "${PID_FILE}"))"; cat "${LOG_FILE}"; else echo "dev-forward not running"; exit 1; fi
    ;;
  *) echo "usage: $0 start | stop | status" >&2; exit 1 ;;
esac
