'use strict';

const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');

const { buildRenderer } = require('../scripts/build-renderer');
const { createCloudCodeContextProxy } = require('../lib/cloudcode-proxy');
const { CdpClient, findBrowserExecutable, waitForPageReady } = require('./host-settings-browser-fixture');

const ROOT = path.resolve(__dirname, '..');
const CORE_CODE = fs.readFileSync(path.join(ROOT, 'lib', 'meter-core.js'), 'utf8');

let cachedBundle = null;
function getTempRendererBundleCode() {
  if (!cachedBundle) {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-rsi-w2-pro2-'));
    const targetFile = path.join(tmpDir, 'meter-renderer.test.js');
    buildRenderer({ targetFile });
    cachedBundle = {
      tmpDir,
      code: fs.readFileSync(targetFile, 'utf8')
    };
  }
  return cachedBundle.code;
}

after(() => {
  if (cachedBundle?.tmpDir) {
    try { fs.rmSync(cachedBundle.tmpDir, { recursive: true, force: true }); } catch { }
    cachedBundle = null;
  }
});

function buildQuotaSnapshot(remainingFraction, labelSuffix = '') {
  const resetIso = new Date(Date.now() + 3 * 3600 * 1000).toISOString();
  return {
    syncState: 'ok',
    planTierSummary: { tier: 'PRO', label: 'Google AI Pro' },
    pools: [
      {
        key: 'gemini',
        label: `Gemini Pro${labelSuffix}`,
        remainingFraction,
        resetTime: resetIso,
        models: ['MODEL_PLACEHOLDER_M28']
      }
    ]
  };
}

function buildRendererHarnessHtml(cid) {
  const settingsJson = JSON.stringify({
    ok: true,
    displayMode: 'full',
    dockPosition: 'popover',
    panelDockMode: 'popover',
    themeMode: 'dark',
    uiPreferences: {
      panelLanguage: 'zh-CN',
      displayMode: 'full',
      dockPosition: 'popover',
      panelDockMode: 'popover',
      topbarUsageStyle: 'classic',
      mainCapsuleEnabled: false,
      compactModeToggleGuideSeen: true,
      dualModeShowcaseV1017Seen: true,
      sessionFourViewsEnabled: true
    }
  });
  const scanJson = JSON.stringify({
    ok: true,
    data: {
      conversation: cid,
      model: 'MODEL_PLACEHOLDER_M28',
      modelLabel: 'Gemini 4 Hydrogen (High)',
      usedTokens: 64000,
      maxTokens: 786000,
      budgetTokens: 762800,
      latest: { used: 64000, budget: 762800, percent: 8.4 },
      turns: [],
      session: { groups: [{ key: 'messages', tokens: 64000 }] }
    }
  });
  const initialSnap = buildQuotaSnapshot(0.5, '');

  return `<!doctype html>
<html lang="zh-CN" class="dark" data-theme="dark">
<head>
<meta charset="utf-8">
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; width: 1280px; height: 800px; overflow: hidden; background: #141418; color: #ececef; font-family: system-ui, sans-serif; }
  .agy-shell { display: flex; flex-direction: column; width: 1280px; height: 800px; }
  .mock-titlebar { flex: 0 0 38px; height: 38px; display: flex; align-items: center; justify-content: space-between; padding: 0 12px; background: #1b1b20; border-bottom: 1px solid rgba(255,255,255,0.08); }
  .mock-workspace { flex: 1 1 auto; display: flex; min-height: 0; width: 100%; }
  #main-col { width: 900px; flex: 0 0 auto; height: 100%; display: flex; flex-direction: column; position: relative; min-width: 0; }
  [data-testid="conversation-view"] { flex: 1 1 auto; position: relative; overflow-y: auto; overflow-x: hidden; padding: 48px 16px 96px; }
  .conv-header { height: 36px; display: flex; align-items: center; padding: 0 12px; }
  .conv-title { font-size: 14px; font-weight: 500; }
</style>
</head>
<body>
<div class="agy-shell">
  <div class="mock-titlebar">
    <button id="host-trigger-btn" type="button">Host Trigger</button>
    <div id="titlebar-right"></div>
  </div>
  <div class="mock-workspace">
    <div id="main-col">
      <div class="conv-header"><span id="conv-title" class="conv-title">RSI Wave 2 Session</span></div>
      <div data-testid="conversation-view" data-cascade-id="${cid}">
        <div id="conv-messages">Conversation Body</div>
      </div>
    </div>
  </div>
</div>
<script>
  window.__testHarness = {
    pendingQuotaResolvers: [],
    pendingAccountRefreshResolvers: [],
    nextQuotaMode: 'immediate',
    nextAccountRefreshMode: 'immediate',
    immediateQuotaFraction: 0.5,
    immediateAccountFraction: 0.91
  };
  const makeQuotaPayload = (fraction, tag) => ({
    ok: true,
    data: {
      ok: true,
      accountScopeKey: 'active@example.com',
      fetchedAtMs: Date.now(),
      lastSuccessAtMs: Date.now(),
      snapshot: {
        syncState: 'ok',
        planTierSummary: { tier: 'PRO', label: 'Google AI Pro' },
        pools: [
          {
            key: 'gemini',
            label: 'Gemini Pro ' + tag,
            remainingFraction: fraction,
            resetTime: new Date(Date.now() + 3 * 3600 * 1000).toISOString(),
            models: ['MODEL_PLACEHOLDER_M28']
          }
        ]
      }
    }
  });
  const makeOverview = (fraction, tag) => ({
    activeAccountEmail: 'active@example.com',
    activeAccountScopeKey: 'active@example.com',
    accounts: [
      {
        email: 'active@example.com',
        accountScopeKey: 'active@example.com',
        isActive: true,
        hasRefreshToken: true,
        lastQuotaUpdatedAtMs: Date.now(),
        quotaSnapshot: {
          syncState: 'ok',
          planTierSummary: { tier: 'PRO', label: 'Google AI Pro' },
          pools: [
            {
              key: 'gemini',
              label: 'Gemini Pro ' + tag,
              remainingFraction: fraction,
              resetTime: new Date(Date.now() + 3 * 3600 * 1000).toISOString(),
              models: ['MODEL_PLACEHOLDER_M28']
            }
          ]
        }
      }
    ]
  });

  window.contextMeterAPI = {
    getSettings: async () => (${settingsJson}),
    saveSettings: async () => ({ ok: true }),
    scan: async () => (${scanJson}),
    getSessionTimeline: async () => ({ ok: true, data: { steps: [], calls: [] } }),
    getTokenHistory: async () => ({ ok: true, data: { days: [], totals: { totalTokens: 0 }, accounts: [] } }),
    getUsageLedger: async () => ({ ok: true, data: { entries: [] } }),
    getQuota: (opts) => {
      if (window.__testHarness.nextQuotaMode === 'deferred') {
        window.__testHarness.nextQuotaMode = 'immediate';
        return new Promise((resolve) => {
          window.__testHarness.pendingQuotaResolvers.push((fraction, tag) => {
            resolve(makeQuotaPayload(fraction, tag || 'deferred'));
          });
        });
      }
      return Promise.resolve(makeQuotaPayload(window.__testHarness.immediateQuotaFraction, 'immediate'));
    },
    accountsAction: (payload) => {
      if (payload && payload.action === 'refresh_quota') {
        if (window.__testHarness.nextAccountRefreshMode === 'deferred') {
          window.__testHarness.nextAccountRefreshMode = 'immediate';
          return new Promise((resolve) => {
            window.__testHarness.pendingAccountRefreshResolvers.push((fraction, tag) => {
              resolve({ ok: true, overview: makeOverview(fraction, tag || 'acct-deferred') });
            });
          });
        }
        return Promise.resolve({
          ok: true,
          overview: makeOverview(window.__testHarness.immediateAccountFraction, 'acct-immediate')
        });
      }
      return Promise.resolve({ ok: true, overview: makeOverview(${initialSnap.pools[0].remainingFraction}, 'init') });
    },
    getAccountsOverview: async () => ({ ok: true, data: makeOverview(0.5, 'init') })
  };
  history.replaceState(null, '', '/c/${cid}');
</script>
<script src="/meter-core.js"></script>
<script src="/meter-renderer.js"></script>
</body>
</html>`;
}

async function withChromiumHarness(fn) {
  const browserInfo = findBrowserExecutable();
  const browserExe = typeof browserInfo === 'string' ? browserInfo : browserInfo?.path;
  assert.ok(browserExe, 'Chromium/Chrome/Edge executable is required for browser regression tests');

  const bundleCode = getTempRendererBundleCode();
  const cid = '91250001-9125-4912-8912-912500000001';
  const html = buildRendererHarnessHtml(cid);
  const server = http.createServer((req, res) => {
    if (req.url === '/meter-core.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(CORE_CODE);
      return;
    }
    if (req.url === '/meter-renderer.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(bundleCode);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });

  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-rsi-w2-chrome-'));
  let proc = null;
  let cdp = null;

  try {
    proc = spawn(browserExe, [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--remote-debugging-port=0',
      `--user-data-dir=${userDataDir}`,
      '--window-size=1280,800',
      `http://127.0.0.1:${port}/c/${cid}`
    ], { stdio: ['ignore', 'pipe', 'pipe'] });

    const wsUrl = await new Promise((resolve, reject) => {
      let buf = '';
      const timer = setTimeout(() => reject(new Error('DevTools endpoint timeout')), 15000);
      timer.unref?.();
      const onData = (chunk) => {
        buf += chunk.toString('utf8');
        const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (m) {
          clearTimeout(timer);
          resolve(m[1]);
        }
      };
      proc.stderr.on('data', onData);
      proc.stdout.on('data', onData);
      proc.once('exit', (code) => {
        clearTimeout(timer);
        reject(new Error(`Browser exited early with code ${code}`));
      });
    });

    const parsedWs = new URL(wsUrl);
    let pageWsUrl = null;
    for (let i = 0; i < 40; i++) {
      const listResp = await fetch(`http://127.0.0.1:${parsedWs.port}/json/list`);
      const targets = await listResp.json();
      const pageTarget = targets.find((x) => x.type === 'page' && x.webSocketDebuggerUrl);
      if (pageTarget) {
        pageWsUrl = pageTarget.webSocketDebuggerUrl;
        break;
      }
      await delay(100);
    }
    assert.ok(pageWsUrl, 'Failed to discover Chromium page target');

    cdp = new CdpClient(pageWsUrl);
    await cdp.connect();
    await waitForPageReady(
      cdp,
      'Boolean(window.__AGContextMeter && typeof window.__AGContextMeter.getQuotaGenerationStateForTest === "function")',
      15000
    );
    await delay(200);
    return await fn({ cdp, cid });
  } finally {
    try { cdp?.close(); } catch { }
    try { proc?.kill(); } catch { }
    await new Promise((r) => server.close(r));
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  }
}

test('1. 账号页刷新额度乱序回包竞态防护：慢后台请求与反向陈旧账号刷新均不得覆盖最新代次额度', { timeout: 60000 }, async () => {
  await withChromiumHarness(async ({ cdp }) => {
    const res = await cdp.evaluate(`(async () => {
      const api = window.__AGContextMeter;
      const h = window.__testHarness;

      api.setAccountsOverviewForTest({
        activeAccountEmail: 'active@example.com',
        activeAccountScopeKey: 'active@example.com',
        accounts: [{
          email: 'active@example.com',
          accountScopeKey: 'active@example.com',
          isActive: true,
          hasRefreshToken: true,
          quotaSnapshot: {
            syncState: 'ok',
            pools: [{ key: 'gemini', label: 'Gemini Init', remainingFraction: 0.5, resetTime: new Date(Date.now() + 3600000).toISOString() }]
          }
        }]
      });

      h.nextQuotaMode = 'deferred';
      const slowBgPromise = api.refreshQuotaForTest(false, { _legacyTestBypass: true, silent: true });
      await new Promise((r) => setTimeout(r, 30));
      const pendingBgCount = h.pendingQuotaResolvers.length;

      h.nextAccountRefreshMode = 'immediate';
      h.immediateAccountFraction = 0.91;
      await api.refreshAccountWithMotionForTest('active@example.com', { isActive: true, hasRefreshToken: true });
      const afterAcctRefresh = api.getQuotaGenerationStateForTest();

      const resolveSlowBg = h.pendingQuotaResolvers.shift();
      resolveSlowBg(0.25, 'stale-bg');
      await slowBgPromise;
      const afterStaleBg = api.getQuotaGenerationStateForTest();

      h.nextAccountRefreshMode = 'deferred';
      const slowAcctPromise = api.refreshAccountWithMotionForTest('active@example.com', { isActive: true, hasRefreshToken: true });
      await new Promise((r) => setTimeout(r, 30));
      const pendingAcctCount = h.pendingAccountRefreshResolvers.length;

      h.nextQuotaMode = 'immediate';
      h.immediateQuotaFraction = 0.88;
      await api.refreshQuotaForTest(true, { manual: true });
      const afterNewerManual = api.getQuotaGenerationStateForTest();

      const resolveSlowAcct = h.pendingAccountRefreshResolvers.shift();
      resolveSlowAcct(0.40, 'stale-acct');
      await slowAcctPromise;
      const afterStaleAcct = api.getQuotaGenerationStateForTest();

      return {
        pendingBgCount,
        pendingAcctCount,
        afterAcctFrac: afterAcctRefresh.snapshot?.pools?.[0]?.remainingFraction,
        afterAcctGen: afterAcctRefresh.requestGeneration,
        afterAcctCommitted: afterAcctRefresh.committedGeneration,
        afterStaleBgFrac: afterStaleBg.snapshot?.pools?.[0]?.remainingFraction,
        afterNewerManualFrac: afterNewerManual.snapshot?.pools?.[0]?.remainingFraction,
        afterStaleAcctFrac: afterStaleAcct.snapshot?.pools?.[0]?.remainingFraction,
        afterStaleAcctCommitted: afterStaleAcct.committedGeneration
      };
    })()`);

    assert.equal(res.pendingBgCount, 1);
    assert.equal(res.pendingAcctCount, 1);
    assert.equal(res.afterAcctFrac, 0.91);
    assert.equal(res.afterAcctCommitted, res.afterAcctGen);
    assert.equal(res.afterStaleBgFrac, 0.91);
    assert.equal(res.afterNewerManualFrac, 0.88);
    assert.equal(res.afterStaleAcctFrac, 0.88);
    assert.ok(res.afterStaleAcctCommitted > res.afterAcctCommitted);
  });
});

test('2. 拖拽指针移出与失焦防护：tablist 横滑、悬浮额度窗拖拽与缩放均捕获指针并在 buttons===0 / blur / lostpointercapture 时立即收尾', { timeout: 60000 }, async () => {
  await withChromiumHarness(async ({ cdp }) => {
    const res = await cdp.evaluate(`(async () => {
      const api = window.__AGContextMeter;

      const mainCol = document.getElementById('main-col');
      mainCol.style.width = '220px';
      api.setSessionFourViewsEnabled(true, { persist: false });
      await new Promise((r) => setTimeout(r, 150));

      const tablist = document.querySelector('.om-st-tablist');
      let tablistCaptureCalls = [];
      let tablistReleaseCalls = [];
      if (tablist) {
        tablist.setAttribute('data-om-overflow', 'true');
        tablist.style.width = '180px';
        tablist.style.overflowX = 'auto';
        const origSetCap = tablist.setPointerCapture?.bind(tablist);
        const origRelCap = tablist.releasePointerCapture?.bind(tablist);
        tablist.setPointerCapture = (id) => { tablistCaptureCalls.push(id); try { origSetCap?.(id); } catch { } };
        tablist.releasePointerCapture = (id) => { tablistReleaseCalls.push(id); try { origRelCap?.(id); } catch { } };
      }

      const dispatchPtr = (el, type, init = {}) => {
        el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, button: 0, ...init }));
      };

      let tablistRes = null;
      if (tablist && tablist.scrollWidth > tablist.clientWidth + 2) {
        tablist.scrollLeft = 0;
        dispatchPtr(tablist, 'pointerdown', { clientX: 160, buttons: 1 });
        dispatchPtr(tablist, 'pointermove', { clientX: 100, buttons: 1 });
        const scrolledOnce = tablist.scrollLeft;

        dispatchPtr(tablist, 'pointermove', { clientX: 40, buttons: 0 });
        const afterButtonsZero = tablist.scrollLeft;
        dispatchPtr(tablist, 'pointermove', { clientX: 10, buttons: 1 });
        const afterPostZeroMove = tablist.scrollLeft;

        dispatchPtr(tablist, 'pointerdown', { clientX: 140, buttons: 1 });
        window.dispatchEvent(new Event('blur'));
        const beforePostBlurMove = tablist.scrollLeft;
        dispatchPtr(tablist, 'pointermove', { clientX: 20, buttons: 1 });
        const afterPostBlurMove = tablist.scrollLeft;

        dispatchPtr(tablist, 'pointerdown', { clientX: 140, buttons: 1 });
        dispatchPtr(tablist, 'lostpointercapture', {});
        const beforePostLostCapMove = tablist.scrollLeft;
        dispatchPtr(tablist, 'pointermove', { clientX: 20, buttons: 1 });
        const afterPostLostCapMove = tablist.scrollLeft;

        const targetTab = tablist.querySelector('.om-st-tab[data-om-tab="context"]');
        dispatchPtr(targetTab, 'pointerdown', { clientX: 60, buttons: 1 });
        dispatchPtr(tablist, 'pointerup', { clientX: 60, buttons: 0 });
        tablist.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        const activeTabAfterClick = api.getSessionFourViewsState()?.activeTab || null;

        tablistRes = {
          captureCount: tablistCaptureCalls.length,
          releaseCount: tablistReleaseCalls.length,
          scrolledOnce,
          afterButtonsZero,
          afterPostZeroMove,
          beforePostBlurMove,
          afterPostBlurMove,
          beforePostLostCapMove,
          afterPostLostCapMove,
          activeTabAfterClick
        };
      }

      const host = document.getElementById('ag-context-meter');
      const sr = host?.shadowRoot;
      const classicQuota = document.getElementById('ag-classic-topbar-strip-host')?.shadowRoot?.getElementById('badge-quota');
      if (classicQuota) {
        classicQuota.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, altKey: true, detail: 1 }));
      } else {
        sr?.getElementById('overflow-quota-btn')?.click?.();
      }
      await new Promise((r) => setTimeout(r, 220));

      const panelQuota = sr?.getElementById('panel-quota');
      const headerEl = panelQuota?.querySelector(':scope > .panel-header-bar') || panelQuota?.querySelector('.panel-header-bar');
      const resizerEl = sr?.getElementById('quota-win-resize-handle') || panelQuota?.querySelector('.ag-quota-win-resizer');

      let dragRes = null;
      if (panelQuota && headerEl) {
        panelQuota.style.left = '200px';
        panelQuota.style.top = '120px';
        panelQuota.style.width = '520px';
        panelQuota.style.height = '420px';

        dispatchPtr(headerEl, 'pointerdown', { clientX: 240, clientY: 140, buttons: 1, pointerId: 11 });
        const draggingDuringDown = panelQuota.getAttribute('data-win-dragging');
        dispatchPtr(window, 'pointermove', { clientX: 300, clientY: 190, buttons: 0, pointerId: 11 });
        const draggingAfterZero = panelQuota.getAttribute('data-win-dragging');
        const leftAfterZero = panelQuota.style.left;
        dispatchPtr(window, 'pointermove', { clientX: 460, clientY: 300, buttons: 1, pointerId: 11 });
        const leftAfterPostZero = panelQuota.style.left;

        dispatchPtr(headerEl, 'pointerdown', { clientX: 240, clientY: 140, buttons: 1, pointerId: 12 });
        window.dispatchEvent(new Event('blur'));
        const draggingAfterBlur = panelQuota.getAttribute('data-win-dragging');
        const leftAfterBlur = panelQuota.style.left;
        dispatchPtr(window, 'pointermove', { clientX: 500, clientY: 320, buttons: 1, pointerId: 12 });
        const leftAfterPostBlur = panelQuota.style.left;

        dispatchPtr(headerEl, 'pointerdown', { clientX: 240, clientY: 140, buttons: 1, pointerId: 13 });
        dispatchPtr(headerEl, 'lostpointercapture', { pointerId: 13 });
        const draggingAfterLostCap = panelQuota.getAttribute('data-win-dragging');

        dragRes = {
          draggingDuringDown,
          draggingAfterZero,
          leftAfterZero,
          leftAfterPostZero,
          draggingAfterBlur,
          leftAfterBlur,
          leftAfterPostBlur,
          draggingAfterLostCap
        };
      }

      let resizeRes = null;
      if (panelQuota && resizerEl) {
        dispatchPtr(resizerEl, 'pointerdown', { clientX: 720, clientY: 540, buttons: 1, pointerId: 21 });
        const resizingDuringDown = panelQuota.getAttribute('data-win-resizing');
        dispatchPtr(window, 'pointermove', { clientX: 760, clientY: 580, buttons: 0, pointerId: 21 });
        const resizingAfterZero = panelQuota.getAttribute('data-win-resizing');
        const widthAfterZero = panelQuota.style.width;
        dispatchPtr(window, 'pointermove', { clientX: 900, clientY: 700, buttons: 1, pointerId: 21 });
        const widthAfterPostZero = panelQuota.style.width;

        dispatchPtr(resizerEl, 'pointerdown', { clientX: 720, clientY: 540, buttons: 1, pointerId: 22 });
        window.dispatchEvent(new Event('blur'));
        const resizingAfterBlur = panelQuota.getAttribute('data-win-resizing');

        dispatchPtr(resizerEl, 'pointerdown', { clientX: 720, clientY: 540, buttons: 1, pointerId: 23 });
        dispatchPtr(resizerEl, 'lostpointercapture', { pointerId: 23 });
        const resizingAfterLostCap = panelQuota.getAttribute('data-win-resizing');

        resizeRes = {
          resizingDuringDown,
          resizingAfterZero,
          widthAfterZero,
          widthAfterPostZero,
          resizingAfterBlur,
          resizingAfterLostCap
        };
      }

      return { tablistRes, dragRes, resizeRes };
    })()`);

    assert.ok(res.tablistRes, 'tablist overflow scenario must execute');
    assert.ok(res.tablistRes.captureCount >= 3);
    assert.ok(res.tablistRes.releaseCount >= 3);
    assert.ok(res.tablistRes.scrolledOnce > 0);
    assert.equal(res.tablistRes.afterButtonsZero, res.tablistRes.scrolledOnce);
    assert.equal(res.tablistRes.afterPostZeroMove, res.tablistRes.scrolledOnce);
    assert.equal(res.tablistRes.afterPostBlurMove, res.tablistRes.beforePostBlurMove);
    assert.equal(res.tablistRes.afterPostLostCapMove, res.tablistRes.beforePostLostCapMove);
    assert.equal(res.tablistRes.activeTabAfterClick, 'context');

    assert.ok(res.dragRes, 'quota floating window drag scenario must execute');
    assert.equal(res.dragRes.draggingDuringDown, 'true');
    assert.equal(res.dragRes.draggingAfterZero, null);
    assert.equal(res.dragRes.leftAfterPostZero, res.dragRes.leftAfterZero);
    assert.equal(res.dragRes.draggingAfterBlur, null);
    assert.equal(res.dragRes.leftAfterPostBlur, res.dragRes.leftAfterBlur);
    assert.equal(res.dragRes.draggingAfterLostCap, null);

    assert.ok(res.resizeRes, 'quota floating window resize scenario must execute');
    assert.equal(res.resizeRes.resizingDuringDown, 'true');
    assert.equal(res.resizeRes.resizingAfterZero, null);
    assert.equal(res.resizeRes.widthAfterPostZero, res.resizeRes.widthAfterZero);
    assert.equal(res.resizeRes.resizingAfterBlur, null);
    assert.equal(res.resizeRes.resizingAfterLostCap, null);
  });
});

test('3. 通用确认弹窗重入单次 Escape、Tab 焦点陷阱、关闭焦点还原与按钮交互样式', { timeout: 60000 }, async () => {
  await withChromiumHarness(async ({ cdp }) => {
    const res = await cdp.evaluate(`(() => {
      const api = window.__AGContextMeter;
      const triggerBtn = document.getElementById('host-trigger-btn');
      triggerBtn.focus();

      let cancel1 = 0;
      let cancel2 = 0;
      api.openTopLayerDirectApiModalForTest({ mode: 'direct_confirm', onCancel: () => { cancel1 += 1; } });
      api.openTopLayerDirectApiModalForTest({ mode: 'next_prompt_confirm', onCancel: () => { cancel2 += 1; } });

      const modalAfterReentry = document.getElementById('ag-direct-api-guard-modal');
      const modalBtns = Array.from(modalAfterReentry.querySelectorAll('button'));
      const initialFocusInsideModal = modalBtns.includes(document.activeElement);
      const initialFocusIdx = modalBtns.indexOf(document.activeElement);

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
      const afterTab1Idx = modalBtns.indexOf(document.activeElement);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
      const afterTab2Idx = modalBtns.indexOf(document.activeElement);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }));
      const afterShiftTabIdx = modalBtns.indexOf(document.activeElement);

      const styleText = document.getElementById('ag-direct-api-guard-modal-styles')?.textContent || '';
      const allHaveBtnClass = modalBtns.every((b) => b.classList.contains('ag-direct-api-modal-btn'));

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      const modalAfterEsc = document.getElementById('ag-direct-api-guard-modal');
      const restoredFocusId = document.activeElement?.id || null;

      let nestedCancel = 0;
      triggerBtn.focus();
      api.openTopLayerDirectApiModalForTest({ mode: 'add_account_blocked', onCancel: () => { nestedCancel += 1; } });
      const blockedBtns = Array.from(document.querySelectorAll('#ag-direct-api-guard-modal button'));
      blockedBtns[1].click();
      const nestedModalPresent = Boolean(document.getElementById('ag-direct-api-guard-modal'));
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      const restoredAfterNestedEsc = document.activeElement?.id || null;

      return {
        btnCount: modalBtns.length,
        initialFocusInsideModal,
        initialFocusIdx,
        afterTab1Idx,
        afterTab2Idx,
        afterShiftTabIdx,
        allHaveBtnClass,
        hasHoverStyle: styleText.includes(':hover'),
        hasActiveScaleStyle: styleText.includes(':active') && styleText.includes('scale(0.97)'),
        hasFocusVisibleStyle: styleText.includes(':focus-visible'),
        cancel1,
        cancel2,
        modalRemovedAfterEsc: modalAfterEsc === null,
        restoredFocusId,
        nestedModalPresent,
        nestedCancel,
        restoredAfterNestedEsc
      };
    })()`);

    assert.equal(res.btnCount, 2);
    assert.equal(res.initialFocusInsideModal, true);
    assert.equal(res.initialFocusIdx, 0);
    assert.equal(res.afterTab1Idx, 1);
    assert.equal(res.afterTab2Idx, 0);
    assert.equal(res.afterShiftTabIdx, 1);
    assert.equal(res.allHaveBtnClass, true);
    assert.equal(res.hasHoverStyle, true);
    assert.equal(res.hasActiveScaleStyle, true);
    assert.equal(res.hasFocusVisibleStyle, true);
    assert.equal(res.cancel1, 0);
    assert.equal(res.cancel2, 1);
    assert.equal(res.modalRemovedAfterEsc, true);
    assert.equal(res.restoredFocusId, 'host-trigger-btn');
    assert.equal(res.nestedModalPresent, true);
    assert.equal(res.nestedCancel, 1);
    assert.equal(res.restoredAfterNestedEsc, 'host-trigger-btn');
  });
});

test('4. bgPaneSyncLastAt 有界修剪：compactIdleSessionCaches 清理过期并按容量上限裁剪同时保留活跃路由', { timeout: 60000 }, async () => {
  await withChromiumHarness(async ({ cdp, cid }) => {
    const res = await cdp.evaluate(`(() => {
      const api = window.__AGContextMeter;
      const now = Date.now();
      const entries = [
        { id: '${cid}', ts: now - 5000, seq: 10 },
        { id: 'expired-stale-01', ts: now - (45 * 60 * 1000), seq: 1 },
        { id: 'expired-stale-02', ts: now - (60 * 60 * 1000), seq: 2 }
      ];
      for (let i = 0; i < 90; i++) {
        entries.push({ id: 'bg-session-' + String(i).padStart(3, '0'), ts: now - ((90 - i) * 1000), seq: i + 1 });
      }
      api.seedBgPaneSyncLastAtForTest(entries);
      const before = api.getBgPaneSyncStatsForTest();
      const compactRes = api.compactIdleSessionCachesForTest('${cid}');
      const after = api.getBgPaneSyncStatsForTest();
      return {
        beforeSize: before.size,
        afterSize: after.size,
        afterSeqSize: after.seqSize,
        max: after.max,
        bgPaneEvicted: compactRes.bgPaneEvicted,
        keepsActive: after.keys.includes('${cid}'),
        evictedExpired: !after.keys.includes('expired-stale-01') && !after.keys.includes('expired-stale-02'),
        evictedOldest: !after.keys.includes('bg-session-000'),
        keptNewest: after.keys.includes('bg-session-089')
      };
    })()`);

    assert.equal(res.beforeSize, 93);
    assert.ok(res.afterSize <= res.max);
    assert.ok(res.afterSeqSize <= res.max);
    assert.ok(res.bgPaneEvicted >= 29);
    assert.equal(res.keepsActive, true);
    assert.equal(res.evictedExpired, true);
    assert.equal(res.evictedOldest, true);
    assert.equal(res.keptNewest, true);
  });
});

test('5. cloudcode-proxy 超过阈值切换流式转发背压保护：慢消费端触发暂停与 drain 恢复且 16MB+ 大响应逐字节完整', { timeout: 60000 }, async () => {
  const proxySource = fs.readFileSync(path.join(ROOT, 'lib', 'cloudcode-proxy.js'), 'utf8');
  assert.match(proxySource, /upstreamRes\.pause\?\.\(\)/);
  assert.match(proxySource, /clientRes\.once\('drain',\s*onBypassClientDrain\)/);
  assert.match(proxySource, /upstreamRes\.resume\?\.\(\)/);

  const chunkPayload = Buffer.alloc(64 * 1024, 0x61);
  const totalChunks = 264;
  const expectedHasher = crypto.createHash('sha256');
  for (let i = 0; i < totalChunks; i++) {
    const tag = Buffer.from(`chunk-${String(i).padStart(4, '0')}-`);
    const buf = Buffer.concat([tag, chunkPayload.subarray(tag.length)]);
    expectedHasher.update(buf);
  }
  const expectedSha = expectedHasher.digest('hex');
  const expectedTotalBytes = totalChunks * chunkPayload.length;

  let upstreamSawBackpressure = false;
  const upstream = http.createServer((req, res) => {
    req.resume();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    let idx = 0;
    const pump = () => {
      while (idx < totalChunks) {
        const tag = Buffer.from(`chunk-${String(idx).padStart(4, '0')}-`);
        const buf = Buffer.concat([tag, chunkPayload.subarray(tag.length)]);
        idx += 1;
        if (!res.write(buf)) {
          upstreamSawBackpressure = true;
          res.once('drain', pump);
          return;
        }
      }
      res.end();
    };
    pump();
  });

  await new Promise((r) => upstream.listen(0, '127.0.0.1', r));
  const upstreamUrl = `http://127.0.0.1:${upstream.address().port}`;
  const proxy = createCloudCodeContextProxy({
    upstreamUrl,
    allowLoopbackUpstreamForTest: true,
    proxyOptions: { _env: {} },
    autoRebind: false
  });

  try {
    const started = await proxy.applyConfig({
      enabled: true,
      overrides: { '*': 800000 },
      syncLs: false,
      skipProbe: true
    });
    assert.equal(started.ok, true);
    const proxyPort = proxy.getStatus().port;
    assert.ok(proxyPort > 0);

    const got = await new Promise((resolve, reject) => {
      const req = http.request({
        hostname: '127.0.0.1',
        port: proxyPort,
        path: '/v1internal:fetchAvailableModels',
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': '2' }
      }, (res) => {
        const hasher = crypto.createHash('sha256');
        let bytes = 0;
        let pauseCycles = 0;
        res.on('data', (chunk) => {
          bytes += chunk.length;
          hasher.update(chunk);
          if (pauseCycles < 6 && bytes >= (pauseCycles + 1) * 1024 * 1024) {
            pauseCycles += 1;
            res.pause();
            setTimeout(() => res.resume(), 20);
          }
        });
        res.on('end', () => resolve({
          status: res.statusCode,
          bytes,
          sha: hasher.digest('hex'),
          pauseCycles
        }));
        res.on('error', reject);
      });
      req.on('error', reject);
      req.end('{}');
    });

    assert.equal(got.status, 200);
    assert.equal(got.bytes, expectedTotalBytes);
    assert.equal(got.sha, expectedSha);
    assert.ok(got.bytes > 16 * 1024 * 1024);
    assert.ok(got.pauseCycles >= 6);
    assert.equal(upstreamSawBackpressure, true);
  } finally {
    await proxy.stop({ restoreLs: false });
    await new Promise((r) => upstream.close(r));
  }
});
