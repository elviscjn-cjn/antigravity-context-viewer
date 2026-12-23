'use strict';
/**
 * 模块 A 专项回归测试：悬停详情卡片就近贴合锚定 + 凸包安全三角走廊 + 防抢占与防误关状态机
 * 覆盖：
 * 1. 纯数学几何：16px 外扩安全垫、凸包安全三角形走廊（正下方/斜下方）、趋近移动向量判定。
 * 2. 就近贴合锚定：底栏浮卡与回复脚标浮卡紧贴触发元素上方/下方 6px~8px 间隙，打开态 pointer-events: auto。
 * 3. 防抢占防误关铁律：底栏打开浮窗后，真实鼠标沿必经之路穿过上方另一底栏触发器及 .ag-cm-turn-footer 移入浮窗内部，
 *    全程不关闭、不重定位、不被途中触发器抢占（覆盖 280ms 锁定桥与 >300ms 走廊内慢速穿越）。
 * 4. 明确停驻切换：指针移出走廊并在另一触发器持续悬停超过驻留阈值（320ms）后正常切换到新触发器。
 * 5. 彻底离开延时关闭：指针离开触发器、走廊和浮窗后在锁定桥内不闪退，超过延迟阈值后正常关闭。
 * 6. 精简/完整模式一致性 + 昨日同刻纵向柱状图 + 零紫色边框与零禁用词。
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const ROOT_DIR = path.resolve(__dirname, '..');
const { findBrowserExecutable, CdpClient } = require(path.join(__dirname, 'host-settings-browser-fixture.js'));

const CORE_PATH = path.join(ROOT_DIR, 'lib', 'meter-core.js');
const RENDERER_PATH = path.join(ROOT_DIR, 'lib', 'meter-renderer.js');

async function waitForExpr(cdp, expr, timeoutMs = 8000, intervalMs = 50) {
  const deadline = Date.now() + timeoutMs;
  let lastVal = null;
  while (Date.now() < deadline) {
    lastVal = await cdp.evaluate(expr);
    if (lastVal) return lastVal;
    await new Promise(r => setTimeout(r, intervalMs));
  }
  throw new Error(`waitForExpr timeout (${timeoutMs}ms): ${expr}; last=${JSON.stringify(lastVal)}`);
}

async function moveMouse(cdp, x, y) {
  await cdp.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: Math.round(x),
    y: Math.round(y),
    button: 'none',
    buttons: 0
  });
}

async function clickMouse(cdp, x, y) {
  const rx = Math.round(x);
  const ry = Math.round(y);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rx, y: ry, button: 'none', buttons: 0 });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: rx, y: ry, button: 'left', buttons: 1, clickCount: 1 });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rx, y: ry, button: 'left', buttons: 0, clickCount: 1 });
}

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

function buildCorridorWorkbenchHtml() {
  return `<!DOCTYPE html>
<html lang="zh-CN" data-theme="dark">
<head>
<meta charset="utf-8" />
<title>Hover Card Corridor Regression Fixture</title>
<style>
  :root {
    --background: #131316;
    --foreground: #f4f4f6;
    --card: #1a1a1f;
    --secondary: #202026;
    --secondary-foreground: #e5e5ea;
    --muted: #1b1b20;
    --muted-foreground: #9898a3;
    --border: #2c2c34;
    --input: #17171c;
    --accent: #3b82f6;
    --primary: #3b82f6;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: var(--background);
    color: var(--foreground);
    font-family: "Segoe UI", "Microsoft YaHei UI", -apple-system, BlinkMacSystemFont, sans-serif;
    font-size: 13px;
  }
  .workbench {
    display: flex;
    flex-direction: column;
    width: 100vw;
    height: 100vh;
  }
  .titlebar {
    height: 38px;
    flex: 0 0 38px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 14px;
    background: #17171b;
    border-bottom: 1px solid #26262e;
  }
  .titlebar-actions {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .tb-btn {
    height: 26px;
    padding: 0 9px;
    border-radius: 6px;
    border: 1px solid rgba(255,255,255,0.1);
    background: rgba(255,255,255,0.04);
    color: #d4d4dc;
    font-size: 11.5px;
    cursor: pointer;
  }
  .main-shell {
    flex: 1;
    min-height: 0;
    display: flex;
    overflow: hidden;
  }
  .chat-pane {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    background: #131316;
    position: relative;
  }
  .chat-scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 20px 28px 10px;
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    gap: 14px;
  }
  .msg-assistant {
    display: flex;
    flex-direction: column;
    gap: 8px;
    max-width: 88%;
  }
  .msg-body {
    padding: 12px 14px;
    border-radius: 12px;
    background: #19191f;
    border: 1px solid rgba(255,255,255,0.07);
    color: #e4e4ec;
    line-height: 1.55;
  }
  .msg-toolbar {
    display: flex;
    align-items: center;
    gap: 6px;
    padding-left: 2px;
    color: #9ca3af;
    font-size: 11.5px;
  }
  .msg-act-btn {
    border: none;
    background: transparent;
    color: #9ca3af;
    font-size: 11px;
    padding: 2px 6px;
    border-radius: 5px;
    cursor: pointer;
  }
  .composer-area {
    padding: 8px 24px 16px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    max-width: 640px;
    width: 100%;
    margin: 0 auto;
  }
  .surface-composer {
    border: 1px solid #2e2e38;
    border-radius: 12px;
    background: #1a1a20;
    padding: 10px 12px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .composer-input {
    min-height: 44px;
    outline: none;
    color: #e8e8ee;
    font-size: 13px;
    line-height: 1.45;
  }
  .composer-bottom {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 11.5px;
    color: #9696a3;
  }
  /* 强制双行底栏布局以真实复现视频中第二行 daily 胶囊经第一行 tokens/quota 移入浮卡的路径 */
  #composer-status-bar {
    flex-wrap: wrap !important;
    row-gap: 6px !important;
  }
  #composer-status-bar #csb-group-daily {
    flex-basis: 100%;
    justify-content: center;
  }
</style>
</head>
<body>
<div class="workbench">
  <header class="titlebar" data-testid="pane-titlebar">
    <div>Antigravity Context Viewer · Hover Corridor Fixture</div>
    <div class="titlebar-actions" data-testid="pane-titlebar-toolbar">
      <button type="button" class="tb-btn" data-testid="toggle-overview-panel" aria-pressed="false">概览</button>
    </div>
  </header>
  <div class="main-shell">
    <main class="chat-pane" data-testid="conversation-view">
      <div class="chat-scroll">
        <div class="msg-assistant" data-message-id="msg-a1" data-turn-index="1">
          <div class="msg-body">悬停详情卡片安全三角走廊与防抢占回归验收测试对话回复正文。</div>
          <div class="msg-toolbar" data-testid="cascade-system-message-toolbar">
            <button type="button" class="msg-act-btn" aria-label="Copy">复制</button>
            <button type="button" class="msg-act-btn" aria-label="Thumbs up">赞</button>
          </div>
        </div>
      </div>
      <div class="composer-area">
        <div class="surface-composer" data-testid="composer">
          <div class="composer-input" contenteditable="true" role="textbox" aria-label="Message input">测试输入框占位内容</div>
          <div class="composer-bottom">
            <span>Gemini Helium High</span>
            <button type="button">发送</button>
          </div>
        </div>
      </div>
    </main>
  </div>
</div>
<script>
(function initCorridorBridge() {
  const ROUTE_ID = '22222222-3333-4444-8555-666666666666';
  const ACCT_KEY = 'acct_corridor_test';
  const now = new Date();
  const ymd = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const todayKey = ymd(now);
  const yDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const yesterdayKey = ymd(yDate);
  const todayStartMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const yStartMs = new Date(yDate.getFullYear(), yDate.getMonth(), yDate.getDate()).getTime();
  const curMin = Math.max(3, now.getHours() * 60 + now.getMinutes());
  const yBeforeMin = Math.max(1, curMin - 2);
  const yAfterMin = Math.min(1438, curMin + 180);

  const yTokBuckets = { [yBeforeMin]: 72800000, [yAfterMin]: 120000000 };
  const tTokBuckets = { [yBeforeMin]: 130500000 };

  const dailyUsageState = {
    schemaVersion: 1,
    accounts: {
      [ACCT_KEY]: {
        last: {},
        days: {
          [todayKey]: {
            samples: 4,
            firstTs: todayStartMs + 60000,
            estimated: false,
            quota: {
              shared_gemini_main: {
                '5h': { pp: 12, events: 2, estimated: false },
                weekly: { pp: 3.8, events: 1, estimated: false }
              }
            },
            checkpoints: [
              { t: 30000, tokens: 0, q5: 0, q7: 0 },
              { t: yBeforeMin * 60000, tokens: 130500000, q5: 12, q7: 3.8 }
            ]
          },
          [yesterdayKey]: {
            samples: 5,
            firstTs: yStartMs + 60000,
            estimated: false,
            quota: {
              shared_gemini_main: {
                '5h': { pp: 29, events: 3, estimated: false },
                weekly: { pp: 12, events: 2, estimated: false }
              }
            },
            checkpoints: [
              { t: yBeforeMin * 60000, tokens: 72800000, q5: 29, q7: 12 },
              { t: yAfterMin * 60000, tokens: 192800000, q5: 55, q7: 19 }
            ]
          }
        }
      }
    }
  };

  const buildQuotaPayload = () => {
    const nowMs = Date.now();
    return {
      ok: true,
      data: {
        ok: true,
        collectorVersion: '1.0.71',
        snapshot: {
          schemaVersion: 1,
          syncState: 'fresh',
          accountScopeKey: ACCT_KEY,
          email: 'elvis@antigravity.dev',
          accountEmail: 'elvis@antigravity.dev',
          accountPlan: 'Ultra',
          fetchedAtMs: nowMs,
          isFresh: true,
          pools: [
            {
              poolKey: 'shared_gemini_main',
              title: 'Gemini',
              label: 'Gemini',
              remainingFraction: 0.96,
              models: [{ productLabel: 'Gemini Helium High', vendor: 'google' }],
              buckets: [
                { bucketId: 'g-5h', windowShort: '5h', windowKey: '5h', remainingFraction: 0.96, isResetPassed: false, resetAtMs: nowMs + 2.8 * 3600 * 1000 },
                { bucketId: 'g-7d', windowShort: '7d', windowKey: 'weekly', remainingFraction: 0.83, isResetPassed: false, resetAtMs: nowMs + 4.4 * 86400 * 1000 }
              ]
            },
            {
              poolKey: 'shared_3p_pool',
              title: 'Claude / GPT',
              label: 'Claude / GPT',
              remainingFraction: 0.88,
              models: [{ productLabel: 'Claude Opus 4.6', vendor: 'anthropic' }],
              buckets: [
                { bucketId: 'c-5h', windowShort: '5h', windowKey: '5h', remainingFraction: 0.88, isResetPassed: false, resetAtMs: nowMs + 3.2 * 3600 * 1000 },
                { bucketId: 'c-7d', windowShort: '7d', windowKey: 'weekly', remainingFraction: 0.70, isResetPassed: false, resetAtMs: nowMs + 5.1 * 86400 * 1000 }
              ]
            }
          ]
        }
      }
    };
  };

  const buildUsagePayload = () => {
    const accDaily = {
      [todayKey]: { input: 4900000, output: 285000, cache: 67600000, total: 130500000 },
      [yesterdayKey]: { input: 3100000, output: 190000, cache: 69500000, total: 72800000 }
    };
    const intradayBackfill = {
      bucketMinutes: 1,
      hasHistoryBeforeToday: true,
      todayTokenBuckets1m: tTokBuckets,
      yesterdayTokenBuckets1m: yTokBuckets
    };
    const callNow = Date.now() - 3000;
    const calls = [
      {
        callId: 'call-corridor-1',
        cascadeId: ROUTE_ID,
        stepIndex: 1,
        turnIndex: 1,
        model: 'Gemini Helium High',
        modelDisplay: 'Gemini Helium High',
        timestamp: callNow - 5000,
        inputTokens: 95800,
        cacheReadTokens: 161600,
        outputTokens: 3200,
        totalTokens: 260600,
        windowTokens: 1000000,
        ttftSec: 0.82,
        durationSec: 12.0,
        tps: 117,
        streamingTps: 117
      },
      {
        callId: 'call-corridor-2',
        cascadeId: ROUTE_ID,
        stepIndex: 2,
        turnIndex: 1,
        model: 'Gemini Helium High',
        modelDisplay: 'Gemini Helium High',
        timestamp: callNow,
        inputTokens: 82000,
        cacheReadTokens: 175400,
        outputTokens: 4000,
        totalTokens: 261400,
        windowTokens: 1000000,
        ttftSec: 0.76,
        durationSec: 10.5,
        tps: 116,
        streamingTps: 116
      }
    ];
    return {
      ok: true,
      route: ROUTE_ID,
      count: calls.length,
      accountScopeKey: ACCT_KEY,
      currentAccountEmail: 'elvis@antigravity.dev',
      totalTokens: 130500000,
      latest: {
        cascadeId: ROUTE_ID,
        model: 'Gemini Helium High',
        actual: 257400,
        budget: 1000000,
        speed: { tps: 117, ttftSec: 0.76, durationSec: 10.5 }
      },
      sessionCalls: calls,
      dailyMap: accDaily,
      usageByAccount: {
        [ACCT_KEY]: {
          accountScopeKey: ACCT_KEY,
          dailyMap: accDaily,
          intradayBackfill
        }
      },
      dailyUsageBackfillByAccount: {
        [ACCT_KEY]: intradayBackfill
      }
    };
  };

  window.__CORRIDOR_REFRESH_COUNT = 0;
  window.__CORRIDOR_SYNC_COUNT = 0;
  window.history.replaceState({}, '', '/conversation/' + ROUTE_ID);
  window.contextMeterAPI = {
    getSettings: async () => (await fetch('/api/settings')).json(),
    saveSettings: async (patch) => (await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch || {})
    })).json(),
    getQuota: async () => buildQuotaPayload(),
    getTokenHistory: async () => {
      window.__CORRIDOR_REFRESH_COUNT += 1;
      return { ok: true, data: buildUsagePayload() };
    },
    scan: async () => {
      const u = buildUsagePayload();
      return { ok: true, data: { ok: true, route: ROUTE_ID, cascadeId: ROUTE_ID, count: u.count, latest: u.latest, sessionCalls: u.sessionCalls, calls: u.sessionCalls } };
    },
    getSessionTimeline: async () => {
      const u = buildUsagePayload();
      return { ok: true, data: { ok: true, cascadeId: ROUTE_ID, calls: u.sessionCalls } };
    },
    syncDailyUsageCompare: async () => {
      window.__CORRIDOR_SYNC_COUNT += 1;
      return { ok: true, state: dailyUsageState };
    },
    getAccountsOverview: async () => ({
      ok: true,
      activeAccountEmail: 'elvis@antigravity.dev',
      activeAccount: { email: 'elvis@antigravity.dev', accountScopeKey: ACCT_KEY, plan: 'Ultra' },
      accounts: [{ email: 'elvis@antigravity.dev', isActive: true, accountScopeKey: ACCT_KEY, plan: 'Ultra', active: true }]
    }),
    getRuntimeInfo: async () => ({ ok: true, backendVersion: '1.0.71', backendSource: 'electron-ipc', hostSupportsRestart: true }),
    getUnlockStatus: async () => ({ ok: true, unlocked: true }),
    checkUpdate: async () => ({ ok: true, currentVersion: '1.0.71', installedVersion: '1.0.71', hasUpdate: false }),
    getHostGuardStatus: async () => ({ ok: true, enabled: false, mode: 'plugin' }),
    getRehydrateStatus: async () => ({ ok: true, hookRegistered: false, hookEnabled: false })
  };
})();
</script>
<script src="/meter-core.js"></script>
<script src="/meter-renderer.js"></script>
</body>
</html>`;
}

test('悬停详情卡片安全三角走廊、防抢占铁律、驻留切换与延时关闭真实浏览器端到端回归', async (t) => {
  const probe = findBrowserExecutable();
  if (!probe.path) {
    t.skip('未找到本机 Chrome/Edge，跳过真实 Chromium 走廊回归测试');
    return;
  }

  const serverSettings = {
    ok: true,
    displayMode: 'compact',
    showComposerQuotaSummary: true,
    showTurnFooterStats: true,
    hoverCardsEnabled: true,
    dualModeShowcaseV1017Seen: true,
    compactModeToggleGuideSeen: true,
    panelLanguage: 'zh-CN',
    themeMode: 'dark',
    uiPreferences: {
      displayMode: 'compact',
      showComposerQuotaSummary: true,
      showTurnFooterStats: true,
      hoverCardsEnabled: true,
      dualModeShowcaseV1017Seen: true,
      compactModeToggleGuideSeen: true,
      panelLanguage: 'zh-CN',
      themeMode: 'dark'
    }
  };

  const fixtureHtml = buildCorridorWorkbenchHtml();
  const server = http.createServer((req, res) => {
    if (req.url === '/meter-core.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(fs.readFileSync(CORE_PATH));
      return;
    }
    if (req.url === '/meter-renderer.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(fs.readFileSync(RENDERER_PATH));
      return;
    }
    if (req.url === '/api/settings' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(serverSettings));
      return;
    }
    if (req.url === '/api/settings' && req.method === 'POST') {
      let body = '';
      req.on('data', (c) => { body += c.toString('utf8'); });
      req.on('end', () => {
        try {
          const patch = JSON.parse(body || '{}');
          if (patch.hoverCardsEnabled !== undefined) {
            serverSettings.hoverCardsEnabled = Boolean(patch.hoverCardsEnabled);
            serverSettings.uiPreferences.hoverCardsEnabled = Boolean(patch.hoverCardsEnabled);
          }
          if (typeof patch.displayMode === 'string') {
            serverSettings.displayMode = patch.displayMode;
            serverSettings.uiPreferences.displayMode = patch.displayMode;
          }
        } catch { }
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(serverSettings));
      });
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(fixtureHtml);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}/`;

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agcm-corridor-browser-'));
  const chromeProc = spawn(probe.path, [
    '--headless=new',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--window-size=1280,820',
    baseUrl
  ], { stdio: ['ignore', 'pipe', 'pipe'] });

  let cdp = null;
  try {
    const wsUrl = await new Promise((resolve, reject) => {
      let buf = '';
      const tm = setTimeout(() => reject(new Error(`Chrome CDP startup timeout: ${buf}`)), 12000);
      const onData = (chunk) => {
        buf += chunk.toString('utf8');
        const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (m) {
          clearTimeout(tm);
          resolve(m[1]);
        }
      };
      chromeProc.stderr.on('data', onData);
      chromeProc.stdout.on('data', onData);
    });

    const pagesRes = await fetch(`${wsUrl.replace(/^ws:/, 'http:').replace(/\/devtools\/browser\/.*$/, '/json/list')}`);
    const pages = await pagesRes.json();
    const targetPage = pages.find(p => p.type === 'page' && p.webSocketDebuggerUrl) || pages[0];
    assert.ok(targetPage?.webSocketDebuggerUrl, '必须获取到 CDP 页面 WebSocket');

    cdp = new CdpClient(targetPage.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 820,
      deviceScaleFactor: 1,
      mobile: false
    });

    await waitForExpr(cdp, `Boolean(window.__AGContextMeter && document.getElementById('ag-context-meter') && document.getElementById('composer-status-bar'))`, 10000);
    await cdp.evaluate(`(async () => {
      const api = window.__AGContextMeter;
      await api.restoreSettingsForTest?.();
      const th = await window.contextMeterAPI.getTokenHistory();
      if (th?.data) api.setTokenHistoryForTest?.(th.data);
      const q = await window.contextMeterAPI.getQuota();
      if (q?.data?.snapshot) {
        api.applySidecarQuotaSnapshot?.({
          accountScopeKey: q.data.snapshot.accountScopeKey,
          fetchedAtMs: q.data.snapshot.fetchedAtMs,
          snapshot: q.data.snapshot
        });
      }
      api.setSpeedRecordsForTest?.([], th?.data?.sessionCalls || []);
      api.setContextLatestForTest?.(th?.data?.latest || null);
      await api.refreshQuotaForTest?.(true);
      await new Promise(r => setTimeout(r, 180));
    })()`);
    await waitForExpr(cdp, `(() => {
      const daily = document.getElementById('csb-group-daily');
      const quota = document.getElementById('csb-group-quota');
      const tokens = document.getElementById('csb-group-tokens');
      const tf = document.querySelector('.ag-cm-turn-footer');
      return Boolean(daily && !daily.hidden && quota && !quota.hidden && tokens && !tokens.hidden && tf);
    })()`, 8000);

    // =========================================================================
    // 1. 纯数学几何单测：外扩 16px 安全垫 + 凸包安全三角走廊 + 移动趋近向量
    // =========================================================================
    const geomCheck = await cdp.evaluate(`(() => {
      const fn = window.__AGContextMeter.evaluateHoverCorridorGeometryForTest;
      const cardRect = { left: 400, top: 460, right: 740, bottom: 660, width: 340, height: 200 };
      const p0 = { x: 570, y: 780 };
      const now = 10000;
      const inMid = fn({ x: 560, y: 720, ts: now }, p0, cardRect, { x: 570, y: 760, ts: now - 20 }, now);
      const inPad = fn({ x: 390, y: 670, ts: now }, p0, cardRect, { x: 390, y: 690, ts: now - 20 }, now);
      const outLeft = fn({ x: 220, y: 740, ts: now }, p0, cardRect, { x: 320, y: 740, ts: now - 20 }, now);
      const movingAway = fn({ x: 570, y: 810, ts: now }, p0, cardRect, { x: 570, y: 785, ts: now - 20 }, now);
      const staleMove = fn({ x: 220, y: 740, ts: now - 400 }, p0, cardRect, { x: 200, y: 760, ts: now - 430 }, now);
      // 斜下方 P0 指向浮窗凸包双切点测试
      const p0Diag = { x: 260, y: 780 };
      const diagMid = fn({ x: 370, y: 640, ts: now }, p0Diag, cardRect, { x: 330, y: 690, ts: now - 20 }, now);
      return { inMid, inPad, outLeft, movingAway, staleMove, diagMid };
    })()`);
    assert.equal(geomCheck.inMid.inTriangle, true, '正下方走廊中点必须落入安全三角形内');
    assert.equal(geomCheck.inMid.inCorridor, true);
    assert.equal(geomCheck.inMid.movingToward, true, '距离浮窗边缘减小时 movingToward 必须为 true');
    assert.equal(geomCheck.inPad.inPaddedRect, true, '16px 外扩安全垫矩形内必须判定为 inPaddedRect=true');
    assert.equal(geomCheck.outLeft.inCorridor, false, '大幅偏离走廊左侧点必须判定为 inCorridor=false');
    assert.equal(geomCheck.outLeft.movingToward, false, '远离浮窗的横向移动不得误判为趋近');
    assert.equal(geomCheck.movingAway.inCorridor, false, '向下反方向远离浮窗不得滞留在走廊内');
    assert.equal(geomCheck.movingAway.movingToward, false);
    assert.equal(geomCheck.staleMove.movingToward, false, '超过移动新鲜期静止后 movingToward 必须复位为 false');
    assert.equal(geomCheck.diagMid.inCorridor, true, '斜下方凸包双切点安全三角形必须覆盖斜向路径');

    // 工具函数：采集所有关键触发器与悬浮卡片当前状态及几何
    const snapshotUi = () => cdp.evaluate(`(() => {
      const host = document.getElementById('ag-context-meter');
      const sr = host.shadowRoot;
      const csbSr = document.getElementById('ag-context-meter-csb-float-host')?.shadowRoot || sr;
      const toRect = (el) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return {
          left: Math.round(r.left),
          top: Math.round(r.top),
          right: Math.round(r.right),
          bottom: Math.round(r.bottom),
          width: Math.round(r.width),
          height: Math.round(r.height)
        };
      };
      const cardInfo = (id) => {
        const c = csbSr.getElementById(id) || sr.getElementById(id);
        if (!c) return null;
        const cs = getComputedStyle(c);
        return {
          hidden: Boolean(c.hidden),
          display: cs.display,
          pointerEvents: cs.pointerEvents,
          placement: c.getAttribute('data-csb-placement'),
          borderColor: cs.borderColor,
          rect: toRect(c)
        };
      };
      const tfCard = document.getElementById('ag-turn-footer-hover-card');
      return {
        dailyBtn: toRect(document.getElementById('csb-group-daily')),
        tokensBtn: toRect(document.getElementById('csb-group-tokens')),
        quotaBtn: toRect(document.getElementById('csb-group-quota')),
        speedBtn: toRect(document.getElementById('csb-group-speed')),
        composer: toRect(document.querySelector('.surface-composer')),
        tfBadge: toRect(document.querySelector('.ag-cm-turn-footer')),
        dailyCard: cardInfo('csb-card-daily'),
        tokensCard: cardInfo('csb-card-tokens'),
        quotaCard: cardInfo('csb-card-quota'),
        tfCard: tfCard ? {
          exists: true,
          placement: tfCard.getAttribute('data-hover-placement'),
          borderColor: getComputedStyle(tfCard).borderColor,
          rect: toRect(tfCard)
        } : { exists: false },
        corridor: window.__AGContextMeter.getHoverCorridorStateForTest()
      };
    })()`);

    // 先把鼠标放到左上角空白处初始化干净状态
    await moveMouse(cdp, 60, 60);
    await sleep(60);

    // =========================================================================
    // 2. 就近贴合锚定校验（6px~8px 间隙） + 场景 3A：双行底栏穿行不抢占、不关闭、不重定位
    // =========================================================================
    const initGeom = await snapshotUi();
    assert.ok(initGeom.dailyBtn.top > initGeom.tokensBtn.top, '测试布局中 #csb-group-daily 应位于第一行 #csb-group-tokens 下方形成必经之路');

    // 将真实鼠标移入底栏第二行 #csb-group-daily
    const dailyCx = Math.round((initGeom.dailyBtn.left + initGeom.dailyBtn.right) / 2);
    const dailyCy = Math.round((initGeom.dailyBtn.top + initGeom.dailyBtn.bottom) / 2);
    await moveMouse(cdp, dailyCx, dailyCy);
    await sleep(160);

    const openSnap = await snapshotUi();
    const hitInfo = await cdp.evaluate(`(() => {
      const h = document.elementFromPoint(${dailyCx}, ${dailyCy});
      return { tag: h?.tagName, id: h?.id, cls: h?.className, hoverEnabled: window.__AGContextMeter.getHoverCardsEnabledForTest() };
    })()`);
    assert.equal(openSnap.dailyCard.hidden, false, `悬停 #csb-group-daily 后 #csb-card-daily 必须立即打开; pt=(${dailyCx},${dailyCy}) hit=${JSON.stringify(hitInfo)} btn=${JSON.stringify(openSnap.dailyBtn)} card=${JSON.stringify(openSnap.dailyCard)} corridor=${JSON.stringify(openSnap.corridor)}`);
    assert.equal(openSnap.dailyCard.pointerEvents, 'auto', '打开态悬停浮卡必须允许 pointer-events: auto 以便移入交互');
    const anchorGap = openSnap.dailyBtn.top - openSnap.dailyCard.rect.bottom;
    assert.ok(anchorGap >= 6 && anchorGap <= 8, `底栏浮卡必须就近贴合触发器上方 6px~8px 间隙，实测 gap=${anchorGap}px`);

    const lockedRect = openSnap.dailyCard.rect;
    // 沿从 #csb-group-daily 直达 #csb-card-daily 的路径分步上移，并在途中明确触发位于必经之路上的 #csb-group-tokens（甚至模拟鼠标经过）
    const midY = Math.round((openSnap.dailyBtn.top + lockedRect.bottom) / 2);
    const cardInsideY = Math.round((lockedRect.top + lockedRect.bottom) / 2);
    const cardInsideX = Math.round((lockedRect.left + lockedRect.right) / 2);

    // Step 1: 离开 #csb-group-daily 到达间隙中点，并主动模拟途中另一触发器 #csb-group-tokens 收到 mouseenter（即使坐标落在必经之路上）
    await moveMouse(cdp, dailyCx, midY);
    await cdp.evaluate(`(() => {
      const tBtn = document.getElementById('csb-group-tokens');
      tBtn.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false, clientX: ${dailyCx}, clientY: ${midY} }));
    })()`);
    await sleep(45);

    const midSnap = await snapshotUi();
    assert.equal(midSnap.dailyCard.hidden, false, '穿过途中 #csb-group-tokens 时 #csb-card-daily 绝不能关闭');
    assert.equal(midSnap.tokensCard.hidden, true, '穿过途中 #csb-group-tokens 时绝不能被抢占切出 #csb-card-tokens');
    assert.ok(
      Math.abs(midSnap.dailyCard.rect.left - lockedRect.left) <= 1
      && Math.abs(midSnap.dailyCard.rect.top - lockedRect.top) <= 1
      && Math.abs(midSnap.dailyCard.rect.bottom - lockedRect.bottom) <= 1,
      `穿过途中触发器时浮窗绝不能重定位: before=${JSON.stringify(lockedRect)} after=${JSON.stringify(midSnap.dailyCard.rect)}`
    );

    // Step 2: 途中再经过回复脚标 .ag-cm-turn-footer 派发 pointerenter（坐标在走廊内且朝浮窗靠近），验证跨系统同样绝不抢占
    const nearCardBottomY = lockedRect.bottom + 3;
    await moveMouse(cdp, dailyCx, nearCardBottomY);
    await cdp.evaluate(`(() => {
      const tf = document.querySelector('.ag-cm-turn-footer');
      tf.dispatchEvent(new PointerEvent('pointerenter', { bubbles: false, clientX: ${dailyCx}, clientY: ${nearCardBottomY} }));
    })()`);
    await sleep(45);

    const crossSnap = await snapshotUi();
    assert.equal(crossSnap.dailyCard.hidden, false, '跨系统扫过 .ag-cm-turn-footer 时 #csb-card-daily 绝不能关闭');
    assert.equal(crossSnap.tfCard.exists, false, '跨系统扫过 .ag-cm-turn-footer 时绝不能抢占弹出 #ag-turn-footer-hover-card');
    assert.ok(
      Math.abs(crossSnap.dailyCard.rect.left - lockedRect.left) <= 1
      && Math.abs(crossSnap.dailyCard.rect.top - lockedRect.top) <= 1,
      '跨系统扫过触发器时浮窗绝不能重定位'
    );

    // Step 3: 指针真正进入 #csb-card-daily 内部并停留超过 380ms（远超锁定桥），验证稳定保持打开且可点击刷新按钮
    await moveMouse(cdp, cardInsideX, cardInsideY);
    await sleep(380);
    const insideSnap = await snapshotUi();
    assert.equal(insideSnap.dailyCard.hidden, false, '移入 #csb-card-daily 内部后必须持续保持打开');
    assert.equal(insideSnap.tokensCard.hidden, true);
    assert.equal(insideSnap.tfCard.exists, false);
    assert.equal(insideSnap.corridor.active?.pointerInCard, true, '走廊控制器必须准确识别指针已进入浮窗内部');

    // 点击卡片内部刷新按钮，验证不误关卡片且触发刷新
    const refreshCheck = await cdp.evaluate(`(() => {
      const sr = document.getElementById('ag-context-meter-csb-float-host')?.shadowRoot || document.getElementById('ag-context-meter').shadowRoot;
      const btn = sr.querySelector('#csb-card-daily .csb-daily-refresh-btn');
      const r = btn.getBoundingClientRect();
      return { beforeSync: window.__CORRIDOR_SYNC_COUNT, x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    })()`);
    await clickMouse(cdp, refreshCheck.x, refreshCheck.y);
    await sleep(140);
    const afterRefreshClick = await snapshotUi();
    const afterSyncCount = await cdp.evaluate(`window.__CORRIDOR_SYNC_COUNT`);
    assert.equal(afterRefreshClick.dailyCard.hidden, false, '在悬停浮窗内部点击刷新按钮不得误关卡片');
    assert.ok(afterSyncCount > refreshCheck.beforeSync, `在悬停浮窗内部点击刷新按钮必须真实触发 syncDailyUsageCompare 刷新回调 (before=${refreshCheck.beforeSync}, after=${afterSyncCount})`);

    // =========================================================================
    // 3B. 长距离慢速穿越（> 320ms）测试：即使移动总耗时超过 280ms 锁定桥，
    //     只要始终在凸包安全三角走廊内且朝浮窗移动，穿过上方真实 .ag-cm-turn-footer 仍全程不抢占、不关闭、不重定位！
    // =========================================================================
    await moveMouse(cdp, 60, 60);
    await sleep(420);
    const closedReset = await snapshotUi();
    assert.equal(closedReset.dailyCard.hidden, true, '移至空白区超过延迟阈值后浮卡必须已关闭');

    // 重新在 #csb-group-daily 打开，然后把卡片顶抬模拟输入框高度场景（或验证真实大跨度走廊：在 #csb-group-daily 与卡片之间放入 .ag-cm-turn-footer）
    await moveMouse(cdp, dailyCx, dailyCy);
    await sleep(160);
    // 模拟极端大跨度：让 .ag-cm-turn-footer 真实位于 #csb-group-daily 和 #csb-card-daily 之间，分 6 步共耗时 360ms 慢速斜线穿越
    const slowCorridorSetup = await cdp.evaluate(`(() => {
      const sr = document.getElementById('ag-context-meter-csb-float-host')?.shadowRoot || document.getElementById('ag-context-meter').shadowRoot;
      const card = sr.getElementById('csb-card-daily');
      const tf = document.querySelector('.ag-cm-turn-footer');
      const dailyBtn = document.getElementById('csb-group-daily');
      const dr = dailyBtn.getBoundingClientRect();
      // 将卡片固定摆到输入框上方形成 120px 通道，使真实的 .ag-cm-turn-footer 居中卡在必经之路上
      const origBottom = card.style.bottom;
      card.style.bottom = (window.innerHeight - dr.top + 120) + 'px';
      const cr = card.getBoundingClientRect();
      const origTfStyle = tf.getAttribute('style') || '';
      tf.style.position = 'fixed';
      tf.style.left = Math.round(cr.left + 20) + 'px';
      tf.style.top = Math.round(cr.bottom + 46) + 'px';
      tf.style.zIndex = '2147483500';
      const tfr = tf.getBoundingClientRect();
      return {
        origBottom,
        origTfStyle,
        cardRect: { left: Math.round(cr.left), top: Math.round(cr.top), right: Math.round(cr.right), bottom: Math.round(cr.bottom) },
        tfRect: { left: Math.round(tfr.left), top: Math.round(tfr.top), right: Math.round(tfr.right), bottom: Math.round(tfr.bottom) },
        start: { x: Math.round((dr.left + dr.right) / 2), y: Math.round((dr.top + dr.bottom) / 2) }
      };
    })()`);

    try {
      const targetX = Math.round((slowCorridorSetup.cardRect.left + slowCorridorSetup.cardRect.right) / 2 + 24);
      const targetY = Math.round((slowCorridorSetup.cardRect.top + slowCorridorSetup.cardRect.bottom) / 2);
      const steps = 6;
      for (let i = 1; i <= steps; i++) {
        const ratio = i / steps;
        const px = Math.round(slowCorridorSetup.start.x + (targetX - slowCorridorSetup.start.x) * ratio);
        const py = Math.round(slowCorridorSetup.start.y + (targetY - slowCorridorSetup.start.y) * ratio);
        await moveMouse(cdp, px, py);
        await sleep(60); // 6 * 60ms = 360ms > 280ms 锁定桥！
        const stepSnap = await snapshotUi();
        assert.equal(stepSnap.dailyCard.hidden, false, `慢速穿越走廊第 ${i}/${steps} 步（含穿过 .ag-cm-turn-footer）绝不能关闭原浮卡`);
        assert.equal(stepSnap.tfCard.exists, false, `慢速穿越走廊第 ${i}/${steps} 步经过 .ag-cm-turn-footer 绝不能被抢占`);
        assert.equal(stepSnap.tokensCard.hidden, true, `慢速穿越走廊第 ${i}/${steps} 步绝不能切出 #csb-card-tokens`);
        assert.ok(
          Math.abs(stepSnap.dailyCard.rect.left - slowCorridorSetup.cardRect.left) <= 1
          && Math.abs(stepSnap.dailyCard.rect.top - slowCorridorSetup.cardRect.top) <= 1,
          `慢速穿越第 ${i}/${steps} 步浮卡绝不能重定位: before=${JSON.stringify(slowCorridorSetup.cardRect)} after=${JSON.stringify(stepSnap.dailyCard.rect)} pt=(${px},${py}) corridor=${JSON.stringify(stepSnap.corridor)}`
        );
      }
      const arrivedSnap = await snapshotUi();
      assert.equal(arrivedSnap.dailyCard.hidden, false, '慢速穿越完成进入浮卡后必须保持打开');
      assert.equal(arrivedSnap.corridor.active?.pointerInCard, true);
    } finally {
      await cdp.evaluate(`(() => {
        const tf = document.querySelector('.ag-cm-turn-footer');
        tf.setAttribute('style', ${JSON.stringify(slowCorridorSetup.origTfStyle)});
      })()`);
    }

    // =========================================================================
    // 4. 移出走廊并在另一触发器持续悬停超过驻留阈值（320ms）-> 正常切换
    // =========================================================================
    await moveMouse(cdp, 60, 60);
    await sleep(400);

    // 4A: 底栏 #csb-group-speed（最左侧）打开 -> 移出走廊到最右侧 #csb-group-quota
    const g4 = await snapshotUi();
    const speedCx = Math.round((g4.speedBtn.left + g4.speedBtn.right) / 2);
    const speedCy = Math.round((g4.speedBtn.top + g4.speedBtn.bottom) / 2);
    const quotaCx = Math.round((g4.quotaBtn.left + g4.quotaBtn.right) / 2);
    const quotaCy = Math.round((g4.quotaBtn.top + g4.quotaBtn.bottom) / 2);

    await moveMouse(cdp, speedCx, speedCy);
    await sleep(60);
    let s4 = await snapshotUi();
    assert.equal(s4.corridor.active?.cardId, 'csb-card-speed', '悬停速度项应打开 #csb-card-speed');

    // 离开速度项并直接横移出走廊进入右侧 #csb-group-quota
    await moveMouse(cdp, quotaCx, quotaCy);
    await sleep(100);
    s4 = await snapshotUi();
    assert.equal(s4.corridor.active?.cardId, 'csb-card-speed', '进入另一触发器仅 100ms（< 260ms 且在锁定桥内）不得提前抢占');
    assert.equal(s4.quotaCard.hidden, true, '100ms 时新触发器浮卡尚不得弹出');

    // 继续停驻至总计 320ms（超过 260ms 驻留阈值与 290ms 锁定桥）
    await sleep(240);
    s4 = await snapshotUi();
    assert.equal(s4.quotaCard.hidden, false, `移出走廊并在 #csb-group-quota 持续停驻 340ms 后必须正常切换到新浮卡; speed=${JSON.stringify(g4.speedBtn)} quota=${JSON.stringify(g4.quotaBtn)} corridor=${JSON.stringify(s4.corridor)}`);
    assert.equal(s4.corridor.active?.cardId, 'csb-card-quota');

    // 4B: 跨系统切换 — 从 #csb-group-quota 移出走廊到上方远处的 .ag-cm-turn-footer 持续停驻 340ms
    const tfX = Math.round(g4.tfBadge.left + 40);
    const tfY = Math.round((g4.tfBadge.top + g4.tfBadge.bottom) / 2);
    await moveMouse(cdp, tfX, tfY);
    await sleep(100);
    let s4b = await snapshotUi();
    assert.equal(s4b.quotaCard.hidden, false, '进入 .ag-cm-turn-footer 仅 100ms 时原底栏浮卡不得提前被抢占');
    assert.equal(s4b.tfCard.exists, false);

    await sleep(240);
    s4b = await snapshotUi();
    assert.equal(s4b.tfCard.exists, true, '移出走廊并在 .ag-cm-turn-footer 停驻 340ms 后必须正常切换到回复脚标浮卡');
    assert.equal(s4b.quotaCard.hidden, true, '切换到回复脚标浮卡后旧底栏浮卡必须自动关闭');
    await sleep(140); // 等待 130ms 入场平移动画落定后再精确校验间隙
    s4b = await snapshotUi();
    const tfGap = s4b.tfBadge.top - s4b.tfCard.rect.bottom;
    assert.ok(tfGap >= 6 && tfGap <= 8, `回复脚标浮卡必须紧贴触发器上方 6px~8px 间隙，实测 gap=${tfGap}px`);

    // =========================================================================
    // 5. 指针彻底移出触发器、走廊和浮窗 -> 锁定桥内不闪退，超时正常延时关闭
    // =========================================================================
    // 先移入 #ag-turn-footer-hover-card 内部停留 220ms，验证保持打开
    const tfCardCx = Math.round((s4b.tfCard.rect.left + s4b.tfCard.rect.right) / 2);
    const tfCardCy = Math.round((s4b.tfCard.rect.top + s4b.tfCard.rect.bottom) / 2);
    await moveMouse(cdp, tfCardCx, tfCardCy);
    await sleep(220);
    let s5 = await snapshotUi();
    assert.equal(s5.tfCard.exists, true, '鼠标停留在回复脚标浮卡内部时必须保持打开');

    // 移到远处空白区
    await moveMouse(cdp, 40, 120);
    await sleep(100);
    s5 = await snapshotUi();
    assert.equal(s5.tfCard.exists, true, '彻底移出后 100ms（意图锁定桥内）不得瞬间闪退');
    await sleep(280);
    s5 = await snapshotUi();
    assert.equal(s5.tfCard.exists, false, '彻底移出触发器、走廊与浮窗 380ms 后必须正常关闭');

    // 同理验证底栏浮卡从卡片内部彻底移出到空白区后延时关闭
    await moveMouse(cdp, dailyCx, dailyCy);
    await sleep(160);
    const s5dOpen = await snapshotUi();
    assert.equal(s5dOpen.dailyCard.hidden, false);
    await moveMouse(cdp, Math.round((s5dOpen.dailyCard.rect.left + s5dOpen.dailyCard.rect.right) / 2), Math.round((s5dOpen.dailyCard.rect.top + s5dOpen.dailyCard.rect.bottom) / 2));
    await sleep(160);
    await moveMouse(cdp, 40, 120);
    await sleep(100);
    let s5d = await snapshotUi();
    assert.equal(s5d.dailyCard.hidden, false, '离开底栏浮卡 100ms（锁定桥内）不得瞬间闪退');
    await sleep(280);
    s5d = await snapshotUi();
    assert.equal(s5d.dailyCard.hidden, true, '离开底栏浮卡 380ms 后必须彻底关闭');
    assert.equal(s5d.dailyCard.pointerEvents, 'none', '关闭后 pointer-events 必须恢复为 none 不挡底层交互');

    // =========================================================================
    // 6. 上方空间不足自动翻转下方 6px~8px + 精简/完整模式一致性 + 柱状图 + 零紫色边框与禁用词
    // =========================================================================
    const belowPlacementCheck = await cdp.evaluate(`(async () => {
      const btn = document.getElementById('csb-group-tokens');
      const sr = document.getElementById('ag-context-meter-csb-float-host')?.shadowRoot || document.getElementById('ag-context-meter').shadowRoot;
      const card = sr.getElementById('csb-card-tokens');
      const origGetRect = btn.getBoundingClientRect.bind(btn);
      btn.getBoundingClientRect = () => ({ left: 420, top: 52, right: 540, bottom: 76, width: 120, height: 24 });
      btn.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
      const cr = card.getBoundingClientRect();
      const placement = card.getAttribute('data-csb-placement');
      const belowGap = Math.round(cr.top - 76);
      btn.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false }));
      btn.getBoundingClientRect = origGetRect;
      return { placement, belowGap };
    })()`);
    assert.equal(belowPlacementCheck.placement, 'below', '上方空间不足时浮卡必须自动翻转至触发器下方');
    assert.ok(belowPlacementCheck.belowGap >= 6 && belowPlacementCheck.belowGap <= 8, `下方翻转间隙必须在 6px~8px，实测 ${belowPlacementCheck.belowGap}px`);

    // 精简与完整模式下 hoverCardsEnabled 一致性 + 昨日同刻柱状图 + 零紫色边框与禁用词
    const consistencyAudit = await cdp.evaluate(`(async () => {
      const api = window.__AGContextMeter;
      const sr = document.getElementById('ag-context-meter').shadowRoot;
      const csbSr = document.getElementById('ag-context-meter-csb-float-host')?.shadowRoot || sr;
      const probeMode = async (mode, enabled) => {
        api.setDisplayMode(mode, { persist: false });
        api.setHoverCardsEnabledForTest(enabled, { persist: false });
        await new Promise(r => setTimeout(r, 140));
        const dailyBtn = document.getElementById('csb-group-daily');
        const dailyCard = csbSr.getElementById('csb-card-daily') || sr.getElementById('csb-card-daily');
        dailyBtn.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
        await new Promise(r => setTimeout(r, 60));
        const cols = dailyCard.querySelectorAll('.csb-daily-vcol').length;
        const bars = dailyCard.querySelectorAll('.csb-daily-vbar').length;
        const text = dailyCard.textContent || '';
        const borderColor = getComputedStyle(dailyCard).borderColor;
        const dailyVisible = !dailyCard.hidden;
        dailyBtn.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false }));

        const tf = document.querySelector('.ag-cm-turn-footer');
        tf.dispatchEvent(new PointerEvent('pointerenter', { bubbles: false }));
        await new Promise(r => setTimeout(r, 60));
        const tfCard = document.getElementById('ag-turn-footer-hover-card');
        const tfVisible = Boolean(tfCard);
        const tfBorder = tfCard ? getComputedStyle(tfCard).borderColor : '';
        tf.dispatchEvent(new PointerEvent('pointerleave', { bubbles: false }));
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await new Promise(r => setTimeout(r, 40));

        // 完整模式下顶栏（经典 #badge 或新版胶囊圆环）检查
        let topbarHoverOk = null;
        if (mode === 'full' && enabled) {
          const capHost = document.querySelector('[data-ag-main-capsule-host="true"], #ag-v2-main-topbar-host');
          const capRing = capHost?.shadowRoot?.querySelector?.('#ag-v2-mtb-slot-ring-primary') || null;
          const om = sr.getElementById('overflow-menu');
          if (capRing && om) {
            capRing.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
            await new Promise(r => setTimeout(r, 50));
            topbarHoverOk = !om.hidden;
            capRing.dispatchEvent(new PointerEvent('pointerout', { bubbles: true }));
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          } else {
            const badge = sr.getElementById('badge');
            const tip = sr.getElementById('context-tooltip');
            if (badge && tip) {
              badge.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
              topbarHoverOk = tip.getAttribute('data-visible') === 'true' || !om?.hidden;
              badge.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false }));
            }
          }
        }
        return { mode, enabled, dailyVisible, tfVisible, cols, bars, text, borderColor, tfBorder, topbarHoverOk };
      };
      const compactOn = await probeMode('compact', true);
      const fullOn = await probeMode('full', true);
      const compactOff = await probeMode('compact', false);
      const fullOff = await probeMode('full', false);
      api.setHoverCardsEnabledForTest(true, { persist: false });
      return { compactOn, fullOn, compactOff, fullOff };
    })()`);

    assert.equal(consistencyAudit.compactOn.dailyVisible, true, '精简模式下开启 hoverCardsEnabled 时昨日同刻浮卡必须稳定呼出');
    assert.equal(consistencyAudit.compactOn.tfVisible, true, '精简模式下开启 hoverCardsEnabled 时回复脚标浮卡必须稳定呼出');
    assert.equal(consistencyAudit.fullOn.dailyVisible, true, '完整模式下开启 hoverCardsEnabled 时昨日同刻浮卡必须稳定呼出');
    assert.equal(consistencyAudit.fullOn.tfVisible, true, '完整模式下开启 hoverCardsEnabled 时回复脚标浮卡必须稳定呼出');
    if (consistencyAudit.fullOn.topbarHoverOk !== null) {
      assert.equal(consistencyAudit.fullOn.topbarHoverOk, true, '完整模式下顶栏悬停入口必须稳定呼出');
    }
    assert.equal(consistencyAudit.compactOff.dailyVisible, false, '精简模式下关闭 hoverCardsEnabled 后底栏浮卡不得弹出');
    assert.equal(consistencyAudit.compactOff.tfVisible, false, '精简模式下关闭 hoverCardsEnabled 后回复脚标浮卡不得弹出');
    assert.equal(consistencyAudit.fullOff.dailyVisible, false, '完整模式下关闭 hoverCardsEnabled 后底栏浮卡不得弹出');
    assert.equal(consistencyAudit.fullOff.tfVisible, false, '完整模式下关闭 hoverCardsEnabled 后回复脚标浮卡不得弹出');
    assert.equal(consistencyAudit.compactOn.cols, 3, '昨日同刻浮卡必须渲染 3 组纵向对比柱状图');
    assert.equal(consistencyAudit.compactOn.bars, 6, '昨日同刻浮卡必须渲染 6 根昨/今纵向柱体');

    const bannedWordRe = new RegExp(['\\u9a7e\\u9a76\\u8231', '\\u5168\\u666f\\u9a7e\\u9a76\\u8231', 'cockpit', '\\u5723\\u8bde'].join('|'), 'i');
    assert.doesNotMatch(consistencyAudit.compactOn.text, bannedWordRe, '悬停卡片可见文案严禁包含禁用词');
    assert.doesNotMatch(consistencyAudit.fullOn.text, bannedWordRe, '完整模式悬停卡片可见文案严禁包含禁用词');
    assert.doesNotMatch(consistencyAudit.compactOn.borderColor, /rgb\(1(?:39|47|68),\s*(?:51|85|92),\s*(?:234|246|247)\)/i, '底栏浮卡边框严禁使用刺眼紫色');
    assert.doesNotMatch(consistencyAudit.compactOn.tfBorder, /rgb\(1(?:39|47|68),\s*(?:51|85|92),\s*(?:234|246|247)\)/i, '回复脚标浮卡边框严禁使用刺眼紫色');
  } finally {
    try { cdp?.close?.(); } catch { }
    try { chromeProc?.kill?.(); } catch { }
    await sleep(220);
    try { server.close(); } catch { }
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  }
});
