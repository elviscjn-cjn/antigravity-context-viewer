'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const DYNAMIC_BG_SRC = fs.readFileSync(path.join(ROOT, 'src/renderer/dynamic-bg.js'), 'utf8');
const STATUS_PILL_SRC = fs.readFileSync(path.join(ROOT, 'src/renderer/status-pill.js'), 'utf8');
const SIDEBAR_STATUS_SRC = fs.readFileSync(path.join(ROOT, 'src/renderer/sidebar-status.js'), 'utf8');
const SIDEBAR_QUICK_PIN_SRC = fs.readFileSync(path.join(ROOT, 'src/renderer/sidebar-quick-pin.js'), 'utf8');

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

async function runInChromium(html, routes = {}, evalExpr = '') {
  const browserPath = findBrowser();
  if (!browserPath) return { skipped: true };

  const server = http.createServer((req, res) => {
    const reqPath = (req.url || '/').split('?')[0];
    if (reqPath === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }
    if (Object.prototype.hasOwnProperty.call(routes, reqPath)) {
      const entry = routes[reqPath];
      res.writeHead(200, { 'Content-Type': entry.contentType || 'application/javascript; charset=utf-8' });
      res.end(entry.body);
      return;
    }
    res.writeHead(404);
    res.end('Not found');
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue500-chrome-'));
  let cdpProc = null;
  let ws = null;
  try {
    const args = [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--window-size=1280,820',
      `--user-data-dir=${userDataDir}`,
      '--remote-debugging-port=0',
      `http://127.0.0.1:${port}/`
    ];
    cdpProc = spawn(browserPath, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let wsUrl = '';
    const deadline = Date.now() + 15000;
    await new Promise((resolve, reject) => {
      let stderrBuf = '';
      const onData = (chunk) => {
        stderrBuf += chunk.toString('utf8');
        const m = stderrBuf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (m) {
          wsUrl = m[1];
          cleanup();
          resolve();
        }
      };
      const onExit = (code) => {
        cleanup();
        reject(new Error(`Browser exited early (${code}): ${stderrBuf.slice(0, 400)}`));
      };
      const timer = setInterval(() => {
        if (Date.now() > deadline) {
          cleanup();
          reject(new Error(`Timed out waiting for DevTools URL: ${stderrBuf.slice(0, 400)}`));
        }
      }, 100);
      const cleanup = () => {
        clearInterval(timer);
        cdpProc.stderr?.off('data', onData);
        cdpProc.off('exit', onExit);
      };
      cdpProc.stderr?.on('data', onData);
      cdpProc.on('exit', onExit);
    });

    const dbgPort = new URL(wsUrl).port;
    let pageTarget = null;
    for (let i = 0; i < 40; i++) {
      const list = await new Promise((resolve, reject) => {
        http.get(`http://127.0.0.1:${dbgPort}/json`, (r) => {
          let buf = '';
          r.on('data', (d) => { buf += d.toString('utf8'); });
          r.on('end', () => { try { resolve(JSON.parse(buf)); } catch (e) { reject(e); } });
        }).on('error', reject);
      });
      pageTarget = (Array.isArray(list) ? list : []).find((x) => x.type === 'page' && String(x.url || '').includes(`127.0.0.1:${port}`));
      if (pageTarget?.webSocketDebuggerUrl) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.ok(pageTarget?.webSocketDebuggerUrl, 'Expected Chromium page target');

    ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });
    let rpcId = 0;
    const pending = new Map();
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data || '{}'));
      if (msg.id && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      }
    });
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++rpcId;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
    await send('Runtime.enable');
    await new Promise((r) => setTimeout(r, 350));
    const evalRes = await send('Runtime.evaluate', {
      expression: evalExpr,
      awaitPromise: true,
      returnByValue: true
    });
    if (evalRes.exceptionDetails) {
      throw new Error(evalRes.exceptionDetails.exception?.description || evalRes.exceptionDetails.text || 'Eval failed');
    }
    return { skipped: false, value: evalRes?.result?.value };
  } finally {
    try { ws?.close(); } catch { }
    try { cdpProc?.kill(); } catch { }
    await new Promise((r) => server.close(r));
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  }
}

test('1. 静态规则审计：全窗口侧栏毛玻璃抽离至 ::before、保护吸顶分组头遮挡底色、消除静止态 GPU 合成层冗余', () => {
  assert.match(
    DYNAMIC_BG_SRC,
    /html\.ag-dynbg-active\.ag-dynbg-full-immersive\s+\[data-ag-dynbg-chrome="sidebar"\]\s*\{[\s\S]*?backdrop-filter:\s*none\s*!important/,
    '全窗口动态背景左侧栏容器自身必须禁用 backdrop-filter，防止包裹虚拟滚动列表引发合成层残影'
  );
  assert.match(
    DYNAMIC_BG_SRC,
    /html\.ag-dynbg-active\.ag-dynbg-light\.ag-dynbg-full-immersive\s+\[data-ag-dynbg-chrome="sidebar"\]::before\s*\{[\s\S]*?backdrop-filter:\s*blur\(14px\)/,
    '浅色全窗口毛玻璃必须抽离至独立 ::before 伪元素背板'
  );
  assert.match(
    DYNAMIC_BG_SRC,
    /\[data-ag-dynbg-chrome="sidebar"\]\s+\[data-testid="conversation-list-sidebar"\]\s+\[data-index\]\.bg-sidebar/,
    '必须显式保护虚拟列表内吸顶分组头底色不被抠透明'
  );
  assert.match(
    DYNAMIC_BG_SRC,
    /\[data-ag-dynbg-chrome="sidebar"\]\s+\[data-testid="conversation-list-sidebar"\]\s*\{[\s\S]*?mask-image:\s*none\s*!important/,
    '全窗口动态背景激活期必须屏蔽滚动容器 mask-image 额外合成遮罩通道'
  );
  assert.doesNotMatch(
    SIDEBAR_QUICK_PIN_SRC,
    /button\[\$\{QUICK_PIN_ATTR\}="true"\]\s*\{[^}]*translate3d\(0,\s*0,\s*0\)/,
    '快捷图钉静止态不得强加常驻 translate3d(0,0,0) GPU 合成层'
  );
  assert.match(
    SIDEBAR_STATUS_SRC,
    /html\.ag-dynbg-active\.ag-dynbg-full-immersive\s+\.ag-sb-status-icon[\s\S]*?transform:\s*none/,
    '全窗口动态背景激活期侧栏状态图标须关闭冗余 translateZ(0) 层提升'
  );
});

test('2. 真 Chromium E2E（Issue #500 全条件复现）：浅色全窗口动态背景 + 状态图标/预留空间/筛选栏 + 置顶会话上下滚动零重影与吸顶遮挡验证', async (t) => {
  const html = `<!doctype html>
<html class="light">
<head>
<meta charset="utf-8" />
<style>
  :root { --background: #fcfcfd; --sidebar: #f4f6f8; --foreground: #18181b; --muted-foreground: #71717a; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: 1280px; height: 820px; overflow: hidden; font-family: system-ui, sans-serif; background: #fcfcfd; color: #18181b; }
  .shell { display: flex; width: 1280px; height: 820px; }
  aside.bg-sidebar { width: 294px; height: 820px; background: var(--sidebar); display: flex; flex-direction: column; }
  .sidebar-nav-top { height: 64px; flex-shrink: 0; padding: 12px; }
  .list-wrap { position: relative; flex: 1 1 0%; min-height: 0; height: 100%; width: 100%; }
  [data-testid="conversation-list-sidebar"] {
    position: relative; width: 100%; height: 100%; overflow-y: auto; padding: 0 8px;
  }
  .bg-sidebar { background-color: var(--sidebar); }
  [data-testid="conversation-row-sidebar"] {
    position: relative; width: 100%; height: 32px; display: flex; align-items: center; justify-content: space-between;
    padding: 0 8px; border-radius: 7px; font-size: 13px;
  }
  .row-left { display: flex; align-items: center; min-width: 0; flex: 1; }
  .truncate { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .row-right { position: relative; display: flex; align-items: center; flex-shrink: 0; margin-left: 8px; }
  .agy-row-actions { position: absolute; top: 0; bottom: 0; right: 0; display: flex; align-items: center; opacity: 0; }
  [data-testid="conversation-view"] { flex: 1; height: 820px; background: var(--background); position: relative; }
</style>
</head>
<body>
  <div class="shell">
    <aside id="left-sidebar" class="bg-sidebar" role="navigation">
      <div class="sidebar-nav-top">
        <button type="button" data-testid="new-conversation-button">新建会话</button>
      </div>
      <div class="list-wrap" id="list-wrap">
        <div id="conv-list" data-testid="conversation-list-sidebar" data-sidebar-scroll-container="true"
             style="mask-image: linear-gradient(to bottom, black calc(100% - 32px), transparent);">
          <div id="virtual-inner" style="position: relative; width: 100%; height: 1400px;">
            <div id="sticky-pinned-wrap" data-index="0" class="bg-sidebar"
                 style="position: sticky; top: 0px; z-index: 10; width: 100%; height: 28px; display: flex; align-items: center;">
              <div data-testid="section-header" data-title="Pinned" style="width: 100%; height: 28px; display: flex; align-items: center; justify-content: space-between; padding: 0 6px;">
                <div data-testid="pinned-section-header">已置顶 ⌄</div>
              </div>
            </div>
            <div id="pinned-row-wrap" data-index="1" data-sidebar-section-id="pinned" data-sidebar-row-id="pin-001"
                 style="position: absolute; top: 0; left: 0; width: 100%; transform: translateY(32px); z-index: 1;">
              <div id="pinned-row" data-testid="conversation-row-sidebar" data-cascade-id="pin-001" data-pinned="true">
                <div class="row-left"><span data-testid="conversation-title" class="truncate">软件前台内存占用高优化方法</span></div>
                <div class="row-right">
                  <div class="agy-row-actions">
                    <button type="button" data-testid="conversation-archive-button">归档</button>
                    <button type="button" data-testid="conversation-kebab">⋮</button>
                  </div>
                  <span>6h</span>
                </div>
              </div>
            </div>
            <div id="recent-header-wrap" data-index="2" class="bg-sidebar"
                 style="position: absolute; top: 0; left: 0; width: 100%; transform: translateY(74px); z-index: 20; height: 28px; display: flex; align-items: center;">
              <div data-testid="section-header" data-title="Recent" style="width: 100%; height: 28px; display: flex; align-items: center; padding: 0 6px;">最近会话</div>
            </div>
          </div>
        </div>
        <div id="bottom-shelves" data-testid="bottom-sticky-shelves" class="bg-sidebar"
             style="position: absolute; bottom: 0; left: 0; right: 0; z-index: 30; height: 28px; display: flex; align-items: center; padding: 0 8px;">归档</div>
      </div>
    </aside>
    <main id="stage" data-testid="conversation-view">
      <div class="surface-composer" data-testid="composer"><textarea></textarea></div>
    </main>
  </div>
  <script>
    // 填充 30 条可滚动会话行
    const inner = document.getElementById('virtual-inner');
    for (let i = 0; i < 30; i++) {
      const w = document.createElement('div');
      w.setAttribute('data-index', String(i + 3));
      w.style.cssText = 'position:absolute;top:0;left:0;width:100%;transform:translateY(' + (108 + i * 36) + 'px);z-index:1;';
      w.innerHTML = '<div data-testid="conversation-row-sidebar" data-cascade-id="conv-' + i + '" data-pinned="false">'
        + '<div class="row-left"><span data-testid="conversation-title" class="truncate">常规历史会话条目 #' + i + '</span></div>'
        + '<div class="row-right"><div class="agy-row-actions"><button type="button" data-testid="conversation-archive-button">归档</button></div><span>' + (i + 1) + 'h</span></div>'
        + '</div>';
      inner.appendChild(w);
    }
  </script>
  <script src="/status-pill.js"></script>
  <script src="/sidebar-quick-pin.js"></script>
  <script src="/sidebar-status.js"></script>
  <script src="/dynamic-bg.js"></script>
</body>
</html>`;

  const evalExpr = `(async () => {
    localStorage.setItem('ag_session_status_map_v1', JSON.stringify({
      'conv-0': { status: 'in_progress', updatedAt: Date.now(), source: 'manual' },
      'conv-1': { status: 'in_review', updatedAt: Date.now() - 10, source: 'manual' }
    }));
    const quickPin = window.AGSidebarQuickPin.createSidebarQuickPinController({ document, window, lang: 'zh-CN' });
    quickPin.start();
    const sbStatus = window.AGSidebarStatus.createSidebarStatusController({
      document,
      window,
      storage: localStorage,
      iconEnabled: true,
      reserveEmptySpace: true,
      filterBarEnabled: true,
      theme: 'light',
      lang: 'zh-CN',
      quickPinController: quickPin
    });
    sbStatus.start();

    const stage = document.getElementById('stage');
    const dynBg = window.AGDynamicBg.createDynamicBgController({
      document,
      window,
      initialConfig: {
        dynamicBgEnabled: true,
        dynamicBgScope: 'full',
        dynamicBgThinkingMode: 'every'
      },
      getIsLightTheme: () => true,
      getMainStageEl: () => stage
    });
    dynBg.start();
    dynBg.setStateForTest('thinking');
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

    const sidebar = document.getElementById('left-sidebar');
    const convList = document.getElementById('conv-list');
    const stickyWrap = document.getElementById('sticky-pinned-wrap');
    const pinnedRow = document.getElementById('pinned-row');
    const bottomShelves = document.getElementById('bottom-shelves');
    const statusIcon = document.querySelector('.ag-sb-status-icon');
    const quickPinBtn = pinnedRow.querySelector('button[data-ag-quick-pin="true"]');

    const parseAlpha = (colorStr) => {
      const s = String(colorStr || '').trim();
      if (!s || s === 'transparent') return 0;
      const slash = s.match(/\\/\\s*([0-9.]+)\\s*\\)/i);
      if (slash) return Number(slash[1]);
      if (/^color\\(/i.test(s)) return 1;
      const m = s.match(/rgba?\\([^)]*?(?:,\\s*([0-9.]+)\\s*)?\\)/i);
      if (!m) return 0;
      return m[1] === undefined ? 1 : Number(m[1]);
    };

    const csSidebar = getComputedStyle(sidebar);
    const csSidebarBefore = getComputedStyle(sidebar, '::before');
    const csList = getComputedStyle(convList);
    const csSticky = getComputedStyle(stickyWrap);
    const csBottom = getComputedStyle(bottomShelves);
    const csIcon = statusIcon ? getComputedStyle(statusIcon) : null;
    const csPinBtn = quickPinBtn ? getComputedStyle(quickPinBtn) : null;

    // 模拟真实上下滚动（包含 9px 微滚、跨行滚动及回顶）
    const scrollPositions = [0, 9, 28, 84, 240, 12, 0];
    const scrollChecks = [];
    for (const pos of scrollPositions) {
      convList.scrollTop = pos;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      // 模拟宿主虚拟列表行复用后再触发同步，检查是否出现重复节点
      sbStatus.syncAll();
      const sRect = stickyWrap.getBoundingClientRect();
      const hitEl = document.elementFromPoint(Math.round(sRect.left + 40), Math.round(sRect.top + 14));
      const recentHeaderWrap = document.getElementById('recent-header-wrap');
      scrollChecks.push({
        pos,
        stickyTop: Math.round(sRect.top),
        listTop: Math.round(convList.getBoundingClientRect().top),
        hitSticky: Boolean(hitEl && stickyWrap.contains(hitEl)),
        hitAnySectionHeader: Boolean(hitEl && (stickyWrap.contains(hitEl) || recentHeaderWrap.contains(hitEl))),
        hitRowBleed: Boolean(hitEl && hitEl.closest && hitEl.closest('[data-testid="conversation-row-sidebar"]')),
        pinnedTitleCount: pinnedRow.querySelectorAll('[data-testid="conversation-title"]').length,
        pinnedStatusNodeCount: pinnedRow.querySelectorAll('[data-ag-sidebar-status]').length,
        pinnedTimeNodeCount: pinnedRow.querySelectorAll('[data-ag-row-time="true"]').length
      });
    }

    // 模拟意外残留重复状态占位符时，syncAll 必须去重回唯一节点
    const dupSpacer = document.createElement('span');
    dupSpacer.setAttribute('data-ag-sidebar-status', 'spacer');
    pinnedRow.querySelector('.row-left').appendChild(dupSpacer);
    pinnedRow.removeAttribute('data-ag-sb-st-sig');
    if (pinnedRow.dataset) delete pinnedRow.dataset.agSbStSig;
    sbStatus.syncAll();
    const afterDedupCount = pinnedRow.querySelectorAll('[data-ag-sidebar-status]').length;

    const result = {
      isLightFullImmersive: document.documentElement.classList.contains('ag-dynbg-light')
        && document.documentElement.classList.contains('ag-dynbg-full-immersive'),
      sidebarChrome: sidebar.getAttribute('data-ag-dynbg-chrome'),
      sidebarStaticAttr: sidebar.getAttribute('data-ag-dynbg-sidebar-static'),
      sidebarPosition: csSidebar.position,
      sidebarBackdropFilter: csSidebar.backdropFilter,
      sidebarBeforeBackdropFilter: csSidebarBefore.backdropFilter,
      sidebarBeforeOpacity: Number(csSidebarBefore.opacity),
      sidebarBeforeZIndex: csSidebarBefore.zIndex,
      listMaskImage: csList.maskImage || csList.webkitMaskImage,
      stickyBg: csSticky.backgroundColor,
      stickyBgAlpha: parseAlpha(csSticky.backgroundColor),
      stickyChromeAttr: stickyWrap.getAttribute('data-ag-dynbg-chrome'),
      bottomBgAlpha: parseAlpha(csBottom.backgroundColor),
      bottomChromeAttr: bottomShelves.getAttribute('data-ag-dynbg-chrome'),
      iconTransform: csIcon ? csIcon.transform : null,
      pinBtnTransform: csPinBtn ? csPinBtn.transform : null,
      scrollChecks,
      afterDedupCount
    };

    dynBg.dispose();
    sbStatus.dispose();
    quickPin.dispose();
    result.afterDisposeSidebarStatic = sidebar.hasAttribute('data-ag-dynbg-sidebar-static');
    result.afterDisposeSidebarChrome = sidebar.hasAttribute('data-ag-dynbg-chrome');
    return result;
  })()`;

  const res = await runInChromium(
    html,
    {
      '/status-pill.js': { body: STATUS_PILL_SRC },
      '/sidebar-quick-pin.js': { body: SIDEBAR_QUICK_PIN_SRC },
      '/sidebar-status.js': { body: SIDEBAR_STATUS_SRC },
      '/dynamic-bg.js': { body: DYNAMIC_BG_SRC }
    },
    evalExpr
  );
  if (res.skipped) {
    t.skip('No local Chromium/Edge binary available');
    return;
  }
  const v = res.value;
  assert.equal(v.isLightFullImmersive, true, '应进入浅色全窗口动态背景沉浸态');
  assert.equal(v.sidebarChrome, 'sidebar');
  assert.equal(v.sidebarStaticAttr, 'true', '原生 position:static 的左侧栏必须补齐 data-ag-dynbg-sidebar-static 锚定 ::before');
  assert.equal(v.sidebarPosition, 'relative');
  assert.equal(v.sidebarBackdropFilter, 'none', '左侧栏容器自身必须 backdrop-filter:none，绝不可把虚拟滚动列表包裹在父级 backdrop-filter RenderPass 内');
  assert.match(String(v.sidebarBeforeBackdropFilter || ''), /blur\(14px\)/, '左侧栏 ::before 独立背板应保留 blur(14px) 毛玻璃效果');
  assert.equal(v.sidebarBeforeOpacity, 1);
  assert.equal(v.sidebarBeforeZIndex, '-1');
  assert.equal(v.listMaskImage, 'none', '全窗口沉浸期滚动列表须屏蔽额外 mask-image 合成遮罩通道');
  assert.ok(v.stickyBgAlpha >= 0.9, `已置顶吸顶分组头须保持高不透明度遮挡滚动条目，实测=${v.stickyBg} (alpha=${v.stickyBgAlpha})`);
  assert.equal(v.stickyChromeAttr, null, '虚拟列表吸顶分组头绝不可被误标 sidebar-inner');
  assert.ok(v.bottomBgAlpha >= 0.9, `底部吸顶架须保持高不透明度遮挡底色，实测 alpha=${v.bottomBgAlpha}`);
  assert.equal(v.bottomChromeAttr, null, '底部吸顶架绝不可被误标 sidebar-inner');
  assert.equal(v.iconTransform, 'none', '全窗口沉浸期状态图标不得再叠 translateZ(0) GPU 层');
  assert.equal(v.pinBtnTransform, 'none', '快捷图钉静止态不得常驻 translate3d GPU 层');
  for (const ck of v.scrollChecks) {
    assert.equal(ck.stickyTop, ck.listTop, `scrollTop=${ck.pos} 时已置顶分组头必须稳定吸顶对齐`);
    assert.equal(ck.hitAnySectionHeader, true, `scrollTop=${ck.pos} 时顶部吸顶区域须由分组头遮挡`);
    assert.equal(ck.hitRowBleed, false, `scrollTop=${ck.pos} 时滚动会话行绝不可穿透吸顶分组头`);
    if (ck.pos !== 84) {
      assert.equal(ck.hitSticky, true, `scrollTop=${ck.pos} 时已置顶分组头须位于滚动会话行之上`);
    }
    assert.equal(ck.pinnedTitleCount, 1, `scrollTop=${ck.pos} 时已置顶会话标题节点必须唯一`);
    assert.equal(ck.pinnedStatusNodeCount, 1, `scrollTop=${ck.pos} 时已置顶会话预留占位节点必须唯一`);
    assert.equal(ck.pinnedTimeNodeCount, 1, `scrollTop=${ck.pos} 时已置顶会话时间节点必须唯一`);
  }
  assert.equal(v.afterDedupCount, 1, '虚拟行复用残留重复状态占位节点时 syncAll 必须自动去重至唯一 1 个');
  assert.equal(v.afterDisposeSidebarStatic, false, '退场清理必须移除 data-ag-dynbg-sidebar-static');
  assert.equal(v.afterDisposeSidebarChrome, false, '退场清理必须移除 data-ag-dynbg-chrome');
});
