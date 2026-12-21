import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const DAEMON_ROOT = path.resolve(__dirname, '..');
export const PROJECT_ROOT = path.resolve(DAEMON_ROOT, '..');

// 8791: one above claude-thing's 8790, so both can run side by side.
export const PORT = Number(process.env.CODEX_USAGE_PORT) || 8791;
export const HOST = '127.0.0.1';

export const DAEMON_VERSION = JSON.parse(
  fs.readFileSync(path.join(DAEMON_ROOT, 'package.json'), 'utf8'),
).version;

export const WEBPAGE_DIST = path.join(PROJECT_ROOT, 'webpage', 'dist');
export const PID_FILE = path.join(DAEMON_ROOT, '.daemon.pid');

// Where Codex Desktop / the Codex CLI keep rollout JSONL files.
export const CODEX_ROOT =
  process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
export const SESSIONS_DIR = path.join(CODEX_ROOT, 'sessions');

// How often to re-scan for appended rollout lines.
export const POLL_INTERVAL_MS = Number(process.env.CODEX_USAGE_POLL_MS) || 5_000;
