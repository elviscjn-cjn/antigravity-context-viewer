'use strict';

/**
 * v1.0.29 切片 7 沙箱单测：
 * 1. 修复 queryCliUsage 中 pricedRequests vs pricedRequestsCount 字段名失配，
 *    确保累计/本月、全账号/按账号（含大小写混杂 scopeKey）/未归属（unattributed）
 *    均能精准透出 referenceCostUSD、cacheSavingsUSD 与 referenceCostNote.
 * 2. formatCliUsageText 准确输出写缓存（cacheCreationTokens）与缓存节省美元（cacheSavingsUSD）.
 * 3. buildAccountUsageBreakdown 彻底清理 unattributed 内部流式累加器 _cacheAcc/_monthCacheAcc，
 *    并将大小写混杂的未归属来源（'IDE' / 'CLI'）正确归类，绝不泄漏内部字段.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const collector = require('../lib/meter-collector');
const cliMonitor = require('../lib/meter-cli-monitor');

test('切片7-1: queryCliUsage 修复 pricedRequestsCount 后全账号/单账号/未归属精准透出参考费用与缓存节省', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1029-s7-cli-cost-'));
  const agDir = path.join(tmpDir, 'ag');
  const cliDir = path.join(tmpDir, 'cli');
  const stateDir = path.join(tmpDir, 'state');
  fs.mkdirSync(agDir, { recursive: true });
  fs.mkdirSync(cliDir, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });

  try {
    const now = new Date('2026-12-14T14:30:00Z');
    const tToday = new Date('2026-12-14T08:00:00Z');
    const tPrevMonth = new Date('2026-10-10T08:00:00Z');
    const todayKey = collector.formatLocalDateKey(tToday);
    const prevMonthKey = collector.formatLocalDateKey(tPrevMonth);

    const scopeAlice = collector.buildAccountScopeKey('alice@example.com');
    const scopeAliceUpper = scopeAlice.toUpperCase();
    // 刻意在 accounts_v1.json 中写入大写 scopeKey 验证 resolveAccountEmailMap 大小写无关映射
    fs.writeFileSync(path.join(stateDir, 'accounts_v1.json'), JSON.stringify({
      version: 1,
      accounts: {
        [scopeAliceUpper]: { accountScopeKey: scopeAliceUpper, email: 'alice@example.com' }
      }
    }));

    const calls = {
      c_alice_month: {
        callId: 'c_alice_month',
        cascadeId: '11111111-1111-4111-8111-111111111111',
        stepIndex: 1,
        source: 'desktop',
        model: 'claude-opus-5-5',
        modelLabel: 'Claude Opus 5.5',
        inputTokens: 100000,
        cacheCreationInputTokens: 20000,
        cacheReadTokens: 800000,
        outputTokens: 10000,
        totalTokens: 930000,
        date: todayKey,
        created_at: tToday.toISOString(),
        accountScopeKey: scopeAlice,
        accountAttributionConfidence: 'explicit_account_email',
        attributionRepairVersion: 'elv89-v3'
      },
      c_alice_prev: {
        callId: 'c_alice_prev',
        cascadeId: '22222222-2222-4222-8222-222222222222',
        stepIndex: 1,
        source: 'CLI',
        model: 'gemini-4-hydrogen',
        modelLabel: 'Gemini 4 Hydrogen',
        inputTokens: 200000,
        cacheCreationInputTokens: 0,
        cacheReadTokens: 500000,
        outputTokens: 20000,
        totalTokens: 720000,
        date: prevMonthKey,
        created_at: tPrevMonth.toISOString(),
        accountScopeKey: scopeAliceUpper,
        accountAttributionConfidence: 'explicit_account_email',
        attributionRepairVersion: 'elv89-v3'
      },
      c_unattr_ide: {
        callId: 'c_unattr_ide',
        cascadeId: '33333333-3333-4333-8333-333333333333',
        stepIndex: 1,
        source: 'IDE',
        model: 'claude-sonnet-5-5',
        modelLabel: 'Claude Sonnet 5.5',
        inputTokens: 50000,
        cacheCreationInputTokens: 10000,
        cacheReadTokens: 400000,
        outputTokens: 5000,
        totalTokens: 465000,
        date: todayKey,
        created_at: tToday.toISOString(),
        accountAttributionConfidence: 'unattributed',
        attributionRepairVersion: 'elv89-v3'
      },
      c_unattr_cli: {
        callId: 'c_unattr_cli',
        cascadeId: '44444444-4444-4444-8444-444444444444',
        stepIndex: 1,
        source: 'CLI',
        model: 'claude-sonnet-5-5',
        modelLabel: 'Claude Sonnet 5.5',
        inputTokens: 30000,
        cacheCreationInputTokens: 0,
        cacheReadTokens: 100000,
        outputTokens: 4000,
        totalTokens: 134000,
        date: todayKey,
        created_at: tToday.toISOString(),
        accountAttributionConfidence: 'unattributed',
        attributionRepairVersion: 'elv89-v3'
      }
    };
    const ledgerPath = path.join(agDir, 'pricing_ledger_v1.json');
    fs.writeFileSync(ledgerPath, JSON.stringify({ version: 1, calls }, null, 2));

    // 1. 累计全账号查询
    const allRes = await cliMonitor.queryCliUsage({
      period: 'all',
      agDir,
      agCliDir: cliDir,
      stateDir,
      wslRoots: [],
      now
    });
    assert.equal(allRes.ok, true);
    assert.equal(typeof allRes.referenceCostUSD, 'number', '全账号累计必须返回有效 referenceCostUSD（不能因 pricedRequests 字段名失配变成 null）');
    assert.ok(allRes.referenceCostUSD > 0);
    assert.equal(typeof allRes.cacheSavingsUSD, 'number');
    assert.ok(allRes.cacheSavingsUSD > 0);
    assert.match(String(allRes.referenceCostNote || ''), /已计价 4 次调用/);
    assert.equal(allRes.totals.cacheCreationTokens, 30000);

    // 账号摘要应能通过大小写无关 emailMap 还原邮箱
    const aliceSummary = allRes.accounts.find((a) => a.accountScopeKey.toLowerCase() === scopeAlice.toLowerCase());
    assert.ok(aliceSummary, 'accountsSummary 中必须存在 alice 账号');
    assert.equal(aliceSummary.email, 'alice@example.com');

    // 2. 本月全账号查询（排除 prevMonth 的 1 次调用，应计价 3 次）
    const monthRes = await cliMonitor.queryCliUsage({
      period: 'month',
      agDir,
      agCliDir: cliDir,
      stateDir,
      wslRoots: [],
      now
    });
    assert.equal(monthRes.ok, true);
    assert.equal(typeof monthRes.referenceCostUSD, 'number');
    assert.ok(monthRes.referenceCostUSD > 0 && monthRes.referenceCostUSD < allRes.referenceCostUSD);
    assert.match(String(monthRes.referenceCostNote || ''), /本月已计价 3 次调用/);

    // 3. 按单账号邮箱查询（大小写无关）也必须返回独立费用
    const aliceAllRes = await cliMonitor.queryCliUsage({
      period: 'all',
      account: 'ALICE@EXAMPLE.COM',
      agDir,
      agCliDir: cliDir,
      stateDir,
      wslRoots: [],
      now
    });
    assert.equal(aliceAllRes.ok, true);
    assert.equal(typeof aliceAllRes.referenceCostUSD, 'number');
    assert.ok(aliceAllRes.referenceCostUSD > 0 && aliceAllRes.referenceCostUSD < allRes.referenceCostUSD);
    assert.match(String(aliceAllRes.referenceCostNote || ''), /已计价 2 次调用/);

    // 4. 按未归属（unattributed）查询也必须返回独立费用
    const unattrRes = await cliMonitor.queryCliUsage({
      period: 'all',
      account: 'unattributed',
      agDir,
      agCliDir: cliDir,
      stateDir,
      wslRoots: [],
      now
    });
    assert.equal(unattrRes.ok, true);
    assert.equal(typeof unattrRes.referenceCostUSD, 'number');
    assert.ok(unattrRes.referenceCostUSD > 0);
    assert.match(String(unattrRes.referenceCostNote || ''), /已计价 2 次调用/);

    // 5. 费用守恒：aliceAll + unattr === all
    assert.ok(
      Math.abs((aliceAllRes.referenceCostUSD + unattrRes.referenceCostUSD) - allRes.referenceCostUSD) < 1e-4,
      `单账号与未归属费用之和 (${aliceAllRes.referenceCostUSD + unattrRes.referenceCostUSD}) 必须等于总费用 (${allRes.referenceCostUSD})`
    );

    // 6. formatCliUsageText 必须包含写缓存、参考费用与缓存节省文案
    const formatted = cliMonitor.formatCliUsageText(allRes);
    assert.match(formatted, /写缓存:/, '终端文本输出必须展示写缓存 Token');
    assert.match(formatted, /参考费用: \$/, '终端文本输出必须展示参考费用');
    assert.match(formatted, /缓存节省: \$/, '终端文本输出必须展示缓存节省金额');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('切片7-2: collectTokenHistoryAsync 彻底清理 unattributed._cacheAcc/_monthCacheAcc 且大小写无关归类未归属 IDE/CLI 源', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1029-s7-unattr-clean-'));
  const agDir = path.join(tmpDir, 'ag');
  const cliDir = path.join(tmpDir, 'cli');
  const stateDir = path.join(tmpDir, 'state');
  fs.mkdirSync(agDir, { recursive: true });
  fs.mkdirSync(cliDir, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });

  try {
    const todayKey = collector.formatLocalDateKey(new Date('2026-12-14T10:00:00Z'));
    const calls = {
      u_ide_upper: {
        callId: 'u_ide_upper',
        cascadeId: '55555555-5555-4555-8555-555555555555',
        stepIndex: 1,
        source: 'IDE',
        model: 'gemini-4-hydrogen',
        inputTokens: 1000,
        cacheReadTokens: 3000,
        outputTokens: 500,
        totalTokens: 4500,
        date: todayKey,
        created_at: '2026-12-14T10:00:00Z',
        accountAttributionConfidence: 'unattributed',
        attributionRepairVersion: 'elv89-v3'
      },
      u_cli_upper: {
        callId: 'u_cli_upper',
        cascadeId: '66666666-6666-4666-8666-666666666666',
        stepIndex: 1,
        source: 'CLI',
        model: 'claude-opus-5-5',
        inputTokens: 2000,
        cacheReadTokens: 1000,
        outputTokens: 400,
        totalTokens: 3400,
        date: todayKey,
        created_at: '2026-12-14T10:05:00Z',
        accountAttributionConfidence: 'unattributed',
        attributionRepairVersion: 'elv89-v3'
      }
    };
    const ledgerPath = path.join(agDir, 'pricing_ledger_v1.json');
    fs.writeFileSync(ledgerPath, JSON.stringify({ version: 1, calls }, null, 2));

    const history = await collector.collectTokenHistoryAsync({
      agDir,
      agCliDir: cliDir,
      stateDir,
      wslRoots: [],
      force: true,
      readOnly: true
    });

    const unattr = history.unattributedUsage;
    assert.ok(unattr, '必须产出 unattributedUsage');
    assert.equal(Object.prototype.hasOwnProperty.call(unattr, '_cacheAcc'), false, '严禁向外部载荷泄漏 _cacheAcc 内部累加器');
    assert.equal(Object.prototype.hasOwnProperty.call(unattr, '_monthCacheAcc'), false, '严禁向外部载荷泄漏 _monthCacheAcc 内部累加器');
    assert.equal(Object.prototype.hasOwnProperty.call(unattr, '_calls'), false, '严禁向外部载荷泄漏 _calls 内部数组');
    assert.equal(unattr.unattributedReasonCounts.unverified_source_ide, 1, '大写 IDE 未归属调用应归类为 unverified_source_ide');
    assert.equal(unattr.unattributedReasonCounts.before_account_tracking, 1, '大写 CLI 未归属调用应归类为 before_account_tracking');
    assert.equal(unattr.costEstimateBySource?.desktop?.pricedRequestsCount, 1, '大写 IDE 未归属调用应计入 desktop 分源成本');
    assert.equal(unattr.costEstimateBySource?.cli?.pricedRequestsCount, 1, '大写 CLI 未归属调用应计入 cli 分源成本');
    assert.equal(unattr.costEstimate?.pricedRequestsCount, 2, '未归属总计价调用数应为 2');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
