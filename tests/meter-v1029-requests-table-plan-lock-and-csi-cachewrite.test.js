'use strict';

/**
 * v1.0.29 切片 13 沙箱单测：
 * 1. requests-table.js: computeRecordCostDetail 透传写缓存（含 snake_case 别名）并严格对账
 *    inputCost + cacheWriteCost + cacheCost + outputCost === costUSD；resolveCacheHitInfo 计入写缓存分母
 *    且免疫 cacheReadPct:''/false；formatTableTime 兼容 timestampMs/10位秒级并免疫 boolean.
 * 2. plan-page-redesign.js: resolveVisualTierMeta 与 resolveAccountVisualTierMeta 遵守官方锁定
 *    tierLockedByOfficial（严禁残留 planTierOverride 越权篡改），仅允许未拆分 ultra 细化 5x/20x，
 *    且按权威字段优先级判定防降级账号被旧 userTier 串档.
 * 3. cross-session-insights.js: buildEffectiveCrossSessionInsights 兜底 dailyMap 纳入 cacheWrite 分母.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const core = require('../lib/meter-core');
const reqTable = require('../src/renderer/requests-table');
const planRedesign = require('../src/renderer/plan-page-redesign');

test('切片13-1: requests-table 写缓存计费对账守恒、命中率分母准确、时间解析全兼容与空值防护', () => {
  // 1. 重度写缓存请求（Claude Opus 5.5：input $5/M, cacheWrite $6.25/M, cacheRead $0.5/M, output $25/M）
  const rec = {
    model: 'claude-opus-5-5',
    date: '2026-12-14',
    inputTokens: 20000,
    cache_creation_tokens: 80000, // snake_case 别名
    cacheReadTokens: 100000,
    outputTokens: 10000
  };
  const detail = reqTable.computeRecordCostDetail(rec, {
    calculateCost: (r) => core.calculateRequestApiCost(r)
  });

  assert.equal(detail.isPriced, true);
  assert.equal(detail.hasCacheWrite, true);
  assert.equal(detail.cacheWrite, 80000);
  assert.ok(detail.cacheWriteUnit > detail.inputUnit, `expected 1.25x cacheWriteUnit > inputUnit, got ${detail.cacheWriteUnit} vs ${detail.inputUnit}`);
  assert.ok(detail.cacheWriteCost > 0);
  // 四分项金额之和严格等于 costUSD
  const sumParts = detail.inputCost + detail.cacheWriteCost + detail.cacheCost + detail.outputCost;
  assert.ok(Math.abs(sumParts - detail.costUSD) < 1e-6, `cost parts sum ${sumParts} !== costUSD ${detail.costUSD}`);
  assert.ok(detail.savedUSD > 0);

  // 2. 空串 / boolean 不能误判 hasCacheWrite=true 或 costUSD=0
  const dirtyRec = {
    model: 'unknown-unpriced-model',
    isPriced: true,
    costUSD: '',
    cacheCreationInputTokens: false,
    inputTokens: 1000
  };
  const dirtyDetail = reqTable.computeRecordCostDetail(dirtyRec, {});
  assert.equal(dirtyDetail.hasCacheWrite, false);
  assert.equal(dirtyDetail.cacheWrite, 0);
  assert.equal(dirtyDetail.isPriced, false);
  assert.equal(dirtyDetail.costUSD, null);

  // 3. resolveCacheHitInfo 必须将 cacheWrite 纳入总输入分母（100k / (20k + 80k + 100k) = 50%，绝非 83.3%）
  const hitInfo = reqTable.resolveCacheHitInfo(rec);
  assert.equal(hitInfo.known, true);
  assert.equal(hitInfo.pct, 50);
  assert.equal(hitInfo.text, '50%');

  // 纯写缓存（inp=0, cacheRead=0, cacheWrite=50000）应为 known=true, 0%
  const pureWriteHit = reqTable.resolveCacheHitInfo({
    inputTokens: 0,
    cacheCreationInputTokens: 50000,
    cacheReadTokens: 0,
    cacheReadPct: '' // 空串不能覆盖计算结果
  });
  assert.equal(pureWriteHit.known, true);
  assert.equal(pureWriteHit.pct, 0);
  assert.equal(pureWriteHit.isZero, true);

  // 预填 cacheReadPct: false 不能把真实 50% 覆盖成 0%
  const falsePctHit = reqTable.resolveCacheHitInfo({
    ...rec,
    cacheReadPct: false
  });
  assert.equal(falsePctHit.pct, 50);

  // 4. formatTableTime: 支持 timestampMs / 10 位秒级 / createdAt，拒绝 boolean 伪造 1970 年
  const refNow = new Date('2026-12-14T15:30:00Z');
  const tsMs = Date.parse('2026-12-14T10:15:20Z');
  const tFromMs = reqTable.formatTableTime({ timestampMs: tsMs }, refNow);
  assert.equal(tFromMs.ts, tsMs);
  assert.notEqual(tFromMs.text, '—');

  const tFromSec = reqTable.formatTableTime({ timestamp: Math.floor(tsMs / 1000) }, refNow);
  assert.equal(tFromSec.ts, tsMs);

  const tFromBool = reqTable.formatTableTime({ timestamp: true }, refNow);
  assert.equal(tFromBool.ts, 0);
  assert.equal(tFromBool.text, '—');

  const tFromCreatedAt = reqTable.formatTableTime({ createdAt: '2026-12-14T10:15:20Z' }, refNow);
  assert.equal(tFromCreatedAt.ts, tsMs);
});

test('切片13-2: plan-page-redesign 严守官方锁定 tierLockedByOfficial 防手选 override 篡改与降级串档', () => {
  // 1. resolveVisualTierMeta: 官方锁定 PRO，即使残留 planTierOverride='ultra_20x' 也必须保持 PRO
  const lockedProMeta = planRedesign.resolveVisualTierMeta({
    tierKey: 'pro',
    tierName: 'Google AI Pro',
    tierLockedByOfficial: true,
    planTierOverride: 'ultra_20x'
  }, core);
  assert.equal(lockedProMeta.specKey, 'pro');
  assert.equal(lockedProMeta.badgeLabel, 'PRO');

  // 官方锁定 ULTRA 5x，严禁手选 ultra_20x 篡改
  const lockedU5Meta = planRedesign.resolveVisualTierMeta({
    tierKey: 'ultra',
    multiplier: 5,
    tierName: 'Google AI Ultra 5x',
    tierLockedByOfficial: true,
    planTierOverride: 'ultra_20x'
  }, core);
  assert.equal(lockedU5Meta.specKey, 'ultra_5x');
  assert.equal(lockedU5Meta.badgeLabel, '5x ULTRA');

  // 官方仅返回未拆分倍率 ultra 时，允许手选 ultra_20x 细化展示
  const unsplitUltraMeta = planRedesign.resolveVisualTierMeta({
    tierKey: 'ultra',
    tierName: 'Google AI Ultra',
    tierLockedByOfficial: true,
    planTierOverride: 'ultra_20x'
  }, core);
  assert.equal(unsplitUltraMeta.specKey, 'ultra_20x');

  // 2. resolveAccountVisualTierMeta: 活跃账号官方锁定 PRO，绝不被全局 planStatus.planTierOverride='ultra_20x' 伪装成 ULTRA
  const accLockedPro = {
    email: 'pro-user@example.com',
    isActive: true,
    tierCode: 'PRO',
    tierLockedByOfficial: true,
    // 模拟历史残留旧字段含 ultra，按优先级不得串档
    userTier: { name: 'Google AI Ultra' }
  };
  const psWithOverride = {
    email: 'pro-user@example.com',
    tierKey: 'pro',
    tierLockedByOfficial: true,
    planTierOverride: 'ultra_20x'
  };
  const accMeta = planRedesign.resolveAccountVisualTierMeta(accLockedPro, psWithOverride, core);
  assert.equal(accMeta.specKey, 'pro');
  assert.equal(accMeta.badgeLabel, 'PRO');
  assert.equal(accMeta.isPaid, true);

  // 3. 降级账号（未显式锁定但 tierCode='PRO'，旧 userTier 残留 'Google AI Ultra'）按字段优先级准确识别 PRO
  const downgradedAcc = {
    email: 'downgraded@example.com',
    isActive: false,
    tierCode: 'PRO',
    userTier: { name: 'Google AI Ultra 20x' }
  };
  const downgradedMeta = planRedesign.resolveAccountVisualTierMeta(downgradedAcc, null, core);
  assert.equal(downgradedMeta.specKey, 'pro');

  // 4. snake_case paid_tier + quota_multiplier 支持
  const snakeAcc = {
    email: 'snake-u20@example.com',
    isActive: false,
    paid_tier: { name: 'Google AI Ultra' },
    quota_multiplier: 20
  };
  const snakeMeta = planRedesign.resolveAccountVisualTierMeta(snakeAcc, null, core);
  assert.equal(snakeMeta.specKey, 'ultra_20x');
});

test('切片13-3: cross-session-insights dailyMap 兜底聚合纳入 cacheWrite 修正命中率分母', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'cross-session-insights.js'), 'utf8');
  const wrapped = `
    (function() {
      ${src}
      return { buildEffectiveCrossSessionInsights };
    })();
  `;
  const sandbox = {
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Set,
    Map,
    RegExp,
    ANTIGRAVITY_TOKEN_DATA: {
      crossSessionInsights: { dailyInsights: {} },
      dailyMap: {
        '2026-12-14': {
          input: 20000,
          cacheWrite: 80000,
          cache: 100000,
          output: 10000,
          total: 210000,
          steps: 4
        }
      }
    }
  };
  const csi = vm.runInNewContext(wrapped, sandbox, { filename: 'cross-session-insights.js' });
  const eff = csi.buildEffectiveCrossSessionInsights();
  const day = eff.dailyInsights['2026-12-14'];
  assert.ok(day);
  assert.equal(day.cacheWrite, 80000);
  // 100k / (20k + 80k + 100k) = 50%（而非漏算写缓存的 83.3%）
  assert.equal(day.cacheReadPct, 50);
});
