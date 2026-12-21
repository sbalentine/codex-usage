// Pure parsing / aggregation for Codex rollout JSONL files.
//
// Codex appends one JSON object per line to ~/.codex/sessions/**/rollout-*.jsonl.
// The authoritative usage signals are already in those files — no CLI
// subprocess and no account credentials are needed:
//
//   • event_msg / token_count → payload.rate_limits
//       { primary: {used_percent, window_minutes, resets_at}, secondary: …,
//         credits, plan_type, rate_limit_reached_type }
//     and payload.info.total_token_usage (cumulative for the session).
//   • token_usage_record → payload.model only. Its usage fields are
//     per-response / per-turn snapshots that reset between turns and go
//     down between responses — summing them overstates totals by ~1000×.
//   • session_meta → payload.id / cwd / timestamp.
//   • turn_context → payload.model / cwd.
//
// The ONE authoritative token counter is token_count.info.total_token_usage:
// monotonic, session-cumulative, and final value == sum of its deltas.
// Token totals are computed from *deltas* of that counter, so a session that
// spans midnight still attributes each chunk of work to the day it happened.

export const USAGE_FIELDS = [
  'input_tokens',
  'cached_input_tokens',
  'cache_write_input_tokens',
  'output_tokens',
  'reasoning_output_tokens',
  'total_tokens',
];

export function emptyUsage() {
  return Object.fromEntries(USAGE_FIELDS.map((f) => [f, 0]));
}

function addUsage(target, delta) {
  for (const f of USAGE_FIELDS) target[f] += delta[f] || 0;
}

function usageDelta(prev, next) {
  const delta = emptyUsage();
  if (!prev) return delta; // first sighting: baseline only, no double-count
  for (const f of USAGE_FIELDS) {
    const d = (next[f] || 0) - (prev[f] || 0);
    if (d > 0) delta[f] = d;
  }
  return delta;
}

export function dayKey(date) {
  const d = new Date(date);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

export function lastNDays(now = new Date(), n = 7) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    out.push(dayKey(d));
  }
  return out;
}

// Human label for a rate-limit window, from its length in minutes.
export function windowLabel(windowMinutes) {
  if (!windowMinutes) return 'WINDOW';
  if (windowMinutes % 1440 === 0) {
    const days = windowMinutes / 1440;
    return days === 1 ? 'DAILY' : days === 7 ? 'WEEKLY' : `${days} DAY`;
  }
  if (windowMinutes % 60 === 0) {
    const hours = windowMinutes / 60;
    return hours === 1 ? '1 HOUR' : `${hours} HOUR`;
  }
  return `${windowMinutes} MIN`;
}

export function normalizeWindow(raw, key) {
  if (!raw || typeof raw.used_percent !== 'number') return null;
  return {
    key,
    label: windowLabel(raw.window_minutes),
    used: raw.used_percent / 100,
    usedPercent: raw.used_percent,
    windowMinutes: raw.window_minutes ?? null,
    resetsAt: raw.resets_at ? raw.resets_at * 1000 : null,
  };
}

// Shape the newest raw rate_limits payload into the snapshot the webapp uses.
export function normalizeRateLimits(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const limits = [];
  const primary = normalizeWindow(raw.primary, 'primary');
  if (primary) limits.push(primary);
  const secondary = normalizeWindow(raw.secondary, 'secondary');
  if (secondary) limits.push(secondary);
  return {
    limitId: raw.limit_id ?? null,
    limitName: raw.limit_name ?? null,
    planType: raw.plan_type ?? null,
    limits,
    credits: raw.credits ?? null,
    rateLimitReachedType: raw.rate_limit_reached_type ?? null,
    spendControlReached: raw.spend_control_reached ?? null,
    individualLimit: raw.individual_limit ?? null,
  };
}

export function freshFileState(filePath) {
  return {
    path: filePath,
    offset: 0, // bytes consumed
    partial: '', // trailing bytes without a newline yet
    prevUsage: null, // last session-cumulative usage snapshot seen
    session: null, // {id, cwd, startedAt, model, lastActivity, lastUsage}
  };
}

// Feed one decoded JSON line into the per-file state and the aggregate.
// Returns true when the line carried a rate_limits payload.
export function ingestLine(state, agg, record) {
  if (!record || typeof record !== 'object') return false;
  const payload = record.payload && typeof record.payload === 'object' ? record.payload : {};
  const ts = record.timestamp ? Date.parse(record.timestamp) : null;
  const tsValid = ts !== null && !Number.isNaN(ts);

  if (!state.session && payload.id && record.type === 'session_meta') {
    state.session = {
      id: payload.id,
      cwd: payload.cwd ?? null,
      startedAt: tsValid ? ts : null,
      model: null,
      lastActivity: tsValid ? ts : null,
      lastUsage: null,
    };
  }
  const session = state.session;

  if (session && tsValid && ts > (session.lastActivity ?? 0)) {
    session.lastActivity = ts;
  }
  if (session && record.type === 'turn_context' && payload.model) {
    session.model = payload.model;
  }

  let sawRateLimits = false;

  if (record.type === 'event_msg' && payload.type === 'token_count') {
    if (payload.rate_limits && typeof payload.rate_limits === 'object') {
      sawRateLimits = true;
      if (!agg.rateLimits || (tsValid && ts >= agg.rateLimits.at)) {
        agg.rateLimits = { raw: payload.rate_limits, at: tsValid ? ts : Date.now() };
      }
    }
    const usage = payload.info?.total_token_usage;
    if (usage && typeof usage === 'object') {
      const delta = usageDelta(state.prevUsage, usage);
      state.prevUsage = { ...usage };
      if (session) session.lastUsage = { ...usage };
      if (tsValid && Object.values(delta).some((v) => v > 0)) addToDay(agg, ts, delta);
    }
  } else if (record.type === 'token_usage_record' && session && payload.model) {
    session.model = payload.model;
  }
  return sawRateLimits;
}

function addToDay(agg, ts, delta) {
  const key = dayKey(ts);
  if (!agg.days[key]) agg.days[key] = emptyUsage();
  addUsage(agg.days[key], delta);
  addUsage(agg.allTime, delta);
}

export function freshAggregate() {
  return { days: {}, allTime: emptyUsage(), rateLimits: null };
}

function sumDays(agg, keys) {
  const total = emptyUsage();
  for (const k of keys) if (agg.days[k]) addUsage(total, agg.days[k]);
  return total;
}

function recentSessions(sessions, limit = 6, now = Date.now()) {
  return [...sessions.values()]
    .filter((s) => s.id)
    .sort((a, b) => (b.lastActivity ?? 0) - (a.lastActivity ?? 0))
    .slice(0, limit)
    .map((s) => ({
      id: s.id,
      cwd: s.cwd,
      dir: s.cwd ? s.cwd.split('/').filter(Boolean).pop() : null,
      model: s.model,
      startedAt: s.startedAt,
      lastActivity: s.lastActivity,
      active: s.lastActivity ? now - s.lastActivity < 60_000 : false,
      totalTokens: s.lastUsage?.total_tokens ?? null,
    }));
}

// Build the JSON snapshot sent to the webapp.
export function buildSnapshot({ files, aggregate, sessions }, now = new Date()) {
  const days = lastNDays(now, 7);
  const todayKey = days[days.length - 1];
  return {
    updatedAt: now.getTime(),
    source: 'local-rollouts',
    fileCount: files,
    planType: aggregate.rateLimits ? aggregate.rateLimits.raw.plan_type ?? null : null,
    rateLimits: normalizeRateLimits(aggregate.rateLimits?.raw ?? null),
    rateLimitsAt: aggregate.rateLimits?.at ?? null,
    totals: {
      today: aggregate.days[todayKey] ? { ...aggregate.days[todayKey] } : emptyUsage(),
      last7Days: sumDays(aggregate, days),
      allTime: { ...aggregate.allTime },
    },
    last7Days: days.map((key) => ({
      date: key,
      ...(aggregate.days[key] ? { ...aggregate.days[key] } : emptyUsage()),
    })),
    sessions: recentSessions(sessions, 3, now.getTime()),
  };
}
