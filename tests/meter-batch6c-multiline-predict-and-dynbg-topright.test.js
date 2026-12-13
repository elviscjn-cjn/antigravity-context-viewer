'use strict';

/**
 * v1.0.17 第 6C 批专项回归测试：
 * 1. 回复预测与下一句预测折到第 2~3 行时自动撑高输入框防截断 + 清空后精确还原单行高度
 * 2. 动态光学背景全激活期（answering / thinking / typing）右上角按钮直角外框与窗口控制区 [—][□][×] 100% 透明零色差 + 悬停保留 + 关闭还原 + 原生 WCO 双保险
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const TFX_SRC = fs.readFileSync(path.join(ROOT, 'src/renderer/typing-prediction-fx.js'), 'utf8');
const NP_ALIGN_SRC = fs.readFileSync(path.join(ROOT, 'src/renderer/next-prompt-alignment.js'), 'utf8');
const DYNBG_SRC = fs.readFileSync(path.join(ROOT, 'src/renderer/dynamic-bg.js'), 'utf8');
const COLORS_SRC = fs.readFileSync(path.join(ROOT, 'src/renderer/colors.js'), 'utf8');
const MAIN_SRC = fs.readFileSync(path.join(ROOT, 'lib', 'meter-main.js'), 'utf8');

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
      if (fs.existsSync(p)) return p;
    } catch { }
  }
  return null;
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const p = srv.address().port;
      srv.close(() => resolve(p));
    });
  });
}

async function waitForJson(url, timeoutMs = 12000) {
  const deadline = Date.now() + timeoutMs;
  let lastErr = null;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return await res.json();
    } catch (e) {
      lastErr = e;
    }
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error(`Timeout waiting for ${url}: ${lastErr?.message || 'no response'}`);
}

class SimpleCdp {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.seq = 0;
    this.pending = new Map();
    this.ready = new Promise((resolve, reject) => {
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
  async connect() { await this.ready; }
  send(method, params = {}) {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const res = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (res?.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'Eval error');
    }
    return res?.result?.value;
  }
  close() { try { this.ws.close(); } catch { } }
}

test('1. 静态双保险校验：colors.js 与 meter-main.js 支持动态背景激活期原生 WCO 8 位全透明同步与实色边框隔离', () => {
  assert.ok(COLORS_SRC.includes("dynBgActive ? '#00000000' : bg"), 'colors.js 必须在 ag-dynbg-active 激活时传递全透明 #00000000');
  assert.ok(COLORS_SRC.includes('ag-dynbg-active-changed'), 'colors.js 必须监听 ag-dynbg-active-changed 实现零延迟同步');
  assert.ok(MAIN_SRC.includes('options?.frameColor'), 'meter-main.js 的 Win11 窗口边框同步必须隔离 6 位实色 frameColor');
  assert.ok(MAIN_SRC.includes('[0-9a-f]{6}([0-9a-f]{2})?'), 'meter-main.js 的 setTitleBarOverlay 必须放行 8 位 RGBA Hex');
});

test('2. 真实 Chromium: 回复预测/下一句预测折行自动撑高防截断 + 动态背景全激活期右上角按钮外框与窗口控制区零色差', async (t) => {
  const browserBin = findBrowserExecutable();
  if (!browserBin) {
    t.skip('未检测到 Chrome / Edge 可执行文件');
    return;
  }

  const htmlPage = `<!doctype html>
<html lang="zh-CN" class="dark">
<head>
<meta charset="utf-8">
<style>
  * { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 0; width: 1280px; height: 800px;
    background: #131316; color: #ececef;
    font-family: "Segoe UI", "Microsoft YaHei UI", sans-serif;
    font-size: 14px;
    overflow: hidden;
  }
  .agy-shell { display: flex; flex-direction: column; width: 1280px; height: 800px; background: #131316; }
  .topbar {
    display: flex; align-items: center; justify-content: flex-end;
    height: 40px; width: 100%; background: #1a1b20;
    position: relative; z-index: 5;
  }
  .topbar-right-wrap {
    display: flex; align-items: center; gap: 6px; padding: 4px 8px;
    background: #233355; border-radius: 0px;
  }
  .aux-toggle-wrap {
    display: flex; align-items: center; justify-content: center;
    padding: 2px; background: #26487a; border-radius: 0px;
  }
  .open-ide-btn, .aux-toggle-btn {
    height: 28px; border-radius: 999px; border: 1px solid rgba(255,255,255,0.14);
    background: #282a34; color: #f4f4f6; padding: 0 10px; cursor: pointer;
  }
  .window-controls-bar {
    display: flex; align-items: center; width: 138px; height: 40px;
    background: #0d1628; border-radius: 0px;
  }
  .window-controls-bar button {
    flex: 1; height: 40px; border: 0; background: #0d1628; color: #e5e7eb; cursor: pointer;
  }
  .window-controls-bar button.win-close:hover {
    background: #e81123;
    color: #ffffff;
  }
  .stage {
    flex: 1; display: flex; flex-direction: column; justify-content: flex-end; align-items: center;
    padding: 24px; background: #131316; position: relative;
  }
  .surface-composer-card {
    width: 480px; background: #1d1e24; border: 1px solid #2e303a; border-radius: 14px;
    padding: 10px 12px 8px; display: flex; flex-direction: column; gap: 6px;
  }
  .editor-wrap {
    position: relative; width: 100%;
  }
  #composer-editor {
    width: 100%; min-height: 24px; padding: 2px 4px;
    font-size: 14px; line-height: 22px; outline: none;
    white-space: pre-wrap; word-break: break-word;
  }
  .composer-toolbar {
    height: 30px; display: flex; align-items: center; justify-content: space-between;
    border-top: 1px solid #2b2d37; font-size: 12px; color: #9ca3af; background: #1d1e24;
  }
</style>
</head>
<body>
<div class="agy-shell">
  <header class="topbar" data-testid="titlebar">
    <div class="topbar-right-wrap" id="topbar-right-wrap">
      <button type="button" class="open-ide-btn" id="btn-open-ide">打开 IDE</button>
      <div class="aux-toggle-wrap" id="aux-toggle-wrap">
        <button type="button" class="aux-toggle-btn" data-testid="toggle-aux-sidebar" id="btn-aux-sidebar">右侧栏</button>
      </div>
    </div>
    <div class="window-controls-bar" data-testid="window-controls" id="wco-bar">
      <button type="button" aria-label="最小化" id="btn-win-min">—</button>
      <button type="button" aria-label="最大化" id="btn-win-max">□</button>
      <button type="button" class="win-close" aria-label="关闭" id="btn-win-close">×</button>
    </div>
  </header>
  <main class="stage" data-testid="conversation-view" id="conv-stage">
    <div class="surface-composer surface-composer-card" data-testid="composer" id="composer-box">
      <div class="editor-wrap" id="editor-wrap">
        <div id="composer-editor" contenteditable="true" data-lexical-editor="true" role="textbox"></div>
      </div>
      <div class="composer-toolbar" id="composer-toolbar">
        <span>+ Fast · Gemini 4</span>
        <span>发送</span>
      </div>
    </div>
  </main>
</div>
<script>
${TFX_SRC}
</script>
<script>
${NP_ALIGN_SRC}
</script>
<script>
${DYNBG_SRC}
</script>
</body>
</html>`;

  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(htmlPage);
  });
  const httpPort = await getFreePort();
  await new Promise((resolve) => server.listen(httpPort, '127.0.0.1', resolve));

  const debugPort = await getFreePort();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-b6c-'));
  const proc = spawn(browserBin, [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${userDataDir}`,
    '--window-size=1280,800',
    `http://127.0.0.1:${httpPort}/`
  ], { stdio: 'ignore' });

  let cdp = null;
  try {
    const targets = await waitForJson(`http://127.0.0.1:${debugPort}/json/list`, 15000);
    const pageTarget = targets.find((x) => x.type === 'page' && x.webSocketDebuggerUrl) || targets[0];
    assert.ok(pageTarget?.webSocketDebuggerUrl, '必须连上无头浏览器页签 CDP');
    cdp = new SimpleCdp(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 800,
      deviceScaleFactor: 1,
      mobile: false
    });
    await cdp.send('DOM.enable');
    await cdp.send('CSS.enable');

    const readyDeadline = Date.now() + 10000;
    let ready = false;
    while (Date.now() < readyDeadline) {
      try {
        ready = Boolean(await cdp.eval(`Boolean(window.AGTypingPredictionFx && window.AGNextPromptAlignment && window.AGDynamicBg && document.getElementById('composer-editor'))`));
        if (ready) break;
      } catch { }
      await new Promise((r) => setTimeout(r, 80));
    }
    assert.equal(ready, true, '无头测试页必须在 10s 内加载完毕');

    // A. 多行回复预测撑高输入框防截断 + 恢复单行原高度 + 下一句预测对齐撑高测试
    const predRes = await cdp.eval(`(async () => {
      const editor = document.getElementById('composer-editor');
      const toolbar = document.getElementById('composer-toolbar');
      const wrap = document.getElementById('editor-wrap');
      const origSingleH = Math.round(editor.getBoundingClientRect().height);

      // 构造单行较长前置草稿使光标落在第一行右侧 ~75% 宽度处
      editor.textContent = '请结合刚才排查的时间轴与配色问题，帮我直接把输入框';
      editor.focus();
      const range = document.createRange();
      range.selectNodeContents(editor);
      range.collapse(false);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);

      const ctrl = window.AGTypingPredictionFx.createTypingPredictionFxController({
        document,
        window,
        initialConfig: { enabled: true, predictEnabled: true, palette: 'auto', ghostOpacity: 0.85 },
        getIsLightTheme: () => false
      });
      ctrl.start();
      await new Promise((r) => setTimeout(r, 60));

      const beforePredH = Math.round(editor.getBoundingClientRect().height);
      const predText = '多行折行截断以及右上角动态极光色差一起彻底修复并补齐回归测试验证';
      ctrl.setInlinePrediction(editor, { text: predText, mode: 'inline', source: 'test' });
      await new Promise((r) => setTimeout(r, 120));

      const edRect = editor.getBoundingClientRect();
      const tbRect = toolbar.getBoundingClientRect();
      const ghostEl = wrap.querySelector('[data-ag-typing-fx="ghost-overlay"]');
      const tabEl = wrap.querySelector('[data-ag-typing-fx="ghost-tab"]');
      const ghostRect = ghostEl ? ghostEl.getBoundingClientRect() : null;
      const tabRect = tabEl ? tabEl.getBoundingClientRect() : null;
      const expandedAttr = editor.getAttribute('data-ag-tfx-expanded');
      const ghostScrollH = ghostEl ? ghostEl.scrollHeight : 0;
      const ghostClientH = ghostEl ? ghostEl.clientHeight : 0;

      // 清空预测并断言精确缩回单行原高度
      ctrl.clearInlinePrediction(editor);
      await new Promise((r) => setTimeout(r, 120));
      const afterClearH = Math.round(editor.getBoundingClientRect().height);
      const attrAfterClear = editor.getAttribute('data-ag-tfx-expanded');
      ctrl.dispose();

      // 同步验证 next-prompt-alignment 多行撑高与精确恢复
      editor.textContent = '';
      const npStyle = document.createElement('style');
      npStyle.textContent = window.AGNextPromptAlignment.ALIGNED_GHOST_CSS;
      document.head.appendChild(npStyle);
      const npGhost = document.createElement('div');
      npGhost.className = 'ag-np-ghost ag-np-inline-ghost';
      npGhost.textContent = '继续把下一句长预测建议自动折行撑高并在按 Tab 或失焦清除后零残留恢复到原生单行高度与布局';
      wrap.appendChild(npGhost);
      const npBaseH = Math.round(editor.getBoundingClientRect().height);
      window.AGNextPromptAlignment.syncAlignedInlineGhostGeometry(npGhost, editor, wrap, window);
      const npExpandedH = Math.round(editor.getBoundingClientRect().height);
      const npAttr = editor.getAttribute('data-ag-np-expanded');
      npGhost.hidden = true;
      window.AGNextPromptAlignment.restoreNextPromptEditorHeight(editor);
      const npRestoredH = Math.round(editor.getBoundingClientRect().height);
      const npAttrAfter = editor.getAttribute('data-ag-np-expanded');
      npGhost.remove();

      return {
        origSingleH,
        beforePredH,
        expandedH: Math.round(edRect.height),
        edBottom: Math.round(edRect.bottom),
        tbTop: Math.round(tbRect.top),
        ghostBottom: ghostRect ? Math.round(ghostRect.bottom) : 0,
        tabBottom: tabRect ? Math.round(tabRect.bottom) : 0,
        ghostScrollH,
        ghostClientH,
        expandedAttr,
        afterClearH,
        attrAfterClear,
        npBaseH,
        npExpandedH,
        npAttr,
        npRestoredH,
        npAttrAfter
      };
    })()`);

    assert.ok(predRes.expandedH >= 44, `多行回复预测撑高后编辑器高度应 >= 44px（>= 2 行），实际 ${predRes.expandedH}px`);
    assert.equal(predRes.expandedAttr, 'true', '撑高期编辑器必须标记 data-ag-tfx-expanded="true"');
    assert.ok(predRes.tabBottom <= predRes.edBottom + 2, `末尾 [Tab] 徽标底边(${predRes.tabBottom})不得超出编辑器底边(${predRes.edBottom})`);
    assert.ok(predRes.tabBottom <= predRes.tbTop + 1, `末尾 [Tab] 徽标底边(${predRes.tabBottom})不得被下方工具栏(${predRes.tbTop})遮挡`);
    assert.ok(predRes.ghostClientH + 2 >= predRes.ghostScrollH, `幽灵层不得被 overflow:hidden 裁切 (clientH=${predRes.ghostClientH}, scrollH=${predRes.ghostScrollH})`);
    assert.equal(predRes.afterClearH, predRes.beforePredH, `清空预测后编辑器高度必须精确恢复原高度 ${predRes.beforePredH}px，实际 ${predRes.afterClearH}px`);
    assert.equal(predRes.attrAfterClear, null, '清空预测后必须移除 data-ag-tfx-expanded');
    assert.ok(predRes.npExpandedH >= 44 && predRes.npAttr === 'true', `下一句多行预测应安全撑高编辑器: ${JSON.stringify(predRes)}`);
    assert.equal(predRes.npRestoredH, predRes.npBaseH, '下一句预测清除后必须恢复原高度');
    assert.equal(predRes.npAttrAfter, null, '下一句预测清除后必须移除 data-ag-np-expanded');

    // B. 动态光学背景全激活期（answering / thinking / typing）右上角外框与窗口控制区 100% 透明零色差 + 悬停保留 + 关闭还原
    const dynRes = await cdp.eval(`(async () => {
      const auxWrap = document.getElementById('aux-toggle-wrap');
      const rightWrap = document.getElementById('topbar-right-wrap');
      const wcoBar = document.getElementById('wco-bar');
      const btnMin = document.getElementById('btn-win-min');
      const btnClose = document.getElementById('btn-win-close');

      const origAuxBg = getComputedStyle(auxWrap).backgroundColor;
      const origWcoBg = getComputedStyle(wcoBar).backgroundColor;

      const ctrl = window.AGDynamicBg.createDynamicBgController({
        document,
        window,
        initialConfig: {
          dynamicBgEnabled: true,
          dynamicBgScope: 'full',
          dynamicBgAmbientTint: true,
          dynamicBgTranslucentBubbles: true
        },
        getIsLightTheme: () => false
      });
      ctrl.start();

      const sampleState = async (stName) => {
        ctrl.setStateForTest(stName);
        await new Promise((r) => setTimeout(r, 120));
        return {
          activeCls: document.documentElement.classList.contains('ag-dynbg-active'),
          auxWrapAttr: auxWrap.getAttribute('data-ag-dynbg-glass'),
          rightWrapAttr: rightWrap.getAttribute('data-ag-dynbg-glass'),
          wcoAttr: wcoBar.getAttribute('data-ag-dynbg-wco-bar'),
          auxWrapBg: getComputedStyle(auxWrap).backgroundColor,
          rightWrapBg: getComputedStyle(rightWrap).backgroundColor,
          wcoBarBg: getComputedStyle(wcoBar).backgroundColor,
          btnMinBg: getComputedStyle(btnMin).backgroundColor,
          btnCloseBg: getComputedStyle(btnClose).backgroundColor
        };
      };

      const answering = await sampleState('answering');
      const thinking = await sampleState('thinking');
      const typing = await sampleState('typing');

      // 保持 answering 态，供外部用 CDP forcePseudoState 验证 [×]:hover 红色悬停未被覆盖
      ctrl.setStateForTest('answering');
      await new Promise((r) => setTimeout(r, 100));
      window.__dynCtrlForTest = ctrl;

      return { origAuxBg, origWcoBg, answering, thinking, typing };
    })()`);

    for (const [stName, snap] of [['answering', dynRes.answering], ['thinking', dynRes.thinking], ['typing', dynRes.typing]]) {
      assert.equal(snap.activeCls, true, `${stName} 态下 html 必须带 ag-dynbg-active`);
      assert.equal(snap.auxWrapAttr, 'aux-toggle-wrap', `${stName} 态下 aux-toggle-wrap 必须标记透明`);
      assert.equal(snap.wcoAttr, 'true', `${stName} 态下窗口控制区必须标记 data-ag-dynbg-wco-bar="true"`);
      assert.equal(snap.auxWrapBg, 'rgba(0, 0, 0, 0)', `${stName} 态下 aux-toggle-wrap 背景必须严格透明，实际 ${snap.auxWrapBg}`);
      assert.equal(snap.rightWrapBg, 'rgba(0, 0, 0, 0)', `${stName} 态下顶栏右簇外包装盒背景必须严格透明，实际 ${snap.rightWrapBg}`);
      assert.equal(snap.wcoBarBg, 'rgba(0, 0, 0, 0)', `${stName} 态下窗口控制区背景必须严格透明，实际 ${snap.wcoBarBg}`);
      assert.equal(snap.btnMinBg, 'rgba(0, 0, 0, 0)', `${stName} 态下非悬停控制按钮背景必须严格透明，实际 ${snap.btnMinBg}`);
      assert.equal(snap.btnCloseBg, 'rgba(0, 0, 0, 0)', `${stName} 态下非悬停关闭按钮背景必须严格透明，实际 ${snap.btnCloseBg}`);
    }

    // 使用 CDP CSS.forcePseudoState 强制给关闭按钮施加 :hover，验证原生红色高亮完好保留
    const docNode = await cdp.send('DOM.getDocument', { depth: -1 });
    const closeNode = await cdp.send('DOM.querySelector', { nodeId: docNode.root.nodeId, selector: '#btn-win-close' });
    await cdp.send('CSS.forcePseudoState', { nodeId: closeNode.nodeId, forcedPseudoClasses: ['hover'] });
    const closeHoverBg = await cdp.eval(`getComputedStyle(document.getElementById('btn-win-close')).backgroundColor`);
    await cdp.send('CSS.forcePseudoState', { nodeId: closeNode.nodeId, forcedPseudoClasses: [] });
    assert.equal(closeHoverBg, 'rgb(232, 17, 35)', `关闭按钮 :hover 必须保留原生红色高亮，实际 ${closeHoverBg}`);

    // 关闭动态背景后断言属性全部清理且原实心底色 100% 恢复
    const afterOff = await cdp.eval(`(async () => {
      window.__dynCtrlForTest.setConfig({ dynamicBgEnabled: false });
      await new Promise((r) => setTimeout(r, 120));
      const auxWrap = document.getElementById('aux-toggle-wrap');
      const wcoBar = document.getElementById('wco-bar');
      const out = {
        activeCls: document.documentElement.classList.contains('ag-dynbg-active'),
        auxWrapAttr: auxWrap.getAttribute('data-ag-dynbg-glass'),
        wcoAttr: wcoBar.getAttribute('data-ag-dynbg-wco-bar'),
        auxWrapBg: getComputedStyle(auxWrap).backgroundColor,
        wcoBarBg: getComputedStyle(wcoBar).backgroundColor
      };
      window.__dynCtrlForTest.dispose();
      return out;
    })()`);

    assert.equal(afterOff.activeCls, false, '关闭动态背景后必须移除 ag-dynbg-active');
    assert.equal(afterOff.auxWrapAttr, null, '关闭动态背景后必须清除 aux-toggle-wrap 标记');
    assert.equal(afterOff.wcoAttr, null, '关闭动态背景后必须清除 data-ag-dynbg-wco-bar 标记');
    assert.equal(afterOff.auxWrapBg, dynRes.origAuxBg, `关闭后 aux-toggle-wrap 必须恢复原底色 ${dynRes.origAuxBg}，实际 ${afterOff.auxWrapBg}`);
    assert.equal(afterOff.wcoBarBg, dynRes.origWcoBg, `关闭后窗口控制区必须恢复原底色 ${dynRes.origWcoBg}，实际 ${afterOff.wcoBarBg}`);
  } finally {
    if (cdp) cdp.close();
    try { proc.kill('SIGKILL'); } catch { }
    server.close();
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  }
});
