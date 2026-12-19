# Antigravity Browser Bridge

![Antigravity Browser Bridge preview](assets/preview.png)

A custom Chrome MV3 extension + local Node.js MCP bridge that lets Antigravity control your real logged-in Chrome browser — inside an isolated **`Antigravity`** tab group with a Gemini-accent visual overlay (glowing gradient border, floating status banner with Stop button, and animated cursor with click ripple).

## Project Structure

- `extension/` — Unpacked Chrome MV3 extension
  - `tokens.json` — Single source of truth for brand copy, Gemini accent colors, default port, and tab-group settings (shared by both extension and bridge)
  - `background.js` — WebSocket client, tab group isolation, `chrome.debugger` CDP actions, overlay lifecycle
  - `content.js` — Closed Shadow DOM overlay + DOM element ref collector
  - `popup.html` / `popup.css` / `popup.js` — Status, group controls, and connection settings
- `bridge/` — Local Node.js MCP server (`stdio`) + localhost WebSocket bridge (`127.0.0.1:39217`)
  - `index.js` — Registers 15 MCP browser tools
  - `lib/token.js` — Generates/stores a random 32-byte pairing token at `~/.antigravity-chrome-bridge/token`
  - `lib/ws-bridge.js` — Authenticated localhost WebSocket server (`chrome-extension://` origin + timing-safe token check)
  - `test/smoke.js` — End-to-end MCP stdio + WebSocket auth/origin smoke test

## Setup

### 1. Install bridge dependencies
```bash
git clone https://github.com/sharknado55/antigravity-chrome-bridge.git
cd antigravity-chrome-bridge/bridge
npm install
```

### 2. Add the MCP server to Antigravity
Add this entry to `~/.gemini/config/mcp_config.json` (or via Antigravity's MCP Servers settings), replacing `<path-to-repo>` with where you cloned it:

```json
{
  "mcpServers": {
    "antigravity-chrome": {
      "command": "node",
      "args": [
        "<path-to-repo>/bridge/index.js"
      ]
    }
  }
}
```

Restart or refresh MCP servers in Antigravity so the bridge starts and generates your pairing token.

### 3. Get your pairing token
```bash
cd <path-to-repo>/bridge
npm run print-token
```

### 4. Load the extension in Chrome
Download `antigravity-browser-bridge-extension.zip` from the [latest release](https://github.com/sharknado55/antigravity-chrome-bridge/releases/latest) (and unzip it), or use the `extension/` folder from your clone:

1. Open `chrome://extensions`.
2. Enable **Developer mode** (top right).
3. Click **Load unpacked** and select the `extension/` folder.
4. Click the **Antigravity Browser Bridge** icon in Chrome's toolbar.
5. Paste the pairing token and click **Save & Connect**.

## How Tab Isolation Works

- When Antigravity opens a URL (`browser_new_tab` / `browser_navigate`), it creates a blue **`Antigravity`** tab group and works only inside that group.
- Tabs outside that group are **never** touched unless you explicitly click **Add Current Tab** in the popup.
- Click **Stop** on the floating banner or in the popup at any time to detach the debugger and hide the overlay.

## Tools Exposed

`browser_status`, `browser_list_tabs`, `browser_new_tab`, `browser_switch_tab`, `browser_close_tab`, `browser_navigate`, `browser_read_page`, `browser_screenshot`, `browser_click`, `browser_type`, `browser_press_key`, `browser_scroll`, `browser_wait`, `browser_eval`, `browser_stop`.

## Notes

- Chrome always shows its native `"Antigravity Browser Bridge" started debugging this browser` bar while `chrome.debugger` is attached. That is enforced by Chromium security. (Advanced users can launch Chrome with `--silent-debugger-extension-api` on their shortcut if they choose to suppress it.)
- Restricted pages (`chrome://`, `chrome-extension://`, Chrome Web Store) cannot be scripted by extensions.
- Keep your pairing token private; it guards localhost access alongside the `chrome-extension://` origin check.

## Verify

```bash
cd <path-to-repo>/bridge
npm run smoke
```

## License

[MIT](LICENSE)
