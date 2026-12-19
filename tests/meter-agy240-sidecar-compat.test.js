'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const vm = require('node:vm');
const { spawn } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const liveHost = require('../lib/live-host');
const collector = require('../lib/meter-collector');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function createMockReqRes({ method = 'POST', url = '/runtime-info', headers = {}, body = '{}' } = {}) {
  const listeners = {};
  const req = {
    method,
    url,
    headers,
    on(ev, cb) {
      listeners[ev] = listeners[ev] || [];
      listeners[ev].push(cb);
    },
    destroy() {}
  };
  let statusCode = 200;
  const resHeaders = {};
  let ended = false;
  let bodyText = '';
  let resolveDone;
  const done = new Promise(r => { resolveDone = r; });
  const res = {
    setHeader(k, v) { resHeaders[String(k).toLowerCase()] = v; },
    writeHead(code, hdrs) {
      statusCode = code;
      if (hdrs) {
        for (const [k, v] of Object.entries(hdrs)) {
          resHeaders[String(k).toLowerCase()] = v;
        }
      }
    },
    end(chunk = '') {
      if (chunk) bodyText += String(chunk);
      ended = true;
      resolveDone({ statusCode, headers: resHeaders, bodyText });
    }
  };
  const emit = () => {
    for (const cb of (listeners.data || [])) cb(body);
    for (const cb of (listeners.end || [])) cb();
  };
  return { req, res, emit, done, isEnded: () => ended };
}

test('2.40 兼容 1: live-host 允许同协议同端口 localhost 与 127.0.0.1 互认，并严格拒绝跨端口/跨协议/非回环原点', async () => {
  const secret = 'test-secret-agy240-loopback-0123456789';
  const handler = liveHost.createLiveRequestHandler({
    api: { origin: 'http://localhost:58875', origins: ['http://localhost:58875'] },
    secret,
    getAllowedOrigins: () => ['http://localhost:58875']
  });

  // 1) 主窗口实际原点 http://127.0.0.1:58875 必须被同端口回环白名单放行（零 403）
  const rAllowTwin = createMockReqRes({
    url: '/runtime-info',
    headers: { origin: 'http://127.0.0.1:58875', 'x-ag-context-token': secret }
  });
  const pAllowTwin = handler(rAllowTwin.req, rAllowTwin.res);
  rAllowTwin.emit();
  await pAllowTwin;
  const resTwin = await rAllowTwin.done;
  assert.equal(resTwin.statusCode, 200, '同协议同端口 127.0.0.1 必须被 localhost 白名单放行');
  assert.equal(resTwin.headers['access-control-allow-origin'], 'http://127.0.0.1:58875');

  // 2) 跨端口回环原点必须继续返回 403
  const rBadPort = createMockReqRes({
    url: '/runtime-info',
    headers: { origin: 'http://127.0.0.1:58876', 'x-ag-context-token': secret }
  });
  await handler(rBadPort.req, rBadPort.res);
  const resBadPort = await rBadPort.done;
  assert.equal(resBadPort.statusCode, 403, '不同端口的回环原点必须被拒绝');

  // 3) 跨协议回环原点必须继续返回 403
  const rBadProto = createMockReqRes({
    url: '/runtime-info',
    headers: { origin: 'https://127.0.0.1:58875', 'x-ag-context-token': secret }
  });
  await handler(rBadProto.req, rBadProto.res);
  const resBadProto = await rBadProto.done;
  assert.equal(resBadProto.statusCode, 403, '不同协议的回环原点必须被拒绝');

  // 4) 非回环外域原点必须继续返回 403
  const rEvil = createMockReqRes({
    url: '/runtime-info',
    headers: { origin: 'https://evil.example.com:58875', 'x-ag-context-token': secret }
  });
  await handler(rEvil.req, rEvil.res);
  const resEvil = await rEvil.done;
  assert.equal(resEvil.statusCode, 403, '非回环原点必须被拒绝');
});

test('2.40 兼容 2: 主窗口 (127.0.0.1) 与 Sidecar (localhost) 同端口共享配额缓存，且保留 originScope 与跨端口隔离', async (t) => {
  collector.resetQuotaHostCacheForTest();
  t.after(() => collector.resetQuotaHostCacheForTest());

  const makeMockConn = (email) => async () => {
    const callFn = async (method) => {
      if (method === 'GetUserStatus') {
        return {
          userStatus: {
            email,
            userTier: { id: 'g1-pro-tier', name: 'Google AI Pro' },
            cascadeModelConfigData: {
              clientModelConfigs: [
                {
                  label: 'Gemini 4 Neon (High)',
                  modelOrAlias: { model: 'MODEL_PLACEHOLDER_M532' },
                  quotaInfo: { remainingFraction: 0.72, resetTime: '2026-12-15T00:00:00Z' }
                }
              ]
            }
          }
        };
      }
      if (method === 'RetrieveQuotaSummary') {
        return { response: { groups: [] } };
      }
      return {};
    };
    return {
      origin: 'http://127.0.0.1:58875',
      call: callFn,
      rpc: callFn
    };
  };

  // 1) 主窗口以 127.0.0.1 手动刷新成功写入缓存
  const manualRes = await collector.fetchQuotaSnapshotFromHost({
    origin: 'http://127.0.0.1:58875',
    force: true,
    manual: true,
    enforceAutoQuotaGate: true,
    autoQuotaRefreshEnabled: false,
    connect: makeMockConn('alice@example.com')
  });
  assert.equal(manualRes.ok, true);
  assert.equal(manualRes.originScope, 'http://127.0.0.1:58875');
  assert.ok(manualRes.snapshot, '主窗口手动刷新必须返回配额快照');

  // 2) Sidecar 以 localhost 同端口发起非手动请求（autoQuotaRefreshEnabled=false）：应命中共享缓存而非返回 null
  let sidecarRpcCalls = 0;
  const gatedSidecarRes = await collector.fetchQuotaSnapshotFromHost({
    origin: 'http://localhost:58875',
    force: false,
    manual: false,
    enforceAutoQuotaGate: true,
    autoQuotaRefreshEnabled: false,
    connect: async () => {
      sidecarRpcCalls += 1;
      throw new Error('should not issue RPC when gated');
    }
  });
  assert.equal(sidecarRpcCalls, 0, '门控关闭时不得触发真实 RPC');
  assert.equal(gatedSidecarRes.gated, true);
  assert.equal(gatedSidecarRes.gateReason, 'auto_quota_disabled');
  assert.equal(gatedSidecarRes.originScope, 'http://localhost:58875', '返回字段应保留调用方 originScope');
  assert.equal(gatedSidecarRes.ok, true, '命中同端口 localhost/127.0.0.1 共享缓存时应返回 ok=true');
  assert.ok(gatedSidecarRes.snapshot, 'Sidecar 应直接复用主窗口写入的同端口配额快照');

  // 3) 不同端口的 origin 必须完全隔离，不得误读 58875 缓存
  const otherPortRes = await collector.fetchQuotaSnapshotFromHost({
    origin: 'http://localhost:58876',
    force: false,
    manual: false,
    enforceAutoQuotaGate: true,
    autoQuotaRefreshEnabled: false,
    connect: async () => { throw new Error('should not call'); }
  });
  assert.equal(otherPortRes.snapshot, null, '不同端口之间必须严格隔离配额缓存');
});

test('2.40 兼容 3: Sidecar 侧栏手动点击刷新 (force=true) 透传 manual=true 绕过 auto_quota_disabled，后台轮询保持门控', async () => {
  const mainMjsPath = path.join(__dirname, '..', 'sidecars', 'panel', 'main.mjs');
  const src = fs.readFileSync(mainMjsPath, 'utf8');
  assert.match(
    src,
    /embeddedHost\.invokeLocal\('\/quota',\s*\{\s*force,\s*\.\.\.\(force\s*\?\s*\{\s*manual:\s*true,\s*source:\s*'sidecar_manual_refresh'\s*\}\s*:\s*\{\s*source:\s*'sidecar_snapshot'\s*\}\)/,
    'buildSidecarSnapshot 必须在 force=true 时向 /quota 传递 manual: true，避免侧栏刷新按钮被 auto_quota_disabled 永久拦截'
  );
});

test('2.40 兼容 4: 即使 hostGuard 未启用，Sidecar 启动自愈也会关闭残留的外置 .live-session.json 进程并清理锁文件', async (t) => {
  const root = makeTempDir('ag-240-live-session-heal-');
  const stateDir = path.join(root, 'state');
  const homeDir = path.join(root, 'home');
  fs.mkdirSync(stateDir, { recursive: true });
  fs.mkdirSync(homeDir, { recursive: true });

  const extToken = 'ext-live-session-secret-token-240';
  let shutdownCalls = 0;
  let receivedToken = '';
  const fakeExtServer = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/shutdown') {
      shutdownCalls += 1;
      receivedToken = String(req.headers['x-ag-context-token'] || '');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise((resolve) => fakeExtServer.listen(0, '127.0.0.1', resolve));
  const extPort = fakeExtServer.address().port;
  const dummyChild = spawn(process.execPath, ['-e', 'setInterval(() => {}, 10000);'], {
    stdio: 'ignore',
    windowsHide: true
  });
  t.after(async () => {
    try { dummyChild.kill(); } catch {}
    await new Promise((resolve) => fakeExtServer.close(resolve));
    fs.rmSync(root, { recursive: true, force: true });
  });

  // 写入一个 hostGuard 已关闭（如老用户 legacy_ambiguous）、但仍残留外置 .live-session.json 的真实冲突场景
  fs.writeFileSync(path.join(stateDir, 'modules.json'), JSON.stringify({
    modules: {
      hostGuard: { enabled: false, preference: 'legacy_ambiguous' }
    }
  }), 'utf8');
  const externalAlivePid = dummyChild.pid;
  const liveSessionPath = path.join(stateDir, '.live-session.json');
  fs.writeFileSync(liveSessionPath, JSON.stringify({
    pid: externalAlivePid,
    port: extPort,
    token: extToken,
    origin: 'http://127.0.0.1:58875',
    origins: ['http://127.0.0.1:58875']
  }), 'utf8');

  const panelMod = await import(pathToFileURL(path.join(__dirname, '..', 'sidecars', 'panel', 'main.mjs')).href);
  const res = await panelMod.reconcileConflictingExternalHostGuard({
    testMode: true,
    reconcileHostGuardInTest: true,
    stateDir,
    homeDir,
    platform: process.platform,
    autostartExec: () => ({ status: 1, stdout: '', stderr: '' }),
    _execFileSync: () => ''
  });

  assert.equal(res.ok, true);
  assert.equal(res.healed, true, '存在残留外置 .live-session.json 时必须触发自愈');
  assert.equal(res.externalLiveHostStopped, true, '必须向存活外置 live-host 发送认证 /shutdown');
  assert.equal(res.liveSessionCleaned, true, '停止后必须清理残留 .live-session.json');
  assert.equal(shutdownCalls, 1);
  assert.equal(receivedToken, extToken);
  assert.equal(fs.existsSync(liveSessionPath), false);
});

test('2.40 兼容 5: sidecar-ui.js renderContext 正确解析 /scan 的 latest.used/budget/percent 与 session.groups', async () => {
  const uiPath = path.join(__dirname, '..', 'sidecars', 'panel', 'sidecar-ui.js');
  const uiSrc = fs.readFileSync(uiPath, 'utf8');

  function makeEl(id = '') {
    const el = {
      id,
      textContent: '',
      value: '',
      hidden: false,
      disabled: false,
      className: '',
      style: {},
      children: [],
      attrs: {},
      get firstChild() { return this.children[0] || null; },
      appendChild(child) { this.children.push(child); return child; },
      removeChild(child) {
        const idx = this.children.indexOf(child);
        if (idx >= 0) this.children.splice(idx, 1);
      },
      setAttribute(k, v) { this.attrs[k] = String(v); },
      getAttribute(k) { return this.attrs[k] ?? null; },
      addEventListener() {}
    };
    return el;
  }

  const domIds = [
    'ag-sc-subtitle', 'ag-sc-mode-pill', 'ag-sc-refresh-btn', 'ag-sc-banner',
    'ag-sc-migration-banner', 'ag-sc-ctx-model', 'ag-sc-ctx-pct', 'ag-sc-ctx-ratio',
    'ag-sc-ctx-bar', 'ag-sc-ctx-legend', 'ag-sc-plan-tag', 'ag-sc-quota-rows',
    'ag-sc-acc-count', 'ag-sc-acc-list', 'ag-sc-version-tag', 'ag-sc-dual-desc',
    'ag-sc-toggle-dual', 'ag-sc-proxy-desc', 'ag-sc-toggle-proxy', 'ag-sc-proxy-url',
    'ag-sc-save-proxy', 'ag-sc-cc-desc', 'ag-sc-toggle-cc', 'ag-sc-cc-limit',
    'ag-sc-save-cc', 'ag-sc-sync-shortcut', 'ag-sc-relaunch-btn', 'ag-sc-toast'
  ];
  const byId = Object.fromEntries(domIds.map(id => [id, makeEl(id)]));

  const mockScan = {
    latest: {
      used: 136707,
      actual: 136707,
      budget: 512000,
      percent: 26.700585937499998,
      model: 'Gemini 4 Neon (High)'
    },
    session: {
      total: { chars: 1460305, bytes: 1545130, low: 280671, high: 775785 },
      groups: {
        user: { low: 601, high: 1359 },
        assistant: { low: 16969, high: 38897 },
        thinking: { low: 7306, high: 20728 },
        tools: { low: 238036, high: 664789 },
        system: { low: 9261, high: 25734 },
        definitions: { low: 6615, high: 18900 }
      }
    }
  };

  let snapshotPromise = null;
  const sandbox = {
    URLSearchParams,
    setTimeout: () => 1,
    clearTimeout: () => {},
    setInterval: () => 1,
    clearInterval: () => {},
    document: {
      hidden: false,
      documentElement: { lang: 'zh-CN', dir: 'ltr' },
      getElementById: (id) => byId[id] || null,
      querySelectorAll: () => [],
      createElement: (tag) => makeEl(tag),
      createTextNode: (txt) => ({ nodeType: 3, textContent: String(txt) }),
      addEventListener() {}
    },
    window: {
      innerWidth: 400,
      innerHeight: 800,
      location: { search: '?token=testtok' },
      addEventListener() {},
      sidecar: {
        conversationId: '11111111-2222-3333-4444-555555555555',
        fetch: async () => ({
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            version: '1.0.25',
            panelLanguage: 'zh-CN',
            i18n: {},
            scan: mockScan,
            quota: { snapshot: null },
            accounts: { accounts: [] },
            nativeBridgeState: { mountMode: 'dual', injectedWindowCount: 1 }
          })
        })
      }
    }
  };
  sandbox.globalThis = sandbox;
  sandbox.fetch = sandbox.window.sidecar.fetch;

  vm.runInNewContext(uiSrc, sandbox);
  // 触发初始异步快照渲染完成
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));

  assert.equal(byId['ag-sc-ctx-model'].textContent, 'Gemini 4 Neon (High)');
  assert.equal(byId['ag-sc-ctx-pct'].textContent, '26.7%', '侧栏上下文百分比不得回落为 --%');
  assert.equal(byId['ag-sc-ctx-ratio'].textContent, '136.7K / 512.0K', '侧栏上下文用量比例必须正确格式化');
  assert.equal(byId['ag-sc-ctx-bar'].children.length, 4, '应根据 session.groups 渲染 4 段上下文构成条');
  assert.equal(byId['ag-sc-ctx-legend'].children.length, 4, '应同步渲染 4 项图例');
});

test('2.40 兼容 6: #csb-group-daily 点击固定打开不被 mouseenter/focus 抢关，且侧栏手动刷新主动同步配额到主窗口', () => {
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'main.js'), 'utf8');
  const sidecarMainSrc = fs.readFileSync(path.join(__dirname, '..', 'sidecars', 'panel', 'main.mjs'), 'utf8');
  const begin = mainSrc.indexOf('function previewCsbDailyCardForAnchor(');
  const end = mainSrc.indexOf('\n  }', mainSrc.indexOf('function toggleCsbDailyCardForAnchor(', begin));
  assert.ok(begin > 0 && end > begin);
  const anchor = {};
  const ctx = {
    csbDailyBtn: anchor, csbDailyPinned: false, csbDailyPinnedAnchor: null, miniCardDaily: { hidden: true },
    quotaState: { snapshot: {}, lastSuccessAtMs: Date.now() },
    closeAllCsbMiniCards() { ctx.csbDailyPinned = false; ctx.miniCardDaily.hidden = true; },
    updateAndShowCsbMiniCard(kind, target) {
      assert.equal(kind, 'daily');
      assert.equal(target, anchor);
      ctx.closeAllCsbMiniCards();
      ctx.miniCardDaily.hidden = false;
    }
  };
  require('node:vm').runInNewContext(mainSrc.slice(begin, end + 4), ctx);
  ctx.toggleCsbDailyCardForAnchor(anchor);
  assert.equal(ctx.csbDailyPinned, true);
  ctx.previewCsbDailyCardForAnchor({});
  ctx.leaveCsbDailyCardPreview();
  assert.equal(ctx.miniCardDaily.hidden, false);
  ctx.toggleCsbDailyCardForAnchor(anchor);
  assert.equal(ctx.miniCardDaily.hidden, true);
  assert.ok(
    mainSrc.includes('applySidecarQuotaSnapshot:') && sidecarMainSrc.includes('embeddedHost?.broadcastQuotaSnapshot'),
    '侧栏手动刷新拿到有效快照后必须通过 CDP 推送给主窗口同步显示，且不打破自动查询 0 请求限制'
  );
});

