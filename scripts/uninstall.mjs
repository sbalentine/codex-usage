#!/usr/bin/env node
// Remove the daemon + tunnel services installed by scripts/install.mjs.
// The installed webapp stays on the device — remove it from
// BridgeThing Desktop if you want it gone.
// Usage: node scripts/uninstall.mjs [--dry-run]
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DAEMON_LABEL, TUNNEL_LABEL, windowsTaskScript } from './service.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dryRun = process.argv.includes('--dry-run');
const isWin = process.platform === 'win32';

function run(cmd, args) {
  console.log(`$ ${cmd} ${args.join(' ')}`);
  if (dryRun) return;
  const r = spawnSync(cmd, args, { stdio: 'inherit', shell: isWin });
  if (r.status !== 0) console.error(`command failed (continuing): ${cmd} ${args.join(' ')}`);
}

if (process.platform === 'darwin') {
  const la = path.join(os.homedir(), 'Library', 'LaunchAgents');
  for (const label of [DAEMON_LABEL, TUNNEL_LABEL]) {
    const plist = path.join(la, `${label}.plist`);
    run('launchctl', ['unload', plist]);
    console.log(`rm ${plist}`);
    if (!dryRun) fs.rmSync(plist, { force: true });
  }
} else if (isWin) {
  const script = path.join(repo, 'scripts', 'uninstall-tasks.ps1');
  console.log(`write ${script}`);
  if (!dryRun) fs.writeFileSync(script, windowsTaskScript({ repo, node: process.execPath, device: '10.42.1.178', port: 8791, action: 'uninstall' }));
  run('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script]);
} else if (process.platform === 'linux') {
  const unitDir = path.join(os.homedir(), '.config', 'systemd', 'user');
  for (const label of [DAEMON_LABEL, TUNNEL_LABEL]) {
    run('systemctl', ['--user', 'disable', '--now', `${label}.service`]);
    const unit = path.join(unitDir, `${label}.service`);
    console.log(`rm ${unit}`);
    if (!dryRun) fs.rmSync(unit, { force: true });
  }
  run('systemctl', ['--user', 'daemon-reload']);
} else {
  console.log(`unsupported platform: ${process.platform} — nothing to uninstall`);
}

console.log(dryRun ? '(dry run — nothing was changed)' : 'Uninstalled.');
