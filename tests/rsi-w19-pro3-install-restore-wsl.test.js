'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');

const { builtinAsar, computeAsarTargetKey } = require('../lib/asar-engine');
const { TAGS } = require('../lib/modular-installer');
const restoreMod = require('../lib/restore');
const installMod = require('../lib/install');
const wslUtils = require('../lib/wsl-bridge-utils');

const REPO_ROOT = path.resolve(__dirname, '..');

function makeTempDir(t, prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

async function buildHostAsarFixture(destAsar, {
  version = '2.43.1',
  patched = false,
  withHostAssets = false,
  withPluginDirs = false,
  extraPluginFile = null
} = {}) {
  const srcDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w19-pro3-asar-src-'));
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

    if (withHostAssets) {
      fs.mkdirSync(path.join(srcDir, 'dist', 'assets', 'nested'), { recursive: true });
      fs.writeFileSync(path.join(srcDir, 'dist', 'assets', 'index.js'), 'export const hostAsset = "preserve-me";\n', 'utf8');
      fs.writeFileSync(path.join(srcDir, 'dist', 'assets', 'app.css'), 'body { color: #fff; }\n', 'utf8');
      fs.writeFileSync(path.join(srcDir, 'dist', 'assets', 'nested', 'icon.svg'), '<svg viewBox="0 0 16 16"></svg>\n', 'utf8');
    }

    if (withPluginDirs) {
      fs.mkdirSync(path.join(srcDir, 'dist', 'context-meter'), { recursive: true });
      fs.writeFileSync(path.join(srcDir, 'dist', 'context-meter', 'panel.js'), 'module.exports = 1;\n', 'utf8');
      fs.mkdirSync(path.join(srcDir, 'dist', 'i18n'), { recursive: true });
      fs.writeFileSync(path.join(srcDir, 'dist', 'i18n', 'zh-CN.json'), '{}', 'utf8');
      fs.writeFileSync(path.join(srcDir, 'dist', 'meter-core.js'), 'module.exports = {};\n', 'utf8');
    }

    if (extraPluginFile) {
      fs.writeFileSync(path.join(srcDir, 'dist', extraPluginFile), 'module.exports = "extra";\n', 'utf8');
    }

    await builtinAsar.createPackageWithOptions(srcDir, destAsar, {});
  } finally {
    fs.rmSync(srcDir, { recursive: true, force: true });
  }
}

test('R19-05A: restore --in-place preserves host dist/assets and removes plugin context-meter and manifest entries', async (t) => {
  const root = makeTempDir(t, 'ag-r1905-assets-');
  const stateDir = path.join(root, 'state');
  const targetAsar = path.join(root, 'host', 'resources', 'app.asar');
  fs.mkdirSync(stateDir, { recursive: true });
  fs.mkdirSync(path.dirname(targetAsar), { recursive: true });

  await buildHostAsarFixture(targetAsar, {
    version: '2.43.1',
    patched: true,
    withHostAssets: true,
    withPluginDirs: true,
    extraPluginFile: 'manifest-extra-plugin.js'
  });

  const targetSha = sha256File(targetAsar);
  const targetKey = computeAsarTargetKey(targetAsar);
  const manifestPath = path.join(stateDir, 'installation.json');
  fs.writeFileSync(manifestPath, JSON.stringify({
    version: '2.43.1',
    installed: targetAsar,
    patchedSha256: targetSha,
    added: [
      'dist/manifest-extra-plugin.js',
      'dist/assets/index.js',
      '../outside-escape.txt'
    ],
    targets: {
      [targetKey]: {
        targetKey,
        installed: targetAsar,
        version: '2.43.1',
        patchedSha256: targetSha,
        added: [
          'dist/manifest-extra-plugin.js',
          'dist/assets/index.js',
          '../outside-escape.txt'
        ]
      }
    }
  }, null, 2), 'utf8');

  const res = await restoreMod.restore({
    path: targetAsar,
    stateDir,
    homeDir: root,
    inPlace: true,
    skipPluginUnregistration: true,
    skipMacResign: true
  });

  assert.equal(res.inPlaceCleaned, true);

  const entries = builtinAsar.listPackage(targetAsar).map((p) => p.replace(/\\/g, '/'));
  assert.ok(entries.includes('/dist/assets/index.js'));
  assert.ok(entries.includes('/dist/assets/app.css'));
  assert.ok(entries.includes('/dist/assets/nested/icon.svg'));
  assert.equal(
    builtinAsar.extractFile(targetAsar, 'dist/assets/index.js').toString('utf8'),
    'export const hostAsset = "preserve-me";\n'
  );
  assert.equal(
    builtinAsar.extractFile(targetAsar, 'dist/assets/nested/icon.svg').toString('utf8'),
    '<svg viewBox="0 0 16 16"></svg>\n'
  );

  assert.equal(entries.some((e) => e.startsWith('/dist/context-meter')), false);
  assert.equal(entries.some((e) => e.startsWith('/dist/i18n')), false);
  assert.equal(entries.includes('/dist/meter-core.js'), false);
  assert.equal(entries.includes('/dist/manifest-extra-plugin.js'), false);

  const cleanedUtils = builtinAsar.extractFile(targetAsar, 'dist/utils.js').toString('utf8');
  assert.equal(cleanedUtils.includes('installContextMeter'), false);
  assert.equal(cleanedUtils.includes(TAGS.METER_UTILS_START), false);

  const restoreSrc = fs.readFileSync(path.join(REPO_ROOT, 'lib', 'restore.js'), 'utf8');
  assert.equal(restoreSrc.includes("fs.rmSync(path.join(staging, 'dist', 'assets')"), false);
});

test('R19-05B: restore isolates process.argv by default, parses --path=value, and blocks next flag misread as path', async (t) => {
  assert.equal(
    restoreMod.readProcessArgvFlagValue('--path', ['node', 'restore.js', '--path=/custom/app.asar']),
    '/custom/app.asar'
  );
  assert.equal(
    restoreMod.readProcessArgvFlagValue('--path', ['node', 'restore.js', '--path', '/custom/space/app.asar']),
    '/custom/space/app.asar'
  );
  assert.equal(
    restoreMod.readProcessArgvFlagValue('--path', ['node', 'restore.js', '--path', '--force']),
    null
  );
  assert.equal(
    restoreMod.readProcessArgvFlagValue('--path', ['node', 'restore.js', '--path=--force']),
    null
  );
  assert.equal(
    restoreMod.readProcessArgvFlagValue('--path', ['node', 'restore.js', '--path=']),
    null
  );
  assert.equal(
    restoreMod.readProcessArgvFlagValue('--path', ['node', 'restore.js', '--path=/first.asar', '--path=/second.asar']),
    '/second.asar'
  );

  const root = makeTempDir(t, 'ag-r1905-argv-');
  const stateDir = path.join(root, 'state');
  const backupDir = path.join(stateDir, 'backups');
  const targetAsar = path.join(root, 'host', 'resources', 'app.asar');
  const backupAsar = path.join(backupDir, 'app-2.43.1-base.asar');
  fs.mkdirSync(backupDir, { recursive: true });
  fs.mkdirSync(path.dirname(targetAsar), { recursive: true });

  await buildHostAsarFixture(backupAsar, { version: '2.43.1', patched: false, withHostAssets: true });
  await buildHostAsarFixture(targetAsar, { version: '2.43.1', patched: true, withHostAssets: true });
  const origSha = sha256File(backupAsar);
  const patchedSha = sha256File(targetAsar);
  const targetKey = computeAsarTargetKey(targetAsar);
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

  const savedArgv = process.argv.slice();
  process.argv = [
    process.execPath,
    'restore.js',
    '--path=/nonexistent/poisoned.asar',
    '--in-place',
    '--previous',
    '--force',
    '--force-mac-asar'
  ];
  try {
    const resIsolated = await restoreMod.restore({
      path: targetAsar,
      stateDir,
      homeDir: root,
      skipPluginUnregistration: true,
      skipMacResign: true
    });
    assert.equal(resIsolated.fromBackup, backupAsar);
    assert.equal(resIsolated.inPlaceCleaned, undefined);
    assert.equal(sha256File(targetAsar), origSha);
  } finally {
    process.argv = savedArgv;
  }

  await buildHostAsarFixture(targetAsar, { version: '2.43.1', patched: true, withHostAssets: true });
  const resEq = await restoreMod.restore({
    allowProcessArgv: true,
    argv: [process.execPath, 'restore.js', `--path=${targetAsar}`, '--in-place'],
    stateDir,
    homeDir: root,
    skipPluginUnregistration: true,
    skipMacResign: true
  });
  assert.equal(resEq.restored, targetAsar);
  assert.equal(resEq.inPlaceCleaned, true);

  await buildHostAsarFixture(targetAsar, { version: '2.43.1', patched: true, withHostAssets: true });
  const resBlockedFlagAsPath = await restoreMod.restore({
    allowProcessArgv: true,
    argv: [process.execPath, 'restore.js', '--path', '--force'],
    stateDir,
    homeDir: root,
    skipPluginUnregistration: true,
    skipMacResign: true
  });
  assert.equal(resBlockedFlagAsPath.restored, targetAsar);
  assert.equal(resBlockedFlagAsPath.fromBackup, backupAsar);
  assert.equal(sha256File(targetAsar), origSha);
});

test('R19-06A & R19-06B: install build fingerprints cover all packed backend lib/*.js modules sorted/deduped and registerAntigravityPlugin writes plugin.json atomically', (t) => {
  const packedJs = installMod.INSTALL_PACK_ADDITIONS.filter((f) => f.endsWith('.js'));
  const packedBackendJs = packedJs.filter((f) => f !== 'meter-renderer.js');

  assert.deepEqual(
    installMod.HOST_CORE_BUILD_FILES,
    Array.from(new Set(installMod.HOST_CORE_BUILD_FILES)).sort()
  );
  assert.deepEqual(
    installMod.WATCH_BUNDLE_BUILD_FILES,
    Array.from(new Set(installMod.WATCH_BUNDLE_BUILD_FILES)).sort()
  );

  for (const modName of packedBackendJs) {
    assert.ok(
      installMod.HOST_CORE_BUILD_FILES.includes(modName),
      `HOST_CORE_BUILD_FILES missing ${modName}`
    );
  }
  for (const modName of packedJs) {
    assert.ok(
      installMod.WATCH_BUNDLE_BUILD_FILES.includes(modName),
      `WATCH_BUNDLE_BUILD_FILES missing ${modName}`
    );
  }
  assert.equal(installMod.HOST_CORE_BUILD_FILES.includes('meter-renderer.js'), false);
  assert.ok(installMod.HOST_CORE_BUILD_FILES.includes('cloudcode-proxy.js'));
  assert.ok(installMod.HOST_CORE_BUILD_FILES.includes('meter-accounts.js'));
  assert.ok(installMod.HOST_CORE_BUILD_FILES.includes('wsl-bridge-utils.js'));
  assert.ok(installMod.HOST_CORE_BUILD_FILES.includes('swarm-native-bridge.js'));
  assert.ok(installMod.HOST_CORE_BUILD_FILES.includes('host-guard.js'));

  const fakeRepo = makeTempDir(t, 'ag-r1906-fingerprint-');
  const libDir = path.join(fakeRepo, 'lib');
  const assetsDir = path.join(fakeRepo, 'assets');
  const pluginDir = path.join(fakeRepo, 'plugin-out');
  fs.mkdirSync(libDir, { recursive: true });
  fs.mkdirSync(assetsDir, { recursive: true });

  fs.writeFileSync(path.join(fakeRepo, 'package.json'), JSON.stringify({ name: 'antigravity-context-viewer', version: '1.1.44' }), 'utf8');
  fs.writeFileSync(path.join(fakeRepo, 'plugin.json'), JSON.stringify({ name: 'context-viewer', displayName: 'Antigravity Context Viewer', version: '1.1.44', logo: 'assets/logo.png' }, null, 2), 'utf8');
  fs.writeFileSync(path.join(assetsDir, 'logo.png'), Buffer.from('PNG_PLACEHOLDER_BYTES'));
  fs.writeFileSync(path.join(libDir, 'cloudcode-proxy.js'), 'module.exports = { rev: 1 };\n', 'utf8');
  fs.writeFileSync(path.join(libDir, 'wsl-bridge-utils.js'), 'module.exports = { rev: 1 };\n', 'utf8');

  installMod.clearBuildIdCaches({ resetStats: true });
  t.after(() => installMod.clearBuildIdCaches({ resetStats: true }));

  const hostBefore = installMod.getHostCoreBuildId(fakeRepo);
  const watchBefore = installMod.getWatchBundleBuildId(fakeRepo);
  assert.equal(hostBefore.length, 12);
  assert.equal(watchBefore.length, 12);

  const seenRenames = [];
  const origRenameSync = fs.renameSync;
  fs.renameSync = function trackedRename(fromPath, toPath) {
    seenRenames.push({ from: String(fromPath), to: String(toPath) });
    return origRenameSync.call(fs, fromPath, toPath);
  };
  let reg1;
  try {
    reg1 = installMod.registerAntigravityPlugin({ sourceDir: fakeRepo, pluginDir });
  } finally {
    fs.renameSync = origRenameSync;
  }

  assert.equal(reg1.registered, true);
  assert.equal(reg1.hostCoreBuildId, hostBefore);
  assert.equal(reg1.watchBundleBuildId, watchBefore);

  const manifestTarget = path.resolve(path.join(pluginDir, 'plugin.json'));
  const manifestRename = seenRenames.find((r) => path.resolve(r.to) === manifestTarget);
  assert.ok(manifestRename);
  assert.equal(path.resolve(path.dirname(manifestRename.from)), path.resolve(pluginDir));
  assert.match(path.basename(manifestRename.from), /^plugin\.json\..+\.tmp$/);
  assert.equal(fs.readdirSync(pluginDir).some((f) => f.endsWith('.tmp')), false);
  assert.deepEqual(
    fs.readFileSync(path.join(pluginDir, 'plugin.json')),
    fs.readFileSync(path.join(fakeRepo, 'plugin.json'))
  );

  const markerBefore = JSON.parse(fs.readFileSync(path.join(pluginDir, '.managed-by-context-meter'), 'utf8'));
  assert.equal(markerBefore.hostCoreBuildId, hostBefore);
  assert.equal(markerBefore.watchBundleBuildId, watchBefore);

  const proxyFile = path.join(libDir, 'cloudcode-proxy.js');
  fs.writeFileSync(proxyFile, 'module.exports = { rev: 2, changed: true };\n', 'utf8');
  const st = fs.statSync(proxyFile);
  fs.utimesSync(proxyFile, (st.mtimeMs / 1000) + 4, (st.mtimeMs / 1000) + 4);

  const hostAfter = installMod.getHostCoreBuildId(fakeRepo);
  const watchAfter = installMod.getWatchBundleBuildId(fakeRepo);
  assert.notEqual(hostAfter, hostBefore);
  assert.notEqual(watchAfter, watchBefore);

  const reg2 = installMod.registerAntigravityPlugin({ sourceDir: fakeRepo, pluginDir });
  assert.equal(reg2.hostCoreBuildId, hostAfter);
  assert.equal(reg2.watchBundleBuildId, watchAfter);
});

test('R19-06C: non-http(s) targets never send illegal Origin: "null" header in HTTP or CDP hot inject', async (t) => {
  assert.equal(installMod.normalizeHttpOrigin('http://127.0.0.1:41001/c/123'), 'http://127.0.0.1:41001');
  assert.equal(installMod.normalizeHttpOrigin('https://localhost:5100/app'), 'https://localhost:5100');
  assert.equal(installMod.normalizeHttpOrigin('file:///C:/Users/Alice/index.html'), null);
  assert.equal(installMod.normalizeHttpOrigin('about:blank'), null);
  assert.equal(installMod.normalizeHttpOrigin('devtools://devtools/bundled/inspector.html'), null);
  assert.equal(installMod.normalizeHttpOrigin('chrome://settings'), null);
  assert.equal(installMod.normalizeHttpOrigin('null'), null);
  assert.equal(installMod.normalizeHttpOrigin(''), null);
  assert.equal(installMod.normalizeHttpOrigin(null), null);

  const recordedRequests = [];
  const srv = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      recordedRequests.push({
        url: req.url,
        originHeader: req.headers.origin
      });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, backendVersion: '1.1.44' }));
    });
  });
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  t.after(() => srv.close());
  const port = srv.address().port;

  await installMod.postLiveHttpJson(port, 'tok-a', '/runtime-info', 'null', {});
  await installMod.postLiveHttpJson(port, 'tok-a', '/runtime-info', 'file:///C:/index.html', {});
  await installMod.postLiveHttpJson(port, 'tok-a', '/runtime-info', 'about:blank', {});
  await installMod.postLiveHttpJson(port, 'tok-a', '/runtime-info', 'http://127.0.0.1:41001', {});

  assert.equal(recordedRequests.length, 4);
  assert.equal(recordedRequests[0].originHeader, undefined);
  assert.equal(recordedRequests[1].originHeader, undefined);
  assert.equal(recordedRequests[2].originHeader, undefined);
  assert.equal(recordedRequests[3].originHeader, 'http://127.0.0.1:41001');

  const tmp = makeTempDir(t, 'ag-r1906-cdp-origin-');
  const bundleDir = path.join(tmp, 'bundle');
  const stateDir = path.join(tmp, 'state');
  fs.mkdirSync(bundleDir, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });
  fs.writeFileSync(path.join(bundleDir, 'package.json'), JSON.stringify({ version: '1.1.44' }), 'utf8');
  fs.writeFileSync(path.join(bundleDir, 'meter-core.js'), 'window.__coreLoaded = true;\n', 'utf8');
  fs.writeFileSync(path.join(bundleDir, 'meter-renderer.js'), 'window.__AGContextMeter = { version: "1.1.44" };\n', 'utf8');

  const cdpCalls = [];
  const fakeCdpFactory = async (wsUrl, opts) => {
    cdpCalls.push({ wsUrl, opts: { ...opts } });
    return {
      async evaluate() { return { result: { value: null } }; },
      async evaluateValue() { return false; },
      async call() { return {}; },
      close() {}
    };
  };

  recordedRequests.length = 0;
  const report = await installMod.tryHotInjectDetailed({
    appDataDir: tmp,
    bundleDir,
    stateDir,
    liveVerified: true,
    liveInfo: {
      port,
      token: 'tok-live',
      origin: 'null',
      origins: ['http://127.0.0.1:41001']
    },
    targetPages: [
      {
        id: 'file-page',
        url: 'file:///C:/app/index.html',
        title: 'Local File (SSH: devbox)',
        webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/file-page'
      },
      {
        id: 'blank-page',
        url: 'about:blank',
        title: 'Blank',
        webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/blank-page'
      },
      {
        id: 'http-page',
        url: 'http://127.0.0.1:41001/c/1',
        title: 'Antigravity',
        webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/http-page'
      }
    ],
    _createCdpClient: fakeCdpFactory
  });

  assert.equal(report.ok, true);
  assert.equal(report.injectedCount, 3);
  assert.equal(cdpCalls.length, 3);
  assert.equal(Object.prototype.hasOwnProperty.call(cdpCalls[0].opts, 'origin'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(cdpCalls[1].opts, 'origin'), false);
  assert.equal(cdpCalls[2].opts.origin, 'http://127.0.0.1:41001');

  assert.equal(recordedRequests.some((r) => r.originHeader === 'null'), false);
  assert.equal(report.windows[0].origin, null);
  assert.equal(report.windows[1].origin, null);
  assert.equal(report.windows[2].origin, 'http://127.0.0.1:41001');
});

test('R19-06D: wsl-bridge-utils includes systemDrive and wsl.conf fingerprint in probeCacheKey and adopts sole real user without scanning /mnt/*', (t) => {
  const sandbox = makeTempDir(t, 'ag-r1906-wsl-');
  wslUtils.clearWslPathCaches();
  t.after(() => wslUtils.clearWslPathCaches());

  const usersRoot = path.join(sandbox, 'mnt', 'c', 'Users');
  const wslHome = path.join(sandbox, 'home', 'dev');
  fs.mkdirSync(path.join(usersRoot, 'Public'), { recursive: true });
  fs.mkdirSync(path.join(usersRoot, 'Alice', 'AppData', 'Local', 'AntigravityContextMeter'), { recursive: true });
  fs.mkdirSync(wslHome, { recursive: true });

  const baseOpts = {
    platform: 'linux',
    env: { WSL_DISTRO_NAME: 'Ubuntu-24.04', WSL_INTEROP: '/run/WSL/11_interop' },
    procVersion: 'Linux version 6.6.36-microsoft-standard-WSL2',
    homeDir: wslHome,
    winUsersRoot: usersRoot,
    systemDrive: 'C',
    wslConfContent: '[automount]\nroot = /mnt\n'
  };

  wslUtils.probeWindowsHostPathsFromWsl(baseOpts);
  const stats1 = wslUtils.getWslCacheStats().hostProbe;
  wslUtils.probeWindowsHostPathsFromWsl(baseOpts);
  const stats2 = wslUtils.getWslCacheStats().hostProbe;
  assert.equal(stats2.hits, stats1.hits + 1);

  wslUtils.probeWindowsHostPathsFromWsl({ ...baseOpts, systemDrive: 'D' });
  const stats3 = wslUtils.getWslCacheStats().hostProbe;
  assert.equal(stats3.misses, stats2.misses + 1);

  wslUtils.probeWindowsHostPathsFromWsl({
    ...baseOpts,
    wslConfContent: '[automount]\nroot = /mnt\nenabled = true\n'
  });
  const stats4 = wslUtils.getWslCacheStats().hostProbe;
  assert.equal(stats4.misses, stats3.misses + 1);

  const virtDirs = new Set([
    '/mnt',
    '/mnt/c',
    '/mnt/c/Users',
    '/mnt/c/Users/Public',
    '/mnt/c/Users/Default',
    '/mnt/c/Users/All Users',
    '/mnt/c/Users/FreshUser',
    '/mnt/z'
  ]);
  const touchedMntScan = [];
  const fakeFsSingleUser = {
    existsSync: (p) => {
      const s = String(p);
      if (s.startsWith('/mnt/z')) touchedMntScan.push(`exists:${s}`);
      return virtDirs.has(s);
    },
    statSync: (p) => {
      const s = String(p);
      if (s.startsWith('/mnt/z')) {
        touchedMntScan.push(`stat:${s}`);
        throw new Error('offline SMB drive must never be touched');
      }
      if (!virtDirs.has(s)) {
        const err = new Error(`ENOENT: ${s}`);
        err.code = 'ENOENT';
        throw err;
      }
      return { isDirectory: () => true, isFile: () => false, mtimeMs: 100 };
    },
    readdirSync: (p) => {
      const s = String(p);
      if (s === '/mnt') {
        touchedMntScan.push('readdir:/mnt');
        return ['c', 'z'];
      }
      if (s === '/mnt/c/Users') {
        return ['Public', 'Default', 'All Users', 'FreshUser'];
      }
      return [];
    },
    readFileSync: () => {
      throw new Error('ENOENT');
    }
  };

  const singleProbe = wslUtils.probeWindowsHostPathsFromWsl({
    platform: 'linux',
    env: { WSL_DISTRO_NAME: 'Ubuntu-24.04', WSL_INTEROP: '/run/WSL/11_interop' },
    procVersion: 'Linux version 6.6.36-microsoft-standard-WSL2',
    homeDir: '/home/dev',
    mountPrefix: '/mnt',
    fs: fakeFsSingleUser
  });

  assert.equal(singleProbe.winUserProfileWsl, '/mnt/c/Users/FreshUser');
  assert.equal(singleProbe.discoverySource, 'mnt_users_single');
  assert.equal(singleProbe.winStateDir, '/mnt/c/Users/FreshUser/AppData/Local/AntigravityContextMeter');
  assert.deepEqual(touchedMntScan, []);

  const virtMultiDriveDirs = new Set([
    '/mnt',
    '/mnt/c',
    '/mnt/c/Users',
    '/mnt/c/Users/Public',
    '/mnt/d',
    '/mnt/d/Users',
    '/mnt/d/Users/Carol',
    '/mnt/d/Users/Carol/AppData/Local/AntigravityContextMeter'
  ]);
  const fakeFsFallbackDrive = {
    existsSync: (p) => virtMultiDriveDirs.has(String(p)),
    statSync: (p) => {
      const s = String(p);
      if (!virtMultiDriveDirs.has(s)) {
        const err = new Error(`ENOENT: ${s}`);
        err.code = 'ENOENT';
        throw err;
      }
      return { isDirectory: () => true, isFile: () => false, mtimeMs: 100 };
    },
    readdirSync: (p) => {
      const s = String(p);
      if (s === '/mnt') return ['c', 'd'];
      if (s === '/mnt/c/Users') return ['Public'];
      if (s === '/mnt/d/Users') return ['Carol'];
      return [];
    },
    readFileSync: () => {
      throw new Error('ENOENT');
    }
  };
  const fallbackProbe = wslUtils.probeWindowsHostPathsFromWsl({
    platform: 'linux',
    env: { WSL_DISTRO_NAME: 'Ubuntu-24.04', WSL_INTEROP: '/run/WSL/11_interop' },
    procVersion: 'Linux version 6.6.36-microsoft-standard-WSL2',
    homeDir: '/home/dev',
    mountPrefix: '/mnt',
    fs: fakeFsFallbackDrive
  });
  assert.equal(fallbackProbe.winUserProfileWsl, '/mnt/d/Users/Carol');
  assert.equal(fallbackProbe.discoverySource, 'mnt_users_scored');
});
