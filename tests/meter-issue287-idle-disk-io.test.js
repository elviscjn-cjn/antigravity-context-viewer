'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');

const collector = require('../lib/meter-collector');
const storage = require('../lib/meter-storage');

function getTestTmpBase() {
  const envRoot = String(process.env.AG_TEST_TMP_ROOT || '').trim();
  const base = envRoot || os.tmpdir();
  fs.mkdirSync(base, { recursive: true });
  return base;
}

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(getTestTmpBase(), prefix));
}

function buildMediumLedger(callCount = 3800) {
  const calls = {};
  const baseTs = Date.UTC(2026, 10, 10, 8, 0, 0);
  for (let i = 0; i < callCount; i++) {
    const id = `med_call_${String(i).padStart(6, '0')}`;
    const ts = baseTs + i * 1000;
    const d = new Date(ts);
    calls[id] = {
      callId: id,
      responseId: `resp_med_${i}`,
      cascadeId: `33333333-3333-4333-8333-${String(i % 25).padStart(12, '0')}`,
      stepIndex: (i % 40) + 1,
      source: 'desktop',
      model: 'Gemini 4 Neon (High)',
      modelKey: 'gemini-4-neon',
      modelExactId: 'MODEL_PLACEHOLDER_M532',
      inputTokens: 10000 + (i % 400),
      cacheReadTokens: 40000 + (i % 500),
      cacheTokens: 40000 + (i % 500),
      outputTokens: 500 + (i % 100),
      totalTokens: 50500 + (i % 1000),
      status: 'final',
      isPriced: true,
      costUSD: 0.032,
      date: d.toISOString().slice(0, 10),
      created_at: d.toISOString(),
      timestamp: ts,
      accountScopeKey: 'acct_0123456789abcdef',
      accountAttributionConfidence: 'explicit_account_email'
    };
  }
  // 注入一条已计价且 costUSD === 0 的记录（例如免费/零token模型调用）
  calls['zero_priced_call_0001'] = {
    callId: 'zero_priced_call_0001',
    responseId: 'resp_zero_0001',
    cascadeId: '33333333-3333-4333-8333-000000000099',
    stepIndex: 1,
    source: 'desktop',
    model: 'Gemini 3.8 Flash',
    modelKey: 'gemini-3.8-flash',
    modelExactId: 'MODEL_PLACEHOLDER_M501',
    inputTokens: 0,
    cacheReadTokens: 0,
    cacheTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    status: 'final',
    isPriced: true,
    costUSD: 0,
    date: '2026-11-10',
    created_at: '2026-11-10T08:00:00.000Z',
    timestamp: baseTs,
    accountScopeKey: 'acct_0123456789abcdef',
    accountAttributionConfidence: 'explicit_account_email'
  };
  return { version: '1.0.0', updatedAt: '2026-11-10T10:00:00.000Z', calls };
}

test('issue287-A: 2.9MB 中型账本自动启用 SQLite WAL O(1) 点写，且 $0 已计价记录重复对账 0 写盘', (t) => {
  assert.equal(collector.SQLITE_LEDGER_AUTO_MIGRATE_BYTES, 256 * 1024);

  const root = makeTempDir('ag-issue287-a-');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const agDir = path.join(root, '.gemini', 'antigravity');
  fs.mkdirSync(agDir, { recursive: true });

  const ledgerPath = path.join(agDir, 'pricing_ledger_v1.json');
  const ledgerData = buildMediumLedger(4200);
  fs.writeFileSync(ledgerPath, JSON.stringify(ledgerData), 'utf8');
  const jsonStatBefore = fs.statSync(ledgerPath);
  assert.ok(jsonStatBefore.size >= 2.2 * 1024 * 1024, `期望合成账本 >= 2.2MB，实际 ${jsonStatBefore.size}`);

  // 1. 插入一条新记录，应自动触发 SQLite 迁移并走 SQLite O(1) 点写，不再重写原 JSON
  const newCall = {
    callId: 'live_new_call_287',
    responseId: 'resp_live_new_287',
    cascadeId: '33333333-3333-4333-8333-000000000100',
    stepIndex: 2,
    source: 'desktop',
    model: 'Gemini 4 Neon (High)',
    modelKey: 'gemini-4-neon',
    modelExactId: 'MODEL_PLACEHOLDER_M532',
    inputTokens: 1500,
    cacheReadTokens: 0,
    cacheTokens: 0,
    outputTokens: 300,
    totalTokens: 1800,
    status: 'final',
    isPriced: true,
    costUSD: 0.01,
    date: '2026-11-11',
    created_at: '2026-11-11T08:00:00.000Z',
    timestamp: Date.UTC(2026, 10, 11, 8, 0, 0),
    accountScopeKey: 'acct_0123456789abcdef',
    accountAttributionConfidence: 'explicit_account_email'
  };
  const firstRes = collector.recordModelCalls([newCall], { agDir });
  assert.equal(firstRes.ok, true);
  assert.equal(firstRes.changed, true);

  const sqlitePath = storage.getPricingLedgerSqlitePath(ledgerPath);
  assert.equal(fs.existsSync(sqlitePath), true, '2.x MB 中型账本必须自动迁移至 SQLite');
  const jsonStatAfter = fs.statSync(ledgerPath);
  assert.equal(jsonStatAfter.size, jsonStatBefore.size, '迁移后原 JSON 不应被全量重写');

  // 2. 重复对账 $0 已计价记录：必须 changed === false 且写周期零递增（0 写盘）
  const epochBefore = storage.getSqliteWriteEpoch(sqlitePath);
  const zeroDupCall = {
    ...ledgerData.calls['zero_priced_call_0001']
  };
  const dupRes = collector.recordModelCalls([zeroDupCall], { agDir });
  assert.equal(dupRes.ok, true);
  assert.equal(dupRes.changed, false, '$0 已计价记录重复对账不得触发 pricingProgressed 假阳性');
  const epochAfter = storage.getSqliteWriteEpoch(sqlitePath);
  assert.equal(epochAfter, epochBefore, '重复对账 0 写盘时 SQLite 写周期不得递增');

  // 3. 验证 safeWriteJsonSync 对 >= 256KB 无 validate 文件走轻量 O(1) 边界校验且内容完整，带 validate 仍执行业务校验
  const bigCachePath = path.join(agDir, 'token_history_snapshot_cache_v1.json');
  const bigPayload = { version: 1, entries: Array.from({ length: 6000 }, (_, i) => ({ id: i, text: 'a'.repeat(48) })) };
  const writeBig = storage.safeWriteJsonSync(bigCachePath, bigPayload, { indent: 0 });
  assert.equal(writeBig.ok, true);
  assert.ok(writeBig.bytesWritten >= 256 * 1024);
  const parsedBig = JSON.parse(fs.readFileSync(bigCachePath, 'utf8'));
  assert.equal(parsedBig.entries.length, 6000);

  let validateCalled = 0;
  const smallValidatedPath = path.join(agDir, 'small_validated.json');
  const writeValidated = storage.safeWriteJsonSync(smallValidatedPath, { ok: true }, {
    validate: (obj) => {
      validateCalled += 1;
      return Boolean(obj && obj.ok === true);
    }
  });
  assert.equal(writeValidated.ok, true);
  assert.equal(validateCalled, 2, '传入 validate 时必须同时执行 pre-verify 和 post-verify 业务校验');
});

test('issue287-B: EPERM 瞬态锁重试自愈、失败必删 .tmp，以及前端指数退避与 60s 告警节流', async (t) => {
  const root = makeTempDir('ag-issue287-b-');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  // B1: 模拟前 2 次 renameSync 抛 EPERM、第 3 次成功 -> 必须自愈且无 .tmp 残留
  const targetA = path.join(root, 'retry-heal.json');
  fs.writeFileSync(targetA, JSON.stringify({ v: 1 }), 'utf8');
  let renameAttemptsA = 0;
  const healFs = {
    ...fs,
    renameSync(src, dst) {
      renameAttemptsA += 1;
      if (renameAttemptsA <= 2) {
        const err = new Error('EPERM: operation not permitted, rename');
        err.code = 'EPERM';
        throw err;
      }
      return fs.renameSync(src, dst);
    }
  };
  const healRes = storage.safeWriteJsonSync(targetA, { v: 2 }, { fs: healFs, renameRetryDelaysMs: [1, 1, 1] });
  assert.equal(healRes.ok, true);
  assert.equal(renameAttemptsA, 3);
  assert.equal(JSON.parse(fs.readFileSync(targetA, 'utf8')).v, 2);
  assert.equal(fs.readdirSync(root).filter((n) => n.endsWith('.tmp')).length, 0);

  // B2: 持续 EPERM 失败 -> 保留原文件，不残留 .tmp
  const targetB = path.join(root, 'retry-fail.json');
  fs.writeFileSync(targetB, JSON.stringify({ v: 10 }), 'utf8');
  const failFs = {
    ...fs,
    renameSync() {
      const err = new Error('EPERM: locked by defender');
      err.code = 'EPERM';
      throw err;
    }
  };
  const failRes = storage.safeWriteJsonSync(targetB, { v: 20 }, { fs: failFs, renameRetryDelaysMs: [1, 1] });
  assert.equal(failRes.ok, false);
  assert.equal(failRes.phase, 'rename');
  assert.equal(failRes.code, 'EPERM');
  assert.equal(JSON.parse(fs.readFileSync(targetB, 'utf8')).v, 10, 'rename 失败必须保留原文件完整');
  assert.equal(fs.readdirSync(root).filter((n) => n.endsWith('.tmp')).length, 0, 'rename 失败不得残留 .tmp');

  // B3: 验证 syncAccountLedgerPartitions 失败时也使用点前缀 .tmp 并且不残留
  const partDir = path.join(root, 'account_ledgers');
  fs.mkdirSync(partDir, { recursive: true });
  let seenTmpBasename = '';
  const partFailFs = {
    ...fs,
    writeFileSync(p, data, enc) {
      if (String(p).endsWith('.tmp')) seenTmpBasename = path.basename(p);
      return fs.writeFileSync(p, data, enc);
    },
    renameSync() {
      const err = new Error('EPERM: partition locked');
      err.code = 'EPERM';
      throw err;
    }
  };
  assert.throws(() => {
    collector.syncAccountLedgerPartitions(
      path.join(root, 'pricing_ledger_v1.json'),
      { c1: { callId: 'c1', accountScopeKey: 'acct_0123456789abcdef', accountAttributionConfidence: 'explicit_account_email' } },
      partFailFs
    );
  }, /EPERM/);
  assert.ok(seenTmpBasename.startsWith('.acct_0123456789abcdef.json.'), `分片临时文件应采用规范点前缀命名，实际: ${seenTmpBasename}`);
  assert.equal(fs.readdirSync(partDir).filter((n) => n.endsWith('.tmp')).length, 0, '分片写盘失败不得残留 .tmp');

  // B4: 从 src/renderer/main.js 提取真实退避与节流函数执行沙箱回归
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'main.js'), 'utf8');
  const warnStart = mainSrc.indexOf('const RECORD_CALLS_WARN_THROTTLE_MS = 60000;');
  const warnEnd = mainSrc.indexOf('function collectCurrentViewPrefs()', warnStart);
  assert.ok(warnStart > 0 && warnEnd > warnStart, '应能定位 recordModelCallsRemote 节流代码块');
  const warnSnippet = mainSrc.slice(warnStart, warnEnd);

  const flushStart = mainSrc.indexOf('function computeFlushRetryDelayMs(streak)');
  const flushEnd = mainSrc.indexOf('function getRendererCsrfToken()', flushStart);
  assert.ok(flushStart > 0 && flushEnd > flushStart, '应能定位 flushPendingFinalCalls 指数退避代码块');
  const flushSnippet = mainSrc.slice(flushStart, flushEnd);

  let fakeNow = 1_700_000_000_000;
  let docHidden = false;
  const warnLogs = [];
  let backendOk = false;
  let backendCalls = 0;

  const sandbox = {
    Date: { now: () => fakeNow },
    Math,
    Number,
    Boolean,
    String,
    Array,
    Map,
    Set,
    console: {
      warn: (...args) => warnLogs.push(args.join(' '))
    },
    document: {
      get hidden() { return docHidden; }
    },
    window: {
      contextMeterAPI: {
        recordCalls: async () => {
          backendCalls += 1;
          if (backendOk) return { ok: true, changed: true };
          return { ok: false, error: 'EPERM: operation not permitted, rename' };
        }
      }
    },
    hasLiveHttpBridge: () => false,
    callBackendWithPriority: async ({ ipcCall }) => ({ result: await ipcCall() }),
    shouldPreferLiveHost: () => false,
    MAX_FLUSH_BATCH_BYTES: 1024 * 1024,
    MAX_LIVE_RECORD_BODY_BYTES: 1024 * 1024,
    getSingleCallBodyBytes: () => 256,
    getFinalCallWatermark: (c) => ({ callId: c.callId }),
    isExplicitOversizeError: () => false,
    quarantineOversizedEntry: () => {},
    syncPendingAutomaticHistory: () => {},
    scheduleQuotaPostTurnRefresh: () => {},
    automaticHistorySyncPending: false,
    state: {
      disposed: false,
      flushFinalsBusy: false,
      pendingFlushForceSync: false,
      nextFlushRetryAt: 0,
      nextOversizeRetryAt: 0,
      flushFailureStreak: 0,
      pendingFinalCalls: new Map([['old_call_1', { callId: 'old_call_1', status: 'final' }]])
    },
    takeNextPendingBatch(map) {
      const arr = Array.from(map.values());
      return { chunk: arr, snap: arr.map((c) => ({ callId: c.callId, wm: { callId: c.callId } })) };
    },
    commitConfirmedEntries(snap) {
      for (const s of snap) sandbox.state.pendingFinalCalls.delete(s.callId);
    }
  };
  vm.createContext(sandbox);
  vm.runInContext(`${warnSnippet}\n${flushSnippet}`, sandbox);

  // 连续失败 8 次：验证前台退避序列严格为 3s, 6s, 12s, 24s, 48s, 96s, 180s, 180s
  const expectedDelays = [3000, 6000, 12000, 24000, 48000, 96000, 180000, 180000];
  for (let i = 0; i < expectedDelays.length; i++) {
    const beforeCall = backendCalls;
    await sandbox.flushPendingFinalCalls(false);
    assert.equal(backendCalls, beforeCall + 1);
    assert.equal(sandbox.state.flushFailureStreak, i + 1);
    const actualDelay = sandbox.state.nextFlushRetryAt - fakeNow;
    assert.equal(actualDelay, expectedDelays[i], `第 ${i + 1} 次失败退避延迟应为 ${expectedDelays[i]}ms，实际 ${actualDelay}ms`);

    // 退避窗口内反复触发（模拟 3 秒定时器）必须 0 次请求后端
    fakeNow += Math.max(1000, expectedDelays[i] - 100);
    await sandbox.flushPendingFinalCalls(false);
    assert.equal(backendCalls, beforeCall + 1, '退避窗口内绝不能触发重试');
    fakeNow += 100;
  }

  // 验证后台隐藏模式退避上限（30s..300s）
  docHidden = true;
  assert.equal(sandbox.computeFlushRetryDelayMs(1), 30000);
  assert.equal(sandbox.computeFlushRetryDelayMs(7), 300000);
  docHidden = false;

  // 验证 60s 内重复相同错误告警被节流（刚才连续 8 次失败跨度 3+6+12+24+48+96+180+180=549s，但在前 4 次 3+6+12+24=45s < 60s 内只应打 1 条！）
  // 再做一组严格 60s 内的 10 次连续相同错误测试
  warnLogs.length = 0;
  fakeNow += 120000;
  for (let i = 0; i < 10; i++) {
    await sandbox.recordModelCallsRemote([{ callId: 'c_warn' }]);
    fakeNow += 3000; // 10 次总计 30s < 60s
  }
  assert.equal(warnLogs.length, 1, `60s 内连续 10 次相同失败只应打印 1 次警告，实际 ${warnLogs.length} 次`);

  // 恢复成功后附带 suppressed 抑制计数并重置退避
  backendOk = true;
  sandbox.state.nextFlushRetryAt = fakeNow;
  await sandbox.flushPendingFinalCalls(false);
  assert.equal(sandbox.state.flushFailureStreak, 0);
  assert.equal(sandbox.state.pendingFinalCalls.size, 0);
  assert.ok(warnLogs.some((m) => m.includes('suppressed=9')), `恢复后应附带 suppressed=9 计数，实际日志: ${JSON.stringify(warnLogs)}`);

  // 源码守卫：确保重复轮询旧调用不会在退避期间清零 nextFlushRetryAt
  assert.match(mainSrc, /if \(hasNewLivePending\) \{\s*state\.flushFailureStreak = 0;\s*state\.nextFlushRetryAt = 0;\s*\} else if \(hasNewOrProgressedPending && !\(state\.flushFailureStreak > 0\)\) \{\s*state\.nextFlushRetryAt = 0;\s*\}/);
});

test('issue287-C: 静止状态下 conversations WAL/SHM/摘要及目录 mtime 抖动 100% 不击穿缓存，真实会话变更立即穿透', async (t) => {
  const root = makeTempDir('ag-issue287-c-');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const agDir = path.join(root, '.gemini', 'antigravity');
  const agCliDir = path.join(root, '.gemini', 'antigravity-cli');
  const convDir = path.join(agDir, 'conversations');
  const brainDir = path.join(agDir, 'brain');
  const stateDir = path.join(root, 'state');
  fs.mkdirSync(convDir, { recursive: true });
  fs.mkdirSync(brainDir, { recursive: true });
  fs.mkdirSync(path.join(agCliDir, 'brain'), { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });

  const cid = '44444444-4444-4444-8444-000000000001';
  const logDir = path.join(brainDir, cid, '.system_generated', 'logs');
  fs.mkdirSync(logDir, { recursive: true });
  const transcriptPath = path.join(logDir, 'transcript.jsonl');
  fs.writeFileSync(transcriptPath, JSON.stringify({
    type: 'MODEL_RESPONSE',
    created_at: '2026-11-12T08:00:00.000Z',
    responseId: 'resp_c_1',
    stepIndex: 1,
    chatModel: {
      model: 'MODEL_PLACEHOLDER_M26',
      usage: { inputTokens: 2000, outputTokens: 400, cacheReadTokens: 0 }
    }
  }) + '\n', 'utf8');

  const realPbPath = path.join(convDir, `${cid}.pb`);
  fs.writeFileSync(realPbPath, Buffer.from('real-session-pb-v1'));
  fs.writeFileSync(path.join(convDir, 'conversation_summaries.db'), Buffer.from('sqlite-base'));

  const prevHome = process.env.HOME;
  const prevUserProfile = process.env.USERPROFILE;
  process.env.HOME = root;
  process.env.USERPROFILE = root;
  t.after(() => {
    if (prevHome === undefined) delete process.env.HOME; else process.env.HOME = prevHome;
    if (prevUserProfile === undefined) delete process.env.USERPROFILE; else process.env.USERPROFILE = prevUserProfile;
    collector.resetTokenHistoryMemoryCacheForTest?.();
  });
  collector.resetTokenHistoryMemoryCacheForTest?.();

  // 首次建立缓存基线
  const baseHist = await collector.collectTokenHistoryAsync({ force: true, useWorker: false, stateDir });
  assert.ok(baseHist && baseHist.summary);
  const snapCachePath = path.join(agDir, 'token_history_snapshot_cache_v1.json');
  const snapStat0 = fs.existsSync(snapCachePath) ? fs.statSync(snapCachePath) : null;

  const state0 = await collector.computeTokenHistoryDiskStateAsync({ stateDir });
  const syncSig0 = collector.computeTokenHistoryFastDiskSig({ stateDir });
  const readsBefore = collector.getIncrementalReadStats().ledgerFullReads;

  // 模拟宿主静止后台疯狂抖动 WAL / SHM / 摘要 pb / 临时锁，并显式更新目录 mtime
  for (let round = 1; round <= 4; round++) {
    fs.writeFileSync(path.join(convDir, 'conversation_summaries.db-wal'), Buffer.alloc(1024 * round, round));
    fs.writeFileSync(path.join(convDir, 'conversation_summaries.db-shm'), Buffer.alloc(512 * round, round));
    fs.writeFileSync(path.join(convDir, 'agyhub_summaries_proto.pb'), Buffer.from(`summary-tick-${round}`));
    fs.writeFileSync(path.join(convDir, `scratch_${round}.tmp`), 'tmp');
    fs.writeFileSync(path.join(convDir, `holder_${round}.lock`), 'lock');
    const futureSec = Math.floor(Date.now() / 1000) + 60 + round * 10;
    fs.utimesSync(convDir, futureSec, futureSec);
    fs.utimesSync(brainDir, futureSec, futureSec);
  }

  const stateAfterJitter = await collector.computeTokenHistoryDiskStateAsync({ stateDir });
  const syncSigAfterJitter = collector.computeTokenHistoryFastDiskSig({ stateDir });
  assert.equal(stateAfterJitter.sig, state0.sig, '宿主 WAL/SHM/摘要/目录 mtime 抖动不得改变 async diskSig');
  assert.equal(stateAfterJitter.baseSig, state0.baseSig, '宿主抖动不得改变 baseSig');
  assert.equal(syncSigAfterJitter, syncSig0, '宿主抖动不得改变 sync diskSig');

  // 过期内存 TTL 后再次采集：必须 100% 命中缓存、0 重读、快照文件零重写
  collector.expireTokenHistoryTtlForTest?.();
  const cachedHist = await collector.collectTokenHistoryAsync({ useWorker: false, stateDir });
  assert.equal(cachedHist.summary.grandTotalTokens, baseHist.summary.grandTotalTokens);
  assert.equal(collector.getIncrementalReadStats().ledgerFullReads, readsBefore, '缓存命中期间不得重读账本');
  if (snapStat0) {
    const snapStatAfter = fs.statSync(snapCachePath);
    assert.equal(snapStatAfter.mtimeMs, snapStat0.mtimeMs, '缓存命中期间不得重写快照缓存文件');
  }

  // 真实会话 .pb 变更必须立即穿透签名
  fs.writeFileSync(realPbPath, Buffer.from('real-session-pb-v2-updated-bytes'));
  const stateAfterPbChange = await collector.computeTokenHistoryDiskStateAsync({ stateDir });
  assert.notEqual(stateAfterPbChange.sig, state0.sig, '真实会话 .pb 变动必须立即穿透缓存签名');

  // 真实会话 transcript.jsonl 变更也必须立即穿透签名
  const stateBeforeTranscript = stateAfterPbChange.sig;
  fs.appendFileSync(transcriptPath, JSON.stringify({
    type: 'MODEL_RESPONSE',
    created_at: '2026-11-12T08:05:00.000Z',
    responseId: 'resp_c_2',
    stepIndex: 2,
    chatModel: {
      model: 'MODEL_PLACEHOLDER_M26',
      usage: { inputTokens: 3000, outputTokens: 500, cacheReadTokens: 0 }
    }
  }) + '\n', 'utf8');
  const stateAfterTranscript = await collector.computeTokenHistoryDiskStateAsync({ stateDir });
  assert.notEqual(stateAfterTranscript.sig, stateBeforeTranscript, '真实 transcript.jsonl 变动必须立即穿透缓存签名');
});

test('issue287-D: cleanupStalePluginDataTempFiles 安全清理死进程孤儿 .tmp 并严格保护存活进程与正式文件', (t) => {
  const root = makeTempDir('ag-issue287-d-');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const agDir = path.join(root, '.gemini', 'antigravity');
  const partDir = path.join(agDir, 'account_ledgers');
  fs.mkdirSync(partDir, { recursive: true });

  const oldSec = Math.floor((Date.now() - 300_000) / 1000);
  const freshSec = Math.floor((Date.now() - 5_000) / 1000);
  const deadPid = 999991;
  const alivePid = process.pid;

  const writeDated = (p, content, mtimeSec) => {
    fs.writeFileSync(p, content, 'utf8');
    fs.utimesSync(p, mtimeSec, mtimeSec);
    return Buffer.byteLength(content, 'utf8');
  };

  // 应该被删除的死进程超龄孤儿 .tmp（根目录 + account_ledgers 带点与不带点两种历史格式）
  let expectedFreed = 0;
  const shouldDelete = [
    path.join(agDir, `.pricing_ledger_v1.json.${deadPid}.1700000000.a1b2c3d4.tmp`),
    path.join(agDir, `.token_history_snapshot_cache_v1.json.${deadPid}.1700000000.deadbeef.tmp`),
    path.join(agDir, `transcript_scan_cache_v1.json.${deadPid}.1700000000.11223344.tmp`),
    path.join(partDir, `.acct_0123456789abcdef.json.${deadPid}.1700000000.abcd1234.tmp`),
    path.join(partDir, `acct_fedcba9876543210.json.${deadPid}.abcd1234.tmp`),
    path.join(partDir, `unattributed.json.${deadPid}.eeff0011.tmp`)
  ];
  for (let i = 0; i < shouldDelete.length; i++) {
    expectedFreed += writeDated(shouldDelete[i], `orphan-payload-${i}-`.repeat(20), oldSec);
  }

  // 必须严格保护保留的文件
  const shouldKeep = [
    // 存活进程 .tmp（即使超过 60s）
    { p: path.join(agDir, `.pricing_ledger_v1.json.${alivePid}.1700000000.11112222.tmp`), t: oldSec },
    { p: path.join(partDir, `.acct_0123456789abcdef.json.${alivePid}.1700000000.33334444.tmp`), t: oldSec },
    // 刚写入未满 60s 的 .tmp（即使 PID 已死）
    { p: path.join(agDir, `.db_speed_meta_cache_v1.json.${deadPid}.1700000000.55556666.tmp`), t: freshSec },
    // 正式数据文件
    { p: path.join(agDir, 'pricing_ledger_v1.json'), t: oldSec },
    { p: path.join(agDir, 'pricing_ledger_v1.sqlite'), t: oldSec },
    { p: path.join(agDir, 'user_other_file.tmp'), t: oldSec },
    { p: path.join(partDir, 'acct_0123456789abcdef.json'), t: oldSec }
  ];
  for (const item of shouldKeep) {
    writeDated(item.p, '{"keep":true}', item.t);
  }

  const res = storage.cleanupStalePluginDataTempFiles(agDir, {
    minAgeMs: 60000,
    isProcessAlive: (pid) => pid === alivePid
  });
  assert.equal(res.ok, true);
  assert.equal(res.removed.length, shouldDelete.length);
  assert.equal(res.totalFreedBytes, expectedFreed);

  for (const p of shouldDelete) {
    assert.equal(fs.existsSync(p), false, `死进程孤儿 .tmp 应已删除: ${path.basename(p)}`);
  }
  for (const item of shouldKeep) {
    assert.equal(fs.existsSync(item.p), true, `受保护文件不得被删除: ${path.basename(item.p)}`);
  }
});
