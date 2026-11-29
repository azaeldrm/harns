#!/bin/bash
# Sets harnstest's password from HARNS_TEST_PASSWORD, makes sure ~/.ssh exists, then runs sshd in the foreground.
[ -n "${HARNS_TEST_PASSWORD}" ] || { echo "HARNS_TEST_PASSWORD is not set" >&2; exit 1; }
echo "harnstest:${HARNS_TEST_PASSWORD}" | chpasswd || exit 1
install -d -m 700 -o harnstest -g harnstest /home/harnstest/.ssh
touch /home/harnstest/.ssh/authorized_keys && chown harnstest:harnstest /home/harnstest/.ssh/authorized_keys && chmod 600 /home/harnstest/.ssh/authorized_keys
exec /usr/sbin/sshd -D -e
