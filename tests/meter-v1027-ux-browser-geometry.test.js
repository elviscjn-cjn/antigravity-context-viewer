'use strict';

/**
 * v1.0.27 浏览器几何与交互实机回归单测（真实无头 Chromium + CDP）
 * 覆盖：
 * 1. Context Anatomy 容器查询在 1680px 大屏视口下的窄辅助栏（320px / 480px / 720px / 1080px）真实布局重排、零横向溢出与真实键盘步进
 * 2. 设置弹窗在极矮视口（520px 高）及动态重挂悬浮滚动条下的唯一单滚动条实机验证 + 品牌文字重启按钮与 Webhook 交互闭环
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn, spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');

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

class MiniCdp {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.seq = 0;
    this.pending = new Map();
    this.ready = new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('CDP WebSocket connect timeout')), 8000);
      t.unref?.();
      this.ws.addEventListener('open', () => { clearTimeout(t); resolve(); }, { once: true });
      this.ws.addEventListener('error', (err) => { clearTimeout(t); reject(err); }, { once: true });
      this.ws.addEventListener('close', () => { clearTimeout(t); reject(new Error('CDP WebSocket closed before open')); }, { once: true });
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
    this.ws.addEventListener('close', () => {
      for (const [, p] of this.pending.entries()) {
        try { p.reject(new Error('CDP WebSocket closed')); } catch { }
      }
      this.pending.clear();
    });
  }
  async connect() { await this.ready; }
  send(method, params = {}, timeoutMs = 15000) {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`CDP timeout: ${method}`));
        }
      }, timeoutMs);
      timer.unref?.();
      this.pending.set(id, {
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); }
      });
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

async function launchChromiumPage(html) {
  const browserPath = findBrowserExecutable();
  if (!browserPath) return null;

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1027-browser-'));
  const server = http.createServer((req, res) => {
    const urlPath = String(req.url || '/');
    if (urlPath === '/core.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(fs.readFileSync(path.join(ROOT, 'lib/meter-core.js'), 'utf8'));
      return;
    }
    if (urlPath === '/context-inspector.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(fs.readFileSync(path.join(ROOT, 'src/renderer/context-inspector.js'), 'utf8'));
      return;
    }
    if (urlPath === '/context-settings-ui.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(fs.readFileSync(path.join(ROOT, 'src/renderer/context-settings-ui.js'), 'utf8'));
      return;
    }
    if (urlPath === '/host-settings.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(fs.readFileSync(path.join(ROOT, 'src/renderer/host-settings.js'), 'utf8'));
      return;
    }
    if (urlPath === '/full-session-panel.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(fs.readFileSync(path.join(ROOT, 'src/renderer/full-session-panel.js'), 'utf8'));
      return;
    }
    if (urlPath === '/styles.css') {
      res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8' });
      res.end(fs.readFileSync(path.join(ROOT, 'src/renderer/styles.css'), 'utf8'));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const pageUrl = `http://127.0.0.1:${port}/`;

  const proc = spawn(browserPath, [
    '--headless=new',
    '--disable-gpu',
    '--disable-extensions',
    '--disable-background-networking',
    '--disable-sync',
    '--no-first-run',
    '--no-default-browser-check',
    '--remote-debugging-port=0',
    '--window-size=1680,900',
    `--user-data-dir=${userDataDir}`,
    pageUrl
  ], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });

  const wsBrowserUrl = await new Promise((resolve, reject) => {
    let buf = '';
    const timer = setTimeout(() => reject(new Error('Chromium CDP timeout')), 15000);
    proc.stderr.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) { clearTimeout(timer); resolve(m[1]); }
    });
    proc.on('exit', (code) => { clearTimeout(timer); reject(new Error(`Chromium exited ${code}`)); });
  });

  const cdpPort = new URL(wsBrowserUrl).port;
  let targetWs = null;
  for (let i = 0; i < 40; i++) {
    try {
      const resp = await fetch(`http://127.0.0.1:${cdpPort}/json/list`, { signal: AbortSignal.timeout(2500) });
      const list = await resp.json();
      const target = list.find((item) => item.type === 'page' && String(item.url || '').startsWith(pageUrl));
      if (target?.webSocketDebuggerUrl) { targetWs = target.webSocketDebuggerUrl; break; }
    } catch { }
    await new Promise((r) => setTimeout(r, 100));
  }
  if (!targetWs) {
    try { proc.kill(); } catch { }
    try { server.close(); } catch { }
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  }
  assert.ok(targetWs, '必须获取到测试页 CDP WebSocket');
  const cdp = new MiniCdp(targetWs);
  await cdp.connect();
  await cdp.send('Runtime.enable');

  for (let i = 0; i < 60; i++) {
    const ready = await cdp.eval(`document.readyState === 'complete' && Boolean(document.body && document.body.children.length > 0)`).catch(() => false);
    if (ready) break;
    await new Promise((r) => setTimeout(r, 80));
  }

  const cleanup = () => {
    try { cdp.close(); } catch { }
    try { proc.stdout?.destroy?.(); } catch { }
    try { proc.stderr?.destroy?.(); } catch { }
    try {
      if (process.platform === 'win32' && proc.pid) {
        spawnSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true, timeout: 3000 });
      } else {
        proc.kill('SIGKILL');
      }
    } catch { }
    try { proc.unref?.(); } catch { }
    try { server.closeAllConnections?.(); } catch { }
    try { server.close(); } catch { }
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  };

  return { cdp, cleanup };
}

test('4.1 真实 Chromium: Context Anatomy 在 1680px 大屏下的 320px~1080px 容器查询自适应、零溢出与键盘步进', async (t) => {
  const html = `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8" />
<style>
  html, body { margin: 0; padding: 0; width: 1680px; height: 900px; background: #141416; color: #ececef; overflow: hidden; }
  #aux-pane { width: 320px; height: 860px; overflow: hidden; border-left: 1px solid #333; }
</style>
<script src="/core.js"></script>
<script src="/context-inspector.js"></script>
</head><body>
  <div id="aux-pane"></div>
  <script>
    window.t = (k) => k;
    const now = Date.now();
    window.renderContextInspectorInto(document.getElementById('aux-pane'), {
      lang: 'zh-CN',
      modelLabel: 'Gemini 2.5 Pro',
      usedTokens: 86000,
      budgetTokens: 200000,
      breakdown: {
        items: [
          { key: 'system', tokens: 18000, entries: [{ label: 'sys.md', tokens: 18000 }] },
          { key: 'tools', tokens: 24000, entries: [{ label: 'read_file', tokens: 12000 }, { label: 'edit_file', tokens: 12000 }] },
          { key: 'user', tokens: 44000, entries: [{ label: 'Turn 1', tokens: 20000 }, { label: 'Turn 2', tokens: 24000 }] }
        ]
      },
      timeline: {
        turns: [
          { turnIndex: 1, preview: 'Turn 1', calls: [{ stepIndex: 2, turnIndex: 1, timestamp: now - 40000, inputTokens: 16000, cacheReadTokens: 10000, outputTokens: 800 }] },
          { turnIndex: 2, preview: 'Turn 2', calls: [{ stepIndex: 5, turnIndex: 2, timestamp: now - 25000, inputTokens: 22000, cacheReadTokens: 28000, outputTokens: 1100 }] },
          { turnIndex: 3, preview: 'Turn 3', calls: [{ stepIndex: 9, turnIndex: 3, timestamp: now - 10000, inputTokens: 26000, cacheReadTokens: 60000, outputTokens: 1400 }] }
        ]
      }
    });
  </script>
</body></html>`;

  const session = await launchChromiumPage(html);
  if (!session) {
    t.skip('未检测到本机 Chrome/Edge 可执行文件');
    return;
  }
  const { cdp, cleanup } = session;
  try {
    const widths = [320, 480, 720, 1080];
    for (const w of widths) {
      const m = await cdp.eval(`(async () => {
        const pane = document.getElementById('aux-pane');
        pane.style.width = '${w}px';
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const scroll = pane.querySelector('.om-ctx-scroll');
        const split = pane.querySelector('.om-split');
        const row4 = pane.querySelector('.om-ctx-row-4');
        const beam = pane.querySelector('.om-beam');
        const splitCols = split ? getComputedStyle(split).gridTemplateColumns.trim().split(/\\s+/).length : 0;
        const row4Cols = row4 ? getComputedStyle(row4).gridTemplateColumns.trim().split(/\\s+/).length : 0;
        const beamCols = beam ? getComputedStyle(beam).gridTemplateColumns.trim().split(/\\s+/).length : 0;
        return {
          viewportW: window.innerWidth,
          paneW: pane.clientWidth,
          scrollW: scroll.scrollWidth,
          clientW: scroll.clientWidth,
          splitCols,
          row4Cols,
          beamCols
        };
      })()`);

      assert.ok(m.viewportW >= 1200, `必须保持大屏视口验证容器查询独立于视口宽度 (vw=${m.viewportW})`);
      assert.ok(m.scrollW <= m.clientW + 2, `宽 ${w}px 下不得产生横向溢出 (scrollW=${m.scrollW}, clientW=${m.clientW})`);
      if (w <= 780) {
        assert.equal(m.splitCols, 1, `大屏下宽 ${w}px 辅助栏分栏必须经 @container deck 退化为单列`);
        assert.equal(m.row4Cols, 1, `大屏下宽 ${w}px 辅助栏事件/文件行必须经 @container deck 退化为单列`);
      } else {
        assert.equal(m.splitCols, 2, `宽 ${w}px 辅助栏分栏必须恢复双列排版`);
        assert.equal(m.row4Cols, 2, `宽 ${w}px 辅助栏事件/文件行必须恢复双列排版`);
      }
      if (w <= 380) {
        assert.equal(m.beamCols, 1, `极窄 320px 辅助栏 Beam 顶栏必须退化为单列防挤压`);
      }
    }

    // 真实键盘事件步进 + 重绘后焦点/光标保持实测（命令过滤框连续输入 + Escape 清空 + 分段器连续 ArrowRight 不掉焦）
    const kbd = await cdp.eval(`(() => {
      const chart = document.querySelector('[data-om-ctx-timeline-chart="true"]');
      const detail = document.querySelector('[data-om-step-detail="true"]');
      const before = detail.getAttribute('data-selected-step');
      chart.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
      const afterLeft = detail.getAttribute('data-selected-step');
      chart.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }));
      const afterHome = detail.getAttribute('data-selected-step');
      chart.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }));
      const afterEnd = detail.getAttribute('data-selected-step');

      // 0) Shift+ArrowLeft 键盘区间框选（从 step 9 扩选到 step 5）与 Escape 复位单点
      chart.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', shiftKey: true, bubbles: true, cancelable: true }));
      const rangeCountAfterShift = document.querySelectorAll('[data-om-timeline-bar][aria-pressed="true"]').length;
      const rangeTextAfterShift = (document.querySelector('.om-range')?.textContent || '').trim();
      chart.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      const rangeCountAfterEsc = document.querySelectorAll('[data-om-timeline-bar][aria-pressed="true"]').length;
      const rangeTextAfterEsc = (document.querySelector('.om-range')?.textContent || '').trim();

      // 1) 命令过滤框输入触发 renderAll() 后不得丢焦、光标不跳回开头
      const cmdInp1 = document.querySelector('[data-om-ctx-cmd-search="true"]');
      cmdInp1.focus();
      cmdInp1.value = 'git';
      cmdInp1.setSelectionRange(3, 3);
      cmdInp1.dispatchEvent(new Event('input', { bubbles: true }));
      const activeAfterInput = document.activeElement;
      const cmdFocusKept = Boolean(activeAfterInput && activeAfterInput.getAttribute('data-om-ctx-cmd-search') === 'true');
      const cmdValAfterInput = activeAfterInput ? activeAfterInput.value : '';
      const cmdCaretAfterInput = activeAfterInput ? activeAfterInput.selectionStart : -1;

      // Escape 清空后焦点仍留在搜索框
      activeAfterInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      const activeAfterEsc = document.activeElement;
      const cmdFocusKeptAfterEsc = Boolean(activeAfterEsc && activeAfterEsc.getAttribute('data-om-ctx-cmd-search') === 'true');
      const cmdValAfterEsc = activeAfterEsc ? activeAfterEsc.value : 'ERR';

      // 2) 分段器连续按两次 ArrowRight（tokens -> duration -> tps），验证重绘后焦点丝滑跟随
      const segStart = document.querySelector('[data-om-seg-group="timeline-value"][data-om-seg-val="tokens"]');
      segStart.focus();
      segStart.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
      const segAfter1 = document.activeElement;
      const segVal1 = segAfter1 ? segAfter1.getAttribute('data-om-seg-val') : null;
      const segPressed1 = segAfter1 ? segAfter1.getAttribute('aria-pressed') : null;
      segAfter1.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
      const segAfter2 = document.activeElement;
      const segVal2 = segAfter2 ? segAfter2.getAttribute('data-om-seg-val') : null;
      const segPressed2 = segAfter2 ? segAfter2.getAttribute('aria-pressed') : null;

      // 3) 上下文浏览器分类树节点 ArrowDown 漫游 + 点击展开触发 renderAll() 后焦点精准留在同一节点
      const firstTreeHdr = document.querySelector('[data-om-tree-key]');
      firstTreeHdr.focus();
      firstTreeHdr.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
      const secondTreeHdr = document.activeElement;
      const movedTreeKey = secondTreeHdr ? secondTreeHdr.getAttribute('data-om-tree-key') : null;
      const treeMoved = Boolean(movedTreeKey && movedTreeKey !== firstTreeHdr.getAttribute('data-om-tree-key'));
      secondTreeHdr.click();
      const afterExpandEl = document.activeElement;
      const treeFocusKeptAfterExpand = Boolean(afterExpandEl && afterExpandEl.getAttribute('data-om-tree-key') === movedTreeKey);
      const treeExpandedAfterClick = afterExpandEl ? afterExpandEl.getAttribute('aria-expanded') : null;

      return {
        before, afterLeft, afterHome, afterEnd,
        rangeCountAfterShift, rangeHasSummaryAfterShift: Boolean(rangeTextAfterShift),
        rangeCountAfterEsc, rangeTextAfterEsc,
        cmdFocusKept, cmdValAfterInput, cmdCaretAfterInput,
        cmdFocusKeptAfterEsc, cmdValAfterEsc,
        segVal1, segPressed1, segVal2, segPressed2,
        treeMoved, treeFocusKeptAfterExpand, treeExpandedAfterClick
      };
    })()`);
    assert.deepEqual(kbd, {
      before: '9',
      afterLeft: '5',
      afterHome: '2',
      afterEnd: '9',
      rangeCountAfterShift: 2,
      rangeHasSummaryAfterShift: true,
      rangeCountAfterEsc: 1,
      rangeTextAfterEsc: '',
      cmdFocusKept: true,
      cmdValAfterInput: 'git',
      cmdCaretAfterInput: 3,
      cmdFocusKeptAfterEsc: true,
      cmdValAfterEsc: '',
      segVal1: 'duration',
      segPressed1: 'true',
      segVal2: 'tps',
      segPressed2: 'true',
      treeMoved: true,
      treeFocusKeptAfterExpand: true,
      treeExpandedAfterClick: 'true'
    });
  } finally {
    cleanup();
  }
});

test('4.2 真实 Chromium: 设置页极矮视口单滚动条 ResizeObserver 动态防重与品牌文字/Webhook 实时反馈闭环', async (t) => {
  const html = `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8" />
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; width: 1280px; height: 520px; background: #141416; color: #ececef; overflow: hidden; }
  #modal { width: 960px; height: 480px; display: flex; flex-direction: column; overflow: hidden; background: #181818; }
  #split { display: flex; flex: 1 1 0%; min-height: 0; overflow: hidden; }
  #sidebar { width: 210px; overflow-y: auto; border-right: 1px solid #2e2e32; padding: 8px; }
  #right-wrap { flex: 1 1 0%; min-height: 0; position: relative; display: flex; flex-direction: column; overflow-y: auto; }
  #right-pane { flex: 1 1 0%; min-height: 0; position: relative; display: flex; flex-direction: column; overflow-y: auto; }
  #left-sb { position: fixed; left: 198px; top: 10px; width: 6px; height: 220px; }
  #right-sb-portal { position: fixed; left: 948px; top: 10px; width: 6px; height: 220px; }
</style>
<script src="/context-settings-ui.js"></script>
<script src="/host-settings.js"></script>
</head><body>
  <div id="modal" role="dialog" aria-label="Settings" data-ag-cm-host-open="true">
    <div id="split" data-ag-cm-split-row="true">
      <div id="sidebar" data-testid="settings-sidebar">
        <button id="nav-general" type="button" data-testid="settings-nav-item-General">General</button>
      </div>
      <div id="right-wrap" data-ag-cm-pane-ancestor="true">
        <div id="right-pane" data-ag-cm-right-pane="true">
          <div data-radix-scroll-area-viewport="true" id="radix-vp" style="overflow-y:auto;height:100%;">
            <div id="ag-cm-host-settings-page" data-native-scrollbar="true"></div>
          </div>
          <div id="inner-radix-sb" data-radix-scroll-area-scrollbar="true" style="position:absolute;right:2px;top:8px;width:6px;height:180px;"></div>
        </div>
      </div>
    </div>
  </div>
  <div id="left-sb" data-testid="overlay-scrollbar"></div>
  <div id="right-sb-portal" data-radix-scroll-area-scrollbar="true"></div>
  <script>
    const host = document.getElementById('ag-cm-host-settings-page');
    host.innerHTML = buildNativeSettingsPageHtml() + buildHostAccountsPageHtml();
    initContextSettingsUI(host, {
      onChange(k, v) {
        if (k === 'brandTitle') {
          window.__lastBrand = v;
          renderContextSettingsUI(host, { settings: { brandTitle: v, showComposerBar: false, showTurnFooter: false, autoCompactEnabled: false }, status: {} });
        }
      }
    });
    renderContextSettingsUI(host, {
      settings: { brandTitle: 'english', showComposerBar: false, showTurnFooter: false, autoCompactEnabled: false },
      status: { clientLangPendingRestart: true }
    });
    initHostAccountsPage(host, {});
    renderHostAccountsPage(host, {
      accounts: [],
      autoQuotaRefreshEnabled: false,
      webhookNotification: { enabled: false, provider: 'generic', url: '' },
      webhookTestState: { busy: false, tone: 'idle', text: '' }
    });
  </script>
</body></html>`;

  const session = await launchChromiumPage(html);
  if (!session) {
    t.skip('未检测到本机 Chrome/Edge 可执行文件');
    return;
  }
  const { cdp, cleanup } = session;
  try {
    const res = await cdp.eval(`(() => {
      const host = document.getElementById('ag-cm-host-settings-page');
      const brandBtnBefore = host.querySelector('#ag-ns-btn-brand-restart-client').hidden;
      const clientLangRestartHidden = host.querySelector('#ag-ns-btn-client-lang-restart-client').hidden;
      const barFontDisabled = host.querySelector('#ag-ns-row-bar-font-scale').classList.contains('is-sub-disabled');
      const autoCompactInpDisabled = host.querySelector('#ag-ns-inp-autoCompactThreshold').disabled;

      // 切换品牌文字后，就近重启按钮立刻显现；同时验证分段器支持 WAI-ARIA ArrowRight/Home 键盘切换
      const brandEnglishBtn = host.querySelector('[data-ag-ns-seg="brandTitle"] button[data-val="english"]');
      brandEnglishBtn.focus();
      brandEnglishBtn.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
      const brandAfterArrow = window.__lastBrand || null;
      const brandBtnAfter = host.querySelector('#ag-ns-btn-brand-restart-client').hidden;

      // 账号页每轮统计从属禁用、Webhook 初始禁用提示与输入后解锁
      const perTurnSubDisabled = host.querySelector('#ag-ac-row-perTurnQuotaStatsEnabled').classList.contains('is-sub-disabled');
      const whSaveBtn = host.querySelector('#ag-ns-btn-save-webhook');
      const whTestBtn = host.querySelector('#ag-ns-btn-test-webhook');
      const whInitSaveDisabled = whSaveBtn.disabled;
      const whInitSaveHint = Boolean(whSaveBtn.getAttribute('data-disabled-hint'));
      const whInitTestDisabled = whTestBtn.disabled;

      const whUrl = host.querySelector('#ag-ns-inp-webhookUrl');
      whUrl.value = 'https://hooks.example.com/notify';
      whUrl.dispatchEvent(new Event('input', { bubbles: true }));
      const whAfterInputSaveDisabled = whSaveBtn.disabled;
      const whAfterInputTestDisabled = whTestBtn.disabled;

      // 代理地址空值禁用提示 -> 输入解禁；安装路径草稿变化实时点亮保存按钮
      const proxyTestBtn = host.querySelector('#ag-ns-btn-test-proxy');
      const proxyApplyBtn = host.querySelector('#ag-ns-btn-apply-proxy');
      const proxyEmptyDisabled = proxyTestBtn.disabled && proxyApplyBtn.disabled;
      const proxyEmptyHasHint = Boolean(proxyTestBtn.getAttribute('data-disabled-hint'));
      const proxyInp = host.querySelector('#ag-ns-input-proxyUrl');
      proxyInp.value = 'http://127.0.0.1:7897';
      proxyInp.dispatchEvent(new Event('input', { bubbles: true }));
      const proxyAfterInputEnabled = !proxyTestBtn.disabled && !proxyApplyBtn.disabled;

      const saveInstallBtn = host.querySelector('#ag-ns-btn-save-install-path');
      const installInitDisabled = saveInstallBtn.disabled && Boolean(saveInstallBtn.getAttribute('data-disabled-hint'));
      const installInp = host.querySelector('#ag-ns-input-hostInstallPath');
      installInp.value = 'D:/CustomAntigravity/resources/app.asar';
      installInp.dispatchEvent(new Event('input', { bubbles: true }));
      const installAfterInputEnabled = !saveInstallBtn.disabled;

      // 账号页搜索框 Escape 一键清空 + 视图切换 ArrowRight 键盘切到卡片视图
      const acSearch = host.querySelector('#ag-ac-search');
      acSearch.value = 'ultra';
      acSearch.dispatchEvent(new Event('input', { bubbles: true }));
      acSearch.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      const acSearchClearedByEsc = acSearch.value === '';

      const listViewBtn = host.querySelector('#ag-ac-view-toggle button[data-ac-view="list"]');
      listViewBtn.focus();
      listViewBtn.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
      const cardsViewBtn = host.querySelector('#ag-ac-view-toggle button[data-ac-view="cards"]');
      const acViewSwitchedToCards = cardsViewBtn.getAttribute('aria-checked') === 'true';

      return {
        brandBtnBefore,
        brandAfterArrow,
        brandBtnAfter,
        clientLangRestartHidden,
        barFontDisabled,
        autoCompactInpDisabled,
        perTurnSubDisabled,
        whInitSaveDisabled,
        whInitSaveHint,
        whInitTestDisabled,
        whAfterInputSaveDisabled,
        whAfterInputTestDisabled,
        proxyEmptyDisabled,
        proxyEmptyHasHint,
        proxyAfterInputEnabled,
        installInitDisabled,
        installAfterInputEnabled,
        acSearchClearedByEsc,
        acViewSwitchedToCards
      };
    })()`);

    assert.equal(res.brandBtnBefore, true, '初始未改品牌文字时重启按钮应隐藏');
    assert.equal(res.brandAfterArrow, 'hidden', '在分段器上按 ArrowRight 必须直接切换到下一选项 hidden');
    assert.equal(res.brandBtnAfter, false, '切换品牌文字后就近重启客户端按钮必须立即显现');
    assert.equal(res.clientLangRestartHidden, false, '客户端语言待重启态时就近重启按钮必须显现');
    assert.equal(res.barFontDisabled, true, '底栏与回复尾标同关时字号行必须置灰禁用');
    assert.equal(res.autoCompactInpDisabled, true, '自动压缩关闭时阈值输入框必须禁用');
    assert.equal(res.perTurnSubDisabled, true, '自动查询关闭时账号页每轮统计必须带标准 is-sub-disabled 类');
    assert.equal(res.whInitSaveDisabled, true, 'Webhook 无变更时保存按钮应置灰');
    assert.equal(res.whInitSaveHint, true, 'Webhook 禁用保存按钮必须提供 data-disabled-hint');
    assert.equal(res.whInitTestDisabled, true, 'Webhook 空 URL 时测试按钮必须禁用');
    assert.equal(res.whAfterInputSaveDisabled, false, '输入 URL 标脏后保存按钮必须立即点亮可用');
    assert.equal(res.whAfterInputTestDisabled, false, '输入非空 URL 后测试按钮必须立即可用');
    assert.equal(res.proxyEmptyDisabled, true, '代理地址为空时测试与应用按钮必须禁用');
    assert.equal(res.proxyEmptyHasHint, true, '代理禁用按钮必须提供 data-disabled-hint');
    assert.equal(res.proxyAfterInputEnabled, true, '输入代理地址后测试与应用按钮必须实时启用');
    assert.equal(res.installInitDisabled, true, '宿主路径无草稿变更时保存按钮必须禁用并附原因提示');
    assert.equal(res.installAfterInputEnabled, true, '输入自定义宿主路径后保存按钮必须实时启用');
    assert.equal(res.acSearchClearedByEsc, true, '账号页搜索框按 Escape 必须一键清空');
    assert.equal(res.acViewSwitchedToCards, true, '账号页视图切换按 ArrowRight 必须切至卡片视图并同步 aria-checked');
  } finally {
    cleanup();
  }
});

test('4.3 真实 Chromium: 宿主设置弹窗动态缩放后 ResizeObserver 自动压制新挂右栏悬浮滚动条且绝不触碰左栏', async (t) => {
  const html = `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8" />
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; width: 1280px; height: 700px; background: #141416; color: #ececef; overflow: hidden; }
  .settings-modal { width: 960px; height: 600px; display: flex; background: #181818; position: relative; }
  .split-row { display: flex; width: 100%; height: 100%; min-height: 0; }
  [data-testid="settings-sidebar"] { width: 210px; flex: 0 0 210px; height: 100%; overflow-y: auto; border-right: 1px solid #333; }
  .right-mid { flex: 1 1 0%; min-width: 0; min-height: 0; display: flex; overflow-y: auto; }
  .right-pane { flex: 1 1 0%; min-width: 0; min-height: 0; position: relative; overflow-y: auto; }
  #left-sb { position: fixed; left: 196px; top: 20px; width: 6px; height: 260px; background: #888; }
</style>
<script src="/context-settings-ui.js"></script>
<script src="/host-settings.js"></script>
</head><body>
  <div class="settings-modal" id="host-modal" role="dialog" aria-label="Settings">
    <div class="split-row" id="host-split">
      <div data-testid="settings-sidebar">
        <div id="nav-list">
          <button type="button" data-testid="settings-nav-item-General">General</button>
          <button type="button" data-testid="settings-nav-item-Browser">Browser</button>
        </div>
      </div>
      <div class="right-mid" id="right-mid">
        <div class="right-pane" id="right-pane">
          <div id="native-general" style="height:1400px;">General content</div>
        </div>
      </div>
    </div>
  </div>
  <div id="left-sb" data-testid="overlay-scrollbar"></div>
  <script>
    window.__ctrl = createHostSettingsController({
      document,
      window,
      t: (k) => k,
      getLang: () => 'zh-CN'
    });
    window.__ctrl.syncModalMount();
    window.__ctrl.activateHostPage({ page: 'settings' });
  </script>
</body></html>`;

  const session = await launchChromiumPage(html);
  if (!session) {
    t.skip('未检测到本机 Chrome/Edge 可执行文件');
    return;
  }
  const { cdp, cleanup } = session;
  try {
    const out = await cdp.eval(`(async () => {
      const modal = document.getElementById('host-modal');
      const rightMid = document.getElementById('right-mid');
      const rpRect = rightMid.getBoundingClientRect();

      // 模拟宿主在用户缩小窗口高度后动态往 body 上新挂一条落在右栏区域的 Radix 悬浮滚动条
      const lateSb = document.createElement('div');
      lateSb.id = 'late-right-radix-sb';
      lateSb.setAttribute('data-radix-scroll-area-scrollbar', 'true');
      lateSb.style.cssText = 'position:fixed;left:' + Math.round(rpRect.right - 8) + 'px;top:24px;width:6px;height:200px;background:#aaa;';
      document.body.appendChild(lateSb);

      // 触发弹窗高度变化，驱动 ResizeObserver 自动清扫
      modal.style.height = '440px';
      await new Promise((r) => setTimeout(r, 220));

      return {
        diag: window.__ctrl.getLastMountDiagnostic(),
        state: window.__ctrl.getStateForTest(),
        rpRect: { left: rpRect.left, right: rpRect.right, width: rpRect.width, height: rpRect.height },
        lateSuppressedAttr: lateSb.getAttribute('data-ag-cm-overlay-sb-suppressed'),
        lateDisplay: getComputedStyle(lateSb).display,
        leftSuppressedAttr: document.getElementById('left-sb').getAttribute('data-ag-cm-overlay-sb-suppressed'),
        leftDisplay: getComputedStyle(document.getElementById('left-sb')).display,
        midRightPaneAttr: rightMid.getAttribute('data-ag-cm-right-pane'),
        midOverflowY: getComputedStyle(rightMid).overflowY,
        pageOverflowY: getComputedStyle(document.getElementById('ag-cm-host-settings-page')).overflowY
      };
    })()`);

    assert.equal(out.lateSuppressedAttr, 'true', `缩放后动态挂载到 body 右栏区域的宿主滚动条必须被自动压制: ${JSON.stringify(out)}`);
    assert.equal(out.lateDisplay, 'none', '被压制的右栏悬浮滚动条计算样式 display 必须为 none');
    assert.equal(out.leftSuppressedAttr, null, '左侧导航栏滚动条绝不得被误压制');
    assert.notEqual(out.leftDisplay, 'none', '左侧导航栏滚动条必须保持可见');
    assert.equal(out.midRightPaneAttr, 'true', '右栏宿主容器必须标记 data-ag-cm-right-pane');
    assert.equal(out.midOverflowY, 'hidden', '右栏宿主容器 overflow-y 必须被压平为 hidden');
    assert.equal(out.pageOverflowY, 'auto', '外层插件设置页必须保持唯一 overflow-y: auto 滚动视口');
  } finally {
    cleanup();
  }
});

test('4.4 真实 Chromium: Full Studio 12 卡全屏 Alt+方向键轮换、可排序表头 Enter 键盘排序与 320px/640px/1180px 零溢出自适应', async (t) => {
  const html = `<!DOCTYPE html>
<html lang="zh-CN" class="dark"><head><meta charset="utf-8" />
<link rel="stylesheet" href="/styles.css" />
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; width: 1400px; height: 900px; background: #14171c; color: #ececef; overflow: hidden; }
  #panel { width: 1180px; height: 860px; overflow-y: auto; overflow-x: hidden; position: relative; }
  #pane-ctx-session { width: 100%; min-height: 100%; }
</style>
<script src="/core.js"></script>
<script src="/full-session-panel.js"></script>
</head><body>
  <div id="panel" data-display-mode="full">
    <div id="pane-ctx-session">
      <div id="fsp-root" class="fsp-root">
        <div id="fsp-topchrome" class="fsp-topchrome">
          <div id="fsp-pbar" class="fsp-pbar"></div>
          <div id="fsp-guide" class="fsp-guide fsp-hide"></div>
          <div id="fsp-fb" class="fsp-fb">
            <div id="fsp-qbox" class="fsp-qbox">
              <input id="fsp-q" class="fsp-q" type="search" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="fsp-qpop" />
              <button id="fsp-qclear" class="fsp-qclear" type="button" aria-label="Reset">×</button>
            </div>
            <div class="fsp-scopes"></div>
            <span class="fsp-cnt"></span>
          </div>
          <div id="fsp-fsbar" class="fsp-fsbar"></div>
          <div id="fsp-fbar" class="fsp-fbar"></div>
        </div>
        <div id="fsp-stage" class="fsp-stage">
          <div id="fsp-grid" class="fsp-grid"></div>
        </div>
        <aside id="fsp-drawer" class="fsp-drawer">
          <div class="fsp-dh"></div>
          <div class="fsp-dmode"></div>
          <div class="fsp-dcrumb"></div>
          <div class="fsp-db"></div>
        </aside>
        <div id="fsp-custpop" class="fsp-custpop"></div>
        <div id="fsp-qpop" class="fsp-qpop"></div>
        <div id="fsp-tip" class="fsp-tip"></div>
      </div>
    </div>
  </div>
  <script>
    const fsp = window.__AGFullSessionPanel;
    const now = Date.now();
    const ctrl = fsp.createFullSessionPanelController({
      getShadowRoot: () => document,
      getPanelEl: () => document.getElementById('panel'),
      getHostEl: () => document.getElementById('panel'),
      t: (k) => k,
      getLang: () => 'zh-CN'
    });
    ctrl.mount();
    ctrl.updateData({
      scan: {
        session: {
          id: 'fsp-kbd-bench',
          title: 'FSP Keyboard Bench',
          model: 'gemini-2.5-pro',
          contextUsed: 92000,
          contextLimit: 200000,
          requests: [
            { stepIndex: 2, turnIndex: 1, timestamp: now - 30000, model: 'gemini-2.5-pro', inputTokens: 20000, cacheReadTokens: 12000, outputTokens: 1200, thinkingTokens: 300, durationSec: 4.5, ttftSec: 0.7 },
            { stepIndex: 4, turnIndex: 2, timestamp: now - 18000, model: 'gemini-2.5-pro', inputTokens: 36000, cacheReadTokens: 40000, outputTokens: 2100, thinkingTokens: 500, durationSec: 8.2, ttftSec: 0.9 },
            { stepIndex: 6, turnIndex: 3, timestamp: now - 6000, model: 'gemini-2.5-pro', inputTokens: 28000, cacheReadTokens: 64000, outputTokens: 1800, thinkingTokens: 400, durationSec: 6.1, ttftSec: 0.8 }
          ]
        }
      }
    });
    window.__fspCtrl = ctrl;
  </script>
</body></html>`;

  const session = await launchChromiumPage(html);
  if (!session) {
    t.skip('未检测到本机 Chrome/Edge 可执行文件');
    return;
  }
  const { cdp, cleanup } = session;
  try {
    const res = await cdp.eval(`(async () => {
      const panel = document.getElementById('panel');
      const widthChecks = [];
      for (const w of [320, 640, 1180]) {
        panel.style.width = w + 'px';
        await new Promise((r) => setTimeout(r, 120));
        const stage = document.getElementById('fsp-stage');
        const cards = Array.from(document.querySelectorAll('#fsp-grid .fsp-card')).filter((c) => !c.hidden);
        const stageRect = stage.getBoundingClientRect();
        let maxOverflow = 0;
        for (const c of cards) {
          const r = c.getBoundingClientRect();
          const ov = r.right - stageRect.right;
          if (ov > maxOverflow) maxOverflow = ov;
        }
        widthChecks.push({ w, cardCount: cards.length, maxOverflow: Math.round(maxOverflow) });
      }

      // 进入全屏单卡模式并用 Alt+ArrowRight / Alt+ArrowLeft 切换全屏卡
      const reqCardHdr = document.querySelector('.fsp-card[data-fsp-id="request-cost"] .fsp-h');
      reqCardHdr.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 60));
      const fsInit = document.querySelector('#fsp-fsbar .fsp-fspill.fsp-on')?.getAttribute('data-fsp-fsgo') || null;
      const fsInitAria = document.querySelector('#fsp-fsbar .fsp-fspill.fsp-on')?.getAttribute('aria-pressed') || null;

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', altKey: true, bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 60));
      const fsAfterRight = document.querySelector('#fsp-fsbar .fsp-fspill.fsp-on')?.getAttribute('data-fsp-fsgo') || null;

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', altKey: true, bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 60));
      const fsAfterLeft = document.querySelector('#fsp-fsbar .fsp-fspill.fsp-on')?.getAttribute('data-fsp-fsgo') || null;

      // 在 request-cost 表格表头上按 Enter 触发键盘排序并验证 aria-sort 更新
      const sortTh = document.querySelector('th[data-fsp-sort]');
      const sortTabIdx = sortTh ? sortTh.getAttribute('tabindex') : null;
      const sortBefore = sortTh ? sortTh.getAttribute('aria-sort') : null;
      const sortKey = sortTh ? sortTh.getAttribute('data-fsp-sort') : null;
      if (sortTh) {
        sortTh.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        await new Promise((r) => setTimeout(r, 60));
      }
      const sortThAfter = sortKey ? document.querySelector('th[data-fsp-sort="' + sortKey + '"]') : null;
      const sortAfter = sortThAfter ? sortThAfter.getAttribute('aria-sort') : null;

      // 在表格可点击行上按 Enter 打开详情抽屉，并验证面包屑与关闭按钮无障碍属性
      const firstRow = document.querySelector('tr[data-fsp-f]');
      const rowTabIdx = firstRow ? firstRow.getAttribute('tabindex') : null;
      if (firstRow) {
        firstRow.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        await new Promise((r) => setTimeout(r, 60));
      }
      const drawerOpen = document.getElementById('fsp-drawer')?.classList?.contains('fsp-on') || false;
      const crumbRole = document.querySelector('#fsp-drawer .fsp-dc')?.getAttribute('role') || null;
      const closeAria = document.querySelector('#fsp-drawer button[data-fsp-fb="close"]')?.getAttribute('aria-label') || null;

      // 退出全屏回到总览，验证进出单卡全屏焦点闭环、KPI 指标格 role="button" + ArrowRight 键盘焦点漫游，以及卡片头 .fsp-tabs 键盘切换保焦
      document.querySelector('#fsp-drawer button[data-fsp-fb="close"]')?.click();
      const fsExitBtn = document.querySelector('.fsp-card.fsp-fs .fsp-fsbtn');
      if (fsExitBtn) {
        fsExitBtn.focus();
        fsExitBtn.click();
      }
      await new Promise((r) => setTimeout(r, 80));
      const focusAfterExitFs = document.activeElement?.getAttribute?.('data-fsp-fs') || null;
      const kpi0 = document.querySelector('.fsp-k > div[data-fsp-kp="0"]');
      const kpi0Role = kpi0 ? kpi0.getAttribute('role') : null;
      let kpiMovedTo = null;
      if (kpi0) {
        kpi0.focus();
        kpi0.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
        kpiMovedTo = document.activeElement?.getAttribute?.('data-fsp-kp') || null;
      }
      const firstTab = document.querySelector('.fsp-tabs [role="tab"]');
      const tabListRole = firstTab?.closest?.('.fsp-tabs')?.getAttribute?.('role') || null;
      let tabFocusPreserved = false;
      if (firstTab) {
        firstTab.focus();
        firstTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
        await new Promise((r) => setTimeout(r, 60));
        tabFocusPreserved = Boolean(
          document.activeElement?.getAttribute?.('role') === 'tab'
          && document.activeElement?.getAttribute?.('aria-selected') === 'true'
        );
      }

      // 验证 #fsp-q WAI-ARIA 1.2 Combobox：聚焦展开同步 aria-expanded + aria-activedescendant，IME 拼字期 Enter 不误提交，Esc 关闭，ArrowDown 复开，Tab 收起
      const qInp = document.getElementById('fsp-q');
      let qExpOpen = null;
      let qDescOpen = null;
      let qImeSafe = false;
      let qExpClosed = null;
      let qDescClosed = 'unset';
      let qExpReopened = null;
      let qExpAfterTab = null;
      if (qInp) {
        qInp.focus();
        qInp.dispatchEvent(new Event('focus', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 50));
        qExpOpen = qInp.getAttribute('aria-expanded');
        qDescOpen = qInp.getAttribute('aria-activedescendant');
        qInp.dispatchEvent(new Event('compositionstart', { bubbles: true }));
        qInp.value = 'ceshi';
        qInp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        qImeSafe = qInp.value === 'ceshi' && qInp.getAttribute('aria-expanded') === 'true';
        qInp.value = '';
        qInp.dispatchEvent(new Event('compositionend', { bubbles: true }));
        qInp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        await new Promise((r) => setTimeout(r, 50));
        qExpClosed = qInp.getAttribute('aria-expanded');
        qDescClosed = qInp.getAttribute('aria-activedescendant');
        qInp.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
        await new Promise((r) => setTimeout(r, 50));
        qExpReopened = qInp.getAttribute('aria-expanded');
        qInp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
        await new Promise((r) => setTimeout(r, 50));
        qExpAfterTab = qInp.getAttribute('aria-expanded');
      }

      // 验证 #fsp-custpop 开关卡片重绘后精准保焦不掉回 body，Esc 归还给 .fsp-cbtn
      let custFocusPreserved = false;
      let custEscReturned = false;
      const cbtn = document.querySelector('#fsp-pbar .fsp-cbtn');
      if (cbtn) {
        cbtn.click();
        await new Promise((r) => setTimeout(r, 50));
        const tog = document.querySelector('#fsp-custpop .fsp-ctoggle[data-fsp-ctog="agent-collab"]');
        if (tog) {
          tog.focus();
          tog.click();
          await new Promise((r) => setTimeout(r, 50));
          custFocusPreserved = document.activeElement?.getAttribute?.('data-fsp-ctog') === 'agent-collab';
        }
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        await new Promise((r) => setTimeout(r, 50));
        custEscReturned = Boolean(document.activeElement?.classList?.contains?.('fsp-cbtn'));
      }

      // 验证向下滚动后，滚出视口上方的 Canvas（rect.bottom < 0）被真实裁剪而非逃逸裁剪空转
      const panelEl = document.getElementById('panel');
      let scrollCullInfo = null;
      if (panelEl && window.__fspCtrl) {
        panelEl.style.height = '420px';
        panelEl.style.maxHeight = '420px';
        panelEl.style.overflowY = 'auto';
        window.__fspCtrl.layout(true);
        await new Promise((r) => setTimeout(r, 90));
        const totalCanvases = document.querySelectorAll('#fsp-root canvas[data-fsp-v]').length;
        panelEl.scrollTop = Math.max(600, panelEl.scrollHeight - panelEl.clientHeight);
        panelEl.dispatchEvent(new Event('scroll'));
        await new Promise((r) => setTimeout(r, 120));
        const stScrolled = window.__fspCtrl.getState();
        const pRect = panelEl.getBoundingClientRect();
        const visTop = Math.max(0, pRect.top);
        const aboveCount = Array.from(document.querySelectorAll('#fsp-root canvas[data-fsp-v]')).filter((cv) => {
          const r = cv.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && r.bottom < (visTop - 48);
        }).length;
        scrollCullInfo = {
          totalCanvases,
          aboveCount,
          viewportCount: stScrolled.lastViewportCanvasCount,
          culledCount: stScrolled.lastCulledCanvasCount
        };
        panelEl.scrollTop = 0;
      }

      // 实测抽屉在 1200px 宽屏停靠 (fsp-dock) -> 实时缩窄到 360px 切浮层 (fsp-float 且宽度不溢出) -> 拉回 1200px 恢复停靠
      let drawerResizeCheck = null;
      if (panelEl && window.__fspCtrl) {
        panelEl.style.width = '1200px';
        window.__fspCtrl.layout(false);
        await new Promise((r) => setTimeout(r, 40));
        window.__fspCtrl.applyAction('req:1', { fromDrawer: false, openDrawer: true });
        await new Promise((r) => setTimeout(r, 40));
        const drEl = document.querySelector('#fsp-drawer');
        const wideDock = Boolean(drEl?.classList?.contains('fsp-dock'));
        panelEl.style.width = '360px';
        window.__fspCtrl.layout(false);
        await new Promise((r) => setTimeout(r, 40));
        const narrowFloat = Boolean(drEl?.classList?.contains('fsp-float') && !drEl?.classList?.contains('fsp-dock'));
        const narrowDrWidth = Math.round(drEl?.getBoundingClientRect?.().width || 0);
        panelEl.style.width = '1200px';
        window.__fspCtrl.layout(false);
        await new Promise((r) => setTimeout(r, 40));
        const restoredDock = Boolean(drEl?.classList?.contains('fsp-dock') && !drEl?.classList?.contains('fsp-float'));
        window.__fspCtrl.consumeEscape({});
        drawerResizeCheck = { wideDock, narrowFloat, narrowDrWidth, restoredDock };
      }

      // 实测搜索弹层 #fsp-qpop 在 1180px 展开后缩窄至 340px 时自动钳制宽度不溢出右边界
      let qpopResizeCheck = null;
      if (panelEl && window.__fspCtrl) {
        panelEl.style.width = '1180px';
        window.__fspCtrl.layout(false);
        const qInputEl = document.getElementById('fsp-q');
        const qPopEl = document.getElementById('fsp-qpop');
        if (qInputEl && qPopEl) {
          qInputEl.focus();
          window.__fspCtrl.renderSearchPop(true);
          await new Promise((r) => setTimeout(r, 30));
          const wideQPopW = Math.round(qPopEl.getBoundingClientRect().width);
          panelEl.style.width = '340px';
          window.__fspCtrl.layout(false);
          await new Promise((r) => setTimeout(r, 40));
          const pRectNow = panelEl.getBoundingClientRect();
          const qRectNow = qPopEl.getBoundingClientRect();
          qpopResizeCheck = {
            wideQPopW,
            narrowQPopW: Math.round(qRectNow.width),
            overflowPx: Math.round(qRectNow.right - pRectNow.right)
          };
          window.__fspCtrl.consumeEscape({});
          panelEl.style.width = '1180px';
          window.__fspCtrl.layout(false);
        }
      }

      return { widthChecks, fsInit, fsInitAria, fsAfterRight, fsAfterLeft, sortTabIdx, sortBefore, sortAfter, rowTabIdx, drawerOpen, crumbRole, closeAria, focusAfterExitFs, kpi0Role, kpiMovedTo, tabListRole, tabFocusPreserved, qExpOpen, qDescOpen, qImeSafe, qExpClosed, qDescClosed, qExpReopened, qExpAfterTab, custFocusPreserved, custEscReturned, scrollCullInfo, drawerResizeCheck, qpopResizeCheck };
    })()`);

    for (const chk of res.widthChecks) {
      assert.ok(chk.cardCount >= 4, `宽度 ${chk.w}px 必须渲染出可见卡片`);
      assert.ok(chk.maxOverflow <= 2, `宽度 ${chk.w}px 卡片不得向右溢出 stage: maxOverflow=${chk.maxOverflow}px`);
    }
    assert.equal(res.fsInit, 'request-cost', '双击标题必须进入 request-cost 单卡全屏');
    assert.equal(res.fsInitAria, 'true', '全屏激活药丸必须设置 aria-pressed="true"');
    assert.notEqual(res.fsAfterRight, res.fsInit, 'Alt+ArrowRight 必须切换到下一张全屏卡');
    assert.equal(res.fsAfterLeft, res.fsInit, 'Alt+ArrowLeft 必须切回原全屏卡');
    assert.equal(res.sortTabIdx, '0', '可排序表头必须可键盘聚焦 tabindex="0"');
    assert.notEqual(res.sortAfter, res.sortBefore, `表头按 Enter 必须切换 aria-sort 状态 (before=${res.sortBefore}, after=${res.sortAfter})`);
    assert.equal(res.rowTabIdx, '0', '可交互表格行必须具备 tabindex="0"');
    assert.equal(res.drawerOpen, true, '聚焦表格行按 Enter 必须直接打开详情抽屉');
    assert.equal(res.crumbRole, 'button', '抽屉面包屑必须具备 role="button"');
    assert.equal(res.closeAria, 'Close', '抽屉关闭按钮必须具备 aria-label="Close"');
    assert.equal(res.focusAfterExitFs, 'request-cost', '从全屏退出时焦点必须归还原卡片全屏按钮而非掉回 body');
    assert.equal(res.kpi0Role, 'button', '总览 KPI 指标格必须具备 role="button"');
    assert.equal(res.kpiMovedTo, '1', 'KPI 指标格按 ArrowRight 必须把焦点平滑移到下一格');
    assert.equal(res.tabListRole, 'tablist', '卡片头 Tab 栏必须具备 role="tablist"');
    assert.equal(res.tabFocusPreserved, true, '卡片头 Tab 按 ArrowRight 切换重绘后必须自动保焦到新激活 Tab');
    assert.equal(res.qExpOpen, 'true', '聚焦 #fsp-q 展开搜索弹层后 aria-expanded 必须为 true');
    assert.ok(res.qDescOpen && res.qDescOpen.startsWith('fsp-qi-'), `搜索弹层展开后 aria-activedescendant 必须指向有效候选项 ID: ${res.qDescOpen}`);
    assert.equal(res.qImeSafe, true, '中文 IME 拼字期敲 Enter 不得误提交并清空搜索词');
    assert.equal(res.qExpClosed, 'false', '按 Escape 收起搜索弹层后 aria-expanded 必须复位为 false');
    assert.equal(res.qDescClosed, null, '按 Escape 收起搜索弹层后必须清除 aria-activedescendant');
    assert.equal(res.qExpReopened, 'true', '搜索弹层关闭时按 ArrowDown 必须主动展开弹层');
    assert.equal(res.qExpAfterTab, 'false', '按 Tab 离开搜索框时必须自动收起弹层防止遮挡卡片');
    assert.equal(res.custFocusPreserved, true, '自定义卡片弹层内切换卡片开关重绘后必须保留焦点在原开关上');
    assert.equal(res.custEscReturned, true, '按 Esc 关闭自定义卡片弹层后焦点必须归还给 .fsp-cbtn');
    assert.ok(res.scrollCullInfo && res.scrollCullInfo.aboveCount > 0, `矮视口向下滚动后应有滚出顶部的 Canvas: ${JSON.stringify(res.scrollCullInfo)}`);
    assert.ok(res.scrollCullInfo.culledCount >= res.scrollCullInfo.aboveCount, `滚出视口上方（rect.bottom < 0）的 Canvas 必须全部被裁剪: ${JSON.stringify(res.scrollCullInfo)}`);
    assert.ok(res.scrollCullInfo.viewportCount < res.scrollCullInfo.totalCanvases, `视口裁剪生效后实际绘制数必须严格小于总 Canvas 数: ${JSON.stringify(res.scrollCullInfo)}`);
    assert.equal(res.drawerResizeCheck?.wideDock, true, '1200px 宽屏打开抽屉必须进入 fsp-dock 停靠态');
    assert.equal(res.drawerResizeCheck?.narrowFloat, true, '缩窄到 360px 时抽屉必须自动退出 fsp-dock 转为 fsp-float 防止挤压 12 卡');
    assert.ok(res.drawerResizeCheck?.narrowDrWidth > 0 && res.drawerResizeCheck.narrowDrWidth <= 360, `360px 窄屏浮层抽屉宽度必须受容器钳制不溢出: ${res.drawerResizeCheck?.narrowDrWidth}`);
    assert.equal(res.drawerResizeCheck?.restoredDock, true, '重新拉宽到 1200px 时抽屉必须自动恢复 fsp-dock 停靠态');
    assert.ok(res.qpopResizeCheck && res.qpopResizeCheck.narrowQPopW > 0 && res.qpopResizeCheck.narrowQPopW <= 340, `340px 窄屏搜索弹层宽度必须实时跟窄: ${JSON.stringify(res.qpopResizeCheck)}`);
    assert.ok(res.qpopResizeCheck.overflowPx <= 2, `340px 窄屏搜索弹层不得向右溢出面板: ${JSON.stringify(res.qpopResizeCheck)}`);
  } finally {
    cleanup();
  }
});

test('4.5 真实 Chromium: Turn Stream (execution-trace) 320px/560px/1080px 容器查询零溢出、模式方向键、行展开保焦、IME/Esc 与等价轮询零重绘', async (t) => {
  const traceSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'execution-trace.js'), 'utf8');
  const html = `<!doctype html>
<html>
<head><meta charset="utf-8"><style>
  html, body { margin: 0; padding: 0; background: #141416; color: #ececef; }
  #host { width: 1080px; height: 640px; }
</style></head>
<body>
  <div id="host"></div>
  <script>${traceSrc}</script>
  <script>
    const sampleData = {
      executionTrace: {
        totalSpanSec: 12.5,
        nodes: [
          { id: 'n1', stepIndex: 1, turnIndex: 1, category: 'user', label: '用户输入', summary: 'Run build check', startOffsetSec: 0, durationSec: 0.4, tokens: 120, status: 'ok' },
          { id: 'n2', stepIndex: 2, turnIndex: 1, category: 'assistant', label: '模型响应', summary: 'Analyzing bundle', startOffsetSec: 0.5, durationSec: 3.2, tokens: 1800, status: 'ok', detail: 'Token ya29.ABCDEFGHIJKLMN12345 should be redacted' },
          { id: 'n3', stepIndex: 3, turnIndex: 1, category: 'tool', label: 'run_command', summary: 'npm test', argsSummary: 'cmd=npm test', outputSummary: 'PASS 100%', startOffsetSec: 4.0, durationSec: 4.5, tokens: 320, status: 'ok' },
          { id: 'n4', stepIndex: 4, turnIndex: 2, category: 'subagent', label: 'research', summary: 'Subcall lookup', startOffsetSec: 9.0, durationSec: 2.8, tokens: 640, status: 'ok' }
        ]
      }
    };
    window.__traceData = sampleData;
    window.__traceCtrl = window.renderExecutionTraceInto(document.getElementById('host'), sampleData, { lang: 'zh-CN' });
  </script>
</body>
</html>`;

  const session = await launchChromiumPage(html);
  if (!session) {
    t.skip('未检测到本机 Chrome/Edge 可执行文件');
    return;
  }
  const { cdp, cleanup } = session;
  try {
    const res = await cdp.eval(`(async () => {
      const host = document.getElementById('host');
      const widths = [];
      for (const w of [320, 560, 1080]) {
        host.style.width = w + 'px';
        await new Promise((r) => setTimeout(r, 50));
        const root = host.querySelector('.om-trace-root');
        const tsDisplay = getComputedStyle(host.querySelector('.om-trace-ts')).display;
        widths.push({
          w,
          overflowPx: Math.round((root.scrollWidth || 0) - (root.clientWidth || 0)),
          tsDisplay
        });
      }

      // 1. 模式分段器方向键切换并保焦
      const durBtn = host.querySelector('[data-om-trace-mode="duration"]');
      durBtn.focus();
      durBtn.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
      const modeAfterArrow = window.__traceCtrl.getState().mode;
      const modeFocusPreserved = document.activeElement?.getAttribute?.('data-om-trace-mode') === 'turn';

      // 2. 切回 duration 并测试流水行 Enter 展开保焦 + ArrowDown 跨行漫游 + Google Token 脱敏
      host.querySelector('[data-om-trace-mode="duration"]').click();
      const row2Hdr = host.querySelector('[data-om-trace-row="n2"] .om-trace-row-hdr');
      row2Hdr.focus();
      row2Hdr.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      const expandedRowFocusId = document.activeElement?.closest?.('[data-om-trace-row]')?.getAttribute?.('data-om-trace-row') || null;
      const detailText = host.querySelector('[data-om-trace-detail="n2"]')?.textContent || '';
      document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
      const movedRowId = document.activeElement?.closest?.('[data-om-trace-row]')?.getAttribute?.('data-om-trace-row') || null;

      // 3. 搜索框 IME 拼字期不误滤 + Esc 一键清空
      const sInp = host.querySelector('[data-om-trace-search]');
      const sAria = sInp.getAttribute('aria-label');
      sInp.dispatchEvent(new Event('compositionstart'));
      sInp.value = 'zzzz-no-match';
      sInp.dispatchEvent(new Event('input'));
      const countDuringIme = window.__traceCtrl.getState().totalCount;
      sInp.dispatchEvent(new Event('compositionend'));
      const countAfterIme = window.__traceCtrl.getState().totalCount;
      sInp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      const countAfterEsc = window.__traceCtrl.getState().totalCount;

      // 4. 等价轮询快照 update() 不重建 DOM（节点引用严格恒等）
      const rowBeforePoll = host.querySelector('[data-om-trace-row="n1"]');
      window.__traceCtrl.update(window.__traceData, { lang: 'zh-CN' });
      const rowAfterPoll = host.querySelector('[data-om-trace-row="n1"]');
      const pollPreservedDom = rowBeforePoll === rowAfterPoll;

      return { widths, modeAfterArrow, modeFocusPreserved, expandedRowFocusId, detailText, movedRowId, sAria, countDuringIme, countAfterIme, countAfterEsc, pollPreservedDom };
    })()`);

    for (const item of res.widths) {
      assert.ok(item.overflowPx <= 2, `Turn Stream 宽度 ${item.w}px 不得横向溢出: overflowPx=${item.overflowPx}`);
    }
    assert.equal(res.widths[0].tsDisplay, 'none', '320px 极窄栏下容器查询应隐藏时间戳列释放空间');
    assert.equal(res.modeAfterArrow, 'turn', '模式按钮按 ArrowRight 应切换到 turn 模式');
    assert.equal(res.modeFocusPreserved, true, '模式方向键切换后焦点应跟到新激活按钮');
    assert.equal(res.expandedRowFocusId, 'n2', '流水行按 Enter 展开重绘后必须保留焦点在原行头');
    assert.ok(res.detailText.includes('[REDACTED]') && !res.detailText.includes('ya29.'), 'Turn Stream 详情预览必须脱敏 ya29. OAuth 令牌');
    assert.equal(res.movedRowId, 'n3', '流水行按 ArrowDown 应平滑移动焦点到下一行');
    assert.ok(res.sAria && res.sAria.length > 0, '搜索框必须具备多语言 aria-label');
    assert.equal(res.countDuringIme, 4, '中文 IME 拼字期不得提前触发过滤');
    assert.equal(res.countAfterIme, 0, 'IME 拼字结束后应立即触发过滤');
    assert.equal(res.countAfterEsc, 4, '搜索框按 Escape 应一键清空并恢复全量列表');
    assert.equal(res.pollPreservedDom, true, '等价轮询快照 update() 必须零冗余重建 DOM');
  } finally {
    cleanup();
  }
});

test('4.6 真实 Chromium: Agent Collab Hub 320px/520px/1080px 容器查询零溢出、子页签方向键保焦、搜索输入不丢焦光标与等价轮询零重绘', async (t) => {
  const collabSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'agent-collab-hub.js'), 'utf8');
  const html = `<!doctype html>
<html>
<head><meta charset="utf-8"><style>
  html, body { margin: 0; padding: 0; background: #141416; color: #ececef; }
  #host { width: 1080px; height: 680px; }
</style></head>
<body>
  <div id="host"></div>
  <script>${collabSrc}</script>
  <script>
    const sampleData = {
      agentCollabHub: {
        mainAgent: { title: 'Coordinator', totalTokens: 42000, inputTokens: 20000, cacheReadTokens: 16000, outputTokens: 6000, modelLabel: 'Gemini 4', turnCount: 5, stepCount: 12, durationSec: 18 },
        subagents: [
          { id: 'sub-1', role: 'researcher', title: 'Researcher', totalTokens: 15000, inputTokens: 8000, cacheReadTokens: 4000, outputTokens: 3000, modelLabel: 'Gemini 4', turnCount: 2, stepCount: 6, ctxPct: 18, durationSec: 8, parentStepIndex: 3 }
        ],
        collaborationTimeline: [
          { stepIndex: 3, role: 'researcher', detail: 'Dispatched repo scan', totalTokens: 4200, status: 'completed', kind: 'subagent' },
          { stepIndex: 5, role: 'main', detail: 'Merged findings into patch', totalTokens: 3100, status: 'completed', kind: 'main_call' }
        ],
        delegatedTasks: [
          { id: 't1', role: 'researcher', title: 'Audit macOS scripts', status: 'completed' },
          { id: 't2', role: 'researcher', title: 'Check MCP schema', status: 'in_progress' }
        ],
        interactionReceipts: [
          { id: 'r1', fromAgent: 'main', toAgent: 'researcher', stepIndex: 3, kind: 'delegate', summary: 'Scan macOS binary utils', detail: 'Full delegation payload' },
          { id: 'r2', fromAgent: 'researcher', toAgent: 'main', stepIndex: 6, kind: 'report', summary: 'Found trailing slash issue', detail: 'Detailed report body' }
        ]
      }
    };
    window.__collabData = sampleData;
    window.__collabCtrl = window.renderAgentCollabInto(document.getElementById('host'), sampleData, { lang: 'zh-CN' });
  </script>
</body>
</html>`;

  const session = await launchChromiumPage(html);
  if (!session) {
    t.skip('未检测到本机 Chrome/Edge 可执行文件');
    return;
  }
  const { cdp, cleanup } = session;
  try {
    const res = await cdp.eval(`(async () => {
      const host = document.getElementById('host');
      const widths = [];
      for (const w of [320, 520, 1080]) {
        host.style.width = w + 'px';
        await new Promise((r) => setTimeout(r, 50));
        const sc = host.querySelector('.om-collab-scroll');
        const ovCols = getComputedStyle(host.querySelector('.om-collab-ov-grid')).gridTemplateColumns.split(' ').length;
        const statCols = getComputedStyle(host.querySelector('.om-collab-stat-grid')).gridTemplateColumns.split(' ').length;
        widths.push({
          w,
          overflowPx: Math.round((sc.scrollWidth || 0) - (sc.clientWidth || 0)),
          ovCols,
          statCols
        });
      }

      // 1. 子页签方向键切换 overview -> board 并保焦
      const ovTab = host.querySelector('[data-om-collab-subtab="overview"]');
      ovTab.focus();
      ovTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
      const activeSubTab = document.activeElement?.getAttribute?.('data-om-collab-subtab') || null;
      const boardVisible = !host.querySelector('[data-om-collab-pane="board"]').hidden;

      // 2. 在 board 页搜索框连续打字必须跨重绘保焦与光标，且 Esc 清空
      const cSearch = host.querySelector('[data-om-collab-search="cross"]');
      cSearch.focus();
      cSearch.value = 'repo';
      cSearch.setSelectionRange(4, 4);
      cSearch.dispatchEvent(new Event('input', { bubbles: true }));
      const searchFocusAfterType = document.activeElement?.getAttribute?.('data-om-collab-search') === 'cross';
      const searchCursorAfterType = document.activeElement?.selectionStart;
      document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      const searchValAfterEsc = host.querySelector('[data-om-collab-search="cross"]')?.value;

      // 3. 切到 members 子页签并用 Enter 键盘激活 Agent 卡片
      host.querySelector('[data-om-collab-subtab="members"]').click();
      const subCard = host.querySelector('[data-om-collab-node="researcher"]');
      subCard.focus();
      subCard.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      const selectedRole = window.__collabCtrl.getState().selectedAgentId;
      const cardFocusPreserved = document.activeElement?.getAttribute?.('data-om-collab-node') === 'researcher';

      // 4. 等价轮询快照 update() 不重建 DOM
      const bannerBefore = host.querySelector('.om-collab-banner');
      window.__collabCtrl.update(window.__collabData, { lang: 'zh-CN' });
      const bannerAfter = host.querySelector('.om-collab-banner');
      const pollPreservedDom = bannerBefore === bannerAfter;

      return { widths, activeSubTab, boardVisible, searchFocusAfterType, searchCursorAfterType, searchValAfterEsc, selectedRole, cardFocusPreserved, pollPreservedDom };
    })()`);

    for (const item of res.widths) {
      assert.ok(item.overflowPx <= 2, `Agent Collab Hub 宽度 ${item.w}px 不得横向溢出: overflowPx=${item.overflowPx}`);
    }
    assert.equal(res.widths[0].ovCols, 1, '320px 窄栏下容器查询必须切为单列');
    assert.equal(res.widths[0].statCols, 2, '320px 窄栏下统计卡必须切为 2x2 防挤压');
    assert.equal(res.widths[2].ovCols, 2, '1080px 宽屏下概览应为双列');
    assert.equal(res.activeSubTab, 'board', '子页签按 ArrowRight 应切换并保焦到 board');
    assert.equal(res.boardVisible, true);
    assert.equal(res.searchFocusAfterType, true, '跨 Agent 搜索框打字重绘后绝不能失焦');
    assert.equal(res.searchCursorAfterType, 4, '跨 Agent 搜索框打字重绘后光标位置应保持在 4');
    assert.equal(res.searchValAfterEsc, '', '搜索框按 Escape 应一键清空');
    assert.equal(res.selectedRole, 'researcher', 'Agent 卡片按 Enter 应选中对应角色');
    assert.equal(res.cardFocusPreserved, true, 'Agent 卡片按 Enter 重绘后应保焦');
    assert.equal(res.pollPreservedDom, true, '等价轮询快照 update() 必须零冗余重建 DOM');
  } finally {
    cleanup();
  }
});
