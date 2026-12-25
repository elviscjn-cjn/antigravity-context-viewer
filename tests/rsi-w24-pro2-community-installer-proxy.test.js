'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');
const crypto = require('node:crypto');

const communitySubmit = require('../lib/meter-community-submit');
const nativeInstaller = require('../lib/native-plugin-installer');
const hostGuard = require('../lib/host-guard');
const meterProxy = require('../lib/meter-proxy');

const SAMPLE_PNG_BASE64 = Buffer.from([
  0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A,
  0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1F, 0x15, 0xC4,
  0x89, 0x00, 0x00, 0x00, 0x0A, 0x49, 0x44, 0x41,
  0x54, 0x78, 0x9C, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0D, 0x0A, 0x2D, 0xB4, 0x00,
  0x00, 0x00, 0x00, 0x49, 0x45, 0x4E, 0x44, 0xAE,
  0x42, 0x60, 0x82
]).toString('base64');

function createTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('R24-03-A: uploadCommunityImage serializes concurrent uploads per login/repoName without 409 conflict', async (t) => {
  communitySubmit.clearCommunityImageUploadCache();
  t.after(() => communitySubmit.clearCommunityImageUploadCache());

  let activePutCount = 0;
  let maxConcurrentPuts = 0;
  let putSequence = 0;
  const completedPaths = [];

  const mockFetch = async (url, init = {}) => {
    const method = String(init.method || 'GET').toUpperCase();
    const urlStr = String(url);

    if (method === 'GET' && urlStr.endsWith('/user')) {
      return {
        ok: true,
        status: 200,
        headers: new Map(),
        text: async () => JSON.stringify({ login: 'serial-uploader' })
      };
    }

    if (method === 'GET' && urlStr.includes('/repos/serial-uploader/acv-community-assets') && !urlStr.includes('/contents/')) {
      return {
        ok: true,
        status: 200,
        headers: new Map(),
        text: async () => JSON.stringify({ private: false, default_branch: 'main' })
      };
    }

    if (method === 'PUT' && urlStr.includes('/contents/')) {
      activePutCount += 1;
      if (activePutCount > maxConcurrentPuts) maxConcurrentPuts = activePutCount;
      const overlapped = activePutCount > 1;
      await new Promise((r) => setTimeout(r, 18));
      activePutCount -= 1;

      if (overlapped) {
        return {
          ok: false,
          status: 409,
          headers: new Map(),
          text: async () => JSON.stringify({ message: 'is at old commit but expected latest head' })
        };
      }
      putSequence += 1;
      const objPath = urlStr.split('/contents/')[1];
      completedPaths.push(objPath);
      return {
        ok: true,
        status: 201,
        headers: new Map(),
        text: async () => JSON.stringify({
          content: {
            download_url: `https://raw.githubusercontent.com/serial-uploader/acv-community-assets/main/${objPath}`
          }
        })
      };
    }

    throw new Error(`Unexpected request: ${method} ${urlStr}`);
  };

  const commonOpts = {
    apiBaseUrl: 'https://api.github.com',
    useProxy: false,
    fetchImpl: mockFetch,
    githubToken: 'gho_serial_queue_test_token_123456',
    conflictRetryDelaysMs: [5, 10, 15]
  };

  const results = await Promise.all(
    [1, 2, 3, 4].map((idx) => communitySubmit.uploadCommunityImage(
      { dataBase64: SAMPLE_PNG_BASE64, fileName: `shot-${idx}.png` },
      commonOpts
    ))
  );

  assert.equal(maxConcurrentPuts, 1);
  assert.equal(putSequence, 4);
  assert.equal(completedPaths.length, 4);
  for (const res of results) {
    assert.equal(res.ok, true);
    assert.equal(res.repo, 'serial-uploader/acv-community-assets');
    assert.match(res.url, /^https:\/\/raw\.githubusercontent\.com\/serial-uploader\/acv-community-assets\/main\/uploads\//);
  }
});

test('R24-03-B: uploadCommunityImage retries HTTP 409 with backoff and fresh object path until success', async (t) => {
  communitySubmit.clearCommunityImageUploadCache();
  t.after(() => communitySubmit.clearCommunityImageUploadCache());

  const attemptedPaths = [];
  let putAttempt = 0;

  const mockFetch = async (url, init = {}) => {
    const method = String(init.method || 'GET').toUpperCase();
    const urlStr = String(url);

    if (method === 'GET' && urlStr.endsWith('/user')) {
      return {
        ok: true,
        status: 200,
        headers: new Map(),
        text: async () => JSON.stringify({ login: 'retry-user' })
      };
    }
    if (method === 'GET' && urlStr.includes('/repos/retry-user/acv-community-assets') && !urlStr.includes('/contents/')) {
      return {
        ok: true,
        status: 200,
        headers: new Map(),
        text: async () => JSON.stringify({ private: false, default_branch: 'main' })
      };
    }
    if (method === 'PUT' && urlStr.includes('/contents/')) {
      putAttempt += 1;
      const objPath = urlStr.split('/contents/')[1];
      attemptedPaths.push(objPath);
      if (putAttempt <= 2) {
        return {
          ok: false,
          status: 409,
          headers: new Map(),
          text: async () => JSON.stringify({ message: 'Conflict on branch head' })
        };
      }
      return {
        ok: true,
        status: 201,
        headers: new Map(),
        text: async () => JSON.stringify({
          content: {
            download_url: `https://raw.githubusercontent.com/retry-user/acv-community-assets/main/${objPath}`
          }
        })
      };
    }
    throw new Error(`Unexpected request: ${method} ${urlStr}`);
  };

  const res = await communitySubmit.uploadCommunityImage(
    { dataBase64: SAMPLE_PNG_BASE64, fileName: 'retry-shot.png' },
    {
      apiBaseUrl: 'https://api.github.com',
      useProxy: false,
      fetchImpl: mockFetch,
      githubToken: 'gho_retry_conflict_token_123456',
      conflictRetryDelaysMs: [5, 10, 20]
    }
  );

  assert.equal(res.ok, true);
  assert.equal(putAttempt, 3);
  assert.equal(new Set(attemptedPaths).size, 3);
  assert.equal(res.path, attemptedPaths[2]);
});

test('R24-03-C: getCommunitySubmitCapability aligns auth priority with submit consumption and isolates cache by stateDir', async (t) => {
  communitySubmit.clearCommunitySubmitCapabilityCache();
  const stateDirA = createTempDir('acv-r24-state-a-');
  const stateDirB = createTempDir('acv-r24-state-b-');
  t.after(() => {
    communitySubmit.clearCommunitySubmitCapabilityCache();
    fs.rmSync(stateDirA, { recursive: true, force: true });
    fs.rmSync(stateDirB, { recursive: true, force: true });
  });

  communitySubmit.writeSavedOAuthRecord(
    { token: 'gho_oauth_user_b_token_987654', login: 'oauth-account-b' },
    { stateDir: stateDirA }
  );

  let ghProbeCalls = 0;
  const ghRunner = async (args) => {
    ghProbeCalls += 1;
    if (args[0] === 'api') {
      return { ok: true, stdout: 'gh-account-a\n', stderr: '', code: 0 };
    }
    return { ok: false, stdout: '', stderr: '', code: 1 };
  };

  const capOAuthAndGh = await communitySubmit.getCommunitySubmitCapability({
    stateDir: stateDirA,
    cacheKey: 'shared-key',
    nowMs: 1_710_000_000_000,
    ghRunner,
    readSavedToken: () => 'ghp_saved_pat_token_123456'
  });

  assert.equal(capOAuthAndGh.ok, true);
  assert.equal(capOAuthAndGh.ghAuthenticated, true);
  assert.equal(capOAuthAndGh.ghLogin, 'gh-account-a');
  assert.equal(capOAuthAndGh.oauthAuthenticated, true);
  assert.equal(capOAuthAndGh.oauthLogin, 'oauth-account-b');
  assert.equal(capOAuthAndGh.authSource, 'oauth-browser');
  assert.equal(capOAuthAndGh.connectedLogin, 'oauth-account-b');
  assert.equal(capOAuthAndGh.fromCache, false);

  const capCachedSameState = await communitySubmit.getCommunitySubmitCapability({
    stateDir: stateDirA,
    cacheKey: 'shared-key',
    nowMs: 1_710_000_010_000,
    ghRunner
  });
  assert.equal(capCachedSameState.fromCache, true);
  assert.equal(ghProbeCalls, 1);

  const capDifferentStateWithPat = await communitySubmit.getCommunitySubmitCapability({
    stateDir: stateDirB,
    cacheKey: 'shared-key',
    nowMs: 1_710_000_015_000,
    ghRunner,
    readSavedToken: () => 'ghp_saved_pat_token_123456'
  });
  assert.equal(capDifferentStateWithPat.fromCache, false);
  assert.equal(ghProbeCalls, 2);
  assert.equal(capDifferentStateWithPat.oauthAuthenticated, false);
  assert.equal(capDifferentStateWithPat.hasSavedPat, true);
  assert.equal(capDifferentStateWithPat.ghAuthenticated, true);
  assert.equal(capDifferentStateWithPat.authSource, 'pat');
  assert.equal(capDifferentStateWithPat.connectedLogin, '');

  const capOnlyGh = await communitySubmit.getCommunitySubmitCapability({
    stateDir: stateDirB,
    cacheKey: 'shared-key',
    nowMs: 1_710_000_020_000,
    ghRunner
  });
  assert.equal(capOnlyGh.fromCache, true);
  assert.equal(capOnlyGh.authSource, 'gh-cli');
  assert.equal(capOnlyGh.connectedLogin, 'gh-account-a');
});

test('R24-03-D: resolveProxyForGithubHost forwards proxyConfigOptions and env while avoiding real system probe in test mode', (t) => {
  const tmpDir = createTempDir('acv-r24-proxy-cfg-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const cfgPath = path.join(tmpDir, 'proxy.json');
  fs.writeFileSync(cfgPath, JSON.stringify({
    enabled: true,
    httpProxy: 'http://127.0.0.1:17891',
    noProxy: 'bypass.example.com'
  }), 'utf8');

  const fromConfig = communitySubmit.resolveProxyForGithubHost('api.github.com', {
    proxyConfigOptions: { configPath: cfgPath }
  });
  assert.ok(fromConfig);
  assert.equal(fromConfig.parsed.value, 'http://127.0.0.1:17891');
  assert.equal(fromConfig.strict, true);

  const bypassedByConfig = communitySubmit.resolveProxyForGithubHost('bypass.example.com', {
    proxyConfigOptions: { configPath: cfgPath }
  });
  assert.equal(bypassedByConfig, null);

  const emptyCfgDir = createTempDir('acv-r24-proxy-empty-');
  t.after(() => fs.rmSync(emptyCfgDir, { recursive: true, force: true }));

  const fromEnv = communitySubmit.resolveProxyForGithubHost('api.github.com', {
    proxyConfigOptions: { candidates: [path.join(emptyCfgDir, 'missing.json')] },
    env: {
      HTTPS_PROXY: 'http://127.0.0.1:17892',
      NO_PROXY: 'internal.local'
    }
  });
  assert.ok(fromEnv);
  assert.equal(fromEnv.parsed.value, 'http://127.0.0.1:17892');

  const noProxyRes = communitySubmit.resolveProxyForGithubHost('api.github.com', {
    proxyConfigOptions: { candidates: [path.join(emptyCfgDir, 'missing.json')] },
    env: {}
  });
  assert.equal(noProxyRes, null);
});

test('R24-10-A: installNativePlugin keeps plugin.json marker sha256 identical after manifest name normalization and fallback fix', async (t) => {
  const rootDir = createTempDir('acv-r24-install-');
  t.after(() => fs.rmSync(rootDir, { recursive: true, force: true }));

  const sourceDir = path.join(rootDir, 'src');
  const homeDir = path.join(rootDir, 'home');
  const stateDir = path.join(rootDir, 'state');
  const pluginDir = path.join(homeDir, '.gemini', 'config', 'plugins', nativeInstaller.PLUGIN_FOLDER_NAME);
  const pkgVersion = '1.1.50';

  fs.mkdirSync(path.join(sourceDir, 'lib'), { recursive: true });
  fs.mkdirSync(path.join(sourceDir, 'sidecars', 'panel'), { recursive: true });

  fs.writeFileSync(path.join(sourceDir, 'plugin.json'), JSON.stringify({
    name: 'legacy-mismatched-name',
    version: pkgVersion
  }, null, 2), 'utf8');
  fs.writeFileSync(path.join(sourceDir, 'package.json'), JSON.stringify({
    name: 'antigravity-context-viewer',
    version: pkgVersion
  }, null, 2), 'utf8');
  fs.writeFileSync(path.join(sourceDir, 'cli.js'), 'module.exports = {};\n', 'utf8');
  fs.writeFileSync(
    path.join(sourceDir, 'lib', 'meter-renderer.js'),
    `window.__AG_METER_VERSION__ = "${pkgVersion}";\n`,
    'utf8'
  );
  fs.writeFileSync(path.join(sourceDir, 'sidecars', 'panel', 'sidecar.json'), JSON.stringify({
    name: 'panel',
    entry: 'main.mjs'
  }, null, 2), 'utf8');
  fs.writeFileSync(path.join(sourceDir, 'sidecars', 'panel', 'main.mjs'), 'export default {};\n', 'utf8');

  let autostartExecCalls = 0;
  const mockAutostartExec = () => {
    autostartExecCalls += 1;
    return '';
  };

  const installRes = await nativeInstaller.installNativePlugin({
    sourceDir,
    pluginDir,
    homeDir,
    stateDir,
    version: pkgVersion,
    configureLauncher: false,
    skipLegacyFolderMigration: true,
    _stopWatchDaemon: async () => ({ stopped: false }),
    _autostartExec: mockAutostartExec
  });

  assert.equal(installRes.ok, true);
  assert.ok(autostartExecCalls >= 1);

  const installedManifest = JSON.parse(fs.readFileSync(path.join(pluginDir, 'plugin.json'), 'utf8'));
  assert.equal(installedManifest.name, nativeInstaller.PLUGIN_FOLDER_NAME);

  const subsetRequired = [
    'plugin.json',
    'package.json',
    'cli.js',
    'meter-renderer.js',
    'sidecars/panel/sidecar.json',
    'sidecars/panel/main.mjs'
  ];
  const integrity = nativeInstaller.inspectNativePluginIntegrity(pluginDir, {
    autoReconcileStaleMarker: false,
    requiredFiles: subsetRequired
  });
  assert.equal(integrity.healthy, true, `unexpected reasons: ${JSON.stringify(integrity.reasons)}`);
  assert.deepEqual(integrity.mismatchedFiles, []);

  const manifestBuf = fs.readFileSync(path.join(pluginDir, 'plugin.json'));
  const markerData = JSON.parse(fs.readFileSync(path.join(pluginDir, nativeInstaller.NATIVE_PLUGIN_MARKER_FILE), 'utf8'));
  assert.equal(
    markerData.fileDigests['plugin.json'].sha256,
    crypto.createHash('sha256').update(manifestBuf).digest('hex')
  );
  assert.equal(markerData.fileDigests['plugin.json'].size, manifestBuf.length);

  let tamperedOnce = false;
  const wrappedFsOps = {
    ...fs,
    renameSync(src, dest) {
      fs.renameSync(src, dest);
      if (!tamperedOnce && path.basename(dest) === 'plugin.json') {
        tamperedOnce = true;
        fs.writeFileSync(dest, JSON.stringify({ name: 'forced-post-commit-drift', version: pkgVersion }, null, 2), 'utf8');
      }
    }
  };

  await nativeInstaller.installNativePlugin({
    sourceDir,
    pluginDir,
    homeDir,
    stateDir,
    version: pkgVersion,
    configureLauncher: false,
    skipLegacyFolderMigration: true,
    _stopWatchDaemon: async () => ({ stopped: false }),
    _autostartExec: mockAutostartExec,
    fsOps: wrappedFsOps
  });

  const postFallbackManifest = JSON.parse(fs.readFileSync(path.join(pluginDir, 'plugin.json'), 'utf8'));
  assert.equal(postFallbackManifest.name, nativeInstaller.PLUGIN_FOLDER_NAME);
  const postFallbackIntegrity = nativeInstaller.inspectNativePluginIntegrity(pluginDir, {
    autoReconcileStaleMarker: false,
    requiredFiles: subsetRequired
  });
  assert.equal(postFallbackIntegrity.healthy, true, `unexpected reasons after fallback: ${JSON.stringify(postFallbackIntegrity.reasons)}`);
  assert.deepEqual(postFallbackIntegrity.mismatchedFiles, []);
});

test('R24-10-B: spawnDeferredAsarRestore writes pending state atomically via temp file rename', (t) => {
  const stateDir = createTempDir('acv-r24-deferred-');
  t.after(() => fs.rmSync(stateDir, { recursive: true, force: true }));

  const writeTargets = [];
  const renamePairs = [];
  const trackedFsOps = {
    ...fs,
    writeFileSync(filePath, data, enc) {
      writeTargets.push(String(filePath));
      return fs.writeFileSync(filePath, data, enc);
    },
    renameSync(src, dest) {
      renamePairs.push([String(src), String(dest)]);
      return fs.renameSync(src, dest);
    }
  };

  const pendingPath = path.join(stateDir, '.pending-asar-restore.json');
  const res = nativeInstaller.spawnDeferredAsarRestore(
    {
      targetAsar: path.join(stateDir, 'app.asar'),
      backupPath: path.join(stateDir, 'app.asar.bak'),
      expectedSha256: '0'.repeat(64),
      stateDir
    },
    {
      platform: 'linux',
      nodePath: path.join(stateDir, 'mock-node-bin'),
      fsOps: trackedFsOps,
      _spawn: () => ({
        pid: 424242,
        on() {},
        unref() {}
      })
    }
  );

  assert.equal(res.ok, true);
  assert.equal(res.pid, 424242);
  assert.ok(writeTargets.length >= 2);
  assert.ok(writeTargets.every((p) => p.includes('.ag-plug-') && p.endsWith('.tmp')));
  assert.equal(writeTargets.includes(pendingPath), false);
  assert.equal(renamePairs.filter(([, dest]) => dest === pendingPath).length, 2);
  const savedPending = JSON.parse(fs.readFileSync(pendingPath, 'utf8'));
  assert.equal(savedPending.pid, 424242);
});

test('R24-11-A: readPanelLanguageFromDisk continues to subsequent candidates when earlier file lacks valid panelLanguage', (t) => {
  const tmpDir = createTempDir('acv-r24-lang-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const firstSettingsPath = path.join(tmpDir, 'primary.json');
  const agDir = path.join(tmpDir, 'ag-dir');
  const homeDir = path.join(tmpDir, 'home');
  fs.mkdirSync(agDir, { recursive: true });
  fs.mkdirSync(path.join(homeDir, '.gemini', 'antigravity'), { recursive: true });

  fs.writeFileSync(firstSettingsPath, JSON.stringify({ uiPreferences: { panelLanguage: '   ' } }), 'utf8');
  fs.writeFileSync(path.join(agDir, 'custom_plan_v1.json'), JSON.stringify({ uiPreferences: {} }), 'utf8');
  fs.writeFileSync(
    path.join(homeDir, '.gemini', 'antigravity', 'custom_plan_v1.json'),
    JSON.stringify({ uiPreferences: { panelLanguage: 'ja' } }),
    'utf8'
  );

  const resolvedFromHome = hostGuard.readPanelLanguageFromDisk({
    settingsPath: firstSettingsPath,
    agDir,
    homeDir
  });
  assert.equal(resolvedFromHome, 'ja');

  fs.writeFileSync(
    path.join(agDir, 'custom_plan_v1.json'),
    JSON.stringify({ uiPreferences: { panelLanguage: 'zh-TW' } }),
    'utf8'
  );
  const resolvedFromAgDir = hostGuard.readPanelLanguageFromDisk({
    settingsPath: firstSettingsPath,
    agDir,
    homeDir
  });
  assert.equal(resolvedFromAgDir, 'zh-TW');

  const resolvedNotifLang = hostGuard.resolveNotificationLanguage({
    settingsPath: firstSettingsPath,
    agDir,
    homeDir,
    systemLocale: 'en-US'
  });
  assert.equal(resolvedNotifLang, 'zh-TW');
});

test('R24-11-B: matchesNoProxy supports 128-bit IPv6 CIDR, zone ID stripping, and IPv4-mapped IPv6 normalization', () => {
  assert.equal(meterProxy.matchesNoProxy('fd12:3456:789a::1', 'fc00::/7'), true);
  assert.equal(meterProxy.matchesNoProxy('[fc00::1]', 'fc00::/7'), true);
  assert.equal(meterProxy.matchesNoProxy('fe00::1', 'fc00::/7'), false);

  assert.equal(meterProxy.matchesNoProxy('fe80::1%eth0', 'fe80::/10'), true);
  assert.equal(meterProxy.matchesNoProxy('[fe80::abcd:1234%25en0]', 'fe80::/10'), true);
  assert.equal(meterProxy.matchesNoProxy('fe80::1%eth0', 'fe80::1'), true);
  assert.equal(meterProxy.matchesNoProxy('fe80::1', 'fe80::1%eth0'), true);
  assert.equal(meterProxy.matchesNoProxy('fec0::1', 'fe80::/10'), false);

  assert.equal(meterProxy.matchesNoProxy('::1', '::1/128'), true);
  assert.equal(meterProxy.matchesNoProxy('0:0:0:0:0:0:0:1', '::1/128'), true);
  assert.equal(meterProxy.matchesNoProxy('::1', '[::1]:8080'), true);
  assert.equal(meterProxy.matchesNoProxy('::2', '::1/128'), false);

  assert.equal(meterProxy.matchesNoProxy('::ffff:127.0.0.1', '127.0.0.0/8'), true);
  assert.equal(meterProxy.matchesNoProxy('::ffff:127.0.0.1', '127.0.0.1'), true);
  assert.equal(meterProxy.matchesNoProxy('::ffff:7f00:1', '127.0.0.1'), true);
  assert.equal(meterProxy.matchesNoProxy('127.0.0.1', '::ffff:127.0.0.0/104'), true);
  assert.equal(meterProxy.matchesNoProxy('127.0.0.1', '::ffff:127.0.0.1/128'), true);
  assert.equal(meterProxy.matchesNoProxy('::ffff:192.168.1.5', '127.0.0.0/8'), false);
  assert.equal(meterProxy.matchesNoProxy('::ffff:192.168.1.5', '192.168.1.0/24'), true);
});

test('R24-11-C: requestWithProxyTunnel destroys underlying plain HTTP tunnelSocket on response end/close', async (t) => {
  const upstreamSockets = new Set();
  const proxyClientSockets = new Set();
  let upstreamClosedPromiseResolve = null;
  const upstreamClosedPromise = new Promise((resolve) => {
    upstreamClosedPromiseResolve = resolve;
  });

  const targetServer = http.createServer((req, res) => {
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Connection': 'keep-alive',
      'Keep-Alive': 'timeout=60'
    });
    res.end(JSON.stringify({ ok: true, via: 'plain-http-tunnel' }));
  });
  targetServer.on('connection', (sock) => {
    upstreamSockets.add(sock);
    sock.once('close', () => {
      upstreamSockets.delete(sock);
      if (upstreamClosedPromiseResolve) upstreamClosedPromiseResolve();
    });
  });

  const proxyServer = http.createServer((req, res) => {
    res.writeHead(405);
    res.end();
  });
  proxyServer.on('connect', (req, clientSocket, head) => {
    proxyClientSockets.add(clientSocket);
    clientSocket.once('close', () => proxyClientSockets.delete(clientSocket));
    const [host, portStr] = String(req.url || '').split(':');
    const upstream = net.connect(Number(portStr), host, () => {
      clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head && head.length) upstream.write(head);
      upstream.pipe(clientSocket);
      clientSocket.pipe(upstream);
    });
    const closeBoth = () => {
      try { upstream.destroy(); } catch { }
      try { clientSocket.destroy(); } catch { }
    };
    upstream.on('error', closeBoth);
    clientSocket.on('error', closeBoth);
    clientSocket.on('close', () => {
      try { upstream.destroy(); } catch { }
    });
    upstream.on('close', () => {
      try { clientSocket.destroy(); } catch { }
    });
  });

  await new Promise((resolve) => targetServer.listen(0, '127.0.0.1', resolve));
  await new Promise((resolve) => proxyServer.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    for (const s of upstreamSockets) {
      try { s.destroy(); } catch { }
    }
    for (const s of proxyClientSockets) {
      try { s.destroy(); } catch { }
    }
    targetServer.close();
    proxyServer.close();
  });

  const targetPort = targetServer.address().port;
  const proxyPort = proxyServer.address().port;

  const res = await meterProxy.requestWithProxyTunnel(`http://127.0.0.1:${targetPort}/ping`, {
    proxyUrl: `http://127.0.0.1:${proxyPort}`,
    noProxy: '',
    timeoutMs: 5000
  });
  assert.equal(res.ok, true);
  assert.equal(res.status, 200);
  assert.equal(res.json.ok, true);

  let nonLoopbackUrl = `http://example.invalid:${targetPort}/ping`;
  const proxyConnectServer = http.createServer((req, res) => {
    res.writeHead(405);
    res.end();
  });
  let tunnelCloseCount = 0;
  let tunnelClosedResolve = null;
  const tunnelClosedPromise = new Promise((resolve) => {
    tunnelClosedResolve = resolve;
  });

  proxyConnectServer.on('connect', (req, clientSocket, head) => {
    const upstream = net.connect(targetPort, '127.0.0.1', () => {
      clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head && head.length) upstream.write(head);
      upstream.pipe(clientSocket);
      clientSocket.pipe(upstream);
    });
    clientSocket.once('close', () => {
      tunnelCloseCount += 1;
      try { upstream.destroy(); } catch { }
      if (tunnelClosedResolve) tunnelClosedResolve();
    });
    upstream.once('error', () => {
      try { clientSocket.destroy(); } catch { }
    });
    clientSocket.once('error', () => {
      try { upstream.destroy(); } catch { }
    });
  });

  await new Promise((resolve) => proxyConnectServer.listen(0, '127.0.0.1', resolve));
  t.after(() => proxyConnectServer.close());

  const tunnelProxyPort = proxyConnectServer.address().port;
  const tunnelRes = await meterProxy.requestWithProxyTunnel(nonLoopbackUrl, {
    proxyUrl: `http://127.0.0.1:${tunnelProxyPort}`,
    noProxy: '',
    timeoutMs: 5000
  });

  assert.equal(tunnelRes.ok, true);
  assert.equal(tunnelRes.status, 200);
  assert.equal(tunnelRes.diagnostics.proxySource, 'explicit_proxy');
  assert.equal(tunnelRes.json.via, 'plain-http-tunnel');

  const closedInTime = await Promise.race([
    tunnelClosedPromise.then(() => true),
    new Promise((resolve) => setTimeout(() => resolve(false), 1500))
  ]);
  assert.equal(closedInTime, true);
  assert.equal(tunnelCloseCount, 1);
  void upstreamClosedPromise;
});
