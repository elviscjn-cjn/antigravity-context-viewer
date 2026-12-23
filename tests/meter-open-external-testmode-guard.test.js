'use strict';

/**
 * 专项单测：验证 live-host.js 与 sidecars/panel/main.mjs 的 /open-external 及 /open-dashboard-browser
 * 测试态双重防外部唤起护栏，以及生产环境完整兼容性（全程 0 次真实外部进程唤起）。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const childProcess = require('node:child_process');
const { pathToFileURL } = require('node:url');

const {
  createLiveRequestHandler,
  isExternalOpenBlockedInTestMode
} = require('../lib/live-host');

const ROOT = path.resolve(__dirname, '..');
const MAIN_MJS_URL = pathToFileURL(path.join(ROOT, 'sidecars', 'panel', 'main.mjs')).href;

function makeTmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function withSpawnSpy(fn) {
  const origSpawn = childProcess.spawn;
  const calls = [];
  childProcess.spawn = function spySpawn(...args) {
    calls.push(args);
    throw new Error(`Unexpected real child_process.spawn call in test: ${String(args[0])}`);
  };
  return Promise.resolve()
    .then(() => fn(calls, origSpawn))
    .finally(() => {
      childProcess.spawn = origSpawn;
    });
}

function postJson({ port, routePath, body = {}, headers = {} }) {
  return new Promise((resolve, reject) => {
    const raw = JSON.stringify(body);
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: routePath,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(raw),
        ...headers
      }
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve({
          status: res.statusCode,
          json: JSON.parse(text || '{}')
        });
      });
    });
    req.on('error', reject);
    req.end(raw);
  });
}

async function startHandlerServer(handlerOptions = {}) {
  const origin = 'http://127.0.0.1:41001';
  const secret = 'test-open-external-guard-secret';
  const handler = createLiveRequestHandler({
    api: { origin, origins: [origin] },
    secret,
    getAllowedOrigins: () => [origin],
    ...handlerOptions
  });
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  return {
    port,
    origin,
    secret,
    post: (routePath, body) => postJson({
      port,
      routePath,
      body,
      headers: {
        Origin: origin,
        'X-AG-Context-Token': secret
      }
    }),
    close: async () => {
      try { handler.dispose?.(); } catch { }
      await new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections?.();
      });
    }
  };
}

test('isExternalOpenBlockedInTestMode: 测试态双重判定矩阵与零真实 spawn 绕过开关', () => {
  const fakeSpawn = () => ({ on() {}, unref() {} });

  // 真实生产环境（无测试环境变量）返回 false，保留原有系统打开能力
  assert.equal(isExternalOpenBlockedInTestMode({ env: {} }), false);
  assert.equal(isExternalOpenBlockedInTestMode({ env: { AG_METER_TEST_MODE: '0' } }), false);

  // 任一测试环境变量命中且未注入受控 fake spawn 时，一律返回 true
  assert.equal(isExternalOpenBlockedInTestMode({ env: { AG_METER_TEST_MODE: '1' } }), true);
  assert.equal(isExternalOpenBlockedInTestMode({ env: { AG_METER_TEST_MODE: ' 1 ' } }), true);
  assert.equal(isExternalOpenBlockedInTestMode({ env: { NODE_TEST_CONTEXT: 'child-v8' } }), true);

  // 传入真实 child_process.spawn 或企图传绕过标记，仍必须返回 true
  assert.equal(isExternalOpenBlockedInTestMode({
    env: { AG_METER_TEST_MODE: '1' },
    spawn: childProcess.spawn
  }), true);
  assert.equal(isExternalOpenBlockedInTestMode({
    env: { AG_METER_TEST_MODE: '1' },
    _allowRealSpawnInTest: true
  }), true);

  // 仅当显式注入受控 fake spawn 时，允许进入受控 mock 分支
  assert.equal(isExternalOpenBlockedInTestMode({
    env: { AG_METER_TEST_MODE: '1' },
    spawn: fakeSpawn
  }), false);
  assert.equal(isExternalOpenBlockedInTestMode({
    env: { NODE_TEST_CONTEXT: 'child-v8' },
    spawn: fakeSpawn
  }), false);
});

test('live-host.js: 测试态下 /open-external 与 /open-dashboard-browser 默认硬拦截且 0 次调用 child_process.spawn', async () => {
  await withSpawnSpy(async (spawnCalls) => {
    const prevTestMode = process.env.AG_METER_TEST_MODE;
    const prevDashboardPromise = globalThis.__agLiveDashboardServerPromise;
    process.env.AG_METER_TEST_MODE = '1';
    globalThis.__agLiveDashboardServerPromise = Promise.resolve({
      baseUrl: 'http://127.0.0.1:56789',
      port: 56789,
      pid: process.pid
    });

    const srv = await startHandlerServer();
    try {
      // 1. /open-external 在 AG_METER_TEST_MODE='1' + NODE_TEST_CONTEXT 下拦截
      const res1 = await srv.post('/open-external', { url: 'https://example.com' });
      assert.equal(res1.status, 200);
      assert.deepEqual(res1.json, {
        ok: false,
        blockedInTestMode: true,
        url: 'https://example.com/',
        error: 'Blocked external browser launch in test mode'
      });

      // 2. 即使删掉 AG_METER_TEST_MODE，在 node --test (NODE_TEST_CONTEXT) 下依然硬拦截
      delete process.env.AG_METER_TEST_MODE;
      const res2 = await srv.post('/open-external', { url: 'https://example.com' });
      assert.equal(res2.status, 200);
      assert.equal(res2.json.ok, false);
      assert.equal(res2.json.blockedInTestMode, true);
      assert.equal(res2.json.url, 'https://example.com/');

      // 3. /open-dashboard-browser 传入 openExternal: true 时跳过外部唤起并回传 openedExternal: false
      const dashRes = await srv.post('/open-dashboard-browser', { openExternal: true });
      assert.equal(dashRes.status, 200);
      assert.equal(dashRes.json.ok, true);
      assert.equal(dashRes.json.openedExternal, false);

      assert.equal(spawnCalls.length, 0, '测试态下严禁调用真实 child_process.spawn');
    } finally {
      await srv.close();
      if (prevDashboardPromise === undefined) delete globalThis.__agLiveDashboardServerPromise;
      else globalThis.__agLiveDashboardServerPromise = prevDashboardPromise;
      if (prevTestMode === undefined) delete process.env.AG_METER_TEST_MODE;
      else process.env.AG_METER_TEST_MODE = prevTestMode;
    }
  });
});

test('sidecars/panel/main.mjs: /api/invoke 网关第一道防线在测试态直接拦截 /open-external 且 0 次调用 child_process.spawn', async () => {
  await withSpawnSpy(async (spawnCalls) => {
    const tmpState = makeTmpDir('ag-open-ext-sidecar-');
    const prevStateDir = process.env.AG_METER_STATE_DIR;
    const prevTestMode = process.env.AG_METER_TEST_MODE;
    process.env.AG_METER_STATE_DIR = tmpState;
    process.env.AG_METER_TEST_MODE = '1';

    const mainMod = await import(MAIN_MJS_URL);
    let rtHttp = null;
    let rtSpy = null;
    try {
      // 1. 真实独立 HTTP 端点 POST /api/invoke -> /open-external
      rtHttp = await mainMod.bootNativeSidecarRuntime({
        forceStandalone: true,
        standalonePort: 0,
        skipAutoLauncherSync: true,
        stateDir: tmpState
      });
      const authHeaders = { 'x-sidecar-token': rtHttp.standaloneToken };
      const resObj = await postJson({
        port: rtHttp.webPort,
        routePath: '/api/invoke',
        body: { route: '/open-external', body: { url: 'https://example.com' } },
        headers: authHeaders
      });
      assert.equal(resObj.status, 200);
      assert.deepEqual(resObj.json, {
        ok: false,
        blockedInTestMode: true,
        url: 'https://example.com/',
        error: 'Blocked external browser launch in test mode'
      });

      // 字符串形式 payload.body 也同样被第一道防线拦截
      const resStr = await postJson({
        port: rtHttp.webPort,
        routePath: '/api/invoke',
        body: { route: '/open-external', body: 'https://example.com' },
        headers: authHeaders
      });
      assert.equal(resStr.status, 200);
      assert.equal(resStr.json.ok, false);
      assert.equal(resStr.json.blockedInTestMode, true);
      assert.equal(resStr.json.url, 'https://example.com/');

      // 2. 验证确由 Sidecar 网关第一道防线直接拦截，根本未向下游 embeddedHost.invokeLocal 放行
      let invokeLocalCalls = 0;
      rtSpy = await mainMod.bootNativeSidecarRuntime({
        forceStandalone: true,
        standalonePort: 0,
        skipAutoLauncherSync: true,
        stateDir: tmpState,
        embeddedHost: {
          port: 49999,
          setWindowCount() {},
          registerOrigin() {},
          cdpBridgeMgr: { async syncPages() {} },
          getLiveInfo: () => ({ port: 49999, token: 'stub' }),
          async invokeLocal() {
            invokeLocalCalls += 1;
            return { ok: true };
          },
          async stop() {}
        }
      });
      const directRes = await rtSpy.dispatchPanelApi('/api/invoke', {
        route: '/open-external',
        body: { url: 'https://example.com' }
      });
      assert.equal(directRes.ok, false);
      assert.equal(directRes.blockedInTestMode, true);
      assert.equal(directRes.url, 'https://example.com/');
      assert.equal(invokeLocalCalls, 0, '测试态必须在 Sidecar 网关层直接拦截，不得下发至 embeddedHost.invokeLocal');
      assert.equal(spawnCalls.length, 0, 'Sidecar 路径全程严禁调用真实 child_process.spawn');
    } finally {
      if (rtSpy) await rtSpy.shutdown({ disposeWindows: false });
      if (rtHttp) await rtHttp.shutdown({ disposeWindows: false });
      if (prevStateDir === undefined) delete process.env.AG_METER_STATE_DIR;
      else process.env.AG_METER_STATE_DIR = prevStateDir;
      if (prevTestMode === undefined) delete process.env.AG_METER_TEST_MODE;
      else process.env.AG_METER_TEST_MODE = prevTestMode;
      fs.rmSync(tmpState, { recursive: true, force: true });
    }
  });
});

test('非法协议拒绝: live-host.js 与 sidecars/panel/main.mjs 均在协议白名单层直接拒绝且不带 blockedInTestMode', async () => {
  await withSpawnSpy(async (spawnCalls) => {
    const tmpState = makeTmpDir('ag-open-ext-proto-');
    const prevStateDir = process.env.AG_METER_STATE_DIR;
    const prevTestMode = process.env.AG_METER_TEST_MODE;
    process.env.AG_METER_STATE_DIR = tmpState;
    process.env.AG_METER_TEST_MODE = '1';

    const mainMod = await import(MAIN_MJS_URL);
    const srv = await startHandlerServer();
    let rt = null;
    try {
      rt = await mainMod.bootNativeSidecarRuntime({
        forceStandalone: true,
        standalonePort: 0,
        skipAutoLauncherSync: true,
        stateDir: tmpState
      });
      const authHeaders = { 'x-sidecar-token': rt.standaloneToken };
      const badUrls = [
        'javascript:alert(1)',
        'file:///C:/Windows/system.ini',
        'ftp://example.com'
      ];

      for (const badUrl of badUrls) {
        const lhRes = await srv.post('/open-external', { url: badUrl });
        assert.equal(lhRes.status, 200);
        assert.equal(lhRes.json.ok, false, `live-host 必须拒绝非法协议: ${badUrl}`);
        assert.equal(lhRes.json.blockedInTestMode, undefined, `非法协议应被白名单拒绝而非测试态拦截: ${badUrl}`);
        assert.match(String(lhRes.json.error || ''), /http\/https/);

        const scRes = await postJson({
          port: rt.webPort,
          routePath: '/api/invoke',
          body: { route: '/open-external', body: { url: badUrl } },
          headers: authHeaders
        });
        assert.equal(scRes.status, 200);
        assert.equal(scRes.json.ok, false, `sidecar 必须拒绝非法协议: ${badUrl}`);
        assert.equal(scRes.json.blockedInTestMode, undefined, `sidecar 非法协议应被白名单拒绝而非测试态拦截: ${badUrl}`);
        assert.match(String(scRes.json.error || ''), /http\/https/);
      }

      assert.equal(spawnCalls.length, 0, '非法协议拒绝期间不得调用 child_process.spawn');
    } finally {
      if (rt) await rt.shutdown({ disposeWindows: false });
      await srv.close();
      if (prevStateDir === undefined) delete process.env.AG_METER_STATE_DIR;
      else process.env.AG_METER_STATE_DIR = prevStateDir;
      if (prevTestMode === undefined) delete process.env.AG_METER_TEST_MODE;
      else process.env.AG_METER_TEST_MODE = prevTestMode;
      fs.rmSync(tmpState, { recursive: true, force: true });
    }
  });
});

test('生产环境兼容性验证: 注入受控 fake _spawnExternal 并在无测试环境变量下精确验证参数拼装且不调真实进程', async () => {
  await withSpawnSpy(async (realSpawnCalls) => {
    const tmpState = makeTmpDir('ag-open-ext-prod-');
    const prevStateDir = process.env.AG_METER_STATE_DIR;
    const prevTestMode = process.env.AG_METER_TEST_MODE;
    const prevNodeTestCtx = process.env.NODE_TEST_CONTEXT;
    const prevNodeEnv = process.env.NODE_ENV;
    const prevDashboardPromise = globalThis.__agLiveDashboardServerPromise;
    process.env.AG_METER_STATE_DIR = tmpState;
    process.env.NODE_ENV = 'test';
    delete process.env.AG_METER_TEST_MODE;
    delete process.env.NODE_TEST_CONTEXT;
    globalThis.__agLiveDashboardServerPromise = Promise.resolve({
      baseUrl: 'http://127.0.0.1:56789',
      port: 56789,
      pid: process.pid
    });

    const targetUrl = 'https://github.com/elviscjn-cjn/antigravity-context-viewer';
    const fakeCalls = [];
    const fakeSpawn = (cmd, args, opts) => {
      const record = { cmd, args, opts, unrefCalled: false, errorListenerAttached: false };
      fakeCalls.push(record);
      return {
        on(ev) { if (ev === 'error') record.errorListenerAttached = true; },
        unref() { record.unrefCalled = true; }
      };
    };

    const mainMod = await import(MAIN_MJS_URL);
    const srv = await startHandlerServer({ _spawnExternal: fakeSpawn });
    let rt = null;
    try {
      // 1. live-host.js /open-external 生产分支精确验证
      const lhRes = await srv.post('/open-external', { url: targetUrl });
      assert.equal(lhRes.status, 200);
      assert.deepEqual(lhRes.json, { ok: true, url: targetUrl });
      assert.equal(fakeCalls.length, 1, '生产分支应精确调用 fake spawn 1 次');

      const firstCall = fakeCalls[0];
      assert.equal(firstCall.unrefCalled, true);
      assert.equal(firstCall.errorListenerAttached, true);
      if (process.platform === 'win32') {
        assert.equal(firstCall.cmd, 'rundll32.exe');
        assert.deepEqual(firstCall.args, ['url.dll,FileProtocolHandler', targetUrl]);
        assert.equal(firstCall.opts?.detached, true);
        assert.equal(firstCall.opts?.stdio, 'ignore');
        assert.equal(firstCall.opts?.windowsHide, true);
      } else if (process.platform === 'darwin') {
        assert.equal(firstCall.cmd, 'open');
        assert.deepEqual(firstCall.args, [targetUrl]);
        assert.equal(firstCall.opts?.detached, true);
      } else {
        assert.equal(firstCall.cmd, 'xdg-open');
        assert.deepEqual(firstCall.args, [targetUrl]);
        assert.equal(firstCall.opts?.detached, true);
      }

      // 2. live-host.js /open-dashboard-browser 生产分支验证
      const dashRes = await srv.post('/open-dashboard-browser', { openExternal: true });
      assert.equal(dashRes.status, 200);
      assert.equal(dashRes.json.ok, true);
      assert.equal(dashRes.json.openedExternal, true);
      assert.equal(fakeCalls.length, 2, 'Dashboard 生产分支应正常调用受控 fake spawn');

      // 3. sidecars/panel/main.mjs 生产分支正常转发至 embeddedHost.invokeLocal
      rt = await mainMod.bootNativeSidecarRuntime({
        forceStandalone: true,
        standalonePort: 0,
        skipAutoLauncherSync: true,
        stateDir: tmpState,
        _spawnExternal: fakeSpawn
      });
      const scRes = await postJson({
        port: rt.webPort,
        routePath: '/api/invoke',
        body: { route: '/open-external', body: { url: targetUrl } },
        headers: { 'x-sidecar-token': rt.standaloneToken }
      });
      assert.equal(scRes.status, 200);
      assert.deepEqual(scRes.json, { ok: true, url: targetUrl });
      assert.equal(fakeCalls.length, 3, 'Sidecar 生产转发应再次精确命中受控 fake spawn');
      assert.equal(realSpawnCalls.length, 0, '整个验证过程不得触发真实 child_process.spawn');
    } finally {
      if (rt) await rt.shutdown({ disposeWindows: false });
      await srv.close();
      if (prevDashboardPromise === undefined) delete globalThis.__agLiveDashboardServerPromise;
      else globalThis.__agLiveDashboardServerPromise = prevDashboardPromise;
      if (prevStateDir === undefined) delete process.env.AG_METER_STATE_DIR;
      else process.env.AG_METER_STATE_DIR = prevStateDir;
      if (prevTestMode === undefined) delete process.env.AG_METER_TEST_MODE;
      else process.env.AG_METER_TEST_MODE = prevTestMode;
      if (prevNodeTestCtx === undefined) delete process.env.NODE_TEST_CONTEXT;
      else process.env.NODE_TEST_CONTEXT = prevNodeTestCtx;
      if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevNodeEnv;
      fs.rmSync(tmpState, { recursive: true, force: true });
    }
  });
});
