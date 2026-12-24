'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const core = require('../lib/meter-core');
const { dispatchAccountsAction } = require('../lib/meter-accounts');
const {
  IDE_BRIDGE_CAPABILITIES,
  UNSUPPORTED_IDE_ROUTES,
  IDE_SAFE_ACCOUNT_ACTIONS,
  IDE_BLOCKED_ACCOUNT_ACTIONS,
  normalizeWorkspacePath,
  parseHubCommandLine,
  discoverIdeHubs,
  listIdeSessions,
  buildIdeStatusSummary,
  createIdeBridge,
  startIdeBridgeServer,
  sanitizeLaunchCliBridgeResult
} = require('../lib/ide-bridge');

function createRendererVmHarness({ locationOverrides = {}, hostTransport = null, extraWindow = {}, extraSandbox = {} } = {}) {
  const source = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-renderer.js'), 'utf8');
  const elements = new Map();
  const docElements = new Map();
  const listeners = new Map();
  const docListeners = new Map();

  const makeEl = () => {
    const attrs = new Map();
    const props = new Map();
    const el = {
      style: {
        display: '',
        opacity: '',
        setProperty(k, v) { props.set(k, v); },
        removeProperty(k) { props.delete(k); },
        getPropertyValue(k) { return props.get(k) || ''; }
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
        add(c) {
          const cur = (attrs.get('class') || '').split(/\s+/).filter(Boolean);
          if (!cur.includes(c)) cur.push(c);
          attrs.set('class', cur.join(' '));
        },
        remove(c) {
          const cur = (attrs.get('class') || '').split(/\s+/).filter(x => x && x !== c);
          attrs.set('class', cur.join(' '));
        },
        contains(c) {
          return (attrs.get('class') || '').split(/\s+/).includes(c);
        }
      },
      addEventListener(type, fn) {
        if (!listeners.has(el)) listeners.set(el, new Map());
        listeners.get(el).set(type, fn);
      },
      setAttribute(k, v) {
        attrs.set(k, String(v));
        if (k === 'id' && v) docElements.set(String(v), el);
      },
      getAttribute(k) { return attrs.get(k) ?? null; },
      removeAttribute(k) {
        if (k === 'id') {
          const id = attrs.get('id');
          if (id && docElements.get(id) === el) docElements.delete(id);
        }
        attrs.delete(k);
      },
      remove() {
        if (this.parentElement && Array.isArray(this.parentElement.children)) {
          const idx = this.parentElement.children.indexOf(this);
          if (idx >= 0) this.parentElement.children.splice(idx, 1);
        }
      },
      appendChild(x) {
        if (x) {
          x.parentElement = this;
          this.children.push(x);
          const xId = x.id || x.getAttribute?.('id');
          if (xId) docElements.set(xId, x);
        }
      },
      querySelectorAll() { return []; },
      replaceChildren() { this.children = []; },
      click() { listeners.get(el)?.get('click')?.(); },
      getBoundingClientRect() { return { left: 0, top: 0, width: 100, height: 24, right: 100, bottom: 24 }; },
      trigger(type, ev = {}) { listeners.get(el)?.get(type)?.(ev); }
    };
    return el;
  };

  const host = makeEl();
  host.attachShadow = () => ({
    set innerHTML(_v) { },
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, makeEl());
      return elements.get(id);
    }
  });

  let first = true;
  const timers = [];
  const bodyEl = makeEl();
  bodyEl.id = 'body-root';
  const ideMountEl = makeEl();
  ideMountEl.id = 'ag-ide-mount';
  const sandbox = {
    location: { protocol: 'https:', hostname: '127.0.0.1', pathname: '/c/11111111-1111-1111-1111-111111111111', search: '', ...locationOverrides },
    document: {
      body: bodyEl,
      createElement: () => {
        if (first) { first = false; return host; }
        return makeEl();
      },
      getElementById: id => docElements.get(id) || null,
      querySelector: () => null,
      querySelectorAll: () => [],
      documentElement: { appendChild() { } },
      addEventListener(type, fn) {
        if (!docListeners.has(type)) docListeners.set(type, new Set());
        docListeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        docListeners.get(type)?.delete(fn);
      },
      dispatchEvent(ev) {
        const type = ev?.type || ev;
        for (const fn of (docListeners.get(type) || [])) fn(ev);
      },
      hidden: false
    },
    window: { ...extraWindow },
    __AGContextMeterCore: core,
    AbortController,
    Date,
    setTimeout: () => 1,
    clearTimeout() { },
    setInterval(cb) { timers.push(cb); return 1; },
    clearInterval() { },
    fetch: async () => ({ ok: true, json: async () => ({}) }),
    ...extraSandbox
  };
  if (hostTransport) {
    sandbox.__AGContextMeterHostTransport = hostTransport;
  }
  sandbox.window.location = sandbox.location;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);
  return {
    sandbox,
    host,
    ideMountEl,
    bodyEl,
    elements,
    tick: () => { for (const cb of timers) { try { cb(); } catch { } } },
    flush: () => new Promise(resolve => setImmediate(resolve))
  };
}

test('parseHubCommandLine & discoverIdeHubs: 识别 VS Code agy --hub 工作区并剥离 csrfToken', async () => {
  const winCmd = 'C:\\Users\\DemoUser\\.gemini\\bin\\agy.exe --hub --hub-port=60698 --app_data_dir=antigravity "--add-dir=C:\\Users\\DemoUser\\Desktop\\Personal Documents\\plugin"';
  const parsedWin = parseHubCommandLine(winCmd, 'win32');
  assert.equal(parsedWin.hostKind, 'vscode');
  assert.equal(parsedWin.hubPort, 60698);
  assert.deepEqual(parsedWin.workspacePaths, ['c:/users/demouser/desktop/personal documents/plugin']);

  const posixCmd = '/usr/local/bin/agy --hub --hub-port 61234 --add-dir /Users/dev/project-b';
  const parsedPosix = parseHubCommandLine(posixCmd, 'darwin');
  assert.equal(parsedPosix.hostKind, 'vscode');
  assert.equal(parsedPosix.hubPort, 61234);
  assert.deepEqual(parsedPosix.workspacePaths, ['/Users/dev/project-b']);

  const deskCmd = 'C:\\Program Files\\antigravity\\language_server.exe --subclient_type hub --override_ide_name antigravity';
  assert.equal(parseHubCommandLine(deskCmd, 'win32').hostKind, 'desktop');

  const rawHubs = [
    {
      origin: 'https://127.0.0.1:63643',
      httpsOrigin: 'https://127.0.0.1:63643',
      httpOrigin: 'http://127.0.0.1:63644',
      httpsPort: 63643,
      httpPort: 63644,
      pid: 1001,
      csrfToken: 'secret-desktop-token',
      mtimeMs: 5000
    },
    {
      origin: 'https://127.0.0.1:59836',
      httpsOrigin: 'https://127.0.0.1:59836',
      httpOrigin: 'http://127.0.0.1:60698',
      httpsPort: 59836,
      httpPort: 60698,
      pid: 2002,
      csrfToken: 'secret-vscode-token',
      mtimeMs: 2000
    }
  ];

  const hubs = await discoverIdeHubs({
    platform: 'win32',
    workspacePath: 'C:\\Users\\DemoUser\\Desktop\\Personal Documents\\plugin\\sub',
    discoverLiveDaemonHubs: () => rawHubs,
    inspectProcessCommandLines: async () => new Map([
      [1001, deskCmd],
      [2002, winCmd]
    ])
  });

  assert.equal(hubs.length, 2);
  assert.equal(hubs[0].pid, 2002, '匹配当前工作区的 VS Code hub 应排在第一位');
  assert.equal(hubs[0].hostKind, 'vscode');
  assert.equal(hubs[0].workspaceMatched, true);
  assert.equal(hubs[1].workspaceMatched, false);
  for (const h of hubs) {
    assert.equal('csrfToken' in h, false, 'discoverIdeHubs 绝不能泄露 csrfToken');
  }
  assert.equal(normalizeWorkspacePath('file:///C:/Users/David/Repo/', 'win32'), 'c:/users/david/repo');
});

test('listIdeSessions & buildIdeStatusSummary: 按工作区排序、支持显式 sessionId 并输出紧凑状态', async () => {
  const mockHubs = [
    {
      origin: 'https://127.0.0.1:59836',
      httpsOrigin: 'https://127.0.0.1:59836',
      httpOrigin: 'http://127.0.0.1:60698',
      httpsPort: 59836,
      httpPort: 60698,
      pid: 2002,
      csrfToken: 'never-leak',
      mtimeMs: 9000
    }
  ];

  const sessIdA = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const sessIdB = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';

  const mockConnect = async () => ({
    call: async (method) => {
      assert.equal(method, 'GetAllCascadeTrajectories');
      return {
        trajectorySummaries: {
          [sessIdA]: {
            summary: 'Unrelated Repo Chat',
            workspaces: [{ workspaceFolderAbsoluteUri: 'file:///D:/OtherRepo' }],
            lastModifiedTime: '2026-11-29T10:00:00Z',
            stepCount: 12,
            status: 'IDLE'
          },
          [sessIdB]: {
            summary: 'Current Workspace Chat',
            workspaces: [{ workspaceFolderAbsoluteUri: 'file:///C:/Work/MyProject' }],
            lastModifiedTime: '2026-11-29T08:00:00Z',
            stepCount: 5,
            status: 'IDLE'
          }
        }
      };
    }
  });

  const listed = await listIdeSessions({
    platform: 'win32',
    workspacePath: 'C:\\Work\\MyProject',
    discoverLiveDaemonHubs: () => mockHubs,
    inspectProcessCommandLines: async () => new Map([[2002, 'agy.exe --hub --add-dir=C:\\Work\\MyProject']]),
    connect: mockConnect
  });

  assert.equal(listed.ok, true);
  assert.equal(listed.connected, true);
  assert.equal(listed.activeSessionId, sessIdB, '匹配工作区的会话优先成为活跃会话');
  assert.equal(listed.sessions[0].workspaceMatched, true);
  assert.equal(JSON.stringify(listed).includes('never-leak'), false);

  const overrideListed = await listIdeSessions({
    platform: 'win32',
    workspacePath: 'C:\\Work\\MyProject',
    sessionId: sessIdA,
    discoverLiveDaemonHubs: () => mockHubs,
    inspectProcessCommandLines: async () => new Map([[2002, 'agy.exe --hub --add-dir=C:\\Work\\MyProject']]),
    connect: mockConnect
  });
  assert.equal(overrideListed.activeSessionId, sessIdA);

  const summary = await buildIdeStatusSummary({
    platform: 'win32',
    workspacePath: 'C:\\Work\\MyProject',
    discoverLiveDaemonHubs: () => mockHubs,
    inspectProcessCommandLines: async () => new Map([[2002, 'agy.exe --hub --add-dir=C:\\Work\\MyProject']]),
    connect: mockConnect,
    getPluginSettings: () => ({ contextPreferences: { 'gemini-4-neon:high': { mode: 'fixed', limit: 1000000 } } }),
    collect: async () => ({
      workspacePath: 'C:\\Work\\MyProject',
      latest: { model: 'gemini-4-neon:high', low: 100000, high: 100000 },
      cascadeModelConfigs: [],
      modelCapabilitiesById: {}
    }),
    fetchQuotaSnapshotFromHost: async () => ({
      ok: true,
      planTierSummary: 'Google AI Pro',
      snapshot: {
        activeStatus: 'low',
        badgeText: '15%',
        badgeTag: '5h',
        syncState: 'fresh',
        activePool: { remainingFraction: 0.15 },
        pools: [
          { poolKey: 'shared_gemini_main', title: 'Gemini', remainingFraction: 0.15, percentText: '15%', status: 'low', primaryBucket: { windowShort: '5h' } },
          { poolKey: 'shared_3p_pool', title: 'Claude', remainingFraction: 0.8, percentText: '80%', status: 'available', primaryBucket: { windowShort: '5h' } }
        ]
      }
    })
  });

  assert.equal(summary.connected, true);
  assert.equal(summary.activeSessionId, sessIdB);
  assert.equal(summary.usedTokens, 100000);
  assert.equal(summary.limitTokens, 1000000);
  assert.equal(summary.usagePct, 10);
  assert.equal(summary.lowestQuotaPct, 15);
  assert.equal(summary.lowQuotaWarning, true);
  assert.equal(summary.quotaSummary, '15% (5h)');
  assert.equal(summary.planTierSummary, 'Google AI Pro');
});

test('createIdeBridge().dispatch: 覆盖支持路由、脱敏 _raw、拒绝桌面专属路由及未知路由', async () => {
  const savedCalls = [];
  const bridge = createIdeBridge({
    workspacePath: 'C:\\Work\\Repo',
    discoverLiveDaemonHubs: () => [{ origin: 'https://127.0.0.1:59836', pid: 2002, csrfToken: 'tok-secret', mtimeMs: 1 }],
    inspectProcessCommandLines: async () => new Map([[2002, 'agy.exe --hub --add-dir=C:\\Work\\Repo']]),
    connect: async () => ({
      call: async () => ({
        trajectorySummaries: {
          '11111111-1111-1111-1111-111111111111': { summary: 'Demo', lastModifiedTime: 1700000000000, stepCount: 3 }
        }
      })
    }),
    collect: async (_origin, id) => ({ conversation: id, latest: { model: 'gemini-4-neon:high', low: 1000, high: 1000 } }),
    collectTurnState: async (_origin, id) => ({ conversation: id, status: 'IDLE' }),
    getTokenHistoryResponse: async () => ({ ok: true, data: { totalTokens: 1234 } }),
    fetchQuotaSnapshotFromHost: async () => ({
      ok: true,
      email: 'user@example.com',
      snapshot: { pools: [] },
      _raw: { sensitiveSecretField: 'must-be-stripped' }
    }),
    getPluginSettings: () => ({ panelLanguage: 'zh-CN' }),
    savePluginSettings: (req) => {
      savedCalls.push(req);
      return { ok: true, settings: req };
    },
    syncPricingCatalogAsync: async () => ({ ok: true, updated: false }),
    getSharedAccountsManager: () => ({
      detectCurrentActiveAccount: async () => ({ email: 'user@example.com' }),
      getOverviewState: () => ({ activeAccountEmail: 'user@example.com', accounts: [] }),
      syncActiveHostQuotaSnapshot() {}
    })
  });

  const events = [];
  const unsub = bridge.subscribe(ev => events.push(ev));

  const rt = await bridge.dispatch('/runtime-info');
  assert.equal(rt.ok, true);
  assert.equal(rt.backendSource, 'ide-bridge');
  assert.deepEqual(rt.capabilities, IDE_BRIDGE_CAPABILITIES);
  assert.equal(JSON.stringify(rt).includes('tok-secret'), false);

  const scan = await bridge.dispatch('/scan', { id: '11111111-1111-1111-1111-111111111111' });
  assert.equal(scan.ok, true);
  assert.equal(scan.data.conversation, '11111111-1111-1111-1111-111111111111');
  assert.equal(scan.data.backendSource, 'ide-bridge');

  const turn = await bridge.dispatch('/turn-state', { id: '11111111-1111-1111-1111-111111111111' });
  assert.equal(turn.ok, true);
  assert.equal(turn.data.status, 'IDLE');

  const hist = await bridge.dispatch('/token-history', {});
  assert.equal(hist.ok, true);
  assert.equal(hist.data.totalTokens, 1234);

  const quota = await bridge.dispatch('/quota', {});
  assert.equal(quota.ok, true);
  assert.equal('_raw' in quota.data, false, '/quota 返回必须剥离 _raw');

  const gotSettings = await bridge.dispatch('/get-settings', {});
  assert.equal(gotSettings.panelLanguage, 'zh-CN');

  const saved = await bridge.dispatch('/save-settings', { panelLanguage: 'en' });
  assert.equal(saved.ok, true);
  assert.equal(savedCalls.length, 1);

  const acc = await bridge.dispatch('/accounts-overview', {});
  assert.equal(acc.activeAccountEmail, 'user@example.com');

  const pricing = await bridge.dispatch('/sync-pricing', {});
  assert.equal(pricing.ok, true);

  for (const blockedRoute of UNSUPPORTED_IDE_ROUTES) {
    const res = await bridge.dispatch(blockedRoute, {});
    assert.equal(res.ok, false);
    assert.equal(res.supported, false);
    assert.equal(res.code, 'UNSUPPORTED_IN_IDE_HOST');
  }

  const unknown = await bridge.dispatch('/not-a-real-route', {});
  assert.equal(unknown.ok, false);
  assert.equal(unknown.code, 'UNKNOWN_ROUTE');

  assert.ok(events.some(e => e.type === 'scan-updated'));
  assert.ok(events.some(e => e.type === 'quota-updated'));
  assert.ok(events.some(e => e.type === 'settings-updated'));
  unsub();
  bridge.dispose();
});

test('startIdeBridgeServer: 校验 Token 与 Origin、响应 POST、支持 SSE 并在 close 后干净退出', async () => {
  const bridge = createIdeBridge({
    discoverLiveDaemonHubs: () => [],
    getPluginSettings: () => ({ panelLanguage: 'zh-CN' })
  });
  const srv = await startIdeBridgeServer({ bridge, port: 0, token: 'unit-test-secret-token' });

  try {
    const postReq = (route, headers = {}, body = {}) => new Promise((resolve, reject) => {
      const req = http.request({
        hostname: '127.0.0.1',
        port: srv.port,
        path: route,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers }
      }, res => {
        let raw = '';
        res.on('data', chunk => { raw += chunk; });
        res.on('end', () => {
          resolve({ status: res.statusCode, json: raw ? JSON.parse(raw) : null });
        });
      });
      req.on('error', reject);
      req.end(JSON.stringify(body));
    });

    const noTok = await postReq('/runtime-info', {});
    assert.equal(noTok.status, 403);
    const badTok = await postReq('/runtime-info', { 'X-AG-Context-Token': 'wrong-token' });
    assert.equal(badTok.status, 403);

    const badOrigin = await postReq('/runtime-info', {
      'X-AG-Context-Token': 'unit-test-secret-token',
      Origin: 'https://evil.example.com'
    });
    assert.equal(badOrigin.status, 403);

    const okRt = await postReq('/runtime-info', {
      'X-AG-Context-Token': 'unit-test-secret-token',
      Origin: 'vscode-webview://1234abcd'
    });
    assert.equal(okRt.status, 200);
    assert.equal(okRt.json.ok, true);
    assert.equal(okRt.json.backendSource, 'ide-bridge');

    const okSummary = await postReq('/ide-status-summary', {
      'X-AG-Context-Token': 'unit-test-secret-token'
    });
    assert.equal(okSummary.status, 200);
    assert.equal(okSummary.json.ok, true);
    assert.equal(okSummary.json.connected, false);

    const sseText = await new Promise((resolve, reject) => {
      const req = http.get({
        hostname: '127.0.0.1',
        port: srv.port,
        path: '/events',
        headers: { 'X-AG-Context-Token': 'unit-test-secret-token' }
      }, res => {
        assert.equal(res.statusCode, 200);
        let acc = '';
        res.on('data', chunk => {
          acc += chunk.toString('utf8');
          if (acc.includes('"custom-ping"')) {
            req.destroy();
            resolve(acc);
          }
        });
        setTimeout(() => bridge.emitEvent({ type: 'custom-ping', value: 42 }), 20);
      });
      req.on('error', err => {
        if (err && err.code === 'ECONNRESET') return;
        reject(err);
      });
    });
    assert.match(sseText, /event: ready/);
    assert.match(sseText, /event: custom-ping/);
    assert.match(sseText, /"value":42/);
  } finally {
    await srv.close();
  }
});

test('meter-renderer.js 宿主传输层隔离: 默认桌面门禁保持不变，IDE Webview 注入 __AGContextMeterHostTransport 后完整启动', async () => {
  const blockedVm = createRendererVmHarness({
    locationOverrides: { protocol: 'vscode-webview:', hostname: 'ext-host', pathname: '/index.html' },
    hostTransport: null
  });
  assert.equal(blockedVm.sandbox.__AGContextMeter, undefined);

  const desktopVm = createRendererVmHarness({
    locationOverrides: { protocol: 'https:', hostname: '127.0.0.1', pathname: '/c/11111111-1111-1111-1111-111111111111' },
    hostTransport: null
  });
  assert.ok(desktopVm.sandbox.__AGContextMeter);
  assert.equal(desktopVm.sandbox.__AGContextMeter.getHostTransportStateForTest().active, false);
  desktopVm.sandbox.__AGContextMeter.dispose();

  const activeUuid = '33333333-3333-3333-3333-333333333333';
  const invokedRoutes = [];
  const bridge = createIdeBridge({
    discoverLiveDaemonHubs: () => [{ origin: 'https://127.0.0.1:59836', pid: 2002, csrfToken: 'secret', mtimeMs: 1 }],
    inspectProcessCommandLines: async () => new Map([[2002, 'agy.exe --hub']]),
    collect: async (_origin, id) => ({
      version: '0.9.3',
      conversation: id,
      latest: { model: 'gemini-4-neon:high', low: 2048, high: 2048 },
      session: { groups: {}, total: { chars: 1000, low: 2048, high: 2048 }, attachmentTotal: core.empty(), attachments: [], unknownFiles: 0, steps: 2 },
      cascadeModelConfigs: [],
      modelCapabilitiesById: {}
    }),
    collectTurnState: async (_origin, id) => ({ conversation: id, status: 'IDLE' }),
    getTokenHistoryResponse: async () => ({ ok: true, data: { totalTokens: 500 } }),
    fetchQuotaSnapshotFromHost: async () => ({ ok: true, snapshot: { pools: [] } }),
    getPluginSettings: () => ({ panelLanguage: 'zh-CN' }),
    getSharedAccountsManager: () => ({
      detectCurrentActiveAccount: async () => null,
      getOverviewState: () => ({ activeAccountEmail: null, accounts: [] }),
      syncActiveHostQuotaSnapshot() {}
    })
  });

  const ideVm = createRendererVmHarness({
    locationOverrides: { protocol: 'vscode-webview:', hostname: '1234-webview', pathname: '/index.html' },
    hostTransport: {
      backendSource: 'ide-bridge',
      version: '0.9.3',
      capabilities: IDE_BRIDGE_CAPABILITIES,
      getActiveRoute: () => ({ activeId: activeUuid, panes: [activeUuid] }),
      invoke: async (route, body) => {
        invokedRoutes.push({ route, body });
        return await bridge.dispatch(route, body);
      }
    }
  });

  await ideVm.flush();
  const api = ideVm.sandbox.__AGContextMeter;
  try {
    assert.ok(api, 'IDE Webview 模式下应成功挂载 __AGContextMeter');
    const state = api.getHostTransportStateForTest();
    assert.equal(state.active, true);
    assert.equal(state.embeddedIde, true);
    assert.equal(state.routeOverride.activeId, activeUuid);
    assert.equal(api.getConversationScopeStateForTest().activeRoute, activeUuid);

    ideVm.tick();
    await api.refreshQuotaForTest(true);
    await ideVm.flush();
    assert.ok(invokedRoutes.some(r => r.route === '/scan' || r.route === '/turn-state' || r.route === '/quota'));

    const settingsRes = api.openContextSettingsForTest();
    assert.equal(settingsRes.mode, 'fallback');

    assert.equal(ideVm.host.parentElement, ideVm.ideMountEl);
    assert.notEqual(ideVm.host.parentElement, ideVm.bodyEl);
    api.showPanel('context');
    assert.equal(ideVm.elements.get('panel').hidden, false);
    ideVm.sandbox.document.dispatchEvent({ type: 'click', composedPath: () => [] });
    ideVm.sandbox.document.dispatchEvent({ type: 'keydown', key: 'Escape' });
    assert.equal(ideVm.elements.get('panel').hidden, false, 'IDE 模式下点击外部和 Esc 不应关闭主面板');
  } finally {
    api.dispose();
    bridge.dispose();
  }
});

test('accounts-action: 放开安全账号操作、透传 openExternal、拦截后台自动切号/保活、支持确认后切号重载', async () => {
  const dispatched = [];
  const restarted = [];
  const openedUrls = [];
  const mockOpenExternal = async url => { openedUrls.push(url); return true; };

  let confirmResult = false;
  let confirmArgs = null;

  const mockMgr = {
    getOverviewState: () => ({ activeAccountEmail: 'a@example.com', accounts: [{ email: 'a@example.com' }, { email: 'b@example.com' }] }),
    detectCurrentActiveAccount: async () => ({ email: 'a@example.com' })
  };

  const bridgeNoRestart = createIdeBridge({
    openExternal: mockOpenExternal,
    getSharedAccountsManager: () => mockMgr,
    dispatchAccountsAction: async (mgr, payload, opts) => {
      dispatched.push({ payload, opts });
      return { ok: true, action: payload.action, overview: mgr.getOverviewState() };
    }
  });

  const events = [];
  bridgeNoRestart.subscribe(ev => events.push(ev));

  for (const act of ['refresh_quota', 'import_current', 'oauth_login', 'remove']) {
    assert.ok(IDE_SAFE_ACCOUNT_ACTIONS.includes(act));
    const res = await bridgeNoRestart.dispatch('/accounts-action', { action: act, email: 'b@example.com' });
    assert.equal(res.ok, true);
    assert.equal(dispatched[dispatched.length - 1].opts.openExternal, mockOpenExternal);
  }
  assert.equal(events.filter(e => e.type === 'accounts-updated').length, 4);

  for (const blockedAct of IDE_BLOCKED_ACCOUNT_ACTIONS) {
    const res = await bridgeNoRestart.dispatch('/accounts-action', { action: blockedAct });
    assert.equal(res.ok, false);
    assert.equal(res.supported, false);
    assert.equal(res.code, 'UNSUPPORTED_IN_IDE_HOST');
  }

  const switchBlocked = await bridgeNoRestart.dispatch('/accounts-action', { action: 'switch', email: 'b@example.com' });
  assert.equal(switchBlocked.ok, false);
  assert.equal(switchBlocked.supported, false);
  assert.equal(switchBlocked.code, 'UNSUPPORTED_IN_IDE_HOST');
  bridgeNoRestart.dispose();

  dispatched.length = 0;
  const bridgeWithRestart = createIdeBridge({
    openExternal: mockOpenExternal,
    confirmAccountSwitch: async args => { confirmArgs = args; return confirmResult; },
    restartHost: async meta => { restarted.push(meta); return { ok: true, supported: true }; },
    getSharedAccountsManager: () => mockMgr,
    dispatchAccountsAction: async (mgr, payload, opts) => {
      dispatched.push({ payload, opts });
      if (typeof opts.restartClient === 'function') {
        await opts.restartClient();
      }
      return { ok: true, restartPending: true, overview: mgr.getOverviewState() };
    }
  });
  const switchEvents = [];
  bridgeWithRestart.subscribe(ev => switchEvents.push(ev));

  confirmResult = false;
  const cancelRes = await bridgeWithRestart.dispatch('/accounts-action', { action: 'switch', email: 'B@Example.com' });
  assert.equal(cancelRes.ok, false);
  assert.equal(cancelRes.cancelled, true);
  assert.equal(cancelRes.reason, 'user_cancelled_restart');
  assert.deepEqual(confirmArgs, { email: 'b@example.com', activeEmail: 'a@example.com' });
  assert.equal(dispatched.length, 0);
  assert.equal(restarted.length, 0);

  confirmResult = true;
  const okSwitch = await bridgeWithRestart.dispatch('/accounts-action', { action: 'switch', email: 'B@Example.com' });
  assert.equal(okSwitch.ok, true);
  assert.equal(okSwitch.restartPending, true);
  assert.equal(dispatched.length, 1);
  assert.equal(dispatched[0].opts.requiresClientRestart, true);
  assert.equal(dispatched[0].opts.allowManualRestartPending, false);
  assert.deepEqual(restarted, [{ reason: 'account_switch', email: 'b@example.com' }]);
  assert.ok(switchEvents.some(e => e.type === 'accounts-updated' && e.action === 'switch' && e.email === 'b@example.com'));
  bridgeWithRestart.dispose();

  let capturedLoginOpts = null;
  const outLogin = await dispatchAccountsAction({
    async startOAuthLogin(loginOpts) {
      capturedLoginOpts = loginOpts;
      await loginOpts?.openExternal?.('https://accounts.google.com/o/oauth2/auth');
      return { ok: true };
    },
    getOverviewState: () => ({ activeAccountEmail: 'a@example.com', accounts: [] })
  }, { action: 'oauth_login' }, { openExternal: mockOpenExternal });
  assert.equal(outLogin.ok, true);
  assert.equal(capturedLoginOpts.openExternal, mockOpenExternal);
  assert.deepEqual(openedUrls, ['https://accounts.google.com/o/oauth2/auth']);
});

test('accounts UI: 清晰标记三种登录凭据模式，无凭据账号提供可点击去登录授权/导入凭据按钮', async () => {
  const actions = [];
  const overview = {
    activeAccountEmail: 'active-no-token@example.com',
    accounts: [
      {
        email: 'active-no-token@example.com',
        maskedEmail: 'ac***@example.com',
        isActive: true,
        hasRefreshToken: false,
        source: 'client_auto_detected'
      },
      {
        email: 'oauth-user@example.com',
        maskedEmail: 'oa***@example.com',
        isActive: false,
        hasRefreshToken: true,
        source: 'oauth_login'
      },
      {
        email: 'imported-user@example.com',
        maskedEmail: 'im***@example.com',
        isActive: false,
        hasRefreshToken: true,
        source: 'client_import'
      },
      {
        email: 'host-detected@example.com',
        maskedEmail: 'ho***@example.com',
        isActive: false,
        hasRefreshToken: false,
        source: 'client_auto_detected'
      }
    ]
  };

  const vm = createRendererVmHarness({
    locationOverrides: { protocol: 'vscode-webview:', hostname: '1234-webview', pathname: '/index.html' },
    hostTransport: {
      backendSource: 'ide-bridge',
      version: '0.9.3',
      capabilities: IDE_BRIDGE_CAPABILITIES,
      getActiveRoute: () => ({ activeId: '33333333-3333-3333-3333-333333333333', panes: [] }),
      invoke: async (route, body) => {
        if (route === '/accounts-overview') return overview;
        if (route === '/accounts-action') {
          actions.push(body);
          return { ok: true, overview };
        }
        if (route === '/get-settings') return { panelLanguage: 'zh-CN' };
        if (route === '/quota') return { ok: true, data: { snapshot: { pools: [] } } };
        return { ok: true, data: {} };
      }
    }
  });

  await vm.flush();
  const api = vm.sandbox.__AGContextMeter;
  try {
    vm.elements.get('btn-ctx-open-autoswitch-rules')?.click();
    await vm.flush();

    const listEl = vm.elements.get('ctx-accounts-list');
    const collectNodes = (node, out = []) => {
      if (!node || typeof node !== 'object') return out;
      out.push(node);
      for (const ch of (node.children || [])) collectNodes(ch, out);
      return out;
    };
    const nodes = collectNodes(listEl);
    const pills = nodes.filter(n => String(n.className || '').includes('quota-acct-source-pill'));
    assert.deepEqual(
      pills.map(p => p.textContent),
      ['宿主探测 · 无凭据', 'OAuth 授权', '已导入凭据', '宿主探测 · 无凭据']
    );

    const impBtn = nodes.find(n => n.textContent === '导入凭据');
    const authBtn = nodes.find(n => n.textContent === '去登录授权');
    assert.ok(impBtn && !impBtn.disabled, '活跃但无凭据账号应渲染可点击的导入凭据按钮');
    assert.ok(authBtn && !authBtn.disabled, '非活跃且无凭据账号应渲染可点击的去登录授权按钮');

    impBtn.click();
    await vm.flush();
    authBtn.click();
    await vm.flush();
    assert.equal(actions.some(a => a.action === 'import_current'), true);
    assert.equal(actions.some(a => a.action === 'oauth_login'), true);
  } finally {
    api.dispose();
  }
});

test('launch-cli: 宿主侧保留凭据令牌，桥接响应仅返回必要公开字段', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-bridge-launch-cli-'));
  try {
    const stateDir = path.join(tmpDir, 'state');
    const profilesDir = path.join(tmpDir, 'cli-profiles');
    fs.mkdirSync(stateDir, { recursive: true });
    const fakeCli = path.join(tmpDir, process.platform === 'win32' ? 'agy.exe' : 'agy');
    fs.writeFileSync(fakeCli, 'stub', { mode: 0o755 });

    fs.writeFileSync(path.join(stateDir, 'accounts_v1.json'), JSON.stringify({
      version: 1,
      accounts: {
        'isolated_user@example.com': {
          email: 'isolated_user@example.com',
          credential: {
            accessToken: 'secret-oauth-access-token-123',
            refreshToken: 'secret-refresh-token-456'
          }
        }
      }
    }), 'utf8');

    const bridge = createIdeBridge({
      workspacePath: tmpDir,
      discoverLiveDaemonHubs: () => []
    });

    try {
      const res = await bridge.dispatch('/launch-cli', {
        cliPath: fakeCli,
        cwd: tmpDir,
        account: 'isolated_user@example.com',
        stateDir,
        cliProfilesDir: profilesDir,
        dryRun: true,
        _inspectAppleScript: true
      });
      assert.equal(res.ok, true);
      assert.equal(res.dryRun, true);
      assert.equal(res.account, 'isolated_user@example.com');
      assert.equal(res.keyringBypassed, true);
      assert.equal('env' in res, false, '/launch-cli 响应不应透传 env');
      assert.equal('shellCmd' in res, false, '/launch-cli 响应不应透传 shellCmd');
      assert.equal('appleScript' in res, false, '/launch-cli 响应不应透传 appleScript');
      assert.equal('isolatedDir' in res, false, '/launch-cli 响应不应透传 isolatedDir');
      assert.equal('cliPath' in res, false, '/launch-cli 响应不应透传宿主 cliPath');
      assert.equal('exePath' in res, false, '/launch-cli 响应不应透传宿主 exePath');

      const serialized = JSON.stringify(res);
      assert.equal(serialized.includes('secret-oauth-access-token-123'), false);
      assert.equal(serialized.includes('secret-refresh-token-456'), false);
      assert.equal(serialized.includes('JETSKI_OAUTH_TOKEN'), false);
    } finally {
      bridge.dispose();
    }

    const stripped = sanitizeLaunchCliBridgeResult({
      ok: true,
      dryRun: true,
      cwd: '/tmp/ws',
      model: 'gemini-3.8-flash-high',
      account: 'isolated_user@example.com',
      keyringBypassed: true,
      terminal: 'Terminal.app',
      shellCmd: "export JETSKI_OAUTH_TOKEN='secret-oauth-access-token-123'",
      appleScript: 'tell application "Terminal" to do script "JETSKI_OAUTH_TOKEN=secret"',
      env: { JETSKI_OAUTH_TOKEN: 'secret-oauth-access-token-123' },
      isolatedDir: '/tmp/iso',
      probeFile: '/tmp/probe',
      cliPath: '/Applications/Antigravity.app/bin/agy',
      exePath: '/Applications/Antigravity.app/bin/agy',
      telemetry: { cmdPid: 99 },
      runtimeInfo: { helperSha256: 'abc' },
      modelContextPreference: { mode: 'fixed', limitTokens: 200000, extraInternal: 'hide' },
      args: ['--model', 'gemini-3.8-flash-high']
    });
    assert.equal(stripped.ok, true);
    assert.equal(stripped.terminal, 'Terminal.app');
    assert.deepEqual(stripped.modelContextPreference, { mode: 'fixed', limitTokens: 200000 });
    assert.equal(JSON.stringify(stripped).includes('secret-oauth-access-token-123'), false);
    assert.equal('shellCmd' in stripped, false);
    assert.equal('appleScript' in stripped, false);
    assert.equal('env' in stripped, false);
    assert.equal('isolatedDir' in stripped, false);
    assert.equal('telemetry' in stripped, false);
    assert.equal('runtimeInfo' in stripped, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('buildIdeStatusSummary: 复用看板 latest.actual / budget 口径并保留未知额度空值', async () => {
  const sessId = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
  const mockHubs = [{ origin: 'https://127.0.0.1:59836', pid: 2002, csrfToken: 'secret', mtimeMs: 100 }];
  const mockConnect = async () => ({
    call: async () => ({
      trajectorySummaries: {
        [sessId]: { summary: 'Dashboard Parity', lastModifiedTime: 1700000000000, stepCount: 6 }
      }
    })
  });

  const summary = await buildIdeStatusSummary({
    platform: 'win32',
    discoverLiveDaemonHubs: () => mockHubs,
    inspectProcessCommandLines: async () => new Map([[2002, 'agy.exe --hub']]),
    connect: mockConnect,
    getPluginSettings: () => ({}),
    collect: async () => ({
      latest: {
        model: 'model_placeholder_m532',
        modelId: 'model_placeholder_m532',
        actual: 100000,
        used: 100000,
        budget: 200000
      },
      session: {
        total: { chars: 245000, low: 50000, high: 90000 }
      },
      cascadeModelConfigs: [],
      modelCapabilitiesById: {}
    }),
    fetchQuotaSnapshotFromHost: async () => ({
      ok: true,
      snapshot: {
        activeStatus: 'unknown',
        badgeText: '未知',
        syncState: 'unknown',
        activePool: { remainingFraction: null },
        pools: [
          { poolKey: 'shared_gemini_main', title: 'Gemini', remainingFraction: null, percentText: '未知', status: 'unknown' }
        ]
      }
    })
  });

  assert.equal(summary.usedTokens, 100000, '应优先使用看板 latest.actual 100K 而非 70K');
  assert.equal(summary.limitTokens, 200000, '应优先采信宿主确认窗口 latest.budget 200K');
  assert.equal(summary.usagePct, 50);
  assert.equal(summary.modelLabel, 'Gemini 4 Neon (High)');
  assert.equal(summary.lowestQuotaPct, null, '缺失额度应保留 null 而非转换为 0%');
  assert.equal(summary.activePoolPct, null, '缺失活跃池额度应保留 null 而非转换为 0%');
  assert.equal(summary.quotaSummary, '未知');
  assert.equal(summary.lowQuotaWarning, false, '未知额度不应误报低额度告警');

  const compactedSummary = await buildIdeStatusSummary({
    platform: 'win32',
    discoverLiveDaemonHubs: () => mockHubs,
    inspectProcessCommandLines: async () => new Map([[2002, 'agy.exe --hub']]),
    connect: mockConnect,
    getPluginSettings: () => ({}),
    collect: async () => ({
      latest: {
        model: 'gemini-4-neon:high',
        actual: null,
        compacted: true,
        postCompactEstimate: 42000,
        budget: 200000
      },
      cascadeModelConfigs: [],
      modelCapabilitiesById: {}
    }),
    fetchQuotaSnapshotFromHost: async () => ({
      ok: true,
      snapshot: {
        activeStatus: 'exhausted',
        badgeText: '0%',
        syncState: 'fresh',
        activePool: { remainingFraction: 0 },
        pools: [{ poolKey: 'shared_gemini_main', title: 'Gemini', remainingFraction: 0, percentText: '0%', status: 'exhausted' }]
      }
    })
  });

  assert.equal(compactedSummary.usedTokens, 42000);
  assert.equal(compactedSummary.limitTokens, 200000);
  assert.equal(compactedSummary.usagePct, 21);
  assert.equal(compactedSummary.lowestQuotaPct, 0);
  assert.equal(compactedSummary.activePoolPct, 0);
  assert.equal(compactedSummary.lowQuotaWarning, true);
});

test('ide-bridge v1.0.16 同步路由: 会话导出/文件定位/外链打开/任务额度/记忆与桌面专属拦截', async () => {
  const openedUrls = [];
  const bridge = createIdeBridge({
    workspacePath: 'C:\\Work\\Repo',
    discoverLiveDaemonHubs: () => [{ origin: 'https://127.0.0.1:59836', pid: 2002, csrfToken: 'tok', mtimeMs: 1 }],
    inspectProcessCommandLines: async () => new Map([[2002, 'agy.exe --hub --add-dir=C:\\Work\\Repo']]),
    openExternal: async url => {
      openedUrls.push(url);
      return true;
    },
    getSessionExportMetaAsync: async id => ({ ok: true, conversationId: id, totalTurns: 3 }),
    exportSessionTranscriptAsync: async req => ({
      ok: true,
      format: req.format || 'md',
      content: `# Export ${req.conversationId}`,
      suggestedFilename: 'demo.md'
    }),
    revealLocalFileInManager: raw => { assert.equal(raw, 'C:\\Work\\Repo\\README.md'); return { ok: true, revealed: raw }; },
    openLocalFileSafe: async (raw, opts) => {
      assert.equal(raw, 'C:\\Work\\Repo\\script.ps1');
      return { ok: true, opened: raw, mode: opts?.mode || 'default' };
    },
    probeLocalHtmlRisk: raw => ({ ok: true, isHtml: true, risky: raw.includes('huge'), sizeBytes: 600000 }),
    mergeRendererTaskQuotaObservation: req => ({ ok: true, merged: req.taskId || 'ok' }),
    getConnectorNames: async () => ({ ok: true, connectors: ['github'] }),
    personalInstructions: req => ({ ok: true, query: req.scope || 'all' }),
    projectMemoryRequest: async (origin, req, opts) => ({ ok: true, origin, action: req.action, pluginMode: opts.pluginMode })
  });

  const meta = await bridge.dispatch('/export-session-meta', { conversationId: 'conv-1' });
  assert.equal(meta.ok, true);
  assert.equal(meta.totalTurns, 3);
  assert.equal(meta.backendSource, 'ide-bridge');

  const exp = await bridge.dispatch('/export-session', { conversationId: 'conv-1', format: 'md' });
  assert.equal(exp.ok, true);
  assert.equal(exp.content, '# Export conv-1');
  assert.equal(exp.backendSource, 'ide-bridge');

  const rev = await bridge.dispatch('/reveal-local-file', { path: 'C:\\Work\\Repo\\README.md' });
  assert.equal(rev.ok, true);
  assert.equal(rev.revealed, undefined, '桥接层不能回传完整路径');

  const openRes = await bridge.dispatch('/open-local-file', { uri: 'C:\\Work\\Repo\\script.ps1', mode: 'default' });
  assert.equal(openRes.ok, true);
  assert.equal(openRes.opened, undefined, '桥接层不能回传完整路径');
  assert.equal(openRes.mode, 'default');
  assert.equal(openRes.backendSource, 'ide-bridge');

  const probeRes = await bridge.dispatch('/probe-local-html', { uri: 'C:\\Work\\Repo\\huge.html' });
  assert.equal(probeRes.ok, true);
  assert.equal(probeRes.risky, true);
  assert.equal(probeRes.backendSource, 'ide-bridge');

  assert.equal(bridge.capabilities.openContextItem, true, 'IDE bridge capabilities 必须声明 openContextItem: true');
  const openCtxMissing = await bridge.dispatch('/open-context-item', { itemId: 'ctxfile_deadbeef00000000' });
  assert.equal(openCtxMissing.ok, false);
  assert.equal(openCtxMissing.errorCode, 'unknown_item_id');

  const extOk = await bridge.dispatch('/open-external', { url: 'https://github.com/elviscjn-cjn/antigravity-context-viewer' });
  assert.equal(extOk.ok, true);
  assert.equal(extOk.opened, true);
  assert.equal(openedUrls.length, 1);

  const extBad = await bridge.dispatch('/open-external', { url: 'file:///C:/Windows/System32/calc.exe' });
  assert.equal(extBad.ok, false);

  const tqOk = await bridge.dispatch('/record-task-quota', { taskId: 't-1', tokens: 120 });
  assert.equal(tqOk.ok, true);
  assert.equal(tqOk.merged, 't-1');

  const tqBig = await bridge.dispatch('/record-task-quota', { blob: 'x'.repeat(70 * 1024) });
  assert.equal(tqBig.ok, false);
  assert.equal(tqBig.statusCode, 400);

  const conn = await bridge.dispatch('/connector-names', {});
  assert.deepEqual(conn.connectors, ['github']);

  const pi = await bridge.dispatch('/personal-instructions', { scope: 'workspace' });
  assert.equal(pi.query, 'workspace');

  const pm = await bridge.dispatch('/project-memory', { action: 'list' });
  assert.equal(pm.ok, true);
  assert.equal(pm.pluginMode, true);

  for (const r of [
    '/host-guard-status',
    '/cloudcode-context-status',
    '/native-migration-status',
    '/plugin-state',
    '/autoguard-status',
    '/launcher-status'
  ]) {
    const blocked = await bridge.dispatch(r, {});
    assert.equal(blocked.ok, false);
    assert.equal(blocked.supported, false);
    assert.equal(blocked.code, 'UNSUPPORTED_IN_IDE_HOST');
  }

  bridge.dispose();
});

test('buildIdeStatusSummary: 透传配额新鲜度与账号不匹配标记，降级 syncState 并抑制失配额度', async () => {
  const sessId = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
  const mockHubs = [{ origin: 'https://127.0.0.1:59836', pid: 2002, csrfToken: 'secret', mtimeMs: 100 }];
  const mockConnect = async () => ({
    call: async () => ({
      trajectorySummaries: {
        [sessId]: { summary: 'Quota Freshness Test', lastModifiedTime: 1700000000000, stepCount: 4 }
      }
    })
  });
  const baseOpts = {
    platform: 'win32',
    discoverLiveDaemonHubs: () => mockHubs,
    inspectProcessCommandLines: async () => new Map([[2002, 'agy.exe --hub']]),
    connect: mockConnect,
    getPluginSettings: () => ({}),
    collect: async () => ({
      latest: { model: 'gemini-4-neon:high', actual: 80000, budget: 200000 },
      cascadeModelConfigs: [],
      modelCapabilitiesById: {}
    })
  };

  // Scenario 1: rate-limit backoff serving cached quota
  const backoffSummary = await buildIdeStatusSummary({
    ...baseOpts,
    fetchQuotaSnapshotFromHost: async () => ({
      ok: false,
      backoffActive: true,
      fromCacheOnly: true,
      dataFreshness: 'backoff_cached',
      planTierSummary: 'Google AI Pro',
      snapshot: {
        activeStatus: 'available',
        badgeText: '62%',
        badgeTag: '5h',
        syncState: 'fresh',
        activePool: { remainingFraction: 0.62 },
        pools: [
          { poolKey: 'shared_gemini_main', title: 'Gemini', remainingFraction: 0.62, percentText: '62%', status: 'available', primaryBucket: { windowShort: '5h' } }
        ]
      }
    })
  });
  assert.equal(backoffSummary.syncState, 'cached');
  assert.equal(backoffSummary.dataFreshness, 'backoff_cached');
  assert.equal(backoffSummary.quotaSummary, '62% (5h)');
  assert.equal(backoffSummary.pools.length, 1);

  // Cache hit without backoff
  const cacheHitSummary = await buildIdeStatusSummary({
    ...baseOpts,
    fetchQuotaSnapshotFromHost: async () => ({
      ok: true,
      cacheHit: true,
      dataFreshness: 'collector_ttl_cache',
      snapshot: {
        activeStatus: 'available',
        badgeText: '75%',
        syncState: 'fresh',
        activePool: { remainingFraction: 0.75 },
        pools: [{ poolKey: 'shared_gemini_main', title: 'Gemini', remainingFraction: 0.75, percentText: '75%', status: 'available' }]
      }
    })
  });
  assert.equal(cacheHitSummary.syncState, 'cached');
  assert.equal(cacheHitSummary.dataFreshness, 'collector_ttl_cache');

  // Scenario 2: account identity mismatch suppresses mismatched pool percentages
  const mismatchSummary = await buildIdeStatusSummary({
    ...baseOpts,
    fetchQuotaSnapshotFromHost: async () => ({
      ok: false,
      accountIdentityMismatch: true,
      identityVerified: false,
      planTierSummary: 'Google AI Ultra',
      snapshot: {
        activeStatus: 'available',
        badgeText: '92%',
        badgeTag: '5h',
        syncState: 'fresh',
        activePool: { remainingFraction: 0.92 },
        pools: [
          { poolKey: 'shared_gemini_main', title: 'Gemini', remainingFraction: 0.92, percentText: '92%', status: 'available', primaryBucket: { windowShort: '5h' } }
        ]
      }
    })
  });
  assert.equal(mismatchSummary.syncState, 'mismatch');
  assert.equal(mismatchSummary.dataFreshness, 'account_mismatch');
  assert.equal(mismatchSummary.quotaSummary, '未知');
  assert.equal(mismatchSummary.quotaSummary.includes('92%'), false);
  assert.deepEqual(mismatchSummary.pools, []);
  assert.equal(mismatchSummary.activePoolPct, null);
  assert.equal(mismatchSummary.lowestQuotaPct, null);
  assert.equal(mismatchSummary.lowQuotaWarning, false);

  // Stale discarded response suppresses discarded pools
  const discardedSummary = await buildIdeStatusSummary({
    ...baseOpts,
    fetchQuotaSnapshotFromHost: async () => ({
      ok: false,
      staleDiscarded: true,
      snapshot: {
        activeStatus: 'available',
        badgeText: '88%',
        syncState: 'fresh',
        activePool: { remainingFraction: 0.88 },
        pools: [{ poolKey: 'shared_gemini_main', title: 'Gemini', remainingFraction: 0.88, percentText: '88%', status: 'available' }]
      }
    })
  });
  assert.equal(discardedSummary.syncState, 'stale');
  assert.equal(discardedSummary.dataFreshness, 'stale_discarded');
  assert.equal(discardedSummary.quotaSummary, '未知');
  assert.deepEqual(discardedSummary.pools, []);

  // Scenario 3: explicit stale snapshot
  const staleSummary = await buildIdeStatusSummary({
    ...baseOpts,
    fetchQuotaSnapshotFromHost: async () => ({
      ok: true,
      snapshot: {
        activeStatus: 'stale',
        badgeText: '50%',
        syncState: 'stale',
        activePool: { remainingFraction: 0.5 },
        pools: [{ poolKey: 'shared_gemini_main', title: 'Gemini', remainingFraction: 0.5, percentText: '50%', status: 'stale' }]
      }
    })
  });
  assert.equal(staleSummary.syncState, 'stale');

  // Top-level error with no pools
  const errorSummary = await buildIdeStatusSummary({
    ...baseOpts,
    fetchQuotaSnapshotFromHost: async () => ({
      ok: false,
      snapshot: { pools: [] }
    })
  });
  assert.equal(errorSummary.syncState, 'error');

  // Normal live fresh response remains fresh
  const freshSummary = await buildIdeStatusSummary({
    ...baseOpts,
    fetchQuotaSnapshotFromHost: async () => ({
      ok: true,
      snapshot: {
        activeStatus: 'available',
        badgeText: '64%',
        syncState: 'fresh',
        activePool: { remainingFraction: 0.64 },
        pools: [{ poolKey: 'shared_gemini_main', title: 'Gemini', remainingFraction: 0.64, percentText: '64%', status: 'available' }]
      }
    })
  });
  assert.equal(freshSummary.syncState, 'fresh');
  assert.equal(freshSummary.dataFreshness, null);
  assert.equal(freshSummary.quotaSummary, '64%');
});
