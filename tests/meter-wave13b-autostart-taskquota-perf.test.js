'use strict';

process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const autostart = require('../lib/autostart');
const taskQuota = require('../lib/meter-task-quota');

const ROOT_DIR = path.resolve(__dirname, '..');

function makeCountingFs(realFs) {
  const counts = {
    existsSync: 0,
    readFileSync: 0,
    writeFileSync: 0,
    renameSync: 0,
    unlinkSync: 0,
    tmpWrites: []
  };
  const proxy = new Proxy(realFs, {
    get(target, prop) {
      const val = target[prop];
      if (typeof val !== 'function') return val;
      if (prop === 'existsSync') {
        return function (...args) {
          counts.existsSync += 1;
          return target.existsSync(...args);
        };
      }
      if (prop === 'readFileSync') {
        return function (...args) {
          counts.readFileSync += 1;
          return target.readFileSync(...args);
        };
      }
      if (prop === 'writeFileSync') {
        return function (filePath, ...rest) {
          counts.writeFileSync += 1;
          if (String(filePath).endsWith('.tmp')) {
            counts.tmpWrites.push(String(filePath));
          }
          return target.writeFileSync(filePath, ...rest);
        };
      }
      if (prop === 'renameSync') {
        return function (...args) {
          counts.renameSync += 1;
          return target.renameSync(...args);
        };
      }
      if (prop === 'unlinkSync') {
        return function (...args) {
          counts.unlinkSync += 1;
          return target.unlinkSync(...args);
        };
      }
      return val.bind(target);
    }
  });
  return { proxy, counts };
}

function makeTaskEntry({
  sessionId = 'sess-w13b',
  taskId = 'sess-w13b::turn-1',
  delta5h = 2.4,
  delta7d = 0.8,
  updatedAtMs = 1796000001000,
  extra = {}
} = {}) {
  return {
    schemaVersion: 1,
    taskId,
    sessionId,
    accountScopeKey: 'acct_w13b_demo_01',
    accountMasked: 'de***mo@example.com',
    poolKey: 'shared_gemini_main',
    modelIds: ['gemini-4-neon-high'],
    taskStatus: 'completed',
    accountSwitched: false,
    updatedAtMs,
    windows: {
      '5h': {
        windowKey: '5h',
        windowDisplay: '5H',
        status: 'observed',
        deltaPp: delta5h,
        settled: true,
        before: { remainingFraction: 0.9, remainingPct: 90, sampledAtMs: 1796000000000, source: 'host_quota_summary' },
        after: { remainingFraction: Number((0.9 - delta5h / 100).toFixed(6)), remainingPct: Number((90 - delta5h).toFixed(4)), sampledAtMs: 1796000015000, source: 'host_quota_summary' }
      },
      weekly: {
        windowKey: 'weekly',
        windowDisplay: '7D',
        status: 'observed',
        deltaPp: delta7d,
        settled: true,
        before: { remainingFraction: 0.85, remainingPct: 85, sampledAtMs: 1796000000000, source: 'host_quota_summary' },
        after: { remainingFraction: Number((0.85 - delta7d / 100).toFixed(6)), remainingPct: Number((85 - delta7d).toFixed(4)), sampledAtMs: 1796000015000, source: 'host_quota_summary' }
      }
    },
    ...extra
  };
}

test('W13-B-1: 自启探测默认 5000ms 短 TTL 缓存命中、深拷贝防污染、bypassCache 与 clearAutostartCacheForTest 穿透', () => {
  autostart.resetAutostartCacheStats();
  assert.equal(autostart.AUTOSTART_STATUS_CACHE_TTL_MS, 5000);
  assert.equal(autostart.WINDOWS_AUTOSTART_CACHE_TTL_MS, 5000);
  assert.equal(autostart.AUTOSTART_STATUS_CACHE_MAX_ENTRIES, 16);

  let nowMs = 1_796_000_000_000;
  let queryCount = 0;
  const regExec = (file, args, opts) => {
    queryCount += 1;
    assert.equal(file, 'reg');
    assert.equal(args[0], 'query');
    assert.equal(opts.windowsHide, true);
    assert.ok(Number.isFinite(opts.timeout) && opts.timeout > 0);
    return `${autostart.WINDOWS_RUN_KEY}\r\n    ${autostart.WINDOWS_VALUE_NAME}    REG_SZ    "C:\\Program Files\\nodejs\\node.exe" C:\\app\\cli.js watch\r\n`;
  };

  const r1 = autostart.getAutostartStatus({ platform: 'win32', exec: regExec, _now: () => nowMs });
  assert.equal(r1.enabled, true);
  assert.match(r1.command, /cli\.js watch/);
  assert.equal(queryCount, 1);

  r1.enabled = false;
  r1.command = 'tampered';
  r1.extraInjected = { evil: true };

  const r2 = autostart.getAutostartStatus({ platform: 'win32', exec: regExec, _now: () => nowMs + 4999 });
  assert.equal(queryCount, 1, '4999ms 仍在 5000ms TTL 窗口内，应命中缓存');
  assert.equal(r2.enabled, true, '缓存返回必须为深拷贝，不得被外部篡改污染');
  assert.match(r2.command, /cli\.js watch/);
  assert.equal('extraInjected' in r2, false);

  const r3 = autostart.getAutostartStatus({ platform: 'win32', exec: regExec, _now: () => nowMs + 5000 });
  assert.equal(queryCount, 2, '达到 5000ms TTL 上限后应重新发起底层查询');
  assert.equal(r3.enabled, true);

  const rBypass = autostart.getAutostartStatus({
    platform: 'win32',
    exec: regExec,
    bypassCache: true,
    _now: () => nowMs + 5100
  });
  assert.equal(queryCount, 3, 'bypassCache: true 必须穿透缓存执行底层探测');
  assert.equal(rBypass.enabled, true);

  const cleared = autostart.clearAutostartCacheForTest();
  assert.ok(cleared.cleared >= 1);
  assert.equal(cleared.size, 0);
  assert.equal(autostart.getAutostartCacheStats().size, 0);

  autostart.getAutostartStatus({ platform: 'win32', exec: regExec, _now: () => nowMs + 5200 });
  assert.equal(queryCount, 4, 'clearAutostartCacheForTest() 后下一次查询必须穿透缓存');

  autostart.clearAutostartCacheForTest({ resetStats: true });
  const fakeFs = {
    existsSync: () => false,
    readFileSync: () => ''
  };
  for (let i = 0; i < 20; i++) {
    autostart.getAutostartStatus({
      platform: 'darwin',
      homeDir: `/tmp/ag-w13b-bound-${i}`,
      _fs: fakeFs,
      _now: () => nowMs
    });
  }
  const boundedStats = autostart.getAutostartCacheStats();
  assert.equal(boundedStats.size, autostart.AUTOSTART_STATUS_CACHE_MAX_ENTRIES, '缓存条目数必须受最大容量 16 严格封顶');
});

test('W13-B-2: enable / disable / sync 写操作即时失效缓存，macOS LaunchAgent 短 TTL 复用零冗余读盘', async (t) => {
  autostart.clearAutostartCacheForTest({ resetStats: true });
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w13b-mac-cache-'));
  t.after(() => fs.rmSync(tmpHome, { recursive: true, force: true }));

  const macExecCalls = [];
  const macExec = (file, args, opts) => {
    macExecCalls.push({ file, args: [...args], opts: { ...opts } });
    return '';
  };
  const { proxy: countingFs, counts } = makeCountingFs(fs);
  let nowMs = 1_796_001_000_000;

  const s0 = autostart.getAutostartStatus({ platform: 'darwin', homeDir: tmpHome, _fs: countingFs, _now: () => nowMs });
  const s0Repeat = autostart.getAutostartStatus({ platform: 'darwin', homeDir: tmpHome, _fs: countingFs, _now: () => nowMs + 1000 });
  assert.equal(s0.enabled, false);
  assert.equal(s0Repeat.enabled, false);
  assert.equal(counts.existsSync, 1, 'macOS 短 TTL 窗口内重复查询只应探测一次文件系统');

  const enabledMac = await autostart.enableAutostart({
    platform: 'darwin',
    homeDir: tmpHome,
    exec: macExec,
    nodePath: '/opt/homebrew/bin/node',
    scriptPath: path.join(tmpHome, 'cli.js'),
    port: 58325,
    _now: () => nowMs + 1500
  });
  assert.equal(enabledMac.ok, true);
  assert.equal(enabledMac.enabled, true);

  const readsBefore = counts.readFileSync;
  const s1 = autostart.getAutostartStatus({ platform: 'darwin', homeDir: tmpHome, _fs: countingFs, _now: () => nowMs + 1600 });
  const s2 = autostart.getAutostartStatus({ platform: 'darwin', homeDir: tmpHome, _fs: countingFs, _now: () => nowMs + 2000 });
  assert.equal(s1.enabled, true);
  assert.equal(s2.enabled, true);
  assert.equal(counts.readFileSync, readsBefore + 1, 'macOS 启用后短窗口内连续两次查询只应读取一次 plist');

  const syncedOff = await autostart.syncAutostart(false, {
    platform: 'darwin',
    homeDir: tmpHome,
    exec: macExec,
    _now: () => nowMs + 2500
  });
  assert.equal(syncedOff.ok, true);
  assert.equal(syncedOff.action, 'disabled');
  assert.equal(syncedOff.enabled, false);
  assert.equal(autostart.getAutostartStatus({ platform: 'darwin', homeDir: tmpHome, _fs: countingFs, _now: () => nowMs + 2600 }).enabled, false);

  autostart.clearAutostartCacheForTest({ resetStats: true });
  let winRegVal = null;
  const winExec = (file, args) => {
    const op = String(args[0] || '').toLowerCase();
    if (file === 'reg' && op === 'query') {
      if (!winRegVal) throw new Error('not found');
      return `${autostart.WINDOWS_RUN_KEY}\r\n    ${autostart.WINDOWS_VALUE_NAME}    REG_SZ    ${winRegVal}\r\n`;
    }
    if (file === 'reg' && op === 'add') {
      winRegVal = String(args[args.indexOf('/d') + 1] || '');
      return 'OK';
    }
    if (file === 'reg' && op === 'delete') {
      winRegVal = null;
      return 'OK';
    }
    return '';
  };

  assert.equal(autostart.getAutostartStatus({ platform: 'win32', exec: winExec, _now: () => nowMs }).enabled, false);
  const winSyncOn = await autostart.syncAutostart({
    enabled: true,
    platform: 'win32',
    exec: winExec,
    nodePath: 'C:\\Program Files\\nodejs\\node.exe',
    scriptPath: 'C:\\app\\cli.js',
    _now: () => nowMs + 100
  });
  assert.equal(winSyncOn.ok, true);
  assert.equal(winSyncOn.enabled, true);
  assert.equal(autostart.getAutostartStatus({ platform: 'win32', exec: winExec, _now: () => nowMs + 200 }).enabled, true);

  const winSyncOff = await autostart.syncAutostart(false, {
    platform: 'win32',
    exec: winExec,
    _now: () => nowMs + 300
  });
  assert.equal(winSyncOff.ok, true);
  assert.equal(winSyncOff.enabled, false);
  assert.equal(autostart.getAutostartStatus({ platform: 'win32', exec: winExec, _now: () => nowMs + 400 }).enabled, false);
});

test('W13-B-3: autostart 全量子进程调用强制携带 windowsHide: true 与安全有限 timeout 守卫', async (t) => {
  autostart.clearAutostartCacheForTest({ resetStats: true });
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w13b-exec-guard-'));
  t.after(() => fs.rmSync(tmpHome, { recursive: true, force: true }));

  const capturedOpts = [];
  let winVal = null;
  const spyExec = (file, args = [], opts = {}) => {
    capturedOpts.push({ file, op: args[0] || '', opts: { ...opts } });
    if (file === 'reg' && args[0] === 'query') {
      if (!winVal) throw new Error('missing');
      return `${autostart.WINDOWS_RUN_KEY}\r\n    ${autostart.WINDOWS_VALUE_NAME}    REG_SZ    ${winVal}\r\n`;
    }
    if (file === 'reg' && args[0] === 'add') {
      winVal = 'C:\\node.exe cli.js watch';
      return 'OK';
    }
    if (file === 'reg' && args[0] === 'delete') {
      winVal = null;
      return 'OK';
    }
    if (String(file).includes('python')) {
      return JSON.stringify({ ok: true, present: false, changed: false });
    }
    return '';
  };

  autostart.getAutostartStatus({ platform: 'win32', exec: spyExec, bypassCache: true, timeout: 0 });
  await autostart.enableAutostart({
    platform: 'win32',
    exec: spyExec,
    nodePath: 'C:\\node.exe',
    scriptPath: 'C:\\cli.js'
  });
  await autostart.disableAutostart({ platform: 'win32', exec: spyExec });

  await autostart.enableAutostart({
    platform: 'darwin',
    homeDir: tmpHome,
    exec: spyExec,
    nodePath: '/opt/homebrew/bin/node',
    scriptPath: path.join(tmpHome, 'cli.js')
  });
  await autostart.disableAutostart({ platform: 'darwin', homeDir: tmpHome, exec: spyExec });
  autostart.installMacDockLauncher({
    platform: 'darwin',
    homeDir: tmpHome,
    outDir: path.join(tmpHome, 'Applications'),
    nodePath: '/opt/homebrew/bin/node',
    scriptPath: path.join(tmpHome, 'cli.js'),
    exec: spyExec
  });

  let probeOpts = null;
  assert.equal(autostart.isUsableNodeBinary('C:\\Program Files\\nodejs\\node.exe', {
    timeout: -10,
    _execFileSync: (_bin, _args, opts) => {
      probeOpts = opts;
      return 'v22.14.0\n';
    }
  }), true);
  assert.equal(probeOpts.windowsHide, true);
  assert.equal(probeOpts.timeout, 3000);

  assert.ok(capturedOpts.length >= 8, `应捕获足够多的子进程调用，实际仅 ${capturedOpts.length} 次`);
  for (const call of capturedOpts) {
    assert.equal(call.opts.windowsHide, true, `子进程 ${call.file} ${call.op} 必须携带 windowsHide: true`);
    assert.equal(typeof call.opts.timeout, 'number', `子进程 ${call.file} ${call.op} 必须携带数值型 timeout`);
    assert.ok(
      Number.isFinite(call.opts.timeout) && call.opts.timeout >= 200 && call.opts.timeout <= 30000,
      `子进程 ${call.file} ${call.op} timeout 必须处于安全区间 [200, 30000]，实际为 ${call.opts.timeout}`
    );
  }
});

test('W13-B-4: 任务配额持久化账本未变更时通过 safeWriteJsonIfChangedSync 跳过 .tmp 重写（零磁盘写放大）', (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w13b-tq-skip-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const filePath = path.join(tmpDir, taskQuota.TASK_QUOTA_HISTORY_FILE);

  const { proxy: countingFs, counts } = makeCountingFs(fs);
  const guard = taskQuota.createTaskQuotaHistoryPersistenceGuard({ fs: countingFs });
  const history = new Map([['sess-w13b', new Map([['sess-w13b::turn-1', makeTaskEntry()]])]]);

  const first = guard.persistIfChanged(filePath, history, { nowMs: 1796000100000 });
  assert.equal(first.ok, true);
  assert.equal(first.skipped, false);
  assert.equal(first.writesPerformed, 1);
  assert.equal(counts.writeFileSync, 1);
  assert.equal(counts.renameSync, 1);
  assert.equal(counts.tmpWrites.length, 1);

  const fixedPayload = taskQuota.buildTaskQuotaHistoryPayload(history, { nowMs: 1796000100000 });
  const writeCountBefore = counts.writeFileSync;
  const renameCountBefore = counts.renameSync;
  const forcedSame = guard.persistIfChanged(filePath, fixedPayload, { force: true });
  assert.equal(forcedSame.ok, true);
  assert.equal(forcedSame.skipped, true);
  assert.equal(forcedSame.reason, 'unchanged');
  assert.equal(forcedSame.skippedByDiskCompare, true);
  assert.equal(counts.writeFileSync, writeCountBefore, '字节完全一致时不得写入任何 .tmp 文件');
  assert.equal(counts.renameSync, renameCountBefore, '字节完全一致时不得执行 renameSync');

  const coldGuard = taskQuota.createTaskQuotaHistoryPersistenceGuard({ fs: countingFs });
  const coldRes = coldGuard.persistIfChanged(filePath, history, { nowMs: 1796000999000 });
  assert.equal(coldRes.ok, true);
  assert.equal(coldRes.skipped, true);
  assert.equal(coldRes.reason, 'unchanged');
  assert.equal(coldRes.skippedByDiskCompare, true);
  assert.equal(counts.writeFileSync, writeCountBefore, '冷启动轮询遇相同内容不得重写 .tmp');
  assert.equal(counts.renameSync, renameCountBefore);
  assert.equal(coldGuard.getMemoryIndexSummary().taskCount, 1, '跳过重写后也应即时刷新内存索引');

  const oneShot = taskQuota.persistTaskQuotaHistoryIfChanged(filePath, fixedPayload, { fs: countingFs });
  assert.equal(oneShot.ok, true);
  assert.equal(oneShot.skipped, true);
  assert.equal(counts.writeFileSync, writeCountBefore);

  const leftoverTmps = fs.readdirSync(tmpDir).filter((name) => name.endsWith('.tmp'));
  assert.deepEqual(leftoverTmps, []);
});

test('W13-B-5: 任务配额新增/更新任务时执行完整原子写盘并即时刷新内存索引，失败不污染索引', (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w13b-tq-update-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const filePath = path.join(tmpDir, taskQuota.TASK_QUOTA_HISTORY_FILE);

  const { proxy: countingFs, counts } = makeCountingFs(fs);
  const guard = taskQuota.createTaskQuotaHistoryPersistenceGuard({ fs: countingFs });

  const sessMap = new Map([['sess-a::turn-1', makeTaskEntry({ sessionId: 'sess-a', taskId: 'sess-a::turn-1', delta5h: 1.5 })]]);
  const history = new Map([['sess-a', sessMap]]);
  const r1 = guard.persistIfChanged(filePath, history, { nowMs: 1796001000000 });
  assert.equal(r1.ok, true);
  assert.equal(r1.skipped, false);
  let idx = guard.getMemoryIndexSummary();
  assert.equal(idx.sessionCount, 1);
  assert.equal(idx.taskCount, 1);
  assert.deepEqual(idx.sessions['sess-a'], ['sess-a::turn-1']);

  sessMap.set('sess-a::turn-2', makeTaskEntry({ sessionId: 'sess-a', taskId: 'sess-a::turn-2', delta5h: 3.2 }));
  history.set('sess-b', new Map([['sess-b::turn-1', makeTaskEntry({ sessionId: 'sess-b', taskId: 'sess-b::turn-1', delta5h: 0.9 })]]));

  const r2 = guard.persistIfChanged(filePath, history, { nowMs: 1796001050000 });
  assert.equal(r2.ok, true);
  assert.equal(r2.skipped, false);
  assert.equal(r2.writesPerformed, 2);
  assert.equal(counts.writeFileSync, 2);
  assert.equal(counts.renameSync, 2);

  idx = guard.getMemoryIndexSummary();
  assert.equal(idx.sessionCount, 2);
  assert.equal(idx.taskCount, 3);
  assert.deepEqual(idx.sessions['sess-a'], ['sess-a::turn-1', 'sess-a::turn-2']);
  assert.deepEqual(idx.sessions['sess-b'], ['sess-b::turn-1']);
  assert.ok(idx.lastPersistedBytes > 0);

  const diskParsed = taskQuota.parseTaskQuotaHistoryPayload(fs.readFileSync(filePath, 'utf8'));
  assert.equal(diskParsed.ok, true);
  assert.equal(diskParsed.sessions.length, 2);
  const diskTurn2 = diskParsed.sessions.find(s => s.sessionId === 'sess-a').entries.find(e => e.taskId === 'sess-a::turn-2');
  assert.equal(diskTurn2.windows['5h'].deltaPp, 3.2);

  sessMap.set('sess-a::turn-2', makeTaskEntry({ sessionId: 'sess-a', taskId: 'sess-a::turn-2', delta5h: 4.8 }));
  const sigBeforeFail = guard.getLastSignature();
  const failFs = new Proxy(fs, {
    get(target, prop) {
      if (prop === 'renameSync') {
        return () => {
          const err = new Error('EACCES: simulated disk lock');
          err.code = 'EACCES';
          throw err;
        };
      }
      const val = target[prop];
      return typeof val === 'function' ? val.bind(target) : val;
    }
  });
  const rFail = guard.persistIfChanged(filePath, history, { fs: failFs, nowMs: 1796001100000 });
  assert.equal(rFail.ok, false);
  assert.equal(guard.getLastSignature(), sigBeforeFail, '写入失败时不得污染已提交签名');

  const rRetry = guard.persistIfChanged(filePath, history, { fs: countingFs, nowMs: 1796001120000 });
  assert.equal(rRetry.ok, true);
  assert.equal(rRetry.skipped, false);
  assert.equal(rRetry.writesPerformed, 3);
  const reloaded = taskQuota.parseTaskQuotaHistoryPayload(fs.readFileSync(filePath, 'utf8'));
  assert.equal(reloaded.sessions.find(s => s.sessionId === 'sess-a').entries.find(e => e.taskId === 'sess-a::turn-2').windows['5h'].deltaPp, 4.8);
});

test('W13-B-6: 兜底写盘路径 (useSafeStorage: false) 同样支持字节比对免重写与原子写盘', (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w13b-tq-fallback-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const filePath = path.join(tmpDir, taskQuota.TASK_QUOTA_HISTORY_FILE);

  const { proxy: countingFs, counts } = makeCountingFs(fs);
  const guard = taskQuota.createTaskQuotaHistoryPersistenceGuard({ fs: countingFs });
  const history = new Map([['sess-fb', new Map([['sess-fb::t1', makeTaskEntry({ sessionId: 'sess-fb', taskId: 'sess-fb::t1', delta5h: 1.1 })]])]]);
  const payload = taskQuota.buildTaskQuotaHistoryPayload(history, { nowMs: 1796002000000 });

  const w1 = guard.persistIfChanged(filePath, payload, { useSafeStorage: false });
  assert.equal(w1.ok, true);
  assert.equal(w1.skipped, false);
  assert.equal(counts.writeFileSync, 1);
  assert.equal(counts.renameSync, 1);

  const w2 = guard.persistIfChanged(filePath, payload, { useSafeStorage: false, force: true });
  assert.equal(w2.ok, true);
  assert.equal(w2.skipped, true);
  assert.equal(w2.skippedByDiskCompare, true);
  assert.equal(counts.writeFileSync, 1);
  assert.equal(counts.renameSync, 1);

  const leftoverTmps = fs.readdirSync(tmpDir).filter((name) => name.endsWith('.tmp'));
  assert.deepEqual(leftoverTmps, []);
});

test('W13-B-7: 任务配额持久化落盘脱敏校验（无明文邮箱与敏感凭据）且新增任务重启后完整恢复', (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w13b-tq-redact-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const filePath = path.join(tmpDir, taskQuota.TASK_QUOTA_HISTORY_FILE);

  const guard = taskQuota.createTaskQuotaHistoryPersistenceGuard();
  const dirtyEntry = makeTaskEntry({
    sessionId: 'sess-safe',
    taskId: 'sess-safe::turn-1',
    delta5h: 5.5,
    extra: {
      email: 'real.secret.user@example.com',
      accessToken: 'ya29.TOP_SECRET_TOKEN',
      refreshToken: '1//REFRESH_SECRET',
      cookie: 'sid=secret_cookie'
    }
  });
  const history = new Map([['sess-safe', new Map([['sess-safe::turn-1', dirtyEntry]])]]);
  const res = guard.persistIfChanged(filePath, history, { nowMs: 1796003000000 });
  assert.equal(res.ok, true);
  assert.equal(res.skipped, false);

  const rawText = fs.readFileSync(filePath, 'utf8');
  assert.equal(rawText.includes('real.secret.user@example.com'), false, '落盘 JSON 不得包含明文邮箱');
  assert.equal(/TOP_SECRET_TOKEN|REFRESH_SECRET|secret_cookie/.test(rawText), false, '落盘 JSON 不得包含凭据');
  assert.equal(rawText.includes('de***mo@example.com'), true, '脱敏掩码邮箱应正常保留');

  const restarted = taskQuota.createTaskQuotaHistoryPersistenceGuard();
  assert.equal(restarted.seedFromFile(filePath), true);
  assert.equal(restarted.getMemoryIndexSummary().taskCount, 1);
  const noop = restarted.persistIfChanged(filePath, history, { nowMs: 1796003050000 });
  assert.equal(noop.ok, true);
  assert.equal(noop.skipped, true);
  assert.equal(noop.reason, 'unchanged');
});

test('W13-B-8: 本批次修改/创建文件零永久禁用词自检', () => {
  const targetFiles = [
    'lib/autostart.js',
    'lib/meter-task-quota.js',
    'tests/meter-wave13b-autostart-taskquota-perf.test.js'
  ];
  const bannedPatterns = [
    new RegExp('\u9a7e\u9a76\u8231', 'u'),
    new RegExp('cock\x70it', 'i'),
    new RegExp('\u5723\u8bde', 'u')
  ];

  for (const rel of targetFiles) {
    const content = fs.readFileSync(path.join(ROOT_DIR, rel), 'utf8');
    for (const re of bannedPatterns) {
      assert.equal(re.test(content), false, `${rel} 严禁包含永久禁用词 (${re})`);
    }
  }
});
