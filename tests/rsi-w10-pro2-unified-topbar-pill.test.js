'use strict';

const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');

const { buildRenderer } = require('../scripts/build-renderer');
const insightsMod = require('../src/renderer/insights-and-views.js');
const { CdpClient, findBrowserExecutable, waitForPageReady } = require('./host-settings-browser-fixture');

const ROOT = path.resolve(__dirname, '..');
const CORE_CODE = fs.readFileSync(path.join(ROOT, 'lib', 'meter-core.js'), 'utf8');

let cachedBundle = null;
function getTempRendererBundleCode() {
  if (!cachedBundle) {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-rsi-w10-pro2-'));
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

function parseCssColorAlpha(cssColor) {
  const raw = String(cssColor || '').trim();
  if (!raw || raw === 'transparent') return 0;
  const rgbaMatch = raw.match(/^rgba\(\s*[0-9.]+\s*,\s*[0-9.]+\s*,\s*[0-9.]+\s*,\s*([0-9.]+)\s*\)$/i);
  if (rgbaMatch) return Number(rgbaMatch[1]);
  const rgbSlashMatch = raw.match(/^rgba?\(\s*[0-9.]+\s+[0-9.]+\s+[0-9.]+\s*\/\s*([0-9.%]+)\s*\)$/i);
  if (rgbSlashMatch) {
    const v = rgbSlashMatch[1];
    return v.endsWith('%') ? Number(v.slice(0, -1)) / 100 : Number(v);
  }
  if (/^rgb\(\s*[0-9.]+\s*,\s*[0-9.]+\s*,\s*[0-9.]+\s*\)$/i.test(raw)) return 1;
  const srgbSlash = raw.match(/^color\([^/]+\/\s*([0-9.%]+)\s*\)$/i);
  if (srgbSlash) {
    const v = srgbSlash[1];
    return v.endsWith('%') ? Number(v.slice(0, -1)) / 100 : Number(v);
  }
  if (/^color\(/i.test(raw)) return 1;
  return NaN;
}

function buildUnifiedPillHarnessHtml(cid) {
  return `<!doctype html>
<html lang="zh-CN" class="dark" data-theme="dark">
<head>
<meta charset="utf-8">
<style>
  * { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 0; width: 1280px; height: 800px; overflow: hidden;
    background: #141417; color: #ececef; font-family: system-ui, -apple-system, sans-serif;
  }
  .shell { display: flex; width: 1280px; height: 800px; }
  nav[role="navigation"] {
    width: 240px; flex: 0 0 240px; height: 100%;
    background: #18181c; border-right: 1px solid rgba(255,255,255,0.08); padding: 12px;
  }
  .main-col {
    width: 900px; flex: 0 0 900px; height: 100%;
    display: flex; flex-direction: column; position: relative; min-width: 0;
  }
  .titlebar {
    height: 42px; flex: 0 0 42px; display: flex; align-items: center; justify-content: space-between;
    padding: 0 16px; border-bottom: 1px solid rgba(255,255,255,0.08);
  }
  [data-testid="conversation-view"] {
    flex: 1 1 auto; position: relative; overflow-y: auto; overflow-x: hidden;
  }
  #conv-messages { padding: 16px 24px 600px; }
</style>
</head>
<body>
  <div class="shell agy-shell">
    <nav role="navigation">
      <div class="left-nav-item active" data-session-id="${cid}" id="nav-sess-main">Unified Pill Session</div>
    </nav>
    <div class="main-col" id="main-col">
      <div class="titlebar @container/titlebar" data-testid="conversation-header" id="conv-header">
        <span data-testid="breadcrumb-segment">Workspace / Unified Pill Session</span>
      </div>
      <div data-testid="conversation-view" data-focused="true" data-cascade-id="${cid}" id="conv-view">
        <div id="conv-messages">
          <h1>Unified Pill Test Session</h1>
          <p>Conversation body content.</p>
        </div>
      </div>
    </div>
  </div>
  <script>
    window.__APP_CONFIG__ = { csrfToken: 'w10-pro2-token' };
    window.contextMeterAPI = {
      getRuntimeInfo: async () => ({ ok: true, backendVersion: '1.1.35', backendSource: 'electron-ipc' }),
      getSettings: async () => ({
        ok: true,
        displayMode: 'full',
        panelDockMode: 'popover',
        sessionFourViewsEnabled: true,
        uiPreferences: {
          panelLanguage: 'zh-CN',
          displayMode: 'full',
          panelDockMode: 'popover',
          sessionFourViewsEnabled: true,
          compactModeToggleGuideSeen: true,
          dualModeShowcaseV1017Seen: true
        }
      }),
      saveSettings: async () => ({ ok: true }),
      scan: async () => ({
        ok: true,
        data: {
          found: true,
          route: '${cid}',
          cascadeId: '${cid}',
          title: 'Unified Pill Session',
          model: 'gemini-4-neon-high',
          modelLabel: 'Gemini 4 Neon (High)',
          usedTokens: 42000,
          contextUsed: 42000,
          contextLimit: 200000,
          budgetTokens: 200000,
          latest: { used: 42000, actual: 42000, budget: 200000, percent: 21 },
          turns: [
            { turnIndex: 1, inputTokens: 18000, outputTokens: 1200, cacheReadTokens: 8000, durationSec: 1.9, ttftSec: 0.4, userSummary: 'First prompt' },
            { turnIndex: 2, inputTokens: 24000, outputTokens: 900, cacheReadTokens: 12000, durationSec: 2.1, ttftSec: 0.5, userSummary: 'Second prompt' }
          ],
          steps: 6,
          requests: [
            { callId: 'r1', stepIndex: 1, turnIndex: 1, status: 'completed', model: 'gemini-4-neon-high', inputTokens: 18000, outputTokens: 1200, cacheReadTokens: 8000, contextTokens: 19200, durationSec: 1.9, ttftSec: 0.4, timestamp: Date.now() - 20000 },
            { callId: 'r2', stepIndex: 2, turnIndex: 2, status: 'completed', model: 'gemini-4-neon-high', inputTokens: 24000, outputTokens: 900, cacheReadTokens: 12000, contextTokens: 42000, durationSec: 2.1, ttftSec: 0.5, timestamp: Date.now() - 5000 }
          ]
        }
      }),
      getTokenHistory: async () => ({ ok: true, loading: false, summary: {}, dailyMap: {}, dailyModelMap: {} }),
      getQuota: async () => ({ ok: true, snapshot: null })
    };
    history.replaceState(null, '', '/c/${cid}');
  </script>
  <script src="/meter-core.js"></script>
  <script src="/meter-renderer.js"></script>
</body>
</html>`;
}

async function withChromiumUnifiedHarness(fn) {
  const browserInfo = findBrowserExecutable();
  const browserExe = typeof browserInfo === 'string' ? browserInfo : browserInfo?.path;
  assert.ok(browserExe, 'Chromium/Chrome/Edge executable is required');

  const bundleCode = getTempRendererBundleCode();
  const cid = 'a10f0002-a10f-4a10-8a10-a10f00000002';
  const html = buildUnifiedPillHarnessHtml(cid);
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
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w10-pro2-chrome-'));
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
      'Boolean(window.__AGContextMeter && typeof window.__AGContextMeter.setSessionFourViewsEnabled === "function")',
      15000
    );
    await cdp.evaluate('window.__AGContextMeter.setSessionFourViewsEnabled(true, { persist: false })');
    await waitForPageReady(
      cdp,
      'Boolean(document.querySelector("#ag-om-session-tabs .om-st-tablist"))',
      10000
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

test('1. 静态契约：顶栏标准顺序、视角列表与设置页中繁英文案均已精简且保留 deck.anatomy / deck.stream 字典键', () => {
  assert.deepEqual(insightsMod.SESSION_VIEW_KEYS, ['chat', 'trace', 'squad']);
  assert.deepEqual(insightsMod.SESSION_TOPBAR_TAB_ORDER, ['chat', 'trace', 'studio', 'collab']);

  const settingsUiSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'context-settings-ui.js'), 'utf8');
  assert.ok(!settingsUiSrc.includes('上下文解剖'), 'settings UI 不应再提及已移除的上下文解剖');
  assert.ok(!settingsUiSrc.includes('请求流谱') && !settingsUiSrc.includes('請求流譜'), 'settings UI 不应再提及已移除的请求流谱');
  assert.ok(!settingsUiSrc.includes('Context Anatomy'), 'settings UI 英文描述不应再提及 Context Anatomy');
  assert.ok(!settingsUiSrc.includes('Turn Stream'), 'settings UI 英文描述不应再提及 Turn Stream');
  assert.ok(settingsUiSrc.includes('对话、时间线、完整工作台与 Swarm'));
  assert.ok(settingsUiSrc.includes('對話、時間線、完整工作台與 Swarm'));
  assert.ok(settingsUiSrc.includes('Chat, Timeline, Full Studio and Swarm'));

  const i18nSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'i18n.js'), 'utf8');
  assert.ok(i18nSrc.includes('deck.anatomy'), 'i18n 字典必须保留 deck.anatomy 以兼容完整工作台与基准校验');
  assert.ok(i18nSrc.includes('deck.stream'), 'i18n 字典必须保留 deck.stream 以兼容完整工作台与基准校验');
});

test('2. 真实 Chromium 验收：一体化药丸仅含 4 标签 + 内嵌 ... 按钮、Swarm 小蜜蜂完整保留、旧状态自动回退 chat', { timeout: 60000 }, async () => {
  await withChromiumUnifiedHarness(async ({ cdp }) => {
    const snap = await cdp.evaluate(`(() => {
      const api = window.__AGContextMeter;
      api.setSessionFourViewsEnabled(true, { persist: false });
      const bar = document.getElementById('ag-om-session-tabs');
      const tablist = bar.querySelector('.om-st-tablist');
      const tabs = Array.from(tablist.querySelectorAll('.om-st-tab[data-om-tab]'));
      const moreBtn = tablist.querySelector('.om-st-more-btn');
      const moreMenu = bar.querySelector('.om-st-more-menu');
      const stage = document.getElementById('ag-om-session-views-stage');
      const stagePanes = Array.from(stage?.querySelectorAll('[data-om-session-view]') || []).map((n) => n.getAttribute('data-om-session-view'));
      const swarmBtn = tablist.querySelector('.om-st-tab[data-om-tab="collab"]');
      const swarmSvg = swarmBtn?.querySelector('[data-om-tab-ico="swarm"] svg');
      const swarmRectCount = swarmSvg ? swarmSvg.querySelectorAll('rect').length : 0;

      const tlRect = tablist.getBoundingClientRect().toJSON();
      const moreRect = moreBtn.getBoundingClientRect().toJSON();
      const firstTabRect = tabs[0].getBoundingClientRect().toJSON();
      const moreCs = getComputedStyle(moreBtn);
      const tlCs = getComputedStyle(tablist);
      const actionChildren = Array.from(tablist.children).filter((el) => (
        el.classList.contains('om-st-tab') || el.classList.contains('om-st-more-btn')
      ));

      const fallbackContext = api.switchSessionViewTab('context')?.activeTab;
      const fallbackAnatomy = api.switchSessionViewTab('anatomy')?.activeTab;
      const fallbackStream = api.switchSessionViewTab('stream')?.activeTab;
      const convView = document.getElementById('conv-view');
      const chatVisibleAfterFallback = convView.getAttribute('data-om-session-chat-hidden') !== 'true' && !convView.hasAttribute('inert');

      return {
        tabKeys: tabs.map((b) => b.getAttribute('data-om-tab')),
        tabLabels: tabs.map((b) => (b.textContent || b.getAttribute('aria-label') || '').trim()),
        hasContextTab: Boolean(bar.querySelector('[data-om-tab="context"]')),
        hasStreamTab: Boolean(bar.querySelector('[data-om-tab="stream"]')),
        stagePanes,
        hasLegacyMoreWrap: Boolean(bar.querySelector('.om-st-more-wrap')),
        moreBtnInTablist: moreBtn?.parentElement === tablist,
        moreBtnIsLastAction: actionChildren[actionChildren.length - 1] === moreBtn,
        moreMenuParentIsBar: moreMenu?.parentElement === bar,
        moreMenuInsideTablist: tablist.contains(moreMenu),
        swarmHasSvg: Boolean(swarmSvg),
        swarmRectCount,
        tlRect,
        moreRect,
        firstTabHeight: Math.round(firstTabRect.height),
        moreBtnHeight: Math.round(moreRect.height),
        moreBorderTopW: moreCs.borderTopWidth,
        moreBoxShadow: moreCs.boxShadow,
        moreBg: moreCs.backgroundColor,
        tablistBg: tlCs.backgroundColor,
        rightGapAfterMore: tlRect.right - moreRect.right,
        scrollWidth: tablist.scrollWidth,
        clientWidth: tablist.clientWidth,
        overflowAttr: tablist.getAttribute('data-om-overflow'),
        fallbackContext,
        fallbackAnatomy,
        fallbackStream,
        chatVisibleAfterFallback
      };
    })()`);

    assert.deepEqual(snap.tabKeys, ['chat', 'trace', 'studio', 'collab']);
    assert.equal(snap.tabLabels[0], '对话');
    assert.equal(snap.tabLabels[1], '时间线');
    assert.equal(snap.tabLabels[2], '完整工作台');
    assert.equal(snap.hasContextTab, false);
    assert.equal(snap.hasStreamTab, false);
    assert.deepEqual(snap.stagePanes, ['trace', 'collab']);
    assert.equal(snap.hasLegacyMoreWrap, false);
    assert.equal(snap.moreBtnInTablist, true);
    assert.equal(snap.moreBtnIsLastAction, true);
    assert.equal(snap.moreMenuParentIsBar, true);
    assert.equal(snap.moreMenuInsideTablist, false);
    assert.equal(snap.swarmHasSvg, true);
    assert.ok(snap.swarmRectCount > 40, `Swarm 像素小蜜蜂 SVG rect 数量应 > 40，实测 ${snap.swarmRectCount}`);
    assert.equal(snap.moreBtnHeight, 25, '内嵌 ... 按钮高度必须为 25px');
    assert.equal(snap.firstTabHeight, 25, '左侧标签按钮高度必须为 25px');
    assert.equal(snap.moreBorderTopW, '0px', '内嵌 ... 按钮不得保留独立外边框');
    assert.equal(snap.moreBoxShadow, 'none', '内嵌 ... 按钮默认态不得保留独立外阴影');
    assert.equal(parseCssColorAlpha(snap.moreBg), 0, '内嵌 ... 按钮默认背景应透明以融入一体化胶囊');
    assert.ok(parseCssColorAlpha(snap.tablistBg) >= 0.95, `胶囊背板 alpha 必须 >= 0.95，实测 ${snap.tablistBg}`);
    assert.ok(snap.rightGapAfterMore >= 2 && snap.rightGapAfterMore <= 10, `胶囊右缘距 ... 按钮应在 2~10px，实测 ${snap.rightGapAfterMore}px`);
    assert.equal(snap.overflowAttr, 'false');
    assert.ok(snap.scrollWidth <= snap.clientWidth + 1);
    assert.equal(snap.fallbackContext, 'chat');
    assert.equal(snap.fallbackAnatomy, 'chat');
    assert.equal(snap.fallbackStream, 'chat');
    assert.equal(snap.chatVisibleAfterFallback, true);
  });
});

test('3. 真实 Chromium 验收：点击 ... 弹出菜单不被 overflow:hidden 裁切且右对齐贴合，完整工作台内部卡片不受影响', { timeout: 60000 }, async () => {
  await withChromiumUnifiedHarness(async ({ cdp }) => {
    const res = await cdp.evaluate(`(async () => {
      const tick = (ms = 60) => new Promise((r) => setTimeout(r, ms));
      const bar = document.getElementById('ag-om-session-tabs');
      const tablist = bar.querySelector('.om-st-tablist');
      const moreBtn = tablist.querySelector('.om-st-more-btn');
      const moreMenu = bar.querySelector('.om-st-more-menu');

      moreBtn.click();
      await tick(60);
      const barRect = bar.getBoundingClientRect().toJSON();
      const tlRect = tablist.getBoundingClientRect().toJSON();
      const btnRect = moreBtn.getBoundingClientRect().toJSON();
      const menuRect = moreMenu.getBoundingClientRect().toJSON();
      const items = Array.from(moreMenu.querySelectorAll('.om-st-more-item'));
      const itemRects = items.map((it) => it.getBoundingClientRect().toJSON());
      const menuCenterHit = document.elementFromPoint(
        Math.round(menuRect.left + menuRect.width / 2),
        Math.round(menuRect.top + menuRect.height / 2)
      );
      const menuNotClipped = Boolean(
        !moreMenu.hidden
        && menuRect.height >= 48
        && menuRect.width >= 150
        && menuRect.top >= tlRect.bottom - 1
        && Math.abs(menuRect.right - btnRect.right) <= 3
        && menuCenterHit
        && moreMenu.contains(menuCenterHit)
      );
      const expandedBeforeEsc = moreBtn.getAttribute('aria-expanded');

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await tick(40);
      const hiddenAfterEsc = moreMenu.hidden;
      const expandedAfterEsc = moreBtn.getAttribute('aria-expanded');

      const studioBtn = tablist.querySelector('.om-st-tab[data-om-tab="studio"]');
      studioBtn.click();
      await tick(280);
      const host = document.getElementById('ag-context-meter');
      const sr = host?.shadowRoot;
      const studioActive = host?.getAttribute('data-session-studio-active') === 'true' && !host?.hidden;
      const fspCardCount = sr ? sr.querySelectorAll('[data-fsp-id]').length : 0;
      const hasOverviewKpi = Boolean(sr?.querySelector('[data-fsp-id="overview-kpi"]'));

      const chatBtn = tablist.querySelector('.om-st-tab[data-om-tab="chat"]');
      chatBtn.click();
      await tick(120);
      const activeAfterBack = window.__AGContextMeter?.getSessionFourViewsState?.()?.activeTab;
      const convView = document.getElementById('conv-view');
      const chatRestored = convView.getAttribute('data-om-session-chat-hidden') !== 'true' && !convView.hasAttribute('inert');

      return {
        barRect,
        tlRect,
        btnRect,
        menuRect,
        itemCount: items.length,
        allItemsVisible: itemRects.every((r) => r.width > 100 && r.height >= 20),
        menuNotClipped,
        expandedBeforeEsc,
        hiddenAfterEsc,
        expandedAfterEsc,
        studioActive,
        fspCardCount,
        hasOverviewKpi,
        activeAfterBack,
        chatRestored
      };
    })()`);

    assert.equal(res.itemCount, 2);
    assert.equal(res.allItemsVisible, true);
    assert.equal(res.expandedBeforeEsc, 'true');
    assert.equal(res.menuNotClipped, true, `弹出菜单必须完整可见且右对齐贴合 ... 按钮不被裁切: ${JSON.stringify(res.menuRect)} vs btn ${JSON.stringify(res.btnRect)}`);
    assert.equal(res.hiddenAfterEsc, true);
    assert.equal(res.expandedAfterEsc, 'false');
    assert.equal(res.studioActive, true, '点击完整工作台页签后应正常进入完整工作台');
    assert.ok(res.fspCardCount >= 3, `完整工作台内部 FSP 卡片必须完整挂载不受影响，实测 ${res.fspCardCount} 张`);
    assert.equal(res.hasOverviewKpi, true, '完整工作台核心总览卡片必须完整存在');
    assert.equal(res.activeAfterBack, 'chat');
    assert.equal(res.chatRestored, true);
  });
});
