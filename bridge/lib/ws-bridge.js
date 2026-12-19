import { WebSocket, WebSocketServer } from 'ws';
import { tokensEqual } from './token.js';

export function createWsBridge({ host, port, token, commandTimeoutMs, log }) {
  let activeSocket = null;
  let nextId = 1;
  const pending = new Map();

  const wss = new WebSocketServer({ host, port });

  wss.on('listening', () => {
    log(`WebSocket bridge listening on ws://${host}:${port}`);
  });

  wss.on('error', (err) => {
    if (err?.code === 'EADDRINUSE') {
      log(`ERROR: Port ${port} is already in use. Stop the other bridge process or set BRIDGE_PORT.`);
    } else {
      log(`ERROR: WebSocket server error: ${err?.message || err}`);
    }
  });

  function rejectPending(reason) {
    for (const [id, entry] of pending) {
      clearTimeout(entry.timer);
      entry.reject(new Error(reason));
      pending.delete(id);
    }
  }

  wss.on('connection', (socket, req) => {
    const origin = req.headers.origin || '';
    const allowTestClient = process.env.BRIDGE_ALLOW_NO_ORIGIN === '1' && !origin;
    if (!origin.startsWith('chrome-extension://') && !allowTestClient) {
      log(`Rejected WebSocket connection from disallowed origin: ${origin || '(none)'}`);
      socket.close(4003, 'Disallowed origin');
      return;
    }

    let providedToken = '';
    try {
      const parsed = new URL(req.url || '/', `http://${host}:${port}`);
      providedToken = parsed.searchParams.get('token') || '';
    } catch {}

    if (!tokensEqual(providedToken, token)) {
      log('Rejected WebSocket connection: invalid pairing token');
      socket.close(4001, 'Invalid pairing token');
      return;
    }

    if (activeSocket && activeSocket.readyState === WebSocket.OPEN) {
      log('Replacing previous Chrome extension connection.');
      try {
        activeSocket.close(4000, 'Replaced by new connection');
      } catch {}
    }

    activeSocket = socket;
    log('Chrome extension connected.');

    socket.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw.toString('utf8'));
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'ping') {
        if (socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({ type: 'pong' }));
        }
        return;
      }

      if (msg.type === 'hello') {
        log(`Extension ready (v${msg.version || '?'}, groupId=${msg.groupId ?? 'none'})`);
        return;
      }

      if (msg.type === 'response' && msg.id != null) {
        const entry = pending.get(msg.id);
        if (!entry) return;
        pending.delete(msg.id);
        clearTimeout(entry.timer);
        if (msg.ok) {
          entry.resolve(msg.result);
        } else {
          entry.reject(new Error(msg.error || 'Extension command failed.'));
        }
      }
    });

    socket.on('close', () => {
      if (activeSocket === socket) {
        activeSocket = null;
        rejectPending('Chrome extension disconnected.');
        log('Chrome extension disconnected.');
      }
    });

    socket.on('error', (err) => {
      log(`Extension socket error: ${err?.message || err}`);
    });
  });

  function isConnected() {
    return Boolean(activeSocket && activeSocket.readyState === WebSocket.OPEN);
  }

  function sendCommand(command, params = {}) {
    if (!isConnected()) {
      return Promise.reject(
        new Error(
          'Chrome extension is not connected. Open Chrome, load the extension, paste your pairing token, and click "Save & Connect".'
        )
      );
    }

    const id = nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`Timed out waiting for extension response to "${command}".`));
      }, commandTimeoutMs);

      pending.set(id, { resolve, reject, timer });
      activeSocket.send(JSON.stringify({ type: 'request', id, command, params }));
    });
  }

  function close() {
    rejectPending('Bridge shutting down.');
    if (activeSocket) {
      try {
        activeSocket.close();
      } catch {}
      activeSocket = null;
    }
    return new Promise((resolve) => wss.close(() => resolve()));
  }

  return { isConnected, sendCommand, close };
}
