// WS hub at /ws. Clients: the device webapp, a browser preview.
// First frame must be {type:'hello', role}. Requests go out as
// {id, type:'request', method, params} and are answered ONLY to the
// requesting socket; usage updates are broadcast to everyone.

import { WebSocketServer } from 'ws';
import { DAEMON_VERSION } from './config.js';
import { log } from './log.js';

const MAX_BUFFERED_STATE_BYTES = 64 * 1024;

export function createHub({ onHello } = {}) {
  const wss = new WebSocketServer({ noServer: true });
  const clients = new Map(); // socket -> {role, info, connectedAt}
  let methods = {};

  function emit(topic, data) {
    const frame = JSON.stringify({
      type: 'event', topic, data, server_timestamp_ms: Date.now(),
    });
    for (const socket of clients.keys()) {
      if (socket.readyState !== socket.OPEN) continue;
      if (socket.bufferedAmount > MAX_BUFFERED_STATE_BYTES) continue; // superseded by the next update
      socket.send(frame);
    }
  }

  function reply(socket, id, payload) {
    if (socket.readyState === socket.OPEN) socket.send(JSON.stringify({ id, ...payload }));
  }

  wss.on('connection', (socket) => {
    socket.on('message', async (raw) => {
      let msg;
      try { msg = JSON.parse(raw.toString()); } catch { return; }

      if (msg.type === 'hello') {
        clients.set(socket, { role: msg.role ?? 'unknown', info: msg.info ?? null, connectedAt: Date.now() });
        reply(socket, msg.id ?? null, { type: 'response', ok: true, data: { daemonVersion: DAEMON_VERSION } });
        try { onHello?.(msg); } catch { /* ignore */ }
        return;
      }

      if (msg.type === 'request') {
        const handler = methods[msg.method];
        if (!handler) {
          reply(socket, msg.id ?? null, { type: 'response', ok: false, error: `unknown method: ${msg.method}` });
          return;
        }
        try {
          reply(socket, msg.id ?? null, { type: 'response', ok: true, data: await handler(msg.params ?? {}) });
        } catch (err) {
          reply(socket, msg.id ?? null, { type: 'response', ok: false, error: err.message });
        }
      }
    });
    socket.on('close', () => clients.delete(socket));
    socket.on('error', () => clients.delete(socket));
  });

  return {
    wss,
    setMethods: (m) => { methods = m; },
    emit,
    rolesOnline: () => [...clients.values()].map((c) => c.role),
  };
}

export { log };
