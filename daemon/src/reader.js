import fs from 'node:fs';
import path from 'node:path';
import { freshAggregate, freshFileState, ingestLine } from './rollout.js';

function walkJsonl(dir, out = []) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out; // sessions dir not created yet — Codex not run on this Mac
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkJsonl(full, out);
    else if (entry.isFile() && entry.name.endsWith('.jsonl')) out.push(full);
  }
  return out;
}

// Incrementally tails every rollout file under the sessions dir. Only bytes
// appended since the previous scan are parsed, so steady-state polls are
// cheap even with 100MB+ of history on disk.
export class RolloutReader {
  constructor(sessionsDir) {
    this.sessionsDir = sessionsDir;
    this.files = new Map(); // path -> freshFileState
    this.aggregate = freshAggregate();
    this.sessions = new Map(); // session id -> session state (latest per file)
  }

  resetFile(state) {
    const fresh = freshFileState(state.path);
    // Preserve nothing except the path: a truncated/rotated file must not
    // double-count. Day buckets were already counted from the old content,
    // which is acceptable — totals are informational, not billing.
    this.files.set(state.path, fresh);
    return fresh;
  }

  scan() {
    const paths = walkJsonl(this.sessionsDir).sort();
    const seen = new Set();
    let changed = false;

    for (const filePath of paths) {
      seen.add(filePath);
      let stat;
      try {
        stat = fs.statSync(filePath);
      } catch {
        continue;
      }
      let state = this.files.get(filePath);
      if (!state) {
        state = freshFileState(filePath);
        this.files.set(filePath, state);
      }
      if (stat.size < state.offset) state = this.resetFile(state);

      if (stat.size === state.offset && !state.partial) continue;

      let chunk;
      try {
        const fd = fs.openSync(filePath, 'r');
        try {
          const length = stat.size - state.offset;
          const buf = Buffer.alloc(length);
          fs.readSync(fd, buf, 0, length, state.offset);
          chunk = buf.toString('utf8');
        } finally {
          fs.closeSync(fd);
        }
      } catch {
        continue;
      }
      state.offset = stat.size;

      const text = state.partial + chunk;
      const nl = text.lastIndexOf('\n');
      if (nl === -1) {
        state.partial = text;
        continue;
      }
      state.partial = text.slice(nl + 1);
      const lines = text.slice(0, nl).split('\n');

      for (const line of lines) {
        if (!line.trim()) continue;
        let record;
        try {
          record = JSON.parse(line);
        } catch {
          continue; // torn write mid-line; next scan resumes after it
        }
        const before = this.aggregate.rateLimits?.at ?? null;
        ingestLine(state, this.aggregate, record);
        if (state.session && !this.sessions.has(state.session.id)) {
          this.sessions.set(state.session.id, state.session);
        }
        if ((this.aggregate.rateLimits?.at ?? null) !== before) changed = true;
      }
      if (lines.length) changed = true;
    }

    // Drop state for files that vanished (pruned history).
    for (const filePath of [...this.files.keys()]) {
      if (!seen.has(filePath)) this.files.delete(filePath);
    }
    return changed;
  }
}
