import { buildSnapshot } from './rollout.js';
import { RolloutReader } from './reader.js';
import { SESSIONS_DIR, POLL_INTERVAL_MS } from './config.js';
import { log } from './log.js';

// Owns the reader and the last good snapshot. Emits `codex.usage.update`
// whenever a scan appended new data.
export function createUsageService({ sessionsDir = SESSIONS_DIR, pollMs = POLL_INTERVAL_MS } = {}) {
  const reader = new RolloutReader(sessionsDir);
  let latest = null;
  let timer = null;
  let listeners = new Set();

  function refresh() {
    let changed = false;
    try {
      changed = reader.scan();
    } catch (err) {
      log('US', `scan failed: ${err.message}`);
    }
    latest = buildSnapshot(
      { files: reader.files.size, aggregate: reader.aggregate, sessions: reader.sessions },
      new Date(),
    );
    if (changed) {
      for (const fn of listeners) {
        try { fn(latest); } catch { /* listener errors must not break the poll */ }
      }
    }
    return latest;
  }

  refresh(); // first scan is synchronous so /api/usage answers immediately

  return {
    start: () => { timer = setInterval(refresh, pollMs); },
    stop: () => { if (timer) clearInterval(timer); timer = null; },
    get: () => latest,
    refresh,
    onUpdate: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
  };
}
