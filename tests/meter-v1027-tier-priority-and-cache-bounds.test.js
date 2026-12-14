'use strict';

/**
 * v1.0.27 Round 8（切片 10）专项单测：
 * 1. 已登录账号套餐档位权威分层解析（防升降级历史字段污染）与 snake_case CloudCode 载荷 5x/20x 精准锁定
 * 2. 常驻收集器全局缓存 LRU 有界上限（sessionTaskQuotaHistory / annotationsPbtxtCache / transcriptFileCache 真 LRU 晋升）
 *
 * 所有用例严格使用 os.tmpdir() 独立临时沙箱目录，并在 finally 中彻底清理。
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const accountsMod = require('../lib/meter-accounts');
const collector = require('../lib/meter-collector');

function makeSandboxDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('Round 8-1: resolveAccountSubscriptionTier 实时快照层严格优先于历史顶层残留，防止升降级串档', () => {
  // 场景 A：账号从 ULTRA 20x 降级为 PRO，顶层仍残留旧 rawTier / subscriptionTier
  const downgradedRec = {
    email: 'downgraded@example.com',
    subscriptionTier: 'Google AI Ultra 20x',
    rawTier: 'g1-ultra-20x',
    quotaSnapshot: {
      subscription_tier: 'g1-pro-tier',
      raw_tier: 'g1-ultra-20x'
    }
  };
  const resDown = accountsMod.resolveAccountSubscriptionTier(downgradedRec, 'ultra_20x');
  assert.equal(resDown.tierCode, 'PRO', '最新快照为 PRO 时不得被历史 ULTRA 残留污染');
  assert.equal(resDown.tierSpecKey, 'pro');
  assert.equal(resDown.tierLockedByOfficial, true);
  assert.equal(resDown.tierSource, 'official_api');
  assert.equal(resDown.ignoredManualOverride, 'ultra_20x', '冲突手选覆盖必须被拦截并留痕');

  // 场景 B：账号从 PRO 升级为 ULTRA 5x，实时快照使用 snake_case paid_tier + quota_multiplier
  const upgradedRec = {
    email: 'upgraded@example.com',
    subscriptionTier: 'Google AI Pro',
    rawTier: 'g1-pro-tier',
    quotaSnapshot: {
      paid_tier: {
        id: 'g1-ultra-tier',
        display_name: 'Google AI Ultra',
        quota_multiplier: 5
      }
    }
  };
  const resUp = accountsMod.resolveAccountSubscriptionTier(upgradedRec, 'ultra_20x');
  assert.equal(resUp.tierCode, 'ULTRA');
  assert.equal(resUp.tierSpecKey, 'ultra_5x');
  assert.equal(resUp.multiplier, 5);
  assert.equal(resUp.tierName, 'Google AI Ultra 5x');
  assert.equal(resUp.tierLockedByOfficial, true);
  assert.equal(resUp.ignoredManualOverride, 'ultra_20x');

  // 场景 C：全 snake_case 载荷 + monthly_prompt_credits 量级精准锁定 ULTRA 20x
  const snakeUltra20 = {
    email: 'snake20x@example.com',
    quotaSnapshot: {
      user_tier: { id: 'g1-ultra-tier' },
      plan_status: {
        plan_info: {
          monthly_prompt_credits: 600000
        }
      }
    }
  };
  const res20 = accountsMod.resolveAccountSubscriptionTier(snakeUltra20, 'pro');
  assert.equal(res20.tierCode, 'ULTRA');
  assert.equal(res20.tierSpecKey, 'ultra_20x');
  assert.equal(res20.multiplier, 20);
  assert.equal(res20.tierName, 'Google AI Ultra 20x');
  assert.equal(res20.tierLockedByOfficial, true);
  assert.equal(res20.ignoredManualOverride, 'pro');

  // 场景 D：无实时快照时优雅回退至账号主记录顶层 plan_tier (snake_case)
  const topOnlyRec = {
    email: 'toponly@example.com',
    plan_tier: 'g1-pro-tier'
  };
  const resTop = accountsMod.resolveAccountSubscriptionTier(topOnlyRec, 'free');
  assert.equal(resTop.tierCode, 'PRO');
  assert.equal(resTop.tierLockedByOfficial, true);
  assert.equal(resTop.ignoredManualOverride, 'free');
});

test('Round 8-2: sessionTaskQuotaHistory 在超多会话高频写入下严格遵守 LRU 硬上限（<=128）', () => {
  const tmpDir = makeSandboxDir('ag-v1027-cache-taskquota-');
  try {
    const beforeStats = collector.getRuntimeCacheBoundsStatsForTest();
    const limit = beforeStats.limits.sessionTaskQuotaHistory;
    assert.equal(limit, 128);

    const totalSessions = limit + 45;
    for (let i = 0; i < totalSessions; i++) {
      const sid = `v1027-bound-sess-${String(i).padStart(4, '0')}`;
      const res = collector.mergeRendererTaskQuotaObservation({
        sessionId: sid,
        turnStepIndex: 1,
        observation: {
          taskId: `${sid}::user_1`,
          sessionId: sid,
          taskStatus: 'completed',
          windows: {
            '5h': {
              windowKey: '5h',
              status: 'measured',
              deltaPct: 0.5,
              startRemainingPct: 99.5,
              endRemainingPct: 99.0
            }
          }
        }
      }, { stateDir: tmpDir });
      assert.equal(res.ok, true);
    }

    const afterStats = collector.getRuntimeCacheBoundsStatsForTest();
    assert.ok(
      afterStats.sizes.sessionTaskQuotaHistory <= limit,
      `sessionTaskQuotaHistory 必须被严格限制在 <= ${limit}，实际 ${afterStats.sizes.sessionTaskQuotaHistory}`
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Round 8-3: annotationsPbtxtCache 与 transcriptFileCache 遵守硬上限并验证 transcript 真 LRU 晋升', () => {
  const tmpDir = makeSandboxDir('ag-v1027-cache-pbtxt-lru-');
  try {
    // 1. 验证 annotationsPbtxtCache 扫描超过上限的 .pbtxt 后缓存条数严格不超过上限
    const annDir = path.join(tmpDir, 'annotations');
    fs.mkdirSync(annDir, { recursive: true });
    const pbLimit = collector.getRuntimeCacheBoundsStatsForTest().limits.annotationsPbtxtCache;
    assert.equal(pbLimit, 2000);
    const totalPb = pbLimit + 60;
    for (let i = 0; i < totalPb; i++) {
      const f = path.join(annDir, `conv-${String(i).padStart(5, '0')}.pbtxt`);
      fs.writeFileSync(f, `archived: ${i % 2 === 0 ? 'true' : 'false'}\n`, 'utf8');
    }
    const archivedIdx = collector.loadAnnotationsArchivedIndex([tmpDir]);
    assert.equal(archivedIdx.size, totalPb, '返回值必须完整覆盖所有扫描到的归档记录');
    const pbStats = collector.getRuntimeCacheBoundsStatsForTest();
    assert.ok(
      pbStats.sizes.annotationsPbtxtCache <= pbLimit,
      `annotationsPbtxtCache 大小必须 <= ${pbLimit}，实际 ${pbStats.sizes.annotationsPbtxtCache}`
    );

    // 2. 验证 loadIncrementalTranscriptRecords 命中缓存时执行真 LRU 晋升（热点会话排到尾部不被最先淘汰）
    const txDir = path.join(tmpDir, 'brain', 'sess-hot');
    fs.mkdirSync(txDir, { recursive: true });
    const hotPath = path.join(txDir, 'transcript.jsonl');
    const coldPath = path.join(tmpDir, 'brain', 'sess-cold', 'transcript.jsonl');
    fs.mkdirSync(path.dirname(coldPath), { recursive: true });
    const line = JSON.stringify({
      created_at: '2026-12-14T12:00:00.000Z',
      model: 'gemini-4-neon',
      input_tokens: 100,
      output_tokens: 20
    }) + '\n';
    fs.writeFileSync(hotPath, line, 'utf8');
    fs.writeFileSync(coldPath, line, 'utf8');

    const localCache = new Map();
    const stHot = fs.statSync(hotPath);
    const stCold = fs.statSync(coldPath);
    // 先读 hot（在队头），再读 cold（在队尾）
    const r1 = collector.loadIncrementalTranscriptRecords(hotPath, stHot, localCache);
    assert.equal(r1.mode, 'full');
    const r2 = collector.loadIncrementalTranscriptRecords(coldPath, stCold, localCache);
    assert.equal(r2.mode, 'full');
    assert.equal(Array.from(localCache.keys())[0], hotPath);

    // 再次命中 hotPath 缓存，应触发真 LRU 晋升：hotPath 移至队尾，coldPath 变为队头
    const r3 = collector.loadIncrementalTranscriptRecords(hotPath, stHot, localCache);
    assert.equal(r3.mode, 'cache-hit');
    const orderAfterHit = Array.from(localCache.keys());
    assert.deepEqual(orderAfterHit, [coldPath, hotPath], '命中缓存后热点会话必须晋升至 LRU 尾部');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
