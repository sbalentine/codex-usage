#!/usr/bin/env bash
set -euo pipefail
LA="$HOME/Library/LaunchAgents"
for pair in "com.codexusage.daemon" "com.codexusage.tunnel"; do
  launchctl unload "$LA/${pair}.plist" 2>/dev/null || true
  rm -f "$LA/${pair}.plist"
  echo "unloaded $pair"
done
echo "The installed webapp stays on the device — remove it from BridgeThing Desktop if you want it gone."
