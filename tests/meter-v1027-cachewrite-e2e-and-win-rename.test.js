'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');
const core = require(path.join(ROOT_DIR, 'lib', 'meter-core'));
const storage = require(path.join(ROOT_DIR, 'lib', 'meter-storage'));
const collector = require(path.join(ROOT_DIR, 'lib', 'meter-collector'));

test('Round 5-1: transcript.jsonl 写缓存(cache_creation_tokens)端到端贯通历史账本、API 价值、请求日志、模型明细与配额倒推', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1027-cw-e2e-'));
  try {
    const agDir = path.join(tmpRoot, 'antigravity');
    const agCliDir = path.join(tmpRoot, 'antigravity-cli');
    const stateDir = path.join(tmpRoot, 'state');
    const cid = '55555555-6666-7777-8888-999999999999';
    const logDir = path.join(agDir, 'brain', cid, '.system_generated', 'logs');
    fs.mkdirSync(logDir, { recursive: true });
    fs.mkdirSync(agCliDir, { recursive: true });
    fs.mkdirSync(stateDir, { recursive: true });

    const nowMs = Date.now() - 60_000;
    const createdAt = new Date(nowMs).toISOString();
    const todayKey = core.formatLocalDateStr(new Date(nowMs));

    // Claude Opus 5.5 含 2M 写缓存:
    // 1M uncached input ($4) + 2M cache_creation ($10) + 0.5M cache_read ($0.10) + 0.1M output ($2) = $16.10
    const lines = [
      JSON.stringify({
        type: 'USER_INPUT',
        step_index: 0,
        created_at: createdAt,
        content: 'Analyze cache creation billing end-to-end'
      }),
      JSON.stringify({
        type: 'MODEL_RESPONSE',
        step_index: 1,
        status: 'RUNNING',
        response_id: 'resp_cw_e2e_001',
        cascadeId: cid,
        created_at: createdAt,
        model: 'claude-opus-5-5',
        input_tokens: 1_000_000,
        cache_creation_tokens: 2_000_000,
        cache_read_tokens: 500_000,
        output_tokens: 20_000
      }),
      JSON.stringify({
        type: 'MODEL_RESPONSE',
        step_index: 1,
        status: 'DONE',
        response_id: 'resp_cw_e2e_001',
        cascadeId: cid,
        created_at: createdAt,
        model: 'claude-opus-5-5',
        input_tokens: 1_000_000,
        cache_read_tokens: 500_000,
        output_tokens: 100_000
      })
    ];
    fs.writeFileSync(path.join(logDir, 'transcript.jsonl'), lines.join('\n') + '\n', 'utf8');

    const history = await collector.collectTokenHistoryAsync({
      agDir,
      agCliDir,
      stateDir,
      disableSqlite: true,
      skipAutoRepair: true,
      skipWslDiscovery: true
    });

    // 1. 历史 API 等值美元必须精确包含 2M 写缓存 ($10)，总计 $16.10
    assert.ok(history.costEstimate, 'history.costEstimate 应存在');
    assert.equal(Number(history.costEstimate.pricedCostUSD.toFixed(4)), 16.1, '总 API 价值应精确等于 $16.10');
    assert.equal(Number((history.costEstimate.costBreakdown?.cacheCreationUSD || 0).toFixed(4)), 10.0, '写缓存分项费用应精确等于 $10.00');
    assert.equal(history.costEstimate.byCategory?.cacheCreationTokens, 2_000_000, '写缓存分项 Token 应精确等于 2,000,000');

    // 2. 实时请求明细表 recentRequestLogs 完整保留写缓存、总 Token、缓存命中率与精确美元
    assert.ok(Array.isArray(history.recentRequestLogs) && history.recentRequestLogs.length >= 1);
    const reqRow = history.recentRequestLogs.find(r => r.callId === 'resp_cw_e2e_001');
    assert.ok(reqRow, 'recentRequestLogs 应包含目标请求');
    assert.equal(reqRow.cacheCreationInputTokens, 2_000_000);
    assert.equal(reqRow.totalTokens, 3_600_000);
    assert.equal(reqRow.costUSD, 16.1);
    // cacheReadPct = 500K / (1M + 2M + 0.5M) = 14.3%
    assert.equal(reqRow.cacheReadPct, 14.3);

    // 3. 分模型日汇总零泄露到 __unattributed__
    const dayModels = history.dailyModelMapBySource?.desktop?.[todayKey] || {};
    assert.equal(dayModels.__unattributed__, undefined, '写缓存不应导致差额泄露至未归属模型');
    const attributedSum = Object.values(dayModels).reduce((s, r) => s + Number(r.total || 0), 0);
    assert.equal(attributedSum, 3_600_000, '模型明细总 Token 应精确等于 3,600,000');

    // 4. 配额倒推输入 recentModelUsage 透传写缓存并闭环 computeBucketTokenEstimate
    const usageEvt = (history.recentModelUsage || []).find(u => u.id === 'resp_cw_e2e_001');
    assert.ok(usageEvt, 'recentModelUsage 应包含目标调用');
    assert.equal(usageEvt.cacheCreationInputTokens, 2_000_000);
    assert.equal(usageEvt.totalTokens, 3_600_000);

    const est = core.computeBucketTokenEstimate(
      {
        poolKey: usageEvt.poolKey,
        sharedGroupKey: usageEvt.sharedGroupKey,
        models: [{ modelIds: ['claude-opus-5-5'] }]
      },
      {
        windowKey: '5h',
        remainingFraction: 0.75,
        hasResetTime: true,
        resetAtMs: nowMs + 4 * 3600_000
      },
      {
        usageEvents: [usageEvt],
        nowMs: nowMs + 120_000,
        historyCoverageStartMs: nowMs - 6 * 3600_000
      }
    );
    assert.equal(est.cycleTokensUsed, 3_600_000, '配额倒推窗口已用 Token 必须包含 2M 写缓存');
    // 已消耗 25% = 3.6M -> 总容量 14.4M，剩余 75% = 10.8M
    assert.equal(est.estRemainingTokens, 10_800_000, '按真实斜率倒推的剩余 Token 应为 10,800,000');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('Round 5-2: safeWriteJsonSync 与 writeMapJsonStreamingSync 遇到 Windows 瞬态 EPERM/EBUSY 自动重试恢复，永久失败保留原文件', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1027-winrename-'));
  try {
    // 1. safeWriteJsonSync: 前两次 EPERM/EBUSY，第三次成功
    const jsonPath = path.join(tmpDir, 'state.json');
    fs.writeFileSync(jsonPath, JSON.stringify({ v: 1 }), 'utf8');
    let attempts1 = 0;
    const flakyFs1 = {
      ...fs,
      renameSync(src, dst) {
        attempts1++;
        if (attempts1 === 1) {
          const err = new Error('EBUSY: resource busy or locked');
          err.code = 'EBUSY';
          throw err;
        }
        if (attempts1 === 2) {
          const err = new Error('EPERM: operation not permitted');
          err.code = 'EPERM';
          throw err;
        }
        return fs.renameSync(src, dst);
      }
    };
    const r1 = storage.safeWriteJsonSync(jsonPath, { v: 2 }, { fs: flakyFs1, renameRetryDelaysMs: [1, 2, 3] });
    assert.equal(r1.ok, true);
    assert.equal(attempts1, 3);
    assert.deepEqual(JSON.parse(fs.readFileSync(jsonPath, 'utf8')), { v: 2 });
    assert.equal(fs.readdirSync(tmpDir).filter(f => f.endsWith('.tmp')).length, 0);

    // 2. writeMapJsonStreamingSync: 第 1 次 EACCES，第 2 次成功
    const streamPath = path.join(tmpDir, 'ledger_stream.json');
    let attempts2 = 0;
    const flakyFs2 = {
      ...fs,
      renameSync(src, dst) {
        attempts2++;
        if (attempts2 === 1) {
          const err = new Error('EACCES: permission denied');
          err.code = 'EACCES';
          throw err;
        }
        return fs.renameSync(src, dst);
      }
    };
    const r2 = storage.writeMapJsonStreamingSync(
      streamPath,
      { version: '1.0.0' },
      'calls',
      { c1: { callId: 'c1', totalTokens: 123 } },
      { fs: flakyFs2, renameRetryDelaysMs: [1, 2] }
    );
    assert.equal(r2.ok, true);
    assert.equal(attempts2, 2);
    assert.equal(JSON.parse(fs.readFileSync(streamPath, 'utf8')).calls.c1.totalTokens, 123);

    // 3. 永久 EPERM 失败时严格保留原文件并清理所有 .tmp
    const permPath = path.join(tmpDir, 'locked.json');
    fs.writeFileSync(permPath, JSON.stringify({ intact: true }), 'utf8');
    let attempts3 = 0;
    const permBusyFs = {
      ...fs,
      renameSync() {
        attempts3++;
        const err = new Error('EPERM: locked');
        err.code = 'EPERM';
        throw err;
      }
    };
    const r3 = storage.safeWriteJsonSync(permPath, { intact: false }, { fs: permBusyFs, renameRetryDelaysMs: [1, 1] });
    assert.equal(r3.ok, false);
    assert.equal(r3.phase, 'rename');
    assert.equal(r3.code, 'EPERM');
    assert.equal(attempts3, 3, '应尝试初始 1 次 + 2 次退避重试');
    assert.deepEqual(JSON.parse(fs.readFileSync(permPath, 'utf8')), { intact: true });
    assert.equal(fs.readdirSync(tmpDir).filter(f => f.endsWith('.tmp')).length, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Round 5-3: recordModelCalls 同步账号分片账本遇到瞬态 EBUSY 自动重试并保持目录无残余 .tmp', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1027-partretry-'));
  try {
    const acctScope = collector.buildAccountScopeKey('partition-test@example.com');
    let partRenameTries = 0;
    const flakyPartFs = {
      ...fs,
      renameSync(src, dst) {
        if (String(dst).includes('account_ledgers')) {
          partRenameTries++;
          if (partRenameTries === 1) {
            const err = new Error('EBUSY: partition locked');
            err.code = 'EBUSY';
            throw err;
          }
        }
        return fs.renameSync(src, dst);
      }
    };
    const res = collector.recordModelCalls([{
      callId: 'call_part_retry_1',
      cascadeId: '66666666-7777-8888-9999-000000000000',
      stepIndex: 1,
      model: 'claude-sonnet-5-5',
      accountScopeKey: acctScope,
      accountAttributionConfidence: 'exact_live',
      inputTokens: 100_000,
      cacheCreationInputTokens: 200_000,
      outputTokens: 10_000,
      totalTokens: 310_000,
      created_at: '2026-12-14T12:00:00.000Z'
    }], { agDir: tmpDir, fs: flakyPartFs, disableSqlite: true });

    assert.equal(res.ok, true);
    assert.ok(partRenameTries >= 2, '账号分片写入应自动经历瞬态 EBUSY 重试后成功');
    const partDir = path.join(tmpDir, 'account_ledgers');
    const partFile = path.join(partDir, `${acctScope}.json`);
    assert.equal(fs.existsSync(partFile), true);
    assert.equal(fs.readdirSync(partDir).filter(f => f.endsWith('.tmp')).length, 0);
    const partData = JSON.parse(fs.readFileSync(partFile, 'utf8'));
    assert.equal(partData.calls.call_part_retry_1.cacheCreationInputTokens, 200_000);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
