import assert from 'node:assert/strict';
import test from 'node:test';
import {
  daemonPlist, platformServices, resolveOptions, systemdUnit,
  tunnelPlist, windowsTaskScript,
} from './service.mjs';

const opts = { repo: '/home/u/codex-usage', node: '/usr/bin/node', device: '10.42.1.178', port: 8791 };

test('resolveOptions defaults and overrides', () => {
  assert.equal(resolveOptions({}).device, '10.42.1.178');
  assert.equal(resolveOptions({}).port, 8791);
  assert.equal(resolveOptions({ CODEX_USAGE_DEVICE: '192.168.1.5', CODEX_USAGE_PORT: '9999' }).port, 9999);
});

test('daemonPlist targets the repo and binds port 8791', () => {
  const plist = daemonPlist(opts);
  assert.match(plist, /com\.codexusage\.daemon/);
  assert.match(plist, /\/usr\/bin\/node/);
  assert.match(plist, /daemon\/src\/index\.js/);
  assert.match(plist, /<string>8791<\/string>/);
  assert.match(plist, /KeepAlive/);
});

test('tunnelPlist forwards the daemon port back to the device', () => {
  const plist = tunnelPlist(opts);
  assert.match(plist, /com\.codexusage\.tunnel/);
  assert.match(plist, /scripts\/tunnel\.sh/);
  assert.match(plist, /10\.42\.1\.178/);
});

test('windowsTaskScript installs logon tasks for daemon + tunnel.ps1', () => {
  const script = windowsTaskScript({ ...opts, node: 'C:\\node\\node.exe', repo: 'C:\\code\\codex-usage', action: 'install' });
  assert.match(script, /Register-ScheduledTask/);
  assert.match(script, /AtLogOn/);
  assert.match(script, /daemon\\src\\index\.js/);
  assert.match(script, /tunnel\.ps1/);
  assert.match(script, /RestartCount 999/);
  const uninstall = windowsTaskScript({ ...opts, action: 'uninstall' });
  assert.match(uninstall, /Unregister-ScheduledTask/);
  assert.doesNotMatch(uninstall, /Register-ScheduledTask/);
});

test('systemdUnit wires daemon and tunnel correctly', () => {
  const daemon = systemdUnit({ kind: 'daemon', ...opts });
  assert.match(daemon, /ExecStart=\/usr\/bin\/node \/home\/u\/codex-usage\/daemon\/src\/index\.js/);
  assert.match(daemon, /Restart=always/);
  const tunnel = systemdUnit({ kind: 'tunnel', ...opts });
  assert.match(tunnel, /ExecStart=\/home\/u\/codex-usage\/scripts\/tunnel\.sh/);
  assert.match(tunnel, /CODEX_USAGE_DEVICE=10\.42\.1\.178/);
});

test('platformServices names the right mechanism per OS', () => {
  assert.match(platformServices('darwin').join(' '), /LaunchAgents/);
  assert.match(platformServices('win32').join(' '), /Scheduled Tasks/);
  assert.match(platformServices('linux').join(' '), /systemd/);
  assert.match(platformServices('freebsd').join(' '), /unsupported/);
});
