'use strict';
/**
 * 真实 Headless Chromium 端到端验证：
 * 1. 「模型额度看板 (#panel-quota)」独立悬浮窗口：
 *    - 默认于 1440x900 视口正中弹出 (position: fixed, 中心误差 <= 4px)
 *    - 鼠标按住标题栏自由拖动 (+220, +110) + localStorage (ag_quota_floating_window_v1) 持久化 + 关闭重开恢复 + 双击复位居中
 *    - 按住右下角缩放手柄 (#quota-win-resize-handle) 缩放到 380x340、再放大到 740x620，内部自适应滚动且零横向溢出
 *    - 工作常驻不误关：点击主对话区与输入框不关闭；仅点击 #close-quota 或再次触发顶栏额度入口收起；
 *      dockPosition === 'aux' 右侧栏模式下打开 #panel-quota 保持 position: fixed 独立悬浮且不关闭右侧栏 #panel
 * 2. 其余下拉浮窗 (#panel) 紧贴顶栏底边层零浮空：
 *    - 1440x900 左侧存在宽 340px 的 .om-st-tablist 时，右侧 #panel 紧贴 titleBarBottom (误差 <= 2px)，不被误推 36px
 *    - 窄视口真正水平重叠 .om-st-tablist 时正确避让到胶囊下方
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const { CdpClient, findBrowserExecutable, waitForPageReady } = require('./host-settings-browser-fixture');

const ROOT = path.resolve(__dirname, '..');
const CORE_CODE = fs.readFileSync(path.join(ROOT, 'lib', 'meter-core.js'), 'utf8');
const RENDERER_CODE = fs.readFileSync(path.join(ROOT, 'lib', 'meter-renderer.js'), 'utf8');

function buildQuotaFixtureData() {
  const nowMs = Date.now();
  const future5hIso = new Date(nowMs + 3.6 * 3600 * 1000).toISOString();
  const futureWeekIso = new Date(nowMs + 4.2 * 86400 * 1000).toISOString();
  const userStatusRes = {
    userStatus: {
      email: 'tester@example.com',
      userTier: { id: 'g1-pro-tier', name: 'Google AI Pro', description: 'Google AI Pro' },
      planStatus: { planInfo: { teamsTier: 'TEAMS_TIER_PRO', planName: 'Pro' } },
      cascadeModelConfigData: {
        clientModelConfigs: [
          { label: 'Gemini 4 Hydrogen (High)', modelOrAlias: { model: 'MODEL_PLACEHOLDER_M28' }, quotaInfo: { remainingFraction: 0.72, resetTime: future5hIso } },
          { label: 'Gemini 3.8 Flash (Medium)', modelOrAlias: { model: 'MODEL_PLACEHOLDER_M38' }, quotaInfo: { remainingFraction: 0.72, resetTime: future5hIso } },
          { label: 'Claude Opus 5.5 (High)', modelOrAlias: { model: 'MODEL_PLACEHOLDER_M41' }, quotaInfo: { remainingFraction: 0.34, resetTime: futureWeekIso } },
          { label: 'GPT-OSS 120B (Medium)', modelOrAlias: { model: 'MODEL_OPENAI_GPT_OSS_120B_MEDIUM' }, quotaInfo: { remainingFraction: 0.34, resetTime: futureWeekIso } }
        ]
      }
    }
  };
  const quotaSummaryRes = {
    response: {
      groups: [
        {
          groupId: 'gemini',
          displayName: 'Gemini Pro & Flash',
          description: 'Models within this group: Gemini 4 Hydrogen, Gemini 3.8 Flash',
          buckets: [
            { bucketId: 'gemini-5h', window: '5h', remainingFraction: 0.72, resetTime: future5hIso },
            { bucketId: 'gemini-weekly', window: 'weekly', remainingFraction: 0.88, resetTime: futureWeekIso }
          ]
        },
        {
          groupId: '3p',
          displayName: 'Claude / GPT-OSS',
          description: 'Models within this group: Claude Opus 5.5, GPT-OSS 120B',
          buckets: [
            { bucketId: '3p-5h', window: '5h', remainingFraction: 0.34, resetTime: future5hIso },
            { bucketId: '3p-weekly', window: 'weekly', remainingFraction: 0.61, resetTime: futureWeekIso }
          ]
        }
      ]
    }
  };
  return { nowMs, userStatusRes, quotaSummaryRes };
}

function buildFixtureHtml(cid) {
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
      dualModeShowcaseV1017Seen: true
    }
  });
  const scanJson = JSON.stringify({
    ok: true,
    data: {
      conversation: cid,
      model: 'MODEL_PLACEHOLDER_M28',
      modelLabel: 'Gemini 4 Hydrogen (High)',
      usedTokens: 120000,
      maxTokens: 786000,
      budgetTokens: 762800,
      latest: { used: 120000, budget: 762800, percent: 15.7 },
      turns: [
        {
          index: 1,
          model: 'Gemini 4 Hydrogen (High)',
          inputTokens: 90000,
          outputTokens: 2100,
          cacheReadTokens: 30000,
          totalTokens: 92100,
          durationMs: 1800,
          timestamp: Date.now() - 40000
        }
      ],
      session: {
        groups: [
          { key: 'messages', tokens: 70000 },
          { key: 'tools', tokens: 35000 },
          { key: 'system', tokens: 15000 }
        ]
      }
    }
  });
  const quotaFixtureJson = JSON.stringify(buildQuotaFixtureData());

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: #141418; color: #ececef; font-family: system-ui, -apple-system, sans-serif; }
  .agy-shell { display: flex; flex-direction: column; width: 100vw; height: 100vh; }
  .mock-titlebar {
    flex: 0 0 38px;
    height: 38px;
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 12px;
    background: #1b1b20;
    border-bottom: 1px solid rgba(255,255,255,0.08);
  }
  .mock-workspace {
    position: relative;
    flex: 1 1 auto;
    display: flex;
    min-height: 0;
    width: 100%;
  }
  [data-testid="conversation-view"] {
    position: relative;
    flex: 1 1 auto;
    min-width: 0;
    height: 100%;
    padding: 48px 24px 96px;
    background: #141418;
  }
  .mock-composer {
    position: fixed;
    left: 32px;
    bottom: 24px;
    width: 460px;
    min-height: 44px;
    padding: 10px 14px;
    border-radius: 10px;
    border: 1px solid rgba(255,255,255,0.14);
    background: #1f1f26;
    color: #ececef;
    outline: none;
  }
  #mock-aux-sidebar {
    display: none;
    flex: 0 0 420px;
    width: 420px;
    height: 100%;
    border-left: 1px solid rgba(255,255,255,0.08);
    background: #18181d;
  }
  #mock-aux-sidebar.is-open {
    display: flex;
    flex-direction: column;
  }
  #mock-session-tabs-bar {
    position: fixed;
    top: 38px;
    left: 0;
    right: 0;
    height: 34px;
    display: none;
    align-items: center;
    padding: 0 16px;
    pointer-events: none;
    z-index: 25;
  }
  #mock-session-tabs-bar.is-visible {
    display: flex;
  }
  #mock-session-tabs-bar .om-st-tablist {
    width: 340px;
    height: 30px;
    border-radius: 999px;
    background: rgba(255,255,255,0.08);
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 0 12px;
    pointer-events: auto;
  }
</style>
<script>
  const __QUOTA_FIXTURE__ = ${quotaFixtureJson};
  window.contextMeterAPI = {
    getSettings: async () => (${settingsJson}),
    saveSettings: async () => ({ ok: true }),
    getRuntimeInfo: async () => ({ ok: true, version: '1.1.0', platform: 'win32', mode: 'native-plugin' }),
    getStarBadgeStatus: async () => ({ ok: true, starBadge: null }),
    getCommunitySubmitStatus: async () => ({ ok: true, ghAvailable: false, authenticated: false }),
    scan: async () => (${scanJson}),
    getTurnState: async () => ({ ok: true, data: { turns: [] } }),
    getQuota: async () => {
      const snap = window.__AGContextMeterCore.buildModelQuotaSnapshot({
        userStatusRes: __QUOTA_FIXTURE__.userStatusRes,
        quotaSummaryRes: __QUOTA_FIXTURE__.quotaSummaryRes,
        currentModel: { modelId: 'MODEL_PLACEHOLDER_M28', label: 'Gemini 4 Hydrogen (High)' },
        fetchMeta: { fetchedAtMs: Date.now() },
        nowMs: Date.now()
      });
      return { ok: true, data: { ok: true, accountScopeKey: 'acct_e2e_win', fetchedAtMs: Date.now(), lastSuccessAtMs: Date.now(), snapshot: snap } };
    },
    getAccountsOverview: async () => ({ ok: true, accounts: [] }),
    getModulesStatus: async () => ({ ok: true, data: { modules: {} } }),
    getCloudCodeContextStatus: async () => ({ ok: true, enabled: false, running: false })
  };
</script>
<script src="/meter-core.js"></script>
</head>
<body>
  <div class="agy-shell">
    <div class="mock-titlebar shrink-0 @container/titlebar" data-testid="conversation-header">
      <div class="mock-title-left">Antigravity E2E Fixture</div>
      <div class="mock-title-right" style="display:inline-flex;align-items:center;gap:6px;">
        <button id="mock-open-ide" type="button" data-testid="open-ide-button" style="height:26px;">Open IDE</button>
      </div>
    </div>
    <div class="mock-workspace">
      <div data-testid="conversation-view" id="mock-chat-area">
        <div id="mock-chat-message" style="padding:12px;border-radius:8px;background:#1c1c22;max-width:480px;">
          主对话聊天内容区（点击此处与输入框均不得误关独立悬浮的额度看板窗口）
        </div>
        <div id="mock-composer" class="mock-composer" contenteditable="true" role="textbox"></div>
      </div>
      <div id="mock-aux-sidebar" data-side-panel-open="false">
        <div id="mock-aux-focus-scope" data-side-panel-focus-scope="true" style="display:flex;flex-direction:column;width:100%;height:100%;min-height:0;"></div>
      </div>
    </div>
  </div>
  <div id="mock-session-tabs-bar">
    <div class="om-st-tablist" role="tablist">
      <button type="button">对话</button>
      <button type="button">上下文</button>
      <button type="button">流式</button>
      <button type="button">工作台</button>
    </div>
  </div>
  <script src="/meter-renderer.js"></script>
</body>
</html>`;
}

async function dragMouse(cdp, startX, startY, endX, endY, steps = 8) {
  await cdp.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: Math.round(startX),
    y: Math.round(startY),
    button: 'none',
    buttons: 0
  });
  await cdp.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: Math.round(startX),
    y: Math.round(startY),
    button: 'left',
    buttons: 1,
    clickCount: 1
  });
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const x = Math.round(startX + (endX - startX) * t);
    const y = Math.round(startY + (endY - startY) * t);
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x,
      y,
      button: 'left',
      buttons: 1
    });
    await delay(16);
  }
  await cdp.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: Math.round(endX),
    y: Math.round(endY),
    button: 'left',
    buttons: 0,
    clickCount: 1
  });
  await delay(50);
}

async function clickMouse(cdp, x, y, clickCount = 1) {
  const rx = Math.round(x);
  const ry = Math.round(y);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rx, y: ry, button: 'none', buttons: 0 });
  for (let c = 1; c <= clickCount; c++) {
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: rx, y: ry, button: 'left', buttons: 1, clickCount: c });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rx, y: ry, button: 'left', buttons: 0, clickCount: c });
  }
  await delay(60);
}

test('真实 Headless Chromium：#panel-quota 居中可拖拽缩放持久化常驻独立悬浮窗 + 下拉浮窗紧贴顶栏底边零浮空', async (t) => {
  const browser = findBrowserExecutable().path;
  if (!browser) {
    t.skip('No local Chromium/Chrome/Edge executable available');
    return;
  }

  const cid = '51515151-5151-4515-8515-515151515151';
  const html = buildFixtureHtml(cid);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-quota-win-e2e-'));
  t.after(() => { try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { } });

  const server = http.createServer((req, res) => {
    if (req.url === '/meter-core.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(CORE_CODE);
      return;
    }
    if (req.url === '/meter-renderer.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(RENDERER_CODE);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(() => {
    server.close();
    server.closeAllConnections?.();
  });

  const port = server.address().port;
  const targetUrl = `http://127.0.0.1:${port}/c/${cid}`;
  const proc = spawn(browser, [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-extensions',
    '--disable-sync',
    '--remote-debugging-port=0',
    '--user-data-dir=' + tmpDir,
    '--window-size=1440,900',
    targetUrl
  ], { stdio: 'ignore', windowsHide: true });

  let cdp = null;
  const closed = new Promise((resolve) => proc.once('close', resolve));
  t.after(async () => {
    if (cdp) {
      try { await Promise.race([closed, cdp.send('Browser.close').catch(() => {})]); } catch { }
      cdp.close();
    }
    if (proc.pid && proc.exitCode === null && proc.signalCode === null) proc.kill();
    proc.unref();
  });

  const deadline = Date.now() + 15000;
  while (!cdp && Date.now() < deadline) {
    await delay(75);
    try {
      const dbgPort = Number(fs.readFileSync(path.join(tmpDir, 'DevToolsActivePort'), 'utf8').split('\n')[0]);
      if (!dbgPort) continue;
      const tabs = await (await fetch(`http://127.0.0.1:${dbgPort}/json/list`, { signal: AbortSignal.timeout(1500) })).json();
      const tab = tabs.find((entry) => entry.type === 'page' && String(entry.url || '').startsWith(`http://127.0.0.1:${port}`));
      if (tab) cdp = new CdpClient(tab.webSocketDebuggerUrl);
    } catch { }
  }
  assert.ok(cdp, 'Chromium DevToolsActivePort 应就绪');
  await cdp.connect();
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await waitForPageReady(cdp, 'Boolean(window.__AGContextMeter && document.getElementById("ag-context-meter")?.shadowRoot)', 12000);

  // =========================================================================
  // 测试 1：点击顶栏额度入口默认于 1440x900 屏幕正中弹出，position === 'fixed'
  // =========================================================================
  const t1 = await cdp.evaluate(`(async () => {
    localStorage.removeItem('ag_quota_floating_window_v1');
    await new Promise((r) => setTimeout(r, 350));
    const host = document.getElementById('ag-context-meter');
    const sr = host.shadowRoot;
    const classicHost = document.getElementById('ag-classic-topbar-strip-host');
    const classicBadgeQuota = classicHost?.shadowRoot?.getElementById('badge-quota') || null;
    const capsuleHost = document.getElementById('ag-om-main-capsule-host');
    const capsuleRing = capsuleHost?.shadowRoot?.querySelector('#ag-v2-mtb-slot-ring-primary') || null;
    if (classicBadgeQuota) {
      classicBadgeQuota.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, altKey: true, detail: 1 }));
    } else if (capsuleRing) {
      capsuleRing.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, altKey: true, detail: 1 }));
    } else {
      sr.getElementById('overflow-quota-btn').click();
    }
    await new Promise((r) => setTimeout(r, 320));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const p = sr.getElementById('panel-quota');
    const hdr = p.querySelector(':scope > .panel-header-bar');
    const actions = hdr.querySelector('.panel-header-actions');
    const r = p.getBoundingClientRect();
    const hr = hdr.getBoundingClientRect();
    const ar = actions.getBoundingClientRect();
    return {
      triggerUsed: classicBadgeQuota ? 'classic-badge-quota' : (capsuleRing ? 'capsule-quota-ring' : 'overflow-quota-btn'),
      hidden: p.hidden,
      floatingAttr: p.getAttribute('data-floating-window'),
      position: getComputedStyle(p).position,
      zIndex: Number(getComputedStyle(p).zIndex),
      left: r.left,
      top: r.top,
      width: r.width,
      height: r.height,
      centerX: r.left + r.width / 2,
      centerY: r.top + r.height / 2,
      dragStartX: Math.round(hr.left + Math.min(120, Math.max(24, (ar.left - hr.left) / 2))),
      dragStartY: Math.round(hr.top + hr.height / 2)
    };
  })()`);

  assert.notEqual(t1.triggerUsed, 'overflow-quota-btn', `测试 1: 应命中真实顶栏额度入口，实测=${t1.triggerUsed}`);

  assert.equal(t1.hidden, false, '测试 1: 点击顶栏额度入口必须打开 #panel-quota');
  assert.equal(t1.floatingAttr, 'true', '测试 1: #panel-quota 必须带 data-floating-window="true"');
  assert.equal(t1.position, 'fixed', '测试 1: #panel-quota 必须为 position: fixed');
  assert.ok(t1.zIndex >= 2147483630, `测试 1: z-index 应为顶层悬浮窗，实测=${t1.zIndex}`);
  assert.ok(Math.abs(t1.width - 640) <= 2, `测试 1: 默认推荐宽度应为 640px，实测=${t1.width}`);
  assert.ok(Math.abs(t1.centerX - 720) <= 4, `测试 1: 水平中心应与 1440 视口居中误差 <= 4px，实测 centerX=${t1.centerX}`);
  assert.ok(Math.abs(t1.centerY - 450) <= 4, `测试 1: 垂直中心应与 900 视口居中误差 <= 4px，实测 centerY=${t1.centerY}`);

  // =========================================================================
  // 测试 2：鼠标按住标题栏自由拖动 (+220, +110) + localStorage 持久化 + 关闭重开恢复 + 双击复位
  // =========================================================================
  await dragMouse(cdp, t1.dragStartX, t1.dragStartY, t1.dragStartX + 220, t1.dragStartY + 110, 10);

  const t2AfterDrag = await cdp.evaluate(`(async () => {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const sr = document.getElementById('ag-context-meter').shadowRoot;
    const p = sr.getElementById('panel-quota');
    const r = p.getBoundingClientRect();
    const raw = localStorage.getItem('ag_quota_floating_window_v1');
    return {
      left: r.left,
      top: r.top,
      width: r.width,
      height: r.height,
      saved: raw ? JSON.parse(raw) : null
    };
  })()`);

  assert.ok(Math.abs(t2AfterDrag.left - (t1.left + 220)) <= 3, `测试 2: 拖动后 left 应精确移动 +220px，期望=${t1.left + 220}，实测=${t2AfterDrag.left}`);
  assert.ok(Math.abs(t2AfterDrag.top - (t1.top + 110)) <= 3, `测试 2: 拖动后 top 应精确移动 +110px，期望=${t1.top + 110}，实测=${t2AfterDrag.top}`);
  assert.ok(t2AfterDrag.saved && Math.abs(t2AfterDrag.saved.left - t2AfterDrag.left) <= 2 && Math.abs(t2AfterDrag.saved.top - t2AfterDrag.top) <= 2,
    `测试 2: 拖动后必须持久化到 localStorage(ag_quota_floating_window_v1)，实测=${JSON.stringify(t2AfterDrag.saved)}`);

  // 关闭后重开 -> 应保持新位置
  const t2Reopen = await cdp.evaluate(`(async () => {
    const sr = document.getElementById('ag-context-meter').shadowRoot;
    const triggerTopQuota = () => {
      const cb = document.getElementById('ag-classic-topbar-strip-host')?.shadowRoot?.getElementById('badge-quota');
      if (cb) { cb.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, altKey: true, detail: 1 })); return; }
      const cr = document.getElementById('ag-om-main-capsule-host')?.shadowRoot?.querySelector('#ag-v2-mtb-slot-ring-primary');
      if (cr) { cr.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, altKey: true, detail: 1 })); return; }
      sr.getElementById('overflow-quota-btn').click();
    };
    sr.getElementById('close-quota').click();
    await new Promise((r) => setTimeout(r, 240));
    const hiddenAfterClose = sr.getElementById('panel-quota').hidden;
    triggerTopQuota();
    await new Promise((r) => setTimeout(r, 260));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const p = sr.getElementById('panel-quota');
    const r = p.getBoundingClientRect();
    const hdr = p.querySelector(':scope > .panel-header-bar');
    const hr = hdr.getBoundingClientRect();
    return {
      hiddenAfterClose,
      hiddenAfterReopen: p.hidden,
      left: r.left,
      top: r.top,
      dblClickX: Math.round(hr.left + 64),
      dblClickY: Math.round(hr.top + hr.height / 2)
    };
  })()`);

  assert.equal(t2Reopen.hiddenAfterClose, true, '测试 2: 点击 #close-quota 应关闭悬浮窗');
  assert.equal(t2Reopen.hiddenAfterReopen, false, '测试 2: 再次点击顶栏入口应重新打开悬浮窗');
  assert.ok(Math.abs(t2Reopen.left - t2AfterDrag.left) <= 3 && Math.abs(t2Reopen.top - t2AfterDrag.top) <= 3,
    `测试 2: 关闭重开应自动恢复持久化位置 (${t2AfterDrag.left},${t2AfterDrag.top})，实测=(${t2Reopen.left},${t2Reopen.top})`);

  // 双击标题栏空白处 -> 一键复位回屏幕正中间
  await clickMouse(cdp, t2Reopen.dblClickX, t2Reopen.dblClickY, 2);
  const t2Reset = await cdp.evaluate(`(async () => {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const sr = document.getElementById('ag-context-meter').shadowRoot;
    const p = sr.getElementById('panel-quota');
    const r = p.getBoundingClientRect();
    return {
      centerX: r.left + r.width / 2,
      centerY: r.top + r.height / 2,
      savedRaw: localStorage.getItem('ag_quota_floating_window_v1')
    };
  })()`);
  assert.equal(t2Reset.savedRaw, null, '测试 2: 双击标题栏复位应清除自定义存储');
  assert.ok(Math.abs(t2Reset.centerX - 720) <= 4 && Math.abs(t2Reset.centerY - 450) <= 4,
    `测试 2: 双击标题栏应复位回视口正中，实测=(${t2Reset.centerX},${t2Reset.centerY})`);

  // =========================================================================
  // 测试 3：按住右下角手柄 (#quota-win-resize-handle) 缩放到 380x340 再放大到 740x620，零横向溢出
  // =========================================================================
  const beforeResize = await cdp.evaluate(`(() => {
    const sr = document.getElementById('ag-context-meter').shadowRoot;
    const p = sr.getElementById('panel-quota');
    const handle = sr.getElementById('quota-win-resize-handle');
    const pr = p.getBoundingClientRect();
    const hr = handle.getBoundingClientRect();
    return {
      handleTestId: handle?.getAttribute?.('data-testid'),
      pW: pr.width,
      pH: pr.height,
      hx: hr.left + hr.width / 2,
      hy: hr.top + hr.height / 2
    };
  })()`);
  assert.equal(beforeResize.handleTestId, 'quota-win-resize-handle', '测试 3: 右下角必须存在 #quota-win-resize-handle 缩放手柄');

  await dragMouse(
    cdp,
    beforeResize.hx,
    beforeResize.hy,
    beforeResize.hx + (380 - beforeResize.pW),
    beforeResize.hy + (340 - beforeResize.pH),
    8
  );

  const afterShrink = await cdp.evaluate(`(async () => {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const sr = document.getElementById('ag-context-meter').shadowRoot;
    const p = sr.getElementById('panel-quota');
    const body = sr.getElementById('view-quota');
    const handle = sr.getElementById('quota-win-resize-handle');
    const pr = p.getBoundingClientRect();
    const hr = handle.getBoundingClientRect();
    return {
      width: pr.width,
      height: pr.height,
      panelScrollW: p.scrollWidth,
      panelClientW: p.clientWidth,
      bodyScrollW: body.scrollWidth,
      bodyClientW: body.clientWidth,
      bodyOverflowY: getComputedStyle(body).overflowY,
      hx: hr.left + hr.width / 2,
      hy: hr.top + hr.height / 2
    };
  })()`);

  assert.ok(Math.abs(afterShrink.width - 380) <= 4, `测试 3: 缩小后宽度应为 ~380px，实测=${afterShrink.width}`);
  assert.ok(Math.abs(afterShrink.height - 340) <= 4, `测试 3: 缩小后高度应为 ~340px，实测=${afterShrink.height}`);
  assert.ok(afterShrink.panelScrollW <= afterShrink.panelClientW + 1,
    `测试 3: 380x340 缩放态 #panel-quota 不得横向溢出 (${afterShrink.panelScrollW} > ${afterShrink.panelClientW})`);
  assert.ok(afterShrink.bodyScrollW <= afterShrink.bodyClientW + 1,
    `测试 3: 380x340 缩放态 #view-quota 不得横向溢出 (${afterShrink.bodyScrollW} > ${afterShrink.bodyClientW})`);
  assert.equal(afterShrink.bodyOverflowY, 'auto', '测试 3: #view-quota 必须支持内部纵向滚动');

  await dragMouse(
    cdp,
    afterShrink.hx,
    afterShrink.hy,
    afterShrink.hx + (740 - afterShrink.width),
    afterShrink.hy + (620 - afterShrink.height),
    8
  );

  const afterGrow = await cdp.evaluate(`(async () => {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const sr = document.getElementById('ag-context-meter').shadowRoot;
    const p = sr.getElementById('panel-quota');
    const body = sr.getElementById('view-quota');
    const pr = p.getBoundingClientRect();
    const raw = localStorage.getItem('ag_quota_floating_window_v1');
    return {
      width: pr.width,
      height: pr.height,
      panelScrollW: p.scrollWidth,
      panelClientW: p.clientWidth,
      bodyScrollW: body.scrollWidth,
      bodyClientW: body.clientWidth,
      saved: raw ? JSON.parse(raw) : null
    };
  })()`);

  assert.ok(Math.abs(afterGrow.width - 740) <= 4, `测试 3: 放大后宽度应为 ~740px，实测=${afterGrow.width}`);
  assert.ok(Math.abs(afterGrow.height - 620) <= 4, `测试 3: 放大后高度应为 ~620px，实测=${afterGrow.height}`);
  assert.ok(afterGrow.panelScrollW <= afterGrow.panelClientW + 1 && afterGrow.bodyScrollW <= afterGrow.bodyClientW + 1,
    `测试 3: 740x620 放大态不得横向溢出`);
  assert.ok(afterGrow.saved && Math.abs(afterGrow.saved.width - 740) <= 4 && Math.abs(afterGrow.saved.height - 620) <= 4,
    `测试 3: 缩放后的尺寸必须持久化到 localStorage，实测=${JSON.stringify(afterGrow.saved)}`);

  // =========================================================================
  // 测试 4：工作常驻不误关 + 显式关闭入口 + aux 侧栏模式独立共存不关 #panel
  // =========================================================================
  // 点击主对话区域 (80, 120) 与输入框 (120, 855)
  await clickMouse(cdp, 80, 120, 1);
  await clickMouse(cdp, 120, 855, 1);
  await cdp.send('Input.insertText', { text: 'hello while watching quota' });
  await delay(80);

  const t4Outside = await cdp.evaluate(`(() => {
    const sr = document.getElementById('ag-context-meter').shadowRoot;
    const p = sr.getElementById('panel-quota');
    const comp = document.getElementById('mock-composer');
    return {
      quotaHidden: p.hidden,
      composerText: comp.textContent
    };
  })()`);
  assert.equal(t4Outside.quotaHidden, false, '测试 4: 点击主对话区与输入框打字时 #panel-quota 必须保持常驻绝不自动关闭');
  assert.match(t4Outside.composerText, /hello while watching quota/, '测试 4: 悬浮窗打开时外部输入框必须正常接收点击与打字');

  // 点击 #close-quota 收起；再点顶栏额度入口打开、再次点击顶栏额度入口收起
  const t4Toggle = await cdp.evaluate(`(async () => {
    const sr = document.getElementById('ag-context-meter').shadowRoot;
    const p = sr.getElementById('panel-quota');
    const triggerTopQuota = () => {
      const cb = document.getElementById('ag-classic-topbar-strip-host')?.shadowRoot?.getElementById('badge-quota');
      if (cb) { cb.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, altKey: true, detail: 1 })); return; }
      const cr = document.getElementById('ag-om-main-capsule-host')?.shadowRoot?.querySelector('#ag-v2-mtb-slot-ring-primary');
      if (cr) { cr.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, altKey: true, detail: 1 })); return; }
      sr.getElementById('overflow-quota-btn').click();
    };
    sr.getElementById('close-quota').click();
    await new Promise((r) => setTimeout(r, 240));
    const afterCloseBtn = p.hidden;
    triggerTopQuota();
    await new Promise((r) => setTimeout(r, 240));
    const afterOpenToggle = p.hidden;
    triggerTopQuota();
    await new Promise((r) => setTimeout(r, 240));
    const afterSecondToggle = p.hidden;
    return { afterCloseBtn, afterOpenToggle, afterSecondToggle };
  })()`);
  assert.equal(t4Toggle.afterCloseBtn, true, '测试 4: 点击 #close-quota 应关闭悬浮窗');
  assert.equal(t4Toggle.afterOpenToggle, false, '测试 4: 点击顶栏额度入口应弹出悬浮窗');
  assert.equal(t4Toggle.afterSecondToggle, true, '测试 4: 再次点击顶栏额度入口应收起悬浮窗');

  // dockPosition === 'aux' 右侧栏模式下打开 #panel-quota，绝不关掉右侧栏 #panel 且保持 position: fixed
  const t4Aux = await cdp.evaluate(`(async () => {
    const aux = document.getElementById('mock-aux-sidebar');
    aux.classList.add('is-open');
    aux.setAttribute('data-side-panel-open', 'true');
    await new Promise((r) => setTimeout(r, 150));
    const api = window.__AGContextMeter;
    api.setDockPosition('aux', { persist: false });
    api.showPanelForTest('context');
    await new Promise((r) => setTimeout(r, 220));
    const sr = document.getElementById('ag-context-meter').shadowRoot;
    const panelMain = sr.getElementById('panel');
    const panelQuota = sr.getElementById('panel-quota');
    const panelVisibleBefore = !panelMain.hidden;
    const panelDockedBefore = panelMain.getAttribute('data-panel-docked');

    api.showQuotaPanelForTest(true);
    await new Promise((r) => setTimeout(r, 220));
    const quotaOpen = !panelQuota.hidden;
    const quotaPos = getComputedStyle(panelQuota).position;
    const quotaDockedAttr = panelQuota.getAttribute('data-panel-docked');
    const panelVisibleWithQuota = !panelMain.hidden;

    sr.getElementById('close-quota').click();
    await new Promise((r) => setTimeout(r, 240));
    const quotaClosedAfter = panelQuota.hidden;
    const panelVisibleAfterCloseQuota = !panelMain.hidden;

    // 清理回 popover 供测试 5 使用
    aux.classList.remove('is-open');
    aux.setAttribute('data-side-panel-open', 'false');
    api.setDockPosition('flow', { persist: false });
    api.showPanelForTest('none');
    await new Promise((r) => setTimeout(r, 200));
    return {
      panelVisibleBefore,
      panelDockedBefore,
      quotaOpen,
      quotaPos,
      quotaDockedAttr,
      panelVisibleWithQuota,
      quotaClosedAfter,
      panelVisibleAfterCloseQuota
    };
  })()`);
  assert.equal(t4Aux.panelVisibleBefore, true, '测试 4(aux): 停靠右侧栏时 #panel 应处于展开态');
  assert.equal(t4Aux.panelDockedBefore, 'true', '测试 4(aux): #panel 应带 data-panel-docked="true"');
  assert.equal(t4Aux.quotaOpen, true, '测试 4(aux): 右侧栏模式下 #panel-quota 应正常弹出');
  assert.equal(t4Aux.quotaPos, 'fixed', '测试 4(aux): 右侧栏模式下 #panel-quota 必须保持 position: fixed 独立悬浮，绝不退化为 static');
  assert.equal(t4Aux.quotaDockedAttr, null, '测试 4(aux): #panel-quota 绝不能被标记为 data-panel-docked');
  assert.equal(t4Aux.panelVisibleWithQuota, true, '测试 4(aux): 打开 #panel-quota 绝不能把右侧边栏里的 #panel 关掉');
  assert.equal(t4Aux.quotaClosedAfter, true, '测试 4(aux): 点击 #close-quota 应关闭 #panel-quota');
  assert.equal(t4Aux.panelVisibleAfterCloseQuota, true, '测试 4(aux): 关闭 #panel-quota 时不得误关右侧边栏里的 #panel');

  // =========================================================================
  // 测试 5：1440x900 下左侧存在 340px 的 .om-st-tablist 时，右侧下拉浮窗 #panel 紧贴 titleBarBottom 零浮空
  // =========================================================================
  const t5 = await cdp.evaluate(`(async () => {
    const existingTabs = document.getElementById('ag-om-session-tabs');
    if (existingTabs) existingTabs.hidden = true;
    const tabsBar = document.getElementById('mock-session-tabs-bar');
    tabsBar.classList.add('is-visible');
    const titleBar = document.querySelector('.agy-shell > div.shrink-0');
    const titleBottom = titleBar.getBoundingClientRect().bottom;
    const pillRect = tabsBar.querySelector('.om-st-tablist').getBoundingClientRect();

    const api = window.__AGContextMeter;
    api.showPanelForTest('context');
    api.positionFloatingPanelsForTest();
    await new Promise((r) => setTimeout(r, 220));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

    const sr = document.getElementById('ag-context-meter').shadowRoot;
    const panel = sr.getElementById('panel');
    const pr = panel.getBoundingClientRect();
    return {
      hidden: panel.hidden,
      titleBottom,
      pillLeft: pillRect.left,
      pillRight: pillRect.right,
      pillBottom: pillRect.bottom,
      panelLeft: pr.left,
      panelRight: pr.right,
      panelTop: pr.top,
      panelWidth: pr.width
    };
  })()`);

  assert.equal(t5.hidden, false, '测试 5: 浮窗模式下 #panel 必须展开');
  assert.ok(t5.panelLeft > t5.pillRight + 20, `测试 5: 右侧 #panel (${t5.panelLeft}) 应位于左侧四视图胶囊 (${t5.pillRight}) 右侧无重叠`);
  assert.ok(Math.abs(t5.panelTop - t5.titleBottom) <= 2,
    `测试 5: 右侧下拉浮窗 #panel 顶边 (${t5.panelTop}px) 必须紧贴 titleBarBottom (${t5.titleBottom}px) 误差 <= 2px，严禁被左侧四视图胶囊 (bottom=${t5.pillBottom}px) 误推下移`);

  // 附加验证：窄视口下 #panel 横向区间真正与 .om-st-tablist 重叠时，正确下移避让到胶囊下方
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 740, height: 900, deviceScaleFactor: 1, mobile: false });
  const t5Overlap = await cdp.evaluate(`(async () => {
    window.dispatchEvent(new Event('resize'));
    window.__AGContextMeter.positionFloatingPanelsForTest();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const sr = document.getElementById('ag-context-meter').shadowRoot;
    const panel = sr.getElementById('panel');
    const pillRect = document.querySelector('#mock-session-tabs-bar .om-st-tablist').getBoundingClientRect();
    const pr = panel.getBoundingClientRect();
    return {
      panelLeft: pr.left,
      panelTop: pr.top,
      pillRight: pillRect.right,
      pillBottom: pillRect.bottom
    };
  })()`);
  assert.ok(t5Overlap.panelLeft < t5Overlap.pillRight + 4, `测试 5(窄视口重叠): panelLeft=${t5Overlap.panelLeft} 应与 pillRight=${t5Overlap.pillRight} 重叠`);
  assert.ok(t5Overlap.panelTop >= t5Overlap.pillBottom + 3,
    `测试 5(窄视口重叠): 横向真正重叠四视图胶囊时应避让到胶囊下方 (>= ${t5Overlap.pillBottom + 4}px)，实测=${t5Overlap.panelTop}px`);
});
