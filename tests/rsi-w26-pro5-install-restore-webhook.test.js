'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('http');
const net = require('net');
const crypto = require('node:crypto');

const { builtinAsar, computeAsarTargetKey } = require('../lib/asar-engine');
const { TAGS } = require('../lib/modular-installer');
const installMod = require('../lib/install');
const restoreMod = require('../lib/restore');
const webhook = require('../lib/meter-webhook');

const REPO_ROOT = path.resolve(__dirname, '..');

function makeTempDir(t, prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function flipWindowsDriveLetterCase(targetPath) {
  const resolved = path.resolve(targetPath);
  if (process.platform !== 'win32' || !/^[A-Za-z]:/.test(resolved)) {
    return resolved;
  }
  const drive = resolved[0];
  const flipped = drive === drive.toUpperCase() ? drive.toLowerCase() : drive.toUpperCase();
  return flipped + resolved.slice(1);
}

async function buildHostAsarFixture(destAsar, { version = '2.43.1', patched = false } = {}) {
  const srcDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w26-pro5-asar-'));
  try {
    fs.mkdirSync(path.join(srcDir, 'dist'), { recursive: true });
    fs.writeFileSync(
      path.join(srcDir, 'package.json'),
      JSON.stringify({ name: 'antigravity', version }, null, 2),
      'utf8'
    );
    const utilsBody = patched
      ? [
          '"use strict";',
          'function setupNodeWrapper(env) {',
          '  return env;',
          '}',
          'function createWindow(url, storageManager, options) {',
          '  void win.loadURL(url);',
          '}',
          TAGS.METER_UTILS_START,
          'function installContextMeter() { return true; }',
          TAGS.METER_UTILS_END,
          'module.exports = { setupNodeWrapper, createWindow };'
        ].join('\n')
      : [
          '"use strict";',
          'function setupNodeWrapper(env) {',
          '  return env;',
          '}',
          'function createWindow(url, storageManager, options) {',
          '  void win.loadURL(url);',
          '}',
          'module.exports = { setupNodeWrapper, createWindow };'
        ].join('\n');
    fs.writeFileSync(path.join(srcDir, 'dist', 'utils.js'), utilsBody, 'utf8');
    fs.writeFileSync(path.join(srcDir, 'dist', 'preload.js'), '"use strict";\n', 'utf8');
    await builtinAsar.createPackageWithOptions(srcDir, destAsar, {});
  } finally {
    fs.rmSync(srcDir, { recursive: true, force: true });
  }
}

function startLocalHttpServer(host, handler) {
  const received = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const rawBody = Buffer.concat(chunks).toString('utf8');
      let jsonBody = null;
      try { jsonBody = JSON.parse(rawBody); } catch { }
      const rec = {
        method: req.method,
        url: req.url,
        headers: req.headers,
        rawBody,
        jsonBody
      };
      received.push(rec);
      if (typeof handler === 'function') {
        handler(rec, res);
      } else {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{"ok":true}');
      }
    });
  });
  return new Promise((resolve, reject) => {
    server.listen(0, host, () => {
      const addr = server.address();
      const urlHost = host === '::1' ? '[::1]' : host;
      resolve({
        server,
        port: addr.port,
        baseUrl: `http://${urlHost}:${addr.port}`,
        received,
        close: () => new Promise((r) => server.close(() => r()))
      });
    });
    server.once('error', reject);
  });
}

test('R26-10A: install forwards isolated stateDir, homeDir, pluginDir and appDataDir into tryHotInjectDetailed', async (t) => {
  const root = makeTempDir(t, 'ag-r2610-install-fwd-');
  const stateDir = path.join(root, 'state');
  const homeDir = path.join(root, 'home');
  const pluginDir = path.join(root, 'plugin');
  const appDataDir = path.join(root, 'appdata');
  const targetAsar = path.join(root, 'host', 'resources', 'app.asar');
  fs.mkdirSync(stateDir, { recursive: true });
  fs.mkdirSync(homeDir, { recursive: true });
  fs.mkdirSync(pluginDir, { recursive: true });
  fs.mkdirSync(appDataDir, { recursive: true });
  fs.mkdirSync(path.dirname(targetAsar), { recursive: true });

  await buildHostAsarFixture(targetAsar, { version: '2.43.1', patched: false });

  let capturedHotOpts = null;
  const res = await installMod.install({
    path: targetAsar,
    stateDir,
    homeDir,
    pluginDir,
    appDataDir,
    skipGuardRefresh: true,
    skipPluginRegistration: true,
    skipMacResign: true,
    silent: true,
    _tryHotInjectDetailed: async (hotOpts) => {
      capturedHotOpts = hotOpts;
      return { ok: true, reason: null, windowCount: 1, injectedCount: 1, windows: [] };
    }
  });

  assert.equal(res.liveInjected, true);
  assert.ok(capturedHotOpts);
  assert.equal(path.resolve(capturedHotOpts.stateDir), path.resolve(stateDir));
  assert.equal(path.resolve(capturedHotOpts.homeDir), path.resolve(homeDir));
  assert.equal(path.resolve(capturedHotOpts.pluginDir), path.resolve(pluginDir));
  assert.equal(path.resolve(capturedHotOpts.appDataDir), path.resolve(appDataDir));
});

test('R26-10B: tryHotInjectDetailed isolates homeDir config and handles truncated .live-session.json without crashing', async (t) => {
  const root = makeTempDir(t, 'ag-r2610-live-json-');
  const stateDir = path.join(root, 'state');
  const homeDir = path.join(root, 'home');
  const appDataDir = path.join(root, 'appdata');
  const geminiCfgDir = path.join(homeDir, '.gemini', 'config');
  fs.mkdirSync(stateDir, { recursive: true });
  fs.mkdirSync(geminiCfgDir, { recursive: true });
  fs.mkdirSync(appDataDir, { recursive: true });

  fs.writeFileSync(path.join(stateDir, '.live-session.json'), '{"port": 18888, "token": "half-written', 'utf8');
  fs.writeFileSync(
    path.join(geminiCfgDir, 'config.json'),
    JSON.stringify({ plugins: { 'context-viewer': { enabled: false } } }, null, 2),
    'utf8'
  );

  assert.equal(installMod.readLiveSessionJsonSafe(path.join(stateDir, '.live-session.json')), null);

  const evaluated = [];
  const report = await installMod.tryHotInjectDetailed({
    stateDir,
    homeDir,
    appDataDir,
    bundleDir: REPO_ROOT,
    targetPages: [{
      id: 'page-r2610-b',
      url: 'http://127.0.0.1:54981/',
      title: 'Antigravity',
      webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/r2610'
    }],
    _createCdpClient: async () => ({
      evaluate: async (expr) => {
        evaluated.push(expr);
        return { result: { value: { rendererVersion: '1.1.53', backendSource: 'disk', backendVersion: '1.1.53' } } };
      },
      evaluateValue: async () => false,
      call: async () => ({ identifier: 'script-1' }),
      close: () => {}
    })
  });

  assert.equal(report.ok, true, `unexpected failure: ${JSON.stringify(report)}`);
  const pluginStateExpr = evaluated.find((e) => e.startsWith('window.__AGContextMeterOfficialPluginState='));
  assert.ok(pluginStateExpr);
  const injectedState = JSON.parse(pluginStateExpr.slice('window.__AGContextMeterOfficialPluginState='.length));
  assert.equal(injectedState.enabled, false);
  assert.equal(path.resolve(injectedState.configPath), path.resolve(path.join(geminiCfgDir, 'config.json')));
  assert.equal(fs.existsSync(path.join(stateDir, '.new-doc-script-ids.json')), true);
});

test('R26-10C: restore forwards isolated stateDir, homeDir and pluginDir across all tryHotDispose call paths', async (t) => {
  const root = makeTempDir(t, 'ag-r2610-restore-fwd-');
  const stateDir = path.join(root, 'state');
  const homeDir = path.join(root, 'home');
  const pluginDir = path.join(root, 'plugin');
  const appDataDir = path.join(root, 'appdata');
  const backupDir = path.join(stateDir, 'backups');
  const targetAsar = path.join(root, 'host', 'resources', 'app.asar');
  const backupAsar = path.join(backupDir, 'app-2.43.1-base.asar');
  fs.mkdirSync(backupDir, { recursive: true });
  fs.mkdirSync(homeDir, { recursive: true });
  fs.mkdirSync(pluginDir, { recursive: true });
  fs.mkdirSync(appDataDir, { recursive: true });
  fs.mkdirSync(path.dirname(targetAsar), { recursive: true });

  await buildHostAsarFixture(backupAsar, { version: '2.43.1', patched: false });
  await buildHostAsarFixture(targetAsar, { version: '2.43.1', patched: true });
  const origSha = sha256File(backupAsar);
  const patchedSha = sha256File(targetAsar);
  const targetKey = computeAsarTargetKey(targetAsar);

  const writeManifest = () => {
    fs.writeFileSync(path.join(stateDir, 'installation.json'), JSON.stringify({
      version: '2.43.1',
      installed: targetAsar,
      backup: backupAsar,
      originalSha256: origSha,
      patchedSha256: patchedSha,
      backupsByVersion: { '2.43.1': { backup: backupAsar, sha256: origSha } },
      targets: {
        [targetKey]: {
          targetKey,
          installed: targetAsar,
          version: '2.43.1',
          backup: backupAsar,
          originalSha256: origSha,
          patchedSha256: patchedSha,
          backupsByVersion: { '2.43.1': { backup: backupAsar, sha256: origSha } }
        }
      }
    }, null, 2), 'utf8');
  };

  writeManifest();
  const capturedCalls = [];
  const resDirect = await restoreMod.restore({
    path: targetAsar,
    stateDir,
    homeDir,
    pluginDir,
    appDataDir,
    skipPluginUnregistration: true,
    skipMacResign: true,
    _tryHotDispose: async (opts) => {
      capturedCalls.push({ kind: 'direct', opts });
      return true;
    }
  });
  assert.equal(resDirect.restoredSha256, origSha);

  const resAlreadyRestored = await restoreMod.restore({
    path: targetAsar,
    stateDir,
    homeDir,
    pluginDir,
    appDataDir,
    skipPluginUnregistration: true,
    skipMacResign: true,
    _tryHotDispose: async (opts) => {
      capturedCalls.push({ kind: 'already_restored', opts });
      return true;
    }
  });
  assert.equal(resAlreadyRestored.alreadyRestored, true);

  await buildHostAsarFixture(targetAsar, { version: '2.43.1', patched: true });
  writeManifest();
  const idStorePath = path.join(stateDir, '.new-doc-script-ids.json');
  fs.writeFileSync(idStorePath, JSON.stringify({ 'page-r2610-c': ['id-42'] }), 'utf8');
  const removedScriptIds = [];
  const resInPlace = await restoreMod.restore({
    path: targetAsar,
    stateDir,
    homeDir,
    pluginDir,
    appDataDir,
    inPlace: true,
    skipPluginUnregistration: true,
    skipMacResign: true,
    hotDisposeOptions: {
      targetPages: [{
        id: 'page-r2610-c',
        url: 'http://127.0.0.1:54981/',
        webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/c'
      }],
      _createCdpClient: async () => ({
        evaluate: async () => ({ result: { value: [] } }),
        call: async (method, params) => {
          if (method === 'Page.removeScriptToEvaluateOnNewDocument') {
            removedScriptIds.push(params.identifier);
          }
          return {};
        },
        close: () => {}
      })
    }
  });
  assert.equal(resInPlace.inPlaceCleaned, true);
  assert.equal(resInPlace.hotDisposed, true);
  assert.deepEqual(removedScriptIds, ['id-42']);
  assert.equal(fs.existsSync(idStorePath), false);

  assert.equal(capturedCalls.length, 2);
  for (const call of capturedCalls) {
    assert.equal(path.resolve(call.opts.stateDir), path.resolve(stateDir));
    assert.equal(path.resolve(call.opts.homeDir), path.resolve(homeDir));
    assert.equal(path.resolve(call.opts.pluginDir), path.resolve(pluginDir));
    assert.equal(path.resolve(call.opts.appDataDir), path.resolve(appDataDir));
  }

  const restoreSrc = fs.readFileSync(path.join(REPO_ROOT, 'lib', 'restore.js'), 'utf8');
  assert.equal(/\btryHotDispose\s*\(\s*\)/.test(restoreSrc), false);
  assert.ok(restoreSrc.includes('function renameAsarWithTransientRetrySync('));
  const installSrc = fs.readFileSync(path.join(REPO_ROOT, 'lib', 'install.js'), 'utf8');
  assert.ok(installSrc.includes("process.env.AG_HOST_GUARD_DISABLED === '1'"));
});

test('R26-10D: install preserves backupsByVersion when target path differs by Windows drive letter case or slashes', async (t) => {
  const root = makeTempDir(t, 'ag-r2610-drivecase-');
  const stateDir = path.join(root, 'state');
  const homeDir = path.join(root, 'home');
  const targetAsar = path.join(root, 'host', 'resources', 'app.asar');
  const legacyBackup = path.join(stateDir, 'backups', 'app-2.42.0-legacy-base.asar');
  fs.mkdirSync(path.dirname(legacyBackup), { recursive: true });
  fs.mkdirSync(homeDir, { recursive: true });
  fs.mkdirSync(path.dirname(targetAsar), { recursive: true });

  await buildHostAsarFixture(legacyBackup, { version: '2.42.0', patched: false });
  await buildHostAsarFixture(targetAsar, { version: '2.43.1', patched: false });
  const legacySha = sha256File(legacyBackup);
  const flippedInstalledPath = flipWindowsDriveLetterCase(targetAsar).replace(/\\/g, '/');

  fs.writeFileSync(path.join(stateDir, 'installation.json'), JSON.stringify({
    meterVersion: '1.1.52',
    version: '2.42.0',
    installed: flippedInstalledPath,
    backup: legacyBackup,
    originalSha256: legacySha,
    backupsByVersion: {
      '2.42.0': {
        backup: legacyBackup,
        sha256: legacySha,
        recordedAt: '2026-12-01T00:00:00.000Z'
      }
    }
  }, null, 2), 'utf8');

  const res = await installMod.install({
    path: targetAsar,
    stateDir,
    homeDir,
    noHotInject: true,
    skipGuardRefresh: true,
    skipPluginRegistration: true,
    skipMacResign: true,
    silent: true
  });

  assert.ok(res.backupsByVersion['2.42.0'], 'historical 2.42.0 backup must be preserved');
  assert.equal(res.backupsByVersion['2.42.0'].backup, legacyBackup);
  assert.equal(res.backupsByVersion['2.42.0'].sha256, legacySha);
  assert.ok(res.backupsByVersion['2.43.1'], 'new 2.43.1 backup must be recorded');
});

test('R26-10E: postLiveHttpJson and probeBlocked resolve IPv6 [::1] loopback host from session origin', async (t) => {
  assert.equal(installMod.resolveLoopbackHostFromOrigin('http://[::1]:41234'), '::1');
  assert.equal(installMod.resolveLoopbackHostFromOrigin('https://[::1]:41234/path'), '::1');
  assert.equal(installMod.resolveLoopbackHostFromOrigin('http://127.0.0.1:41234'), '127.0.0.1');
  assert.equal(installMod.resolveLoopbackHostFromOrigin('http://localhost:41234'), '127.0.0.1');

  const localSrv = await startLocalHttpServer('127.0.0.1', (rec, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      ok: true,
      backendVersion: '1.1.53',
      receivedOrigin: rec.headers.origin || null,
      receivedHost: rec.headers.host || null,
      route: rec.url
    }));
  });
  t.after(() => localSrv.close());

  const ipv6Origin = `http://[::1]:${localSrv.port}`;
  const observedReqOpts = [];
  const origHttpRequest = http.request;
  http.request = function patchedHttpRequest(reqOpts, cb) {
    observedReqOpts.push(reqOpts);
    if (reqOpts && reqOpts.hostname === '::1') {
      const redirectedOpts = {
        ...reqOpts,
        hostname: '127.0.0.1',
        headers: {
          ...(reqOpts.headers || {}),
          Host: `[::1]:${localSrv.port}`
        },
        createConnection: () => net.connect(localSrv.port, '127.0.0.1')
      };
      return origHttpRequest.call(this, redirectedOpts, cb);
    }
    return origHttpRequest.call(this, reqOpts, cb);
  };
  let postRes;
  try {
    postRes = await installMod.postLiveHttpJson(
      localSrv.port,
      'ipv6-token',
      '/runtime-info',
      ipv6Origin,
      { probe: true },
      2500
    );
  } finally {
    http.request = origHttpRequest;
  }

  assert.equal(observedReqOpts.length, 1);
  assert.equal(observedReqOpts[0].port, localSrv.port);
  assert.equal(observedReqOpts[0].hostname, '::1');
  assert.equal(typeof observedReqOpts[0].createConnection, 'function');
  const observedCreateConnArgs = [];
  const origNetConnect = net.connect;
  net.connect = function spyNetConnect(portArg, hostArg) {
    observedCreateConnArgs.push({ port: portArg, host: hostArg });
    return null;
  };
  try {
    observedReqOpts[0].createConnection();
  } finally {
    net.connect = origNetConnect;
  }
  assert.deepEqual(observedCreateConnArgs, [{ port: localSrv.port, host: '::1' }]);
  assert.equal(postRes.ok, true);
  assert.equal(postRes.statusCode, 200);
  assert.equal(postRes.receivedOrigin, ipv6Origin);
  assert.equal(postRes.receivedHost, `[::1]:${localSrv.port}`);

  const root = makeTempDir(t, 'ag-r2610-ipv6-probe-');
  const stateDir = path.join(root, 'state');
  const homeDir = path.join(root, 'home');
  const appDataDir = path.join(root, 'appdata');
  fs.mkdirSync(stateDir, { recursive: true });
  fs.mkdirSync(homeDir, { recursive: true });
  fs.mkdirSync(appDataDir, { recursive: true });

  const probeExprs = [];
  const report = await installMod.tryHotInjectDetailed({
    stateDir,
    homeDir,
    appDataDir,
    bundleDir: REPO_ROOT,
    liveInfo: {
      port: localSrv.port,
      token: 'ipv6-token',
      origin: ipv6Origin,
      origins: [ipv6Origin],
      version: '1.1.53',
      backendSource: 'live-host'
    },
    liveVerified: true,
    targetPages: [{
      id: 'page-ipv6',
      url: `${ipv6Origin}/`,
      title: 'Antigravity',
      webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/ipv6'
    }],
    _createCdpClient: async () => ({
      evaluate: async () => ({ result: { value: { rendererVersion: '1.1.53', backendSource: 'live-host', backendVersion: '1.1.53' } } }),
      evaluateValue: async (expr) => {
        probeExprs.push(expr);
        return false;
      },
      call: async () => ({ identifier: 'script-ipv6' }),
      close: () => {}
    })
  });

  assert.equal(report.ok, true);
  assert.equal(probeExprs.length, 1);
  assert.ok(probeExprs[0].includes(`http://[::1]:${localSrv.port}/runtime-info`));
});

test('R26-11A: sendWebhookNotification hashes raw email before masking so same-prefix accounts never collide in cooldown or dedupe', async (t) => {
  webhook.resetWebhookCooldownForTest();
  t.after(() => webhook.resetWebhookCooldownForTest());

  const srv = await startLocalHttpServer('127.0.0.1');
  t.after(() => srv.close());

  const fpA = webhook.hashWebhookAccountKey('elvis.alpha@gmail.com');
  const fpB = webhook.hashWebhookAccountKey('elvis.beta@gmail.com');
  const fpAUpper = webhook.hashWebhookAccountKey('  ELVIS.ALPHA@GMAIL.COM  ');
  assert.notEqual(fpA, fpB);
  assert.equal(fpA, fpAUpper);
  assert.equal(fpA.includes('elvis'), false);
  assert.match(fpA, /^acct:[0-9a-f]{16}$/);

  const cfg = {
    enabled: true,
    provider: 'generic',
    url: `${srv.baseUrl}/hook`,
    events: { quotaLow: true, switchSucceeded: true, switchFailed: true }
  };
  const nowMs = 1766000000000;

  const q1 = await webhook.sendWebhookNotification(cfg, {
    event: 'quota_low',
    fromAccount: 'elvis.alpha@gmail.com',
    poolKey: 'shared_gemini_main:5h',
    poolLabel: 'Gemini 5H',
    remainingPct: 8,
    nowMs
  }, { maxRetries: 0 });
  assert.equal(q1.ok, true);
  assert.equal(q1.skipped, false);

  const q2 = await webhook.sendWebhookNotification(cfg, {
    event: 'quota_low',
    fromAccount: 'elvis.beta@gmail.com',
    poolKey: 'shared_gemini_main:5h',
    poolLabel: 'Gemini 5H',
    remainingPct: 8,
    nowMs: nowMs + 1000
  }, { maxRetries: 0 });
  assert.equal(q2.ok, true);
  assert.equal(q2.skipped, false);

  const q1Repeat = await webhook.sendWebhookNotification(cfg, {
    event: 'quota_low',
    fromAccount: 'ELVIS.ALPHA@gmail.com',
    poolKey: 'shared_gemini_main:5h',
    poolLabel: 'Gemini 5H',
    remainingPct: 8,
    nowMs: nowMs + 2000
  }, { maxRetries: 0 });
  assert.equal(q1Repeat.ok, true);
  assert.equal(q1Repeat.skipped, true);
  assert.equal(q1Repeat.reason, 'quota_low_cooldown');

  const sf1 = await webhook.sendWebhookNotification(cfg, {
    event: 'switch_failed',
    fromAccount: 'elvis.alpha@gmail.com',
    poolKey: 'shared_3p_pool:5h',
    poolLabel: 'Claude 5H',
    reason: 'quota_exhausted',
    nowMs: nowMs + 3000
  }, { maxRetries: 0 });
  assert.equal(sf1.ok, true);
  assert.equal(sf1.skipped, false);

  const sf2 = await webhook.sendWebhookNotification(cfg, {
    event: 'switch_failed',
    fromAccount: 'elvis.beta@gmail.com',
    poolKey: 'shared_3p_pool:5h',
    poolLabel: 'Claude 5H',
    reason: 'quota_exhausted',
    nowMs: nowMs + 3500
  }, { maxRetries: 0 });
  assert.equal(sf2.ok, true);
  assert.equal(sf2.skipped, false);

  const sf1Dup = await webhook.sendWebhookNotification(cfg, {
    event: 'switch_failed',
    fromAccount: 'elvis.alpha@gmail.com',
    poolKey: 'shared_3p_pool:5h',
    poolLabel: 'Claude 5H',
    reason: 'quota_exhausted',
    nowMs: nowMs + 4000
  }, { maxRetries: 0 });
  assert.equal(sf1Dup.ok, true);
  assert.equal(sf1Dup.skipped, true);
  assert.equal(sf1Dup.reason, 'alert_deduped');

  assert.equal(srv.received.length, 4);
  for (const rec of srv.received) {
    assert.equal(rec.rawBody.includes('elvis.alpha'), false);
    assert.equal(rec.rawBody.includes('elvis.beta'), false);
    assert.equal(rec.jsonBody.fromAccount, 'el***@gmail.com');
  }
});

test('R26-11B: buildWebhookAlertDedupeKey and sendWebhookNotification separate query tokens and telegramChatId without leaking secrets', async (t) => {
  webhook.resetWebhookCooldownForTest();
  t.after(() => webhook.resetWebhookCooldownForTest());

  const keyWecomA = webhook.buildWebhookAlertDedupeKey({
    provider: 'wecom',
    urlObj: new URL('https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=wecom-secret-group-A'),
    event: 'switch_failed',
    fromAccount: 'acct:0123456789abcdef',
    poolKey: 'p1',
    reason: 'err'
  });
  const keyWecomB = webhook.buildWebhookAlertDedupeKey({
    provider: 'wecom',
    urlObj: new URL('https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=wecom-secret-group-B'),
    event: 'switch_failed',
    fromAccount: 'acct:0123456789abcdef',
    poolKey: 'p1',
    reason: 'err'
  });
  assert.notEqual(keyWecomA, keyWecomB);
  assert.equal(keyWecomA.includes('wecom-secret-group-A'), false);
  assert.equal(keyWecomB.includes('wecom-secret-group-B'), false);

  const keyDingA = webhook.buildWebhookAlertDedupeKey({
    provider: 'generic',
    urlObj: new URL('https://oapi.dingtalk.com/robot/send?access_token=ding-token-1'),
    event: 'switch_failed',
    fromAccount: 'acct:0123456789abcdef',
    poolKey: 'p1',
    reason: 'err'
  });
  const keyDingB = webhook.buildWebhookAlertDedupeKey({
    provider: 'generic',
    urlObj: new URL('https://oapi.dingtalk.com/robot/send?access_token=ding-token-2'),
    event: 'switch_failed',
    fromAccount: 'acct:0123456789abcdef',
    poolKey: 'p1',
    reason: 'err'
  });
  assert.notEqual(keyDingA, keyDingB);
  assert.equal(keyDingA.includes('ding-token-1'), false);

  const keyTgA = webhook.buildWebhookAlertDedupeKey({
    provider: 'telegram',
    urlObj: new URL('https://api.telegram.org/bot123456:TOKEN/sendMessage'),
    event: 'switch_failed',
    fromAccount: 'acct:0123456789abcdef',
    poolKey: 'p1',
    reason: 'err',
    telegramChatId: '-100111111'
  });
  const keyTgB = webhook.buildWebhookAlertDedupeKey({
    provider: 'telegram',
    urlObj: new URL('https://api.telegram.org/bot123456:TOKEN/sendMessage'),
    event: 'switch_failed',
    fromAccount: 'acct:0123456789abcdef',
    poolKey: 'p1',
    reason: 'err',
    telegramChatId: '-100222222'
  });
  assert.notEqual(keyTgA, keyTgB);
  assert.equal(keyTgA.includes('-100111111'), false);
  assert.equal(keyTgB.includes('-100222222'), false);

  const srv = await startLocalHttpServer('127.0.0.1');
  t.after(() => srv.close());
  const nowMs = 1766001000000;
  const ev = {
    event: 'switch_failed',
    fromAccount: 'elvis.ops@gmail.com',
    poolKey: 'shared_gemini_main:5h',
    poolLabel: 'Gemini 5H',
    reason: 'network_timeout',
    nowMs
  };

  const [wecomResA, wecomResB] = await Promise.all([
    webhook.sendWebhookNotification({
      enabled: true,
      provider: 'wecom',
      url: `${srv.baseUrl}/cgi-bin/webhook/send?key=group-A-secret`,
      events: { switchFailed: true }
    }, ev, { maxRetries: 0 }),
    webhook.sendWebhookNotification({
      enabled: true,
      provider: 'wecom',
      url: `${srv.baseUrl}/cgi-bin/webhook/send?key=group-B-secret`,
      events: { switchFailed: true }
    }, ev, { maxRetries: 0 })
  ]);
  assert.equal(wecomResA.ok, true);
  assert.equal(wecomResA.skipped, false);
  assert.equal(wecomResB.ok, true);
  assert.equal(wecomResB.skipped, false);

  const wecomDupA = await webhook.sendWebhookNotification({
    enabled: true,
    provider: 'wecom',
    url: `${srv.baseUrl}/cgi-bin/webhook/send?key=group-A-secret`,
    events: { switchFailed: true }
  }, { ...ev, nowMs: nowMs + 1000 }, { maxRetries: 0 });
  assert.equal(wecomDupA.ok, true);
  assert.equal(wecomDupA.skipped, true);
  assert.equal(wecomDupA.reason, 'alert_deduped');

  const [tgResA, tgResB] = await Promise.all([
    webhook.sendWebhookNotification({
      enabled: true,
      provider: 'telegram',
      url: `${srv.baseUrl}/bot999:SECRET/sendMessage`,
      telegramChatId: '-100111111',
      events: { switchFailed: true }
    }, ev, { maxRetries: 0 }),
    webhook.sendWebhookNotification({
      enabled: true,
      provider: 'telegram',
      url: `${srv.baseUrl}/bot999:SECRET/sendMessage`,
      telegramChatId: '-100222222',
      events: { switchFailed: true }
    }, ev, { maxRetries: 0 })
  ]);
  assert.equal(tgResA.ok, true);
  assert.equal(tgResA.skipped, false);
  assert.equal(tgResB.ok, true);
  assert.equal(tgResB.skipped, false);

  const tgDupB = await webhook.sendWebhookNotification({
    enabled: true,
    provider: 'telegram',
    url: `${srv.baseUrl}/bot999:SECRET/sendMessage`,
    telegramChatId: '-100222222',
    events: { switchFailed: true }
  }, { ...ev, nowMs: nowMs + 1500 }, { maxRetries: 0 });
  assert.equal(tgDupB.ok, true);
  assert.equal(tgDupB.skipped, true);
  assert.equal(tgDupB.reason, 'alert_deduped');

  assert.equal(srv.received.length, 4);
});
