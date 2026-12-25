'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { pathToFileURL } = require('node:url');

process.env.AG_METER_TEST_MODE = '1';

const {
  ALLOWED_ROUTES,
  createLiveRequestHandler,
  probeLiveHostOwnerHealth,
  resolveLoopbackOriginTarget,
  stripRouteQueryAndHash
} = require('../lib/live-host');
const { savePluginSettings } = require('../lib/meter-collector');

function httpRequestJson(port, reqPath, {
  hostname = '127.0.0.1',
  method = 'POST',
  headers = {},
  body = undefined
} = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined
      ? ''
      : (typeof body === 'string' ? body : JSON.stringify(body));
    const reqHeaders = {
      ...headers
    };
    if (method !== 'GET' && payload) {
      reqHeaders['Content-Type'] = reqHeaders['Content-Type'] || 'application/json';
      reqHeaders['Content-Length'] = Buffer.byteLength(payload);
    }
    const req = http.request({
      hostname,
      port,
      path: reqPath,
      method,
      headers: reqHeaders
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch { }
        resolve({ statusCode: res.statusCode, headers: res.headers, text, json });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function listenServer(server, host) {
  return new Promise((resolve, reject) => {
    const onError = (err) => {
      server.off('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      server.off('error', onError);
      resolve(server.address().port);
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(0, host);
  });
}

function createFakeHttpRequestRecorder(respondFn) {
  const calls = [];
  const fn = (opts, cb) => {
    const req = new EventEmitter();
    req.setTimeout = () => { };
    req.destroy = () => { };
    req.end = (payload = '') => {
      calls.push({ opts: { ...opts, headers: { ...(opts.headers || {}) } }, payload: String(payload || '') });
      const reply = respondFn(opts, payload) || { statusCode: 200, body: '{"ok":true}' };
      const res = new EventEmitter();
      res.statusCode = reply.statusCode;
      res.resume = () => { };
      setImmediate(() => {
        cb(res);
        if (reply.body) res.emit('data', Buffer.from(reply.body, 'utf8'));
        res.emit('end');
      });
    };
    return req;
  };
  return { calls, fn };
}

test('R29-01: stripRouteQueryAndHash normalizes query and hash without misparsing authority prefixes', () => {
  assert.equal(stripRouteQueryAndHash('/save-settings?ts=1735100000000'), '/save-settings');
  assert.equal(stripRouteQueryAndHash('/save-settings?ts=1#section'), '/save-settings');
  assert.equal(stripRouteQueryAndHash('/api/custom-models#panel'), '/api/custom-models');
  assert.equal(stripRouteQueryAndHash('http://127.0.0.1:45678/save-settings?ts=2#x'), '/save-settings');
  assert.equal(stripRouteQueryAndHash('//evil.example.com/save-settings'), '//evil.example.com/save-settings');
  assert.equal(stripRouteQueryAndHash(''), '/');
});

test('R29-01: query-string routes dispatch accurately, invalidate readHotCache, preserve searchParams and never fall through to /scan', async (t) => {
  const secret = 'r29-pro1-routing-secret';
  const origin = 'http://127.0.0.1:59101';
  let collectCalls = 0;
  let getSettingsCalls = 0;
  let saveSettingsCalls = 0;
  let storedSettings = { dockPosition: 'flow', customTag: 'v1' };
  let resetForceSeen = null;

  const handler = createLiveRequestHandler({
    api: { origin, origins: [origin] },
    secret,
    readCacheTtlMs: 60000,
    _collect: async () => {
      collectCalls += 1;
      return { latest: { used: 1000 * collectCalls, budget: 200000 }, tag: storedSettings.customTag };
    },
    _getPluginSettings: () => {
      getSettingsCalls += 1;
      return { ...storedSettings };
    },
    _savePluginSettings: async (payload) => {
      saveSettingsCalls += 1;
      storedSettings = { ...storedSettings, ...(payload || {}) };
      return { ok: true, saved: { ...storedSettings } };
    },
    _fetchGeminiResetStatus: async ({ force }) => {
      resetForceSeen = force;
      return { ok: true, force };
    }
  });

  const server = http.createServer(handler);
  const port = await listenServer(server, '127.0.0.1');
  t.after(async () => {
    handler.dispose();
    await new Promise((resolve) => server.close(resolve));
  });

  const baseHeaders = {
    Origin: origin,
    'X-AG-Context-Token': secret
  };

  const scan1 = await httpRequestJson(port, '/scan?ts=1001', { headers: baseHeaders, body: { id: 'sess-a' } });
  assert.equal(scan1.statusCode, 200);
  assert.equal(scan1.json.ok, true);
  assert.equal(collectCalls, 1);

  const scan2 = await httpRequestJson(port, '/scan?ts=1002', { headers: baseHeaders, body: { id: 'sess-a' } });
  assert.equal(scan2.statusCode, 200);
  assert.equal(collectCalls, 1);

  const settingsBaseCount = getSettingsCalls;
  const settings1 = await httpRequestJson(port, '/get-settings?ts=1003', { headers: baseHeaders, body: {} });
  assert.equal(settings1.statusCode, 200);
  assert.equal(settings1.json.customTag, 'v1');
  assert.equal(getSettingsCalls, settingsBaseCount + 1);

  const settings2 = await httpRequestJson(port, '/get-settings?ts=1004', { headers: baseHeaders, body: {} });
  assert.equal(settings2.statusCode, 200);
  assert.equal(getSettingsCalls, settingsBaseCount + 1);

  const saveRes = await httpRequestJson(port, '/save-settings?ts=1005#frag', {
    headers: baseHeaders,
    body: { customTag: 'v2' }
  });
  assert.equal(saveRes.statusCode, 200);
  assert.equal(saveRes.json.ok, true);
  assert.equal(saveRes.json.saved.customTag, 'v2');
  assert.equal(saveSettingsCalls, 1);
  assert.equal(collectCalls, 1);

  const settings3 = await httpRequestJson(port, '/get-settings?ts=1006', { headers: baseHeaders, body: {} });
  assert.equal(settings3.statusCode, 200);
  assert.equal(settings3.json.customTag, 'v2');
  assert.equal(getSettingsCalls, settingsBaseCount + 2);

  const scan3 = await httpRequestJson(port, '/scan?ts=1007', { headers: baseHeaders, body: { id: 'sess-a' } });
  assert.equal(scan3.statusCode, 200);
  assert.equal(scan3.json.data.tag, 'v2');
  assert.equal(collectCalls, 2);

  const diagRes = await httpRequestJson(port, '/diag-probe?ts=2001', { headers: baseHeaders, body: {} });
  assert.equal(diagRes.statusCode, 200);
  assert.equal(diagRes.json.recorded, true);
  assert.equal(collectCalls, 2);

  const taskQuotaRes = await httpRequestJson(port, '/record-task-quota?ts=2002', {
    headers: baseHeaders,
    body: { conversationId: '', model: '' }
  });
  assert.equal(collectCalls, 2);
  assert.ok(taskQuotaRes.statusCode === 200 || taskQuotaRes.statusCode === 400);
  assert.equal(taskQuotaRes.json.data, undefined);

  const mediaRes = await httpRequestJson(port, '/read-local-media?ts=2003', {
    headers: baseHeaders,
    body: { path: '' }
  });
  assert.equal(mediaRes.statusCode, 200);
  assert.equal(mediaRes.json.ok, false);
  assert.notEqual(mediaRes.json.error, 'invalid_route');
  assert.equal(collectCalls, 2);

  const wsReadRes = await httpRequestJson(port, '/read-workspace-file?ts=2004', {
    headers: baseHeaders,
    body: { path: '' }
  });
  assert.equal(wsReadRes.statusCode, 200);
  assert.equal(wsReadRes.json.ok, false);
  assert.equal(collectCalls, 2);

  const wsWriteRes = await httpRequestJson(port, '/write-workspace-file?ts=2005', {
    headers: baseHeaders,
    body: { path: '', content: '' }
  });
  assert.equal(wsWriteRes.statusCode, 200);
  assert.equal(wsWriteRes.json.ok, false);
  assert.equal(collectCalls, 2);

  const launcherRes = await httpRequestJson(port, '/launcher-status?ts=2006', {
    headers: baseHeaders,
    body: {}
  });
  assert.equal(launcherRes.statusCode, 200);
  assert.equal(launcherRes.json.ok, true);
  assert.equal(collectCalls, 2);

  const customModelsRes = await httpRequestJson(port, '/api/custom-models?ts=2007', {
    headers: baseHeaders,
    body: {}
  });
  assert.equal(customModelsRes.statusCode, 200);
  assert.equal(customModelsRes.json.ok, true);
  assert.ok(Array.isArray(customModelsRes.json.presets));
  assert.equal(collectCalls, 2);

  const resetGetRes = await httpRequestJson(port, '/gemini-reset-status?force=1', {
    method: 'GET',
    headers: baseHeaders
  });
  assert.equal(resetGetRes.statusCode, 200);
  assert.equal(resetGetRes.json.ok, true);
  assert.equal(resetForceSeen, true);

  const openExtRes = await httpRequestJson(port, '/open-external?ts=2008', {
    headers: baseHeaders,
    body: { url: 'https://example.com' }
  });
  assert.equal(openExtRes.statusCode, 200);
  assert.equal(openExtRes.json.ok, false);
  assert.equal(openExtRes.json.blockedInTestMode, true);
  assert.equal(collectCalls, 2);
});

test('R29-01: unmatched route reaching fallback guard returns explicit 404 JSON instead of /scan', async (t) => {
  const secret = 'r29-pro1-404-secret';
  const origin = 'http://127.0.0.1:59102';
  const fakeRoute = '/__r29_unmatched_route_probe';
  let collectCalls = 0;

  ALLOWED_ROUTES.push(fakeRoute);
  t.after(() => {
    const idx = ALLOWED_ROUTES.indexOf(fakeRoute);
    if (idx >= 0) ALLOWED_ROUTES.splice(idx, 1);
  });

  const handler = createLiveRequestHandler({
    api: { origin, origins: [origin] },
    secret,
    _collect: async () => {
      collectCalls += 1;
      return { latest: { used: 100, budget: 1000 } };
    }
  });
  const server = http.createServer(handler);
  const port = await listenServer(server, '127.0.0.1');
  t.after(async () => {
    handler.dispose();
    await new Promise((resolve) => server.close(resolve));
  });

  const res = await httpRequestJson(port, `${fakeRoute}?ts=999`, {
    headers: { Origin: origin, 'X-AG-Context-Token': secret },
    body: {}
  });
  assert.equal(res.statusCode, 404);
  assert.deepEqual(res.json, { ok: false, error: 'not_found' });
  assert.equal(collectCalls, 0);
});

test('R29-02: loopback target parser and probeLiveHostOwnerHealth support IPv6 [::1], 127.* and localhost while rejecting non-loopback hosts', async (t) => {
  assert.deepEqual(resolveLoopbackOriginTarget('http://[::1]:54321'), {
    hostname: '::1',
    port: 54321,
    protocol: 'http:',
    origin: 'http://[::1]:54321'
  });
  assert.deepEqual(resolveLoopbackOriginTarget('http://[0:0:0:0:0:0:0:1]:54321'), {
    hostname: '::1',
    port: 54321,
    protocol: 'http:',
    origin: 'http://[::1]:54321'
  });
  assert.deepEqual(resolveLoopbackOriginTarget('http://127.0.0.2:54321'), {
    hostname: '127.0.0.2',
    port: 54321,
    protocol: 'http:',
    origin: 'http://127.0.0.2:54321'
  });
  assert.deepEqual(resolveLoopbackOriginTarget('http://localhost:54321'), {
    hostname: 'localhost',
    port: 54321,
    protocol: 'http:',
    origin: 'http://localhost:54321'
  });
  assert.equal(resolveLoopbackOriginTarget('http://evil.example.com:54321'), null);
  assert.equal(resolveLoopbackOriginTarget('http://169.254.169.254:80'), null);
  assert.equal(resolveLoopbackOriginTarget('http://0.0.0.0:54321'), null);
  assert.equal(resolveLoopbackOriginTarget('ftp://127.0.0.1:54321'), null);

  const recorder = createFakeHttpRequestRecorder((opts) => {
    if (opts.headers['X-AG-Context-Token'] === 'tok-ok') {
      return { statusCode: 200, body: JSON.stringify({ ok: true }) };
    }
    return { statusCode: 403, body: '{}' };
  });

  assert.equal(await probeLiveHostOwnerHealth({
    port: 54321,
    token: 'tok-ok',
    origin: 'http://evil.example.com:54321',
    _httpRequest: recorder.fn
  }), false);
  assert.equal(recorder.calls.length, 0);

  assert.equal(await probeLiveHostOwnerHealth({
    port: 54321,
    token: 'tok-ok',
    origin: 'http://[::1]:54321',
    _httpRequest: recorder.fn
  }), true);
  assert.equal(recorder.calls.length, 1);
  assert.equal(recorder.calls[0].opts.hostname, '::1');
  assert.equal(recorder.calls[0].opts.port, 54321);
  assert.equal(recorder.calls[0].opts.path, '/runtime-info');
  assert.equal(recorder.calls[0].opts.headers.Origin, 'http://[::1]:54321');
  assert.equal(recorder.calls[0].opts.headers['X-AG-Context-Token'], 'tok-ok');

  assert.equal(await probeLiveHostOwnerHealth({
    port: 54322,
    token: 'tok-ok',
    origin: 'http://127.0.0.2:54322',
    _httpRequest: recorder.fn
  }), true);
  assert.equal(recorder.calls[1].opts.hostname, '127.0.0.2');
  assert.equal(recorder.calls[1].opts.port, 54322);
  assert.equal(recorder.calls[1].opts.headers.Origin, 'http://127.0.0.2:54322');

  assert.equal(await probeLiveHostOwnerHealth({
    port: 54321,
    token: 'wrong-token',
    origin: 'http://[::1]:54321',
    _httpRequest: recorder.fn
  }), false);

  const liveSecret = 'r29-v4-live-probe-secret';
  const liveOrigins = [];
  const liveHandler = createLiveRequestHandler({
    api: { origin: '', origins: [] },
    secret: liveSecret,
    getAllowedOrigins: () => liveOrigins
  });
  const liveServer = http.createServer(liveHandler);
  const livePort = await listenServer(liveServer, '127.0.0.1');
  const liveOrigin = `http://127.0.0.1:${livePort}`;
  liveOrigins.push(liveOrigin);
  t.after(async () => {
    liveHandler.dispose();
    await new Promise((resolve) => liveServer.close(resolve));
  });

  assert.equal(await probeLiveHostOwnerHealth({
    port: livePort,
    token: liveSecret,
    origin: liveOrigin
  }), true);
  assert.equal(await probeLiveHostOwnerHealth({
    port: livePort,
    token: 'bad-token',
    origin: liveOrigin
  }), false);
});

test('R29-02: reconcileConflictingExternalHostGuard shuts down IPv6 [::1] live-host and rejects non-loopback origins', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-r29-ipv6-shutdown-'));
  const stateDir = path.join(root, 'state');
  const homeDir = path.join(root, 'home');
  fs.mkdirSync(stateDir, { recursive: true });
  fs.mkdirSync(homeDir, { recursive: true });

  const extToken = 'r29-ipv6-shutdown-token';
  const extPort = 56123;
  const dummyChild = spawn(process.execPath, ['-e', 'setInterval(() => {}, 10000);'], {
    stdio: 'ignore',
    windowsHide: true
  });
  t.after(() => {
    try { dummyChild.kill(); } catch { }
    fs.rmSync(root, { recursive: true, force: true });
  });

  fs.writeFileSync(path.join(stateDir, 'modules.json'), JSON.stringify({
    modules: { hostGuard: { enabled: false, preference: 'legacy_ambiguous' } }
  }), 'utf8');

  const panelMod = await import(pathToFileURL(path.join(__dirname, '..', 'sidecars', 'panel', 'main.mjs')).href);
  const recorder = createFakeHttpRequestRecorder((opts) => {
    if (opts.path === '/shutdown' && opts.headers['X-AG-Context-Token'] === extToken) {
      return { statusCode: 200, body: JSON.stringify({ ok: true, shuttingDown: true }) };
    }
    return { statusCode: 403, body: '{}' };
  });

  const liveSessionPath = path.join(stateDir, '.live-session.json');
  fs.writeFileSync(liveSessionPath, JSON.stringify({
    pid: dummyChild.pid,
    port: extPort,
    token: extToken,
    origin: 'http://evil.example.com:9999',
    origins: ['http://evil.example.com:9999']
  }), 'utf8');

  const blockedRes = await panelMod.reconcileConflictingExternalHostGuard({
    testMode: true,
    reconcileHostGuardInTest: true,
    stateDir,
    homeDir,
    platform: process.platform,
    autostartExec: () => ({ status: 1, stdout: '', stderr: '' }),
    _execFileSync: () => '',
    _httpRequest: recorder.fn
  });
  assert.equal(blockedRes.ok, true);
  assert.equal(blockedRes.externalLiveHostStopped, false);
  assert.equal(recorder.calls.length, 0);

  const ipv6Origin = `http://[::1]:${extPort}`;
  fs.writeFileSync(liveSessionPath, JSON.stringify({
    pid: dummyChild.pid,
    port: extPort,
    token: extToken,
    origin: ipv6Origin,
    origins: [ipv6Origin]
  }), 'utf8');

  const res = await panelMod.reconcileConflictingExternalHostGuard({
    testMode: true,
    reconcileHostGuardInTest: true,
    stateDir,
    homeDir,
    platform: process.platform,
    autostartExec: () => ({ status: 1, stdout: '', stderr: '' }),
    _execFileSync: () => '',
    _httpRequest: recorder.fn
  });
  assert.equal(res.ok, true);
  assert.equal(res.healed, true);
  assert.equal(res.externalLiveHostStopped, true);
  assert.equal(res.liveSessionCleaned, true);
  assert.equal(recorder.calls.length, 1);
  assert.equal(recorder.calls[0].opts.hostname, '::1');
  assert.equal(recorder.calls[0].opts.port, extPort);
  assert.equal(recorder.calls[0].opts.path, '/shutdown');
  assert.equal(recorder.calls[0].opts.headers['X-AG-Context-Token'], extToken);
  assert.equal(recorder.calls[0].opts.headers.Origin, ipv6Origin);
  assert.equal(fs.existsSync(liveSessionPath), false);
});

test('R29-02: sidecar /api/custom-models isolates getPluginSettings calls to effectiveStateDir', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-r29-sidecar-statedir-'));
  const isolatedStateDir = path.join(root, 'isolated-state');
  const ambientStateDir = path.join(root, 'ambient-state');
  const modelSettingsFile = path.join(root, 'custom-models.json');
  fs.mkdirSync(isolatedStateDir, { recursive: true });
  fs.mkdirSync(ambientStateDir, { recursive: true });

  const prevStateDirEnv = process.env.AG_METER_STATE_DIR;
  process.env.AG_METER_STATE_DIR = ambientStateDir;
  t.after(() => {
    if (prevStateDirEnv === undefined) {
      delete process.env.AG_METER_STATE_DIR;
    } else {
      process.env.AG_METER_STATE_DIR = prevStateDirEnv;
    }
    fs.rmSync(root, { recursive: true, force: true });
  });

  savePluginSettings({
    cloudCodeContextAutoRebind: false,
    cloudCodeContextProxyEnabled: false
  }, { stateDir: ambientStateDir });

  savePluginSettings({
    cloudCodeContextAutoRebind: true,
    cloudCodeContextProxyEnabled: true
  }, { stateDir: isolatedStateDir });

  const applyCalls = [];
  let proxyRunning = true;
  const mockCloudCodeProxy = {
    updateCustomModels: () => { },
    getStatus: () => ({
      enabled: proxyRunning,
      running: proxyRunning,
      overrides: { '*': { maxInputTokens: 200000 } },
      customModels: [],
      languageServerConnected: true
    }),
    applyConfig: async (cfg) => {
      applyCalls.push(cfg);
      proxyRunning = Boolean(cfg?.enabled);
      return { ok: true };
    }
  };

  const mockEmbeddedHost = {
    port: 0,
    token: 'mock-embedded-token',
    getOrigins: () => [],
    registerOrigin: () => { },
    setWindowCount: () => { },
    getLiveInfo: () => ({ port: 0, token: 'mock-embedded-token', origins: [] }),
    invokeLocal: async () => ({ ok: true }),
    stop: async () => { }
  };

  const panelMod = await import(pathToFileURL(path.join(__dirname, '..', 'sidecars', 'panel', 'main.mjs')).href);
  const runtime = await panelMod.bootNativeSidecarRuntime({
    testMode: true,
    forceStandalone: true,
    standalonePort: 0,
    stateDir: isolatedStateDir,
    modelSettingsFile,
    cloudCodeProxy: mockCloudCodeProxy,
    embeddedHost: mockEmbeddedHost
  });
  t.after(async () => {
    await runtime.shutdown({ disposeWindows: false });
  });

  const port = runtime.webPort;
  const token = runtime.standaloneToken;
  const authHeaders = {
    Origin: `http://127.0.0.1:${port}`,
    'X-Sidecar-Token': token
  };

  const readRes = await httpRequestJson(port, '/api/custom-models', {
    headers: authHeaders,
    body: {}
  });
  assert.equal(readRes.statusCode, 200);
  assert.equal(readRes.json.ok, true);

  const enableSaveRes = await httpRequestJson(port, '/api/custom-models', {
    headers: authHeaders,
    body: {
      save: {
        enabled: true,
        providers: [
          {
            id: 'p1',
            name: 'Mock Provider',
            protocol: 'chat',
            baseUrl: 'https://api.example.com/v1',
            apiKey: 'sk-test-123',
            enabled: true,
            models: [
              { id: 'mock-model-1', slot: 1648, enabled: true }
            ]
          }
        ]
      }
    }
  });
  assert.equal(enableSaveRes.statusCode, 200);
  assert.equal(enableSaveRes.json.ok, true);
  assert.equal(applyCalls.length, 1);
  assert.equal(applyCalls[0].enabled, true);
  assert.equal(applyCalls[0].autoRebind, true);

  proxyRunning = true;
  const disableKeepProxyRes = await httpRequestJson(port, '/api/custom-models', {
    headers: authHeaders,
    body: {
      save: {
        enabled: false,
        providers: [
          {
            id: 'p1',
            name: 'Mock Provider',
            protocol: 'chat',
            baseUrl: 'https://api.example.com/v1',
            apiKey: 'sk-test-123',
            enabled: false,
            models: [
              { id: 'mock-model-1', slot: 1648, enabled: false }
            ]
          }
        ]
      }
    }
  });
  assert.equal(disableKeepProxyRes.statusCode, 200);
  assert.equal(disableKeepProxyRes.json.ok, true);
  assert.equal(applyCalls.length, 1);

  savePluginSettings({
    cloudCodeContextAutoRebind: false,
    cloudCodeContextProxyEnabled: false
  }, { stateDir: isolatedStateDir });

  const disableStopProxyRes = await httpRequestJson(port, '/api/custom-models', {
    headers: authHeaders,
    body: {
      save: {
        enabled: false,
        providers: [
          {
            id: 'p1',
            name: 'Mock Provider',
            protocol: 'chat',
            baseUrl: 'https://api.example.com/v1',
            apiKey: 'sk-test-123',
            enabled: false,
            models: [
              { id: 'mock-model-1', slot: 1648, enabled: false }
            ]
          }
        ]
      }
    }
  });
  assert.equal(disableStopProxyRes.statusCode, 200);
  assert.equal(disableStopProxyRes.json.ok, true);
  assert.equal(applyCalls.length, 2);
  assert.equal(applyCalls[1].enabled, false);
});
