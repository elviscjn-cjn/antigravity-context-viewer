'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

process.env.AG_METER_TEST_MODE = '1';

const {
  atomicWriteLauncherFileSync,
  atomicWriteLauncherJsonSync,
  ensureWindowsProxyLauncherFiles,
  buildWindowsShortcutPatchPsScript,
  configureDesktopLaunchEntries,
  relaunchDesktopHost
} = require('../lib/launcher-config');

const {
  createAccountsManager,
  readExternalToolsSqliteRows
} = require('../lib/meter-accounts');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('R31-05A: atomicWriteLauncherFileSync retries transient rename errors and preserves target on failure', (t) => {
  const tmpDir = makeTempDir('acv-r31-05-atomic-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const targetPath = path.join(tmpDir, 'shortcut-records.json');
  fs.writeFileSync(targetPath, '{"orig":true}\n', 'utf8');

  const renameCalls = [];
  const sleepCalls = [];
  let transientLeft = 2;
  atomicWriteLauncherJsonSync(targetPath, { orig: true, updated: 1 }, {
    _renameSync(src, dest) {
      renameCalls.push({ src, dest });
      if (transientLeft > 0) {
        transientLeft -= 1;
        const err = new Error('transient lock');
        err.code = transientLeft === 1 ? 'EPERM' : 'EBUSY';
        throw err;
      }
      fs.renameSync(src, dest);
    },
    _sleepSync(ms) {
      sleepCalls.push(ms);
    }
  });

  assert.equal(renameCalls.length, 3);
  assert.equal(sleepCalls.length, 2);
  assert.equal(path.dirname(renameCalls[0].src), tmpDir);
  assert.match(path.basename(renameCalls[0].src), /^\.shortcut-records\.json\.\d+\.\d+\.[0-9a-f]{12}\.tmp$/);
  assert.deepEqual(JSON.parse(fs.readFileSync(targetPath, 'utf8')), { orig: true, updated: 1 });
  assert.deepEqual(fs.readdirSync(tmpDir).filter((n) => n.endsWith('.tmp')), []);

  assert.throws(() => {
    atomicWriteLauncherFileSync(targetPath, '{"corrupted":true}', {
      maxRetries: 2,
      _renameSync() {
        const err = new Error('persistent lock');
        err.code = 'EPERM';
        throw err;
      },
      _sleepSync() {}
    });
  }, /persistent lock/);

  assert.deepEqual(JSON.parse(fs.readFileSync(targetPath, 'utf8')), { orig: true, updated: 1 });
  assert.deepEqual(fs.readdirSync(tmpDir).filter((n) => n.endsWith('.tmp')), []);
});

test('R31-05A: launch-config, shortcut-records, linux-desktop-records and PS patcher use atomic writes', (t) => {
  const tmpDir = makeTempDir('acv-r31-05-files-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const winState = path.join(tmpDir, 'win-state');
  const winRenames = [];
  const winFiles = ensureWindowsProxyLauncherFiles({
    stateDir: winState,
    execPath: path.join(tmpDir, 'Antigravity.exe'),
    cdpMode: 'enable',
    proxySpec: { enabled: true, proxyUrl: 'http://127.0.0.1:7897', chromiumBypass: 'localhost', envNoProxy: 'localhost' },
    _renameSync(src, dest) {
      winRenames.push({ src, dest });
      fs.renameSync(src, dest);
    }
  });

  assert.ok(winRenames.some((r) => path.resolve(r.dest) === path.resolve(winFiles.configPath) && path.dirname(r.src) === path.dirname(winFiles.configPath)));
  assert.ok(winRenames.some((r) => path.resolve(r.dest) === path.resolve(winFiles.recordsPath) && path.dirname(r.src) === path.dirname(winFiles.recordsPath)));

  const psScript = buildWindowsShortcutPatchPsScript();
  assert.ok(psScript.includes('function Write-Utf8Atomic('));
  assert.ok(psScript.includes('Move-Item -LiteralPath $tmpPath -Destination $targetPath -Force'));
  assert.ok(!psScript.includes('[System.IO.File]::WriteAllText($recordsPath'));

  const linuxHome = path.join(tmpDir, 'linux-home');
  const linuxState = path.join(tmpDir, 'linux-state');
  const appsDir = path.join(linuxHome, '.local', 'share', 'applications');
  fs.mkdirSync(appsDir, { recursive: true });
  fs.writeFileSync(
    path.join(appsDir, 'antigravity.desktop'),
    '[Desktop Entry]\nType=Application\nName=Antigravity\nExec=/opt/Antigravity/antigravity %U\n',
    'utf8'
  );
  const linuxRenames = [];
  const linuxRes = configureDesktopLaunchEntries({
    platform: 'linux',
    homeDir: linuxHome,
    stateDir: linuxState,
    execPath: '/opt/Antigravity/antigravity',
    cdpMode: 'enable',
    proxySpec: { enabled: true, proxyUrl: 'http://127.0.0.1:7897', chromiumBypass: 'localhost', envNoProxy: 'localhost' },
    allowInTest: true,
    _renameSync(src, dest) {
      linuxRenames.push({ src, dest });
      fs.renameSync(src, dest);
    }
  });
  assert.equal(linuxRes.ok, true);
  const linuxRecordsPath = path.join(linuxState, 'launchers', 'linux-desktop-records.json');
  assert.ok(linuxRenames.some((r) => path.resolve(r.dest) === path.resolve(linuxRecordsPath) && path.dirname(r.src) === path.dirname(linuxRecordsPath)));
  const linuxRecords = JSON.parse(fs.readFileSync(linuxRecordsPath, 'utf8'));
  assert.ok(Object.keys(linuxRecords).some((k) => k.endsWith('antigravity.desktop')));
});

test('R31-05B: relaunch-worker.js and relaunch-worker.ps1 atomically persist bypassed fallback status and strip polluted probe env', (t) => {
  const tmpDir = makeTempDir('acv-r31-05-relaunch-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const srcText = fs.readFileSync(path.join(__dirname, '..', 'lib', 'launcher-config.js'), 'utf8');
  assert.ok(srcText.includes("].join('\\n') + '\\n';"));

  const stateDir = path.join(tmpDir, 'state');
  const appDataDir = path.join(tmpDir, 'appdata');
  const fakeSpawn = () => ({ unref() {} });
  const res = relaunchDesktopHost({
    platform: 'win32',
    stateDir,
    appDataDir,
    execPath: 'D:\\Fake\\Antigravity.exe',
    cdpEnabled: true,
    proxySpec: {
      enabled: true,
      proxyUrl: 'http://alice:secret@127.0.0.1:7897',
      chromiumBypass: 'localhost',
      envNoProxy: 'localhost'
    },
    allowInTest: true,
    _nodePath: process.execPath,
    _spawn: fakeSpawn
  });
  assert.equal(res.ok, true);

  const workerJsPath = path.join(stateDir, 'launchers', 'relaunch-worker.js');
  const workerPsPath = path.join(stateDir, 'launchers', 'relaunch-worker.ps1');
  const workerJsSrc = fs.readFileSync(workerJsPath, 'utf8');
  const workerPsSrc = fs.readFileSync(workerPsPath, 'utf8');

  const syntax = spawnSync(process.execPath, ['--check', workerJsPath], { encoding: 'utf8', windowsHide: true });
  assert.equal(syntax.status, 0, syntax.stderr);
  assert.ok(!workerJsSrc.includes('powershell.exe'));
  assert.ok(workerJsSrc.includes('writeFallbackStatus'));
  assert.ok(workerJsSrc.includes('node_options'));
  assert.ok(workerJsSrc.includes('node_channel_fd'));

  assert.ok(workerPsSrc.includes('function Write-FallbackProxyStatus('));
  assert.ok(workerPsSrc.includes('Move-Item -LiteralPath $tmp -Destination $statusFile -Force'));
  assert.ok(workerPsSrc.includes('"NODE_OPTIONS", "NODE_CHANNEL_FD", "NODE_CHANNEL_SERIALIZATION_MODE", "NODE_UNIQUE_ID"'));
  assert.ok(workerPsSrc.indexOf('NODE_OPTIONS') < workerPsSrc.indexOf('$pPsi.EnvironmentVariables["ELECTRON_RUN_AS_NODE"] = "1"'));

  const statusFilePath = path.join(stateDir, 'launch-proxy-status.json');
  const staleHealthy = {
    ts: Date.now() - 60000,
    bypassed: false,
    reason: null,
    proxyUrlRedacted: 'http://127.0.0.1:7897',
    entry: 'windows-relaunch'
  };
  fs.writeFileSync(statusFilePath, JSON.stringify(staleHealthy, null, 2), 'utf8');

  const missingProbeJobPath = path.join(tmpDir, 'job-missing-probe.json');
  fs.writeFileSync(missingProbeJobPath, JSON.stringify({
    execPath: '',
    portFile: '',
    ackPath: path.join(tmpDir, 'ack-missing.json'),
    baseArgs: [],
    proxyArgs: [],
    proxyEnabled: true,
    proxyUrl: 'http://alice:secret@127.0.0.1:7897',
    probeScriptPath: path.join(tmpDir, 'non-existent-probe.js'),
    statusFilePath,
    env: {},
    unsetEnv: ['ELECTRON_RUN_AS_NODE', 'NODE_OPTIONS', 'NODE_CHANNEL_FD'],
    managedProxyKeys: ['HTTP_PROXY']
  }), 'utf8');

  const runMissing = spawnSync(process.execPath, [workerJsPath, missingProbeJobPath], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 15000
  });
  assert.equal(runMissing.status, 0, runMissing.stderr);
  const statusAfterMissing = JSON.parse(fs.readFileSync(statusFilePath, 'utf8'));
  assert.equal(statusAfterMissing.bypassed, true);
  assert.equal(statusAfterMissing.reason, 'proxy_probe_unavailable');
  assert.equal(statusAfterMissing.entry, 'windows-relaunch');
  assert.equal(statusAfterMissing.proxyUrlRedacted, 'http://127.0.0.1:7897');
  assert.ok(!JSON.stringify(statusAfterMissing).includes('secret'));

  fs.writeFileSync(statusFilePath, JSON.stringify(staleHealthy, null, 2), 'utf8');
  const envCapturePath = path.join(tmpDir, 'probe-env-capture.json');
  const failingProbePath = path.join(tmpDir, 'mock-probe-fail.js');
  fs.writeFileSync(
    failingProbePath,
    `const fs = require('fs');
fs.writeFileSync(${JSON.stringify(envCapturePath)}, JSON.stringify({
  NODE_OPTIONS: process.env.NODE_OPTIONS || null,
  NODE_CHANNEL_FD: process.env.NODE_CHANNEL_FD || null
}), 'utf8');
process.exit(1);
`,
    'utf8'
  );
  const failProbeJobPath = path.join(tmpDir, 'job-fail-probe.json');
  fs.writeFileSync(failProbeJobPath, JSON.stringify({
    execPath: '',
    portFile: '',
    ackPath: path.join(tmpDir, 'ack-fail.json'),
    baseArgs: [],
    proxyArgs: [],
    proxyEnabled: true,
    proxyUrl: 'http://bob:topsecret@127.0.0.1:7898',
    probeScriptPath: failingProbePath,
    statusFilePath,
    env: {},
    unsetEnv: ['ELECTRON_RUN_AS_NODE', 'NODE_OPTIONS', 'NODE_CHANNEL_FD'],
    managedProxyKeys: ['HTTP_PROXY']
  }), 'utf8');

  const runFail = spawnSync(process.execPath, [workerJsPath, failProbeJobPath], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 15000,
    env: { ...process.env, NODE_OPTIONS: '--max-old-space-size=512', NODE_CHANNEL_FD: '99' }
  });
  assert.equal(runFail.status, 0, runFail.stderr);
  const capturedEnv = JSON.parse(fs.readFileSync(envCapturePath, 'utf8'));
  assert.equal(capturedEnv.NODE_OPTIONS, null);
  assert.equal(capturedEnv.NODE_CHANNEL_FD, null);
  const statusAfterFail = JSON.parse(fs.readFileSync(statusFilePath, 'utf8'));
  assert.equal(statusAfterFail.bypassed, true);
  assert.equal(statusAfterFail.reason, 'proxy_probe_unavailable');
  assert.equal(statusAfterFail.proxyUrlRedacted, 'http://127.0.0.1:7898');

  if (process.platform === 'win32') {
    const psExe = path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    if (fs.existsSync(psExe)) {
      const parseCmd = "$errs=$null; [void][System.Management.Automation.Language.Parser]::ParseFile($env:AG_TEST_PS, [ref]$null, [ref]$errs); if ($errs -and $errs.Count -gt 0) { $errs | ForEach-Object { Write-Error $_.Message }; exit 1 }";
      const psParse = spawnSync(psExe, ['-NoProfile', '-NonInteractive', '-Command', parseCmd], {
        encoding: 'utf8',
        windowsHide: true,
        timeout: 10000,
        env: { ...process.env, AG_TEST_PS: workerPsPath }
      });
      assert.equal(psParse.status, 0, psParse.stderr);

      fs.writeFileSync(statusFilePath, JSON.stringify(staleHealthy, null, 2), 'utf8');
      const psJobPath = path.join(tmpDir, 'job-ps-missing-probe.json');
      fs.writeFileSync(psJobPath, JSON.stringify({
        execPath: '',
        portFile: '',
        ackPath: path.join(tmpDir, 'ack-ps.json'),
        baseArgs: [],
        proxyArgs: [],
        proxyEnabled: true,
        proxyUrl: 'http://carol:pw123@127.0.0.1:7899',
        probeScriptPath: path.join(tmpDir, 'still-missing-probe.js'),
        statusFilePath,
        env: {},
        unsetEnv: ['ELECTRON_RUN_AS_NODE', 'NODE_OPTIONS', 'NODE_CHANNEL_FD'],
        managedProxyKeys: ['HTTP_PROXY']
      }), 'utf8');
      const psRun = spawnSync(psExe, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', workerPsPath, '-JobPath', psJobPath], {
        encoding: 'utf8',
        windowsHide: true,
        timeout: 15000
      });
      assert.equal(psRun.status, 0, psRun.stderr);
      const statusAfterPs = JSON.parse(fs.readFileSync(statusFilePath, 'utf8'));
      assert.equal(statusAfterPs.bypassed, true);
      assert.equal(statusAfterPs.reason, 'proxy_probe_unavailable');
      assert.equal(statusAfterPs.entry, 'windows-relaunch');
      assert.equal(statusAfterPs.proxyUrlRedacted, 'http://127.0.0.1:7899');
      assert.ok(!JSON.stringify(statusAfterPs).includes('pw123'));
    }
  }
});

test('R31-06A: readExternalToolsIndex supports builtin sqlite and system node subprocess fallback', (t) => {
  const { DatabaseSync } = require('node:sqlite');
  const tmpDir = makeTempDir('acv-r31-06-sqlite-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const homeDir = path.join(tmpDir, 'home');
  const stateDir = path.join(tmpDir, 'state');
  const toolsDir = path.join(homeDir, '.antigravity_tools');
  fs.mkdirSync(toolsDir, { recursive: true });
  const sqlitePath = path.join(toolsDir, 'antigravity_accounts.sqlite');

  const db = new DatabaseSync(sqlitePath);
  db.exec('CREATE TABLE summaries (account_id TEXT, email TEXT, name TEXT, created_at INTEGER, last_used INTEGER, plan_type TEXT)');
  db.prepare('INSERT INTO summaries (account_id, email, name, created_at, last_used, plan_type) VALUES (?, ?, ?, ?, ?, ?)')
    .run('acc-1', 'sqlite-one@example.com', 'SQLite One', 1700000000, 1700000100, 'PRO');
  db.prepare('INSERT INTO summaries (account_id, email, name, created_at, last_used, plan_type) VALUES (?, ?, ?, ?, ?, ?)')
    .run('acc-2', 'sqlite-two@example.com', 'SQLite Two', 1700000200, 1700000300, 'FREE');
  db.close();

  const builtinRes = readExternalToolsSqliteRows(sqlitePath);
  assert.equal(builtinRes.ok, true);
  assert.equal(builtinRes.channel, 'builtin');
  assert.equal(builtinRes.rows.length, 2);

  const fallbackRes = readExternalToolsSqliteRows(sqlitePath, {
    getSqliteSyncCtor: () => null,
    resolveSystemNodeBinary: () => process.execPath
  });
  assert.equal(fallbackRes.ok, true);
  assert.equal(fallbackRes.channel, 'system_node');
  assert.equal(fallbackRes.rows.length, 2);
  assert.equal(fallbackRes.rows[0].email, 'sqlite-one@example.com');

  const unavailableRes = readExternalToolsSqliteRows(sqlitePath, {
    getSqliteSyncCtor: () => null,
    resolveSystemNodeBinary: () => ''
  });
  assert.equal(unavailableRes.ok, false);
  assert.equal(unavailableRes.channel, 'unavailable');

  const mgr = createAccountsManager({
    stateDir,
    homeDir,
    disableOsKeyring: true,
    getSqliteSyncCtor: () => null,
    resolveSystemNodeBinary: () => process.execPath
  });
  const listed = mgr.listAntigravityToolsAccounts();
  assert.equal(listed.ok, true);
  assert.equal(listed.count, 2);
  assert.deepEqual(
    listed.accounts.map((a) => a.email).sort(),
    ['sqlite-one@example.com', 'sqlite-two@example.com']
  );

  const imp = mgr.importFromAntigravityTools();
  assert.equal(imp.ok, true);
  assert.equal(imp.importedCount, 2);
});

test('R31-06B: importFromAntigravityTools preserves authInvalid when refresh_token is absent and clears only with credential', (t) => {
  const tmpDir = makeTempDir('acv-r31-06-auth-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const homeDir = path.join(tmpDir, 'home');
  const stateDir = path.join(tmpDir, 'state');
  const toolsDir = path.join(homeDir, '.antigravity_tools');
  const detailsDir = path.join(toolsDir, 'accounts');
  fs.mkdirSync(detailsDir, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });

  fs.writeFileSync(path.join(stateDir, 'accounts_v1.json'), JSON.stringify({
    version: 1,
    activeAccountEmail: 'broken@example.com',
    accounts: {
      'broken@example.com': {
        email: 'broken@example.com',
        name: 'Broken User',
        source: 'manual',
        credential: { accessToken: '', refreshToken: '', expiresAt: null, idToken: '' },
        authInvalid: true,
        authError: 'invalid_grant_expired',
        addedAtMs: 1700000000000
      },
      'recover@example.com': {
        email: 'recover@example.com',
        name: 'Recover User',
        source: 'manual',
        credential: { accessToken: '', refreshToken: '', expiresAt: null, idToken: '' },
        authInvalid: true,
        authError: 'token_revoked',
        addedAtMs: 1700000000000
      }
    }
  }, null, 2), 'utf8');

  fs.writeFileSync(path.join(toolsDir, 'accounts.json'), JSON.stringify({
    accounts: [
      { id: 'id-broken', email: 'broken@example.com', name: 'Broken Updated' },
      { id: 'id-recover', email: 'recover@example.com', name: 'Recover Updated' }
    ]
  }, null, 2), 'utf8');

  fs.writeFileSync(path.join(detailsDir, 'id-broken.json'), JSON.stringify({
    email: 'broken@example.com',
    name: 'Broken Updated',
    token: { access_token: 'only-access-no-refresh' }
  }, null, 2), 'utf8');

  fs.writeFileSync(path.join(detailsDir, 'id-recover.json'), JSON.stringify({
    email: 'recover@example.com',
    name: 'Recover Updated',
    token: { access_token: 'fresh-access', refresh_token: 'fresh-refresh-token' }
  }, null, 2), 'utf8');

  const mgr = createAccountsManager({
    stateDir,
    homeDir,
    disableOsKeyring: true
  });
  const imp = mgr.importFromAntigravityTools();
  assert.equal(imp.ok, true);
  assert.equal(imp.importedCount, 2);
  assert.equal(imp.credentialsImportedCount, 1);

  const persisted = JSON.parse(fs.readFileSync(path.join(stateDir, 'accounts_v1.json'), 'utf8'));
  assert.equal(persisted.accounts['broken@example.com'].authInvalid, true);
  assert.equal(persisted.accounts['broken@example.com'].authError, 'invalid_grant_expired');
  assert.equal(persisted.accounts['recover@example.com'].authInvalid, false);
  assert.equal(persisted.accounts['recover@example.com'].authError, null);
});

test('R31-06C: saveStore uses sleepSyncBrief instead of raw Atomics.wait and tolerates lock contention safely', (t) => {
  const accountsSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-accounts.js'), 'utf8');
  const saveStoreMatch = accountsSrc.match(/function saveStore\(store\) \{[\s\S]*?\n  \}/);
  assert.ok(saveStoreMatch, 'saveStore function should exist');
  assert.ok(saveStoreMatch[0].includes('sleepSyncBrief(20)'));
  assert.ok(!saveStoreMatch[0].includes('Atomics.wait'));
  assert.ok(!saveStoreMatch[0].includes('SharedArrayBuffer'));

  const tmpDir = makeTempDir('acv-r31-06-lock-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const stateDir = path.join(tmpDir, 'state');
  fs.mkdirSync(stateDir, { recursive: true });
  fs.writeFileSync(
    path.join(stateDir, 'accounts_v1.lock'),
    JSON.stringify({ pid: 999999, token: 'busy', acquiredAtMs: Date.now() }),
    'utf8'
  );

  const origAtomicsWait = Atomics.wait;
  Atomics.wait = () => {
    throw new TypeError('Atomics.wait cannot be called in this context');
  };
  t.after(() => {
    Atomics.wait = origAtomicsWait;
  });

  const mgr = createAccountsManager({ stateDir, disableOsKeyring: true });
  const res = mgr.markAccountSuspended('locktest@example.com', 'TEST_LOCK_FALLBACK');
  assert.equal(res.ok, true);
  const stored = JSON.parse(fs.readFileSync(path.join(stateDir, 'accounts_v1.json'), 'utf8'));
  assert.equal(stored.accounts['locktest@example.com'].suspended, true);
});
