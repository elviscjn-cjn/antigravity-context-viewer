'use strict';
process.env.AG_METER_TEST_MODE = '1';
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const vm = require('node:vm');

const { tryHotInjectDetailed, resolveHotInjectSettingsOptions } = require('../lib/install');
const { reinjectMissingCdpPagesIfNeeded } = require('../lib/live-host');
const collector = require('../lib/meter-collector');
const core = require('../lib/meter-core');

const RENDERER_CODE = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-renderer.js'), 'utf8');

function sendWsTextFrame(socket, text) {
  const payload = Buffer.from(String(text), 'utf8');
  let header;
  if (payload.length < 126) {
    header = Buffer.from([0x81, payload.length]);
  } else if (payload.length < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(payload.length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(payload.length), 2);
  }
  socket.write(Buffer.concat([header, payload]));
}

async function startMockCdpServer() {
  const evaluatedExpressions = [];
  const server = http.createServer((_req, res) => {
    res.writeHead(404);
    res.end();
  });

  server.on('upgrade', (req, socket) => {
    const key = req.headers['sec-websocket-key'];
    const accept = crypto
      .createHash('sha1')
      .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest('base64');
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n'
      + 'Upgrade: websocket\r\n'
      + 'Connection: Upgrade\r\n'
      + `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
    );

    let buf = Buffer.alloc(0);
    socket.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      while (buf.length >= 2) {
        const opcode = buf[0] & 0x0f;
        const masked = Boolean(buf[1] & 0x80);
        let len = buf[1] & 0x7f;
        let offset = 2;
        if (len === 126) {
          if (buf.length < 4) return;
          len = buf.readUInt16BE(2);
          offset = 4;
        } else if (len === 127) {
          if (buf.length < 10) return;
          len = Number(buf.readBigUInt64BE(2));
          offset = 10;
        }
        const maskLen = masked ? 4 : 0;
        if (buf.length < offset + maskLen + len) return;
        const mask = masked ? buf.subarray(offset, offset + 4) : null;
        const raw = Buffer.from(buf.subarray(offset + maskLen, offset + maskLen + len));
        buf = buf.subarray(offset + maskLen + len);
        if (mask) {
          for (let i = 0; i < raw.length; i += 1) raw[i] ^= mask[i % 4];
        }
        if (opcode === 0x08) {
          try { socket.end(); } catch { }
          return;
        }
        if (opcode !== 0x01) continue;
        let msg = null;
        try { msg = JSON.parse(raw.toString('utf8')); } catch { continue; }
        if (msg.method === 'Runtime.evaluate') {
          const expr = String(msg.params?.expression || '');
          evaluatedExpressions.push(expr);
          let val = null;
          if (expr.includes('OPTIONS')) val = false;
          else if (expr.includes('__agMeterNewDocScriptIds')) val = [];
          sendWsTextFrame(socket, JSON.stringify({
            id: msg.id,
            result: { result: { type: 'object', value: val } }
          }));
        } else if (msg.method === 'Page.addScriptToEvaluateOnNewDocument') {
          sendWsTextFrame(socket, JSON.stringify({
            id: msg.id,
            result: { identifier: 'mock-script-1' }
          }));
        } else {
          sendWsTextFrame(socket, JSON.stringify({ id: msg.id, result: {} }));
        }
      }
    });
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = server.address().port;
  return {
    port,
    wsUrl: `ws://127.0.0.1:${port}/devtools/page/mock-446`,
    evaluatedExpressions,
    close: () => new Promise((resolve) => {
      server.closeAllConnections?.();
      server.close(() => resolve());
    })
  };
}

function createRendererSandbox({
  bootSettings = undefined,
  getSettingsImpl = null,
  saveSettingsImpl = null,
  getContextUnlockStatusImpl = null,
  liveBridge = null,
  hostTransport = null,
  idePanelLocalesOverride = null,
  fetchImpl = null,
  initialHidden = false,
  initialLocalStorage = null
} = {}) {
  const elemMap = new Map();
  const winListeners = new Map();
  const docListeners = new Map();
  const scheduledTimeouts = [];
  let nextTimerId = 1;

  const makeEl = (id = null, tagName = 'DIV') => {
    const classSet = new Set();
    const attrs = new Map();
    const listeners = new Map();
    const node = {
      id,
      tagName,
      children: [],
      hidden: false,
      disabled: false,
      checked: false,
      textContent: '',
      innerHTML: '',
      value: '',
      title: '',
      placeholder: '',
      classList: {
        add: (...c) => c.forEach((x) => classSet.add(x)),
        remove: (...c) => c.forEach((x) => classSet.delete(x)),
        contains: (c) => classSet.has(c),
        toggle: (c, f) => {
          if (f === undefined) {
            if (classSet.has(c)) { classSet.delete(c); return false; }
            classSet.add(c);
            return true;
          }
          if (f) classSet.add(c);
          else classSet.delete(c);
          return Boolean(f);
        }
      },
      get className() { return Array.from(classSet).join(' '); },
      set className(v) {
        classSet.clear();
        String(v || '').split(/\s+/).filter(Boolean).forEach((x) => classSet.add(x));
      },
      setAttribute: (k, v) => attrs.set(String(k), String(v)),
      getAttribute: (k) => (attrs.has(String(k)) ? attrs.get(String(k)) : null),
      hasAttribute: (k) => attrs.has(String(k)),
      removeAttribute: (k) => attrs.delete(String(k)),
      addEventListener: (ev, fn) => {
        if (!listeners.has(ev)) listeners.set(ev, []);
        listeners.get(ev).push(fn);
      },
      removeEventListener: (ev, fn) => {
        const list = listeners.get(ev);
        if (list) {
          const i = list.indexOf(fn);
          if (i >= 0) list.splice(i, 1);
        }
      },
      dispatchEvent: (ev) => {
        const list = listeners.get(ev.type) || [];
        for (const fn of list) fn(ev);
      },
      appendChild: (c) => { node.children.push(c); return c; },
      replaceChildren: (...nodes) => { node.children = nodes; },
      closest: () => null,
      contains: (t) => t === node,
      cloneNode: () => makeEl(null, tagName),
      getBoundingClientRect: () => ({ left: 100, top: 0, width: 120, height: 24 }),
      querySelector: () => null,
      querySelectorAll: () => [],
      remove: () => {},
      focus: () => {},
      style: { setProperty: () => {}, removeProperty: () => {}, getPropertyValue: () => '' }
    };
    if (id) elemMap.set(id, node);
    return node;
  };

  const shadowRoot = {
    getElementById: (id) => elemMap.get(id) || makeEl(id),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {}
  };

  const docObj = {
    hidden: Boolean(initialHidden),
    visibilityState: initialHidden ? 'hidden' : 'visible',
    documentElement: makeEl('html', 'HTML'),
    head: makeEl('head', 'HEAD'),
    body: makeEl('body', 'BODY'),
    getElementById: () => null,
    querySelectorAll: () => [],
    querySelector: () => null,
    addEventListener(ev, fn) {
      if (!docListeners.has(ev)) docListeners.set(ev, new Set());
      docListeners.get(ev).add(fn);
    },
    removeEventListener(ev, fn) { docListeners.get(ev)?.delete(fn); },
    dispatchEvent(ev) {
      const set = docListeners.get(ev.type);
      if (set) for (const fn of Array.from(set)) fn(ev);
    },
    createElement: (tag) => {
      const n = makeEl(null, tag);
      n.attachShadow = () => shadowRoot;
      return n;
    }
  };

  const fakeSetTimeout = (fn, delayMs = 0) => {
    const id = nextTimerId++;
    const entry = { id, fn, delayMs: Number(delayMs) || 0, active: true };
    scheduledTimeouts.push(entry);
    return id;
  };
  const fakeClearTimeout = (id) => {
    const entry = scheduledTimeouts.find((t) => t.id === id);
    if (entry) entry.active = false;
  };

  const sandbox = {
    URL,
    localStorage: {
      _m: new Map(initialLocalStorage ? Object.entries(initialLocalStorage).map(([k, v]) => [String(k), String(v)]) : []),
      getItem(k) { return this._m.has(k) ? this._m.get(k) : null; },
      setItem(k, v) { this._m.set(k, String(v)); },
      removeItem(k) { this._m.delete(k); }
    },
    // 新语言服务端口下 localStorage 为空
    location: { protocol: 'http:', hostname: '127.0.0.1', port: '54981', pathname: '/' },
    document: docObj,
    matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }),
    fetch: fetchImpl || (async () => { throw new Error('network_unavailable'); }),
    WebSocket: function () {},
    XMLHttpRequest: function () {},
    CustomEvent: class CustomEvent {
      constructor(type, init = {}) {
        this.type = type;
        this.detail = init.detail;
      }
    },
    addEventListener(ev, fn) {
      if (!winListeners.has(ev)) winListeners.set(ev, new Set());
      winListeners.get(ev).add(fn);
    },
    removeEventListener(ev, fn) { winListeners.get(ev)?.delete(fn); },
    dispatchEvent(ev) {
      const set = winListeners.get(ev.type);
      if (set) for (const fn of Array.from(set)) fn(ev);
    },
    __APP_CONFIG__: { csrfToken: 'test-csrf' },
    __AGContextMeterCore: core,
    ...(bootSettings !== undefined ? { __AGContextMeterSettings: bootSettings } : {}),
    ...(liveBridge ? { __AGContextMeterLive: liveBridge } : {}),
    ...(hostTransport ? { __AGContextMeterHostTransport: hostTransport } : {}),
    ...(idePanelLocalesOverride ? { __AG_IDE_PANEL_LOCALES__: idePanelLocalesOverride } : {}),
    ...(getSettingsImpl || saveSettingsImpl || getContextUnlockStatusImpl
      ? {
        contextMeterAPI: {
          ...(getSettingsImpl ? { getSettings: getSettingsImpl } : {}),
          ...(saveSettingsImpl ? { saveSettings: saveSettingsImpl } : {}),
          ...(getContextUnlockStatusImpl ? { getContextUnlockStatus: getContextUnlockStatusImpl } : {})
        }
      }
      : {}),
    setTimeout: fakeSetTimeout,
    clearTimeout: fakeClearTimeout,
    setInterval: () => 1,
    clearInterval: () => {},
    AbortController,
    TextEncoder,
    TextDecoder,
    console
  };
  sandbox.WebSocket.prototype = { send() {} };
  sandbox.XMLHttpRequest.prototype = { open() {}, setRequestHeader() {}, send() {}, addEventListener() {} };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;

  vm.runInNewContext(RENDERER_CODE, sandbox);

  const flushTimersByDelay = async (predicate) => {
    const matched = scheduledTimeouts.filter((t) => t.active && predicate(t));
    for (const entry of matched) {
      if (!entry.active) continue;
      entry.active = false;
      entry.fn();
    }
    await new Promise((r) => setTimeout(r, 15));
  };

  return {
    sandbox,
    api: sandbox.__AGContextMeter,
    docObj,
    scheduledTimeouts,
    flushTimersByDelay
  };
}

test('Issue #446: resolveHotInjectSettingsOptions 与 tryHotInjectDetailed 从用户 AG_DIR 注入真实配置，绝不再误读空 stateDir 注入全默认毒化快照', async () => {
  const rootTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue446-hotinject-'));
  const agDir = path.join(rootTmp, 'gemini-antigravity');
  const stateDir = path.join(rootTmp, 'localappdata-state');
  const explicitAgDir = path.join(rootTmp, 'explicit-ag');
  const legacyTestStateDir = path.join(rootTmp, 'legacy-state-with-plan');
  fs.mkdirSync(agDir, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });
  fs.mkdirSync(explicitAgDir, { recursive: true });
  fs.mkdirSync(legacyTestStateDir, { recursive: true });

  const prevAgDir = process.env.AG_DIR;
  const prevStateDir = process.env.AG_METER_STATE_DIR;
  const cdpServer = await startMockCdpServer();
  try {
    process.env.AG_DIR = agDir;
    process.env.AG_METER_STATE_DIR = stateDir;

    // 1. 往用户 agDir/custom_plan_v1.json 写入丰富非默认用户设置（stateDir 内不存在 custom_plan_v1.json）
    const saveRes = collector.savePluginSettings({
      panelLanguage: 'en',
      displayMode: 'compact',
      themeMode: 'dark',
      sessionStatusPillEnabled: true,
      dynamicBg: { dynamicBgEnabled: true, dynamicBgScope: 'full' },
      uiPreferences: {
        topbarUsageStyle: 'classic',
        heatPreset: 'green',
        customColors: { panelBg: '#10141c' }
      },
      customPlan: {
        account: 'user@example.test',
        subscriptionRegion: '日本 (JP)',
        currency: 'JPY',
        actualPricePaid: 3000,
        priceMode: 'custom'
      }
    }, { agDir });
    assert.equal(saveRes.ok, true);
    assert.equal(fs.existsSync(path.join(agDir, 'custom_plan_v1.json')), true);
    assert.equal(fs.existsSync(path.join(stateDir, 'custom_plan_v1.json')), false);

    // 2. 单元测试目录解析规则
    assert.deepEqual(
      resolveHotInjectSettingsOptions({ stateDir }),
      {},
      '仅传 stateDir 且其中无 custom_plan_v1.json 时必须回退默认 AG_DIR / ~/.gemini/antigravity'
    );
    assert.deepEqual(
      resolveHotInjectSettingsOptions({ stateDir, agDir: explicitAgDir }),
      { agDir: explicitAgDir },
      '显式传入 agDir 时必须优先使用 agDir'
    );
    fs.copyFileSync(path.join(agDir, 'custom_plan_v1.json'), path.join(legacyTestStateDir, 'custom_plan_v1.json'));
    assert.deepEqual(
      resolveHotInjectSettingsOptions({ stateDir: legacyTestStateDir }),
      {},
      '当环境变量 AG_DIR 已指向真实配置时，AG_DIR 必须优先于猜测性 stateDir 兼容回退'
    );
    delete process.env.AG_DIR;
    assert.deepEqual(
      resolveHotInjectSettingsOptions({ stateDir: legacyTestStateDir }),
      { agDir: legacyTestStateDir },
      '未设置 AG_DIR 且非默认隔离 stateDir 自身包含 custom_plan_v1.json 时保持向后兼容'
    );
    process.env.AG_DIR = agDir;

    // 3. 端到端调用 tryHotInjectDetailed（模拟 live-host 重启语言服务后仅传 stateDir 重新注入页面）
    const report = await tryHotInjectDetailed({
      port: cdpServer.port,
      stateDir,
      bundleDir: path.join(__dirname, '..'),
      liveInfo: {
        port: 49999,
        token: 'mock-live-token',
        origin: 'http://127.0.0.1:54981',
        origins: ['http://127.0.0.1:54981'],
        version: '1.0.97',
        backendSource: 'live-host'
      },
      liveVerified: true,
      targetPages: [{
        id: 'page-446',
        url: 'http://127.0.0.1:54981/',
        title: 'Antigravity',
        webSocketDebuggerUrl: cdpServer.wsUrl
      }]
    });
    assert.equal(report.ok, true, `热注入应成功: ${JSON.stringify(report)}`);

    const settingsEval = cdpServer.evaluatedExpressions.find((e) => e.startsWith('window.__AGContextMeterSettings='));
    assert.ok(settingsEval, 'tryHotInjectDetailed 必须注入 window.__AGContextMeterSettings 启动快照');
    const injectedSettings = JSON.parse(settingsEval.slice('window.__AGContextMeterSettings='.length));
    assert.equal(injectedSettings.ok, true);
    assert.equal(injectedSettings.panelLanguage, 'en', '注入快照必须保留用户设置的 panelLanguage=en，而非全默认 zh-CN');
    assert.equal(injectedSettings.displayMode, 'compact', '注入快照必须保留 displayMode=compact');
    assert.equal(injectedSettings.themeMode, 'dark', '注入快照必须保留 themeMode=dark');
    assert.equal(injectedSettings.uiPreferences?.topbarUsageStyle, 'classic', '注入快照 uiPreferences 必须保留 topbarUsageStyle=classic');
    assert.equal(injectedSettings.uiPreferences?.heatPreset, 'green', '注入快照 uiPreferences 必须保留 heatPreset=green');
    assert.equal(injectedSettings.uiPreferences?.customColors?.panelBg, '#10141c', '注入快照 uiPreferences 必须保留 customColors.panelBg');
    assert.equal(injectedSettings.sessionStatusPillEnabled, true, '注入快照必须保留 sessionStatusPillEnabled=true');
    assert.equal(injectedSettings.dynamicBg?.dynamicBgEnabled, true, '注入快照必须保留 dynamicBgEnabled=true');
    assert.equal(injectedSettings.customPlan?.currency, 'JPY', '注入快照必须保留账号订阅配置');
  } finally {
    await cdpServer.close();
    if (prevAgDir === undefined) delete process.env.AG_DIR;
    else process.env.AG_DIR = prevAgDir;
    if (prevStateDir === undefined) delete process.env.AG_METER_STATE_DIR;
    else process.env.AG_METER_STATE_DIR = prevStateDir;
    try { fs.rmSync(rootTmp, { recursive: true, force: true }); } catch { }
  }
});

test('Issue #446: reinjectMissingCdpPagesIfNeeded 透传显式 agDir 给 hotInjectFn', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue446-reinject-'));
  const customAgDir = path.join(tmpDir, 'custom-ag');
  fs.mkdirSync(customAgDir, { recursive: true });
  try {
    let capturedOpts = null;
    const res = await reinjectMissingCdpPagesIfNeeded(
      {
        port: 9222,
        pages: [{
          id: 'p1',
          url: 'http://127.0.0.1:54981/',
          webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/p1'
        }]
      },
      { port: 43210, token: 'tok', version: '1.0.97' },
      {
        stateDir: tmpDir,
        agDir: customAgDir,
        _ignoreWatchLock: true,
        _createCdpClient: async () => ({
          evaluateValue: async () => ({ mounted: false }),
          close: () => {}
        }),
        _hotInject: async (opts) => {
          capturedOpts = opts;
          return { ok: true, injectedCount: 1 };
        }
      }
    );
    assert.equal(res.reinjected, true);
    assert.equal(capturedOpts?.agDir, customAgDir);
    assert.equal(capturedOpts?.stateDir, tmpDir);
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { }
  }
});

test('Issue #446: 重启语言服务后初次 /get-settings 失败绝不永久置位，自动退避重试恢复全部偏好并在恢复前拦截非用户自动回写', async () => {
  let getSettingsCalls = 0;
  let backendReady = false;
  const savedPayloads = [];

  const authoritativeSettings = {
    ok: true,
    panelLanguage: 'en',
    panelLanguageExplicit: true,
    displayMode: 'compact',
    themeMode: 'dark',
    topbarUsageStyle: 'classic',
    sessionStatusPillEnabled: true,
    uiPreferences: {
      panelLanguage: 'en',
      displayMode: 'compact',
      themeMode: 'dark',
      topbarUsageStyle: 'classic',
      sessionStatusPillEnabled: true
    },
    customPlan: {
      account: 'default',
      subscriptionRegion: '日本 (JP)',
      currency: 'JPY',
      actualPricePaid: 3000,
      priceMode: 'custom'
    }
  };

  const h = createRendererSandbox({
    bootSettings: undefined, // 无启动快照 + 空 localStorage（新语言服务端口）
    liveBridge: { port: 48888, token: 'live-tok', version: '1.0.97', backendSource: 'live-host' },
    fetchImpl: async (url, init) => {
      if (String(url).includes('/get-settings')) {
        getSettingsCalls += 1;
        if (!backendReady) {
          throw new Error('ECONNREFUSED language server restarting');
        }
        return { ok: true, json: async () => authoritativeSettings };
      }
      if (String(url).includes('/save-settings')) {
        savedPayloads.push(JSON.parse(String(init?.body || '{}')));
        return { ok: true, json: async () => ({ ok: true }) };
      }
      return { ok: false, status: 503, json: async () => ({ ok: false }) };
    }
  });

  try {
    // 等待启动时的初次 /get-settings 失败落地
    await new Promise((r) => setTimeout(r, 25));

    assert.ok(getSettingsCalls >= 1, '启动时应发起初次 /get-settings 请求');
    const stAfterFail = h.api.getSettingsRestoreStateForTest();
    assert.equal(stAfterFail.hasCompletedStartupRestore, false, '初次 /get-settings 失败后绝不可将 hasCompletedStartupRestore 置为 true');
    assert.equal(stAfterFail.hasAuthoritativeHostRestore, false);
    assert.equal(stAfterFail.retryScheduled, true, '初次失败后必须安排退避重试定时器');
    assert.equal(stAfterFail.startupRestoreRetryCount, 1);

    // 未完成权威恢复前：非用户主动触发的 autoWrite 必须被拦截，不得把默认值回写污染磁盘
    const blockedAuto = await h.api.saveSettingsForTest(
      { uiPreferences: { panelLanguage: 'zh-CN', displayMode: 'full' } },
      { autoWrite: true }
    );
    assert.equal(blockedAuto.ok, false);
    assert.equal(blockedAuto.skipped, true);
    assert.equal(blockedAuto.reason, 'startup_restore_pending');
    assert.equal(savedPayloads.length, 0, '未完成权威恢复前 autoWrite 绝不能发往 /save-settings');

    // 用户主动操作（无 autoWrite 标记）不应被误拦
    const userSaveRes = await h.api.saveSettingsForTest({ uiPreferences: { showTurnFooterStats: false } });
    assert.equal(userSaveRes.ok, true);
    assert.equal(savedPayloads.length, 1);

    // 模拟语言服务重启就绪，触发 500ms 退避重试定时器
    backendReady = true;
    await h.flushTimersByDelay((t) => t.delayMs === 500);

    const stAfterRetry = h.api.getSettingsRestoreStateForTest();
    assert.equal(stAfterRetry.hasAuthoritativeHostRestore, true, '退避重试成功后必须置位 hasAuthoritativeHostRestore');
    assert.equal(stAfterRetry.hasCompletedStartupRestore, true, '退避重试成功后必须置位 hasCompletedStartupRestore');
    assert.equal(stAfterRetry.retryScheduled, false, '恢复成功后不得残留重试定时器');
    assert.equal(stAfterRetry.startupRestoreRetryCount, 0, '恢复成功后重试计数归零');
    assert.equal(h.api.getPanelLanguage(), 'en', '重试恢复后 panelLanguage 必须还原为 en');
    assert.equal(h.api.getCompactVoidGuardStateForTest().displayMode, 'compact', '重试恢复后 displayMode 必须还原为 compact');
    assert.equal(h.api.getPlanSettings().currency, 'JPY', '重试恢复后 customPlan 必须还原为 JPY');

    // 权威恢复完成后，合法 autoWrite 恢复放行
    const allowedAuto = await h.api.saveSettingsForTest(
      { uiPreferences: { restartVerification: null } },
      { autoWrite: true }
    );
    assert.equal(allowedAuto.ok, true);
    assert.equal(savedPayloads.length, 2);
  } finally {
    h.api.dispose();
  }
});

test('Issue #446: onHostTransportReady 桥接晚到就绪时立即补拉恢复，且覆盖过时启动快照', async () => {
  let getSettingsCalls = 0;
  let shouldSucceed = false;

  const staleBoot = {
    ok: true,
    panelLanguage: 'zh-CN',
    panelLanguageExplicit: false,
    displayMode: 'full',
    uiPreferences: { panelLanguage: 'zh-CN', displayMode: 'full' }
  };
  const freshHost = {
    ok: true,
    panelLanguage: 'ja',
    panelLanguageExplicit: true,
    displayMode: 'compact',
    uiPreferences: { panelLanguage: 'ja', displayMode: 'compact' }
  };

  const h = createRendererSandbox({
    bootSettings: staleBoot,
    getSettingsImpl: async () => {
      getSettingsCalls += 1;
      if (!shouldSucceed) return { ok: false, error: 'bridge_booting' };
      return freshHost;
    }
  });

  try {
    await new Promise((r) => setTimeout(r, 25));
    const stMid = h.api.getSettingsRestoreStateForTest();
    assert.equal(stMid.hasAuthoritativeHostRestore, false, '回退启动快照时不得错误标记为已权威恢复');
    assert.equal(stMid.hasCompletedStartupRestore, false);
    assert.equal(stMid.retryScheduled, true);

    // 宿主传输桥接就绪事件到来 -> 无需苦等退避计时，立即触发权威补拉
    shouldSucceed = true;
    const callsBeforeEvent = getSettingsCalls;
    h.sandbox.dispatchEvent(new h.sandbox.CustomEvent('ag-context-meter:transport-ready'));
    await new Promise((r) => setTimeout(r, 25));

    assert.ok(getSettingsCalls > callsBeforeEvent, 'transport-ready 必须立即触发 restoreSettingsFromHost 补拉');
    const stDone = h.api.getSettingsRestoreStateForTest();
    assert.equal(stDone.hasAuthoritativeHostRestore, true);
    assert.equal(stDone.hasCompletedStartupRestore, true);
    assert.equal(h.api.getPanelLanguage(), 'ja', '权威回包必须覆盖过时的 zh-CN 启动快照');
    assert.equal(h.api.getCompactVoidGuardStateForTest().displayMode, 'compact');
  } finally {
    h.api.dispose();
  }
});

test('Issue #446: document.hidden 后台静默保护（隐藏期不空转定时器，恢复可见后立即补拉）及无桥接离线模式不空转', async () => {
  // 1. 隐藏标签页场景
  let ready = false;
  let calls = 0;
  const hHidden = createRendererSandbox({
    initialHidden: true,
    getSettingsImpl: async () => {
      calls += 1;
      if (!ready) throw new Error('temporary_disconnect');
      return {
        ok: true,
        panelLanguage: 'de',
        panelLanguageExplicit: true,
        uiPreferences: { panelLanguage: 'de' }
      };
    }
  });
  try {
    await new Promise((r) => setTimeout(r, 25));
    const stHidden = hHidden.api.getSettingsRestoreStateForTest();
    assert.equal(stHidden.hasAuthoritativeHostRestore, false);
    assert.equal(stHidden.retryScheduled, false, 'document.hidden 时不得启动后台退避定时器');
    assert.equal(stHidden.pendingVisibleRetry, true, 'document.hidden 失败后应登记恢复可见时补拉');

    ready = true;
    hHidden.docObj.hidden = false;
    hHidden.docObj.visibilityState = 'visible';
    hHidden.docObj.dispatchEvent({ type: 'visibilitychange' });
    await new Promise((r) => setTimeout(r, 25));

    assert.ok(calls >= 2);
    assert.equal(hHidden.api.getSettingsRestoreStateForTest().hasAuthoritativeHostRestore, true);
    assert.equal(hHidden.api.getPanelLanguage(), 'de');
  } finally {
    hHidden.api.dispose();
  }

  // 2. 纯离线无桥接 + 有效启动快照：完成首屏恢复且不挂任何重试定时器
  const hOffline = createRendererSandbox({
    bootSettings: {
      ok: true,
      panelLanguage: 'fr',
      panelLanguageExplicit: true,
      uiPreferences: { panelLanguage: 'fr' }
    }
  });
  try {
    await new Promise((r) => setTimeout(r, 25));
    const stOffline = hOffline.api.getSettingsRestoreStateForTest();
    assert.equal(stOffline.hasCompletedStartupRestore, true);
    assert.equal(stOffline.hasAuthoritativeHostRestore, false);
    assert.equal(stOffline.retryScheduled, false, '无后端桥接时不得空挂重试定时器');
    assert.equal(hOffline.api.getPanelLanguage(), 'fr');
  } finally {
    hOffline.api.dispose();
  }
});

test('Issue #446: 退避重试严格有界（最多 5 次不无限轮询），耗尽后 transport-ready 到来仍能重置并立即恢复', async () => {
  let calls = 0;
  let online = false;
  const h = createRendererSandbox({
    getSettingsImpl: async () => {
      calls += 1;
      if (!online) throw new Error('still_restarting');
      return {
        ok: true,
        panelLanguage: 'ko',
        panelLanguageExplicit: true,
        displayMode: 'compact',
        uiPreferences: { panelLanguage: 'ko', displayMode: 'compact' }
      };
    }
  });

  try {
    await new Promise((r) => setTimeout(r, 20));
    const expectedDelays = [500, 1500, 3000, 6000, 12000];
    for (let i = 0; i < expectedDelays.length; i += 1) {
      const st = h.api.getSettingsRestoreStateForTest();
      assert.equal(st.startupRestoreRetryCount, i + 1);
      assert.equal(st.retryScheduled, true);
      await h.flushTimersByDelay((t) => t.delayMs === expectedDelays[i]);
    }
    const stExhausted = h.api.getSettingsRestoreStateForTest();
    assert.equal(stExhausted.startupRestoreRetryCount, 5, '退避重试次数上限必须严格为 5 次');
    assert.equal(stExhausted.retryScheduled, false, '5 次退避耗尽后不得继续挂起无限轮询');
    assert.equal(stExhausted.hasAuthoritativeHostRestore, false);
    assert.equal(stExhausted.hasCompletedStartupRestore, false);

    // 之后桥接真正就绪派发 transport-ready -> 重置计数并立即拉回用户配置
    online = true;
    const callsBeforeReady = calls;
    h.sandbox.dispatchEvent(new h.sandbox.CustomEvent('ag-context-meter:transport-ready'));
    await new Promise((r) => setTimeout(r, 25));

    assert.ok(calls > callsBeforeReady);
    assert.equal(h.api.getSettingsRestoreStateForTest().hasAuthoritativeHostRestore, true);
    assert.equal(h.api.getSettingsRestoreStateForTest().hasCompletedStartupRestore, true);
    assert.equal(h.api.getPanelLanguage(), 'ko');
    assert.equal(h.api.getCompactVoidGuardStateForTest().displayMode, 'compact');
  } finally {
    h.api.dispose();
  }
});

test('Issue #446: 覆盖竞态与后台写盘防护（飞行中 transport-ready 抢占、userActionSeq 续拉、自动会话状态不覆盖磁盘且不锁死恢复、延迟恢复刷新顶栏样式）', async () => {
  // 场景 A: 初始 /get-settings 卡住未返回（in-flight）时 transport-ready 到达 -> 必须立即抢占发起新请求，而非干等旧请求超时
  let resolveStuckFirstReq = null;
  let reqCountA = 0;
  const hA = createRendererSandbox({
    getSettingsImpl: () => {
      reqCountA += 1;
      if (reqCountA === 1) {
        return new Promise((resolve) => { resolveStuckFirstReq = resolve; });
      }
      return Promise.resolve({
        ok: true,
        panelLanguage: 'es',
        panelLanguageExplicit: true,
        themeMode: 'dark',
        topbarUsageStyle: 'classic',
        sessionFourViewsEnabled: true,
        profileHomeEnabled: true,
        uiPreferences: {
          panelLanguage: 'es',
          topbarUsageStyle: 'classic',
          sessionFourViewsEnabled: true,
          profileHomeEnabled: true
        }
      });
    }
  });
  try {
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(reqCountA, 1, '启动应发起第 1 次 /get-settings 且仍处于飞行中');
    assert.equal(hA.api.getSettingsRestoreStateForTest().hasAuthoritativeHostRestore, false);

    // 触发 transport-ready：即使第 1 次请求仍卡在飞行中，也必须立即发起第 2 次抢占恢复
    hA.sandbox.dispatchEvent(new hA.sandbox.CustomEvent('ag-context-meter:transport-ready'));
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(reqCountA, 2, 'transport-ready 必须立即抢占飞行中的旧恢复请求');
    const stA = hA.api.getSettingsRestoreStateForTest();
    assert.equal(stA.hasAuthoritativeHostRestore, true);
    assert.equal(hA.api.getPanelLanguage(), 'es');
    assert.equal(stA.themeMode, 'dark', '顶层 themeMode 也应正确恢复');
    assert.equal(stA.topbarUsageStyle, 'classic', '延迟恢复必须同步 topbarUsageStyle=classic');
    assert.equal(stA.sessionFourViewsEnabled, true);
    assert.equal(stA.profileHomeEnabled, true);

    // 旧请求迟到返回错误/过时数据 -> 被 restoreRequestSeq 静默丢弃，不得倒退状态
    resolveStuckFirstReq?.({ ok: true, panelLanguage: 'zh-CN', panelLanguageExplicit: true, uiPreferences: { panelLanguage: 'zh-CN' } });
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(hA.api.getPanelLanguage(), 'es', '迟到的旧请求回包绝不能覆盖已恢复的新配置');
  } finally {
    hA.api.dispose();
  }

  // 场景 B: 启动请求飞行期间用户触发 userActionSeq++ -> 放弃过期旧包后必须安排补拉，绝不永久死锁放弃其余设置
  let reqCountB = 0;
  let resolveFirstB = null;
  const hB = createRendererSandbox({
    getSettingsImpl: () => {
      reqCountB += 1;
      if (reqCountB === 1) {
        return new Promise((resolve) => { resolveFirstB = resolve; });
      }
      return Promise.resolve({
        ok: true,
        panelLanguage: 'it',
        panelLanguageExplicit: true,
        displayMode: 'compact',
        uiPreferences: { panelLanguage: 'it', displayMode: 'compact' }
      });
    }
  });
  try {
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(reqCountB, 1);
    hB.api.bumpUserActionSeqForTest();
    resolveFirstB?.({ ok: true, panelLanguage: 'it', panelLanguageExplicit: true, uiPreferences: { panelLanguage: 'it' } });
    await new Promise((r) => setTimeout(r, 20));

    const stSuperseded = hB.api.getSettingsRestoreStateForTest();
    assert.equal(stSuperseded.hasAuthoritativeHostRestore, false);
    assert.equal(stSuperseded.retryScheduled, true, 'userActionSeq 递增导致旧回包丢弃后，必须安排补拉而非永久中断恢复');

    await hB.flushTimersByDelay((t) => t.delayMs === 500);
    assert.equal(reqCountB, 2);
    assert.equal(hB.api.getSettingsRestoreStateForTest().hasAuthoritativeHostRestore, true);
    assert.equal(hB.api.getPanelLanguage(), 'it');
    assert.equal(hB.api.getCompactVoidGuardStateForTest().displayMode, 'compact');
  } finally {
    hB.api.dispose();
  }

  // 场景 C: 未完成权威恢复前，自动会话状态监测（source: 'auto'）绝不可覆盖磁盘 sessionStatusMap，也不可置位 sessionStatusMapUserMutated 阻断后续磁盘恢复
  let readyC = false;
  const savedPayloadsC = [];
  const hC = createRendererSandbox({
    getSettingsImpl: async () => {
      if (!readyC) throw new Error('ls_restarting');
      return {
        ok: true,
        panelLanguage: 'en',
        panelLanguageExplicit: true,
        sessionStatusMapPersisted: true,
        sessionStatusMap: {
          '11111111-1111-1111-1111-111111111111': { status: 'completed', updatedAt: 1700000000000, source: 'manual' },
          '22222222-2222-2222-2222-222222222222': { status: 'blocked', updatedAt: 1700000000100, source: 'manual' }
        },
        uiPreferences: { panelLanguage: 'en' }
      };
    },
    saveSettingsImpl: async (payload) => {
      savedPayloadsC.push(payload);
      return { ok: true };
    }
  });
  try {
    await new Promise((r) => setTimeout(r, 20));
    // 模拟后台自动状态监测在尚未完成权威恢复前标记了一个临时运行中会话
    hC.api.writeSessionStatusForTest('33333333-3333-3333-3333-333333333333', 'in_progress', { source: 'auto' });
    await hC.flushTimersByDelay((t) => t.delayMs === 160);

    assert.equal(savedPayloadsC.length, 0, '权威恢复完成前，自动会话状态同步绝不可向磁盘回写残缺 sessionStatusMap');
    assert.equal(hC.api.getSettingsRestoreStateForTest().sessionStatusMapUserMutated, false, '自动会话状态同步不得伪造 sessionStatusMapUserMutated=true');

    // 语言服务恢复就绪，500ms 重试拉回磁盘上用户保存的全部手动会话状态
    readyC = true;
    await hC.flushTimersByDelay((t) => t.delayMs === 500);
    const restoredMap = hC.api.readSessionStatusMapForTest();
    assert.equal(restoredMap['11111111-1111-1111-1111-111111111111']?.status, 'completed', '重试恢复必须完整还原磁盘手动会话状态 1');
    assert.equal(restoredMap['22222222-2222-2222-2222-222222222222']?.status, 'blocked', '重试恢复必须完整还原磁盘手动会话状态 2');
  } finally {
    hC.api.dispose();
  }
});

test('Issue #446: 首次权威 /get-settings 恢复中的合法旧配置迁移写回不被 startup_restore_pending 误拦，同时前置 autoWrite 与异常/回退路径仍严格拦截', async () => {
  // 场景 1: 首次启动即权威返回携带 legacyTopbarResidue + dockPosition="page" + diskMigrationPatch 的配置
  const savedPayloads1 = [];
  const h1 = createRendererSandbox({
    initialLocalStorage: {
      ag_session_auto_status_v1: 'false',
      ag_hide_account_email: 'true'
    },
    getSettingsImpl: async () => ({
      ok: true,
      panelLanguage: 'en',
      panelLanguageExplicit: true,
      topbarMode: 'compact',
      hideTopbar: true,
      dockPosition: 'page',
      uiPreferences: {
        panelLanguage: 'en',
        topbarMode: 'compact',
        hideTopbar: true,
        dockPosition: 'page'
      }
    }),
    saveSettingsImpl: async (payload) => {
      savedPayloads1.push(payload);
      return { ok: true };
    }
  });
  try {
    await new Promise((r) => setTimeout(r, 25));
    const st1 = h1.api.getSettingsRestoreStateForTest();
    assert.equal(st1.hasAuthoritativeHostRestore, true, '首次权威恢复后应置位 hasAuthoritativeHostRestore');
    assert.equal(st1.hasCompletedStartupRestore, true);

    const topbarMigration = savedPayloads1.find((p) => p && p.topbarMode === 'full' && p.hideTopbar === false && p.autoHideTopbarOnDockedPanel === false);
    const dockMigration = savedPayloads1.find((p) => p && p.dockPosition === 'flow' && p.hideTopbar === false);
    const diskMigration = savedPayloads1.find((p) => p && p.autoSessionStatusEnabled === false && p.hideAccountEmail === true);
    assert.ok(topbarMigration, `legacyTopbarResidue 迁移写回不得被误拦，实际落盘: ${JSON.stringify(savedPayloads1)}`);
    assert.ok(dockMigration, `savedDock==="page" 迁移写回不得被误拦，实际落盘: ${JSON.stringify(savedPayloads1)}`);
    assert.ok(diskMigration, `diskMigrationPatch 迁移写回不得被误拦，实际落盘: ${JSON.stringify(savedPayloads1)}`);
    assert.equal(diskMigration.uiPreferences?.autoSessionStatusEnabled, false);
    assert.equal(diskMigration.uiPreferences?.hideAccountEmail, true);
  } finally {
    h1.api.dispose();
  }

  // 场景 2: 初次 /get-settings 失败回退 bootSettings（同样带旧字段）时不得写盘，前置 autoWrite 严格拦截；重试成功拿到权威响应后 3 项迁移写回全部放行
  let ready2 = false;
  const savedPayloads2 = [];
  const legacyPayload2 = {
    ok: true,
    panelLanguage: 'ja',
    panelLanguageExplicit: true,
    topbarMode: 'hidden',
    dockPosition: 'page',
    uiPreferences: {
      panelLanguage: 'ja',
      topbarMode: 'hidden',
      dockPosition: 'page'
    }
  };
  const h2 = createRendererSandbox({
    bootSettings: legacyPayload2,
    initialLocalStorage: {
      ag_session_auto_status_v1: 'false',
      ag_hide_account_email: 'true'
    },
    liveBridge: { port: 48889, token: 'live-tok-mig', version: '1.0.97', backendSource: 'live-host' },
    fetchImpl: async (url, init) => {
      if (String(url).includes('/get-settings')) {
        if (!ready2) throw new Error('ECONNREFUSED ls_restarting');
        return { ok: true, json: async () => legacyPayload2 };
      }
      if (String(url).includes('/save-settings')) {
        savedPayloads2.push(JSON.parse(String(init?.body || '{}')));
        return { ok: true, json: async () => ({ ok: true }) };
      }
      return { ok: false, status: 503, json: async () => ({ ok: false }) };
    }
  });
  try {
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(h2.api.getSettingsRestoreStateForTest().hasAuthoritativeHostRestore, false);
    assert.equal(savedPayloads2.length, 0, '回退启动快照阶段绝不能触发任何迁移写盘');

    const blockedAuto = await h2.api.saveSettingsForTest({ uiPreferences: { displayMode: 'full' } }, { autoWrite: true });
    assert.equal(blockedAuto.ok, false);
    assert.equal(blockedAuto.skipped, true);
    assert.equal(blockedAuto.reason, 'startup_restore_pending');

    const blockedAutoMig = await h2.api.saveSettingsForTest({ topbarMode: 'full' }, { source: 'auto_migration' });
    assert.equal(blockedAutoMig.ok, false);
    assert.equal(blockedAutoMig.skipped, true);
    assert.equal(blockedAutoMig.reason, 'startup_restore_pending');
    assert.equal(savedPayloads2.length, 0, '未完成权威恢复前任何 autoWrite / auto_migration 均须被拦截');

    ready2 = true;
    await h2.flushTimersByDelay((t) => t.delayMs === 500);
    assert.equal(h2.api.getSettingsRestoreStateForTest().hasAuthoritativeHostRestore, true);
    assert.ok(savedPayloads2.some((p) => p.topbarMode === 'full' && p.hideTopbar === false), '重试权威恢复后应落盘 legacyTopbarResidue 迁移');
    assert.ok(savedPayloads2.some((p) => p.dockPosition === 'flow'), '重试权威恢复后应落盘 dockPosition=page 迁移');
    assert.ok(savedPayloads2.some((p) => p.autoSessionStatusEnabled === false && p.hideAccountEmail === true), '重试权威恢复后应落盘 diskMigrationPatch 迁移');
  } finally {
    h2.api.dispose();
  }

  // 场景 3: 权威恢复应用阶段中途抛错 -> hasAuthoritativeHostRestore 保持未提交、半途收集的迁移不提前落盘、前置 autoWrite 继续拦截；退避重试成功后才提交并写盘
  let reqCount3 = 0;
  const savedPayloads3 = [];
  const h3 = createRendererSandbox({
    initialLocalStorage: {
      ag_session_auto_status_v1: 'false',
      ag_hide_account_email: 'true'
    },
    getSettingsImpl: async () => {
      reqCount3 += 1;
      const base = {
        ok: true,
        panelLanguage: 'en',
        panelLanguageExplicit: true,
        topbarMode: 'compact',
        dockPosition: 'page',
        uiPreferences: {
          panelLanguage: 'en',
          topbarMode: 'compact',
          dockPosition: 'page'
        }
      };
      if (reqCount3 === 1) {
        Object.defineProperty(base, 'inlineMediaMode', {
          enumerable: true,
          get() {
            throw new Error('simulated_mid_restore_exception');
          }
        });
      }
      return base;
    },
    saveSettingsImpl: async (payload) => {
      savedPayloads3.push(payload);
      return { ok: true };
    }
  });
  try {
    await new Promise((r) => setTimeout(r, 25));
    const stErr = h3.api.getSettingsRestoreStateForTest();
    assert.equal(stErr.hasAuthoritativeHostRestore, false, '恢复中途抛错时绝不可提前置位 hasAuthoritativeHostRestore');
    assert.equal(stErr.hasCompletedStartupRestore, false);
    assert.equal(stErr.retryScheduled, true, '恢复中途抛错后应调度重试');
    assert.equal(savedPayloads3.length, 0, '恢复中途抛错时，半途收集的迁移写回绝不可提前落盘');

    const blockedAfterErr = await h3.api.saveSettingsForTest({ uiPreferences: { displayMode: 'full' } }, { autoWrite: true });
    assert.equal(blockedAfterErr.reason, 'startup_restore_pending', '恢复异常回滚后仍须继续拦截背景 autoWrite');

    // 500ms 重试成功 -> 正常置位并落盘全部 3 项迁移
    await h3.flushTimersByDelay((t) => t.delayMs === 500);
    const stRecovered = h3.api.getSettingsRestoreStateForTest();
    assert.equal(stRecovered.hasAuthoritativeHostRestore, true);
    assert.equal(stRecovered.hasCompletedStartupRestore, true);
    assert.ok(savedPayloads3.some((p) => p.topbarMode === 'full' && p.hideTopbar === false));
    assert.ok(savedPayloads3.some((p) => p.dockPosition === 'flow'));
    assert.ok(savedPayloads3.some((p) => p.autoSessionStatusEnabled === false && p.hideAccountEmail === true));
  } finally {
    h3.api.dispose();
  }
});

test('Issue #446: 异步语言包加载期间被新恢复抢占、用户操作中断及 restartVerification 延迟校验均不破坏状态且不误丢写盘', async () => {
  // 场景 A: 请求 #1 挂起在异步 loadPanelLocale("ja")，期间 transport-ready 发起请求 #2 成功提交；请求 #1 迟到醒来绝不可回滚新配置或刷出旧迁移
  let resolveLocaleJaA = null;
  let reqCountA = 0;
  const savedPayloadsA = [];
  const hA = createRendererSandbox({
    idePanelLocalesOverride: { ja: null },
    hostTransport: {
      backendSource: 'ide-bridge',
      version: '1.0.97',
      capabilities: { embedMode: 'ide-panel', nativeSettings: false, settings: true },
      loadPanelLocale: (lang) => new Promise((resolve) => {
        if (lang === 'ja') resolveLocaleJaA = () => resolve({ 'header.title': 'JA' });
        else resolve({});
      }),
      invoke: async (route, body) => {
        if (route === '/get-settings') {
          reqCountA += 1;
          if (reqCountA === 1) {
            return {
              ok: true,
              panelLanguage: 'ja',
              panelLanguageExplicit: true,
              displayMode: 'full',
              topbarMode: 'compact',
              uiPreferences: { panelLanguage: 'ja', displayMode: 'full', topbarMode: 'compact' },
              customPlan: { account: 'default', currency: 'USD' }
            };
          }
          return {
            ok: true,
            panelLanguage: 'en',
            panelLanguageExplicit: true,
            displayMode: 'compact',
            uiPreferences: { panelLanguage: 'en', displayMode: 'compact' },
            customPlan: { account: 'default', currency: 'JPY' }
          };
        }
        if (route === '/save-settings') {
          savedPayloadsA.push(body);
          return { ok: true };
        }
        return { ok: false };
      }
    }
  });
  try {
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(typeof resolveLocaleJaA, 'function', 'IDE 模式下缺失 ja 语言包应挂起等待 loadPanelLocale');

    hA.sandbox.dispatchEvent(new hA.sandbox.CustomEvent('ag-context-meter:transport-ready'));
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(hA.api.getSettingsRestoreStateForTest().hasAuthoritativeHostRestore, true);
    assert.equal(hA.api.getPanelLanguage(), 'en');
    assert.equal(hA.api.getCompactVoidGuardStateForTest().displayMode, 'compact');
    assert.equal(hA.api.getPlanSettings().currency, 'JPY');

    // 唤醒迟到的请求 #1
    resolveLocaleJaA();
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(hA.api.getPanelLanguage(), 'en', '迟到旧请求醒来绝不可把 panelLanguage 回滚为 ja');
    assert.equal(hA.api.getCompactVoidGuardStateForTest().displayMode, 'compact', '迟到旧请求醒来绝不可把 displayMode 回滚为 full');
    assert.equal(hA.api.getPlanSettings().currency, 'JPY', '迟到旧请求醒来绝不可把 customPlan 回滚为 USD');
    assert.equal(savedPayloadsA.length, 0, '迟到旧请求不得刷出过期迁移写盘');
  } finally {
    hA.api.dispose();
  }

  // 场景 B: 请求挂起在异步 loadPanelLocale("ja") 期间用户产生操作 (userActionSeq++) -> 醒来后必须中止应用、安排补拉且不提前写盘
  let resolveLocaleJaB = null;
  let reqCountB = 0;
  const savedPayloadsB = [];
  const hB = createRendererSandbox({
    idePanelLocalesOverride: { ja: null },
    hostTransport: {
      backendSource: 'ide-bridge',
      version: '1.0.97',
      capabilities: { embedMode: 'ide-panel', nativeSettings: false, settings: true },
      loadPanelLocale: (lang) => new Promise((resolve) => {
        if (lang === 'ja' && !resolveLocaleJaB) {
          resolveLocaleJaB = () => resolve({ 'header.title': 'JA' });
        } else {
          resolve({ 'header.title': 'JA' });
        }
      }),
      invoke: async (route, body) => {
        if (route === '/get-settings') {
          reqCountB += 1;
          return {
            ok: true,
            panelLanguage: 'ja',
            panelLanguageExplicit: true,
            displayMode: 'compact',
            topbarMode: 'compact',
            uiPreferences: { panelLanguage: 'ja', displayMode: 'compact', topbarMode: 'compact' }
          };
        }
        if (route === '/save-settings') {
          savedPayloadsB.push(body);
          return { ok: true };
        }
        return { ok: false };
      }
    }
  });
  try {
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(typeof resolveLocaleJaB, 'function');
    hB.api.bumpUserActionSeqForTest();
    resolveLocaleJaB();
    await new Promise((r) => setTimeout(r, 25));

    const stSuperseded = hB.api.getSettingsRestoreStateForTest();
    assert.equal(hB.api.getPanelLanguage(), 'zh-CN', 'await 期间用户操作后，过期语言切换必须中止');
    assert.equal(stSuperseded.hasAuthoritativeHostRestore, false, 'await 期间被用户操作中断时绝不可提交权威恢复');
    assert.equal(stSuperseded.retryScheduled, true, 'await 期间被用户操作中断后应调度补拉');
    assert.equal(savedPayloadsB.length, 0, 'await 期间被中断时不得刷出过期迁移');

    // 500ms 补拉成功并正常提交
    await hB.flushTimersByDelay((t) => t.delayMs === 500);
    assert.equal(reqCountB, 2);
    assert.equal(hB.api.getSettingsRestoreStateForTest().hasAuthoritativeHostRestore, true);
    assert.equal(hB.api.getPanelLanguage(), 'ja');
    assert.ok(savedPayloadsB.some((p) => p.topbarMode === 'full' && p.hideTopbar === false));
  } finally {
    hB.api.dispose();
  }

  // 场景 C1: 带 restartVerification 的权威恢复在异步 loadPanelLocale 完成并提交后才调用 refreshUnlockStatus，清理写盘不被 startup_restore_pending 误拦
  let resolveLocaleJaC = null;
  let unlockCallsC1 = 0;
  const savedPayloadsC1 = [];
  const hC1 = createRendererSandbox({
    idePanelLocalesOverride: { ja: null },
    hostTransport: {
      backendSource: 'ide-bridge',
      version: '1.0.97',
      capabilities: { embedMode: 'ide-panel', nativeSettings: false, settings: true, contextUnlock: true, cloudCodeContextProxy: true },
      loadPanelLocale: (lang) => new Promise((resolve) => {
        if (lang === 'ja') resolveLocaleJaC = () => resolve({ 'header.title': 'JA' });
        else resolve({});
      }),
      invoke: async (route, body) => {
        if (route === '/get-settings') {
          return {
            ok: true,
            panelLanguage: 'ja',
            panelLanguageExplicit: true,
            uiPreferences: {
              panelLanguage: 'ja',
              restartVerification: { expectedMode: '2m', appliedAt: 1700000000000 }
            }
          };
        }
        if (route === '/context-unlock-status') {
          unlockCallsC1 += 1;
          return { ok: true, data: { status: 'patched_loaded', runtimeEvidence: { restartDetected: true } } };
        }
        if (route === '/cloudcode-context-status') return { ok: true, data: {} };
        if (route === '/save-settings') {
          savedPayloadsC1.push(body);
          return { ok: true };
        }
        return { ok: false };
      }
    }
  });
  try {
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(unlockCallsC1, 0, '权威恢复提交前不得提前触发 refreshUnlockStatus');
    assert.equal(savedPayloadsC1.length, 0);

    resolveLocaleJaC();
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(hC1.api.getSettingsRestoreStateForTest().hasAuthoritativeHostRestore, true);
    assert.equal(unlockCallsC1, 1, '权威恢复提交后应触发一次 refreshUnlockStatus');
    assert.ok(
      savedPayloadsC1.some((p) => p?.uiPreferences && p.uiPreferences.restartVerification === null),
      `restartVerification 清理写盘不得被 startup_restore_pending 误拦，实际落盘: ${JSON.stringify(savedPayloadsC1)}`
    );
  } finally {
    hC1.api.dispose();
  }

  // 场景 C2: 初次 /get-settings 失败回退 bootSettings（含 restartVerification）时不提前触发 refreshUnlockStatus，重试权威成功后正常核验并清理
  let readyC2 = false;
  let unlockCallsC2 = 0;
  const savedPayloadsC2 = [];
  const restartVerSettings = {
    ok: true,
    panelLanguage: 'zh-CN',
    uiPreferences: {
      panelLanguage: 'zh-CN',
      restartVerification: { expectedMode: '2m', appliedAt: 1700000000000 }
    }
  };
  const hC2 = createRendererSandbox({
    bootSettings: restartVerSettings,
    getSettingsImpl: async () => {
      if (!readyC2) throw new Error('ls_restarting');
      return restartVerSettings;
    },
    saveSettingsImpl: async (p) => {
      savedPayloadsC2.push(p);
      return { ok: true };
    },
    getContextUnlockStatusImpl: async () => {
      unlockCallsC2 += 1;
      return { ok: true, data: { status: 'patched_loaded', runtimeEvidence: { restartDetected: true } } };
    }
  });
  try {
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(unlockCallsC2, 0, 'bootSettings 回退阶段不得提前触发 refreshUnlockStatus 误清空待核验状态');
    assert.equal(savedPayloadsC2.length, 0);

    // 即使 500ms 初始化探测定时器在权威恢复尚未就绪前触发 refreshUnlockStatus，写盘仍被 startup_restore_pending 守卫拦截
    await hC2.flushTimersByDelay((t) => t.delayMs === 500);
    assert.equal(hC2.api.getSettingsRestoreStateForTest().hasAuthoritativeHostRestore, false);
    assert.equal(savedPayloadsC2.length, 0, '权威恢复未完成前 initDetectTimer 触发的 restartVerification 清理写盘必须被拦截');

    // 语言服务恢复就绪，1500ms 退避重试权威提交后，refreshUnlockStatus 立即核验并成功持久化清理 restartVerification
    readyC2 = true;
    const unlockCallsBeforeRecovery = unlockCallsC2;
    await hC2.flushTimersByDelay((t) => t.delayMs === 1500);
    assert.equal(hC2.api.getSettingsRestoreStateForTest().hasAuthoritativeHostRestore, true);
    assert.equal(unlockCallsC2, unlockCallsBeforeRecovery + 1, '权威恢复提交后应触发一次 refreshUnlockStatus');
    assert.ok(savedPayloadsC2.some((p) => p?.uiPreferences && p.uiPreferences.restartVerification === null));
  } finally {
    hC2.api.dispose();
  }
});

test('Issue #446: 权威迁移串行落盘杜绝异步读写丢失、真实 collector.savePluginSettings 端到端闭环、customPlan 异常原子回滚与损坏 localStorage 隔离', async () => {
  // 场景 A: 异步 read-modify-write 后端下同时触发 3 项迁移，必须严格串行落盘 (maxInFlight=1) 且零覆盖丢失
  let asyncStore = { topbarMode: 'compact', hideTopbar: true, dockPosition: 'page' };
  let curInFlight = 0;
  let maxInFlight = 0;
  const hA = createRendererSandbox({
    initialLocalStorage: {
      ag_session_auto_status_v1: 'false',
      ag_hide_account_email: 'true'
    },
    getSettingsImpl: async () => ({
      ok: true,
      panelLanguage: 'en',
      panelLanguageExplicit: true,
      topbarMode: 'compact',
      hideTopbar: true,
      dockPosition: 'page',
      uiPreferences: {
        panelLanguage: 'en',
        topbarMode: 'compact',
        hideTopbar: true,
        dockPosition: 'page'
      }
    }),
    saveSettingsImpl: async (payload) => {
      curInFlight += 1;
      if (curInFlight > maxInFlight) maxInFlight = curInFlight;
      const snapshot = { ...asyncStore };
      await new Promise((r) => setTimeout(r, 8));
      asyncStore = { ...snapshot, ...payload };
      curInFlight -= 1;
      return { ok: true };
    }
  });
  try {
    const deadlineA = Date.now() + 500;
    while (Date.now() < deadlineA && (
      asyncStore.topbarMode !== 'full'
      || asyncStore.autoSessionStatusEnabled !== false
      || asyncStore.hideAccountEmail !== true
      || curInFlight > 0
    )) {
      await new Promise((r) => setTimeout(r, 15));
    }
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(maxInFlight, 1, '多项权威迁移写盘必须串行执行，避免并发覆盖丢失更新');
    assert.equal(asyncStore.topbarMode, 'full');
    assert.equal(asyncStore.hideTopbar, false);
    assert.equal(asyncStore.autoHideTopbarOnDockedPanel, false);
    assert.equal(asyncStore.dockPosition, 'flow');
    assert.equal(asyncStore.autoSessionStatusEnabled, false);
    assert.equal(asyncStore.hideAccountEmail, true);
  } finally {
    hA.api.dispose();
  }

  // 场景 B: 接入真实 collector.getPluginSettings / collector.savePluginSettings 验证 3 项迁移端到端写盘无 ReferenceError 且保留 aux 停靠态
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue446-real-mig-'));
  const auxDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue446-aux-preserve-'));
  try {
    const seedRes = collector.savePluginSettings({
      panelLanguage: 'en',
      topbarMode: 'compact',
      hideTopbar: true,
      autoHideTopbarOnDockedPanel: true,
      dockPosition: 'page'
    }, { agDir: tmpDir });
    assert.equal(seedRes.ok, true, `真实 savePluginSettings 写入 topbarMode 不得抛错: ${JSON.stringify(seedRes)}`);

    const hB = createRendererSandbox({
      initialLocalStorage: {
        ag_session_auto_status_v1: 'false',
        ag_hide_account_email: 'true'
      },
      getSettingsImpl: async (arg) => collector.getPluginSettings({ agDir: tmpDir, email: arg?.email }),
      saveSettingsImpl: async (payload) => collector.savePluginSettings(payload, { agDir: tmpDir })
    });
    try {
      await new Promise((r) => setTimeout(r, 40));
      assert.equal(hB.api.getSettingsRestoreStateForTest().hasAuthoritativeHostRestore, true);
      const persisted = collector.getPluginSettings({ agDir: tmpDir });
      assert.equal(persisted.topbarMode, 'full');
      assert.equal(persisted.hideTopbar, false);
      assert.equal(persisted.autoHideTopbarOnDockedPanel, false);
      assert.equal(persisted.dockPosition, 'flow');
      assert.equal(persisted.autoSessionStatusEnabled, false);
      assert.equal(persisted.hideAccountEmail, true);
    } finally {
      hB.api.dispose();
    }

    // 侧栏停靠 (panelDockMode=aux) 用户的旧 topbar 残留迁移不得将 dockPosition 误重置为 flow
    assert.equal(collector.savePluginSettings({ panelDockMode: 'aux', hideTopbar: true }, { agDir: auxDir }).ok, true);
    assert.equal(collector.savePluginSettings({ topbarMode: 'full', hideTopbar: false, autoHideTopbarOnDockedPanel: false }, { agDir: auxDir }).ok, true);
    const auxPersisted = collector.getPluginSettings({ agDir: auxDir });
    assert.equal(auxPersisted.topbarMode, 'full');
    assert.equal(auxPersisted.panelDockMode, 'aux');
    assert.equal(auxPersisted.dockPosition, 'aux');
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { }
    try { fs.rmSync(auxDir, { recursive: true, force: true }); } catch { }
  }

  // 场景 C1: 损坏的 localStorage.ag_custom_plan_default 不得破坏权威恢复提交与返回值
  const savedPayloadsC1 = [];
  const hC1 = createRendererSandbox({
    initialLocalStorage: {
      ag_custom_plan_default: '{corrupted_json!!!'
    },
    getSettingsImpl: async () => ({
      ok: true,
      panelLanguage: 'en',
      panelLanguageExplicit: true,
      topbarMode: 'compact',
      uiPreferences: { panelLanguage: 'en', topbarMode: 'compact' }
    }),
    saveSettingsImpl: async (payload) => {
      savedPayloadsC1.push(payload);
      return { ok: true };
    }
  });
  try {
    await new Promise((r) => setTimeout(r, 25));
    const ret = await hC1.api.restoreSettingsForTest();
    assert.deepEqual({ ...ret }, { ok: true, authoritative: true, fallback: false });
    assert.equal(hC1.api.getSettingsRestoreStateForTest().hasAuthoritativeHostRestore, true);
    assert.ok(savedPayloadsC1.some((p) => p.topbarMode === 'full' && p.hideTopbar === false));
  } finally {
    hC1.api.dispose();
  }

  // 场景 C2: customPlan 恢复阶段抛错时，hasAuthoritativeHostRestore 保持未提交、迁移不提前写盘并安排重试
  let reqCountC2 = 0;
  const savedPayloadsC2 = [];
  const hC2 = createRendererSandbox({
    getSettingsImpl: async () => {
      reqCountC2 += 1;
      const base = {
        ok: true,
        panelLanguage: 'en',
        panelLanguageExplicit: true,
        topbarMode: 'compact',
        uiPreferences: { panelLanguage: 'en', topbarMode: 'compact' }
      };
      if (reqCountC2 === 1) {
        let accesses = 0;
        Object.defineProperty(base, 'customPlan', {
          enumerable: true,
          get() {
            accesses += 1;
            if (accesses >= 2) throw new Error('simulated_customPlan_restore_error');
            return undefined;
          }
        });
      }
      return base;
    },
    saveSettingsImpl: async (payload) => {
      savedPayloadsC2.push(payload);
      return { ok: true };
    }
  });
  try {
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(hC2.api.getSettingsRestoreStateForTest().hasAuthoritativeHostRestore, false);
    assert.equal(hC2.api.getSettingsRestoreStateForTest().retryScheduled, true);
    assert.equal(savedPayloadsC2.length, 0, 'customPlan 恢复抛错时绝不可提前落盘迁移');

    await hC2.flushTimersByDelay((t) => t.delayMs === 500);
    assert.equal(hC2.api.getSettingsRestoreStateForTest().hasAuthoritativeHostRestore, true);
    assert.ok(savedPayloadsC2.some((p) => p.topbarMode === 'full' && p.hideTopbar === false));
  } finally {
    hC2.api.dispose();
  }
});

