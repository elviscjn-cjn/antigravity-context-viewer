'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { readLedgerJsonStreamingSync, writeMapJsonStreamingSync } = require('../lib/meter-storage');
const { loadPricingLedger, savePricingLedger, recordModelCallsLockedAsync } = require('../lib/meter-collector');

function makeTempDir(prefix = 'acm-193-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('Issue #193: 流式读写精确往返（含中文、转义引号、嵌套对象）且损坏/尾垃圾正确抛错', () => {
  const dir = makeTempDir();
  try {
    const file = path.join(dir, 'pricing_ledger_v1.json');
    const calls = {
      'resp_a': {
        callId: 'resp_a',
        model: 'gemini-2.5-pro',
        note: '含中文与"转义引号"\\反斜杠\n换行',
        nested: { arr: [1, { k: 'v}' }, true, null, -3.14] },
        costUSD: 0.025
      },
      'resp_b': {
        callId: 'resp_b',
        model: 'gemini-2.5-flash',
        inputTokens: 1234,
        outputTokens: 567,
        costUSD: 0.0018
      }
    };
    const wRes = writeMapJsonStreamingSync(file, { version: '1.0.0', updatedAt: '2026-12-04T12:00:00.000Z' }, 'calls', calls);
    assert.equal(wRes.ok, true);
    assert.ok(wRes.bytesWritten > 0);

    const parsed = readLedgerJsonStreamingSync(file);
    assert.equal(parsed.version, '1.0.0');
    assert.equal(parsed.updatedAt, '2026-12-04T12:00:00.000Z');
    assert.deepEqual(parsed.calls, calls);

    // 截断损坏文件必须抛 SyntaxError
    const truncated = path.join(dir, 'truncated.json');
    fs.writeFileSync(truncated, fs.readFileSync(file, 'utf8').slice(0, 60), 'utf8');
    assert.throws(() => readLedgerJsonStreamingSync(truncated), SyntaxError);

    // 尾部非法垃圾必须抛 SyntaxError
    const trailing = path.join(dir, 'trailing.json');
    fs.writeFileSync(trailing, fs.readFileSync(file, 'utf8') + 'GARBAGE', 'utf8');
    assert.throws(() => readLedgerJsonStreamingSync(trailing), SyntaxError);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Issue #193: 大账本流式持久化、写时增量入账、重复入账幂等、并发写入与分账号增量分片一致', async () => {
  const dir = makeTempDir();
  try {
    const baseCalls = {};
    const TOTAL = 2200;
    for (let i = 0; i < TOTAL; i++) {
      const id = `resp_hist_${String(i).padStart(5, '0')}`;
      baseCalls[id] = {
        callId: id,
        cascadeId: `30000000-0000-4000-8000-${String(Math.floor(i / 10)).padStart(12, '0')}`,
        stepIndex: i % 10,
        source: 'desktop',
        model: 'gemini-2.5-pro',
        modelKey: 'gemini-2.5-pro',
        inputTokens: 1000,
        cacheTokens: 0,
        outputTokens: 100,
        totalTokens: 1100,
        isPriced: true,
        costUSD: 0.00225,
        status: 'final',
        date: '2026-12-01',
        created_at: '2026-12-01T10:00:00.000Z',
        dateSource: 'transcript',
        dateIsProvisional: false,
        accountScopeKey: i % 2 === 0 ? 'acct_aaaa1111bbbb2222' : 'acct_cccc3333dddd4444',
        accountAttributionConfidence: 'session_window_verified',
        attributionRepairVersion: 3
      };
    }

    const saveRes = savePricingLedger({ version: '1.0.0', updatedAt: '2026-12-01T12:00:00.000Z', calls: baseCalls }, dir, { disableSqlite: true });
    assert.equal(saveRes.ok, true);

    const makeCall = (seq, scope) => ({
      callId: `resp_inc_${seq}`,
      cascadeId: `40000000-0000-4000-8000-${String(seq).padStart(12, '0')}`,
      stepIndex: seq,
      source: 'desktop',
      model: 'gemini-2.5-pro',
      modelKey: 'gemini-2.5-pro',
      inputTokens: 10000,
      cacheTokens: 20000,
      outputTokens: 1000,
      totalTokens: 31000,
      isPriced: true,
      costUSD: 0.025,
      status: 'final',
      date: '2026-12-04',
      created_at: '2026-12-04T12:00:00.000Z',
      dateSource: 'transcript',
      dateIsProvisional: false,
      accountScopeKey: scope,
      accountAttributionConfidence: 'session_window_verified',
      attributionRepairVersion: 3
    });

    // 1) 追加入账（显式 disableSqlite: true 以专测纯 JSON 流式写盘与账号分片路径）
    const c1 = makeCall(1, 'acct_aaaa1111bbbb2222');
    const r1 = await recordModelCallsLockedAsync([c1], { agDir: dir, disableSqlite: true });
    assert.equal(r1.ok, true);
    assert.equal(r1.changed, true);

    // 2) 重复入账幂等
    const rDup = await recordModelCallsLockedAsync([c1], { agDir: dir, disableSqlite: true });
    assert.equal(rDup.ok, true);
    assert.equal(rDup.changed, false);

    // 3) 并发写入 4 条不同记录
    const concRes = await Promise.all([2, 3, 4, 5].map((seq) =>
      recordModelCallsLockedAsync([makeCall(seq, seq % 2 === 0 ? 'acct_aaaa1111bbbb2222' : 'acct_cccc3333dddd4444')], { agDir: dir, disableSqlite: true })
    ));
    for (const r of concRes) {
      assert.equal(r.ok, true);
      assert.equal(r.changed, true);
    }

    // 4) 核对全量记录数、费用与分片一致性
    const loaded = loadPricingLedger(dir, { readOnly: true, disableSqlite: true });
    assert.equal(Object.keys(loaded.calls).length, TOTAL + 5);
    const partA = JSON.parse(fs.readFileSync(path.join(dir, 'account_ledgers', 'acct_aaaa1111bbbb2222.json'), 'utf8'));
    const partB = JSON.parse(fs.readFileSync(path.join(dir, 'account_ledgers', 'acct_cccc3333dddd4444.json'), 'utf8'));
    assert.equal(partA.callCount, TOTAL / 2 + 3);
    assert.equal(partB.callCount, TOTAL / 2 + 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
