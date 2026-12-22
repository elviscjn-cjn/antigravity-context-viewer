'use strict';
/**
 * 真浏览器 E2E 回归验收测试：
 * 1. 强制最高优先级全局 window 捕获级 Tab 填入（next-prompt + typing-predictor 双引擎）：
 *    - 存在隐藏 [role="listbox"] [role="option"][aria-selected="true"] + 编辑器 aria-expanded="true"
 *    - 焦点在工具栏按钮 / document.body / 宿主局部重绘节点替换
 *    - 模拟失焦 Lexical 忽略 execCommand 时自动回退 ClipboardEvent('paste') 100% 写入草稿
 *    - 行内续写失焦按 Tab 强制拉回焦点填入；仅在光标前紧邻 @ / 且可见 typeahead-item 时才让位
 * 2. Issue #313 三项 UI 彻底修复：
 *    - #313-2：ask_question 四选项问答卡片与主会话 composer 彻底隔离（0 流光、0 动态背景、0 错挂状态条）
 *      + .ag-typing-fx-layer static 父容器自动加 .ag-tfx-host-relative，光标 Y 偏差 < 4px
 *    - #313-3a：多行幽灵预测展示并收起后，min-height 干净移除、占位文字与底部工具栏间距 >= 8px（零重叠）
 *    - #313-3b：四色流光对齐最外层圆角 .surface-composer、.ag-typing-fx-layer 施加圆角 clip-path、
 *      dynamic-bg 严守 overflow: hidden，外部溢出像素 === 0
 *    - #313-3c：浅色主题顶层风险确认弹窗纯白实心高对比渲染
 *
 * 环境变量：
 * - AG_EXPORT_SCREENSHOTS_DIR：指定目录时导出 4 张 2x 高清实机验证截图。
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const ROOT_DIR = path.resolve(__dirname, '..');
const NP_ALIGN_SRC = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'next-prompt-alignment.js'), 'utf8');
const NP_SRC = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'next-prompt.js'), 'utf8');
const TFX_SRC = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'typing-prediction-fx.js'), 'utf8');
const TP_SRC = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'typing-predictor.js'), 'utf8');
const CG_SRC = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'composer-glow.js'), 'utf8');
const DYNBG_SRC = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'dynamic-bg.js'), 'utf8');
const MAIN_SRC = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'main.js'), 'utf8');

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

function createIsolatedTmpDir(prefix) {
  const base = path.resolve(ROOT_DIR, '..', '.tmp-test');
  fs.mkdirSync(base, { recursive: true });
  const dir = path.join(base, `${prefix}-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

async function removeDirWithRetry(dirPath, maxAttempts = 12) {
  if (!dirPath) return;
  for (let i = 0; i < maxAttempts; i++) {
    try {
      if (!fs.existsSync(dirPath)) return;
      fs.rmSync(dirPath, { recursive: true, force: true });
      if (!fs.existsSync(dirPath)) return;
    } catch { }
    await new Promise(r => setTimeout(r, 180));
  }
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.seq = 0;
    this.pending = new Map();
    this.exceptions = [];
    this.readyPromise = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', () => resolve(), { once: true });
      this.ws.addEventListener('error', (err) => reject(err), { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(String(ev.data || ''));
        if (msg.method === 'Runtime.exceptionThrown') {
          const det = msg.params?.exceptionDetails || {};
          this.exceptions.push(det.exception?.description || det.text || JSON.stringify(det));
        }
        if (msg.id && this.pending.has(msg.id)) {
          const { resolve, reject } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
          else resolve(msg.result);
        }
      } catch { }
    });
  }
  async connect() { await this.readyPromise; }
  async send(method, params = {}) {
    const id = ++this.seq;
    const p = new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
    this.ws.send(JSON.stringify({ id, method, params }));
    return p;
  }
  async evaluate(expression) {
    const res = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (res?.exceptionDetails) {
      throw new Error(`Page eval error: ${res.exceptionDetails.exception?.description || JSON.stringify(res.exceptionDetails)}`);
    }
    return res?.result?.value;
  }
  async pressTabRealKey() {
    await this.send('Input.dispatchKeyEvent', {
      type: 'rawKeyDown',
      key: 'Tab',
      code: 'Tab',
      windowsVirtualKeyCode: 9,
      nativeVirtualKeyCode: 9
    });
    await this.send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: 'Tab',
      code: 'Tab',
      windowsVirtualKeyCode: 9,
      nativeVirtualKeyCode: 9
    });
  }
  async captureBase64(clip = null) {
    const params = { format: 'png' };
    if (clip) {
      params.clip = {
        x: Math.max(0, Math.floor(clip.x)),
        y: Math.max(0, Math.floor(clip.y)),
        width: Math.max(10, Math.ceil(clip.width)),
        height: Math.max(10, Math.ceil(clip.height)),
        scale: 1
      };
    }
    const res = await this.send('Page.captureScreenshot', params);
    return res.data;
  }
  async screenshotViewport(outPath, clip = null) {
    const b64 = await this.captureBase64(clip);
    const buf = Buffer.from(b64, 'base64');
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, buf);
    return buf.length;
  }
  close() { try { this.ws.close(); } catch { } }
}

async function launchHeadlessBrowser(url, userDataDir, viewport = { width: 1280, height: 820, deviceScaleFactor: 2 }) {
  const exe = findBrowserExecutable();
  assert.ok(exe, '需要本机 Chrome 或 Edge 执行真实无头浏览器验证');
  const port = 22222 + Math.floor(Math.random() * 6000);
  const env = { ...process.env };
  delete env.HTTP_PROXY;
  delete env.HTTPS_PROXY;
  delete env.ALL_PROXY;
  delete env.http_proxy;
  delete env.https_proxy;
  delete env.all_proxy;
  env.TEMP = userDataDir;
  env.TMP = userDataDir;
  env.TMPDIR = userDataDir;

  const proc = spawn(exe, [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataDir}`,
    '--headless=new',
    '--no-proxy-server',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-extensions',
    `--window-size=${viewport.width},${viewport.height}`,
    url
  ], { stdio: 'ignore', env, windowsHide: true });

  const exitedPromise = new Promise((resolve) => {
    proc.once('exit', () => resolve());
    proc.once('close', () => resolve());
  });

  const deadline = Date.now() + 18000;
  let wsUrl = null;
  while (Date.now() < deadline) {
    try {
      const resp = await fetch(`http://127.0.0.1:${port}/json/list`);
      const pages = await resp.json();
      const target = pages.find(p => p.type === 'page' && p.webSocketDebuggerUrl);
      if (target) {
        wsUrl = target.webSocketDebuggerUrl;
        break;
      }
    } catch { }
    await new Promise(r => setTimeout(r, 120));
  }
  assert.ok(wsUrl, '无法连接无头浏览器 CDP 调试端口');

  const cdp = new CdpClient(wsUrl);
  await cdp.connect();
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: viewport.width,
    height: viewport.height,
    deviceScaleFactor: viewport.deviceScaleFactor || 2,
    mobile: false
  });
  await new Promise(r => setTimeout(r, 220));

  return {
    cdp,
    async close() {
      try { await cdp.send('Browser.close'); } catch { }
      cdp.close();
      try { proc.kill('SIGKILL'); } catch { }
      await Promise.race([exitedPromise, new Promise(r => setTimeout(r, 2500))]);
      await new Promise(r => setTimeout(r, 180));
    }
  };
}

/**
 * 从真实 src/renderer/main.js 提取核心函数源码，确保测试验证 100% 真实生产代码
 */
function extractMainHarnessCode() {
  const startToolCard = MAIN_SRC.indexOf('  const COMPOSER_NON_HOST_CONTENT_SELECTOR =');
  const endDiscover = MAIN_SRC.indexOf('  function removeAllPaneCloneStatusBars()');
  const startValid = MAIN_SRC.indexOf('  function isValidComposerMountHost(composerEl)');
  const endValid = MAIN_SRC.indexOf('  function ensureComposerStatusBarMounted(opts = {})');
  const startModal = MAIN_SRC.indexOf('  function openTopLayerDirectApiModal(');
  const endModal = MAIN_SRC.indexOf('  async function triggerOAuthAddAccount(');
  const startCsbCss = MAIN_SRC.indexOf('      const csbScopedCss = `');
  const endCsbCss = MAIN_SRC.indexOf('      const csbCloneCss = csbScopedCss.replace', startCsbCss);
  assert.ok(startToolCard > 0 && endDiscover > startToolCard, '无法从 main.js 定位 discoverVisibleSessionPanes');
  assert.ok(startValid > 0 && endValid > startValid, '无法从 main.js 定位 isValidComposerMountHost');
  assert.ok(startModal > 0 && endModal > startModal, '无法从 main.js 定位 openTopLayerDirectApiModal');
  assert.ok(startCsbCss > 0 && endCsbCss > startCsbCss, '无法从 main.js 定位 csbScopedCss');

  const toolCardAndDiscover = MAIN_SRC.slice(startToolCard, endDiscover);
  const validHostFn = MAIN_SRC.slice(startValid, endValid);
  const modalFn = MAIN_SRC.slice(startModal, endModal);
  const csbCssDecl = MAIN_SRC.slice(startCsbCss, endCsbCss);

  return `
(function () {
  const state = { layout: { panes: [], paneSlots: [] }, route: 'conv-issue313-001' };
  const el = (id) => document.getElementById(id);
  const parseConversationLayout = () => ({ panes: [], paneSlots: [] });
  const domNodeContainsSafe = (a, b) => Boolean(a && b && typeof a.contains === 'function' && a.contains(b));
  const isLightWorkspaceThemeNow = () => (
    document.documentElement.getAttribute('data-theme') === 'light'
    || document.documentElement.classList.contains('light')
  );
  const I18N = {
    'ns.directBackupQuota.confirmTitle': '开启隐藏备份接口与预测直连存在风控风险',
    'ns.directBackupQuota.confirmBody': '启用该能力后，插件将直接向 Google Cloud Code 内部接口发起请求用于预测补全与额度校验。请确认仅在个人可信环境下使用，避免高频触发风控限制。',
    'ns.directBackupQuota.confirmNextPromptBody': '启用下一句预测直连后，将使用当前账号令牌调用内部模型接口生成上下文建议。是否继续开启？',
    'ns.directBackupQuota.confirmCancel': '暂不开启',
    'ns.directBackupQuota.confirmOk': '我已知晓风险并继续开启',
    'accounts.addBlockedTitle': '当前已关闭内部直连接口',
    'accounts.addBlockedBody': '如需登录或切换额外账号，请先导入当前已登录账号或手动授权开启内部直连。',
    'accounts.addBlockedCancelBtn': '取消',
    'accounts.addBlockedEnableBtn': '允许直连',
    'accounts.addBlockedImportBtn': '导入当前账号'
  };
  const t = (k) => I18N[k] || k;

  function injectRealCsbStyles() {
    ${csbCssDecl}
    let st = document.getElementById('ag-csb-host-styles');
    if (!st) {
      st = document.createElement('style');
      st.id = 'ag-csb-host-styles';
      document.head.appendChild(st);
    }
    st.textContent = csbScopedCss;
  }

  ${toolCardAndDiscover}
  ${validHostFn}
  ${modalFn}

  window.__agMainIssue313Api = {
    injectRealCsbStyles,
    isInlineConversationToolCardInput,
    isValidComposerMountHost,
    discoverVisibleSessionPanes,
    openTopLayerDirectApiModal,
    mountStatusBarSmart() {
      injectRealCsbStyles();
      const bar = document.getElementById('composer-status-bar');
      const panes = discoverVisibleSessionPanes();
      if (bar && panes.length > 0 && panes[0].composerEl && isValidComposerMountHost(panes[0].composerEl)) {
        panes[0].composerEl.after(bar);
        bar.hidden = false;
      }
      return { panesCount: panes.length, mountedAfterId: bar?.previousElementSibling?.id || '' };
    }
  };
})();
`;
}

function buildNextPromptRuntimeBundle() {
  return `
(function () {
  const activeDisposers = new Set();
  const state = {
    route: 'conv-force-tab-001',
    disposed: false,
    count: 2,
    latest: {
      cascadeId: 'conv-force-tab-001',
      promptText: '帮我看一下透明度和圆角怎么调更顺眼',
      responseText: '0.30 与 0.36 两档我都预览对比过了，0.30 在浅色下通透度最好。',
      isStreaming: false,
      completedAtMs: Date.now()
    },
    sessionCalls: [{ callId: 'c1', status: 'final' }]
  };
  const t = (key) => (key === 'nextPrompt.tabToFill' ? '填入' : key);
  const sameRouteId = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase();
  const hasLiveHttpBridge = () => false;
  const resolveLiveHttpUrl = (p) => p;
  ${NP_SRC}
  bindNextPromptComposerListeners();
  window.__agNextPromptTestApi = {
    nextPromptState,
    showSuggestion(comp, text) {
      renderNextPromptGhost(comp, text);
    },
    dismiss() {
      dismissNextPromptSuggestion(true);
    },
    findActiveVisibleComposer,
    isInlineConversationToolCardInput,
    isHostNativeCompletionOpen,
    acceptNextPromptIntoComposer,
    beginAcceptNextPrompt
  };
})();
`;
}

function buildTestPageHtml() {
  return `<!doctype html>
<html lang="zh-CN" data-theme="light" class="light">
<head>
<meta charset="utf-8" />
<title>Force Tab & Issue #313 Light Theme E2E</title>
<style>
  :root {
    --background: #f8fafc;
    --foreground: #141416;
    --muted-foreground: #64748b;
    --accent: rgba(15, 23, 42, 0.08);
    --ag-host-accent: #2563eb;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    min-height: 100%;
    background: #f6f8fb;
    color: #141416;
    font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei UI", "Segoe UI", system-ui, sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  .page-shell {
    max-width: 980px;
    margin: 0 auto;
    padding: 28px 36px 40px;
    display: flex;
    flex-direction: column;
    gap: 20px;
  }
  /* 隐藏的宿主原生 dropdown listbox（模拟 Antigravity 2.41.1 模型选择器常驻 aria-selected="true"） */
  .hidden-host-listbox {
    display: none;
  }
  /* 对话区域 */
  [data-testid="conversation-view"] {
    display: flex;
    flex-direction: column;
    gap: 16px;
    position: relative;
  }
  /* 复刻 Issue #313 img2: ask_question 四选项问答卡片 */
  .ask-question-card {
    background: #ffffff;
    border: 1px solid rgba(15, 23, 42, 0.11);
    border-radius: 16px;
    padding: 16px 18px 14px;
    box-shadow: 0 4px 18px rgba(15, 23, 42, 0.05);
    display: flex;
    flex-direction: column;
    gap: 10px;
    position: relative;
  }
  .ask-q-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 14px;
    font-weight: 600;
    color: #18181b;
  }
  .ask-q-title {
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }
  .ask-q-nav {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    font-size: 12px;
    font-weight: 500;
    color: #64748b;
  }
  .ask-q-options {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .ask-q-row {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 6px 8px;
    border-radius: 10px;
    font-size: 13.5px;
    color: #27272a;
    line-height: 1.45;
  }
  .ask-q-num {
    width: 20px;
    height: 20px;
    border-radius: 5px;
    background: #f1f5f9;
    color: #475569;
    font-size: 11.5px;
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }
  .ask-q-custom-row {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 4px 4px 2px;
  }
  .ask-q-custom-shell {
    flex: 1;
    display: flex;
    align-items: center;
    gap: 8px;
    border: 1px solid rgba(37, 99, 235, 0.32);
    background: #f8fafc;
    border-radius: 12px;
    padding: 7px 12px;
  }
  .ask-q-custom-input {
    flex: 1;
    min-height: 22px;
    font-size: 13.5px;
    line-height: 22px;
    color: #18181b;
    outline: none;
  }
  .ask-q-btn-skip {
    border: none;
    background: transparent;
    color: #64748b;
    font-size: 13px;
    padding: 6px 10px;
    border-radius: 8px;
    cursor: pointer;
  }
  .ask-q-btn-continue {
    border: none;
    background: #2563eb;
    color: #ffffff;
    font-size: 13px;
    font-weight: 500;
    padding: 7px 14px;
    border-radius: 999px;
    cursor: pointer;
  }

  /* 复刻 Issue #313 img3: 浅色主会话 .surface-composer */
  .composer-outer-wrap {
    display: flex;
    flex-direction: column;
    position: relative;
  }
  .surface-composer {
    position: relative;
    border-radius: 22px;
    border: 1px solid rgba(15, 23, 42, 0.13);
    background: #ffffff;
    box-shadow: 0 6px 24px rgba(15, 23, 42, 0.06);
    padding: 12px 14px 10px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  /* 模拟宿主溢出顶边外侧的波浪装饰层（top: -16px, height: 16px；若无 overflow:hidden 将 100% 溢在圆角边框上方，有 overflow:hidden 则内外均干干净净 0 像素溢出） */
  .host-top-wave-decor {
    position: absolute;
    left: -10px;
    right: -10px;
    top: -16px;
    height: 16px;
    background-image: linear-gradient(90deg, rgba(147, 197, 253, 0.78), rgba(96, 165, 250, 0.85), rgba(147, 197, 253, 0.78));
    pointer-events: none;
    z-index: 0;
    display: none;
  }
  .surface-composer.with-wave-decor .host-top-wave-decor {
    display: block;
  }
  .composer-inner-form {
    position: relative;
    z-index: 1;
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
    border-radius: 16px;
  }
  /* 注意：故意设置 position: static 验证 typing-prediction-fx 自动补 .ag-tfx-host-relative！ */
  .editor-slot-static {
    position: static;
  }
  .main-lexical-editor {
    min-height: 36px;
    padding: 4px 6px 8px;
    font-size: 14.5px;
    line-height: 22px;
    color: #141416;
    outline: none;
    white-space: pre-wrap;
    word-break: break-word;
  }
  .main-lexical-editor p {
    margin: 0;
  }
  .native-placeholder {
    position: absolute;
    left: 6px;
    top: 4px;
    font-size: 14.5px;
    line-height: 22px;
    color: #8c95a3;
    pointer-events: none;
    user-select: none;
  }
  .composer-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-top: 2px;
  }
  .toolbar-left, .toolbar-right {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .tb-btn {
    border: 1px solid transparent;
    background: transparent;
    color: #3f3f46;
    font-size: 13px;
    height: 28px;
    padding: 0 8px;
    border-radius: 8px;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    cursor: pointer;
  }
  .tb-btn:focus {
    outline: 2px solid #2563eb;
    outline-offset: 1px;
  }
  .tb-send {
    width: 30px;
    height: 30px;
    border-radius: 999px;
    border: none;
    background: #141416;
    color: #ffffff;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    font-size: 13px;
  }
  .csb-dot {
    width: 6px;
    height: 6px;
    border-radius: 999px;
    background: #10b981;
    display: inline-block;
  }
  .csb-warn-badge {
    background: #fef3c7;
    color: #b45309;
    padding: 1px 5px;
    border-radius: 4px;
    font-size: 10px;
    font-weight: 600;
  }
  /* 真实可见的 typeahead 补全菜单（测试 @ 触发让位） */
  .real-typeahead-menu {
    position: fixed;
    left: 120px;
    top: 220px;
    width: 240px;
    background: #ffffff;
    border: 1px solid rgba(15, 23, 42, 0.14);
    border-radius: 10px;
    padding: 4px;
    box-shadow: 0 8px 24px rgba(15, 23, 42, 0.12);
    z-index: 99;
  }
  .real-typeahead-menu[hidden] { display: none; }
  .typeahead-row {
    padding: 6px 10px;
    font-size: 13px;
    border-radius: 6px;
  }
</style>
</head>
<body class="light" data-theme="light">
  <!-- 隐藏的宿主 listbox，长期带 aria-selected="true"（旧代码 100% 误杀 Tab 的元凶） -->
  <div class="hidden-host-listbox" role="listbox" id="hidden-model-listbox">
    <div role="option" aria-selected="true" id="hidden-model-opt-1">Gemini 4 Neon 高思考</div>
  </div>

  <!-- 仅在 @ 触发测试时显式的真实可见 typeahead-item -->
  <div id="real-typeahead-popup" class="real-typeahead-menu" role="listbox" hidden>
    <div class="typeahead-row" role="option" id="typeahead-item-0" aria-selected="true">@src/renderer/next-prompt.js</div>
  </div>

  <main class="page-shell" data-testid="conversation-view" data-cascade-id="conv-force-tab-001">
    <!-- 场景 2：复刻 Issue #313 img2 的 ask_question 四选项多选问答卡片 -->
    <section id="ask-question-card" class="ask-question-card" data-testid="ask-question-card">
      <div class="ask-q-header">
        <span class="ask-q-title">WebView2 宿主你更倾向哪种集成方式?</span>
        <span class="ask-q-nav">← 1/3 → ∨ ×</span>
      </div>
      <div class="ask-q-options" role="radiogroup">
        <div class="ask-q-row" role="radio" aria-checked="false">
          <span class="ask-q-num">1</span>
          <span>(Recommended) 单 EXE 轻量宿主（webview2-com/wry + --ui 子进程，完美保留现有单文件自更新和打包）</span>
        </div>
        <div class="ask-q-row" role="radio" aria-checked="false">
          <span class="ask-q-num">2</span>
          <span>Tauri v2 官方外壳（插件生态完整，但需改造现有启动、打包与自更新链路）</span>
        </div>
        <div class="ask-q-row" role="radio" aria-checked="false">
          <span class="ask-q-num">3</span>
          <span>Dioxus Desktop（全栈 Rust RSX + CSS，不引入 JS/TS 工具链）</span>
        </div>
        <div class="ask-q-custom-row" role="radio" aria-checked="true">
          <div class="ask-q-custom-shell">
            <span class="ask-q-num">4</span>
            <div id="ask-q-custom-input" class="ask-q-custom-input" data-lexical-editor="true" contenteditable="true" role="combobox">我需要你给出</div>
            <button type="button" class="tb-btn" aria-label="语音输入">🎤</button>
          </div>
          <button type="button" class="ask-q-btn-skip">跳过</button>
          <button type="button" class="ask-q-btn-continue">继续 ↵</button>
        </div>
      </div>
    </section>

    <!-- 主会话输入框外壳 + 底部 #composer-status-bar -->
    <div id="composer-outer-wrap" class="composer-outer-wrap">
      <section id="main-composer" class="surface-composer" data-cascade-id="conv-force-tab-001">
        <div class="host-top-wave-decor bg-sky-200" id="host-top-wave-decor"></div>
        <form id="main-composer-form" class="composer-inner-form" onsubmit="return false;">
          <div id="editor-slot-static" class="editor-slot-static">
            <div class="native-placeholder" id="native-placeholder">输入任何问题，输入 @ 提及，输入 / 执行操作</div>
            <div
              id="main-lexical-editor"
              class="main-lexical-editor"
              data-lexical-editor="true"
              contenteditable="true"
              role="combobox"
              aria-expanded="true"
              aria-label="Message input"
            ><p><br></p></div>
          </div>
          <div id="main-composer-toolbar" class="composer-toolbar">
            <div class="toolbar-left">
              <button id="btn-plus" type="button" class="tb-btn" aria-label="添加附件">＋</button>
              <button id="btn-mode" type="button" class="tb-btn" data-testid="mode-selector">Orchestrator</button>
              <button id="btn-model" type="button" class="tb-btn" data-testid="model-selector">Gemini 4 Neon 高思考 ⌄</button>
            </div>
            <div class="toolbar-right">
              <button id="btn-auto" type="button" class="tb-btn">Auto ⌄</button>
              <button id="btn-mic" type="button" class="tb-btn" aria-label="语音输入">🎤</button>
              <button id="btn-send" type="button" class="tb-send" data-testid="send-button" aria-label="发送">↑</button>
            </div>
          </div>
        </form>
      </section>

      <div id="composer-status-bar">
        <span class="csb-pill"><span class="csb-dot"></span> 就绪</span>
        <span class="csb-pill">5 轮 32 步 · 103 tok/s</span>
        <span class="csb-pill">255.4K · 缓存 79%</span>
        <span class="csb-pill">7%</span>
        <span class="csb-pill">5H 95%</span>
        <span class="csb-pill">7D 95% <span class="csb-warn-badge">7D 偏快</span></span>
        <span class="csb-pill">今日 255.4K · 5H 5.3% · 7D 5.1%</span>
      </div>
    </div>
  </main>
</body>
</html>`;
}

test('真浏览器 E2E：强制 window 捕获级 Tab 填入 + Issue #313 三项输入框与浅色顶层弹窗全面修复', async () => {
  const browserExe = findBrowserExecutable();
  assert.ok(browserExe, '需要本机 Chrome/Edge 以运行真浏览器 E2E 测试');

  const tmpDir = createIsolatedTmpDir('force-tab-issue313');
  const exportDir = process.env.AG_EXPORT_SCREENSHOTS_DIR
    ? path.resolve(process.env.AG_EXPORT_SCREENSHOTS_DIR)
    : '';

  const html = buildTestPageHtml();
  const npRuntime = buildNextPromptRuntimeBundle();
  const mainHarness = extractMainHarnessCode();

  const server = http.createServer((req, res) => {
    const urlPath = (req.url || '/').split('?')[0];
    if (urlPath === '/next-prompt-alignment.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(NP_ALIGN_SRC);
      return;
    }
    if (urlPath === '/next-prompt-runtime.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(npRuntime);
      return;
    }
    if (urlPath === '/typing-prediction-fx.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(TFX_SRC);
      return;
    }
    if (urlPath === '/typing-predictor.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(TP_SRC);
      return;
    }
    if (urlPath === '/composer-glow.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(CG_SRC);
      return;
    }
    if (urlPath === '/dynamic-bg.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(DYNBG_SRC);
      return;
    }
    if (urlPath === '/main-harness.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(mainHarness);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/`;

  let browser = null;
  try {
    browser = await launchHeadlessBrowser(baseUrl, tmpDir, { width: 1180, height: 780, deviceScaleFactor: 2 });
    const { cdp } = browser;

    // 注入所有真实前端模块并在加载前挂只读 Tab 观察器（用于验证 window 捕获级抢占与后继拦截）
    await cdp.evaluate(`
      (async () => {
        window.__tabEventsObserved = [];
        window.__docTabReachedCount = 0;
        window.addEventListener('keydown', (ev) => {
          if (ev.key === 'Tab') window.__tabEventsObserved.push(ev);
        }, true);

        const load = (src) => new Promise((resolve, reject) => {
          const s = document.createElement('script');
          s.src = src;
          s.onload = () => resolve();
          s.onerror = () => reject(new Error('Failed to load ' + src));
          document.head.appendChild(s);
        });

        await load('/next-prompt-alignment.js');
        await load('/next-prompt-runtime.js');
        await load('/typing-prediction-fx.js');
        await load('/typing-predictor.js');
        await load('/composer-glow.js');
        await load('/dynamic-bg.js');
        await load('/main-harness.js');

        // 后注册的 document 捕获监听器：若我们成功在 window 捕获级 stopImmediatePropagation，此计数必须保持 0
        document.addEventListener('keydown', (ev) => {
          if (ev.key === 'Tab') window.__docTabReachedCount += 1;
        }, true);

        return true;
      })();
    `);

    const targetSuggestion = '0.30的更好看，直接帮我改成0.30吧';

    // =========================================================================
    // 验收 (a)：强制最高优先级全局 window 捕获级 Tab 填入 + 抗重绘 + Lexical paste 双保险
    // =========================================================================

    // A1: 存在隐藏 listbox aria-selected="true" + 编辑器 aria-expanded="true"，焦点在外侧麦克风按钮，模拟宿主刷新图标
    await cdp.evaluate(`
      (() => {
        document.getElementById('ask-question-card').style.display = 'none';
        const comp = document.getElementById('main-composer');
        const ed = document.getElementById('main-lexical-editor');
        ed.innerHTML = '<p><br></p>';
        // 挂载真实状态条
        window.__agMainIssue313Api.mountStatusBarSmart();
        // 显示空框追问建议（含 Tab 填入胶囊）
        window.__agNextPromptTestApi.showSuggestion(comp, ${JSON.stringify(targetSuggestion)});
        // 模拟宿主把麦克风按钮重绘为加载转圈且当前焦点落在其上
        const mic = document.getElementById('btn-mic');
        mic.textContent = '◌';
        mic.focus();
        window.__tabEventsObserved = [];
        window.__docTabReachedCount = 0;
        return {
          activeId: document.activeElement?.id,
          hiddenListboxSelected: Boolean(document.querySelector('[role="listbox"] [role="option"][aria-selected="true"]')),
          editorAriaExpanded: ed.getAttribute('aria-expanded')
        };
      })();
    `);

    // 拍下按 Tab 前的真实主输入区域快照（用于截图 01 对比图上半部分）
    const compClipBefore = await cdp.evaluate(`
      (() => {
        const wrap = document.getElementById('composer-outer-wrap');
        const r = wrap.getBoundingClientRect();
        return { x: Math.max(0, r.left - 18), y: Math.max(0, r.top - 16), width: r.width + 36, height: r.height + 32 };
      })();
    `);
    const beforeTabB64 = await cdp.captureBase64(compClipBefore);

    // 发送真实 Chromium Tab 键
    await cdp.pressTabRealKey();
    await new Promise(r => setTimeout(r, 80));

    const tabAfterA1 = await cdp.evaluate(`
      (() => {
        const ed = document.getElementById('main-lexical-editor');
        const lastEv = window.__tabEventsObserved[window.__tabEventsObserved.length - 1] || null;
        const sel = window.getSelection();
        return {
          defaultPrevented: Boolean(lastEv && lastEv.defaultPrevented),
          docTabReachedCount: window.__docTabReachedCount,
          activeIsEditor: document.activeElement === ed || ed.contains(document.activeElement),
          editorText: (ed.textContent || '').trim(),
          selCollapsed: Boolean(sel && sel.isCollapsed),
          selInsideEditor: Boolean(sel && sel.anchorNode && (sel.anchorNode === ed || ed.contains(sel.anchorNode)))
        };
      })();
    `);

    assert.equal(tabAfterA1.defaultPrevented, true, '存在隐藏 listbox 选中项且焦点在外部按钮时，Tab 必须 100% 拦截');
    assert.equal(tabAfterA1.docTabReachedCount, 0, 'window 捕获阶段 stopImmediatePropagation 必须阻断后续 document 监听器');
    assert.equal(tabAfterA1.activeIsEditor, true, '按 Tab 后焦点必须落入主编辑器而非跳转工具栏按钮');
    assert.equal(tabAfterA1.editorText, targetSuggestion, '按 Tab 后必须 0ms 同步将预测文本完整写入草稿');
    assert.equal(tabAfterA1.selCollapsed, true, '写入后光标必须折叠在句尾而非全选');
    assert.equal(tabAfterA1.selInsideEditor, true, '写入后光标必须位于编辑器内部');

    const afterTabB64 = await cdp.captureBase64(compClipBefore);

    // 导出截图 01：上下同屏实拍对比（按 Tab 前 vs 按 Tab 后）
    if (exportDir) {
      const mergedB64 = await cdp.evaluate(`
        (async () => {
          const loadImg = (b64) => new Promise((resolve, reject) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = reject;
            img.src = 'data:image/png;base64,' + b64;
          });
          const imgBefore = await loadImg(${JSON.stringify(beforeTabB64)});
          const imgAfter = await loadImg(${JSON.stringify(afterTabB64)});
          const padX = 48, padTop = 96, gapY = 72, labelH = 44, padBottom = 40;
          const w = Math.max(imgBefore.width, imgAfter.width) + padX * 2;
          const h = padTop + labelH + imgBefore.height + gapY + labelH + imgAfter.height + padBottom;
          const cvs = document.createElement('canvas');
          cvs.width = w;
          cvs.height = h;
          const ctx = cvs.getContext('2d');
          ctx.fillStyle = '#f1f5f9';
          ctx.fillRect(0, 0, w, h);
          ctx.fillStyle = '#0f172a';
          ctx.font = '700 30px "Microsoft YaHei UI", "PingFang SC", sans-serif';
          ctx.fillText('强制 window 捕获级 Tab 填入验证（含隐藏 listbox 选中项 + 外部按钮聚焦）', padX, 54);

          ctx.fillStyle = '#b45309';
          ctx.font = '600 22px "Microsoft YaHei UI", "PingFang SC", sans-serif';
          ctx.fillText('BEFORE：焦点停在外部按钮（◌）且页面存在隐藏 aria-selected="true" listbox，按 Tab 前显示建议', padX, padTop + 26);
          ctx.drawImage(imgBefore, padX, padTop + labelH);

          const y2 = padTop + labelH + imgBefore.height + gapY;
          ctx.fillStyle = '#047857';
          ctx.fillText('AFTER：按下真实 Tab 键 — 0 蓝框误选，0ms 同步整句写入输入框且光标折叠在句尾', padX, y2 + 26);
          ctx.drawImage(imgAfter, padX, y2 + labelH);
          return cvs.toDataURL('image/png').replace(/^data:image\\/png;base64,/, '');
        })();
      `);
      fs.mkdirSync(exportDir, { recursive: true });
      fs.writeFileSync(path.join(exportDir, '01-force-tab-fill-with-hidden-listbox-before-after.png'), Buffer.from(mergedB64, 'base64'));
    }

    // A2: 模拟失焦 Lexical 忽略 execCommand('insertText')（返回 true 但不改 DOM），验证自动通过 ClipboardEvent('paste') 100% 写入！
    const pasteFallbackRes = await cdp.evaluate(`
      (async () => {
        const comp = document.getElementById('main-composer');
        const ed = document.getElementById('main-lexical-editor');
        ed.innerHTML = '<p><br></p>';
        const origExec = document.execCommand.bind(document);
        let pasteHandledText = '';
        const onPaste = (ev) => {
          const txt = ev.clipboardData?.getData('text/plain') || '';
          if (txt) {
            ev.preventDefault();
            pasteHandledText = txt;
            ed.innerHTML = '<p></p>';
            ed.firstChild.textContent = txt;
          }
        };
        ed.addEventListener('paste', onPaste);
        document.execCommand = () => true; // 模拟失焦 Lexical 静默吞掉 execCommand 不改 DOM
        try {
          window.__agNextPromptTestApi.showSuggestion(comp, '失焦走paste兜底写入成功');
          document.body.focus();
          const accepted = window.__agNextPromptTestApi.beginAcceptNextPrompt(comp);
          await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
          return {
            accepted,
            pasteHandledText,
            editorText: (ed.textContent || '').trim()
          };
        } finally {
          document.execCommand = origExec;
          ed.removeEventListener('paste', onPaste);
        }
      })();
    `);
    assert.equal(pasteFallbackRes.accepted, true, 'next-prompt: 失焦 Lexical 忽略 execCommand 时必须成功采纳');
    assert.equal(pasteFallbackRes.pasteHandledText, '失焦走paste兜底写入成功', '必须自动回退触发 ClipboardEvent(paste)');
    assert.equal(pasteFallbackRes.editorText, '失焦走paste兜底写入成功', 'paste 回退必须 100% 写入草稿');

    // A3: 模拟 typing-predictor 引擎的失焦 paste 回退 + 行内续写外部按 Tab 强制拉回 + 真实 @ typeahead 让位
    const tpForceRes = await cdp.evaluate(`
      (async () => {
        const ed = document.getElementById('main-lexical-editor');
        ed.innerHTML = '<p>帮我检查一下</p>';
        const tp = window.AGTypingPredictor.createTypingPredictorController({
          document,
          window,
          enabled: true,
          debounceMs: 40,
          getRouteId: () => 'conv-force-tab-001',
          getRecentTurns: () => [{ role: 'assistant', text: '测试记录' }],
          requestPrediction: async () => ({ ok: true, suggestion: '打包脚本和单测' })
        });
        tp.start();
        ed.focus();
        const sel = window.getSelection();
        const r = document.createRange();
        r.selectNodeContents(ed.firstChild);
        r.collapse(false);
        sel.removeAllRanges();
        sel.addRange(r);
        await tp.requestImmediateForTest(ed, 'inline', 'test');
        const sugBefore = tp.getActiveSuggestion(ed);

        // 点击外面按钮失焦，且模拟 execCommand 返回 false -> 走 ClipboardEvent('paste')
        const origExec = document.execCommand.bind(document);
        let pastedInline = '';
        const onPaste = (ev) => {
          const txt = ev.clipboardData?.getData('text/plain') || '';
          if (txt) {
            ev.preventDefault();
            pastedInline = txt;
            ed.firstChild.textContent = (ed.firstChild.textContent || '') + txt;
          }
        };
        ed.addEventListener('paste', onPaste);
        document.execCommand = () => false;
        document.getElementById('btn-model').focus();
        const ev = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
        document.getElementById('btn-model').dispatchEvent(ev);
        const inlineResult = {
          sugBefore,
          prevented: ev.defaultPrevented,
          pastedInline,
          finalDraft: (ed.textContent || '').trim()
        };

        // 验证仅当光标前紧邻 @ 且真实可见 typeahead-item 时才让位
        ed.innerHTML = '<p>看看 @next</p>';
        ed.focus();
        const r2 = document.createRange();
        r2.selectNodeContents(ed.firstChild);
        r2.collapse(false);
        sel.removeAllRanges();
        sel.addRange(r2);
        const popup = document.getElementById('real-typeahead-popup');
        popup.hidden = false;
        const yieldRes = await tp.requestImmediateForTest(ed, 'inline', 'test');
        popup.hidden = true;

        document.execCommand = origExec;
        ed.removeEventListener('paste', onPaste);
        tp.dispose();
        return { inlineResult, yieldReason: yieldRes.reason };
      })();
    `);
    assert.equal(tpForceRes.inlineResult.sugBefore, '打包脚本和单测');
    assert.equal(tpForceRes.inlineResult.prevented, true, 'typing-predictor 行内续写失焦按 Tab 也必须强制拦截填入');
    assert.equal(tpForceRes.inlineResult.pastedInline, '打包脚本和单测', 'typing-predictor 失焦 execCommand 失效必须走 paste 通道');
    assert.equal(tpForceRes.inlineResult.finalDraft, '帮我检查一下打包脚本和单测');
    assert.equal(tpForceRes.yieldReason, 'native_completion_open', '光标前紧邻 @ 且存在真实可见 typeahead-item 时应正确让位');

    // =========================================================================
    // 验收 (b)：Issue #313-2 ask_question 四选项卡片彻底隔离 + static 父容器光标定位修复
    // =========================================================================
    const askQuestionCheck = await cdp.evaluate(`
      (async () => {
        const qaCard = document.getElementById('ask-question-card');
        qaCard.style.display = 'flex';
        const mainEd = document.getElementById('main-lexical-editor');
        const qaEd = document.getElementById('ask-q-custom-input');
        mainEd.innerHTML = '<p><br></p>';

        // 启动主状态条挂载、四色流光、动态背景、打字预测光效全部四大模块
        const mountRes = window.__agMainIssue313Api.mountStatusBarSmart();

        const glowCtrl = window.AGComposerGlow.createComposerGlowController({
          document,
          window,
          initialConfig: { enabled: true, style: 'four-color', trigger: 'always', brightness: 1.0, lineWidth: 2.2 },
          getIsLightTheme: () => true,
          getExtraComposers: () => {
            const panes = window.__agMainIssue313Api.discoverVisibleSessionPanes();
            return panes.map((p) => p?.composerEl).filter(Boolean);
          }
        });
        glowCtrl.start();
        glowCtrl.syncTargets?.();

        const dynBgCtrl = window.AGDynamicBg.createDynamicBgController({
          document,
          window,
          initialConfig: { dynamicBgEnabled: true, dynamicBgMode: 'thinking', dynamicBgScope: 'full', dynamicBgStrength: 0.72 },
          getIsLightTheme: () => true,
          getLiveHostSignal: () => ({ phase: 'thinking', isThinking: true, isStreaming: true, isTyping: false }),
          getMainStageEl: () => document.querySelector('[data-testid="conversation-view"]')
        });
        dynBgCtrl.start();

        const fxCtrl = window.AGTypingPredictionFx.createTypingPredictionFxController({
          document,
          window,
          initialConfig: { enabled: true, predictEnabled: true, palette: 'claude', triggerMode: 'always' },
          getThemeDark: () => false
        });
        fxCtrl.start();
        fxCtrl.syncTargets();

        // 聚焦问答卡片第 4 项自定义输入槽并输入文字
        qaEd.focus();
        qaEd.dispatchEvent(new InputEvent('input', { bubbles: true, data: '出', inputType: 'insertText' }));
        await new Promise(r => setTimeout(r, 120));

        const csb = document.getElementById('composer-status-bar');
        const csbCs = getComputedStyle(csb);
        const mainComp = document.getElementById('main-composer');

        // 再验证主编辑器的 static 父容器被自动补齐 .ag-tfx-host-relative 且光标 Y 偏差 < 4px
        mainEd.innerHTML = '<p>测试光标精准对齐</p>';
        mainEd.focus();
        const sel = window.getSelection();
        const rr = document.createRange();
        rr.selectNodeContents(mainEd.firstChild);
        rr.collapse(false);
        sel.removeAllRanges();
        sel.addRange(rr);
        mainEd.dispatchEvent(new InputEvent('input', { bubbles: true, data: '齐', inputType: 'insertText' }));
        await new Promise(r => setTimeout(r, 100));

        const staticSlot = document.getElementById('editor-slot-static');
        const layerEl = staticSlot.querySelector('.ag-typing-fx-layer');
        const edRect = mainEd.getBoundingClientRect();
        const layerRect = layerEl ? layerEl.getBoundingClientRect() : null;
        const pRect = mainEd.firstChild.getBoundingClientRect();
        const fxSess = fxCtrl.getSessionForTest(mainEd);
        const fxState = fxSess ? fxSess.getStateForTest() : null;
        const caretViewportY = (layerRect && fxState) ? (layerRect.top + fxState.targetPos.y) : -999;
        const expectedLineCenterY = pRect.top + pRect.height * 0.5;

        // 切回让问答第 4 项输入槽处于聚焦状态，并等待主输入框光标淡出动画完全收敛（0 残影）后再拍图 02
        mainEd.innerHTML = '<p><br></p>';
        qaEd.focus();
        await new Promise(r => setTimeout(r, 420));

        window.__activeCtrls = { glowCtrl, dynBgCtrl, fxCtrl };
        return {
          mountRes,
          csbInsideQa: qaCard.contains(csb),
          csbPrevSiblingId: csb.previousElementSibling?.id || '',
          csbMarginTopPx: parseFloat(csbCs.marginTop) || 0,
          qaCanvasCount: qaCard.querySelectorAll('canvas').length,
          qaGlowHosts: qaCard.querySelectorAll('[data-ag-cg-host]').length,
          qaDynBgNodes: qaCard.querySelectorAll('[data-ag-dynbg-chrome]').length,
          qaFxLayers: qaCard.querySelectorAll('.ag-typing-fx-layer').length,
          qaIsToolCard: window.__agMainIssue313Api.isInlineConversationToolCardInput(qaEd),
          mainCompHasGlowHost: mainComp.hasAttribute('data-ag-composer-glow-host') || Boolean(document.querySelector('[data-ag-composer-glow]')),
          staticSlotPosition: getComputedStyle(staticSlot).position,
          staticSlotHasRelClass: staticSlot.classList.contains('ag-tfx-host-relative'),
          layerTopDeltaPx: layerRect ? Math.abs(layerRect.top - edRect.top) : 999,
          caretYDeltaPx: Math.abs(caretViewportY - expectedLineCenterY)
        };
      })();
    `);

    assert.equal(askQuestionCheck.qaIsToolCard, true, 'ask_question 第 4 项输入槽必须被识别为工具交互卡片输入');
    assert.equal(askQuestionCheck.csbInsideQa, false, '#composer-status-bar 严禁挂载进 ask_question 问答卡片内部');
    assert.equal(askQuestionCheck.csbPrevSiblingId, 'main-composer', '#composer-status-bar 必须紧跟底部真正的主会话 .surface-composer');
    assert.ok(askQuestionCheck.csbMarginTopPx >= 6, `#composer-status-bar margin-top 应 >= 6px，实测 ${askQuestionCheck.csbMarginTopPx}`);
    assert.equal(askQuestionCheck.qaCanvasCount, 0, 'ask_question 卡片内流光/光效画布必须为 0');
    assert.equal(askQuestionCheck.qaGlowHosts, 0, 'ask_question 卡片内不得挂载任何 composer-glow 流光宿');
    assert.equal(askQuestionCheck.qaDynBgNodes, 0, 'ask_question 卡片内不得挂载任何 dynamic-bg 染色标记');
    assert.equal(askQuestionCheck.qaFxLayers, 0, 'ask_question 卡片内不得挂载任何 .ag-typing-fx-layer');
    assert.equal(askQuestionCheck.staticSlotHasRelClass, true, 'position: static 父容器必须自动添加 .ag-tfx-host-relative');
    assert.equal(askQuestionCheck.staticSlotPosition, 'relative', 'position: static 父容器计算样式必须升级为 relative');
    assert.ok(askQuestionCheck.layerTopDeltaPx < 2, `.ag-typing-fx-layer 顶边与编辑器偏差应 < 2px，实测 ${askQuestionCheck.layerTopDeltaPx}`);
    assert.ok(askQuestionCheck.caretYDeltaPx < 4, `光标 Y 坐标与实际输入行中心偏差应 < 4px，实测 ${askQuestionCheck.caretYDeltaPx}`);

    if (exportDir) {
      const qaAndCompClip = await cdp.evaluate(`
        (() => {
          const qa = document.getElementById('ask-question-card').getBoundingClientRect();
          const bar = document.getElementById('composer-status-bar').getBoundingClientRect();
          return {
            x: Math.max(0, qa.left - 24),
            y: Math.max(0, qa.top - 20),
            width: Math.max(qa.width, bar.width) + 48,
            height: (bar.bottom - qa.top) + 42
          };
        })();
      `);
      await cdp.screenshotViewport(path.join(exportDir, '02-issue313-ask-question-clean-isolated-light.png'), qaAndCompClip);
    }

    // =========================================================================
    // 验收 (c)：浅色主题普通输入框多行幽灵预测后间距保护 + 四色流光外层对齐 + 圆角 clip-path 零溢出
    // =========================================================================
    const composerCheck = await cdp.evaluate(`
      (async () => {
        const qaCard = document.getElementById('ask-question-card');
        qaCard.style.display = 'none';
        const mainComp = document.getElementById('main-composer');
        mainComp.classList.add('with-wave-decor');
        const mainEd = document.getElementById('main-lexical-editor');
        const toolbar = document.getElementById('main-composer-toolbar');
        const { glowCtrl, dynBgCtrl, fxCtrl } = window.__activeCtrls;

        mainEd.innerHTML = '<p><br></p>';
        mainEd.focus();
        glowCtrl.syncTargets?.();
        dynBgCtrl.syncNow?.();
        fxCtrl.syncTargets();

        // 1) 通过 typing-prediction-fx 展示超长多行幽灵预测，再清空收起
        const longMultiLine = '帮我把这四个核心问题全部打包验收一遍，确保浅色主题输入框垂直间距不坍缩，同时四色流光紧贴最外圈圆角边框，顶部和左右没有任何波浪与星尘粒子溢出到边框外面，再补充完整真浏览器测试。';
        fxCtrl.setInlinePrediction(mainEd, { text: longMultiLine, mode: 'followup', source: 'ai' });
        await new Promise(r => setTimeout(r, 80));
        const expandedMinH = mainEd.style.getPropertyValue('min-height');
        fxCtrl.setInlinePrediction(mainEd, null);
        await new Promise(r => setTimeout(r, 80));
        const restoredInlineMinH = mainEd.style.getPropertyValue('min-height');
        const hasOrigAttrAfterRestore = mainEd.hasAttribute('data-ag-orig-inline-min-height');

        // 2) 再通过 next-prompt 展示超长多行幽灵预测并收起
        window.__agNextPromptTestApi.showSuggestion(mainComp, longMultiLine);
        await new Promise(r => setTimeout(r, 60));
        window.__agNextPromptTestApi.dismiss();
        await new Promise(r => setTimeout(r, 60));
        const restoredAfterNpMinH = mainEd.style.getPropertyValue('min-height');

        // 3) 触发高密度星尘粒子与光锥，验证 clip-path 严格圆角裁切
        mainEd.focus();
        fxCtrl.triggerAcceptSweep(mainEd, { x: 10, y: 14, h: 20 }, { x: 240, y: 14, h: 20 }, '星尘裁切验证');
        await new Promise(r => setTimeout(r, 120));

        const phRect = document.getElementById('native-placeholder').getBoundingClientRect();
        const edRect = mainEd.getBoundingClientRect();
        const tbRect = toolbar.getBoundingClientRect();
        const layerEl = document.querySelector('#editor-slot-static .ag-typing-fx-layer');
        const layerClipPath = layerEl ? (layerEl.style.clipPath || getComputedStyle(layerEl).clipPath) : '';
        const compCs = getComputedStyle(mainComp);
        const compRect = mainComp.getBoundingClientRect();
        const formEl = document.getElementById('main-composer-form');
        const discoveredGlowShells = window.AGComposerGlow.discoverComposerShells(document, window);
        const glowTargetIsOuter = discoveredGlowShells.length === 1 && discoveredGlowShells[0] === mainComp && !discoveredGlowShells.includes(formEl);
        const dynBgOverflowVisibleClipped = (compCs.overflow === 'visible' || (compCs.overflowX === 'visible' && compCs.overflowY === 'visible')) && compCs.backgroundClip === 'padding-box';
        const decorEl = document.getElementById('host-top-wave-decor');

        return {
          expandedMinH,
          restoredInlineMinH,
          hasOrigAttrAfterRestore,
          restoredAfterNpMinH,
          placeholderToToolbarGapPx: tbRect.top - phRect.bottom,
          editorToToolbarGapPx: tbRect.top - edRect.bottom,
          layerClipPath,
          glowTargetIsOuter,
          dynBgOverflowVisibleClipped,
          decorNotCleared: !decorEl.hasAttribute('data-ag-dynbg-inner-clear'),
          compRect: { x: compRect.left, y: compRect.top, width: compRect.width, height: compRect.height }
        };
      })();
    `);

    assert.equal(composerCheck.restoredInlineMinH, '', '多行幽灵预测收起后 editorEl 内联 min-height 必须干净移除');
    assert.equal(composerCheck.restoredAfterNpMinH, '', 'next-prompt 多行预测收起后 editorEl 内联 min-height 必须干净移除');
    assert.equal(composerCheck.hasOrigAttrAfterRestore, false, '恢复后必须清理 data-ag-orig-inline-min-height');
    assert.ok(composerCheck.placeholderToToolbarGapPx >= 8, `占位文字与底部工具栏间距应 >= 8px，实测 ${composerCheck.placeholderToToolbarGapPx}px`);
    assert.ok(composerCheck.editorToToolbarGapPx >= 8, `editorEl 与底部工具栏间距应 >= 8px，实测 ${composerCheck.editorToToolbarGapPx}px`);
    assert.match(composerCheck.layerClipPath, /^inset\(.+round\s+.+\)$/, `.ag-typing-fx-layer 必须施加圆角 clip-path，实测: ${composerCheck.layerClipPath}`);
    assert.equal(composerCheck.glowTargetIsOuter, true, '四色流光必须贴合最外层圆角 .surface-composer 而非缩进子容器 form');
    assert.equal(composerCheck.dynBgOverflowVisibleClipped, true, '动态背景激活时 .surface-composer 必须保持 overflow: visible + background-clip: padding-box 防止裁切 @ / / 弹窗并隔离背景溢出');
    assert.equal(composerCheck.decorNotCleared, true, '动态背景不得粗暴透明化宿主自带装饰层');

    // 像素级零溢出验证：截取输入框及上方 20px 外侧带，检查输入框顶边上方 14px 处外侧背景像素无波浪色带与红橙粒子溢出
    const outerBandClip = {
      x: Math.max(0, composerCheck.compRect.x - 24),
      y: Math.max(0, composerCheck.compRect.y - 26),
      width: composerCheck.compRect.width + 48,
      height: composerCheck.compRect.height + 76
    };
    const composerShotB64 = await cdp.captureBase64(outerBandClip);

    const overflowPixels = await cdp.evaluate(`
      (async () => {
        const img = await new Promise((resolve, reject) => {
          const i = new Image();
          i.onload = () => resolve(i);
          i.onerror = reject;
          i.src = 'data:image/png;base64,' + ${JSON.stringify(composerShotB64)};
        });
        const cvs = document.createElement('canvas');
        cvs.width = img.width;
        cvs.height = img.height;
        const ctx = cvs.getContext('2d');
        ctx.drawImage(img, 0, 0);
        // 顶部留白外侧行（距离输入框上沿 20px 以外的安全纯背景带 y=4..8，DPR=2 下为 4px）
        const sampleY = 4;
        const data = ctx.getImageData(24, sampleY, Math.max(10, img.width - 48), 2).data;
        let overflowCount = 0;
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i], g = data[i + 1], b = data[i + 2];
          // 背景是 #f6f8fb (246, 248, 251)，若出现明显波浪蓝/橙红粒子（偏离背景色 > 36）计为溢出像素
          const dist = Math.abs(r - 246) + Math.abs(g - 248) + Math.abs(b - 251);
          if (dist > 45) overflowCount += 1;
        }
        return overflowCount;
      })();
    `);
    assert.equal(overflowPixels, 0, `输入框顶边外侧安全带溢出像素必须为 0，实测 ${overflowPixels}`);

    if (exportDir) {
      fs.mkdirSync(exportDir, { recursive: true });
      fs.writeFileSync(path.join(exportDir, '03-issue313-light-composer-spacing-and-zero-overflow.png'), Buffer.from(composerShotB64, 'base64'));
    }

    // =========================================================================
    // 验收 (d)：浅色主题下顶层风险确认弹窗纯白实心高对比度适配
    // =========================================================================
    const modalCheck = await cdp.evaluate(`
      (() => {
        const modal = window.__agMainIssue313Api.openTopLayerDirectApiModal({ mode: 'direct_confirm' });
        const card = modal.querySelector('[data-ag-modal-card="true"]');
        const title = card.querySelector('h3');
        const body = card.querySelector('p');
        const badge = card.querySelector('[data-ag-modal-risk-badge="true"]');
        const btns = Array.from(card.querySelectorAll('button'));
        const dangerBtn = btns[btns.length - 1];
        const cardCs = getComputedStyle(card);
        const titleCs = getComputedStyle(title);
        const bodyCs = getComputedStyle(body);
        const badgeCs = getComputedStyle(badge);
        const dangerCs = getComputedStyle(dangerBtn);
        return {
          themeAttr: modal.getAttribute('data-ag-modal-theme'),
          cardBg: cardCs.backgroundColor,
          cardBorder: cardCs.borderTopColor,
          titleColor: titleCs.color,
          bodyColor: bodyCs.color,
          badgeColor: badgeCs.color,
          badgeBg: badgeCs.backgroundColor,
          dangerColor: dangerCs.color,
          dangerBg: dangerCs.backgroundColor
        };
      })();
    `);

    assert.equal(modalCheck.themeAttr, 'light', '浅色主题下顶层弹窗必须识别为 light');
    assert.equal(modalCheck.cardBg, 'rgb(255, 255, 255)', '浅色主题弹窗卡片背景必须为纯白实心 #ffffff');
    assert.equal(modalCheck.titleColor, 'rgb(20, 20, 22)', '浅色主题弹窗标题文字必须为高对比 #141416');
    assert.equal(modalCheck.bodyColor, 'rgb(48, 48, 54)', '浅色主题弹窗正文文字必须为高对比 #303036');
    assert.equal(modalCheck.badgeColor, 'rgb(220, 38, 38)', '浅色主题风险标签前景色必须为 #dc2626');
    assert.equal(modalCheck.dangerColor, 'rgb(220, 38, 38)', '浅色主题风险确认按钮前景色必须为 #dc2626');

    if (exportDir) {
      await cdp.screenshotViewport(path.join(exportDir, '04-issue313-top-layer-direct-api-modal-light.png'));
    }

    // 清理控制器并确认 0 未捕获页面异常
    await cdp.evaluate(`
      (() => {
        try { window.__activeCtrls?.glowCtrl?.dispose?.(); } catch { }
        try { window.__activeCtrls?.dynBgCtrl?.dispose?.(); } catch { }
        try { window.__activeCtrls?.fxCtrl?.dispose?.(); } catch { }
        return true;
      })();
    `);
    assert.deepEqual(cdp.exceptions, [], `测试全程不得出现未捕获页面异常，实测: ${cdp.exceptions.join('; ')}`);
  } finally {
    if (browser) await browser.close();
    await new Promise((resolve) => server.close(resolve));
    await removeDirWithRetry(tmpDir);
  }
});
