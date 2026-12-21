// Platform-specific service definitions for the daemon and the SSH tunnel.
// Pure generators (no side effects) so they can be unit-tested on any OS;
// scripts/install.mjs and scripts/uninstall.mjs are the only executors.
//   darwin  → LaunchAgents (plist)
//   win32   → Scheduled Tasks (PowerShell Register-ScheduledTask)
//   linux   → systemd --user units
// The daemon itself is plain Node and binds 127.0.0.1, so it is identical
// on every platform; only how it is started at login differs.

export const DAEMON_LABEL = 'com.codexusage.daemon';
export const TUNNEL_LABEL = 'com.codexusage.tunnel';

export function resolveOptions(env = process.env) {
  return {
    device: env.CODEX_USAGE_DEVICE || '10.42.1.178',
    port: Number(env.CODEX_USAGE_PORT) || 8791,
  };
}

function xmlEscape(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function daemonPlist({ repo, node, device, port }) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${DAEMON_LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${xmlEscape(node)}</string>
    <string>${xmlEscape(`${repo}/daemon/src/index.js`)}</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:${process.env.HOME || ''}/.local/bin</string>
    <key>CODEX_USAGE_PORT</key>
    <string>${port}</string>
  </dict>
  <key>WorkingDirectory</key>
  <string>${xmlEscape(`${repo}/daemon`)}</string>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>${xmlEscape(`${repo}/daemon/logs/daemon.log`)}</string>
  <key>StandardErrorPath</key>
  <string>${xmlEscape(`${repo}/daemon/logs/daemon.log`)}</string>
</dict>
</plist>
`;
}

export function tunnelPlist({ repo, device, port }) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${TUNNEL_LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/bash</string>
    <string>${xmlEscape(`${repo}/scripts/tunnel.sh`)}</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>CODEX_USAGE_DEVICE</key>
    <string>${xmlEscape(device)}</string>
    <key>CODEX_USAGE_PORT</key>
    <string>${port}</string>
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>${xmlEscape(`${repo}/scripts/tunnel.log`)}</string>
  <key>StandardErrorPath</key>
  <string>${xmlEscape(`${repo}/scripts/tunnel.log`)}</string>
</dict>
</plist>
`;
}

// PowerShell that registers one logon-triggered, auto-restarting task.
// Runs via `powershell -NoProfile -ExecutionPolicy Bypass -File` on install;
// the same file is used by uninstall.mjs to remove the task.
export function windowsTaskScript({ repo, node, device, port, action }) {
  const winPath = (p) => p.replace(/\//g, '\\');
  // Paths are embedded directly in each scriptblock: scheduled-task actions
  // run in a fresh session and do NOT capture outer-scope variables.
  const common = `
$ErrorActionPreference = 'Stop'
function Register-UsageTask {
  param([string]$Name, [scriptblock]$Action, [string]$WorkingDir)
  $action = New-ScheduledTaskAction -Action $Action -WorkingDirectory $WorkingDir
  $trigger = New-ScheduledTaskTrigger -AtLogOn
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1)
  Unregister-ScheduledTask -TaskName $Name -Confirm:$false -ErrorAction SilentlyContinue
  Register-ScheduledTask -TaskName $Name -Action $action -Trigger $trigger -Settings $settings -Description 'Codex Usage (bridgething)' -Force | Out-Null
}
`;
  if (action === 'install') {
    return `param()\n${common}
Register-UsageTask -Name '${DAEMON_LABEL}' -Action { & '${winPath(node)}' '${winPath(repo + '/daemon/src/index.js')}' } -WorkingDir '${winPath(repo + '/daemon')}'
Register-UsageTask -Name '${TUNNEL_LABEL}' -Action { powershell.exe -NoProfile -ExecutionPolicy Bypass -File '${winPath(repo + '/scripts/tunnel.ps1')}' -Device '${device}' -Port ${port} } -WorkingDir '${winPath(repo)}'
Write-Host 'Codex Usage scheduled tasks installed (daemon + tunnel, start at logon).'
`;
  }
  return `param()
$ErrorActionPreference = 'Stop'
Unregister-ScheduledTask -TaskName '${DAEMON_LABEL}' -Confirm:$false -ErrorAction SilentlyContinue
Unregister-ScheduledTask -TaskName '${TUNNEL_LABEL}' -Confirm:$false -ErrorAction SilentlyContinue
Write-Host 'Codex Usage scheduled tasks removed.'
`;
}

export function systemdUnit({ kind, repo, node, device, port }) {
  if (kind === 'daemon') {
    return `[Unit]
Description=Codex Usage daemon (bridgething)
After=network.target

[Service]
Type=simple
WorkingDirectory=${repo}/daemon
ExecStart=${node} ${repo}/daemon/src/index.js
Environment=CODEX_USAGE_PORT=${port}
Restart=always
RestartSec=5
StandardOutput=append:${repo}/daemon/logs/daemon.log
StandardError=append:${repo}/daemon/logs/daemon.log

[Install]
WantedBy=default.target
`;
  }
  return `[Unit]
Description=Codex Usage SSH reverse tunnel (bridgething)
After=network.target

[Service]
Type=simple
WorkingDirectory=${repo}
ExecStart=${repo}/scripts/tunnel.sh
Environment=CODEX_USAGE_DEVICE=${device}
Environment=CODEX_USAGE_PORT=${port}
Restart=always
RestartSec=5
StandardOutput=append:${repo}/scripts/tunnel.log
StandardError=append:${repo}/scripts/tunnel.log

[Install]
WantedBy=default.target
`;
}

export function platformServices(platform = process.platform) {
  if (platform === 'darwin') return ['LaunchAgents (plist)', 'scripts/tunnel.sh'];
  if (platform === 'win32') return ['Scheduled Tasks (PowerShell)', 'scripts/tunnel.ps1'];
  if (platform === 'linux') return ['systemd --user units', 'scripts/tunnel.sh'];
  return [`unsupported platform: ${platform}`];
}
