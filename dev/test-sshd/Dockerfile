# Throwaway SSH target for harns's password-once tests: sshd with password and key login, a `harnstest` user,
# python3 (the session readers) and hc (copied in by prepare.sh from this machine's install).
FROM debian:bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssh-server python3 procps ca-certificates \
 && rm -rf /var/lib/apt/lists/* \
 && mkdir -p /run/sshd \
 && useradd -m -s /bin/bash harnstest \
 && printf 'PasswordAuthentication yes\nKbdInteractiveAuthentication no\nPermitRootLogin no\nAllowUsers harnstest\n' > /etc/ssh/sshd_config.d/harns-test.conf
COPY .build/hc /home/harnstest/.local/bin/hc
RUN chown -R harnstest:harnstest /home/harnstest/.local && chmod 755 /home/harnstest/.local/bin/hc
COPY entrypoint.sh /entrypoint.sh
RUN chmod 755 /entrypoint.sh
EXPOSE 22
ENTRYPOINT ["/entrypoint.sh"]
