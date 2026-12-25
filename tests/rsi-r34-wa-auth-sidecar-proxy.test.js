'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';
process.env.NODE_ENV = 'test';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { Duplex } = require('node:stream');
const { pathToFileURL } = require('node:url');

const localApi = require('../lib/local-api');
const quotaAutoStart = require('../lib/meter-quota-autostart');
const meterProxy = require('../lib/meter-proxy');

const ROOT = path.resolve(__dirname, '..');
const SIDECAR_MAIN_URL = pathToFileURL(path.join(ROOT, 'sidecars', 'panel', 'main.mjs')).href;

function createTempDir(t, prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  });
  return dir;
}

function buildUnstartedQuotaSnapshot({ scope, nowMs }) {
  return {
    source: 'host_quota_summary',
    isFresh: true,
    identityVerified: true,
    accountScopeKey: scope,
    fetchedAtMs: nowMs,
    clientModelConfigs: [
      {
        modelId: 'gemini-3.8-flash-lite',
        label: 'Gemini Flash Lite',
        supportsThinking: false
      }
    ],
    planStatus: { tierId: 'g1-ultra-tier' },
    pools: {
      shared_gemini_main: {
        poolKey: 'shared_gemini_main',
        source: 'host_quota_summary',
        sourceType: 'quota_summary_and_configs',
        unavailableForAccounting: false,
        buckets: {
          weekly: {
            windowKey: 'weekly',
            source: 'host_quota_summary',
            remainingFraction: 1,
            fractionSource: 'fraction',
            isExhausted: false,
            unavailableForAccounting: false,
            hasResetTime: false,
            resetAtMs: null
          }
        }
      }
    }
  };
}

function encodeUnmaskedWsTextFrame(text) {
  const payload = Buffer.from(text, 'utf8');
  const header = Buffer.alloc(2);
  header[0] = 0x81;
  header[1] = payload.length;
  return Buffer.concat([header, payload]);
}

function decodeMaskedWsFrame(buf) {
  if (buf.length < 6) return null;
  const opcode = buf[0] & 0x0f;
  const isMasked = (buf[1] & 0x80) !== 0;
  const len = buf[1] & 0x7f;
  if (!isMasked || buf.length < 2 + 4 + len) return null;
  const mask = buf.subarray(2, 6);
  const payload = buf.subarray(6, 6 + len);
  const out = Buffer.alloc(len);
  for (let i = 0; i < len; i += 1) {
    out[i] = payload[i] ^ mask[i & 3];
  }
  return { opcode, text: out.toString('utf8') };
}

test('R34-01A: callQuotaAutoStart 与 executeLsRpc 在本地 LS 轮换 CSRF 返回 401/403 时单次刷新重试，仍失败则标记 local_ls_csrf', async (t) => {
  let currentCsrf = 'csrf-initial-v1';
  let rejectAllAfterRefresh = false;
  const requestLog = [];

  const server = http.createServer((req, res) => {
    if (req.url === '/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(`<script>window.__APP_CONFIG__ = {"csrfToken":"${currentCsrf}"};</script>`);
      return;
    }
    const tokenHeader = String(req.headers['x-codeium-csrf-token'] || '');
    requestLog.push({ url: req.url, token: tokenHeader });
    if (rejectAllAfterRefresh || tokenHeader !== currentCsrf) {
      const code = req.url.includes('CreateConversation') ? 401 : 403;
      res.writeHead(code, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'invalid_csrf' }));
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    if (req.url.endsWith('/GetUserStatus')) {
      res.end(JSON.stringify({ userStatus: { email: 'healthy@example.com' } }));
      return;
    }
    if (req.url.endsWith('/CreateConversation')) {
      res.end(JSON.stringify({ conversation: { conversationId: '11111111-2222-4333-8444-555555555555' } }));
      return;
    }
    if (req.url.endsWith('/GetAllCascadeTrajectories')) {
      res.end(JSON.stringify({ trajectorySummaries: {} }));
      return;
    }
    res.end(JSON.stringify({ ok: true }));
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const port = server.address().port;
  const origin = `http://127.0.0.1:${port}`;

  const rejectedOrigins = [];
  const client = await localApi.connectOrigin(origin, null, [origin], {
    onCapturedCsrfRejected: (o) => rejectedOrigins.push(o)
  });

  currentCsrf = 'csrf-rotated-v2';
  const statusRes = await client.callQuotaAutoStart('GetUserStatus', {});
  assert.equal(statusRes?.userStatus?.email, 'healthy@example.com');
  assert.equal(rejectedOrigins.length, 1);
  assert.equal(rejectedOrigins[0], origin);
  assert.deepEqual(
    requestLog.slice(-2).map((item) => item.token),
    ['csrf-initial-v1', 'csrf-rotated-v2']
  );

  currentCsrf = 'csrf-rotated-v3';
  const convRes = await client.callQuotaAutoStart('CreateConversation', { title: 'probe' });
  assert.equal(convRes?.conversation?.conversationId, '11111111-2222-4333-8444-555555555555');
  assert.equal(rejectedOrigins.length, 2);
  assert.deepEqual(
    requestLog.slice(-2).map((item) => item.token),
    ['csrf-rotated-v2', 'csrf-rotated-v3']
  );

  rejectAllAfterRefresh = true;
  currentCsrf = 'csrf-rotated-v4';
  const beforeFailCount = requestLog.length;
  await assert.rejects(
    () => client.callQuotaAutoStart('GetUserStatus', {}),
    (err) => {
      assert.equal(err.message, 'quota_rpc_failed');
      assert.equal(err.status, 403);
      assert.equal(err.authSource, 'local_ls_csrf');
      return true;
    }
  );
  assert.equal(requestLog.length - beforeFailCount, 2);

  currentCsrf = 'csrf-rotated-v5';
  const beforeLsFailCount = requestLog.length;
  await assert.rejects(
    () => client.rpc('GetAllCascadeTrajectories', {}),
    (err) => {
      assert.equal(err.status, 403);
      assert.equal(err.authSource, 'local_ls_csrf');
      return true;
    }
  );
  assert.equal(requestLog.length - beforeLsFailCount, 2);
});

test('R34-01B: httpStop 与 QuotaAutoStartController 区分 local_ls_csrf 与远端账号 401/403，避免误封禁健康账号 6 小时', async (t) => {
  assert.equal(quotaAutoStart.httpStop({ status: 401, authSource: 'local_ls_csrf' }), '');
  assert.equal(quotaAutoStart.httpStop({ status: 403, authSource: 'local_ls_csrf' }), '');
  assert.equal(quotaAutoStart.httpStop({ message: 'HTTP 403 Forbidden', authSource: 'local_ls_csrf' }), '');
  assert.equal(quotaAutoStart.httpStop({ status: 401 }), 'http_401');
  assert.equal(quotaAutoStart.httpStop({ status: 403 }), 'http_403');
  assert.equal(quotaAutoStart.httpStop({ status: 429, authSource: 'local_ls_csrf' }), 'http_429');

  const stateDir = createTempDir(t, 'ag-r34-quota-csrf-');
  const scope = 'acct_0123456789abcdef';
  let nowMs = 1_760_000_000_000;
  let triggerCalls = 0;
  let throwLocalCsrfOnSend = true;

  const cfg = {
    weeklyEnabled: true,
    fiveHourEnabled: false,
    enabledPools: ['shared_gemini_main'],
    channel: 'conversation_ls',
    cooldownMinutes: 30,
    maxAttemptsPerCycle: 1
  };

  const controller = quotaAutoStart.createQuotaAutoStartController({
    stateDir,
    loadConfig: () => cfg,
    nowFn: () => nowMs,
    delay: async () => {},
    verifyAfterMs: 10,
    listRunningConversations: async () => [],
    invokeTrigger: async () => {
      triggerCalls += 1;
      if (throwLocalCsrfOnSend) {
        throw Object.assign(new Error('quota_rpc_failed'), {
          status: 403,
          authSource: 'local_ls_csrf'
        });
      }
      return { ok: true };
    },
    fetchQuota: async () => {
      const snap = buildUnstartedQuotaSnapshot({ scope, nowMs });
      snap.pools.shared_gemini_main.buckets.weekly.hasResetTime = true;
      snap.pools.shared_gemini_main.buckets.weekly.resetAtMs = nowMs + 7 * 24 * 3600 * 1000;
      return snap;
    }
  });
  t.after(() => controller.dispose());

  const firstRes = await controller.evaluateAndTrigger(buildUnstartedQuotaSnapshot({ scope, nowMs }));
  assert.equal(firstRes.ok, true);
  assert.equal(firstRes.results[0]?.result, 'local_ls_csrf');
  assert.equal(controller.isBlocked(scope), false);

  const store = quotaAutoStart.createStateStore(stateDir);
  const stateAfterLocalCsrf = store.readOnly();
  assert.equal(stateAfterLocalCsrf.blocks[scope], undefined);
  const winEntry = stateAfterLocalCsrf.windows[`${scope}/shared_gemini_main/weekly`];
  assert.equal(winEntry?.reason, 'local_ls_csrf');
  assert.equal(winEntry?.untilMs, nowMs + 5 * 60000);
  assert.equal(winEntry?.attempts, 0);

  nowMs += 60 * 1000;
  const duringShortBackoff = await controller.dryRunCheck(buildUnstartedQuotaSnapshot({ scope, nowMs }));
  assert.equal(duringShortBackoff.targets[0]?.skipped, 'cooldown');

  throwLocalCsrfOnSend = false;
  nowMs += 5 * 60000;
  const recoveredRes = await controller.evaluateAndTrigger(buildUnstartedQuotaSnapshot({ scope, nowMs }));
  assert.equal(recoveredRes.ok, true);
  assert.equal(recoveredRes.results[0]?.result, 'verified');
  assert.equal(recoveredRes.results[0]?.verified, true);
  assert.equal(triggerCalls, 2);
  assert.equal(controller.isBlocked(scope), false);

  const remoteScope = 'acct_fedcba9876543210';
  const remoteRes = await controller.evaluateAndTrigger(buildUnstartedQuotaSnapshot({ scope: remoteScope, nowMs }), {
    listRunningConversations: async () => [],
    invokeTrigger: async () => {
      throw Object.assign(new Error('HTTP 403 Forbidden'), { status: 403 });
    }
  });
  assert.equal(remoteRes.results[0]?.result, 'http_403');
  assert.equal(controller.isBlocked(remoteScope), true);
  const stateAfterRemote403 = store.readOnly();
  assert.equal(stateAfterRemote403.blocks[remoteScope]?.reason, 'http_403');
  assert.equal(stateAfterRemote403.blocks[remoteScope]?.untilMs, nowMs + 6 * 60 * 60000);
});

test('R34-01C: connectCdpWebSocket 对 localhost 支持 127.0.0.1 与 IPv6 ::1 双栈回退重连', async (t) => {
  function attachWsEchoResponder(serverSideSocket, onHostHeader) {
    let raw = Buffer.alloc(0);
    let upgraded = false;
    serverSideSocket.on('data', (chunk) => {
      if (!upgraded) {
        raw = Buffer.concat([raw, chunk]);
        const endIdx = raw.indexOf('\r\n\r\n');
        if (endIdx === -1) return;
        const headersText = raw.subarray(0, endIdx).toString('utf8');
        const leftover = raw.subarray(endIdx + 4);
        raw = Buffer.alloc(0);
        const hostMatch = headersText.match(/Host:\s*([^\r\n]+)/i);
        if (onHostHeader) onHostHeader(hostMatch ? hostMatch[1].trim() : '');
        const keyMatch = headersText.match(/Sec-WebSocket-Key:\s*([^\r\n]+)/i);
        const accept = crypto
          .createHash('sha1')
          .update(keyMatch[1].trim() + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
          .digest('base64');
        upgraded = true;
        serverSideSocket.write(
          'HTTP/1.1 101 Switching Protocols\r\n' +
          'Upgrade: websocket\r\n' +
          'Connection: Upgrade\r\n' +
          `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
        );
        if (leftover.length > 0) {
          const decoded = decodeMaskedWsFrame(leftover);
          if (decoded && decoded.opcode === 0x1) {
            serverSideSocket.write(encodeUnmaskedWsTextFrame(`ack:${decoded.text}`));
          }
        }
        return;
      }
      const decoded = decodeMaskedWsFrame(chunk);
      if (decoded && decoded.opcode === 0x1) {
        serverSideSocket.write(encodeUnmaskedWsTextFrame(`ack:${decoded.text}`));
      }
    });
  }

  function createInMemorySocketPair() {
    let peerA = null;
    let peerB = null;
    let peerAEof = false;
    let peerBEof = false;
    peerA = new Duplex({
      read() {},
      write(chunk, _enc, cb) {
        setImmediate(() => {
          if (!peerB.destroyed && !peerBEof) peerB.push(chunk);
        });
        cb();
      }
    });
    peerB = new Duplex({
      read() {},
      write(chunk, _enc, cb) {
        setImmediate(() => {
          if (!peerA.destroyed && !peerAEof) peerA.push(chunk);
        });
        cb();
      }
    });
    peerA.on('finish', () => {
      setImmediate(() => {
        if (!peerB.destroyed && !peerBEof) {
          peerBEof = true;
          peerB.push(null);
        }
      });
    });
    peerB.on('finish', () => {
      setImmediate(() => {
        if (!peerA.destroyed && !peerAEof) {
          peerAEof = true;
          peerA.push(null);
        }
      });
    });
    return [peerA, peerB];
  }

  let ipv4HostHeader = '';
  const ipv4Server = net.createServer((sock) => {
    attachWsEchoResponder(sock, (h) => { ipv4HostHeader = h; });
  });
  await new Promise((resolve) => ipv4Server.listen(0, '127.0.0.1', resolve));
  t.after(() => ipv4Server.close());
  const ipv4Port = ipv4Server.address().port;

  const wsPrimary = await localApi.connectCdpWebSocket(`ws://localhost:${ipv4Port}/devtools/page/v4`, {
    timeoutMs: 3000
  });
  t.after(() => wsPrimary.close());
  assert.equal(ipv4HostHeader, `localhost:${ipv4Port}`);

  const attemptedHosts = [];
  let fallbackHostHeader = '';
  const mockPort = 58399;
  const wsFallback = await localApi.connectCdpWebSocket(`ws://localhost:${mockPort}/devtools/page/ipv6-fallback`, {
    timeoutMs: 3000,
    _netConnect: (targetPort, targetHost) => {
      attemptedHosts.push({ port: targetPort, host: targetHost });
      if (targetHost === '127.0.0.1') {
        const failing = new Duplex({ read() {}, write(_c, _e, cb) { cb(); } });
        setImmediate(() => {
          failing.emit('error', Object.assign(new Error('connect ECONNREFUSED 127.0.0.1'), { code: 'ECONNREFUSED' }));
          failing.destroy();
        });
        return failing;
      }
      const [clientSide, serverSide] = createInMemorySocketPair();
      attachWsEchoResponder(serverSide, (h) => { fallbackHostHeader = h; });
      setImmediate(() => clientSide.emit('connect'));
      return clientSide;
    }
  });
  t.after(() => wsFallback.close());

  assert.deepEqual(attemptedHosts, [
    { port: mockPort, host: '127.0.0.1' },
    { port: mockPort, host: '::1' }
  ]);
  assert.equal(fallbackHostHeader, `localhost:${mockPort}`);

  const reply = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('ws_echo_timeout')), 2000);
    wsFallback.addEventListener('message', (ev) => {
      clearTimeout(timer);
      resolve(ev.data);
    });
    wsFallback.send('dual-stack-ping');
  });
  assert.equal(reply, 'ack:dual-stack-ping');
});

test('R34-03A & R34-03B: sidecars/panel/main.mjs 统一通过 resolvePluginModule 解析模块并完整透传 effectiveStateDir 与 homeDir，且保留跨实例 CDP 隔离', async (t) => {
  const mainSrc = fs.readFileSync(path.join(ROOT, 'sidecars', 'panel', 'main.mjs'), 'utf8');
  assert.equal(mainSrc.includes("join(PLUGIN_ROOT, 'local-api.js')"), false);
  assert.equal(mainSrc.includes("join(PLUGIN_ROOT, 'launch-proxy-probe.js')"), false);
  assert.equal(mainSrc.includes('filterSelfOwnedCdpBridgePages'), true);
  assert.equal(mainSrc.includes('detachForeignOwnedCdpBridgePages'), true);

  const stateDir = createTempDir(t, 'ag-r34-sidecar-state-');
  const homeDir = createTempDir(t, 'ag-r34-sidecar-home-');
  const expectedConvId = '88888888-4444-4333-8222-111111111111';
  const lsCsrf = 'sidecar-ls-csrf-token';

  const mockLsServer = http.createServer((req, res) => {
    if (String(req.headers['x-codeium-csrf-token'] || '') !== lsCsrf) {
      res.writeHead(403, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'forbidden' }));
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({
      trajectorySummaries: {
        [expectedConvId]: {
          status: 'CASCADE_RUN_STATUS_RUNNING',
          stepCount: 12,
          lastModifiedTime: new Date().toISOString()
        }
      }
    }));
  });
  await new Promise((resolve) => mockLsServer.listen(0, '127.0.0.1', resolve));
  t.after(() => mockLsServer.close());
  const lsPort = mockLsServer.address().port;

  const launcherDir = path.join(stateDir, 'launchers');
  fs.mkdirSync(launcherDir, { recursive: true });
  fs.writeFileSync(path.join(launcherDir, 'launch-config.json'), JSON.stringify({ version: 1 }), 'utf8');

  const configureCalls = [];
  const relaunchCalls = [];
  const proxySpecCalls = [];
  const hotDisposeCalls = [];
  const scanCalls = [];

  const mockEmbeddedHost = {
    port: 59999,
    cdpBridgeMgr: { closeAll() {} },
    async invokeLocal(route, body) {
      if (route === '/scan') {
        scanCalls.push(body);
      }
      return { ok: true, route, data: {} };
    },
    async stop() {}
  };

  const panelMod = await import(SIDECAR_MAIN_URL);
  const rt = await panelMod.bootNativeSidecarRuntime({
    testMode: true,
    stateDir,
    homeDir,
    platform: 'win32',
    forceStandalone: true,
    standalonePort: 0,
    skipAutoLauncherSync: true,
    enableLauncherUpgradeForTest: true,
    enableConversationProbeForTest: true,
    localApiConnectOptions: {
      env: {
        ANTIGRAVITY_LS_ADDRESS: `http://127.0.0.1:${lsPort}`,
        ANTIGRAVITY_CSRF_TOKEN: lsCsrf
      }
    },
    embeddedHost: mockEmbeddedHost,
    _resolveEffectiveProxyLaunchSpec: (opts) => {
      proxySpecCalls.push(opts);
      return { enabled: false, proxyUrl: '', redactedProxyUrl: '', chromiumBypass: '', envNoProxy: '' };
    },
    _configureDesktopLaunchEntries: (opts) => {
      configureCalls.push(opts);
      return { ok: true, skipped: true, configured: [], updated: [], readOnly: [] };
    },
    _relaunchDesktopHost: (opts) => {
      relaunchCalls.push(opts);
      return { ok: true, relaunched: true };
    },
    _tryHotDispose: async (opts) => {
      hotDisposeCalls.push(opts);
      return true;
    }
  });
  t.after(() => rt.shutdown({ disposeWindows: false }));

  assert.equal(configureCalls.length, 1);
  assert.equal(configureCalls[0].stateDir, path.resolve(stateDir));
  assert.equal(configureCalls[0].homeDir, homeDir);
  assert.equal(configureCalls[0].probeScriptPath, path.join(ROOT, 'lib', 'launch-proxy-probe.js'));
  assert.equal(fs.existsSync(configureCalls[0].probeScriptPath), true);

  const prevConvEnv = process.env.ANTIGRAVITY_CONVERSATION_ID;
  delete process.env.ANTIGRAVITY_CONVERSATION_ID;
  try {
    const snap = await rt.dispatchPanelApi('/api/snapshot', {});
    assert.equal(snap.ok, true);
    assert.equal(snap.conversationId, expectedConvId);
    assert.equal(scanCalls[0]?.id, expectedConvId);
  } finally {
    if (prevConvEnv !== undefined) process.env.ANTIGRAVITY_CONVERSATION_ID = prevConvEnv;
  }

  await rt.dispatchPanelApi('/api/configure-launcher', { cdpEnabled: true });
  const syncCall = configureCalls[configureCalls.length - 1];
  assert.equal(syncCall.stateDir, path.resolve(stateDir));
  assert.equal(syncCall.homeDir, homeDir);
  assert.equal(syncCall.probeScriptPath, path.join(ROOT, 'lib', 'launch-proxy-probe.js'));

  await rt.dispatchPanelApi('/api/relaunch', { cdpEnabled: true });
  assert.equal(relaunchCalls.length, 1);
  assert.equal(relaunchCalls[0].stateDir, path.resolve(stateDir));
  assert.equal(relaunchCalls[0].homeDir, homeDir);
  assert.equal(relaunchCalls[0].probeScriptPath, path.join(ROOT, 'lib', 'launch-proxy-probe.js'));
  assert.ok(proxySpecCalls.every((c) => c.stateDir === path.resolve(stateDir) && c.homeDir === homeDir));

  await rt.setNativeMountMode('sidecar-only');
  assert.equal(hotDisposeCalls.length, 1);
  assert.equal(hotDisposeCalls[0].stateDir, path.resolve(stateDir));
  assert.equal(hotDisposeCalls[0].homeDir, homeDir);
});

test('R34-03C: fetchGeminiResetStatusFallback 支持 meter-proxy 代理隧道并对失败做短 TTL 负缓存防抖', async (t) => {
  const panelMod = await import(SIDECAR_MAIN_URL);
  panelMod.clearGeminiResetStatusFallbackCache();
  t.after(() => panelMod.clearGeminiResetStatusFallbackCache());

  const stateDir = createTempDir(t, 'ag-r34-reset-proxy-state-');
  const homeDir = createTempDir(t, 'ag-r34-reset-proxy-home-');
  let nowMs = 1_760_100_000_000;
  let tunnelCalls = 0;
  let shouldFail = true;
  const capturedProxyOpts = [];

  const callFallback = (extra = {}) => panelMod.fetchGeminiResetStatusFallback({
    now: () => nowMs,
    cacheTtlMs: 300_000,
    negativeCacheTtlMs: 15_000,
    stateDir,
    homeDir,
    proxyRequestImpl: async (url, opts) => {
      tunnelCalls += 1;
      capturedProxyOpts.push({ url, opts });
      await new Promise((r) => setTimeout(r, 10));
      if (shouldFail) {
        return { status: 503, text: 'Service Unavailable' };
      }
      return {
        status: 200,
        json: {
          status: 'announced',
          active: true,
          announcements: [{ title: 'Quota Reset Ready', summary: 'Window refreshed' }]
        }
      };
    },
    ...extra
  });

  const [fail1, fail2] = await Promise.all([callFallback(), callFallback()]);
  assert.equal(tunnelCalls, 1);
  assert.equal(fail1.status, 'unavailable');
  assert.equal(fail1.source, 'sidecar_fallback_http_error');
  assert.equal(fail1.cached, false);
  assert.equal(fail2.cached, true);
  assert.equal(capturedProxyOpts[0].opts.stage, 'sidecar-gemini-reset-fallback');
  assert.equal(capturedProxyOpts[0].opts.homeDir, homeDir);
  assert.equal(capturedProxyOpts[0].opts.env.AG_METER_STATE_DIR, stateDir);

  nowMs += 5_000;
  const cachedNegative = await callFallback();
  assert.equal(tunnelCalls, 1);
  assert.equal(cachedNegative.cached, true);
  assert.equal(cachedNegative.status, 'unavailable');

  shouldFail = false;
  nowMs += 11_000;
  const recovered = await callFallback();
  assert.equal(tunnelCalls, 2);
  assert.equal(recovered.cached, false);
  assert.equal(recovered.active, true);
  assert.equal(recovered.title, 'Quota Reset Ready');

  nowMs += 60_000;
  const cachedPositive = await callFallback();
  assert.equal(tunnelCalls, 2);
  assert.equal(cachedPositive.cached, true);
  assert.equal(cachedPositive.title, 'Quota Reset Ready');

  panelMod.clearGeminiResetStatusFallbackCache();
  const upstreamResetServer = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({
      status: 'announced',
      active: true,
      announcements: [{ title: 'Proxied Announcement', summary: 'Delivered via local HTTP CONNECT proxy' }]
    }));
  });
  await new Promise((resolve) => upstreamResetServer.listen(0, '127.0.0.1', resolve));
  t.after(() => upstreamResetServer.close());
  const upstreamPort = upstreamResetServer.address().port;

  let proxyConnectCount = 0;
  const localHttpProxy = http.createServer((_req, res) => {
    res.writeHead(405);
    res.end();
  });
  localHttpProxy.on('connect', (_req, clientSocket, head) => {
    proxyConnectCount += 1;
    const upstreamSocket = net.connect(upstreamPort, '127.0.0.1', () => {
      clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head && head.length > 0) upstreamSocket.write(head);
      upstreamSocket.pipe(clientSocket);
      clientSocket.pipe(upstreamSocket);
    });
    upstreamSocket.on('error', () => clientSocket.destroy());
    clientSocket.on('error', () => upstreamSocket.destroy());
  });
  await new Promise((resolve) => localHttpProxy.listen(0, '127.0.0.1', resolve));
  t.after(() => localHttpProxy.close());
  const proxyPort = localHttpProxy.address().port;

  fs.writeFileSync(
    path.join(stateDir, 'modules.json'),
    JSON.stringify({
      modules: {
        proxy: {
          enabled: true,
          httpProxy: `http://127.0.0.1:${proxyPort}`,
          noProxy: 'localhost'
        }
      }
    }),
    'utf8'
  );

  const realTunnelRes = await panelMod.fetchGeminiResetStatusFallback({
    allowProxyTunnelInTest: true,
    url: `http://reset-feed.example.invalid:${upstreamPort}/latest.json`,
    stateDir,
    homeDir,
    timeoutMs: 3000
  });
  assert.equal(proxyConnectCount, 1);
  assert.equal(realTunnelRes.active, true);
  assert.equal(realTunnelRes.title, 'Proxied Announcement');
});

test('R34-04A & R34-04B: matchesNoProxy 支持 Windows 右通配符安全分段匹配，parseCidrEntry 支持 macOS 缩写 CIDR', () => {
  const winOverride = 'localhost;127.*;10.*;172.16.*;192.168.*;192.168.1.*;intranet.*';

  assert.equal(meterProxy.matchesNoProxy('192.168.0.1', winOverride), true);
  assert.equal(meterProxy.matchesNoProxy('192.168.255.254', winOverride), true);
  assert.equal(meterProxy.matchesNoProxy('::ffff:192.168.3.9', winOverride), true);
  assert.equal(meterProxy.matchesNoProxy('10.0.0.8', winOverride), true);
  assert.equal(meterProxy.matchesNoProxy('10.254.12.34', winOverride), true);
  assert.equal(meterProxy.matchesNoProxy('172.16.5.4', winOverride), true);
  assert.equal(meterProxy.matchesNoProxy('127.0.53.53', winOverride), true);
  assert.equal(meterProxy.matchesNoProxy('intranet.local', winOverride), true);
  assert.equal(meterProxy.matchesNoProxy('intranet.corp.lan', winOverride), true);

  assert.equal(meterProxy.matchesNoProxy('192.168.evil.com', winOverride), false);
  assert.equal(meterProxy.matchesNoProxy('10.attacker.org', winOverride), false);
  assert.equal(meterProxy.matchesNoProxy('172.16.phish.net', winOverride), false);
  assert.equal(meterProxy.matchesNoProxy('100.0.0.1', winOverride), false);
  assert.equal(meterProxy.matchesNoProxy('172.17.0.1', winOverride), false);
  assert.equal(meterProxy.matchesNoProxy('172.160.0.1', winOverride), false);
  assert.equal(meterProxy.matchesNoProxy('intranet-evil.com', winOverride), false);
  assert.equal(meterProxy.matchesNoProxy('192.168.10.1', '192.168.1.*'), false);
  assert.equal(meterProxy.matchesNoProxy('192.168.1.99', '192.168.*.*'), true);
  assert.equal(meterProxy.matchesNoProxy('192.168.1.99', '192.168.*.*.*'), false);

  const macLinkLocal = meterProxy.parseCidrEntry('169.254/16');
  assert.ok(macLinkLocal);
  assert.equal(macLinkLocal.version, 4);
  assert.equal(macLinkLocal.ip, '169.254.0.0');
  assert.equal(macLinkLocal.prefix, 16);
  assert.equal(macLinkLocal.cidr, '169.254.0.0/16');

  const shortClassA = meterProxy.parseCidrEntry('10/8');
  assert.equal(shortClassA?.cidr, '10.0.0.0/8');
  const shortClassB = meterProxy.parseCidrEntry('172.16/12');
  assert.equal(shortClassB?.cidr, '172.16.0.0/12');
  const shortClassC = meterProxy.parseCidrEntry('192.168.2/24');
  assert.equal(shortClassC?.cidr, '192.168.2.0/24');

  assert.equal(meterProxy.parseCidrEntry('999.254/16'), null);
  assert.equal(meterProxy.parseCidrEntry('169.254/33'), null);
  assert.equal(meterProxy.parseCidrEntry('example.com/16'), null);

  assert.equal(meterProxy.matchesNoProxy('169.254.169.254', '*.local,169.254/16'), true);
  assert.equal(meterProxy.matchesNoProxy('::ffff:169.254.1.2', '169.254/16'), true);
  assert.equal(meterProxy.matchesNoProxy('169.255.0.1', '169.254/16'), false);
  assert.equal(meterProxy.matchesNoProxy('10.88.1.2', '10/8'), true);
});

test('R34-04C: requestViaElectronNet 在超时、信号中止、请求报错与响应流销毁时成对解绑 reqStream 的 data/end/error 监听器', async () => {
  function createControllableElectronNet(onRequest) {
    return {
      request() {
        const req = new EventEmitter();
        req.setHeader = () => {};
        req.write = () => true;
        req.end = () => {};
        req.abort = () => { req.aborted = true; };
        if (typeof onRequest === 'function') onRequest(req);
        return req;
      }
    };
  }

  function createMockReqStream() {
    const stream = new EventEmitter();
    stream.pause = () => { stream.paused = true; };
    stream.resume = () => { stream.paused = false; };
    return stream;
  }

  function assertZeroReqStreamListeners(stream) {
    assert.equal(stream.listenerCount('data'), 0);
    assert.equal(stream.listenerCount('end'), 0);
    assert.equal(stream.listenerCount('error'), 0);
  }

  const timeoutStream = createMockReqStream();
  await assert.rejects(
    () => meterProxy.requestViaElectronNet('https://stream-test.invalid/upload', {
      method: 'POST',
      timeoutMs: 25,
      reqStream: timeoutStream,
      _electronNet: createControllableElectronNet()
    }),
    (err) => err && err.code === 'ETIMEDOUT'
  );
  assertZeroReqStreamListeners(timeoutStream);

  const abortStream = createMockReqStream();
  const ac = new AbortController();
  const abortPromise = meterProxy.requestViaElectronNet('https://stream-test.invalid/upload', {
    method: 'POST',
    timeoutMs: 5000,
    signal: ac.signal,
    reqStream: abortStream,
    _electronNet: createControllableElectronNet(() => {
      setImmediate(() => {
        assert.equal(abortStream.listenerCount('data'), 1);
        assert.equal(abortStream.listenerCount('end'), 1);
        assert.equal(abortStream.listenerCount('error'), 1);
        ac.abort();
      });
    })
  });
  await assert.rejects(() => abortPromise, (err) => err && err.code === 'ABORT_ERR');
  assertZeroReqStreamListeners(abortStream);

  const errStream = createMockReqStream();
  await assert.rejects(
    () => meterProxy.requestViaElectronNet('https://stream-test.invalid/upload', {
      method: 'POST',
      timeoutMs: 5000,
      reqStream: errStream,
      _electronNet: createControllableElectronNet((eReq) => {
        setImmediate(() => eReq.emit('error', Object.assign(new Error('net_reset'), { code: 'ECONNRESET' })));
      })
    }),
    (err) => err && err.code === 'ECONNRESET'
  );
  assertZeroReqStreamListeners(errStream);

  const destroyStream = createMockReqStream();
  const pass = await meterProxy.requestViaElectronNet('https://stream-test.invalid/duplex', {
    method: 'POST',
    timeoutMs: 5000,
    reqStream: destroyStream,
    _electronNet: createControllableElectronNet((eReq) => {
      setImmediate(() => {
        const eRes = new EventEmitter();
        eRes.statusCode = 200;
        eRes.headers = {};
        eReq.emit('response', eRes);
      });
    })
  });
  assert.equal(destroyStream.listenerCount('data'), 1);
  pass.destroy();
  assertZeroReqStreamListeners(destroyStream);
});
