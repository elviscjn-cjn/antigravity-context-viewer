'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { performance } = require('node:perf_hooks');

const {
  SUPPORTED_VSCODE_LOCALES,
  resolveVscodeLang,
  isRtlLang,
  t,
  getWebviewLocaleStrings,
  normalizePanelLocaleCode,
  loadPanelLocaleBundle,
  clearLocaleCaches,
  getLocaleCacheStats
} = require('../ide/vscode/i18n');
const {
  formatStatusBarState,
  computeStatusBarSignature,
  applyStatusBarState,
  resetStatusBarCommitCache
} = require('../ide/vscode/status-bar');
const {
  buildWebviewHtml,
  serializeBootConfigJson,
  clearWebviewHtmlCaches
} = require('../ide/vscode/webview-html');
const { createExtensionController } = require('../ide/vscode/extension');
const ideBridge = require('../lib/ide-bridge');
const collector = require('../lib/meter-collector');
const quotaLedger = require('../lib/meter-quota-ledger');
const checkLocales = require('../scripts/check-locales');

class MockThemeColor {
  constructor(id) {
    this.id = id;
  }
}

function createInstrumentedStatusBarItem() {
  const state = {
    text: '',
    tooltip: '',
    color: undefined,
    backgroundColor: undefined,
    command: '',
    visible: false,
    disposed: false
  };
  const counts = {
    textWrites: 0,
    tooltipWrites: 0,
    colorWrites: 0,
    backgroundColorWrites: 0,
    showCalls: 0,
    hideCalls: 0,
    disposeCalls: 0
  };
  const item = {
    counts,
    get text() { return state.text; },
    set text(v) { counts.textWrites += 1; state.text = v; },
    get tooltip() { return state.tooltip; },
    set tooltip(v) { counts.tooltipWrites += 1; state.tooltip = v; },
    get color() { return state.color; },
    set color(v) { counts.colorWrites += 1; state.color = v; },
    get backgroundColor() { return state.backgroundColor; },
    set backgroundColor(v) { counts.backgroundColorWrites += 1; state.backgroundColor = v; },
    get command() { return state.command; },
    set command(v) { state.command = v; },
    get visible() { return state.visible; },
    get disposed() { return state.disposed; },
    show() { counts.showCalls += 1; state.visible = true; },
    hide() { counts.hideCalls += 1; state.visible = false; },
    dispose() { counts.disposeCalls += 1; state.disposed = true; }
  };
  return item;
}

test('W6-D status-bar: 签名脏检查跳过重复属性赋值、细粒度更新且支持显隐切换', () => {
  const item = createInstrumentedStatusBarItem();
  const baseSummary = {
    connected: true,
    sessionTitle: 'Alpha Session',
    modelLabel: 'Gemini 3.5 Pro',
    usedTokens: 120000,
    limitTokens: 1000000,
    usagePct: 12,
    quotaSummary: '68%',
    lowestQuotaPct: 68,
    lowQuotaWarning: false
  };

  const formatted = formatStatusBarState(baseSummary, { lowQuotaThresholdPct: 20, lang: 'en' });
  const sigA = computeStatusBarSignature({
    text: formatted.text,
    tooltip: formatted.tooltip,
    color: undefined,
    backgroundColor: undefined
  });

  // 连续提交 200 次相同状态：仅首次写入与 show()，后续 199 次完全跳过
  const firstRes = applyStatusBarState(item, formatted, { visible: true, ThemeColor: MockThemeColor });
  assert.equal(firstRes.updated, true);
  assert.equal(firstRes.visibilityChanged, true);
  assert.equal(firstRes.signature, sigA);

  for (let i = 0; i < 199; i++) {
    const res = applyStatusBarState(item, formatted, { visible: true, ThemeColor: MockThemeColor });
    assert.equal(res.updated, false);
    assert.equal(res.visibilityChanged, false);
  }
  assert.equal(item.counts.textWrites, 1);
  assert.equal(item.counts.tooltipWrites, 1);
  assert.equal(item.counts.backgroundColorWrites, 1);
  assert.equal(item.counts.showCalls, 1);

  // 仅 text 变化而 tooltip 不变时，不重写 tooltip（保护悬浮 Tooltip 不闪烁）
  const textOnlyChanged = { ...formatted, text: '$(pulse) AGY: 121K (12%) · 68%' };
  const textRes = applyStatusBarState(item, textOnlyChanged, { visible: true, ThemeColor: MockThemeColor });
  assert.equal(textRes.updated, true);
  assert.equal(item.counts.textWrites, 2);
  assert.equal(item.counts.tooltipWrites, 1, 'tooltip 未变时不应重写 tooltip');
  assert.equal(item.counts.showCalls, 1, '已处于显示状态时不应重复调用 show()');

  // 进入低额度告警并设置自定义 color -> 更新 backgroundColor 与 color
  const warnSummary = { ...baseSummary, lowestQuotaPct: 10, quotaSummary: '10%' };
  const warnState = {
    ...formatStatusBarState(warnSummary, { lowQuotaThresholdPct: 20, lang: 'en' }),
    color: new MockThemeColor('statusBarItem.warningForeground')
  };
  const warnRes = applyStatusBarState(item, warnState, { visible: true, ThemeColor: MockThemeColor });
  assert.equal(warnRes.updated, true);
  assert.equal(item.backgroundColor?.id, 'statusBarItem.warningBackground');
  assert.equal(item.color?.id, 'statusBarItem.warningForeground');
  assert.equal(item.counts.backgroundColorWrites, 2);
  assert.equal(item.counts.colorWrites, 1);

  // 重复提交告警态不触发任何写入
  const warnDup = applyStatusBarState(item, warnState, { visible: true, ThemeColor: MockThemeColor });
  assert.equal(warnDup.updated, false);
  assert.equal(item.counts.backgroundColorWrites, 2);
  assert.equal(item.counts.colorWrites, 1);

  // 恢复正常态 -> 清除 backgroundColor 与 color
  const recoverRes = applyStatusBarState(item, formatted, { visible: true, ThemeColor: MockThemeColor });
  assert.equal(recoverRes.updated, true);
  assert.equal(item.backgroundColor, undefined);
  assert.equal(item.color, undefined);

  // 隐藏后再重复隐藏仅触发一次 hide()，再恢复显示不重写内容
  const hide1 = applyStatusBarState(item, null, { visible: false, ThemeColor: MockThemeColor });
  const hide2 = applyStatusBarState(item, null, { visible: false, ThemeColor: MockThemeColor });
  assert.equal(hide1.visibilityChanged, true);
  assert.equal(hide2.visibilityChanged, false);
  assert.equal(item.counts.hideCalls, 1);

  const writesBeforeReshow = item.counts.tooltipWrites;
  const reshow = applyStatusBarState(item, formatted, { visible: true, ThemeColor: MockThemeColor });
  assert.equal(reshow.updated, false);
  assert.equal(reshow.visibilityChanged, true);
  assert.equal(item.counts.showCalls, 2);
  assert.equal(item.counts.tooltipWrites, writesBeforeReshow);

  resetStatusBarCommitCache(item);
});

test('W6-D extension: 侧边栏折叠跳过 postMessage + 智能降频 + 可见 0ms 瞬推 + dispose 全量句柄清理', async () => {
  const statusBarItem = createInstrumentedStatusBarItem();
  const disposablesLog = [];
  const trackDisp = (name) => {
    const rec = { name, disposed: false };
    disposablesLog.push(rec);
    return { dispose() { rec.disposed = true; } };
  };

  const activeIntervals = new Map();
  const activeTimeouts = new Set();
  let timerSeq = 0;
  const mockTimers = {
    setInterval(fn, ms) {
      const id = ++timerSeq;
      activeIntervals.set(id, { fn, ms });
      return id;
    },
    clearInterval(id) {
      activeIntervals.delete(id);
    },
    setTimeout(fn, ms) {
      const id = ++timerSeq;
      activeTimeouts.add(id);
      return id;
    },
    clearTimeout(id) {
      activeTimeouts.delete(id);
    }
  };

  let registeredProvider = null;
  const outputChannelRec = { disposed: false, lines: [] };
  let bridgeDisposed = false;
  let sessionRevision = 1;
  let summaryTokenCount = 120000;

  const makeMockWebview = () => {
    const posted = [];
    let msgHandler = null;
    return {
      cspSource: 'vscode-webview://wave6d-test',
      options: null,
      html: '',
      posted,
      asWebviewUri: uri => ({ toString: () => `vscode-webview://wave6d-test/${path.basename(uri.fsPath)}` }),
      postMessage(msg) {
        posted.push(msg);
        return Promise.resolve(true);
      },
      onDidReceiveMessage(fn) {
        msgHandler = fn;
        return trackDisp('webview.onDidReceiveMessage');
      },
      triggerMessage: async msg => { if (msgHandler) await msgHandler(msg); }
    };
  };

  let createdEditorPanel = null;

  const mockVscode = {
    StatusBarAlignment: { Left: 1, Right: 2 },
    ViewColumn: { Active: 1, Beside: 2 },
    ThemeColor: MockThemeColor,
    Uri: {
      file: p => ({ fsPath: p, toString: () => `file://${p}` }),
      parse: u => ({ toString: () => u })
    },
    env: { language: 'en' },
    workspace: {
      workspaceFolders: [{ uri: { fsPath: 'C:\\Work\\Wave6D' } }],
      getConfiguration: () => ({
        get: (k, def) => ({
          refreshIntervalMs: 5000,
          showStatusBar: true,
          defaultPanel: 'context',
          lowQuotaThresholdPct: 20
        }[k] ?? def)
      }),
      onDidChangeConfiguration: () => trackDisp('workspace.onDidChangeConfiguration')
    },
    window: {
      createStatusBarItem: () => statusBarItem,
      createOutputChannel: () => ({
        appendLine: line => outputChannelRec.lines.push(line),
        dispose: () => { outputChannelRec.disposed = true; }
      }),
      registerWebviewViewProvider: (_id, provider) => {
        registeredProvider = provider;
        return trackDisp('window.registerWebviewViewProvider');
      },
      createWebviewPanel: (_type, title) => {
        const wv = makeMockWebview();
        let viewStateHandler = null;
        let disposeHandler = null;
        const panel = {
          title,
          visible: true,
          webview: wv,
          reveal() { this.visible = true; },
          onDidChangeViewState(fn) {
            viewStateHandler = fn;
            return trackDisp('panel.onDidChangeViewState');
          },
          onDidDispose(fn) {
            disposeHandler = fn;
            return trackDisp('panel.onDidDispose');
          },
          emitViewState(nextVisible) {
            this.visible = nextVisible;
            if (viewStateHandler) viewStateHandler({ webviewPanel: this });
          },
          dispose() {
            if (disposeHandler) {
              const h = disposeHandler;
              disposeHandler = null;
              h();
            }
          }
        };
        createdEditorPanel = panel;
        return panel;
      }
    },
    commands: {
      registerCommand: (id) => trackDisp(`cmd:${id}`)
    }
  };

  const ctrl = createExtensionController(mockVscode, {
    timers: mockTimers,
    ideBridgeModule: {
      IDE_BRIDGE_CAPABILITIES: ideBridge.IDE_BRIDGE_CAPABILITIES,
      createIdeBridge: () => ({
        capabilities: ideBridge.IDE_BRIDGE_CAPABILITIES,
        async dispatch(route) {
          if (route === '/ide-sessions') {
            return {
              ok: true,
              connected: true,
              sessions: [{
                id: `sess-rev-${sessionRevision}`,
                title: `Session Revision ${sessionRevision}`,
                workspaceMatched: true,
                stepCount: sessionRevision * 10
              }],
              activeSessionId: `sess-rev-${sessionRevision}`,
              workspaceUnmatched: false,
              noWorkspaceFolder: false
            };
          }
          if (route === '/ide-status-summary') {
            return {
              ok: true,
              connected: true,
              sessionTitle: 'Wave 6D',
              usedTokens: summaryTokenCount,
              limitTokens: 1000000,
              usagePct: Math.round((summaryTokenCount / 1000000) * 100),
              quotaSummary: '75%',
              lowestQuotaPct: 75,
              lowQuotaWarning: false
            };
          }
          return { ok: true };
        },
        dispose() { bridgeDisposed = true; }
      })
    }
  });

  ctrl.register({ subscriptions: [] });
  await ctrl.refreshAll({ force: false });

  // 连续 8 次相同状态栏快照轮询：tooltip 仅在首次与连通切换时写入，不重复刷新
  const tooltipWritesAfterConnect = statusBarItem.counts.tooltipWrites;
  for (let i = 0; i < 8; i++) {
    await ctrl.refreshAll({ force: false });
  }
  assert.equal(statusBarItem.counts.tooltipWrites, tooltipWritesAfterConnect, '相同状态栏指标轮询不应重写 tooltip');
  assert.ok(ctrl.getStateForTest().statusBarSkippedCount >= 8);

  // 挂载侧边栏 Webview（初始可见）
  const sidebarWv = makeMockWebview();
  let visHandler = null;
  const mockSidebarView = {
    visible: true,
    webview: sidebarWv,
    onDidChangeVisibility(fn) {
      visHandler = fn;
      return trackDisp('sidebar.onDidChangeVisibility');
    },
    onDidDispose() {
      return trackDisp('sidebar.onDidDispose');
    }
  };
  registeredProvider.resolveWebviewView(mockSidebarView);
  await ctrl.refreshAll({ force: false });
  assert.equal(ctrl.getStateForTest().currentPollingIntervalMs, 5000);

  // 折叠侧边栏：visible = false -> 自动降频至 15000ms，跳过一切大体积 sessions-update 推送
  mockSidebarView.visible = false;
  visHandler();
  assert.equal(ctrl.getStateForTest().currentPollingIntervalMs, 15000, '侧边栏折叠后应降频至 3x (15000ms)');

  sidebarWv.posted.length = 0;
  for (let rev = 2; rev <= 6; rev++) {
    sessionRevision = rev;
    await ctrl.refreshAll({ force: true });
  }
  assert.equal(sidebarWv.posted.length, 0, '侧边栏不可见期间不应向 Webview 推送任何 sessions-update');
  assert.equal(ctrl.getStateForTest().sidebarPendingSessionsDirty, true);
  assert.ok(ctrl.getStateForTest().skippedHiddenPosts >= 5);

  // 恢复可见：onDidChangeVisibility 触发瞬间（同步 0ms，不 await！）必须立即补推最新 rev=6 一帧
  mockSidebarView.visible = true;
  visHandler();
  const immediateSessionsMsg = sidebarWv.posted.find(m => m.type === 'sessions-update');
  assert.ok(immediateSessionsMsg, '侧边栏变为 visible 后必须 0ms 同步补推最新一帧 sessions-update');
  assert.equal(immediateSessionsMsg.activeSessionId, 'sess-rev-6', '补推的应为最新第 6 帧而非陈旧快照');
  assert.equal(ctrl.getStateForTest().sidebarPendingSessionsDirty, false);
  assert.equal(ctrl.getStateForTest().currentPollingIntervalMs, 5000, '侧边栏恢复可见后应立即恢复正常轮询间隔');

  // 同步验证编辑器 WebviewPanel 隐藏期间跳过推送，恢复可见立即补推
  ctrl.openDashboardPanel('quota');
  assert.ok(createdEditorPanel);
  createdEditorPanel.emitViewState(false);
  createdEditorPanel.webview.posted.length = 0;
  sessionRevision = 7;
  await ctrl.refreshAll({ force: true });
  assert.equal(
    createdEditorPanel.webview.posted.filter(m => m.type === 'sessions-update').length,
    0,
    '不可见 editorPanel 不应推送 sessions-update'
  );
  assert.equal(ctrl.getStateForTest().editorPanelPendingSessionsDirty, true);
  createdEditorPanel.emitViewState(true);
  const flushedPanelMsg = createdEditorPanel.webview.posted.find(m => m.type === 'sessions-update');
  assert.equal(flushedPanelMsg?.activeSessionId, 'sess-rev-7', 'editorPanel 恢复可见后应立即补推最新帧');

  // 停用 / dispose 必须 100% 清理所有定时器与事件句柄
  ctrl.dispose();
  assert.equal(activeIntervals.size, 0, 'dispose 后不应残留任何 setInterval');
  assert.equal(activeTimeouts.size, 0, 'dispose 后不应残留任何 setTimeout');
  assert.equal(statusBarItem.disposed, true);
  assert.equal(outputChannelRec.disposed, true);
  assert.equal(bridgeDisposed, true);
  const leakedDisposables = disposablesLog.filter(d => !d.disposed).map(d => d.name);
  assert.deepEqual(leakedDisposables, [], `存在未释放事件句柄: ${leakedDisposables.join(', ')}`);
});

test('W6-D i18n & webview-html: 21 语内存缓存复用、恶意路径穿越拦截、RTL 与安全模板拼装提速', (tCtx) => {
  clearLocaleCaches();
  clearWebviewHtmlCaches();

  const runtimeDir = path.join(__dirname, '..', 'lib');

  // 1. 路径穿越与非法输入全部拒绝
  const maliciousInputs = [
    '../package',
    '..\\package',
    '../../etc/passwd',
    'ja/../../package',
    'ja\0.json',
    '/etc/passwd',
    'C:\\Windows\\win.ini',
    '..',
    'invalid-locale-xx',
    'a;rm -rf /'
  ];
  for (const bad of maliciousInputs) {
    assert.equal(normalizePanelLocaleCode(bad), null, `非法语言码应被拦截: ${bad}`);
    assert.equal(loadPanelLocaleBundle(bad, runtimeDir), null, `非法路径应拒绝加载: ${bad}`);
  }
  assert.equal(getLocaleCacheStats().panelRejected, maliciousInputs.length);

  // 内置三语无需外部 JSON
  for (const builtin of ['en', 'en-US', 'zh-CN', 'zh-TW', 'zh-HK']) {
    assert.equal(normalizePanelLocaleCode(builtin), null);
    assert.equal(loadPanelLocaleBundle(builtin, runtimeDir), null);
  }

  // 2. 规范化语言码缓存命中，避免重复同步读盘 JSON.parse
  let readFileCalls = 0;
  const origReadFileSync = fs.readFileSync;
  fs.readFileSync = function wrappedReadFileSync(...args) {
    readFileCalls += 1;
    return origReadFileSync.apply(this, args);
  };
  tCtx.after(() => { fs.readFileSync = origReadFileSync; });

  const ja1 = loadPanelLocaleBundle('ja', runtimeDir);
  assert.ok(ja1 && typeof ja1 === 'object');
  assert.equal(readFileCalls, 1, '首次加载 ja 应读盘 1 次');

  const ja2 = loadPanelLocaleBundle('ja', runtimeDir);
  const ja3 = loadPanelLocaleBundle('ja-JP', runtimeDir);
  const ja4 = loadPanelLocaleBundle('JA_jp', runtimeDir);
  assert.strictEqual(ja2, ja1, '重复加载应返回同一缓存对象');
  assert.strictEqual(ja3, ja1, '地区变体 ja-JP 应规范化命中 ja 缓存');
  assert.strictEqual(ja4, ja1, '大小写/下划线变体 JA_jp 应规范化命中 ja 缓存');
  assert.equal(readFileCalls, 1, '缓存命中期间读盘次数应保持为 1');

  // 覆盖全部 18 种扩展语言包（21 总语言除去 3 内置语）
  const extraLocales = SUPPORTED_VSCODE_LOCALES.filter(c => !['en', 'zh-CN', 'zh-TW'].includes(c));
  assert.equal(extraLocales.length, 18);
  for (const code of extraLocales) {
    const bundleA = loadPanelLocaleBundle(code, runtimeDir);
    assert.ok(bundleA && typeof bundleA === 'object', `应加载 ${code} 外部语言包`);
    const readsAfterFirst = readFileCalls;
    const bundleB = loadPanelLocaleBundle(code, runtimeDir);
    assert.strictEqual(bundleB, bundleA, `${code} 二次读取应命中缓存`);
    assert.equal(readFileCalls, readsAfterFirst, `${code} 二次读取不应触盘`);
  }

  // getWebviewLocaleStrings 同样按规范化语言码缓存对象引用
  assert.strictEqual(getWebviewLocaleStrings('ar-SA'), getWebviewLocaleStrings('ar'));
  assert.equal(isRtlLang('ar-EG'), true);
  assert.equal(resolveVscodeLang('no-NO'), 'nb-NO');

  // 3. 安全模板拼装提速、严格 CSP 与阿拉伯语 RTL 校验
  const arBundle = loadPanelLocaleBundle('ar', runtimeDir);
  const htmlAr = buildWebviewHtml({
    cspSource: 'vscode-webview://rtl-origin',
    coreUri: 'vscode-webview://rtl-origin/core.js',
    bootstrapUri: 'vscode-webview://rtl-origin/bootstrap.js',
    rendererUri: 'vscode-webview://rtl-origin/renderer.js',
    nonce: 'nonce-ar-001',
    lang: 'ar-SA',
    preloadedPanelLocales: { ar: arBundle },
    bootConfig: { xss: '</script><img src=x onerror=alert(1)>' }
  });
  assert.match(htmlAr, /<html lang="ar" dir="rtl">/);
  assert.match(htmlAr, /default-src 'none'/);
  assert.match(htmlAr, /script-src 'nonce-nonce-ar-001' vscode-webview:\/\/rtl-origin/);
  assert.equal(htmlAr.includes('</script><img'), false);
  assert.ok(htmlAr.includes('\\u003c/script\\u003e'));
  assert.ok(htmlAr.includes('id="ag-ide-panel-locales"'));

  // 重复构建 50 次带 7000+ 键大语言包的 Webview HTML 基准计时
  const t0 = performance.now();
  let lastHtmlLen = 0;
  for (let i = 0; i < 50; i++) {
    const html = buildWebviewHtml({
      cspSource: 'vscode-webview://bench-origin',
      coreUri: 'vscode-webview://bench-origin/core.js',
      bootstrapUri: 'vscode-webview://bench-origin/bootstrap.js',
      rendererUri: 'vscode-webview://bench-origin/renderer.js',
      nonce: `nonce-${i}`,
      lang: 'ja',
      preloadedPanelLocales: { ja: ja1 },
      bootConfig: { viewMode: 'sidebar', activeSessionId: `sess-${i}` }
    });
    assert.ok(html.includes(`nonce-${i}`), '每次构建必须使用独立 nonce');
    lastHtmlLen = html.length;
  }
  const htmlBenchMs = performance.now() - t0;
  assert.ok(lastHtmlLen > 100000);
  assert.ok(htmlBenchMs < 2000, `50 次大语言包 Webview HTML 构建耗时过长: ${htmlBenchMs.toFixed(2)}ms`);

  // 验证单遍 JSON 转义与经典语义一致
  const escaped = serializeBootConfigJson({ a: '</script>&\u2028\u2029' });
  assert.equal(escaped, '{"a":"\\u003c/script\\u003e\\u0026\\u2028\\u2029"}');
  assert.ok(t('zh-CN', 'status.disconnected').length > 0);
});

test('W6-D 10,000 轮全栈压测: transcript.jsonl 流式增量采集 + 零未关闭文件句柄 + 配额账本聚合 + 21 语 7,049 键全检', (tCtx) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-wave6d-10k-'));
  tCtx.after(() => {
    collector.clearIncrementalReadCachesForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // ===== 1. 10,000 轮模拟长会话 transcript.jsonl 流式增量采集与句柄泄漏检测 =====
  const convId = '11111111-2222-3333-4444-555555555555';
  const logsDir = path.join(tmpDir, 'brain', convId, '.system_generated', 'logs');
  fs.mkdirSync(logsDir, { recursive: true });
  const transcriptPath = path.join(logsDir, 'transcript.jsonl');

  const TOTAL_TURNS = 10000;
  const BASE_TURNS = 9900;
  const INCR_BATCHES = 10;
  const INCR_BATCH_SIZE = 10;
  const baseEpochMs = Date.UTC(2026, 11, 1, 0, 0, 0);

  const makeTurnLine = (idx) => JSON.stringify({
    created_at: new Date(baseEpochMs + idx * 1000).toISOString(),
    stepIndex: idx + 1,
    model: idx % 2 === 0 ? 'gemini-3.5-pro' : 'claude-sonnet-4-6',
    input_tokens: 1200 + (idx % 500),
    output_tokens: 240 + (idx % 120),
    cache_read_tokens: 800 + (idx % 300),
    note: `第${idx + 1}轮上下文增量基准验证 payload-${idx}`
  }) + '\n';

  const baseChunks = new Array(BASE_TURNS);
  for (let i = 0; i < BASE_TURNS; i++) {
    baseChunks[i] = makeTurnLine(i);
  }
  fs.writeFileSync(transcriptPath, baseChunks.join(''), 'utf8');

  // 追踪底层 openSync / closeSync 句柄配对（不覆盖 isFsMonkeyPatched 检查的 7 个方法，保持原生流式路径）
  const openFds = new Set();
  let openCount = 0;
  let closeCount = 0;
  const origOpenSync = fs.openSync;
  const origCloseSync = fs.closeSync;
  fs.openSync = function trackedOpenSync(...args) {
    const fd = origOpenSync.apply(this, args);
    openCount += 1;
    openFds.add(fd);
    return fd;
  };
  fs.closeSync = function trackedCloseSync(fd, ...rest) {
    openFds.delete(fd);
    closeCount += 1;
    return origCloseSync.call(this, fd, ...rest);
  };
  tCtx.after(() => {
    fs.openSync = origOpenSync;
    fs.closeSync = origCloseSync;
  });

  collector.clearIncrementalReadCachesForTest();
  const localCache = new Map();

  // 冷读 9,900 轮
  const coldStat = fs.statSync(transcriptPath);
  const tColdStart = performance.now();
  const coldRes = collector.loadIncrementalTranscriptRecords(transcriptPath, coldStat, localCache);
  const coldReadMs = performance.now() - tColdStart;
  assert.equal(coldRes.mode, 'full');
  assert.equal(coldRes.records.length, BASE_TURNS);
  assert.equal(openFds.size, 0, '冷读后不应有未关闭文件句柄');

  // 无变更缓存命中
  const hitRes = collector.loadIncrementalTranscriptRecords(transcriptPath, coldStat, localCache);
  assert.equal(hitRes.mode, 'cache-hit');
  assert.equal(hitRes.bytesRead, 0);

  // 分 10 批流式追加 100 轮直至满 10,000 轮
  let incrTotalMs = 0;
  let incrTotalBytes = 0;
  let cursorIdx = BASE_TURNS;
  let latestRes = coldRes;

  for (let b = 0; b < INCR_BATCHES; b++) {
    let deltaText = '';
    for (let j = 0; j < INCR_BATCH_SIZE; j++) {
      deltaText += makeTurnLine(cursorIdx++);
    }
    fs.appendFileSync(transcriptPath, deltaText, 'utf8');
    // 确保 mtimeMs 在粗粒度文件系统上也变化
    const stNow = fs.statSync(transcriptPath);
    const nextStat = {
      size: stNow.size,
      mtimeMs: stNow.mtimeMs + (b + 1) * 10,
      ino: stNow.ino
    };
    const tIncrStart = performance.now();
    latestRes = collector.loadIncrementalTranscriptRecords(transcriptPath, nextStat, localCache);
    incrTotalMs += performance.now() - tIncrStart;
    incrTotalBytes += latestRes.bytesRead;

    assert.equal(latestRes.mode, 'incremental', `第 ${b + 1} 批追加必须走增量续读`);
    assert.equal(latestRes.records.length, BASE_TURNS + (b + 1) * INCR_BATCH_SIZE);
    assert.equal(openFds.size, 0, `第 ${b + 1} 批增量续读后不应有未关闭句柄`);
  }

  const finalSize = fs.statSync(transcriptPath).size;
  assert.equal(latestRes.records.length, TOTAL_TURNS, '最终累计记录数必须精确等于 10,000 轮');
  assert.ok(
    incrTotalBytes < finalSize * 0.05,
    `10 批增量续读总字节 (${incrTotalBytes}) 应远小于全文件 (${finalSize})`
  );
  assert.ok(incrTotalMs < 1000, `10 批增量续读总耗时应处于毫秒级预算内: ${incrTotalMs.toFixed(2)}ms`);
  assert.equal(openFds.size, 0, '压测结束后未关闭句柄数必须为 0');
  assert.equal(openCount, closeCount, `openSync (${openCount}) 与 closeSync (${closeCount}) 必须完全配对`);

  // ===== 2. 10,000 条配额样本账本聚合基准 =====
  const QUOTA_SAMPLES = 10000;
  const thirtyDaysMs = 30 * 86400000;
  const endTs = Date.UTC(2026, 11, 21, 0, 0, 0);
  const startTs = endTs - thirtyDaysMs;
  const stepMs = Math.floor(thirtyDaysMs / QUOTA_SAMPLES);
  const quotaSamples = new Array(QUOTA_SAMPLES);
  const accounts = ['acct_primary', 'acct_secondary'];
  const pools = ['shared_gemini_main', 'shared_3p_pool'];

  for (let i = 0; i < QUOTA_SAMPLES; i++) {
    quotaSamples[i] = {
      sampledAtMs: startTs + i * stepMs,
      accountScopeKey: accounts[i & 1],
      poolKey: pools[(i >> 1) & 1],
      windowKey: i % 3 === 0 ? '5h' : 'weekly',
      deltaPp: 0.1 + ((i % 7) * 0.05)
    };
  }

  const tQuotaStart = performance.now();
  const q5h = quotaLedger.queryQuotaWindowSamples(quotaSamples, {
    windowRange: '5h',
    nowMs: endTs,
    includeSamples: false
  });
  const q7d = quotaLedger.queryQuotaWindowSamples(quotaSamples, {
    windowRange: '7d',
    nowMs: endTs,
    includeSamples: false
  });
  const q30d = quotaLedger.queryQuotaWindowSamples(quotaSamples, {
    windowRange: '30d',
    nowMs: endTs,
    includeSamples: false
  });
  // 连续 1,000 步状态机转移推进
  let cursor = null;
  let totalTransitionsDelta = 0;
  for (let i = 0; i < 1000; i++) {
    const cycleIdx = i % 100;
    const remFrac = Number((1 - cycleIdx * 0.008).toFixed(6));
    const tr = quotaLedger.computeSnapshotTransition({
      prevCursor: cursor,
      nextSample: {
        source: 'host_quota_summary',
        isFresh: true,
        accountScopeKey: 'acct_primary',
        poolKey: 'shared_gemini_main',
        windowKey: '5h',
        sampledAtMs: startTs + (i + 1) * 60000,
        remainingFraction: remFrac,
        precisionDecimals: 4
      },
      tzOffsetMinutes: 480
    });
    cursor = tr.nextCursor;
    for (const d of tr.slotDeltas) totalTransitionsDelta += d.deltaPp;
  }
  const quotaBenchMs = performance.now() - tQuotaStart;

  assert.equal(q5h.stats.strategy, 'binary_search');
  assert.equal(q7d.stats.strategy, 'binary_search');
  assert.equal(q30d.stats.strategy, 'binary_search');
  assert.ok(q5h.stats.skippedHeadCount > 9800, `5h 窗口应通过二分跳过绝大多数历史样本: skipped=${q5h.stats.skippedHeadCount}`);
  assert.equal(q30d.matchedCount, QUOTA_SAMPLES);
  assert.ok(totalTransitionsDelta > 0);
  assert.ok(quotaBenchMs < 500, `10,000 条配额账本聚合耗时过长: ${quotaBenchMs.toFixed(2)}ms`);

  // 参考线性求和核对 Kahan 补偿精度
  const ref30dSum = quotaSamples.reduce((acc, s) => acc + s.deltaPp, 0);
  assert.ok(
    Math.abs(q30d.totalConsumedPp - ref30dSum) < 1e-6,
    `30d 聚合总消耗与参考求和偏差过大: got=${q30d.totalConsumedPp}, ref=${ref30dSum}`
  );

  // ===== 3. 21 国语言全量 7,049 键无漏键无错位断言 =====
  const tLocaleStart = performance.now();
  const catalog = checkLocales.buildSourceCatalog();
  const requiredKeys = Object.keys(catalog.keyMap).sort();
  const localeReport = checkLocales.validateAllLocales();
  const localeBenchMs = performance.now() - tLocaleStart;

  assert.equal(localeReport.ok, true, '21 国语言全量完整性校验必须通过');
  assert.equal(localeReport.totalLanguages, 21, '必须完整覆盖 21 种语言');
  assert.ok(localeReport.totalKeys >= 7049, `键总数应不少于 7,049，实测 ${localeReport.totalKeys}`);

  for (const [code, langReport] of Object.entries(localeReport.languages)) {
    assert.equal(langReport.ok, true, `语言 ${code} 校验失败`);
    assert.equal(langReport.missingKeys, 0, `语言 ${code} 存在漏键`);
    assert.equal(langReport.emptyKeys, 0, `语言 ${code} 存在空值键`);
    assert.equal(langReport.placeholderMismatches, 0, `语言 ${code} 存在占位符错位`);
    assert.equal(langReport.missingPhrases, 0, `语言 ${code} 存在短语缺失`);
  }

  // 逐文件核对 18 份扩展语言包键集完全对齐且无错位多余键
  const localesDir = path.join(__dirname, '..', 'src', 'renderer', 'locales');
  for (const langSpec of checkLocales.EXTRA_LANGUAGES) {
    const bundle = JSON.parse(fs.readFileSync(path.join(localesDir, `${langSpec.code}.json`), 'utf8'));
    const actualKeys = Object.keys(bundle).filter(k => k !== '__phrases__').sort();
    assert.deepEqual(actualKeys, requiredKeys, `${langSpec.code}.json 键集合与基准目录存在错位或遗漏`);
  }

  console.log(JSON.stringify({
    bench: 'wave6d-10k-stress',
    transcriptTurns: TOTAL_TURNS,
    transcriptBytes: finalSize,
    coldReadMs: Number(coldReadMs.toFixed(2)),
    incr10BatchesTotalMs: Number(incrTotalMs.toFixed(2)),
    incrAvgPerBatchMs: Number((incrTotalMs / INCR_BATCHES).toFixed(3)),
    incrBytesRead: incrTotalBytes,
    openCloseFdPairs: `${openCount}/${closeCount}`,
    unclosedFds: openFds.size,
    quotaSamples: QUOTA_SAMPLES,
    quotaAggregateMs: Number(quotaBenchMs.toFixed(2)),
    localesLanguages: localeReport.totalLanguages,
    localesTotalKeys: localeReport.totalKeys,
    localesAuditMs: Number(localeBenchMs.toFixed(2))
  }));
});
