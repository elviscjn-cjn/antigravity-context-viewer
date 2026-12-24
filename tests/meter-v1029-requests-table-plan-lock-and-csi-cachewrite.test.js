'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const core = require('../lib/meter-core');
const reqTable = require('../src/renderer/requests-table');
const planRedesign = require('../src/renderer/plan-page-redesign');

test('切片13-1: requests-table 写缓存计费对账守恒、命中率分母准确、时间解析全兼容与空值防护', () => {
  const rec = {
    model: 'claude-opus-5-5',
    date: '2026-12-14',
    inputTokens: 20000,
    cache_creation_tokens: 80000,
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
  const sumParts = detail.inputCost + detail.cacheWriteCost + detail.cacheCost + detail.outputCost;
  assert.ok(Math.abs(sumParts - detail.costUSD) < 1e-6, `cost parts sum ${sumParts} !== costUSD ${detail.costUSD}`);
  assert.ok(detail.savedUSD > 0);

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

  const hitInfo = reqTable.resolveCacheHitInfo(rec);
  assert.equal(hitInfo.known, true);
  assert.equal(hitInfo.pct, 50);
  assert.equal(hitInfo.text, '50%');

  const pureWriteHit = reqTable.resolveCacheHitInfo({
    inputTokens: 0,
    cacheCreationInputTokens: 50000,
    cacheReadTokens: 0,
    cacheReadPct: ''
  });
  assert.equal(pureWriteHit.known, true);
  assert.equal(pureWriteHit.pct, 0);
  assert.equal(pureWriteHit.isZero, true);

  const falsePctHit = reqTable.resolveCacheHitInfo({
    ...rec,
    cacheReadPct: false
  });
  assert.equal(falsePctHit.pct, 50);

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
  const lockedProMeta = planRedesign.resolveVisualTierMeta({
    tierKey: 'pro',
    tierName: 'Google AI Pro',
    tierLockedByOfficial: true,
    planTierOverride: 'ultra_20x'
  }, core);
  assert.equal(lockedProMeta.specKey, 'pro');
  assert.equal(lockedProMeta.badgeLabel, 'PRO');

  const lockedU5Meta = planRedesign.resolveVisualTierMeta({
    tierKey: 'ultra',
    multiplier: 5,
    tierName: 'Google AI Ultra 5x',
    tierLockedByOfficial: true,
    planTierOverride: 'ultra_20x'
  }, core);
  assert.equal(lockedU5Meta.specKey, 'ultra_5x');
  assert.equal(lockedU5Meta.badgeLabel, '5x ULTRA');

  const unsplitUltraMeta = planRedesign.resolveVisualTierMeta({
    tierKey: 'ultra',
    tierName: 'Google AI Ultra',
    tierLockedByOfficial: true,
    planTierOverride: 'ultra_20x'
  }, core);
  assert.equal(unsplitUltraMeta.specKey, 'ultra_20x');

  const accLockedPro = {
    email: 'pro-user@example.com',
    isActive: true,
    tierCode: 'PRO',
    tierLockedByOfficial: true,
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

  const downgradedAcc = {
    email: 'downgraded@example.com',
    isActive: false,
    tierCode: 'PRO',
    userTier: { name: 'Google AI Ultra 20x' }
  };
  const downgradedMeta = planRedesign.resolveAccountVisualTierMeta(downgradedAcc, null, core);
  assert.equal(downgradedMeta.specKey, 'pro');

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
  assert.equal(day.cacheReadPct, 50);
});
