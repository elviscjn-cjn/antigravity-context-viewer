'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');

const launcher = require('../lib/meter-cli-launcher');
const companion = require('../lib/meter-cli-companion');

function makeTempDir(prefix = 'acv-w17-pro1-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('R17-01: 三阶段分级账号匹配杜绝前缀串号越权并拒绝歧义前缀', async (t) => {
  const tmpDir = makeTempDir('acv-w17-match-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const stateDir = path.join(tmpDir, 'state');
  const profilesDir = path.join(tmpDir, '.gemini', 'antigravity-cli', 'profiles');
  fs.mkdirSync(stateDir, { recursive: true });

  const accountsMap = {
    'elvisbeiyong123@gmail.com': {
      email: 'elvisbeiyong123@gmail.com',
      alias: 'backup-main',
      credential: { accessToken: 'tok_backup_1234', refreshToken: 'ref_backup_1234' }
    },
    'elvis@gmail.com': {
      email: 'elvis@gmail.com',
      alias: 'primary',
      credential: { accessToken: 'tok_primary_5678', refreshToken: 'ref_primary_5678' }
    },
    'dev-unique@example.com': {
      email: 'dev-unique@example.com',
      aliases: ['devbox', 'work-cli'],
      credential: { accessToken: 'tok_dev_9999', refreshToken: 'ref_dev_9999' }
    }
  };

  fs.writeFileSync(
    path.join(stateDir, 'accounts_v1.json'),
    JSON.stringify({ version: 1, accounts: accountsMap }),
    'utf8'
  );

  const exactLocal = await launcher.resolveCliAccountProfile('elvis', {
    stateDir,
    homeDir: tmpDir,
    cliProfilesDir: profilesDir
  });
  assert.equal(exactLocal.ok, true);
  assert.equal(exactLocal.email, 'elvis@gmail.com');
  const writtenTok = JSON.parse(fs.readFileSync(exactLocal.tokenFile, 'utf8'));
  assert.equal(writtenTok.token.access_token, 'tok_primary_5678');
  assert.equal(writtenTok.id_token_email, 'elvis@gmail.com');

  const exactCaseEmail = await launcher.resolveCliAccountProfile('ELVISBEIYONG123@GMAIL.COM', {
    stateDir,
    homeDir: tmpDir,
    cliProfilesDir: profilesDir
  });
  assert.equal(exactCaseEmail.ok, true);
  assert.equal(exactCaseEmail.email, 'elvisbeiyong123@gmail.com');

  const exactAlias = await launcher.resolveCliAccountProfile('work-cli', {
    stateDir,
    homeDir: tmpDir,
    cliProfilesDir: profilesDir
  });
  assert.equal(exactAlias.ok, true);
  assert.equal(exactAlias.email, 'dev-unique@example.com');

  const uniquePrefix = await launcher.resolveCliAccountProfile('dev-uni', {
    stateDir,
    homeDir: tmpDir,
    cliProfilesDir: profilesDir
  });
  assert.equal(uniquePrefix.ok, true);
  assert.equal(uniquePrefix.email, 'dev-unique@example.com');

  const ambiguousPrefix = await launcher.resolveCliAccountProfile('elv', {
    stateDir,
    homeDir: tmpDir,
    cliProfilesDir: profilesDir
  });
  assert.equal(ambiguousPrefix.ok, false);
  assert.equal(ambiguousPrefix.code, 'ACCOUNT_AMBIGUOUS');
  assert.deepEqual(
    (ambiguousPrefix.candidates || []).slice().sort(),
    ['elvis@gmail.com', 'elvisbeiyong123@gmail.com']
  );

  const dupLocalMap = {
    'elvis@gmail.com': {
      email: 'elvis@gmail.com',
      credential: { accessToken: 'tok_g', refreshToken: 'ref_g' }
    },
    'elvis@outlook.com': {
      email: 'elvis@outlook.com',
      credential: { accessToken: 'tok_o', refreshToken: 'ref_o' }
    }
  };
  const dupLocalRes = launcher.matchAccountRecord(dupLocalMap, 'elvis');
  assert.equal(dupLocalRes.ok, false);
  assert.equal(dupLocalRes.code, 'ACCOUNT_AMBIGUOUS');
  assert.equal(dupLocalRes.candidates.length, 2);

  const exactAmongDupLocal = launcher.matchAccountRecord(dupLocalMap, 'ELVIS@OUTLOOK.COM');
  assert.equal(exactAmongDupLocal.ok, true);
  assert.equal(exactAmongDupLocal.matchStage, 'exact_email');
  assert.equal(exactAmongDupLocal.account.email, 'elvis@outlook.com');

  const noLocalMultiPrefixMap = {
    'elvisbeiyong123@gmail.com': {
      email: 'elvisbeiyong123@gmail.com',
      credential: { accessToken: 'tok_a', refreshToken: 'ref_a' }
    },
    'elviswork@gmail.com': {
      email: 'elviswork@gmail.com',
      credential: { accessToken: 'tok_b', refreshToken: 'ref_b' }
    }
  };
  const multiPrefixRes = launcher.matchAccountRecord(noLocalMultiPrefixMap, 'elvis');
  assert.equal(multiPrefixRes.ok, false);
  assert.equal(multiPrefixRes.code, 'ACCOUNT_AMBIGUOUS');
  assert.equal(multiPrefixRes.candidates.length, 2);
});

test('R17-01: macOS osascript 与 Linux 终端启动串完整导出扩容上下文环境变量与 unset NO_COLOR', async (t) => {
  const tmpDir = makeTempDir('acv-w17-env-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const stateDir = path.join(tmpDir, 'state');
  const profilesDir = path.join(tmpDir, '.gemini', 'antigravity-cli', 'profiles');
  fs.mkdirSync(stateDir, { recursive: true });

  fs.writeFileSync(
    path.join(stateDir, 'custom_plan_v1.json'),
    JSON.stringify({
      version: '1.1.0',
      contextPreferences: {
        'gemini-4-carbon-high': { mode: 'fixed', limitTokens: 512000 }
      }
    }),
    'utf8'
  );
  fs.writeFileSync(
    path.join(stateDir, 'accounts_v1.json'),
    JSON.stringify({
      version: 1,
      accounts: {
        'elvis@gmail.com': {
          email: 'elvis@gmail.com',
          credential: { accessToken: 'mock_tok_env', refreshToken: 'mock_ref_env' }
        }
      }
    }),
    'utf8'
  );

  const fakeCli = path.join(tmpDir, 'agy');
  fs.writeFileSync(fakeCli, '#!/bin/sh\necho ok\n', { mode: 0o755 });

  for (const account of [null, 'elvis@gmail.com']) {
    const macRes = await launcher.launchCliSession({
      platform: 'darwin',
      _inspectAppleScript: true,
      cliPath: fakeCli,
      cwd: tmpDir,
      homeDir: tmpDir,
      stateDir,
      cliProfilesDir: profilesDir,
      account,
      model: 'gemini-4-carbon-high',
      sessionId: 'sess-w17-mac-001'
    });
    assert.equal(macRes.ok, true);
    assert.ok(macRes.shellCmd.includes('unset NO_COLOR'));
    assert.ok(macRes.shellCmd.includes('AG_METER_CLI_MODEL_CONTEXT='));
    assert.ok(macRes.shellCmd.includes("AG_CONTEXT_LIMIT='512000'"));
    assert.ok(macRes.shellCmd.includes("AG_CLI_SESSION_ID='sess-w17-mac-001'"));
    assert.ok(macRes.appleScript.includes('unset NO_COLOR'));
    assert.ok(macRes.appleScript.includes('AG_METER_CLI_MODEL_CONTEXT='));
    assert.ok(macRes.appleScript.includes("AG_CONTEXT_LIMIT='512000'"));
    assert.ok(macRes.appleScript.includes("AG_CLI_SESSION_ID='sess-w17-mac-001'"));
    if (account) {
      assert.ok(macRes.shellCmd.includes('unset JETSKI_OAUTH_TOKEN'));
    }

    const linuxRes = await launcher.launchCliSession({
      platform: 'linux',
      _inspectLinuxCommand: true,
      cliPath: fakeCli,
      cwd: tmpDir,
      homeDir: tmpDir,
      stateDir,
      cliProfilesDir: profilesDir,
      account,
      model: 'gemini-4-carbon-high',
      sessionId: 'sess-w17-linux-001'
    });
    assert.equal(linuxRes.ok, true);
    assert.ok(linuxRes.shellCmd.includes('unset NO_COLOR'));
    assert.ok(linuxRes.shellCmd.includes('AG_METER_CLI_MODEL_CONTEXT='));
    assert.ok(linuxRes.shellCmd.includes("AG_CONTEXT_LIMIT='512000'"));
    assert.ok(linuxRes.shellCmd.includes("AG_CLI_SESSION_ID='sess-w17-linux-001'"));
    if (account) {
      assert.ok(linuxRes.shellCmd.includes('unset JETSKI_OAUTH_TOKEN'));
    }
  }
});

test('R17-01: writeSecureTokenFile 同目录随机临时文件 0o600 原子 rename 且失败清理无残留', (t) => {
  const tmpDir = makeTempDir('acv-w17-token-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const targetFile = path.join(tmpDir, 'antigravity-oauth-token');
  const ops = [];
  const spyFs = {
    ...fs,
    writeFileSync: (p, data, opts) => {
      ops.push({ op: 'write', p, mode: opts?.mode });
      return fs.writeFileSync(p, data, opts);
    },
    chmodSync: (p, mode) => {
      ops.push({ op: 'chmod', p, mode });
    },
    renameSync: (src, dst) => {
      ops.push({ op: 'rename', src, dst });
      return fs.renameSync(src, dst);
    }
  };

  launcher.writeSecureTokenFile(targetFile, '{"token":"atomic-ok"}', {
    _fs: spyFs,
    _platform: 'linux'
  });

  const writeOp = ops.find((x) => x.op === 'write');
  const renameOp = ops.find((x) => x.op === 'rename');
  assert.ok(writeOp);
  assert.ok(renameOp);
  assert.equal(writeOp.mode, 0o600);
  assert.equal(path.dirname(writeOp.p), path.dirname(path.resolve(targetFile)));
  assert.notEqual(path.resolve(writeOp.p), path.resolve(targetFile));
  assert.equal(path.resolve(renameOp.src), path.resolve(writeOp.p));
  assert.equal(path.resolve(renameOp.dst), path.resolve(targetFile));

  const chmodBeforeRename = ops.findIndex((x) => x.op === 'chmod' && path.resolve(x.p) === path.resolve(writeOp.p) && x.mode === 0o600);
  const renameIdx = ops.findIndex((x) => x.op === 'rename');
  assert.ok(chmodBeforeRename >= 0 && chmodBeforeRename < renameIdx);
  assert.equal(fs.readFileSync(targetFile, 'utf8'), '{"token":"atomic-ok"}');
  assert.deepEqual(fs.readdirSync(tmpDir), ['antigravity-oauth-token']);

  const failFs = {
    ...fs,
    renameSync: () => {
      const err = new Error('simulated EIO');
      err.code = 'EIO';
      throw err;
    }
  };
  assert.throws(
    () => launcher.writeSecureTokenFile(targetFile, '{"token":"corrupt-attempt"}', { _fs: failFs, _platform: 'linux' }),
    /simulated EIO/
  );
  assert.equal(fs.readFileSync(targetFile, 'utf8'), '{"token":"atomic-ok"}');
  assert.deepEqual(fs.readdirSync(tmpDir), ['antigravity-oauth-token']);
});

test('R17-01: Windows 并发启动唯一 CWD 探针文件名防互删，且测试模式提前拦截零孤儿脚本残留', async (t) => {
  const tmpDir = makeTempDir('acv-w17-win-probe-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const fakeCli = path.join(tmpDir, 'agy.cmd');
  const fakeHelper = path.join(tmpDir, 'cli-window-helper.exe');
  fs.writeFileSync(fakeCli, '@echo off\r\necho ok\r\n', 'utf8');
  fs.writeFileSync(fakeHelper, 'MZ-mock', 'utf8');

  const blockedState1 = path.join(tmpDir, 'state-blocked-no-helper');
  const blockedRes1 = await launcher.launchCliSession({
    platform: 'win32',
    cliPath: fakeCli,
    cwd: tmpDir,
    stateDir: blockedState1,
    helperPath: path.join(tmpDir, 'missing.exe'),
    _env: { AG_METER_TEST_MODE: '1' }
  });
  assert.equal(blockedRes1.ok, false);
  assert.equal(blockedRes1.code, 'BLOCKED_IN_TEST_MODE');
  const leftover1 = fs.existsSync(blockedState1)
    ? fs.readdirSync(blockedState1).filter((n) => n.endsWith('.cmd'))
    : [];
  assert.deepEqual(leftover1, []);

  const blockedState2 = path.join(tmpDir, 'state-blocked-with-helper');
  const blockedRes2 = await launcher.launchCliSession({
    platform: 'win32',
    cliPath: fakeCli,
    cwd: tmpDir,
    stateDir: blockedState2,
    helperPath: fakeHelper,
    _checkNetFx: () => ({ available: true, release: 533320 }),
    _env: { AG_METER_TEST_MODE: '1' }
  });
  assert.equal(blockedRes2.ok, false);
  assert.equal(blockedRes2.code, 'BLOCKED_IN_TEST_MODE');
  const leftover2 = fs.existsSync(blockedState2)
    ? fs.readdirSync(blockedState2).filter((n) => n.endsWith('.cmd'))
    : [];
  assert.deepEqual(leftover2, []);

  const blockedState3 = path.join(tmpDir, 'state-blocked-helper-fallback');
  const blockedRes3 = await launcher.launchCliSession({
    platform: 'win32',
    cliPath: fakeCli,
    cwd: tmpDir,
    stateDir: blockedState3,
    helperPath: fakeHelper,
    _checkNetFx: () => ({ available: true, release: 533320 }),
    _execFile: (_f, _a, _o, cb) => cb(new Error('helper fail'), '', ''),
    _env: { AG_METER_TEST_MODE: '1' }
  });
  assert.equal(blockedRes3.ok, false);
  assert.equal(blockedRes3.code, 'BLOCKED_IN_TEST_MODE');
  const leftover3 = fs.existsSync(blockedState3)
    ? fs.readdirSync(blockedState3).filter((n) => n.endsWith('.cmd'))
    : [];
  assert.deepEqual(leftover3, []);

  const concurrentState = path.join(tmpDir, 'state-concurrent');
  const spawnMock = () => ({ pid: 88001, unref() {} });
  const [launchA, launchB] = await Promise.all([
    launcher.launchCliSession({
      platform: 'win32',
      cliPath: fakeCli,
      cwd: tmpDir,
      stateDir: concurrentState,
      helperPath: path.join(tmpDir, 'missing.exe'),
      _spawn: spawnMock
    }),
    launcher.launchCliSession({
      platform: 'win32',
      cliPath: fakeCli,
      cwd: tmpDir,
      stateDir: concurrentState,
      helperPath: path.join(tmpDir, 'missing.exe'),
      _spawn: spawnMock
    })
  ]);
  assert.equal(launchA.ok, true);
  assert.equal(launchB.ok, true);
  assert.match(path.basename(launchA.probeFile), /^last-cli-cwd-.*\.txt$/);
  assert.match(path.basename(launchB.probeFile), /^last-cli-cwd-.*\.txt$/);
  assert.notEqual(path.resolve(launchA.probeFile), path.resolve(launchB.probeFile));

  fs.writeFileSync(launchA.probeFile, tmpDir, 'utf8');
  const launchC = await launcher.launchCliSession({
    platform: 'win32',
    cliPath: fakeCli,
    cwd: tmpDir,
    stateDir: concurrentState,
    helperPath: path.join(tmpDir, 'missing.exe'),
    _spawn: spawnMock
  });
  assert.equal(launchC.ok, true);
  assert.equal(fs.existsSync(launchA.probeFile), true);
});

test('R17-02: recordProcessSessionBinding 与 removeProcessSessionBinding 加锁直读最新磁盘快照且多进程并发无丢失', async (t) => {
  const tmpDir = makeTempDir('acv-w17-lock-');
  t.after(() => {
    companion.clearCompanionCaches();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  companion.clearCompanionCaches();
  const regPath = path.join(tmpDir, '.cli-process-sessions.json');
  const lockCalls = [];
  const spyLock = (targetPath, fn) => {
    lockCalls.push(path.resolve(targetPath));
    return fn();
  };

  const now = Date.now();
  const r1 = companion.recordProcessSessionBinding({
    pid: 31001,
    sessionId: 'sess-31001',
    cwd: tmpDir,
    stateDir: tmpDir,
    now,
    isPidAliveFn: () => true,
    _withFileLockSync: spyLock
  });
  assert.equal(r1.ok, true);
  assert.equal(lockCalls.length, 1);
  assert.equal(lockCalls[0], path.resolve(regPath));

  const externalReg = JSON.parse(fs.readFileSync(regPath, 'utf8'));
  externalReg['31002'] = {
    pid: 31002,
    sessionId: 'sess-external-sibling',
    cwd: tmpDir,
    updatedAt: now
  };
  fs.writeFileSync(regPath, JSON.stringify(externalReg, null, 2) + '\n', 'utf8');

  const r2 = companion.recordProcessSessionBinding({
    pid: 31003,
    sessionId: 'sess-31003',
    cwd: tmpDir,
    stateDir: tmpDir,
    now: now + 1000,
    isPidAliveFn: () => true,
    _withFileLockSync: spyLock
  });
  assert.equal(r2.ok, true);
  assert.equal(lockCalls.length, 2);

  const afterRecord = JSON.parse(fs.readFileSync(regPath, 'utf8'));
  assert.equal(afterRecord['31001']?.sessionId, 'sess-31001');
  assert.equal(afterRecord['31002']?.sessionId, 'sess-external-sibling');
  assert.equal(afterRecord['31003']?.sessionId, 'sess-31003');

  afterRecord['31004'] = {
    pid: 31004,
    sessionId: 'sess-external-before-remove',
    cwd: tmpDir,
    updatedAt: now + 1500
  };
  fs.writeFileSync(regPath, JSON.stringify(afterRecord, null, 2) + '\n', 'utf8');

  const rmRes = companion.removeProcessSessionBinding(31001, {
    stateDir: tmpDir,
    now: now + 2000,
    isPidAliveFn: () => true,
    _withFileLockSync: spyLock
  });
  assert.equal(rmRes.ok, true);
  assert.equal(lockCalls.length, 3);

  const afterRemove = JSON.parse(fs.readFileSync(regPath, 'utf8'));
  assert.equal(afterRemove['31001'], undefined);
  assert.equal(afterRemove['31002']?.sessionId, 'sess-external-sibling');
  assert.equal(afterRemove['31003']?.sessionId, 'sess-31003');
  assert.equal(afterRemove['31004']?.sessionId, 'sess-external-before-remove');

  const multiDir = path.join(tmpDir, 'multi-proc');
  fs.mkdirSync(multiDir, { recursive: true });
  const companionPath = path.resolve(__dirname, '..', 'lib', 'meter-cli-companion.js');
  const workerScript = `
    const c = require(${JSON.stringify(companionPath)});
    const pid = Number(process.argv[1]);
    const action = process.argv[2];
    const dir = process.argv[3];
    const res = action === 'record'
      ? c.recordProcessSessionBinding({ pid, sessionId: 'sess-' + pid, cwd: dir, stateDir: dir, isPidAliveFn: () => true })
      : c.removeProcessSessionBinding(pid, { stateDir: dir, isPidAliveFn: () => true });
    if (!res.ok) process.exit(2);
  `;

  const spawnWorker = (pid, action) => new Promise((resolve, reject) => {
    const child = cp.spawn(process.execPath, ['-e', workerScript, String(pid), action, multiDir], {
      env: { ...process.env, AG_METER_TEST_MODE: '1' },
      windowsHide: true,
      stdio: 'pipe'
    });
    let errText = '';
    child.stderr.on('data', (d) => { errText += String(d); });
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`worker ${action} ${pid} exited ${code}: ${errText}`));
    });
  });

  const pids = [41001, 41002, 41003, 41004, 41005, 41006];
  await Promise.all(pids.map((p) => spawnWorker(p, 'record')));
  const multiRegAfterAdd = JSON.parse(fs.readFileSync(path.join(multiDir, '.cli-process-sessions.json'), 'utf8'));
  for (const p of pids) {
    assert.equal(multiRegAfterAdd[String(p)]?.sessionId, `sess-${p}`);
  }

  await Promise.all([spawnWorker(41002, 'remove'), spawnWorker(41005, 'remove')]);
  const multiRegAfterRemove = JSON.parse(fs.readFileSync(path.join(multiDir, '.cli-process-sessions.json'), 'utf8'));
  assert.equal(multiRegAfterRemove['41002'], undefined);
  assert.equal(multiRegAfterRemove['41005'], undefined);
  for (const p of [41001, 41003, 41004, 41006]) {
    assert.equal(multiRegAfterRemove[String(p)]?.sessionId, `sess-${p}`);
  }
  const strayFiles = fs.readdirSync(multiDir).filter((n) => n.endsWith('.lock') || n.endsWith('.tmp'));
  assert.deepEqual(strayFiles, []);
});

test('R17-02: runAsWatcher 严格遵守 noProcessExit 解绑信号监听且 timer.unref 防止阻塞退出', (t) => {
  const tmpDir = makeTempDir('acv-w17-watcher-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const origExit = process.exit;
  let exitCalls = 0;
  process.exit = () => {
    exitCalls += 1;
  };
  t.after(() => {
    process.exit = origExit;
  });

  const baseSigInt = process.listenerCount('SIGINT');
  const baseSigTerm = process.listenerCount('SIGTERM');
  const baseExit = process.listenerCount('exit');

  let targetAlive = true;
  const writes = [];
  const fakeStdout = { isTTY: true, write: (s) => writes.push(String(s)) };
  const fakeStderr = { isTTY: false, write: () => {} };

  companion.recordProcessSessionBinding({
    pid: 52001,
    sessionId: 'sess-watch-target',
    cwd: tmpDir,
    stateDir: tmpDir,
    isPidAliveFn: () => true
  });

  const watcher = companion.runCompanion({
    targetPid: 52001,
    cwd: tmpDir,
    stateDir: tmpDir,
    agCliDir: path.join(tmpDir, 'cli'),
    agDir: path.join(tmpDir, 'ag'),
    interval: 5000,
    noProcessExit: true,
    stdout: fakeStdout,
    stderr: fakeStderr,
    isPidAliveFn: (pid) => (pid === 52001 ? targetAlive : true)
  });

  assert.equal(process.listenerCount('SIGINT'), baseSigInt + 1);
  assert.equal(process.listenerCount('SIGTERM'), baseSigTerm + 1);
  assert.equal(process.listenerCount('exit'), baseExit + 1);

  targetAlive = false;
  watcher.tick();

  assert.equal(exitCalls, 0);
  assert.equal(process.listenerCount('SIGINT'), baseSigInt);
  assert.equal(process.listenerCount('SIGTERM'), baseSigTerm);
  assert.equal(process.listenerCount('exit'), baseExit);
  assert.equal(companion.getProcessSessionBinding(52001, { stateDir: tmpDir }), null);
  assert.ok(writes.some((w) => w.includes('Antigravity CLI')));

  const watcherDeadInit = companion.runCompanion({
    targetPid: 52002,
    cwd: tmpDir,
    stateDir: tmpDir,
    agCliDir: path.join(tmpDir, 'cli'),
    agDir: path.join(tmpDir, 'ag'),
    interval: 5000,
    noProcessExit: true,
    stdout: fakeStdout,
    stderr: fakeStderr,
    isPidAliveFn: () => false
  });
  assert.equal(exitCalls, 0);
  assert.equal(process.listenerCount('SIGINT'), baseSigInt);
  assert.equal(process.listenerCount('SIGTERM'), baseSigTerm);
  assert.equal(process.listenerCount('exit'), baseExit);
  watcherDeadInit.stop();

  let parentAlive = true;
  const watcherParent = companion.runCompanion({
    parentPid: 52003,
    cwd: tmpDir,
    stateDir: tmpDir,
    agCliDir: path.join(tmpDir, 'cli'),
    agDir: path.join(tmpDir, 'ag'),
    interval: 5000,
    noProcessExit: true,
    stdout: fakeStdout,
    stderr: fakeStderr,
    isPidAliveFn: (pid) => (pid === 52003 ? parentAlive : true)
  });
  assert.equal(process.listenerCount('SIGINT'), baseSigInt + 1);
  parentAlive = false;
  watcherParent.tick();
  assert.equal(exitCalls, 0);
  assert.equal(process.listenerCount('SIGINT'), baseSigInt);
  assert.equal(process.listenerCount('SIGTERM'), baseSigTerm);
  assert.equal(process.listenerCount('exit'), baseExit);

  const companionPath = path.resolve(__dirname, '..', 'lib', 'meter-cli-companion.js');
  const unrefProbe = cp.spawnSync(
    process.execPath,
    [
      '-e',
      `const c = require(${JSON.stringify(companionPath)});
       c.runCompanion({
         targetPid: process.pid,
         cwd: ${JSON.stringify(tmpDir)},
         stateDir: ${JSON.stringify(tmpDir)},
         agCliDir: ${JSON.stringify(path.join(tmpDir, 'cli'))},
         agDir: ${JSON.stringify(path.join(tmpDir, 'ag'))},
         interval: 60000,
         noProcessExit: true
       });`
    ],
    {
      env: { ...process.env, AG_METER_TEST_MODE: '1' },
      timeout: 5000,
      windowsHide: true,
      encoding: 'utf8'
    }
  );
  assert.equal(unrefProbe.status, 0, `timer.unref 应允许进程立即自然退出，stderr=${unrefProbe.stderr}`);
});

test('R17-02: setTerminalTitle 完整剥离 C0、DEL 与 C1 控制符全集 [\\x00-\\x1f\\x7f-\\x9f]', () => {
  const writes = [];
  const ttyOut = { isTTY: true, write: (chunk) => writes.push(String(chunk)) };
  const silentErr = { isTTY: false, write: () => {} };

  const dirtyTitle = 'CTX\x00\x07\x1b[31m\x7f\x80\x85\x90\x9b2J\x9c\x9d0;pwn\x9fOK 中文';
  companion.setTerminalTitle(dirtyTitle, { stdout: ttyOut, stderr: silentErr });

  assert.equal(writes.length, 1);
  const frame = writes[0];
  assert.ok(frame.startsWith('\x1b]0;'));
  assert.ok(frame.endsWith('\x07'));
  const payload = frame.slice(4, -1);
  assert.equal(/[\x00-\x1f\x7f-\x9f]/.test(payload), false);
  assert.ok(payload.includes('CTX'));
  assert.ok(payload.includes('OK 中文'));

  const onlyC1Writes = [];
  companion.setTerminalTitle('\x80\x90\x9b\x9c\x9d\x9f', {
    stdout: { isTTY: true, write: (s) => onlyC1Writes.push(String(s)) },
    stderr: silentErr
  });
  assert.equal(onlyC1Writes.length, 0);
});
