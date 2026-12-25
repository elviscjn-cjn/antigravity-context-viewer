'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const childProcess = require('child_process');

process.env.AG_METER_TEST_MODE = '1';

const rehydrate = require('../lib/meter-rehydrate');

function createIsolatedEnv(prefix) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const configDir = path.join(root, '.gemini', 'config');
  const stateDir = path.join(root, 'state');
  const geminiMdPath = path.join(root, '.gemini', 'GEMINI.md');
  fs.mkdirSync(configDir, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });
  return {
    root,
    configDir,
    stateDir,
    geminiMdPath,
    hooksJsonPath: path.join(configDir, 'hooks.json'),
    hooksDir: path.join(configDir, 'hooks'),
    lockPath: path.join(configDir, rehydrate.HOOKS_LOCK_FILENAME),
    cleanup() {
      try { fs.rmSync(root, { recursive: true, force: true }); } catch {}
    }
  };
}

function createFakePythonProbe() {
  return () => ({
    ok: true,
    command: 'python',
    executable: 'python',
    version: '3.12.8',
    versionTuple: [3, 12, 8]
  });
}

test('R19-01.1: 同进程 Promise.all 并发启用与关闭记忆唤醒和防沉默叮嘱时 hooks.json 双 Hook 零丢失', async () => {
  const env = createIsolatedEnv('acv-r19-async-race-');
  try {
    const herdrEntry = {
      enabled: true,
      PreInvocation: [{ type: 'command', command: 'herdr-check', timeout: 5 }]
    };
    fs.writeFileSync(env.hooksJsonPath, JSON.stringify({ herdr: herdrEntry }, null, 2) + '\n', 'utf8');

    const baseOpts = {
      configDir: env.configDir,
      stateDir: env.stateDir,
      geminiMdPath: env.geminiMdPath,
      _pythonProbe: createFakePythonProbe(),
      _nativeProbe: () => ({ ok: false, reason: 'not_installed' })
    };

    const [rhRes, ndRes] = await Promise.all([
      rehydrate.applyRehydrateAsync(baseOpts),
      rehydrate.applyAntiSilenceNudgeAsync(baseOpts)
    ]);
    assert.equal(rhRes.ok, true, `applyRehydrateAsync failed: ${rhRes.error}`);
    assert.equal(ndRes.ok, true, `applyAntiSilenceNudgeAsync failed: ${ndRes.error}`);
    assert.equal(fs.existsSync(env.lockPath), false);

    const hooksAfterEnable = JSON.parse(fs.readFileSync(env.hooksJsonPath, 'utf8'));
    assert.deepEqual(hooksAfterEnable.herdr, herdrEntry);
    assert.equal(hooksAfterEnable[rehydrate.HOOK_NAME]?.enabled, true);
    assert.equal(hooksAfterEnable[rehydrate.NUDGE_HOOK_NAME]?.enabled, true);

    const [disRhRes, disNdRes] = await Promise.all([
      rehydrate.disableRehydrateAsync(baseOpts),
      rehydrate.disableAntiSilenceNudgeAsync(baseOpts)
    ]);
    assert.equal(disRhRes.ok, true, `disableRehydrateAsync failed: ${disRhRes.error}`);
    assert.equal(disNdRes.ok, true, `disableAntiSilenceNudgeAsync failed: ${disNdRes.error}`);
    assert.equal(fs.existsSync(env.lockPath), false);

    const hooksAfterDisable = JSON.parse(fs.readFileSync(env.hooksJsonPath, 'utf8'));
    assert.deepEqual(hooksAfterDisable.herdr, herdrEntry);
    assert.equal(hooksAfterDisable[rehydrate.HOOK_NAME]?.enabled, false);
    assert.equal(hooksAfterDisable[rehydrate.NUDGE_HOOK_NAME], undefined);
  } finally {
    env.cleanup();
  }
});

test('R19-01.2: 多子进程真实并发竞争 hooks.json 原子事务锁时双 Hook 合并零覆盖且锁文件干净释放', async () => {
  const env = createIsolatedEnv('acv-r19-multiproc-');
  try {
    const herdrEntry = {
      enabled: true,
      PreInvocation: [{ type: 'command', command: 'herdr-check', timeout: 5 }]
    };
    fs.writeFileSync(env.hooksJsonPath, JSON.stringify({ herdr: herdrEntry }, null, 2) + '\n', 'utf8');

    const modulePath = path.resolve(__dirname, '..', 'lib', 'meter-rehydrate.js');
    const workerCode = `
      process.env.AG_METER_TEST_MODE = '1';
      const rehydrate = require(${JSON.stringify(modulePath)});
      const mode = process.argv[1];
      const configDir = process.argv[2];
      const stateDir = process.argv[3];
      const geminiMdPath = process.argv[4];
      const opts = {
        configDir,
        stateDir,
        geminiMdPath,
        _pythonProbe: () => ({ ok: true, command: 'python', executable: 'python', version: '3.12.8', versionTuple: [3, 12, 8] }),
        _nativeProbe: () => ({ ok: false, reason: 'not_installed' })
      };
      (async () => {
        for (let i = 0; i < 4; i++) {
          const res = mode === 'rehydrate'
            ? await rehydrate.applyRehydrateAsync(opts)
            : await rehydrate.applyAntiSilenceNudgeAsync(opts);
          if (!res || !res.ok) {
            console.error(JSON.stringify(res));
            process.exit(2);
          }
        }
      })().catch(err => {
        console.error(err && err.stack || String(err));
        process.exit(1);
      });
    `;

    const spawnWorker = mode => new Promise((resolve, reject) => {
      const child = childProcess.spawn(
        process.execPath,
        ['-e', workerCode, mode, env.configDir, env.stateDir, env.geminiMdPath],
        {
          env: { ...process.env, AG_METER_TEST_MODE: '1', AG_METER_STATE_DIR: env.stateDir },
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe']
        }
      );
      let stderr = '';
      child.stderr.on('data', chunk => { stderr += chunk.toString('utf8'); });
      child.on('error', reject);
      child.on('close', code => resolve({ mode, code, stderr }));
    });

    const results = await Promise.all([
      spawnWorker('rehydrate'),
      spawnWorker('nudge'),
      spawnWorker('rehydrate')
    ]);
    for (const r of results) {
      assert.equal(r.code, 0, `worker ${r.mode} failed (code=${r.code}): ${r.stderr}`);
    }
    assert.equal(fs.existsSync(env.lockPath), false);

    const finalHooks = JSON.parse(fs.readFileSync(env.hooksJsonPath, 'utf8'));
    assert.deepEqual(finalHooks.herdr, herdrEntry);
    assert.equal(finalHooks[rehydrate.HOOK_NAME]?.enabled, true);
    assert.equal(finalHooks[rehydrate.NUDGE_HOOK_NAME]?.enabled, true);
  } finally {
    env.cleanup();
  }
});

test('R19-01.3: hooks.json 活跃锁超时返回 busy 且自动回收已退出进程遗留死锁', async () => {
  const env = createIsolatedEnv('acv-r19-lock-stale-');
  try {
    const initialHooks = {
      herdr: { enabled: true, PreInvocation: [{ type: 'command', command: 'herdr-check', timeout: 5 }] }
    };
    fs.writeFileSync(env.hooksJsonPath, JSON.stringify(initialHooks, null, 2) + '\n', 'utf8');

    const activeLockPayload = JSON.stringify({
      pid: process.pid,
      nonce: 'active-holder-nonce',
      createdAt: Date.now()
    }) + '\n';
    fs.writeFileSync(env.lockPath, activeLockPayload, 'utf8');

    const busyOpts = {
      configDir: env.configDir,
      stateDir: env.stateDir,
      geminiMdPath: env.geminiMdPath,
      _hooksLockTimeoutMs: 50,
      _hooksLockPollMs: 10,
      _pythonProbe: createFakePythonProbe(),
      _nativeProbe: () => ({ ok: false, reason: 'not_installed' })
    };

    const syncBusy = rehydrate.applyRehydrate(busyOpts);
    assert.equal(syncBusy.ok, false);
    assert.equal(syncBusy.reason, 'busy');
    assert.equal(syncBusy.errorKey, 'rehydrate.err.hooksLockBusy');

    const asyncBusy = await rehydrate.applyAntiSilenceNudgeAsync(busyOpts);
    assert.equal(asyncBusy.ok, false);
    assert.equal(asyncBusy.reason, 'busy');
    assert.equal(asyncBusy.errorKey, 'rehydrate.err.hooksLockBusy');
    assert.deepEqual(JSON.parse(fs.readFileSync(env.hooksJsonPath, 'utf8')), initialHooks);
    assert.equal(fs.readFileSync(env.lockPath, 'utf8'), activeLockPayload);

    const exitedChild = childProcess.spawnSync(process.execPath, ['-e', ''], { windowsHide: true });
    assert.equal(exitedChild.status, 0);
    assert.ok(exitedChild.pid > 0);
    fs.writeFileSync(
      env.lockPath,
      JSON.stringify({ pid: exitedChild.pid, nonce: 'dead-holder-nonce', createdAt: Date.now() }) + '\n',
      'utf8'
    );

    const reclaimedRes = await rehydrate.applyRehydrateAsync(busyOpts);
    assert.equal(reclaimedRes.ok, true, `reclaim failed: ${reclaimedRes.error}`);
    assert.equal(fs.existsSync(env.lockPath), false);
    const hooksAfter = JSON.parse(fs.readFileSync(env.hooksJsonPath, 'utf8'));
    assert.equal(hooksAfter[rehydrate.HOOK_NAME]?.enabled, true);
  } finally {
    env.cleanup();
  }
});

test('R19-01.4: 关闭防沉默叮嘱严禁强删非插件托管的用户自定义 Hook 与用户脚本', async () => {
  const env = createIsolatedEnv('acv-r19-unmanaged-nudge-');
  try {
    fs.mkdirSync(env.hooksDir, { recursive: true });
    const nudgeScriptPath = path.join(env.hooksDir, rehydrate.NUDGE_SCRIPT_FILENAME);
    const customHook = {
      enabled: true,
      PreInvocation: [{ type: 'command', command: 'node /custom/user-nudge.js', timeout: 8 }]
    };
    const customScript = '# user owned silent_turn_nudge.py\nprint("user_custom")\n';
    fs.writeFileSync(env.hooksJsonPath, JSON.stringify({ [rehydrate.NUDGE_HOOK_NAME]: customHook }, null, 2) + '\n', 'utf8');
    fs.writeFileSync(nudgeScriptPath, customScript, 'utf8');

    const opts = {
      configDir: env.configDir,
      stateDir: env.stateDir,
      geminiMdPath: env.geminiMdPath,
      _pythonProbe: createFakePythonProbe(),
      _nativeProbe: () => ({ ok: false, reason: 'not_installed' })
    };

    const disRes = rehydrate.disableAntiSilenceNudge(opts);
    assert.equal(disRes.ok, true);
    assert.equal(disRes.skippedUnmanaged, true);
    assert.deepEqual(JSON.parse(fs.readFileSync(env.hooksJsonPath, 'utf8'))[rehydrate.NUDGE_HOOK_NAME], customHook);
    assert.equal(fs.readFileSync(nudgeScriptPath, 'utf8'), customScript);

    const disAsyncRes = await rehydrate.disableAntiSilenceNudgeAsync(opts);
    assert.equal(disAsyncRes.ok, true);
    assert.equal(disAsyncRes.skippedUnmanaged, true);
    assert.deepEqual(JSON.parse(fs.readFileSync(env.hooksJsonPath, 'utf8'))[rehydrate.NUDGE_HOOK_NAME], customHook);
    assert.equal(fs.readFileSync(nudgeScriptPath, 'utf8'), customScript);
  } finally {
    env.cleanup();
  }
});

test('R19-01.5: 接管用户原有 silent-turn-nudge Hook 后关闭防沉默叮嘱必须原子重命名还原 external.bak 与原 Hook', () => {
  const env = createIsolatedEnv('acv-r19-restore-extbak-');
  try {
    fs.mkdirSync(env.hooksDir, { recursive: true });
    const nudgeScriptPath = path.join(env.hooksDir, rehydrate.NUDGE_SCRIPT_FILENAME);
    const extBakPath = nudgeScriptPath + rehydrate.EXTERNAL_BAK_SUFFIX;
    const originalUserHook = {
      enabled: true,
      PreInvocation: [{ type: 'command', command: `python "${nudgeScriptPath}"`, timeout: 7 }]
    };
    const originalUserScript = '# original external user silent_turn_nudge.py\nprint("original_v1")\n';

    fs.writeFileSync(
      env.hooksJsonPath,
      JSON.stringify({
        herdr: { enabled: true, PreInvocation: [{ type: 'command', command: 'herdr-check', timeout: 5 }] },
        [rehydrate.NUDGE_HOOK_NAME]: originalUserHook
      }, null, 2) + '\n',
      'utf8'
    );
    fs.writeFileSync(nudgeScriptPath, originalUserScript, 'utf8');

    const opts = {
      configDir: env.configDir,
      stateDir: env.stateDir,
      geminiMdPath: env.geminiMdPath,
      _pythonProbe: createFakePythonProbe(),
      _nativeProbe: () => ({ ok: false, reason: 'not_installed' })
    };

    const enableRes = rehydrate.applyAntiSilenceNudge(opts);
    assert.equal(enableRes.ok, true, `applyAntiSilenceNudge failed: ${enableRes.error}`);
    assert.equal(enableRes.adoptedExternalBackup, true);
    assert.equal(fs.existsSync(extBakPath), true);
    assert.equal(fs.readFileSync(extBakPath, 'utf8'), originalUserScript);
    assert.notEqual(fs.readFileSync(nudgeScriptPath, 'utf8'), originalUserScript);

    const disableRes = rehydrate.disableAntiSilenceNudge(opts);
    assert.equal(disableRes.ok, true, `disableAntiSilenceNudge failed: ${disableRes.error}`);
    assert.equal(disableRes.changed, true);
    assert.equal(disableRes.restoredExternalBackup, true);
    assert.equal(fs.existsSync(nudgeScriptPath), true);
    assert.equal(fs.readFileSync(nudgeScriptPath, 'utf8'), originalUserScript);
    assert.equal(fs.existsSync(extBakPath), false);

    const hooksRestored = JSON.parse(fs.readFileSync(env.hooksJsonPath, 'utf8'));
    assert.deepEqual(hooksRestored[rehydrate.NUDGE_HOOK_NAME], originalUserHook);
    assert.ok(hooksRestored.herdr);
  } finally {
    env.cleanup();
  }
});

test('R19-01.6: 插件启用后若用户手工改写脚本内容，关闭防沉默叮嘱严禁删除用户修改后的脚本', () => {
  const env = createIsolatedEnv('acv-r19-user-edited-script-');
  try {
    const opts = {
      configDir: env.configDir,
      stateDir: env.stateDir,
      geminiMdPath: env.geminiMdPath,
      _pythonProbe: createFakePythonProbe(),
      _nativeProbe: () => ({ ok: false, reason: 'not_installed' })
    };
    const enableRes = rehydrate.applyAntiSilenceNudge(opts);
    assert.equal(enableRes.ok, true);

    const nudgeScriptPath = path.join(env.hooksDir, rehydrate.NUDGE_SCRIPT_FILENAME);
    const userModifiedScript = '# user edited nudge script\nprint("modified")\n';
    fs.writeFileSync(nudgeScriptPath, userModifiedScript, 'utf8');

    const disableRes = rehydrate.disableAntiSilenceNudge(opts);
    assert.equal(disableRes.ok, true);
    assert.equal(disableRes.skippedUnmanaged, true);
    assert.equal(fs.existsSync(nudgeScriptPath), true);
    assert.equal(fs.readFileSync(nudgeScriptPath, 'utf8'), userModifiedScript);
    const hooksAfter = JSON.parse(fs.readFileSync(env.hooksJsonPath, 'utf8'));
    assert.equal(hooksAfter[rehydrate.NUDGE_HOOK_NAME], undefined);
  } finally {
    env.cleanup();
  }
});

test('R19-02.1: downloadPythonZipAsync 强制校验 301-308 重定向 HTTPS 与官方域名白名单并拦截降级或伪造后缀', async () => {
  const env = createIsolatedEnv('acv-r19-py-redirect-');
  try {
    assert.equal(rehydrate.isTrustedPythonDownloadHost('python.org'), true);
    assert.equal(rehydrate.isTrustedPythonDownloadHost('www.python.org'), true);
    assert.equal(rehydrate.isTrustedPythonDownloadHost('files.pythonhosted.org'), true);
    assert.equal(rehydrate.isTrustedPythonDownloadHost('evilpython.org'), false);
    assert.equal(rehydrate.isTrustedPythonDownloadHost('python.org.evil.com'), false);
    assert.equal(rehydrate.isTrustedPythonDownloadHost('not-pythonhosted.org'), false);

    const payload = Buffer.concat([Buffer.from('PK\x03\x04'), Buffer.alloc(2048, 0x41)]);
    const visitedUrls = [];
    const okZipPath = path.join(env.root, 'ok-python.zip');
    await rehydrate.downloadPythonZipAsync(
      'https://www.python.org/ftp/python/3.12.8/python-3.12.8-embed-amd64.zip',
      okZipPath,
      {
        _requestWithProxyTunnel: async url => {
          visitedUrls.push(url);
          if (visitedUrls.length === 1) {
            return {
              status: 302,
              headers: { location: 'https://files.pythonhosted.org/packages/python-3.12.8-embed-amd64.zip' }
            };
          }
          if (visitedUrls.length === 2) {
            return {
              status: 307,
              headers: { location: '/mirror/python-3.12.8-embed-amd64.zip' }
            };
          }
          return { status: 200, headers: {}, bodyBuffer: payload };
        }
      }
    );
    assert.equal(visitedUrls.length, 3);
    assert.equal(visitedUrls[2], 'https://files.pythonhosted.org/mirror/python-3.12.8-embed-amd64.zip');
    assert.deepEqual(fs.readFileSync(okZipPath), payload);
    if (process.platform !== 'win32') {
      assert.equal(fs.statSync(okZipPath).mode & 0o777, 0o600);
    }

    const blockedTargets = [
      { status: 301, location: 'http://www.python.org/ftp/python/3.12.8/python-3.12.8-embed-amd64.zip' },
      { status: 302, location: 'https://evil.example.com/python.zip' },
      { status: 303, location: 'https://evilpython.org/python.zip' },
      { status: 307, location: 'https://python.org.evil.com/python.zip' },
      { status: 308, location: 'https://python.org@evil.com/python.zip' },
      { status: 302, location: 'https://www.python.org:8443/python.zip' }
    ];

    for (let i = 0; i < blockedTargets.length; i++) {
      const target = blockedTargets[i];
      let callCount = 0;
      const blockedZipPath = path.join(env.root, `blocked-${i}.zip`);
      await assert.rejects(
        rehydrate.downloadPythonZipAsync(
          'https://www.python.org/ftp/python/3.12.8/python-3.12.8-embed-amd64.zip',
          blockedZipPath,
          {
            _requestWithProxyTunnel: async () => {
              callCount += 1;
              return { status: target.status, headers: { location: target.location } };
            }
          }
        ),
        err => err && err.errorKey === 'rehydrate.err.untrustedDownloadRedirect'
      );
      assert.equal(callCount, 1, `must block redirect without issuing follow-up request for ${target.location}`);
      assert.equal(fs.existsSync(blockedZipPath), false);
    }

    await assert.rejects(
      rehydrate.downloadPythonZipAsync(
        'http://www.python.org/ftp/python/3.12.8/python-3.12.8-embed-amd64.zip',
        path.join(env.root, 'initial-http.zip'),
        { _requestWithProxyTunnel: async () => { throw new Error('should not request http url'); } }
      ),
      err => err && err.errorKey === 'rehydrate.err.untrustedDownloadRedirect'
    );

    let loopCalls = 0;
    await assert.rejects(
      rehydrate.downloadPythonZipAsync(
        'https://www.python.org/ftp/python/3.12.8/python-3.12.8-embed-amd64.zip',
        path.join(env.root, 'loop.zip'),
        {
          _requestWithProxyTunnel: async () => {
            loopCalls += 1;
            return {
              status: 302,
              headers: { location: `https://www.python.org/hop/${loopCalls}` }
            };
          }
        }
      ),
      /重定向次数过多/
    );
  } finally {
    env.cleanup();
  }
});

test('R19-02.2: ensureEmbeddedPythonAsync 使用 mkdtempSync 独占临时目录写入并在成功与失败后彻底回收', async () => {
  const env = createIsolatedEnv('acv-r19-mkdtemp-');
  try {
    const pyDir = path.join(env.root, 'managed-python');
    const payload = Buffer.concat([Buffer.from('PK\x03\x04'), Buffer.alloc(2048, 0x50)]);
    let capturedZipPath = null;
    let capturedTmpDir = null;
    let observedZipExists = false;
    let observedDirMode = null;
    let observedZipMode = null;

    const okRes = await rehydrate.ensureEmbeddedPythonAsync(pyDir, {
      platform: 'win32',
      arch: 'x64',
      _requestWithProxyTunnel: async () => ({ status: 200, headers: {}, bodyBuffer: payload }),
      _execFile: async (bin, args) => {
        const zipArg = args.find(a => typeof a === 'string' && a.endsWith('python-embed.zip'))
          || (() => {
            const psArg = args.find(a => typeof a === 'string' && a.includes('python-embed.zip'));
            const m = psArg && psArg.match(/'([^']*python-embed\.zip)'/);
            return m ? m[1] : null;
          })();
        capturedZipPath = zipArg;
        capturedTmpDir = zipArg ? path.dirname(zipArg) : null;
        observedZipExists = Boolean(zipArg && fs.existsSync(zipArg));
        if (process.platform !== 'win32' && capturedTmpDir && capturedZipPath) {
          observedDirMode = fs.statSync(capturedTmpDir).mode & 0o777;
          observedZipMode = fs.statSync(capturedZipPath).mode & 0o777;
        }
        return { stdout: '', stderr: '' };
      }
    });

    assert.equal(okRes.ok, true);
    assert.ok(capturedTmpDir, 'must create dedicated mkdtemp directory');
    assert.notEqual(path.resolve(capturedTmpDir), path.resolve(os.tmpdir()));
    assert.ok(path.basename(capturedTmpDir).startsWith('ag-python-embed-'));
    assert.equal(observedZipExists, true);
    if (process.platform !== 'win32') {
      assert.equal(observedDirMode, 0o700);
      assert.equal(observedZipMode, 0o600);
    }
    assert.equal(fs.existsSync(capturedTmpDir), false, 'dedicated temp dir must be removed in finally');

    let failedTmpDir = null;
    await assert.rejects(
      rehydrate.ensureEmbeddedPythonAsync(pyDir, {
        platform: 'win32',
        arch: 'x64',
        _downloadFile: async (_url, dest) => {
          failedTmpDir = path.dirname(dest);
          fs.writeFileSync(dest, payload);
        },
        _execFile: async () => {
          throw new Error('simulated_extract_failure');
        }
      }),
      /simulated_extract_failure/
    );
    assert.ok(failedTmpDir);
    assert.equal(fs.existsSync(failedTmpDir), false, 'dedicated temp dir must be cleaned up on failure');
  } finally {
    env.cleanup();
  }
});
