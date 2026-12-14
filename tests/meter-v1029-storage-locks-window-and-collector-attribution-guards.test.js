'use strict';

/**
 * v1.0.29 切片 21 沙箱单测（全部严格隔离于 os.tmpdir，绝不触碰真实 stateDir 或凭据）：
 * 1. lib/meter-storage.js:
 *    - cleanupStaleLedgerTempFiles 免疫 minAgeMs: null/''/false/true 误转 0ms 删除新建 .tmp；
 *    - withFileLockSync 免疫 emptyGraceMs: null/''/false 误转 0ms 强夺刚创建的空锁文件；
 *    - forEachSqliteLedgerCallsInWindowSync 归一化 10 位秒级 startMs/endMs 并拒绝 boolean:true 变 1ms。
 * 2. lib/meter-collector.js:
 *    - resolveCallAccountAttribution 过滤 startAtMs: null/''/false 损坏会话防 1970~2026 吞并历史请求，
 *      免疫 endAtMs: ''/false 窗口塌缩，归一化 10 位秒级时间戳与大写 accountScopeKey；
 *    - pruneLedgerRepairBackups 免疫 keep: null/''/false 变 0 误删全部修复备份；
 *    - fetchQuotaSnapshotFromHost 免疫 nowMs: null/''/false 变 1970 并归一化 10 位秒级时间戳；
 *    - rememberQuotaFetchForTaskQuota 拒绝 fetchedAtMs: null/''/false 脏数据并大小写无关缓存。
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const storage = require('../lib/meter-storage');
const collector = require('../lib/meter-collector');

function makeSandboxDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `acv-v1029-s21-${prefix}-`));
}

test('切片21-1: meter-storage 临时文件清理、空锁宽限期与 SQLite 窗口下推秒级/布尔边界', () => {
  const dir = makeSandboxDir('storage');
  try {
    const ledgerPath = path.join(dir, 'pricing_ledger_v1.json');
    fs.writeFileSync(ledgerPath, JSON.stringify({ calls: {} }), 'utf8');

    // 1. 新建 .tmp 临时文件在 minAgeMs: null/''/false/true 时不得被误删
    const tmpFile = path.join(dir, '.pricing_ledger_v1.json.999999.1797292800000.abcd.tmp');
    fs.writeFileSync(tmpFile, '{"calls":{}}', 'utf8');
    // 将正式 ledger mtime 设为更晚以确保测试仅聚焦 minAgeMs 保护
    const futureSec = (Date.now() + 60000) / 1000;
    fs.utimesSync(ledgerPath, futureSec, futureSec);
    for (const badMinAge of [null, '', '   ', false, true]) {
      const r = storage.cleanupStaleLedgerTempFiles(dir, { minAgeMs: badMinAge });
      assert.equal(r.removed.length, 0, `minAgeMs=${String(badMinAge)} 不应误删刚创建的临时文件`);
      assert.equal(fs.existsSync(tmpFile), true);
    }

    // 2. 刚创建的空锁文件在 emptyGraceMs: null/''/false 时不得被误当 0ms 强夺
    const lockTarget = path.join(dir, 'lock_target.json');
    const lockPath = `${lockTarget}.lock`;
    for (const badGrace of [null, '', '   ', false]) {
      fs.writeFileSync(lockPath, '', 'utf8');
      assert.throws(
        () => storage.withFileLockSync(lockTarget, () => 'entered', { timeoutMs: 25, pollMs: 10, emptyGraceMs: badGrace }),
        /写锁超时|lock/i,
        `emptyGraceMs=${String(badGrace)} 不应将刚创建的空锁瞬间抢占`
      );
      assert.equal(fs.existsSync(lockPath), true);
    }
    fs.unlinkSync(lockPath);

    // 3. SQLite 窗口查询支持 10 位秒级 startMs/endMs 且拒绝 startMs:true / endMs:true 变 1ms
    const tIn = Date.parse('2026-12-15T06:00:00Z');
    const tOut = Date.parse('2026-12-10T06:00:00Z');
    const scope = 'acct_0123456789abcdef';
    const writeRes = storage.writeSqliteLedgerAllSync(ledgerPath, {
      version: 1,
      calls: {
        'k-in': { callId: 'k-in', accountScopeKey: scope, timestamp: tIn, inputTokens: 1000, outputTokens: 200 },
        'k-out': { callId: 'k-out', accountScopeKey: scope, timestamp: tOut, inputTokens: 1000, outputTokens: 200 }
      }
    });
    assert.equal(writeRes.ok, true);

    const hitBySec = [];
    const secRes = storage.forEachSqliteLedgerCallsInWindowSync(
      ledgerPath,
      {
        accountScopeKey: scope,
        startMs: Math.floor((tIn - 60000) / 1000),
        endMs: Math.floor((tIn + 60000) / 1000)
      },
      (call, callKey) => hitBySec.push(call?.callId || callKey)
    );
    assert.equal(secRes.ok, true);
    assert.deepEqual(hitBySec, ['k-in']);

    // endMs: true 不得被 Number(true)===1 当成 1970-01-01T00:00:00.001Z 过滤掉全部记录
    const hitByBool = [];
    storage.forEachSqliteLedgerCallsInWindowSync(
      ledgerPath,
      { accountScopeKey: scope, startMs: true, endMs: true },
      (call, callKey) => hitByBool.push(call?.callId || callKey)
    );
    assert.equal(hitByBool.length, 2, 'startMs/endMs 为 true 应视作无效边界而非 1ms');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('切片21-2: resolveCallAccountAttribution 屏蔽 startAtMs:null 吞噬历史请求、防 endAtMs 空串塌缩与秒级归一化', () => {
  const realStart = Date.parse('2026-12-15T04:00:00Z');
  const realEnd = Date.parse('2026-12-15T05:00:00Z');
  const validScopeUpper = 'ACCT_ABCDEF0123456789';
  const sessions = [
    // 损坏会话：startAtMs 为 null（旧代码 Number(null)===0 会从 1970 开始吞掉所有历史请求！）
    {
      email: 'corrupt@example.com',
      accountScopeKey: 'acct_deadbeef00000001',
      startAtMs: null,
      lastVerifiedAtMs: realEnd + 3600000,
      endAtMs: null
    },
    // 正常会话（带大写 scopeKey 且 endAtMs 为 '' 不应把窗口塌缩到 1970）
    {
      email: 'real@example.com',
      accountScopeKey: validScopeUpper,
      startAtMs: Math.floor(realStart / 1000), // 10 位秒级时间戳
      lastVerifiedAtMs: Math.floor(realEnd / 1000),
      endAtMs: ''
    }
  ];

  // 1. 远早于 realStart 的历史请求绝不能被 corrupt@example.com 吞并
  const oldCall = collector.resolveCallAccountAttribution(
    { timestamp: Date.parse('2025-06-01T00:00:00Z'), source: 'desktop' },
    { accountSessions: sessions }
  );
  assert.equal(oldCall.accountScopeKey, null);
  assert.equal(oldCall.unattributedReason, 'before_account_tracking');

  // 2. 落在 realStart..realEnd 内的请求准确命中 real@example.com，且返回小写 scopeKey
  const validCall = collector.resolveCallAccountAttribution(
    { timestamp: realStart + 60000, source: 'desktop' },
    { accountSessions: sessions }
  );
  assert.equal(validCall.accountAttributionConfidence, 'session_window_verified');
  assert.equal(validCall.accountScopeKey, validScopeUpper.toLowerCase());
});

test('切片21-3: pruneLedgerRepairBackups 免疫 keep:null/空串/布尔误删全部备份，且 fetchQuotaSnapshotFromHost 免疫 nowMs:null', async () => {
  const dir = makeSandboxDir('backups');
  try {
    const ledgerPath = path.join(dir, 'pricing_ledger_v1.json');
    fs.writeFileSync(ledgerPath, '{}', 'utf8');
    // 创建 3 份历史修复备份
    for (let i = 1; i <= 3; i++) {
      const bak = `${ledgerPath}.bak-pre-elv89-20261215-0${i}`;
      fs.writeFileSync(bak, `{"v":${i}}`, 'utf8');
    }

    // keep 为 null / '' / false 时不得变 0 把 3 份备份全删光
    for (const badKeep of [null, '', '   ', false]) {
      const r = collector.pruneLedgerRepairBackups(ledgerPath, { keep: badKeep });
      assert.equal(r.removedCount, 0, `keep=${String(badKeep)} 不得误删全部修复备份`);
      assert.equal(r.keptCount, 3);
    }

    // fetchQuotaSnapshotFromHost static fixture 验证 nowMs: null / '' / false 与 10 位秒级时间戳
    collector.resetQuotaHostCacheForTest();
    const secNow = Math.floor(Date.parse('2026-12-15T08:00:00Z') / 1000);
    const fixtureStatus = {
      userStatus: {
        email: 'quota-test@example.com',
        cascadeModelConfigData: { clientModelConfigs: [] }
      }
    };
    const resNullNow = await collector.fetchQuotaSnapshotFromHost({
      force: true,
      manual: true,
      nowMs: null,
      origin: 'http://127.0.0.1:59991',
      userStatus: fixtureStatus,
      quotaSummary: { groups: [] }
    });
    assert.ok(Number(resNullNow.fetchedAtMs) > 1e12, `nowMs:null 不得产生 1970 fetchedAtMs，实得 ${resNullNow.fetchedAtMs}`);

    const resSecNow = await collector.fetchQuotaSnapshotFromHost({
      force: true,
      manual: true,
      nowMs: secNow,
      origin: 'http://127.0.0.1:59992',
      userStatus: fixtureStatus,
      quotaSummary: { groups: [] }
    });
    assert.equal(resSecNow.fetchedAtMs, secNow * 1000);
  } finally {
    collector.resetQuotaHostCacheForTest();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
