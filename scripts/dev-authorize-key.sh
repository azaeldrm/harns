#!/bin/bash
# Dev only: authorizes a harns debug build's public key on configured dev machines, so the cloud emulator can link them
# without a password; every line is tagged harns-debug-<date> and listed in .local/dev-keys.md for removal.
#
#   scripts/dev-authorize-key.sh [--target T] PUBKEY_FILE     add (T: SSH host, or localhost:2222 for the test
#                                                             container; default: hosts in HARNS_DEV_MACHINES)
#   scripts/dev-authorize-key.sh [--target T] --remove        delete every harns-debug-* line
BASE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RECORD="${BASE_DIR}/.local/dev-keys.md"
TARGETS=()
REMOVE=""
KEY_FILE=""
while [ $# -gt 0 ]; do
  case "$1" in
    --target) [ $# -ge 2 ] || { echo "--target requires a host" >&2; exit 1; }; TARGETS+=("$2"); shift 2 ;;
    --remove) REMOVE=1; shift ;;
    -*) echo "unknown option $1" >&2; exit 1 ;;
    *) KEY_FILE="$1"; shift ;;
  esac
done
if [ ${#TARGETS[@]} -eq 0 ]; then
  IFS=',' read -r -a _raw_targets <<< "${HARNS_DEV_MACHINES:-}"
  for _t in "${_raw_targets[@]}"; do
    _t="${_t#"${_t%%[![:space:]]*}"}"
    _t="${_t%"${_t##*[![:space:]]}"}"
    [ -n "${_t}" ] && TARGETS+=("${_t}")
  done
  unset _raw_targets _t
fi
if [ ${#TARGETS[@]} -eq 0 ]; then
  echo "no targets: pass --target <host> or set HARNS_DEV_MACHINES (comma-separated SSH host names, e.g. devbox,devbox-gpu)" >&2
  exit 1
fi
[ -n "${REMOVE}" ] || [ -f "${KEY_FILE}" ] || { echo "usage: $0 [--target T] PUBKEY_FILE | --remove" >&2; exit 1; }

# Runs a shell line on a target: this machine directly, the test container with its password, others over ssh.
run_on() {
  local target="$1" line="$2"
  if [ "${target}" = "$(hostname)" ]; then bash -c "${line}"
  elif [ "${target}" = "localhost:2222" ]; then "${BASE_DIR}/dev/test-sshd/ssh-password.sh" "${line}"
  else ssh -o BatchMode=yes -o ConnectTimeout=10 "${target}" "${line}"
  fi
}

if [ -n "${REMOVE}" ]; then
  for t in "${TARGETS[@]}"; do
    run_on "${t}" "[ -f ~/.ssh/authorized_keys ] && sed -i '/ harns-debug-[0-9]*\$/d' ~/.ssh/authorized_keys; grep -c ' harns-debug-' ~/.ssh/authorized_keys 2>/dev/null || true" \
      | { read -r left; echo "${t}: removed harns-debug keys (${left:-0} left)"; }
  done
  [ -f "${RECORD}" ] && echo "- $(date -u +%FT%RZ) removed from: ${TARGETS[*]}" >> "${RECORD}"
  exit 0
fi

read -r TYPE BODY _ < "${KEY_FILE}"
[[ "${TYPE}" =~ ^(ssh-ed25519|ecdsa-sha2-nistp256|ssh-rsa)$ ]] && [ -n "${BODY}" ] || { echo "not an OpenSSH public key: ${KEY_FILE}" >&2; exit 1; }
# A truncated key (copied from a clipped label) would authorize nothing: check it decodes to a whole key blob.
ssh-keygen -l -f <(echo "${TYPE} ${BODY}") >/dev/null 2>&1 || { echo "not a whole public key (truncated?): ${KEY_FILE}" >&2; exit 1; }
TAG="harns-debug-$(date -u +%Y%m%d)"
LINE="${TYPE} ${BODY} ${TAG}"
B64="$(printf '%s' "${LINE}" | base64 -w0)"
for t in "${TARGETS[@]}"; do
  run_on "${t}" "umask 077; mkdir -p ~/.ssh; touch ~/.ssh/authorized_keys; L=\$(echo ${B64} | base64 -d); grep -qxF \"\$L\" ~/.ssh/authorized_keys || echo \"\$L\" >> ~/.ssh/authorized_keys" \
    && echo "${t}: authorized (${TAG})" || { echo "${t}: failed" >&2; exit 1; }
done
mkdir -p "$(dirname "${RECORD}")"
[ -f "${RECORD}" ] || printf '# harns debug keys on machines\n\nRemove all with `scripts/dev-authorize-key.sh --remove` (TASKS Step 18).\n\n' > "${RECORD}"
echo "- $(date -u +%FT%RZ) ${TAG} ${TYPE} …${BODY: -12} on: ${TARGETS[*]}" >> "${RECORD}"
