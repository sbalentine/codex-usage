#!/usr/bin/env node
// Install the Codex Usage daemon + device tunnel on this machine.
//   macOS   → LaunchAgents (plist), tunnel via scripts/tunnel.sh
//   Windows → Scheduled Tasks (PowerShell), tunnel via scripts/tunnel.ps1
//   Linux   → systemd --user units, tunnel via scripts/tunnel.sh
// No hooks, no settings edits, no credentials: the daemon only reads
// ~/.codex/sessions/*.jsonl (read-only) and binds 127.0.0.1:8791.
// Usage: node scripts/install.mjs [--dry-run] [--skip-build]
// Env: CODEX_USAGE_DEVICE (default 10.42.1.178), CODEX_USAGE_PORT (8791)
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DAEMON_LABEL, TUNNEL_LABEL, daemonPlist, platformServices,
  resolveOptions, systemdUnit, tunnelPlist, windowsTaskScript,
} from './service.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const node = process.execPath;
const { device, port } = resolveOptions();
const dryRun = process.argv.includes('--dry-run');
const skipBuild = process.argv.includes('--skip-build');
const isWin = process.platform === 'win32';

function run(cmd, args, opts = {}) {
  console.log(`$ ${cmd} ${args.join(' ')}`);
  if (dryRun) return;
  const r = spawnSync(cmd, args, { stdio: 'inherit', shell: isWin, ...opts });
  if (r.status !== 0) { console.error(`command failed: ${cmd} ${args.join(' ')}`); process.exit(1); }
}

function writeFile(file, content) {
  console.log(`write ${file}`);
  if (dryRun) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

console.log(`Codex Usage install — platform: ${process.platform}, node: ${node}, device: ${device}:${port}`);
console.log('services:', platformServices().join(', '));

// Dedicated SSH key for the tunnel; tunnel.sh/ps1 use it by default.
// Authorize the public key on the device once (see README) — the tunnel
// itself is loopback-only, so this key is never exposed to the device.
const sshKey = path.join(os.homedir(), '.ssh', isWin ? 'id_ed25519_codexusage' : 'id_ed25519_codexusage');
if (!fs.existsSync(sshKey)) {
  console.log('generating dedicated SSH key for the tunnel…');
  if (!dryRun) run(isWin ? 'ssh-keygen.exe' : 'ssh-keygen', ['-t', 'ed25519', '-f', sshKey, '-N', '', '-C', 'codex-usage-tunnel']);
}

if (!skipBuild) {
  for (const sub of ['webpage', 'daemon']) {
    const nm = path.join(repo, sub, 'node_modules');
    if (!fs.existsSync(nm) || dryRun) run('npm', ['--prefix', path.join(repo, sub), 'install', '--no-audit', '--no-fund']);
  }
  run('npm', ['--prefix', path.join(repo, 'webpage'), 'run', 'build']);
}

if (process.platform === 'darwin') {
  const la = path.join(os.homedir(), 'Library', 'LaunchAgents');
  writeFile(path.join(la, `${DAEMON_LABEL}.plist`), daemonPlist({ repo, node, device, port }));
  writeFile(path.join(la, `${TUNNEL_LABEL}.plist`), tunnelPlist({ repo, device, port }));
  for (const label of [DAEMON_LABEL, TUNNEL_LABEL]) {
    const plist = path.join(la, `${label}.plist`);
    run('launchctl', ['unload', plist]);
    run('launchctl', ['load', plist]);
  }
} else if (isWin) {
  const script = path.join(repo, 'scripts', 'install-tasks.ps1');
  writeFile(script, windowsTaskScript({ repo, node, device, port, action: 'install' }));
  run('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script]);
} else if (process.platform === 'linux') {
  const unitDir = path.join(os.homedir(), '.config', 'systemd', 'user');
  writeFile(path.join(unitDir, `${DAEMON_LABEL}.service`), systemdUnit({ kind: 'daemon', repo, node, device, port }));
  writeFile(path.join(unitDir, `${TUNNEL_LABEL}.service`), systemdUnit({ kind: 'tunnel', repo, node, device, port }));
  run('systemctl', ['--user', 'daemon-reload']);
  for (const label of [DAEMON_LABEL, TUNNEL_LABEL]) {
    run('systemctl', ['--user', 'enable', '--now', `${label}.service`]);
  }
} else {
  console.error(`unsupported platform: ${process.platform} — run the daemon manually: node daemon/src/index.js`);
  process.exit(1);
}

console.log(dryRun ? '\n(dry run — nothing was changed)' : `\nInstalled. Daemon: http://127.0.0.1:${port}/status`);
console.log('Next: npm run share  (zip for BridgeThing Desktop → Store → Install a local bundle)');
