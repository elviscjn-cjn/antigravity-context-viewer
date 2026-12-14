'use strict';

/**
 * v1.0.29 切片 19 沙箱单测（全部严格隔离于 os.tmpdir，绝不触碰真实 stateDir 或凭据）：
 * 1. meter-accounts:
 *    - resolveAccountForTimestamp 免疫 reqEndMs: null/''/false 变 0 误判 missing_request_timestamp，
 *      拒绝 reqStartMs: true 误转 1ms，并归一化 10 位秒级时间戳；
 *    - cleanupStaleAccountTempFiles 免疫 opts.nowMs: null / opts.maxAgeMs: null/''/false 变 0 误删新建临时文件；
 *    - redactAccountDiagnosticEntry 免疫 httpStatus: ''/false/true 误转 0/1；
 *    - AccountsManager.syncActiveHostQuotaSnapshot / markAccountSuspended / getOverviewState 免疫 nowMs: null/''/false
 *      1970 漏洞并归一化 10 位秒级时间戳。
 * 2. meter-collector (custom_plan_v1.json):
 *    - actualPricePaid / customActualPrice 拒绝空白串与布尔（防 false 变 0 元免费 / true 变 1 元）；
 *    - loadCustomPlanSettings 大小写重复键按 updatedAt 保留较新记录且归一化 lastAccount；
 *    - clearCustomPlanForAccount 清除非活跃账号 B 时不误删活跃账号 A 的 default 槽位；
 *    - resolveAccountCustomPlan 支持外部大小写 key 与 'DEFAULT'，且不存在的明确账号严格返回 null 不越权回退。
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const accountsMod = require('../lib/meter-accounts');
const collectorMod = require('../lib/meter-collector');

function makeSandboxDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `acv-v1029-s19-${prefix}-`));
}

test('切片19-1: resolveAccountForTimestamp 与 redactAccountDiagnosticEntry 免疫 null/空串/布尔与秒级时间戳', () => {
  const winStart = Date.parse('2026-12-15T01:00:00Z');
  const winEnd = Date.parse('2026-12-15T02:00:00Z');
  const sessions = [
    {
      email: 'alice@example.com',
      accountScopeKey: accountsMod.buildAccountScopeKey('alice@example.com'),
      startAtMs: winStart,
      lastVerifiedAtMs: winEnd,
      endAtMs: winEnd
    }
  ];

  // reqEndMs 为 null / '' / false 时不得变 0 导致误判 missing_request_timestamp
  for (const badEnd of [null, '', '   ', false, true]) {
    const res = accountsMod.resolveAccountForTimestamp({
      reqStartMs: winStart + 30000,
      reqEndMs: badEnd,
      source: 'desktop',
      accountSessions: sessions
    });
    assert.equal(res.confidence, 'verified_session_window', `reqEndMs=${String(badEnd)} 应回退到 reqStartMs 并命中窗口`);
    assert.equal(res.email, 'alice@example.com');
  }

  // reqStartMs: true 不得被 Number(true)===1 误当有效时间戳
  const boolStartRes = accountsMod.resolveAccountForTimestamp({
    reqStartMs: true,
    reqEndMs: null,
    source: 'desktop',
    accountSessions: sessions
  });
  assert.equal(boolStartRes.unattributedReason, 'missing_request_timestamp');

  // 10 位秒级时间戳自动归一化匹配毫秒级活跃窗口
  const secRes = accountsMod.resolveAccountForTimestamp({
    reqStartMs: Math.floor((winStart + 10000) / 1000),
    reqEndMs: Math.floor((winStart + 25000) / 1000),
    source: 'desktop',
    accountSessions: sessions
  });
  assert.equal(secRes.confidence, 'verified_session_window');
  assert.equal(secRes.email, 'alice@example.com');

  // redactAccountDiagnosticEntry 拒绝空串/布尔 httpStatus
  assert.equal(accountsMod.redactAccountDiagnosticEntry({ httpStatus: '' }).httpStatus, null);
  assert.equal(accountsMod.redactAccountDiagnosticEntry({ httpStatus: false }).httpStatus, null);
  assert.equal(accountsMod.redactAccountDiagnosticEntry({ httpStatus: true }).httpStatus, null);
  assert.equal(accountsMod.redactAccountDiagnosticEntry({ httpStatus: '429' }).httpStatus, 429);
});

test('切片19-2: cleanupStaleAccountTempFiles 免疫 nowMs/maxAgeMs 为 null/空串/布尔防误删新建临时文件', () => {
  const dir = makeSandboxDir('tmp-clean');
  try {
    const freshTmp = path.join(dir, 'accounts_v1.json.999999.1700000000000.abcd.tmp');
    fs.writeFileSync(freshTmp, '{}', 'utf8');

    // maxAgeMs: null / '' / false 时不得当成 0ms 立刻误删新建文件
    for (const badAge of [null, '', '   ', false, true]) {
      const r = accountsMod.cleanupStaleAccountTempFiles(dir, {
        nowMs: Date.now() + 5000,
        maxAgeMs: badAge,
        isPidAlive: () => false
      });
      assert.equal(r.removed.length, 0, `maxAgeMs=${String(badAge)} 不应误删新建临时文件`);
      assert.equal(fs.existsSync(freshTmp), true);
    }

    // nowMs: null 不得退化为 0 导致无法清理真正超龄文件
    const oldTimeSec = (Date.now() - 20 * 60 * 1000) / 1000;
    fs.utimesSync(freshTmp, oldTimeSec, oldTimeSec);
    const cleaned = accountsMod.cleanupStaleAccountTempFiles(dir, {
      nowMs: null,
      isPidAlive: () => false
    });
    assert.equal(cleaned.removed.length, 1);
    assert.equal(fs.existsSync(freshTmp), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('切片19-3: AccountsManager 同步/停用/概览在 nowMs:null/空串/布尔与秒级时间戳下时钟严守非 1970 边界', () => {
  const dir = makeSandboxDir('mgr-clock');
  try {
    const fixedNow = Date.parse('2026-12-15T05:00:00Z');
    const mgr = accountsMod.createAccountsManager({
      stateDir: dir,
      pluginSettingsDir: dir,
      now: () => fixedNow
    });

    const hostSnap = {
      snapshot: {
        updatedAtMs: fixedNow,
        pools: {
          gemini_pro: {
            poolKey: 'gemini_pro',
            title: 'Gemini Pro',
            remainingFraction: 0.75,
            resetTimeIso: new Date(fixedNow + 3600000).toISOString(),
            buckets: [{ windowShort: '5H', remainingFraction: 0.75, resetTimeIso: new Date(fixedNow + 3600000).toISOString() }]
          }
        }
      },
      fetchedAtMs: fixedNow
    };

    // 1. nowMs: null 不得把 lastQuotaUpdatedAtMs 归零到 1970，应回退到 hostQuotaResult.fetchedAtMs
    const syncedNull = mgr.syncActiveHostQuotaSnapshot(hostSnap, 'alpha@example.com', { nowMs: null });
    assert.ok(syncedNull);
    assert.equal(syncedNull.lastQuotaUpdatedAtMs, fixedNow);

    // 2. 10 位秒级 nowMs 应归一化为毫秒（fixedNow + 60s）
    const secTarget = Math.floor((fixedNow + 60000) / 1000);
    const syncedSec = mgr.syncActiveHostQuotaSnapshot(hostSnap, 'alpha@example.com', { nowMs: secTarget });
    assert.equal(syncedSec.lastQuotaUpdatedAtMs, secTarget * 1000);

    // 3. markAccountSuspended 传 nowMs: null 不得把 suspendedAtMs 写成 0
    const susRes = mgr.markAccountSuspended('alpha@example.com', 'TEST_SUSPEND', { nowMs: null });
    assert.equal(susRes.ok, true);
    const overview = mgr.getOverviewState({ nowMs: null });
    assert.equal(overview.ok, true);
    const acc = overview.accounts.find((a) => a.email === 'alpha@example.com');
    assert.ok(acc);
    assert.equal(acc.suspended, true);
    assert.ok(Number(acc.suspendedAtMs) > 1e12, `suspendedAtMs 不得为 0/1970，实得 ${acc.suspendedAtMs}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('切片19-4: custom_plan_v1.json 清洗拒绝空白/布尔价、大小写按时间保新、跨账号清除不误伤与严格隔离', () => {
  const dir = makeSandboxDir('custom-plan');
  try {
    // 1. actualPricePaid / customActualPrice 拒绝空白串与布尔（防 false->0 / true->1）
    assert.equal(
      collectorMod.setCustomPlanForAccount('Alice@Example.com', {
        region: '日本',
        actualPricePaid: false,
        customActualPrice: true
      }, dir),
      true
    );
    const loaded1 = collectorMod.loadCustomPlanSettings(dir);
    assert.equal(loaded1.accounts['alice@example.com'].actualPricePaid, null);
    assert.equal(loaded1.accounts['alice@example.com'].customActualPrice, undefined);
    assert.equal(loaded1.lastAccount, 'alice@example.com');

    assert.equal(
      collectorMod.setCustomPlanForAccount('alice@example.com', {
        region: '日本',
        actualPricePaid: '   ',
        customActualPrice: '   '
      }, dir),
      true
    );
    const loaded1b = collectorMod.loadCustomPlanSettings(dir);
    assert.equal(loaded1b.accounts['alice@example.com'].actualPricePaid, null);
    assert.equal(loaded1b.accounts['alice@example.com'].customActualPrice, undefined);

    // 2. 设置账号 A（20 USD）后，再写入并清除非活跃账号 B：不误删活跃账号 A 的 default 槽位
    assert.equal(
      collectorMod.setCustomPlanForAccount('bob@example.com', {
        region: '美国',
        actualPricePaid: 10
      }, dir),
      true
    );
    assert.equal(
      collectorMod.setCustomPlanForAccount('alice@example.com', {
        region: '日本',
        actualPricePaid: 20
      }, dir),
      true
    );
    // 此时 lastAccount 为 alice@example.com，清除 bob@example.com 不得删掉 default 与 alice
    assert.equal(collectorMod.clearCustomPlanForAccount('bob@example.com', dir), true);
    const afterClearBob = collectorMod.loadCustomPlanSettings(dir);
    assert.equal(afterClearBob.accounts['bob@example.com'], undefined);
    assert.equal(afterClearBob.lastAccount, 'alice@example.com');
    assert.equal(afterClearBob.accounts['default']?.actualPricePaid, 20);

    // 3. loadCustomPlanSettings 大小写重复键按 updatedAt 保留较新配置（旧记录在后不得反盖新记录）
    const planPath = collectorMod.getCustomPlanPath(dir);
    fs.writeFileSync(planPath, JSON.stringify({
      version: '1.1.0',
      lastAccount: 'ALICE@Example.com',
      accounts: {
        'alice@example.com': {
          account: 'alice@example.com',
          region: '日本',
          actualPricePaid: 25,
          updatedAt: '2026-12-15T06:00:00.000Z'
        },
        'ALICE@EXAMPLE.COM': {
          account: 'ALICE@EXAMPLE.COM',
          region: '美国',
          actualPricePaid: 15,
          updatedAt: '2026-12-10T06:00:00.000Z'
        }
      }
    }, null, 2), 'utf8');
    const mergedCase = collectorMod.loadCustomPlanSettings(dir);
    assert.equal(mergedCase.lastAccount, 'alice@example.com');
    assert.equal(mergedCase.accounts['alice@example.com'].actualPricePaid, 25);
    assert.equal(mergedCase.accounts['alice@example.com'].region, '日本');

    // 4. resolveAccountCustomPlan 大小写无关查找 + 明确指定未知账号不越权回退 default/lastAccount
    const rawMixedSettings = {
      lastAccount: 'ALICE@EXAMPLE.COM',
      accounts: {
        'ALICE@EXAMPLE.COM': { account: 'alice@example.com', actualPricePaid: 25 },
        default: { account: 'default', actualPricePaid: 25 }
      }
    };
    assert.equal(collectorMod.resolveAccountCustomPlan(rawMixedSettings, 'alice@example.com')?.actualPricePaid, 25);
    assert.equal(collectorMod.resolveAccountCustomPlan(rawMixedSettings, 'DEFAULT')?.actualPricePaid, 25);
    assert.equal(collectorMod.resolveAccountCustomPlan(rawMixedSettings, 'charlie@example.com'), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
