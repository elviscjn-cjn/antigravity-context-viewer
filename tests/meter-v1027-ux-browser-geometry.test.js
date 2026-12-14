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
const { spawn } = require('node:child_process');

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
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const pageUrl = `http://127.0.0.1:${port}/`;

  const proc = spawn(browserPath, [
    '--headless=new',
    '--disable-gpu',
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
    const resp = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
    const list = await resp.json();
    const target = list.find((item) => item.type === 'page' && String(item.url || '').startsWith(pageUrl));
    if (target?.webSocketDebuggerUrl) { targetWs = target.webSocketDebuggerUrl; break; }
    await new Promise((r) => setTimeout(r, 100));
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
    try { proc.kill('SIGKILL'); } catch { }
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
        const row2 = pane.querySelector('.om-ctx-row-2');
        const kpi = pane.querySelector('.om-ctx-kpi-strip');
        const donut = pane.querySelector('.om-ctx-donut-layout');
        const row2Cols = row2 ? getComputedStyle(row2).gridTemplateColumns.trim().split(/\\s+/).length : 0;
        const kpiCols = kpi ? getComputedStyle(kpi).gridTemplateColumns.trim().split(/\\s+/).length : 0;
        const donutDir = donut ? getComputedStyle(donut).flexDirection : '';
        return {
          viewportW: window.innerWidth,
          paneW: pane.clientWidth,
          scrollW: scroll.scrollWidth,
          clientW: scroll.clientWidth,
          row2Cols,
          kpiCols,
          donutDir
        };
      })()`);

      assert.ok(m.viewportW >= 1200, `必须保持大屏视口验证容器查询独立于视口宽度 (vw=${m.viewportW})`);
      assert.ok(m.scrollW <= m.clientW + 2, `宽 ${w}px 下不得产生横向溢出 (scrollW=${m.scrollW}, clientW=${m.clientW})`);
      if (w <= 920) {
        assert.equal(m.row2Cols, 1, `大屏下宽 ${w}px 辅助栏必须经 @container om-ctx 退化为单列`);
      } else {
        assert.equal(m.row2Cols, 2, `宽 ${w}px 辅助栏必须恢复双列排版`);
      }
      if (w <= 360) {
        assert.equal(m.kpiCols, 1, `极窄 320px 辅助栏 KPI 必须退化为单列防挤压`);
        assert.equal(m.donutDir, 'column', `极窄 320px 辅助栏 Donut 必须纵向堆叠`);
      }
    }

    // 真实键盘事件步进验证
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
      return { before, afterLeft, afterHome, afterEnd };
    })()`);
    assert.deepEqual(kbd, { before: '9', afterLeft: '5', afterHome: '2', afterEnd: '9' });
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

      // 切换品牌文字后，就近重启按钮立刻显现
      host.querySelector('[data-ag-ns-seg="brandTitle"] button[data-val="hidden"]').click();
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

      return {
        brandBtnBefore,
        brandBtnAfter,
        clientLangRestartHidden,
        barFontDisabled,
        autoCompactInpDisabled,
        perTurnSubDisabled,
        whInitSaveDisabled,
        whInitSaveHint,
        whInitTestDisabled,
        whAfterInputSaveDisabled,
        whAfterInputTestDisabled
      };
    })()`);

    assert.equal(res.brandBtnBefore, true, '初始未改品牌文字时重启按钮应隐藏');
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
  } finally {
    cleanup();
  }
});
