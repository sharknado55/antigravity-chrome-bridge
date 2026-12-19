const KEEPALIVE_ALARM = 'antigravity-keepalive';
const PING_INTERVAL_MS = 20000;
const RECONNECT_DELAYS_MS = [1000, 2000, 4000, 8000, 10000];
const CDP_VERSION = '1.3';

let tokensCache = null;
let ws = null;
let pingTimer = null;
let reconnectTimer = null;
let reconnectAttempt = 0;

const state = {
  port: null,
  token: '',
  enabled: true,
  groupId: null,
  wsStatus: 'disconnected', // 'disconnected' | 'connecting' | 'connected' | 'error'
  lastError: null,
  attachedTabs: new Set(),
};

let initPromise = null;

async function getTokens() {
  if (!tokensCache) {
    const res = await fetch(chrome.runtime.getURL('tokens.json'));
    tokensCache = await res.json();
  }
  return tokensCache;
}

async function ensureInit() {
  if (!initPromise) {
    initPromise = (async () => {
      const tokens = await getTokens();
      const stored = await chrome.storage.local.get(['port', 'token', 'enabled', 'groupId']);
      state.port = Number(stored.port) || tokens.bridge.defaultPort;
      state.token = typeof stored.token === 'string' ? stored.token : '';
      state.enabled = stored.enabled !== false;
      state.groupId = typeof stored.groupId === 'number' ? stored.groupId : null;
      await verifyGroupExists();
    })();
  }
  return initPromise;
}

function isMacPlatform() {
  return /mac/i.test(globalThis.navigator?.platform || globalThis.navigator?.userAgent || '');
}

function isScriptableUrl(url) {
  if (!url) return false;
  return /^(https?:|file:)/i.test(url);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function clearTimers() {
  if (pingTimer) {
    clearInterval(pingTimer);
    pingTimer = null;
  }
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
}

async function saveSettings(patch) {
  await ensureInit();
  if (typeof patch.port === 'number' && patch.port > 0 && patch.port < 65536) {
    state.port = patch.port;
  }
  if (typeof patch.token === 'string') {
    state.token = patch.token.trim();
  }
  if (typeof patch.enabled === 'boolean') {
    state.enabled = patch.enabled;
  }
  await chrome.storage.local.set({
    port: state.port,
    token: state.token,
    enabled: state.enabled,
  });
}

async function saveGroupId(groupId) {
  state.groupId = typeof groupId === 'number' ? groupId : null;
  await chrome.storage.local.set({ groupId: state.groupId });
}

function notifyPopup() {
  chrome.runtime.sendMessage({ type: 'STATE_CHANGED', state: getPublicState() }).catch(() => {});
}

function getPublicState() {
  return {
    port: state.port,
    hasToken: Boolean(state.token),
    enabled: state.enabled,
    groupId: state.groupId,
    wsStatus: state.wsStatus,
    lastError: state.lastError,
    attachedCount: state.attachedTabs.size,
  };
}

function scheduleReconnect() {
  if (!state.enabled || !state.token) return;
  if (reconnectTimer) return;
  const delay = RECONNECT_DELAYS_MS[Math.min(reconnectAttempt, RECONNECT_DELAYS_MS.length - 1)];
  reconnectAttempt += 1;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connectWebSocket();
  }, delay);
}

function disconnectWebSocket(reason = null) {
  clearTimers();
  if (ws) {
    try {
      ws.onclose = null;
      ws.onerror = null;
      ws.onmessage = null;
      ws.close();
    } catch {}
    ws = null;
  }
  state.wsStatus = reason ? 'error' : 'disconnected';
  state.lastError = reason;
  notifyPopup();
}

async function connectWebSocket() {
  await ensureInit();
  if (!state.enabled || !state.token) {
    disconnectWebSocket(null);
    return;
  }
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
    return;
  }

  clearTimers();
  const tokens = await getTokens();
  const url = `ws://${tokens.bridge.host}:${state.port}/?token=${encodeURIComponent(state.token)}`;

  state.wsStatus = 'connecting';
  state.lastError = null;
  notifyPopup();

  try {
    const socket = new WebSocket(url);
    ws = socket;

    socket.onopen = () => {
      if (ws !== socket) return;
      reconnectAttempt = 0;
      state.wsStatus = 'connected';
      state.lastError = null;
      notifyPopup();

      socket.send(
        JSON.stringify({
          type: 'hello',
          version: chrome.runtime.getManifest().version,
          groupId: state.groupId,
        })
      );

      pingTimer = setInterval(() => {
        if (ws === socket && socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({ type: 'ping' }));
        }
      }, PING_INTERVAL_MS);
    };

    socket.onmessage = (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }
      if (!msg || msg.type === 'pong') return;
      if (msg.type === 'request' && msg.id != null) {
        handleBridgeRequest(msg.command, msg.params || {})
          .then((result) => {
            if (ws === socket && socket.readyState === WebSocket.OPEN) {
              socket.send(JSON.stringify({ type: 'response', id: msg.id, ok: true, result }));
            }
          })
          .catch((err) => {
            if (ws === socket && socket.readyState === WebSocket.OPEN) {
              socket.send(
                JSON.stringify({
                  type: 'response',
                  id: msg.id,
                  ok: false,
                  error: err?.message || String(err),
                })
              );
            }
          });
      }
    };

    socket.onerror = () => {
      if (ws !== socket) return;
      state.lastError = `Cannot reach bridge on ${tokens.bridge.host}:${state.port}`;
      state.wsStatus = 'error';
      notifyPopup();
    };

    socket.onclose = (event) => {
      if (ws !== socket) return;
      ws = null;
      clearTimers();
      if (event.code === 4001) {
        state.wsStatus = 'error';
        state.lastError = 'Invalid pairing token. Copy the latest token from your bridge.';
        notifyPopup();
        return;
      }
      if (state.wsStatus !== 'error') {
        state.wsStatus = 'disconnected';
      }
      notifyPopup();
      scheduleReconnect();
    };
  } catch (err) {
    state.wsStatus = 'error';
    state.lastError = err?.message || String(err);
    notifyPopup();
    scheduleReconnect();
  }
}

async function verifyGroupExists() {
  if (state.groupId == null) return false;
  try {
    await chrome.tabGroups.get(state.groupId);
    return true;
  } catch {
    await saveGroupId(null);
    return false;
  }
}

async function getGroupTabs() {
  const exists = await verifyGroupExists();
  if (!exists) return [];
  return chrome.tabs.query({ groupId: state.groupId });
}

async function ensureGroupWithTab(tabId) {
  const tokens = await getTokens();
  const exists = await verifyGroupExists();
  let groupId;
  if (exists) {
    groupId = await chrome.tabs.group({ groupId: state.groupId, tabIds: tabId });
  } else {
    groupId = await chrome.tabs.group({ tabIds: tabId });
    await saveGroupId(groupId);
  }
  await chrome.tabGroups.update(groupId, {
    title: tokens.brand.groupTitle,
    color: tokens.brand.groupColor,
    collapsed: false,
  });
  notifyPopup();
  return groupId;
}

async function createGroupedTab(url = 'about:blank', active = true) {
  const tab = await chrome.tabs.create({ url, active });
  await ensureGroupWithTab(tab.id);
  return tab;
}

async function requireGroupedTab(tabId) {
  const tabs = await getGroupTabs();
  if (typeof tabId === 'number') {
    const match = tabs.find((t) => t.id === tabId);
    if (!match) {
      throw new Error(
        `Tab ${tabId} is not in the "${(await getTokens()).brand.groupTitle}" group. Open a tab with browser_new_tab or add it from the extension popup.`
      );
    }
    return match;
  }
  if (tabs.length === 0) {
    throw new Error(
      `No tabs in the "${(await getTokens()).brand.groupTitle}" group yet. Call browser_new_tab first.`
    );
  }
  return tabs.find((t) => t.active) || tabs[tabs.length - 1];
}

async function ensureDebugger(tabId) {
  if (state.attachedTabs.has(tabId)) return;
  try {
    await chrome.debugger.attach({ tabId }, CDP_VERSION);
    state.attachedTabs.add(tabId);
    notifyPopup();
  } catch (err) {
    if (String(err?.message || '').includes('Another debugger is already attached')) {
      state.attachedTabs.add(tabId);
      return;
    }
    throw err;
  }
}

async function detachDebugger(tabId) {
  if (!state.attachedTabs.has(tabId)) return;
  state.attachedTabs.delete(tabId);
  try {
    await chrome.debugger.detach({ tabId });
  } catch {}
  notifyPopup();
}

async function cdp(tabId, method, params = {}) {
  await ensureDebugger(tabId);
  return chrome.debugger.sendCommand({ tabId }, method, params);
}

async function sendContentMessage(tabId, message) {
  const tab = await chrome.tabs.get(tabId);
  if (!isScriptableUrl(tab.url)) {
    throw new Error(`Page "${tab.url || 'unknown'}" cannot be scripted (restricted browser page).`);
  }
  try {
    return await chrome.tabs.sendMessage(tabId, message);
  } catch {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
    return chrome.tabs.sendMessage(tabId, message);
  }
}

async function showOverlay(tabId, status) {
  try {
    const tokens = await getTokens();
    await sendContentMessage(tabId, {
      type: 'OVERLAY_SHOW',
      tokens,
      status: status || tokens.brand.bannerWorking,
      showCursor: true,
    });
  } catch {}
}

async function setOverlayStatus(tabId, status) {
  try {
    await sendContentMessage(tabId, { type: 'OVERLAY_STATUS', status });
  } catch {}
}

async function hideOverlay(tabId) {
  try {
    await chrome.tabs.sendMessage(tabId, { type: 'OVERLAY_HIDE' });
  } catch {}
}

async function stopAll() {
  const tabs = await getGroupTabs();
  for (const tab of tabs) {
    await hideOverlay(tab.id);
    await detachDebugger(tab.id);
  }
  for (const tabId of [...state.attachedTabs]) {
    await hideOverlay(tabId);
    await detachDebugger(tabId);
  }
  notifyPopup();
  return { stopped: true };
}

async function waitForTabLoad(tabId, timeoutMs = 15000) {
  const current = await chrome.tabs.get(tabId);
  if (current.status === 'complete') return current;

  return new Promise((resolve) => {
    const timer = setTimeout(async () => {
      chrome.tabs.onUpdated.removeListener(onUpdated);
      try {
        resolve(await chrome.tabs.get(tabId));
      } catch {
        resolve(current);
      }
    }, timeoutMs);

    function onUpdated(id, info, tab) {
      if (id === tabId && info.status === 'complete') {
        clearTimeout(timer);
        chrome.tabs.onUpdated.removeListener(onUpdated);
        resolve(tab);
      }
    }
    chrome.tabs.onUpdated.addListener(onUpdated);
  });
}

function resolveKeySpec(key) {
  const special = {
    Enter: { key: 'Enter', code: 'Enter', keyCode: 13, text: '\r' },
    Tab: { key: 'Tab', code: 'Tab', keyCode: 9 },
    Escape: { key: 'Escape', code: 'Escape', keyCode: 27 },
    Backspace: { key: 'Backspace', code: 'Backspace', keyCode: 8 },
    Delete: { key: 'Delete', code: 'Delete', keyCode: 46 },
    Space: { key: ' ', code: 'Space', keyCode: 32, text: ' ' },
    ' ': { key: ' ', code: 'Space', keyCode: 32, text: ' ' },
    ArrowUp: { key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 },
    ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 },
    ArrowLeft: { key: 'ArrowLeft', code: 'ArrowLeft', keyCode: 37 },
    ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 },
    Home: { key: 'Home', code: 'Home', keyCode: 36 },
    End: { key: 'End', code: 'End', keyCode: 35 },
    PageUp: { key: 'PageUp', code: 'PageUp', keyCode: 33 },
    PageDown: { key: 'PageDown', code: 'PageDown', keyCode: 34 },
  };
  if (special[key]) return special[key];
  if (key.length === 1) {
    const upper = key.toUpperCase();
    const isLetter = /^[A-Z]$/.test(upper);
    const isDigit = /^[0-9]$/.test(upper);
    return {
      key,
      code: isLetter ? `Key${upper}` : isDigit ? `Digit${upper}` : key,
      keyCode: upper.charCodeAt(0),
      text: key,
    };
  }
  return { key, code: key, keyCode: 0 };
}

function modifierBitmask(modifiers = []) {
  let mask = 0;
  for (const mod of modifiers) {
    const m = String(mod).toLowerCase();
    if (m === 'alt') mask |= 1;
    if (m === 'ctrl' || m === 'control') mask |= 2;
    if (m === 'meta' || m === 'cmd' || m === 'command') mask |= 4;
    if (m === 'shift') mask |= 8;
  }
  return mask;
}

async function dispatchKey(tabId, key, modifiers = []) {
  const spec = resolveKeySpec(key);
  const mask = modifierBitmask(modifiers);
  const hasShortcutMod = (mask & (1 | 2 | 4)) !== 0;

  await cdp(tabId, 'Input.dispatchKeyEvent', {
    type: hasShortcutMod || !spec.text ? 'rawKeyDown' : 'keyDown',
    modifiers: mask,
    key: spec.key,
    code: spec.code,
    windowsVirtualKeyCode: spec.keyCode,
    nativeVirtualKeyCode: spec.keyCode,
    text: hasShortcutMod ? undefined : spec.text,
  });

  await cdp(tabId, 'Input.dispatchKeyEvent', {
    type: 'keyUp',
    modifiers: mask,
    key: spec.key,
    code: spec.code,
    windowsVirtualKeyCode: spec.keyCode,
    nativeVirtualKeyCode: spec.keyCode,
  });
}

async function animateCursorTo(tabId, x, y, status) {
  const tokens = await getTokens();
  const durationMs = tokens.overlay.cursorDurationMs;
  try {
    await sendContentMessage(tabId, {
      type: 'OVERLAY_MOVE_CURSOR',
      tokens,
      status: status || tokens.brand.bannerWorking,
      x,
      y,
      durationMs,
    });
    await sleep(Math.min(durationMs + 30, 450));
  } catch {}
}

async function clickAt(tabId, x, y, button = 'left', clickCount = 1) {
  await animateCursorTo(tabId, x, y, 'Clicking…');
  try {
    await sendContentMessage(tabId, { type: 'OVERLAY_CLICK_EFFECT', x, y });
  } catch {}
  await cdp(tabId, 'Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x,
    y,
    button: 'none',
  });
  for (let i = 1; i <= clickCount; i++) {
    await cdp(tabId, 'Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x,
      y,
      button,
      clickCount: i,
    });
    await cdp(tabId, 'Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x,
      y,
      button,
      clickCount: i,
    });
  }
  const tokens = await getTokens();
  await setOverlayStatus(tabId, tokens.brand.bannerWorking);
}

async function resolveTargetCoords(tabId, params) {
  if (params.ref) {
    const res = await sendContentMessage(tabId, {
      type: 'DOM_RESOLVE_REF',
      ref: params.ref,
      scrollIntoView: true,
    });
    if (!res?.ok) throw new Error(res?.error || `Failed to resolve ref ${params.ref}`);
    return res.data;
  }
  if (typeof params.x === 'number' && typeof params.y === 'number') {
    return { x: params.x, y: params.y };
  }
  throw new Error('Provide either "ref" (from browser_read_page) or numeric "x" and "y" coordinates.');
}

async function handleBridgeRequest(command, params) {
  await ensureInit();
  const tokens = await getTokens();

  switch (command) {
    case 'status': {
      const tabs = await getGroupTabs();
      return {
        connected: state.wsStatus === 'connected',
        groupId: state.groupId,
        groupTitle: tokens.brand.groupTitle,
        tabs: tabs.map((t) => ({ id: t.id, title: t.title, url: t.url, active: t.active })),
        attachedTabs: [...state.attachedTabs],
      };
    }

    case 'list_tabs': {
      const tabs = await getGroupTabs();
      return {
        groupId: state.groupId,
        tabs: tabs.map((t) => ({ id: t.id, title: t.title, url: t.url, active: t.active })),
      };
    }

    case 'new_tab': {
      const url = params.url || 'about:blank';
      const tab = await createGroupedTab(url, params.active !== false);
      if (url !== 'about:blank') {
        await waitForTabLoad(tab.id, tokens.bridge.maxWaitMs);
      }
      const fresh = await chrome.tabs.get(tab.id);
      if (isScriptableUrl(fresh.url)) {
        await showOverlay(fresh.id, tokens.brand.bannerWorking);
      }
      return { id: fresh.id, title: fresh.title, url: fresh.url, groupId: state.groupId };
    }

    case 'switch_tab': {
      const tab = await requireGroupedTab(params.tabId);
      await chrome.tabs.update(tab.id, { active: true });
      await showOverlay(tab.id, tokens.brand.bannerWorking);
      return { id: tab.id, title: tab.title, url: tab.url };
    }

    case 'close_tab': {
      const tab = await requireGroupedTab(params.tabId);
      await detachDebugger(tab.id);
      await chrome.tabs.remove(tab.id);
      return { closed: true, id: tab.id };
    }

    case 'navigate': {
      if (!params.url) throw new Error('Missing required "url" parameter.');
      let tab;
      const tabs = await getGroupTabs();
      if (typeof params.tabId === 'number' || tabs.length > 0) {
        tab = await requireGroupedTab(params.tabId);
        await chrome.tabs.update(tab.id, { url: params.url, active: true });
      } else {
        tab = await createGroupedTab(params.url, true);
      }
      await waitForTabLoad(tab.id, tokens.bridge.maxWaitMs);
      const fresh = await chrome.tabs.get(tab.id);
      if (isScriptableUrl(fresh.url)) {
        await showOverlay(fresh.id, tokens.brand.bannerWorking);
      }
      return { id: fresh.id, title: fresh.title, url: fresh.url };
    }

    case 'read_page': {
      const tab = await requireGroupedTab(params.tabId);
      await showOverlay(tab.id, 'Reading page…');
      const res = await sendContentMessage(tab.id, {
        type: 'DOM_READ_PAGE',
        maxTextLength: params.maxTextLength || 3000,
      });
      await setOverlayStatus(tab.id, tokens.brand.bannerWorking);
      if (!res?.ok) throw new Error(res?.error || 'Failed to read page.');
      return { tabId: tab.id, ...res.data };
    }

    case 'screenshot': {
      const tab = await requireGroupedTab(params.tabId);
      await chrome.tabs.update(tab.id, { active: true });
      await showOverlay(tab.id, tokens.brand.bannerWorking);
      const format = params.format === 'jpeg' ? 'jpeg' : 'png';
      const captureParams = { format };
      if (format === 'jpeg') captureParams.quality = params.quality || 82;
      const result = await cdp(tab.id, 'Page.captureScreenshot', captureParams);
      return {
        tabId: tab.id,
        mimeType: format === 'jpeg' ? 'image/jpeg' : 'image/png',
        data: result.data,
      };
    }

    case 'click': {
      const tab = await requireGroupedTab(params.tabId);
      const target = await resolveTargetCoords(tab.id, params);
      await clickAt(tab.id, target.x, target.y, params.button || 'left', params.clickCount || 1);
      return { tabId: tab.id, clicked: target };
    }

    case 'type': {
      const tab = await requireGroupedTab(params.tabId);
      if (typeof params.text !== 'string') throw new Error('Missing required "text" parameter.');
      await setOverlayStatus(tab.id, 'Typing…');
      if (params.ref || (typeof params.x === 'number' && typeof params.y === 'number')) {
        const target = await resolveTargetCoords(tab.id, params);
        await clickAt(tab.id, target.x, target.y, 'left', 1);
        await sleep(60);
      }
      if (params.clear) {
        const mod = isMacPlatform() ? 'Meta' : 'Control';
        await dispatchKey(tab.id, 'a', [mod]);
        await dispatchKey(tab.id, 'Backspace', []);
      }
      await cdp(tab.id, 'Input.insertText', { text: params.text });
      if (params.pressEnter) {
        await dispatchKey(tab.id, 'Enter', []);
      }
      await setOverlayStatus(tab.id, tokens.brand.bannerWorking);
      return { tabId: tab.id, typedLength: params.text.length, pressedEnter: Boolean(params.pressEnter) };
    }

    case 'press_key': {
      const tab = await requireGroupedTab(params.tabId);
      if (!params.key) throw new Error('Missing required "key" parameter.');
      await dispatchKey(tab.id, params.key, params.modifiers || []);
      return { tabId: tab.id, key: params.key, modifiers: params.modifiers || [] };
    }

    case 'scroll': {
      const tab = await requireGroupedTab(params.tabId);
      const amount = Number(params.amount) || 500;
      let deltaX = 0;
      let deltaY = 0;
      switch (params.direction || 'down') {
        case 'up':
          deltaY = -amount;
          break;
        case 'down':
          deltaY = amount;
          break;
        case 'left':
          deltaX = -amount;
          break;
        case 'right':
          deltaX = amount;
          break;
        default:
          throw new Error(`Invalid scroll direction: ${params.direction}`);
      }
      const x = typeof params.x === 'number' ? params.x : 400;
      const y = typeof params.y === 'number' ? params.y : 300;
      await setOverlayStatus(tab.id, 'Scrolling…');
      await cdp(tab.id, 'Input.dispatchMouseEvent', {
        type: 'mouseWheel',
        x,
        y,
        deltaX,
        deltaY,
      });
      await setOverlayStatus(tab.id, tokens.brand.bannerWorking);
      return { tabId: tab.id, direction: params.direction || 'down', amount };
    }

    case 'wait': {
      const tab = await requireGroupedTab(params.tabId);
      const maxWait = tokens.bridge.maxWaitMs;
      if (params.selector || params.text) {
        const res = await sendContentMessage(tab.id, {
          type: 'DOM_WAIT',
          selector: params.selector,
          text: params.text,
          timeoutMs: Math.min(Number(params.ms) || 5000, maxWait),
        });
        if (!res?.ok) throw new Error(res?.error || 'Wait failed.');
        return { tabId: tab.id, ...res.data };
      }
      const ms = Math.min(Math.max(Number(params.ms) || 1000, 0), maxWait);
      await sleep(ms);
      return { tabId: tab.id, waitedMs: ms };
    }

    case 'eval': {
      const tab = await requireGroupedTab(params.tabId);
      if (!params.expression) throw new Error('Missing required "expression" parameter.');
      const res = await cdp(tab.id, 'Runtime.evaluate', {
        expression: params.expression,
        returnByValue: true,
        awaitPromise: true,
      });
      if (res.exceptionDetails) {
        throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'JS evaluation failed.');
      }
      return { tabId: tab.id, value: res.result?.value };
    }

    case 'stop': {
      return stopAll();
    }

    default:
      throw new Error(`Unknown bridge command: ${command}`);
  }
}

// Chrome lifecycle events
chrome.debugger.onDetach.addListener((source) => {
  if (typeof source.tabId === 'number') {
    state.attachedTabs.delete(source.tabId);
    hideOverlay(source.tabId);
    notifyPopup();
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  state.attachedTabs.delete(tabId);
});

chrome.tabGroups.onRemoved.addListener(async (group) => {
  if (group.id === state.groupId) {
    await saveGroupId(null);
    notifyPopup();
  }
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status !== 'complete') return;
  await ensureInit();
  if (state.groupId != null && tab.groupId === state.groupId && isScriptableUrl(tab.url)) {
    if (state.attachedTabs.has(tabId) || state.wsStatus === 'connected') {
      const tokens = await getTokens();
      await showOverlay(tabId, tokens.brand.bannerWorking);
    }
  }
});

// Popup & content-script messages
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || typeof msg.type !== 'string') return false;

  (async () => {
    await ensureInit();
    switch (msg.type) {
      case 'GET_TOKENS':
        return { ok: true, tokens: await getTokens() };

      case 'GET_STATE':
        return { ok: true, state: getPublicState(), tokens: await getTokens() };

      case 'SAVE_SETTINGS':
        await saveSettings(msg);
        disconnectWebSocket(null);
        reconnectAttempt = 0;
        if (state.enabled && state.token) {
          connectWebSocket();
        }
        return { ok: true, state: getPublicState() };

      case 'RECONNECT':
        reconnectAttempt = 0;
        disconnectWebSocket(null);
        if (state.enabled && state.token) {
          connectWebSocket();
        }
        return { ok: true, state: getPublicState() };

      case 'OPEN_GROUP_TAB': {
        const tab = await createGroupedTab('https://www.google.com', true);
        return { ok: true, tabId: tab.id, state: getPublicState() };
      }

      case 'ATTACH_CURRENT_TAB': {
        const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!active) throw new Error('No active tab found.');
        await ensureGroupWithTab(active.id);
        const tokens = await getTokens();
        if (isScriptableUrl(active.url)) {
          await showOverlay(active.id, tokens.brand.bannerWorking);
        }
        return { ok: true, tabId: active.id, state: getPublicState() };
      }

      case 'STOP_ALL':
        await stopAll();
        return { ok: true, state: getPublicState() };

      default:
        return { ok: false, error: `Unknown message type: ${msg.type}` };
    }
  })().then(sendResponse, (err) => {
    sendResponse({ ok: false, error: err?.message || String(err) });
  });

  return true;
});

// Keepalive alarm for MV3 service worker resilience
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === KEEPALIVE_ALARM) {
    ensureInit().then(() => {
      if (state.enabled && state.token && (!ws || ws.readyState === WebSocket.CLOSED)) {
        connectWebSocket();
      }
    });
  }
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create(KEEPALIVE_ALARM, { periodInMinutes: 1 });
  ensureInit().then(() => {
    if (state.enabled && state.token) connectWebSocket();
  });
});

chrome.runtime.onStartup.addListener(() => {
  chrome.alarms.create(KEEPALIVE_ALARM, { periodInMinutes: 1 });
  ensureInit().then(() => {
    if (state.enabled && state.token) connectWebSocket();
  });
});

// Initial boot
chrome.alarms.create(KEEPALIVE_ALARM, { periodInMinutes: 1 });
ensureInit().then(() => {
  if (state.enabled && state.token) connectWebSocket();
});
