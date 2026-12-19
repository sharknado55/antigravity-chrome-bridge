import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { WebSocket } from 'ws';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const bridgeDir = path.resolve(__dirname, '..');
const testPort = 39299;
const testToken = 'test-token-0123456789abcdef0123456789abcdef';

async function waitForClose(ws) {
  return new Promise((resolve) => {
    ws.once('close', (code) => resolve(code));
  });
}

async function run() {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['index.js'],
    cwd: bridgeDir,
    env: {
      ...process.env,
      BRIDGE_PORT: String(testPort),
      BRIDGE_TOKEN: testToken,
    },
    stderr: 'pipe',
  });

  const client = new Client({ name: 'smoke-test', version: '1.0.0' });
  await client.connect(transport);

  // 1. Check all MCP tools registered
  const { tools } = await client.listTools();
  const names = tools.map((t) => t.name).sort();
  const expected = [
    'browser_click',
    'browser_close_tab',
    'browser_eval',
    'browser_list_tabs',
    'browser_navigate',
    'browser_new_tab',
    'browser_press_key',
    'browser_read_page',
    'browser_screenshot',
    'browser_scroll',
    'browser_status',
    'browser_stop',
    'browser_switch_tab',
    'browser_type',
    'browser_wait',
  ];
  assert.deepEqual(names, expected, `Unexpected tool list: ${names.join(', ')}`);

  // 2. Verify disconnected status
  const statusOff = await client.callTool({ name: 'browser_status', arguments: {} });
  const offPayload = JSON.parse(statusOff.content[0].text);
  assert.equal(offPayload.connected, false);

  // 3. Reject wrong token
  const badTokenWs = new WebSocket(`ws://127.0.0.1:${testPort}/?token=wrong`, {
    origin: 'chrome-extension://abcdefghijklmnop',
  });
  const badTokenCode = await waitForClose(badTokenWs);
  assert.equal(badTokenCode, 4001, `Expected 4001 for wrong token, got ${badTokenCode}`);

  // 4. Reject non-extension origin
  const badOriginWs = new WebSocket(`ws://127.0.0.1:${testPort}/?token=${testToken}`, {
    origin: 'https://evil.example',
  });
  const badOriginCode = await waitForClose(badOriginWs);
  assert.equal(badOriginCode, 4003, `Expected 4003 for bad origin, got ${badOriginCode}`);

  // 5. Connect valid mock extension
  const extWs = new WebSocket(`ws://127.0.0.1:${testPort}/?token=${testToken}`, {
    origin: 'chrome-extension://abcdefghijklmnop',
  });
  await new Promise((resolve, reject) => {
    extWs.once('open', resolve);
    extWs.once('error', reject);
  });

  extWs.on('message', (raw) => {
    const msg = JSON.parse(raw.toString('utf8'));
    if (msg.type !== 'request') return;
    if (msg.command === 'status') {
      extWs.send(
        JSON.stringify({
          type: 'response',
          id: msg.id,
          ok: true,
          result: { connected: true, groupId: 42, groupTitle: 'Antigravity', tabs: [] },
        })
      );
    } else if (msg.command === 'new_tab') {
      extWs.send(
        JSON.stringify({
          type: 'response',
          id: msg.id,
          ok: true,
          result: { id: 7, url: msg.params.url, title: 'Example', groupId: 42 },
        })
      );
    } else if (msg.command === 'screenshot') {
      extWs.send(
        JSON.stringify({
          type: 'response',
          id: msg.id,
          ok: true,
          result: { tabId: 7, mimeType: 'image/png', data: 'iVBORw0KGgo=' },
        })
      );
    } else if (msg.command === 'click') {
      extWs.send(
        JSON.stringify({
          type: 'response',
          id: msg.id,
          ok: true,
          result: { tabId: 7, clicked: { ref: msg.params.ref, x: 120, y: 240 } },
        })
      );
    }
  });

  extWs.send(JSON.stringify({ type: 'hello', version: '1.0.0', groupId: 42 }));
  await new Promise((r) => setTimeout(r, 50));

  // 6. Exercise MCP -> WS -> Mock Extension round-trips
  const statusOn = await client.callTool({ name: 'browser_status', arguments: {} });
  assert.equal(JSON.parse(statusOn.content[0].text).groupId, 42);

  const tabRes = await client.callTool({
    name: 'browser_new_tab',
    arguments: { url: 'https://example.com' },
  });
  assert.equal(JSON.parse(tabRes.content[0].text).id, 7);

  const clickRes = await client.callTool({ name: 'browser_click', arguments: { ref: 'e1' } });
  assert.equal(JSON.parse(clickRes.content[0].text).clicked.x, 120);

  const shotRes = await client.callTool({ name: 'browser_screenshot', arguments: {} });
  assert.equal(shotRes.content[0].type, 'image');
  assert.equal(shotRes.content[0].mimeType, 'image/png');
  assert.equal(shotRes.content[0].data, 'iVBORw0KGgo=');

  extWs.close();
  await client.close();
  console.log('PASS: all 15 MCP tools, auth checks, origin checks, and round-trip calls verified.');
}

run().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
