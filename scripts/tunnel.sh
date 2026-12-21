#!/usr/bin/env bash
# Reverse SSH tunnel: puts the Mac/Linux daemon at 127.0.0.1:8791 ON THE
# DEVICE. The kiosk chromium runs --proxy-server=socks5://127.0.0.1:1080
# with no bypass list, so anything but loopback is dead — the reverse
# tunnel sidesteps it and the daemon keeps its 127.0.0.1 bind.
# The Mac/Linux holds passwordless root SSH to the device; the device
# holds no credentials for the host. Restarted by the service manager
# (LaunchAgent / systemd --user) every time the link breaks.
set -uo pipefail

DEVICE="${CODEX_USAGE_DEVICE:-10.42.1.178}"
PORT="${CODEX_USAGE_PORT:-8791}"

# Use the system ssh, not a shell alias (e.g. Kitty's ssh kitten).
exec /usr/bin/ssh -N \
  -R "${PORT}:127.0.0.1:${PORT}" \
  -o ExitOnForwardFailure=yes \
  -o ServerAliveInterval=15 \
  -o ServerAliveCountMax=3 \
  -o ConnectTimeout=10 \
  -o BatchMode=yes \
  -o StrictHostKeyChecking=accept-new \
  -o UserKnownHostsFile="$HOME/.ssh/known_hosts_carthing" \
  "root@${DEVICE}"
