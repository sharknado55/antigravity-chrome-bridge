let currentState = null;

function applyTokens(tokens) {
  const { theme, brand } = tokens;
  const root = document.documentElement.style;
  root.setProperty('--ag-blue', theme.accentBlue);
  root.setProperty('--ag-indigo', theme.accentIndigo);
  root.setProperty('--ag-violet', theme.accentViolet);
  root.setProperty('--ag-rose', theme.accentRose);
  root.setProperty('--ag-gradient', theme.gradient);
  root.setProperty('--ag-glow', theme.borderGlow);
  root.setProperty('--ag-surface', theme.surface);
  root.setProperty('--ag-surface-elevated', theme.surfaceElevated);
  root.setProperty('--ag-border', theme.surfaceBorder);
  root.setProperty('--ag-text', theme.textPrimary);
  root.setProperty('--ag-muted', theme.textMuted);
  root.setProperty('--ag-ok', theme.statusOk);
  root.setProperty('--ag-warn', theme.statusWarn);
  root.setProperty('--ag-error', theme.statusError);
  document.getElementById('brand-name').textContent = brand.name;
}

function showError(message) {
  const el = document.getElementById('error-banner');
  if (message) {
    el.textContent = message;
    el.hidden = false;
  } else {
    el.textContent = '';
    el.hidden = true;
  }
}

function renderState(state) {
  currentState = state;
  const pill = document.getElementById('status-pill');
  const label = document.getElementById('status-label');
  const labels = {
    connected: 'Connected',
    connecting: 'Connecting',
    error: 'Error',
    disconnected: state.enabled ? 'Offline' : 'Paused',
  };
  pill.dataset.status = state.wsStatus;
  label.textContent = labels[state.wsStatus] || state.wsStatus;

  const portInput = document.getElementById('input-port');
  if (document.activeElement !== portInput && state.port) {
    portInput.value = String(state.port);
  }

  const toggleBtn = document.getElementById('btn-toggle-enabled');
  toggleBtn.textContent = state.enabled ? 'Pause' : 'Resume';

  const groupMeta = document.getElementById('group-meta');
  if (state.groupId != null) {
    groupMeta.textContent =
      state.attachedCount > 0
        ? `Group active · ${state.attachedCount} controlled`
        : 'Group active';
  } else {
    groupMeta.textContent = 'No active group';
  }

  showError(state.lastError || '');
}

async function send(msg) {
  const res = await chrome.runtime.sendMessage(msg);
  if (!res?.ok) {
    showError(res?.error || 'Action failed.');
    return null;
  }
  if (res.state) renderState(res.state);
  return res;
}

document.addEventListener('DOMContentLoaded', async () => {
  const res = await send({ type: 'GET_STATE' });
  if (res?.tokens) applyTokens(res.tokens);

  document.getElementById('btn-open-group').addEventListener('click', () => {
    send({ type: 'OPEN_GROUP_TAB' });
  });

  document.getElementById('btn-attach-tab').addEventListener('click', () => {
    send({ type: 'ATTACH_CURRENT_TAB' });
  });

  document.getElementById('btn-stop').addEventListener('click', () => {
    send({ type: 'STOP_ALL' });
  });

  document.getElementById('btn-save').addEventListener('click', () => {
    const port = Number(document.getElementById('input-port').value);
    const tokenInput = document.getElementById('input-token');
    const payload = {
      type: 'SAVE_SETTINGS',
      enabled: true,
    };
    if (port > 0 && port < 65536) payload.port = port;
    if (tokenInput.value.trim()) {
      payload.token = tokenInput.value.trim();
      tokenInput.value = '';
    }
    send(payload);
  });

  document.getElementById('btn-toggle-enabled').addEventListener('click', () => {
    if (!currentState) return;
    send({ type: 'SAVE_SETTINGS', enabled: !currentState.enabled });
  });
});

chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type === 'STATE_CHANGED' && msg.state) {
    renderState(msg.state);
  }
});
