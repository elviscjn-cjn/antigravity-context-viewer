'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const localApi = require('../lib/local-api');

const ROOT = path.join(__dirname, '..');

function findBrowser() {
  const candidates = [
    process.env.AG_CM_TEST_BROWSER,
    process.env.AG_TEST_BROWSER_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium'
  ].filter(Boolean);
  return candidates.find((p) => { try { return fs.existsSync(p); } catch { return false; } }) || null;
}

function parseRgba(s) {
  const m = String(s || '').match(/rgba?\(\s*([0-9.]+)\s*[,\s]\s*([0-9.]+)\s*[,\s]\s*([0-9.]+)(?:\s*[,/]\s*([0-9.]+))?/i);
  if (m) return { r: Math.round(+m[1]), g: Math.round(+m[2]), b: Math.round(+m[3]), a: m[4] === undefined ? 1 : +m[4] };
  const cs = String(s || '').match(/color\(\s*srgb\s+([0-9.]+)\s+([0-9.]+)\s+([0-9.]+)(?:\s*\/\s*([0-9.]+))?/i);
  if (cs) return { r: Math.round(+cs[1] * 255), g: Math.round(+cs[2] * 255), b: Math.round(+cs[3] * 255), a: cs[4] === undefined ? 1 : +cs[4] };
  return null;
}

function parseRgb(s) {
  const c = parseRgba(s);
  return c ? { r: c.r, g: c.g, b: c.b } : null;
}

function compositeOver(fgStr, bgRgb) {
  const c = parseRgba(fgStr);
  if (!c) return bgRgb;
  const a = Math.max(0, Math.min(1, c.a));
  if (a >= 0.999 || !bgRgb) return { r: c.r, g: c.g, b: c.b };
  return {
    r: Math.round(c.r * a + bgRgb.r * (1 - a)),
    g: Math.round(c.g * a + bgRgb.g * (1 - a)),
    b: Math.round(c.b * a + bgRgb.b * (1 - a))
  };
}

function relLum({ r, g, b }) {
  const f = (c) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function contrastRatio(a, b) {
  const l1 = relLum(a), l2 = relLum(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

// All 17 official Antigravity built-in themes (21 mode variants)
const BUILTIN_THEMES = [
  { name: 'Default (Dark)', mode: 'dark', stock: true, seeds: {} },
  { name: 'Default (Light)', mode: 'light', stock: true, seeds: {} },
  { name: 'Default Dark', mode: 'dark', stock: true, seeds: {} },
  { name: 'Default Light', mode: 'light', stock: true, seeds: {} },
  { name: 'Legacy Dark', mode: 'dark', seeds: { background: '#1e1e1e', foreground: '#d4d4d4', card: '#252526', border: '#3c3c3c' } },
  { name: 'Legacy Light', mode: 'light', seeds: { background: '#f8f9fa', foreground: '#212529', card: '#eef1f4', border: '#dee2e6' } },
  { name: 'Catppuccin (Dark / Mocha)', mode: 'dark', seeds: { background: '#1e1e2e', foreground: '#cdd6f4', card: '#313244', border: '#45475a' } },
  { name: 'Catppuccin (Light / Latte)', mode: 'light', seeds: { background: '#eff1f5', foreground: '#4c4f69', card: '#e6e9ef', border: '#ccd0da' } },
  { name: 'Everforest (Dark)', mode: 'dark', seeds: { background: '#2d353b', foreground: '#d3c6aa', card: '#343f44', border: '#475258' } },
  { name: 'Everforest (Light)', mode: 'light', seeds: { background: '#fdf6e3', foreground: '#5c6a72', card: '#f4f0d9', border: '#e0dcc7' } },
  { name: 'Gruvbox Material (Dark)', mode: 'dark', seeds: { background: '#282828', foreground: '#d4be98', card: '#32302f', border: '#504945' } },
  { name: 'Gruvbox Material (Light)', mode: 'light', seeds: { background: '#fbf1c7', foreground: '#654735', card: '#f2e5bc', border: '#d5c4a1' } },
  { name: 'One Light', mode: 'light', seeds: { background: '#fafafa', foreground: '#383a42', card: '#f0f0f1', border: '#dbdbdc' } },
  { name: 'Solarized Light', mode: 'light', seeds: { background: '#fdf6e3', foreground: '#657b83', card: '#eee8d5', border: '#d3cbb7' } },
  { name: 'Dracula', mode: 'dark', seeds: { background: '#282a36', foreground: '#f8f8f2', card: '#343746', border: '#44475a' } },
  { name: 'Monokai', mode: 'dark', seeds: { background: '#272822', foreground: '#f8f8f2', card: '#34352d', border: '#49483e' } },
  { name: 'Nord', mode: 'dark', seeds: { background: '#2e3440', foreground: '#d8dee9', card: '#3b4252', border: '#4c566a88' } },
  { name: 'One Dark Pro', mode: 'dark', seeds: { background: '#282c34', foreground: '#abb2bf', card: '#2f343f', border: '#3e4451' } },
  { name: 'Solarized Dark', mode: 'dark', seeds: { background: '#002b36', foreground: '#93a1a1', card: '#073642', border: '#586e75' } },
  { name: 'Tokyo Night', mode: 'dark', seeds: { background: '#1a1b26', foreground: '#c0caf5', card: '#24283b', border: '#414868' } },
  { name: 'Vesper', mode: 'dark', seeds: { background: '#101010', foreground: '#ffffff', card: '#1c1c1c', border: '#2a2a2a' } }
];

// Unseen external theme parameter scenarios
const EXTERNAL_THEMES = [
  { name: 'external-minimal-bg-only', mode: 'dark', seeds: { background: '#313846' } },
  { name: 'external-strong-keys-derived', mode: 'dark', seeds: { background: '#222b26', card: '#2c3831', border: '#48605388', foreground: '#d9ece2' } },
  { name: 'external-haze-mid-dark-trap', mode: 'dark', seeds: { background: '#414756' } },
  { name: 'external-high-chroma-plum', mode: 'dark', seeds: { background: '#2c1928', foreground: '#d9c5d4' } },
  { name: 'external-warm-cream-low-contrast-fg', mode: 'light', seeds: { background: '#f7ead9', foreground: '#c0a98e' } },
  { name: 'external-oled-pitch-black', mode: 'dark', seeds: { background: '#000000', foreground: '#e5e7eb' } },
  { name: 'external-mint-pastel-light', mode: 'light', seeds: { background: '#e8f5ef' } },
  { name: 'external-cool-slate-oklch-feel', mode: 'dark', seeds: { background: '#26303d', sidebar: '#1f2833', foreground: '#d8e3ee' } }
];

test('Issue #449: local-api extracts official plugin theme schema fields including primaryForeground, *Strong & VS Code workbench keys', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue449-ext-theme-'));
  const themesDir = path.join(dir, 'plugins', 'community-theme', 'themes');
  fs.mkdirSync(themesDir, { recursive: true });
  const configPath = path.join(dir, 'config.json');

  fs.writeFileSync(path.join(themesDir, 'forest-strong.json'), JSON.stringify({
    name: 'Forest Strong',
    mode: 'dark',
    seeds: {
      background: '#222b26',
      foreground: '#d9ece2',
      primary: '#34d399',
      primaryForeground: '#06281c',
      cardStrong: '#2c3831',
      sidebarStrong: '#1b241f',
      borderStrong: '#48605388',
      cardBorderStrong: '#5b7667aa'
    }
  }));
  fs.writeFileSync(path.join(themesDir, 'vscode-panel-only.json'), JSON.stringify({
    name: 'VSCode Panel Only',
    mode: 'dark',
    colors: {
      'panel.background': '#232936',
      'foreground': '#cbd5e1',
      'dropdown.background': '#2d3546',
      'sideBar.border': '#47556988',
      'menu.border': '#64748b88'
    }
  }));

  fs.writeFileSync(configPath, JSON.stringify({
    userSettings: { customThemeSeedsDark: { preset: 'Forest Strong' } }
  }));
  const strongRes = localApi.readHostThemeConfig({ configPath, appStoragePath: path.join(dir, 'none.json') });
  assert.equal(strongRes.seedsDark.background, '#222b26');
  assert.equal(strongRes.seedsDark.card, '#2c3831');
  assert.equal(strongRes.seedsDark.sidebar, '#1b241f');
  assert.equal(strongRes.seedsDark.border, '#48605388');
  assert.equal(strongRes.seedsDark.cardBorder, '#5b7667aa');
  assert.equal(strongRes.seedsDark.primaryForegroundOverride, '#06281c');

  fs.writeFileSync(configPath, JSON.stringify({
    userSettings: { customThemeSeedsDark: { preset: 'VSCode Panel Only' } }
  }));
  const vsRes = localApi.readHostThemeConfig({ configPath, appStoragePath: path.join(dir, 'none.json') });
  assert.equal(vsRes.seedsDark.background, '#232936');
  assert.equal(vsRes.seedsDark.foreground, '#cbd5e1');
  assert.equal(vsRes.seedsDark.card, '#2d3546');
  assert.equal(vsRes.seedsDark.border, '#47556988');
  assert.equal(vsRes.seedsDark.cardBorder, '#64748b88');

  fs.writeFileSync(configPath, JSON.stringify({
    userSettings: {
      customThemeSeedsDark: {
        preset: 'Forest Strong',
        card: 'invalid-color-literal',
        cardStrong: '#33443c'
      }
    }
  }));
  const fallbackStrongRes = localApi.readHostThemeConfig({ configPath, appStoragePath: path.join(dir, 'none.json') });
  assert.equal(fallbackStrongRes.seedsDark.card, '#33443c', 'invalid card literal must fall through to valid cardStrong');

  fs.rmSync(dir, { recursive: true, force: true });
});

test('Issue #449: real browser verifies all 17 built-in themes (21 variants) + unseen external themes across Full Workbench (Packs A-D), Compact Pane & Overlays', async (t) => {
  const browserPath = findBrowser();
  if (!browserPath) {
    t.skip('No local Chromium/Edge executable available');
    return;
  }

  const stylesCss = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'styles.css'), 'utf8');
  const colorsSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'colors.js'), 'utf8');
  const compactSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'compact-right-pane.js'), 'utf8');
  const qaSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'quota-activity.js'), 'utf8');
  const hmSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'heatmap.js'), 'utf8');
  const fbSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'ui-feedback.js'), 'utf8');
  const spSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'status-pill.js'), 'utf8');
  const fspSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'full-session-panel.js'), 'utf8');
  const ubSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'usage-billing-center.js'), 'utf8');

  // Verify FSP main palette parser & Pack C parseHex functionally handle CSS Color 4 color(srgb ...)
  const fspParserMatch = fspSrc.match(/const parseCssColorToRgbTriplet = \(raw\) => \{[\s\S]*?\n    \};/);
  assert.ok(fspParserMatch, 'full-session-panel parseCssColorToRgbTriplet must exist');
  const parseCssColorToRgbTriplet = new Function(`${fspParserMatch[0]}; return parseCssColorToRgbTriplet;`)();
  assert.deepEqual(parseCssColorToRgbTriplet('color(srgb 0.2 0.4 0.6)'), { hex: '#336699', rgb: '51,102,153' });
  assert.deepEqual(parseCssColorToRgbTriplet('color(srgb 20% 40% 60% / 0.85)'), { hex: '#336699', rgb: '51,102,153' });
  assert.deepEqual(parseCssColorToRgbTriplet('color(srgb 1e-5 0.5 1)'), { hex: '#0080ff', rgb: '0,128,255' });
  assert.equal(parseCssColorToRgbTriplet('color(srgb 0.2 0.4 0.6 / 0.02)'), null, 'near-transparent color(srgb) must be rejected');
  const oklabTriplet = parseCssColorToRgbTriplet('oklab(0.62 0.08 -0.10)');
  assert.ok(oklabTriplet && /^#[0-9a-f]{6}$/.test(oklabTriplet.hex), 'parseCssColorToRgbTriplet must parse oklab(...)');
  const oklchTriplet = parseCssColorToRgbTriplet('oklch(0.62 0.12 240deg)');
  assert.ok(oklchTriplet && /^#[0-9a-f]{6}$/.test(oklchTriplet.hex), 'parseCssColorToRgbTriplet must parse oklch(...)');
  assert.equal(parseCssColorToRgbTriplet('oklab(0.62 0.08 -0.10 / 0.01)'), null, 'near-transparent oklab must be rejected');
  assert.match(ubSrc, /ag-host-theme-palette-change/, 'usage-billing-center must invalidate and repaint on ag-host-theme-palette-change');

  // Extract representative live CSS snippets from compact-right-pane, heatmap, quota-activity, ui-feedback
  const extractTemplateCss = (src, marker, endMarker = '`;') => {
    const start = src.indexOf(marker);
    if (start < 0) return '';
    const openTick = src.indexOf('`', start);
    const closeTick = src.indexOf(endMarker, openTick + 1);
    return (openTick > 0 && closeTick > openTick) ? src.slice(openTick + 1, closeTick) : '';
  };

  const compactStyleCss = extractTemplateCss(compactSrc, 'const COMPACT_PANE_CSS =')
    .replace(/\$\{COMPACT_ROOT_ID\}/g, 'ag-compact-right-pane-root');
  const compactTopbarCss = extractTemplateCss(compactSrc, 'const COMPACT_TOPBAR_CSS =')
    .replace(/\$\{COMPACT_TOPBAR_HOST_ID\}/g, 'ag-compact-topbar-strip-host');
  const hmCss = extractTemplateCss(hmSrc, 'st.textContent = `')
    .replace(/\$\{[^}]+\}/g, '');
  const qaCss = extractTemplateCss(qaSrc, 'function omQuotaActivityStyles() {')
    .replace(/\$\{[^}]+\}/g, '');
  const fbCss = extractTemplateCss(fbSrc, 'function buildGlobalUiFeedbackCss() {', '`.trim();')
    .replace(/\$\{GLOBAL_TOAST_ID\}/g, 'ag-global-feedback-toast')
    .replace(/\$\{[^}]+\}/g, '');
  const spCss = extractTemplateCss(spSrc, 'const SHARED_STATUS_TOKEN_CSS =')
    .replace(/\$\{[^}]+\}/g, '');
  const spMenuCss = extractTemplateCss(spSrc, 'const MENU_CSS =')
    .replace(/\$\{SHARED_STATUS_TOKEN_CSS\}/g, '')
    .replace(/\$\{[^}]+\}/g, '');
  assert.ok(compactStyleCss.length > 500 && compactTopbarCss.length > 200 && hmCss.length > 500 && qaCss.length > 500 && fbCss.length > 200 && spCss.length > 500 && spMenuCss.length > 500,
    'extracted component CSS snippets must be non-empty');

  const html = `<!DOCTYPE html>
<html lang="zh-CN" data-theme="dark">
<head>
<meta charset="utf-8">
<title>Theme Engine Matrix Audit</title>
<style id="ext-compact-css"></style>
<style id="ext-hm-css"></style>
<style id="ext-qa-css"></style>
<style id="ext-fb-css"></style>
<style id="ext-sp-css"></style>
<style>#ag-test-sp-menu, #ag-test-sp-menu * { transition: none !important; animation: none !important; }</style>
</head>
<body style="margin:0;">
<div id="ag-context-meter" data-theme="dark" data-dock="page"></div>
<div id="ag-compact-topbar-strip-host" data-theme="dark">topbar</div>
<div id="ag-compact-right-pane-root" data-theme="dark" data-card-layout="true">
  <div class="ag-cp-hdr">
    <button class="ag-cp-hdr-switch-btn" type="button">完整面板</button>
  </div>
</div>
<div data-ag-native-popover-compact="true" data-theme="dark"><div class="ag-cp-row"><span class="ag-cp-name-text">Messages</span></div></div>
<div class="om-hm-wrap" data-theme="dark">
  <div class="om-qa-tooltip is-visible">
    tooltip
    <span class="om-qa-tip-delta is-up" id="ag-test-qa-delta-up">+12.4%</span>
    <span class="om-qa-tip-delta is-down" id="ag-test-qa-delta-down">-8.1%</span>
  </div>
</div>
<div id="ag-global-feedback-toast" class="ag-fb-toast is-visible">toast</div>
<div class="ag-fb-toast is-visible" data-tone="warn" id="ag-test-toast-warn">warn</div>
<div class="ag-fb-toast is-visible" data-tone="err" id="ag-test-toast-err">err</div>
<div id="ag-test-status-pills">
  <span class="ag-status-pill-scope" data-status="none" style="background:var(--ag-status-pill-bg);color:var(--ag-status-pill-text);">none</span>
  <span class="ag-status-pill-scope" data-status="draft" style="background:var(--ag-status-pill-bg);color:var(--ag-status-pill-text);">draft</span>
  <span class="ag-status-pill-scope" data-status="todo" style="background:var(--ag-status-pill-bg);color:var(--ag-status-pill-text);">todo</span>
  <span class="ag-status-pill-scope" data-status="in_progress" style="background:var(--ag-status-pill-bg);color:var(--ag-status-pill-text);">in_progress</span>
  <span class="ag-status-pill-scope" data-status="in_review" style="background:var(--ag-status-pill-bg);color:var(--ag-status-pill-text);">in_review</span>
  <span class="ag-status-pill-scope" data-status="completed" style="background:var(--ag-status-pill-bg);color:var(--ag-status-pill-text);">completed</span>
  <span class="ag-status-pill-scope" data-status="shipped" style="background:var(--ag-status-pill-bg);color:var(--ag-status-pill-text);">shipped</span>
  <span class="ag-status-pill-scope" data-status="canceled" style="background:var(--ag-status-pill-bg);color:var(--ag-status-pill-text);">canceled</span>
  <span class="ag-status-pill-scope" data-status="paused" style="background:var(--ag-status-pill-bg);color:var(--ag-status-pill-text);">paused</span>
  <span class="ag-status-pill-scope" data-status="blocked" style="background:var(--ag-status-pill-bg);color:var(--ag-status-pill-text);">blocked</span>
</div>
<div id="ag-test-sp-menu" class="ag-sp-menu" data-theme="dark" style="position:relative;left:auto;top:auto;animation:none;">
  <div class="ag-sp-menu-hdr" id="ag-test-sp-hdr">Session Status</div>
  <button class="ag-sp-auto-btn" id="ag-test-sp-auto" data-enabled="true" type="button">Auto</button>
  <button class="ag-sp-clear-btn" id="ag-test-sp-clear" type="button">Clear</button>
  <button class="ag-sp-archive-btn" id="ag-test-sp-archive" type="button">Archive</button>
  <div class="ag-sp-feedback" id="ag-test-sp-fb-ok" data-tone="ok">Archived</div>
  <div class="ag-sp-feedback" id="ag-test-sp-fb-err" data-tone="err">Failed</div>
</div>
<div data-testid="conversation-view" style="width:100px;height:40px;"></div>
<div id="ag-test-ub-host" style="width:640px;"></div>
<script>
window.__stylesCss = ${JSON.stringify(stylesCss)};
document.getElementById('ext-compact-css').textContent = ${JSON.stringify(compactStyleCss + '\n' + compactTopbarCss)};
document.getElementById('ext-hm-css').textContent = ${JSON.stringify(hmCss)};
document.getElementById('ext-qa-css').textContent = ${JSON.stringify(qaCss)};
document.getElementById('ext-fb-css').textContent = ${JSON.stringify(fbCss)};
document.getElementById('ext-sp-css').textContent = ${JSON.stringify(spCss + '\n' + spMenuCss)};

const host = document.getElementById('ag-context-meter');
const sr = host.attachShadow({ mode: 'open' });
const st = document.createElement('style');
st.textContent = window.__stylesCss;
sr.appendChild(st);
const panel = document.createElement('div');
panel.id = 'panel';
panel.className = 'ag-panel';
panel.setAttribute('data-panel-docked', 'true');
panel.innerHTML = \`
  <div id="view-context">
    <div id="pane-ctx-session">
      <div id="fsp-root" class="fsp-root">
        <div id="fsp-topchrome" class="fsp-topchrome">
          <div id="fsp-pbar" class="fsp-pbar"><button class="fsp-pbtn fsp-on" type="button">全景</button></div>
          <div class="fsp-guide"><span>guide</span></div>
          <div class="fsp-fb"><div class="fsp-qbox"><input class="fsp-q" type="text" value="q"></div></div>
        </div>
        <div id="fsp-stage" class="fsp-stage">
          <div id="fsp-grid" class="fsp-grid">
            <div id="fsp-card-overview-kpi" class="fsp-card" data-fsp-proto="1"><div class="card"><b>01</b></div></div>
            <div id="fsp-card-execution-trace" class="fsp-card" data-fsp-proto="1"><b>04</b><span class="bad-probe" style="color:var(--bad);">err</span></div>
            <div id="fsp-card-context-inspector" class="fsp-card" data-fsp-proto="1"><b>07</b><span class="bad-probe" style="color:var(--bad);">err</span></div>
            <div id="fsp-card-agent-collab" class="fsp-card" data-fsp-proto="1"><b>11</b><span class="bad-probe" style="color:var(--bad);">err</span></div>
          </div>
        </div>
        <div id="fsp-drawer" class="fsp-on">drawer</div>
        <div id="fsp-proto-tip" class="fsp-proto-tip">tip-a</div>
        <div class="agp-b-tip agp-b-tip-04 show">tip-b</div>
        <div class="fsp-pc-tip">tip-c</div>
        <div id="fsp-pd-tip" class="fsp-pd-tip">tip-d</div>
      </div>
    </div>
  </div>
\`;
sr.appendChild(panel);
window.__host = host;
window.__sr = sr;
window.state = { disposed: false };
window.activeDisposers = new Set();
window.el = (id) => sr.getElementById(id);
window.t = (k) => k;
// Wire real sessionStatusPillCtrl fanout contract so colors.js fanoutThemeToAllSurfaces() directly drives status-pill & menu theme
window.sessionStatusPillCtrl = {
  host: document.getElementById('ag-test-status-pills'),
  lastTheme: '',
  sync(patch) {
    if (patch && (patch.theme === 'light' || patch.theme === 'dark')) {
      this.lastTheme = patch.theme;
      for (const pill of document.querySelectorAll('#ag-test-status-pills .ag-status-pill-scope')) {
        pill.setAttribute('data-theme', patch.theme);
      }
      const menu = document.getElementById('ag-test-sp-menu');
      if (menu) menu.setAttribute('data-theme', patch.theme);
    }
  }
};
window.syncHostChatCanvasBg = (isLight) => {
  const cv = document.querySelector('[data-testid="conversation-view"]');
  const bg = cv ? getComputedStyle(cv).backgroundColor : '';
  if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') {
    host.style.setProperty('--ag-host-chat-bg', bg);
    document.documentElement.style.setProperty('--ag-host-chat-bg', bg);
    return bg;
  }
  host.style.removeProperty('--ag-host-chat-bg');
  document.documentElement.style.removeProperty('--ag-host-chat-bg');
  return '';
};
</script>
<script src="/colors.js"></script>
<script src="/usage-billing-center.js"></script>
</body>
</html>`;

  const server = http.createServer((req, res) => {
    if (req.url === '/colors.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(colorsSrc);
      return;
    }
    if (req.url === '/usage-billing-center.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(ubSrc);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const httpPort = server.address().port;
  const debugPort = 42000 + Math.floor(Math.random() * 7000);
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue449-matrix-'));
  const child = spawn(browserPath, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--disable-extensions',
    '--window-size=1280,820', `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${userDataDir}`, `http://127.0.0.1:${httpPort}/`
  ], { stdio: 'ignore' });

  let ws = null;
  const close = async () => {
    try { ws?.close(); } catch { }
    try { child.kill('SIGKILL'); } catch { }
    await new Promise((r) => setTimeout(r, 120));
    try { server.close(); } catch { }
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  };

  try {
    let target = null;
    const deadline = Date.now() + 12000;
    while (Date.now() < deadline) {
      try {
        const res = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
        if (res.ok) {
          const list = await res.json();
          target = list.find((x) => x.type === 'page' && String(x.url || '').includes(`127.0.0.1:${httpPort}`));
          if (target?.webSocketDebuggerUrl) break;
        }
      } catch { }
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.ok(target?.webSocketDebuggerUrl, 'headless browser CDP target must appear');

    ws = new WebSocket(target.webSocketDebuggerUrl);
    let seq = 0;
    const pending = new Map();
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data || ''));
      if (msg.id && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      }
    });
    const evalJs = async (expression) => {
      const id = ++seq;
      const p = new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
      ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true } }));
      const res = await p;
      if (res?.exceptionDetails) {
        throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text);
      }
      return res?.result?.value;
    };

    for (let i = 0; i < 60; i++) {
      const ready = await evalJs('document.readyState === "complete" && typeof applyTheme === "function"').catch(() => false);
      if (ready) break;
      await new Promise((r) => setTimeout(r, 80));
    }

    const applyAndSample = async (scenario) => {
      return evalJs(`(() => {
        const sc = ${JSON.stringify(scenario)};
        const isLight = sc.mode === 'light';
        setCustomColor('panelBg', sc.panelBg || '');
        document.documentElement.setAttribute('data-theme', sc.mode);
        window.__host.setAttribute('data-theme', sc.mode);
        for (const id of ['ag-compact-topbar-strip-host', 'ag-compact-right-pane-root']) {
          document.getElementById(id).setAttribute('data-theme', sc.mode);
        }
        document.querySelector('[data-ag-native-popover-compact="true"]').setAttribute('data-theme', sc.mode);
        document.querySelector('.om-hm-wrap').setAttribute('data-theme', sc.mode);
        const cv = document.querySelector('[data-testid="conversation-view"]');
        cv.style.backgroundColor = sc.chatCanvasBg || '';
        document.documentElement.style.setProperty('--background', sc.stock ? (isLight ? '#ffffff' : '#181818') : '');
        applyHostThemeConfigSnapshot({
          ok: true,
          mode: sc.mode,
          seedsDark: !isLight ? (sc.seeds || {}) : {},
          seedsLight: isLight ? (sc.seeds || {}) : {}
        });
        applyTheme();
        const sr = window.__sr;
        const gSr = (sel) => {
          const el = sr.querySelector(sel);
          const cs = getComputedStyle(el);
          return { bg: cs.backgroundColor, color: cs.color, border: cs.borderColor, borderWidth: cs.borderTopWidth };
        };
        const gDoc = (sel) => {
          const el = document.querySelector(sel);
          const cs = getComputedStyle(el);
          return { bg: cs.backgroundColor, color: cs.color, border: cs.borderColor, borderWidth: cs.borderTopWidth };
        };
        const statusPills = {};
        for (const pill of document.querySelectorAll('#ag-test-status-pills .ag-status-pill-scope')) {
          const cs = getComputedStyle(pill);
          statusPills[pill.getAttribute('data-status')] = { bg: cs.backgroundColor, color: cs.color };
        }
        return {
          popoverTone: document.documentElement.getAttribute('data-ag-popover-tone'),
          pillSyncedTheme: window.sessionStatusPillCtrl.lastTheme,
          menuTheme: document.getElementById('ag-test-sp-menu')?.getAttribute('data-theme'),
          root: gSr('#fsp-root'),
          pbar: gSr('#fsp-pbar'),
          qbox: gSr('.fsp-qbox'),
          cardA: gSr('#fsp-card-overview-kpi'),
          cardB: gSr('#fsp-card-execution-trace'),
          cardC: gSr('#fsp-card-context-inspector'),
          cardD: gSr('#fsp-card-agent-collab'),
          badB: gSr('#fsp-card-execution-trace .bad-probe'),
          badC: gSr('#fsp-card-context-inspector .bad-probe'),
          badD: gSr('#fsp-card-agent-collab .bad-probe'),
          drawer: gSr('#fsp-drawer'),
          tipB: gSr('.agp-b-tip'),
          compactCard: gDoc('#ag-compact-right-pane-root'),
          compactSwitchBtn: gDoc('#ag-compact-right-pane-root .ag-cp-hdr-switch-btn'),
          compactPopText: gDoc('[data-ag-native-popover-compact="true"] .ag-cp-name-text'),
          qaTooltip: gDoc('.om-qa-tooltip'),
          qaDeltaUp: gDoc('#ag-test-qa-delta-up'),
          qaDeltaDown: gDoc('#ag-test-qa-delta-down'),
          toast: gDoc('#ag-global-feedback-toast'),
          toastWarn: gDoc('#ag-test-toast-warn'),
          toastErr: gDoc('#ag-test-toast-err'),
          spMenu: gDoc('#ag-test-sp-menu'),
          spHdr: gDoc('#ag-test-sp-hdr'),
          spAuto: gDoc('#ag-test-sp-auto'),
          spClear: gDoc('#ag-test-sp-clear'),
          spArchive: gDoc('#ag-test-sp-archive'),
          spFbOk: gDoc('#ag-test-sp-fb-ok'),
          spFbErr: gDoc('#ag-test-sp-fb-err'),
          statusPills
        };
      })()`);
    };

    const allScenarios = [...BUILTIN_THEMES, ...EXTERNAL_THEMES];
    for (const sc of allScenarios) {
      const s = await applyAndSample(sc);
      const isLight = sc.mode === 'light';
      const cardA = parseRgb(s.cardA.bg);
      const cardB = parseRgb(s.cardB.bg);
      const cardC = parseRgb(s.cardC.bg);
      const cardD = parseRgb(s.cardD.bg);
      const pbar = parseRgb(s.pbar.bg);
      const compactCard = parseRgb(s.compactCard.bg);
      const qaTip = parseRgb(s.qaTooltip.bg);
      const toast = parseRgb(s.toast.bg);

      // All 4 prototype card packs (A/B/C/D) must resolve identically to the unified card token
      assert.deepEqual(cardB, cardA, `${sc.name}: Pack B card must match Pack A card`);
      assert.deepEqual(cardC, cardA, `${sc.name}: Pack C card must match Pack A card`);
      assert.deepEqual(cardD, cardA, `${sc.name}: Pack D card must match Pack A card`);

      // Text contrast >= 4.5 WCAG AA across cards, topbar, compact pane, tooltip & toast
      assert.ok(contrastRatio(parseRgb(s.cardA.color), cardA) >= 4.5, `${sc.name}: Pack A card text WCAG AA`);
      assert.ok(contrastRatio(parseRgb(s.cardB.color), cardB) >= 4.5, `${sc.name}: Pack B card text WCAG AA`);
      assert.ok(contrastRatio(parseRgb(s.cardC.color), cardC) >= 4.5, `${sc.name}: Pack C card text WCAG AA`);
      assert.ok(contrastRatio(parseRgb(s.cardD.color), cardD) >= 4.5, `${sc.name}: Pack D card text WCAG AA`);
      assert.ok(contrastRatio(parseRgb(s.compactCard.color), compactCard) >= 4.5, `${sc.name}: Compact pane text WCAG AA`);
      assert.ok(contrastRatio(parseRgb(s.qaTooltip.color), qaTip) >= 4.5, `${sc.name}: Profile tooltip text WCAG AA`);
      assert.ok(contrastRatio(parseRgb(s.qaDeltaUp.color), compositeOver(s.qaDeltaUp.bg, qaTip)) >= 4.5,
        `${sc.name}: Profile tooltip delta.is-up WCAG AA (${s.qaDeltaUp.color} on ${s.qaDeltaUp.bg} over ${s.qaTooltip.bg})`);
      assert.ok(contrastRatio(parseRgb(s.qaDeltaDown.color), compositeOver(s.qaDeltaDown.bg, qaTip)) >= 4.5,
        `${sc.name}: Profile tooltip delta.is-down WCAG AA (${s.qaDeltaDown.color} on ${s.qaDeltaDown.bg} over ${s.qaTooltip.bg})`);
      assert.ok(contrastRatio(parseRgb(s.toast.color), toast) >= 4.5, `${sc.name}: Global toast text WCAG AA`);
      assert.ok(contrastRatio(parseRgb(s.toastWarn.color), parseRgb(s.toastWarn.bg)) >= 4.5, `${sc.name}: Global toast warn text WCAG AA (${s.toastWarn.color} on ${s.toastWarn.bg})`);
      assert.ok(contrastRatio(parseRgb(s.toastErr.color), parseRgb(s.toastErr.bg)) >= 4.5, `${sc.name}: Global toast err text WCAG AA (${s.toastErr.color} on ${s.toastErr.bg})`);
      assert.ok(contrastRatio(parseRgb(s.badB.color), cardB) >= 4.5, `${sc.name}: Pack B --bad WCAG AA (${s.badB.color} on ${s.cardB.bg})`);
      assert.ok(contrastRatio(parseRgb(s.badC.color), cardC) >= 4.5, `${sc.name}: Pack C --bad WCAG AA (${s.badC.color} on ${s.cardC.bg})`);
      assert.ok(contrastRatio(parseRgb(s.badD.color), cardD) >= 4.5, `${sc.name}: Pack D --bad WCAG AA (${s.badD.color} on ${s.cardD.bg})`);
      assert.equal(Object.keys(s.statusPills).length, 10, `${sc.name}: all 10 status-pill states must be audited`);
      for (const [stKey, pill] of Object.entries(s.statusPills)) {
        assert.ok(contrastRatio(parseRgb(pill.color), compositeOver(pill.bg, cardA)) >= 4.5,
          `${sc.name}: status-pill[${stKey}] WCAG AA (${pill.color} on ${pill.bg})`);
      }
      const spMenuBg = parseRgb(s.spMenu.bg);
      for (const [mKey, node] of [['hdr', s.spHdr], ['auto', s.spAuto], ['clear', s.spClear], ['archive', s.spArchive], ['fbOk', s.spFbOk], ['fbErr', s.spFbErr]]) {
        assert.ok(contrastRatio(parseRgb(node.color), compositeOver(node.bg, spMenuBg)) >= 4.5,
          `${sc.name}: status-pill menu[${mKey}] WCAG AA (${node.color} on ${node.bg} over ${s.spMenu.bg}; tone=${s.popoverTone} synced=${s.pillSyncedTheme} menuAttr=${s.menuTheme})`);
      }

      // Compact switch button border must be valid (fixed undefined --ag-cp-border)
      assert.equal(s.compactSwitchBtn.borderWidth, '1px', `${sc.name}: Compact switch button border must render`);

      if (sc.stock) {
        if (!isLight) {
          assert.deepEqual(cardA, { r: 21, g: 21, b: 23 }, `${sc.name}: stock dark card stays #151517`);
        } else {
          assert.deepEqual(cardA, { r: 252, g: 252, b: 253 }, `${sc.name}: stock light card stays #FCFCFD`);
        }
      } else if (!isLight && sc.seeds.background !== '#000000' && sc.seeds.background !== '#101010') {
        // Non-stock dark themes (Nord, One Dark Pro, Dracula, Everforest, etc.) must NEVER stay locked to pure black #151517 / #111215
        assert.notDeepEqual(cardA, { r: 21, g: 21, b: 23 }, `${sc.name}: themed dark card must not lock to obsidian #151517 (${s.cardA.bg})`);
        assert.notDeepEqual(pbar, { r: 17, g: 18, b: 21 }, `${sc.name}: themed dark topbar must not lock to obsidian #111215 (${s.pbar.bg})`);
        assert.deepEqual(compactCard, cardA, `${sc.name}: compact pane card must match workbench card`);
      } else if (isLight) {
        assert.ok(relLum(cardA) > 0.6, `${sc.name}: light card must remain light (${s.cardA.bg})`);
        assert.ok(relLum(qaTip) > 0.6, `${sc.name}: light profile tooltip must remain light (${s.qaTooltip.bg})`);
        assert.ok(relLum(toast) > 0.6, `${sc.name}: light toast must remain light (${s.toast.bg})`);
      }
    }

    // Special external scenario: host config & html/body are stock #181818, ONLY conversation-view canvas paints #2c353f
    const canvasOnly = await applyAndSample({
      name: 'external-chat-canvas-only',
      mode: 'dark',
      stock: true,
      seeds: {},
      chatCanvasBg: '#2c353f'
    });
    const canvasCard = parseRgb(canvasOnly.cardA.bg);
    assert.notDeepEqual(canvasCard, { r: 21, g: 21, b: 23 }, `Chat-canvas-only external theme must adapt cards away from #151517 (${canvasOnly.cardA.bg})`);
    assert.ok(canvasCard.b > canvasCard.r, `Chat-canvas-only external theme card must preserve cool blue-slate tint (${canvasOnly.cardA.bg})`);
    assert.ok(contrastRatio(parseRgb(canvasOnly.cardA.color), canvasCard) >= 4.5, 'Chat-canvas-only card text WCAG AA');

    // Mixed polarity guard 1: light host + forced dark panel tone must keep Packs A-D & Toast warn/err readable (>=4.5:1)
    const mixedDark = await applyAndSample({
      name: 'mixed-light-host-dark-panel',
      mode: 'light',
      stock: true,
      panelBg: '#1b1d24',
      seeds: {}
    });
    const mixedCardA = parseRgb(mixedDark.cardA.bg);
    const mixedCardC = parseRgb(mixedDark.cardC.bg);
    const mixedCardD = parseRgb(mixedDark.cardD.bg);
    assert.equal(mixedDark.popoverTone, 'dark', 'Forced dark panel must expose data-ag-popover-tone=dark');
    assert.equal(mixedDark.pillSyncedTheme, 'dark', 'colors.js fanout must pass popoverTone=dark to sessionStatusPillCtrl');
    assert.ok(relLum(mixedCardA) < 0.15, `Forced dark panel on light host must keep Pack A dark (${mixedDark.cardA.bg})`);
    assert.deepEqual(mixedCardC, mixedCardA, 'Pack C must respect data-panel-tone=dark on light host');
    assert.deepEqual(mixedCardD, mixedCardA, 'Pack D must respect data-panel-tone=dark on light host');
    assert.ok(contrastRatio(parseRgb(mixedDark.toastWarn.color), parseRgb(mixedDark.toastWarn.bg)) >= 4.5,
      `Mixed light-host/dark-panel toast warn WCAG AA (${mixedDark.toastWarn.color} on ${mixedDark.toastWarn.bg})`);
    assert.ok(contrastRatio(parseRgb(mixedDark.toastErr.color), parseRgb(mixedDark.toastErr.bg)) >= 4.5,
      `Mixed light-host/dark-panel toast err WCAG AA (${mixedDark.toastErr.color} on ${mixedDark.toastErr.bg})`);
    const mdQaTip = parseRgb(mixedDark.qaTooltip.bg);
    assert.ok(contrastRatio(parseRgb(mixedDark.qaDeltaUp.color), compositeOver(mixedDark.qaDeltaUp.bg, mdQaTip)) >= 4.5,
      `Mixed light-host/dark-panel delta.is-up WCAG AA`);
    assert.ok(contrastRatio(parseRgb(mixedDark.qaDeltaDown.color), compositeOver(mixedDark.qaDeltaDown.bg, mdQaTip)) >= 4.5,
      `Mixed light-host/dark-panel delta.is-down WCAG AA`);
    for (const [stKey, pill] of Object.entries(mixedDark.statusPills)) {
      assert.ok(contrastRatio(parseRgb(pill.color), compositeOver(pill.bg, mixedCardA)) >= 4.5,
        `Mixed light-host/dark-panel status-pill[${stKey}] WCAG AA (${pill.color} on ${pill.bg})`);
    }
    const mdSpMenu = parseRgb(mixedDark.spMenu.bg);
    for (const [mKey, node] of [['hdr', mixedDark.spHdr], ['auto', mixedDark.spAuto], ['clear', mixedDark.spClear], ['archive', mixedDark.spArchive], ['fbOk', mixedDark.spFbOk], ['fbErr', mixedDark.spFbErr]]) {
      assert.ok(contrastRatio(parseRgb(node.color), compositeOver(node.bg, mdSpMenu)) >= 4.5,
        `Mixed light-host/dark-panel status-pill menu[${mKey}] WCAG AA (${node.color} on ${node.bg} over ${mixedDark.spMenu.bg})`);
    }

    // Mixed polarity guard 2: dark host + forced light panel tone must keep Packs A-D & Toast warn/err readable (>=4.5:1)
    const mixedLight = await applyAndSample({
      name: 'mixed-dark-host-light-panel',
      mode: 'dark',
      stock: true,
      panelBg: '#f4f6fa',
      seeds: {}
    });
    const mlCardA = parseRgb(mixedLight.cardA.bg);
    const mlCardC = parseRgb(mixedLight.cardC.bg);
    const mlCardD = parseRgb(mixedLight.cardD.bg);
    assert.equal(mixedLight.popoverTone, 'light', 'Forced light panel must expose data-ag-popover-tone=light');
    assert.equal(mixedLight.pillSyncedTheme, 'light', 'colors.js fanout must pass popoverTone=light to sessionStatusPillCtrl');
    assert.ok(relLum(mlCardA) > 0.6, `Forced light panel on dark host must keep Pack A light (${mixedLight.cardA.bg})`);
    assert.deepEqual(mlCardC, mlCardA, 'Pack C must respect data-panel-tone=light on dark host');
    assert.deepEqual(mlCardD, mlCardA, 'Pack D must respect data-panel-tone=light on dark host');
    assert.ok(contrastRatio(parseRgb(mixedLight.toastWarn.color), parseRgb(mixedLight.toastWarn.bg)) >= 4.5,
      `Mixed dark-host/light-panel toast warn WCAG AA (${mixedLight.toastWarn.color} on ${mixedLight.toastWarn.bg})`);
    assert.ok(contrastRatio(parseRgb(mixedLight.toastErr.color), parseRgb(mixedLight.toastErr.bg)) >= 4.5,
      `Mixed dark-host/light-panel toast err WCAG AA (${mixedLight.toastErr.color} on ${mixedLight.toastErr.bg})`);
    assert.ok(contrastRatio(parseRgb(mixedLight.badC.color), mlCardC) >= 4.5,
      `Mixed dark-host/light-panel Pack C --bad WCAG AA (${mixedLight.badC.color} on ${mixedLight.cardC.bg})`);
    const mlQaTip = parseRgb(mixedLight.qaTooltip.bg);
    assert.ok(contrastRatio(parseRgb(mixedLight.qaDeltaUp.color), compositeOver(mixedLight.qaDeltaUp.bg, mlQaTip)) >= 4.5,
      `Mixed dark-host/light-panel delta.is-up WCAG AA (${mixedLight.qaDeltaUp.color} on ${mixedLight.qaDeltaUp.bg})`);
    assert.ok(contrastRatio(parseRgb(mixedLight.qaDeltaDown.color), compositeOver(mixedLight.qaDeltaDown.bg, mlQaTip)) >= 4.5,
      `Mixed dark-host/light-panel delta.is-down WCAG AA (${mixedLight.qaDeltaDown.color} on ${mixedLight.qaDeltaDown.bg})`);
    for (const [stKey, pill] of Object.entries(mixedLight.statusPills)) {
      assert.ok(contrastRatio(parseRgb(pill.color), compositeOver(pill.bg, mlCardA)) >= 4.5,
        `Mixed dark-host/light-panel status-pill[${stKey}] WCAG AA (${pill.color} on ${pill.bg})`);
    }
    const mlSpMenu = parseRgb(mixedLight.spMenu.bg);
    for (const [mKey, node] of [['hdr', mixedLight.spHdr], ['auto', mixedLight.spAuto], ['clear', mixedLight.spClear], ['archive', mixedLight.spArchive], ['fbOk', mixedLight.spFbOk], ['fbErr', mixedLight.spFbErr]]) {
      assert.ok(contrastRatio(parseRgb(node.color), compositeOver(node.bg, mlSpMenu)) >= 4.5,
        `Mixed dark-host/light-panel status-pill menu[${mKey}] WCAG AA (${node.color} on ${node.bg} over ${mixedLight.spMenu.bg})`);
    }

    // Hot theme toggle without resize: usage-billing-center analytics canvas must repaint & flip .light class
    const ubHot = await evalJs(`(() => {
      const nowMs = new Date(2026, 11, 20, 12, 0).getTime();
      const dayMs = 86400000;
      const ubHost = document.getElementById('ag-test-ub-host');
      setCustomColor('panelBg', '');
      document.documentElement.setAttribute('data-theme', 'dark');
      window.__host.setAttribute('data-theme', 'dark');
      applyHostThemeConfigSnapshot({ ok: true, mode: 'dark', seedsDark: { background: '#2E3440', foreground: '#ECEFF4', card: '#3B4252' }, seedsLight: {} });
      applyTheme();
      const api = createUsageBillingCenter({
        t: (k) => k,
        lang: () => 'en',
        read: () => ({
          scope: 'u1',
          accounts: [{ isActive: true, accountScopeKey: 'u1', email: 'u1@example.com' }],
          raw: {
            usageBilling: {
              labels: ['u1', 'desktop', 'c1', 'Neon', 'High', 'shared_gemini_main'],
              calls: [
                [nowMs - 2 * dayMs, 0, 1, 2, 3, 4, 5, 1000, 500, 100, 0.2],
                [nowMs - dayMs, 0, 1, 2, 3, 4, 5, 1200, 600, 120, 0.25],
                [nowMs, 0, 1, 2, 3, 4, 5, 1500, 700, 140, 0.3]
              ]
            }
          }
        }),
        now: () => nowMs,
        preferences: () => ({}),
        persist: async () => ({ ok: true })
      });
      const inst = api.mount(ubHost, { light: () => document.documentElement.getAttribute('data-theme') === 'light' });
      inst.state.tab = 'analytics';
      inst.render();
      const ubRoot = ubHost.shadowRoot || ubHost;
      const cv = ubRoot.querySelector('[data-lc-canvas="messages"]');
      const beforePaints = cv?.pg?.perf?.paintCount || 0;
      const beforeLight = ubRoot.querySelector('.ub')?.classList.contains('light');
      // Switch theme to light WITHOUT any resize
      document.documentElement.setAttribute('data-theme', 'light');
      window.__host.setAttribute('data-theme', 'light');
      applyHostThemeConfigSnapshot({ ok: true, mode: 'light', seedsDark: {}, seedsLight: { background: '#EFF1F5', foreground: '#4C4F69', card: '#E6E9EF' } });
      applyTheme();
      const afterPaints = cv?.pg?.perf?.paintCount || 0;
      const afterLight = ubRoot.querySelector('.ub')?.classList.contains('light');
      inst.destroy();
      return { beforePaints, afterPaints, beforeLight, afterLight };
    })()`);
    assert.equal(ubHot.beforeLight, false, 'usage-billing-center starts in dark mode');
    assert.equal(ubHot.afterLight, true, 'usage-billing-center flips to .light on ag-host-theme-palette-change without resize');
    assert.ok(ubHot.afterPaints > ubHot.beforePaints, `usage-billing-center drawLines must repaint on theme switch without resize (${ubHot.beforePaints} -> ${ubHot.afterPaints})`);
  } finally {
    await close();
  }
});

test('Issue #449: real Chromium verifies Card 07 c07PaletteOf() resolves computed background when --card is unevaluated color-mix(...) and RTL (ar, dir="rtl") layout/contrast smoke check', async (t) => {
  const browserPath = findBrowser();
  if (!browserPath) {
    t.skip('No local Chromium/Edge executable available');
    return;
  }

  const stylesCss = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'styles.css'), 'utf8');
  const colorsSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'colors.js'), 'utf8');
  const compactSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'compact-right-pane.js'), 'utf8');
  const qaSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'quota-activity.js'), 'utf8');
  const hmSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'heatmap.js'), 'utf8');
  const fbSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'ui-feedback.js'), 'utf8');
  const spSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'status-pill.js'), 'utf8');
  const packCSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'fsp-proto', 'proto-pack-c.js'), 'utf8');
  const fspSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'full-session-panel.js'), 'utf8');

  const extractFn = (src, startRe, endToken) => {
    const m = src.match(startRe);
    assert.ok(m, `source must match ${startRe}`);
    const start = m.index;
    const end = src.indexOf(endToken, start);
    assert.ok(end > start, `source must contain end token after ${startRe}`);
    return src.slice(start, end + endToken.length);
  };

  // Extract the real parseHex / mixHex / C07_CATS / c07PaletteOf definitions from BOTH proto-pack-c.js and full-session-panel.js
  const buildC07Extractor = (src) => {
    const sansLine = extractFn(src, /const SANS_FF = /, ';');
    const parseHexFn = extractFn(src, /function parseHex\(hexStr\) \{/, '\n  }');
    const mixHexFn = extractFn(src, /function mixHex\(cHex, bgHex, alpha\) \{/, '\n  }');
    const catsDef = extractFn(src, /const C07_CATS = \[/, '\n  ];');
    const paletteFn = extractFn(src, /function c07PaletteOf\(cardEl, theme\) \{/, '\n  }');
    return `(() => {\n${sansLine}\n${parseHexFn}\n${mixHexFn}\n${catsDef}\n${paletteFn}\nreturn { parseHex, mixHex, c07PaletteOf };\n})()`;
  };
  const packCExtractor = buildC07Extractor(packCSrc);
  const fspExtractor = buildC07Extractor(fspSrc);

  const extractTemplateCss = (src, marker, endMarker = '`;') => {
    const start = src.indexOf(marker);
    if (start < 0) return '';
    const openTick = src.indexOf('`', start);
    const closeTick = src.indexOf(endMarker, openTick + 1);
    return (openTick > 0 && closeTick > openTick) ? src.slice(openTick + 1, closeTick) : '';
  };
  const compactStyleCss = extractTemplateCss(compactSrc, 'const COMPACT_PANE_CSS =')
    .replace(/\$\{COMPACT_ROOT_ID\}/g, 'ag-compact-right-pane-root');
  const compactTopbarCss = extractTemplateCss(compactSrc, 'const COMPACT_TOPBAR_CSS =')
    .replace(/\$\{COMPACT_TOPBAR_HOST_ID\}/g, 'ag-compact-topbar-strip-host');
  const hmCss = extractTemplateCss(hmSrc, 'st.textContent = `').replace(/\$\{[^}]+\}/g, '');
  const qaCss = extractTemplateCss(qaSrc, 'function omQuotaActivityStyles() {').replace(/\$\{[^}]+\}/g, '');
  const fbCss = extractTemplateCss(fbSrc, 'function buildGlobalUiFeedbackCss() {', '`.trim();')
    .replace(/\$\{GLOBAL_TOAST_ID\}/g, 'ag-global-feedback-toast')
    .replace(/\$\{[^}]+\}/g, '');
  const spCss = extractTemplateCss(spSrc, 'const SHARED_STATUS_TOKEN_CSS =').replace(/\$\{[^}]+\}/g, '');

  const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl" data-theme="dark">
<head>
<meta charset="utf-8">
<title>Card 07 color-mix &amp; RTL Theme Surface Audit</title>
<style id="ext-compact-css"></style>
<style id="ext-hm-css"></style>
<style id="ext-qa-css"></style>
<style id="ext-fb-css"></style>
<style id="ext-sp-css"></style>
<style>
  html, body { margin: 0; padding: 0; max-width: 100%; overflow-x: hidden; }
  #ag-rtl-stage { width: 100%; box-sizing: border-box; padding: 12px; display: flex; flex-direction: column; gap: 12px; }
  #ag-context-meter { position: relative !important; inset: auto !important; display: block; width: 100% !important; max-width: 100% !important; box-sizing: border-box; }
  #ag-compact-right-pane-root { position: relative !important; inset: auto !important; width: 100% !important; max-width: 100% !important; box-sizing: border-box; }
  #ag-compact-topbar-strip-host { position: relative !important; inset: auto !important; max-width: 100% !important; box-sizing: border-box; }
  .om-hm-wrap { position: relative; width: 100%; max-width: 100%; box-sizing: border-box; min-height: 76px; padding: 10px; }
  .om-qa-tooltip { position: relative !important; left: auto !important; top: auto !important; transform: none !important; display: inline-block; }
  #ag-global-feedback-toast, #ag-test-toast-warn, #ag-test-toast-err { position: relative !important; left: auto !important; right: auto !important; bottom: auto !important; transform: none !important; display: inline-flex; }
</style>
</head>
<body>
<div id="ag-rtl-stage" dir="rtl">
  <div id="ag-context-meter" data-theme="dark" data-dock="page" dir="rtl"></div>
  <div id="ag-compact-topbar-strip-host" data-theme="dark" dir="rtl">شريط الحالة العلوي</div>
  <div id="ag-compact-right-pane-root" data-theme="dark" data-card-layout="true" dir="rtl">
    <div class="ag-cp-hdr">
      <span class="ag-cp-title">ملخص السياق</span>
      <button class="ag-cp-hdr-switch-btn" type="button">اللوحة الكاملة</button>
    </div>
  </div>
  <div data-ag-native-popover-compact="true" data-theme="dark" dir="rtl"><div class="ag-cp-row"><span class="ag-cp-name-text">الرسائل والملفات</span></div></div>
  <div class="om-hm-wrap" data-theme="dark" dir="rtl">
    <div class="om-qa-tooltip is-visible" dir="rtl">حصة الأسبوع: \u206614.83%\u2069</div>
  </div>
  <div id="ag-global-feedback-toast" class="ag-fb-toast is-visible" dir="rtl">تم تحديث السمة بنجاح</div>
  <div class="ag-fb-toast is-visible" data-tone="warn" id="ag-test-toast-warn" dir="rtl">تحذير: السياق يقترب من الحد</div>
  <div class="ag-fb-toast is-visible" data-tone="err" id="ag-test-toast-err" dir="rtl">خطأ في مزامنة الحصة</div>
  <div id="ag-test-status-pills" dir="rtl" style="display:flex;flex-wrap:wrap;gap:6px;">
    <span class="ag-status-pill-scope" data-status="none" style="background:var(--ag-status-pill-bg);color:var(--ag-status-pill-text);">بدون حالة</span>
    <span class="ag-status-pill-scope" data-status="draft" style="background:var(--ag-status-pill-bg);color:var(--ag-status-pill-text);">مسودة</span>
    <span class="ag-status-pill-scope" data-status="todo" style="background:var(--ag-status-pill-bg);color:var(--ag-status-pill-text);">قيد الانتظار</span>
    <span class="ag-status-pill-scope" data-status="in_progress" style="background:var(--ag-status-pill-bg);color:var(--ag-status-pill-text);">قيد التنفيذ</span>
    <span class="ag-status-pill-scope" data-status="in_review" style="background:var(--ag-status-pill-bg);color:var(--ag-status-pill-text);">قيد المراجعة</span>
    <span class="ag-status-pill-scope" data-status="completed" style="background:var(--ag-status-pill-bg);color:var(--ag-status-pill-text);">مكتمل</span>
    <span class="ag-status-pill-scope" data-status="shipped" style="background:var(--ag-status-pill-bg);color:var(--ag-status-pill-text);">تم النشر</span>
    <span class="ag-status-pill-scope" data-status="canceled" style="background:var(--ag-status-pill-bg);color:var(--ag-status-pill-text);">ملغى</span>
    <span class="ag-status-pill-scope" data-status="paused" style="background:var(--ag-status-pill-bg);color:var(--ag-status-pill-text);">متوقف مؤقتاً</span>
    <span class="ag-status-pill-scope" data-status="blocked" style="background:var(--ag-status-pill-bg);color:var(--ag-status-pill-text);">محظور</span>
  </div>
  <div data-testid="conversation-view" style="width:100px;height:40px;"></div>
</div>
<script>
document.getElementById('ext-compact-css').textContent = ${JSON.stringify(compactStyleCss + '\n' + compactTopbarCss)};
document.getElementById('ext-hm-css').textContent = ${JSON.stringify(hmCss)};
document.getElementById('ext-qa-css').textContent = ${JSON.stringify(qaCss)};
document.getElementById('ext-fb-css').textContent = ${JSON.stringify(fbCss)};
document.getElementById('ext-sp-css').textContent = ${JSON.stringify(spCss)};

const host = document.getElementById('ag-context-meter');
const sr = host.attachShadow({ mode: 'open' });
const st = document.createElement('style');
st.textContent = ${JSON.stringify(stylesCss)} + '\\n:host([data-dock="page"]){position:relative !important;inset:auto !important;width:100% !important;}\\n#fsp-grid{display:grid !important;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;width:100%;box-sizing:border-box;}\\n#fsp-grid > .fsp-card{position:relative !important;min-height:110px !important;min-width:0 !important;width:100% !important;height:auto !important;}\\n#fsp-card-context-inspector{min-height:240px !important;}';
sr.appendChild(st);
const panel = document.createElement('div');
panel.id = 'panel';
panel.className = 'ag-panel';
panel.setAttribute('dir', 'rtl');
panel.setAttribute('data-panel-docked', 'true');
panel.innerHTML = \`
  <div id="view-context" dir="rtl">
    <div id="pane-ctx-session" dir="rtl">
      <div id="fsp-root" class="fsp-root" dir="rtl">
        <div id="fsp-topchrome" class="fsp-topchrome">
          <div id="fsp-pbar" class="fsp-pbar"><button class="fsp-pbtn fsp-on" type="button">نظرة شاملة</button></div>
          <div class="fsp-guide"><span>دليل الجلسة السريع</span></div>
          <div class="fsp-fb"><div class="fsp-qbox"><input class="fsp-q" type="text" value="بحث في الجلسة"></div></div>
        </div>
        <div id="fsp-stage" class="fsp-stage">
          <div id="fsp-grid" class="fsp-grid">
            <div id="fsp-card-overview-kpi" class="fsp-card" data-fsp-proto="1"><div class="card"><b>01</b> <span>مؤشرات الأداء</span></div></div>
            <div id="fsp-card-execution-trace" class="fsp-card" data-fsp-proto="1"><b>04</b> <span>تتبع التنفيذ</span> <span class="bad-probe" style="color:var(--bad);">خطأ</span></div>
            <div id="fsp-card-context-inspector" class="fsp-card" data-fsp-proto="1"><b>07</b> <span>تحليل السياق</span> <span class="bad-probe" style="color:var(--bad);">خطأ</span></div>
            <div id="fsp-card-agent-collab" class="fsp-card" data-fsp-proto="1"><b>11</b> <span>تعاون الوكلاء</span> <span class="bad-probe" style="color:var(--bad);">خطأ</span></div>
          </div>
        </div>
        <div id="fsp-drawer" class="fsp-on">تفاصيل التشخيص</div>
      </div>
    </div>
  </div>
\`;
sr.appendChild(panel);
window.__host = host;
window.__sr = sr;
window.state = { disposed: false };
window.activeDisposers = new Set();
window.el = (id) => sr.getElementById(id);
window.t = (k) => k;
window.syncHostChatCanvasBg = () => '';
window.sessionStatusPillCtrl = {
  host: document.getElementById('ag-test-status-pills'),
  sync(patch) {
    if (patch && (patch.theme === 'light' || patch.theme === 'dark')) {
      for (const pill of document.querySelectorAll('#ag-test-status-pills .ag-status-pill-scope')) {
        pill.setAttribute('data-theme', patch.theme);
      }
    }
  }
};
window.__packC07 = ${packCExtractor};
window.__fspC07 = ${fspExtractor};
</script>
<script src="/colors.js"></script>
<script src="/proto-pack-c.js"></script>
</body>
</html>`;

  const server = http.createServer((req, res) => {
    if (req.url === '/colors.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(colorsSrc);
      return;
    }
    if (req.url === '/proto-pack-c.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(packCSrc);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const httpPort = server.address().port;
  const debugPort = 42000 + Math.floor(Math.random() * 7000);
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue449-c07-rtl-'));
  const child = spawn(browserPath, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--disable-extensions',
    '--window-size=1280,900', `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${userDataDir}`, `http://127.0.0.1:${httpPort}/`
  ], { stdio: 'ignore' });

  let ws = null;
  const close = async () => {
    try { ws?.close(); } catch { }
    try { child.kill('SIGKILL'); } catch { }
    await new Promise((r) => setTimeout(r, 120));
    try { server.close(); } catch { }
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  };

  try {
    let target = null;
    const deadline = Date.now() + 12000;
    while (Date.now() < deadline) {
      try {
        const res = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
        if (res.ok) {
          const list = await res.json();
          target = list.find((x) => x.type === 'page' && String(x.url || '').includes(`127.0.0.1:${httpPort}`));
          if (target?.webSocketDebuggerUrl) break;
        }
      } catch { }
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.ok(target?.webSocketDebuggerUrl, 'headless browser CDP target must appear');

    ws = new WebSocket(target.webSocketDebuggerUrl);
    let seq = 0;
    const pending = new Map();
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data || ''));
      if (msg.id && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      }
    });
    const evalJs = async (expression) => {
      const id = ++seq;
      const p = new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
      ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true } }));
      const res = await p;
      if (res?.exceptionDetails) {
        throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text);
      }
      return res?.result?.value;
    };

    for (let i = 0; i < 60; i++) {
      const ready = await evalJs('document.readyState === "complete" && typeof applyTheme === "function" && Boolean(window.__AGProtoPackC)').catch(() => false);
      if (ready) break;
      await new Promise((r) => setTimeout(r, 80));
    }

    // Part A: Card 07 c07PaletteOf() with unevaluated color-mix(...) --card custom property
    const c07Res = await evalJs(`(() => {
      const cardEl = window.__sr.getElementById('fsp-card-context-inspector');
      const runCase = (theme, cardExpr) => {
        document.documentElement.setAttribute('data-theme', theme);
        window.__host.setAttribute('data-theme', theme);
        window.__host.style.setProperty('--ag-panel-card', cardExpr);
        const cs = getComputedStyle(cardEl);
        const rawCard = cs.getPropertyValue('--card').trim();
        const computedBg = cs.backgroundColor;
        const pPack = window.__packC07.c07PaletteOf(cardEl, theme);
        const pFsp = window.__fspC07.c07PaletteOf(cardEl, theme);
        return {
          rawCard,
          computedBg,
          packCard: pPack.card,
          fspCard: pFsp.card,
          packRgb: window.__packC07.parseHex(pPack.card),
          fspRgb: window.__fspC07.parseHex(pFsp.card),
          packSystemTint: pPack.catTint.system,
          fspSystemTint: pFsp.catTint.system,
          fallbackGrayTint: window.__packC07.mixHex(pPack.catCol.system, 'rgb(128,128,136)', theme === 'light' ? 0.17 : 0.27)
        };
      };

      const darkMix = runCase('dark', 'color-mix(in srgb, #1c3554 78%, #88c0d0 22%)');
      const lightMix = runCase('light', 'color-mix(in srgb, #eef3fa 82%, #3b82f6 18%)');
      const oklchMix = runCase('dark', 'color-mix(in oklch, #1c3554 78%, #88c0d0 22%)');
      // Transparent child container inside .fsp-card (NO inline background) must still inherit ancestor color-mix(--card) background
      document.documentElement.setAttribute('data-theme', 'dark');
      window.__host.setAttribute('data-theme', 'dark');
      window.__host.style.setProperty('--ag-panel-card', 'color-mix(in srgb, #1c3554 78%, #88c0d0 22%)');
      const mountHost = document.createElement('div');
      mountHost.id = 'fsp-card-context-inspector-live';
      mountHost.style.cssText = 'width:480px;height:280px;background:transparent;';
      cardEl.appendChild(mountHost);
      const childPackPal = window.__packC07.c07PaletteOf(mountHost, 'dark');
      const childFspPal = window.__fspC07.c07PaletteOf(mountHost, 'dark');
      const childOwnBg = getComputedStyle(mountHost).backgroundColor;
      // Call real 3-arg mountCard07(containerEl, liveData, opts)
      const ctrl = window.__AGProtoPackC.mountCard07(mountHost, {
        usedTokens: 64000,
        limitTokens: 200000,
        categories: { system: 18000, tools: 14000, dialogue: 22000, files: 10000 },
        entries: [
          { id: 'e1', cat: 'system', name: 'System Prompt', tokens: 18000, res: true },
          { id: 'e2', cat: 'tools', name: 'Tool Schema', tokens: 14000, res: true },
          { id: 'e3', cat: 'dialogue', name: 'Turns', tokens: 22000, res: false },
          { id: 'e4', cat: 'files', name: 'styles.css', tokens: 10000, res: false }
        ]
      }, {
        theme: 'dark',
        lang: 'ar',
        width: 480,
        height: 280
      });
      const cv = mountHost.querySelector('canvas');
      const canvasStats = cv ? { width: cv.width, height: cv.height } : null;
      const mountState = ctrl?.getState?.() || null;
      ctrl?.destroy?.();
      mountHost.remove();
      window.__host.style.removeProperty('--ag-panel-card');
      return {
        darkMix,
        lightMix,
        oklchMix,
        childOwnBg,
        childPackRgb: window.__packC07.parseHex(childPackPal.card),
        childFspRgb: window.__fspC07.parseHex(childFspPal.card),
        canvasStats,
        mountState
      };
    })()`);

    const assertRgbNear = (actual, expected, label) => {
      assert.notDeepEqual(actual, [128, 128, 136], `${label}: must never fall back to [128, 128, 136]`);
      for (let i = 0; i < 3; i++) {
        assert.ok(Math.abs(actual[i] - expected[i]) <= 2,
          `${label}: channel[${i}] expected ~${expected[i]}, got ${actual[i]} (full=${JSON.stringify(actual)})`);
      }
    };

    // Dark color-mix(in srgb, #1c3554 78%, #88c0d0 22%) => [28*0.78+136*0.22=51.8, 53*0.78+192*0.22=83.6, 84*0.78+208*0.22=111.3]
    assert.match(c07Res.darkMix.rawCard, /color-mix\(/i, 'Chromium must keep --card custom property as unevaluated color-mix(...)');
    assert.doesNotMatch(c07Res.darkMix.packCard, /color-mix\(|var\(/i, 'proto-pack-c c07PaletteOf must resolve computed card background');
    assert.equal(c07Res.darkMix.fspCard, c07Res.darkMix.packCard, 'full-session-panel c07PaletteOf must match proto-pack-c');
    assertRgbNear(c07Res.darkMix.packRgb, [52, 84, 111], 'Card 07 dark color-mix');
    assert.deepEqual(c07Res.darkMix.fspRgb, c07Res.darkMix.packRgb);
    assert.notDeepEqual(c07Res.darkMix.packRgb, [21, 21, 23], 'must not drop to hardcoded stock dark #151517');
    assert.notEqual(c07Res.darkMix.packSystemTint, c07Res.darkMix.fallbackGrayTint, 'catTint must blend against real computed color-mix background, not fallback gray');

    // Light color-mix(in srgb, #eef3fa 82%, #3b82f6 18%) => [238*0.82+59*0.18=205.8, 243*0.82+130*0.18=222.7, 250*0.82+246*0.18=249.3]
    assert.match(c07Res.lightMix.rawCard, /color-mix\(/i, 'Chromium must keep light --card custom property as unevaluated color-mix(...)');
    assert.doesNotMatch(c07Res.lightMix.packCard, /color-mix\(|var\(/i, 'light c07PaletteOf must resolve computed card background');
    assert.equal(c07Res.lightMix.fspCard, c07Res.lightMix.packCard);
    assertRgbNear(c07Res.lightMix.packRgb, [206, 223, 249], 'Card 07 light color-mix');
    assert.notDeepEqual(c07Res.lightMix.packRgb, [252, 252, 253], 'must not drop to hardcoded stock light #FCFCFD');
    assert.notEqual(c07Res.lightMix.packSystemTint, c07Res.lightMix.fallbackGrayTint);

    // Non-sRGB color-mix(in oklch, #1c3554 78%, #88c0d0 22%) => Chromium computes oklab(...), parseHex must convert accurately (blue-slate, never [128,128,136])
    assert.match(c07Res.oklchMix.rawCard, /color-mix\(/i, 'Chromium must keep oklch --card as unevaluated color-mix(...)');
    assert.match(c07Res.oklchMix.computedBg, /oklch\(|oklab\(|color\(|rgb\(/i, 'Chromium computes oklch color-mix to oklch/oklab/color/rgb');
    assert.equal(c07Res.oklchMix.fspCard, c07Res.oklchMix.packCard, 'FSP and Pack C must resolve oklch color-mix identically');
    assert.notDeepEqual(c07Res.oklchMix.packRgb, [128, 128, 136], 'oklch color-mix must never fall back to [128, 128, 136]');
    assert.notDeepEqual(c07Res.oklchMix.packRgb, [21, 21, 23], 'oklch color-mix must not drop to hardcoded stock dark #151517');
    assert.ok(c07Res.oklchMix.packRgb[2] > c07Res.oklchMix.packRgb[0] + 30,
      `oklch color-mix blue-slate must preserve cool hue (got ${JSON.stringify(c07Res.oklchMix.packRgb)})`);
    assert.notEqual(c07Res.oklchMix.packSystemTint, c07Res.oklchMix.fallbackGrayTint);

    // Transparent child mount container must inherit ancestor .fsp-card color-mix background
    assert.match(c07Res.childOwnBg, /rgba\(0,\s*0,\s*0,\s*0\)|transparent/i, 'mountHost itself must be transparent');
    assertRgbNear(c07Res.childPackRgb, [52, 84, 111], 'Transparent child Card 07 pack palette');
    assert.deepEqual(c07Res.childFspRgb, c07Res.childPackRgb);

    assert.ok(c07Res.canvasStats && c07Res.canvasStats.width > 0 && c07Res.canvasStats.height > 0,
      'Real 3-arg Card 07 mount must render non-zero canvas under color-mix(--card)');
    assert.equal(c07Res.mountState?.theme, 'dark', 'Real 3-arg mountCard07 must honor opts.theme');

    // Part B: RTL (ar, dir="rtl") smoke check across representative built-in, external & mixed-polarity themes at desktop (1280px) and narrow (480px) widths
    const rtlScenarios = [
      { name: 'RTL Default Dark', mode: 'dark', stock: true, seeds: {}, stageWidth: 1240 },
      { name: 'RTL Default Light', mode: 'light', stock: true, seeds: {}, stageWidth: 1240 },
      { name: 'RTL Nord Dark (480px narrow)', mode: 'dark', seeds: { background: '#2e3440', foreground: '#d8dee9', card: '#3b4252', border: '#4c566a88' }, stageWidth: 480 },
      { name: 'RTL Solarized Light (480px narrow)', mode: 'light', seeds: { background: '#fdf6e3', foreground: '#657b83', card: '#eee8d5', border: '#d3cbb7' }, stageWidth: 480 },
      { name: 'RTL External High-Chroma Plum', mode: 'dark', seeds: { background: '#2c1928', foreground: '#d9c5d4' }, stageWidth: 480 },
      { name: 'RTL Mixed Light-Host Dark-Panel', mode: 'light', stock: true, panelBg: '#1b1d24', seeds: {}, stageWidth: 480 },
      { name: 'RTL Mixed Dark-Host Light-Panel', mode: 'dark', stock: true, panelBg: '#f4f6fa', seeds: {}, stageWidth: 480 }
    ];

    for (const sc of rtlScenarios) {
      const sample = await evalJs(`(() => {
        const sc = ${JSON.stringify(sc)};
        const isLight = sc.mode === 'light';
        const stage = document.getElementById('ag-rtl-stage');
        stage.style.width = sc.stageWidth + 'px';
        setCustomColor('panelBg', sc.panelBg || '');
        document.documentElement.setAttribute('lang', 'ar');
        document.documentElement.setAttribute('dir', 'rtl');
        document.documentElement.setAttribute('data-theme', sc.mode);
        window.__host.setAttribute('data-theme', sc.mode);
        for (const id of ['ag-compact-topbar-strip-host', 'ag-compact-right-pane-root']) {
          document.getElementById(id).setAttribute('data-theme', sc.mode);
        }
        document.querySelector('[data-ag-native-popover-compact="true"]').setAttribute('data-theme', sc.mode);
        document.querySelector('.om-hm-wrap').setAttribute('data-theme', sc.mode);
        document.documentElement.style.setProperty('--background', sc.stock ? (isLight ? '#ffffff' : '#181818') : '');
        applyHostThemeConfigSnapshot({
          ok: true,
          mode: sc.mode,
          seedsDark: !isLight ? (sc.seeds || {}) : {},
          seedsLight: isLight ? (sc.seeds || {}) : {}
        });
        applyTheme();
        const sr = window.__sr;
        const measure = (el) => {
          const cs = getComputedStyle(el);
          const r = el.getBoundingClientRect();
          return {
            bg: cs.backgroundColor,
            color: cs.color,
            dir: cs.direction,
            scrollW: el.scrollWidth,
            clientW: el.clientWidth,
            left: Math.round(r.left),
            right: Math.round(r.right),
            width: Math.round(r.width),
            height: Math.round(r.height)
          };
        };
        const stageRect = stage.getBoundingClientRect();
        const statusPills = {};
        for (const pill of document.querySelectorAll('#ag-test-status-pills .ag-status-pill-scope')) {
          statusPills[pill.getAttribute('data-status')] = measure(pill);
        }
        return {
          docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          stageRect: { left: Math.round(stageRect.left), right: Math.round(stageRect.right), width: Math.round(stageRect.width) },
          fspRoot: measure(sr.querySelector('#fsp-root')),
          fspGrid: measure(sr.querySelector('#fsp-grid')),
          cardA: measure(sr.querySelector('#fsp-card-overview-kpi')),
          cardB: measure(sr.querySelector('#fsp-card-execution-trace')),
          cardC: measure(sr.querySelector('#fsp-card-context-inspector')),
          cardD: measure(sr.querySelector('#fsp-card-agent-collab')),
          badB: measure(sr.querySelector('#fsp-card-execution-trace .bad-probe')),
          badC: measure(sr.querySelector('#fsp-card-context-inspector .bad-probe')),
          badD: measure(sr.querySelector('#fsp-card-agent-collab .bad-probe')),
          compactCard: measure(document.querySelector('#ag-compact-right-pane-root')),
          hmWrap: measure(document.querySelector('.om-hm-wrap')),
          qaTooltip: measure(document.querySelector('.om-qa-tooltip')),
          toast: measure(document.querySelector('#ag-global-feedback-toast')),
          toastWarn: measure(document.querySelector('#ag-test-toast-warn')),
          toastErr: measure(document.querySelector('#ag-test-toast-err')),
          statusPills
        };
      })()`);

      // Direction contract in RTL (ar, dir="rtl")
      assert.equal(sample.fspRoot.dir, 'rtl', `${sc.name}: #fsp-root must be rtl`);
      assert.equal(sample.fspGrid.dir, 'ltr', `${sc.name}: #fsp-grid preserves LTR grid layout while cards remain RTL`);
      assert.equal(sample.cardA.dir, 'rtl', `${sc.name}: Pack A card content must be rtl`);
      assert.equal(sample.cardC.dir, 'rtl', `${sc.name}: Pack C card content must be rtl`);
      assert.equal(sample.compactCard.dir, 'rtl', `${sc.name}: compact pane must be rtl`);
      assert.equal(sample.hmWrap.dir, 'rtl', `${sc.name}: profile heatmap wrapper must be rtl`);
      assert.equal(sample.qaTooltip.dir, 'rtl', `${sc.name}: profile tooltip must be rtl`);
      assert.equal(sample.toast.dir, 'rtl', `${sc.name}: global toast must be rtl`);

      // No horizontal overflow or clipped/collapsed geometry
      assert.ok(sample.docOverflow <= 1, `${sc.name}: document must not horizontally overflow in RTL (delta=${sample.docOverflow}px)`);
      for (const [label, box] of [
        ['fspRoot', sample.fspRoot],
        ['cardA', sample.cardA],
        ['cardB', sample.cardB],
        ['cardC', sample.cardC],
        ['cardD', sample.cardD],
        ['compactCard', sample.compactCard],
        ['hmWrap', sample.hmWrap],
        ['qaTooltip', sample.qaTooltip],
        ['toast', sample.toast]
      ]) {
        assert.ok(box.width > 0 && box.height > 0, `${sc.name}: ${label} must have positive geometry (${box.width}x${box.height})`);
        assert.ok(box.scrollW <= box.clientW + 2, `${sc.name}: ${label} must not overflow horizontally (${box.scrollW} > ${box.clientW})`);
        assert.ok(box.left >= sample.stageRect.left - 2 && box.right <= sample.stageRect.right + 2,
          `${sc.name}: ${label} must stay inside RTL stage [${sample.stageRect.left}, ${sample.stageRect.right}], got [${box.left}, ${box.right}]`);
      }

      // Surface parity & WCAG AA >= 4.5 contrast in RTL
      const cA = parseRgb(sample.cardA.bg);
      const cB = parseRgb(sample.cardB.bg);
      const cC = parseRgb(sample.cardC.bg);
      const cD = parseRgb(sample.cardD.bg);
      assert.deepEqual(cB, cA, `${sc.name}: RTL Pack B card surface matches Pack A`);
      assert.deepEqual(cC, cA, `${sc.name}: RTL Pack C card surface matches Pack A`);
      assert.deepEqual(cD, cA, `${sc.name}: RTL Pack D card surface matches Pack A`);

      assert.ok(contrastRatio(parseRgb(sample.cardA.color), cA) >= 4.5, `${sc.name}: RTL Pack A WCAG AA`);
      assert.ok(contrastRatio(parseRgb(sample.cardB.color), cB) >= 4.5, `${sc.name}: RTL Pack B WCAG AA`);
      assert.ok(contrastRatio(parseRgb(sample.cardC.color), cC) >= 4.5, `${sc.name}: RTL Pack C WCAG AA`);
      assert.ok(contrastRatio(parseRgb(sample.cardD.color), cD) >= 4.5, `${sc.name}: RTL Pack D WCAG AA`);
      assert.ok(contrastRatio(parseRgb(sample.badB.color), cB) >= 4.5, `${sc.name}: RTL Pack B --bad WCAG AA`);
      assert.ok(contrastRatio(parseRgb(sample.badC.color), cC) >= 4.5, `${sc.name}: RTL Pack C --bad WCAG AA`);
      assert.ok(contrastRatio(parseRgb(sample.badD.color), cD) >= 4.5, `${sc.name}: RTL Pack D --bad WCAG AA`);
      assert.ok(contrastRatio(parseRgb(sample.compactCard.color), parseRgb(sample.compactCard.bg)) >= 4.5, `${sc.name}: RTL Compact pane WCAG AA`);
      assert.ok(contrastRatio(parseRgb(sample.qaTooltip.color), parseRgb(sample.qaTooltip.bg)) >= 4.5, `${sc.name}: RTL Profile tooltip WCAG AA`);
      assert.ok(contrastRatio(parseRgb(sample.toast.color), parseRgb(sample.toast.bg)) >= 4.5, `${sc.name}: RTL Toast WCAG AA`);
      assert.ok(contrastRatio(parseRgb(sample.toastWarn.color), parseRgb(sample.toastWarn.bg)) >= 4.5, `${sc.name}: RTL Toast warn WCAG AA`);
      assert.ok(contrastRatio(parseRgb(sample.toastErr.color), parseRgb(sample.toastErr.bg)) >= 4.5, `${sc.name}: RTL Toast err WCAG AA`);
      assert.equal(Object.keys(sample.statusPills).length, 10, `${sc.name}: RTL must audit all 10 status-pill states`);
      for (const [stKey, pill] of Object.entries(sample.statusPills)) {
        assert.ok(contrastRatio(parseRgb(pill.color), compositeOver(pill.bg, cA)) >= 4.5,
          `${sc.name}: RTL status-pill[${stKey}] WCAG AA (${pill.color} on ${pill.bg})`);
      }
    }
  } finally {
    await close();
  }
});
