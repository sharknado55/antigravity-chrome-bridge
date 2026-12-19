(() => {
  if (window.__antigravityBridgeLoaded) return;
  window.__antigravityBridgeLoaded = true;

  const refs = new Map();
  let refCounter = 0;

  let host = null;
  let shadow = null;
  let elBorder = null;
  let elBanner = null;
  let elBannerText = null;
  let elCursor = null;
  let elRipple = null;
  let activeTokens = null;
  let cursorPos = { x: -100, y: -100 };

  function isRestrictedContext() {
    return !document.documentElement;
  }

  function buildSparkleSvg(gradientId) {
    return `
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="${gradientId}" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="var(--ag-blue)" />
            <stop offset="50%" stop-color="var(--ag-violet)" />
            <stop offset="100%" stop-color="var(--ag-rose)" />
          </linearGradient>
        </defs>
        <path d="M12 2C12.7 7.6 16.4 11.3 22 12C16.4 12.7 12.7 16.4 12 22C11.3 16.4 7.6 12.7 2 12C7.6 11.3 11.3 7.6 12 2Z" fill="url(#${gradientId})"/>
      </svg>
    `;
  }

  function buildCursorSvg() {
    return `
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="ag-cursor-grad" x1="2" y1="2" x2="20" y2="20" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="var(--ag-blue)" />
            <stop offset="52%" stop-color="var(--ag-violet)" />
            <stop offset="100%" stop-color="var(--ag-rose)" />
          </linearGradient>
        </defs>
        <path d="M4.2 3.1L19.4 10.6C20.2 11 20.1 12.2 19.2 12.4L12.7 14.1L10.3 20.3C10 21.1 8.8 21.1 8.5 20.2L3.1 4.4C2.8 3.6 3.5 2.8 4.2 3.1Z"
              fill="url(#ag-cursor-grad)" stroke="#FFFFFF" stroke-width="1.5" stroke-linejoin="round"/>
      </svg>
    `;
  }

  function ensureOverlay(tokens) {
    if (isRestrictedContext()) return;
    if (tokens) activeTokens = tokens;
    if (!activeTokens) return;

    const { theme, brand, overlay } = activeTokens;

    if (!host || !host.isConnected) {
      host = document.createElement('div');
      host.setAttribute('data-antigravity-overlay', 'true');
      host.style.cssText = [
        'position: fixed',
        'inset: 0',
        `z-index: ${overlay.zIndex}`,
        'pointer-events: none',
        'margin: 0',
        'padding: 0',
        'border: 0',
        'background: transparent',
      ].join(';');

      shadow = host.attachShadow({ mode: 'closed' });

      const style = document.createElement('style');
      style.textContent = `
        :host {
          all: initial;
          --ag-blue: ${theme.accentBlue};
          --ag-indigo: ${theme.accentIndigo};
          --ag-violet: ${theme.accentViolet};
          --ag-rose: ${theme.accentRose};
          --ag-gradient: ${theme.gradient};
          --ag-glow: ${theme.borderGlow};
          --ag-glow-alt: ${theme.borderGlowAlt};
          --ag-surface: ${theme.surface};
          --ag-text: ${theme.textPrimary};
          --ag-border-w: ${overlay.borderWidthPx}px;
        }

        .ag-border {
          position: fixed;
          inset: 0;
          pointer-events: none;
          box-sizing: border-box;
          border: var(--ag-border-w) solid transparent;
          background:
            linear-gradient(transparent, transparent) padding-box,
            var(--ag-gradient) border-box;
          -webkit-mask:
            linear-gradient(#fff 0 0) padding-box,
            linear-gradient(#fff 0 0);
          -webkit-mask-composite: xor;
          mask-composite: exclude;
          opacity: 0;
          transition: opacity 200ms ease;
        }

        .ag-glow {
          position: fixed;
          inset: 0;
          pointer-events: none;
          box-shadow:
            inset 0 0 0 1px var(--ag-glow),
            inset 0 0 22px 2px var(--ag-glow),
            inset 0 0 42px 0 var(--ag-glow-alt);
          opacity: 0;
          transition: opacity 220ms ease;
          animation: ag-pulse 2.6s ease-in-out infinite;
        }

        @keyframes ag-pulse {
          0%, 100% { filter: brightness(0.95); }
          50% { filter: brightness(1.18); }
        }

        .ag-banner {
          position: fixed;
          top: 0;
          left: 50%;
          transform: translate(-50%, -110%);
          display: inline-flex;
          align-items: center;
          gap: 8px;
          padding: 6px 8px 6px 12px;
          border-radius: 0 0 12px 12px;
          background: var(--ag-gradient);
          color: #FFFFFF;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          font-size: 12.5px;
          font-weight: 600;
          letter-spacing: 0.01em;
          line-height: 1;
          box-shadow: 0 6px 24px rgba(14, 17, 23, 0.35), 0 0 18px var(--ag-glow);
          pointer-events: auto;
          transition: transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease;
          opacity: 0;
          user-select: none;
          white-space: nowrap;
        }

        .ag-banner-icon {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          background: rgba(14, 17, 23, 0.85);
          border-radius: 999px;
          padding: 3px;
        }

        .ag-banner-text {
          text-shadow: 0 1px 2px rgba(0, 0, 0, 0.25);
        }

        .ag-stop {
          appearance: none;
          border: 1px solid rgba(255, 255, 255, 0.35);
          background: rgba(14, 17, 23, 0.72);
          color: #FFFFFF;
          font: inherit;
          font-size: 11px;
          font-weight: 600;
          padding: 4px 9px;
          border-radius: 999px;
          cursor: pointer;
          margin-left: 4px;
          transition: background 140ms ease, transform 120ms ease;
        }

        .ag-stop:hover {
          background: rgba(14, 17, 23, 0.94);
          transform: scale(1.03);
        }

        .ag-cursor {
          position: fixed;
          top: 0;
          left: 0;
          width: 24px;
          height: 24px;
          pointer-events: none;
          transform: translate3d(-100px, -100px, 0);
          transform-origin: 4px 3px;
          transition: transform ${overlay.cursorDurationMs}ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease;
          opacity: 0;
          filter: drop-shadow(0 3px 8px rgba(14, 17, 23, 0.45));
        }

        .ag-ripple {
          position: fixed;
          top: 0;
          left: 0;
          width: 14px;
          height: 14px;
          border-radius: 999px;
          border: 2px solid var(--ag-violet);
          background: rgba(66, 133, 244, 0.22);
          pointer-events: none;
          opacity: 0;
          transform: translate3d(-100px, -100px, 0) scale(0.4);
        }

        .ag-ripple.is-active {
          animation: ag-ripple-pop 420ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }

        @keyframes ag-ripple-pop {
          0% {
            opacity: 0.95;
            transform: translate3d(var(--rx), var(--ry), 0) scale(0.5);
          }
          100% {
            opacity: 0;
            transform: translate3d(var(--rx), var(--ry), 0) scale(3.1);
          }
        }

        .is-visible .ag-border,
        .is-visible .ag-glow {
          opacity: 1;
        }

        .is-visible .ag-banner {
          opacity: 1;
          transform: translate(-50%, 0);
        }
      `;

      const root = document.createElement('div');
      root.className = 'ag-root';

      elBorder = document.createElement('div');
      elBorder.className = 'ag-border';

      const elGlow = document.createElement('div');
      elGlow.className = 'ag-glow';

      elBanner = document.createElement('div');
      elBanner.className = 'ag-banner';

      const iconWrap = document.createElement('span');
      iconWrap.className = 'ag-banner-icon';
      iconWrap.innerHTML = buildSparkleSvg('ag-sparkle-grad');

      elBannerText = document.createElement('span');
      elBannerText.className = 'ag-banner-text';
      elBannerText.textContent = brand.bannerWorking;

      const stopBtn = document.createElement('button');
      stopBtn.type = 'button';
      stopBtn.className = 'ag-stop';
      stopBtn.textContent = brand.stopLabel;
      stopBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        chrome.runtime.sendMessage({ type: 'STOP_ALL' }).catch(() => {});
      });

      elBanner.append(iconWrap, elBannerText, stopBtn);

      elCursor = document.createElement('div');
      elCursor.className = 'ag-cursor';
      elCursor.innerHTML = buildCursorSvg();

      elRipple = document.createElement('div');
      elRipple.className = 'ag-ripple';

      root.append(elGlow, elBorder, elBanner, elRipple, elCursor);
      shadow.append(style, root);
      document.documentElement.appendChild(host);
    }
  }

  function setVisible(visible, status) {
    if (!shadow) return;
    const root = shadow.querySelector('.ag-root');
    if (!root) return;
    if (visible) {
      root.classList.add('is-visible');
      if (status && elBannerText) elBannerText.textContent = status;
    } else {
      root.classList.remove('is-visible');
      if (elCursor) elCursor.style.opacity = '0';
    }
  }

  function moveCursor(x, y, durationMs) {
    if (!elCursor) return;
    cursorPos = { x, y };
    if (typeof durationMs === 'number') {
      elCursor.style.transition = `transform ${durationMs}ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease`;
    }
    elCursor.style.opacity = '1';
    elCursor.style.transform = `translate3d(${Math.round(x - 4)}px, ${Math.round(y - 3)}px, 0)`;
  }

  function playClickRipple(x, y) {
    if (!elRipple) return;
    elRipple.style.setProperty('--rx', `${Math.round(x - 7)}px`);
    elRipple.style.setProperty('--ry', `${Math.round(y - 7)}px`);
    elRipple.classList.remove('is-active');
    void elRipple.offsetWidth;
    elRipple.classList.add('is-active');
  }

  function isElementVisible(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.closest('[data-antigravity-overlay="true"]')) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
      return false;
    }
    const rect = el.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return false;
    if (rect.bottom < 0 || rect.top > window.innerHeight || rect.right < 0 || rect.left > window.innerWidth) {
      return false;
    }
    return true;
  }

  function getAccessibleLabel(el) {
    const aria = el.getAttribute('aria-label');
    if (aria && aria.trim()) return aria.trim();

    const labelledBy = el.getAttribute('aria-labelledby');
    if (labelledBy) {
      const labelText = labelledBy
        .split(/\s+/)
        .map((id) => document.getElementById(id)?.innerText || '')
        .join(' ')
        .trim();
      if (labelText) return labelText;
    }

    if (el.id) {
      const forLabel = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      if (forLabel?.innerText?.trim()) return forLabel.innerText.trim();
    }

    const placeholder = el.getAttribute('placeholder');
    if (placeholder && placeholder.trim()) return placeholder.trim();

    const title = el.getAttribute('title');
    if (title && title.trim()) return title.trim();

    const value = el.tagName === 'INPUT' && ['button', 'submit', 'reset'].includes(el.type) ? el.value : '';
    if (value && value.trim()) return value.trim();

    const text = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
    return text.slice(0, 80);
  }

  function readPage(maxTextLength = 3000) {
    refs.clear();
    refCounter = 0;

    const selector = [
      'a[href]',
      'button',
      'input:not([type="hidden"])',
      'textarea',
      'select',
      '[role="button"]',
      '[role="link"]',
      '[role="textbox"]',
      '[role="combobox"]',
      '[role="checkbox"]',
      '[role="radio"]',
      '[role="tab"]',
      '[role="menuitem"]',
      '[contenteditable="true"]',
    ].join(',');

    const elements = [];
    const candidates = document.querySelectorAll(selector);
    for (const el of candidates) {
      if (elements.length >= 150) break;
      if (!isElementVisible(el)) continue;

      refCounter += 1;
      const ref = `e${refCounter}`;
      refs.set(ref, el);

      const rect = el.getBoundingClientRect();
      const tag = el.tagName.toLowerCase();
      const role = el.getAttribute('role') || undefined;
      const type = tag === 'input' ? el.type || 'text' : undefined;
      const name = getAccessibleLabel(el);

      const entry = {
        ref,
        tag,
        x: Math.round(rect.left + rect.width / 2),
        y: Math.round(rect.top + rect.height / 2),
        w: Math.round(rect.width),
        h: Math.round(rect.height),
      };
      if (role) entry.role = role;
      if (type) entry.type = type;
      if (name) entry.name = name;
      if (tag === 'input' || tag === 'textarea' || tag === 'select') {
        const val = String(el.value || '').trim();
        if (val && el.type !== 'password') entry.value = val.slice(0, 60);
      }
      if (el.disabled || el.getAttribute('aria-disabled') === 'true') entry.disabled = true;
      if (tag === 'a' && el.getAttribute('href')) {
        entry.href = el.getAttribute('href').slice(0, 120);
      }
      elements.push(entry);
    }

    const bodyText = (document.body?.innerText || '')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
      .slice(0, maxTextLength);

    return {
      url: location.href,
      title: document.title,
      viewport: {
        width: window.innerWidth,
        height: window.innerHeight,
        scrollX: Math.round(window.scrollX),
        scrollY: Math.round(window.scrollY),
        scrollHeight: document.documentElement.scrollHeight,
      },
      elements,
      text: bodyText,
    };
  }

  function resolveRef(ref, scrollIntoView = true) {
    const el = refs.get(ref);
    if (!el || !el.isConnected) {
      throw new Error(`Element ref "${ref}" not found or detached. Call browser_read_page again.`);
    }
    if (scrollIntoView) {
      el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    }
    const rect = el.getBoundingClientRect();
    return {
      ref,
      tag: el.tagName.toLowerCase(),
      name: getAccessibleLabel(el),
      x: Math.round(rect.left + rect.width / 2),
      y: Math.round(rect.top + rect.height / 2),
    };
  }

  async function waitForCondition({ selector, text, timeoutMs = 5000 }) {
    const deadline = Date.now() + Math.min(Math.max(timeoutMs, 0), 15000);
    while (Date.now() <= deadline) {
      const selOk = !selector || Boolean(document.querySelector(selector));
      const textOk = !text || (document.body?.innerText || '').includes(text);
      if (selOk && textOk) {
        return { matched: true };
      }
      await new Promise((r) => setTimeout(r, 150));
    }
    return { matched: false };
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg.type !== 'string') return false;

    if (msg.type === 'PING_CONTENT') {
      sendResponse({ ok: true });
      return false;
    }

    if (msg.type === 'OVERLAY_SHOW') {
      ensureOverlay(msg.tokens);
      setVisible(true, msg.status);
      if (msg.showCursor && cursorPos.x > 0 && cursorPos.y > 0) {
        moveCursor(cursorPos.x, cursorPos.y, 0);
      }
      sendResponse({ ok: true });
      return false;
    }

    if (msg.type === 'OVERLAY_STATUS') {
      if (host && elBannerText && msg.status) {
        elBannerText.textContent = msg.status;
      }
      sendResponse({ ok: true });
      return false;
    }

    if (msg.type === 'OVERLAY_HIDE') {
      setVisible(false);
      sendResponse({ ok: true });
      return false;
    }

    if (msg.type === 'OVERLAY_MOVE_CURSOR') {
      ensureOverlay(msg.tokens);
      setVisible(true, msg.status);
      moveCursor(msg.x, msg.y, msg.durationMs);
      sendResponse({ ok: true });
      return false;
    }

    if (msg.type === 'OVERLAY_CLICK_EFFECT') {
      playClickRipple(msg.x, msg.y);
      sendResponse({ ok: true });
      return false;
    }

    if (msg.type === 'DOM_READ_PAGE') {
      try {
        sendResponse({ ok: true, data: readPage(msg.maxTextLength) });
      } catch (err) {
        sendResponse({ ok: false, error: err.message });
      }
      return false;
    }

    if (msg.type === 'DOM_RESOLVE_REF') {
      try {
        sendResponse({ ok: true, data: resolveRef(msg.ref, msg.scrollIntoView !== false) });
      } catch (err) {
        sendResponse({ ok: false, error: err.message });
      }
      return false;
    }

    if (msg.type === 'DOM_WAIT') {
      waitForCondition(msg).then(
        (data) => sendResponse({ ok: true, data }),
        (err) => sendResponse({ ok: false, error: err.message })
      );
      return true;
    }

    return false;
  });
})();
