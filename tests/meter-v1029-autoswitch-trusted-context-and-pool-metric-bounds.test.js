'use strict';

/**
 * v1.0.29 切片 9 沙箱单测：
 * 1. deriveTrustedAutoSwitchQuotaContext 免疫 nowMs/maxAgeMs/maxFutureSkewMs 为 null 的 Number(null)===0 陷阱，
 *    并自动归一化 10 位秒级快照时间戳.
 * 2. inspectPoolMetric / evaluateAutoSwitchCandidateReadiness 免疫 remainingFraction: ''/false 变 0%、
 *    resetAtMs: true 变 1970 假重置、秒级 resetAtMs 假过期，支持 bucketId 兜底与 fetchedAtMs/updatedAtMs 兜底新鲜度，
 *    且免疫 thresholdPct: null / maxStaleMs: null / nowMs: null.
 * 3. ide-bridge /record-calls 将大写 'IDE'/'CLI'/'DESKTOP' 统一归一化小写入账.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const accountsMod = require('../lib/meter-accounts');
const ideBridge = require('../lib/ide-bridge');

test('切片9-1: deriveTrustedAutoSwitchQuotaContext 免疫 null 参数陷阱并支持 10 位秒级时间戳归一化', () => {
  const realNowMs = Date.now();
  const snapSec = Math.floor((realNowMs - 15000) / 1000);
  const resPayload = {
    ok: true,
    email: 'alice@example.com',
    snapshot: {
      syncState: 'fresh',
      email: 'alice@example.com',
      updatedAtMs: snapSec
    }
  };

  // nowMs: null, maxAgeMs: null, maxFutureSkewMs: null 不得触发 Number(null)===0 误判 future/stale
  const ctx = accountsMod.deriveTrustedAutoSwitchQuotaContext({
    res: resPayload,
    activeEmail: 'alice@example.com',
    nowMs: null,
    maxAgeMs: null,
    maxFutureSkewMs: null
  });
  assert.equal(ctx.trusted, true, `预期 trusted=true，实际: ${JSON.stringify(ctx)}`);
  assert.equal(ctx.syncState, 'fresh');
  assert.equal(ctx.snapTs, snapSec * 1000, '10 位秒级快照时间戳应归一化为毫秒');

  // 若显式传真实有限 maxAgeMs=5000，则 15s 前的快照应被正确拦成 stale
  const staleCtx = accountsMod.deriveTrustedAutoSwitchQuotaContext({
    res: resPayload,
    activeEmail: 'alice@example.com',
    nowMs: realNowMs,
    maxAgeMs: 5000
  });
  assert.equal(staleCtx.trusted, false);
  assert.equal(staleCtx.syncState, 'stale');
});

test('切片9-2: evaluateAutoSwitchCandidateReadiness 免疫空串/布尔损坏、秒级 resetAtMs 与 null 阈值，支持 bucketId 与 fetchedAtMs 兜底', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1029-s9-readiness-'));
  try {
    const mgr = accountsMod.createAccountsManager({
      stateDir: tmpDir,
      agDir: tmpDir,
      pluginSettingsDir: tmpDir
    });
    const nowMs = Date.parse('2026-12-14T12:00:00Z');
    const futureSec = Math.floor(Date.parse('2026-12-14T17:00:00Z') / 1000);

    const accounts = [
      // 1. 损坏 remainingFraction: '' 且 resetAtMs: true（绝不可误判成 0% 或 100% 假重置）
      {
        email: 'corrupt-empty@example.com',
        hasRefreshToken: true,
        lastQuotaUpdatedAtMs: nowMs - 10000,
        quotaSnapshot: {
          fetchedAtMs: nowMs - 10000,
          pools: [{
            poolKey: 'shared_gemini_main',
            buckets: [{
              windowShort: '5h',
              remainingFraction: '',
              resetAtMs: true
            }]
          }]
        }
      },
      // 2. 损坏 remainingFraction: false（绝不可当成 0%）
      {
        email: 'corrupt-bool@example.com',
        hasRefreshToken: true,
        lastQuotaUpdatedAtMs: nowMs - 10000,
        quotaSnapshot: {
          fetchedAtMs: nowMs - 10000,
          pools: [{
            poolKey: 'shared_gemini_main',
            buckets: [{
              windowShort: '5h',
              remainingFraction: false,
              resetAtMs: futureSec
            }]
          }]
        }
      },
      // 3. 秒级未来 resetAtMs + 仅剩 5%（绝不可被秒级误判成 1970 过期 100%，也不可因 thresholdPct: null 放行）
      {
        email: 'low-sec-reset@example.com',
        hasRefreshToken: true,
        lastQuotaUpdatedAtMs: nowMs - 10000,
        quotaSnapshot: {
          fetchedAtMs: nowMs - 10000,
          pools: [{
            poolKey: 'shared_gemini_main',
            buckets: [{
              windowShort: '5h',
              remainingFraction: 0.05,
              resetAtMs: futureSec
            }]
          }]
        }
      },
      // 4. 仅通过 bucketId='quota_5h' 匹配，且 lastQuotaUpdatedAtMs 缺失但 quotaSnapshot.fetchedAtMs 新鲜（80% 健康候选）
      {
        email: 'healthy-bucketid@example.com',
        hasRefreshToken: true,
        lastQuotaUpdatedAtMs: null,
        quotaSnapshot: {
          fetchedAtMs: nowMs - 20000,
          pools: [{
            poolKey: 'shared_gemini_main',
            buckets: [{
              bucketId: 'quota_5h',
              remainingFraction: 0.8,
              resetAtMs: futureSec
            }]
          }]
        }
      }
    ];

    const readiness = mgr.evaluateAutoSwitchCandidateReadiness(accounts, {
      poolKey: 'shared_gemini_main',
      windowKey: '5h',
      metricMode: 'remaining_pct',
      thresholdPct: null,
      candidates: accounts.map((a) => a.email)
    }, {
      nowMs,
      maxStaleMs: null,
      enforceMaxAge: true,
      activeEmail: 'active@example.com'
    });

    assert.deepEqual(readiness.missingWindowEmails.sort(), ['corrupt-bool@example.com', 'corrupt-empty@example.com']);
    assert.deepEqual(readiness.belowThresholdEmails, ['low-sec-reset@example.com'], '秒级未来 resetAtMs + 5% 余量必须在默认 10% 阈值下被拦截');
    assert.deepEqual(readiness.staleOrErrorEmails, [], 'quotaSnapshot.fetchedAtMs 新鲜且 maxStaleMs:null 回退 5min，不应误标 stale');
    assert.equal(readiness.switchableCount, 1);
    assert.equal(readiness.eligible[0].email, 'healthy-bucketid@example.com');
    assert.equal(readiness.eligible[0].remainingPct, 80);
    assert.equal(readiness.eligible[0].assumedReset, false, '未来秒级 resetAtMs 绝不可被误标为 assumedReset');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('切片9-3: ide-bridge /record-calls 将大写 IDE/CLI/DESKTOP 源全部归一化为小写入账', async () => {
  const captured = [];
  const bridge = ideBridge.createIdeBridge({
    discoverLiveDaemonHubs: async () => [],
    getSharedAccountsManager: () => ({
      getOverviewState: () => ({ activeAccountEmail: null, accountSessions: [] })
    }),
    recordModelCallsAsync: async (calls) => {
      captured.push(...calls);
      return { ok: true, changed: calls.length > 0 };
    }
  });

  try {
    const res = await bridge.dispatch('/record-calls', {
      calls: [
        { callId: 'c1', source: 'IDE', totalTokens: 100 },
        { callId: 'c2', source: ' CLI ', totalTokens: 200 },
        { callId: 'c3', source: 'DESKTOP', totalTokens: 300 },
        null,
        'invalid-entry'
      ]
    });
    assert.equal(res.ok, true);
    assert.equal(res.changed, true);
    assert.deepEqual(captured.map((c) => [c.callId, c.source]), [
      ['c1', 'ide'],
      ['c2', 'cli'],
      ['c3', 'desktop']
    ]);
  } finally {
    bridge.dispose();
  }
});
