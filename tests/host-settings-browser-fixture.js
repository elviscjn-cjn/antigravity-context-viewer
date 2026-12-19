'use strict';
const fs = require('node:fs');
const path = require('node:path');
function findBrowserExecutable() {
  const candidates = [
    process.env.AG_CM_TEST_BROWSER,
    process.env.AG_TEST_BROWSER_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
  ].filter(Boolean);
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) return { path: p, checked: candidates };
    } catch { }
  }
  return { path: null, checked: candidates };
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.seq = 0;
    this.pending = new Map();
    this.readyPromise = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', () => resolve(), { once: true });
      this.ws.addEventListener('error', (err) => reject(err), { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(String(ev.data || ''));
        if (msg.id && this.pending.has(msg.id)) {
          const { resolve, reject } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
          else resolve(msg.result);
        }
      } catch { }
    });
  }

  async connect() {
    await this.readyPromise;
  }

  async send(method, params = {}) {
    const id = ++this.seq;
    const p = new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
    });
    this.ws.send(JSON.stringify({ id, method, params }));
    return p;
  }

  async evaluate(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true
    });
    if (res?.exceptionDetails) {
      throw new Error(`Page eval error: ${JSON.stringify(res.exceptionDetails)}`);
    }
    return res?.result?.value;
  }

  close() {
    try { this.ws.close(); } catch { }
  }
}

function createHostFixtureHtml() {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<title>Antigravity 2.35.1 Settings Host Fixture</title>
<style>
  :root {
    --background: #141414;
    --foreground: #f4f4f4;
    --card: #1d1d1d;
    --secondary: #222222;
    --secondary-foreground: #e5e5e5;
    --muted: #1b1b1b;
    --muted-foreground: #969696;
    --border: #2f2f2f;
    --input: #141414;
    --accent: #7748cf;
    --primary: #7748cf;
  }
  html.light-theme {
    --background: #ffffff;
    --foreground: #141414;
    --card: #fafafa;
    --secondary: #f2f2f2;
    --secondary-foreground: #222222;
    --muted: #f3f3f3;
    --muted-foreground: #666666;
    --border: #e4e4e4;
    --input: #ffffff;
    --accent: #7748cf;
    --primary: #7748cf;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    background: #0c0c0c;
    color: var(--foreground);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    overflow: hidden;
  }
  .host-workbench {
    position: relative;
    width: 100vw;
    height: 100vh;
    display: flex;
    flex-direction: column;
  }
  .host-topbar {
    height: 36px;
    background: #181818;
    border-bottom: 1px solid #262626;
    display: flex;
    align-items: center;
    padding: 0 12px;
    gap: 10px;
  }
  .host-backdrop {
    flex: 1;
    min-height: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    background: rgba(0, 0, 0, 0.52);
    padding: 20px;
  }
  .settings-modal-container {
    position: relative;
    width: 920px;
    max-width: 96vw;
    height: 540px;
    max-height: calc(100vh - 64px);
    background: var(--background);
    border: 1px solid var(--border);
    border-radius: 12px;
    overflow: hidden;
    display: flex;
    box-shadow: 0 24px 60px rgba(0, 0, 0, 0.5);
  }
  .relative.flex.w-full.h-full {
    position: relative;
    display: flex;
    width: 100%;
    height: 100%;
    min-height: 0;
  }
  [data-testid="settings-sidebar"] {
    width: 220px;
    flex: 0 0 220px;
    background: var(--secondary);
    border-right: 1px solid var(--border);
    padding: 16px 10px;
    overflow-y: auto;
  }
  .sidebar-group {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin-bottom: 16px;
  }
  .sidebar-group button {
    height: 32px;
    padding: 0 10px;
    border-radius: 7px;
    border: none;
    background: transparent;
    color: var(--foreground);
    font-size: 13px;
    display: flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
    text-align: left;
  }
  .sidebar-group button[aria-selected="true"] {
    background: rgba(119, 72, 207, 0.20);
    font-weight: 600;
  }
  /* 还原真实 Antigravity 2.35.1 右栏 overflow-y: hidden */
  .host-right-pane {
    position: relative;
    flex: 1 1 0%;
    min-width: 0;
    overflow-y: hidden;
    height: 100%;
  }
  .host-close-btn {
    position: absolute;
    top: 14px;
    right: 14px;
    z-index: 30;
    width: 28px;
    height: 28px;
    border-radius: 7px;
    border: 1px solid var(--border);
    background: var(--card);
    color: var(--foreground);
    cursor: pointer;
  }
  .native-pane-body {
    height: 100%;
    overflow-y: auto;
    padding: 28px 32px;
  }
</style>
</head>
<body>
<div class="host-workbench">
  <header class="host-topbar" data-testid="title-menu-bar">
    <span>Antigravity</span>
  </header>
  <main class="host-backdrop">
    <div id="host-settings-dialog" class="settings-modal-container" role="dialog" aria-label="Settings">
      <div class="relative flex w-full h-full">
        <aside data-testid="settings-sidebar">
          <div class="sidebar-group" data-group="main">
            <button id="settings-nav-item-General" type="button" role="tab" aria-selected="true">General</button>
            <button id="settings-nav-item-Models" type="button" role="tab" aria-selected="false">Models</button>
            <button id="settings-nav-item-Browser" type="button" role="tab" aria-selected="false">Browser</button>
          </div>
          <div class="sidebar-group" data-group="account">
            <button id="settings-nav-item-Account" type="button" role="tab" aria-selected="false">Account</button>
          </div>
        </aside>
        <section id="host-right-pane" class="host-right-pane" data-settings-content-pane="true">
          <button id="host-close-settings-btn" class="host-close-btn" type="button" aria-label="Close settings">✕</button>
          <div id="native-general-body" class="native-pane-body">
            <h2>General Settings</h2>
            <p>Native General Panel Content</p>
          </div>
          <div id="native-browser-body" class="native-pane-body" hidden>
            <h2>Browser Settings</h2>
            <p>Native Browser Panel Content</p>
          </div>
          <div id="native-models-body" class="native-pane-body" hidden>
            <h2>Models Settings</h2>
            <p>Native Models Panel Content</p>
          </div>
          <div id="native-account-body" class="native-pane-body" hidden>
            <h2>Account Settings</h2>
            <p>Native Account Panel Content</p>
          </div>
        </section>
      </div>
    </div>
  </main>
</div>
<script>
  (function () {
    var store = {
      ok: true,
      uiPreferences: {
        panelLanguage: 'zh-CN',
        themeMode: 'auto',
        allowBetaUpdates: false,
        nextPromptEnabled: false,
        autoQuotaRefreshEnabled: true,
        autoCheckUpdate: true
      }
    };
    var chineseCfg = { enabled: false, language: 'en', brandTitle: 'english' };
    window.__testSavedPayloads = [];
    window.__testCloseClicks = 0;
    window.__testQuotaResolvedCount = 0;

    document.getElementById('host-close-settings-btn').addEventListener('click', function () {
      window.__testCloseClicks += 1;
    });

    function selectNativeTab(tabKey) {
      ['General', 'Models', 'Browser', 'Account'].forEach(function (k) {
        var btn = document.getElementById('settings-nav-item-' + k);
        var body = document.getElementById('native-' + k.toLowerCase() + '-body');
        var active = k === tabKey;
        if (btn) btn.setAttribute('aria-selected', active ? 'true' : 'false');
        if (body) body.hidden = !active;
      });
    }
    document.getElementById('settings-nav-item-General').addEventListener('click', function () { selectNativeTab('General'); });
    document.getElementById('settings-nav-item-Models').addEventListener('click', function () { selectNativeTab('Models'); });
    document.getElementById('settings-nav-item-Browser').addEventListener('click', function () { selectNativeTab('Browser'); });
    document.getElementById('settings-nav-item-Account').addEventListener('click', function () { selectNativeTab('Account'); });

    window.contextMeterAPI = {
      getSettings: async function () {
        return JSON.parse(JSON.stringify(store));
      },
      saveSettings: async function (payload) {
        window.__testSavedPayloads.push(payload);
        if (payload && typeof payload === 'object') {
          if (payload.uiPreferences) Object.assign(store.uiPreferences, payload.uiPreferences);
          Object.keys(payload).forEach(function (k) {
            if (k !== 'uiPreferences') store.uiPreferences[k] = payload[k];
          });
        }
        return { ok: true, uiPreferences: store.uiPreferences };
      },
      getQuota: async function () {
        window.__testQuotaResolvedCount += 1;
        return {
          ok: true,
          data: {
            ok: true,
            collectorVersion: '${CURRENT_PKG_VERSION}',
            snapshot: {
              syncState: 'fresh',
              fetchedAtMs: Date.now(),
              pools: [
                {
                  poolKey: 'shared_gemini_main',
                  title: 'Gemini 4',
                  remainingFraction: 0.72,
                  buckets: [
                    { windowShort: '5h', windowKey: '5h', remainingFraction: 0.72, isResetPassed: false },
                    { windowShort: '7d', windowKey: 'weekly', remainingFraction: 0.80, isResetPassed: false }
                  ]
                },
                {
                  poolKey: 'shared_3p_pool',
                  title: 'Claude / GPT',
                  remainingFraction: 0.62,
                  buckets: [
                    { windowShort: '5h', windowKey: '5h', remainingFraction: 0.62, isResetPassed: false },
                    { windowShort: '7d', windowKey: 'weekly', remainingFraction: 0.75, isResetPassed: false }
                  ]
                }
              ]
            }
          }
        };
      },
      getTokenHistory: async function () {
        return { ok: true, data: { totalTokens: 0, entries: [], summary: {} } };
      },
      getAccountsOverview: async function () {
        return {
          ok: true,
          activeAccountEmail: 'alice@example.com',
          accounts: [
            {
              email: 'alice@example.com',
              maskedEmail: 'al***ce@example.com',
              isActive: true,
              hasRefreshToken: true,
              quotaSnapshot: {
                pools: [
                  {
                    poolKey: 'shared_gemini_main',
                    buckets: [
                      { windowKey: '5h', windowShort: '5h', remainingFraction: 0.34 },
                      { windowKey: 'weekly', windowShort: '7d', remainingFraction: 0.80 }
                    ]
                  },
                  {
                    poolKey: 'shared_3p_pool',
                    buckets: [
                      { windowKey: '5h', windowShort: '5h', remainingFraction: 0.62 },
                      { windowKey: 'weekly', windowShort: '7d', remainingFraction: 0.75 }
                    ]
                  }
                ]
              }
            },
            { email: 'bob@example.com', maskedEmail: 'bo***ob@example.com', isActive: false, hasRefreshToken: true }
          ],
          autoSwitch: { enabled: false, poolKey: 'shared_gemini_main', metricMode: 'remaining_pct', windowKey: '5h', thresholdPct: 15, candidates: ['bob@example.com'] },
          autoSwitchStatus: { state: 'disabled' }
        };
      },
      modulesAction: async function (action, moduleName, enabled, extra) {
        if (action === 'toggle' && moduleName === 'chinese') {
          chineseCfg.enabled = Boolean(enabled);
          chineseCfg.language = (extra && extra.language) ? extra.language : (enabled ? 'zh-CN' : 'en');
          if (extra && extra.brandTitle) chineseCfg.brandTitle = extra.brandTitle;
        }
        return {
          ok: true,
          restartRequired: action === 'toggle',
          data: { modules: { chinese: Object.assign({}, chineseCfg), proxy: { enabled: false, proxyUrl: 'http://127.0.0.1:7897' } } },
          disk: { chineseReady: true, proxyReady: true },
          runtime: { chineseActive: chineseCfg.enabled }
        };
      },
      enhanceAction: async function () {
        return { ok: true, data: { supported: true, summary: { promptTier: 4, chineseTitleEnabled: true, syncState: 'runtime_confirmed' } } };
      },
      rehydrateAction: async function () {
        return { ok: true, data: { supported: true, status: 'enabled', hookRegistered: true, hookEnabled: true, pythonReady: true, pythonVersion: '3.12.2' } };
      },
      getRuntimeInfo: async function () {
        return { ok: true, backendVersion: '${CURRENT_PKG_VERSION}', backendSource: 'electron-ipc', hostSupportsRestart: true };
      },
      checkUpdate: async function () {
        return { ok: true, hasUpdate: false, currentVersion: '${CURRENT_PKG_VERSION}', installedVersion: '${CURRENT_PKG_VERSION}' };
      }
    };
  })();
</script>
<script src="/meter-core.js"></script>
<script src="/meter-renderer.js"></script>
</body>
</html>`;
}

async function waitForPageReady(cdp, expr, timeoutMs = 4000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const val = await cdp.evaluate(expr);
    if (val) return val;
    await new Promise((r) => setTimeout(r, 40));
  }
  throw new Error(`Timeout waiting for ${expr}`);
}

const CURRENT_PKG_VERSION = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')).version || '0.9.3';

module.exports = { findBrowserExecutable, CdpClient, createHostFixtureHtml, waitForPageReady, CURRENT_PKG_VERSION };
