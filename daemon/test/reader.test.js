import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { RolloutReader } from '../src/reader.js';

function writeRollout(dir, name, lines) {
  const file = path.join(dir, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
  return file;
}

const meta = { type: 'session_meta', timestamp: '2026-12-20T10:00:00Z', payload: { id: 's1', cwd: '/Users/x/code' } };
const tc = (used, usage) => ({
  type: 'event_msg', timestamp: '2026-12-20T10:01:00Z',
  payload: {
    type: 'token_count',
    info: { total_token_usage: usage },
    rate_limits: { plan_type: 'plus', primary: { used_percent: used, window_minutes: 300, resets_at: 1798000000 }, secondary: null },
  },
});
const U = (total) => ({
  input_tokens: total, cached_input_tokens: 0, cache_write_input_tokens: 0,
  output_tokens: 0, reasoning_output_tokens: 0, total_tokens: total,
});

test('reader ingests a file and only appended bytes on the second scan', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-usage-'));
  const file = writeRollout(dir, '2026/12/20/rollout-1.jsonl', [meta, tc(10, U(100))]);
  const reader = new RolloutReader(dir);
  assert.equal(reader.scan(), true);
  assert.equal(reader.aggregate.rateLimits.raw.primary.used_percent, 10);
  assert.equal(reader.files.get(file).offset, fs.statSync(file).size);

  fs.appendFileSync(file, JSON.stringify(tc(55, U(180))) + '\n');
  reader.scan();
  assert.equal(reader.aggregate.rateLimits.raw.primary.used_percent, 55);
  assert.equal(reader.aggregate.allTime.total_tokens, 80, 'delta only, baseline not re-counted');
  assert.equal(reader.scan(), false, 'no new bytes → no change');
});

test('reader keeps a torn trailing line for the next scan', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-usage-'));
  const file = path.join(dir, '2026/12/20/rollout-1.jsonl');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(meta) + '\n' + '{"type":"event_msg","payl');
  const reader = new RolloutReader(dir);
  reader.scan();
  assert.equal(reader.aggregate.rateLimits, null);
  fs.appendFileSync(file, 'oad":{}}' + '\n' + JSON.stringify(tc(77, U(10))) + '\n');
  reader.scan();
  assert.equal(reader.aggregate.rateLimits.raw.primary.used_percent, 77);
});

test('reader tolerates a missing sessions dir', () => {
  const reader = new RolloutReader(path.join(os.tmpdir(), 'does-not-exist-codex-usage'));
  assert.doesNotThrow(() => reader.scan());
  assert.equal(reader.files.size, 0);
});
