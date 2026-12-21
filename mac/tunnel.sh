#!/usr/bin/env bash
# Puts the Mac daemon on the Car Thing's loopback.
#
# The kiosk chromium runs --proxy-server=socks5://127.0.0.1:1080 with no
# bypass list, so anything but loopback is pushed into a SOCKS proxy that
# nothing is listening on. A reverse tunnel puts the daemon at
# 127.0.0.1:8791 ON THE DEVICE, which the kiosk reaches directly — and the
# daemon keeps its 127.0.0.1 bind, so usage data is never exposed to a
# network interface.
#
# Reverse, not forward: the Mac holds passwordless root SSH to the device;
# the device holds no credentials for the Mac.
#
# Meant to die. launchd (com.codexusage.tunnel) restarts it every time the
# link breaks. Same pattern as claude-thing, port 8791 instead of 8790.
set -uo pipefail

DEVICE="${CODEX_USAGE_DEVICE:-10.42.1.178}"
PORT="${CODEX_USAGE_PORT:-8791}"

# NOT plain `ssh` — that is aliased to Kitty's ssh kitten and breaks here.
exec /usr/bin/ssh -N \
  -R "${PORT}:127.0.0.1:${PORT}" \
  -o ExitOnForwardFailure=yes \
  -o ServerAliveInterval=15 \
  -o ServerAliveCountMax=3 \
  -o ConnectTimeout=10 \
  -o StrictHostKeyChecking=accept-new \
  -o UserKnownHostsFile="$HOME/.ssh/known_hosts_carthing" \
  "root@${DEVICE}"
