'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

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

async function runInChromium(html, routes = {}) {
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
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue484-chrome-'));
  let cdpProc = null;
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

    const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });
    let rpcId = 0;
    const pending = new Map();
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data || '{}'));
      if (msg.id && pending.has(msg.id)) {
        const p = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error.message || 'CDP error'));
        else p.resolve(msg.result);
      }
    });
    const cdpCall = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++rpcId;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
    const evalVal = async (expression) => {
      const r = await cdpCall('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r?.exceptionDetails) throw new Error(r.exceptionDetails.text || 'JS eval error');
      return r?.result?.value;
    };
    try {
      await cdpCall('Runtime.enable');
      for (let i = 0; i < 160; i++) {
        const state = await evalVal('({ done: Boolean(window.__TEST_DONE__), err: window.__TEST_ERROR__ || null })');
        if (state?.err) throw new Error(`Page error: ${state.err}`);
        if (state?.done) break;
        await new Promise((r) => setTimeout(r, 100));
      }
      const result = await evalVal('window.__TEST_RESULT__');
      return { skipped: false, result };
    } finally {
      try { ws.close(); } catch { }
    }
  } finally {
    if (cdpProc) {
      try { cdpProc.kill('SIGKILL'); } catch { }
    }
    await new Promise((resolve) => server.close(resolve));
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  }
}

test('Issue #484: composer status bar float cards render in top-layer body portal strictly above composer glow across low-z stacking contexts, follow theme, survive inner click, hide in fullpage/marketplace, and leave zero orphans on hot-reload', async (t) => {
  const coreSrc = fs.readFileSync(path.join(ROOT, 'lib', 'meter-core.js'), 'utf8');
  const rendererSrc = fs.readFileSync(path.join(ROOT, 'lib', 'meter-renderer.js'), 'utf8');

  const html = `<!DOCTYPE html>
<html lang="zh-CN" class="dark">
<head>
<meta charset="utf-8">
<title>Issue #484 CSB Float Card Top Portal E2E</title>
<style>
  html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: #14161c; color: #ececef; font-family: system-ui, sans-serif; overflow: hidden; }
  /* 模拟低层级独立层叠上下文宿主顶栏/辅助栏，若卡片仍留在 #ag-context-meter 内部必然被外层 z-index: 15~19 流光盖住 */
  #low-z-host-chrome {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    height: 36px;
    z-index: 5;
    isolation: isolate;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    background: #1a1d24;
  }
  #chat-shell {
    position: fixed;
    left: 120px;
    right: 120px;
    bottom: 56px;
    height: 110px;
    border-radius: 14px;
    background: #1f232c;
    border: 1px solid rgba(255,255,255,0.12);
    padding: 12px;
    box-sizing: border-box;
    z-index: 10;
  }
  #chat-input {
    width: 100%;
    height: 60px;
    outline: none;
  }
  #footer-bar {
    position: fixed;
    left: 120px;
    right: 120px;
    bottom: 12px;
    height: 32px;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    z-index: 10;
  }
  /* 模拟挂在 body 末尾的输入框流光 canvas（z-index: 19） */
  #mock-glow-canvas {
    position: fixed !important;
    left: 40px !important;
    width: calc(100vw - 80px) !important;
    bottom: 46px !important;
    height: 240px !important;
    z-index: 19 !important;
    background: rgba(255, 180, 50, 0.25) !important;
    pointer-events: auto !important;
  }
</style>
</head>
<body>
  <div id="low-z-host-chrome" data-testid="titlebar"></div>
  <div class="relative z-0" id="chat-stage">
    <div id="chat-shell" class="surface-composer" data-testid="composer">
      <div id="chat-input" contenteditable="true" role="textbox"></div>
    </div>
    <div id="footer-bar"></div>
  </div>
  <script>
    window.addEventListener('error', (e) => { window.__TEST_ERROR__ = String(e?.error?.stack || e?.message || e); });
    window.addEventListener('unhandledrejection', (e) => { window.__TEST_ERROR__ = String(e?.reason?.stack || e?.reason || e); });
    window.__AGContextMeterSettings = {
      ok: true,
      uiPreferences: {
        displayMode: 'full',
        panelLanguage: 'en',
        themeMode: 'auto',
        dockPosition: 'flow',
        hoverCardsEnabled: true
      }
    };
    window.contextMeterAPI = {
      getSettings: async () => window.__AGContextMeterSettings,
      saveSettings: async () => ({ ok: true }),
      getTokenHistory: async () => ({ ok: true, data: { updatedAt: new Date().toISOString(), summary: { grandTotalTokens: 123456 }, dailyMap: {} } }),
      getQuota: async () => ({ ok: true, snapshot: { pools: [], fetchedAtMs: Date.now() } })
    };
  </script>
  <script src="/core.js"></script>
  <script src="/renderer.js"></script>
  <script>
    (async function () {
      try {
      await new Promise((r) => setTimeout(r, 200));

      const mainHost = document.getElementById('ag-context-meter');
      const floatHost = document.getElementById('ag-context-meter-csb-float-host');
      const lowZChrome = document.getElementById('low-z-host-chrome');

      // 强制把主宿主放进低层级独立层叠上下文（z-index: 5, isolation: isolate），精确复现完整模式/侧栏受限场景
      if (mainHost && lowZChrome) {
        lowZChrome.appendChild(mainHost);
      }
      // 模拟输入框流光在插件启动后动态创建并 append 到 document.body 末尾（z-index: 19）
      const glowCanvas = document.createElement('canvas');
      glowCanvas.id = 'mock-glow-canvas';
      glowCanvas.setAttribute('data-mock-composer-glow', 'webgl');
      document.body.appendChild(glowCanvas);

      const floatShadow = floatHost?.shadowRoot || null;
      const cardIds = ['csb-card-daily', 'csb-card-speed', 'csb-card-tokens', 'csb-card-context', 'csb-card-quota'];
      const migratedCards = cardIds.map((id) => ({
        id,
        inFloatPortal: Boolean(floatShadow?.getElementById(id)),
        inMainShadow: Boolean(mainHost?.shadowRoot?.getElementById(id))
      }));

      // 验证非中文（en）启动时，csbFloatShadow 内的静态标签已正确翻译（杜绝 20 国多语言回归）
      const speedCardEl = floatShadow?.getElementById('csb-card-speed');
      const speedLabelEn = speedCardEl?.querySelector?.('[data-i18n="composer.card.speedOutput"]')?.textContent?.trim() || '';
      const tokensLabelEn = floatShadow?.getElementById('csb-card-tokens')?.querySelector?.('[data-i18n="composer.card.tokenUsage"]')?.textContent?.trim() || '';

      // 挂载底栏按钮并点击弹出今日对比浮卡（与 mock-glow-canvas 在视口上重合）
      const footerBar = document.getElementById('footer-bar');
      const csbBar = document.getElementById('composer-status-bar') || mainHost?.shadowRoot?.getElementById('composer-status-bar');
      if (csbBar && footerBar && csbBar.parentElement !== footerBar) {
        footerBar.appendChild(csbBar);
      }
      if (csbBar) csbBar.hidden = false;

      const dailyBtn = csbBar?.querySelector('#csb-group-daily') || document.getElementById('csb-group-daily');
      if (dailyBtn) dailyBtn.hidden = false;
      dailyBtn?.click();
      await new Promise((r) => setTimeout(r, 80));

      const dailyCard = floatShadow?.getElementById('csb-card-daily');
      const dailyRect = dailyCard?.getBoundingClientRect?.() || { left: 0, top: 0, width: 0, height: 0, bottom: 0 };
      const dailyVisible = Boolean(dailyCard && !dailyCard.hidden && dailyRect.width > 100 && dailyRect.height >= 28);
      const glowRect = glowCanvas.getBoundingClientRect();

      // 计算卡片与流光重叠区域精确交集中点，使用 elementsFromPoint 做真实浏览器命中层叠判定
      const overlapX = Math.round((Math.max(dailyRect.left, glowRect.left) + Math.min(dailyRect.right, glowRect.right)) / 2);
      const overlapY = Math.round((Math.max(dailyRect.top, glowRect.top) + Math.min(dailyRect.bottom, glowRect.bottom)) / 2);
      const hitStack = document.elementsFromPoint(overlapX, overlapY).map((el) => el.id || el.tagName);
      const floatHostIdx = hitStack.indexOf('ag-context-meter-csb-float-host');
      const glowCanvasIdx = hitStack.indexOf('mock-glow-canvas');

      // 测试点击卡片内部不误关闭
      dailyCard?.click();
      await new Promise((r) => setTimeout(r, 40));
      const stillOpenAfterInnerClick = Boolean(dailyCard && !dailyCard.hidden);

      // 测试深浅色主题真实切换同步（模拟宿主 html 切换浅色 -> MutationObserver -> applyTheme -> :root + csbFloatHost 全闭环）
      const darkBg = dailyCard ? getComputedStyle(dailyCard).backgroundColor : '';
      document.documentElement.classList.remove('dark');
      document.documentElement.classList.add('light');
      document.documentElement.setAttribute('data-theme', 'light');
      document.documentElement.style.background = '#f8fafc';
      document.body.style.background = '#f8fafc';
      await new Promise((r) => setTimeout(r, 200));
      const lightThemeMirrored = floatHost?.getAttribute('data-theme') === 'light';
      const lightBg = dailyCard ? getComputedStyle(dailyCard).backgroundColor : '';

      // 测试全页模式隔离隐藏（此时 dailyCard 仍处于打开状态）
      document.documentElement.setAttribute('data-om-fullpage-active', 'true');
      const hiddenInFullpage = getComputedStyle(floatHost).display === 'none';
      document.documentElement.removeAttribute('data-om-fullpage-active');

      // 测试 marketplace 避让隐藏（此时 dailyCard 仍处于非 hidden 状态，必须由规则隐藏）
      mainHost?.setAttribute('data-marketplace-active', 'true');
      const hiddenInMarketplace = Boolean(dailyCard && !dailyCard.hidden && getComputedStyle(dailyCard).display === 'none');
      mainHost?.removeAttribute('data-marketplace-active');

      // 额外验证第二张多行悬浮卡（#csb-card-tokens）悬停打开也处于流光之上
      if (csbBar && footerBar && csbBar.parentElement !== footerBar) {
        footerBar.appendChild(csbBar);
      }
      if (csbBar) csbBar.hidden = false;
      const tokensBtn = csbBar?.querySelector('#csb-group-tokens') || document.getElementById('csb-group-tokens');
      if (tokensBtn) tokensBtn.hidden = false;
      tokensBtn?.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 150));
      const tokensCard = floatShadow?.getElementById('csb-card-tokens');
      const tokensRect = tokensCard?.getBoundingClientRect?.() || { left: 0, top: 0, width: 0, height: 0, bottom: 0, right: 0 };
      const tokensVisible = Boolean(tokensCard && !tokensCard.hidden && tokensRect.width > 100 && tokensRect.height > 40);
      const tokensOverlapX = Math.round((Math.max(tokensRect.left, glowRect.left) + Math.min(tokensRect.right, glowRect.right)) / 2);
      const tokensOverlapY = Math.round((Math.max(tokensRect.top, glowRect.top) + Math.min(tokensRect.bottom, glowRect.bottom)) / 2);
      const tokensHitStack = document.elementsFromPoint(tokensOverlapX, tokensOverlapY).map((el) => el.id || el.tagName);
      const tokensFloatHostIdx = tokensHitStack.indexOf('ag-context-meter-csb-float-host');
      const tokensGlowCanvasIdx = tokensHitStack.indexOf('mock-glow-canvas');

      // 测试主宿主未被错误强抬污染
      const mainHostInlineZ = mainHost?.style?.zIndex || '';
      const floatHostComputedZ = floatHost ? getComputedStyle(floatHost).zIndex : '';
      const floatHostInBody = floatHost?.parentElement === document.body;
      const floatHostAfterGlowInDom = Boolean(
        floatHost && glowCanvas && (glowCanvas.compareDocumentPosition(floatHost) & Node.DOCUMENT_POSITION_FOLLOWING)
      );

      // 测试运行时切换面板语言（en -> ar RTL -> zh-CN LTR），验证 csbFloatShadow 静态词条与 RTL dir 实时联动
      const meterApi = window.__AGContextMeter || globalThis.__AGContextMeter;
      let speedLabelAr = '';
      let floatHostDirAr = '';
      let speedLabelZh = '';
      let floatHostDirZh = '';
      if (meterApi && typeof meterApi.setPanelLanguage === 'function') {
        await meterApi.setPanelLanguage('ar', { persist: false });
        await new Promise((r) => setTimeout(r, 200));
        speedLabelAr = speedCardEl?.querySelector?.('[data-i18n="composer.card.speedOutput"]')?.textContent?.trim() || '';
        floatHostDirAr = floatHost?.getAttribute('dir') || '';

        await meterApi.setPanelLanguage('zh-CN', { persist: false });
        await new Promise((r) => setTimeout(r, 200));
        speedLabelZh = speedCardEl?.querySelector?.('[data-i18n="composer.card.speedOutput"]')?.textContent?.trim() || '';
        floatHostDirZh = floatHost?.getAttribute('dir') || '';
      }

      // 测试官方插件一键关闭 / 启用（pluginToggleGate）对 csbFloatHost 的无孤儿摘除与干净恢复
      let floatHostConnectedWhileDisabled = true;
      let floatHostConnectedAfterReenable = false;
      const gate = window.__AGContextMeterPluginGate;
      if (gate && typeof gate.setEnabled === 'function') {
        gate.setEnabled(false);
        await new Promise((r) => setTimeout(r, 50));
        floatHostConnectedWhileDisabled = Boolean(document.getElementById('ag-context-meter-csb-float-host'));
        gate.setEnabled(true);
        await new Promise((r) => setTimeout(r, 50));
        floatHostConnectedAfterReenable = Boolean(document.getElementById('ag-context-meter-csb-float-host'));
      }

      // 测试热重载清理（仅保留唯一实例，零孤儿节点）
      const s2 = document.createElement('script');
      s2.src = '/renderer.js?reload=1';
      await new Promise((resolve, reject) => {
        s2.onload = resolve;
        s2.onerror = reject;
        document.body.appendChild(s2);
      });
      await new Promise((r) => setTimeout(r, 120));
      const floatHostCountAfterReload = document.querySelectorAll('#ag-context-meter-csb-float-host, [data-ag-csb-float-top-layer]').length;

      window.__TEST_RESULT__ = {
        hasFloatHost: Boolean(floatHost),
        floatHostComputedZ,
        floatHostInBody,
        floatHostAfterGlowInDom,
        migratedCards,
        speedLabelEn,
        tokensLabelEn,
        speedLabelAr,
        floatHostDirAr,
        speedLabelZh,
        floatHostDirZh,
        floatHostConnectedWhileDisabled,
        floatHostConnectedAfterReenable,
        dailyVisible,
        overlapPoint: { overlapX, overlapY, dailyRect: { top: dailyRect.top, bottom: dailyRect.bottom, left: dailyRect.left, right: dailyRect.right }, glowRect: { top: glowRect.top, bottom: glowRect.bottom } },
        hitStack,
        floatHostIdx,
        glowCanvasIdx,
        tokensVisible,
        tokensOverlap: { tokensOverlapX, tokensOverlapY, tokensRect: { top: tokensRect.top, bottom: tokensRect.bottom, left: tokensRect.left, right: tokensRect.right }, glowRect: { top: glowRect.top, bottom: glowRect.bottom, left: glowRect.left, right: glowRect.right } },
        tokensHitStack,
        tokensFloatHostIdx,
        tokensGlowCanvasIdx,
        stillOpenAfterInnerClick,
        lightThemeMirrored,
        darkBg,
        lightBg,
        hiddenInFullpage,
        hiddenInMarketplace,
        mainHostInlineZ,
        floatHostCountAfterReload
      };
      window.__TEST_DONE__ = true;
      } catch (err) {
        window.__TEST_ERROR__ = String(err && err.stack || err);
        window.__TEST_DONE__ = true;
      }
    })();
  </script>
</body>
</html>`;

  const res = await runInChromium(html, {
    '/core.js': { body: coreSrc, contentType: 'application/javascript; charset=utf-8' },
    '/renderer.js': { body: rendererSrc, contentType: 'application/javascript; charset=utf-8' }
  });
  if (res.skipped) {
    t.skip('No local Chromium/Edge executable available');
    return;
  }

  const r = res.result;
  assert.ok(r, 'Expected Chromium E2E result');
  assert.equal(r.hasFloatHost, true, 'Expected #ag-context-meter-csb-float-host mounted in document.body');
  assert.equal(r.floatHostComputedZ, '2147483635', `Expected top portal z-index 2147483635, got ${r.floatHostComputedZ}`);
  assert.equal(r.floatHostInBody, true, 'Expected csbFloatHost mounted directly under document.body');
  assert.equal(r.floatHostAfterGlowInDom, true, 'Expected csbFloatHost moved after composer glow canvas in document.body on card open');

  for (const item of r.migratedCards) {
    assert.equal(item.inFloatPortal, true, `${item.id} must live inside csbFloatShadow`);
    assert.equal(item.inMainShadow, false, `${item.id} must no longer live inside main shadow`);
  }

  assert.equal(r.dailyVisible, true, `Daily float card must be visible: ${JSON.stringify(r.overlapPoint)}`);
  assert.ok(r.floatHostIdx >= 0, `csbFloatHost must hit at overlap point, hitStack=${JSON.stringify(r.hitStack)}`);
  assert.ok(r.glowCanvasIdx >= 0, `mock glow canvas must also occupy overlap point, hitStack=${JSON.stringify(r.hitStack)}`);
  assert.ok(
    r.floatHostIdx < r.glowCanvasIdx,
    `csbFloatHost (idx=${r.floatHostIdx}) MUST stack strictly ABOVE composer glow canvas (idx=${r.glowCanvasIdx}), hitStack=${JSON.stringify(r.hitStack)}`
  );
  assert.equal(r.tokensVisible, true, `Tokens multi-line float card must be visible on hover: hitStack=${JSON.stringify(r.tokensHitStack)}`);
  assert.ok(
    r.tokensFloatHostIdx >= 0 && r.tokensGlowCanvasIdx >= 0 && r.tokensFloatHostIdx < r.tokensGlowCanvasIdx,
    `Tokens card csbFloatHost (idx=${r.tokensFloatHostIdx}) MUST stack strictly ABOVE composer glow canvas (idx=${r.tokensGlowCanvasIdx}), hitStack=${JSON.stringify(r.tokensHitStack)}, overlap=${JSON.stringify(r.tokensOverlap)}`
  );
  assert.equal(r.stillOpenAfterInnerClick, true, 'Clicking inside daily card must keep card open');
  assert.equal(r.lightThemeMirrored, true, 'data-theme="light" must mirror immediately to csbFloatHost');
  assert.notEqual(r.darkBg, r.lightBg, `Card background must adapt across dark/light themes (dark=${r.darkBg}, light=${r.lightBg})`);
  assert.equal(r.hiddenInFullpage, true, 'csbFloatHost must hide under html[data-om-fullpage-active="true"]');
  assert.equal(r.hiddenInMarketplace, true, 'Cards inside csbFloatHost must hide when marketplace is active');
  assert.equal(r.mainHostInlineZ, '', 'Main host inline zIndex must stay untouched when portal handles elevation');
  assert.ok(r.speedLabelEn && !/[\u4e00-\u9fff]/.test(r.speedLabelEn), `Expected English startup translation in csbFloatShadow, got: ${r.speedLabelEn}`);
  assert.ok(r.tokensLabelEn && !/[\u4e00-\u9fff]/.test(r.tokensLabelEn), `Expected English tokens label in csbFloatShadow, got: ${r.tokensLabelEn}`);
  assert.equal(r.floatHostDirAr, 'rtl', `Expected RTL dir on csbFloatHost in Arabic, got: ${r.floatHostDirAr}`);
  assert.ok(r.speedLabelAr && r.speedLabelAr !== r.speedLabelEn && !/[\u4e00-\u9fff]/.test(r.speedLabelAr), `Expected Arabic runtime translation in csbFloatShadow, got: ${r.speedLabelAr}`);
  assert.equal(r.floatHostDirZh, 'ltr', `Expected LTR dir on csbFloatHost in zh-CN, got: ${r.floatHostDirZh}`);
  assert.ok(r.speedLabelZh && /[\u4e00-\u9fff]/.test(r.speedLabelZh) && r.speedLabelZh !== r.speedLabelEn, `Expected runtime zh-CN translation update in csbFloatShadow, got: ${r.speedLabelZh}`);
  assert.equal(r.floatHostConnectedWhileDisabled, false, 'pluginToggleGate disable must detach csbFloatHost with zero orphans');
  assert.equal(r.floatHostConnectedAfterReenable, true, 'pluginToggleGate re-enable must re-attach csbFloatHost cleanly');
  assert.equal(r.floatHostCountAfterReload, 1, 'Hot-reload must leave strictly 1 csbFloatHost with 0 orphans');
});
