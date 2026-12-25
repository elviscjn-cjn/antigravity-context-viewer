'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const accounts = require('../lib/meter-accounts');
const collector = require('../lib/meter-collector');
const liveHost = require('../lib/live-host');
const meterMain = require('../lib/meter-main');

function makeSandboxDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `acv-issue558-${prefix}-`));
}

test('Issue #558 场景1: 单账号连续对话超 45 分钟不撕出空洞，实时入账节流续期心跳不误标 outside_verified_window', async () => {
  const tmpDir = makeSandboxDir('s1');
  try {
    const email = 'single.user@example.com';
    const scopeA = accounts.buildAccountScopeKey(email);
    const t0 = Date.UTC(2026, 11, 20, 9, 0, 0);
    const store = { activeAccountEmail: email, accountSessions: [] };

    accounts.recordVerifiedAccountSession(store, {
      email,
      nowMs: t0,
      source: 'desktop',
      evidence: 'host_user_status'
    });
    assert.equal(store.accountSessions.length, 1);

    accounts.recordVerifiedAccountSession(store, {
      email,
      nowMs: t0 + 46 * 60 * 1000,
      source: 'desktop',
      evidence: 'host_quota_sync'
    });
    assert.equal(store.accountSessions.length, 1);
    assert.equal(store.accountSessions[0].startAtMs, t0);
    assert.equal(store.accountSessions[0].lastVerifiedAtMs, t0 + 46 * 60 * 1000);
    assert.equal(store.accountSessions[0].endAtMs, null);

    accounts.recordVerifiedAccountSession(store, {
      email,
      nowMs: t0 + 95 * 60 * 1000,
      source: 'desktop',
      evidence: 'host_user_status'
    });
    assert.equal(store.accountSessions.length, 1);
    assert.equal(store.accountSessions[0].lastVerifiedAtMs, t0 + 95 * 60 * 1000);

    const midCallRes = accounts.resolveAccountForTimestamp({
      reqStartMs: t0 + 50 * 60 * 1000,
      reqEndMs: t0 + 50 * 60 * 1000 + 3000,
      source: 'desktop',
      accountSessions: store.accountSessions
    });
    assert.equal(midCallRes.accountScopeKey, scopeA);
    assert.equal(midCallRes.confidence, 'verified_session_window');

    accounts.closeActiveAccountSessions(store, t0 + 100 * 60 * 1000);
    assert.equal(store.accountSessions[0].endAtMs, t0 + 95 * 60 * 1000);

    accounts.recordVerifiedAccountSession(store, {
      email: 'other.user@example.com',
      nowMs: t0 + 105 * 60 * 1000,
      source: 'desktop',
      evidence: 'account_switch_verified',
      forceNew: true
    });
    assert.equal(store.accountSessions.length, 2);

    const makeMockMgr = ({ switchInFlight = false, detectImpl = null } = {}) => {
      const state = {
        activeAccountEmail: email,
        switchInProgress: switchInFlight,
        accountSessions: [{
          email,
          accountScopeKey: scopeA,
          source: 'desktop',
          startAtMs: t0,
          lastVerifiedAtMs: t0,
          endAtMs: null,
          evidence: 'host_user_status'
        }]
      };
      let detectCount = 0;
      const mgr = {
        isSwitchInFlight: () => Boolean(state.switchInProgress),
        getOverviewState: () => ({
          activeAccountEmail: state.activeAccountEmail,
          switchInProgress: state.switchInProgress,
          accountSessions: state.accountSessions.map(s => ({ ...s }))
        }),
        detectCurrentActiveAccount: async () => {
          detectCount += 1;
          if (detectImpl) return detectImpl(state, detectCount);
          state.accountSessions[0].lastVerifiedAtMs = currentNowMs;
          return { email, accountScopeKey: scopeA };
        },
        getDetectCount: () => detectCount,
        state
      };
      return mgr;
    };

    let currentNowMs = t0 + 45 * 60 * 1000;
    const mgrLive = makeMockMgr();
    const recOptsLive1 = await liveHost.resolveRecordCallsAttributionOptions(mgrLive, { nowFn: () => currentNowMs });
    assert.equal(mgrLive.getDetectCount(), 1);
    assert.equal(recOptsLive1.confirmedAccountEmail, email);
    assert.ok(recOptsLive1.liveConfirmedAccount.verifiedAtMs >= currentNowMs);

    currentNowMs += 20 * 1000;
    const recOptsLive2 = await liveHost.resolveRecordCallsAttributionOptions(mgrLive, { nowFn: () => currentNowMs });
    assert.equal(mgrLive.getDetectCount(), 1);
    assert.ok(recOptsLive2.liveConfirmedAccount.verifiedAtMs >= currentNowMs);

    currentNowMs += 130 * 1000;
    const recOptsLive3 = await liveHost.resolveRecordCallsAttributionOptions(mgrLive, { nowFn: () => currentNowMs });
    assert.equal(mgrLive.getDetectCount(), 2);
    assert.ok(recOptsLive3.liveConfirmedAccount.verifiedAtMs >= currentNowMs);

    const ledgerPath = path.join(tmpDir, 'pricing_ledger_v1.json');
    const callTs = t0 + 46 * 60 * 1000;
    const recRes = await collector.recordModelCallsAsync([{
      callId: 'live_46m_call',
      cascadeId: '11111111-1111-4111-8111-111111111111',
      stepIndex: 1,
      source: 'desktop',
      model: 'gemini-4-hydrogen',
      inputTokens: 1200,
      cacheReadTokens: 300,
      outputTokens: 200,
      totalTokens: 1700,
      date: collector.formatLocalDateKey(new Date(callTs)),
      created_at: new Date(callTs).toISOString(),
      timestamp: callTs
    }], { ...recOptsLive1, ledgerPath });
    assert.equal(recRes.ok, true);
    const saved = collector.loadPricingLedger(ledgerPath, { disableSqlite: true });
    assert.equal(saved.calls.live_46m_call.accountScopeKey, scopeA);
    assert.equal(saved.calls.live_46m_call.accountAttributionConfidence, 'session_window_verified');
    assert.equal(saved.calls.live_46m_call.unattributedReason, undefined);
    assert.equal(saved.calls.live_46m_call.forceUnattributed, undefined);

    const mgrMainEmptyDetect = makeMockMgr({
      detectImpl: async () => ({ email: null, accountScopeKey: null })
    });
    const optsMain = await meterMain.resolveRecordCallsAttributionOptions(mgrMainEmptyDetect, {
      nowFn: () => t0 + 45 * 60 * 1000
    });
    assert.equal(mgrMainEmptyDetect.getDetectCount(), 1);
    assert.equal(optsMain.confirmedAccountEmail, email);
    assert.equal(optsMain.liveConfirmedAccount.email, email);
    assert.ok(optsMain.liveConfirmedAccount.verifiedAtMs >= t0 + 45 * 60 * 1000);

    const mgrTimeout = makeMockMgr({
      detectImpl: () => new Promise(() => {})
    });
    const tStart = Date.now();
    const optsTimeout = await liveHost.resolveRecordCallsAttributionOptions(mgrTimeout, {
      nowFn: () => t0 + 45 * 60 * 1000,
      timeoutMs: 40
    });
    assert.ok(Date.now() - tStart < 1000);
    assert.equal(optsTimeout.confirmedAccountEmail, email);

    const mgrSwitching = makeMockMgr({ switchInFlight: true });
    const optsSwitching = await meterMain.resolveRecordCallsAttributionOptions(mgrSwitching, {
      nowFn: () => t0 + 45 * 60 * 1000
    });
    assert.equal(mgrSwitching.getDetectCount(), 0);
    assert.equal(optsSwitching.confirmedAccountEmail, undefined);
    assert.equal(optsSwitching.liveConfirmedAccount, undefined);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Issue #558 场景2: 历史 188 条窗口内 outside_verified_window 与 117 条同账号 39 分钟裂口记录 100% 幂等恢复且二次运行零写盘', async () => {
  const tmpDir = makeSandboxDir('s2');
  const agDir = path.join(tmpDir, 'ag');
  const cliDir = path.join(tmpDir, 'cli');
  const stateDir = path.join(tmpDir, 'state');
  fs.mkdirSync(agDir, { recursive: true });
  fs.mkdirSync(cliDir, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });

  try {
    const email = 'betterthanany@example.com';
    const scopeA = accounts.buildAccountScopeKey(email);
    const baseDay = new Date('2026-12-20T02:00:00.000Z');
    const dayKey = collector.formatLocalDateKey(baseDay);
    const seg1Start = baseDay.getTime();
    const seg1End = seg1Start + 30 * 60 * 1000;
    const seg2Start = seg1End + 39 * 60 * 1000;
    const seg2Last = seg2Start + 40 * 60 * 1000;

    const accountSessions = [
      {
        email,
        accountScopeKey: scopeA,
        source: 'desktop',
        startAtMs: seg1Start,
        lastVerifiedAtMs: seg1End,
        endAtMs: seg1End,
        evidence: 'host_user_status'
      },
      {
        email,
        accountScopeKey: scopeA,
        source: 'desktop',
        startAtMs: seg2Start,
        lastVerifiedAtMs: seg2Last,
        endAtMs: null,
        evidence: 'host_quota_sync'
      }
    ];

    fs.writeFileSync(path.join(stateDir, 'accounts_v1.json'), JSON.stringify({
      version: 1,
      activeAccountEmail: email,
      accounts: {
        [email]: { email, accountScopeKey: scopeA }
      },
      accountSessions
    }, null, 2));

    const calls = {};
    let expectedTotalTokens = 0;

    for (let i = 0; i < 188; i++) {
      const ts = i < 94
        ? (seg1Start + 60000 + i * 15000)
        : (seg2Start + 60000 + (i - 94) * 20000);
      const id = `win_out_${String(i).padStart(3, '0')}`;
      const tokens = 1000 + i;
      expectedTotalTokens += tokens;
      calls[id] = {
        callId: id,
        cascadeId: '22222222-2222-4222-8222-222222222222',
        stepIndex: i + 1,
        source: 'desktop',
        model: 'gemini-4-hydrogen',
        inputTokens: tokens - 200,
        cacheReadTokens: 100,
        outputTokens: 100,
        totalTokens: tokens,
        date: dayKey,
        created_at: new Date(ts).toISOString(),
        timestamp: ts,
        accountAttributionConfidence: 'unattributed',
        unattributedReason: 'outside_verified_window',
        forceUnattributed: true,
        ...(i % 3 === 0 ? { attributionRepairVersion: 'elv89-v3' } : (i % 3 === 1 ? { attributionRepairVersion: collector.CURRENT_ATTRIBUTION_REPAIR_VERSION } : {}))
      };
    }

    for (let j = 0; j < 117; j++) {
      const ts = seg1End + 20000 + j * 18000;
      const id = `gap_39m_${String(j).padStart(3, '0')}`;
      const tokens = 1500 + j;
      expectedTotalTokens += tokens;
      calls[id] = {
        callId: id,
        cascadeId: '33333333-3333-4333-8333-333333333333',
        stepIndex: j + 1,
        source: 'desktop',
        model: 'claude-sonnet-5-5',
        inputTokens: tokens - 300,
        cacheReadTokens: 150,
        outputTokens: 150,
        totalTokens: tokens,
        date: dayKey,
        created_at: new Date(ts).toISOString(),
        timestamp: ts,
        accountAttributionConfidence: 'unattributed',
        unattributedReason: 'outside_verified_window',
        forceUnattributed: true,
        attributionRepairVersion: 'elv89-v3'
      };
    }

    const ledgerPath = path.join(agDir, 'pricing_ledger_v1.json');
    fs.writeFileSync(ledgerPath, JSON.stringify({ version: '1.0.0', calls }, null, 2));

    const hist1 = await collector.collectTokenHistoryAsync({
      agDir,
      agCliDir: cliDir,
      stateDir,
      wslRoots: [],
      force: true
    });

    assert.equal(hist1.summary.grandTotalTokens, expectedTotalTokens);
    assert.equal(hist1.usageByAccount[scopeA]?.totalTokens, expectedTotalTokens);
    assert.equal(hist1.unattributedUsage?.totalTokens || 0, 0);

    const diskAfter1 = collector.loadPricingLedger(agDir);
    const allIds = Object.keys(diskAfter1.calls);
    assert.equal(allIds.length, 305);
    for (const id of allIds) {
      const rec = diskAfter1.calls[id];
      assert.equal(rec.accountScopeKey, scopeA, `${id} 必须恢复归属到单账号`);
      assert.equal(rec.accountAttributionConfidence, 'repaired_session_window');
      assert.equal(rec.unattributedReason, undefined);
      assert.equal(rec.forceUnattributed, undefined);
      assert.equal(rec.attributionRepairVersion, collector.CURRENT_ATTRIBUTION_REPAIR_VERSION);
    }

    const rep2 = await collector.repairAndMigrateAccountLedgerAsync({
      agDir,
      stateDir,
      accountSessions
    });
    assert.equal(rep2.ok, true);
    assert.equal(rep2.changed, false);
    assert.equal(rep2.updatedCount, 0);

    const statBeforeSecondHistory = fs.statSync(ledgerPath).mtimeMs;
    const hist2 = await collector.collectTokenHistoryAsync({
      agDir,
      agCliDir: cliDir,
      stateDir,
      wslRoots: [],
      force: true
    });
    const statAfterSecondHistory = fs.statSync(ledgerPath).mtimeMs;
    assert.equal(statAfterSecondHistory, statBeforeSecondHistory);
    assert.equal(hist2.usageByAccount[scopeA]?.totalTokens, expectedTotalTokens);
    assert.equal(hist2.unattributedUsage?.totalTokens || 0, 0);

    const lateTs = seg2Last + 10 * 60 * 1000;
    const lateLedgerCall = {
      callId: 'late_after_extend',
      cascadeId: '44444444-4444-4444-8444-444444444444',
      stepIndex: 1,
      source: 'desktop',
      model: 'gemini-4-hydrogen',
      inputTokens: 900,
      cacheReadTokens: 0,
      outputTokens: 100,
      totalTokens: 1000,
      date: dayKey,
      created_at: new Date(lateTs).toISOString(),
      timestamp: lateTs,
      accountAttributionConfidence: 'unattributed',
      unattributedReason: 'outside_verified_window',
      forceUnattributed: true,
      attributionRepairVersion: collector.CURRENT_ATTRIBUTION_REPAIR_VERSION
    };
    const diskCur = collector.loadPricingLedger(agDir, { disableSqlite: true });
    diskCur.calls.late_after_extend = lateLedgerCall;
    collector.savePricingLedger(diskCur, agDir);

    const histUnchanged = await collector.collectTokenHistoryAsync({
      agDir,
      agCliDir: cliDir,
      stateDir,
      wslRoots: [],
      force: true
    });
    assert.equal(histUnchanged.unattributedUsage.totalTokens, 1000);

    const extendedSessions = [
      accountSessions[0],
      { ...accountSessions[1], lastVerifiedAtMs: lateTs + 60000 }
    ];
    fs.writeFileSync(path.join(stateDir, 'accounts_v1.json'), JSON.stringify({
      version: 1,
      activeAccountEmail: email,
      accounts: { [email]: { email, accountScopeKey: scopeA } },
      accountSessions: extendedSessions
    }, null, 2));

    const histExtended = await collector.collectTokenHistoryAsync({
      agDir,
      agCliDir: cliDir,
      stateDir,
      wslRoots: [],
      force: true
    });
    assert.equal(histExtended.usageByAccount[scopeA].totalTokens, expectedTotalTokens + 1000);
    assert.equal(histExtended.unattributedUsage.totalTokens, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Issue #558 场景3: 初次入账 pending_authoritative_timestamp 在 transcript 补齐精确时间戳后自动升级为 session_window_verified', async () => {
  const tmpDir = makeSandboxDir('s3');
  const agDir = path.join(tmpDir, 'ag');
  const cliDir = path.join(tmpDir, 'cli');
  const stateDir = path.join(tmpDir, 'state');
  fs.mkdirSync(agDir, { recursive: true });
  fs.mkdirSync(cliDir, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });

  try {
    const email = 'transcript.user@example.com';
    const scopeA = accounts.buildAccountScopeKey(email);
    const tStart = Date.UTC(2026, 11, 21, 8, 0, 0);
    const tCall = tStart + 15 * 60 * 1000;
    const tLast = tStart + 30 * 60 * 1000;
    const dayKey = collector.formatLocalDateKey(new Date(tCall));
    const cid = '55555555-5555-4555-8555-555555555555';

    const accountSessions = [{
      email,
      accountScopeKey: scopeA,
      source: 'desktop',
      startAtMs: tStart,
      lastVerifiedAtMs: tLast,
      endAtMs: null,
      evidence: 'host_user_status'
    }];

    fs.writeFileSync(path.join(stateDir, 'accounts_v1.json'), JSON.stringify({
      version: 1,
      activeAccountEmail: email,
      accounts: { [email]: { email, accountScopeKey: scopeA } },
      accountSessions
    }, null, 2));

    const firstRec = await collector.recordModelCallsAsync([{
      callId: 'pending_ts_call_1',
      cascadeId: cid,
      stepIndex: 1,
      source: 'desktop',
      model: 'gemini-4-hydrogen',
      inputTokens: 2000,
      cacheReadTokens: 500,
      outputTokens: 300,
      totalTokens: 2800,
      date: dayKey,
      dateIsProvisional: true
    }], { agDir, accountSessions });
    assert.equal(firstRec.ok, true);

    const afterInitial = collector.loadPricingLedger(agDir, { disableSqlite: true });
    assert.equal(afterInitial.calls.pending_ts_call_1.accountAttributionConfidence, 'unattributed');
    assert.equal(afterInitial.calls.pending_ts_call_1.unattributedReason, 'pending_authoritative_timestamp');
    assert.equal(afterInitial.calls.pending_ts_call_1.accountScopeKey, undefined);

    const directResolve = collector.resolveCallAccountAttribution({
      ...afterInitial.calls.pending_ts_call_1,
      created_at: new Date(tCall).toISOString(),
      dateSource: 'transcript',
      dateIsProvisional: false
    }, { accountSessions });
    assert.equal(directResolve.accountScopeKey, scopeA);
    assert.equal(directResolve.accountAttributionConfidence, 'session_window_verified');
    assert.equal(directResolve.unattributedReason, null);
    assert.ok(!directResolve.forceUnattributed);

    const logDir = path.join(agDir, 'brain', cid, '.system_generated', 'logs');
    fs.mkdirSync(logDir, { recursive: true });
    fs.writeFileSync(path.join(logDir, 'transcript.jsonl'), JSON.stringify({
      step_index: 1,
      type: 'PLANNER_RESPONSE',
      created_at: new Date(tCall).toISOString(),
      model: 'gemini-4-hydrogen',
      responseId: 'pending_ts_call_1',
      input_tokens: 2000,
      cache_read_tokens: 500,
      output_tokens: 300
    }) + '\n');

    const hist = await collector.collectTokenHistoryAsync({
      agDir,
      agCliDir: cliDir,
      stateDir,
      wslRoots: [],
      force: true
    });

    assert.equal(hist.usageByAccount[scopeA]?.totalTokens, 2800);
    assert.equal(hist.unattributedUsage?.totalTokens || 0, 0);

    const afterTranscript = collector.loadPricingLedger(agDir);
    const updatedCall = afterTranscript.calls.pending_ts_call_1;
    assert.equal(updatedCall.accountScopeKey, scopeA);
    assert.equal(updatedCall.accountAttributionConfidence, 'session_window_verified');
    assert.equal(updatedCall.dateSource, 'transcript');
    assert.equal(updatedCall.dateIsProvisional, false);
    assert.equal(updatedCall.unattributedReason, undefined);
    assert.equal(updatedCall.forceUnattributed, undefined);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Issue #558 场景4: 多账号切换边界空洞、cross_switch_boundary、unverified_source_ide、explicit_unattributed、显式登出与超 12h 裂口 100% 保持 unattributed', async () => {
  const tmpDir = makeSandboxDir('s4');
  const agDir = path.join(tmpDir, 'ag');
  const cliDir = path.join(tmpDir, 'cli');
  const stateDir = path.join(tmpDir, 'state');
  fs.mkdirSync(agDir, { recursive: true });
  fs.mkdirSync(cliDir, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });

  try {
    const emailA = 'acct-a@example.com';
    const emailB = 'acct-b@example.com';
    const scopeA = accounts.buildAccountScopeKey(emailA);
    const scopeB = accounts.buildAccountScopeKey(emailB);
    const t0 = Date.UTC(2026, 11, 22, 1, 0, 0);
    const dayKey = collector.formatLocalDateKey(new Date(t0));

    const a1Start = t0;
    const a1End = t0 + 30 * 60 * 1000;
    const bStart = t0 + 45 * 60 * 1000;
    const bEnd = t0 + 75 * 60 * 1000;
    const a2Start = t0 + 90 * 60 * 1000;
    const a2End = t0 + 120 * 60 * 1000;
    const a3Start = a2End + 15 * 60 * 1000;
    const a3End = a3Start + 30 * 60 * 1000;
    const a4Start = a3End + 14 * 60 * 60 * 1000;
    const a4End = a4Start + 30 * 60 * 1000;

    const sessions = [
      { email: emailA, accountScopeKey: scopeA, source: 'desktop', startAtMs: a1Start, lastVerifiedAtMs: a1End, endAtMs: a1End, evidence: 'host_user_status' },
      { email: emailB, accountScopeKey: scopeB, source: 'desktop', startAtMs: bStart, lastVerifiedAtMs: bEnd, endAtMs: bEnd, evidence: 'account_switch_verified' },
      { email: emailA, accountScopeKey: scopeA, source: 'desktop', startAtMs: a2Start, lastVerifiedAtMs: a2End, endAtMs: a2End, evidence: 'explicit_logout' },
      { email: emailA, accountScopeKey: scopeA, source: 'desktop', startAtMs: a3Start, lastVerifiedAtMs: a3End, endAtMs: a3End, evidence: 'host_user_status' },
      { email: emailA, accountScopeKey: scopeA, source: 'desktop', startAtMs: a4Start, lastVerifiedAtMs: a4End, endAtMs: a4End, evidence: 'host_user_status' }
    ];

    const gapAB = collector.matchTimestampAgainstSessions(a1End + 5 * 60 * 1000, a1End + 5 * 60 * 1000, 'desktop', sessions);
    assert.equal(gapAB.accountScopeKey, null);
    assert.equal(gapAB.unattributedReason, 'outside_verified_window');

    const gapBA = collector.matchTimestampAgainstSessions(bEnd + 5 * 60 * 1000, bEnd + 5 * 60 * 1000, 'desktop', sessions);
    assert.equal(gapBA.accountScopeKey, null);
    assert.equal(gapBA.unattributedReason, 'outside_verified_window');

    const crossAB = collector.matchTimestampAgainstSessions(a1End - 1000, bStart + 1000, 'desktop', sessions);
    assert.equal(crossAB.accountScopeKey, null);
    assert.equal(crossAB.unattributedReason, 'cross_switch_boundary');

    const ideInA = collector.matchTimestampAgainstSessions(a1Start + 60000, a1Start + 61000, 'ide', sessions);
    assert.equal(ideInA.accountScopeKey, null);
    assert.equal(ideInA.unattributedReason, 'unverified_source_ide');

    const logoutGap = collector.matchTimestampAgainstSessions(a2End + 5 * 60 * 1000, a2End + 5 * 60 * 1000, 'desktop', sessions);
    assert.equal(logoutGap.accountScopeKey, null);
    assert.equal(logoutGap.unattributedReason, 'outside_verified_window');

    const over12hGap = collector.matchTimestampAgainstSessions(a3End + 2 * 60 * 60 * 1000, a3End + 2 * 60 * 60 * 1000, 'desktop', sessions);
    assert.equal(over12hGap.accountScopeKey, null);
    assert.equal(over12hGap.unattributedReason, 'outside_verified_window');

    const explicitUnattr = collector.resolveCallAccountAttribution({
      source: 'desktop',
      timestamp: a1Start + 60000,
      accountAttributionConfidence: 'unattributed',
      unattributedReason: 'explicit_unattributed'
    }, { accountSessions: sessions });
    assert.equal(explicitUnattr.accountScopeKey, null);
    assert.equal(explicitUnattr.accountAttributionConfidence, 'unattributed');
    assert.equal(explicitUnattr.unattributedReason, 'explicit_unattributed');

    const conflictUnattr = collector.resolveCallAccountAttribution({
      source: 'desktop',
      timestamp: a1Start + 60000,
      accountAttributionConfidence: 'unattributed',
      unattributedReason: 'account_conflict'
    }, { accountSessions: sessions });
    assert.equal(conflictUnattr.accountScopeKey, null);
    assert.equal(conflictUnattr.unattributedReason, 'account_conflict');

    const crossAttr = collector.resolveCallAccountAttribution({
      source: 'desktop',
      timestamp: a1Start + 60000,
      accountAttributionConfidence: 'unattributed',
      unattributedReason: 'cross_switch_boundary'
    }, { accountSessions: sessions });
    assert.equal(crossAttr.accountScopeKey, null);
    assert.equal(crossAttr.unattributedReason, 'cross_switch_boundary');

    const ideAttr = collector.resolveCallAccountAttribution({
      source: 'ide',
      timestamp: a1Start + 60000,
      accountAttributionConfidence: 'unattributed',
      unattributedReason: 'outside_verified_window'
    }, { accountSessions: sessions });
    assert.equal(ideAttr.accountScopeKey, null);
    assert.equal(ideAttr.unattributedReason, 'unverified_source_ide');

    fs.writeFileSync(path.join(stateDir, 'accounts_v1.json'), JSON.stringify({
      version: 1,
      activeAccountEmail: emailA,
      accounts: {
        [emailA]: { email: emailA, accountScopeKey: scopeA },
        [emailB]: { email: emailB, accountScopeKey: scopeB }
      },
      accountSessions: sessions
    }, null, 2));

    const ledgerPath = path.join(agDir, 'pricing_ledger_v1.json');
    fs.writeFileSync(ledgerPath, JSON.stringify({
      version: '1.0.0',
      calls: {
        valid_a: {
          callId: 'valid_a',
          cascadeId: '66666666-6666-4666-8666-666666666661',
          stepIndex: 1,
          source: 'desktop',
          model: 'gemini-4-hydrogen',
          inputTokens: 1000,
          outputTokens: 200,
          totalTokens: 1200,
          date: dayKey,
          created_at: new Date(a1Start + 120000).toISOString(),
          accountAttributionConfidence: 'unattributed',
          unattributedReason: 'outside_verified_window'
        },
        gap_ab: {
          callId: 'gap_ab',
          cascadeId: '66666666-6666-4666-8666-666666666662',
          stepIndex: 1,
          source: 'desktop',
          model: 'gemini-4-hydrogen',
          inputTokens: 500,
          outputTokens: 100,
          totalTokens: 600,
          date: dayKey,
          created_at: new Date(a1End + 5 * 60 * 1000).toISOString(),
          accountAttributionConfidence: 'unattributed',
          unattributedReason: 'outside_verified_window',
          attributionRepairVersion: 'elv89-v3'
        },
        cross_ab: {
          callId: 'cross_ab',
          cascadeId: '66666666-6666-4666-8666-666666666663',
          stepIndex: 1,
          source: 'desktop',
          model: 'gemini-4-hydrogen',
          inputTokens: 400,
          outputTokens: 100,
          totalTokens: 500,
          date: dayKey,
          requestStartMs: a1End - 1000,
          requestEndMs: bStart + 1000,
          accountAttributionConfidence: 'unattributed',
          unattributedReason: 'cross_switch_boundary',
          attributionRepairVersion: 'elv89-v3'
        },
        ide_call: {
          callId: 'ide_call',
          cascadeId: '66666666-6666-4666-8666-666666666664',
          stepIndex: 1,
          source: 'ide',
          model: 'gemini-4-hydrogen',
          inputTokens: 300,
          outputTokens: 100,
          totalTokens: 400,
          date: dayKey,
          created_at: new Date(a1Start + 180000).toISOString(),
          accountAttributionConfidence: 'unattributed',
          unattributedReason: 'unverified_source_ide',
          attributionRepairVersion: 'elv89-v3'
        }
      }
    }, null, 2));

    const hist1 = await collector.collectTokenHistoryAsync({
      agDir,
      agCliDir: cliDir,
      stateDir,
      wslRoots: [],
      force: true
    });
    assert.equal(hist1.usageByAccount[scopeA]?.totalTokens, 1200);
    assert.equal(hist1.usageByAccount[scopeB]?.totalTokens || 0, 0);
    assert.equal(hist1.unattributedUsage?.totalTokens, 1500);

    const diskAfter1 = collector.loadPricingLedger(agDir);
    assert.equal(diskAfter1.calls.valid_a.accountScopeKey, scopeA);
    assert.equal(diskAfter1.calls.gap_ab.accountScopeKey, undefined);
    assert.equal(diskAfter1.calls.gap_ab.accountAttributionConfidence, 'unattributed');
    assert.equal(diskAfter1.calls.gap_ab.unattributedReason, 'outside_verified_window');
    assert.equal(diskAfter1.calls.cross_ab.accountScopeKey, undefined);
    assert.equal(diskAfter1.calls.cross_ab.accountAttributionConfidence, 'unattributed');
    assert.equal(diskAfter1.calls.cross_ab.unattributedReason, 'cross_switch_boundary');
    assert.equal(diskAfter1.calls.ide_call.accountScopeKey, undefined);
    assert.equal(diskAfter1.calls.ide_call.accountAttributionConfidence, 'unattributed');
    assert.equal(diskAfter1.calls.ide_call.unattributedReason, 'unverified_source_ide');

    const mtimeAfter1 = fs.statSync(ledgerPath).mtimeMs;
    const hist2 = await collector.collectTokenHistoryAsync({
      agDir,
      agCliDir: cliDir,
      stateDir,
      wslRoots: [],
      force: true
    });
    assert.equal(fs.statSync(ledgerPath).mtimeMs, mtimeAfter1);
    assert.equal(hist2.usageByAccount[scopeA]?.totalTokens, 1200);
    assert.equal(hist2.unattributedUsage?.totalTokens, 1500);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
