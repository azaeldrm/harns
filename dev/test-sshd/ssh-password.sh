#!/bin/bash
# Runs ssh to the test container with HARNS_TEST_PASSWORD (from .env) as the password, without sshpass:
#   dev/test-sshd/ssh-password.sh '<command>'
BASE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
set -a; . "${BASE_DIR}/.env" || exit 1; set +a
ASKPASS="$(mktemp)"; trap 'rm -f "${ASKPASS}"' EXIT
printf '#!/bin/sh\nprintf "%%s\\n" "$HARNS_TEST_PASSWORD"\n' > "${ASKPASS}"; chmod 700 "${ASKPASS}"
SSH_ASKPASS="${ASKPASS}" SSH_ASKPASS_REQUIRE=force DISPLAY=none setsid -w ssh -p 2222 \
  -o PreferredAuthentications=password -o PubkeyAuthentication=no \
  -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR \
  harnstest@127.0.0.1 "$@"
