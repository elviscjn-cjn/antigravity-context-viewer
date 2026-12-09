'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const rootPkg = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8'));

const { SUPPORTED_VSCODE_LOCALES, resolveVscodeLang, t } = require('./ide/vscode/i18n');
const { formatCompactTokens, formatStatusBarState } = require('./ide/vscode/status-bar');
const { buildWebviewHtml, serializeBootConfigJson } = require('./ide/vscode/webview-html');
const {
  VIEW_TYPE_SIDEBAR,
  VIEW_TYPE_PANEL,
  resolveRuntimeDir,
  isAllowedExternalUrl,
  createExtensionController
} = require('./ide/vscode/extension');
const { buildVsix, createZipBuffer } = require('./scripts/build-vscode');
const ideBridge = require('./ide-bridge');
const collector = require('./meter-collector');
const core = require('./meter-core');

const EXPECTED_20_LOCALES = [
  'zh-CN', 'zh-TW', 'en', 'ja', 'ko', 'es', 'fr', 'de', 'pt-BR', 'it',
  'ru', 'uk', 'ar', 'hi', 'id', 'vi', 'th', 'tr', 'nl', 'pl'
];

test('vscode i18n 与 package.nls: 完整覆盖 20 种语言，版本号对齐项目版本且无旧名称残留', () => {
  assert.deepEqual([...SUPPORTED_VSCODE_LOCALES].sort(), [...EXPECTED_20_LOCALES].sort());
  assert.equal(resolveVscodeLang('zh-cn'), 'zh-CN');
  assert.equal(resolveVscodeLang('zh-tw'), 'zh-TW');
  assert.equal(resolveVscodeLang('pt-br'), 'pt-BR');
  assert.equal(resolveVscodeLang('ar-SA'), 'ar');
  assert.equal(resolveVscodeLang('ja'), 'ja');
  assert.equal(resolveVscodeLang('unknown-xx'), 'en');

  const extPkgPath = path.join(__dirname, 'ide', 'vscode', 'package.json');
  const extPkgRaw = fs.readFileSync(extPkgPath, 'utf8');
  const extPkg = JSON.parse(extPkgRaw);
  assert.equal(extPkg.version, rootPkg.version, 'ide/vscode/package.json 版本必须与根 package.json 一致');
  assert.equal(extPkg.capabilities?.untrustedWorkspaces?.supported, true, '只读查看扩展应支持在受限工作区激活');
  assert.equal(extPkgRaw.includes('0.9.3'), false, '不应残留 0.9.3 版本号');
  assert.equal(/Context Meter/i.test(extPkgRaw), false, '不应残留旧名称 Context Meter');

  // 所有命令标题、视图名、配置描述都通过 %...% 走 package.nls 国际化
  const defaultNlsPath = path.join(__dirname, 'ide', 'vscode', 'package.nls.json');
  assert.equal(fs.existsSync(defaultNlsPath), true, '应存在默认 package.nls.json');
  const defaultNls = JSON.parse(fs.readFileSync(defaultNlsPath, 'utf8'));
  const nlsKeys = Object.keys(defaultNls);
  assert.ok(nlsKeys.length >= 12);

  for (const cmd of (extPkg.contributes?.commands || [])) {
    assert.match(cmd.title, /^%[^%]+%$/, `命令 ${cmd.command} 标题应使用 NLS 键`);
    const key = cmd.title.slice(1, -1);
    assert.ok(defaultNls[key], `package.nls.json 缺少键 ${key}`);
  }

  // 除英文默认 package.nls.json 外，其余 19 种语言都应有对应 package.nls.<locale>.json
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
    'pl': 'pl'
  };
  for (const [code, fileSuffix] of Object.entries(vscodeLocaleMap)) {
    const nlsFile = path.join(__dirname, 'ide', 'vscode', `package.nls.${fileSuffix}.json`);
    assert.equal(fs.existsSync(nlsFile), true, `缺少 ${code} 的 ${path.basename(nlsFile)}`);
    const dict = JSON.parse(fs.readFileSync(nlsFile, 'utf8'));
    for (const k of nlsKeys) {
      assert.ok(typeof dict[k] === 'string' && dict[k].trim().length > 0, `${path.basename(nlsFile)} 缺少键 ${k}`);
      assert.equal(/Context Meter/i.test(dict[k]), false, `${path.basename(nlsFile)} 不应残留旧名 Context Meter`);
    }
  }

  // 运行时 20 语种均提供核心文案
  for (const code of EXPECTED_20_LOCALES) {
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

  // 1. 无 Antigravity 进程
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

  // 模拟一个只有 ProjectAlpha 会话的本地服务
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

  // 2. 窗口 A 打开 ProjectAlpha -> 正确命中 sessA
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

  // 3. 窗口 B 打开 ProjectBeta -> 不得拿 ProjectAlpha 的会话顶替！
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

  // 4. 未打开任何文件夹 -> 不得静默选中其他项目会话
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

  // 5. buildIdeStatusSummary 在窗口 B 下也不应展示 ProjectAlpha 的会话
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

  // 触发一次受控目录扫描以注册真实 itemId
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

  // 跟踪控制器内部创建的定时器，确保 dispose 后全部清空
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

  // 1. 桌面端专属能力在 VS Code 中全部关闭
  for (const cap of [
    'asarInstall', 'chineseLocalization', 'accountAutoSwitch',
    'proxyNoTun', 'contextUnlock', 'enhance', 'rehydrate', 'modules', 'applyUpdate'
  ]) {
    assert.equal(ctrl.bridge.capabilities[cap], false, `桌面专属能力 ${cap} 在 VS Code 中应禁用`);
  }

  // 2. 通过 Webview 消息点击真实记忆文件编号 -> VS Code 编辑器打开同一个文件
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

  // 3. 伪造 itemId 或目录外路径必须拒绝，绝不打开编辑器
  await sidebarWv.triggerMessage({
    type: 'bridge-invoke',
    reqId: 'open-forged',
    route: '/open-context-item',
    body: { itemId: 'ctxfile_deadbeef12345678', filePath: outsideFile }
  });
  const forgedReply = sidebarWv.posted.find(m => m.type === 'bridge-result' && m.reqId === 'open-forged');
  assert.equal(forgedReply?.result?.ok, false);
  assert.equal(openedDocs.length, 1, '伪造编号不应调用 openTextDocument');

  // 4. 即使没有 Antigravity 进程，也能通过 /context-env-inventory 拿到本机记忆文件清单（不泄露磁盘路径）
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

  // 5. 选中会话后写入 workspaceState，重新创建控制器模拟窗口重载可恢复
  await sidebarWv.triggerMessage({ type: 'select-session', sessionId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee' });
  assert.equal(ctrl.getStateForTest().pinnedSessionId, 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee');
  assert.ok(activeTimers.size > 0, '运行中应存在轮询定时器');

  ctrl.dispose();
  assert.equal(statusBarItem.disposed, true);
  assert.equal(activeTimers.size, 0, '扩展停用后所有定时器必须清理归零');

  // 模拟窗口重载恢复状态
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

  // 6. 英文环境下切号确认弹窗使用英文而非写死中文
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

  // 脱离仓库目录加载 extension.js 与 runtime/ide-bridge.js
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

  // 验证多出的 .vsix 不影响桌面端自动更新选包
  const fakeAssets = [
    { name: `antigravity-context-viewer_${rootPkg.version}.vsix`, browser_download_url: `https://github.com/elviscjn-cjn/antigravity-context-viewer/releases/download/v${rootPkg.version}/antigravity-context-viewer_${rootPkg.version}.vsix` },
    { name: `antigravity-context-viewer_${rootPkg.version}_windows_amd64.zip`, browser_download_url: `https://github.com/elviscjn-cjn/antigravity-context-viewer/releases/download/v${rootPkg.version}/antigravity-context-viewer_${rootPkg.version}_windows_amd64.zip` },
    { name: `antigravity-context-viewer_${rootPkg.version}_plugin.zip`, browser_download_url: `https://github.com/elviscjn-cjn/antigravity-context-viewer/releases/download/v${rootPkg.version}/antigravity-context-viewer_${rootPkg.version}_plugin.zip` },
    { name: 'checksums.txt', browser_download_url: `https://github.com/elviscjn-cjn/antigravity-context-viewer/releases/download/v${rootPkg.version}/checksums.txt` }
  ];
  const pickedWin = core.findReleaseAsset(fakeAssets, 'win32', 'x64');
  assert.equal(pickedWin.packageAsset?.name, `antigravity-context-viewer_${rootPkg.version}_windows_amd64.zip`);
  assert.equal(pickedWin.checksumAsset?.name, 'checksums.txt');
});
