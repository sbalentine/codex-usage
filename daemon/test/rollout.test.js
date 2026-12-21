import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildSnapshot, dayKey, freshAggregate, freshFileState, ingestLine,
  lastNDays, normalizeRateLimits, windowLabel,
} from '../src/rollout.js';

function meta(id, cwd, ts) {
  return { type: 'session_meta', timestamp: ts, payload: { id, cwd } };
}
function tokenCount(usage, rateLimits, ts) {
  return {
    type: 'event_msg', timestamp: ts,
    payload: { type: 'token_count', info: { total_token_usage: usage }, rate_limits: rateLimits },
  };
}
function usageRecord(cumulative, model, ts, perResponse = cumulative) {
  // turn_token_usage is session-cumulative; usage is the per-response snapshot.
  return {
    type: 'token_usage_record', timestamp: ts,
    payload: { usage: perResponse, turn_token_usage: cumulative, model },
  };
}
const U = (total, input = 0, cached = 0, output = 0) => ({
  input_tokens: input, cached_input_tokens: cached, cache_write_input_tokens: 0,
  output_tokens: output, reasoning_output_tokens: 0, total_tokens: total,
});

test('windowLabel', () => {
  assert.equal(windowLabel(300), '5 HOUR');
  assert.equal(windowLabel(1440), 'DAILY');
  assert.equal(windowLabel(10080), 'WEEKLY');
  assert.equal(windowLabel(60), '1 HOUR');
  assert.equal(windowLabel(90), '90 MIN');
  assert.equal(windowLabel(undefined), 'WINDOW');
});

test('normalizeRateLimits maps primary/secondary and drops nulls', () => {
  const out = normalizeRateLimits({
    limit_id: 'codex', plan_type: 'plus',
    primary: { used_percent: 65, window_minutes: 300, resets_at: 1700000000 },
    secondary: null, credits: { has_credits: false, balance: '0' },
  });
  assert.equal(out.planType, 'plus');
  assert.equal(out.limits.length, 1);
  assert.equal(out.limits[0].label, '5 HOUR');
  assert.equal(out.limits[0].used, 0.65);
  assert.equal(out.limits[0].resetsAt, 1700000000 * 1000);
  assert.equal(normalizeRateLimits(null), null);
});

test('deltas: first sighting is baseline only, later counts only growth', () => {
  const state = freshFileState('x.jsonl');
  const agg = freshAggregate();
  ingestLine(state, agg, meta('s1', '/Users/x/code', '2026-12-20T10:00:00Z'));
  ingestLine(state, agg, tokenCount(U(100, 90, 80, 10), null, '2026-12-20T10:01:00Z'));
  assert.equal(agg.allTime.total_tokens, 0, 'baseline must not count');
  ingestLine(state, agg, tokenCount(U(160, 140, 120, 20), null, '2026-12-20T10:02:00Z'));
  assert.equal(agg.allTime.total_tokens, 60);
  assert.equal(agg.allTime.input_tokens, 50);
  assert.equal(agg.allTime.cached_input_tokens, 40);
  // a smaller cumulative value (restart/compact) never subtracts
  ingestLine(state, agg, tokenCount(U(10, 10, 0, 0), null, '2026-12-20T10:03:00Z'));
  assert.equal(agg.allTime.total_tokens, 60);
});

test('token_usage_record usage fields are ignored for totals (per-response/per-turn snapshots)', () => {
  const state = freshFileState('x.jsonl');
  const agg = freshAggregate();
  ingestLine(state, agg, meta('s1', '/Users/x/code', '2026-12-20T10:00:00Z'));
  ingestLine(state, agg, tokenCount(U(100, 90, 0, 10), null, '2026-12-20T10:01:00Z'));
  // per-response snapshot goes DOWN between responses — must not count
  ingestLine(state, agg, usageRecord(U(50, 40, 0, 10), 'gpt-x', '2026-12-20T10:02:00Z'));
  ingestLine(state, agg, usageRecord(U(200000, 190000, 0, 10), 'gpt-x', '2026-12-20T10:03:00Z'));
  assert.equal(agg.allTime.total_tokens, 0);
  assert.equal(state.session.model, 'gpt-x', 'model is still picked up');
  ingestLine(state, agg, tokenCount(U(150, 140, 0, 10), null, '2026-12-20T10:04:00Z'));
  assert.equal(agg.allTime.total_tokens, 50);
});

test('rate_limits: newest token_count wins', () => {
  const state = freshFileState('x.jsonl');
  const agg = freshAggregate();
  ingestLine(state, agg, tokenCount(U(1), { primary: { used_percent: 10, window_minutes: 300, resets_at: 1 } }, '2026-12-20T10:00:00Z'));
  ingestLine(state, agg, tokenCount(U(2), { primary: { used_percent: 42, window_minutes: 10080, resets_at: 2 } }, '2026-12-20T11:00:00Z'));
  assert.equal(agg.rateLimits.raw.primary.used_percent, 42);
  // older record arriving later must not overwrite
  ingestLine(state, agg, tokenCount(U(3), { primary: { used_percent: 99, window_minutes: 300, resets_at: 3 } }, '2026-12-20T09:00:00Z'));
  assert.equal(agg.rateLimits.raw.primary.used_percent, 42);
});

test('buildSnapshot buckets today / 7d / all-time and lists sessions', () => {
  const state = freshFileState('x.jsonl');
  const agg = freshAggregate();
  const sessions = new Map();
  ingestLine(state, agg, meta('s1', '/Users/x/my-project', '2026-12-20T10:00:00Z'));
  ingestLine(state, agg, tokenCount(U(100, 90, 0, 10), null, '2026-12-20T10:01:00Z'));
  ingestLine(state, agg, tokenCount(U(300, 280, 0, 20), null, '2026-12-20T10:02:00Z'));
  ingestLine(state, agg, usageRecord(U(300, 280, 0, 20), 'gpt-x', '2026-12-20T10:02:00Z'));
  sessions.set('s1', state.session);

  const now = new Date('2026-12-20T12:00:00Z');
  const snap = buildSnapshot({ files: 1, aggregate: agg, sessions }, now);
  assert.equal(snap.totals.today.total_tokens, 200);
  assert.equal(snap.totals.last7Days.total_tokens, 200);
  assert.equal(snap.totals.allTime.total_tokens, 200);
  assert.equal(snap.last7Days.length, 7);
  assert.equal(snap.last7Days.at(-1).date, dayKey(now));
  assert.equal(snap.sessions[0].dir, 'my-project');
  assert.equal(snap.sessions[0].model, 'gpt-x');
  assert.equal(snap.sessions[0].totalTokens, 300);
});

test('lastNDays is chronological and ends today', () => {
  const days = lastNDays(new Date('2026-12-20T12:00:00Z'), 3);
  assert.equal(days.length, 3);
  assert.equal(days[2], '2026-12-20');
  assert.ok(days[0] < days[1] && days[1] < days[2]);
});
