#!/bin/bash
# Restores a pristine authorized_keys for harnstest (between password-once test runs).
docker exec harns-test-sshd sh -c ': > /home/harnstest/.ssh/authorized_keys' || exit 1
echo "authorized_keys reset"
