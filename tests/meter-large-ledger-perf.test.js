'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const storage = require('../lib/meter-storage');
const collector = require('../lib/meter-collector');

function buildSyntheticLargeLedger(filePath, {
  cascadeCount = 60,
  callsPerCascade = 200,
  targetCascadeId = '11111111-1111-4111-8111-111111111111'
} = {}) {
  const calls = {};
  const expectedTargetCalls = [];
  const baseTs = Date.UTC(2026, 10, 1, 8, 0, 0);
  const models = [
    'MODEL_PLACEHOLDER_M26',
    'MODEL_PLACEHOLDER_M35',
    'MODEL_CLAUDE_4_5_SONNET_THINKING'
  ];

  for (let c = 0; c < cascadeCount; c++) {
    const cid = c === 0
      ? targetCascadeId
      : `22222222-2222-4222-8222-${String(c).padStart(12, '0')}`;
    for (let i = 0; i < callsPerCascade; i++) {
      const idx = c * callsPerCascade + i;
      const callId = `resp_${String(c).padStart(3, '0')}_${String(i).padStart(4, '0')}`;
      const ts = baseTs + idx * 1000;
      const d = new Date(ts);
      const dateStr = d.toISOString().slice(0, 10);
      const model = models[idx % models.length];
      const rec = {
        callId,
        responseId: callId,
        cascadeId: cid,
        stepIndex: i * 2 + 1,
        source: 'desktop',
        model,
        modelExactId: model,
        modelLabel: model,
        inputTokens: 1200 + (idx % 300),
        cacheReadTokens: 8000 + (idx % 1000),
        outputTokens: 350 + (idx % 150),
        totalTokens: 9550 + (idx % 300) + (idx % 1000) + (idx % 150),
        costUSD: 0.0125,
        isPriced: true,
        status: 'final',
        durationSec: 2.4,
        ttftSec: 0.6,
        streamingSec: 1.8,
        tps: 145.8,
        streamingTps: 194.4,
        date: dateStr,
        created_at: d.toISOString(),
        paddingMeta: 'x'.repeat(180)
      };
      calls[callId] = rec;
      if (cid === targetCascadeId) {
        expectedTargetCalls.push(rec);
      }
    }
  }

  const ledgerObj = {
    version: '1.0.0',
    updatedAt: new Date(baseTs + 99999999).toISOString(),
    calls
  };
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(ledgerObj), 'utf8');
  return {
    totalCalls: cascadeCount * callsPerCascade,
    targetCascadeId,
    expectedTargetCalls,
    sizeBytes: fs.statSync(filePath).size
  };
}

test('大账本流式读取与按偏移切片查询：不整库常驻且单会话仅读局部字节', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-large-ledger-stream-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const ledgerPath = path.join(root, 'pricing_ledger_v1.json');
  const fixture = buildSyntheticLargeLedger(ledgerPath, { cascadeCount: 40, callsPerCascade: 150 });
  assert.ok(fixture.sizeBytes >= 3 * 1024 * 1024, `构造账本应 >= 3MB，当前 ${(fixture.sizeBytes / 1048576).toFixed(2)}MB`);

  assert.equal(typeof storage.streamLedgerCallsSync, 'function', 'meter-storage 应导出 streamLedgerCallsSync');
  assert.equal(typeof storage.readLedgerCallSlicesSync, 'function', 'meter-storage 应导出 readLedgerCallSlicesSync');

  let streamedCount = 0;
  const targetRanges = [];
  const meta = storage.streamLedgerCallsSync(ledgerPath, (callKey, callObj, byteStart, byteEnd) => {
    streamedCount += 1;
    assert.ok(Number.isInteger(byteStart) && Number.isInteger(byteEnd) && byteEnd > byteStart);
    if (callObj && callObj.cascadeId === fixture.targetCascadeId) {
      targetRanges.push([byteStart, byteEnd]);
    }
  });

  assert.equal(streamedCount, fixture.totalCalls);
  assert.equal(meta.version, '1.0.0');
  assert.equal(targetRanges.length, fixture.expectedTargetCalls.length);

  // 统计局部切片读取的精确字节数，必须远小于整个账本
  let sliceReadBytes = 0;
  const wrappedFs = {
    ...fs,
    readSync(fd, buffer, offset, length, position) {
      const n = fs.readSync(fd, buffer, offset, length, position);
      if (n > 0) sliceReadBytes += n;
      return n;
    }
  };
  const slicedCalls = storage.readLedgerCallSlicesSync(ledgerPath, targetRanges, { fs: wrappedFs });
  assert.equal(slicedCalls.length, fixture.expectedTargetCalls.length);
  assert.ok(
    sliceReadBytes < fixture.sizeBytes * 0.1,
    `单会话切片读盘应小于全账本 10%，实际 ${(sliceReadBytes / 1024).toFixed(1)}KB / ${(fixture.sizeBytes / 1024).toFixed(1)}KB`
  );
  assert.equal(slicedCalls[0].callId, fixture.expectedTargetCalls[0].callId);
  assert.equal(slicedCalls[slicedCalls.length - 1].totalTokens, fixture.expectedTargetCalls[fixture.expectedTargetCalls.length - 1].totalTokens);
});

test('大账本不长期驻留内存缓存，且单会话时间线二次查询按索引切片零全库重读', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-large-ledger-timeline-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const agDir = path.join(root, '.gemini', 'antigravity');
  const ledgerPath = path.join(agDir, 'pricing_ledger_v1.json');
  const fixture = buildSyntheticLargeLedger(ledgerPath, { cascadeCount: 40, callsPerCascade: 150 });

  // 1. 大账本加载后不应长期驻留全量 calls 缓存
  assert.equal(typeof collector.getLedgerMemoryCacheStats, 'function', 'meter-collector 应导出 getLedgerMemoryCacheStats');
  const loaded = collector.loadPricingLedger(agDir, { readOnly: true });
  assert.equal(Object.keys(loaded.calls).length, fixture.totalCalls);
  const cacheStats = collector.getLedgerMemoryCacheStats();
  assert.equal(
    cacheStats.largeEntriesCount,
    0,
    `大账本 (>= 2MB) 不应常驻 ledgerCacheByPath，当前 largeEntriesCount=${cacheStats.largeEntriesCount}`
  );

  // 2. 首次查询建立侧边索引后，二次查询单个会话应直接读索引切片，总读盘远小于账本大小
  assert.equal(typeof collector.loadLedgerCallsForCascadeSync, 'function', 'meter-collector 应导出 loadLedgerCallsForCascadeSync');
  const firstCalls = collector.loadLedgerCallsForCascadeSync(agDir, fixture.targetCascadeId);
  assert.equal(firstCalls.length, fixture.expectedTargetCalls.length);

  let secondReadBytes = 0;
  const origReadSync = fs.readSync;
  const origReadFileSync = fs.readFileSync;
  fs.readSync = function (...args) {
    const n = origReadSync.apply(this, args);
    if (n > 0) secondReadBytes += n;
    return n;
  };
  fs.readFileSync = function (...args) {
    const out = origReadFileSync.apply(this, args);
    secondReadBytes += Buffer.isBuffer(out) ? out.length : Buffer.byteLength(String(out || ''), 'utf8');
    return out;
  };
  try {
    const secondCalls = collector.loadLedgerCallsForCascadeSync(agDir, fixture.targetCascadeId);
    assert.equal(secondCalls.length, fixture.expectedTargetCalls.length);
  } finally {
    fs.readSync = origReadSync;
    fs.readFileSync = origReadFileSync;
  }

  assert.ok(
    secondReadBytes < fixture.sizeBytes * 0.2,
    `命中侧边索引后单会话查询读盘应小于全账本 20%，实际 ${(secondReadBytes / 1024).toFixed(1)}KB / ${(fixture.sizeBytes / 1024).toFixed(1)}KB`
  );

  // 3. 主账本格式保持原样，旧版 JSON.parse 与 readLedgerJsonStreamingSync 可无损读取
  const reparsed = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
  assert.equal(reparsed.version, '1.0.0');
  assert.equal(Object.keys(reparsed.calls).length, fixture.totalCalls);
});

test('遗留账本临时文件安全清理：仅清理比正式账本旧的匹配 tmp，不误删新 tmp、活跃锁或无关文件', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-ledger-tmp-clean-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  assert.equal(typeof storage.cleanupStaleLedgerTempFiles, 'function', 'meter-storage 应导出 cleanupStaleLedgerTempFiles');

  const ledgerPath = path.join(root, 'pricing_ledger_v1.json');
  fs.writeFileSync(ledgerPath, JSON.stringify({ version: '1.0.0', updatedAt: '', calls: {} }), 'utf8');
  const nowSec = Math.floor(Date.now() / 1000);
  const ledgerMtime = nowSec - 120;
  fs.utimesSync(ledgerPath, ledgerMtime, ledgerMtime);

  const oldTmp1 = path.join(root, '.pricing_ledger_v1.json.1234.1795000000000.aaaa1111.tmp');
  const oldTmp2 = path.join(root, '.pricing_ledger_v1.json.5678.1795000001000.bbbb2222.tmp');
  const newerTmp = path.join(root, '.pricing_ledger_v1.json.9999.1799999999999.cccc3333.tmp');
  const otherTmp = path.join(root, 'unrelated.tmp');
  fs.writeFileSync(oldTmp1, 'old-1-payload', 'utf8');
  fs.writeFileSync(oldTmp2, 'old-2-payload-longer', 'utf8');
  fs.writeFileSync(newerTmp, 'newer-payload', 'utf8');
  fs.writeFileSync(otherTmp, 'keep-me', 'utf8');

  fs.utimesSync(oldTmp1, ledgerMtime - 3600, ledgerMtime - 3600);
  fs.utimesSync(oldTmp2, ledgerMtime - 1800, ledgerMtime - 1800);
  fs.utimesSync(newerTmp, nowSec - 5, nowSec - 5);

  // 活跃锁存在时跳过清理
  const lockPath = path.join(root, '.pricing_ledger_v1.json.lock');
  fs.writeFileSync(lockPath, JSON.stringify({ pid: process.pid, at: Date.now() }), 'utf8');
  const blockedRes = storage.cleanupStaleLedgerTempFiles(root);
  assert.equal(blockedRes.removed.length, 0);
  assert.equal(fs.existsSync(oldTmp1), true);
  fs.unlinkSync(lockPath);

  // 无锁时仅删除比正式账本旧的 2 个匹配 tmp
  const res = storage.cleanupStaleLedgerTempFiles(root);
  assert.equal(res.removed.length, 2);
  assert.equal(fs.existsSync(oldTmp1), false);
  assert.equal(fs.existsSync(oldTmp2), false);
  assert.equal(fs.existsSync(newerTmp), true);
  assert.equal(fs.existsSync(otherTmp), true);
  assert.equal(res.totalFreedBytes, Buffer.byteLength('old-1-payload') + Buffer.byteLength('old-2-payload-longer'));
});
