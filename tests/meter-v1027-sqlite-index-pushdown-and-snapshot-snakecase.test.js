'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const ROOT_DIR = path.resolve(__dirname, '..');
const storage = require(path.join(ROOT_DIR, 'lib', 'meter-storage'));
const core = require(path.join(ROOT_DIR, 'lib', 'meter-core'));
const accounts = require(path.join(ROOT_DIR, 'lib', 'meter-accounts'));

function makeSandboxDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('Round 26-1: SQLite 窗口/来源下推命中 B-Tree 索引、兼容大写 scopeKey 与 ts=0 遗留行，且外部 JSON 同步递增 writeEpoch', () => {
  const tmpDir = makeSandboxDir('ag-v1027-r26-sqlite-');
  try {
    const ledgerJsonPath = path.join(tmpDir, 'pricing_ledger_v1.json');
    const sqlitePath = storage.getPricingLedgerSqlitePath(ledgerJsonPath);
    const nowMs = Date.UTC(2026, 11, 14, 18, 0, 0);
    const scopeLower = 'acct_r26_test_0001';
    const scopeUpper = scopeLower.toUpperCase();

    const upRes = storage.upsertSqliteLedgerCallsSync(ledgerJsonPath, {
      upserts: [
        {
          key: 'c-upper-ts',
          value: {
            callId: 'c-upper-ts',
            source: 'cli',
            accountScopeKey: scopeUpper,
            model: 'claude-opus-5-5',
            inputTokens: 1000,
            outputTokens: 200,
            timestamp: nowMs - 60_000,
            date: '2026-12-14'
          }
        },
        {
          key: 'c-legacy-zero-ts',
          value: {
            callId: 'c-legacy-zero-ts',
            source: 'desktop',
            accountScopeKey: scopeLower,
            model: 'gemini-4-neon',
            inputTokens: 2000,
            outputTokens: 300
            // 故意省略 timestamp/created_at/date -> 入库 timestamp = 0
          }
        },
        {
          key: 'c-out-of-window',
          value: {
            callId: 'c-out-of-window',
            source: 'desktop',
            accountScopeKey: scopeLower,
            model: 'gemini-4-neon',
            inputTokens: 3000,
            outputTokens: 400,
            timestamp: nowMs - 10 * 86400_000,
            date: '2026-12-04'
          }
        }
      ]
    });
    assert.equal(upRes.ok, true);

    // 1. 验证 EXPLAIN QUERY PLAN 命中 idx_calls_source 与 idx_calls_account_ts（非全表 SCAN）
    const db = new DatabaseSync(sqlitePath, { readOnly: true });
    try {
      const planSource = db
        .prepare("EXPLAIN QUERY PLAN SELECT call_key, payload FROM calls WHERE source IN ('cli','CLI','Cli')")
        .all()
        .map(r => String(r.detail || ''))
        .join(' | ');
      assert.match(planSource, /USING INDEX idx_calls_source/i, `来源下推必须走 idx_calls_source，实际: ${planSource}`);

      const planWindow = db
        .prepare('EXPLAIN QUERY PLAN SELECT call_key, payload FROM calls WHERE account_scope_key IN (?,?) AND ((timestamp >= ? AND timestamp <= ?) OR timestamp IS NULL OR timestamp <= 0)')
        .all(scopeLower, scopeUpper, nowMs - 3600_000, nowMs)
        .map(r => String(r.detail || ''))
        .join(' | ');
      assert.match(planWindow, /USING INDEX idx_calls_account/i, `窗口下推必须走 account 索引，实际: ${planWindow}`);
    } finally {
      db.close();
    }

    // 2. 验证 forEachSqliteLedgerCallsInWindowSync 同时命中大写 scopeKey 与 timestamp=0 遗留行，排除窗外行
    const winKeys = [];
    const winRes = storage.forEachSqliteLedgerCallsInWindowSync(ledgerJsonPath, {
      accountScopeKey: scopeLower,
      startMs: nowMs - 3600_000,
      endMs: nowMs
    }, (_call, key) => winKeys.push(key));
    assert.equal(winRes.ok, true);
    assert.deepEqual(winKeys.sort(), ['c-legacy-zero-ts', 'c-upper-ts']);

    // 3. 验证 forEachSqliteLedgerCallsBySourceSync 精确返回 cli 行
    const cliKeys = [];
    const cliRes = storage.forEachSqliteLedgerCallsBySourceSync(ledgerJsonPath, 'CLI', (_call, key) => cliKeys.push(key));
    assert.equal(cliRes.ok, true);
    assert.deepEqual(cliKeys, ['c-upper-ts']);

    // 4. 验证外部 JSON 变更经 ensureSqliteLedgerMigratedSync 合并入 SQLite 时递增 writeEpoch
    const epochBefore = storage.getSqliteWriteEpoch(ledgerJsonPath);
    fs.writeFileSync(ledgerJsonPath, JSON.stringify({
      version: '1.0.0',
      updatedAt: new Date(nowMs).toISOString(),
      calls: {
        'c-external-new': {
          callId: 'c-external-new',
          source: 'desktop',
          accountScopeKey: scopeLower,
          model: 'gemini-4-neon',
          inputTokens: 500,
          outputTokens: 100,
          timestamp: nowMs - 10_000,
          date: '2026-12-14'
        }
      }
    }));
    const migRes = storage.ensureSqliteLedgerMigratedSync(ledgerJsonPath, { force: true });
    assert.equal(migRes.ok, true);
    assert.equal(migRes.syncedExternalJson, true);
    assert.equal(migRes.mergedCalls, 1);
    const epochAfter = storage.getSqliteWriteEpoch(ledgerJsonPath);
    assert.ok(epochAfter > epochBefore, `外部 JSON 同步合并必须递增 writeEpoch (${epochBefore} -> ${epochAfter})`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Round 26-2: buildModelQuotaSnapshot / parseQuotaFraction / classifyModelQuotaAvailability / groupModelProduct 全链路兼容 snake_case', () => {
  const nowMs = Date.UTC(2026, 11, 14, 18, 0, 0);
  const reset5hIso = new Date(nowMs + 3 * 3600_000).toISOString();
  const reset7dIso = new Date(nowMs + 5 * 86400_000).toISOString();

  const snap = core.buildModelQuotaSnapshot({
    nowMs,
    userStatusRes: {
      user_status: {
        user_tier: { id: 'g1-pro-tier', name: 'Google AI Pro' },
        cascade_model_config_data: {
          client_model_configs: [
            {
              model_id: 'internal-worker-1',
              label: 'Internal Hidden Model',
              is_internal: true,
              quota_info: { remaining_fraction: 0.99, reset_time: reset5hIso }
            },
            {
              model_id: 'gemini-4-neon-high',
              model_or_alias: { model: 'MODEL_PLACEHOLDER_M532' },
              model_display_name: 'Gemini 4 Neon (High)',
              quota_info: { remaining_fraction: 0.65, reset_time: reset5hIso }
            },
            {
              model_id: 'claude-opus-5-5',
              model_display_name: 'Claude Opus 5.5',
              allowed_tiers: ['g1-ultra-tier'],
              unavailability_reason: 'Requires Ultra plan',
              quota_info: { remaining_fraction: 0.80, reset_time: reset5hIso }
            }
          ]
        }
      }
    },
    quotaSummaryRes: {
      groups: [
        {
          group_id: 'grp_gemini',
          display_name: 'Gemini 4 Neon',
          model_ids: ['Gemini 4 Neon'],
          buckets: [
            {
              bucket_id: 'b_5h',
              window: '5h',
              remaining_amount: '650',
              total_amount: '1000',
              reset_time: reset5hIso
            },
            {
              bucket_id: 'b_7d',
              window: 'weekly',
              remaining_fraction: 0.82,
              reset_time: reset7dIso
            }
          ]
        }
      ]
    }
  });

  // 内部模型必须被 is_internal: true 过滤
  const allModelIds = snap.pools.flatMap(p => (p.models || []).flatMap(m => m.modelIds || []));
  assert.ok(!allModelIds.includes('internal-worker-1'), 'is_internal: true 模型不应进入可见配额池');
  assert.ok(allModelIds.includes('gemini-4-neon-high'), 'snake_case client_model_configs 应正常提取模型 ID');

  // Gemini 主池应精准解析 remaining_amount / total_amount = 0.65 与 reset_time
  const gemPool = snap.pools.find(p => p.poolKey === 'shared_gemini_main');
  assert.ok(gemPool, '应构建 shared_gemini_main 共享池');
  assert.equal(gemPool.buckets.length, 2);
  assert.ok(Math.abs(gemPool.buckets[0].remainingFraction - 0.65) < 1e-6);
  assert.equal(gemPool.buckets[0].resetTimeIso, reset5hIso);
  assert.ok(Math.abs(gemPool.buckets[1].remainingFraction - 0.82) < 1e-6);

  // Claude 模型因 allowed_tiers: ['g1-ultra-tier'] 与当前 PRO 套餐不匹配，应标为无权限并透出 unavailability_reason
  const thirdPool = snap.pools.find(p => p.poolKey === 'shared_3p_pool');
  assert.ok(thirdPool, '应构建 shared_3p_pool 共享池');
  assert.equal(thirdPool.noPermission, true);
  assert.equal(thirdPool.models[0].unavailabilityReason, 'Requires Ultra plan');
});

test('Round 26-3: rebuildQuotaIntervalsFromHistory 剔除负时长损坏区间、跨大小写/窗口别名合并并拦截重置漂移', () => {
  const tmpDir = makeSandboxDir('ag-v1027-r26-intervals-');
  try {
    const stateDir = path.join(tmpDir, 'state');
    fs.mkdirSync(stateDir, { recursive: true });
    const nowMs = Date.UTC(2026, 11, 14, 18, 0, 0);
    const email = 'r26-rebuild@example.com';
    const scopeLower = accounts.buildAccountScopeKey(email);
    const scopeUpper = scopeLower.toUpperCase();
    const resetIso1 = new Date(nowMs + 3 * 3600_000).toISOString();
    const resetIso2 = new Date(nowMs + 8 * 3600_000).toISOString(); // 漂移超过 60s -> 新重置周期

    fs.writeFileSync(path.join(stateDir, 'accounts_v1.json'), JSON.stringify({
      version: 1,
      activeAccountEmail: email,
      accounts: {},
      quotaIntervals: [
        // 损坏的负时长区间（时钟回拨）-> 应被直接剔除
        {
          id: 'iv-corrupt-neg',
          email,
          accountScopeKey: scopeLower,
          poolKey: 'shared_gemini_main',
          windowKey: '5h',
          startAtMs: nowMs - 20_000,
          endAtMs: nowMs - 50_000,
          startRemainingPct: 90,
          endRemainingPct: 88,
          deltaPp: -2
        },
        // 片段 1：小写 scopeKey + 5h
        {
          id: 'iv-1',
          email,
          accountScopeKey: scopeLower,
          poolKey: 'shared_gemini_main',
          windowKey: '5h',
          startAtMs: nowMs - 120_000,
          endAtMs: nowMs - 90_000,
          startRemainingPct: 90,
          endRemainingPct: 86,
          deltaPp: -4,
          bucketDeltas: {
            '5h': { startRemainingFraction: 0.90, endRemainingFraction: 0.86, resetTimeIso: resetIso1 },
            '7d': { startRemainingFraction: 0.95, endRemainingFraction: 0.94, resetTimeIso: resetIso1 }
          }
        },
        // 片段 2：大写 scopeKey + five_hour / weekly 别名 -> 必须与片段 1 合并，且 bucketDeltas 不割裂
        {
          id: 'iv-2',
          email,
          accountScopeKey: scopeUpper,
          poolKey: 'shared_gemini_main',
          windowKey: 'five_hour',
          startAtMs: nowMs - 85_000,
          endAtMs: nowMs - 60_000,
          startRemainingPct: 86,
          endRemainingPct: 80,
          deltaPp: -6,
          bucketDeltas: {
            five_hour: { startRemainingFraction: 0.86, endRemainingFraction: 0.80, resetTimeIso: resetIso1 },
            weekly: { startRemainingFraction: 0.94, endRemainingFraction: 0.92, resetTimeIso: resetIso1 }
          }
        },
        // 片段 3：five_hour 键携带新重置时间 -> 必须识别重置漂移并独立分段，绝不与片段 1+2 误合并
        {
          id: 'iv-3-shifted',
          email,
          accountScopeKey: scopeLower,
          poolKey: 'shared_gemini_main',
          windowKey: 'five_hour',
          startAtMs: nowMs - 55_000,
          endAtMs: nowMs - 30_000,
          startRemainingPct: 80,
          endRemainingPct: 75,
          deltaPp: -5,
          bucketDeltas: {
            five_hour: { startRemainingFraction: 0.80, endRemainingFraction: 0.75, resetTimeIso: resetIso2 }
          }
        }
      ]
    }));

    const mgr = accounts.createAccountsManager({
      stateDir,
      credentialStore: {
        getPaths: () => ({ desktopDbPath: '', ideDbPath: '', googleAccountsPath: '', oauthCredsPath: '' }),
        readWindowsSystemCredential: () => null,
        readMacKeychainCredential: () => null,
        captureSnapshot: () => ({}),
        applyCredential: () => ({ ok: true }),
        restoreSnapshot: () => ({ ok: true })
      }
    });

    const res = mgr.rebuildQuotaIntervalsFromHistory({ ledgerPath: path.join(tmpDir, 'nonexistent_ledger.json') });
    assert.equal(res.ok, true);
    assert.equal(res.beforeCount, 4);
    // 4 条 -> 剔除 1 条负时长，前 2 条合并为 1 条，第 3 条因重置漂移独立保留 -> 共 2 条
    assert.equal(res.afterCount, 2);

    const first = res.intervals[0];
    assert.equal(first.startRemainingPct, 90);
    assert.equal(first.endRemainingPct, 80);
    assert.equal(first.deltaPp, -10);
    // bucketDeltas 应全部归一化为 5h 与 weekly，不存在割裂的 five_hour/7d 重复键
    assert.deepEqual(Object.keys(first.bucketDeltas).sort(), ['5h', 'weekly']);
    assert.ok(Math.abs(first.bucketDeltas['5h'].deltaPp - (-10)) < 1e-4);
    assert.ok(Math.abs(first.bucketDeltas.weekly.deltaPp - (-3)) < 1e-4);

    const second = res.intervals[1];
    assert.equal(second.id, 'iv-3-shifted');
    assert.deepEqual(Object.keys(second.bucketDeltas), ['5h']);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
