# Reverse SSH tunnel (Windows): puts the daemon at 127.0.0.1:8791 ON THE
# DEVICE. Same rationale as scripts/tunnel.sh — the kiosk browser only
# reaches loopback directly, and the daemon keeps its 127.0.0.1 bind.
# Requires OpenSSH Client (built into Windows 10+) and passwordless root
# SSH from this PC to the device; the Scheduled Task restarts this when
# the link breaks.
param(
  [string]$Device = $env:CODEX_USAGE_DEVICE,
  [int]$Port = $(if ($env:CODEX_USAGE_PORT) { [int]$env:CODEX_USAGE_PORT } else { 8791 })
)
if (-not $Device) { $Device = '10.42.1.178' }

$ssh = (Get-Command ssh.exe -ErrorAction Stop).Source
$knownHosts = Join-Path $env:USERPROFILE '.ssh\known_hosts_carthing'
$sshKey = Join-Path $env:USERPROFILE '.ssh\id_ed25519_codexusage'

& $ssh -i $sshKey -o IdentitiesOnly=yes -N `
  -R "${Port}:127.0.0.1:${Port}" `
  -o ExitOnForwardFailure=yes `
  -o ServerAliveInterval=15 `
  -o ServerAliveCountMax=3 `
  -o ConnectTimeout=10 `
  -o BatchMode=yes `
  -o StrictHostKeyChecking=accept-new `
  -o UserKnownHostsFile="$knownHosts" `
  "root@${Device}"
exit $LASTEXITCODE
