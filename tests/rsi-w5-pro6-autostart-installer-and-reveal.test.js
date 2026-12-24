'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');

const ROOT = path.resolve(__dirname, '..');
const quotaAutoStart = require('../lib/meter-quota-autostart');
const nativeInstaller = require('../lib/native-plugin-installer');
const fileReveal = require('../lib/meter-file-reveal');

const ACCOUNT = 'acct_0123456789abcdef';
const MAIN_POOL = 'shared_gemini_main';
const NOW = Date.UTC(2026, 11, 24, 12, 0, 0);
const SOURCE = 'host_quota_summary';
const FULL_BUCKET = { remainingFraction: 1, hasResetTime: false, resetAtMs: null, source: SOURCE };
const ACTIVE_BUCKET = { remainingFraction: 0.85, hasResetTime: true, resetAtMs: NOW + 604800000, source: SOURCE };
const LITE_MODEL = { modelId: 'gemini-3.8-flash-lite', label: 'Gemini Flash Lite' };
const BASE_CONFIG = { weeklyEnabled: true, fiveHourEnabled: true, enabledPools: [MAIN_POOL] };

function makeTmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeSnapshot(clock = NOW) {
  return {
    source: SOURCE,
    isFresh: true,
    accountScopeKey: ACCOUNT,
    fetchedAtMs: clock,
    clientModelConfigs: [LITE_MODEL],
    pools: { [MAIN_POOL]: { source: SOURCE, buckets: { weekly: FULL_BUCKET, '5h': FULL_BUCKET } } }
  };
}

function makeAsyncChild() {
  const child = new EventEmitter();
  child.unref = () => {};
  child.kill = () => {};
  return child;
}

test('R5-11 quota-autostart: accepts forward-compatible unknown extension fields and UTF-8 BOM while preserving strict fail-closed validation', async (t) => {
  const stateDir = makeTmpDir('rsi-w5-pro6-qas-compat-');
  t.after(() => fs.rmSync(stateDir, { recursive: true, force: true }));

  const stateFile = path.join(stateDir, quotaAutoStart.QUOTA_AUTOSTART_STATE_FILE);
  const windowKey = `${ACCOUNT}/${MAIN_POOL}/weekly`;
  const futureState = {
    schemaVersion: 1,
    futureRootMeta: { writerVersion: '2.0.0', rolloutTag: 'canary' },
    windows: {
      [windowKey]: {
        untilMs: NOW - 1000,
        attempts: 0,
        reason: 'verified',
        futureWindowHint: 'v2_window'
      }
    },
    blocks: {},
    orphans: [
      {
        scope: ACCOUNT,
        id: 'probe-future-1',
        key: windowKey,
        atMs: NOW - 5000,
        futureOrphanTag: 'retained'
      }
    ],
    probeIds: [
      {
        id: 'probe-future-1',
        atMs: NOW - 5000
      }
    ],
    audit: [
      {
        atMs: NOW - 10000,
        account: '…cdef',
        poolKey: MAIN_POOL,
        windowKey: 'weekly',
        modelId: LITE_MODEL.modelId,
        durationMs: 15000,
        result: 'verified',
        verified: true,
        triggerSource: 'scheduled_v2',
        traceSeq: 9
      }
    ]
  };

  fs.writeFileSync(stateFile, '\uFEFF' + JSON.stringify(futureState, null, 2), 'utf8');

  let clock = NOW;
  const sent = [];
  const ctrl = quotaAutoStart.createQuotaAutoStartController({
    stateDir,
    loadConfig: () => BASE_CONFIG,
    nowFn: () => clock,
    delay: async (ms) => { clock += ms; },
    listRunningConversations: async () => [],
    invokeTrigger: async (item) => { sent.push(item.modelId); return { ok: true }; },
    fetchQuota: async () => ({
      ...makeSnapshot(clock),
      pools: { [MAIN_POOL]: { source: SOURCE, buckets: { weekly: ACTIVE_BUCKET, '5h': FULL_BUCKET } } }
    })
  });

  const status = ctrl.getStatus();
  assert.equal(status.ok, true);
  assert.equal(status.audit.length, 1);
  assert.equal(status.pendingCleanup, 1);

  const known = quotaAutoStart.readKnownProbeConversationIds(stateDir);
  assert.equal(known.has('probe-future-1'), true);

  const dry = await ctrl.dryRunCheck(makeSnapshot(clock));
  assert.equal(dry.ok, true);
  assert.equal(dry.targets[0].modelId, LITE_MODEL.modelId);

  const evalRes = await ctrl.evaluateAndTrigger(makeSnapshot(clock));
  assert.equal(evalRes.ok, true);
  assert.equal(evalRes.results[0].verified, true);
  assert.deepEqual(sent, [LITE_MODEL.modelId]);

  const brokenPayloads = [
    { schemaVersion: 2, windows: {}, blocks: {}, orphans: [], audit: [] },
    { schemaVersion: 1, windows: [], blocks: {}, orphans: [], audit: [] },
    { schemaVersion: 1, windows: {}, blocks: {}, orphans: [], audit: [{ account: 'user@example.invalid' }] },
    { schemaVersion: 1, windows: {}, blocks: {}, orphans: [], audit: [], probeIds: [{ id: 'bad/id', atMs: NOW }] },
    { schemaVersion: 1, windows: {}, blocks: {}, orphans: [], audit: [], probeIds: [{ id: 'probe-extra-1', atMs: NOW, extra: 1 }] }
  ];
  for (const broken of brokenPayloads) {
    fs.writeFileSync(stateFile, JSON.stringify(broken), 'utf8');
    assert.equal(ctrl.getStatus().ok, false);
    const blockedEval = await ctrl.evaluateAndTrigger(makeSnapshot(clock));
    assert.equal(blockedEval.ok, false);
  }
});

test('R5-11 quota-autostart: bounds orphans array to MAX_PROBE_IDS (200) on write and read', async (t) => {
  const stateDir = makeTmpDir('rsi-w5-pro6-qas-orphans-');
  t.after(() => fs.rmSync(stateDir, { recursive: true, force: true }));

  const stateFile = path.join(stateDir, quotaAutoStart.QUOTA_AUTOSTART_STATE_FILE);
  const windowKey = `${ACCOUNT}/${MAIN_POOL}/weekly`;
  const preloadedOrphans = Array.from({ length: 240 }, (_, idx) => ({
    scope: ACCOUNT,
    id: `pre-orphan-${idx}`,
    key: windowKey,
    atMs: NOW - (300 - idx) * 1000
  }));
  fs.writeFileSync(stateFile, JSON.stringify({
    schemaVersion: 1,
    windows: {},
    blocks: {},
    orphans: preloadedOrphans,
    audit: [],
    probeIds: []
  }), 'utf8');

  let clock = NOW;
  const ctrl = quotaAutoStart.createQuotaAutoStartController({
    stateDir,
    loadConfig: () => BASE_CONFIG,
    nowFn: () => clock,
    delay: async (ms) => { clock += ms; },
    listRunningConversations: async () => [],
    invokeTrigger: async ({ onCreated }) => {
      for (let i = 0; i < 25; i++) {
        onCreated(`new-orphan-${i}`);
      }
      throw new Error('simulated_crash');
    },
    fetchQuota: async () => makeSnapshot(clock)
  });

  const beforeStatus = ctrl.getStatus(ACCOUNT);
  assert.equal(beforeStatus.ok, true);
  assert.equal(beforeStatus.pendingCleanup, 200);

  await ctrl.evaluateAndTrigger(makeSnapshot(clock));
  const persisted = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  assert.equal(persisted.orphans.length, 200);
  assert.equal(persisted.orphans[0].id, 'pre-orphan-65');
  assert.equal(persisted.orphans[persisted.orphans.length - 1].id, 'new-orphan-24');
});

test('R5-11 native-plugin-installer: Win32 fallback script writes BOM-free UTF-8 via temp file and atomic Move-Item, and Node strips BOM on JSON reads', async (t) => {
  const tmp = makeTmpDir('rsi-w5-pro6-bom-');
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const pendingPath = path.join(tmp, '.pending-asar-restore.json');
  const psPath = nativeInstaller.writeWin32FallbackRestoreScript(tmp, pendingPath);
  const psBody = fs.readFileSync(psPath, 'utf8');

  assert.equal(psBody.includes('Set-Content -LiteralPath $manifest -Encoding UTF8'), false);
  assert.ok(psBody.includes('[System.IO.File]::WriteAllText($mTmp, $jsonText, [System.Text.UTF8Encoding]::new($false))'));
  assert.ok(psBody.includes('Move-Item -LiteralPath $mTmp -Destination $manifest -Force'));
  assert.ok(psBody.includes('Remove-Item -LiteralPath $mTmp -Force -ErrorAction SilentlyContinue'));

  const targetAsar = path.join(tmp, 'app.asar');
  const backupAsar = path.join(tmp, 'app.asar.bak');
  const manifestPath = path.join(tmp, 'installation.json');
  fs.writeFileSync(backupAsar, 'verified-asar-backup-content', 'utf8');
  fs.writeFileSync(targetAsar, 'patched-asar-content', 'utf8');
  const crypto = require('node:crypto');
  const expectedSha = crypto.createHash('sha256').update(fs.readFileSync(backupAsar)).digest('hex');

  fs.writeFileSync(manifestPath, '\uFEFF' + JSON.stringify({
    installed: targetAsar,
    targets: {
      default_key: { installed: targetAsar, uninstalled: false }
    }
  }, null, 2), 'utf8');

  const workerRes = await nativeInstaller.runPendingAsarRestoreWorker({
    targetAsar,
    backupPath: backupAsar,
    expectedSha256: expectedSha,
    stateDir: tmp,
    manifestPath,
    targetKey: 'default_key',
    maxWaitMs: 2000,
    pollIntervalMs: 30
  });
  assert.equal(workerRes.ok, true);
  assert.equal(workerRes.restored, true);

  const manifestBytes = fs.readFileSync(manifestPath);
  assert.notEqual(manifestBytes[0], 0xef);
  const manifestObj = JSON.parse(manifestBytes.toString('utf8'));
  assert.equal(manifestObj.uninstalled, true);
  assert.equal(manifestObj.targets.default_key.uninstalled, true);
});

test('R5-11 native-plugin-installer: commitStagedPluginFile retries transient lock errors with short backoff before falling back', (t) => {
  const tmp = makeTmpDir('rsi-w5-pro6-retry-');
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const srcFile = path.join(tmp, 'src.txt');
  const destFile = path.join(tmp, 'dest.txt');
  fs.writeFileSync(srcFile, 'payload-v2', 'utf8');
  fs.writeFileSync(destFile, 'payload-v1', 'utf8');

  const staged = nativeInstaller.stagePluginFile(srcFile, destFile, { recordRollback: true });
  let renameAttempts = 0;
  const sleeps = [];
  const commitRes = nativeInstaller.commitStagedPluginFile(staged, {
    renameRetryDelaysMs: [5, 10, 20],
    sleepSyncFn: (ms) => sleeps.push(ms),
    fsOps: {
      renameSync(from, to) {
        renameAttempts += 1;
        if (renameAttempts <= 2) {
          const err = new Error('transient lock');
          err.code = renameAttempts === 1 ? 'EBUSY' : 'EPERM';
          throw err;
        }
        fs.renameSync(from, to);
      }
    }
  });

  assert.equal(commitRes.method, 'rename');
  assert.equal(renameAttempts, 3);
  assert.deepEqual(sleeps, [5, 10]);
  assert.equal(fs.readFileSync(destFile, 'utf8'), 'payload-v2');
  assert.equal(fs.existsSync(staged.tmpFile), false);
});

test('R5-11 native-plugin-installer: installNativePlugin atomically updates config/manifest and rolls back all 6 external path-ref configs in reverse order on failure', async (t) => {
  const tmp = makeTmpDir('rsi-w5-pro6-rollback-');
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const fakeHome = path.join(tmp, 'home');
  const fakeState = path.join(tmp, 'state');
  const pluginsRoot = path.join(fakeHome, '.gemini', 'config', 'plugins');
  const legacyDir = path.join(pluginsRoot, 'context-meter');
  const newDir = path.join(pluginsRoot, 'context-viewer');
  const officialConfigPath = path.join(fakeHome, '.gemini', 'config', 'config.json');

  fs.mkdirSync(legacyDir, { recursive: true });
  fs.writeFileSync(path.join(legacyDir, 'plugin.json'), JSON.stringify({ name: 'context-meter', version: '1.0.0' }), 'utf8');
  fs.writeFileSync(path.join(legacyDir, nativeInstaller.NATIVE_PLUGIN_MARKER_FILE), JSON.stringify({ managedBy: 'antigravity-context-viewer', version: '1.0.0' }), 'utf8');

  const originalOfficialConfig = '\uFEFF' + JSON.stringify({
    plugins: { 'context-meter': { enabled: true } }
  }, null, 2) + '\n';
  fs.mkdirSync(path.dirname(officialConfigPath), { recursive: true });
  fs.writeFileSync(officialConfigPath, originalOfficialConfig, 'utf8');

  const externalFiles = [
    path.join(fakeHome, '.gemini', 'settings.json'),
    path.join(fakeHome, '.gemini', 'antigravity', 'mcp_config.json'),
    path.join(fakeHome, '.gemini', 'config', 'mcp_config.json'),
    path.join(fakeState, 'launchers', 'launch-config.json'),
    path.join(fakeState, 'launchers', 'mac-launch-config.json'),
    path.join(fakeState, 'launchers', 'shortcut-records.json')
  ];
  const originalExternals = new Map();
  for (let i = 0; i < externalFiles.length; i++) {
    const filePath = externalFiles[i];
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const content = JSON.stringify({
      index: i,
      pluginPath: legacyDir,
      posixPath: legacyDir.replace(/\\/g, '/')
    }, null, 2) + '\n';
    fs.writeFileSync(filePath, content, 'utf8');
    originalExternals.set(filePath, content);
  }

  const atomicRenames = [];
  const failTarget = externalFiles[3];
  await assert.rejects(
    nativeInstaller.installNativePlugin({
      sourceDir: ROOT,
      homeDir: fakeHome,
      stateDir: fakeState,
      configPath: officialConfigPath,
      configureLauncher: false,
      disableLegacyAutostart: false,
      allowNonIsolatedInTest: false,
      _fsOps: {
        renameSync(from, to) {
          atomicRenames.push({ from, to });
          if (path.resolve(to) === path.resolve(failTarget)) {
            const err = new Error('simulated write failure on 4th external config');
            err.code = 'EIO';
            throw err;
          }
          fs.renameSync(from, to);
        }
      }
    }),
    /simulated write failure/
  );

  assert.ok(atomicRenames.some((r) => path.resolve(r.to) === path.resolve(officialConfigPath) && path.basename(r.from).startsWith('.ag-plug-')));
  assert.ok(atomicRenames.some((r) => path.resolve(r.to) === path.resolve(externalFiles[0]) && path.basename(r.from).startsWith('.ag-plug-')));
  assert.ok(atomicRenames.some((r) => path.resolve(r.to) === path.resolve(externalFiles[2]) && path.basename(r.from).startsWith('.ag-plug-')));

  assert.equal(fs.readFileSync(officialConfigPath, 'utf8'), originalOfficialConfig);
  assert.equal(fs.existsSync(legacyDir), true);
  assert.equal(fs.existsSync(newDir), false);
  for (const filePath of externalFiles) {
    assert.equal(fs.readFileSync(filePath, 'utf8'), originalExternals.get(filePath), `must roll back ${filePath}`);
  }
});

test('R5-12 meter-file-reveal: strips :L42, :L10-L20, :L10-20 and (42,10) suffixes on Windows without false NTFS ADS rejection while still blocking real ADS', () => {
  const validWinCases = [
    ['C:\\repo\\src\\file.ts:L42', 'C:\\repo\\src\\file.ts'],
    ['C:\\repo\\src\\file.ts:l42', 'C:\\repo\\src\\file.ts'],
    ['C:\\repo\\src\\file.ts:L10-L20', 'C:\\repo\\src\\file.ts'],
    ['C:\\repo\\src\\file.ts:L10-20', 'C:\\repo\\src\\file.ts'],
    ['C:\\repo\\src\\file.ts:L10:3-L20:9', 'C:\\repo\\src\\file.ts'],
    ['C:\\repo\\src\\file.ts(42,10)', 'C:\\repo\\src\\file.ts'],
    ['C:\\repo\\src\\file.ts(42, 10)', 'C:\\repo\\src\\file.ts'],
    ['file:///D:/work/app.ts:L42', 'D:\\work\\app.ts'],
    ['file:///D:/work/app.ts(42,10)', 'D:\\work\\app.ts'],
    ['C:\\repo\\report (1).txt', 'C:\\repo\\report (1).txt']
  ];
  for (const [input, expected] of validWinCases) {
    const parsed = fileReveal.parseLocalFileTarget(input, { platform: 'win32' });
    assert.equal(parsed.ok, true, `should allow ${input}`);
    assert.equal(parsed.localPath, expected);
  }

  const validPosixCases = [
    ['/home/dev/app.ts:L42', '/home/dev/app.ts'],
    ['/home/dev/app.ts:L10-L20', '/home/dev/app.ts'],
    ['/home/dev/app.ts:L10-20', '/home/dev/app.ts'],
    ['/home/dev/app.ts(42,10)', '/home/dev/app.ts']
  ];
  for (const [input, expected] of validPosixCases) {
    const parsed = fileReveal.parseLocalFileTarget(input, { platform: 'linux' });
    assert.equal(parsed.ok, true, `should allow ${input}`);
    assert.equal(parsed.localPath, expected);
  }

  const adsCases = [
    'C:\\repo\\safe.txt:evil.exe',
    'C:\\repo\\notes.txt:hiddenstream',
    'C:\\repo\\notes.txt:L42:$DATA',
    'C:\\repo\\notes.txt:L42stream',
    'C:\\repo\\notes.txt:Zone.Identifier',
    'C:\\repo\\bad:dir\\file.ts:L42'
  ];
  for (const bad of adsCases) {
    const parsed = fileReveal.parseLocalFileTarget(bad, { platform: 'win32' });
    assert.equal(parsed.ok, false, `must block NTFS ADS: ${bad}`);
    assert.equal(parsed.reason, 'unsafe_characters');
  }
});

test('R5-12 meter-file-reveal: uses pathMod.dirname on Linux/POSIX, provides consistent async wrapper, and blocks credentialed URLs in browser_html mode', async (t) => {
  const linuxCalls = [];
  const fakeLinuxFs = {
    lstatSync: () => ({ isSymbolicLink: () => false }),
    realpathSync: (p) => p,
    statSync: (p) => ({ isDirectory: () => p === '/home/dev/workspace' })
  };

  const linuxSyncRes = fileReveal.revealLocalFileInManager('/home/dev/workspace/index.ts:L42', {
    platform: 'linux',
    fs: fakeLinuxFs,
    spawnProcess: (cmd, args, opts) => {
      linuxCalls.push({ cmd, args, opts });
      return { on() {}, unref() {} };
    }
  });
  assert.equal(linuxSyncRes.ok, true);
  assert.equal(linuxCalls[0].cmd, 'xdg-open');
  assert.deepEqual(linuxCalls[0].args, ['/home/dev/workspace']);

  const linuxAsyncPromise = fileReveal.revealLocalFileInManagerAsync('/home/dev/workspace/index.ts(42,10)', {
    platform: 'linux',
    fs: fakeLinuxFs,
    spawnProcess: (cmd, args, opts) => {
      linuxCalls.push({ cmd, args, opts });
      const child = makeAsyncChild();
      queueMicrotask(() => child.emit('spawn'));
      return child;
    }
  });
  assert.equal(typeof linuxAsyncPromise.then, 'function');
  const linuxAsyncRes = await linuxAsyncPromise;
  assert.equal(linuxAsyncRes.ok, true);
  assert.equal(linuxCalls[1].cmd, 'xdg-open');
  assert.deepEqual(linuxCalls[1].args, ['/home/dev/workspace']);

  const syncErrRes = fileReveal.revealLocalFileInManager('/home/dev/workspace/index.ts', {
    platform: 'linux',
    fs: fakeLinuxFs,
    spawnProcess: () => { throw new Error('spawn failed sync'); }
  });
  assert.equal(syncErrRes.ok, false);
  assert.equal(syncErrRes.status, 'reveal_failed');
  assert.equal(syncErrRes.openedPath, '');

  const asyncErrPromise = fileReveal.revealLocalFileInManagerAsync('javascript:alert(1)', { platform: 'win32' });
  assert.equal(typeof asyncErrPromise.then, 'function');
  const asyncErrRes = await asyncErrPromise;
  assert.equal(asyncErrRes.ok, false);
  assert.equal(asyncErrRes.status, 'invalid_path');

  let shellOpened = false;
  let spawned = false;
  const credentialUrls = [
    'https://alice:secret@example.com/report.html',
    'https://tokenonly@example.com/dashboard',
    'http://:passonly@example.com/index.html'
  ];
  for (const url of credentialUrls) {
    const res = await fileReveal.openLocalFileSafe(url, {
      mode: 'browser_html',
      platform: 'win32',
      electronShell: {
        openExternal: async () => { shellOpened = true; }
      },
      spawn: () => {
        spawned = true;
        return makeAsyncChild();
      }
    });
    assert.equal(res.ok, false, `must block credential URL: ${url}`);
    assert.equal(res.status, 'invalid_url');
    assert.equal(res.reason, 'unsafe_characters');
    assert.equal(res.targetPath, '');
    assert.equal(res.openedPath, '');
    const pub = fileReveal.publicFileResult(res, 'open_failed');
    assert.equal(pub.ok, false);
    assert.equal(pub.status, 'invalid_url');
    assert.equal(pub.reason, 'unsafe_characters');
  }
  assert.equal(shellOpened, false);
  assert.equal(spawned, false);

  const okUrls = [];
  const okUrlRes = await fileReveal.openLocalFileSafe('https://example.com/docs/report', {
    mode: 'browser_html',
    platform: 'linux',
    spawn: (cmd, args) => {
      okUrls.push({ cmd, args });
      const child = makeAsyncChild();
      queueMicrotask(() => child.emit('spawn'));
      return child;
    }
  });
  assert.equal(okUrlRes.ok, true);
  assert.equal(okUrlRes.status, 'browser_opened');
  assert.deepEqual(okUrls[0], { cmd: 'xdg-open', args: ['https://example.com/docs/report'] });
});
