import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { loadOrCreateToken } from './lib/token.js';
import { createWsBridge } from './lib/ws-bridge.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const tokensPath = path.resolve(__dirname, '../extension/tokens.json');
const tokens = JSON.parse(fs.readFileSync(tokensPath, 'utf8'));

function log(message) {
  process.stderr.write(`[${tokens.brand.name}-chrome-bridge] ${message}\n`);
}

const port = Number(process.env.BRIDGE_PORT) || tokens.bridge.defaultPort;
const host = tokens.bridge.host;
const { token, tokenPath } = loadOrCreateToken(tokens.bridge.tokenFile);

log(`Pairing token file: ${tokenPath}`);

const bridge = createWsBridge({
  host,
  port,
  token,
  commandTimeoutMs: tokens.bridge.commandTimeoutMs,
  log,
});

function jsonResult(data) {
  return {
    content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
  };
}

function errorResult(err) {
  return {
    isError: true,
    content: [{ type: 'text', text: err?.message || String(err) }],
  };
}

function wrap(command, fn) {
  return async (args = {}) => {
    try {
      const data = fn ? await fn(args) : await bridge.sendCommand(command, args);
      return jsonResult(data);
    } catch (err) {
      return errorResult(err);
    }
  };
}

const server = new McpServer({
  name: 'antigravity-chrome-bridge',
  version: '1.0.0',
});

server.tool(
  'browser_status',
  'Check whether the Chrome extension is connected and inspect the active Antigravity tab group.',
  {},
  async () => {
    if (!bridge.isConnected()) {
      return jsonResult({
        connected: false,
        host,
        port,
        tokenPath,
        hint: 'Load extension/ in Chrome (chrome://extensions -> Developer mode -> Load unpacked), paste the pairing token, and click Save & Connect.',
      });
    }
    try {
      return jsonResult(await bridge.sendCommand('status', {}));
    } catch (err) {
      return errorResult(err);
    }
  }
);

server.tool(
  'browser_list_tabs',
  'List tabs currently inside the isolated Antigravity Chrome tab group.',
  {},
  wrap('list_tabs')
);

server.tool(
  'browser_new_tab',
  'Open a URL in a new tab inside the Antigravity tab group (creates the group if needed).',
  {
    url: z.string().optional().describe('URL to open (defaults to about:blank).'),
    active: z.boolean().optional().describe('Whether to focus the new tab (defaults to true).'),
  },
  wrap('new_tab')
);

server.tool(
  'browser_switch_tab',
  'Activate a tab inside the Antigravity tab group by tabId.',
  {
    tabId: z.number().int().describe('Chrome tab ID from browser_list_tabs.'),
  },
  wrap('switch_tab')
);

server.tool(
  'browser_close_tab',
  'Close a tab inside the Antigravity tab group by tabId.',
  {
    tabId: z.number().int().optional().describe('Tab ID to close (defaults to active grouped tab).'),
  },
  wrap('close_tab')
);

server.tool(
  'browser_navigate',
  'Navigate the active grouped tab (or create a new grouped tab) to a URL and wait for it to finish loading.',
  {
    url: z.string().describe('Destination URL.'),
    tabId: z.number().int().optional().describe('Optional grouped tab ID.'),
  },
  wrap('navigate')
);

server.tool(
  'browser_read_page',
  'Read page title, URL, visible text excerpt, and numbered interactive elements ([ref=e1], ...) from a grouped tab.',
  {
    tabId: z.number().int().optional().describe('Optional grouped tab ID.'),
    maxTextLength: z.number().int().min(200).max(20000).optional().describe('Max characters of visible body text.'),
  },
  wrap('read_page')
);

server.tool(
  'browser_screenshot',
  'Capture a screenshot of the active grouped tab (with visual overlay) and return it as an image.',
  {
    tabId: z.number().int().optional().describe('Optional grouped tab ID.'),
    format: z.enum(['png', 'jpeg']).optional().describe('Image format (default png).'),
    quality: z.number().int().min(1).max(100).optional().describe('JPEG quality (1-100).'),
  },
  async (args) => {
    try {
      const res = await bridge.sendCommand('screenshot', args || {});
      return {
        content: [
          {
            type: 'image',
            data: res.data,
            mimeType: res.mimeType,
          },
        ],
      };
    } catch (err) {
      return errorResult(err);
    }
  }
);

server.tool(
  'browser_click',
  'Move the animated Gemini cursor to an element ref or (x, y) viewport coordinates and click.',
  {
    ref: z.string().optional().describe('Element ref from browser_read_page (e.g. "e3").'),
    x: z.number().optional().describe('Viewport X coordinate in CSS pixels.'),
    y: z.number().optional().describe('Viewport Y coordinate in CSS pixels.'),
    button: z.enum(['left', 'right', 'middle']).optional().describe('Mouse button (default left).'),
    clickCount: z.number().int().min(1).max(3).optional().describe('1 for click, 2 for double-click.'),
    tabId: z.number().int().optional().describe('Optional grouped tab ID.'),
  },
  wrap('click')
);

server.tool(
  'browser_type',
  'Optionally focus an element ref or coordinate, optionally clear existing text, type text, and optionally press Enter.',
  {
    text: z.string().describe('Text to insert.'),
    ref: z.string().optional().describe('Element ref to click before typing.'),
    x: z.number().optional().describe('Viewport X coordinate to click before typing.'),
    y: z.number().optional().describe('Viewport Y coordinate to click before typing.'),
    clear: z.boolean().optional().describe('Select all and delete before typing.'),
    pressEnter: z.boolean().optional().describe('Press Enter after typing.'),
    tabId: z.number().int().optional().describe('Optional grouped tab ID.'),
  },
  wrap('type')
);

server.tool(
  'browser_press_key',
  'Press a keyboard key (e.g. Enter, Escape, Tab, ArrowDown, Backspace, a) with optional modifiers.',
  {
    key: z.string().describe('Key name (e.g. Enter, Escape, Tab, ArrowDown, a).'),
    modifiers: z
      .array(z.enum(['Alt', 'Control', 'Meta', 'Shift']))
      .optional()
      .describe('Optional modifier keys.'),
    tabId: z.number().int().optional().describe('Optional grouped tab ID.'),
  },
  wrap('press_key')
);

server.tool(
  'browser_scroll',
  'Scroll the active grouped tab by direction and pixel amount.',
  {
    direction: z.enum(['up', 'down', 'left', 'right']).optional().describe('Scroll direction (default down).'),
    amount: z.number().min(1).max(10000).optional().describe('Scroll distance in pixels (default 500).'),
    x: z.number().optional().describe('Viewport X coordinate for scroll event.'),
    y: z.number().optional().describe('Viewport Y coordinate for scroll event.'),
    tabId: z.number().int().optional().describe('Optional grouped tab ID.'),
  },
  wrap('scroll')
);

server.tool(
  'browser_wait',
  'Wait for a fixed duration (ms) or until a CSS selector / visible text appears in the grouped tab.',
  {
    ms: z.number().int().min(0).max(tokens.bridge.maxWaitMs).optional().describe('Wait duration or timeout in ms.'),
    selector: z.string().optional().describe('Optional CSS selector to wait for.'),
    text: z.string().optional().describe('Optional visible text substring to wait for.'),
    tabId: z.number().int().optional().describe('Optional grouped tab ID.'),
  },
  wrap('wait')
);

server.tool(
  'browser_eval',
  'Evaluate a JavaScript expression inside the active grouped tab and return its JSON-serializable result.',
  {
    expression: z.string().describe('JavaScript expression to evaluate.'),
    tabId: z.number().int().optional().describe('Optional grouped tab ID.'),
  },
  wrap('eval')
);

server.tool(
  'browser_stop',
  'Detach the debugger and hide the Antigravity visual overlay on all grouped tabs (keeps tabs open).',
  {},
  wrap('stop')
);

async function shutdown() {
  await bridge.close();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

const transport = new StdioServerTransport();
await server.connect(transport);
log('MCP stdio server ready.');
