#!/usr/bin/env bash
# Install the Codex Usage daemon + device tunnel as LaunchAgents.
# No hooks, no settings edits, no credentials: the daemon only reads
# ~/.codex/sessions/*.jsonl (read-only) and binds 127.0.0.1:8791.
set -euo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
LA="$HOME/Library/LaunchAgents"
NODE="$(command -v node || echo /usr/local/bin/node)"

mkdir -p "$REPO/daemon/logs" "$LA"

if [ ! -d "$REPO/daemon/node_modules" ]; then
  echo "installing daemon dependencies…"
  (cd "$REPO/daemon" && npm install --no-audit --no-fund)
fi

for pair in "com.codexusage.daemon" "com.codexusage.tunnel"; do
  plist="$LA/${pair}.plist"
  sed -e "s|__REPO__|${REPO}|g" -e "s|__USER__|$(whoami)|g" \
      "$REPO/mac/${pair}.plist.template" > "$plist"
  launchctl unload "$plist" 2>/dev/null || true
  launchctl load "$plist"
  echo "loaded $pair"
done

# The daemon template hardcodes /usr/local/bin/node; patch it if node lives elsewhere.
if [ "$NODE" != "/usr/local/bin/node" ]; then
  sed -i '' "s|/usr/local/bin/node|${NODE}|" "$LA/com.codexusage.daemon.plist"
  launchctl unload "$LA/com.codexusage.daemon.plist" 2>/dev/null || true
  launchctl load "$LA/com.codexusage.daemon.plist"
fi

echo
echo "Daemon: http://127.0.0.1:8791/status"
echo "Next: npm run share   (zip for BridgeThing Desktop → Store → Install a local bundle)"
echo "      and plug the Car Thing in over USB for the tunnel."
