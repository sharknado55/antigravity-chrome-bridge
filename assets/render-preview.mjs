import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const tokens = JSON.parse(fs.readFileSync(path.join(rootDir, 'extension/tokens.json'), 'utf8'));
const { theme, brand } = tokens;

function buildScallopPath(cx, cy, outerR, innerR, lobes) {
  const pts = 180;
  let d = '';
  for (let i = 0; i <= pts; i++) {
    const t = (i / pts) * Math.PI * 2;
    const wave = (Math.cos(t * lobes) + 1) * 0.5;
    const r = innerR + (outerR - innerR) * Math.pow(wave, 0.72);
    const x = cx + Math.cos(t) * r;
    const y = cy + Math.sin(t) * r;
    d += `${i === 0 ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)} `;
  }
  return `${d}Z`;
}

const scallopPath = buildScallopPath(180, 180, 174, 150, 12);

const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${brand.name} — ${brand.extensionName} Preview</title>
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link
      href="https://fonts.googleapis.com/css2?family=Unbounded:wght@300;400;500;700;800;900&family=Plus+Jakarta+Sans:wght@500;600;700;800&display=swap"
      rel="stylesheet"
    />
    <style>
      * {
        box-sizing: border-box;
        margin: 0;
        padding: 0;
      }

      html,
      body {
        width: 1600px;
        height: 900px;
        overflow: hidden;
        background: #070812;
        font-family: "Plus Jakarta Sans", "Segoe UI", system-ui, sans-serif;
        -webkit-font-smoothing: antialiased;
      }

      .canvas {
        position: relative;
        width: 1600px;
        height: 900px;
        overflow: hidden;
        background: linear-gradient(135deg, #0b0d1f 0%, #070914 48%, #0e0c22 100%);
        padding: 70px 84px 66px;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
      }

      .bg-mesh {
        position: absolute;
        inset: -120px;
        pointer-events: none;
        filter: blur(120px);
        opacity: 0.92;
      }

      .orb {
        position: absolute;
        border-radius: 50%;
      }

      .orb-1 {
        width: 820px;
        height: 760px;
        top: -120px;
        right: -40px;
        background: radial-gradient(circle, rgba(155, 114, 203, 0.62) 0%, rgba(110, 114, 245, 0.28) 55%, transparent 78%);
      }

      .orb-2 {
        width: 900px;
        height: 780px;
        bottom: -240px;
        right: -120px;
        background: radial-gradient(circle, rgba(66, 133, 244, 0.56) 0%, rgba(110, 114, 245, 0.24) 52%, transparent 78%);
      }

      .orb-3 {
        width: 860px;
        height: 720px;
        bottom: -260px;
        left: -120px;
        background: radial-gradient(circle, rgba(110, 114, 245, 0.44) 0%, rgba(66, 133, 244, 0.18) 56%, transparent 78%);
      }

      .orb-4 {
        width: 720px;
        height: 620px;
        top: -200px;
        left: -160px;
        background: radial-gradient(circle, rgba(217, 101, 112, 0.28) 0%, rgba(155, 114, 203, 0.16) 52%, transparent 76%);
      }

      .orb-5 {
        width: 680px;
        height: 520px;
        top: 260px;
        left: 380px;
        background: radial-gradient(circle, rgba(66, 133, 244, 0.12) 0%, rgba(155, 114, 203, 0.08) 55%, transparent 78%);
      }

      .grain {
        position: absolute;
        inset: 0;
        opacity: 0.04;
        mix-blend-mode: screen;
        pointer-events: none;
        background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='220' height='220'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='220' height='220' filter='url(%23n)' opacity='1'/%3E%3C/svg%3E");
      }

      .dots {
        position: absolute;
        inset: 0;
        background-image: radial-gradient(rgba(190, 204, 255, 0.2) 1.45px, transparent 1.45px);
        background-size: 16px 16px;
        -webkit-mask-image: radial-gradient(
          ellipse 88% 88% at 50% 48%,
          transparent 24%,
          rgba(0, 0, 0, 0.35) 62%,
          rgba(0, 0, 0, 0.85) 100%
        );
        mask-image: radial-gradient(
          ellipse 88% 88% at 50% 48%,
          transparent 24%,
          rgba(0, 0, 0, 0.35) 62%,
          rgba(0, 0, 0, 0.85) 100%
        );
        pointer-events: none;
      }

      .top-row {
        position: relative;
        z-index: 2;
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
      }

      .copy-col {
        max-width: 1090px;
      }

      .title {
        font-family: "Unbounded", "Plus Jakarta Sans", sans-serif;
        font-size: 118px;
        font-weight: 900;
        line-height: 1.0;
        letter-spacing: -0.042em;
        color: ${theme.textPrimary};
      }

      .subtitle {
        font-family: "Unbounded", "Plus Jakarta Sans", sans-serif;
        margin-top: 22px;
        font-size: 62px;
        font-weight: 300;
        line-height: 1.08;
        letter-spacing: -0.02em;
        color: rgba(245, 247, 255, 0.94);
      }

      .highlights {
        margin-top: 70px;
        display: flex;
        flex-direction: column;
        gap: 18px;
      }

      .pill-row {
        display: flex;
        align-items: center;
        gap: 16px;
        flex-wrap: nowrap;
      }

      .highlights-label {
        font-family: "Plus Jakarta Sans", sans-serif;
        font-size: 32px;
        font-weight: 800;
        color: ${theme.textPrimary};
        letter-spacing: -0.015em;
        margin-right: 4px;
      }

      .pill {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: 11px 22px;
        border-radius: 999px;
        background: #ffffff;
        color: ${theme.surface};
        font-family: "Plus Jakarta Sans", sans-serif;
        font-size: 27px;
        font-weight: 700;
        line-height: 1.15;
        letter-spacing: -0.015em;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.28);
        white-space: nowrap;
      }

      .pill-plus {
        width: 54px;
        height: 54px;
        padding: 0;
        font-size: 32px;
        font-weight: 800;
      }

      .badge-wrap {
        width: 344px;
        height: 344px;
        margin-top: -8px;
        margin-right: -14px;
        flex-shrink: 0;
        filter: drop-shadow(0 24px 48px rgba(66, 133, 244, 0.28));
      }

      .badge-wrap svg {
        width: 100%;
        height: 100%;
        display: block;
      }

      .bottom-row {
        position: relative;
        z-index: 2;
        display: flex;
        justify-content: space-between;
        align-items: flex-end;
      }

      .repo-pill {
        display: inline-flex;
        align-items: center;
        gap: 16px;
        padding: 10px 30px 10px 10px;
        border-radius: 999px;
        background: #ffffff;
        box-shadow: 0 12px 32px rgba(0, 0, 0, 0.35);
      }

      .repo-icon {
        width: 56px;
        height: 56px;
        border-radius: 50%;
        background: ${theme.surface};
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.08);
      }

      .repo-url {
        font-family: "Plus Jakarta Sans", sans-serif;
        font-size: 24px;
        font-weight: 700;
        letter-spacing: -0.015em;
        background: ${theme.gradient};
        -webkit-background-clip: text;
        background-clip: text;
        color: transparent;
        white-space: nowrap;
      }

      .right-cta {
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        gap: 16px;
      }

      .version {
        font-family: "Unbounded", "Plus Jakarta Sans", sans-serif;
        font-size: 138px;
        font-weight: 800;
        line-height: 0.9;
        letter-spacing: -0.04em;
        background: linear-gradient(135deg, #b8d0ff 0%, #c8b6ff 55%, #f0b6c6 100%);
        -webkit-background-clip: text;
        background-clip: text;
        color: transparent;
      }

      .cta-line {
        font-family: "Unbounded", "Plus Jakarta Sans", sans-serif;
        font-size: 25px;
        font-weight: 500;
        letter-spacing: -0.015em;
        color: ${theme.textPrimary};
        display: inline-flex;
        align-items: center;
        gap: 12px;
      }
    </style>
  </head>
  <body>
    <main class="canvas">
      <div class="bg-mesh" aria-hidden="true">
        <div class="orb orb-1"></div>
        <div class="orb orb-2"></div>
        <div class="orb orb-3"></div>
        <div class="orb orb-4"></div>
        <div class="orb orb-5"></div>
      </div>
      <div class="dots" aria-hidden="true"></div>
      <div class="grain" aria-hidden="true"></div>

      <section class="top-row">
        <div class="copy-col">
          <h1 class="title">${brand.name}</h1>
          <p class="subtitle">Browser Bridge</p>

          <div class="highlights">
            <div class="pill-row">
              <span class="highlights-label">Highlights:</span>
              <span class="pill">Isolated Tab Group</span>
              <span class="pill">Animated Cursor</span>
            </div>
            <div class="pill-row">
              <span class="pill">15 MCP Tools</span>
              <span class="pill">Screenshot &amp; DOM</span>
              <span class="pill pill-plus">+</span>
            </div>
          </div>
        </div>

        <div class="badge-wrap" aria-hidden="true">
          <svg width="360" height="360" viewBox="0 0 360 360" fill="none">
            <defs>
              <linearGradient id="scallop-grad" x1="0" y1="0" x2="360" y2="360" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stop-color="#BCD4FF" />
                <stop offset="52%" stop-color="#CDBAFF" />
                <stop offset="100%" stop-color="#F2B8C6" />
              </linearGradient>
              <linearGradient id="sparkle-hero" x1="108" y1="108" x2="252" y2="252" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stop-color="${theme.accentBlue}" />
                <stop offset="48%" stop-color="${theme.accentViolet}" />
                <stop offset="100%" stop-color="${theme.accentRose}" />
              </linearGradient>
            </defs>
            <path d="${scallopPath}" fill="url(#scallop-grad)" />
            <rect x="86" y="86" width="188" height="188" rx="44" fill="${theme.surface}" />
            <path
              d="M180 108C186 150 210 174 252 180C210 186 186 210 180 252C174 210 150 186 108 180C150 174 174 150 180 108Z"
              fill="url(#sparkle-hero)"
            />
          </svg>
        </div>
      </section>

      <section class="bottom-row">
        <div class="repo-pill">
          <span class="repo-icon" aria-hidden="true">
            <svg width="34" height="34" viewBox="0 0 24 24" fill="none">
              <defs>
                <linearGradient id="sparkle-mini" x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stop-color="${theme.accentBlue}" />
                  <stop offset="50%" stop-color="${theme.accentViolet}" />
                  <stop offset="100%" stop-color="${theme.accentRose}" />
                </linearGradient>
              </defs>
              <path
                d="M12 2C12.7 7.6 16.4 11.3 22 12C16.4 12.7 12.7 16.4 12 22C11.3 16.4 7.6 12.7 2 12C7.6 11.3 11.3 7.6 12 2Z"
                fill="url(#sparkle-mini)"
              />
            </svg>
          </span>
          <span class="repo-url">github.com/sharknado55/antigravity-chrome-bridge</span>
        </div>

        <div class="right-cta">
          <div class="version">v1.0</div>
          <div class="cta-line">Get the extension on GitHub <span aria-hidden="true">&#8594;</span></div>
        </div>
      </section>
    </main>
  </body>
</html>
`;

const htmlPath = path.join(__dirname, 'preview.html');
const pngPath = path.join(__dirname, 'preview.png');
fs.writeFileSync(htmlPath, html, 'utf8');

const chromeCandidates = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];
const chromePath = chromeCandidates.find((p) => fs.existsSync(p));
if (!chromePath) {
  throw new Error('Could not find Chrome or Edge binary for headless screenshot.');
}

const fileUrl = `file:///${htmlPath.replace(/\\/g, '/')}`;
execFileSync(
  chromePath,
  [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--window-size=1600,900',
    '--force-device-scale-factor=1',
    '--virtual-time-budget=5000',
    `--screenshot=${pngPath}`,
    fileUrl,
  ],
  { stdio: 'inherit' }
);

console.log(`Rendered ${pngPath}`);
