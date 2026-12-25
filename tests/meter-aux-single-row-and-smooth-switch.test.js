'use strict';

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
const COMPACT_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'compact-right-pane.js'), 'utf8');
const FSP_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'full-session-panel.js'), 'utf8');

function parseRgb(str) {
  const m = String(str || '').match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i);
  if (!m) return null;
  return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a: m[4] === undefined ? 1 : Number(m[4]) };
}

function assertNeutralColor(rgb, label) {
  assert.ok(rgb, `${label} 必须解析出有效 rgb`);
  const spread = Math.max(Math.abs(rgb.r - rgb.g), Math.abs(rgb.g - rgb.b), Math.abs(rgb.r - rgb.b));
  assert.ok(spread <= 20, `${label} 必须为中性灰/墨色（严禁彩色/蓝偏），实测 rgb(${rgb.r},${rgb.g},${rgb.b})`);
}

async function launchFixturePage(t, html, opts = {}) {
  const browser = findBrowserExecutable().path;
  if (!browser) {
    t.skip('No local Chromium/Chrome/Edge executable available');
    return null;
  }
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-pro3189-'));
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
  const cid = opts.cid || '31893189-3189-4189-8189-318931893189';
  const baseUrl = `http://127.0.0.1:${port}`;
  const targetUrl = `${baseUrl}/c/${cid}`;
  const winW = opts.width || 1360;
  const winH = opts.height || 860;

  const chromeEnv = { ...process.env };
  if (process.platform === 'win32' && process.env.HOMEDRIVE && process.env.HOMEPATH) {
    const sysHome = `${process.env.HOMEDRIVE}${process.env.HOMEPATH}`;
    chromeEnv.USERPROFILE = sysHome;
    chromeEnv.HOME = sysHome;
  }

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
    `--window-size=${winW},${winH}`,
    targetUrl
  ], { stdio: 'ignore', windowsHide: true, env: chromeEnv });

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
      const tab = tabs.find((entry) => entry.type === 'page' && String(entry.url || '').startsWith(baseUrl));
      if (tab) cdp = new CdpClient(tab.webSocketDebuggerUrl);
    } catch { }
  }
  if (!cdp) throw new Error('Chromium did not expose DevToolsActivePort in time');
  await cdp.connect();
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: winW, height: winH, deviceScaleFactor: 1, mobile: false });
  await waitForPageReady(cdp, 'Boolean(window.__AGContextMeter && document.getElementById("ag-context-meter")?.shadowRoot)', 12000);
  return { cdp, evaluate: (expr) => cdp.evaluate(expr) };
}

function buildMockApiScript(cid, extraSettings = {}) {
  const settingsJson = JSON.stringify({
    ok: true,
    displayMode: 'full',
    dockPosition: 'aux',
    panelDockMode: 'aux',
    auxCoexistMode: 'tab',
    themeMode: 'dark',
    starBadge: {
      username: 'elvis-dev',
      claimed: true,
      badgeNumber: 3278,
      tier: 'founder',
      founderThemeActive: false,
      cachedStars: 3278,
      cachedAt: Date.now()
    },
    uiPreferences: {
      panelLanguage: 'zh-CN',
      displayMode: 'full',
      dockPosition: 'aux',
      panelDockMode: 'aux',
      auxCoexistMode: 'tab',
      compactModeToggleGuideSeen: true,
      dualModeShowcaseV1017Seen: true,
      ...(extraSettings.uiPreferences || {})
    },
    ...extraSettings
  });
  return `
    (function () {
      const nowMs = Date.now();
      window.__APP_CONFIG__ = { csrfToken: 'test-pro3189' };
      const initSettings = ${settingsJson};
      window.__AGContextMeterSettings = initSettings;
      try {
        localStorage.setItem('ag_dock_position', initSettings.dockPosition || 'aux');
        localStorage.setItem('ag_display_mode', initSettings.displayMode || 'full');
        localStorage.setItem('ag_aux_coexist_mode', initSettings.auxCoexistMode || 'tab');
        if (initSettings.starBadge) localStorage.setItem('ag_star_founder_badge_v1', JSON.stringify(initSettings.starBadge));
      } catch {}
      window.contextMeterAPI = {
        getRuntimeInfo: async () => ({ ok: true, backendVersion: '1.0.98', backendSource: 'electron-ipc', hostSupportsRestart: true }),
        getSettings: async () => JSON.parse(JSON.stringify(initSettings)),
        saveSettings: async () => ({ ok: true }),
        getStarBadgeStatus: async () => ({ ok: true, starBadge: initSettings.starBadge, oneClickStarAvailable: false }),
        scan: async () => ({
          ok: true,
          data: {
            found: true,
            cascadeId: '${cid}',
            title: 'PRO-3189 回归会话',
            model: 'gemini-4-neon-high',
            contextUsed: 96000,
            contextLimit: 512000,
            inputTokens: 96000,
            outputTokens: 4200,
            cacheReadTokens: 64000,
            turns: 4,
            steps: 12
          }
        }),
        getLatestContext: async () => ({
          ok: true,
          data: {
            cascadeId: '${cid}',
            title: 'PRO-3189 回归会话',
            model: 'gemini-4-neon-high',
            actual: 96000,
            budget: 512000,
            percent: 18.8,
            inputTokens: 96000,
            outputTokens: 4200,
            cacheReadTokens: 64000,
            ts: nowMs - 1500
          }
        }),
        getSessionTimeline: async () => ({
          ok: true,
          data: {
            cascadeId: '${cid}',
            revision: 2,
            calls: [
              { callId: 'c1', n: 1, stepIndex: 1, model: 'gemini-4-neon-high', ts: nowMs - 20000, inputTokens: 32000, outputTokens: 1200, cacheReadTokens: 20000, durationMs: 1200, ttftMs: 280 },
              { callId: 'c2', n: 2, stepIndex: 2, model: 'gemini-4-neon-high', ts: nowMs - 10000, inputTokens: 64000, outputTokens: 1500, cacheReadTokens: 44000, durationMs: 1450, ttftMs: 300 },
              { callId: 'c3', n: 3, stepIndex: 3, model: 'gemini-4-neon-high', ts: nowMs - 1500, inputTokens: 96000, outputTokens: 4200, cacheReadTokens: 64000, durationMs: 1600, ttftMs: 260 }
            ],
            turns: [
              { turnKey: 't1', turnIndex: 1, stepIndex: 1, timestampMs: nowMs - 20000, model: 'gemini-4-neon-high', inputTokens: 32000, outputTokens: 1200, cacheReadTokens: 20000, contextLimit: 512000 },
              { turnKey: 't2', turnIndex: 2, stepIndex: 2, timestampMs: nowMs - 10000, model: 'gemini-4-neon-high', inputTokens: 64000, outputTokens: 1500, cacheReadTokens: 44000, contextLimit: 512000 },
              { turnKey: 't3', turnIndex: 3, stepIndex: 3, timestampMs: nowMs - 1500, model: 'gemini-4-neon-high', inputTokens: 96000, outputTokens: 4200, cacheReadTokens: 64000, contextLimit: 512000 }
            ],
            contextFromDb: { groups: [] }
          }
        }),
        getTokenHistory: async () => ({ ok: true, data: { totalTokens: 100200, entries: [], summary: {} } }),
        getQuota: async () => ({ ok: true, data: { accountEmail: 'test@example.com', windows: [] } }),
        getUnlockStatus: async () => ({ ok: true, supported: false }),
        getPricingConfig: async () => ({ ok: true, pricing: {} }),
        getUsageAnalytics: async () => ({ ok: true, totals: {}, daily: [] }),
        onUpdate: () => () => {}
      };
    })();
  `;
}

test('1. 源码契约：顶栏切换键彻底删除 guide-highlight / ag-omt-guide-ring，FSP 次屏卡片开启 content-visibility: auto', () => {
  const cssStart = COMPACT_SRC.indexOf('const OVERVIEW_MODE_TOGGLE_CSS =');
  const cssEnd = COMPACT_SRC.indexOf('const MODE_TOGGLE_GUIDE_CSS =', cssStart);
  assert.ok(cssStart > 0 && cssEnd > cssStart);
  const omtCss = COMPACT_SRC.slice(cssStart, cssEnd);
  assert.equal(/data-guide-highlight/.test(omtCss), false, 'OVERVIEW_MODE_TOGGLE_CSS 不得再包含 data-guide-highlight 规则');
  assert.equal(/ag-omt-guide-ring/.test(omtCss), false, 'OVERVIEW_MODE_TOGGLE_CSS 不得再包含 ag-omt-guide-ring 发光动画');
  assert.equal(/data-active="true"/.test(omtCss), false, 'OVERVIEW_MODE_TOGGLE_CSS 不得包含 data-active="true" 彩色样式');
  assert.match(omtCss, /:focus-visible[\s\S]*background:\s*transparent(?:\s*!important)?;/, ':focus-visible 必须保持透明背景');
  assert.match(COMPACT_SRC, /btnEl\?\.blur\?\.\(\)/, '点击 #ag-overview-mode-toggle-btn 必须立即 blur() 释放焦点');

  assert.match(FSP_SRC, /content-visibility:\s*auto;/, 'full-session-panel.js 必须对次屏卡片启用 content-visibility: auto');
  assert.match(FSP_SRC, /contain-intrinsic-size:\s*auto\s+230px;/, 'full-session-panel.js 必须配置 contain-intrinsic-size: auto 230px');
  assert.match(FSP_SRC, /from\s*\{\s*opacity:\s*0\.82;\s*\}/, 'fsp-instant-reveal 动画起点必须为 opacity: 0.82');
  assert.match(FSP_SRC, /120ms cubic-bezier\(0\.22, 1, 0\.36, 1\)/, 'fsp-instant-reveal 动画时长与缓动必须为 120ms cubic-bezier(0.22, 1, 0.36, 1)');
});

test('2. 右侧 aux 顶栏彻底单排合一：580px / 460px / 360px 三档宽度严格单排、24px 等高、隐藏第二排 header 与重复猫头', { timeout: 60000 }, async (t) => {
  const cid = '31890001-3189-4189-8189-318900000001';
  const html = `<!doctype html>
<html lang="zh-CN" data-theme="dark" class="dark">
<head>
<meta charset="utf-8" />
<style>
  :root { --background:#18181b; --foreground:#ececef; --muted-foreground:#9ca3af; --border:rgba(255,255,255,0.12); }
  * { box-sizing:border-box; }
  html, body { margin:0; padding:0; width:100%; height:100%; overflow:hidden; background:#18181b; color:#ececef; font-family:system-ui,sans-serif; }
  .agy-sheet { display:flex; width:100%; height:100%; overflow:hidden; }
  .chat-pane { flex:1 1 auto; min-width:200px; border-right:1px solid var(--border); padding:12px; }
  #host-side-panel { display:flex; flex:0 0 auto; width:580px; height:100%; min-width:0; }
  [data-side-panel-focus-scope="true"] { display:flex; flex-direction:column; width:100%; height:100%; min-width:0; background:#18181b; }
  [data-side-panel-strip="true"] { display:flex; align-items:center; gap:6px; height:34px; flex:0 0 34px; padding:0 8px; border-bottom:1px solid var(--border); }
  [data-side-panel-body="true"] { position:relative; flex:1 1 auto; min-height:0; min-width:0; display:flex; flex-direction:column; overflow:hidden; }
</style>
</head>
<body>
  <div class="agy-sheet">
    <main class="chat-pane" data-testid="conversation-view" data-cascade-id="${cid}">主对话区</main>
    <div id="host-side-panel" data-side-panel-open="true">
      <div id="host-side-scope" data-side-panel-focus-scope="true">
        <div id="host-side-strip" data-side-panel-strip="true" data-active-tab-id="browser-1">
          <button class="agy-aux-tab" type="button" data-tab-id="browser-1">Browser</button>
          <button type="button" data-testid="side-panel-new-tab-button">+</button>
        </div>
        <div id="host-side-body" data-side-panel-body="true">
          <div id="native-browser">Browser body</div>
        </div>
      </div>
    </div>
  </div>
  <script>${buildMockApiScript(cid)}</script>
  <script src="/meter-core.js"></script>
  <script src="/meter-renderer.js"></script>
</body>
</html>`;

  const page = await launchFixturePage(t, html, { cid, width: 1280, height: 860 });
  if (!page) return;

  await page.evaluate(`new Promise((resolve, reject) => {
    const start = Date.now();
    const poll = () => {
      const api = window.__AGContextMeter;
      const sr = document.getElementById('ag-context-meter')?.shadowRoot;
      if (api && sr) {
        try { api.setDockPosition('aux', { persist: false }); } catch {}
        const tabBtn = document.querySelector('.ag-aux-native-tab-main');
        if (tabBtn && sr.getElementById('panel')?.hidden) tabBtn.click();
        const bar = sr.getElementById('dock-aux-context-bar');
        const panel = sr.getElementById('panel');
        if (bar && !bar.hidden && panel && !panel.hidden && bar.querySelector('.ag-aux-qs-bar') && bar.querySelector('#ag-star-corner-pill') && bar.querySelector('#acv-quick-portal-topbar')) {
          return resolve(true);
        }
      }
      if (Date.now() - start > 10000) return reject(new Error('aux unified bar did not mount'));
      setTimeout(poll, 80);
    };
    poll();
  })`);

  const samples = await page.evaluate(`(async () => {
    const side = document.getElementById('host-side-panel');
    const sr = document.getElementById('ag-context-meter').shadowRoot;
    const bar = sr.getElementById('dock-aux-context-bar');
    const panel = sr.getElementById('panel');
    const out = [];
    for (const w of [580, 460, 360]) {
      side.style.width = w + 'px';
      try { window.__AGContextMeter?.resizeAuxPanelForTest?.(w, { persist: false }); } catch { }
      window.dispatchEvent(new Event('resize'));
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      bar._requestAuxHeaderFit?.();
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const barCs = getComputedStyle(bar);
      const barRect = bar.getBoundingClientRect();
      const dupHdr = panel.querySelector(':scope > .panel-header-bar');
      const dupHdrCs = dupHdr ? getComputedStyle(dupHdr) : null;
      const dupGh = sr.getElementById('btn-github-repo');
      const dupGhCs = dupGh ? getComputedStyle(dupGh) : null;

      const qs = bar.querySelector('.ag-aux-qs-bar');
      const actions = bar.querySelector('.dock-aux-unified-actions');
      const star = bar.querySelector('#ag-star-corner-pill');
      const issue = bar.querySelector('[data-testid="acv-quick-issue-btn"]');
      const pr = bar.querySelector('[data-testid="acv-quick-pr-btn"]');
      const modeBtn = bar.querySelector('#btn-panel-switch-compact');
      const items = [qs, star, issue, pr, modeBtn].filter(Boolean).map((el) => {
        const r = el.getBoundingClientRect();
        return {
          id: el.id || el.getAttribute('data-testid') || el.className,
          top: Math.round(r.top),
          bottom: Math.round(r.bottom),
          cy: (r.top + r.bottom) / 2,
          height: Number(r.height.toFixed(1)),
          width: Number(r.width.toFixed(1)),
          left: Number(r.left.toFixed(1)),
          right: Number(r.right.toFixed(1)),
          visibleText: el.innerText ? el.innerText.trim() : ''
        };
      });
      const cys = items.map((x) => x.cy);
      const cySpread = cys.length ? Math.max(...cys) - Math.min(...cys) : 999;
      out.push({
        width: w,
        density: bar.getAttribute('data-aux-bar-density'),
        headerWrapAttr: bar.getAttribute('data-header-wrap'),
        flexWrap: barCs.flexWrap,
        barHeight: Number(barRect.height.toFixed(1)),
        barWidth: Number(barRect.width.toFixed(1)),
        batchInAux: Boolean(side.querySelector('[data-testid="ag-batch-header-bar"]')),
        hasUnifiedActions: Boolean(actions),
        dupHdrDisplay: dupHdrCs ? dupHdrCs.display : 'none',
        dupHdrHeight: dupHdr ? Number(dupHdr.getBoundingClientRect().height.toFixed(1)) : 0,
        dupGhDisplay: dupGhCs ? dupGhCs.display : 'none',
        dupGhWidth: dupGh ? Number(dupGh.getBoundingClientRect().width.toFixed(1)) : 0,
        cySpread: Number(cySpread.toFixed(2)),
        items
      });
    }
    return out;
  })()`);

  const expectedDensities = { 580: 'wide', 460: 'compact', 360: 'tight' };
  for (const s of samples) {
    assert.equal(s.batchInAux, false, '会话批量操作栏不得占用原生右栏');
    assert.ok(Math.abs(s.barWidth - s.width) <= 1, '顶栏应占满右栏宽度 ' + JSON.stringify(s));
    assert.equal(s.density, expectedDensities[s.width], `[${s.width}px] data-aux-bar-density 应为 ${expectedDensities[s.width]}，实际=${s.density}`);
    assert.equal(s.flexWrap, 'nowrap', `[${s.width}px] #dock-aux-context-bar 必须为 flex-wrap: nowrap`);
    assert.equal(s.headerWrapAttr, null, `[${s.width}px] 不得设置 data-header-wrap 折行属性`);
    assert.ok(s.barHeight <= 38, `[${s.width}px] 顶栏必须严格只占 1 排 (<=38px)，实际=${s.barHeight}px`);
    assert.equal(s.hasUnifiedActions, true, `[${s.width}px] 必须存在 .dock-aux-unified-actions`);
    assert.equal(s.dupHdrDisplay, 'none', `[${s.width}px] 下方重复的 #panel > .panel-header-bar 必须隐藏`);
    assert.equal(s.dupHdrHeight, 0, `[${s.width}px] 下方重复 .panel-header-bar 高度必须为 0`);
    assert.equal(s.dupGhDisplay, 'none', `[${s.width}px] 重复的独立 #btn-github-repo 必须隐藏`);
    assert.equal(s.dupGhWidth, 0, `[${s.width}px] 重复 #btn-github-repo 宽度必须为 0`);
    assert.equal(s.items.length, 5, `[${s.width}px] 顶栏必须同时容纳 [标签页/并排]、[创世铭牌]、[Issue]、[PR]、[精简] 5 组控件`);
    assert.ok(s.cySpread <= 2.0, `[${s.width}px] 同排全部 5 组控件垂直中心线偏差须 <= 2px，实际=${s.cySpread}px (${JSON.stringify(s.items)})`);
    for (const it of s.items) {
      assert.ok(Math.abs(it.height - 24) <= 0.6, `[${s.width}px] 控件 ${it.id} 高度必须统一为 24px，实际=${it.height}px`);
    }
  }
  const sCompact = samples.find((x) => x.width === 460);
  const sTight = samples.find((x) => x.width === 360);
  assert.ok(sCompact.items.find((x) => x.id === 'ag-star-corner-pill').visibleText.includes('NO.3278'), `460px compact 档创世铭牌应精简为 ✦ NO.3278: ${JSON.stringify(sCompact.items)}`);
  assert.equal(sCompact.items.find((x) => x.id === 'acv-quick-issue-btn').visibleText, 'Issue');
  assert.equal(sCompact.items.find((x) => x.id === 'acv-quick-pr-btn').visibleText, 'PR');
  assert.ok(sTight.items.find((x) => x.id === 'ag-star-corner-pill').visibleText.includes('#3278'), `360px tight 档创世铭牌应精简为 ✦#3278: ${JSON.stringify(sTight.items)}`);
  assert.equal(sTight.items.find((x) => x.id === 'btn-panel-switch-compact').visibleText, '⇄');
  assert.ok(sTight.items.find((x) => x.id === 'btn-panel-switch-compact').width <= 26, '360px tight 档精简按钮应仅占双箭头图标宽度');
});

test('3. 并排多栏 260px 窄主对话列：四视角条不越界、不遮挡首行聊天文字、卸载干净还原，且悬浮圆环缩小避让输入框', { timeout: 60000 }, async (t) => {
  const cid = '31890002-3189-4189-8189-318900000002';
  const html = `<!doctype html>
<html lang="zh-CN" data-theme="dark" class="dark">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing:border-box; }
  html, body { margin:0; padding:0; width:100%; height:100%; overflow:hidden; background:#141417; color:#ececef; font-family:system-ui,sans-serif; }
  .four-col-shell { display:flex; width:1280px; height:800px; overflow:hidden; }
  nav[role="navigation"] { width:200px; flex:0 0 200px; border-right:1px solid rgba(255,255,255,0.1); padding:10px; }
  .chat-col { width:261px; flex:0 0 261px; display:flex; flex-direction:column; border-right:1px solid rgba(255,255,255,0.1); position:relative; }
  .chat-hdr { height:40px; flex:0 0 40px; display:flex; align-items:center; padding:0 10px; border-bottom:1px solid rgba(255,255,255,0.1); }
  [data-testid="conversation-view"] { flex:1 1 auto; min-height:0; display:flex; flex-direction:column; position:relative; overflow:hidden; }
  [data-testid="autoscroll-viewport"] { flex:1 1 auto; overflow-y:auto; padding:8px 10px; }
  #first-chat-line { line-height:22px; font-size:13px; background:rgba(255,255,255,0.04); padding:4px 6px; border-radius:6px; }
  .surface-composer { flex:0 0 auto; margin:8px; padding:10px; min-height:64px; border:1px solid rgba(255,255,255,0.14); border-radius:10px; }
  .mid-browser-col { width:380px; flex:0 0 380px; border-right:1px solid rgba(255,255,255,0.1); padding:10px; }
  #host-side-panel { width:440px; flex:0 0 440px; display:flex; }
  [data-side-panel-focus-scope="true"] { display:flex; flex-direction:column; width:100%; height:100%; }
  [data-side-panel-strip="true"] { height:34px; display:flex; align-items:center; border-bottom:1px solid rgba(255,255,255,0.1); }
  [data-side-panel-body="true"] { flex:1 1 auto; display:flex; flex-direction:column; overflow:hidden; }
</style>
</head>
<body>
  <div class="four-col-shell">
    <nav role="navigation">左侧会话栏</nav>
    <div class="chat-col">
      <div class="chat-hdr" data-testid="conversation-header">窄主对话列</div>
      <main data-testid="conversation-view" data-focused="true" data-cascade-id="${cid}" id="conv-view">
        <div data-testid="autoscroll-viewport" id="chat-scroller">
          <div id="first-chat-line">这是第一行对话正文，绝对不能被顶部四视角胶囊条盖住一半！</div>
          <div style="height:600px;">后续对话内容</div>
        </div>
        <div class="surface-composer" id="chat-composer">
          <div contenteditable="true" data-lexical-editor="true">Ask anything...</div>
        </div>
      </main>
    </div>
    <section class="mid-browser-col" data-testid="host-browser-pane" id="mid-browser">
      <div id="mid-url-bar">搜索或输入 URL</div>
    </section>
    <aside id="host-side-panel" data-side-panel-open="true">
      <div data-side-panel-focus-scope="true">
        <div data-side-panel-strip="true" data-active-tab-id="cm-1">
          <button type="button" data-testid="side-panel-new-tab-button">+</button>
        </div>
        <div data-side-panel-body="true"></div>
      </div>
    </aside>
  </div>
  <script>${buildMockApiScript(cid, {
    sessionFourViewsEnabled: true,
    radialOrbEnabled: true,
    radialOrbHidden: false,
    uiPreferences: { sessionFourViewsEnabled: true, radialOrbEnabled: true, radialOrbHidden: false }
  })}</script>
  <script src="/meter-core.js"></script>
  <script src="/meter-renderer.js"></script>
</body>
</html>`;

  const page = await launchFixturePage(t, html, { cid, width: 1280, height: 800 });
  if (!page) return;

  const geom = await page.evaluate(`(async () => {
    const api = window.__AGContextMeter;
    api.setSessionFourViewsEnabled(true, { persist: false });
    await new Promise((r) => setTimeout(r, 220));
    const conv = document.getElementById('conv-view');
    const scroller = document.getElementById('chat-scroller');
    const firstMsg = document.getElementById('first-chat-line');
    const midUrl = document.getElementById('mid-url-bar');
    const tabs = document.getElementById('ag-om-session-tabs');
    const tablist = tabs ? tabs.querySelector('.om-st-tablist') : null;
    const composer = document.getElementById('chat-composer');

    const convRect = conv.getBoundingClientRect().toJSON();
    const tabsRect = tabs.getBoundingClientRect().toJSON();
    const tablistRect = tablist.getBoundingClientRect().toJSON();
    const firstMsgRect = firstMsg.getBoundingClientRect().toJSON();
    const midUrlRect = midUrl.getBoundingClientRect().toJSON();
    const composerRect = composer.getBoundingClientRect().toJSON();
    const tablistCs = getComputedStyle(tablist);
    const tablistFlexWrap = tablistCs.flexWrap;
    const tablistOverflowX = tablistCs.overflowX;

    // 校验悬浮圆环在 260px 窄主对话列下缩小并避开输入框（真实浏览器中圆环挂载在独立顶层宿主 #ag-context-meter-radial-host）
    const radialHostSr = document.getElementById('ag-context-meter-radial-host')?.shadowRoot || null;
    const mainHostSr = document.getElementById('ag-context-meter')?.shadowRoot || null;
    const orb = radialHostSr?.getElementById('ctx-radial-orb') || mainHostSr?.getElementById('ctx-radial-orb') || null;
    if (typeof api.setRadialOrbEnabledForTest === 'function') {
      api.setRadialOrbEnabledForTest(true, { persist: false });
    }
    if (orb) {
      orb.hidden = false;
      orb.style.display = '';
    }
    window.dispatchEvent(new Event('resize'));
    if (typeof api.applyOrbPositionToDomForTest === 'function') {
      api.applyOrbPositionToDomForTest();
    }
    await new Promise((r) => setTimeout(r, 120));
    const orbCompactAttr = orb ? orb.getAttribute('data-orb-compact-chat') : null;
    const orbRect = orb ? orb.getBoundingClientRect().toJSON() : null;
    const orbOverlapComposer = Boolean(
      orbRect && orbRect.width > 0 && !(
        orbRect.right <= composerRect.left ||
        orbRect.left >= composerRect.right ||
        orbRect.bottom <= composerRect.top ||
        orbRect.top >= composerRect.bottom
      )
    );

    // 卸载四视角后验证 paddingTop 与标记干净还原
    const insetBeforeOff = scroller.getAttribute('data-om-session-inset-target');
    api.setSessionFourViewsEnabled(false, { persist: false });
    await new Promise((r) => setTimeout(r, 120));
    const insetAfterOff = scroller.getAttribute('data-om-session-inset-target');
    const paddingTopAfterOff = scroller.style.paddingTop;

    return {
      convRect,
      tabsRect,
      tablistRect,
      tablistFlexWrap,
      tablistOverflowX,
      firstMsgRect,
      midUrlRect,
      orbCompactAttr,
      orbRect,
      orbOverlapComposer,
      insetBeforeOff,
      insetAfterOff,
      paddingTopAfterOff
    };
  })()`);

  assert.equal(Math.round(geom.convRect.width), 260, '主对话列宽度应为 260px');
  assert.ok(geom.tabsRect.left >= geom.convRect.left, `四视角条左缘 (${geom.tabsRect.left}) 不得越出主对话列左缘 (${geom.convRect.left})`);
  assert.ok(geom.tabsRect.right <= geom.convRect.right, `四视角条右缘 (${geom.tabsRect.right}) 严禁越出 260px 主对话列右缘 (${geom.convRect.right}) 戳入中间栏 (${geom.midUrlRect.left})`);
  assert.ok(geom.tablistRect.right <= geom.convRect.right, `四视角内部列表右缘 (${geom.tablistRect.right}) 不得越出主对话列右缘 (${geom.convRect.right})`);
  assert.equal(geom.tablistFlexWrap, 'nowrap', '四视角列表必须单行不折行');
  assert.ok(geom.firstMsgRect.top >= geom.tabsRect.bottom, `第一行聊天文字顶部 (${geom.firstMsgRect.top}) 必须 >= 四视角条底边 (${geom.tabsRect.bottom})，绝不遮挡首行文字`);
  assert.equal(geom.insetBeforeOff, 'true', '开启四视角时滚动容器必须挂上 data-om-session-inset-target="true"');
  assert.equal(geom.insetAfterOff, null, '关闭四视角后必须移除 data-om-session-inset-target');
  assert.equal(geom.paddingTopAfterOff, '', '关闭四视角后必须干净还原行内 paddingTop');
  assert.equal(geom.orbCompactAttr, 'true', '主对话列 < 340px 时悬浮圆环必须启用 data-orb-compact-chat="true" 缩小');
  assert.equal(geom.orbOverlapComposer, false, `缩小后的悬浮圆环 (${JSON.stringify(geom.orbRect)}) 不得遮挡输入框`);
});

test('4. 精简 -> 完整切换：宿主下一帧才插入原生右栏时仅 1 次 ShadowDOM 挂载、零 fallback 二次搬家、零浮动覆盖对话且次屏卡片开启 content-visibility', { timeout: 60000 }, async (t) => {
  const cid = '31890003-3189-4189-8189-318900000003';
  const html = `<!doctype html>
<html lang="zh-CN" data-theme="dark" class="dark">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing:border-box; }
  html, body { margin:0; padding:0; width:100%; height:100%; overflow:hidden; background:#18181b; color:#ececef; font-family:system-ui,sans-serif; }
  #app-shell { display:flex; flex-direction:column; width:100vw; height:100vh; }
  #chat-titlebar { display:flex; align-items:center; justify-content:space-between; height:40px; padding:0 12px; border-bottom:1px solid rgba(255,255,255,0.1); }
  #workspace-row { display:flex; flex-direction:row; flex:1 1 auto; min-height:0; width:100%; overflow:hidden; }
  #chat-pane { flex:1 1 auto; min-width:300px; padding:16px; }
  #native-aux-panel { display:flex; flex:0 0 480px; width:480px; height:100%; border-left:1px solid rgba(255,255,255,0.12); }
  [data-side-panel-focus-scope="true"] { display:flex; flex-direction:column; width:100%; height:100%; min-width:0; }
  [data-side-panel-strip="true"] { display:flex; align-items:center; gap:6px; height:34px; flex:0 0 34px; padding:0 8px; border-bottom:1px solid rgba(255,255,255,0.1); }
  [data-side-panel-body="true"] { position:relative; flex:1 1 auto; min-height:0; display:flex; flex-direction:column; overflow:hidden; }
</style>
</head>
<body>
  <div id="app-shell">
    <header id="chat-titlebar" data-testid="conversation-header">
      <span>PRO-3189 异步原生右栏单次挂载测试</span>
      <div class="shrink-0" style="display:flex;align-items:center;gap:6px;">
        <button id="btn-toggle-aux" type="button" data-testid="toggle-aux-sidebar" aria-expanded="false">◧</button>
        <button id="btn-native-overview" type="button" aria-label="切换概览面板">⊞</button>
      </div>
    </header>
    <div id="workspace-row" data-testid="workspace-row">
      <main id="chat-pane" data-testid="conversation-view" data-cascade-id="${cid}">主对话面板内容区</main>
    </div>
  </div>
  <script>
    window.__auxToggleClicks = 0;
    document.getElementById('btn-toggle-aux').addEventListener('click', () => {
      window.__auxToggleClicks += 1;
      const btn = document.getElementById('btn-toggle-aux');
      // 模拟真实 React 宿主：点击后下一帧 (rAF) 才 commit 插入原生右侧栏
      requestAnimationFrame(() => {
        if (document.getElementById('native-aux-panel')) return;
        btn.setAttribute('aria-expanded', 'true');
        const aside = document.createElement('div');
        aside.id = 'native-aux-panel';
        aside.setAttribute('data-side-panel-open', 'true');
        aside.innerHTML = '<div data-side-panel-focus-scope="true"><div data-side-panel-strip="true" data-active-tab-id="browser-1"><button class="agy-aux-tab" type="button" data-tab-id="browser-1">Browser</button><button type="button" data-testid="side-panel-new-tab-button">+</button></div><div data-side-panel-body="true"><div>Browser</div></div></div>';
        document.getElementById('workspace-row').appendChild(aside);
      });
    });
    ${buildMockApiScript(cid, {
      displayMode: 'compact',
      dockPosition: 'aux',
      panelDockMode: 'aux',
      uiPreferences: { displayMode: 'compact', dockPosition: 'aux', panelDockMode: 'aux', compactModeToggleGuideSeen: true, dualModeShowcaseV1017Seen: true }
    })}
  </script>
  <script src="/meter-core.js"></script>
  <script src="/meter-renderer.js"></script>
</body>
</html>`;

  const page = await launchFixturePage(t, html, { cid, width: 1360, height: 860 });
  if (!page) return;

  const res = await page.evaluate(`(async () => {
    const api = window.__AGContextMeter;
    const host = document.getElementById('ag-context-meter');
    const sr = host.shadowRoot;
    api.setDockPosition('aux', { persist: false });
    api.setDisplayMode('compact', { persist: false });
    await new Promise((r) => setTimeout(r, 80));

    // 追踪整个 compact -> full 期间 host 的挂载转移历史和是否产生过 fallback dock / overlay
    const mountParents = [];
    let fallbackDockEverSeen = false;
    let overlayAttrEverSeen = false;
    let flowFallbackWhileOpen = false;
    const mo = new MutationObserver((muts) => {
      for (const m of muts) {
        if (m.type === 'childList') {
          for (const n of m.addedNodes) {
            if (n === host) {
              mountParents.push(host.parentElement?.id || host.parentElement?.getAttribute?.('data-side-panel-body') || host.parentElement?.className || host.parentElement?.tagName || 'unknown');
            }
            if (n?.id === 'ag-ws-pinned-aux-dock' || n?.getAttribute?.('data-ag-ws-pinned-dock') === 'true') {
              fallbackDockEverSeen = true;
            }
          }
        }
        if (m.type === 'attributes' && m.target === host) {
          if (host.getAttribute('data-compact-full-overlay') === 'true' || host.getAttribute('data-studio-stage-overlay') === 'true') {
            overlayAttrEverSeen = true;
          }
          if (host.getAttribute('data-dock') === 'flow' && !sr.getElementById('panel')?.hidden) {
            flowFallbackWhileOpen = true;
          }
        }
      }
    });
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-compact-full-overlay', 'data-studio-stage-overlay', 'data-dock'] });

    api.switchToFullModeAndRevealForTest();
    for (let i = 0; i < 4; i++) {
      await new Promise((r) => requestAnimationFrame(r));
    }
    await new Promise((r) => setTimeout(r, 220));
    mo.disconnect();

    const chatRect = document.getElementById('chat-pane').getBoundingClientRect().toJSON();
    const panel = sr.getElementById('panel');
    const panelRect = panel.getBoundingClientRect().toJSON();
    const nativeAux = document.getElementById('native-aux-panel');
    const mountedInsideNativeAux = Boolean(nativeAux && nativeAux.contains(host));

    // The live resize pass deliberately clears offscreen flags. Wait for
    // the settled layout without extending the mount/overlay observation.
    const deadline = performance.now() + 3000;
    while (!sr.querySelector('.fsp-card[data-fsp-offscreen="true"]') && performance.now() < deadline) {
      await new Promise(resolve => requestAnimationFrame(resolve));
    }
    // 检查次屏卡片是否启用了 content-visibility: auto
    const allCards = Array.from(sr.querySelectorAll('.fsp-card')).map((c) => ({
      id: c.id || c.getAttribute('data-fsp-id') || '',
      top: parseFloat(c.style.top) || 0,
      offscreen: c.getAttribute('data-fsp-offscreen'),
      lazy: c.getAttribute('data-fsp-lazy'),
      cv: getComputedStyle(c).contentVisibility
    }));
    const offscreenCards = Array.from(sr.querySelectorAll('.fsp-card[data-fsp-offscreen="true"]')).map((c) => ({
      id: c.id,
      top: parseFloat(c.style.top) || 0,
      cv: getComputedStyle(c).contentVisibility
    }));

    return {
      auxToggleClicks: window.__auxToggleClicks,
      mountCount: mountParents.length,
      mountParents,
      fallbackDockEverSeen,
      overlayAttrEverSeen,
      flowFallbackWhileOpen,
      finalDockAttr: host.getAttribute('data-dock'),
      mountedInsideNativeAux,
      panelHidden: Boolean(panel.hidden),
      chatRect,
      panelRect,
      panelOverlapsChat: panelRect.left < chatRect.right - 2,
      allCards,
      offscreenCardsCount: offscreenCards.length,
      offscreenCardsAllAuto: offscreenCards.every((x) => x.cv === 'auto')
    };
  })()`);

  assert.equal(res.auxToggleClicks, 1, '应点击一次宿主 toggle-aux-sidebar 按钮');
  assert.equal(res.fallbackDockEverSeen, false, '下一帧原生右栏就绪时严禁先创建 pinnedAuxFallbackDock 再二次搬家');
  assert.equal(res.mountCount, 1, `ShadowDOM 必须严格只执行 1 次挂载（零二次搬家），实测=${res.mountCount} (${JSON.stringify(res.mountParents)})`);
  assert.equal(res.mountedInsideNativeAux, true, '完整面板必须直接挂载进原生右栏容器');
  assert.equal(res.overlayAttrEverSeen, false, '切入完整态全程严禁出现 data-compact-full-overlay 或 data-studio-stage-overlay');
  assert.equal(res.flowFallbackWhileOpen, false, '切入完整态全程严禁落入 flow 浮动弹窗覆盖主对话');
  assert.equal(res.finalDockAttr, 'aux');
  assert.equal(res.panelHidden, false, '完整面板必须可见');
  assert.equal(res.panelOverlapsChat, false, `完整面板 (${res.panelRect.left}) 不得覆盖主对话面板 (${res.chatRect.right})`);
  assert.ok(res.offscreenCardsCount > 0, `长网格下视口外次屏卡片应标记 data-fsp-offscreen="true"，实测=${JSON.stringify(res.allCards)}`);
  assert.equal(res.offscreenCardsAllAuto, true, '所有次屏卡片的 computed content-visibility 必须为 auto');
});

test('5. 顶栏切换按钮 #ag-overview-mode-toggle-btn 100% 零颜色标识（含 data-guide-highlight、:focus、data-active 与点击后 blur）', { timeout: 60000 }, async (t) => {
  const cid = '31890004-3189-4189-8189-318900000004';
  const html = `<!doctype html>
<html lang="zh-CN" data-theme="dark">
<head>
<meta charset="utf-8" />
<style>
  html, body { margin:0; padding:0; width:100%; height:100%; background:#18181b; color:#f4f4f6; }
  header { display:flex; align-items:center; justify-content:flex-end; height:40px; padding:0 12px; gap:4px; }
  #workspace-row { display:flex; width:100%; height:calc(100% - 40px); }
  #chat-pane { flex:1; }
</style>
</head>
<body>
  <header data-testid="conversation-header" style="justify-content:space-between;">
    <span>会话标题</span>
    <div class="shrink-0" style="display:flex;align-items:center;gap:4px;">
      <button id="btn-native-overview" type="button" aria-label="切换概览面板">⊞</button>
      <button id="btn-native-more" type="button" aria-label="More options">⋮</button>
    </div>
  </header>
  <div id="workspace-row">
    <main id="chat-pane" data-testid="conversation-view" data-cascade-id="${cid}">会话</main>
  </div>
  <script>${buildMockApiScript(cid, {
    displayMode: 'full',
    dockPosition: 'flow',
    panelDockMode: 'popover'
  })}</script>
  <script src="/meter-core.js"></script>
  <script src="/meter-renderer.js"></script>
</body>
</html>`;

  const page = await launchFixturePage(t, html, { cid, width: 1200, height: 800 });
  if (!page) return;

  const matrix = await page.evaluate(`(async () => {
    const api = window.__AGContextMeter;
    api.syncOverviewModeToggleForTest();
    const btn = document.getElementById('ag-overview-mode-toggle-btn');
    if (!btn) throw new Error('#ag-overview-mode-toggle-btn 未挂载');
    const results = [];
    for (const theme of ['dark', 'light']) {
      document.documentElement.setAttribute('data-theme', theme);
      api.setTheme(theme);
      for (const mode of ['compact', 'full']) {
        api.setDisplayMode(mode, { persist: false });
        api.syncOverviewModeToggleForTest();
        btn.setAttribute('data-theme', theme);
        for (const stateKind of ['normal', 'guide-highlight', 'focused']) {
          btn.removeAttribute('data-guide-highlight');
          btn.blur();
          if (stateKind === 'guide-highlight') btn.setAttribute('data-guide-highlight', 'true');
          if (stateKind === 'focused') btn.focus();
          const cs = getComputedStyle(btn);
          results.push({
            label: theme + '+' + mode + '+' + stateKind,
            bg: cs.backgroundColor,
            border: cs.borderTopColor,
            boxShadow: cs.boxShadow,
            animationName: cs.animationName,
            color: cs.color,
            icon: btn.getAttribute('data-mode-icon')
          });
        }
      }
    }
    // 点击后自动 blur 释放焦点
    btn.focus();
    const beforeClickIcon = btn.getAttribute('data-mode-icon');
    btn.click();
    const activeAfterClickIsBtn = document.activeElement === btn;
    const afterClickIcon = btn.getAttribute('data-mode-icon');
    return { results, activeAfterClickIsBtn, beforeClickIcon, afterClickIcon };
  })()`);

  for (const row of matrix.results) {
    const bg = parseRgb(row.bg);
    const border = parseRgb(row.border);
    assert.ok(bg && bg.a === 0, `${row.label} 背景必须完全透明，实测 ${row.bg}`);
    assert.ok(border && border.a === 0, `${row.label} 边框必须完全透明，实测 ${row.border}`);
    assert.equal(row.boxShadow, 'none', `${row.label} 不得有任何发光/描边 box-shadow，实测 ${row.boxShadow}`);
    assert.equal(row.animationName, 'none', `${row.label} 不得有任何引导动画，实测 ${row.animationName}`);
    assertNeutralColor(parseRgb(row.color), `${row.label} 图标色`);
  }
  assert.equal(matrix.activeAfterClickIsBtn, false, '点击 #ag-overview-mode-toggle-btn 后必须立即 blur 释放焦点');
  assert.notEqual(matrix.beforeClickIcon, matrix.afterClickIcon, '点击后必须只切换图标形态');
});
