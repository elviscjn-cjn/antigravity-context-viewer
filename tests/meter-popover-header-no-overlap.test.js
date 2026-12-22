'use strict';
/**
 * 浮层（popover 472px）与整页（page）模式下完整会话面板顶栏零叠层回归测试：
 * 1. 验证 syncAuxHeaderMerge 在 popover / page 模式下将 #fsp-pbar 保留在 #fsp-topchrome，
 *    不再与 .panel-header-actions（精简模式 / 创世铭牌 / 提意见）挤入同一行导致叠字；
 * 2. 验证真实 Headless Chromium 在 472px 浮层 + Founders Gold 主题下，
 *    .panel-header-bar 与 #fsp-pbar 垂直分离零重叠，且顶栏所有可见按钮零水平重叠、零右缘裁切。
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
const STYLES_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'styles.css'), 'utf8');

function buildPopoverFixtureHtml(cid) {
  const settingsJson = JSON.stringify({
    ok: true,
    displayMode: 'full',
    dockPosition: 'popover',
    panelDockMode: 'popover',
    themeMode: 'dark',
    starBadge: {
      username: 'blackwatch-test',
      claimed: true,
      badgeNumber: 3241,
      tier: 'founder',
      founderThemeActive: true,
      cachedStars: 3241,
      cachedAt: Date.now()
    },
    uiPreferences: {
      panelLanguage: 'zh-CN',
      displayMode: 'full',
      dockPosition: 'popover',
      panelDockMode: 'popover',
      compactModeToggleGuideSeen: true,
      dualModeShowcaseV1017Seen: true
    }
  });
  const scanJson = JSON.stringify({
    ok: true,
    data: {
      conversation: cid,
      model: 'MODEL_PLACEHOLDER_M535',
      modelLabel: 'Gemini Neon',
      usedTokens: 410300,
      maxTokens: 786000,
      budgetTokens: 762800,
      latest: { used: 410300, budget: 762800, percent: 52.2 },
      turns: [
        {
          index: 1,
          model: 'Gemini Neon',
          inputTokens: 200000,
          outputTokens: 3200,
          cacheReadTokens: 150000,
          totalTokens: 203200,
          durationMs: 2400,
          timestamp: Date.now() - 60000
        }
      ],
      session: {
        groups: [
          { key: 'messages', tokens: 240000 },
          { key: 'tools', tokens: 120000 },
          { key: 'system', tokens: 50300 }
        ]
      }
    }
  });
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<style>
  html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: #141418; color: #ececef; font-family: system-ui, sans-serif; }
</style>
<script>
  window.contextMeterAPI = {
    getSettings: async () => (${settingsJson}),
    saveSettings: async () => ({ ok: true }),
    getRuntimeInfo: async () => ({ ok: true, version: '1.0.99', platform: 'darwin', mode: 'native-plugin' }),
    getStarBadgeStatus: async () => ({ ok: true, starBadge: (${settingsJson}).starBadge }),
    getCommunitySubmitStatus: async () => ({ ok: true, ghAvailable: true, authenticated: true }),
    scan: async () => (${scanJson}),
    getTurnState: async () => ({ ok: true, data: { turns: [] } }),
    getQuota: async () => ({ ok: true, data: { snapshot: null } }),
    getAccountsOverview: async () => ({ ok: true, accounts: [] }),
    getModulesStatus: async () => ({ ok: true, data: { modules: {} } }),
    getCloudCodeContextStatus: async () => ({ ok: true, enabled: false, running: false })
  };
</script>
<script src="/meter-core.js"></script>
</head>
<body>
  <div id="app-main" style="width:100vw;height:100vh;"></div>
  <script src="/meter-renderer.js"></script>
</body>
</html>`;
}

test('1. 样式防回归：窄浮层容器查询提供紧凑按钮与重复 GitHub/版本号隐藏，且旧合并态具备滚动防溢出兜底', () => {
  assert.match(STYLES_SRC, /@container ctx-panel \(max-width:\s*560px\)/, '应存在 560px 窄面板容器查询');
  assert.match(
    STYLES_SRC,
    /\.panel-header-bar\[data-fsp-header-merged="true"\]\s*>\s*#fsp-pbar\.is-merged-into-panel-hdr[\s\S]{0,240}overflow-x:\s*auto;/,
    '即使独立启用 data-fsp-header-merged，#fsp-pbar 也必须通过 overflow-x: auto 禁止视觉溢出覆盖右侧按钮'
  );
});

test('2. 真实 Headless Chromium：472px 浮层 + Founders Gold 主题下顶栏与预设栏零叠层、零水平重叠、零右缘裁切', async (t) => {
  const browser = findBrowserExecutable().path;
  if (!browser) {
    t.skip('No local Chromium/Chrome/Edge executable available');
    return;
  }

  const cid = '46404640-4640-4640-8640-464046404640';
  const html = buildPopoverFixtureHtml(cid);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-popover-hdr-'));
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
    '--window-size=1280,860',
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
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 860, deviceScaleFactor: 1, mobile: false });
  await waitForPageReady(cdp, 'Boolean(window.__AGContextMeter && document.getElementById("ag-context-meter")?.shadowRoot)', 12000);

  const geom = await cdp.evaluate(`(async () => {
    const host = document.getElementById('ag-context-meter');
    const sr = host.shadowRoot;
    const panel = sr.getElementById('panel');
    // 触发打开浮层完整面板
    const ctxPill = sr.getElementById('ctx-pill') || sr.querySelector('[data-testid="ctx-pill"], .meter-pill');
    if (panel.hidden && ctxPill) ctxPill.click();
    if (panel.hidden) {
      panel.hidden = false;
      window.dispatchEvent(new Event('resize'));
    }
    await new Promise((r) => setTimeout(r, 450));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

    const hdr = panel.querySelector(':scope > .panel-header-bar');
    const actions = hdr.querySelector('.panel-header-actions');
    const pbar = sr.getElementById('fsp-pbar');
    const panelRect = panel.getBoundingClientRect();
    const hdrRect = hdr.getBoundingClientRect();
    const actionsRect = actions.getBoundingClientRect();
    const pbarRect = pbar.getBoundingClientRect();

    const visibleItems = (container) => {
      const out = [];
      for (const node of container.querySelectorAll('button, a, [role="button"], .panel-title')) {
        if (node.closest('[hidden]') || node.hidden) continue;
        const cs = getComputedStyle(node);
        if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
        const r = node.getBoundingClientRect();
        if (r.width <= 0.5 || r.height <= 0.5) continue;
        // 避免把父容器与内部子按钮重复计入重叠
        if (node.classList.contains('acv-qp-topbar-group')) continue;
        out.push({ id: node.id || node.className, text: (node.textContent || '').trim().slice(0, 24), left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height });
      }
      return out;
    };

    const hdrItems = visibleItems(hdr);
    const pbarItems = visibleItems(pbar);
    const overlaps = [];
    for (let i = 0; i < hdrItems.length; i++) {
      for (let j = i + 1; j < hdrItems.length; j++) {
        const a = hdrItems[i], b = hdrItems[j];
        const xOv = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const yOv = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (xOv > 1 && yOv > 1) overlaps.push({ scope: 'hdr', a: a.id, b: b.id, xOv, yOv });
      }
    }
    for (const a of hdrItems) {
      for (const b of pbarItems) {
        const xOv = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const yOv = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (xOv > 1 && yOv > 1) overlaps.push({ scope: 'hdr-vs-pbar', a: a.id, b: b.id, xOv, yOv });
      }
    }
    const clippedHdr = hdrItems.filter((it) => it.right > panelRect.right + 1 || it.left < panelRect.left - 1);
    const clippedPbar = pbarItems.filter((it) => it.right > panelRect.right + 1 || it.left < panelRect.left - 1);
    const closeBtn = sr.getElementById('close');
    const closeRect = closeBtn ? closeBtn.getBoundingClientRect() : null;
    const titleEl = hdr.querySelector('.panel-title');
    const titleVisible = Boolean(titleEl && getComputedStyle(titleEl).display !== 'none');
    const titleWidth = titleVisible ? titleEl.getBoundingClientRect().width : 0;
    return {
      panelTop: panelRect.top,
      panelWidth: panelRect.width,
      hdrMergedAttr: hdr.getAttribute('data-fsp-header-merged'),
      pbarParentId: pbar.parentElement ? pbar.parentElement.id : '',
      hdrTop: hdrRect.top,
      hdrBottom: hdrRect.bottom,
      pbarTop: pbarRect.top,
      hdrToPbarGap: Math.round(pbarRect.top - hdrRect.bottom),
      actionsWidth: actionsRect.width,
      hdrItemsCount: hdrItems.length,
      pbarItemsCount: pbarItems.length,
      titleVisible,
      titleWidth,
      closeVisible: Boolean(closeRect && closeRect.width > 10 && closeRect.right <= panelRect.right + 1),
      overlaps,
      clippedHdr,
      clippedPbar
    };
  })()`);

  assert.equal(geom.hdrMergedAttr, null, 'popover 模式不得将 #fsp-pbar 强行合入 .panel-header-bar');
  assert.equal(geom.pbarParentId, 'fsp-topchrome', '#fsp-pbar 必须保留在 #fsp-topchrome 独立一行');
  assert.ok(geom.pbarItemsCount >= 4, `预设栏应完整展示全部视图按钮，实测=${geom.pbarItemsCount}`);
  assert.ok(geom.hdrTop >= geom.panelTop - 1, `Founders Gold 主题下顶栏(${geom.hdrTop})不得因 position:relative + top:-14px 被向上拉出面板(${geom.panelTop})`);
  assert.ok(geom.pbarTop >= geom.hdrBottom - 1, `预设栏顶部(${geom.pbarTop})不得压到顶栏底部(${geom.hdrBottom})上方`);
  assert.ok(geom.hdrToPbarGap <= 12, `顶栏与预设栏之间不得出现大块幽灵留白，实测=${geom.hdrToPbarGap}px`);
  assert.equal(geom.closeVisible, true, '472px 浮层右侧关闭按钮 #close 必须完整可见不被裁切');
  assert.ok(!geom.titleVisible || geom.titleWidth >= 48, `窄浮层标题不得被挤成半字残影，实际=${geom.titleWidth}px`);
  assert.deepEqual(geom.overlaps, [], `顶栏与预设栏绝不允许任何重叠: ${JSON.stringify(geom.overlaps)}`);
  assert.deepEqual(geom.clippedHdr, [], `顶栏按钮不得越出面板右缘: ${JSON.stringify(geom.clippedHdr)}`);
  assert.deepEqual(geom.clippedPbar, [], `预设栏按钮不得越出面板右缘: ${JSON.stringify(geom.clippedPbar)}`);
});
