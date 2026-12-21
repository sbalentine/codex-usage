import fs from 'node:fs';
import { DAEMON_VERSION, PID_FILE } from './config.js';
import { createHub } from './hub.js';
import { createHttpServer } from './http-server.js';
import { createUsageService } from './usage.js';
import { log } from './log.js';

const hub = createHub();
const usage = createUsageService();

hub.setMethods({
  'codex.ping': async () => ({ daemonVersion: DAEMON_VERSION, files: usage.get()?.fileCount ?? 0 }),
  'codex.usage.get': async () => usage.get(),
});

usage.onUpdate((snap) => hub.emit('codex.usage.update', snap));

let server;
try {
  server = await createHttpServer({ hub, usage });
} catch (err) {
  console.error(`daemon startup failed: ${err.message}`);
  process.exit(1);
}

usage.start();
fs.writeFileSync(PID_FILE, String(process.pid));
log('--', `codex-usage daemon v${DAEMON_VERSION}`);

function shutdown() {
  try { fs.unlinkSync(PID_FILE); } catch {}
  usage.stop();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
