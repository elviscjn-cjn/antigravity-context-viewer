'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const accountsMod = require('../lib/meter-accounts');
const liveHostMod = require('../lib/live-host');
const cliAdapterMod = require('../lib/meter-cli-adapter');

function makeTempDir(prefix = 'acm-rsi-w2-pro1-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function listResidualTmpFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  const walk = (currentDir) => {
    for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.name.endsWith('.tmp') || entry.name.includes('.tmp-')) {
        results.push(fullPath);
      }
    }
  };
  walk(dir);
  return results;
}

function createTransientRenameFs(failCodes) {
  const queue = [...failCodes];
  const renameAttempts = [];
  const writePaths = [];
  const fsImpl = {
    mkdirSync: (...args) => fs.mkdirSync(...args),
    existsSync: (...args) => fs.existsSync(...args),
    statSync: (...args) => fs.statSync(...args),
    lstatSync: (...args) => fs.lstatSync(...args),
    readFileSync: (...args) => fs.readFileSync(...args),
    unlinkSync: (...args) => fs.unlinkSync(...args),
    chmodSync: (...args) => fs.chmodSync(...args),
    openSync: (...args) => fs.openSync(...args),
    fstatSync: (...args) => fs.fstatSync(...args),
    readSync: (...args) => fs.readSync(...args),
    closeSync: (...args) => fs.closeSync(...args),
    writeFileSync: (filePath, ...rest) => {
      writePaths.push(String(filePath));
      return fs.writeFileSync(filePath, ...rest);
    },
    renameSync: (src, dest) => {
      renameAttempts.push({ src: String(src), dest: String(dest) });
      if (queue.length > 0) {
        const code = queue.shift();
        const err = new Error(`mock transient ${code}`);
        err.code = code;
        throw err;
      }
      return fs.renameSync(src, dest);
    }
  };
  return { fsImpl, renameAttempts, writePaths };
}

test('meter-accounts 切号与回滚源码门禁: 零裸 fs.writeFileSync 覆写且统一 0o600 原子写', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-accounts.js'), 'utf8');
  const writeMatches = src.match(/\bfs\.writeFileSync\s*\(/g) || [];
  assert.equal(writeMatches.length, 1);

  const applyIdx = src.indexOf('applyCredential({');
  const restoreIdx = src.indexOf('restoreSnapshot(snap)');
  const openExternalIdx = src.indexOf('function openExternalUrlWithOsFallback(');
  assert.ok(applyIdx > 0 && restoreIdx > applyIdx && openExternalIdx > restoreIdx);

  const applyBody = src.slice(applyIdx, restoreIdx);
  const restoreBody = src.slice(restoreIdx, openExternalIdx);
  assert.doesNotMatch(applyBody, /\bfs\.writeFileSync\s*\(/);
  assert.doesNotMatch(restoreBody, /\bfs\.writeFileSync\s*\(/);
  assert.match(applyBody, /atomicWriteTextFile\(\s*cliTokenPath[\s\S]*?mode:\s*0o600/);
  assert.match(applyBody, /atomicWriteTextFile\(\s*jetskiUnifiedTokenPath[\s\S]*?mode:\s*0o600/);
  assert.match(applyBody, /atomicWriteTextFile\(\s*jetskiTokenPath[\s\S]*?mode:\s*0o600/);
  assert.match(restoreBody, /atomicWriteTextFile\(\s*googleAccountsPath[\s\S]*?mode:\s*0o600/);
  assert.match(restoreBody, /atomicWriteTextFile\(\s*oauthCredsPath[\s\S]*?mode:\s*0o600/);
  assert.match(restoreBody, /atomicWriteTextFile\(\s*jetskiTokenPath[\s\S]*?mode:\s*0o600/);
  assert.match(restoreBody, /atomicWriteTextFile\(\s*jetskiUnifiedTokenPath[\s\S]*?mode:\s*0o600/);
  assert.match(restoreBody, /atomicWriteTextFile\(\s*cliTokenPath[\s\S]*?mode:\s*0o600/);
});

test('meter-accounts 切号与回滚运行时: 全路径经 0o600 随机临时文件 rename 落盘且零裸覆写', () => {
  const tmpDir = makeTempDir('acm-acct-atomic-');
  const origWriteFileSync = fs.writeFileSync;
  const origRenameSync = fs.renameSync;
  const recordedWrites = [];
  const recordedRenames = [];

  try {
    const homeDir = path.join(tmpDir, 'home');
    const appDataDir = path.join(tmpDir, 'appdata');
    const geminiDir = path.join(homeDir, '.gemini');
    const cliDir = path.join(geminiDir, 'antigravity-cli');
    const agDir = path.join(geminiDir, 'antigravity');
    fs.mkdirSync(cliDir, { recursive: true });
    fs.mkdirSync(agDir, { recursive: true });
    fs.mkdirSync(path.join(appDataDir, 'Antigravity'), { recursive: true });

    const googleAccountsPath = path.join(geminiDir, 'google_accounts.json');
    const oauthCredsPath = path.join(geminiDir, 'oauth_creds.json');
    const jetskiTokenPath = path.join(geminiDir, 'jetski-standalone-oauth-token');
    const jetskiUnifiedTokenPath = `${jetskiTokenPath}-unified`;
    const cliTokenPath = path.join(cliDir, 'antigravity-oauth-token');
    const unifiedFlagPath = path.join(geminiDir, 'antigravity-unified-session');

    const initialGoogleAccounts = JSON.stringify({ active: 'old@example.com', old: [] }, null, 2);
    const initialOauthCreds = JSON.stringify({ access_token: 'old-access', refresh_token: 'old-refresh' }, null, 2);
    const initialJetski = JSON.stringify({ token: { access_token: 'old-jetski' } }, null, 2);
    const initialCli = JSON.stringify({ token: { access_token: 'old-cli' } }, null, 2);

    fs.writeFileSync(googleAccountsPath, initialGoogleAccounts, 'utf8');
    fs.writeFileSync(oauthCredsPath, initialOauthCreds, 'utf8');
    fs.writeFileSync(jetskiTokenPath, initialJetski, 'utf8');
    fs.writeFileSync(cliTokenPath, initialCli, 'utf8');

    const store = accountsMod.createDefaultSystemCredentialStore({
      homeDir,
      appDataDir,
      disableOsKeyring: true
    });
    const snapshot = store.captureSnapshot();

    const sensitiveTargets = new Set([
      path.resolve(googleAccountsPath),
      path.resolve(oauthCredsPath),
      path.resolve(jetskiTokenPath),
      path.resolve(jetskiUnifiedTokenPath),
      path.resolve(cliTokenPath),
      path.resolve(unifiedFlagPath)
    ]);

    fs.writeFileSync = function spyWrite(target, data, options) {
      recordedWrites.push({
        target: path.resolve(String(target)),
        mode: (options && typeof options === 'object') ? options.mode : null
      });
      return origWriteFileSync.call(fs, target, data, options);
    };
    fs.renameSync = function spyRename(src, dest) {
      recordedRenames.push({
        src: path.resolve(String(src)),
        dest: path.resolve(String(dest))
      });
      return origRenameSync.call(fs, src, dest);
    };

    const applyUnifiedRes = store.applyCredential({
      email: 'new-unified@example.com',
      name: 'Unified User',
      accessToken: 'ya29.unified-access',
      refreshToken: '1//unified-refresh',
      expiresAt: new Date(Date.now() + 3600000).toISOString(),
      oauthSlot: 'unified'
    });
    assert.equal(applyUnifiedRes.ok, true);
    assert.equal(fs.existsSync(jetskiUnifiedTokenPath), true);
    assert.equal(fs.existsSync(jetskiTokenPath), false);
    assert.equal(JSON.parse(fs.readFileSync(cliTokenPath, 'utf8')).token.access_token, 'ya29.unified-access');
    assert.equal(JSON.parse(fs.readFileSync(jetskiUnifiedTokenPath, 'utf8')).token.access_token, 'ya29.unified-access');

    const applyClassicRes = store.applyCredential({
      email: 'new-classic@example.com',
      name: 'Classic User',
      accessToken: 'ya29.classic-access',
      refreshToken: '1//classic-refresh',
      expiresAt: new Date(Date.now() + 3600000).toISOString(),
      oauthSlot: 'classic'
    });
    assert.equal(applyClassicRes.ok, true);
    assert.equal(fs.existsSync(jetskiTokenPath), true);
    assert.equal(fs.existsSync(jetskiUnifiedTokenPath), false);
    assert.equal(JSON.parse(fs.readFileSync(jetskiTokenPath, 'utf8')).token.access_token, 'ya29.classic-access');

    const restoreRes = store.restoreSnapshot(snapshot);
    assert.equal(restoreRes.ok, true);

    fs.writeFileSync = origWriteFileSync;
    fs.renameSync = origRenameSync;

    assert.equal(fs.readFileSync(googleAccountsPath, 'utf8'), initialGoogleAccounts);
    assert.equal(fs.readFileSync(oauthCredsPath, 'utf8'), initialOauthCreds);
    assert.equal(fs.readFileSync(jetskiTokenPath, 'utf8'), initialJetski);
    assert.equal(fs.readFileSync(cliTokenPath, 'utf8'), initialCli);
    assert.equal(fs.existsSync(jetskiUnifiedTokenPath), false);

    assert.ok(recordedWrites.length >= 10);
    for (const writeRec of recordedWrites) {
      assert.equal(sensitiveTargets.has(writeRec.target), false, `禁止直接覆盖凭据路径: ${writeRec.target}`);
      assert.equal(writeRec.target.endsWith('.tmp'), true, `必须写入随机 .tmp 临时文件: ${writeRec.target}`);
      assert.equal(writeRec.mode, 0o600, `临时凭据文件必须使用 0o600 权限: ${writeRec.target}`);
    }

    const renamedDests = new Set(recordedRenames.map((item) => item.dest));
    assert.equal(renamedDests.has(path.resolve(googleAccountsPath)), true);
    assert.equal(renamedDests.has(path.resolve(oauthCredsPath)), true);
    assert.equal(renamedDests.has(path.resolve(cliTokenPath)), true);
    assert.equal(renamedDests.has(path.resolve(jetskiUnifiedTokenPath)), true);
    assert.equal(renamedDests.has(path.resolve(jetskiTokenPath)), true);

    if (process.platform !== 'win32') {
      for (const filePath of [googleAccountsPath, oauthCredsPath, jetskiTokenPath, cliTokenPath]) {
        assert.equal(fs.statSync(filePath).mode & 0o777, 0o600);
      }
    }
    assert.deepEqual(listResidualTmpFiles(tmpDir), []);
  } finally {
    fs.writeFileSync = origWriteFileSync;
    fs.renameSync = origRenameSync;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('atomicWriteTextFile 瞬态锁重试与失败保留原文件并销毁临时明文', () => {
  const tmpDir = makeTempDir('acm-atomic-text-');
  try {
    const credPath = path.join(tmpDir, 'token.json');
    const original = JSON.stringify({ token: 'keep-me' });
    fs.writeFileSync(credPath, original, 'utf8');

    let attempts = 0;
    accountsMod.atomicWriteTextFile(credPath, JSON.stringify({ token: 'updated' }), {
      mode: 0o600,
      sleepSync: () => {},
      renameSync: (src, dest) => {
        attempts += 1;
        if (attempts <= 2) {
          const err = new Error('transient lock');
          err.code = attempts === 1 ? 'EPERM' : 'EBUSY';
          throw err;
        }
        fs.renameSync(src, dest);
      }
    });
    assert.equal(attempts, 3);
    assert.equal(JSON.parse(fs.readFileSync(credPath, 'utf8')).token, 'updated');

    const beforeFail = fs.readFileSync(credPath, 'utf8');
    assert.throws(() => {
      accountsMod.atomicWriteTextFile(credPath, JSON.stringify({ token: 'should-not-land' }), {
        mode: 0o600,
        maxRetries: 2,
        sleepSync: () => {},
        renameSync: () => {
          const err = new Error('permanent lock');
          err.code = 'EPERM';
          throw err;
        }
      });
    }, /permanent lock/);
    assert.equal(fs.readFileSync(credPath, 'utf8'), beforeFail);
    assert.deepEqual(listResidualTmpFiles(tmpDir), []);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('live-host .live-session.json stamp 写入: EPERM/EBUSY 瞬态重试、失败防截断与高频读写完整 JSON', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'live-host.js'), 'utf8');
  assert.doesNotMatch(src, /fs\.renameSync\(\s*tmpStamp\s*,\s*stamp\s*\)/);
  assert.match(src, /persistLiveSessionStamp\(stamp,\s*infoObj,\s*\{\s*mode:\s*0o600\s*\}\)/);

  const tmpDir = makeTempDir('acm-live-stamp-');
  try {
    const stampPath = path.join(tmpDir, '.live-session.json');
    const initialPayload = { port: 40001, token: 'tok-v1', pid: process.pid, origins: ['http://127.0.0.1:40001'] };
    const firstRes = liveHostMod.persistLiveSessionStamp(stampPath, initialPayload, {
      renameRetryDelaysMs: [0, 0, 0]
    });
    assert.equal(firstRes.ok, true);
    assert.deepEqual(JSON.parse(fs.readFileSync(stampPath, 'utf8')), initialPayload);

    const { fsImpl, renameAttempts, writePaths } = createTransientRenameFs(['EPERM', 'EBUSY']);
    const nextPayload = { port: 40002, token: 'tok-v2', pid: process.pid, origins: ['http://127.0.0.1:40002'] };
    const retryRes = liveHostMod.persistLiveSessionStamp(stampPath, nextPayload, {
      fs: fsImpl,
      renameRetryDelaysMs: [0, 0, 0]
    });
    assert.equal(retryRes.ok, true);
    assert.equal(renameAttempts.length, 3);
    assert.equal(writePaths.length, 1);
    assert.notEqual(path.resolve(writePaths[0]), path.resolve(stampPath));
    assert.match(path.basename(writePaths[0]), /^\.\.live-session\.json\.\d+\.\d+\.[0-9a-f]{8}\.tmp$/);
    assert.deepEqual(JSON.parse(fs.readFileSync(stampPath, 'utf8')), nextPayload);

    const alwaysLocked = createTransientRenameFs(['EPERM', 'EPERM', 'EPERM', 'EPERM']);
    assert.throws(() => {
      liveHostMod.persistLiveSessionStamp(stampPath, { port: 40003, token: 'tok-v3' }, {
        fs: alwaysLocked.fsImpl,
        renameRetryDelaysMs: [0, 0],
        renameMaxRetries: 2
      });
    }, (err) => err && err.code === 'EPERM' && err.phase === 'rename');
    assert.deepEqual(JSON.parse(fs.readFileSync(stampPath, 'utf8')), nextPayload);

    for (let i = 0; i < 25; i += 1) {
      const payload = { port: 41000 + i, token: `tok-loop-${i}`, pid: process.pid, seq: i };
      liveHostMod.persistLiveSessionStamp(stampPath, payload);
      const readBack = JSON.parse(fs.readFileSync(stampPath, 'utf8'));
      assert.equal(readBack.seq, i);
      assert.equal(readBack.port, 41000 + i);
    }
    assert.deepEqual(listResidualTmpFiles(tmpDir), []);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('meter-cli-adapter settings.json 并发安全原子写: mtimeMs/size 变更触发重读合并且零丢宿主字段', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-cli-adapter.js'), 'utf8');
  assert.doesNotMatch(src, /fs\.writeFileSync\(\s*settingsPath\b/);

  const tmpDir = makeTempDir('acm-cli-settings-atomic-');
  try {
    const settingsPath = path.join(tmpDir, 'settings.json');
    fs.writeFileSync(settingsPath, JSON.stringify({ model: 'gemini-4', theme: 'light' }, null, 2) + '\n', 'utf8');

    let externalInjected = false;
    const updateRes = cliAdapterMod.updateCliSettingsFileAtomicSync(
      settingsPath,
      (current) => ({ ...current, statusLine: { command: 'node cli.js statusline', stack_with_default: true } }),
      {
        onBeforeWriteCheck: ({ attempt }) => {
          if (attempt === 0 && !externalInjected) {
            externalInjected = true;
            const latest = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
            latest.theme = 'dark';
            latest.concurrentHostFlag = 'preserved-by-reread';
            latest.mcpServers = { hostServer: { enabled: true } };
            fs.writeFileSync(settingsPath, JSON.stringify(latest, null, 2) + '\n', 'utf8');
          }
        }
      }
    );

    assert.equal(updateRes.ok, true);
    assert.equal(updateRes.mergeRetries, 1);
    const saved = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    assert.equal(saved.model, 'gemini-4');
    assert.equal(saved.theme, 'dark');
    assert.equal(saved.concurrentHostFlag, 'preserved-by-reread');
    assert.deepEqual(saved.mcpServers, { hostServer: { enabled: true } });
    assert.deepEqual(saved.statusLine, { command: 'node cli.js statusline', stack_with_default: true });

    const { fsImpl, renameAttempts, writePaths } = createTransientRenameFs(['EPERM', 'EBUSY']);
    const retryWriteRes = cliAdapterMod.updateCliSettingsFileAtomicSync(
      settingsPath,
      (current) => ({ ...current, extraKey: 'after-retry' }),
      {
        fs: fsImpl,
        renameRetryDelaysMs: [0, 0, 0]
      }
    );
    assert.equal(retryWriteRes.ok, true);
    assert.equal(renameAttempts.length, 3);
    assert.equal(writePaths.length, 1);
    assert.notEqual(path.resolve(writePaths[0]), path.resolve(settingsPath));
    assert.equal(JSON.parse(fs.readFileSync(settingsPath, 'utf8')).extraKey, 'after-retry');
    assert.deepEqual(listResidualTmpFiles(tmpDir), []);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('installCliAdapter 与 restoreCliAdapter 端到端并发安全: 安装与还原均不吞掉并发设置更新', () => {
  const tmpDir = makeTempDir('acm-cli-adapter-race-');
  try {
    const proxyDir = path.join(tmpDir, 'proxy-bin');
    const binDir = path.join(tmpDir, 'bin');
    fs.mkdirSync(proxyDir, { recursive: true });
    fs.mkdirSync(binDir, { recursive: true });

    const proxyScript = path.join(proxyDir, 'agy.cmd');
    const rawBinary = path.join(binDir, 'agy.exe');
    const companionScript = path.join(tmpDir, 'meter-cli-companion.js');
    const settingsPath = path.join(tmpDir, 'settings.json');
    const userOriginalStatusLine = { command: 'custom-user-bar', stack_with_default: false };

    fs.writeFileSync(proxyScript, ['@echo off', 'setlocal', `"${rawBinary}" %*`, 'exit /b %errorlevel%'].join('\r\n'), 'utf8');
    fs.writeFileSync(rawBinary, 'mock-bin', 'utf8');
    fs.writeFileSync(companionScript, '// mock companion', 'utf8');
    fs.writeFileSync(settingsPath, JSON.stringify({
      model: 'Gemini 4',
      statusLine: userOriginalStatusLine
    }, null, 2) + '\n', 'utf8');

    let installRaceTriggered = false;
    const installRes = cliAdapterMod.installCliAdapter({
      proxyScript,
      rawBinary,
      companionPath: companionScript,
      settingsPath,
      _onBeforeSettingsWriteCheck: ({ attempt }) => {
        if (attempt === 0 && !installRaceTriggered) {
          installRaceTriggered = true;
          const disk = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
          disk.hostConcurrentInstallKey = 'alive-after-install';
          fs.writeFileSync(settingsPath, JSON.stringify(disk, null, 2) + '\n', 'utf8');
        }
      }
    });
    assert.equal(installRes.ok, true);
    assert.equal(installRes.statusLineConfigured, true);

    const afterInstall = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    assert.equal(afterInstall.hostConcurrentInstallKey, 'alive-after-install');
    assert.equal(afterInstall.statusLine.stack_with_default, true);
    assert.ok(afterInstall.statusLine.command.includes('statusline'));

    let restoreRaceTriggered = false;
    const restoreRes = cliAdapterMod.restoreCliAdapter({
      proxyScript,
      settingsPath,
      _onBeforeSettingsWriteCheck: ({ attempt }) => {
        if (attempt === 0 && !restoreRaceTriggered) {
          restoreRaceTriggered = true;
          const disk = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
          disk.hostConcurrentRestoreKey = 'alive-after-restore';
          fs.writeFileSync(settingsPath, JSON.stringify(disk, null, 2) + '\n', 'utf8');
        }
      }
    });
    assert.equal(restoreRes.ok, true);
    assert.equal(restoreRes.statusLineRestored, true);

    const afterRestore = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    assert.equal(afterRestore.hostConcurrentInstallKey, 'alive-after-install');
    assert.equal(afterRestore.hostConcurrentRestoreKey, 'alive-after-restore');
    assert.deepEqual(afterRestore.statusLine, userOriginalStatusLine);
    assert.deepEqual(listResidualTmpFiles(tmpDir), []);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('installCliAdapter 并发期间外部写坏 settings.json 时中止覆写并保留磁盘原文', () => {
  const tmpDir = makeTempDir('acm-cli-corrupt-race-');
  try {
    const proxyDir = path.join(tmpDir, 'proxy-bin');
    const binDir = path.join(tmpDir, 'bin');
    fs.mkdirSync(proxyDir, { recursive: true });
    fs.mkdirSync(binDir, { recursive: true });

    const proxyScript = path.join(proxyDir, 'agy.cmd');
    const rawBinary = path.join(binDir, 'agy.exe');
    const companionScript = path.join(tmpDir, 'meter-cli-companion.js');
    const settingsPath = path.join(tmpDir, 'settings.json');
    fs.writeFileSync(proxyScript, ['@echo off', `"${rawBinary}" %*`, 'exit /b %errorlevel%'].join('\r\n'), 'utf8');
    fs.writeFileSync(rawBinary, 'mock-bin', 'utf8');
    fs.writeFileSync(companionScript, '// mock companion', 'utf8');
    fs.writeFileSync(settingsPath, JSON.stringify({ model: 'Gemini 4' }, null, 2) + '\n', 'utf8');

    const brokenText = '{ "model": "Gemini 4", "partial": ';
    const installRes = cliAdapterMod.installCliAdapter({
      proxyScript,
      rawBinary,
      companionPath: companionScript,
      settingsPath,
      _onBeforeSettingsWriteCheck: ({ attempt }) => {
        if (attempt === 0) {
          fs.writeFileSync(settingsPath, brokenText, 'utf8');
        }
      }
    });
    assert.equal(installRes.ok, true);
    assert.equal(installRes.statusLineConfigured, false);
    assert.ok(installRes.statusLineError);
    assert.equal(fs.readFileSync(settingsPath, 'utf8'), brokenText);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
