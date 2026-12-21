#!/usr/bin/env node
// End-to-end smoke: boots the real daemon (HTTP+WS) against the real
// ~/.codex, fetches /api/usage, exercises the WS hello/request protocol,
// and asserts the snapshot shape the webapp depends on.
// Usage: npm run build (webpage) && npm run smoke
import { spawn } from 'node:child_process';
import { WebSocket } from 'ws';

const base = process.env.CODEX_USAGE_BASE || 'http://127.0.0.1:8791';
const wsUrl = process.env.CODEX_USAGE_WS || 'ws://127.0.0.1:8791/ws';

const server = spawn('node', ['src/index.js'], { stdio: ['ignore', 'pipe', 'pipe'] });
let out = '';
server.stdout.on('data', (d) => { out += d; });
server.stderr.on('data', (d) => { out += d; });

const fail = (msg) => { console.error('SMOKE FAIL:', msg); server.kill(); process.exit(1); };

try {
  // Wait for the HTTP listener.
  let status = null;
  for (let i = 0; i < 50 && !status; i++) {
    try { status = await (await fetch(`${base}/status`)).json(); }
    catch { await new Promise((r) => setTimeout(r, 200)); }
  }
  if (!status) fail('daemon never answered /status\n' + out);
  console.log('status:', JSON.stringify(status));

  const snap = await (await fetch(`${base}/api/usage`)).json();
  if (!snap.totals || !snap.last7Days || !Array.isArray(snap.sessions)) fail('bad /api/usage shape');
  if (snap.fileCount === 0) fail('no rollout files found — is CODEX_HOME set?');
  console.log('usage: plan', snap.planType, '| files', snap.fileCount,
    '| today', snap.totals.today.total_tokens, '| allTime', snap.totals.allTime.total_tokens,
    '| limits', JSON.stringify(snap.rateLimits?.limits ?? null));

  // WS protocol: hello then codex.usage.get.
  const wsData = await new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const timer = setTimeout(() => reject(new Error('WS timeout')), 5000);
    let greeted = false;
    ws.on('open', () => ws.send(JSON.stringify({ type: 'hello', role: 'smoke' })));
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (!greeted && msg.type === 'response' && msg.ok) {
        greeted = true;
        ws.send(JSON.stringify({ id: 1, type: 'request', method: 'codex.usage.get', params: {} }));
        return;
      }
      if (msg.type === 'response' && msg.ok && msg.data?.totals) {
        clearTimeout(timer); ws.close(); resolve(msg.data);
      }
    });
    ws.on('error', (e) => { clearTimeout(timer); reject(e); });
  });
  if (!wsData.totals) fail('WS codex.usage.get returned no totals');
  console.log('WS codex.usage.get OK — allTime', wsData.totals.allTime.total_tokens);
  console.log('SMOKE PASS');
} catch (err) {
  fail(err.message + '\n' + out);
} finally {
  server.kill();
}
