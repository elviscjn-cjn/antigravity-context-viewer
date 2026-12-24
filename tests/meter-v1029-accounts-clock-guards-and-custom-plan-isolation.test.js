'use strict';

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

  const boolStartRes = accountsMod.resolveAccountForTimestamp({
    reqStartMs: true,
    reqEndMs: null,
    source: 'desktop',
    accountSessions: sessions
  });
  assert.equal(boolStartRes.unattributedReason, 'missing_request_timestamp');

  const secRes = accountsMod.resolveAccountForTimestamp({
    reqStartMs: Math.floor((winStart + 10000) / 1000),
    reqEndMs: Math.floor((winStart + 25000) / 1000),
    source: 'desktop',
    accountSessions: sessions
  });
  assert.equal(secRes.confidence, 'verified_session_window');
  assert.equal(secRes.email, 'alice@example.com');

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

    for (const badAge of [null, '', '   ', false, true]) {
      const r = accountsMod.cleanupStaleAccountTempFiles(dir, {
        nowMs: Date.now() + 5000,
        maxAgeMs: badAge,
        isPidAlive: () => false
      });
      assert.equal(r.removed.length, 0, `maxAgeMs=${String(badAge)} 不应误删新建临时文件`);
      assert.equal(fs.existsSync(freshTmp), true);
    }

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

    const syncedNull = mgr.syncActiveHostQuotaSnapshot(hostSnap, 'alpha@example.com', { nowMs: null });
    assert.ok(syncedNull);
    assert.equal(syncedNull.lastQuotaUpdatedAtMs, fixedNow);

    const secTarget = Math.floor((fixedNow + 60000) / 1000);
    const syncedSec = mgr.syncActiveHostQuotaSnapshot(hostSnap, 'alpha@example.com', { nowMs: secTarget });
    assert.equal(syncedSec.lastQuotaUpdatedAtMs, secTarget * 1000);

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
    assert.equal(collectorMod.clearCustomPlanForAccount('bob@example.com', dir), true);
    const afterClearBob = collectorMod.loadCustomPlanSettings(dir);
    assert.equal(afterClearBob.accounts['bob@example.com'], undefined);
    assert.equal(afterClearBob.lastAccount, 'alice@example.com');
    assert.equal(afterClearBob.accounts['default']?.actualPricePaid, 20);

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
