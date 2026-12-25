'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');

const rootPkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));

const { SUPPORTED_VSCODE_LOCALES, resolveVscodeLang, normalizePanelLocaleCode, t } = require('../ide/vscode/i18n');
const { formatCompactTokens, formatStatusBarState } = require('../ide/vscode/status-bar');
const { buildWebviewHtml, serializeBootConfigJson } = require('../ide/vscode/webview-html');
const {
  VIEW_TYPE_SIDEBAR,
  VIEW_TYPE_PANEL,
  resolveRuntimeDir,
  isAllowedExternalUrl,
  createExtensionController
} = require('../ide/vscode/extension');
const { buildRenderer, slimIdeJsSource, slimIdeHtmlSource } = require('../scripts/build-renderer');
const { buildVsix, createZipBuffer } = require('../scripts/build-vscode');
const ideBridge = require('../lib/ide-bridge');
const collector = require('../lib/meter-collector');
const core = require('../lib/meter-core');

const EXPECTED_32_LOCALES = [
  'zh-CN', 'zh-TW', 'en', 'ja', 'ko', 'es', 'fr', 'de', 'pt-BR', 'it',
  'ru', 'uk', 'ar', 'hi', 'id', 'vi', 'th', 'tr', 'nl', 'pl', 'nb-NO',
  'es-419', 'bn', 'cs', 'fi', 'fil', 'kk', 'ms', 'ro', 'si', 'sv', 'uz'
];

test('vscode i18n 与 package.nls: 完整覆盖 32 种语言，版本号对齐项目版本且无旧名称残留', () => {
  assert.deepEqual([...SUPPORTED_VSCODE_LOCALES], EXPECTED_32_LOCALES);
  assert.equal(resolveVscodeLang('zh-cn'), 'zh-CN');
  assert.equal(resolveVscodeLang('zh-tw'), 'zh-TW');
  assert.equal(resolveVscodeLang('pt-br'), 'pt-BR');
  assert.equal(resolveVscodeLang('ar-SA'), 'ar');
  assert.equal(resolveVscodeLang('ja'), 'ja');
  assert.equal(resolveVscodeLang('nb'), 'nb-NO');
  assert.equal(resolveVscodeLang('no'), 'nb-NO');
  assert.equal(resolveVscodeLang('nb-no'), 'nb-NO');
  assert.equal(resolveVscodeLang('no-NO'), 'nb-NO');
  assert.equal(resolveVscodeLang('es-419'), 'es-419');
  assert.equal(resolveVscodeLang('es-mx'), 'es-419');
  assert.equal(resolveVscodeLang('es-AR'), 'es-419');
  assert.equal(resolveVscodeLang('es-co'), 'es-419');
  assert.equal(resolveVscodeLang('es-cl'), 'es-419');
  assert.equal(resolveVscodeLang('es-ES'), 'es');
  assert.equal(resolveVscodeLang('tl'), 'fil');
  assert.equal(resolveVscodeLang('tl-PH'), 'fil');
  assert.equal(resolveVscodeLang('fil-PH'), 'fil');
  assert.equal(resolveVscodeLang('cz'), 'cs');
  assert.equal(resolveVscodeLang('cs-CZ'), 'cs');
  assert.equal(resolveVscodeLang('bn-BD'), 'bn');
  assert.equal(resolveVscodeLang('fi-FI'), 'fi');
  assert.equal(resolveVscodeLang('kk-KZ'), 'kk');
  assert.equal(resolveVscodeLang('ms-MY'), 'ms');
  assert.equal(resolveVscodeLang('ro-RO'), 'ro');
  assert.equal(resolveVscodeLang('si-LK'), 'si');
  assert.equal(resolveVscodeLang('sv-SE'), 'sv');
  assert.equal(resolveVscodeLang('uz-UZ'), 'uz');
  assert.equal(resolveVscodeLang('unknown-xx'), 'en');
  assert.equal(normalizePanelLocaleCode('es-419'), 'es-419');
  assert.equal(normalizePanelLocaleCode('es-MX'), 'es-419');
  assert.equal(normalizePanelLocaleCode('fil'), 'fil');
  assert.equal(normalizePanelLocaleCode('tl-PH'), 'fil');

  const extPkgPath = path.join(__dirname, '..', 'ide', 'vscode', 'package.json');
  const extPkgRaw = fs.readFileSync(extPkgPath, 'utf8');
  const extPkg = JSON.parse(extPkgRaw);
  assert.equal(extPkg.version, rootPkg.version, 'ide/vscode/package.json 版本必须与根 package.json 一致');
  assert.equal(extPkg.icon, 'media/logo.png', 'ide/vscode/package.json 应声明最新品牌图标 media/logo.png');
  assert.equal(extPkg.capabilities?.untrustedWorkspaces?.supported, true, '只读查看扩展应支持在受限工作区激活');
  for (const iconRel of ['media/logo.png', 'media/icon-dark.png', 'media/icon-light.png', 'media/icon.svg']) {
    assert.equal(fs.existsSync(path.join(__dirname, '..', 'ide', 'vscode', iconRel)), true, `缺少图标资源 ${iconRel}`);
  }
  assert.equal(extPkgRaw.includes('0.9.3'), false, '不应残留 0.9.3 版本号');
  assert.equal(/Context Meter/i.test(extPkgRaw), false, '不应残留旧名称 Context Meter');

  const defaultNlsPath = path.join(__dirname, '..', 'ide', 'vscode', 'package.nls.json');
  assert.equal(fs.existsSync(defaultNlsPath), true, '应存在默认 package.nls.json');
  const defaultNls = JSON.parse(fs.readFileSync(defaultNlsPath, 'utf8'));
  const nlsKeys = Object.keys(defaultNls);
  assert.ok(nlsKeys.length >= 12);

  for (const cmd of (extPkg.contributes?.commands || [])) {
    assert.match(cmd.title, /^%[^%]+%$/, `命令 ${cmd.command} 标题应使用 NLS 键`);
    const key = cmd.title.slice(1, -1);
    assert.ok(defaultNls[key], `package.nls.json 缺少键 ${key}`);
  }
  const viewTitleMenus = extPkg.contributes?.menus?.['view/title'] || [];
  for (const expectedCmd of [
    'antigravityContextViewer.refresh',
    'antigravityContextViewer.exportSession',
    'antigravityContextViewer.openDashboard',
    'antigravityContextViewer.switchAccount'
  ]) {
    assert.equal(
      viewTitleMenus.some(m => m.command === expectedCmd && m.when === 'view == antigravityContextViewer.sidebarView'),
      true,
      `view/title 缺少命令 ${expectedCmd}`
    );
  }

  const vscodeLocaleMap = {
    'zh-CN': 'zh-cn',
    'zh-TW': 'zh-tw',
    'ja': 'ja',
    'ko': 'ko',
    'es': 'es',
    'fr': 'fr',
    'de': 'de',
    'pt-BR': 'pt-br',
    'it': 'it',
    'ru': 'ru',
    'uk': 'uk',
    'ar': 'ar',
    'hi': 'hi',
    'id': 'id',
    'vi': 'vi',
    'th': 'th',
    'tr': 'tr',
    'nl': 'nl',
    'pl': 'pl',
    'nb-NO': 'nb',
    'es-419': 'es-419',
    'bn': 'bn',
    'cs': 'cs',
    'fi': 'fi',
    'fil': 'fil',
    'kk': 'kk',
    'ms': 'ms',
    'ro': 'ro',
    'si': 'si',
    'sv': 'sv',
    'uz': 'uz'
  };
  for (const [code, fileSuffix] of Object.entries(vscodeLocaleMap)) {
    const nlsFile = path.join(__dirname, '..', 'ide', 'vscode', `package.nls.${fileSuffix}.json`);
    assert.equal(fs.existsSync(nlsFile), true, `缺少 ${code} 的 ${path.basename(nlsFile)}`);
    const dict = JSON.parse(fs.readFileSync(nlsFile, 'utf8'));
    for (const k of nlsKeys) {
      assert.ok(typeof dict[k] === 'string' && dict[k].trim().length > 0, `${path.basename(nlsFile)} 缺少键 ${k}`);
      assert.equal(/Context Meter/i.test(dict[k]), false, `${path.basename(nlsFile)} 不应残留旧名 Context Meter`);
    }
  }

  const nlsNb = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'ide', 'vscode', 'package.nls.nb.json'), 'utf8'));
  const nlsNbNo = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'ide', 'vscode', 'package.nls.nb-no.json'), 'utf8'));
  const nlsNo = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'ide', 'vscode', 'package.nls.no.json'), 'utf8'));
  assert.deepEqual(nlsNbNo, nlsNb, 'package.nls.nb-no.json 必须与 package.nls.nb.json 内容一致');
  assert.deepEqual(nlsNo, nlsNb, 'package.nls.no.json 必须与 package.nls.nb.json 内容一致');
  assert.deepEqual(Object.keys(nlsNo).sort(), [...nlsKeys].sort(), 'package.nls.no.json 键集合必须与 package.nls.json 100% 一致');

  for (const code of EXPECTED_32_LOCALES) {
    assert.ok(t(code, 'status.disconnected').length > 0);
    assert.ok(t(code, 'account.switchConfirmBtn').length > 0);
    assert.ok(t(code, 'session.autoTrack').length > 0);
  }
});

test('status-bar: 多语言断连/正常/低额度/高上下文/未知额度与 0% 额度状态', () => {
  assert.equal(formatCompactTokens(null), '--');
  assert.equal(formatCompactTokens(850), '850');
  assert.equal(formatCompactTokens(624942), '625K');
  assert.equal(formatCompactTokens(1250000), '1.3M');

  const offZh = formatStatusBarState({ connected: false }, { lang: 'zh-CN' });
  assert.equal(offZh.isWarning, false);
  assert.match(offZh.text, /未连接/);
  assert.equal(/Context Meter/i.test(offZh.tooltip), false);

  const offEn = formatStatusBarState({ connected: false }, { lang: 'en' });
  assert.equal(offEn.isWarning, false);
  assert.match(offEn.text, /Disconnected/i);
  assert.equal(/未连接/.test(offEn.text), false);

  const offAr = formatStatusBarState({ connected: false }, { lang: 'ar' });
  assert.equal(offAr.isWarning, false);
  assert.notEqual(offAr.text, offEn.text);

  const okState = formatStatusBarState({
    connected: true,
    sessionTitle: 'Repo Work',
    modelLabel: 'Gemini 3.5 Pro',
    usedTokens: 120000,
    limitTokens: 1000000,
    usagePct: 12,
    quotaSummary: '62%',
    lowestQuotaPct: 62,
    lowQuotaWarning: false,
    backendVersion: rootPkg.version,
    pools: [{ title: 'Gemini Models', percentText: '62%', windowShort: '7d', countdownText: '4d' }]
  }, { lowQuotaThresholdPct: 20, lang: 'en' });
  assert.equal(okState.isWarning, false);
  assert.match(okState.text, /^\$\(pulse\) AGY: 120K \(12%\) · 62%$/);
  assert.match(okState.tooltip, /Antigravity Context Viewer/);
  assert.match(okState.tooltip, /Gemini Models: 62%/);

  const lowQuota = formatStatusBarState({
    connected: true,
    usedTokens: 50000,
    limitTokens: 1000000,
    usagePct: 5,
    quotaSummary: '15% (5h)',
    lowestQuotaPct: 15,
    lowQuotaWarning: false
  }, { lowQuotaThresholdPct: 20, lang: 'zh-CN' });
  assert.equal(lowQuota.isWarning, true);
  assert.match(lowQuota.text, /^\$\(warning\)/);

  const highCtx = formatStatusBarState({
    connected: true,
    usedTokens: 900000,
    limitTokens: 1000000,
    usagePct: 90,
    quotaSummary: '80%',
    lowestQuotaPct: 80
  }, { lowQuotaThresholdPct: 20, lang: 'zh-CN' });
  assert.equal(highCtx.isWarning, true);

  const unknownQuota = formatStatusBarState({
    connected: true,
    usedTokens: 100000,
    limitTokens: 200000,
    usagePct: 50,
    quotaSummary: '未知',
    lowestQuotaPct: null,
    lowQuotaWarning: false
  }, { lowQuotaThresholdPct: 20, lang: 'en' });
  assert.equal(unknownQuota.isWarning, false);
  assert.match(unknownQuota.text, /Unknown/i);

  const explicitZeroQuota = formatStatusBarState({
    connected: true,
    usedTokens: 100000,
    limitTokens: 200000,
    usagePct: 50,
    quotaSummary: '0%',
    lowestQuotaPct: 0,
    lowQuotaWarning: false
  }, { lowQuotaThresholdPct: 20, lang: 'zh-CN' });
  assert.equal(explicitZeroQuota.isWarning, true);
  assert.match(explicitZeroQuota.text, /^\$\(warning\)/);

  const multiBucket = formatStatusBarState({
    connected: true,
    usedTokens: 50000,
    limitTokens: 200000,
    usagePct: 25,
    quotaSummary: '80% (5h)',
    lowestQuotaPct: 62,
    planTierSummary: 'Google AI Ultra',
    pools: [{
      poolKey: 'shared_gemini_main',
      title: 'Gemini',
      buckets: [
        { windowShort: '5h', percentText: '80%', countdownText: '2h' },
        { windowShort: '7d', percentText: '62%', countdownText: '4d' }
      ]
    }]
  }, { lowQuotaThresholdPct: 20, lang: 'en' });
  assert.match(multiBucket.tooltip, /Plan: Google AI Ultra/);
  assert.match(multiBucket.tooltip, /Gemini: 5h 80% · Reset 2h \| 7d 62% · Reset 4d/);
});

test('webview-html: 严格 CSP、多语言含阿拉伯语 RTL、转义闭合 script、无旧品牌名', () => {
  const escaped = serializeBootConfigJson({ note: '</script><script>alert(1)</script>' });
  assert.equal(escaped.includes('</script>'), false);
  assert.ok(escaped.includes('\\u003c/script\\u003e'));

  const htmlEn = buildWebviewHtml({
    cspSource: 'vscode-webview://test-origin',
    coreUri: 'vscode-webview://test-origin/core.js',
    bootstrapUri: 'vscode-webview://test-origin/bootstrap.js',
    rendererUri: 'vscode-webview://test-origin/renderer.js',
    nonce: 'abc123nonce',
    lang: 'en',
    bootConfig: { activeSessionId: '11111111-1111-1111-1111-111111111111', payload: '</script>' }
  });
  assert.match(htmlEn, /<html lang="en" dir="ltr">/);
  assert.match(htmlEn, /<title>Antigravity Context Viewer<\/title>/);
  assert.equal(/Context Meter/i.test(htmlEn), false);
  assert.match(htmlEn, /script-src 'nonce-abc123nonce' vscode-webview:\/\/test-origin/);
  assert.match(htmlEn, /--vscode-sideBar-background/);
  assert.equal(htmlEn.indexOf('core.js') < htmlEn.indexOf('bootstrap.js'), true);
  assert.equal(htmlEn.indexOf('bootstrap.js') < htmlEn.indexOf('renderer.js'), true);
  assert.match(htmlEn, /id="ag-ide-view-tabs"/);
  assert.match(htmlEn, /data-ide-panel="context"/);
  assert.match(htmlEn, /data-ide-panel="quota"/);
  assert.match(htmlEn, /data-ide-panel="tokens"/);
  assert.match(htmlEn, /id="ag-ide-status-dot"/);
  assert.match(htmlEn, /id="ag-ide-boot-overlay"/);
  assert.match(htmlEn, /id="ag-ide-boot-retry"/);

  const htmlAr = buildWebviewHtml({
    cspSource: 'vscode-webview://test-origin',
    coreUri: 'vscode-webview://test-origin/core.js',
    bootstrapUri: 'vscode-webview://test-origin/bootstrap.js',
    rendererUri: 'vscode-webview://test-origin/renderer.js',
    nonce: 'abc123nonce',
    lang: 'ar',
    bootConfig: {}
  });
  assert.match(htmlAr, /<html lang="ar" dir="rtl">/);
});

test('ide-bridge 严格工作区隔离: 无进程、无打开文件夹、多窗口不同项目均不拿别的项目会话顶替', async () => {
  const projA = 'C:\\Work\\ProjectAlpha';
  const projB = 'C:\\Work\\ProjectBeta';
  const sessA = '11111111-1111-1111-1111-111111111111';

  const noProc = await ideBridge.listIdeSessions({
    workspacePath: projA,
    strictWorkspaceIsolation: true,
    discoverLiveDaemonHubs: () => [],
    inspectProcessCommandLines: async () => new Map()
  });
  assert.equal(noProc.ok, true);
  assert.equal(noProc.connected, false);
  assert.equal(noProc.activeSessionId, null);
  assert.deepEqual(noProc.sessions, []);

  const fakeHub = { pid: 9999, port: 51234, origin: 'http://127.0.0.1:51234', hostKind: 'desktop' };
  const fakeConnect = async () => ({
    async call(method) {
      if (method === 'GetAllCascadeTrajectories') {
        return {
          trajectorySummaries: {
            [sessA]: {
              summary: 'Alpha Task',
              workspaces: [{ workspaceFolderAbsoluteUri: 'file:///C:/Work/ProjectAlpha' }],
              lastModifiedTime: '2026-12-09T10:00:00Z',
              stepCount: 5
            }
          }
        };
      }
      return {};
    }
  });

  const winA = await ideBridge.listIdeSessions({
    workspacePath: projA,
    strictWorkspaceIsolation: true,
    discoverLiveDaemonHubs: () => [fakeHub],
    inspectProcessCommandLines: async () => new Map(),
    connect: fakeConnect
  });
  assert.equal(winA.connected, true);
  assert.equal(winA.activeSessionId, sessA);
  assert.equal(winA.workspaceUnmatched, false);

  const winB = await ideBridge.listIdeSessions({
    workspacePath: projB,
    strictWorkspaceIsolation: true,
    discoverLiveDaemonHubs: () => [fakeHub],
    inspectProcessCommandLines: async () => new Map(),
    connect: fakeConnect
  });
  assert.equal(winB.connected, true);
  assert.equal(winB.activeSessionId, null, '不同项目窗口不得拿其他项目的会话顶替');
  assert.equal(winB.workspaceUnmatched, true);
  assert.equal(winB.sessions.length, 1);

  const noFolder = await ideBridge.listIdeSessions({
    workspacePath: null,
    strictWorkspaceIsolation: true,
    discoverLiveDaemonHubs: () => [fakeHub],
    inspectProcessCommandLines: async () => new Map(),
    connect: fakeConnect
  });
  assert.equal(noFolder.connected, true);
  assert.equal(noFolder.noWorkspaceFolder, true);
  assert.equal(noFolder.activeSessionId, null, '未打开文件夹时不得自动顶替其他项目会话');

  let collectCalled = false;
  const sumB = await ideBridge.buildIdeStatusSummary({
    workspacePath: projB,
    strictWorkspaceIsolation: true,
    discoverLiveDaemonHubs: () => [fakeHub],
    inspectProcessCommandLines: async () => new Map(),
    connect: fakeConnect,
    collect: async () => { collectCalled = true; return {}; },
    fetchQuotaSnapshotFromHost: async () => ({ snapshot: { pools: [] } }),
    getPluginSettings: () => ({})
  });
  assert.equal(sumB.activeSessionId, null);
  assert.equal(sumB.workspaceUnmatched, true);
  assert.equal(collectCalled, false, '未匹配当前工作区会话时不应扫描其他项目会话');
});

test('extension controller: 上下文编号打开真实文件、多语言弹窗、状态持久恢复、桌面专属禁用与停用清理所有计时器', async (t) => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-vscode-open-'));
  t.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

  const rulesDir = path.join(tmpRoot, '.gemini', 'config', 'rules');
  fs.mkdirSync(rulesDir, { recursive: true });
  const ruleFile = path.join(rulesDir, 'AGENTS.md');
  fs.writeFileSync(ruleFile, '# Test Rule\nhello vscode\n', 'utf8');

  const outsideFile = path.join(tmpRoot, 'outside-secret.md');
  fs.writeFileSync(outsideFile, 'TOP SECRET', 'utf8');

  const inv = collector.collectContextEnvInventory({
    force: true,
    geminiRoot: path.join(tmpRoot, '.gemini'),
    agentsRoot: path.join(tmpRoot, '.agents'),
    workspacePath: null,
    dbContext: null
  });
  const memItem = inv.memoryFiles.find(x => x.name === 'AGENTS.md');
  assert.ok(memItem && memItem.itemId, '应扫描并生成稳定 itemId');

  const openedDocs = [];
  const executedCommands = [];
  const openedExternalUris = [];
  const registeredCommands = new Map();
  let registeredProvider = null;
  let warningPick = undefined;
  let warningMessages = [];
  const workspaceStore = new Map();

  const statusBarItem = {
    text: '',
    tooltip: '',
    command: '',
    backgroundColor: undefined,
    shown: false,
    disposed: false,
    show() { this.shown = true; },
    hide() { this.shown = false; },
    dispose() { this.disposed = true; }
  };

  const makeMockWebview = () => {
    const posted = [];
    let msgHandler = null;
    return {
      cspSource: 'vscode-webview://unit-test',
      options: null,
      html: '',
      posted,
      asWebviewUri: uri => ({ toString: () => `vscode-webview://unit-test/${path.basename(uri.fsPath)}` }),
      postMessage: async msg => { posted.push(msg); return true; },
      onDidReceiveMessage: fn => { msgHandler = fn; return { dispose() {} }; },
      triggerMessage: async msg => { if (msgHandler) await msgHandler(msg); }
    };
  };

  const mockVscode = {
    StatusBarAlignment: { Left: 1, Right: 2 },
    ViewColumn: { Active: 1, Beside: 2 },
    ThemeColor: class ThemeColor { constructor(id) { this.id = id; } },
    Uri: {
      file: p => ({ fsPath: p, toString: () => `file://${p}` }),
      parse: u => ({ toString: () => u })
    },
    env: {
      language: 'en',
      openExternal: async uri => {
        openedExternalUris.push(uri.toString());
        return true;
      }
    },
    workspace: {
      workspaceFolders: [{ uri: { fsPath: 'C:\\Work\\MyApp' } }],
      getConfiguration: () => ({
        get: (k, def) => ({
          refreshIntervalMs: 60000,
          showStatusBar: true,
          defaultPanel: 'context',
          lowQuotaThresholdPct: 20
        }[k] ?? def)
      }),
      onDidChangeConfiguration: () => ({ dispose() {} }),
      openTextDocument: async uri => {
        const fsPath = typeof uri === 'string' ? uri : uri.fsPath;
        openedDocs.push(fsPath);
        return { uri: { fsPath } };
      }
    },
    window: {
      createStatusBarItem: () => statusBarItem,
      registerWebviewViewProvider: (viewId, provider) => {
        assert.equal(viewId, VIEW_TYPE_SIDEBAR);
        registeredProvider = provider;
        return { dispose() {} };
      },
      createWebviewPanel: (viewType, title) => {
        assert.equal(viewType, VIEW_TYPE_PANEL);
        assert.equal(/Context Meter/i.test(title), false, '面板标题不应保留旧名 Context Meter');
        const wv = makeMockWebview();
        let disposeHandler = null;
        return {
          title,
          webview: wv,
          reveal() {},
          onDidDispose: fn => { disposeHandler = fn; },
          dispose() { disposeHandler?.(); }
        };
      },
      showTextDocument: async doc => ({ document: doc }),
      showWarningMessage: async (msg, opts, btn) => {
        warningMessages.push({ msg, opts, btn });
        return warningPick;
      },
      showQuickPick: async items => items[0] || null,
      showInformationMessage: () => {},
      showErrorMessage: () => {}
    },
    commands: {
      registerCommand: (id, fn) => {
        registeredCommands.set(id, fn);
        return { dispose() {} };
      },
      executeCommand: async cmd => {
        executedCommands.push(cmd);
        return true;
      }
    }
  };

  const activeTimers = new Set();
  const trackTimers = {
    setInterval: (fn, ms) => {
      const id = setInterval(fn, ms);
      activeTimers.add(id);
      return id;
    },
    clearInterval: (id) => {
      activeTimers.delete(id);
      clearInterval(id);
    },
    setTimeout: (fn, ms) => {
      const id = setTimeout(() => {
        activeTimers.delete(id);
        fn();
      }, ms);
      activeTimers.add(id);
      return id;
    },
    clearTimeout: (id) => {
      activeTimers.delete(id);
      clearTimeout(id);
    }
  };

  const context = {
    subscriptions: [],
    workspaceState: {
      get: (k, def) => (workspaceStore.has(k) ? workspaceStore.get(k) : def),
      update: async (k, v) => { workspaceStore.set(k, v); }
    }
  };

  const ctrl = createExtensionController(mockVscode, {
    timers: trackTimers,
    reloadDelayMs: 0,
    ideBridgeModule: {
      IDE_BRIDGE_CAPABILITIES: ideBridge.IDE_BRIDGE_CAPABILITIES,
      createIdeBridge: opts => ideBridge.createIdeBridge({
        ...opts,
        homeDir: tmpRoot,
        discoverLiveDaemonHubs: () => [],
        inspectProcessCommandLines: async () => new Map()
      })
    }
  });

  ctrl.register(context);

  for (const cap of [
    'asarInstall', 'chineseLocalization', 'accountAutoSwitch',
    'proxyNoTun', 'contextUnlock', 'enhance', 'rehydrate', 'modules', 'applyUpdate'
  ]) {
    assert.equal(ctrl.bridge.capabilities[cap], false, `桌面专属能力 ${cap} 在 VS Code 中应禁用`);
  }

  const sidebarWv = makeMockWebview();
  registeredProvider.resolveWebviewView({
    visible: true,
    webview: sidebarWv,
    onDidChangeVisibility: () => ({ dispose() {} }),
    onDidDispose: () => {}
  });
  await sidebarWv.triggerMessage({
    type: 'bridge-invoke',
    reqId: 'open-ok',
    route: '/open-context-item',
    body: { itemId: memItem.itemId }
  });
  const okReply = sidebarWv.posted.find(m => m.type === 'bridge-result' && m.reqId === 'open-ok');
  assert.equal(okReply?.result?.ok, true);
  assert.equal(okReply?.result?.openedInEditor, true);
  assert.equal(openedDocs.length, 1);
  assert.equal(fs.realpathSync(openedDocs[0]), fs.realpathSync(ruleFile));

  await sidebarWv.triggerMessage({
    type: 'bridge-invoke',
    reqId: 'open-forged',
    route: '/open-context-item',
    body: { itemId: 'ctxfile_deadbeef12345678', filePath: outsideFile }
  });
  const forgedReply = sidebarWv.posted.find(m => m.type === 'bridge-result' && m.reqId === 'open-forged');
  assert.equal(forgedReply?.result?.ok, false);
  assert.equal(openedDocs.length, 1, '伪造编号不应调用 openTextDocument');

  await sidebarWv.triggerMessage({
    type: 'bridge-invoke',
    reqId: 'inv-1',
    route: '/context-env-inventory',
    body: {}
  });
  const invReply = sidebarWv.posted.find(m => m.type === 'bridge-result' && m.reqId === 'inv-1');
  assert.equal(invReply?.result?.ok, true);
  assert.ok(invReply.result.inventory.memoryFiles.some(f => f.itemId === memItem.itemId));
  assert.equal(JSON.stringify(invReply.result.inventory).includes(tmpRoot), false, '前端清单不得暴露本机绝对路径');

  await sidebarWv.triggerMessage({ type: 'select-session', sessionId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee' });
  assert.equal(ctrl.getStateForTest().pinnedSessionId, 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee');
  assert.ok(activeTimers.size > 0, '运行中应存在轮询定时器');

  ctrl.dispose();
  assert.equal(statusBarItem.disposed, true);
  assert.equal(activeTimers.size, 0, '扩展停用后所有定时器必须清理归零');

  const ctrlReloaded = createExtensionController(mockVscode, {
    timers: trackTimers,
    ideBridgeModule: {
      IDE_BRIDGE_CAPABILITIES: ideBridge.IDE_BRIDGE_CAPABILITIES,
      createIdeBridge: opts => ideBridge.createIdeBridge({
        ...opts,
        homeDir: tmpRoot,
        discoverLiveDaemonHubs: () => [],
        inspectProcessCommandLines: async () => new Map()
      })
    }
  });
  ctrlReloaded.register(context);
  assert.equal(ctrlReloaded.getStateForTest().pinnedSessionId, 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', '窗口重载后应恢复锁定会话');
  ctrlReloaded.dispose();
  assert.equal(activeTimers.size, 0, '重载控制器停用后定时器同样归零');

  const mockMgr = {
    detectCurrentActiveAccount: async () => ({ email: 'a@example.com' }),
    getOverviewState: () => ({
      activeAccountEmail: 'a@example.com',
      accounts: [{ email: 'b@example.com', hasRefreshToken: true }]
    })
  };
  warningMessages = [];
  warningPick = undefined;
  const ctrlEn = createExtensionController(mockVscode, {
    timers: trackTimers,
    ideBridgeModule: {
      IDE_BRIDGE_CAPABILITIES: ideBridge.IDE_BRIDGE_CAPABILITIES,
      createIdeBridge: opts => ideBridge.createIdeBridge({
        ...opts,
        discoverLiveDaemonHubs: () => [],
        getSharedAccountsManager: () => mockMgr
      })
    }
  });
  ctrlEn.register(context);
  const cancelRes = await ctrlEn.bridge.dispatch('/accounts-action', { action: 'switch', email: 'b@example.com' });
  assert.equal(cancelRes.cancelled, true);
  assert.equal(warningMessages.length, 1);
  assert.equal(/确认切换/.test(warningMessages[0].msg), false, '英文环境下切号弹窗不应出现写死中文');
  assert.match(warningMessages[0].btn, /Switch/i);
  ctrlEn.dispose();
  assert.equal(activeTimers.size, 0);
});

test('buildVsix 与发布共存: 版本号同步、脱离仓库独立解压可加载、且 .vsix 不影响桌面端自动更新选包', (t) => {
  const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-vsix-build-'));
  t.after(() => fs.rmSync(tmpOut, { recursive: true, force: true }));

  const res = buildVsix({ outDir: tmpOut });
  assert.equal(res.ok, true);
  assert.equal(res.version, rootPkg.version);
  assert.ok(fs.existsSync(res.vsixPath));
  assert.ok(res.bytes > 20000);

  const manifestXml = fs.readFileSync(path.join(tmpOut, 'extension.vsixmanifest'), 'utf8');
  assert.match(manifestXml, new RegExp(`Version="${rootPkg.version.replace(/\./g, '\\.')}"`));
  assert.equal(manifestXml.includes('0.9.3'), false);

  const unzipDir = path.join(tmpOut, 'isolated-unzip');
  fs.mkdirSync(unzipDir, { recursive: true });
  execFileSync('C:\\Windows\\System32\\tar.exe', ['-xf', res.vsixPath, '-C', unzipDir], { stdio: 'pipe' });

  const extRoot = path.join(unzipDir, 'extension');
  assert.equal(resolveRuntimeDir(extRoot), path.join(extRoot, 'runtime'));

  const isolatedOut = execFileSync(
    process.execPath,
    [
      '-e',
      [
        `const ext = require(${JSON.stringify(path.join(extRoot, 'extension.js'))});`,
        `const bridgeMod = require(${JSON.stringify(path.join(extRoot, 'runtime', 'ide-bridge.js'))});`,
        `const b = bridgeMod.createIdeBridge({ discoverLiveDaemonHubs: () => [] });`,
        `b.dispatch('/runtime-info', {}).then(r => { console.log(JSON.stringify({ ok: r.ok, ver: r.backendVersion, hasActivate: typeof ext.activate === 'function', embed: bridgeMod.IDE_BRIDGE_CAPABILITIES.embedMode })); });`
      ].join(' ')
    ],
    { encoding: 'utf8', cwd: unzipDir }
  ).trim();
  const parsed = JSON.parse(isolatedOut);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.ver, rootPkg.version);
  assert.equal(parsed.hasActivate, true);
  assert.equal(parsed.embed, 'ide-panel');

  const fakeAssets = [
    { name: `antigravity-context-viewer_${rootPkg.version}.vsix`, browser_download_url: `https://github.com/elviscjn-cjn/antigravity-context-viewer/releases/download/v${rootPkg.version}/antigravity-context-viewer_${rootPkg.version}.vsix` },
    { name: `antigravity-context-viewer_${rootPkg.version}_windows_amd64.zip`, browser_download_url: `https://github.com/elviscjn-cjn/antigravity-context-viewer/releases/download/v${rootPkg.version}/antigravity-context-viewer_${rootPkg.version}_windows_amd64.zip` },
    { name: `antigravity-context-viewer_${rootPkg.version}_plugin.zip`, browser_download_url: `https://github.com/elviscjn-cjn/antigravity-context-viewer/releases/download/v${rootPkg.version}/antigravity-context-viewer_${rootPkg.version}_plugin.zip` },
    { name: 'checksums.txt', browser_download_url: `https://github.com/elviscjn-cjn/antigravity-context-viewer/releases/download/v${rootPkg.version}/checksums.txt` }
  ];
  const pickedWin = core.findReleaseAsset(fakeAssets, 'win32', 'x64');
  assert.equal(pickedWin.packageAsset?.name, `antigravity-context-viewer_${rootPkg.version}_windows_amd64.zip`);
  assert.equal(pickedWin.checksumAsset?.name, 'checksums.txt');

  assert.match(manifestXml, /<Icon>extension\/media\/logo\.png<\/Icon>/);
  assert.match(manifestXml, /Type="Microsoft\.VisualStudio\.Services\.Icons\.Default" Path="extension\/media\/logo\.png"/);
  const contentTypesXml = fs.readFileSync(path.join(tmpOut, '[Content_Types].xml'), 'utf8');
  assert.match(contentTypesXml, /Extension="\.png" ContentType="image\/png"/);
  assert.equal(fs.existsSync(path.join(extRoot, 'media', 'logo.png')), true);
  assert.equal(fs.existsSync(path.join(extRoot, 'media', 'icon-dark.png')), true);
  assert.equal(fs.existsSync(path.join(extRoot, 'media', 'icon-light.png')), true);

  const ideRendererFile = path.join(extRoot, 'runtime', 'meter-renderer-ide.js');
  assert.equal(fs.existsSync(ideRendererFile), true, '应打包精简版 runtime/meter-renderer-ide.js');
  assert.equal(fs.existsSync(path.join(extRoot, 'runtime', 'meter-renderer.js')), false, '不应再打包 17MB 全量桌面 meter-renderer.js');
  for (const removedDesktopFile of ['cli.js', 'host-guard.js', 'meter-main.js', 'install.js', 'restore.js', 'meter-enhance.js']) {
    assert.equal(fs.existsSync(path.join(extRoot, 'runtime', removedDesktopFile)), false, `不应打包桌面专属文件 ${removedDesktopFile}`);
  }
  const jaLocalePath = path.join(extRoot, 'runtime', 'locales', 'ja.json');
  assert.equal(fs.existsSync(jaLocalePath), true, '应打包压缩后的按需语言包 locales/ja.json');
  assert.equal(typeof JSON.parse(fs.readFileSync(jaLocalePath, 'utf8')), 'object');
});

test('extension controller v1.0.16 同步能力: 面板主题图标、最新能力矩阵与会话导出命令', async () => {
  const openedDocs = [];
  const createdPanels = [];
  const registeredCommands = new Map();
  let registeredProvider = null;

  const makeMockWv = () => ({
    cspSource: 'vscode-webview://unit-test',
    options: null,
    html: '',
    asWebviewUri: uri => ({ toString: () => `vscode-webview://unit-test/${path.basename(uri.fsPath)}` }),
    postMessage: async () => true,
    onDidReceiveMessage: () => ({ dispose() {} })
  });

  const mockVscode = {
    StatusBarAlignment: { Left: 1, Right: 2 },
    ViewColumn: { Active: 1, Beside: 2 },
    Uri: { file: p => ({ fsPath: p, toString: () => `file://${p}` }), parse: u => ({ toString: () => u }) },
    env: { language: 'en' },
    workspace: {
      workspaceFolders: [{ uri: { fsPath: 'C:\\Work\\MyApp' } }],
      getConfiguration: () => ({ get: (_k, def) => def }),
      openTextDocument: async arg => {
        openedDocs.push(arg);
        return { arg };
      }
    },
    window: {
      createStatusBarItem: () => ({ text: '', tooltip: '', show() {}, hide() {}, dispose() {} }),
      registerWebviewViewProvider: (_id, p) => { registeredProvider = p; return { dispose() {} }; },
      createWebviewPanel: (_t, title) => {
        const panel = {
          title,
          iconPath: null,
          webview: makeMockWv(),
          reveal() {},
          onDidDispose: () => {},
          dispose() {}
        };
        createdPanels.push(panel);
        return panel;
      },
      showTextDocument: async doc => ({ doc }),
      showQuickPick: async items => items[0] || null,
      showInformationMessage: () => {},
      showErrorMessage: () => {}
    },
    commands: {
      registerCommand: (id, fn) => { registeredCommands.set(id, fn); return { dispose() {} }; }
    }
  };

  const ctrl = createExtensionController(mockVscode, {
    ideBridgeModule: {
      IDE_BRIDGE_CAPABILITIES: ideBridge.IDE_BRIDGE_CAPABILITIES,
      createIdeBridge: opts => ideBridge.createIdeBridge({
        ...opts,
        discoverLiveDaemonHubs: () => [],
        inspectProcessCommandLines: async () => new Map(),
        exportSessionTranscriptAsync: async req => ({
          ok: true,
          format: req.format,
          content: `# Session ${req.conversationId}`,
          suggestedFilename: 'session.md'
        })
      })
    }
  });

  ctrl.register({ subscriptions: [] });

  for (const cap of ['hostGuard', 'cloudCodeContextProxy', 'nativeMigration', 'launcherControl', 'pluginState', 'autoguard']) {
    assert.equal(ctrl.bridge.capabilities[cap], false, `桌面专属能力 ${cap} 应关闭`);
  }
  for (const cap of ['exportSession', 'revealLocalFile', 'openExternal']) {
    assert.equal(ctrl.bridge.capabilities[cap], true, `IDE 可用能力 ${cap} 应开启`);
  }

  const panel = ctrl.openDashboardPanel('context');
  assert.equal(createdPanels.length, 1);
  assert.ok(panel.iconPath?.light?.fsPath?.endsWith('icon-light.png'));
  assert.ok(panel.iconPath?.dark?.fsPath?.endsWith('icon-dark.png'));

  const sidebarWv = makeMockWv();
  registeredProvider.resolveWebviewView({
    visible: true,
    webview: sidebarWv,
    onDidChangeVisibility: () => ({ dispose() {} }),
    onDidDispose: () => {}
  });
  assert.ok(sidebarWv.html.includes('ag-ide-btn-export'));

  const mockSessId = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
  const origSelect = ctrl.selectSessionViaQuickPick;
  assert.equal(typeof origSelect, 'function');
  assert.equal(registeredCommands.has('antigravityContextViewer.exportSession'), true);

  const ctrlPinned = createExtensionController(mockVscode, {
    ideBridgeModule: {
      IDE_BRIDGE_CAPABILITIES: ideBridge.IDE_BRIDGE_CAPABILITIES,
      createIdeBridge: opts => ideBridge.createIdeBridge({
        ...opts,
        discoverLiveDaemonHubs: () => [],
        inspectProcessCommandLines: async () => new Map(),
        exportSessionTranscriptAsync: async req => ({
          ok: true,
          format: req.format,
          content: `# Session ${req.conversationId}`,
          suggestedFilename: 'session.md'
        })
      })
    }
  });
  ctrlPinned.register({
    subscriptions: [],
    workspaceState: {
      get: k => (k === 'antigravityContextViewer.pinnedSessionId' ? mockSessId : null),
      update: async () => {}
    }
  });
  const expRes = await registeredCommands.get('antigravityContextViewer.exportSession')();
  assert.equal(expRes.ok, true);
  assert.equal(expRes.format, 'md');
  assert.equal(expRes.openedInEditor, true);
  assert.deepEqual(openedDocs[0], { language: 'markdown', content: `# Session ${mockSessId}` });

  const bootstrapSrc = fs.readFileSync(path.join(__dirname, '..', 'ide', 'vscode', 'webview-bootstrap.js'), 'utf8');
  assert.match(bootstrapSrc, /:host\s*\{[^}]*height:\s*100%\s*!important/s, ':host 必须占满挂载区高度，避免 absolute top:36px 主面板被裁成 0px');
  assert.equal(/:host\s*\{[^}]*height:\s*36px/s.test(bootstrapSrc), false, ':host 不得锁死 36px 高度');
  assert.match(bootstrapSrc, /top:\s*0\s*!important/, '内嵌面板顶部应紧贴挂载区避免浪费 36px 空白条');
  assert.match(bootstrapSrc, /webview-ready/, 'webview-bootstrap 应主动向扩展宿主发送 webview-ready 握手');
  assert.match(bootstrapSrc, /domObserver\.disconnect\(\)/, '挂载完成后应释放 domObserver 避免持续回调');

  ctrl.dispose();
  ctrlPinned.dispose();
});

test('extension startup stability: webview-ready 握手、panel-changed 持久化与 refreshAll 单飞去重', async () => {
  const workspaceStore = new Map();
  let sessionsDispatchCount = 0;
  let resolveSessionsGate = null;
  let registeredProvider = null;
  const posted = [];
  let msgHandler = null;

  const mockVscode = {
    StatusBarAlignment: { Left: 1, Right: 2 },
    ViewColumn: { Active: 1, Beside: 2 },
    Uri: { file: p => ({ fsPath: p, toString: () => `file://${p}` }), parse: u => ({ toString: () => u }) },
    env: { language: 'zh-CN' },
    workspace: {
      workspaceFolders: [{ uri: { fsPath: 'C:\\Work\\Stable' } }],
      getConfiguration: () => ({ get: (_k, def) => def })
    },
    window: {
      createStatusBarItem: () => ({ text: '', tooltip: '', show() {}, hide() {}, dispose() {} }),
      registerWebviewViewProvider: (_id, p) => { registeredProvider = p; return { dispose() {} }; }
    },
    commands: { registerCommand: () => ({ dispose() {} }) }
  };

  const ctrl = createExtensionController(mockVscode, {
    ideBridgeModule: {
      IDE_BRIDGE_CAPABILITIES: ideBridge.IDE_BRIDGE_CAPABILITIES,
      createIdeBridge: () => ({
        capabilities: ideBridge.IDE_BRIDGE_CAPABILITIES,
        async dispatch(route) {
          if (route === '/ide-sessions') {
            sessionsDispatchCount += 1;
            if (sessionsDispatchCount === 1 && !resolveSessionsGate) {
              await new Promise(resolve => { resolveSessionsGate = resolve; });
            }
            return { ok: true, connected: true, sessions: [], activeSessionId: null };
          }
          if (route === '/ide-status-summary') {
            return { ok: true, connected: true };
          }
          return { ok: true };
        },
        dispose() {}
      })
    }
  });

  ctrl.register({
    subscriptions: [],
    workspaceState: {
      get: (k, def) => (workspaceStore.has(k) ? workspaceStore.get(k) : def),
      update: async (k, v) => { workspaceStore.set(k, v); }
    }
  });

  const p1 = ctrl.refreshAll({ force: false });
  const p2 = ctrl.refreshAll({ force: false });
  assert.equal(sessionsDispatchCount, 1, '并发 refreshAll 必须单飞去重');
  resolveSessionsGate();
  await Promise.all([p1, p2]);

  const sidebarWv = {
    cspSource: 'vscode-webview://unit-test',
    options: null,
    html: '',
    asWebviewUri: uri => ({ toString: () => `vscode-webview://unit-test/${path.basename(uri.fsPath)}` }),
    postMessage: async msg => { posted.push(msg); return true; },
    onDidReceiveMessage: fn => { msgHandler = fn; return { dispose() {} }; }
  };
  registeredProvider.resolveWebviewView({
    visible: true,
    webview: sidebarWv,
    onDidChangeVisibility: () => ({ dispose() {} }),
    onDidDispose: () => {}
  });

  await msgHandler({ type: 'panel-changed', panel: 'quota' });
  assert.equal(workspaceStore.get('antigravityContextViewer.lastPanel'), 'quota');

  posted.length = 0;
  await msgHandler({ type: 'webview-ready', viewMode: 'sidebar' });
  assert.equal(posted.some(m => m.type === 'sessions-update' && m.connected === true), true);
  assert.equal(posted.some(m => m.type === 'show-panel' && m.panel === 'quota'), true);

  ctrl.dispose();
});

test('IDE 精简渲染包瘦身与安全语言加载: 体积大幅缩减、沙箱可正常挂载且拦截非法语言路径', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-ide-slim-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const ideOut = path.join(tmpDir, 'meter-renderer-ide.js');
  const ideBuilt = buildRenderer({ target: 'ide', targetFile: ideOut });
  const desktopSize = fs.statSync(path.join(__dirname, '..', 'lib', 'meter-renderer.js')).size;

  assert.equal(ideBuilt.target, 'ide');
  assert.ok(ideBuilt.bytes < desktopSize * 0.55, `精简包应显著小于桌面包: ide=${ideBuilt.bytes}, desktop=${desktopSize}`);
  assert.ok(ideBuilt.bytes < 8 * 1024 * 1024, `精简包应小于 8MB: actual=${ideBuilt.bytes}`);

  const ideSource = fs.readFileSync(ideOut, 'utf8');
  const desktopSource = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-renderer.js'), 'utf8');
  assert.equal(desktopSource.includes('rootScope.AGModelSpeedCompare = exported'), true);
  assert.equal(ideSource.includes('AGModelSpeedCompare'), false);
  const docElements = new Map();
  const elements = new Map();
  const makeEl = () => {
    const attrs = new Map();
    const listeners = new Map();
    const styleProps = new Map();
    const el = {
      style: {
        display: '',
        opacity: '',
        setProperty(k, v) { styleProps.set(k, v); },
        removeProperty(k) { styleProps.delete(k); },
        getPropertyValue(k) { return styleProps.get(k) || ''; }
      },
      children: [],
      dataset: {},
      hidden: false,
      textContent: '',
      get id() { return attrs.get('id') || ''; },
      set id(v) { attrs.set('id', String(v)); if (v) docElements.set(String(v), el); },
      get className() { return attrs.get('class') || ''; },
      set className(v) { attrs.set('class', String(v || '')); },
      classList: {
        add(c) { const cur = (attrs.get('class') || '').split(/\s+/).filter(Boolean); if (!cur.includes(c)) cur.push(c); attrs.set('class', cur.join(' ')); },
        remove(c) { attrs.set('class', (attrs.get('class') || '').split(/\s+/).filter(x => x && x !== c).join(' ')); },
        contains(c) { return (attrs.get('class') || '').split(/\s+/).includes(c); }
      },
      addEventListener(type, fn) { listeners.set(type, fn); },
      setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'id' && v) docElements.set(String(v), el); },
      getAttribute(k) { return attrs.get(k) ?? null; },
      removeAttribute(k) { attrs.delete(k); },
      remove() {},
      appendChild(x) { if (x) { x.parentElement = this; this.children.push(x); if (x.id) docElements.set(x.id, x); } },
      querySelectorAll() { return []; },
      replaceChildren() { this.children = []; },
      click() { listeners.get('click')?.(); },
      getBoundingClientRect() { return { left: 0, top: 0, width: 320, height: 480, right: 320, bottom: 480 }; }
    };
    return el;
  };
  const host = makeEl();
  host.attachShadow = () => ({
    set innerHTML(_v) {},
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, makeEl());
      return elements.get(id);
    }
  });
  let first = true;
  const bodyEl = makeEl();
  bodyEl.id = 'body-root';
  const ideMountEl = makeEl();
  ideMountEl.id = 'ag-ide-mount';
  const jaBundle = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'locales', 'ja.json'), 'utf8'));
  const dispatchedEvents = [];
  const sandbox = {
    location: { protocol: 'vscode-webview:', hostname: 'unit-test', pathname: '/index.html', search: '' },
    document: {
      body: bodyEl,
      createElement: () => (first ? (first = false, host) : makeEl()),
      getElementById: id => docElements.get(id) || null,
      querySelector: () => null,
      querySelectorAll: () => [],
      documentElement: { appendChild() {} },
      addEventListener() {},
      removeEventListener() {},
      hidden: false
    },
    window: {
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent(ev) { dispatchedEvents.push(ev?.type || ''); }
    },
    CustomEvent: function (type, init) { this.type = type; this.detail = init?.detail; },
    __AGContextMeterCore: core,
    __AG_IDE_PANEL_LOCALES__: { ja: jaBundle },
    __AGContextMeterHostTransport: {
      backendSource: 'ide-bridge',
      version: rootPkg.version,
      capabilities: ideBridge.IDE_BRIDGE_CAPABILITIES,
      getActiveRoute: () => ({ activeId: '11111111-1111-1111-1111-111111111111', panes: ['11111111-1111-1111-1111-111111111111'] }),
      loadPanelLocale: async () => jaBundle,
      invoke: async () => ({ ok: true })
    },
    AbortController,
    Date,
    setTimeout: () => 1,
    clearTimeout() {},
    setInterval: () => 1,
    clearInterval() {},
    fetch: async () => ({ ok: true, json: async () => ({}) })
  };
  sandbox.window.location = sandbox.location;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(ideSource, sandbox);

  assert.equal(host.parentElement, ideMountEl, '精简渲染包应自动挂载到 #ag-ide-mount');
  assert.equal(typeof sandbox.__AGContextMeter?.showPanel, 'function');
  assert.equal(dispatchedEvents.includes('ag-context-meter:booted'), true, '应派发 ag-context-meter:booted 事件');
  sandbox.__AGContextMeter.showPanel('quota');
  assert.equal(elements.get('panel-quota').hidden, false);

  const posted = [];
  let msgHandler = null;
  let registeredProvider = null;
  const mockVscode = {
    StatusBarAlignment: { Left: 1, Right: 2 },
    ViewColumn: { Active: 1, Beside: 2 },
    Uri: { file: p => ({ fsPath: p, toString: () => `file://${p}` }), parse: u => ({ toString: () => u }) },
    env: { language: 'ja' },
    workspace: { workspaceFolders: [], getConfiguration: () => ({ get: (_k, def) => def }) },
    window: {
      createStatusBarItem: () => ({ text: '', tooltip: '', show() {}, hide() {}, dispose() {} }),
      registerWebviewViewProvider: (_id, p) => { registeredProvider = p; return { dispose() {} }; }
    },
    commands: { registerCommand: () => ({ dispose() {} }) }
  };
  const ctrl = createExtensionController(mockVscode, {
    runtimeDir: __dirname,
    ideBridgeModule: {
      IDE_BRIDGE_CAPABILITIES: ideBridge.IDE_BRIDGE_CAPABILITIES,
      createIdeBridge: () => ({ capabilities: ideBridge.IDE_BRIDGE_CAPABILITIES, dispatch: async () => ({ ok: true }), dispose() {} })
    }
  });
  ctrl.register({ subscriptions: [] });
  const jaWv = {
    cspSource: 'vscode-webview://unit-test',
    options: null,
    html: '',
    asWebviewUri: uri => ({ toString: () => `vscode-webview://unit-test/${path.basename(uri.fsPath)}` }),
    postMessage: async msg => { posted.push(msg); return true; },
    onDidReceiveMessage: fn => { msgHandler = fn; return { dispose() {} }; }
  };
  registeredProvider.resolveWebviewView({ visible: true, webview: jaWv, onDidChangeVisibility: () => ({ dispose() {} }), onDidDispose: () => {} });
  assert.ok(jaWv.html.includes('id="ag-ide-panel-locales"'), '非内置语言日文环境应预加载 ag-ide-panel-locales');

  await msgHandler({ type: 'load-panel-locale', reqId: 'loc-ja', lang: 'ja' });
  const jaReply = posted.find(m => m.reqId === 'loc-ja');
  assert.equal(jaReply?.result?.ok, true);
  assert.equal(typeof jaReply?.result?.bundle, 'object');

  await msgHandler({ type: 'load-panel-locale', reqId: 'loc-bad', lang: '../package' });
  const badReply = posted.find(m => m.reqId === 'loc-bad');
  assert.equal(badReply?.result?.ok, false);
  assert.equal(badReply?.result?.bundle, null);

  ctrl.dispose();
});

test('IDE 精简包词法安全瘦身器: 保留模板缩进/嵌套插值/正则/除法/ASI 且产物严格低于 7.6 MiB', (t) => {
  const sampleJs = [
    '  // 顶层行注释应被剥离',
    '  /* 多行块注释',
    '     也应安全剥离 */',
    '  function runDemo(x) {',
    '    const url = "https://example.com/a//b/*c*/";',
    '    const tpl = `line1',
    '      indented // keep',
    '      /* keep block */',
    '      ${(() => {',
    '        // 插值内注释应剥离',
    '        const inner = `nested',
    '          indent ${x + 1}`;',
    '        return inner;',
    '      })()}',
    '    `;',
    '    const re1 = /https?:\\/\\/[^/]+\\/\\*test\\*\\//g;',
    '    const re2 = /[/]/;',
    '    const div1 = (10 + 20) / 5;',
    '    const obj = { return: 12 };',
    '    const div2 = obj.return / 3;',
    '    let matched = false;',
    '    if (x > 0) matched = /ok\\/\\/yes/.test("ok//yes");',
    '    const asiFn = () => {',
    '      return /* 跨行注释保持 ASI 换行',
    '      */',
    '      42;',
    '    };',
    '    const glue = 1 + /* 同行注释防粘连 */ +2;',
    '    return { url, tpl, re1: re1.test("https://a.b/*test*/"), re2: re2.test("/"), div1, div2, matched, asi: asiFn(), glue };',
    '  }',
    '  runDemo(5);'
  ].join('\n');

  const slimmed = slimIdeJsSource(sampleJs);
  assert.equal(slimmed.includes('顶层行注释应被剥离'), false);
  assert.equal(slimmed.includes('插值内注释应剥离'), false);
  assert.equal(slimmed.includes('      indented // keep'), true, '模板字面量内的缩进与 // 必须原样保留');
  assert.equal(slimmed.includes('      /* keep block */'), true, '模板字面量内的 /* */ 必须原样保留');
  assert.equal(slimmed.includes('          indent '), true, '嵌套模板字面量内的缩进必须原样保留');

  const origResult = vm.runInNewContext(sampleJs);
  const slimResult = vm.runInNewContext(slimmed);
  assert.deepEqual({ ...slimResult }, { ...origResult }, '词法瘦身前后运行时求值结果必须 100% 等价');

  assert.equal(slimIdeHtmlSource('  <!-- html cmt -->\n  <div>\n    <span>hi</span>\n  </div>\n'), '<div>\n<span>hi</span>\n</div>');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-ide-budget-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const ideOut = path.join(tmpDir, 'meter-renderer-ide.js');
  const ideBuilt = buildRenderer({ target: 'ide', targetFile: ideOut });
  assert.ok(ideBuilt.bytes < 7.6 * 1024 * 1024, `IDE 精简包应严格小于 7.6 MiB 以留足安全余量: actual=${ideBuilt.bytes}`);
  const ideSrc = fs.readFileSync(ideOut, 'utf8');
  assert.doesNotThrow(() => new vm.Script(ideSrc, { filename: 'meter-renderer-ide.js' }), 'IDE 精简包必须通过 vm.Script 语法校验');
});

test('status-bar freshness: 缓存退避、账号不匹配、过期与异常状态展示告警标签与提示，fresh 保持原样', () => {
  const baseFresh = {
    connected: true,
    sessionTitle: 'Repo Work',
    modelLabel: 'Gemini 4 Neon',
    usedTokens: 120000,
    limitTokens: 1000000,
    usagePct: 12,
    quotaSummary: '62%',
    lowestQuotaPct: 62,
    lowQuotaWarning: false,
    syncState: 'fresh',
    dataFreshness: null,
    pools: [{ title: 'Gemini', percentText: '62%', windowShort: '5h', countdownText: '3h' }]
  };

  const freshState = formatStatusBarState(baseFresh, { lowQuotaThresholdPct: 20, lang: 'en' });
  assert.equal(freshState.isWarning, false);
  assert.equal(freshState.text, '$(pulse) AGY: 120K (12%) · 62%');
  assert.equal(/cached|stale|mismatch/i.test(freshState.tooltip), false);

  const backoffEn = formatStatusBarState({
    ...baseFresh,
    quotaSummary: '62% (5h)',
    syncState: 'cached',
    dataFreshness: 'backoff_cached'
  }, { lowQuotaThresholdPct: 20, lang: 'en' });
  assert.equal(backoffEn.isWarning, true);
  assert.match(backoffEn.text, /^\$\(warning\)/);
  assert.match(backoffEn.text, /62% \(5h\) \[Cached\]/);
  assert.match(backoffEn.tooltip, /Cached/i);
  assert.match(backoffEn.tooltip, /backoff/i);

  const backoffZh = formatStatusBarState({
    ...baseFresh,
    quotaSummary: '62% (5h)',
    syncState: 'cached',
    dataFreshness: 'backoff_cached'
  }, { lowQuotaThresholdPct: 20, lang: 'zh-CN' });
  assert.equal(backoffZh.isWarning, true);
  assert.match(backoffZh.text, /^\$\(warning\)/);
  assert.match(backoffZh.text, /缓存/);
  assert.match(backoffZh.tooltip, /限流退避/);

  const cachedEn = formatStatusBarState({
    ...baseFresh,
    syncState: 'cached',
    dataFreshness: 'collector_ttl_cache'
  }, { lowQuotaThresholdPct: 20, lang: 'en' });
  assert.equal(cachedEn.isWarning, true);
  assert.match(cachedEn.text, /\[Cached\]/);
  assert.match(cachedEn.tooltip, /Cached \(not live\)/i);

  const mismatchEn = formatStatusBarState({
    ...baseFresh,
    quotaSummary: '92% (5h)',
    syncState: 'mismatch',
    dataFreshness: 'account_mismatch',
    pools: [{ title: 'Gemini', percentText: '92%', windowShort: '5h' }]
  }, { lowQuotaThresholdPct: 20, lang: 'en' });
  assert.equal(mismatchEn.isWarning, true);
  assert.match(mismatchEn.text, /^\$\(warning\)/);
  assert.match(mismatchEn.text, /Account mismatch/i);
  assert.equal(mismatchEn.text.includes('92%'), false);
  assert.match(mismatchEn.tooltip, /Account mismatch/i);
  assert.equal(mismatchEn.tooltip.includes('92%'), false);

  const mismatchZh = formatStatusBarState({
    ...baseFresh,
    quotaSummary: '未知',
    syncState: 'mismatch',
    dataFreshness: 'account_mismatch',
    pools: []
  }, { lowQuotaThresholdPct: 20, lang: 'zh-CN' });
  assert.equal(mismatchZh.isWarning, true);
  assert.match(mismatchZh.text, /账号不一致/);
  assert.match(mismatchZh.tooltip, /账号不一致/);

  const staleEn = formatStatusBarState({
    ...baseFresh,
    syncState: 'stale',
    dataFreshness: null
  }, { lowQuotaThresholdPct: 20, lang: 'en' });
  assert.equal(staleEn.isWarning, true);
  assert.match(staleEn.text, /^\$\(warning\)/);
  assert.match(staleEn.text, /62% \[Stale\]/);
  assert.match(staleEn.tooltip, /Stale/i);

  const errorEn = formatStatusBarState({
    ...baseFresh,
    quotaSummary: '未知',
    syncState: 'error',
    dataFreshness: null
  }, { lowQuotaThresholdPct: 20, lang: 'en' });
  assert.equal(errorEn.isWarning, true);
  assert.match(errorEn.text, /^\$\(warning\)/);
  assert.match(errorEn.text, /\[Error\]/);
  assert.match(errorEn.tooltip, /Refresh error/i);

  const staleFr = formatStatusBarState({
    ...baseFresh,
    syncState: 'stale'
  }, { lowQuotaThresholdPct: 20, lang: 'fr' });
  assert.equal(staleFr.isWarning, true);
  assert.match(staleFr.text, /\[Obsolète\]/);
  assert.match(staleFr.tooltip, /Quota obsolète/);
  assert.equal(staleFr.text.includes('status.quota'), false);
  assert.equal(staleFr.tooltip.includes('status.quota'), false);
});
