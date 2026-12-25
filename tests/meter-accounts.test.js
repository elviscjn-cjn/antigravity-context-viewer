'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');
const vm = require('node:vm');

const core = require('../lib/meter-core');
const collector = require('../lib/meter-collector');
const accountsMod = require('../lib/meter-accounts');
const proxyMod = require('../lib/meter-proxy');

const RENDERER_SOURCE = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-renderer.js'), 'utf8');

function makeTempDir(prefix = 'acm-acct-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeMockCredStore() {
  let activePayload = { email: 'a@example.com', accessToken: 'tok-init', refreshToken: 'ref-init', expiresAt: new Date(Date.now() + 3600000).toISOString() };
  let failWrite = false;
  let snapshotRestoreCount = 0;
  return {
    getPaths: () => ({ desktopDbPath: '', ideDbPath: '', googleAccountsPath: '', oauthCredsPath: '' }),
    readWindowsSystemCredential: () => null,
    readMacKeychainCredential: () => null,
    captureSnapshot: () => ({ ...activePayload }),
    applyCredential: (cred) => {
      if (failWrite) return { ok: false, stage: 'mock_write', error: '写入受阻' };
      activePayload = { ...cred };
      return { ok: true };
    },
    restoreSnapshot: (snap) => {
      snapshotRestoreCount++;
      activePayload = { ...snap };
      return { ok: true };
    },
    setFailWrite: (v) => { failWrite = Boolean(v); },
    getApplied: () => activePayload,
    getRestoreCount: () => snapshotRestoreCount
  };
}

function buildMockQuotaSnapshot(mainFrac, thirdPartyFrac = 0.9, argonFrac = 0.95, extraMainBuckets = null) {
  return {
    pools: [
      {
        poolKey: 'shared_gemini_main',
        title: 'Gemini 4 Hydrogen / 3.8 Flash',
        remainingFraction: mainFrac,
        percentText: `${Number((mainFrac * 100).toFixed(1))}%`,
        primaryBucket: { windowKey: '5h', windowShort: '5h', remainingFraction: mainFrac },
        buckets: extraMainBuckets || [
          { bucketId: 'b5h', windowKey: '5h', windowShort: '5h', remainingFraction: mainFrac },
          { bucketId: 'b7d', windowKey: 'weekly', windowShort: '7d', remainingFraction: 0.92 }
        ]
      },
      {
        poolKey: 'shared_3p_pool',
        title: 'Claude / GPT-OSS',
        remainingFraction: thirdPartyFrac,
        percentText: `${Number((thirdPartyFrac * 100).toFixed(1))}%`,
        primaryBucket: { windowKey: '5h', windowShort: '5h', remainingFraction: thirdPartyFrac },
        buckets: [{ bucketId: 'b3p', windowKey: '5h', windowShort: '5h', remainingFraction: thirdPartyFrac }]
      },
      {
        poolKey: 'shared_gemini_argon',
        title: 'Gemini 4 Argon',
        remainingFraction: argonFrac,
        percentText: `${Number((argonFrac * 100).toFixed(1))}%`,
        primaryBucket: { windowKey: 'weekly', windowShort: '7d', remainingFraction: argonFrac },
        buckets: [{ bucketId: 'barg', windowKey: 'weekly', windowShort: '7d', remainingFraction: argonFrac }]
      }
    ]
  };
}

test('Protobuf: state.vscdb OAuthToken 与 UserStatus Topic 双向编解码且不泄露凭证', () => {
  const oauthB64 = accountsMod.buildUnifiedOAuthTokenTopicBase64({
    accessToken: 'ya29.test_access_xyz',
    refreshToken: '1//0g_test_refresh_xyz',
    expirySeconds: 1795000000,
    idToken: 'eyJhbGciOiJIUzI1NiJ9.eyJlbWFpbCI6ImFsaWNlQGV4YW1wbGUuY29tIn0.sig'
  });
  const parsedOAuth = accountsMod.parseUnifiedOAuthTokenTopicBase64(oauthB64);
  assert.equal(parsedOAuth.accessToken, 'ya29.test_access_xyz');
  assert.equal(parsedOAuth.refreshToken, '1//0g_test_refresh_xyz');
  assert.equal(parsedOAuth.expirySeconds, 1795000000);

  const userB64 = accountsMod.buildUnifiedUserStatusTopicBase64({ email: 'Alice@Example.com', name: 'Alice' });
  const parsedUser = accountsMod.parseUnifiedUserStatusTopicBase64(userB64);
  assert.equal(parsedUser.email, 'alice@example.com');
  assert.equal(parsedUser.name, 'Alice');
});

test('分账号用量隔离: A -> B -> C -> B 切换与历史未归属严格独立，不默认算入当前账号', async () => {
  const tmpDir = makeTempDir();
  const agDir = path.join(tmpDir, 'ag');
  const cliDir = path.join(tmpDir, 'cli');
  const stateDir = path.join(tmpDir, 'state');
  fs.mkdirSync(agDir, { recursive: true });
  fs.mkdirSync(cliDir, { recursive: true });

  fs.writeFileSync(path.join(agDir, 'token_usage_archive_v1.json'), JSON.stringify({
    firstUseDate: '2026-10-01',
    dailyMap: {
      '2026-10-01': { input: 5000, cache: 15000, output: 1200, total: 21200, conversations: 2 }
    }
  }));

  const keyA = collector.buildAccountScopeKey('a@example.com');
  const keyB = collector.buildAccountScopeKey('b@example.com');
  const keyC = collector.buildAccountScopeKey('c@example.com');

  const ledgerPath = path.join(agDir, 'pricing_ledger_v1.json');
  const day = collector.formatLocalDateKey(new Date());

  collector.recordModelCalls([
    { callId: 'real_a_1', model: 'Gemini 4 Hydrogen (High)', inputTokens: 1000, cacheReadTokens: 3000, outputTokens: 200, date: day, timestamp: Date.now() - 40000 }
  ], { ledgerPath, confirmedAccountEmail: 'a@example.com' });

  collector.recordModelCalls([
    { callId: 'real_b_1', model: 'Claude Opus 5.5', inputTokens: 2000, cacheReadTokens: 8000, outputTokens: 500, date: day, timestamp: Date.now() - 30000 }
  ], { ledgerPath, confirmedAccountEmail: 'b@example.com' });

  collector.recordModelCalls([
    { callId: 'real_c_1', model: 'Gemini 4 Carbon', inputTokens: 500, cacheReadTokens: 0, outputTokens: 100, date: day, timestamp: Date.now() - 20000 }
  ], { ledgerPath, confirmedAccountEmail: 'c@example.com' });

  collector.recordModelCalls([
    { callId: 'real_b_2', model: 'Claude Opus 5.5', inputTokens: 1000, cacheReadTokens: 1000, outputTokens: 200, date: day, timestamp: Date.now() - 10000, isKeepalive: true }
  ], { ledgerPath, confirmedAccountEmail: 'b@example.com' });

  const partDir = path.join(agDir, 'account_ledgers');
  assert.equal(fs.existsSync(path.join(partDir, `${keyA}.json`)), true);
  assert.equal(fs.existsSync(path.join(partDir, `${keyB}.json`)), true);
  assert.equal(fs.existsSync(path.join(partDir, `${keyC}.json`)), true);
  assert.equal(JSON.parse(fs.readFileSync(path.join(partDir, `${keyA}.json`), 'utf8')).callCount, 1);
  assert.equal(JSON.parse(fs.readFileSync(path.join(partDir, `${keyB}.json`), 'utf8')).callCount, 2);

  const hist = await collector.collectTokenHistoryAsync({
    agDir,
    agCliDir: cliDir,
    userStatus: { userStatus: { email: 'c@example.com' } },
    skipWslDiscovery: true
  });

  assert.equal(hist.usageByAccount[keyA].totalTokens, 4200);
  assert.equal(hist.usageByAccount[keyA].cacheReadStats.cacheReadPct, 75);
  assert.equal(hist.usageByAccount[keyB].totalTokens, 12700);
  assert.equal(hist.usageByAccount[keyB].keepaliveRequests, 1);
  assert.equal(hist.usageByAccount[keyB].keepaliveTokens, 2200);
  assert.equal(hist.usageByAccount[keyC].totalTokens, 600);
  assert.equal(hist.unattributedUsage.totalTokens, 21200, '无账号证据的 21200 旧历史必须保留在 unattributedUsage 中');
  assert.notEqual(hist.usageByAccount[keyC].totalTokens, 21200 + 600, '当前登录账号 C 严禁默认吞并历史记录');

  const mgr = accountsMod.createAccountsManager({
    stateDir,
    credentialStore: makeMockCredStore(),
    getHostUserStatus: async () => ({ email: 'b@example.com' }),
    restartLanguageServers: async () => ({ ok: true })
  });
  mgr.addAccountWithCredential({ email: 'a@example.com', accessToken: 'sec-acc-a', refreshToken: 'sec-ref-a', expiresAt: new Date(Date.now() + 3600000).toISOString() });
  const serializedOverview = JSON.stringify(mgr.getOverviewState());
  assert.doesNotMatch(serializedOverview, /sec-acc-a|sec-ref-a/, '对外 overview 状态严禁暴露任何凭据');

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('Issue #95: 客户端重启后仅凭宿主确认提交已切换账号', async (t) => {
  const stateDir = makeTempDir();
  t.after(() => fs.rmSync(stateDir, { recursive: true, force: true }));
  const credStore = makeMockCredStore();
  let email = 'a@example.com';
  let restartCalls = 0;
  let lsCalls = 0;
  const options = {
    stateDir,
    credentialStore: credStore,
    getHostUserStatus: async () => ({ email }),
    restartLanguageServers: async () => { lsCalls++; return { ok: true }; }
  };
  const mgr = accountsMod.createAccountsManager(options);
  mgr.addAccountWithCredential({ email: 'b@example.com', accessToken: 'test-access', refreshToken: 'test-refresh' });
  await mgr.detectCurrentActiveAccount();
  const pending = await mgr.switchActiveAccount('b@example.com', {
    skipTokenRefresh: true,
    restartClient: async () => { restartCalls++; return { supported: true }; }
  });
  assert.equal(pending.restartPending, true);
  assert.equal(pending.verifiedEffective, false);
  assert.equal(restartCalls, 1);
  assert.equal(lsCalls, 0);
  assert.equal(credStore.getRestoreCount(), 0);
  assert.equal((await mgr.detectCurrentActiveAccount()).email, 'a@example.com');

  const storeFile = path.join(stateDir, 'accounts_v1.json');
  const store = JSON.parse(fs.readFileSync(storeFile, 'utf8'));
  store.autoSwitchStatus.lastResult.pid = process.pid + 1;
  fs.writeFileSync(storeFile, JSON.stringify(store));
  const relaunched = accountsMod.createAccountsManager(options);
  assert.equal((await relaunched.detectCurrentActiveAccount()).email, 'a@example.com');
  email = 'b@example.com';
  assert.equal((await relaunched.detectCurrentActiveAccount()).email, email);
  assert.equal(relaunched.getOverviewState().autoSwitchStatus.lastResult.verifiedEffective, true);
});

test('真实切号验证与失败保护 + 阈值自动切号边界全矩阵（关闭/过期/防抖/生成中/并发锁/恢复/耗尽/失败）', async () => {
  const tmpDir = makeTempDir();
  const stateDir = path.join(tmpDir, 'state');
  const credStore = makeMockCredStore();
  let currentHostEmail = 'a@example.com';
  let switchCallsCount = 0;

  const mgr = accountsMod.createAccountsManager({
    stateDir,
    credentialStore: credStore,
    getHostUserStatus: async () => ({ email: currentHostEmail }),
    restartLanguageServers: async () => {
      switchCallsCount++;
      return { ok: true };
    }
  });

  const futureExp = new Date(Date.now() + 3600000).toISOString();
  mgr.addAccountWithCredential({ email: 'a@example.com', accessToken: 'tA', refreshToken: 'rA', expiresAt: futureExp });
  mgr.addAccountWithCredential({ email: 'b@example.com', accessToken: 'tB', refreshToken: 'rB', expiresAt: futureExp });
  mgr.addAccountWithCredential({ email: 'c@example.com', accessToken: 'tC', refreshToken: 'rC', expiresAt: futureExp });

  assert.equal(mgr.getOverviewState().autoSwitch.enabled, false);
  const offEval = await mgr.evaluateAutoSwitch({ activeEmail: 'a@example.com', activeSnapshot: buildMockQuotaSnapshot(0.02), syncState: 'fresh' });
  assert.equal(offEval.action, 'noop');
  assert.equal(offEval.state, 'disabled');

  await mgr.refreshAccountQuota('a@example.com', { mockQuotaSnapshot: buildMockQuotaSnapshot(0.08), nowMs: 1000 });
  await mgr.refreshAccountQuota('b@example.com', { mockQuotaSnapshot: buildMockQuotaSnapshot(0.65), nowMs: 1000 });
  await mgr.refreshAccountQuota('c@example.com', { mockQuotaSnapshot: buildMockQuotaSnapshot(0.05), nowMs: 1000 });

  credStore.setFailWrite(true);
  const failWriteRes = await mgr.switchActiveAccount('b@example.com', { skipTokenRefresh: true });
  assert.equal(failWriteRes.ok, false);
  assert.equal(failWriteRes.rolledBack, true);
  assert.equal(credStore.getRestoreCount(), 1);
  credStore.setFailWrite(false);

  const unverifiedRes = await mgr.switchActiveAccount('b@example.com', { skipTokenRefresh: true, verifyTimeoutMs: 50 });
  assert.equal(unverifiedRes.ok, false);
  assert.equal(unverifiedRes.verifiedEffective, false);

  mgr.updateAutoSwitchConfig({
    enabled: true,
    poolKey: 'shared_gemini_main',
    metricMode: 'remaining_pct',
    windowKey: '5h',
    thresholdPct: 10,
    debounceSec: 10,
    cooldownSec: 120,
    waitUntilIdle: true,
    candidates: ['b@example.com', 'c@example.com']
  });

  const staleRes = await mgr.evaluateAutoSwitch({ activeEmail: 'a@example.com', activeSnapshot: buildMockQuotaSnapshot(0.05), syncState: 'stale', nowMs: 2000 });
  assert.equal(staleRes.action, 'blocked');
  assert.equal(staleRes.state, 'blocked_untrusted_quota');

  const deb1 = await mgr.evaluateAutoSwitch({ activeEmail: 'a@example.com', activeSnapshot: buildMockQuotaSnapshot(0.10), syncState: 'fresh', nowMs: 3000 });
  assert.equal(deb1.action, 'pending_debounce');

  const busyRes = await mgr.evaluateAutoSwitch({ activeEmail: 'a@example.com', activeSnapshot: buildMockQuotaSnapshot(0.08), syncState: 'fresh', isGenerating: true, nowMs: 15000 });
  assert.equal(busyRes.action, 'waiting_idle');

  const restartBlocked = await mgr.evaluateAutoSwitch({
    activeEmail: 'a@example.com', activeSnapshot: buildMockQuotaSnapshot(0.08), syncState: 'fresh',
    isGenerating: false, nowMs: 15500, requiresClientRestart: true
  });
  assert.equal(restartBlocked.reason, 'client_restart_requires_idle_window');

  currentHostEmail = 'b@example.com';
  const switchedRes = await mgr.evaluateAutoSwitch({ activeEmail: 'a@example.com', activeSnapshot: buildMockQuotaSnapshot(0.08), syncState: 'fresh', isGenerating: false, nowMs: 16000, skipTokenRefresh: true });
  assert.equal(switchedRes.ok, true);
  assert.equal(switchedRes.action, 'switched');
  assert.equal(switchedRes.toEmail, 'b@example.com');

  const coolRes = await mgr.evaluateAutoSwitch({ activeEmail: 'b@example.com', activeSnapshot: buildMockQuotaSnapshot(0.05), syncState: 'fresh', nowMs: 25000 });
  assert.equal(coolRes.action, 'cooldown');

  const recovRes = await mgr.evaluateAutoSwitch({ activeEmail: 'b@example.com', activeSnapshot: buildMockQuotaSnapshot(1.00), syncState: 'fresh', nowMs: 200000 });
  assert.equal(recovRes.action, 'ok_above_threshold');
  assert.equal(recovRes.state, 'watching');

  await mgr.refreshAccountQuota('a@example.com', { mockQuotaSnapshot: buildMockQuotaSnapshot(0.04), nowMs: 300000 });
  await mgr.refreshAccountQuota('c@example.com', { mockQuotaSnapshot: buildMockQuotaSnapshot(0.02), nowMs: 300000 });
  mgr.updateAutoSwitchConfig({ debounceSec: 0, candidates: ['a@example.com', 'c@example.com'] });
  const exRes = await mgr.evaluateAutoSwitch({ activeEmail: 'b@example.com', activeSnapshot: buildMockQuotaSnapshot(0.05), syncState: 'fresh', nowMs: 301000 });
  assert.equal(exRes.action, 'all_candidates_exhausted');
  assert.equal(exRes.state, 'all_candidates_exhausted');

  fs.writeFileSync(mgr.getPaths().switchLockPath, JSON.stringify({ pid: 999999, token: 'other-win', acquiredAtMs: Date.now() }));
  const lockBlocked = await mgr.switchActiveAccount('a@example.com', { skipTokenRefresh: true });
  assert.equal(lockBlocked.ok, false);
  assert.equal(lockBlocked.locked, true);
  fs.unlinkSync(mgr.getPaths().switchLockPath);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('共享账号配额区间对照（80%->72% / 切号 / 缺口 / 重置分段）与缓存保活实验门禁防护', async () => {
  const tmpDir = makeTempDir();
  const stateDir = path.join(tmpDir, 'state');
  const agDir = path.join(tmpDir, 'ag');
  fs.mkdirSync(agDir, { recursive: true });
  const scopeA = collector.buildAccountScopeKey('a@example.com');
  const ledgerPath = path.join(agDir, 'pricing_ledger_v1.json');

  const t1 = 1760000000000;
  const t2 = t1 + 600000;
  const t3 = t2 + 60 * 60000;
  const t4 = t3 + 300000;

  collector.recordModelCalls([
    { callId: 'c57_1', model: 'Gemini 4 Hydrogen (High)', inputTokens: 1000, cacheReadTokens: 4000, outputTokens: 300, timestamp: t1 + 10000 },
    { callId: 'c57_2', model: 'Gemini 4 Hydrogen (High)', inputTokens: 500, cacheReadTokens: 1500, outputTokens: 200, timestamp: t1 + 20000 }
  ], { ledgerPath, confirmedAccountEmail: 'a@example.com' });

  const mgr = accountsMod.createAccountsManager({
    stateDir,
    credentialStore: makeMockCredStore(),
    collector: {
      summarizeAccountWindowUsage: (q) => collector.summarizeAccountWindowUsage({ ...q, ledgerPath })
    }
  });
  mgr.addAccountWithCredential({ email: 'a@example.com', accessToken: 'tA', refreshToken: 'rA', expiresAt: new Date(t4 + 3600000).toISOString() });

  await mgr.refreshAccountQuota('a@example.com', { mockQuotaSnapshot: buildMockQuotaSnapshot(0.80), nowMs: t1 });
  await mgr.refreshAccountQuota('a@example.com', { mockQuotaSnapshot: buildMockQuotaSnapshot(0.72), nowMs: t2 });
  await mgr.refreshAccountQuota('a@example.com', { mockQuotaSnapshot: buildMockQuotaSnapshot(0.65), nowMs: t3 });
  await mgr.refreshAccountQuota('a@example.com', { mockQuotaSnapshot: buildMockQuotaSnapshot(1.00), nowMs: t4 });

  const intervals = mgr.getOverviewState().quotaIntervals.filter(i => i.poolKey === 'shared_gemini_main');
  const firstIv = intervals.find(i => i.startAtMs === t1 && i.endAtMs === t2);
  assert.ok(firstIv);
  assert.equal(firstIv.startRemainingPct, 80);
  assert.equal(firstIv.endRemainingPct, 72);
  assert.equal(firstIv.deltaPp, -8);
  assert.equal(firstIv.requestCount, 2);
  assert.equal(firstIv.uncachedInputTokens, 1500);
  assert.equal(firstIv.cacheReadTokens, 5500);
  assert.equal(firstIv.outputTokens, 500);
  assert.equal(firstIv.isReliableContinuous, true);

  const gapIv = intervals.find(i => i.startAtMs === t2 && i.endAtMs === t3);
  assert.equal(gapIv.hasSamplingGap, true);
  assert.equal(gapIv.splitReason, 'sampling_gap');
  assert.equal(gapIv.isReliableContinuous, false);

  const resetIv = intervals.find(i => i.startAtMs === t3 && i.endAtMs === t4);
  assert.equal(resetIv.splitReason, 'quota_reset');

  const kaStore = mgr.loadStore();
  kaStore.activeAccountEmail = 'a@example.com';
  mgr.saveStore(kaStore);

  mgr.updateKeepaliveConfig({
    enabled: true,
    experimentApproved: false,
    targetAccountEmail: 'a@example.com',
    targetSessionId: 'iso-sess-1',
    targetModelId: 'gemini-4-hydrogen-high',
    maxRequests: 2
  });
  let sentCount = 0;
  const blockedKa = await mgr.evaluateKeepaliveTick({
    confirmedActiveEmail: 'a@example.com',
    sendIsolatedPing: async () => { sentCount++; return { ok: true }; }
  });
  assert.equal(blockedKa.action, 'blocked');
  assert.equal(blockedKa.reason, 'pending_maintainer_experiment_approval');
  assert.equal(sentCount, 0);

  mgr.updateKeepaliveConfig({ enabled: true, experimentApproved: true });
  const deferKa = await mgr.evaluateKeepaliveTick({
    confirmedActiveEmail: 'a@example.com',
    activeUserSessionId: 'iso-sess-1',
    isGenerating: true,
    sendIsolatedPing: async () => { sentCount++; return { ok: true }; }
  });
  assert.equal(deferKa.action, 'deferred');
  assert.equal(sentCount, 0);

  const ping1 = await mgr.evaluateKeepaliveTick({
    confirmedActiveEmail: 'a@example.com',
    nowMs: t4 + 1000,
    sendIsolatedPing: async (req) => {
      assert.equal(req.allowTools, false);
      assert.equal(req.isKeepalive, true);
      assert.equal(req.sessionId, 'iso-sess-1');
      sentCount++;
      return { ok: true };
    }
  });
  assert.equal(ping1.action, 'ping_sent');
  assert.equal(sentCount, 1);

  const rateLimited = await mgr.evaluateKeepaliveTick({
    confirmedActiveEmail: 'a@example.com',
    nowMs: t4 + 2000,
    sendIsolatedPing: async () => ({ ok: false, status: 429, error: 'rate limit' })
  });
  assert.equal(rateLimited.action, 'backoff');

  const stopRes = mgr.stopKeepalive('manual_button');
  assert.equal(stopRes.ok, true);
  assert.equal(mgr.getOverviewState().keepalive.enabled, false);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('UI 整合验证: 英文面板标题 Context Viewer (+ Antigravity Context Viewer tooltip)、顶栏额度上标及账号账本 UI 筛选隔离', async () => {
  const elements = new Map();
  const makeNode = (id) => {
    const attrs = new Map();
    const n = {
      id: id || '',
      style: { setProperty() {}, removeProperty() {}, getPropertyValue() { return ''; } },
      children: [],
      hidden: false,
      disabled: false,
      textContent: '',
      value: '',
      title: '',
      className: '',
      classList: { add() {}, remove() {}, contains() { return false; } },
      addEventListener() {},
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.get(k) ?? null; },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(c) { if (c) n.children.push(c); },
      replaceChildren(...items) { n.children = items.filter(Boolean); },
      remove() {},
      contains() { return false; },
      matches() { return false; },
      querySelectorAll() { return []; },
      getBoundingClientRect() { return { left: 100, top: 100, width: 120, height: 24, right: 220, bottom: 124 }; }
    };
    if (id) elements.set(id, n);
    return n;
  };
  const i18nDomNodes = [
    { key: 'panel.ctx.title', titleKey: 'panel.ctx.fullName', node: makeNode('panel-ctx-title-node') }
  ];
  const host = makeNode('ag-host');
  host.attachShadow = () => ({
    set innerHTML(_v) {},
    getElementById(id) { return elements.get(id) || makeNode(id); },
    querySelectorAll(sel) {
      if (sel === '[data-i18n]') return i18nDomNodes.map(x => ({
        getAttribute: (k) => k === 'data-i18n' ? x.key : null,
        set textContent(v) { x.node.textContent = v; },
        get textContent() { return x.node.textContent; }
      }));
      if (sel === '[data-i18n-title]') return i18nDomNodes.map(x => ({
        getAttribute: (k) => k === 'data-i18n-title' ? x.titleKey : null,
        setAttribute: (k, v) => x.node.setAttribute(k, v)
      }));
      return [];
    }
  });
  let first = true;
  const sandbox = {
    location: { protocol: 'https:', hostname: '127.0.0.1', pathname: '/c/11111111-1111-1111-1111-111111111111' },
    document: {
      createElement: () => (first ? (first = false, host) : makeNode()),
      getElementById: id => elements.get(id) || null,
      documentElement: { appendChild() {} },
      addEventListener() {},
      removeEventListener() {},
      hidden: false
    },
    window: { __APP_CONFIG__: { csrfToken: 't' }, contextMeterAPI: {} },
    matchMedia: () => ({ matches: false }),
    __AGContextMeterCore: core,
    AbortController,
    Date,
    setTimeout: () => 1,
    clearTimeout() {},
    setInterval: () => 1,
    clearInterval() {},
    fetch: async () => ({ ok: true, json: async () => ({ generatorMetadata: [] }) })
  };
  vm.createContext(sandbox);
  vm.runInContext(RENDERER_SOURCE, sandbox);

  const api = sandbox.__AGContextMeter;
  try {
    await api.setPanelLanguage('en', { persist: false });
    const titleNode = elements.get('panel-ctx-title-node');
    assert.equal(titleNode.textContent, 'Context Viewer');
    assert.equal(titleNode.getAttribute('title'), 'Antigravity Context Viewer');

    await api.setPanelLanguage('zh-CN', { persist: false });
    assert.equal(titleNode.textContent, '当前会话上下文');

    const keyA = collector.buildAccountScopeKey('a@example.com');
    const keyB = collector.buildAccountScopeKey('b@example.com');
    api.setAccountsOverviewForTest({
      activeAccountEmail: 'a@example.com',
      activeAccountScopeKey: keyA,
      accounts: [
        { email: 'a@example.com', maskedEmail: 'a***@example.com', accountScopeKey: keyA, isActive: true, hasRefreshToken: true, quotaSnapshot: buildMockQuotaSnapshot(0.75) },
        { email: 'b@example.com', maskedEmail: 'b***@example.com', accountScopeKey: keyB, isActive: false, hasRefreshToken: true, quotaSnapshot: buildMockQuotaSnapshot(0.95) }
      ],
      autoSwitch: { enabled: false },
      autoSwitchStatus: { state: 'disabled' },
      keepalive: { enabled: false },
      keepaliveState: { running: false },
      quotaIntervals: [],
      protocolEvidence: accountsMod.ELV52_PROTOCOL_EVIDENCE
    });
    const today = collector.formatLocalDateKey(new Date());
    api.applyTokenHistoryPayload({
      accountScopeKey: keyA,
      dailyMap: { [today]: { input: 5000, cache: 5000, output: 1000, total: 11000, steps: 2 } },
      dailyMapBySource: { all: { [today]: { input: 5000, cache: 5000, output: 1000, total: 11000, steps: 2 } } },
      summary: { grandTotalTokens: 11000, todayTokens: 11000, monthTokens: 11000, yearTokens: 11000 },
      usageByAccount: {
        [keyA]: { totalTokens: 3000, todayTokens: 3000, monthTokens: 3000, yearTokens: 3000, totalInputTokens: 1000, totalCacheTokens: 1500, totalOutputTokens: 500, dailyMap: { [today]: { input: 1000, cache: 1500, output: 500, total: 3000, steps: 1 } } },
        [keyB]: { totalTokens: 2000, todayTokens: 2000, monthTokens: 2000, yearTokens: 2000, totalInputTokens: 500, totalCacheTokens: 1000, totalOutputTokens: 500, dailyMap: { [today]: { input: 500, cache: 1000, output: 500, total: 2000, steps: 1 } }, keepaliveRequests: 1, keepaliveTokens: 200 }
      },
      unattributedUsage: { totalTokens: 6000, todayTokens: 6000, monthTokens: 6000, yearTokens: 6000, totalInputTokens: 3500, totalCacheTokens: 2500, totalOutputTokens: 0, dailyMap: { [today]: { input: 3500, cache: 2500, output: 0, total: 6000, steps: 0 } } }
    });

    api.setTokenAccountFilterForTest(keyA);
    assert.equal(elements.get('token-amount').textContent, '3.0K');
    assert.equal(api.getTokenCacheBreakdownForTest().ratio, '60%');
    api.setTokenAccountFilterForTest(keyB);
    assert.equal(elements.get('token-amount').textContent, '2.0K');
    assert.equal(api.getTokenCacheBreakdownForTest().ratio, '66.7%');
    assert.match(elements.get('token-account-scope-note').textContent, /保活消耗 1 次/);
    api.setTokenAccountFilterForTest('unattributed');
    assert.equal(elements.get('token-amount').textContent, '6.0K');
    api.setTokenAccountFilterForTest(keyA);
    assert.equal(elements.get('token-amount').textContent, '3.0K');

    for (const [frac, expectTxt] of [[0.09, '9%'], [0.10, '10%'], [0.99, '99%'], [1.0, '100%'], [0.0005, '<0.1%']]) {
      assert.equal(core.formatQuotaPercentText(frac), expectTxt);
    }
    assert.equal(core.formatQuotaPercentText(0), '0%');

    const explicitOAuth = accountsMod.resolveAntigravityOAuthConfig({
      oauthClientId: 'mock-client-id',
      oauthClientSecret: 'mock-client-secret'
    });
    assert.equal(explicitOAuth.clientId, 'mock-client-id');
    assert.equal(explicitOAuth.source, 'explicit_option');
  } finally {
    api.dispose();
  }
});

test('OAuth 代理隧道与本地直连隔离 + 身份入列/额度分离 + 脱敏日志与同名邮箱遮罩区分', async () => {
  const tmpDir = makeTempDir('acm-oauth-proxy-');
  const stateDir = path.join(tmpDir, 'state');
  fs.mkdirSync(stateDir, { recursive: true });

  assert.notEqual(accountsMod.maskEmail('alphatestuser@example.com'), accountsMod.maskEmail('alphaother123@example.com'));
  assert.equal(accountsMod.maskEmail('alphatestuser@example.com'), 'al***er@example.com');
  assert.equal(accountsMod.maskEmail('alphaother123@example.com'), 'al***23@example.com');

  const connectSeen = [];
  const targetSrv = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, path: req.url }));
  });
  await new Promise(resolve => targetSrv.listen(0, '127.0.0.1', resolve));
  const targetPort = targetSrv.address().port;

  const proxySrv = http.createServer((req, res) => {
    connectSeen.push(`HTTP:${req.url}`);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ proxied: true }));
  });
  proxySrv.on('connect', (req, clientSocket, head) => {
    connectSeen.push(`CONNECT:${req.url}`);
    const [, portStr] = String(req.url || '').split(':');
    const upstream = net.connect(Number(portStr) || targetPort, '127.0.0.1', () => {
      clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head && head.length) upstream.write(head);
      upstream.pipe(clientSocket);
      clientSocket.pipe(upstream);
    });
    upstream.on('error', () => clientSocket.destroy());
  });
  await new Promise(resolve => proxySrv.listen(0, '127.0.0.1', resolve));
  const proxyPort = proxySrv.address().port;

  try {
    const cfgDir = path.join(tmpDir, 'proxy-cfg');
    fs.mkdirSync(cfgDir, { recursive: true });
    const fakeCfgPath = path.join(cfgDir, 'modules.json');
    fs.writeFileSync(fakeCfgPath, JSON.stringify({ modules: { proxy: { enabled: true, httpProxy: `http://127.0.0.1:${proxyPort}`, noProxy: 'localhost,127.0.0.1' } } }));

    const directResp = await proxyMod.requestWithProxyTunnel(`http://127.0.0.1:${targetPort}/cb`, {
      method: 'GET',
      proxyConfigOptions: { candidates: [fakeCfgPath] }
    });
    assert.equal(directResp.status, 200);
    assert.equal(connectSeen.length, 0, '本机 loopback 回调绝对不得走远端代理');

    const tunnelResp = await proxyMod.requestWithProxyTunnel(`http://example.invalid:${targetPort}/tunnel-ok`, {
      method: 'GET',
      timeoutMs: 3000,
      proxyConfigOptions: { candidates: [fakeCfgPath] }
    });
    assert.equal(tunnelResp.status, 200);
    assert.equal(tunnelResp.diagnostics.proxySource, 'plugin_config');
    assert.ok(connectSeen.some(s => s.startsWith('CONNECT:example.invalid:')));

    const deadCfgPath = path.join(cfgDir, 'dead-modules.json');
    fs.writeFileSync(deadCfgPath, JSON.stringify({ modules: { proxy: { enabled: true, httpProxy: 'http://127.0.0.1:1', noProxy: '' } } }));
    await assert.rejects(
      () => proxyMod.requestWithProxyTunnel('https://oauth2.googleapis.com/token', {
        method: 'POST',
        timeoutMs: 1500,
        proxyConfigOptions: { candidates: [deadCfgPath] }
      }),
      (err) => err && err.diagnostics?.proxySource === 'plugin_config' && err.diagnostics?.targetHost === 'oauth2.googleapis.com'
    );

    let failQuota = true;
    const customFetch = async (url, init = {}) => {
      const u = String(url);
      if (u.includes('oauth2.googleapis.com/token')) {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({
            access_token: 'secret_access_tok_xyz',
            refresh_token: 'secret_refresh_tok_xyz',
            expires_in: 3600,
            id_token: 'eyJhbGciOiJIUzI1NiJ9.eyJlbWFpbCI6IjEyMTM4MTExMTIyMjJlbHZpc0BnbWFpbC5jb20ifQ.sig'
          })
        };
      }
      if (u.includes('googleapis.com/oauth2/v2/userinfo')) {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ email: 'primary.demo@example.com', name: 'NewAcct' })
        };
      }
      if (u.includes('cloudcode-pa.googleapis.com') || u.includes('cloudcode-pa.sandbox.googleapis.com')) {
        if (failQuota) {
          return {
            ok: false,
            status: 503,
            text: async () => JSON.stringify({ error: { message: 'upstream unavailable' } })
          };
        }
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({
            cloudaicompanionProject: { id: 'proj-new-1' },
            currentTier: { id: 'g1-pro-tier' },
            models: {}
          })
        };
      }
      throw new Error(`Unexpected fetch URL: ${u}`);
    };

    let launchedAuthUrl = '';
    const mgr = accountsMod.createAccountsManager({
      stateDir,
      credentialStore: makeMockCredStore(),
      directBackupAccountQuotaQueryEnabled: true,
      fetch: customFetch,
      oauthClientId: 'mock-oauth-client-id',
      oauthClientSecret: 'mock-super-client-secret-999',
      openExternal: (authUrl) => {
        launchedAuthUrl = authUrl;
        const parsed = new URL(authUrl);
        const redirectUri = parsed.searchParams.get('redirect_uri');
        const state = parsed.searchParams.get('state');
        setTimeout(() => {
          http.get(`${redirectUri}?code=mock_auth_code_777&state=${encodeURIComponent(state)}`, { agent: false }).on('error', () => {});
        }, 40);
      }
    });

    const addRes = await mgr.startOAuthLogin();
    assert.equal(addRes.ok, true, '身份与凭据保存成功后不得误报整体添加失败');
    assert.equal(addRes.quotaOk, false);
    assert.equal(addRes.stage, 'quota_fetch');
    assert.equal(addRes.targetHost, 'daily-cloudcode-pa.sandbox.googleapis.com');
    assert.equal(addRes.httpStatus, 503);
    assert.equal(addRes.account.email, 'primary.demo@example.com');
    assert.ok(addRes.account.lastQuotaError);

    const mgrReload = accountsMod.createAccountsManager({ stateDir, credentialStore: makeMockCredStore(), fetch: customFetch });
    const persistedAcct = mgrReload.getOverviewState().accounts.find(a => a.email === 'primary.demo@example.com');
    assert.ok(persistedAcct, '重启后新添加账号必须持久化在列表中');
    assert.equal(persistedAcct.hasRefreshToken, true);

    failQuota = false;
    const retryRes = await mgr.refreshAccountQuota('primary.demo@example.com');
    assert.equal(retryRes.ok, true);
    assert.equal(retryRes.account.lastQuotaError, null);

    const diagFile = path.join(stateDir, 'oauth_diagnostics.jsonl');
    assert.equal(fs.existsSync(diagFile), true);
    const diagContent = fs.readFileSync(diagFile, 'utf8');
    assert.doesNotMatch(diagContent, /mock_auth_code_777|secret_access_tok_xyz|secret_refresh_tok_xyz|mock-super-client-secret-999/);
    assert.match(diagContent, /daily-cloudcode-pa\.sandbox\.googleapis\.com/);
    assert.ok(launchedAuthUrl.includes('accounts.google.com/o/oauth2/auth'));
  } finally {
    proxySrv.closeAllConnections?.();
    targetSrv.closeAllConnections?.();
    proxySrv.close();
    targetSrv.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('时间窗严格归属、IDE 拦截、幂等账本纠偏及 ALL == SUM(attributed) + unattributed 守恒与片段合并', async () => {
  const tmpDir = makeTempDir('acm-repair-attr-');
  const agDir = path.join(tmpDir, 'ag');
  const cliDir = path.join(tmpDir, 'cli');
  const stateDir = path.join(tmpDir, 'state');
  fs.mkdirSync(agDir, { recursive: true });
  fs.mkdirSync(cliDir, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });

  const scopeA = collector.buildAccountScopeKey('a@example.com');
  const scopeB = collector.buildAccountScopeKey('b@example.com');
  const ledgerPath = path.join(agDir, 'pricing_ledger_v1.json');
  const baseNow = new Date();
  baseNow.setHours(12, 0, 0, 0);
  const nowMs = baseNow.getTime();
  const day = collector.formatLocalDateKey(baseNow);

  const t0 = nowMs - 3600 * 1000;
  const tAStart = nowMs - 1800 * 1000;
  const tAEnd = nowMs - 1200 * 1000;
  const tBStart = nowMs - 900 * 1000;

  const accountSessions = [
    { email: 'a@example.com', accountScopeKey: scopeA, source: 'desktop', startAtMs: tAStart, lastVerifiedAtMs: tAEnd, endAtMs: tAEnd, evidence: 'host_user_status' },
    { email: 'b@example.com', accountScopeKey: scopeB, source: 'desktop', startAtMs: tBStart, lastVerifiedAtMs: nowMs, endAtMs: null, evidence: 'account_switch_verified' }
  ];

  collector.savePricingLedger({
    version: 1,
    calls: {
      old_before_track: {
        callId: 'old_before_track',
        source: 'desktop',
        model: 'Gemini 4 Hydrogen (High)',
        inputTokens: 4000,
        cacheReadTokens: 1000,
        outputTokens: 500,
        totalTokens: 5500,
        date: day,
        created_at: new Date(t0).toISOString(),
        accountScopeKey: scopeB,
        accountAttributionConfidence: 'live_confirmed_account'
      },
      ide_unverified: {
        callId: 'ide_unverified',
        source: 'ide',
        model: 'Gemini 4 Hydrogen (High)',
        inputTokens: 1000,
        cacheReadTokens: 0,
        outputTokens: 200,
        totalTokens: 1200,
        date: day,
        created_at: new Date(tBStart + 5000).toISOString(),
        accountScopeKey: scopeB,
        accountAttributionConfidence: 'live_confirmed_account'
      },
      in_window_a: {
        callId: 'in_window_a',
        source: 'desktop',
        model: 'Claude Opus 5.5',
        inputTokens: 2000,
        cacheReadTokens: 3000,
        outputTokens: 500,
        totalTokens: 5500,
        date: day,
        created_at: new Date(tAStart + 10000).toISOString()
      },
      cross_boundary: {
        callId: 'cross_boundary',
        source: 'desktop',
        model: 'Gemini 4 Carbon',
        inputTokens: 700,
        cacheReadTokens: 0,
        outputTokens: 100,
        totalTokens: 800,
        date: day,
        requestStartMs: tAEnd - 1000,
        requestEndMs: tBStart + 1000,
        accountScopeKey: scopeB
      },
      in_window_b: {
        callId: 'in_window_b',
        source: 'desktop',
        model: 'Gemini 4 Hydrogen (High)',
        inputTokens: 1000,
        cacheReadTokens: 2000,
        outputTokens: 300,
        totalTokens: 3300,
        date: day,
        created_at: new Date(tBStart + 20000).toISOString(),
        accountScopeKey: scopeB
      }
    }
  }, ledgerPath);

  const rep1 = collector.repairAndMigrateAccountLedger({ ledgerPath, accountSessions, backupSuffix: 'unit1' });
  assert.equal(rep1.ok, true);
  assert.ok(fs.existsSync(rep1.backupPath), '必须先备份原账本');
  assert.equal(rep1.after.attributed[scopeA], 1, '窗口 A 调用被回填归入 A');
  assert.equal(rep1.after.attributed[scopeB], 1, '仅窗口 B 内有效调用保留在 B');
  assert.equal(rep1.after.unattributed, 3, '起点前 + IDE + 跨边界记录必须归入未归属');

  const rep2 = collector.repairAndMigrateAccountLedger({ ledgerPath, accountSessions, backupSuffix: 'unit2' });
  assert.equal(rep2.ok, true);
  assert.equal(rep2.updatedCount, 0, '二次迁移必须零修改且幂等');

  collector.recordModelCalls([
    { callId: 'late_no_ts', source: 'desktop', model: 'Gemini 4 Carbon', inputTokens: 200, outputTokens: 50, totalTokens: 250, date: day }
  ], { ledgerPath, trustTranscriptDate: true, accountSessions });

  fs.writeFileSync(path.join(agDir, 'token_usage_archive_v1.json'), JSON.stringify({
    firstUseDate: day,
    dailyMap: {
      [day]: { input: 8900, cache: 6000, output: 1650, total: 16550, steps: 6 }
    }
  }));

  const hist = await collector.collectTokenHistoryAsync({
    agDir,
    agCliDir: cliDir,
    stateDir,
    accountSessions,
    skipWslDiscovery: true
  });
  const totA = hist.usageByAccount[scopeA].totalTokens;
  const totB = hist.usageByAccount[scopeB].totalTokens;
  const totUnattr = hist.unattributedUsage.totalTokens;
  assert.equal(totA, 5500);
  assert.equal(totB, 3300);
  assert.equal(totUnattr, 7750);
  assert.equal(totA + totB + totUnattr, hist.summary.grandTotalTokens, '全部 == 已归属各账号总和 + 未归属');
  assert.ok(hist.usageByAccount[scopeA].dailyModelMapBySource?.all?.[day], '分账号统计必须带有逐日逐模型分布');
  assert.ok(hist.unattributedUsage.dailyModelMapBySource?.all?.[day], '未归属历史也必须保留按模型分布');

  const mgr = accountsMod.createAccountsManager({
    stateDir,
    credentialStore: makeMockCredStore(),
    collector: { summarizeAccountWindowUsage: (q) => collector.summarizeAccountWindowUsage({ ...q, ledgerPath }) }
  });
  mgr.addAccountWithCredential({ email: 'b@example.com', accessToken: 'tb', refreshToken: 'rb', expiresAt: new Date(Date.now() + 3600000).toISOString() });
  const baseT = tBStart + 10000;
  await mgr.refreshAccountQuota('b@example.com', { mockQuotaSnapshot: buildMockQuotaSnapshot(0.90), nowMs: baseT });
  await mgr.refreshAccountQuota('b@example.com', { mockQuotaSnapshot: buildMockQuotaSnapshot(0.88), nowMs: baseT + 30000 });
  await mgr.refreshAccountQuota('b@example.com', { mockQuotaSnapshot: buildMockQuotaSnapshot(0.85), nowMs: baseT + 60000 });
  const mainIntervals = mgr.getOverviewState().quotaIntervals.filter(i => i.poolKey === 'shared_gemini_main');
  assert.equal(mainIntervals.length, 1, '连续无断点采样应自动合并为一条区间而非碎片');
  assert.equal(mainIntervals[0].startRemainingPct, 90);
  assert.equal(mainIntervals[0].endRemainingPct, 85);
  assert.equal(mainIntervals[0].deltaPp, -5);
  assert.equal(mainIntervals[0].requestCount, 1);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('UI 深度回归: 8 处统一下拉规范、无用量账号归零、NoPerm 移除、(High) 去重与三语不泄露', async () => {
  const elements = new Map();
  const makeNode = (id) => {
    const attrs = new Map();
    const evs = new Map();
    const clsSet = new Set();
    const n = {
      id: id || '',
      style: { setProperty() {}, removeProperty() {}, getPropertyValue() { return ''; }, display: '' },
      children: [],
      options: [],
      selectedOptions: [],
      hidden: false,
      disabled: false,
      textContent: '',
      value: '',
      title: '',
      className: '',
      classList: {
        add(c) { clsSet.add(c); n.className = Array.from(clsSet).join(' '); },
        remove(c) { clsSet.delete(c); n.className = Array.from(clsSet).join(' '); },
        contains(c) { return clsSet.has(c); }
      },
      addEventListener(k, fn) { if (!evs.has(k)) evs.set(k, []); evs.get(k).push(fn); },
      dispatchEvent(ev) { for (const fn of (evs.get(ev?.type) || [])) fn(ev); },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.get(k) ?? null; },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(c) { if (c) { n.children.push(c); if (n.options) n.options.push(c); } },
      replaceChildren(...items) { n.children = items.filter(Boolean); if (n.options) n.options = items.filter(Boolean); },
      remove() {},
      contains() { return false; },
      matches() { return false; },
      closest() { return null; },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      getBoundingClientRect() { return { left: 100, top: 100, width: 140, height: 24, right: 240, bottom: 124 }; }
    };
    if (id) elements.set(id, n);
    return n;
  };
  const selectIds = [
    'token-account-select',
    'select-custom-acq',
    'select-custom-region-preset',
    'select-custom-currency',
    'select-custom-cycle',
    'sel-auto-switch-target',
    'sel-auto-switch-mode'
  ];
  for (const sid of selectIds) makeNode(sid);

  const host = makeNode('ag-host');
  host.attachShadow = () => ({
    set innerHTML(_v) {},
    getElementById(id) { return elements.get(id) || makeNode(id); },
    querySelectorAll() { return []; }
  });
  let first = true;
  const sandbox = {
    location: { protocol: 'https:', hostname: '127.0.0.1', pathname: '/c/11111111-1111-1111-1111-111111111111' },
    document: {
      createElement: () => (first ? (first = false, host) : makeNode()),
      getElementById: id => elements.get(id) || null,
      documentElement: { appendChild() {} },
      addEventListener() {},
      removeEventListener() {},
      hidden: false
    },
    window: { __APP_CONFIG__: { csrfToken: 't' }, contextMeterAPI: {} },
    matchMedia: () => ({ matches: false }),
    __AGContextMeterCore: core,
    AbortController,
    Date,
    setTimeout: () => 1,
    clearTimeout() {},
    setInterval: () => 1,
    clearInterval() {},
    fetch: async () => ({ ok: true, json: async () => ({ generatorMetadata: [] }) })
  };
  vm.createContext(sandbox);
  vm.runInContext(RENDERER_SOURCE, sandbox);

  const api = sandbox.__AGContextMeter;
  try {
    for (const sid of selectIds) {
      const trig = elements.get(`${sid === 'token-account-select' ? 'token-account' : sid}-dropdown-trigger`);
      const menu = elements.get(`${sid === 'token-account-select' ? 'token-account' : sid}-dropdown-menu`);
      assert.equal(elements.get(sid).style.display, 'none', `${sid} 原生 select 必须隐藏`);
      assert.equal(trig.getAttribute('role'), 'combobox', `${sid} 下拉触发器必须声明 role="combobox"`);
      assert.equal(trig.getAttribute('aria-haspopup'), 'listbox');
      assert.equal(menu.getAttribute('role'), 'listbox');
    }

    const keyZero = collector.buildAccountScopeKey('zero@example.com');
    const keyUsed = collector.buildAccountScopeKey('used@example.com');
    const today = collector.formatLocalDateKey(new Date());
    api.setAccountsOverviewForTest({
      activeAccountEmail: 'zero@example.com',
      activeAccountScopeKey: keyZero,
      accounts: [
        {
          email: 'zero@example.com',
          maskedEmail: 'ze***om@example.com',
          accountScopeKey: keyZero,
          isActive: true,
          hasRefreshToken: true,
          lastQuotaError: 'quota fetch timeout',
          lastQuotaErrorMeta: { stage: 'quota_fetch', targetHost: 'cloudcode-pa.googleapis.com', httpStatus: 503 },
          quotaSnapshot: {
            pools: [
              { poolKey: 'shared_3p_pool', title: 'Claude/3P', noPermission: true, remainingFraction: null },
              { poolKey: 'shared_gemini_carbon', title: 'Carbon', noPermission: true, remainingFraction: null }
            ]
          }
        },
        { email: 'used@example.com', maskedEmail: 'us***om@example.com', accountScopeKey: keyUsed, isActive: false, hasRefreshToken: true }
      ],
      autoSwitch: { enabled: false },
      autoSwitchStatus: { state: 'disabled' },
      keepalive: { enabled: false },
      keepaliveState: { running: false },
      quotaIntervals: [],
      protocolEvidence: accountsMod.ELV52_PROTOCOL_EVIDENCE
    });

    api.applyTokenHistoryPayload({
      accountScopeKey: keyZero,
      dailyMap: { [today]: { input: 100000000, cache: 4400000000, output: 90000000, total: 4590000000, steps: 500 } },
      dailyMapBySource: { all: { [today]: { input: 100000000, cache: 4400000000, output: 90000000, total: 4590000000, steps: 500 } } },
      referenceCost: {
        all: { inputTokens: 100000000, cacheTokens: 4400000000, outputTokens: 90000000, totalTokens: 4590000000, totalCostUSD: 999 },
        currentMonth: { inputTokens: 50000000, cacheTokens: 3300000000, outputTokens: 50000000, totalTokens: 3400000000, totalCostUSD: 777 }
      },
      summary: { grandTotalTokens: 4590000000, todayTokens: 1000000, monthTokens: 3400000000, yearTokens: 4590000000 },
      usageByAccount: {
        [keyUsed]: {
          totalTokens: 1500, todayTokens: 1500, monthTokens: 1500, yearTokens: 1500,
          totalInputTokens: 500, totalCacheTokens: 800, totalOutputTokens: 200,
          dailyMap: { [today]: { input: 500, cache: 800, output: 200, total: 1500, steps: 1 } }
        }
      },
      unattributedUsage: {
        totalTokens: 4589998500, todayTokens: 998500, monthTokens: 3399998500, yearTokens: 4589998500,
        dailyMap: { [today]: { input: 99999500, cache: 4399999200, output: 89999800, total: 4589998500, steps: 499 } }
      }
    });

    api.setTokenAccountFilterForTest(keyZero);
    assert.equal(elements.get('t-total-val').textContent, '0');
    assert.equal(elements.get('t-today-val').textContent, '0');
    assert.equal(elements.get('t-month-val').textContent, '0');
    assert.equal(elements.get('t-year-val').textContent, '0');
    assert.equal(elements.get('token-amount').textContent, '0');
    assert.doesNotMatch(elements.get('t-total-cost').textContent, /\$0\.00/);
    assert.match(elements.get('t-total-cost').textContent, /暂无此账号记录/);

    await api.setPanelLanguage('en', { persist: false });
    assert.match(elements.get('t-total-cost').textContent, /No records for account/);
    const acctListJsonEn = JSON.stringify(elements.get('quota-accounts-list').children);
    assert.doesNotMatch(acctListJsonEn, /NoPerm/, '界面绝不能出现原始 NoPerm');
    assert.match(acctListJsonEn, /No model access/);
    assert.match(acctListJsonEn, /Quota fetch failed/);
    assert.equal(elements.get('keepalive-protocol-summary'), undefined, '额度看板不得再渲染已删除的保活协议诊断节点');
    assert.equal(elements.get('quota-keepalive-section'), undefined, '额度看板不得再包含保活卡片');
    assert.doesNotMatch(elements.get('token-account-scope-note').textContent, /[\u4e00-\u9fa5]/);

    await api.setPanelLanguage('zh-TW', { persist: false });
    const acctListJsonTw = JSON.stringify(elements.get('quota-accounts-list').children);
    assert.match(acctListJsonTw, /無模型權限/);

    const dedup = core.splitModelDisplayAndEffort('Gemini 4 Hydrogen (High) (High)', 'High');
    assert.equal(dedup.baseLabel, 'Gemini 4 Hydrogen');
    assert.equal(dedup.effort, 'High');
  } finally {
    api.dispose();
  }
});

test('v0.8.8 账本回归: 旧账号历史 + 新账号首次登录自动纠偏、空态/全在今天与切换零残留', async () => {
  const agDir = makeTempDir('acm-v088-ag-');
  const stateDir = makeTempDir('acm-v088-st-');
  try {
    const oldEmail = 'old@example.com';
    const newEmail = 'newultra@example.com';
    const oldScope = accountsMod.buildAccountScopeKey(oldEmail);
    const newScope = accountsMod.buildAccountScopeKey(newEmail);
    const nowMs = new Date().setHours(12, 0, 0, 0);
    const tOldStart = nowMs - 2 * 86400000;
    const tOldEnd = nowMs - 86400000;
    const tNewStart = nowMs - 600000;
    const today = collector.formatLocalDateKey(new Date(nowMs));

    const cidOld = 'aaaaaaaa-0000-0000-0000-000000000001';
    const cidNew = 'bbbbbbbb-0000-0000-0000-000000000002';
    const legacyCreatedAt = '2026-10-26T13:44:29.000Z';
    const oldWindowCreatedAt = new Date(tOldStart + 120000).toISOString();
    const newWindowCreatedAt = new Date(tNewStart + 60000).toISOString();

    const logDirOld = path.join(agDir, 'brain', cidOld, '.system_generated', 'logs');
    const logDirNew = path.join(agDir, 'brain', cidNew, '.system_generated', 'logs');
    fs.mkdirSync(logDirOld, { recursive: true });
    fs.mkdirSync(logDirNew, { recursive: true });
    fs.writeFileSync(path.join(logDirOld, 'transcript.jsonl'), [
      JSON.stringify({
        step_index: 1, type: 'PLANNER_RESPONSE', created_at: legacyCreatedAt,
        model: 'claude-opus-4-5-thinking', responseId: 'req_legacy_misattr',
        input_tokens: 100000, cache_read_tokens: 200000, output_tokens: 10000
      }),
      JSON.stringify({
        step_index: 2, type: 'PLANNER_RESPONSE', created_at: oldWindowCreatedAt,
        model: 'gemini-3.8-flash', responseId: 'req_old_valid',
        input_tokens: 5000, cache_read_tokens: 10000, output_tokens: 500
      })
    ].join('\n') + '\n');
    fs.writeFileSync(path.join(logDirNew, 'transcript.jsonl'), JSON.stringify({
      step_index: 1, type: 'PLANNER_RESPONSE', created_at: newWindowCreatedAt,
      model: 'gemini-4-hydrogen', responseId: 'req_new_today',
      input_tokens: 2000, cache_read_tokens: 3000, output_tokens: 500
    }) + '\n');

    fs.writeFileSync(path.join(stateDir, 'accounts_v1.json'), JSON.stringify({
      version: 1,
      activeAccountEmail: newEmail,
      accounts: {
        [oldEmail]: { email: oldEmail, accessToken: 'tok-old', refreshToken: 'ref-old' },
        [newEmail]: { email: newEmail, accessToken: 'tok-new', refreshToken: 'ref-new' }
      },
      accountSessions: [
        { accountScopeKey: oldScope, email: oldEmail, startAtMs: tOldStart, endAtMs: tOldEnd, source: 'test' },
        { accountScopeKey: newScope, email: newEmail, startAtMs: tNewStart, endAtMs: null, source: 'test' }
      ]
    }));

    fs.writeFileSync(path.join(agDir, 'pricing_ledger_v1.json'), JSON.stringify({
      version: 1,
      calls: {
        req_legacy_misattr: {
          callId: 'req_legacy_misattr',
          cascadeId: cidOld,
          stepIndex: 1,
          source: 'desktop',
          model: 'claude-opus-4-5-thinking',
          modelKey: 'claude-opus-4-5-thinking',
          isPriced: true,
          inputTokens: 100000,
          cacheTokens: 200000,
          outputTokens: 10000,
          totalTokens: 310000,
          date: '2026-10-26',
          created_at: legacyCreatedAt,
          timestamp: Date.parse('2026-11-17T19:25:00.000Z'),
          updatedAt: '2026-11-17T19:25:03.000Z',
          accountScopeKey: newScope,
          accountAttributionConfidence: 'live_confirmed_account'
        },
        req_old_valid: {
          callId: 'req_old_valid',
          cascadeId: cidOld,
          stepIndex: 2,
          source: 'desktop',
          model: 'gemini-3.8-flash',
          modelKey: 'gemini-3.8-flash',
          isPriced: true,
          inputTokens: 5000,
          cacheTokens: 10000,
          outputTokens: 500,
          totalTokens: 15500,
          date: collector.formatLocalDateKey(new Date(tOldStart + 120000)),
          created_at: oldWindowCreatedAt,
          accountScopeKey: oldScope,
          accountAttributionConfidence: 'live_confirmed_account'
        },
        req_new_today: {
          callId: 'req_new_today',
          cascadeId: cidNew,
          stepIndex: 1,
          source: 'desktop',
          model: 'gemini-4-hydrogen',
          modelKey: 'gemini-4-hydrogen',
          isPriced: true,
          inputTokens: 2000,
          cacheTokens: 3000,
          outputTokens: 500,
          totalTokens: 5500,
          date: today,
          created_at: newWindowCreatedAt,
          accountScopeKey: newScope,
          accountAttributionConfidence: 'live_confirmed_account'
        }
      }
    }));

    const res1 = await collector.collectTokenHistoryAsync({ agDir, stateDir, wslRoots: [], force: true });
    const res2 = await collector.collectTokenHistoryAsync({ agDir, stateDir, wslRoots: [], force: true });

    const bakFiles = fs.readdirSync(agDir).filter(f => f.includes('.bak-pre-elv89-'));
    assert.ok(bakFiles.length >= 1, '自动纠偏前必须先写入 pricing_ledger 备份');

    assert.equal(res1.summary.grandTotalTokens, 331000);
    assert.equal(res1.usageByAccount[oldScope].totalTokens, 15500);
    assert.equal(res1.usageByAccount[newScope].totalTokens, 5500);
    assert.equal(res1.usageByAccount[newScope].firstUseDate, today);
    assert.equal(res1.unattributedUsage.totalTokens, 310000);
    assert.equal(
      res1.summary.grandTotalTokens,
      res1.usageByAccount[oldScope].totalTokens + res1.usageByAccount[newScope].totalTokens + res1.unattributedUsage.totalTokens,
      '全量必须严格等于各账号 + 未归属之和'
    );
    assert.deepEqual(res2.usageByAccount[newScope], res1.usageByAccount[newScope]);
    assert.deepEqual(res2.unattributedUsage, res1.unattributedUsage);

    const elements = new Map();
    const makeNode = (id) => {
      const attrs = new Map();
      const evs = new Map();
      const clsSet = new Set();
      const n = {
        id: id || '',
        style: { setProperty() {}, removeProperty() {}, getPropertyValue() { return ''; }, display: '' },
        children: [], options: [], selectedOptions: [], hidden: false, disabled: false,
        textContent: '', value: '', title: '', className: '',
        classList: {
          add(c) { clsSet.add(c); n.className = Array.from(clsSet).join(' '); },
          remove(c) { clsSet.delete(c); n.className = Array.from(clsSet).join(' '); },
          contains(c) { return clsSet.has(c); }
        },
        addEventListener(k, fn) { if (!evs.has(k)) evs.set(k, []); evs.get(k).push(fn); },
        dispatchEvent(ev) { for (const fn of (evs.get(ev?.type) || [])) fn(ev); },
        setAttribute(k, v) { attrs.set(k, String(v)); },
        getAttribute(k) { return attrs.get(k) ?? null; },
        removeAttribute(k) { attrs.delete(k); },
        appendChild(c) { if (c) { n.children.push(c); if (n.options) n.options.push(c); } },
        replaceChildren(...items) { n.children = items.filter(Boolean); if (n.options) n.options = items.filter(Boolean); },
        remove() {}, contains() { return false; }, matches() { return false; }, closest() { return null; },
        querySelector() { return null; }, querySelectorAll() { return []; },
        getBoundingClientRect() { return { left: 0, top: 0, width: 100, height: 24, right: 100, bottom: 24 }; }
      };
      if (id) elements.set(id, n);
      return n;
    };
    const host = makeNode('ag-host');
    host.attachShadow = () => ({
      set innerHTML(_v) {},
      getElementById(id) { return elements.get(id) || makeNode(id); },
      querySelectorAll() { return []; }
    });
    let first = true;
    const brandNewScope = accountsMod.buildAccountScopeKey('brandnew@example.com');
    const sandbox = {
      location: { protocol: 'https:', hostname: '127.0.0.1', pathname: `/c/${cidNew}` },
      document: {
        createElement: () => (first ? (first = false, host) : makeNode()),
        getElementById: id => elements.get(id) || null,
        documentElement: { appendChild() {} },
        addEventListener() {}, removeEventListener() {}, hidden: false
      },
      window: { __APP_CONFIG__: { csrfToken: 't' }, contextMeterAPI: {} },
      matchMedia: () => ({ matches: false }),
      __AGContextMeterCore: core, AbortController, Date,
      setTimeout: () => 1, clearTimeout() {}, setInterval: () => 1, clearInterval() {},
      fetch: async () => ({ ok: true, json: async () => ({ generatorMetadata: [] }) })
    };
    vm.createContext(sandbox);
    vm.runInContext(RENDERER_SOURCE, sandbox);
    const api = sandbox.__AGContextMeter;
    try {
      api.setAccountsOverviewForTest({
        activeAccountEmail: newEmail,
        activeAccountScopeKey: newScope,
        accounts: [
          { email: oldEmail, accountScopeKey: oldScope, isActive: false },
          { email: newEmail, accountScopeKey: newScope, isActive: true },
          { email: 'brandnew@example.com', accountScopeKey: brandNewScope, isActive: false }
        ]
      });
      api.applyTokenHistoryPayload(res1);

      const [ty, tm, td] = today.split('-').map(Number);
      api.setTokenAccountFilterForTest(newScope);
      assert.equal(elements.get('t-total-val').textContent, '5.5K');
      assert.equal(elements.get('t-today-val').textContent, '5.5K');
      assert.equal(elements.get('t-month-val').textContent, '5.5K');
      assert.equal(elements.get('t-year-val').textContent, '5.5K');
      assert.equal(elements.get('token-amount').textContent, '5.5K');
      assert.equal(elements.get('first-use-badge').textContent, `首次使用：${ty}年${tm}月${td}日`);

      api.setTokenAccountFilterForTest(brandNewScope);
      assert.equal(elements.get('t-total-val').textContent, '0');
      assert.equal(elements.get('t-today-val').textContent, '0');
      assert.equal(elements.get('t-month-val').textContent, '0');
      assert.equal(elements.get('t-year-val').textContent, '0');
      assert.equal(elements.get('token-amount').textContent, '0');
      assert.equal(elements.get('first-use-badge').textContent, '首次使用：--');

      api.setTokenAccountFilterForTest(oldScope);
      assert.equal(elements.get('t-total-val').textContent, '15.5K');
      api.setTokenAccountFilterForTest(brandNewScope);
      assert.equal(elements.get('t-total-val').textContent, '0');
      assert.equal(elements.get('first-use-badge').textContent, '首次使用：--');

      api.setTokenAccountFilterForTest('all');
      assert.equal(elements.get('t-total-val').textContent, '331.0K');
    } finally {
      api.dispose();
    }
  } finally {
    fs.rmSync(agDir, { recursive: true, force: true });
    fs.rmSync(stateDir, { recursive: true, force: true });
  }
});

test('v0.8.8 移除账号回归: 取消/防重/失败重试/筛选复位/活跃与最后账号边界及保留历史用量', async () => {
  const agDir = makeTempDir('acm-rm-ag-');
  const stateDir = makeTempDir('acm-rm-st-');
  try {
    const emailA = 'active@example.com';
    const emailB = 'backup@example.com';
    const scopeA = accountsMod.buildAccountScopeKey(emailA);
    const scopeB = accountsMod.buildAccountScopeKey(emailB);
    const nowMs = Date.now();
    const today = collector.formatLocalDateKey(new Date(nowMs));
    const ledgerPath = path.join(agDir, 'pricing_ledger_v1.json');

    collector.recordModelCalls([
      {
        callId: 'req_rm_keep_1',
        cascadeId: 'cccccccc-0000-0000-0000-000000000001',
        source: 'desktop',
        model: 'gemini-4-hydrogen',
        isPriced: true,
        inputTokens: 4000,
        cacheTokens: 6000,
        outputTokens: 1000,
        totalTokens: 11000,
        date: today,
        created_at: new Date(nowMs - 5000).toISOString(),
        liveRealtimeConfirmed: true
      }
    ], { agDir, confirmedAccountEmail: emailA });

    const credStore = makeMockCredStore();
    let switchCalled = 0;
    const mgr = accountsMod.createAccountsManager({
      stateDir,
      restartLanguageServers: async () => ({ ok: true }),
      credentialStore: {
        ...credStore,
        applyCredential: (c) => { switchCalled++; return credStore.applyCredential(c); }
      }
    });
    mgr.addAccountWithCredential({ email: emailA, accessToken: 'ta', refreshToken: 'ra', expiresAt: new Date(nowMs + 3600000).toISOString() });
    mgr.addAccountWithCredential({ email: emailB, accessToken: 'tb', refreshToken: 'rb', expiresAt: new Date(nowMs + 3600000).toISOString() });
    await mgr.switchActiveAccount(emailA, { forceWhileBusy: true, assumeVerifiedInDryRun: true });
    switchCalled = 0;
    mgr.updateAutoSwitchConfig({ enabled: true, candidates: [emailA, emailB] });

    const rm1 = await accountsMod.dispatchAccountsAction(mgr, { action: 'remove', email: emailA });
    assert.equal(rm1.ok, true);
    assert.equal(rm1.wasActive, true);
    assert.equal(rm1.removedScopeKey, scopeA);
    assert.equal(switchCalled, 0, '移除当前活跃账号绝不能擅自自动切号');
    assert.equal(rm1.overview.activeAccountEmail, null);
    assert.deepEqual(rm1.overview.autoSwitch.candidates, [emailB]);
    assert.equal(rm1.overview.accounts.length, 1);

    const rm2 = await accountsMod.dispatchAccountsAction(mgr, { action: 'remove', email: emailB });
    assert.equal(rm2.ok, true);
    assert.equal(rm2.remainingCount, 0);
    assert.equal(rm2.overview.accounts.length, 0);
    assert.equal(rm2.overview.autoSwitch.enabled, false);
    assert.equal(rm2.overview.autoSwitchStatus.state, 'disabled');
    const persistedLedger = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
    assert.equal(persistedLedger.calls.req_rm_keep_1.accountScopeKey, scopeA, '移除账号后原账本归属与用量必须完整保留');
    assert.equal(persistedLedger.calls.req_rm_keep_1.totalTokens, 11000);

    const mgrUi = accountsMod.createAccountsManager({
      stateDir: makeTempDir('acm-rm-ui-'),
      credentialStore: makeMockCredStore(),
      restartLanguageServers: async () => ({ ok: true })
    });
    mgrUi.addAccountWithCredential({ email: emailA, accessToken: 'ta', refreshToken: 'ra', expiresAt: new Date(nowMs + 3600000).toISOString() });
    mgrUi.addAccountWithCredential({ email: emailB, accessToken: 'tb', refreshToken: 'rb', expiresAt: new Date(nowMs + 3600000).toISOString() });
    await mgrUi.switchActiveAccount(emailA, { forceWhileBusy: true, assumeVerifiedInDryRun: true });
    mgrUi.updateAutoSwitchConfig({ enabled: false, candidates: [emailA, emailB] });

    const elements = new Map();
    const makeNode = (id) => {
      const attrs = new Map();
      const evs = new Map();
      const clsSet = new Set();
      const n = {
        id: id || '',
        style: { setProperty() {}, removeProperty() {}, getPropertyValue() { return ''; }, display: '' },
        children: [], options: [], selectedOptions: [], hidden: false, disabled: false,
        textContent: '', value: '', title: '', className: '', dataset: {},
        classList: {
          add(c) { clsSet.add(c); n.className = Array.from(clsSet).join(' '); },
          remove(c) { clsSet.delete(c); n.className = Array.from(clsSet).join(' '); },
          contains(c) { return clsSet.has(c); }
        },
        addEventListener(k, fn) { if (!evs.has(k)) evs.set(k, []); evs.get(k).push(fn); },
        dispatchEvent(ev) { for (const fn of (evs.get(ev?.type) || [])) fn(ev || { type: '' }); },
        setAttribute(k, v) { attrs.set(k, String(v)); },
        getAttribute(k) { return attrs.get(k) ?? null; },
        removeAttribute(k) { attrs.delete(k); },
        appendChild(c) { if (c) { n.children.push(c); if (n.options) n.options.push(c); } },
        replaceChildren(...items) { n.children = items.filter(Boolean); if (n.options) n.options = items.filter(Boolean); },
        remove() {}, contains() { return false; }, matches() { return false; }, closest() { return null; },
        querySelector() { return null; }, querySelectorAll() { return []; },
        getBoundingClientRect() { return { left: 0, top: 0, width: 100, height: 24, right: 100, bottom: 24 }; }
      };
      if (id) elements.set(id, n);
      return n;
    };
    const host = makeNode('ag-host');
    host.attachShadow = () => ({
      set innerHTML(_v) {},
      getElementById(id) { return elements.get(id) || makeNode(id); },
      querySelectorAll() { return []; }
    });

    let failRemoveOnce = true;
    let ipcCalls = 0;
    let releaseDelay = null;
    let first = true;
    const sandbox = {
      location: { protocol: 'https:', hostname: '127.0.0.1', pathname: '/c/11111111-1111-1111-1111-111111111111' },
      document: {
        createElement: () => (first ? (first = false, host) : makeNode()),
        getElementById: id => elements.get(id) || null,
        documentElement: { appendChild() {} },
        addEventListener() {}, removeEventListener() {}, hidden: false
      },
      window: {
        __APP_CONFIG__: { csrfToken: 't' },
        contextMeterAPI: {
          getAccountsOverview: async () => mgrUi.getOverviewState(),
          accountsAction: async (payload) => {
            if (payload?.action === 'remove') {
              ipcCalls += 1;
              if (releaseDelay) await new Promise(r => { releaseDelay = r; });
              if (failRemoveOnce) {
                failRemoveOnce = false;
                return { ok: false, error: '模拟磁盘忙，移除失败' };
              }
            }
            return await accountsMod.dispatchAccountsAction(mgrUi, payload);
          }
        }
      },
      matchMedia: () => ({ matches: false }),
      __AGContextMeterCore: core, AbortController, Date,
      setTimeout: () => 1, clearTimeout() {}, setInterval: () => 1, clearInterval() {},
      fetch: async () => ({ ok: true, json: async () => ({ generatorMetadata: [] }) })
    };
    vm.createContext(sandbox);
    vm.runInContext(RENDERER_SOURCE, sandbox);
    const api = sandbox.__AGContextMeter;
    try {
      api.setAccountsOverviewForTest(mgrUi.getOverviewState());
      api.applyTokenHistoryPayload({
        dailyMap: { [today]: { total: 11000, input: 4000, cache: 6000, output: 1000 } },
        dailyMapBySource: { all: { [today]: { total: 11000, input: 4000, cache: 6000, output: 1000 } } },
        summary: { grandTotalTokens: 11000, todayTokens: 11000, monthTokens: 11000, yearTokens: 11000 },
        usageByAccount: {
          [scopeA]: {
            totalTokens: 11000, todayTokens: 11000, monthTokens: 11000, yearTokens: 11000, firstUseDate: today,
            dailyMap: { [today]: { total: 11000, input: 4000, cache: 6000, output: 1000 } }
          }
        },
        unattributedUsage: { totalTokens: 0, todayTokens: 0, monthTokens: 0, yearTokens: 0, dailyMap: {} }
      });

      api.setTokenAccountFilterForTest(scopeA);
      assert.equal(api.getAccountsPanelStateForTest().activeFilter, scopeA);

      const findRemoveBtn = (email) => {
        for (const card of elements.get('quota-accounts-list').children) {
          const topRow = card.children?.[0];
          const right = topRow?.children?.[1];
          for (const btn of (right?.children || [])) {
            if (btn.dataset?.removeEmail === email) return btn;
          }
        }
        return null;
      };
      const rmBtnA = findRemoveBtn(emailA);
      assert.ok(rmBtnA, '每张账号卡必须渲染移除账号按钮');
      rmBtnA.dispatchEvent({ type: 'click' });
      assert.equal(elements.get('account-remove-modal').hidden, false);
      assert.match(elements.get('modal-account-remove-text').textContent, /登录凭据.*自动切号候选.*历史用量与原有账号归属会保留/);
      assert.match(elements.get('modal-account-remove-text').textContent, /不会自动切换/);

      await api.setPanelLanguage('zh-TW', { persist: false });
      assert.match(elements.get('modal-account-remove-text').textContent, /登入憑證.*自動切號候選.*歷史用量與原有帳號歸屬會保留/);
      await api.setPanelLanguage('en', { persist: false });
      assert.match(elements.get('modal-account-remove-text').textContent, /credentials.*auto-switch candidacy.*usage history and existing attribution are preserved/i);
      await api.setPanelLanguage('zh-CN', { persist: false });

      elements.get('btn-modal-account-remove-cancel').dispatchEvent({ type: 'click' });
      assert.equal(elements.get('account-remove-modal').hidden, true);
      assert.equal(ipcCalls, 0);
      assert.equal(api.getAccountsPanelStateForTest().activeFilter, scopeA);

      rmBtnA.dispatchEvent({ type: 'click' });
      const failRes = await api.confirmRemoveAccountModalForTest();
      assert.equal(failRes.ok, false);
      assert.equal(elements.get('account-remove-modal').hidden, false, '失败后弹窗应保持开启供重试');
      assert.equal(elements.get('btn-modal-account-remove-confirm').disabled, false, '失败后确认按钮恢复可重试');
      assert.match(elements.get('modal-account-remove-feedback').textContent, /模拟磁盘忙/);

      releaseDelay = () => {};
      const p1 = api.confirmRemoveAccountModalForTest();
      const p2 = api.confirmRemoveAccountModalForTest();
      assert.equal(await p2, null, '确认移除提交期间必须防重复提交');
      const rDone = releaseDelay;
      releaseDelay = null;
      rDone();
      const okRes = await p1;
      assert.equal(okRes.ok, true);
      assert.equal(ipcCalls, 2);
      assert.equal(elements.get('account-remove-modal').hidden, true);
      assert.equal(api.getAccountsPanelStateForTest().accountCount, 1);
      assert.equal(api.getAccountsPanelStateForTest().activeFilter, 'all', '正在筛选被移除账号时必须自动回到全账号');
    } finally {
      api.dispose();
    }
  } finally {
    fs.rmSync(agDir, { recursive: true, force: true });
    fs.rmSync(stateDir, { recursive: true, force: true });
  }
});

test('v0.8.8 OAuth配对与切号刷新闭环: 401 client_secret 错配不误标 authInvalid / 真正 invalid_grant 标记重授 / 切号失败回滚保留原活跃号 / 失败不显示操作已完成', async () => {
  const stateDir = makeTempDir('acm-oauth-401-');
  try {
    const pairs = accountsMod.resolveAllAntigravityOAuthConfigs();
    if (pairs.length >= 2 && pairs[0].source === 'antigravity_host_binary') {
      const defPair = pairs.find(p => p.key === 'antigravity_default');
      const entPair = pairs.find(p => p.key === 'antigravity_enterprise');
      assert.ok(defPair && entPair);
      assert.notEqual(defPair.clientId, entPair.clientId);
      assert.notEqual(defPair.clientSecret, entPair.clientSecret);
    }

    const preHealPath = path.join(stateDir, 'accounts_v1.json');
    fs.writeFileSync(preHealPath, JSON.stringify({
      version: 1,
      activeAccountEmail: 'keep@example.com',
      accounts: {
        'keep@example.com': {
          email: 'keep@example.com',
          source: 'client_import',
          credential: { accessToken: 'tok-keep', refreshToken: 'ref-keep', expiresAt: new Date(Date.now() + 3600000).toISOString() },
          authInvalid: false
        },
        'healed@example.com': {
          email: 'healed@example.com',
          source: 'antigravity_tools_import',
          credential: { accessToken: 'tok-old', refreshToken: 'ref-valid', expiresAt: '2020-01-01T00:00:00.000Z' },
          authInvalid: true,
          authError: '刷新 Token 失败 (HTTP 401): The provided client secret is invalid.',
          quotaSnapshot: buildMockQuotaSnapshot(0.82),
          lastQuotaUpdatedAtMs: 1760000000000
        },
        'revoked@example.com': {
          email: 'revoked@example.com',
          source: 'oauth_login',
          credential: { accessToken: 'tok-rev', refreshToken: 'ref-revoked', expiresAt: '2020-01-01T00:00:00.000Z' },
          authInvalid: false
        }
      }
    }));

    let fetchMode = 'refresh_success';
    let hostActiveEmail = 'keep@example.com';
    const credStore = makeMockCredStore();
    credStore.applyCredential({ email: 'keep@example.com', accessToken: 'tok-keep', refreshToken: 'ref-keep', expiresAt: new Date(Date.now() + 3600000).toISOString() });

    const mockFetch = async (url, init) => {
      if (String(url).includes('oauth2.googleapis.com/token')) {
        const body = String(init?.body || '');
        if (fetchMode === 'http401_client_secret') {
          return {
            ok: false,
            status: 401,
            text: async () => JSON.stringify({ error: 'invalid_client', error_description: 'The provided client secret is invalid.' })
          };
        }
        if (body.includes('ref-revoked')) {
          return {
            ok: false,
            status: 400,
            text: async () => JSON.stringify({ error: 'invalid_grant', error_description: 'Token has been expired or revoked.' })
          };
        }
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ access_token: 'tok-refreshed-new', expires_in: 3600 })
        };
      }
      if (String(url).includes('loadCodeAssist')) {
        return { ok: true, status: 200, text: async () => JSON.stringify({ cloudaicompanionProject: 'proj-1', currentTier: { id: 'g1-ultra-tier' } }) };
      }
      if (String(url).includes('fetchAvailableModels')) {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({
            models: {
              'gemini-4-hydrogen': { displayName: 'Gemini 4 Hydrogen', quotaInfo: { remainingFraction: 0.91, resetTime: '2026-11-19T00:00:00Z' } }
            }
          })
        };
      }
      return { ok: true, status: 200, text: async () => '{}' };
    };

    const mgr = accountsMod.createAccountsManager({
      stateDir,
      oauthClientId: 'mock-cid',
      oauthClientSecret: 'mock-sec',
      credentialStore: credStore,
      directBackupAccountQuotaQueryEnabled: true,
      fetch: mockFetch,
      getHostUserStatus: async () => ({ email: hostActiveEmail }),
      restartLanguageServers: async () => ({ ok: true })
    });

    const ovInit = mgr.getOverviewState();
    const healedInit = ovInit.accounts.find(a => a.email === 'healed@example.com');
    assert.equal(healedInit.authInvalid, false, '历史 client_secret 401 误标应自动清除');

    fetchMode = 'http401_client_secret';
    const fail401 = await accountsMod.dispatchAccountsAction(mgr, { action: 'refresh_quota', email: 'healed@example.com' });
    assert.equal(fail401.ok, false);
    assert.equal(fail401.httpStatus, 401);
    assert.equal(fail401.stage, 'token_refresh');
    assert.equal(fail401.authInvalid, false, 'HTTP 401 client_secret 错误绝不能误标用户需重新授权');
    assert.equal(fail401.isClientMismatch, true);
    const after401 = fail401.overview.accounts.find(a => a.email === 'healed@example.com');
    assert.equal(after401.authInvalid, false);
    assert.equal(after401.quotaSnapshot.pools[0].remainingFraction, 0.82, '刷新失败必须完整保留上次额度快照');
    assert.equal(after401.lastQuotaUpdatedAtMs, 1760000000000);
    assert.match(after401.lastQuotaError, /HTTP 401/);

    fetchMode = 'refresh_success';
    const failGrant = await accountsMod.dispatchAccountsAction(mgr, { action: 'refresh_quota', email: 'revoked@example.com' });
    assert.equal(failGrant.ok, false);
    assert.equal(failGrant.authInvalid, true);
    assert.equal(failGrant.overview.accounts.find(a => a.email === 'revoked@example.com').authInvalid, true);

    fetchMode = 'refresh_success';
    const batchRes = await accountsMod.dispatchAccountsAction(mgr, { action: 'refresh_quota' });
    assert.equal(batchRes.ok, false, '含失败项的批量刷新不能返回 ok:true');
    assert.equal(batchRes.failCount, 1);
    assert.ok(batchRes.successCount >= 2);
    assert.match(batchRes.error, /失败 1/);
    const healedNow = batchRes.overview.accounts.find(a => a.email === 'healed@example.com');
    assert.equal(healedNow.quotaSnapshot.pools[0].remainingFraction, 0.91, '成功刷新必须更新为最新额度快照');
    assert.equal(healedNow.lastQuotaError, null);

    const swFail = await accountsMod.dispatchAccountsAction(mgr, { action: 'switch', email: 'healed@example.com', forceWhileBusy: true, verifyTimeoutMs: 60 });
    assert.equal(swFail.ok, false);
    assert.equal(swFail.rolledBack, true);
    assert.equal(credStore.getApplied().email, 'keep@example.com');
    assert.equal(swFail.overview.activeAccountEmail, 'keep@example.com', '切号失败必须继续保持原活跃账号');

    const elements = new Map();
    const makeNode = (id) => {
      const attrs = new Map(); const evs = new Map(); const clsSet = new Set();
      const n = {
        id: id || '', style: { setProperty() {}, removeProperty() {}, getPropertyValue() { return ''; }, display: '' },
        children: [], options: [], selectedOptions: [], hidden: false, disabled: false, textContent: '', value: '', title: '', className: '', dataset: {},
        classList: {
          add(c) { clsSet.add(c); n.className = Array.from(clsSet).join(' '); },
          remove(c) { clsSet.delete(c); n.className = Array.from(clsSet).join(' '); },
          contains(c) { return clsSet.has(c); }
        },
        addEventListener(k, fn) { if (!evs.has(k)) evs.set(k, []); evs.get(k).push(fn); },
        dispatchEvent(ev) { for (const fn of (evs.get(ev?.type) || [])) fn(ev || { type: '' }); },
        setAttribute(k, v) { attrs.set(k, String(v)); }, getAttribute(k) { return attrs.get(k) ?? null; }, removeAttribute(k) { attrs.delete(k); },
        appendChild(c) { if (c) { n.children.push(c); if (n.options) n.options.push(c); } },
        replaceChildren(...items) { n.children = items.filter(Boolean); if (n.options) n.options = items.filter(Boolean); },
        remove() {}, contains() { return false; }, matches() { return false; }, closest() { return null; }, querySelector() { return null; }, querySelectorAll() { return []; },
        getBoundingClientRect() { return { left: 0, top: 0, width: 100, height: 24, right: 100, bottom: 24 }; }
      };
      if (id) elements.set(id, n);
      return n;
    };
    const host = makeNode('ag-host');
    host.attachShadow = () => ({ set innerHTML(_v) {}, getElementById: id => elements.get(id) || makeNode(id), querySelectorAll: () => [] });
    let first = true;
    const sandbox = {
      location: { protocol: 'https:', hostname: '127.0.0.1', pathname: '/c/11111111-1111-1111-1111-111111111111' },
      document: { createElement: () => (first ? (first = false, host) : makeNode()), getElementById: id => elements.get(id) || null, documentElement: { appendChild() {} }, addEventListener() {}, removeEventListener() {}, hidden: false },
      window: {
        __APP_CONFIG__: { csrfToken: 't' },
        contextMeterAPI: {
          getAccountsOverview: async () => mgr.getOverviewState(),
          accountsAction: async (payload) => await accountsMod.dispatchAccountsAction(mgr, {
            ...payload,
            ...(payload?.action === 'switch' ? { verifyTimeoutMs: 60 } : {})
          })
        }
      },
      matchMedia: () => ({ matches: false }),
      __AGContextMeterCore: core, AbortController, Date,
      setTimeout, clearTimeout, setInterval: () => 1, clearInterval() {},
      fetch: async () => ({ ok: true, json: async () => ({ generatorMetadata: [] }) })
    };
    vm.createContext(sandbox);
    vm.runInContext(RENDERER_SOURCE, sandbox);
    const api = sandbox.__AGContextMeter;
    try {
      api.setAccountsOverviewForTest(mgr.getOverviewState());
      const findSwitchBtn = (email) => {
        for (const card of elements.get('quota-accounts-list').children) {
          const titleEmail = card.children?.[0]?.children?.[0]?.title;
          if (titleEmail !== email) continue;
          const right = card.children?.[0]?.children?.[1];
          for (const btn of (right?.children || [])) {
            if (btn.textContent === '切号') return btn;
          }
        }
        return null;
      };
      const swBtn = findSwitchBtn('healed@example.com');
      assert.ok(swBtn);
      swBtn.dispatchEvent({ type: 'click' });
      for (let w = 0; w < 40; w++) {
        if (api.getAccountsPanelStateForTest().feedbackTone === 'error') break;
        await new Promise(r => setTimeout(r, 25));
      }
      assert.equal(api.getAccountsPanelStateForTest().feedbackTone, 'error');
      assert.doesNotMatch(api.getAccountsPanelStateForTest().feedback, /操作已完成/);
      assert.match(api.getAccountsPanelStateForTest().feedback, /凭据验证未生效|回滚/);

      hostActiveEmail = 'healed@example.com';
      const swSuccess = await accountsMod.dispatchAccountsAction(mgr, { action: 'switch', email: 'healed@example.com', forceWhileBusy: true, verifyTimeoutMs: 60 });
      assert.equal(swSuccess.ok, true);
      assert.equal(swSuccess.overview.activeAccountEmail, 'healed@example.com');
    } finally {
      api.dispose();
    }
  } finally {
    fs.rmSync(stateDir, { recursive: true, force: true });
  }
});

test('v0.9.0 自动切号精修 7+ 场景闭环: blocked_missing_pool 精确分型 / 高于阈值保持 / 恰好阈值切换 / 恢复清防抖 / 过期候选静默刷新不丢快照 / 关闭与冷却保护', async () => {
  const tmpDir = makeTempDir('acm-autosw-v090-');
  const stateDir = path.join(tmpDir, 'state');
  const credStore = makeMockCredStore();
  let currentHostEmail = 'a@example.com';
  let candidateFetchCount = 0;

  const makePool = (poolKey, pct, opts = {}) => ({
    poolKey,
    status: opts.noPermission ? 'no_permission' : 'available',
    noPermission: Boolean(opts.noPermission),
    remainingFraction: opts.noPermission ? null : pct,
    primaryBucket: { remainingFraction: opts.noPermission ? null : pct, windowKey: opts.win || '5h' },
    buckets: opts.buckets !== undefined ? opts.buckets : [
      { windowKey: '5h', windowShort: '5h', remainingFraction: pct },
      { windowKey: '7d', windowShort: '7d', remainingFraction: opts.pct7d ?? pct }
    ]
  });

  const resetIso = new Date(Date.now() + 2 * 3600000).toISOString();
  const mgr = accountsMod.createAccountsManager({
    stateDir,
    credentialStore: credStore,
    directBackupAccountQuotaQueryEnabled: true,
    fetch: async (url) => {
      const u = String(url || '');
      if (u.includes('loadCodeAssist')) {
        return { ok: true, status: 200, text: async () => JSON.stringify({ cloudaicompanionProject: 'proj-b', currentTier: { id: 'g1-ultra-tier' } }) };
      }
      if (u.includes('fetchAvailableModels')) {
        candidateFetchCount++;
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({
            models: {
              'gemini-4-hydrogen': { displayName: 'Gemini 4 Hydrogen', quotaInfo: { remainingFraction: 0.82, resetTime: new Date(47000 + 2 * 3600000).toISOString() } },
              'claude-3-5-sonnet': { displayName: 'Claude 3.5 Sonnet', quotaInfo: { remainingFraction: 0.82, resetTime: new Date(47000 + 2 * 3600000).toISOString() } }
            }
          })
        };
      }
      if (u.includes('retrieveUserQuotaSummary')) {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({
            groups: [
              {
                groupId: 'gemini-main',
                displayName: 'Gemini 4 Hydrogen / Neon',
                buckets: [
                  {
                    bucketId: '5h',
                    window: '5h',
                    remainingFraction: 0.82,
                    resetTime: new Date(47000 + 2 * 3600000).toISOString()
                  }
                ]
              }
            ]
          })
        };
      }
      return { ok: true, status: 200, text: async () => '{}' };
    },
    getHostUserStatus: async () => ({ email: currentHostEmail }),
    restartLanguageServers: async () => ({ ok: true })
  });

  try {
    const futureExp = new Date(Date.now() + 3600000).toISOString();
    mgr.addAccountWithCredential({ email: 'a@example.com', accessToken: 'tA', refreshToken: 'rA', expiresAt: futureExp });
    mgr.addAccountWithCredential({ email: 'b@example.com', accessToken: 'tB', refreshToken: 'rB', expiresAt: futureExp });
    await mgr.refreshAccountQuota('a@example.com', {
      mockQuotaSnapshot: { pools: [makePool('shared_gemini_main', 0.50)] },
      nowMs: 1000
    });
    await mgr.refreshAccountQuota('b@example.com', {
      mockQuotaSnapshot: { pools: [makePool('shared_gemini_main', 0.90), makePool('shared_3p_pool', 0.90)] },
      nowMs: 1000
    });

    mgr.updateAutoSwitchConfig({
      enabled: true,
      poolKey: 'shared_3p_pool',
      metricMode: 'remaining_pct',
      windowKey: '5h',
      thresholdPct: 10,
      debounceSec: 0,
      cooldownSec: 120,
      waitUntilIdle: true,
      candidates: ['b@example.com']
    });
    const missPoolRes = await mgr.evaluateAutoSwitch({
      activeEmail: 'a@example.com',
      activeSnapshot: { pools: [makePool('shared_gemini_main', 0.50)] },
      syncState: 'fresh',
      nowMs: 5000
    });
    assert.equal(missPoolRes.state, 'blocked_missing_pool');
    assert.equal(missPoolRes.reason, 'target_pool_missing_in_snapshot');
    assert.equal(missPoolRes.blockedMeta?.poolKey, 'shared_3p_pool');

    const noPermRes = await mgr.evaluateAutoSwitch({
      activeEmail: 'a@example.com',
      activeSnapshot: { pools: [makePool('shared_3p_pool', 0, { noPermission: true })] },
      syncState: 'fresh',
      nowMs: 6000
    });
    assert.equal(noPermRes.state, 'blocked_missing_pool');
    assert.equal(noPermRes.reason, 'target_pool_no_permission');

    const updRes = mgr.updateAutoSwitchConfig({ poolKey: 'shared_gemini_main', windowKey: '7d' });
    assert.equal(updRes.autoSwitchStatus.state, 'watching');
    assert.equal(updRes.autoSwitchStatus.blockedReason, null);
    assert.equal(updRes.autoSwitchStatus.blockedMeta, null);
    const missWinRes = await mgr.evaluateAutoSwitch({
      activeEmail: 'a@example.com',
      activeSnapshot: {
        pools: [makePool('shared_gemini_main', 0.05, { buckets: [{ windowKey: '5h', windowShort: '5h', remainingFraction: 0.05 }] })]
      },
      syncState: 'fresh',
      nowMs: 7000
    });
    assert.equal(missWinRes.state, 'blocked_missing_pool');
    assert.equal(missWinRes.reason, 'target_window_unavailable');

    mgr.updateAutoSwitchConfig({ poolKey: 'shared_gemini_main', windowKey: '5h', debounceSec: 10, thresholdPct: 10 });
    const aboveRes = await mgr.evaluateAutoSwitch({
      activeEmail: 'a@example.com',
      activeSnapshot: { pools: [makePool('shared_gemini_main', 0.11)] },
      syncState: 'fresh',
      nowMs: 10000
    });
    assert.equal(aboveRes.action, 'ok_above_threshold');
    assert.equal(aboveRes.state, 'watching');

    const debStart = await mgr.evaluateAutoSwitch({
      activeEmail: 'a@example.com',
      activeSnapshot: { pools: [makePool('shared_gemini_main', 0.10)] },
      syncState: 'fresh',
      nowMs: 20000
    });
    assert.equal(debStart.action, 'pending_debounce');
    const recoveredRes = await mgr.evaluateAutoSwitch({
      activeEmail: 'a@example.com',
      activeSnapshot: { pools: [makePool('shared_gemini_main', 0.40)] },
      syncState: 'fresh',
      nowMs: 25000
    });
    assert.equal(recoveredRes.action, 'ok_above_threshold');
    const debRestart = await mgr.evaluateAutoSwitch({
      activeEmail: 'a@example.com',
      activeSnapshot: { pools: [makePool('shared_gemini_main', 0.10)] },
      syncState: 'fresh',
      nowMs: 36000
    });
    assert.equal(debRestart.action, 'pending_debounce', '恢复高于阈值后再跌回必须重新计时防抖');

    currentHostEmail = 'b@example.com';
    const swRes = await mgr.evaluateAutoSwitch({
      activeEmail: 'a@example.com',
      activeSnapshot: { pools: [makePool('shared_gemini_main', 0.10)] },
      syncState: 'fresh',
      isGenerating: false,
      candidateMaxStaleMs: 10000,
      skipTokenRefresh: true,
      nowMs: 47000
    });
    assert.ok(candidateFetchCount >= 1, '过期候选必须按需触发一次静默配额刷新');
    assert.equal(swRes.ok, true);
    assert.equal(swRes.action, 'switched');
    assert.equal(swRes.toEmail, 'b@example.com');
    assert.equal(swRes.state, 'cooldown');
    assert.equal(mgr.getOverviewState().autoSwitchStatus.state, 'cooldown');
    assert.equal(mgr.getOverviewState().autoSwitchStatus.blockedReason, null);

    const cdRes = await mgr.evaluateAutoSwitch({
      activeEmail: 'b@example.com',
      activeSnapshot: { pools: [makePool('shared_gemini_main', 0.05)] },
      syncState: 'fresh',
      nowMs: 60000
    });
    assert.equal(cdRes.action, 'cooldown');

    mgr.updateAutoSwitchConfig({ enabled: false });
    const disRes = await mgr.evaluateAutoSwitch({
      activeEmail: 'b@example.com',
      activeSnapshot: { pools: [makePool('shared_gemini_main', 0.01)] },
      syncState: 'fresh',
      nowMs: 500000
    });
    assert.equal(disRes.action, 'noop');
    assert.equal(disRes.state, 'disabled');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Phase 1.3: 取消重启安全回滚原凭据 / 25s后错账及120s超时自动回滚与停用 / 规则跨冷重启实例持久化保留', async () => {
  const tmpDir = makeTempDir('acm-phase13-restart-');
  try {
    let activeSysEmail = 'a@example.com';
    let hostReportEmail = 'a@example.com';
    const fakeCredStore = {
      getPaths: () => ({ desktopDbPath: '', ideDbPath: '', googleAccountsPath: '' }),
      captureSnapshot: () => ({ winCred: { id_token_email: activeSysEmail } }),
      applyCredential: (c) => { activeSysEmail = c.email; return { ok: true, stage: 'done' }; },
      restoreSnapshot: (s) => { activeSysEmail = s?.winCred?.id_token_email || activeSysEmail; return { ok: true }; }
    };

    const mgr1 = accountsMod.createAccountsManager({
      stateDir: tmpDir,
      credentialStore: fakeCredStore,
      getHostUserStatus: async () => ({ email: hostReportEmail })
    });
    mgr1.addAccountWithCredential({ email: 'a@example.com', accessToken: 'tok-a', refreshToken: 'rt-a', expiresAt: new Date(Date.now() + 3600000).toISOString() });
    mgr1.addAccountWithCredential({ email: 'b@example.com', accessToken: 'tok-b', refreshToken: 'rt-b', expiresAt: new Date(Date.now() + 3600000).toISOString() });
    await mgr1.detectCurrentActiveAccount();

    mgr1.updateAutoSwitchConfig({
      enabled: true,
      poolKey: 'shared_gemini_main',
      metricMode: 'remaining_pct',
      windowKey: '5h',
      thresholdPct: 22,
      candidates: ['b@example.com']
    });
    const mgr2 = accountsMod.createAccountsManager({
      stateDir: tmpDir,
      credentialStore: fakeCredStore,
      getHostUserStatus: async () => ({ email: hostReportEmail })
    });
    const ov2 = mgr2.getOverviewState();
    assert.equal(ov2.autoSwitch.enabled, true);
    assert.equal(ov2.autoSwitch.poolKey, 'shared_gemini_main');
    assert.equal(ov2.autoSwitch.metricMode, 'remaining_pct');
    assert.equal(ov2.autoSwitch.windowKey, '5h');
    assert.equal(ov2.autoSwitch.thresholdPct, 22);
    assert.deepEqual(ov2.autoSwitch.candidates, ['b@example.com']);

    const cancelRes = await mgr2.switchActiveAccount('b@example.com', {
      skipTokenRefresh: true,
      restartClient: async () => ({ cancelled: true })
    });
    assert.equal(cancelRes.cancelled, true);
    assert.equal(cancelRes.rolledBack, true);
    assert.equal(activeSysEmail, 'a@example.com');
    assert.equal(mgr2.getOverviewState().autoSwitchStatus.state, 'watching');
    assert.equal(mgr2.getOverviewState().autoSwitchStatus.lastError, null);

    const autoPendRes = await mgr2.switchActiveAccount('b@example.com', {
      trigger: 'auto_switch',
      skipTokenRefresh: true,
      restartClient: async () => ({ ok: true, supported: true })
    });
    assert.equal(autoPendRes.restartPending, true);
    const storePath = path.join(tmpDir, 'accounts_v1.json');
    const rawStore = JSON.parse(fs.readFileSync(storePath, 'utf8'));
    rawStore.autoSwitchStatus.lastResult.pid = process.pid + 99999;
    rawStore.autoSwitchStatus.lastResult.atMs = Date.now() - 30000;
    fs.writeFileSync(storePath, JSON.stringify(rawStore, null, 2));

    await mgr2.detectCurrentActiveAccount();
    const ovErr = mgr2.getOverviewState();
    assert.equal(activeSysEmail, 'a@example.com', '错账超时必须回滚系统凭据至原账号');
    assert.equal(ovErr.autoSwitch.enabled, false, '自动切号校验失败必须关闭防反复重启循环');
    assert.equal(ovErr.autoSwitchStatus.state, 'error');
    assert.equal(ovErr.autoSwitchStatus.lastResult.rolledBack, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('v0.9.2 自动切号四项额度全矩阵、精确浮点阈值与旧规则迁移拦截', async () => {
  const tmpDir = makeTempDir('acm-4targets-');
  const credStore = makeMockCredStore();
  let activeHostEmail = 'a@example.com';
  const mgr = accountsMod.createAccountsManager({
    stateDir: tmpDir,
    credentialStore: credStore,
    getHostUserStatus: async () => ({ email: activeHostEmail }),
    restartLanguageServers: async () => ({ ok: true })
  });

  const makeSnap = ({ g5h = 0.80, g7d = 0.85, c5h = 0.75, c7d = 0.90 } = {}) => ({
    pools: [
      {
        poolKey: 'shared_gemini_main',
        buckets: [
          { windowKey: '5h', windowShort: '5h', remainingFraction: g5h },
          { windowKey: 'weekly', windowShort: '7d', remainingFraction: g7d }
        ]
      },
      {
        poolKey: 'shared_3p_pool',
        buckets: [
          { windowKey: '5h', windowShort: '5h', remainingFraction: c5h },
          { windowKey: 'weekly', windowShort: '7d', remainingFraction: c7d }
        ]
      }
    ]
  });

  try {
    const exp = new Date(Date.now() + 3600000).toISOString();
    mgr.addAccountWithCredential({ email: 'a@example.com', accessToken: 'tA', refreshToken: 'rA', expiresAt: exp });
    mgr.addAccountWithCredential({ email: 'b@example.com', accessToken: 'tB', refreshToken: 'rB', expiresAt: exp });
    await mgr.refreshAccountQuota('b@example.com', { mockQuotaSnapshot: makeSnap({ g5h: 0.95, g7d: 0.95, c5h: 0.95, c7d: 0.95 }), nowMs: 1000 });

    const matrix = [
      { poolKey: 'shared_gemini_main', windowKey: '5h', field: 'g5h', otherField: 'g7d' },
      { poolKey: 'shared_gemini_main', windowKey: '7d', field: 'g7d', otherField: 'g5h' },
      { poolKey: 'shared_3p_pool', windowKey: '5h', field: 'c5h', otherField: 'c7d' },
      { poolKey: 'shared_3p_pool', windowKey: '7d', field: 'c7d', otherField: 'c5h' }
    ];
    let clock = 10000;
    for (const item of matrix) {
      for (const mode of ['remaining_pct', 'used_pct']) {
        const thresholdPct = mode === 'remaining_pct' ? 10 : 90;
        activeHostEmail = 'a@example.com';
        const cfgRes = mgr.updateAutoSwitchConfig({
          enabled: true,
          poolKey: item.poolKey,
          windowKey: item.windowKey,
          metricMode: mode,
          thresholdPct,
          debounceSec: 0,
          cooldownSec: 10,
          waitUntilIdle: true,
          candidates: ['b@example.com']
        });
        assert.equal(cfgRes.ok, true, `${item.poolKey}:${item.windowKey} (${mode}) 应允许保存`);
        clock += 20000;

        const otherLow = await mgr.evaluateAutoSwitch({
          activeEmail: 'a@example.com',
          activeSnapshot: makeSnap({ [item.otherField]: 0.01, [item.field]: 0.50 }),
          syncState: 'fresh',
          skipCandidateRefresh: true,
          nowMs: clock
        });
        assert.equal(otherLow.action, 'ok_above_threshold', `${item.poolKey}:${item.windowKey} 监控下其他窗口先跌破不得触发`);

        clock += 20000;
        const roundGuard = await mgr.evaluateAutoSwitch({
          activeEmail: 'a@example.com',
          activeSnapshot: makeSnap({ [item.field]: 0.1004 }),
          syncState: 'fresh',
          skipCandidateRefresh: true,
          nowMs: clock
        });
        assert.equal(roundGuard.action, 'ok_above_threshold', `${item.poolKey}:${item.windowKey} (${mode}) 0.1004 显示取整不得提前触发`);

        clock += 20000;
        await mgr.refreshAccountQuota('b@example.com', { mockQuotaSnapshot: makeSnap({ g5h: 0.95, g7d: 0.95, c5h: 0.95, c7d: 0.95 }), nowMs: clock });
        activeHostEmail = 'b@example.com';
        const exactHit = await mgr.evaluateAutoSwitch({
          activeEmail: 'a@example.com',
          activeSnapshot: makeSnap({ [item.field]: 0.10 }),
          syncState: 'fresh',
          skipCandidateRefresh: true,
          skipTokenRefresh: true,
          nowMs: clock
        });
        assert.equal(exactHit.ok, true);
        assert.equal(exactHit.action, 'switched', `${item.poolKey}:${item.windowKey} (${mode}) 恰好等于阈值必须触发`);
        assert.equal(exactHit.toEmail, 'b@example.com');
      }
    }

    const storePath = path.join(tmpDir, 'accounts_v1.json');
    const rawStore = JSON.parse(fs.readFileSync(storePath, 'utf8'));
    rawStore.autoSwitch = {
      ...rawStore.autoSwitch,
      enabled: true,
      poolKey: 'shared_gemini_carbon',
      windowKey: 'primary',
      candidates: ['b@example.com']
    };
    rawStore.autoSwitchStatus = { ...rawStore.autoSwitchStatus, state: 'watching', blockedReason: null };
    fs.writeFileSync(storePath, JSON.stringify(rawStore, null, 2));

    const legacyOv = mgr.getOverviewState();
    assert.equal(legacyOv.autoSwitch.poolKey, 'shared_gemini_carbon', '旧规则配置必须原样保留在磁盘');
    assert.deepEqual(legacyOv.autoSwitch.candidates, ['b@example.com'], '旧规则候选账号不得被清空');
    assert.equal(legacyOv.autoSwitchStatus.needsRuleMigration, true);
    assert.equal(legacyOv.autoSwitchStatus.state, 'blocked_legacy_rule', '旧规则绝不能显示为 watching');
    assert.equal(legacyOv.autoSwitchStatus.blockedReason, 'legacy_rule_needs_migration');

    const legacyEval = await mgr.evaluateAutoSwitch({
      activeEmail: 'a@example.com',
      activeSnapshot: makeSnap({ g5h: 0.01 }),
      syncState: 'fresh',
      nowMs: clock + 50000
    });
    assert.equal(legacyEval.action, 'blocked');
    assert.equal(legacyEval.state, 'blocked_legacy_rule');
    assert.equal(legacyEval.reason, 'legacy_rule_needs_migration');

    const rejectEnable = mgr.updateAutoSwitchConfig({ enabled: true });
    assert.equal(rejectEnable.ok, false);
    assert.equal(rejectEnable.reason, 'legacy_rule_needs_migration');
    assert.deepEqual(rejectEnable.autoSwitch.candidates, ['b@example.com']);

    const migrated = mgr.updateAutoSwitchConfig({ enabled: true, poolKey: 'shared_3p_pool', windowKey: '7d' });
    assert.equal(migrated.ok, true);
    assert.equal(migrated.autoSwitchStatus.state, 'watching');
    assert.equal(migrated.autoSwitchStatus.needsRuleMigration, false);
    assert.deepEqual(migrated.autoSwitch.candidates, ['b@example.com']);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Accounts & Quota 底层抓数重构: Daily->Sandbox 不应回退 Prod、Argon 独立池、3P 隔离、套餐规范化、Tools 本地配额导入与三语不带括号', async () => {
  const {
    fetchAccountQuotaViaCloudCode,
    normalizeSubscriptionTierInfo,
    createAccountsManager
  } = require('../lib/meter-accounts');

  assert.deepEqual(normalizeSubscriptionTierInfo('g1-ultra-tier'), { tierCode: 'ULTRA', tierName: 'Google AI Ultra', rawTier: 'g1-ultra-tier' });
  assert.deepEqual(normalizeSubscriptionTierInfo('g1-pro-tier'), { tierCode: 'PRO', tierName: 'Google AI Pro', rawTier: 'g1-pro-tier' });
  assert.deepEqual(normalizeSubscriptionTierInfo('free-tier'), { tierCode: 'FREE', tierName: 'Free', rawTier: 'free-tier' });

  const makeResp = (status, bodyObj) => ({
    status,
    ok: status >= 200 && status < 300,
    text: async () => JSON.stringify(bodyObj),
    json: async () => bodyObj
  });

  const requestedUrls = [];
  const res = await fetchAccountQuotaViaCloudCode('test-access-token', {
    fetch: async (url) => {
      requestedUrls.push(String(url));
      if (String(url).includes('loadCodeAssist')) {
        return makeResp(200, {
          cloudaicompanionProject: 'proj-test-1',
          paidTier: { id: 'g1-pro-tier' }
        });
      }
      if (String(url).includes('daily-cloudcode-pa.googleapis.com')) {
        return makeResp(503, { error: { message: 'daily unavailable' } });
      }
      if (String(url).includes('daily-cloudcode-pa.sandbox.googleapis.com') && String(url).includes('fetchAvailableModels')) {
        return makeResp(200, {
          agentModelSorts: [
            { groups: [{ modelIds: ['MODEL_PLACEHOLDER_M37', 'MODEL_CLAUDE_5_5_SONNET', 'MODEL_GEMINI_4_ARGON'] }] }
          ],
          models: {
            MODEL_PLACEHOLDER_M37: {
              displayName: 'Gemini 4 Pro',
              model: 'MODEL_PLACEHOLDER_M37',
              quotaInfo: { remainingFraction: 0.78, resetTime: '2026-11-28T06:00:00Z' }
            },
            MODEL_CLAUDE_5_5_SONNET: {
              displayName: 'Claude 5.5 Sonnet',
              model: 'MODEL_CLAUDE_5_5_SONNET',
              quotaInfo: { remainingFraction: 0.55, resetTime: '2026-11-28T07:30:00Z' }
            },
            MODEL_GEMINI_4_ARGON: {
              displayName: 'Gemini 4 Argon',
              model: 'MODEL_GEMINI_4_ARGON',
              quotaInfo: { remainingFraction: 0.90, resetTime: '2026-12-03T00:00:00Z' }
            }
          }
        });
      }
      if (String(url).includes('daily-cloudcode-pa.sandbox.googleapis.com') && String(url).includes('retrieveUserQuotaSummary')) {
        return makeResp(200, {
          groups: [
            {
              displayName: 'Gemini',
              buckets: [
                { bucketId: 'gemini_5h', remainingFraction: 0.78, resetTime: '2026-11-28T06:00:00Z', windowDurationSeconds: 18000 },
                { bucketId: 'gemini_7d', remainingFraction: 0.66, resetTime: '2026-12-02T00:00:00Z', windowDurationSeconds: 604800 }
              ]
            },
            {
              displayName: 'Claude / GPT',
              buckets: [
                { bucketId: 'claude_5h', remainingFraction: 0.55, resetTime: '2026-11-28T07:30:00Z', windowDurationSeconds: 18000 },
                { bucketId: 'claude_7d', remainingFraction: 0.42, resetTime: '2026-12-01T00:00:00Z', windowDurationSeconds: 604800 }
              ]
            },
            {
              displayName: 'Gemini 4 Argon',
              buckets: [
                { bucketId: 'gemini_argon_7d', remainingFraction: 0.90, resetTime: '2026-12-03T00:00:00Z', windowDurationSeconds: 604800 }
              ]
            }
          ]
        });
      }
      return makeResp(404, {});
    }
  });

  assert.ok(res && res.snapshot, '必须返回有效 snapshot');
  assert.equal(res.tierCode, 'PRO');
  assert.equal(res.tierName, 'Google AI Pro');
  assert.equal(requestedUrls.some((u) => /^https:\/\/cloudcode-pa\.googleapis\.com\//.test(u) && (u.includes('fetchAvailableModels') || u.includes('retrieveUserQuotaSummary'))), false, '严禁将配额拉取回退至 Prod 端点');
  const poolKeys = (res.snapshot?.pools || []).map((p) => p.poolKey);
  assert.ok(poolKeys.includes('shared_gemini_main'), '必须解析出 Gemini 主池');
  assert.ok(poolKeys.includes('shared_3p_pool'), '必须解析出 Claude / GPT 池');
  assert.ok(poolKeys.includes('shared_gemini_argon'), '必须保留 Gemini 4 Argon 独立高阶池');
  const gPool = res.snapshot.pools.find((p) => p.poolKey === 'shared_gemini_main');
  assert.equal(gPool.buckets[0].resetTime, '2026-11-28T06:00:00Z', 'bucket 必须同时输出 resetTime 与 resetTimeIso');
  assert.equal(gPool.buckets[0].resetTimeIso, '2026-11-28T06:00:00Z');

  const resNo3p = await fetchAccountQuotaViaCloudCode('test-no-3p', {
    fetch: async (url) => {
      if (String(url).includes('loadCodeAssist')) {
        return makeResp(200, { cloudaicompanionProject: 'proj-free', currentTier: { id: 'free-tier' } });
      }
      if (String(url).includes('fetchAvailableModels')) {
        return makeResp(200, {
          models: {
            MODEL_PLACEHOLDER_M37: { displayName: 'Gemini 4 Pro', quotaInfo: { remainingFraction: 0.4, resetTime: '2026-11-28T05:00:00Z' } }
          }
        });
      }
      if (String(url).includes('retrieveUserQuotaSummary')) {
        return makeResp(200, {
          groups: [
            { displayName: 'Gemini', buckets: [{ bucketId: 'gemini_5h', remainingFraction: 0.4, resetTime: '2026-11-28T05:00:00Z', windowDurationSeconds: 18000 }] },
            { displayName: 'Claude / GPT', buckets: [{ bucketId: 'claude_5h', remainingFraction: 1.0, windowDurationSeconds: 18000 }] }
          ]
        });
      }
      return makeResp(404, {});
    }
  });
  assert.ok(resNo3p && resNo3p.snapshot);
  assert.equal(resNo3p.tierCode, 'FREE');
  assert.equal((resNo3p.snapshot?.pools || []).some((p) => p.poolKey === 'shared_3p_pool'), false, '无 3P 模型权限时必须隔离虚假 3P 组');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-tools-import-'));
  const toolsDir = path.join(tmpDir, '.antigravity_tools');
  const toolsAccountsDir = path.join(toolsDir, 'accounts');
  fs.mkdirSync(toolsAccountsDir, { recursive: true });
  fs.writeFileSync(path.join(toolsDir, 'accounts.json'), JSON.stringify({
    accounts: [{ id: 't1', email: 'tools.user@gmail.com', name: 'Tools User', last_used: 1764200000 }]
  }));
  fs.writeFileSync(path.join(toolsAccountsDir, 't1.json'), JSON.stringify({
    id: 't1',
    email: 'tools.user@gmail.com',
    name: 'Tools User',
    last_used: 1764200000,
    token: { refresh_token: '1//tools-refresh-token', access_token: 'ya29.tools' },
    quota: {
      subscription_tier: 'g1-ultra-tier',
      last_updated: 1764200500,
      quota_groups: [
        {
          display_name: 'Gemini',
          buckets: [
            { bucket_id: 'g5h', window: '5h', remaining_fraction: 0.82, reset_time: '2026-11-28T09:00:00Z' },
            { bucket_id: 'g7d', window: 'weekly', remaining_fraction: 0.74, reset_time: '2026-12-03T09:00:00Z' }
          ]
        },
        {
          display_name: 'Claude / GPT',
          buckets: [
            { bucket_id: 'c5h', window: '5h', remaining_fraction: 0.61, reset_time: '2026-11-28T10:00:00Z' },
            { bucket_id: 'c7d', window: 'weekly', remaining_fraction: 0.50, reset_time: '2026-12-02T10:00:00Z' }
          ]
        },
        {
          display_name: 'Gemini 4 Argon',
          buckets: [
            { bucket_id: 'a7d', window: 'weekly', remaining_fraction: 0.95, reset_time: '2026-12-04T00:00:00Z' }
          ]
        }
      ]
    }
  }));

  try {
    const mgr = createAccountsManager({
      stateDir: path.join(tmpDir, 'store'),
      homeDir: tmpDir
    });
    const imp = mgr.importFromAntigravityTools();
    assert.equal(imp.ok, true);
    assert.equal(imp.credentialsImported, true, 'Tools 导入必须恢复真实 OAuth 凭据导入');
    assert.equal(imp.importedCount, 1);
    const ov = mgr.getOverviewState();
    const acc = ov.accounts.find((a) => a.email === 'tools.user@gmail.com');
    assert.ok(acc);
    assert.equal(acc.hasRefreshToken, true, 'Tools 导入账号必须保留可刷新/可切换的 refreshToken 凭据');
    assert.equal(acc.tierCode, 'ULTRA');
    assert.equal(acc.tierName, 'Google AI Ultra');
    assert.equal(acc.lastUsedAtMs, 1764200000 * 1000);
    assert.ok(acc.quotaSnapshot && acc.quotaSnapshot.pools.length === 3, '导入 Tools 账号必须同步保留 3 个本地配额池');
    assert.equal(acc.quotaSnapshot.pools[0].buckets[0].remainingFraction, 0.82);
    assert.equal(acc.quotaSnapshot.pools[0].buckets[1].remainingFraction, 0.74);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  const i18nSrc = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/i18n.js'), 'utf8');
  const i18nVm = require('node:vm');
  const i18nCtx = {};
  i18nVm.runInNewContext(i18nSrc + '\n;this.__dict = typeof PANEL_I18N !== "undefined" ? PANEL_I18N : null;', i18nCtx);
  const i18nDict = i18nCtx.__dict;
  assert.ok(i18nDict && typeof i18nDict === 'object', '必须加载完整三语词典');
  const newKeys = [
    'accountsPage.btnImportTools',
    'accountsPage.poolGemini5h',
    'accountsPage.poolGeminiWeekly',
    'accountsPage.poolClaude5h',
    'accountsPage.poolClaudeWeekly',
    'accountsPage.poolArgonWeekly',
    'accountsPage.poolCarbonWeekly',
    'accountsPage.weeklyShort',
    'accountsPage.refreshing',
    'accountsPage.refreshDone',
    'accountsPage.confirmSwitchBody',
    'accountsPage.confirmRemoveBody',
    'accountsPage.confirmRemoveActiveBody',
    'accountsPage.confirmRemoveBtn',
    'accountsPage.confirmSwitchBtn',
    'accountsPage.cancelBtn',
    'accountsPage.revealEmailHint',
    'accountsPage.noRefreshCredHint',
    'sidebarAccount.refreshActive',
    'sidebarAccount.refreshing',
    'sidebarAccount.refreshDone'
  ];
  for (const k of newKeys) {
    const entry = i18nDict[k];
    assert.ok(entry && typeof entry === 'object', `新增词条 ${k} 必须存在于 PANEL_I18N`);
    for (const lang of ['zh-CN', 'zh-TW', 'en']) {
      const val = entry[lang];
      assert.equal(typeof val, 'string', `新增词条 ${k} 在 ${lang} 中必须存在`);
      assert.ok(val.length > 0, `新增词条 ${k} 在 ${lang} 中不得为空`);
      assert.doesNotMatch(val, /[（）()]/, `新增词条 ${k} (${lang}) 不得包含任何中英文括号: ${val}`);
    }
  }
});

test('真实切号/OAuth取消/Cockpit Tools全格式导入/非活跃账号CloudCode刷新与IPC去拦截', async (t) => {
  const crypto = require('crypto');
  const tmpDir = makeTempDir();
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-main.js'), 'utf8');
  const liveHostSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'live-host.js'), 'utf8');
  assert.match(mainSrc, /collector\.fetchQuotaSnapshotFromHost\(/, 'meter-main.js 必须通过 collector.fetchQuotaSnapshotFromHost 调用，消除 ReferenceError');
  assert.doesNotMatch(mainSrc, /fetchActiveHostSnapshot:\s*async\s*\([^)]*\)\s*=>\s*fetchQuotaSnapshotFromHost\(/, 'meter-main.js 不得裸调用未导入的 fetchQuotaSnapshotFromHost');
  for (const forbidden of ['productionOfficialHostOnly: true', 'allowCredentialWrite: false', 'allowPluginOAuth: false', 'allowCrossToolImport: false', 'hostOnlyBoundary: true']) {
    assert.equal(mainSrc.includes(forbidden), false, `meter-main.js 不得残留拦截项: ${forbidden}`);
    assert.equal(liveHostSrc.includes(forbidden), false, `live-host.js 不得残留拦截项: ${forbidden}`);
  }
  assert.equal(mainSrc.includes('const productionAlertOnly = options?.allowDispatchForOfflineTest !== true'), false, 'meter-main.js 不得残留 productionAlertOnly 拦截');
  assert.equal(liveHostSrc.includes('productionAlertOnly: request?.allowDispatchForOfflineTest !== true'), false, 'live-host.js 不得残留 productionAlertOnly 拦截');

  const credStore = makeMockCredStore();
  const futureExp = new Date(Date.now() + 3600000).toISOString();
  const mgr = accountsMod.createAccountsManager({
    stateDir: path.join(tmpDir, 'state-pr96'),
    homeDir: tmpDir,
    ignoreEnvToolsDir: true,
    credentialStore: credStore,
    getHostUserStatus: async () => ({ email: 'alpha@example.com' }),
    restartLanguageServers: async () => ({ ok: true })
  });
  mgr.addAccountWithCredential({ email: 'alpha@example.com', accessToken: 'tA', refreshToken: 'rA', expiresAt: futureExp });
  mgr.addAccountWithCredential({ email: 'beta@example.com', accessToken: 'tB', refreshToken: 'rB', expiresAt: futureExp });
  const swRes = await accountsMod.dispatchAccountsAction(mgr, {
    action: 'switch',
    email: 'beta@example.com',
    verifyTimeoutMs: 40
  }, { allowManualRestartPending: true });
  assert.equal(swRes.officialManualSwitchRequired, undefined, 'dispatchAccountsAction switch 不得再被 official_host_switch_required 拦截');
  assert.equal(swRes.verifiedEffective, false);
  assert.equal(swRes.rolledBack, false, 'PR #96 手动切号验证超时应保留已写入凭据不回滚');
  assert.equal(swRes.pendingRestart, true, 'PR #96 必须返回 pendingRestart: true');
  assert.equal(credStore.getApplied()?.email, 'beta@example.com', '系统凭据应保持为目标账号 beta@example.com');

  const mockCloudFetch = async (url) => {
    const u = String(url || '');
    const makeResp = (status, body) => ({
      ok: status >= 200 && status < 300,
      status,
      json: async () => body,
      text: async () => JSON.stringify(body)
    });
    if (u.includes('loadCodeAssist')) {
      return makeResp(200, { cloudaicompanionProject: 'proj-beta', currentTier: { id: 'g1-ultra-tier', name: 'Google AI Ultra' } });
    }
    if (u.includes('fetchAvailableModels')) {
      return makeResp(200, {
        models: {
          'gemini-3-pro-high': {
            displayName: 'Gemini 3 Pro (High)',
            quotaInfo: { remainingFraction: 0.84, resetTime: '2026-11-28T05:00:00Z' }
          },
          'claude-sonnet-4-5': {
            displayName: 'Claude Sonnet 4.5',
            quotaInfo: { remainingFraction: 0.62, resetTime: '2026-11-28T06:00:00Z' }
          },
          'gemini-4-argon': {
            displayName: 'Gemini 4 Argon',
            quotaInfo: { remainingFraction: 0.91, resetTime: '2026-12-03T00:00:00Z' }
          }
        }
      });
    }
    return makeResp(404, {});
  };
  const mgrRefresh = accountsMod.createAccountsManager({
    stateDir: path.join(tmpDir, 'state-refresh'),
    homeDir: tmpDir,
    ignoreEnvToolsDir: true,
    directBackupAccountQuotaQueryEnabled: true,
    fetch: mockCloudFetch
  });
  mgrRefresh.addAccountWithCredential({ email: 'active@example.com', accessToken: 't1', refreshToken: 'r1', expiresAt: futureExp });
  mgrRefresh.addAccountWithCredential({ email: 'inactive@example.com', accessToken: 't2', refreshToken: 'r2', expiresAt: futureExp });
  const stRef = mgrRefresh.loadStore();
  stRef.activeAccountEmail = 'active@example.com';
  mgrRefresh.saveStore(stRef);

  const inactiveRef = await accountsMod.dispatchAccountsAction(mgrRefresh, {
    action: 'refresh_quota',
    email: 'inactive@example.com'
  });
  assert.equal(inactiveRef.ok, true, '非活跃账号手动刷新必须成功，不得再返回 cloudcode_direct_disabled');
  assert.notEqual(inactiveRef.reason, 'cloudcode_direct_disabled');
  const poolKeys = (inactiveRef.account?.quotaSnapshot?.pools || []).map((p) => p.poolKey);
  assert.ok(poolKeys.includes('shared_gemini_main'), '非活跃账号刷新必须返回 Gemini 池');
  assert.ok(poolKeys.includes('shared_3p_pool'), '非活跃账号刷新必须返回 Claude/GPT 池');
  assert.ok(poolKeys.includes('shared_gemini_argon'), '非活跃账号刷新必须返回 Argon 高阶池');

  const cockpitHome = path.join(tmpDir, 'cockpit-home');
  const cockpitRoot = path.join(cockpitHome, '.cockpit_tools');
  const cockpitAcctsDir = path.join(cockpitRoot, 'accounts');
  fs.mkdirSync(cockpitAcctsDir, { recursive: true });

  const encGcm = (keyBuf, obj) => {
    const nonce = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', keyBuf, nonce);
    const enc = Buffer.concat([cipher.update(JSON.stringify(obj), 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return { nonce: nonce.toString('base64'), ciphertext: Buffer.concat([enc, tag]).toString('base64') };
  };

  const storageKey = crypto.randomBytes(32);
  const tokenKey = crypto.randomBytes(32);
  fs.writeFileSync(path.join(cockpitRoot, 'secure-account-storage.key'), storageKey.toString('base64'), 'utf8');
  fs.writeFileSync(path.join(cockpitRoot, 'account-token.key'), tokenKey.toString('base64'), 'utf8');

  fs.writeFileSync(path.join(cockpitAcctsDir, 'antigravity_0001.json'), JSON.stringify({
    id: 'antigravity_0001',
    email: 'plain@cockpit.test',
    name: 'Plain User',
    token: { refresh_token: '1//rt-plain', access_token: 'ya29.plain', expiry_timestamp: 1790000000 }
  }));
  const tokEnc = encGcm(tokenKey, { refresh_token: '1//rt-field', access_token: 'ya29.field', oauth_client_key: 'antigravity_default' });
  fs.writeFileSync(path.join(cockpitAcctsDir, 'antigravity_0002.json'), JSON.stringify({
    id: 'antigravity_0002',
    email: 'field@cockpit.test',
    name: 'Field Enc User',
    token_encrypted: { version: 1, nonce: tokEnc.nonce, ciphertext: tokEnc.ciphertext }
  }));
  const envEnc = encGcm(storageKey, {
    id: 'antigravity_0003',
    email: 'env@cockpit.test',
    name: 'Envelope User',
    token: { refresh_token: '1//rt-env', access_token: 'ya29.env', expiry_timestamp: 1790000500 }
  });
  fs.writeFileSync(path.join(cockpitAcctsDir, 'antigravity_0003.json'), JSON.stringify({
    version: 1,
    kind: 'antigravity',
    algorithm: 'AES-256-GCM',
    key_id: 'local-secure-account-storage-v1',
    nonce: envEnc.nonce,
    ciphertext: envEnc.ciphertext,
    encrypted_at: 1764200000
  }));
  fs.writeFileSync(path.join(cockpitAcctsDir, 'antigravity_badv.json'), JSON.stringify({
    version: 99,
    kind: 'antigravity',
    algorithm: 'AES-256-GCM',
    nonce: envEnc.nonce,
    ciphertext: envEnc.ciphertext
  }));

  fs.writeFileSync(path.join(cockpitRoot, 'accounts.json'), JSON.stringify({
    version: 1,
    accounts: [
      { id: 'antigravity_0001', email: 'plain@cockpit.test', name: 'Plain User' },
      { id: 'antigravity_0002', email: 'field@cockpit.test', name: 'Field Enc User' },
      { id: 'antigravity_0003', email: 'env@cockpit.test', name: 'Envelope User' },
      { id: 'antigravity_badv', email: 'badv@cockpit.test', name: 'Bad Version User' }
    ]
  }));

  const mgrCockpit = accountsMod.createAccountsManager({
    stateDir: path.join(tmpDir, 'state-cockpit'),
    homeDir: cockpitHome,
    ignoreEnvToolsDir: true
  });
  const preview = await accountsMod.dispatchAccountsAction(mgrCockpit, { action: 'preview_tools' });
  assert.equal(preview.ok, true);
  assert.equal(preview.available, true);
  assert.equal(preview.count, 4, '应预览到 Cockpit Tools 全部 4 条账号索引');

  const impCockpit = await accountsMod.dispatchAccountsAction(mgrCockpit, { action: 'import_tools' });
  assert.equal(impCockpit.ok, true);
  assert.equal(impCockpit.credentialsImported, true);
  assert.equal(impCockpit.credentialsImportedCount, 3, '明文、字段加密与整文件信封 3 个账号应全部解出真实凭据');
  assert.ok(Array.isArray(impCockpit.warnings) && impCockpit.warnings.length >= 1, '未知加密版本应产出可读降级告警');
  const ovCockpit = mgrCockpit.getOverviewState();
  for (const em of ['plain@cockpit.test', 'field@cockpit.test', 'env@cockpit.test']) {
    const rec = ovCockpit.accounts.find((a) => a.email === em);
    assert.ok(rec && rec.hasRefreshToken === true, `Cockpit Tools 账号 ${em} 必须具备真实 refreshToken`);
  }

  const backupRes = await accountsMod.dispatchAccountsAction(mgrCockpit, {
    action: 'import_cockpit_backup',
    data: {
      schema: 'cockpit-tools.data-transfer',
      version: 1,
      accounts: {
        platforms: {
          antigravity: {
            exported_data: [{ email: 'backup@cockpit.test', refresh_token: '1//rt-backup' }]
          }
        }
      }
    }
  });
  assert.equal(backupRes.ok, true);
  assert.equal(backupRes.importedCount, 1);
  assert.equal(mgrCockpit.getOverviewState().accounts.find((a) => a.email === 'backup@cockpit.test')?.hasRefreshToken, true);

  let openedAuthUrl = '';
  let resolveOpened = null;
  const openedPromise = new Promise((resolve) => { resolveOpened = resolve; });
  const oauthMgr = accountsMod.createAccountsManager({
    stateDir: path.join(tmpDir, 'state-oauth'),
    homeDir: tmpDir,
    ignoreEnvToolsDir: true,
    directBackupAccountQuotaQueryEnabled: true,
    oauthClientId: 'test-client-123.apps.googleusercontent.com',
    oauthClientSecret: 'GOCSPX-test-secret-123',
    openExternal: (u) => { openedAuthUrl = u; resolveOpened?.(u); }
  });
  const loginPromise = accountsMod.dispatchAccountsAction(oauthMgr, { action: 'oauth_login', timeoutMs: 5000 });
  await Promise.race([openedPromise, new Promise((r) => setTimeout(r, 2000))]);
  assert.ok(openedAuthUrl.startsWith('https://accounts.google.com/o/oauth2/auth?'), 'OAuth 登录必须生成并拉起授权 URL');
  const cancelRes = await accountsMod.dispatchAccountsAction(oauthMgr, { action: 'oauth_cancel' });
  assert.equal(cancelRes.ok, true);
  assert.equal(cancelRes.cancelled, true);
  const loginRes = await loginPromise;
  assert.equal(loginRes.cancelled, true, '取消 OAuth 后必须返回 cancelled: true 而非挂死超时');

  const mainIpcSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-main.js'), 'utf8');
  const actStart = mainIpcSrc.indexOf("ipcMain.handle('context-meter:accounts-action'");
  const actEnd = mainIpcSrc.indexOf("ipcMain.handle('context-meter:sync-pricing'", actStart);
  assert.ok(actStart > 0 && actEnd > actStart, '必须定位到 context-meter:accounts-action IPC 处理段');
  const actBlock = mainIpcSrc.slice(actStart, actEnd);
  assert.match(actBlock, /const\s+collector\s*=\s*require\('\.\/meter-collector'\)/, 'accounts-action 必须引入 collector，防止 collector/fetchQuotaSnapshotFromHost is not defined 崩溃');
  assert.match(actBlock, /collector\.fetchQuotaSnapshotFromHost\(/, 'accounts-action 必须通过 collector.fetchQuotaSnapshotFromHost 拉取宿主快照');
  assert.doesNotMatch(actBlock, /productionOfficialHostOnly|allowCredentialWrite:\s*false|allowPluginOAuth:\s*false|allowCrossToolImport:\s*false|hostOnlyBoundary:\s*true/, 'accounts-action 不得残留退化拦截标记');
  assert.doesNotMatch(actBlock, /showMessageBox/, '切号 IPC 不得弹原生白框 dialog.showMessageBox');
});

test('非活跃账号行内刷新闭环: 准确定向更新、明确数据来源与采集时间、失败保留旧快照并呈现真实原因与更新时间', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-inactive-inline-refresh-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const fetchedTokens = [];
  let failNext = false;
  const mockFetch = async (url, init = {}) => {
    const u = String(url);
    const authHeader = String(init?.headers?.Authorization || init?.headers?.authorization || '');
    fetchedTokens.push({ url: u, authHeader });
    if (failNext) {
      return {
        ok: false,
        status: 503,
        text: async () => 'service unavailable',
        json: async () => ({ error: { message: 'service unavailable' } })
      };
    }
    if (u.includes('loadCodeAssist')) {
      const body = {
        cloudaicompanionProject: 'proj-b-123',
        paidTier: { id: 'g1-pro-tier', name: 'Pro' }
      };
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify(body),
        json: async () => body
      };
    }
    if (u.includes('fetchAvailableModels')) {
      const body = {
        agentModelSorts: [{ groups: [{ modelIds: ['gemini-3.1-pro', 'claude-sonnet-4-5'] }] }],
        models: {
          'gemini-3.1-pro': {
            displayName: 'Gemini 3.1 Pro',
            quotaInfo: { remainingFraction: 0.84, resetTime: '2026-11-28T05:00:00Z' }
          },
          'claude-sonnet-4-5': {
            displayName: 'Claude Sonnet 4.5',
            quotaInfo: { remainingFraction: 0.62, resetTime: '2026-11-28T06:00:00Z' }
          }
        }
      };
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify(body),
        json: async () => body
      };
    }
    return { ok: false, status: 404, text: async () => 'not found', json: async () => ({}) };
  };

  const nowFutureIso = new Date(Date.now() + 3600 * 1000).toISOString();
  const seedStore = {
    version: 1,
    activeAccountEmail: 'active@example.com',
    accounts: {
      'active@example.com': {
        email: 'active@example.com',
        name: 'Active',
        source: 'oauth',
        credential: { accessToken: 'tok-active', refreshToken: 'rt-active', expiresAt: nowFutureIso },
        quotaSnapshot: { pools: [{ poolKey: 'gemini', remainingFraction: 0.91 }] },
        quotaSource: 'host_local_snapshot',
        lastQuotaUpdatedAtMs: 1700000001000
      },
      'b@example.com': {
        email: 'b@example.com',
        name: 'InactiveB',
        source: 'oauth',
        credential: { accessToken: 'tok-b', refreshToken: 'rt-b', expiresAt: nowFutureIso },
        quotaSnapshot: { pools: [{ poolKey: 'gemini', remainingFraction: 0.50 }] },
        lastQuotaUpdatedAtMs: 1700000002000
      },
      'c@example.com': {
        email: 'c@example.com',
        name: 'InactiveC',
        source: 'oauth',
        credential: { accessToken: 'tok-c', refreshToken: 'rt-c', expiresAt: nowFutureIso },
        quotaSnapshot: { pools: [{ poolKey: 'gemini', remainingFraction: 0.30 }] },
        lastQuotaUpdatedAtMs: 1700000003000
      }
    }
  };
  fs.writeFileSync(path.join(tmpDir, 'accounts_v1.json'), JSON.stringify(seedStore, null, 2), 'utf8');

  let hostFetchCalls = 0;
  const mgr = accountsMod.createAccountsManager({
    stateDir: tmpDir,
    directBackupAccountQuotaQueryEnabled: true,
    fetch: mockFetch,
    fetchActiveHostSnapshot: async () => {
      hostFetchCalls += 1;
      return { ok: true, snapshot: { pools: [] } };
    }
  });

  const okRes = await accountsMod.dispatchAccountsAction(
    mgr,
    { action: 'refresh_quota', email: 'b@example.com', force: true },
    {}
  );
  assert.equal(okRes.ok, true, `非活跃账号行内刷新应成功: ${okRes.error || ''}`);
  assert.equal(hostFetchCalls, 0, '非活跃账号行内刷新不得误调活跃宿主快照');
  assert.equal(fetchedTokens.length > 0, true);
  assert.equal(fetchedTokens.every((item) => item.authHeader === 'Bearer tok-b'), true, '仅应使用目标非活跃账号 b 的凭据发起查询');
  assert.equal(okRes.source, 'cloudcode_direct', '应返回明确数据来源 cloudcode_direct');
  assert.equal(okRes.targetHost, 'daily-cloudcode-pa.googleapis.com', '应返回实际命中的 CloudCode 主机来源');
  assert.equal(typeof okRes.fetchedAtMs, 'number', '应返回数值型采集时间 fetchedAtMs');
  assert.equal(okRes.fetchedAtMs, okRes.lastSuccessAtMs);
  assert.equal(okRes.account.quotaSource, 'cloudcode_direct');
  assert.equal(okRes.account.quotaTargetHost, 'daily-cloudcode-pa.googleapis.com');
  assert.equal(okRes.account.lastQuotaUpdatedAtMs, okRes.fetchedAtMs);

  const ovAfterOk = okRes.overview;
  const accA = ovAfterOk.accounts.find((a) => a.email === 'active@example.com');
  const accB = ovAfterOk.accounts.find((a) => a.email === 'b@example.com');
  const accC = ovAfterOk.accounts.find((a) => a.email === 'c@example.com');
  assert.equal(accA.lastQuotaUpdatedAtMs, 1700000001000, '活跃账号快照时间不应被误改');
  assert.equal(accC.lastQuotaUpdatedAtMs, 1700000003000, '另一非活跃账号 c 不应被误刷');
  assert.ok(Array.isArray(accB.quotaSnapshot?.pools) && accB.quotaSnapshot.pools.length >= 2, '目标账号 b 应更新多池配额');
  const savedSnapBeforeFail = JSON.stringify(accB.quotaSnapshot);
  const savedAtBeforeFail = accB.lastQuotaUpdatedAtMs;

  failNext = true;
  const failRes = await accountsMod.dispatchAccountsAction(
    mgr,
    { action: 'refresh_quota', email: 'b@example.com', force: true },
    {}
  );
  assert.equal(failRes.ok, false);
  assert.match(String(failRes.error || ''), /503/, '失败应暴露真实 HTTP 503 原因');
  assert.equal(failRes.lastSuccessAtMs, savedAtBeforeFail, '失败时 lastSuccessAtMs 必须保持原成功时间');
  assert.equal(failRes.account.lastQuotaUpdatedAtMs, savedAtBeforeFail, '失败时账号更新时间必须保持原成功时间');
  assert.equal(JSON.stringify(failRes.account.quotaSnapshot), savedSnapBeforeFail, '失败时必须完整保留已有快照');
  assert.match(String(failRes.account.lastQuotaError || ''), /503/, '账号记录必须持久化真实失败原因');

  const settingsUiSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'context-settings-ui.js'), 'utf8');
  assert.match(settingsUiSrc, /data-ac-stale-error/, '已有旧快照且刷新失败时必须渲染行内失败原因与更新时间提示条');
});

test('双入口单击真实切号闭环: 零二次确认、deferRestart 自动单次接续 restartHost、失败回滚保留当前账号并显示真实原因', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-direct-switch-chain-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const credStore = makeMockCredStore();
  const nowFutureIso = new Date(Date.now() + 3600 * 1000).toISOString();
  const seedStore = {
    version: 1,
    activeAccountEmail: 'a@example.com',
    accounts: {
      'a@example.com': {
        email: 'a@example.com',
        name: 'AcctA',
        source: 'oauth',
        credential: { accessToken: 'tok-a', refreshToken: 'rt-a', expiresAt: nowFutureIso }
      },
      'b@example.com': {
        email: 'b@example.com',
        name: 'AcctB',
        source: 'oauth',
        credential: { accessToken: 'tok-b', refreshToken: 'rt-b', expiresAt: nowFutureIso }
      }
    }
  };
  fs.writeFileSync(path.join(tmpDir, 'accounts_v1.json'), JSON.stringify(seedStore, null, 2), 'utf8');

  const mgr = accountsMod.createAccountsManager({ stateDir: tmpDir, credentialStore: credStore });

  credStore.setFailWrite(true);
  const failRes = await accountsMod.dispatchAccountsAction(
    mgr,
    { action: 'switch', email: 'b@example.com', deferRestart: true },
    {
      restartClient: undefined,
      requiresClientRestart: true,
      canAutoRestart: true,
      deferRestart: true,
      allowManualRestartPending: true
    }
  );
  assert.equal(failRes.ok, false);
  assert.equal(failRes.rolledBack, true, '写凭据失败必须自动回滚');
  assert.match(String(failRes.error || ''), /写入受阻/, '失败必须返回真实原因');
  assert.equal(credStore.getApplied().email, 'a@example.com', '失败时系统凭据必须保持原当前账号');
  assert.equal(failRes.overview.activeAccountEmail, 'a@example.com', '失败时活跃账号必须保持不变');
  assert.notEqual(failRes.restartPending, true, '失败不得进入待重启态');

  credStore.setFailWrite(false);
  const okRes = await accountsMod.dispatchAccountsAction(
    mgr,
    { action: 'switch', email: 'b@example.com', deferRestart: true },
    {
      restartClient: undefined,
      requiresClientRestart: true,
      canAutoRestart: true,
      deferRestart: true,
      allowManualRestartPending: true
    }
  );
  assert.equal(okRes.ok, true, `deferRestart 真实切号应成功: ${okRes.error || ''}`);
  assert.equal(okRes.restartPending, true);
  assert.equal(okRes.pendingRestart, true);
  assert.equal(okRes.canAutoRestart, true);
  assert.equal(okRes.manualRestartRequired, false);
  assert.equal(credStore.getApplied().email, 'b@example.com', '目标账号凭据必须已写入');

  const sidebarSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'sidebar-account.js'), 'utf8');
  const settingsUiSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'context-settings-ui.js'), 'utf8');
  const rendererMainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'main.js'), 'utf8');
  const hostMainSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-main.js'), 'utf8');

  assert.match(sidebarSrc, /void executeDirectSwitch\(acc\)/, '左下角账号菜单单击必须直接调用 executeDirectSwitch');
  assert.match(settingsUiSrc, /if \(op === 'switch'\)[\s\S]{0,600}cbs\.onAction\('switchAccount'/, '设置账号页单击切换必须直接触发 switchAccount 且无二次确认');
  const switchFnStart = rendererMainSrc.indexOf('async function triggerSmoothAccountSwitch(');
  const switchFnEnd = rendererMainSrc.indexOf('async function triggerNativeHostAddAccount(', switchFnStart);
  assert.ok(switchFnStart > 0 && switchFnEnd > switchFnStart);
  const switchFnBlock = rendererMainSrc.slice(switchFnStart, switchFnEnd);
  assert.match(switchFnBlock, /accountSwitchRestartTriggered\s*=\s*true/, '前端接续重启必须具备单次防重入标记');
  assert.match(switchFnBlock, /phase:\s*'restarting'/, '自动接续重启必须展示插件主题 restarting 进度浮层');
  assert.match(switchFnBlock, /await window\.contextMeterAPI\.restartHost\(\)/, 'deferRestart 后必须由前端自动接续调用 restartHost 而非要求用户二次点击');
  assert.match(hostMainSrc, /let hostRestartInFlight = false;[\s\S]{0,480}if \(useGlobalGuard && hostRestartInFlight\)/, '主进程 handleRestartHost 必须具备防重入单次保护');
});

test('添加账号 OAuth 登录闭环: 真实授权入列保当前活跃号、取消/失败零半成品、重复添加合并更新且前端取消绕过 busy 锁', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-oauth-add-chain-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const nowFutureIso = new Date(Date.now() + 3600 * 1000).toISOString();
  const seedStore = {
    version: 1,
    activeAccountEmail: 'active@example.com',
    accounts: {
      'active@example.com': {
        email: 'active@example.com',
        name: 'CurrentActive',
        source: 'oauth_login',
        credential: { accessToken: 'tok-active', refreshToken: 'rt-active', expiresAt: nowFutureIso }
      }
    }
  };
  fs.writeFileSync(path.join(tmpDir, 'accounts_v1.json'), JSON.stringify(seedStore, null, 2), 'utf8');

  let oauthMockMode = 'success';
  let userEmailToReturn = 'NewUser@Example.com';
  let userNameToReturn = 'New User V1';
  const mockFetch = async (url) => {
    const u = String(url);
    if (u.includes('oauth2.googleapis.com/token')) {
      if (oauthMockMode === 'token_fail') {
        return {
          ok: false,
          status: 400,
          text: async () => JSON.stringify({ error: 'invalid_grant', error_description: 'Bad Verification Code' }),
          json: async () => ({ error: 'invalid_grant', error_description: 'Bad Verification Code' })
        };
      }
      const body = { access_token: 'tok-new-oauth', refresh_token: 'rt-new-oauth', expires_in: 3600 };
      return { ok: true, status: 200, text: async () => JSON.stringify(body), json: async () => body };
    }
    if (u.includes('userinfo')) {
      const body = { email: userEmailToReturn, name: userNameToReturn };
      return { ok: true, status: 200, text: async () => JSON.stringify(body), json: async () => body };
    }
    if (u.includes('loadCodeAssist')) {
      const body = { cloudaicompanionProject: 'proj-new-1', paidTier: { id: 'g1-pro-tier', name: 'Pro' } };
      return { ok: true, status: 200, text: async () => JSON.stringify(body), json: async () => body };
    }
    if (u.includes('fetchAvailableModels')) {
      const body = {
        agentModelSorts: [{ groups: [{ modelIds: ['gemini-3.1-pro'] }] }],
        models: {
          'gemini-3.1-pro': {
            displayName: 'Gemini 3.1 Pro',
            quotaInfo: { remainingFraction: 0.77, resetTime: '2026-11-28T05:00:00Z' }
          }
        }
      };
      return { ok: true, status: 200, text: async () => JSON.stringify(body), json: async () => body };
    }
    return { ok: false, status: 404, text: async () => 'not found', json: async () => ({}) };
  };

  const mgr = accountsMod.createAccountsManager({
    stateDir: tmpDir,
    directBackupAccountQuotaQueryEnabled: true,
    fetch: mockFetch,
    oauthClientId: 'test-client-id',
    oauthClientSecret: 'test-client-secret'
  });

  let cancelAuthUrl = '';
  const cancelPromise = accountsMod.dispatchAccountsAction(
    mgr,
    { action: 'oauth_login', timeoutMs: 8000 },
    {
      openExternal: (authUrl) => {
        cancelAuthUrl = authUrl;
        setTimeout(() => { void accountsMod.dispatchAccountsAction(mgr, { action: 'oauth_cancel' }, {}); }, 30);
      }
    }
  );
  const cancelRes = await cancelPromise;
  assert.ok(cancelAuthUrl.startsWith('https://accounts.google.com/'), '必须拉起真实 Google OAuth 授权地址');
  assert.equal(cancelRes.ok, false);
  assert.equal(cancelRes.cancelled, true);
  assert.equal(cancelRes.overview.accounts.length, 1, '取消授权绝不能留下半成品账号记录');
  assert.equal(cancelRes.overview.activeAccountEmail, 'active@example.com');

  const denyRes = await accountsMod.dispatchAccountsAction(
    mgr,
    { action: 'oauth_login', timeoutMs: 8000 },
    {
      openExternal: (authUrl) => {
        const parsed = new URL(authUrl);
        const redirectUri = parsed.searchParams.get('redirect_uri');
        const st = parsed.searchParams.get('state');
        http.get(`${redirectUri}?error=access_denied&state=${st}`, { agent: false }, (res) => res.resume()).on('error', () => { });
      }
    }
  );
  assert.equal(denyRes.ok, false);
  assert.match(String(denyRes.error || ''), /access_denied/);
  assert.equal(denyRes.overview.accounts.length, 1, '授权拒绝绝不能留下半成品记录');
  assert.equal(denyRes.overview.activeAccountEmail, 'active@example.com');

  oauthMockMode = 'token_fail';
  const tokFailRes = await accountsMod.dispatchAccountsAction(
    mgr,
    { action: 'oauth_login', timeoutMs: 8000 },
    {
      openExternal: (authUrl) => {
        const parsed = new URL(authUrl);
        const redirectUri = parsed.searchParams.get('redirect_uri');
        const st = parsed.searchParams.get('state');
        http.get(`${redirectUri}?code=bad-code&state=${st}`, { agent: false }, (res) => res.resume()).on('error', () => { });
      }
    }
  );
  assert.equal(tokFailRes.ok, false);
  assert.equal(tokFailRes.stage, 'token_exchange');
  assert.equal(tokFailRes.overview.accounts.length, 1, 'token 换取失败绝不能留下半成品记录');
  assert.equal(tokFailRes.overview.activeAccountEmail, 'active@example.com');

  oauthMockMode = 'success';
  userEmailToReturn = 'NewUser@Example.com';
  userNameToReturn = 'New User V1';
  const addRes = await accountsMod.dispatchAccountsAction(
    mgr,
    { action: 'oauth_login', timeoutMs: 8000 },
    {
      openExternal: (authUrl) => {
        const parsed = new URL(authUrl);
        const redirectUri = parsed.searchParams.get('redirect_uri');
        const st = parsed.searchParams.get('state');
        http.get(`${redirectUri}?code=ok-code-1&state=${st}`, { agent: false }, (res) => res.resume()).on('error', () => { });
      }
    }
  );
  assert.equal(addRes.ok, true, `OAuth 添加账号应成功: ${addRes.error || ''}`);
  assert.equal(addRes.updatedExisting, false);
  assert.equal(addRes.account.email, 'newuser@example.com');
  assert.equal(addRes.account.isActive, false, '新增账号不应篡改当前活跃态');
  assert.ok(Array.isArray(addRes.account.quotaSnapshot?.pools) && addRes.account.quotaSnapshot.pools.length >= 1, '大小写邮箱归一化后应携带初始配额快照');
  assert.equal(addRes.overview.accounts.length, 2, '账号列表必须立即包含新增账号');
  assert.equal(addRes.overview.activeAccountEmail, 'active@example.com', '当前活跃账号必须保持原样');

  userNameToReturn = 'New User V2';
  const dupRes = await accountsMod.dispatchAccountsAction(
    mgr,
    { action: 'oauth_login', timeoutMs: 8000 },
    {
      openExternal: (authUrl) => {
        const parsed = new URL(authUrl);
        const redirectUri = parsed.searchParams.get('redirect_uri');
        const st = parsed.searchParams.get('state');
        http.get(`${redirectUri}?code=ok-code-2&state=${st}`, { agent: false }, (res) => res.resume()).on('error', () => { });
      }
    }
  );
  assert.equal(dupRes.ok, true);
  assert.equal(dupRes.updatedExisting, true, '重复添加应标记为更新已有记录');
  assert.equal(dupRes.account.name, 'New User V2');
  assert.equal(dupRes.overview.accounts.length, 2, '重复添加不得产生重复条目');
  assert.equal(dupRes.overview.activeAccountEmail, 'active@example.com', '重复添加不得篡改当前活跃账号');

  const rendererMainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'main.js'), 'utf8');
  assert.match(rendererMainSrc, /onAddAccount:\s*\(\)\s*=>\s*triggerOAuthAddAccount\(\{\s*source:\s*'sidebar'\s*\}\)/);
  assert.match(rendererMainSrc, /actionName === 'addAccount'[\s\S]{0,120}triggerOAuthAddAccount\(\{\s*source:\s*'accountsPage'\s*\}\)/);
  assert.match(rendererMainSrc, /async function performAccountAction\(action, extraPayload = \{\}\) \{\s*if \(action === 'oauth_cancel'\)/, 'oauth_cancel 必须绕过 accountsUiState.busy 门禁以立即取消挂起授权');
});

test('导入 Tools 全链路闭环: 有效导入即刻入列、重复去重、保原活跃号及缺失/损坏/部分无效明确反馈并保留已有账号', async (t) => {
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-tools-import-home-'));
  const tmpState = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-tools-import-state-'));
  t.after(() => {
    fs.rmSync(tmpHome, { recursive: true, force: true });
    fs.rmSync(tmpState, { recursive: true, force: true });
  });

  const nowFutureIso = new Date(Date.now() + 3600 * 1000).toISOString();
  fs.writeFileSync(path.join(tmpState, 'accounts_v1.json'), JSON.stringify({
    version: 1,
    activeAccountEmail: 'active@example.com',
    accounts: {
      'active@example.com': {
        email: 'active@example.com',
        name: 'KeepActive',
        source: 'oauth_login',
        credential: { accessToken: 'tok-active', refreshToken: 'rt-active', expiresAt: nowFutureIso }
      }
    }
  }, null, 2), 'utf8');

  const mgr = accountsMod.createAccountsManager({ stateDir: tmpState, homeDir: tmpHome });

  const missingRes = await accountsMod.dispatchAccountsAction(mgr, { action: 'import_tools' }, {});
  assert.equal(missingRes.ok, false);
  assert.match(String(missingRes.error || ''), /未发现/);
  assert.equal(missingRes.overview.accounts.length, 1);
  assert.equal(missingRes.overview.activeAccountEmail, 'active@example.com');

  const toolsDir = path.join(tmpHome, '.antigravity_tools');
  fs.mkdirSync(path.join(toolsDir, 'accounts'), { recursive: true });
  fs.writeFileSync(path.join(toolsDir, 'accounts.json'), '{broken json', 'utf8');
  const corruptRes = await accountsMod.dispatchAccountsAction(mgr, { action: 'import_tools' }, {});
  assert.equal(corruptRes.ok, false);
  assert.match(String(corruptRes.error || ''), /accounts\.json 已损坏/);
  assert.equal(corruptRes.overview.accounts.length, 1);
  assert.equal(corruptRes.overview.activeAccountEmail, 'active@example.com');

  fs.writeFileSync(path.join(toolsDir, 'accounts.json'), JSON.stringify({
    accounts: [
      { id: 't-valid-1', email: 'ToolsUser@Example.com', name: 'Tools Valid' },
      { id: 't-valid-dup', email: 'toolsuser@example.com', name: 'Tools Dup' },
      { id: 't-bad-no-email', email: '', name: 'NoEmail' },
      { id: 't-bad-detail', email: 'broken-detail@example.com', name: 'Broken Detail' }
    ]
  }, null, 2), 'utf8');
  fs.writeFileSync(path.join(toolsDir, 'accounts', 't-valid-1.json'), JSON.stringify({
    email: 'ToolsUser@Example.com',
    name: 'Tools Valid Detail',
    token: { refresh_token: 'rt-tools-1', access_token: 'at-tools-1', expiry: nowFutureIso }
  }, null, 2), 'utf8');
  fs.writeFileSync(path.join(toolsDir, 'accounts', 't-bad-detail.json'), '{corrupt-detail', 'utf8');

  const partialRes = await accountsMod.dispatchAccountsAction(mgr, { action: 'import_tools' }, {});
  assert.equal(partialRes.ok, true);
  assert.equal(partialRes.partial, true);
  assert.equal(partialRes.importedCount, 2, '有效账号与有邮箱记录应导入且重复邮箱自动去重');
  assert.equal(partialRes.credentialsImportedCount, 1);
  assert.equal(partialRes.invalidCount, 1, '缺少有效邮箱的记录必须计入 invalidCount');
  assert.ok(partialRes.warnings.length >= 2, '应收集无邮箱与损坏详情文件两条具体告警');
  assert.match(String(partialRes.message || ''), /另有 \d+ 条异常\/无效记录/, '返回文案必须向用户明示异常/无效记录');
  assert.equal(partialRes.overview.accounts.length, 3, '列表应立即包含原活跃号 + 2 个去重后的新增号');
  assert.equal(partialRes.overview.activeAccountEmail, 'active@example.com', '导入 Tools 绝不得改变当前活跃账号');

  const repeatRes = await accountsMod.dispatchAccountsAction(mgr, { action: 'import_tools' }, {});
  assert.equal(repeatRes.ok, true);
  assert.equal(repeatRes.overview.accounts.length, 3, '重复导入同一邮箱绝不得产生重复条目');
  assert.equal(repeatRes.overview.activeAccountEmail, 'active@example.com');

  const settingsUiSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'context-settings-ui.js'), 'utf8');
  const rendererMainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'main.js'), 'utf8');
  assert.match(settingsUiSrc, /id="ag-ac-btn-import-tools"[\s\S]{0,120}data-ag-ac-action="importTools"/);
  assert.match(settingsUiSrc, /btnTools\.hidden\s*=\s*!data\.toolsAvailable;/, '导入 Tools 按钮必须随 toolsAvailable 真实显示而非硬编码隐藏');
  assert.match(rendererMainSrc, /actionName === 'importTools'[\s\S]{0,160}performAccountAction\('import_tools'\)/);
});

function capModel(productLabel, extra = {}) {
  return {
    productLabel,
    productKey: String(productLabel).toLowerCase().replace(/\s+/g, '-'),
    modelIds: [],
    aliases: [],
    noPermission: false,
    ...extra
  };
}

function capPool(poolKey, title, models, extra = {}) {
  return { poolKey, title, noPermission: false, models, ...extra };
}

test('账号能力标签：已下线 Argon 不再显示（残留 Argon 池 + ULTRA 档位都不追加）', () => {
  const snapshot = {
    pools: [
      capPool('shared_gemini_main', 'Gemini', [
        capModel('Gemini 4 Neon'),
        capModel('Gemini 4 Hydrogen (High)')
      ]),
      capPool('shared_3p_pool', 'Claude / GPT', [
        capModel('Claude 5.5 Sonnet'),
        capModel('GPT-OSS 120B')
      ]),
      capPool('shared_gemini_argon', 'Gemini 4 Argon', [capModel('Gemini 4 Argon')])
    ]
  };
  const proTags = accountsMod.deriveAccountCapabilities(snapshot, 'PRO');
  assert.deepEqual(proTags, ['Gemini 4 Neon', 'Claude 5.5', 'GPT-120B', 'Gemini 4 Hydrogen'], `Pro 标签必须来自实际解锁模型: ${JSON.stringify(proTags)}`);
  assert.ok(!proTags.some(tag => /argon/i.test(tag)), `已下线 Argon 不得出现在能力标签: ${JSON.stringify(proTags)}`);

  const ultraTags = accountsMod.deriveAccountCapabilities(snapshot, 'ULTRA');
  assert.deepEqual(ultraTags, proTags, `ULTRA 档位不得硬编码追加 Argon: ${JSON.stringify(ultraTags)}`);

  const onlyArgon = accountsMod.deriveAccountCapabilities({
    pools: [capPool('shared_gemini_argon', 'Gemini 4 Argon', [capModel('Gemini 4 Argon')])]
  }, 'ULTRA');
  assert.deepEqual(onlyArgon, [], `仅有残留 Argon 池时必须为空: ${JSON.stringify(onlyArgon)}`);
});

test('账号能力标签：按实际解锁模型动态生成，无权限/未解锁模型不计入，空快照返回空', () => {
  const geminiOnly = accountsMod.deriveAccountCapabilities({
    pools: [capPool('shared_gemini_main', 'Gemini', [capModel('Gemini 4 Neon'), capModel('Gemini 4 Carbon')])]
  }, 'PRO');
  assert.deepEqual(geminiOnly, ['Gemini 4 Neon', 'Gemini 4 Carbon']);

  const denied = accountsMod.deriveAccountCapabilities({
    pools: [
      capPool('shared_gemini_main', 'Gemini', [capModel('Gemini 4 Neon'), capModel('Gemini 4 Carbon', { noPermission: true })]),
      capPool('shared_3p_pool', 'Claude / GPT', [capModel('Claude 5.5', { noPermission: true }), capModel('GPT-OSS 120B', { noPermission: true })], { noPermission: true })
    ]
  }, 'PRO');
  assert.deepEqual(denied, ['Gemini 4 Neon'], `无权限模型不得计为解锁: ${JSON.stringify(denied)}`);

  assert.deepEqual(accountsMod.deriveAccountCapabilities(null, 'ULTRA'), []);
  assert.deepEqual(accountsMod.deriveAccountCapabilities({ pools: [] }, 'ULTRA'), []);

  assert.equal(accountsMod.resolveGeminiCapabilityTag('Gemini 4 Hydrogen (High)'), 'Gemini 4 Hydrogen');
  assert.equal(accountsMod.resolveGeminiCapabilityTag('Gemini Helium (XHigh)'), 'Gemini Helium');
  assert.equal(accountsMod.resolveGeminiCapabilityTag('Gemini 3.8 Flash'), null, '已在 Antigravity 下架的 3.8 Flash 不得解析出标签');
  assert.equal(accountsMod.resolveGeminiCapabilityTag('Gemini 4 Argon'), null, '已下线系列不得解析出任何标签');
  assert.ok(accountsMod.RETIRED_CAPABILITY_MODEL_RE.test('Gemini 4 Argon'));
  assert.ok(accountsMod.RETIRED_CAPABILITY_MODEL_RE.test('Gemini 3.8 Flash'));
});

test('旧缓存清理：历史 capabilities 里的 Argon 在加载时被剔除，保留其它真实标签', () => {
  const cleaned = accountsMod.sanitizeAccountCapabilities(['Argon', 'Claude 5.5', 'Gemini 4 Argon', 'Argon', '  ', null, 'GPT-120B', 'Claude 5.5']);
  assert.deepEqual(cleaned, ['Claude 5.5', 'GPT-120B'], `旧缓存必须剔除 Argon 并去重: ${JSON.stringify(cleaned)}`);
  assert.ok(cleaned.length <= accountsMod.CAPABILITY_MAX_TAGS);
  const accountsSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-accounts.js'), 'utf8');
  assert.match(accountsSrc, /const derivedCapabilities = deriveAccountCapabilities\(normSnap, tierInfo\.tierCode\);/);
  assert.match(accountsSrc, /sanitizeAccountCapabilities\(rec\.capabilities\)/);
  assert.ok(!/tierCode === 'ULTRA'\) addTag\('Argon'\)/.test(accountsSrc), '旧的 ULTRA 硬编码 Argon 分支必须彻底移除');
  assert.ok(!/hasArgon/.test(accountsSrc), '旧的 hasArgon 探测必须彻底移除');
});

test('渲染链路：账号卡片能力标签过滤已下线模型，无权限或无余量的池行不展示', () => {
  const uiSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'context-settings-ui.js'), 'utf8');
  assert.match(uiSrc, /\.filter\(function \(v\) \{ return v && !\/\\bargon\\b\/i\.test\(v\); \}\)/);
  assert.match(uiSrc, /if \(pl\.noPermission\) continue;/);
  assert.match(uiSrc, /if \(!hasAnyVal\) continue;/);
  assert.ok(RENDERER_SOURCE.includes('argon\\b/i.test(v)'), '构建产物必须包含能力标签 Argon 过滤');
});

test('完整回归: hub UA / 部分 401-403 不吞错 / 不完整快照 syncState!=fresh / quota 类 bucket 不标周配额 / 自动切号补查与当次可切前后端一致', async (t) => {
  const core = require('../lib/meter-core');
  const ctxSettingsUi = require('../src/renderer/context-settings-ui');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-task9-regression-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const nowMs = Date.UTC(2026, 11, 1, 13, 30, 0);
  const modelConfigsOnlyRes = {
    userStatus: {
      email: 'incomplete@example.com',
      cascadeModelConfigData: {
        clientModelConfigs: [
          {
            modelId: 'gemini-4-neon-high',
            label: 'Gemini 4 Neon (High)',
            modelOrAlias: { model: 'gemini-4-neon-high' },
            quotaInfo: { remainingFraction: 0.99, resetTime: new Date(nowMs + 3 * 3600000).toISOString() }
          }
        ]
      }
    }
  };
  const snapNoFetchedAt = core.buildModelQuotaSnapshot({
    userStatusRes: modelConfigsOnlyRes,
    quotaSummaryRes: {
      groups: [
        {
          displayName: 'Gemini Models',
          buckets: [
            { bucketId: 'gemini-5h', window: '5h', remainingFraction: 0.9, resetTime: new Date(nowMs + 4 * 3600000).toISOString() },
            { bucketId: 'gemini-weekly', window: 'weekly', remainingFraction: 0.8, resetTime: new Date(nowMs + 5 * 86400000).toISOString() }
          ]
        }
      ]
    },
    nowMs
  });
  assert.equal(snapNoFetchedAt.fetchedAtMs, null);
  assert.notEqual(snapNoFetchedAt.syncState, 'fresh', '缺少 fetchedAtMs 时 syncState 绝不能是 fresh');

  const snapModelConfigsOnly = core.buildModelQuotaSnapshot({
    userStatusRes: modelConfigsOnlyRes,
    quotaSummaryRes: null,
    fetchMeta: { fetchedAtMs: nowMs },
    nowMs
  });
  assert.notEqual(snapModelConfigsOnly.syncState, 'fresh', '缺少 quotaSummary 仅 model_configs_only 时 syncState 绝不能是 fresh');
  const gmOnlyPool = snapModelConfigsOnly.pools.find(p => p.poolKey === 'shared_gemini_main');
  assert.ok(gmOnlyPool && gmOnlyPool.buckets[0].windowKey === 'quota');
  assert.equal(gmOnlyPool.buckets[0].windowLabel, '额度（来源不完整）');

  const snapMissing5h = core.buildModelQuotaSnapshot({
    userStatusRes: modelConfigsOnlyRes,
    quotaSummaryRes: {
      groups: [
        {
          displayName: 'Gemini Models',
          buckets: [
            { bucketId: 'gemini-weekly', window: 'weekly', remainingFraction: 0.85, resetTime: new Date(nowMs + 6 * 86400000).toISOString() }
          ]
        }
      ]
    },
    fetchMeta: { fetchedAtMs: nowMs, requiredPoolKey: 'shared_gemini_main', requiredWindowKey: '5h' },
    nowMs
  });
  assert.notEqual(snapMissing5h.syncState, 'fresh', '缺少规则所需 5h 窗口时 syncState 绝不能是 fresh');

  const barsForQuotaBucket = ctxSettingsUi.buildAccountQuotaBarsSpec({
    quotaSnapshot: snapModelConfigsOnly
  }, {
    poolGemini5h: 'Gemini 5H',
    poolGeminiWeekly: 'Gemini 周配额',
    quotaIncompleteLabel: '额度（来源不完整）'
  });
  assert.equal(barsForQuotaBucket.length, 1);
  assert.equal(barsForQuotaBucket[0].label, '额度（来源不完整）', 'windowKey=quota 必须显示成"额度（来源不完整）"');
  assert.doesNotMatch(barsForQuotaBucket[0].label, /周配额/, 'windowKey=quota 绝不能显示成"周配额"');
  assert.equal(barsForQuotaBucket[0].isIncomplete, true, '来源不完整 bucket 必须标记 isIncomplete');
  assert.equal(barsForQuotaBucket[0].tone, 'muted', '来源不完整 bucket 必须标灰 (tone=muted)');

  let capturedSummaryUa = '';
  const okDualRes = await accountsMod.fetchAccountQuotaViaCloudCode('tok-ok', {
    email: 'pro@example.com',
    nowMs,
    fetch: async (url, init = {}) => {
      const u = String(url);
      if (u.includes('loadCodeAssist')) {
        return { ok: true, status: 200, text: async () => JSON.stringify({ cloudaicompanionProject: 'proj-1', paidTier: { id: 'g1-pro-tier' } }) };
      }
      if (u.includes('fetchAvailableModels')) {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({
            agentModelSorts: [{ groups: [{ modelIds: ['gemini-4-neon-high', 'claude-opus-5-5-low'] }] }],
            models: {
              'gemini-4-neon-high': { displayName: 'Gemini 4 Neon (High)', quotaInfo: { remainingFraction: 0.92, resetTime: new Date(nowMs + 4 * 3600000).toISOString() } },
              'claude-opus-5-5-low': { displayName: 'Claude Opus 5.5 (Low)', quotaInfo: { remainingFraction: 1, resetTime: new Date(nowMs + 4 * 3600000).toISOString() } }
            }
          })
        };
      }
      if (u.includes('retrieveUserQuotaSummary')) {
        capturedSummaryUa = String(init?.headers?.['User-Agent'] || '');
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({
            groups: [
              {
                displayName: 'Gemini Models',
                buckets: [
                  { bucketId: 'gemini-weekly', window: 'weekly', remainingFraction: 0.82, resetTime: new Date(nowMs + 6 * 86400000).toISOString() },
                  { bucketId: 'gemini-5h', window: '5h', remainingFraction: 0.92, resetTime: new Date(nowMs + 4 * 3600000).toISOString() }
                ]
              }
            ]
          })
        };
      }
      return { ok: false, status: 404, text: async () => 'not found' };
    }
  });
  const expectedHostVer = accountsMod.resolveAntigravityClientVersion().version;
  assert.match(capturedSummaryUa, /^antigravity\/hub\/\d+\.\d+\.\d+(?:[-+][^\s)]+)? \(os_type=.*; arch=.*\)$/, '必须发送官方 Antigravity hub User-Agent 格式');
  assert.ok(capturedSummaryUa.startsWith(`antigravity/hub/${expectedHostVer} (`), `User-Agent 版本必须与当前宿主版本一致 (expected=${expectedHostVer}, actual=${capturedSummaryUa})`);
  assert.equal(okDualRes.snapshot.fetchedAtMs, nowMs, 'cloudcode_direct 快照必须带有效 fetchedAtMs');
  assert.equal(okDualRes.snapshot.syncState, 'fresh', '完整 5h/weekly 且带 fetchedAtMs 时 syncState 为 fresh');
  const okGm = okDualRes.snapshot.pools.find(p => p.poolKey === 'shared_gemini_main');
  assert.deepEqual(okGm.buckets.map(b => `${b.windowKey}:${b.fractionSource}`).sort(), ['5h:fraction', 'weekly:fraction']);

  await assert.rejects(
    () => accountsMod.fetchAccountQuotaViaCloudCode('tok-expired', {
      email: 'expired@example.com',
      nowMs,
      fetch: async (url) => {
        const u = String(url);
        if (u.includes('loadCodeAssist')) {
          return { ok: true, status: 200, text: async () => JSON.stringify({ cloudaicompanionProject: 'proj-exp' }) };
        }
        if (u.includes('fetchAvailableModels')) {
          return { ok: true, status: 200, text: async () => JSON.stringify({ models: { 'gemini-4-neon-high': { displayName: 'Gemini 4 Neon', quotaInfo: { remainingFraction: 1 } } } }) };
        }
        if (u.includes('retrieveUserQuotaSummary')) {
          return { ok: false, status: 401, text: async () => JSON.stringify({ error: { code: 401, status: 'UNAUTHENTICATED' } }) };
        }
        return { ok: false, status: 404, text: async () => '' };
      }
    }),
    (err) => Boolean(err && err.isAuthInvalid === true && err.httpStatus === 401),
    'retrieveUserQuotaSummary 返回 401 时不得被 availRes=200 静默吞掉'
  );

  const futureIso = new Date(Math.max(Date.now(), nowMs) + 3600000).toISOString();
  const buildFullSnap = (rem5h, rem7d, tsMs = nowMs) => ({
    schemaVersion: 1,
    syncState: 'fresh',
    fetchedAtMs: tsMs,
    pools: [
      {
        poolKey: 'shared_gemini_main',
        sourceType: 'quota_summary_and_configs',
        remainingFraction: Math.min(rem5h, rem7d),
        buckets: [
          { bucketId: 'gemini-5h', windowKey: '5h', windowShort: '5h', fractionSource: 'fraction', remainingFraction: rem5h, resetTimeIso: new Date(tsMs + 3 * 3600000).toISOString() },
          { bucketId: 'gemini-weekly', windowKey: 'weekly', windowShort: '7d', fractionSource: 'fraction', remainingFraction: rem7d, resetTimeIso: new Date(tsMs + 6 * 86400000).toISOString() }
        ]
      }
    ]
  });
  const buildIncompleteSnap = (tsMs = nowMs) => ({
    schemaVersion: 1,
    syncState: 'incomplete',
    fetchedAtMs: tsMs,
    pools: [
      {
        poolKey: 'shared_gemini_main',
        sourceType: 'model_configs_only',
        remainingFraction: 0.98,
        buckets: [
          { bucketId: 'config-primary', windowKey: 'quota', windowShort: '', fractionSource: 'client_config', isIncompleteSource: true, remainingFraction: 0.98 }
        ]
      }
    ]
  });

  let backfillMode = 'still_missing';
  let backfillCalls = 0;
  let gateCalls = 0;
  const seedStore = {
    version: 1,
    activeAccountEmail: 'active@example.com',
    accounts: {
      'active@example.com': {
        email: 'active@example.com',
        credential: { accessToken: 't-a', refreshToken: 'r-a', expiresAt: futureIso },
        quotaSnapshot: buildFullSnap(0.10, 0.77, nowMs),
        lastQuotaUpdatedAtMs: nowMs
      },
      'cand-missing@example.com': {
        email: 'cand-missing@example.com',
        credential: { accessToken: 't-m', refreshToken: 'r-m', expiresAt: futureIso },
        quotaSnapshot: buildIncompleteSnap(nowMs),
        lastQuotaUpdatedAtMs: nowMs
      },
      'cand-reauth@example.com': {
        email: 'cand-reauth@example.com',
        credential: { accessToken: 't-r', refreshToken: 'r-r', expiresAt: futureIso },
        authInvalid: true,
        authError: 'invalid_grant',
        quotaSnapshot: buildFullSnap(0.95, 0.95, nowMs),
        lastQuotaUpdatedAtMs: nowMs
      }
    },
    autoSwitch: {
      enabled: true,
      metricMode: 'remaining_pct',
      poolKey: 'shared_gemini_main',
      windowKey: '5h',
      thresholdPct: 20,
      debounceSec: 15,
      cooldownSec: 180,
      waitUntilIdle: true,
      strategy: 'highest_quota',
      candidates: ['active@example.com', 'cand-missing@example.com', 'cand-reauth@example.com']
    },
    autoSwitchStatus: { state: 'watching' }
  };
  fs.writeFileSync(path.join(tmpDir, 'accounts_v1.json'), JSON.stringify(seedStore, null, 2), 'utf8');

  const switchedTo = [];
  const mgr = accountsMod.createAccountsManager({
    stateDir: tmpDir,
    directBackupAccountQuotaQueryEnabled: true,
    autoQuotaGate: async (info) => {
      gateCalls += 1;
      assert.equal(info.kind, 'candidate_backfill');
      return { allowed: true };
    },
    fetch: async (url) => {
      const u = String(url);
      if (u.includes('loadCodeAssist')) {
        return { ok: true, status: 200, text: async () => JSON.stringify({ cloudaicompanionProject: 'p-cand', paidTier: { id: 'g1-pro-tier' } }) };
      }
      if (u.includes('fetchAvailableModels')) {
        return { ok: true, status: 200, text: async () => JSON.stringify({ models: { 'gemini-4-neon-high': { displayName: 'Gemini 4 Neon', quotaInfo: { remainingFraction: 0.96 } } } }) };
      }
      if (u.includes('retrieveUserQuotaSummary')) {
        backfillCalls += 1;
        if (backfillMode === 'still_missing') {
          return { ok: true, status: 200, text: async () => JSON.stringify({ groups: [] }) };
        }
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({
            groups: [
              {
                displayName: 'Gemini Models',
                buckets: [
                  { bucketId: 'gemini-5h', window: '5h', remainingFraction: 0.96, resetTime: new Date(nowMs + 4 * 3600000).toISOString() },
                  { bucketId: 'gemini-weekly', window: 'weekly', remainingFraction: 0.91, resetTime: new Date(nowMs + 6 * 86400000).toISOString() }
                ]
              }
            ]
          })
        };
      }
      return { ok: false, status: 404, text: async () => '' };
    }
  });

  const ovBefore = mgr.getOverviewState();
  assert.equal(ovBefore.autoSwitchReadiness.switchableCount, 0, '候选缺 5H 或需重登时，overview 当次可切必须为 0');
  assert.deepEqual(ovBefore.autoSwitchReadiness.missingWindowEmails, ['cand-missing@example.com']);
  assert.deepEqual(ovBefore.autoSwitchReadiness.reauthEmails, ['cand-reauth@example.com']);

  const deb = await mgr.evaluateAutoSwitch({ activeEmail: 'active@example.com', activeSnapshot: buildFullSnap(0.10, 0.77, nowMs), syncState: 'fresh', nowMs });
  assert.equal(deb.action, 'pending_debounce');
  const blocked = await mgr.evaluateAutoSwitch({ activeEmail: 'active@example.com', activeSnapshot: buildFullSnap(0.10, 0.77, nowMs + 16000), syncState: 'fresh', nowMs: nowMs + 16000 });
  assert.equal(gateCalls, 1, '缺失 5H 窗口的候选补查必须经过统一 autoQuotaGate');
  assert.equal(backfillCalls, 1, '缺失 5H 窗口的候选必须补查 1 次');
  assert.equal(blocked.action, 'all_candidates_exhausted');
  assert.equal(blocked.reason, 'candidates_reauth_and_missing_window');
  assert.deepEqual(blocked.blockedMeta.reauthEmails, ['cand-reauth@example.com']);
  assert.deepEqual(blocked.blockedMeta.missingWindowEmails, ['cand-missing@example.com']);
  assert.equal(blocked.blockedMeta.eligibleCount, 0);
  const ovAfterBlocked = mgr.getOverviewState();
  assert.equal(ovAfterBlocked.autoSwitchReadiness.switchableCount, 0, '受阻后页面当次可切与后台判定保持 0 一致');

  backfillMode = 'full_5h';
  const switched = await mgr.evaluateAutoSwitch({
    activeEmail: 'active@example.com',
    activeSnapshot: buildFullSnap(0.10, 0.77, nowMs + 20000),
    syncState: 'fresh',
    nowMs: nowMs + 20000,
    switchFn: async (target) => {
      switchedTo.push(target);
      return { ok: true, toEmail: target, verifiedEffective: true, atMs: nowMs + 20000 };
    }
  });
  assert.equal(switched.action, 'switched', '补查拿到 5H 额度后应立即自动切号');
  assert.equal(switched.toEmail, 'cand-missing@example.com');
  assert.deepEqual(switchedTo, ['cand-missing@example.com']);
});

test('动态读取已安装客户端版本号并拼装官方一致 User-Agent，读不到时回退 2.36.0', async (t) => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-ua-ver-'));
  t.after(() => {
    accountsMod.resetDetectedClientVersionCacheForTest();
    try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch { }
  });

  const installA = path.join(tmpRoot, 'client-product');
  fs.mkdirSync(path.join(installA, 'resources', 'app'), { recursive: true });
  fs.writeFileSync(path.join(installA, 'resources', 'app', 'product.json'), JSON.stringify({ nameShort: 'Antigravity', ideVersion: '2.39.4' }), 'utf8');
  const detA = accountsMod.resolveAntigravityClientVersion({ installDir: installA });
  assert.equal(detA.version, '2.39.4', '应从 product.json 实时读出 2.39.4');
  assert.equal(
    accountsMod.buildAntigravityCloudCodeUserAgent({ installDir: installA, platform: 'win32', arch: 'x64' }),
    'antigravity/hub/2.39.4 (os_type=windows; arch=amd64)'
  );

  const installB = path.join(tmpRoot, 'client-pkg');
  fs.mkdirSync(path.join(installB, 'resources', 'app'), { recursive: true });
  fs.writeFileSync(path.join(installB, 'resources', 'app', 'package.json'), JSON.stringify({ name: 'antigravity', version: '2.41.0' }), 'utf8');
  const detB = accountsMod.resolveAntigravityClientVersion({ installDir: installB });
  assert.equal(detB.version, '2.41.0');
  assert.equal(
    accountsMod.buildAntigravityCloudCodeUserAgent({ installDir: installB, platform: 'darwin', arch: 'arm64' }),
    'antigravity/hub/2.41.0 (os_type=darwin; arch=arm64)'
  );
  assert.equal(
    accountsMod.buildAntigravityCloudCodeUserAgent({ installDir: installB, platform: 'linux', arch: 'x64' }),
    'antigravity/hub/2.41.0 (os_type=linux; arch=amd64)'
  );

  const emptyDir = path.join(tmpRoot, 'client-empty');
  fs.mkdirSync(emptyDir, { recursive: true });
  const detArgs = accountsMod.resolveAntigravityClientVersion({
    installDir: emptyDir,
    readProcessArgs: () => 'language_server.exe --standalone --subclient_type hub --override_ide_version 2.42.1 --override_user_agent_name antigravity'
  });
  assert.equal(detArgs.version, '2.42.1');
  assert.equal(detArgs.source, 'language_server_args');

  const detFallback = accountsMod.resolveAntigravityClientVersion({ installDir: emptyDir });
  assert.equal(detFallback.version, '2.36.0');
  assert.equal(detFallback.source, 'fallback');
  assert.equal(
    accountsMod.buildAntigravityCloudCodeUserAgent({ installDir: emptyDir, platform: 'win32', arch: 'x64' }),
    'antigravity/hub/2.36.0 (os_type=windows; arch=amd64)'
  );
});

test('directBackupAccountQuotaQueryEnabled 从 agDir/custom_plan_v1.json 正确读取且不影响临时目录测试隔离', async () => {
  const tmpRoot = makeTempDir('acm-oauth-settings-dir-');
  const agDir = path.join(tmpRoot, 'ag-dir');
  const separateStateDir = path.join(tmpRoot, 'state-dir');
  const isolatedTmpDir = path.join(tmpRoot, 'isolated-state');
  fs.mkdirSync(agDir, { recursive: true });
  fs.mkdirSync(separateStateDir, { recursive: true });
  fs.mkdirSync(isolatedTmpDir, { recursive: true });
  const prevAgDirEnv = process.env.AG_DIR;
  try {
    collector.savePluginSettings({ directBackupAccountQuotaQueryEnabled: true }, agDir);
    assert.equal(fs.existsSync(path.join(separateStateDir, 'custom_plan_v1.json')), false);

    let mgr = null;
    mgr = accountsMod.createAccountsManager({
      agDir,
      stateDir: separateStateDir,
      credentialStore: makeMockCredStore(),
      oauthClientId: 'test-client-id',
      oauthClientSecret: 'test-client-secret'
    });
    const allowedRes = await mgr.startOAuthLogin({
      openExternal: async () => {
        mgr.cancelOAuthLogin();
      }
    });
    assert.notEqual(allowedRes.reason, 'direct_query_disabled');
    assert.notEqual(allowedRes.blockedByPolicy, true);
    assert.equal(allowedRes.cancelled, true);

    process.env.AG_DIR = agDir;
    const isolatedMgr = accountsMod.createAccountsManager({
      stateDir: isolatedTmpDir,
      credentialStore: makeMockCredStore(),
      oauthClientId: 'test-client-id',
      oauthClientSecret: 'test-client-secret'
    });
    const blockedRes = await isolatedMgr.startOAuthLogin();
    assert.equal(blockedRes.ok, false);
    assert.equal(blockedRes.blockedByPolicy, true);
    assert.equal(blockedRes.reason, 'direct_query_disabled');
  } finally {
    if (prevAgDirEnv === undefined) delete process.env.AG_DIR;
    else process.env.AG_DIR = prevAgDirEnv;
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('Linux 凭据存储默认路径、secret-tool / python3 Secret Service 读写回滚与 importFromCurrentClient 适配', async () => {
  const tmpRoot = makeTempDir('acm-linux-cred-');
  const fakeHome = path.join(tmpRoot, 'home');
  const stateDir = path.join(tmpRoot, 'state');
  const customXdg = path.join(tmpRoot, 'xdg-cfg');
  fs.mkdirSync(fakeHome, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });
  const prevXdg = process.env.XDG_CONFIG_HOME;
  try {
    const homeStore = accountsMod.createDefaultSystemCredentialStore({ platform: 'linux', homeDir: fakeHome });
    assert.equal(
      homeStore.getPaths().desktopDbPath,
      path.join(fakeHome, '.config', 'Antigravity', 'User', 'globalStorage', 'state.vscdb')
    );
    assert.equal(
      homeStore.getPaths().ideDbPath,
      path.join(fakeHome, '.config', 'Antigravity IDE', 'User', 'globalStorage', 'state.vscdb')
    );
    process.env.XDG_CONFIG_HOME = customXdg;
    const xdgStore = accountsMod.createDefaultSystemCredentialStore({ platform: 'linux' });
    assert.equal(
      xdgStore.getPaths().desktopDbPath,
      path.join(customXdg, 'Antigravity', 'User', 'globalStorage', 'state.vscdb')
    );
    if (prevXdg === undefined) delete process.env.XDG_CONFIG_HOME;
    else process.env.XDG_CONFIG_HOME = prevXdg;

    const futureIso = new Date(Date.now() + 3600000).toISOString();
    let keyringPayload = {
      token: { access_token: 'old-acc-tok', token_type: 'Bearer', refresh_token: 'old-ref-tok', expiry: futureIso },
      auth_method: 'consumer',
      id_token_email: 'old@example.com'
    };
    const backend = {
      read: () => keyringPayload,
      write: (rawJson) => {
        keyringPayload = JSON.parse(rawJson);
        return { ok: true, backend: 'mock' };
      }
    };
    const linuxMgr = accountsMod.createAccountsManager({
      platform: 'linux',
      stateDir,
      homeDir: fakeHome,
      linuxSecretBackend: backend
    });
    const imp = await linuxMgr.importFromCurrentClient();
    assert.equal(imp.ok, true);
    assert.equal(imp.account.email, 'old@example.com');

    const credStore = accountsMod.createDefaultSystemCredentialStore({
      platform: 'linux',
      homeDir: fakeHome,
      linuxSecretBackend: backend
    });
    const snap = credStore.captureSnapshot();
    assert.equal(snap.platform, 'linux');
    assert.equal(snap.linuxCred?.id_token_email, 'old@example.com');

    const applied = credStore.applyCredential({
      email: 'new@example.com',
      name: 'New User',
      accessToken: 'new-acc-tok',
      refreshToken: 'new-ref-tok',
      expiresAt: futureIso
    });
    assert.equal(applied.ok, true);
    assert.equal(applied.stepResults.osCred.ok, true);
    assert.equal(keyringPayload.id_token_email, 'new@example.com');
    assert.equal(keyringPayload.token.refresh_token, 'new-ref-tok');

    const restored = credStore.restoreSnapshot(snap);
    assert.equal(restored.ok, true);
    assert.equal(keyringPayload.id_token_email, 'old@example.com');
    assert.equal(keyringPayload.token.refresh_token, 'old-ref-tok');

    const calls = [];
    const encodedInitial = `go-keyring-base64:${Buffer.from(JSON.stringify({ id_token_email: 'st@example.com', token: { refresh_token: 'st-ref' } }), 'utf8').toString('base64')}`;
    const secretToolStore = accountsMod.createDefaultSystemCredentialStore({
      platform: 'linux',
      homeDir: fakeHome,
      spawnSync: (cmd, args, opts) => {
        calls.push({ cmd, args, input: opts?.input });
        if (cmd === 'secret-tool' && args[0] === 'lookup') {
          return { status: 0, stdout: encodedInitial, stderr: '' };
        }
        if (cmd === 'secret-tool' && args[0] === 'store') {
          return { status: 0, stdout: '', stderr: '' };
        }
        return { status: 1, stdout: '', stderr: 'unexpected' };
      }
    });
    const readSt = secretToolStore.readLinuxSecretCredential();
    assert.equal(readSt.id_token_email, 'st@example.com');
    const writeSt = secretToolStore.writeLinuxSecretCredential({ id_token_email: 'st2@example.com', token: { refresh_token: 'secret-via-stdin' } });
    assert.equal(writeSt.ok, true);
    assert.equal(writeSt.backend, 'secret-tool');
    const stWriteCall = calls.find(c => c.cmd === 'secret-tool' && c.args[0] === 'store');
    assert.ok(stWriteCall);
    assert.equal(stWriteCall.args.some(a => String(a).includes('secret-via-stdin')), false, '密钥绝不能出现在 CLI 参数中');
    assert.match(String(stWriteCall.input || ''), /secret-via-stdin/);

    const pyCalls = [];
    const pyFallbackStore = accountsMod.createDefaultSystemCredentialStore({
      platform: 'linux',
      homeDir: fakeHome,
      spawnSync: (cmd, args, opts) => {
        pyCalls.push({ cmd, args, input: opts?.input });
        if (cmd === 'secret-tool') {
          return { status: null, error: Object.assign(new Error('not found'), { code: 'ENOENT' }) };
        }
        if (cmd === 'python3') {
          if (opts?.input) return { status: 0, stdout: '', stderr: '' };
          return { status: 0, stdout: JSON.stringify({ id_token_email: 'py@example.com' }), stderr: '' };
        }
        return { status: 1, stdout: '', stderr: '' };
      }
    });
    assert.equal(pyFallbackStore.readLinuxSecretCredential()?.id_token_email, 'py@example.com');
    const pyWrite = pyFallbackStore.writeLinuxSecretCredential({ token: { refresh_token: 'py-stdin-secret' } });
    assert.equal(pyWrite.ok, true);
    assert.equal(pyWrite.backend, 'python3');
    const pyWriteCall = pyCalls.find(c => c.cmd === 'python3' && c.input);
    assert.ok(pyWriteCall);
    assert.equal(pyWriteCall.args.some(a => String(a).includes('py-stdin-secret')), false);
    assert.match(String(pyWriteCall.input || ''), /py-stdin-secret/);
  } finally {
    if (prevXdg === undefined) delete process.env.XDG_CONFIG_HOME;
    else process.env.XDG_CONFIG_HOME = prevXdg;
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('切号前从 preSnap 自动补存原账号缺失的 refreshToken 并校验跨号隔离，支持直接双向切回', async () => {
  const tmpRoot = makeTempDir('acm-preserve-presnap-');
  const fakeHome = path.join(tmpRoot, 'home');
  const stateDir = path.join(tmpRoot, 'state');
  fs.mkdirSync(fakeHome, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });
  try {
    const futureIso = new Date(Date.now() + 3600000).toISOString();
    let keyringPayload = {
      token: { access_token: 'a-acc', token_type: 'Bearer', refresh_token: 'a-ref', expiry: futureIso },
      auth_method: 'consumer',
      id_token_email: 'a@example.com'
    };
    let hostEmail = 'a@example.com';
    const mgr = accountsMod.createAccountsManager({
      platform: 'linux',
      stateDir,
      homeDir: fakeHome,
      linuxSecretBackend: {
        read: () => keyringPayload,
        write: (rawJson) => {
          keyringPayload = JSON.parse(rawJson);
          return { ok: true, backend: 'mock' };
        }
      },
      getHostUserStatus: async () => ({ email: hostEmail }),
      restartLanguageServers: async () => {
        hostEmail = normalizeMockEmailFromKeyring(keyringPayload);
        return { ok: true };
      }
    });
    function normalizeMockEmailFromKeyring(p) {
      return String(p?.id_token_email || '').trim().toLowerCase();
    }

    mgr.addAccountWithCredential({ email: 'b@example.com', accessToken: 'b-acc', refreshToken: 'b-ref', expiresAt: futureIso });
    const seedStore = mgr.loadStore();
    seedStore.activeAccountEmail = 'a@example.com';
    seedStore.accounts['a@example.com'] = {
      email: 'a@example.com',
      accountScopeKey: 'acct_a',
      name: 'Account A',
      source: 'client_auto_detected',
      credential: { accessToken: '', refreshToken: '', expiresAt: null, idToken: '' },
      authInvalid: false,
      authError: null
    };
    mgr.saveStore(seedStore);

    const swToB = await mgr.switchActiveAccount('b@example.com', { skipTokenRefresh: true });
    assert.equal(swToB.ok, true);
    assert.equal(swToB.email, 'b@example.com');
    const afterBStore = mgr.loadStore();
    assert.equal(afterBStore.activeAccountEmail, 'b@example.com');
    assert.equal(afterBStore.accounts['a@example.com'].credential.refreshToken, 'a-ref');

    const swBackA = await mgr.switchActiveAccount('a@example.com', { skipTokenRefresh: true });
    assert.equal(swBackA.ok, true);
    assert.equal(swBackA.email, 'a@example.com');
    assert.equal(mgr.loadStore().activeAccountEmail, 'a@example.com');

    const guardStateDir = path.join(tmpRoot, 'state-guard');
    fs.mkdirSync(guardStateDir, { recursive: true });
    let cKeyring = {
      token: { access_token: 'c-acc', token_type: 'Bearer', refresh_token: 'c-ref', expiry: futureIso },
      auth_method: 'consumer',
      id_token_email: 'c@example.com'
    };
    let guardHostEmail = 'a@example.com';
    const guardMgr = accountsMod.createAccountsManager({
      platform: 'linux',
      stateDir: guardStateDir,
      homeDir: path.join(tmpRoot, 'home-guard'),
      linuxSecretBackend: {
        read: () => cKeyring,
        write: (rawJson) => {
          cKeyring = JSON.parse(rawJson);
          return { ok: true, backend: 'mock' };
        }
      },
      getHostUserStatus: async () => ({ email: guardHostEmail }),
      restartLanguageServers: async () => {
        guardHostEmail = normalizeMockEmailFromKeyring(cKeyring);
        return { ok: true };
      }
    });
    guardMgr.addAccountWithCredential({ email: 'b@example.com', accessToken: 'b-acc', refreshToken: 'b-ref', expiresAt: futureIso });
    const gStore = guardMgr.loadStore();
    gStore.activeAccountEmail = 'a@example.com';
    gStore.accounts['a@example.com'] = {
      email: 'a@example.com',
      accountScopeKey: 'acct_a_guard',
      name: 'Account A',
      source: 'client_auto_detected',
      credential: { accessToken: '', refreshToken: '', expiresAt: null, idToken: '' },
      authInvalid: false,
      authError: null
    };
    guardMgr.saveStore(gStore);
    const swGuard = await guardMgr.switchActiveAccount('b@example.com', { skipTokenRefresh: true });
    assert.equal(swGuard.ok, true);
    assert.equal(guardMgr.loadStore().accounts['a@example.com'].credential.refreshToken, '');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('PR #184 回归 1: 切号补存凭据严格同源校验（桌面库 A 与密钥环 C 不串存、身份不明跳过补存、身份确认为 A 正常补存）', async () => {
  const { DatabaseSync } = require('node:sqlite');
  const tmpRoot = makeTempDir('acm-pr184-preserve-source-');
  const futureIso = new Date(Date.now() + 3600000).toISOString();
  const futureSec = Math.floor((Date.now() + 3600000) / 1000);

  function seedDesktopStateDb(dbPath, entries) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    const db = new DatabaseSync(dbPath);
    try {
      db.exec('CREATE TABLE IF NOT EXISTS ItemTable (key TEXT PRIMARY KEY, value TEXT)');
      const stmt = db.prepare('INSERT OR REPLACE INTO ItemTable (key, value) VALUES (?, ?)');
      for (const [k, v] of Object.entries(entries)) {
        stmt.run(k, v);
      }
    } finally {
      db.close();
    }
  }

  function setupSwitchFixture(subName, { dbEntries = null, keyring = null } = {}) {
    const stateDir = path.join(tmpRoot, `state-${subName}`);
    const homeDir = path.join(tmpRoot, `home-${subName}`);
    const desktopDbPath = path.join(homeDir, '.config', 'Antigravity', 'User', 'globalStorage', 'state.vscdb');
    fs.mkdirSync(stateDir, { recursive: true });
    fs.mkdirSync(homeDir, { recursive: true });
    if (dbEntries) {
      seedDesktopStateDb(desktopDbPath, dbEntries);
    }
    let currentKeyring = keyring ? JSON.parse(JSON.stringify(keyring)) : null;
    let hostEmail = 'a@example.com';
    const mgr = accountsMod.createAccountsManager({
      platform: 'linux',
      stateDir,
      homeDir,
      desktopDbPath,
      linuxSecretBackend: {
        read: () => currentKeyring,
        write: (rawJson) => {
          currentKeyring = JSON.parse(rawJson);
          return { ok: true, backend: 'mock' };
        }
      },
      getHostUserStatus: async () => ({ email: hostEmail }),
      restartLanguageServers: async () => {
        hostEmail = String(currentKeyring?.id_token_email || '').trim().toLowerCase();
        return { ok: true };
      }
    });
    mgr.addAccountWithCredential({ email: 'b@example.com', accessToken: 'b-acc', refreshToken: 'b-ref', expiresAt: futureIso });
    const store = mgr.loadStore();
    store.activeAccountEmail = 'a@example.com';
    store.accounts['a@example.com'] = {
      email: 'a@example.com',
      accountScopeKey: `acct_a_${subName}`,
      name: 'Account A',
      source: 'client_auto_detected',
      credential: { accessToken: '', refreshToken: '', expiresAt: null, idToken: '' },
      authInvalid: false,
      authError: null
    };
    mgr.saveStore(store);
    return mgr;
  }

  try {
    const mgrMismatch = setupSwitchFixture('db-a-keyring-c', {
      dbEntries: {
        'antigravityUnifiedStateSync.userStatus': accountsMod.buildUnifiedUserStatusTopicBase64({ email: 'a@example.com', name: 'Account A' })
      },
      keyring: {
        token: { access_token: 'c-acc', token_type: 'Bearer', refresh_token: 'c-ref', expiry: futureIso },
        auth_method: 'consumer',
        id_token_email: 'c@example.com'
      }
    });
    const resMismatch = await mgrMismatch.switchActiveAccount('b@example.com', { skipTokenRefresh: true });
    assert.equal(resMismatch.ok, true);
    assert.equal(mgrMismatch.loadStore().accounts['a@example.com'].credential.refreshToken, '', '桌面库 A 与密钥环 C 冲突时不得把 C 凭据写入 A');

    const mgrDualConflict = setupSwitchFixture('dual-conflict', {
      dbEntries: {
        'antigravityUnifiedStateSync.userStatus': accountsMod.buildUnifiedUserStatusTopicBase64({ email: 'a@example.com', name: 'Account A' }),
        'antigravityUnifiedStateSync.oauthToken': accountsMod.buildUnifiedOAuthTokenTopicBase64({
          accessToken: 'a-db-acc',
          refreshToken: 'a-db-ref',
          expirySeconds: futureSec
        })
      },
      keyring: {
        token: { access_token: 'c-acc', token_type: 'Bearer', refresh_token: 'c-ref', expiry: futureIso },
        auth_method: 'consumer',
        id_token_email: 'c@example.com'
      }
    });
    const resDualConflict = await mgrDualConflict.switchActiveAccount('b@example.com', { skipTokenRefresh: true });
    assert.equal(resDualConflict.ok, true);
    assert.equal(mgrDualConflict.loadStore().accounts['a@example.com'].credential.refreshToken, '', '桌面双源身份矛盾时应保守跳过补存');

    const mgrUnknown = setupSwitchFixture('unknown-identity', {
      dbEntries: {
        'antigravityUnifiedStateSync.userStatus': accountsMod.buildUnifiedUserStatusTopicBase64({ email: 'a@example.com', name: 'Account A' })
      },
      keyring: {
        token: { access_token: 'anon-acc', token_type: 'Bearer', refresh_token: 'anon-ref', expiry: futureIso },
        auth_method: 'consumer'
      }
    });
    const resUnknown = await mgrUnknown.switchActiveAccount('b@example.com', { skipTokenRefresh: true });
    assert.equal(resUnknown.ok, true);
    assert.equal(mgrUnknown.loadStore().accounts['a@example.com'].credential.refreshToken, '', '身份不明时必须跳过补存');

    const mgrVerifiedA = setupSwitchFixture('verified-a', {
      dbEntries: {
        'antigravityUnifiedStateSync.userStatus': accountsMod.buildUnifiedUserStatusTopicBase64({ email: 'a@example.com', name: 'Account A' })
      },
      keyring: {
        token: { access_token: 'a-acc', token_type: 'Bearer', refresh_token: 'a-ref', expiry: futureIso },
        auth_method: 'consumer',
        id_token_email: 'a@example.com'
      }
    });
    const resToB = await mgrVerifiedA.switchActiveAccount('b@example.com', { skipTokenRefresh: true });
    assert.equal(resToB.ok, true);
    assert.equal(mgrVerifiedA.loadStore().accounts['a@example.com'].credential.refreshToken, 'a-ref', '身份确认为 A 时应正常补存');
    const resBackA = await mgrVerifiedA.switchActiveAccount('a@example.com', { skipTokenRefresh: true });
    assert.equal(resBackA.ok, true);
    assert.equal(mgrVerifiedA.loadStore().activeAccountEmail, 'a@example.com');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('PR #184 回归 3: 生产入口 createAccountsManager 保留 Windows APPDATA 与 Linux XDG_CONFIG_HOME 并维持测试隔离目录生效', async () => {
  const { DatabaseSync } = require('node:sqlite');
  const tmpRoot = makeTempDir('acm-pr184-db-paths-');
  const futureSec = Math.floor((Date.now() + 3600000) / 1000);
  const prevStateEnv = process.env.AG_METER_STATE_DIR;
  const prevAppData = process.env.APPDATA;
  const prevXdg = process.env.XDG_CONFIG_HOME;

  function writeRealStateDb(dbPath, email, refreshToken) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    const db = new DatabaseSync(dbPath);
    try {
      db.exec('CREATE TABLE IF NOT EXISTS ItemTable (key TEXT PRIMARY KEY, value TEXT)');
      const stmt = db.prepare('INSERT OR REPLACE INTO ItemTable (key, value) VALUES (?, ?)');
      stmt.run('antigravityUnifiedStateSync.userStatus', accountsMod.buildUnifiedUserStatusTopicBase64({ email, name: email }));
      stmt.run('antigravityUnifiedStateSync.oauthToken', accountsMod.buildUnifiedOAuthTokenTopicBase64({
        accessToken: `${refreshToken}-acc`,
        refreshToken,
        expirySeconds: futureSec
      }));
    } finally {
      db.close();
    }
  }

  try {
    const winProdStateDir = path.join(tmpRoot, 'prod-state-win');
    const redirectedAppData = path.join(tmpRoot, 'redirected-roaming');
    const expectedWinDb = path.join(redirectedAppData, 'Antigravity', 'User', 'globalStorage', 'state.vscdb');
    writeRealStateDb(expectedWinDb, 'win-redirected@example.com', 'win-ref-1');
    process.env.AG_METER_STATE_DIR = winProdStateDir;
    process.env.APPDATA = redirectedAppData;

    const winProdMgr = accountsMod.createAccountsManager({
      platform: 'win32',
      disableOsKeyring: true
    });
    assert.equal(winProdMgr.getPaths().desktopDbPath, expectedWinDb);
    assert.equal(
      winProdMgr.getPaths().ideDbPath,
      path.join(redirectedAppData, 'Antigravity IDE', 'User', 'globalStorage', 'state.vscdb')
    );
    const winImported = await winProdMgr.importFromCurrentClient();
    assert.equal(winImported.ok, true);
    assert.equal(winImported.account?.email, 'win-redirected@example.com');
    assert.equal(winProdMgr.loadStore().accounts['win-redirected@example.com']?.credential?.refreshToken, 'win-ref-1');

    const linuxProdStateDir = path.join(tmpRoot, 'prod-state-linux');
    const customXdg = path.join(tmpRoot, 'custom-xdg-config');
    const expectedLinuxDb = path.join(customXdg, 'Antigravity', 'User', 'globalStorage', 'state.vscdb');
    writeRealStateDb(expectedLinuxDb, 'linux-xdg@example.com', 'linux-ref-1');
    process.env.AG_METER_STATE_DIR = linuxProdStateDir;
    process.env.XDG_CONFIG_HOME = customXdg;

    const linuxProdMgr = accountsMod.createAccountsManager({
      platform: 'linux',
      disableOsKeyring: true
    });
    assert.equal(linuxProdMgr.getPaths().desktopDbPath, expectedLinuxDb);
    assert.equal(
      linuxProdMgr.getPaths().ideDbPath,
      path.join(customXdg, 'Antigravity IDE', 'User', 'globalStorage', 'state.vscdb')
    );
    const linuxImported = await linuxProdMgr.importFromCurrentClient();
    assert.equal(linuxImported.ok, true);
    assert.equal(linuxImported.account?.email, 'linux-xdg@example.com');
    assert.equal(linuxProdMgr.loadStore().accounts['linux-xdg@example.com']?.credential?.refreshToken, 'linux-ref-1');

    const isolatedStateDir = path.join(tmpRoot, 'isolated-state');
    const explicitHomeDir = path.join(tmpRoot, 'explicit-home');
    const explicitAppDataDir = path.join(tmpRoot, 'explicit-appdata');
    const explicitDbPath = path.join(tmpRoot, 'explicit-db', 'state.vscdb');
    fs.mkdirSync(isolatedStateDir, { recursive: true });
    fs.mkdirSync(explicitHomeDir, { recursive: true });

    const autoIsoWinMgr = accountsMod.createAccountsManager({
      platform: 'win32',
      stateDir: isolatedStateDir,
      disableOsKeyring: true
    });
    assert.equal(
      autoIsoWinMgr.getPaths().desktopDbPath,
      path.join(isolatedStateDir, '_isolated_appdata', 'Antigravity', 'User', 'globalStorage', 'state.vscdb')
    );

    const explicitHomeLinuxMgr = accountsMod.createAccountsManager({
      platform: 'linux',
      stateDir: isolatedStateDir,
      homeDir: explicitHomeDir,
      disableOsKeyring: true
    });
    assert.equal(
      explicitHomeLinuxMgr.getPaths().desktopDbPath,
      path.join(explicitHomeDir, '.config', 'Antigravity', 'User', 'globalStorage', 'state.vscdb')
    );

    const explicitAppDataMgr = accountsMod.createAccountsManager({
      platform: 'win32',
      stateDir: isolatedStateDir,
      appDataDir: explicitAppDataDir,
      disableOsKeyring: true
    });
    assert.equal(
      explicitAppDataMgr.getPaths().desktopDbPath,
      path.join(explicitAppDataDir, 'Antigravity', 'User', 'globalStorage', 'state.vscdb')
    );

    const explicitDbMgr = accountsMod.createAccountsManager({
      platform: 'linux',
      stateDir: isolatedStateDir,
      desktopDbPath: explicitDbPath,
      disableOsKeyring: true
    });
    assert.equal(explicitDbMgr.getPaths().desktopDbPath, explicitDbPath);
  } finally {
    if (prevStateEnv === undefined) delete process.env.AG_METER_STATE_DIR;
    else process.env.AG_METER_STATE_DIR = prevStateEnv;
    if (prevAppData === undefined) delete process.env.APPDATA;
    else process.env.APPDATA = prevAppData;
    if (prevXdg === undefined) delete process.env.XDG_CONFIG_HOME;
    else process.env.XDG_CONFIG_HOME = prevXdg;
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('locked oauthClientKey 遇到 invalid_grant 不被 fallback 客户端 401 Unauthorized 覆盖，且切号返回明确 reauth 引导', async () => {
  const tmpRoot = makeTempDir('acm-reauth-401-mask-');
  const tmpBinDir = path.join(tmpRoot, 'bin');
  fs.mkdirSync(tmpBinDir, { recursive: true });
  try {
    const storePath = path.join(tmpRoot, 'accounts_v1.json');
    fs.writeFileSync(storePath, JSON.stringify({
      version: 1,
      activeAccountEmail: 'active@example.com',
      accounts: {
        'active@example.com': {
          email: 'active@example.com',
          source: 'oauth_login',
          oauthClientKey: 'antigravity_default',
          credential: { accessToken: 'act-tok', refreshToken: 'act-ref', expiresAt: new Date(Date.now() + 3600000).toISOString() },
          authInvalid: false
        },
        'revoked@example.com': {
          email: 'revoked@example.com',
          source: 'oauth_login',
          oauthClientKey: 'antigravity_default',
          credential: { accessToken: 'old-tok', refreshToken: 'rev-ref', expiresAt: '2020-01-01T00:00:00.000Z' },
          authInvalid: false
        }
      }
    }));

    const seenGrantRequests = [];
    const mockFetch = async (url, init) => {
      if (String(url).includes('oauth2.googleapis.com/token')) {
        const params = new URLSearchParams(String(init?.body || ''));
        seenGrantRequests.push(params.get('client_id'));
        if (params.get('refresh_token') === 'rev-ref') {
          return {
            ok: false,
            status: 400,
            text: async () => JSON.stringify({ error: 'invalid_grant', error_description: 'Token has been expired or revoked.' })
          };
        }
      }
      return { ok: true, status: 200, text: async () => '{}' };
    };

    const mgr = accountsMod.createAccountsManager({
      stateDir: tmpRoot,
      oauthClientId: 'cid-default',
      oauthClientSecret: 'sec-default',
      oauthClientKey: 'antigravity_default',
      credentialStore: makeMockCredStore(),
      directBackupAccountQuotaQueryEnabled: true,
      fetch: mockFetch,
      getHostUserStatus: async () => ({ email: 'active@example.com' }),
      restartLanguageServers: async () => ({ ok: true })
    });

    const swRes = await mgr.switchActiveAccount('revoked@example.com');
    assert.equal(swRes.ok, false);
    assert.equal(swRes.authInvalid, true);
    assert.equal(swRes.needsReauth, true);
    assert.match(swRes.error, /登录授权已过期或被撤销/);
    assert.match(swRes.error, /立即重新授权/);
    assert.equal(mgr.loadStore().accounts['revoked@example.com'].authInvalid, true);
    assert.equal(seenGrantRequests.length, 1);

    const mgr401 = accountsMod.createAccountsManager({
      stateDir: path.join(tmpRoot, 's401'),
      oauthClientId: 'cid-default',
      oauthClientSecret: 'sec-default',
      credentialStore: makeMockCredStore(),
      directBackupAccountQuotaQueryEnabled: true,
      fetch: async () => ({
        ok: false,
        status: 401,
        text: async () => JSON.stringify({ error: 'invalid_client', error_description: 'Unauthorized' })
      }),
      getHostUserStatus: async () => ({ email: 'active@example.com' }),
      restartLanguageServers: async () => ({ ok: true })
    });
    mgr401.addAccountWithCredential({
      email: 'mismatch@example.com',
      accessToken: 'old',
      refreshToken: 'ref-401',
      expiresAt: '2020-01-01T00:00:00.000Z'
    });
    const sw401 = await mgr401.switchActiveAccount('mismatch@example.com');
    assert.equal(sw401.ok, false);
    assert.equal(sw401.authInvalid, false);
    assert.equal(sw401.isClientMismatch, true);
    assert.equal(sw401.httpStatus, 401);
    assert.equal(sw401.needsReauth, true);
    assert.match(sw401.error, /HTTP 401/);
    assert.match(sw401.error, /立即重新授权/);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('PR #191 回归：推断绑定企业账号允许回退至正确客户端、显式验证绑定加锁不回退、429/503/网络错误保留原因且 20 语言文案无繁体泄漏', async () => {
  const tmpRoot = makeTempDir('acm-pr191-matrix-');
  const dualConfigs = [
    { key: 'antigravity_default', clientId: 'cid-default', clientSecret: 'sec-default' },
    { key: 'antigravity_enterprise', clientId: 'cid-enterprise', clientSecret: 'sec-enterprise' }
  ];
  try {

    const state1 = path.join(tmpRoot, 's1');
    fs.mkdirSync(state1, { recursive: true });
    fs.writeFileSync(path.join(state1, 'accounts_v1.json'), JSON.stringify({
      version: 1,
      activeAccountEmail: 'active@example.com',
      accounts: {
        'active@example.com': {
          email: 'active@example.com',
          source: 'oauth_login',
          oauthClientKey: 'antigravity_default',
          oauthClientKeyVerified: true,
          credential: { accessToken: 'a-tok', refreshToken: 'a-ref', expiresAt: new Date(Date.now() + 3600000).toISOString() },
          authInvalid: false
        },
        'corp@example.com': {
          email: 'corp@example.com',
          source: 'client_import',
          oauthClientKey: 'antigravity_default',
          oauthClientKeyVerified: false,
          credential: { accessToken: 'old-corp', refreshToken: 'corp-ref', expiresAt: '2020-01-01T00:00:00.000Z' },
          authInvalid: false
        }
      }
    }));
    const triedClients1 = [];
    const mgr1 = accountsMod.createAccountsManager({
      stateDir: state1,
      oauthClientConfigs: dualConfigs,
      credentialStore: makeMockCredStore(),
      directBackupAccountQuotaQueryEnabled: true,
      fetch: async (url, init) => {
        const params = new URLSearchParams(String(init?.body || ''));
        const cid = params.get('client_id');
        triedClients1.push(cid);
        if (cid === 'cid-default') {
          return { ok: false, status: 400, text: async () => JSON.stringify({ error: 'invalid_grant', error_description: 'Token has been expired or revoked.' }) };
        }
        if (cid === 'cid-enterprise') {
          return { ok: true, status: 200, text: async () => JSON.stringify({ access_token: 'corp-fresh-tok', expires_in: 3600 }) };
        }
        return { ok: false, status: 400, text: async () => '{}' };
      },
      getHostUserStatus: async () => ({ email: 'corp@example.com' }),
      restartLanguageServers: async () => ({ ok: true })
    });
    const freshCorp = await mgr1.ensureFreshTokenForAccount('corp@example.com');
    assert.equal(freshCorp.accessToken, 'corp-fresh-tok');
    assert.deepEqual(triedClients1, ['cid-default', 'cid-enterprise'], '推断绑定应回退尝试企业客户端');
    const savedCorp = mgr1.loadStore().accounts['corp@example.com'];
    assert.equal(savedCorp.oauthClientKey, 'antigravity_enterprise');
    assert.equal(savedCorp.oauthClientKeyVerified, true, '刷新成功后应确立已验证客户端绑定');
    assert.equal(savedCorp.authInvalid, false);

    const triedClients2 = [];
    const mgr2 = accountsMod.createAccountsManager({
      stateDir: state1,
      oauthClientConfigs: dualConfigs,
      credentialStore: makeMockCredStore(),
      directBackupAccountQuotaQueryEnabled: true,
      fetch: async (url, init) => {
        const params = new URLSearchParams(String(init?.body || ''));
        triedClients2.push(params.get('client_id'));
        return { ok: false, status: 400, text: async () => JSON.stringify({ error: 'invalid_grant', error_description: 'Token revoked' }) };
      },
      getHostUserStatus: async () => ({ email: 'active@example.com' }),
      restartLanguageServers: async () => ({ ok: true })
    });
    const st2 = mgr2.loadStore();
    st2.accounts['corp@example.com'].credential.expiresAt = '2020-01-01T00:00:00.000Z';
    mgr2.saveStore(st2);
    const swRevoked = await mgr2.switchActiveAccount('corp@example.com');
    assert.equal(swRevoked.ok, false);
    assert.equal(swRevoked.authInvalid, true);
    assert.equal(swRevoked.needsReauth, true);
    assert.deepEqual(triedClients2, ['cid-enterprise'], '已验证绑定遇到 invalid_grant 后不得回退尝试其他客户端');

    const state3 = path.join(tmpRoot, 's3');
    fs.mkdirSync(state3, { recursive: true });
    fs.writeFileSync(path.join(state3, 'accounts_v1.json'), JSON.stringify({
      version: 1,
      accounts: {
        'bothfail@example.com': {
          email: 'bothfail@example.com',
          source: 'client_import',
          oauthClientKey: 'antigravity_default',
          oauthClientKeyVerified: false,
          credential: { accessToken: 'old', refreshToken: 'bad-ref', expiresAt: '2020-01-01T00:00:00.000Z' },
          authInvalid: false
        }
      }
    }));
    const triedClients3 = [];
    const mgr3 = accountsMod.createAccountsManager({
      stateDir: state3,
      oauthClientConfigs: dualConfigs,
      credentialStore: makeMockCredStore(),
      directBackupAccountQuotaQueryEnabled: true,
      fetch: async (url, init) => {
        const cid = new URLSearchParams(String(init?.body || '')).get('client_id');
        triedClients3.push(cid);
        if (cid === 'cid-default') {
          return { ok: false, status: 400, text: async () => JSON.stringify({ error: 'invalid_grant', error_description: 'Token revoked' }) };
        }
        return { ok: false, status: 401, text: async () => JSON.stringify({ error: 'invalid_client', error_description: 'Unauthorized' }) };
      },
      getHostUserStatus: async () => ({ email: 'active@example.com' }),
      restartLanguageServers: async () => ({ ok: true })
    });
    const swBothFail = await mgr3.switchActiveAccount('bothfail@example.com');
    assert.deepEqual(triedClients3, ['cid-default', 'cid-enterprise']);
    assert.equal(swBothFail.ok, false);
    assert.equal(swBothFail.authInvalid, true);
    assert.equal(swBothFail.needsReauth, true);
    assert.match(swBothFail.error, /登录授权已过期或被撤销/);

    for (const [label, mockFn, expectRe] of [
      ['429', async () => ({ ok: false, status: 429, text: async () => JSON.stringify({ error: 'rate_limit_exceeded', error_description: 'Too Many Requests' }) }), /HTTP 429.*Too Many Requests/],
      ['503', async () => ({ ok: false, status: 503, text: async () => JSON.stringify({ error: 'service_unavailable', error_description: 'Service Temporarily Unavailable' }) }), /HTTP 503.*Service Temporarily Unavailable/],
      ['network', async () => { const e = new Error('connect ETIMEDOUT 142.250.0.1:443'); e.code = 'ETIMEDOUT'; throw e; }, /ETIMEDOUT/]
    ]) {
      const sDir = path.join(tmpRoot, `err_${label}`);
      fs.mkdirSync(sDir, { recursive: true });
      const mgrErr = accountsMod.createAccountsManager({
        stateDir: sDir,
        oauthClientConfigs: dualConfigs,
        credentialStore: makeMockCredStore(),
        directBackupAccountQuotaQueryEnabled: true,
        fetch: mockFn,
        getHostUserStatus: async () => ({ email: 'active@example.com' }),
        restartLanguageServers: async () => ({ ok: true })
      });
      mgrErr.addAccountWithCredential({
        email: `u_${label}@example.com`,
        accessToken: 'old',
        refreshToken: `ref-${label}`,
        expiresAt: '2020-01-01T00:00:00.000Z'
      });
      const swErr = await mgrErr.switchActiveAccount(`u_${label}@example.com`);
      assert.equal(swErr.ok, false, `${label} 应切号失败`);
      assert.equal(swErr.authInvalid, false, `${label} 不得误标 authInvalid`);
      assert.equal(swErr.needsReauth, false, `${label} 不得误弹重新授权入口`);
      assert.match(swErr.error, expectRe, `${label} 应保留真实原因`);
    }

    const vm = require('vm');
    const i18nSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'i18n.js'), 'utf8');
    const localeDir = path.join(__dirname, '..', 'src', 'renderer', 'locales');
    const bundles = {};
    for (const f of fs.readdirSync(localeDir)) {
      if (f.endsWith('.json')) {
        bundles[f.replace(/\.json$/, '')] = JSON.parse(fs.readFileSync(path.join(localeDir, f), 'utf8'));
      }
    }
    const sandbox = {
      console,
      window: {},
      globalThis: {},
      PANEL_LOCALE_BUNDLES: bundles
    };
    vm.createContext(sandbox);
    vm.runInContext(`${i18nSrc}\nglobalThis.__TEST_I18N__ = { PANEL_LANGUAGES, setPanelLanguage: (c) => { currentPanelLanguage = c; }, translateBackendText, t };`, sandbox);
    const { PANEL_LANGUAGES, setPanelLanguage, translateBackendText } = sandbox.globalThis.__TEST_I18N__;
    assert.equal(PANEL_LANGUAGES.length, 21, '应覆盖全部 21 种面板语言');

    const msg401 = '刷新 Token 失败 (HTTP 401: Unauthorized)，登录凭据已失效或客户端不匹配，请点击「立即重新授权」或「添加账号」重新登录';
    const msg429 = '刷新 Token 失败 (HTTP 429): Too Many Requests';
    const msg503 = '刷新 Token 失败 (HTTP 503): Service Temporarily Unavailable';
    const msgGrant = '登录授权已过期或被撤销 (HTTP 400: Token has been expired or revoked.)，请点击「立即重新授权」重新完成 Google 登录';

    for (const langObj of PANEL_LANGUAGES) {
      const code = langObj.code;
      setPanelLanguage(code);
      const out401 = translateBackendText(msg401);
      const out429 = translateBackendText(msg429);
      const out503 = translateBackendText(msg503);
      const outGrant = translateBackendText(msgGrant);
      assert.ok(out401.includes('401'), `${code} 401 提示应含状态码`);
      assert.ok(out429.includes('429') && out429.includes('Too Many Requests'), `${code} 429 应保留状态码与原因`);
      assert.ok(out503.includes('503') && out503.includes('Service Temporarily Unavailable'), `${code} 503 应保留状态码与原因`);
      assert.ok(outGrant.includes('400'), `${code} invalid_grant 应含状态码`);
      assert.doesNotMatch(out429, /Re-authorize|重新授权|重新授權/, `${code} 429 不得误提示重新授权`);
      assert.doesNotMatch(out503, /Re-authorize|重新授权|重新授權/, `${code} 503 不得误提示重新授权`);
      if (code !== 'zh-CN' && code !== 'zh-TW') {
        assert.doesNotMatch(out401, /刷新權杖|憑證|請點選/, `${code} 401 不得回退到繁体中文`);
        assert.doesNotMatch(out429, /刷新權杖|請稍後再試/, `${code} 429 不得回退到繁体中文`);
        assert.doesNotMatch(out503, /刷新權杖|請稍後再試/, `${code} 503 不得回退到繁体中文`);
        assert.doesNotMatch(outGrant, /登入授權|撤銷/, `${code} invalid_grant 不得回退到繁体中文`);
      }
    }
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('Issue #201 回归: 自动识别凭据补存、A->B->A 切回、无备份切出前拦截与全路径脱敏诊断日志', async () => {
  const tmpRoot = makeTempDir('acm-issue201-');
  const futureIso = new Date(Date.now() + 3600000).toISOString();
  try {
    const stateDir1 = path.join(tmpRoot, 'state-recoverable');
    fs.mkdirSync(stateDir1, { recursive: true });
    const secretA = '1//0g_FAKE_TEST_SECRET_TOKEN_A_9981';
    const secretB = '1//0g_FAKE_TEST_SECRET_TOKEN_B_7742';
    let keyring1 = {
      token: { access_token: 'ya29.fake_access_a', token_type: 'Bearer', refresh_token: secretA, expiry: futureIso },
      auth_method: 'consumer',
      id_token_email: 'alpha201@example.com'
    };
    let activeHost1 = 'alpha201@example.com';
    const mgr1 = accountsMod.createAccountsManager({
      platform: 'linux',
      stateDir: stateDir1,
      homeDir: path.join(tmpRoot, 'home-1'),
      linuxSecretBackend: {
        read: () => keyring1,
        write: (rawJson) => { keyring1 = JSON.parse(rawJson); return { ok: true, backend: 'mock' }; }
      },
      getHostUserStatus: async () => ({ email: activeHost1, name: 'Alpha 201' }),
      restartLanguageServers: async () => {
        activeHost1 = String(keyring1?.id_token_email || '').trim().toLowerCase();
        return { ok: true };
      }
    });
    await mgr1.detectCurrentActiveAccount();
    const afterDetect = mgr1.getOverviewState();
    const alphaRec = afterDetect.accounts.find((a) => a.email === 'alpha201@example.com');
    assert.ok(alphaRec, 'A 应已自动探测录入');
    assert.equal(alphaRec.hasRefreshToken, true, '自动探测时应从同源客户端凭据安全补存 A 的 refreshToken');

    mgr1.addAccountWithCredential({ email: 'beta201@example.com', accessToken: 'ya29.fake_access_b', refreshToken: secretB, expiresAt: futureIso });
    const swB = await mgr1.switchActiveAccount('beta201@example.com', { skipTokenRefresh: true, warnIfActiveUnrecoverable: true });
    assert.equal(swB.ok, true, 'A -> B 切号应成功');
    const swBackA = await mgr1.switchActiveAccount('alpha201@example.com', { skipTokenRefresh: true, warnIfActiveUnrecoverable: true });
    assert.equal(swBackA.ok, true, 'B -> A 快捷切回必须成功');
    assert.equal(mgr1.loadStore().activeAccountEmail, 'alpha201@example.com');

    const stateDir2 = path.join(tmpRoot, 'state-unrecoverable');
    fs.mkdirSync(stateDir2, { recursive: true });
    let keyring2 = null;
    let activeHost2 = 'nobackup201@example.com';
    const mgr2 = accountsMod.createAccountsManager({
      platform: 'linux',
      stateDir: stateDir2,
      homeDir: path.join(tmpRoot, 'home-2'),
      linuxSecretBackend: {
        read: () => keyring2,
        write: (rawJson) => { keyring2 = JSON.parse(rawJson); return { ok: true, backend: 'mock' }; }
      },
      getHostUserStatus: async () => ({ email: activeHost2, name: 'NoBackup A' }),
      restartLanguageServers: async () => {
        activeHost2 = String(keyring2?.id_token_email || '').trim().toLowerCase();
        return { ok: true };
      }
    });
    await mgr2.detectCurrentActiveAccount();
    mgr2.addAccountWithCredential({ email: 'beta201@example.com', accessToken: 'ya29.fake_access_b', refreshToken: secretB, expiresAt: futureIso });

    const blockedManual = await mgr2.switchActiveAccount('beta201@example.com', {
      skipTokenRefresh: true,
      trigger: 'manual',
      warnIfActiveUnrecoverable: true
    });
    assert.equal(blockedManual.ok, false);
    assert.equal(blockedManual.requiresConfirm, true);
    assert.equal(blockedManual.reason, 'active_account_missing_credential');
    assert.equal(blockedManual.abortedBeforeWrite, true);
    assert.match(blockedManual.error, /无法直接快捷切回|重新授权/);
    assert.equal(keyring2, null, '切出前拦截不得写入新账号凭据');

    const confirmedManual = await mgr2.switchActiveAccount('beta201@example.com', {
      skipTokenRefresh: true,
      trigger: 'manual',
      warnIfActiveUnrecoverable: true,
      confirmSwitchWithoutBackup: true
    });
    assert.equal(confirmedManual.ok, true);

    const failBack = await mgr2.switchActiveAccount('nobackup201@example.com', {
      skipTokenRefresh: true,
      trigger: 'manual'
    });
    assert.equal(failBack.ok, false);
    assert.equal(failBack.reason, 'missing_target_refresh_token');
    assert.equal(failBack.needsReauth, true);
    assert.ok(failBack.diagnostic && failBack.diagnostic.stage === 'preflight_credential');

    const failAuto = await mgr2.switchActiveAccount('nobackup201@example.com', {
      skipTokenRefresh: true,
      trigger: 'auto'
    });
    assert.equal(failAuto.ok, false);
    assert.equal(failAuto.reason, 'missing_target_refresh_token');

    const diagFile1 = path.join(stateDir1, 'oauth_diagnostics.jsonl');
    const diagFile2 = path.join(stateDir2, 'oauth_diagnostics.jsonl');
    assert.equal(fs.existsSync(diagFile1), true);
    assert.equal(fs.existsSync(diagFile2), true);
    const rawDiag1 = fs.readFileSync(diagFile1, 'utf8');
    const rawDiag2 = fs.readFileSync(diagFile2, 'utf8');
    const allDiagRaw = rawDiag1 + '\n' + rawDiag2;
    assert.equal(allDiagRaw.includes(secretA), false, '诊断日志绝不得泄露 refreshToken A');
    assert.equal(allDiagRaw.includes(secretB), false, '诊断日志绝不得泄露 refreshToken B');
    assert.equal(allDiagRaw.includes('ya29.fake_access'), false, '诊断日志绝不得泄露 accessToken');
    const lines2 = rawDiag2.trim().split('\n').map((l) => JSON.parse(l));
    assert.ok(lines2.some((e) => e.stage === 'preserve_active_credential_unavailable' && e.errorCode === 'active_account_missing_credential' && e.at));
    assert.ok(lines2.some((e) => e.stage === 'preflight_credential' && e.errorCode === 'missing_target_refresh_token' && e.message.includes('[manual]')));
    assert.ok(lines2.some((e) => e.stage === 'preflight_credential' && e.errorCode === 'missing_target_refresh_token' && e.message.includes('[auto]')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('Remote SSH 窗口账号识别：支持 sessionFetch / 同源 rendererRpcFetcher / 跨窗口隔离以及免改盘 CDP Bridge 穿透', async () => {
  const vm = require('vm');
  const liveHost = require('../lib/live-host');
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-remote-acct-'));
  try {
    const mainIpcSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-main.js'), 'utf8');
    const ovStart = mainIpcSrc.indexOf("ipcMain.handle('context-meter:accounts-overview'");
    const ovEnd = mainIpcSrc.indexOf("ipcMain.handle('context-meter:accounts-action'", ovStart);
    const ovBlock = mainIpcSrc.slice(ovStart, ovEnd);
    assert.match(ovBlock, /buildSenderOriginAuthOptions\(/, 'accounts-overview 须注入 senderAuthOpts(sessionFetch/capturedCsrf)');
    assert.match(ovBlock, /createSenderQuotaRpcFetcher\(/, 'accounts-overview 须注入 rendererRpcFetcher');
    assert.match(ovBlock, /isRemoteSender/, 'accounts-overview 须传递 isRemoteSender');

    const actStart = ovEnd;
    const actEnd = mainIpcSrc.indexOf("ipcMain.handle('context-meter:sync-pricing'", actStart);
    const actBlock = mainIpcSrc.slice(actStart, actEnd);
    assert.match(actBlock, /createSenderQuotaRpcFetcher\(/, 'accounts-action 须注入 rendererRpcFetcher');
    assert.match(actBlock, /allowHostOriginFallback:\s*true/, 'accounts-action 须放开宿主 origin 回退');

    const stateDir1 = path.join(tmpRoot, 's1');
    fs.mkdirSync(stateDir1, { recursive: true });
    const connectCalls = [];
    const mockLocalApi = {
      isSameLoopbackEndpoint: (a, b) => String(a) === String(b),
      loadHostAuthBootstrap: () => null,
      connect: async (cOpts) => {
        connectCalls.push({ ...cOpts });
        if (cOpts.origin === 'https://127.0.0.1:49901' && typeof cOpts.sessionFetch === 'function') {
          return {
            origin: cOpts.origin,
            call: async (method) => {
              assert.equal(method, 'GetUserStatus');
              return { userStatus: { email: 'remote.tier1@example.com', name: 'Remote Tier1', userTier: { id: 'g1-pro-tier', name: 'Pro' } } };
            }
          };
        }
        throw new Error('ECONNREFUSED');
      }
    };
    const fakeSessionFetch = async () => ({ ok: true });
    const mgrTier1 = accountsMod.getSharedAccountsManager({
      forceNew: true,
      stateDir: stateDir1,
      origin: 'https://127.0.0.1:49901',
      isRemoteSender: true,
      sessionFetch: fakeSessionFetch,
      allowDaemonFallback: true,
      allowHostOriginFallback: true,
      localApi: mockLocalApi
    });
    const det1 = await mgrTier1.detectCurrentActiveAccount();
    assert.equal(det1.email, 'remote.tier1@example.com', 'Tier 1 应经 sessionFetch 识别远端 SSH 账号');
    assert.equal(connectCalls.length, 1);
    assert.equal(connectCalls[0].sessionFetch, fakeSessionFetch);

    const stateDir2 = path.join(tmpRoot, 's2');
    fs.mkdirSync(stateDir2, { recursive: true });
    const tier2ConnectCalls = [];
    const tier2LocalApi = {
      isSameLoopbackEndpoint: (a, b) => String(a) === String(b),
      loadHostAuthBootstrap: () => null,
      connect: async (cOpts) => {
        tier2ConnectCalls.push({ ...cOpts });
        if (cOpts.origin === 'https://127.0.0.1:49902') {
          throw new Error('direct connect blocked');
        }
        if (cOpts.origin === 'https://127.0.0.1:41000') {
          return {
            origin: cOpts.origin,
            call: async () => ({ userStatus: { email: 'local.win@example.com', name: 'Local Win' } })
          };
        }
        throw new Error('not found');
      }
    };
    const mgrShared = accountsMod.getSharedAccountsManager({
      stateDir: stateDir2,
      origin: 'https://127.0.0.1:49902',
      isRemoteSender: true,
      sessionFetch: fakeSessionFetch,
      rendererRpcFetcher: async (orig) => {
        assert.equal(orig, 'https://127.0.0.1:49902');
        return {
          userStatusRes: {
            userStatus: { email: 'remote.rpc@example.com', name: 'Remote RPC User', userTier: { id: 'g1-ultra-tier', name: 'Ultra' } }
          }
        };
      },
      getLiveOrigins: () => ['https://127.0.0.1:41000'],
      allowHostOriginFallback: true,
      localApi: tier2LocalApi
    });
    const det2 = await mgrShared.detectCurrentActiveAccount();
    assert.equal(det2.email, 'remote.rpc@example.com', 'Tier 2 rendererRpcFetcher 应直接识别远端登录账号');
    assert.equal(mgrShared.getOverviewState().accounts.length, 1);

    tier2ConnectCalls.length = 0;
    const mgrLocalReuse = accountsMod.getSharedAccountsManager({
      stateDir: stateDir2,
      origin: 'https://127.0.0.1:41000',
      isRemoteSender: false,
      localApi: tier2LocalApi
    });
    const detLocal = await mgrLocalReuse.detectCurrentActiveAccount();
    assert.equal(detLocal.email, 'local.win@example.com');
    assert.equal(tier2ConnectCalls[0].sessionFetch, undefined, '切回本地窗口时不得残留旧 Remote 窗口的 sessionFetch');

    let releaseSlowConnect = null;
    const slowConnectApi = {
      isSameLoopbackEndpoint: (a, b) => String(a) === String(b),
      loadHostAuthBootstrap: () => null,
      connect: async (cOpts) => {
        if (cOpts.origin === 'https://127.0.0.1:49903') {
          await new Promise((r) => { releaseSlowConnect = r; });
          throw new Error('direct connect blocked');
        }
        return {
          origin: cOpts.origin,
          call: async () => ({ userStatus: { email: 'local.other@example.com' } })
        };
      }
    };
    const mgrConcurrent = accountsMod.getSharedAccountsManager({
      stateDir: stateDir2,
      origin: 'https://127.0.0.1:49903',
      isRemoteSender: true,
      sessionFetch: fakeSessionFetch,
      rendererRpcFetcher: async () => ({
        userStatusRes: { userStatus: { email: 'remote.concurrent@example.com', name: 'Concurrent Remote' } }
      }),
      localApi: slowConnectApi
    });
    const pendingRemoteDetect = mgrConcurrent.detectCurrentActiveAccount();
    await new Promise((r) => setTimeout(r, 10));
    accountsMod.getSharedAccountsManager({ stateDir: stateDir2, origin: 'https://127.0.0.1:49903', preserveAuthHooks: true });
    accountsMod.getSharedAccountsManager({ stateDir: stateDir2, origin: 'https://127.0.0.1:41000', isRemoteSender: false, localApi: slowConnectApi });
    releaseSlowConnect();
    const concurrentRes = await pendingRemoteDetect;
    assert.equal(concurrentRes.email, 'remote.concurrent@example.com', '并发窗口切换与 record-calls 不得冲刷进行中 Remote 识别请求的快照');

    const remoteOrigin = 'https://127.0.0.1:49988';
    const secret = 'test-cdp-bridge-secret-123456';
    const allowedOrigins = new Set([remoteOrigin]);
    const stateDir3 = path.join(tmpRoot, 's3');
    fs.mkdirSync(stateDir3, { recursive: true });
    const prevStateDir = process.env.AG_METER_STATE_DIR;
    process.env.AG_METER_STATE_DIR = stateDir3;

    let server = null;
    let bridgeMgr = null;
    try {
      const eventHandlers = new Set();
      const closeHandlers = new Set();
      const pageWindow = {
        location: { origin: remoteOrigin },
        fetch: async () => { throw new TypeError('Failed to fetch'); },
        dispatchEvent() {}
      };
      const pageSandbox = vm.createContext({
        window: pageWindow,
        globalThis: pageWindow,
        CustomEvent: function CustomEvent(type, init) { this.type = type; this.detail = init?.detail; },
        setTimeout,
        clearTimeout
      });
      pageWindow.window = pageWindow;

      const makeFakeCdpClient = (wsUrl) => {
        const isPage1 = wsUrl.includes('ssh-page-1');
        const evSet = isPage1 ? eventHandlers : new Set();
        const clSet = isPage1 ? closeHandlers : new Set();
        return {
          onEvent: (fn) => { evSet.add(fn); return () => evSet.delete(fn); },
          onClose: (fn) => { clSet.add(fn); return () => clSet.delete(fn); },
          call: async (method, params) => {
            if (isPage1 && method === 'Runtime.addBinding' && params?.name === '__agMeterCdpSend') {
              pageWindow.__agMeterCdpSend = (payloadStr) => {
                for (const h of Array.from(evSet)) {
                  void h({ method: 'Runtime.bindingCalled', params: { name: '__agMeterCdpSend', payload: payloadStr } });
                }
              };
            }
            return {};
          },
          evaluate: async (expr) => ({ result: { value: isPage1 ? vm.runInContext(expr, pageSandbox) : true } }),
          evaluateValue: async (expr) => {
            if (String(expr).includes('GetUserStatus')) {
              return {
                userStatusRes: {
                  userStatus: { email: 'sunny.remote@example.com', name: '远程中文昵称测试', userTier: { id: 'g1-pro-tier', name: 'Pro' } }
                },
                quotaSummaryRes: null
              };
            }
            return isPage1 ? vm.runInContext(expr, pageSandbox) : '';
          },
          close: () => {
            for (const fn of Array.from(clSet)) fn();
          }
        };
      };

      bridgeMgr = liveHost.createCdpBridgeManager({
        secret,
        getPort: () => server?.address?.()?.port || 0,
        createCdpClientFn: async (wsUrl) => makeFakeCdpClient(wsUrl),
        registerOrigin: (o) => allowedOrigins.add(o)
      });
      const handler = liveHost.createLiveRequestHandler({
        api: { origin: remoteOrigin, origins: [remoteOrigin] },
        secret,
        getAllowedOrigins: () => Array.from(allowedOrigins),
        getRendererRpcFetcher: (o) => bridgeMgr.getRendererRpcFetcher(o),
        hasCdpBridgeForOrigin: (o) => bridgeMgr.hasBridgeForOrigin(o),
        onAttachCdpBridge: (body) => bridgeMgr.attachPage(body)
      });
      server = http.createServer(handler);
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

      const page1 = {
        id: 'ssh-page-1',
        url: `${remoteOrigin}/`,
        title: 'icml2027 (SSH: gpu-server)',
        webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/ssh-page-1'
      };
      const page2 = {
        id: 'ssh-page-2',
        url: `${remoteOrigin}/`,
        title: 'icml2027-2 (SSH: gpu-server)',
        webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/ssh-page-2'
      };
      const attachRes = await bridgeMgr.attachPage(page1);
      assert.equal(attachRes.ok, true);
      assert.equal(attachRes.attached, true);
      assert.ok(pageWindow.__AGContextMeterHostTransport && typeof pageWindow.__AGContextMeterHostTransport.invoke === 'function');
      assert.equal(pageWindow.__AGContextMeterHostTransport.capabilities.embedMode, 'desktop-overlay');

      const attachRes2 = await bridgeMgr.attachPage(page2);
      assert.equal(attachRes2.ok, true);
      await bridgeMgr.syncPages([page1]);
      assert.equal(bridgeMgr.getActiveCount(), 1);
      assert.equal(bridgeMgr.hasBridgeForOrigin(remoteOrigin), true, '关闭同 origin 的其中一个窗口后，存活窗口须保持 origin 映射');
      assert.equal(typeof bridgeMgr.getRendererRpcFetcher(remoteOrigin), 'function');

      const ovRes = await pageWindow.__AGContextMeterHostTransport.invoke('/accounts-overview', {});
      assert.equal(ovRes.activeAccountEmail, 'sunny.remote@example.com', '免改盘 Remote SSH 窗口经 CDP Bridge 应完整识别远端账号');
      assert.ok(Array.isArray(ovRes.accounts) && ovRes.accounts.some((a) => a.email === 'sunny.remote@example.com' && a.name === '远程中文昵称测试'));

      await assert.rejects(
        () => pageWindow.__AGContextMeterHostTransport.invoke('/shutdown', {}),
        /403|not allowed/i
      );
    } finally {
      bridgeMgr?.closeAll?.();
      if (server) await new Promise((resolve) => server.close(resolve));
      if (prevStateDir === undefined) delete process.env.AG_METER_STATE_DIR;
      else process.env.AG_METER_STATE_DIR = prevStateDir;
    }
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

function createIssue218TestHelpers() {
  const { DatabaseSync } = require('node:sqlite');
  const makeJwt = (payloadObj) => {
    const h = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
    const p = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
    return `${h}.${p}.sig`;
  };
  const writeStateDb = (dbPath, entries) => {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    const db = new DatabaseSync(dbPath);
    try {
      db.exec('CREATE TABLE IF NOT EXISTS ItemTable (key TEXT PRIMARY KEY, value TEXT)');
      const stmt = db.prepare('INSERT OR REPLACE INTO ItemTable (key, value) VALUES (?, ?)');
      for (const [k, v] of Object.entries(entries)) {
        stmt.run(k, v);
      }
    } finally {
      db.close();
    }
  };
  const makeFixture = ({
    tmpRoot,
    subName,
    dbEntries = null,
    winCred = null,
    hostStatus = null,
    nowRef = { ms: 1_700_000_000_000 }
  }) => {
    const stateDir = path.join(tmpRoot, `state-${subName}`);
    const homeDir = path.join(tmpRoot, `home-${subName}`);
    const desktopDbPath = path.join(tmpRoot, `appdata-${subName}`, 'Antigravity', 'User', 'globalStorage', 'state.vscdb');
    fs.mkdirSync(stateDir, { recursive: true });
    fs.mkdirSync(homeDir, { recursive: true });
    if (dbEntries) writeStateDb(desktopDbPath, dbEntries);

    const baseCredStore = accountsMod.createDefaultSystemCredentialStore({
      platform: 'win32',
      homeDir,
      desktopDbPath,
      disableOsKeyring: true
    });
    let currentWinCred = winCred ? JSON.parse(JSON.stringify(winCred)) : null;
    let winCredReadCalls = 0;
    const credStore = {
      ...baseCredStore,
      readWindowsSystemCredential() {
        winCredReadCalls += 1;
        return currentWinCred ? JSON.parse(JSON.stringify(currentWinCred)) : null;
      },
      writeWindowsSystemCredential(payloadObj) {
        currentWinCred = typeof payloadObj === 'string' ? JSON.parse(payloadObj) : JSON.parse(JSON.stringify(payloadObj));
        return { ok: true };
      },
      readMacKeychainCredential() { return null; },
      readLinuxSecretCredential() { return null; }
    };
    const mgr = accountsMod.createAccountsManager({
      platform: 'win32',
      stateDir,
      homeDir,
      desktopDbPath,
      credentialStore: credStore,
      now: () => nowRef.ms,
      getHostUserStatus: typeof hostStatus === 'function'
        ? hostStatus
        : (hostStatus ? async () => hostStatus : async () => null)
    });
    return {
      mgr,
      getWinCredReadCalls: () => winCredReadCalls,
      setWinCred: (next) => { currentWinCred = next ? JSON.parse(JSON.stringify(next)) : null; }
    };
  };
  return { makeJwt, makeFixture };
}

test('Issue #218 场景 1: state.vscdb 是 A、系统凭据是 B、客户端报 B -> 导入 B，token 全是 B，A 记录字节不变', async () => {
  const tmpRoot = makeTempDir('acm-issue218-s1-');
  const { makeJwt, makeFixture } = createIssue218TestHelpers();
  const futureIso = new Date(Date.now() + 3600000).toISOString();
  const futureSec = Math.floor((Date.now() + 3600000) / 1000);
  try {
    const idTokenA = makeJwt({ email: 'a@example.com', name: 'Old A' });
    const idTokenB = makeJwt({ email: 'b@example.com', name: 'New B' });
    const { mgr } = makeFixture({
      tmpRoot,
      subName: 's1',
      dbEntries: {
        'antigravityUnifiedStateSync.userStatus': accountsMod.buildUnifiedUserStatusTopicBase64({ email: 'a@example.com', name: 'Old A' }),
        'antigravityUnifiedStateSync.oauthToken': accountsMod.buildUnifiedOAuthTokenTopicBase64({
          accessToken: 'a-db-access',
          refreshToken: 'a-db-refresh',
          idToken: idTokenA,
          expirySeconds: futureSec
        })
      },
      winCred: {
        token: { access_token: 'b-os-access', token_type: 'Bearer', refresh_token: 'b-os-refresh', expiry: futureIso },
        auth_method: 'consumer',
        id_token_email: 'b@example.com',
        id_token: idTokenB
      },
      hostStatus: { email: 'b@example.com', name: 'New B' }
    });
    mgr.addAccountWithCredential({
      email: 'a@example.com',
      name: 'Old A',
      accessToken: 'a-orig-access',
      refreshToken: 'a-orig-refresh',
      idToken: idTokenA,
      expiresAt: futureIso
    });
    const beforeARecordRaw = JSON.stringify(mgr.loadStore().accounts['a@example.com']);

    const res = await mgr.importFromCurrentClient();
    assert.equal(res.ok, true);
    assert.equal(res.account?.email, 'b@example.com');

    const store = mgr.loadStore();
    assert.equal(store.activeAccountEmail, 'b@example.com');
    assert.equal(store.accounts['b@example.com']?.credential?.accessToken, 'b-os-access');
    assert.equal(store.accounts['b@example.com']?.credential?.refreshToken, 'b-os-refresh');
    assert.equal(store.accounts['b@example.com']?.credential?.idToken, idTokenB);
    assert.equal(JSON.stringify(store.accounts['a@example.com']), beforeARecordRaw, '旧账号 A 的记录须保持原样一字不变');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('Issue #218 场景 2: state.vscdb 是 A、系统凭据是 A、客户端报 B -> 拒绝导入，A 和 B 均不写入', async () => {
  const tmpRoot = makeTempDir('acm-issue218-s2-');
  const { makeJwt, makeFixture } = createIssue218TestHelpers();
  const futureIso = new Date(Date.now() + 3600000).toISOString();
  const futureSec = Math.floor((Date.now() + 3600000) / 1000);
  try {
    const idTokenA = makeJwt({ email: 'a@example.com', name: 'Old A' });
    const { mgr } = makeFixture({
      tmpRoot,
      subName: 's2',
      dbEntries: {
        'antigravityUnifiedStateSync.userStatus': accountsMod.buildUnifiedUserStatusTopicBase64({ email: 'a@example.com', name: 'Old A' }),
        'antigravityUnifiedStateSync.oauthToken': accountsMod.buildUnifiedOAuthTokenTopicBase64({
          accessToken: 'a-db-access',
          refreshToken: 'a-db-refresh',
          idToken: idTokenA,
          expirySeconds: futureSec
        })
      },
      winCred: {
        token: { access_token: 'a-os-access', token_type: 'Bearer', refresh_token: 'a-os-refresh', expiry: futureIso },
        auth_method: 'consumer',
        id_token_email: 'a@example.com',
        id_token: idTokenA
      },
      hostStatus: { email: 'b@example.com', name: 'New B' }
    });

    const res = await mgr.importFromCurrentClient();
    assert.equal(res.ok, false);
    assert.match(String(res.error || ''), /客户端当前账号与系统凭据不一致/);

    const store = mgr.loadStore();
    assert.equal(store.accounts['a@example.com'], undefined, '拒绝导入时不得写入 A');
    assert.equal(store.accounts['b@example.com'], undefined, '拒绝导入时不得写入 B');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('Issue #218 场景 3: 客户端无回应、系统凭据是 B 且有 id_token、state.vscdb 是 A -> 导入 B', async () => {
  const tmpRoot = makeTempDir('acm-issue218-s3-');
  const { makeJwt, makeFixture } = createIssue218TestHelpers();
  const futureIso = new Date(Date.now() + 3600000).toISOString();
  const futureSec = Math.floor((Date.now() + 3600000) / 1000);
  try {
    const idTokenA = makeJwt({ email: 'a@example.com', name: 'Old A' });
    const idTokenB = makeJwt({ email: 'b@example.com', name: 'New B' });
    const { mgr } = makeFixture({
      tmpRoot,
      subName: 's3',
      dbEntries: {
        'antigravityUnifiedStateSync.userStatus': accountsMod.buildUnifiedUserStatusTopicBase64({ email: 'a@example.com', name: 'Old A' }),
        'antigravityUnifiedStateSync.oauthToken': accountsMod.buildUnifiedOAuthTokenTopicBase64({
          accessToken: 'a-db-access',
          refreshToken: 'a-db-refresh',
          idToken: idTokenA,
          expirySeconds: futureSec
        })
      },
      winCred: {
        token: { access_token: 'b-os-access', token_type: 'Bearer', refresh_token: 'b-os-refresh', expiry: futureIso },
        auth_method: 'consumer',
        id_token: idTokenB
      },
      hostStatus: async () => null
    });

    const res = await mgr.importFromCurrentClient();
    assert.equal(res.ok, true);
    assert.equal(res.account?.email, 'b@example.com');
    const store = mgr.loadStore();
    assert.equal(store.accounts['b@example.com']?.credential?.accessToken, 'b-os-access');
    assert.equal(store.accounts['b@example.com']?.credential?.refreshToken, 'b-os-refresh');
    assert.equal(store.accounts['b@example.com']?.credential?.idToken, idTokenB);
    assert.equal(store.accounts['a@example.com'], undefined);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('Issue #218 场景 4: 客户端无回应、系统凭据无 id_token 且无 id_token_email、state.vscdb 是 A -> 返回明确错误且不退回导入 A', async () => {
  const tmpRoot = makeTempDir('acm-issue218-s4-');
  const { makeJwt, makeFixture } = createIssue218TestHelpers();
  const futureIso = new Date(Date.now() + 3600000).toISOString();
  const futureSec = Math.floor((Date.now() + 3600000) / 1000);
  try {
    const idTokenA = makeJwt({ email: 'a@example.com', name: 'Old A' });
    const { mgr } = makeFixture({
      tmpRoot,
      subName: 's4',
      dbEntries: {
        'antigravityUnifiedStateSync.userStatus': accountsMod.buildUnifiedUserStatusTopicBase64({ email: 'a@example.com', name: 'Old A' }),
        'antigravityUnifiedStateSync.oauthToken': accountsMod.buildUnifiedOAuthTokenTopicBase64({
          accessToken: 'a-db-access',
          refreshToken: 'a-db-refresh',
          idToken: idTokenA,
          expirySeconds: futureSec
        })
      },
      winCred: {
        token: { access_token: 'anon-os-access', token_type: 'Bearer', refresh_token: 'anon-os-refresh', expiry: futureIso },
        auth_method: 'consumer'
      },
      hostStatus: async () => null
    });

    const res = await mgr.importFromCurrentClient();
    assert.equal(res.ok, false);
    assert.match(String(res.error || ''), /重新登录/);
    const store = mgr.loadStore();
    assert.equal(store.accounts['a@example.com'], undefined, '不能退回借用 state.vscdb 的旧号 A');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('Issue #218 场景 5: 仅有 state.vscdb 一个来源且自身 token 与邮箱一致 -> 正常导入', async () => {
  const tmpRoot = makeTempDir('acm-issue218-s5-');
  const { makeJwt, makeFixture } = createIssue218TestHelpers();
  const futureSec = Math.floor((Date.now() + 3600000) / 1000);
  try {
    const idTokenA = makeJwt({ email: 'legacy-a@example.com', name: 'Legacy A' });
    const { mgr } = makeFixture({
      tmpRoot,
      subName: 's5',
      dbEntries: {
        'antigravityUnifiedStateSync.userStatus': accountsMod.buildUnifiedUserStatusTopicBase64({ email: 'legacy-a@example.com', name: 'Legacy A' }),
        'antigravityUnifiedStateSync.oauthToken': accountsMod.buildUnifiedOAuthTokenTopicBase64({
          accessToken: 'legacy-a-access',
          refreshToken: 'legacy-a-refresh',
          idToken: idTokenA,
          expirySeconds: futureSec
        })
      },
      winCred: null,
      hostStatus: async () => null
    });

    const res = await mgr.importFromCurrentClient();
    assert.equal(res.ok, true);
    assert.equal(res.account?.email, 'legacy-a@example.com');
    const store = mgr.loadStore();
    assert.equal(store.accounts['legacy-a@example.com']?.credential?.accessToken, 'legacy-a-access');
    assert.equal(store.accounts['legacy-a@example.com']?.credential?.refreshToken, 'legacy-a-refresh');
    assert.equal(store.accounts['legacy-a@example.com']?.name, 'Legacy A');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('Issue #218 场景 6: 检测当前账号优先系统凭据 B 于旧 state.vscdb A，且 30 秒内连续检测 10 次仅调用 1 次 readWindowsSystemCredential', async () => {
  const tmpRoot = makeTempDir('acm-issue218-s6-');
  const { makeJwt, makeFixture } = createIssue218TestHelpers();
  const futureIso = new Date(Date.now() + 3600000).toISOString();
  const nowRef = { ms: 1_700_000_000_000 };
  try {
    const idTokenB = makeJwt({ email: 'b@example.com', name: 'New B' });
    let liveHostEmail = null;
    const { mgr, getWinCredReadCalls } = makeFixture({
      tmpRoot,
      subName: 's6',
      dbEntries: {
        'antigravityUnifiedStateSync.userStatus': accountsMod.buildUnifiedUserStatusTopicBase64({ email: 'a@example.com', name: 'Old A' })
      },
      winCred: {
        token: { access_token: 'b-os-access', token_type: 'Bearer', refresh_token: 'b-os-refresh', expiry: futureIso },
        auth_method: 'consumer',
        id_token_email: 'b@example.com',
        id_token: idTokenB
      },
      hostStatus: async () => (liveHostEmail ? { email: liveHostEmail } : null),
      nowRef
    });

    liveHostEmail = null;
    for (let i = 0; i < 10; i += 1) {
      nowRef.ms += 2500;
      const det = await mgr.detectCurrentActiveAccount();
      assert.equal(det.email, 'b@example.com');
      assert.equal(det.sources?.osEmail, 'b@example.com');
    }
    assert.equal(getWinCredReadCalls(), 1, '30 秒内连续检测 10 次应仅调用 1 次 readWindowsSystemCredential');

    nowRef.ms += 31000;
    const detAfterTtl = await mgr.detectCurrentActiveAccount();
    assert.equal(detAfterTtl.email, 'b@example.com');
    assert.equal(getWinCredReadCalls(), 2, '超过 30 秒缓存失效后应重新读取系统凭据');

    const imp = await mgr.importFromCurrentClient();
    assert.equal(imp.ok, true);
    const callsAfterImport = getWinCredReadCalls();
    assert.equal(callsAfterImport, 3);
    const detAfterImport = await mgr.detectCurrentActiveAccount();
    assert.equal(detAfterImport.email, 'b@example.com');
    assert.equal(getWinCredReadCalls(), 4, '导入成功后应立即清空系统凭据缓存');

    liveHostEmail = 'b@example.com';
    for (let i = 0; i < 5; i += 1) {
      nowRef.ms += 35000;
      const liveDetect = await mgr.detectCurrentActiveAccount();
      assert.equal(liveDetect.email, 'b@example.com');
    }
    assert.equal(getWinCredReadCalls(), 4, '客户端有回应时不得触发系统凭据读取');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('桌面双源身份冲突（系统凭据无 token 但邮箱指向 B、state.vscdb 为 A）时拒绝误导入 A', async () => {
  const tmpRoot = makeTempDir('acm-conflict-');
  const { makeJwt, makeFixture } = createIssue218TestHelpers();
  const futureSec = Math.floor((Date.now() + 3600000) / 1000);
  try {
    const idTokenA = makeJwt({ email: 'a@example.com', name: 'Old A' });
    const { mgr } = makeFixture({
      tmpRoot,
      subName: 'conflict',
      dbEntries: {
        'antigravityUnifiedStateSync.userStatus': accountsMod.buildUnifiedUserStatusTopicBase64({ email: 'a@example.com', name: 'Old A' }),
        'antigravityUnifiedStateSync.oauthToken': accountsMod.buildUnifiedOAuthTokenTopicBase64({
          accessToken: 'a-db-access',
          refreshToken: 'a-db-refresh',
          idToken: idTokenA,
          expirySeconds: futureSec
        })
      },
      winCred: {
        token: {},
        id_token_email: 'b@example.com',
        id_token: makeJwt({ email: 'b@example.com' })
      },
      hostStatus: null
    });

    const res = await mgr.importFromCurrentClient();
    assert.equal(res.ok, false);
    const list = Object.keys(mgr.loadStore().accounts || {});
    assert.equal(list.length, 0, '双源身份冲突时不应写入任何旧号记录');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('accounts atomic write: random suffix, EPERM/EBUSY/EACCES retry, cleanup on final failure preserving original, and startup stale tmp sweep', () => {
  assert.equal(typeof accountsMod.atomicWriteJson, 'function', 'atomicWriteJson must be exported');
  assert.equal(typeof accountsMod.cleanupStaleAccountTempFiles, 'function', 'cleanupStaleAccountTempFiles must be exported');

  const tmpRoot = makeTempDir('acm-atomic-tmp-');
  try {
    const targetFile = path.join(tmpRoot, 'accounts_v1.json');
    fs.writeFileSync(targetFile, JSON.stringify({ intact: true, rev: 1 }), 'utf8');

    const seenTmpNames = [];
    let failCount = 0;
    const retryCodes = ['EPERM', 'EBUSY', 'EACCES'];
    accountsMod.atomicWriteJson(targetFile, { intact: true, rev: 2 }, {
      sleepSync: () => {},
      renameSync: (from, to) => {
        seenTmpNames.push(path.basename(from));
        if (failCount < retryCodes.length) {
          const err = new Error('locked');
          err.code = retryCodes[failCount++];
          throw err;
        }
        fs.renameSync(from, to);
      }
    });
    assert.equal(failCount, 3, '应重试完 3 次瞬态锁错误后成功');
    assert.equal(JSON.parse(fs.readFileSync(targetFile, 'utf8')).rev, 2);
    assert.match(seenTmpNames[0], /^accounts_v1\.json\.\d+\.\d+\.[0-9a-f]{8}\.tmp$/, '临时文件名必须包含随机十六进制部分');
    assert.equal(fs.readdirSync(tmpRoot).filter(f => f.endsWith('.tmp')).length, 0, '成功后不得残留任何 .tmp');

    let caughtErr = null;
    try {
      accountsMod.atomicWriteJson(targetFile, { intact: false, rev: 99 }, {
        sleepSync: () => {},
        maxRetries: 3,
        renameSync: () => {
          const err = new Error('still locked');
          err.code = 'EPERM';
          throw err;
        }
      });
    } catch (err) {
      caughtErr = err;
    }
    assert.ok(caughtErr && caughtErr.code === 'EPERM', '最终失败必须把原错误交给调用处');
    assert.equal(JSON.parse(fs.readFileSync(targetFile, 'utf8')).rev, 2, '原文件必须完好无损');
    assert.equal(fs.readdirSync(tmpRoot).filter(f => f.endsWith('.tmp')).length, 0, '最终失败也必须删除自己的临时文件');

    const origDateNow = Date.now;
    const namesSameMs = [];
    Date.now = () => 1700000000000;
    try {
      for (let i = 0; i < 2; i += 1) {
        accountsMod.atomicWriteJson(targetFile, { intact: true, rev: 10 + i }, {
          renameSync: (from, to) => {
            namesSameMs.push(path.basename(from));
            fs.renameSync(from, to);
          }
        });
      }
    } finally {
      Date.now = origDateNow;
    }
    assert.notEqual(namesSameMs[0], namesSameMs[1], '同一毫秒内生成的临时文件名不得重复');

    const sweepDir = path.join(tmpRoot, 'sweep');
    const avatarsDir = path.join(sweepDir, 'avatars');
    fs.mkdirSync(avatarsDir, { recursive: true });
    const nowMs = Date.now();
    const oldTime = new Date(nowMs - 15 * 60 * 1000);
    const freshTime = new Date(nowMs - 3 * 60 * 1000);

    const makeFile = (fp, mtime) => {
      fs.writeFileSync(fp, 'stub', 'utf8');
      fs.utimesSync(fp, mtime, mtime);
    };

    const deadOldLegacy = path.join(sweepDir, 'accounts_v1.json.999991.1700000000001.tmp');
    const deadOldNew = path.join(sweepDir, 'accounts_v1.json.999992.1700000000002.a1b2c3d4.tmp');
    const deadFresh = path.join(sweepDir, 'accounts_v1.json.999993.1700000000003.tmp');
    const aliveOld = path.join(sweepDir, `accounts_v1.json.${process.pid}.1700000000004.tmp`);
    const foreignOld = path.join(sweepDir, 'other_file.json.999994.1700000000005.tmp');
    const realFile = path.join(sweepDir, 'accounts_v1.json');
    const deadOldAvatar = path.join(avatarsDir, 'acct_demo123.datauri.999995.1700000000006.deadbeef.tmp');
    const aliveOldAvatar = path.join(avatarsDir, `acct_demo123.datauri.${process.pid}.1700000000007.tmp`);

    makeFile(deadOldLegacy, oldTime);
    makeFile(deadOldNew, oldTime);
    makeFile(deadFresh, freshTime);
    makeFile(aliveOld, oldTime);
    makeFile(foreignOld, oldTime);
    makeFile(realFile, oldTime);
    makeFile(deadOldAvatar, oldTime);
    makeFile(aliveOldAvatar, oldTime);

    const res = accountsMod.cleanupStaleAccountTempFiles(sweepDir, {
      nowMs,
      isPidAlive: (pid) => pid === process.pid
    });
    assert.equal(res.removed.length, 3, '应只清理 3 个符合全部条件的历史临时文件');
    assert.equal(fs.existsSync(deadOldLegacy), false);
    assert.equal(fs.existsSync(deadOldNew), false);
    assert.equal(fs.existsSync(deadOldAvatar), false);
    assert.equal(fs.existsSync(deadFresh), true, '不足 10 分钟的临时文件不得删除');
    assert.equal(fs.existsSync(aliveOld), true, '所属进程仍存活的临时文件不得删除');
    assert.equal(fs.existsSync(aliveOldAvatar), true, '所属进程仍存活的头像临时文件不得删除');
    assert.equal(fs.existsSync(foreignOld), true, '格式不匹配的其他文件一律不动');
    assert.equal(fs.existsSync(realFile), true, '正式文件一律不动');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('快捷切号后左下角活跃账号即时同步：restartPending 随真实配额响应收口、缓存回包不回滚旧账号且前端自动对齐', async (t) => {
  const tmpRoot = makeTempDir('acm-quick-switch-sync-');
  const prevStateEnv = process.env.AG_METER_STATE_DIR;
  process.env.AG_METER_STATE_DIR = tmpRoot;
  t.after(() => {
    if (prevStateEnv === undefined) delete process.env.AG_METER_STATE_DIR;
    else process.env.AG_METER_STATE_DIR = prevStateEnv;
    collector.resetQuotaHostCacheForTest();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  const emailA = 'alpha-qs@example.com';
  const emailB = 'beta-qs@example.com';
  const scopeA = accountsMod.buildAccountScopeKey(emailA);
  const scopeB = accountsMod.buildAccountScopeKey(emailB);
  const futureExp = new Date(Date.now() + 3600000).toISOString();
  const makeSnapForEmail = (email, frac) => ({
    pools: [
      {
        poolKey: 'shared_gemini_main',
        title: 'Gemini 4 Hydrogen / 3.8 Flash',
        remainingFraction: frac,
        percentText: `${Math.round(frac * 100)}%`,
        primaryBucket: { windowKey: '5h', windowShort: '5h', remainingFraction: frac },
        buckets: [
          { bucketId: 'b5h', windowKey: '5h', windowShort: '5h', remainingFraction: frac },
          { bucketId: 'b7d', windowKey: 'weekly', windowShort: '7d', remainingFraction: 0.9 }
        ]
      }
    ],
    syncState: 'fresh',
    updatedAtMs: Date.now(),
    fetchedAtMs: Date.now(),
    email
  });

  const credStore = makeMockCredStore();
  let currentHostEmail = emailA;
  const mgrRestart = accountsMod.createAccountsManager({
    stateDir: path.join(tmpRoot, 'state-restart'),
    credentialStore: credStore,
    getHostUserStatus: async () => (currentHostEmail ? { email: currentHostEmail } : null),
    restartLanguageServers: async () => ({ ok: true })
  });
  mgrRestart.addAccountWithCredential({ email: emailA, name: 'Alpha', accessToken: 'tA', refreshToken: 'rA', expiresAt: futureExp });
  mgrRestart.addAccountWithCredential({ email: emailB, name: 'Beta', accessToken: 'tB', refreshToken: 'rB', expiresAt: futureExp });
  await mgrRestart.switchActiveAccount(emailA, { forceWhileBusy: true, assumeVerifiedInDryRun: true });

  const swPending = await accountsMod.dispatchAccountsAction(mgrRestart, {
    action: 'switch',
    email: emailB,
    deferRestart: true
  }, {
    requiresClientRestart: true,
    deferRestart: true,
    canAutoRestart: true,
    allowManualRestartPending: true
  });
  assert.equal(swPending.ok, true);
  assert.equal(swPending.restartPending, true);
  assert.equal(swPending.overview.activeAccountEmail, emailA);
  assert.equal(swPending.overview.pendingRestartTargetEmail, emailB);

  currentHostEmail = '';
  const bootDet = await mgrRestart.detectCurrentActiveAccount();
  assert.equal(bootDet.email, emailA);
  assert.equal(mgrRestart.getOverviewState().activeAccountEmail, emailA);
  assert.equal(mgrRestart.getOverviewState().pendingRestartTargetEmail, emailB);

  mgrRestart.syncActiveHostQuotaSnapshot({ ok: true, email: emailA, fetchedAtMs: Date.now(), snapshot: makeSnapForEmail(emailA, 0.8) }, emailA);
  assert.equal(mgrRestart.getOverviewState().activeAccountEmail, emailA);
  assert.equal(mgrRestart.getOverviewState().pendingRestartTargetEmail, emailB);

  currentHostEmail = emailB;
  const { registerMeterIpcHandlers } = require('../lib/meter-main');
  const ipcHandlers = new Map();
  registerMeterIpcHandlers({ handle: (ch, fn) => ipcHandlers.set(ch, fn) });
  const getQuotaIpc = ipcHandlers.get('context-meter:get-quota');
  const mgrMock = t.mock.method(accountsMod, 'getSharedAccountsManager', () => mgrRestart);
  let mockedQuotaResult = {
    ok: true,
    error: null,
    email: emailB,
    accountScopeKey: scopeB,
    identityVerified: true,
    fetchedAtMs: Date.now(),
    lastSuccessAtMs: Date.now(),
    dataFreshness: 'host_default',
    snapshot: makeSnapForEmail(emailB, 0.92),
    _raw: { planStatus: { email: emailB } }
  };
  const fetchMock = t.mock.method(collector, 'fetchQuotaSnapshotFromHost', async () => mockedQuotaResult);
  try {
    const frame = { url: 'http://127.0.0.1:59321/chat' };
    const ipcEvent = { senderFrame: frame, sender: { mainFrame: frame } };
    const ipcRes = await getQuotaIpc(ipcEvent, { source: 'startup_initial' });
    assert.equal(ipcRes.ok, true);
    assert.equal(ipcRes.accountsOverview.activeAccountEmail, emailB, '收到目标账号真实 /quota 后不得再回退为旧账号 A');
    assert.equal(ipcRes.accountsOverview.pendingRestartTargetEmail, null, '收到目标账号真实 /quota 后必须同步清除 pendingRestartTargetEmail');
    assert.equal(ipcRes.accountsOverview.autoSwitchStatus.lastResult.restartPending, false);
    assert.equal(ipcRes.accountsOverview.autoSwitchStatus.lastResult.verifiedEffective, true);
    assert.equal(ipcRes.accountsOverview.accounts.find(a => a.email === emailB).isActive, true);
    assert.equal(ipcRes.accountsOverview.accounts.find(a => a.email === emailA).isActive, false);

    currentHostEmail = emailA;
    await mgrRestart.switchActiveAccount(emailA, { forceWhileBusy: true, verifyTimeoutMs: 200 });
    currentHostEmail = emailB;
    await mgrRestart.switchActiveAccount(emailB, { forceWhileBusy: true, verifyTimeoutMs: 200 });
    assert.equal(mgrRestart.getOverviewState().activeAccountEmail, emailB);

    const gatedTrust = accountsMod.deriveTrustedAutoSwitchQuotaContext({
      res: { ok: true, fromCacheOnly: true, dataFreshness: 'auto_quota_gated_cache', email: emailA, fetchedAtMs: Date.now(), snapshot: makeSnapForEmail(emailA, 0.4) },
      activeEmail: emailA
    });
    assert.equal(gatedTrust.trusted, false);
    assert.equal(gatedTrust.syncState, 'cached_only');

    const backoffTrust = accountsMod.deriveTrustedAutoSwitchQuotaContext({
      res: { ok: true, backoffActive: true, dataFreshness: 'backoff_cached', email: emailA, fetchedAtMs: Date.now(), snapshot: makeSnapForEmail(emailA, 0.4) },
      activeEmail: emailA
    });
    assert.equal(backoffTrust.trusted, false);
    assert.equal(backoffTrust.syncState, 'backoff_cached');

    const staleCachePayloads = [
      {
        ok: true,
        fromCacheOnly: true,
        dataFreshness: 'auto_quota_gated_cache',
        email: emailA,
        accountScopeKey: scopeA,
        identityVerified: true,
        fetchedAtMs: Date.now(),
        snapshot: makeSnapForEmail(emailA, 0.5),
        _raw: { planStatus: { email: emailA } }
      },
      {
        ok: true,
        cacheHit: true,
        dataFreshness: 'collector_ttl_cache',
        email: emailA,
        accountScopeKey: scopeA,
        identityVerified: true,
        fetchedAtMs: Date.now(),
        snapshot: makeSnapForEmail(emailA, 0.5),
        _raw: { planStatus: { email: emailA } }
      }
    ];
    for (const stalePayload of staleCachePayloads) {
      assert.equal(mgrRestart.syncActiveHostQuotaSnapshot(stalePayload, emailA), null, '直接传入缓存响应时不得覆写活跃账号');
      mockedQuotaResult = stalePayload;
      const cacheIpcRes = await getQuotaIpc(ipcEvent, { source: 'post_switch_sync' });
      assert.equal(cacheIpcRes.accountsOverview, undefined, '命中旧账号缓存响应时 /quota 不得下发反向覆盖的 accountsOverview');
      assert.equal(mgrRestart.getOverviewState().activeAccountEmail, emailB, '旧账号缓存响应不得把活跃账号写回 A');
    }

    const { createIdeBridge } = require('../lib/ide-bridge');
    const ideBridge = createIdeBridge({
      discoverLiveDaemonHubs: () => [{ origin: 'https://127.0.0.1:59846', pid: 3001, csrfToken: 's', mtimeMs: 1 }],
      inspectProcessCommandLines: async () => new Map([[3001, 'agy.exe --hub']]),
      fetchQuotaSnapshotFromHost: async () => staleCachePayloads[1],
      getPluginSettings: () => ({ panelLanguage: 'zh-CN' }),
      getSharedAccountsManager: () => mgrRestart
    });
    await ideBridge.dispatch('/quota', { source: 'post_switch_sync' });
    assert.equal(mgrRestart.getOverviewState().activeAccountEmail, emailB, 'ide-bridge /quota 命中旧账号 TTL 缓存时不得把活跃账号写回 A');
  } finally {
    fetchMock.mock.restore();
    mgrMock.mock.restore();
  }

  const liveHost = require('../lib/live-host');
  let liveHostEmail = emailA;
  const mgrLive = accountsMod.createAccountsManager({
    stateDir: path.join(tmpRoot, 'state-live'),
    credentialStore: makeMockCredStore(),
    getHostUserStatus: async () => ({ email: liveHostEmail }),
    restartLanguageServers: async () => ({ ok: true })
  });
  mgrLive.addAccountWithCredential({ email: emailA, name: 'Alpha', accessToken: 'tA', refreshToken: 'rA', expiresAt: futureExp });
  mgrLive.addAccountWithCredential({ email: emailB, name: 'Beta', accessToken: 'tB', refreshToken: 'rB', expiresAt: futureExp });
  await mgrLive.switchActiveAccount(emailA, { forceWhileBusy: true, verifyTimeoutMs: 200 });
  collector.resetQuotaHostCacheForTest();
  collector.resetSharedAutoQuotaGateForTest({ autoQuotaRefreshEnabled: true, autoQuotaRefreshIntervalMin: 15 });

  const liveSecret = 'live-qs-secret';
  let liveOrigin = '';
  const makeQuotaRpcPair = (email, frac) => ({
    userStatusRes: {
      userStatus: {
        email,
        planStatus: { planInfo: { planName: 'Google AI Pro', teamsTier: 'TEAMS_TIER_PRO' } },
        cascadeModelConfigData: {
          clientModelConfigs: [{
            label: 'Gemini 4 Hydrogen (High)',
            modelOrAlias: { model: 'MODEL_PLACEHOLDER_M701' },
            quotaInfo: { remainingFraction: frac, resetTime: '2026-12-20T00:00:00Z' }
          }]
        }
      }
    },
    quotaSummaryRes: { response: { groups: [] } }
  });
  let liveRpcEmail = emailA;
  const liveHandler = liveHost.createLiveRequestHandler({
    api: { get origin() { return liveOrigin; }, get origins() { return [liveOrigin]; } },
    secret: liveSecret,
    getAllowedOrigins: () => [liveOrigin],
    getRendererRpcFetcher: () => async () => makeQuotaRpcPair(liveRpcEmail, 0.75)
  });
  const liveServer = http.createServer(liveHandler);
  await new Promise((resolve) => liveServer.listen(0, '127.0.0.1', resolve));
  const livePort = liveServer.address().port;
  liveOrigin = `http://127.0.0.1:${livePort}`;
  const liveMgrMock = t.mock.method(accountsMod, 'getSharedAccountsManager', () => mgrLive);
  try {
    const postLive = async (route, body) => {
      const resp = await fetch(`http://127.0.0.1:${livePort}${route}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-ag-context-token': liveSecret,
          origin: liveOrigin
        },
        body: JSON.stringify({ origin: liveOrigin, ...body })
      });
      assert.equal(resp.status, 200, `live-host ${route} 应返回 200`);
      return await resp.json();
    };
    const r1 = await postLive('/quota', { manual: true });
    assert.equal(r1.ok, true);
    assert.equal(r1.data.email, emailA);

    liveRpcEmail = emailB;
    liveHostEmail = emailB;
    await mgrLive.switchActiveAccount(emailB, { forceWhileBusy: true, verifyTimeoutMs: 200 });
    assert.equal(mgrLive.getOverviewState().activeAccountEmail, emailB);

    const r2 = await postLive('/quota', { manual: false, force: false, expectedAccountScopeKey: scopeA, source: 'post_switch_sync' });
    assert.equal(r2.ok, true);
    assert.equal(r2.data.fromCacheOnly === true || r2.data.cacheHit === true, true);
    assert.equal(mgrLive.getOverviewState().activeAccountEmail, emailB, 'live-host /quota 命中 A 缓存时绝不得把活跃账号改回 A');
  } finally {
    liveMgrMock.mock.restore();
    await new Promise((resolve) => liveServer.close(resolve));
  }

  const runRendererSwitchHarness = async ({
    autoQuotaRefreshEnabled = true,
    overviewSequence = [],
    onSwitchAction = null,
    onGetQuota = null,
    useRealTimers = false
  }) => {
    const elements = new Map();
    const makeEl = (tagName = 'div', id = '') => {
      const attrs = new Map();
      const evs = new Map();
      const clsSet = new Set();
      let innerHtmlStr = '';
      const node = {
        tagName: String(tagName || 'div').toUpperCase(),
        nodeType: 1,
        id: id || '',
        style: { setProperty() {}, removeProperty() {}, getPropertyValue() { return ''; }, getPropertyPriority() { return ''; }, display: '' },
        children: [], options: [], selectedOptions: [], hidden: false, disabled: false,
        textContent: '', value: '', title: '', className: '', dataset: {},
        parentElement: null, nextElementSibling: null, isConnected: true,
        classList: {
          add(c) { clsSet.add(c); node.className = Array.from(clsSet).join(' '); },
          remove(c) { clsSet.delete(c); node.className = Array.from(clsSet).join(' '); },
          toggle(c, f) { if (f === undefined ? !clsSet.has(c) : f) clsSet.add(c); else clsSet.delete(c); node.className = Array.from(clsSet).join(' '); },
          contains(c) { return clsSet.has(c); }
        },
        addEventListener(k, fn) { if (!evs.has(k)) evs.set(k, []); evs.get(k).push(fn); },
        removeEventListener(k, fn) { evs.get(k)?.splice?.(evs.get(k).indexOf(fn), 1); },
        dispatchEvent(ev) { for (const fn of (evs.get(ev?.type) || [])) fn(ev || { type: '' }); },
        click() { node.dispatchEvent({ type: 'click', stopPropagation() {}, preventDefault() {} }); },
        focus() {},
        setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'id') { node.id = String(v); elements.set(node.id, node); } },
        getAttribute(k) { return attrs.get(k) ?? null; },
        removeAttribute(k) { attrs.delete(k); },
        appendChild(c) {
          if (c) {
            if (c.parentElement && c.parentElement !== node) {
              const prevIdx = c.parentElement.children.indexOf(c);
              if (prevIdx >= 0) c.parentElement.children.splice(prevIdx, 1);
              c.parentElement.firstChild = c.parentElement.children[0] || null;
            }
            c.parentElement = node;
            c.isConnected = node.isConnected;
            if (!node.children.includes(c)) node.children.push(c);
            else {
              const curIdx = node.children.indexOf(c);
              if (curIdx >= 0) { node.children.splice(curIdx, 1); node.children.push(c); }
            }
            node.firstChild = node.children[0] || null;
            if (node.options && !node.options.includes(c)) node.options.push(c);
          }
          return c;
        },
        insertBefore(c, ref) {
          if (!c) return c;
          if (c.parentElement) {
            const prevIdx = c.parentElement.children.indexOf(c);
            if (prevIdx >= 0) c.parentElement.children.splice(prevIdx, 1);
            c.parentElement.firstChild = c.parentElement.children[0] || null;
          }
          c.parentElement = node;
          c.isConnected = node.isConnected;
          const idx = ref ? node.children.indexOf(ref) : -1;
          if (idx >= 0) {
            node.children.splice(idx, 0, c);
            c.nextElementSibling = ref;
          } else {
            node.children.push(c);
          }
          node.firstChild = node.children[0] || null;
          return c;
        },
        replaceChildren(...items) { node.children = items.filter(Boolean); if (node.options) node.options = items.filter(Boolean); },
        remove() {
          if (node.parentElement) {
            const i = node.parentElement.children.indexOf(node);
            if (i >= 0) node.parentElement.children.splice(i, 1);
            node.parentElement = null;
          }
          node.isConnected = false;
        },
        contains(other) { return other === node || node.children.includes(other); },
        matches() { return false; }, closest() { return null; },
        querySelector() { return null; }, querySelectorAll() { return []; },
        getBoundingClientRect() { return { left: 0, top: 0, width: 100, height: 24, right: 100, bottom: 24 }; }
      };
      Object.defineProperty(node, 'innerHTML', {
        get() { return innerHtmlStr; },
        set(val) {
          innerHtmlStr = String(val || '');
          const ids = Array.from(innerHtmlStr.matchAll(/id=["']([^"']+)["']/g)).map(m => m[1]);
          for (const childId of ids) {
            if (!elements.has(childId)) {
              const cNode = makeEl('div', childId);
              node.appendChild(cNode);
            }
          }
        }
      });
      if (id) elements.set(id, node);
      return node;
    };
    const host = makeEl('div', 'ag-host');
    const attachMockShadow = (targetNode) => {
      const sr = {
        getElementById(id) { return elements.get(id) || makeEl('div', id); },
        querySelector() { return null; },
        querySelectorAll() { return []; },
        appendChild(c) { return targetNode.appendChild(c); }
      };
      return sr;
    };
    host.attachShadow = () => attachMockShadow(host);
    const bodyNode = makeEl('body', 'body');
    const sidebarWrap = makeEl('div', 'native-sidebar-wrap');
    const nativeSettingsBtn = makeEl('button', 'native-settings-btn');
    nativeSettingsBtn.setAttribute('data-testid', 'settings-button');
    sidebarWrap.appendChild(nativeSettingsBtn);
    bodyNode.appendChild(sidebarWrap);

    const winListeners = new Map();
    let overviewIdx = 0;
    let firstEl = true;
    const sandbox = {
      location: { protocol: 'https:', hostname: '127.0.0.1', pathname: '/c/11111111-1111-1111-1111-111111111111' },
      document: {
        body: bodyNode,
        createElement: (tag) => {
          if (firstEl) { firstEl = false; return host; }
          const n = makeEl(tag);
          n.ownerDocument = sandbox.document;
          n.attachShadow = () => attachMockShadow(n);
          return n;
        },
        createElementNS: (_ns, tag) => {
          const n = makeEl(tag);
          n.ownerDocument = sandbox.document;
          return n;
        },
        getElementById: (id) => elements.get(id) || null,
        documentElement: { appendChild() {}, classList: { add() {}, remove() {}, contains() { return false; } } },
        addEventListener() {},
        removeEventListener() {},
        querySelector: (sel) => (String(sel).includes('settings-button') ? nativeSettingsBtn : null),
        querySelectorAll: (sel) => (String(sel).includes('settings-button') ? [nativeSettingsBtn] : []),
        hidden: false
      },
      window: {
        __APP_CONFIG__: { csrfToken: 'qs-csrf' },
        addEventListener(type, fn) { if (!winListeners.has(type)) winListeners.set(type, new Set()); winListeners.get(type).add(fn); },
        removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); },
        dispatchEvent(ev = {}) {
          const type = ev.type || ev;
          for (const fn of Array.from(winListeners.get(type) || [])) fn(ev);
        },
        contextMeterAPI: {
          getSettings: async () => ({
            ok: true,
            autoQuotaRefreshEnabled,
            sidebarAccountWidgetEnabled: true,
            uiPreferences: { autoQuotaRefreshEnabled, sidebarAccountWidgetEnabled: true }
          }),
          getQuota: async (opts) => (typeof onGetQuota === 'function' ? await onGetQuota(opts) : { ok: true, data: { ok: true, pools: [] } }),
          getTokenHistory: async () => ({ ok: true, data: { totalTokens: 0, dailyMap: {} } }),
          getAccountsOverview: async () => {
            const cur = overviewSequence[Math.min(overviewIdx, Math.max(0, overviewSequence.length - 1))];
            overviewIdx += 1;
            return typeof cur === 'function' ? await cur(overviewIdx) : cur;
          },
          accountsAction: async (payload) => {
            if (payload?.action === 'switch' && typeof onSwitchAction === 'function') {
              return await onSwitchAction(payload);
            }
            if (payload?.action === 'preview_tools') return { ok: true, available: false, count: 0 };
            return { ok: true };
          }
        }
      },
      matchMedia: () => ({ matches: false }),
      __AGContextMeterCore: core,
      AbortController,
      Date,
      CustomEvent: class CustomEvent { constructor(type, init = {}) { this.type = type; this.detail = init.detail || null; } },
      setTimeout: useRealTimers ? setTimeout : () => 1,
      clearTimeout: useRealTimers ? clearTimeout : () => {},
      setInterval: () => 1,
      clearInterval() {},
      fetch: async () => ({ ok: true, json: async () => ({ generatorMetadata: [] }) })
    };
    vm.createContext(sandbox);
    vm.runInContext(RENDERER_SOURCE, sandbox);
    return { api: sandbox.__AGContextMeter, sandbox, elements, getOverviewCalls: () => overviewIdx };
  };

  const makeOverviewObj = (activeEmail, pendingTarget = null) => ({
    ok: true,
    activeAccountEmail: activeEmail,
    activeAccountScopeKey: accountsMod.buildAccountScopeKey(activeEmail),
    pendingRestartTargetEmail: pendingTarget,
    pendingManualRestart: false,
    switchInProgress: false,
    accounts: [
      { accountId: scopeA, accountScopeKey: scopeA, email: emailA, maskedEmail: emailA, name: 'Alpha', isActive: activeEmail === emailA, pendingRestartTarget: pendingTarget === emailA, hasRefreshToken: true },
      { accountId: scopeB, accountScopeKey: scopeB, email: emailB, maskedEmail: emailB, name: 'Beta', isActive: activeEmail === emailB, pendingRestartTarget: pendingTarget === emailB, hasRefreshToken: true }
    ],
    autoSwitch: { enabled: false },
    autoSwitchStatus: { state: 'disabled' },
    quotaIntervals: []
  });

  const seenQuotaCallsC1 = [];
  const h1 = await runRendererSwitchHarness({
    overviewSequence: [makeOverviewObj(emailA)],
    onGetQuota: async (opts) => {
      seenQuotaCallsC1.push(opts);
      if (opts?.source === 'post_switch_sync') {
        return {
          ok: true,
          data: {
            ok: true,
            fromCacheOnly: true,
            dataFreshness: 'auto_quota_gated_cache',
            email: emailA,
            accountScopeKey: scopeA,
            fetchedAtMs: Date.now(),
            snapshot: makeSnapForEmail(emailA, 0.35)
          }
        };
      }
      return {
        ok: true,
        data: {
          ok: true,
          email: emailA,
          accountScopeKey: scopeA,
          fetchedAtMs: Date.now(),
          snapshot: makeSnapForEmail(emailA, 0.88)
        }
      };
    },
    onSwitchAction: async () => ({
      ok: true,
      email: emailB,
      accountScopeKey: scopeB,
      verifiedEffective: true,
      restartPending: false,
      overview: makeOverviewObj(emailB)
    })
  });
  try {
    h1.api.setAccountsOverviewForTest(makeOverviewObj(emailA));
    await h1.api.refreshQuotaForTest(true);
    const swUiRes = await h1.api.triggerSmoothAccountSwitchForTest(emailB, { source: 'sidebar' });
    assert.equal(swUiRes.ok, true);
    await new Promise((r) => setTimeout(r, 30));
    const postSwitchCall = seenQuotaCallsC1.find(c => c?.source === 'post_switch_sync');
    assert.ok(postSwitchCall, '原地切号后应触发 post_switch_sync');
    assert.equal(postSwitchCall.expectedAccountScopeKey, scopeB, 'post_switch_sync 必须携带新账号 scopeB 而非旧账号 scopeA');
    assert.equal(h1.api.getAccountsTabStateForTest().activeEmail, emailB, '前端活跃账号必须保持为新账号 B');
    assert.equal(h1.elements.get('ag-sa-name')?.textContent, 'Beta', '左下角昵称必须同步切换为 Beta');
    assert.equal(h1.elements.get('ag-sa-sub')?.textContent, emailB, '左下角邮箱必须同步切换为 B');
  } finally {
    h1.api.dispose();
  }

  const h2 = await runRendererSwitchHarness({
    overviewSequence: [makeOverviewObj(emailB, null)]
  });
  try {
    h2.api.setAccountsOverviewForTest(makeOverviewObj(emailA, emailB));
    assert.equal(h2.api.getAccountsTabStateForTest().activeEmail, emailA);
    assert.equal(h2.elements.get('ag-sa-name')?.textContent, 'Alpha');
    h2.sandbox.window.dispatchEvent({ type: 'ag-context-meter:transport-ready' });
    for (let i = 0; i < 30; i += 1) {
      if (h2.api.getAccountsTabStateForTest().activeEmail === emailB) break;
      await new Promise((r) => setTimeout(r, 15));
    }
    assert.equal(h2.getOverviewCalls(), 1, 'transport-ready 遇到未核验的 pendingRestartTargetEmail 时必须重新拉取一次概览');
    assert.equal(h2.api.getAccountsTabStateForTest().activeEmail, emailB, 'transport-ready 时若仍有 pendingRestartTargetEmail，无需点击左下角也必须自动刷新为 B');
    assert.equal(h2.elements.get('ag-sa-name')?.textContent, 'Beta', 'transport-ready 对账后左下角昵称必须自动更新为 Beta');
    assert.equal(h2.elements.get('ag-sa-sub')?.textContent, emailB, 'transport-ready 对账后左下角邮箱必须自动更新为 B');
  } finally {
    h2.api.dispose();
  }

  const h3 = await runRendererSwitchHarness({
    autoQuotaRefreshEnabled: false,
    useRealTimers: true,
    overviewSequence: [makeOverviewObj(emailA, emailB), makeOverviewObj(emailB, null)]
  });
  try {
    for (let i = 0; i < 80; i += 1) {
      if (h3.api.getAccountsTabStateForTest().activeEmail === emailB) break;
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.equal(h3.api.getAccountsTabStateForTest().activeEmail, emailB, '关闭自动查额度时，启动兜底重核也必须在重启就绪后自动切到新账号 B');
    assert.equal(h3.elements.get('ag-sa-name')?.textContent, 'Beta', '兜底重核完成后左下角昵称必须自动更新为 Beta');
    assert.equal(h3.elements.get('ag-sa-sub')?.textContent, emailB, '兜底重核完成后左下角邮箱必须自动更新为 B');
  } finally {
    h3.api.dispose();
  }
});

test('Issue #296 回归: meter-main accounts-action openExternal 不抛 ReferenceError 且兼容 Electron 与纯 Node 回退', async (t) => {
  const Module = require('node:module');
  const mainPath = require.resolve('../lib/meter-main');
  const mainSrc = fs.readFileSync(mainPath, 'utf8');

  assert.match(mainSrc, /\blet\s+shell\s*=\s*null\s*;/, 'meter-main.js 顶部必须声明 let shell = null;');
  assert.match(mainSrc, /\bshell\s*=\s*electron\.shell\s*\|\|\s*null\s*;/, 'meter-main.js 必须在 Electron 加载块内安全赋值 shell = electron.shell || null;');

  const testAuthUrl = 'https://accounts.google.com/o/oauth2/v2/auth?client_id=test-296&state=ok';
  const frame = { url: 'http://127.0.0.1:59321/chat' };
  const ipcEvent = { senderFrame: frame, sender: { mainFrame: frame } };

  {
    const meterMain = require('../lib/meter-main');
    const ipcHandlers = new Map();
    meterMain.registerMeterIpcHandlers({ handle: (ch, fn) => ipcHandlers.set(ch, fn) });
    const accountsActionIpc = ipcHandlers.get('context-meter:accounts-action');
    assert.equal(typeof accountsActionIpc, 'function', '必须已注册 context-meter:accounts-action IPC');

    const fallbackUrls = [];
    const mgrMock = t.mock.method(accountsMod, 'getSharedAccountsManager', () => ({ getOverviewState: () => ({ accounts: [] }) }));
    const osFallbackMock = t.mock.method(accountsMod, 'openExternalUrlWithOsFallback', (u) => {
      fallbackUrls.push(u);
      return true;
    });
    const dispatchMock = t.mock.method(accountsMod, 'dispatchAccountsAction', async (_mgr, _payload, opts) => {
      assert.equal(typeof opts?.openExternal, 'function', 'dispatchAccountsAction 必须收到 openExternal 回调');
      const opened = await Promise.resolve(opts.openExternal(testAuthUrl));
      return { ok: true, opened };
    });
    try {
      const res = await accountsActionIpc(ipcEvent, { action: 'oauth_login' });
      assert.equal(res.ok, true, `纯 Node 回退下 accounts-action 不应报错，实际: ${JSON.stringify(res)}`);
      assert.equal(res.opened, true);
      assert.deepEqual(fallbackUrls, [testAuthUrl], '纯 Node 环境下 openExternal 必须安全回退到 openExternalUrlWithOsFallback');
    } finally {
      dispatchMock.mock.restore();
      osFallbackMock.mock.restore();
      mgrMock.mock.restore();
    }
  }

  {
    const prevCachedMain = require.cache[mainPath];
    const origLoad = Module._load;
    const electronOpenedUrls = [];
    const fakeElectron = {
      ipcMain: null,
      app: null,
      Menu: null,
      nativeTheme: null,
      shell: {
        openExternal: async (u) => {
          electronOpenedUrls.push(u);
          return true;
        }
      }
    };
    const fallbackUrls = [];
    const mgrMock = t.mock.method(accountsMod, 'getSharedAccountsManager', () => ({ getOverviewState: () => ({ accounts: [] }) }));
    const osFallbackMock = t.mock.method(accountsMod, 'openExternalUrlWithOsFallback', (u) => {
      fallbackUrls.push(u);
      return true;
    });
    const dispatchMock = t.mock.method(accountsMod, 'dispatchAccountsAction', async (_mgr, _payload, opts) => {
      assert.equal(typeof opts?.openExternal, 'function');
      const opened = await Promise.resolve(opts.openExternal(testAuthUrl));
      return { ok: true, opened };
    });
    try {
      delete require.cache[mainPath];
      Module._load = function patchedElectronLoad(request, parent, isMain) {
        if (request === 'electron') return fakeElectron;
        return origLoad.call(this, request, parent, isMain);
      };
      const electronMeterMain = require(mainPath);
      const ipcHandlers = new Map();
      electronMeterMain.registerMeterIpcHandlers({ handle: (ch, fn) => ipcHandlers.set(ch, fn) });
      const accountsActionIpc = ipcHandlers.get('context-meter:accounts-action');
      const res = await accountsActionIpc(ipcEvent, { action: 'oauth_login' });
      assert.equal(res.ok, true, `Electron 环境下 accounts-action 不应报错，实际: ${JSON.stringify(res)}`);
      assert.equal(res.opened, true);
      assert.deepEqual(electronOpenedUrls, [testAuthUrl], 'Electron 环境下必须优先调用 electron.shell.openExternal');
      assert.deepEqual(fallbackUrls, [], 'Electron shell.openExternal 可用时不应回退到 OS fallback');
    } finally {
      Module._load = origLoad;
      if (prevCachedMain) {
        require.cache[mainPath] = prevCachedMain;
      } else {
        delete require.cache[mainPath];
      }
      dispatchMock.mock.restore();
      osFallbackMock.mock.restore();
      mgrMock.mock.restore();
    }
  }
});

test('refreshAccountQuota 身份核验与缓存/切号锁保护：中途切号不污染账号A及SQLite账本、缺失/错配邮箱拒绝、缓存与切号锁不误报updated', async () => {
  const collectorMod = require('../lib/meter-collector');
  const quotaLedgerMod = require('../lib/meter-quota-ledger');
  const tmpDir = makeTempDir('acv-refresh-identity-guard-');
  const emailA = 'account.alpha@example.com';
  const emailB = 'account.beta@example.com';
  const scopeA = accountsMod.buildAccountScopeKey(emailA);
  const scopeB = accountsMod.buildAccountScopeKey(emailB);
  const origin = 'https://127.0.0.1:59821';
  const t0 = Date.UTC(2026, 11, 20, 10, 0, 0);
  const reset5hIso = new Date(t0 + 4 * 3600 * 1000).toISOString();
  const reset7dIso = new Date(t0 + 6 * 24 * 3600 * 1000).toISOString();

  const makeUserStatus = (email, tierId, tierName) => ({
    userStatus: {
      email,
      name: email === emailA ? 'Account Alpha' : 'Account Beta',
      userTier: { id: tierId, name: tierName },
      cascadeModelConfigData: { clientModelConfigs: [] }
    }
  });
  const makeQuotaSummary = (g5h, g7d) => ({
    response: {
      groups: [
        {
          displayName: 'Gemini Models',
          buckets: [
            { bucketId: 'gemini-5h', window: '5h', remainingFraction: g5h, resetTime: reset5hIso },
            { bucketId: 'gemini-weekly', window: 'weekly', remainingFraction: g7d, resetTime: reset7dIso }
          ]
        }
      ]
    }
  });

  collectorMod.resetQuotaHostCacheForTest();
  let currentHost = { email: emailA, tierId: 'g1-pro-tier', tierName: 'AI Pro', g5h: 0.9, g7d: 0.95 };

  try {
    const mgr = accountsMod.createAccountsManager({
      stateDir: tmpDir,
      hostOnlyBoundary: true,
      fetchActiveHostSnapshot: async ({ force, manual, accountScopeKey, nowMs }) => collectorMod.fetchQuotaSnapshotFromHost({
        origin,
        force: Boolean(force),
        manual: manual !== false,
        source: 'manual_account_refresh',
        expectedAccountScopeKey: accountScopeKey,
        nowMs,
        bypassAutoQuotaGateForTest: true,
        connect: async () => ({
          call: async (method) => (
            method === 'GetUserStatus'
              ? makeUserStatus(currentHost.email, currentHost.tierId, currentHost.tierName)
              : makeQuotaSummary(currentHost.g5h, currentHost.g7d)
          )
        })
      })
    });

    const st = mgr.loadStore();
    st.accounts[emailA] = {
      email: emailA,
      name: 'Account Alpha',
      accountScopeKey: scopeA,
      credential: {}
    };
    st.accounts[emailB] = {
      email: emailB,
      name: 'Account Beta',
      accountScopeKey: scopeB,
      credential: {}
    };
    st.activeAccountEmail = emailA;
    mgr.saveStore(st);

    // 1) 正常刷新账号 A，建立基线（0.9 / AI Pro / 2 条 SQLite 账本快照：5h + weekly）
    const initRes = await mgr.refreshAccountQuota(emailA, { force: true, manual: true, nowMs: t0 });
    assert.equal(initRes.ok, true);
    assert.equal(initRes.status, 'updated');
    assert.equal(mgr.loadStore().accounts[emailA].tierName, 'AI Pro');
    assert.equal(
      initRes.account.quotaSnapshot.pools[0].buckets.find(b => b.windowKey === '5h').remainingFraction,
      0.9
    );
    const readLedger = () => JSON.parse(quotaLedgerMod.exportQuotaLedgerJson({ stateDir: tmpDir, accountScopeKey: scopeA }));
    const ledgerBefore = readLedger();
    assert.equal(ledgerBefore.snapshots.length, 2, '基线应写入 5h 与 weekly 共 2 条快照');

    // 2) 宿主中途切换到账号 B（0.2 / Google AI Ultra），再次刷新账号 A 必须被拒绝且不污染账号 A 与账本
    currentHost = { email: emailB, tierId: 'g1-ultra-tier', tierName: 'Google AI Ultra', g5h: 0.2, g7d: 0.4 };
    const switchMismatchRes = await mgr.refreshAccountQuota(emailA, { force: true, manual: true, nowMs: t0 + 60000 });
    assert.equal(switchMismatchRes.ok, false);
    assert.equal(switchMismatchRes.status, 'error');
    assert.equal(switchMismatchRes.accountIdentityMismatch, true);
    assert.equal(switchMismatchRes.reason, 'account_mismatch');

    const storeAfterSwitch = mgr.loadStore();
    assert.equal(storeAfterSwitch.accounts[emailA].tierName, 'AI Pro', '账号 A 档位不得被账号 B 覆盖');
    assert.equal(
      storeAfterSwitch.accounts[emailA].quotaSnapshot.pools[0].buckets.find(b => b.windowKey === '5h').remainingFraction,
      0.9,
      '账号 A 5h 剩余额度必须保持 0.9'
    );
    const ledgerAfterSwitch = readLedger();
    assert.equal(ledgerAfterSwitch.snapshots.length, 2, '中途切号不得向账号 A 账本写入跨账号快照');
    assert.deepEqual(ledgerAfterSwitch.slots, ledgerBefore.slots, '中途切号不得改变账号 A 账本槽位');
    assert.equal(
      ledgerAfterSwitch.slots.every(s => Number(s.consumed_pct || s.consumed_pp || 0) === 0),
      true,
      '中途切号不得在账号 A 账本中捏造消耗下降'
    );

    // 3) 即使自定义 hostFetcher 返回 ok:true，只要缺失 email、错配 email、错配 accountScopeKey、accountSwitched:true 或 identityVerified:false 都必须拒绝
    const sampleSnap = storeAfterSwitch.accounts[emailA].quotaSnapshot;
    const missingEmailRes = await mgr.refreshAccountQuota(emailA, {
      force: true,
      manual: true,
      nowMs: t0 + 120000,
      fetchActiveHostSnapshot: async () => ({ ok: true, accountScopeKey: scopeA, fetchedAtMs: t0 + 120000, snapshot: sampleSnap })
    });
    assert.equal(missingEmailRes.ok, false);
    assert.equal(missingEmailRes.reason, 'unverified_account');

    const wrongEmailRes = await mgr.refreshAccountQuota(emailA, {
      force: true,
      manual: true,
      nowMs: t0 + 130000,
      fetchActiveHostSnapshot: async () => ({ ok: true, email: emailB, accountScopeKey: scopeA, fetchedAtMs: t0 + 130000, snapshot: sampleSnap })
    });
    assert.equal(wrongEmailRes.ok, false);
    assert.equal(wrongEmailRes.reason, 'account_mismatch');

    const wrongScopeRes = await mgr.refreshAccountQuota(emailA, {
      force: true,
      manual: true,
      nowMs: t0 + 140000,
      fetchActiveHostSnapshot: async () => ({ ok: true, email: emailA, accountScopeKey: scopeB, fetchedAtMs: t0 + 140000, snapshot: sampleSnap })
    });
    assert.equal(wrongScopeRes.ok, false);
    assert.equal(wrongScopeRes.reason, 'account_mismatch');

    const switchedFlagRes = await mgr.refreshAccountQuota(emailA, {
      force: true,
      manual: true,
      nowMs: t0 + 150000,
      fetchActiveHostSnapshot: async () => ({ ok: true, email: emailA, accountScopeKey: scopeA, accountSwitched: true, fetchedAtMs: t0 + 150000, snapshot: sampleSnap })
    });
    assert.equal(switchedFlagRes.ok, false);
    assert.equal(switchedFlagRes.reason, 'account_switched');

    const unverifiedFlagRes = await mgr.refreshAccountQuota(emailA, {
      force: true,
      manual: true,
      nowMs: t0 + 160000,
      fetchActiveHostSnapshot: async () => ({ ok: true, email: emailA, accountScopeKey: scopeA, identityVerified: false, fetchedAtMs: t0 + 160000, snapshot: sampleSnap })
    });
    assert.equal(unverifiedFlagRes.ok, false);
    assert.equal(unverifiedFlagRes.reason, 'unverified_account');

    // 4) 非实时缓存响应（fromCacheOnly: true, dataFreshness: 'auto_quota_gated_cache'）不得返回 ok:true / status:'updated' 且不写账本
    const cachedRes = await mgr.refreshAccountQuota(emailA, {
      force: true,
      manual: true,
      nowMs: t0 + 170000,
      fetchActiveHostSnapshot: async () => ({
        ok: true,
        email: emailA,
        accountScopeKey: scopeA,
        identityVerified: true,
        fromCacheOnly: true,
        dataFreshness: 'auto_quota_gated_cache',
        fetchedAtMs: t0,
        snapshot: sampleSnap
      })
    });
    assert.equal(cachedRes.ok, false);
    assert.equal(cachedRes.status, 'cached');
    assert.notEqual(cachedRes.status, 'updated');
    assert.equal(mgr.getAccountRefreshStatus(emailA).state, 'cached');
    assert.equal(readLedger().snapshots.length, 2);

    // 5) 切号锁激活导致 syncActiveHostQuotaSnapshot 返回 null 时，不得记录 state:'updated' 或返回 ok:true
    const switchLockPath = mgr.getPaths().switchLockPath;
    fs.writeFileSync(switchLockPath, JSON.stringify({ pid: process.pid, acquiredAtMs: Date.now() }), 'utf8');
    try {
      const lockedRes = await mgr.refreshAccountQuota(emailA, {
        force: true,
        manual: true,
        nowMs: t0 + 180000,
        fetchActiveHostSnapshot: async () => ({
          ok: true,
          email: emailA,
          accountScopeKey: scopeA,
          identityVerified: true,
          fetchedAtMs: t0 + 180000,
          snapshot: sampleSnap
        })
      });
      assert.equal(lockedRes.ok, false);
      assert.equal(lockedRes.status, 'blocked');
      assert.equal(lockedRes.reason, 'switch_lock_active');
      assert.equal(lockedRes.switchLocked, true);
      assert.notEqual(mgr.getAccountRefreshStatus(emailA).state, 'updated');
      assert.equal(mgr.getAccountRefreshStatus(emailA).state, 'blocked');
    } finally {
      try { fs.unlinkSync(switchLockPath); } catch {}
    }

    assert.equal(
      readLedger().snapshots.length,
      2,
      '所有被拒绝的刷新路径完成后，账号 A SQLite 账本快照总数仍应为 2'
    );
  } finally {
    collectorMod.resetQuotaHostCacheForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('被动轮询渲染层与采集器联合回归：宿主从 A 切到 B 后连续两次被动轮询应收敛到 B，不展示跨账号缓存且显式刷新仍严格拒绝', async () => {
  const vm = require('node:vm');
  const collectorMod = require('../lib/meter-collector');
  const accountsMod = require('../lib/meter-accounts');
  const core = require('../lib/meter-core');
  const RENDERER_SOURCE = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-renderer.js'), 'utf8');

  collectorMod.resetQuotaHostCacheForTest();

  const emailA = 'passive.alpha@example.com';
  const emailB = 'passive.beta@example.com';
  const scopeA = accountsMod.buildAccountScopeKey(emailA);
  const scopeB = accountsMod.buildAccountScopeKey(emailB);
  const origin = 'https://127.0.0.1:59441';
  const t0 = 1776000000000;

  let hostEmail = emailA;
  let hostTierId = 'g1-pro-tier';
  let hostTierName = 'Google AI Pro';
  let hostFrac5h = 0.85;
  let hostFrac7d = 0.90;
  let hostNowMs = t0;

  const makeUserStatus = (email, tierId, tierName) => ({
    userStatus: {
      email,
      userTier: { id: tierId, name: tierName },
      planStatus: { planInfo: { planName: tierName } },
      cascadeModelConfigData: {
        clientModelConfigs: [
          {
            label: 'Gemini 3.1 Pro (High)',
            modelOrAlias: { model: 'MODEL_PLACEHOLDER_M37' },
            quotaInfo: { remainingFraction: hostFrac5h, resetTime: new Date(hostNowMs + 3 * 3600 * 1000).toISOString() }
          }
        ],
        clientModelSorts: []
      }
    }
  });
  const makeQuotaSummary = (frac5h, frac7d) => ({
    response: {
      groups: [
        {
          groupId: 'shared_gemini_main',
          models: ['MODEL_PLACEHOLDER_M37'],
          buckets: [
            {
              bucketId: 'b_5h',
              remainingFraction: frac5h,
              resetTime: new Date(hostNowMs + 3 * 3600 * 1000).toISOString(),
              windowDurationSeconds: 18000
            },
            {
              bucketId: 'b_7d',
              remainingFraction: frac7d,
              resetTime: new Date(hostNowMs + 72 * 3600 * 1000).toISOString(),
              windowDurationSeconds: 604800
            }
          ]
        }
      ]
    }
  });
  const fakeConnect = async () => ({
    call: async (method) => {
      if (method === 'GetUserStatus') return makeUserStatus(hostEmail, hostTierId, hostTierName);
      return makeQuotaSummary(hostFrac5h, hostFrac7d);
    }
  });

  const elements = new Map();
  const makeEl = (tagName = 'div', id = '') => {
    const attrs = new Map();
    const evs = new Map();
    const clsSet = new Set();
    let innerHtmlStr = '';
    const node = {
      tagName: String(tagName || 'div').toUpperCase(),
      nodeType: 1,
      id: id || '',
      style: { setProperty() {}, removeProperty() {}, getPropertyValue() { return ''; }, getPropertyPriority() { return ''; }, display: '' },
      children: [], options: [], selectedOptions: [], hidden: false, disabled: false,
      textContent: '', value: '', title: '', className: '', dataset: {},
      parentElement: null, nextElementSibling: null, isConnected: true,
      classList: {
        add(c) { clsSet.add(c); node.className = Array.from(clsSet).join(' '); },
        remove(c) { clsSet.delete(c); node.className = Array.from(clsSet).join(' '); },
        toggle(c, f) { if (f === undefined ? !clsSet.has(c) : f) clsSet.add(c); else clsSet.delete(c); node.className = Array.from(clsSet).join(' '); },
        contains(c) { return clsSet.has(c); }
      },
      addEventListener(k, fn) { if (!evs.has(k)) evs.set(k, []); evs.get(k).push(fn); },
      removeEventListener(k, fn) { evs.get(k)?.splice?.(evs.get(k).indexOf(fn), 1); },
      dispatchEvent(ev) { for (const fn of (evs.get(ev?.type) || [])) fn(ev || { type: '' }); },
      click() { node.dispatchEvent({ type: 'click', stopPropagation() {}, preventDefault() {} }); },
      focus() {},
      setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'id') { node.id = String(v); elements.set(node.id, node); } },
      getAttribute(k) { return attrs.get(k) ?? null; },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(c) {
        if (c) {
          c.parentElement = node;
          c.isConnected = node.isConnected;
          if (!node.children.includes(c)) node.children.push(c);
          node.firstChild = node.children[0] || null;
          if (node.options && !node.options.includes(c)) node.options.push(c);
        }
        return c;
      },
      insertBefore(c, ref) {
        if (!c) return c;
        c.parentElement = node;
        c.isConnected = node.isConnected;
        const idx = ref ? node.children.indexOf(ref) : -1;
        if (idx >= 0) node.children.splice(idx, 0, c);
        else node.children.push(c);
        node.firstChild = node.children[0] || null;
        return c;
      },
      replaceChildren(...items) { node.children = items.filter(Boolean); if (node.options) node.options = items.filter(Boolean); },
      remove() { node.isConnected = false; },
      contains(other) { return other === node || node.children.includes(other); },
      matches() { return false; }, closest() { return null; },
      querySelector() { return null; }, querySelectorAll() { return []; },
      getBoundingClientRect() { return { left: 0, top: 0, width: 100, height: 24, right: 100, bottom: 24 }; }
    };
    Object.defineProperty(node, 'innerHTML', {
      get() { return innerHtmlStr; },
      set(val) {
        innerHtmlStr = String(val || '');
        const ids = Array.from(innerHtmlStr.matchAll(/id=["']([^"']+)["']/g)).map(m => m[1]);
        for (const childId of ids) {
          if (!elements.has(childId)) {
            node.appendChild(makeEl('div', childId));
          }
        }
      }
    });
    if (id) elements.set(id, node);
    return node;
  };

  const host = makeEl('div', 'ag-host');
  const attachMockShadow = (targetNode) => ({
    getElementById(id) { return elements.get(id) || makeEl('div', id); },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    appendChild(c) { return targetNode.appendChild(c); }
  });
  host.attachShadow = () => attachMockShadow(host);
  const bodyNode = makeEl('body', 'body');
  let firstEl = true;

  const seenGetQuotaOpts = [];
  const seenCollectorResults = [];
  let overrideNextGetQuota = null;

  const sandbox = {
    location: { protocol: 'https:', hostname: '127.0.0.1', pathname: '/c/22222222-2222-2222-2222-222222222222' },
    document: {
      body: bodyNode,
      createElement: (tag) => {
        if (firstEl) { firstEl = false; return host; }
        const n = makeEl(tag);
        n.ownerDocument = sandbox.document;
        n.attachShadow = () => attachMockShadow(n);
        return n;
      },
      createElementNS: (_ns, tag) => {
        const n = makeEl(tag);
        n.ownerDocument = sandbox.document;
        return n;
      },
      getElementById: (id) => elements.get(id) || null,
      documentElement: { appendChild() {}, classList: { add() {}, remove() {}, contains() { return false; } } },
      addEventListener() {},
      removeEventListener() {},
      querySelector() { return null; },
      querySelectorAll() { return []; },
      hidden: false
    },
    window: {
      __APP_CONFIG__: { csrfToken: 'qs-csrf' },
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent() {},
      contextMeterAPI: {
        getSettings: async () => ({
          ok: true,
          autoQuotaRefreshEnabled: true,
          uiPreferences: { autoQuotaRefreshEnabled: true }
        }),
        getQuota: async (opts) => {
          seenGetQuotaOpts.push(opts);
          if (typeof overrideNextGetQuota === 'function') {
            const fn = overrideNextGetQuota;
            overrideNextGetQuota = null;
            return await fn(opts);
          }
          const res = await collectorMod.fetchQuotaSnapshotFromHost({
            origin,
            force: opts?.force === true,
            manual: opts?.manual === true,
            isBackground: opts?.isBackground === true,
            source: opts?.source,
            ...(typeof opts?.expectedAccountScopeKey === 'string' ? { expectedAccountScopeKey: opts.expectedAccountScopeKey } : {}),
            nowMs: hostNowMs,
            connect: fakeConnect
          });
          const { _raw, ...safeData } = res;
          seenCollectorResults.push(safeData);
          return { ok: true, data: safeData };
        },
        getTokenHistory: async () => ({ ok: true, data: { totalTokens: 0, dailyMap: {} } }),
        getAccountsOverview: async () => ({ ok: true, accounts: [] }),
        accountsAction: async () => ({ ok: true })
      }
    },
    matchMedia: () => ({ matches: false }),
    __AGContextMeterCore: core,
    AbortController,
    Date,
    CustomEvent: class CustomEvent { constructor(type, init = {}) { this.type = type; this.detail = init.detail || null; } },
    setTimeout: () => 1,
    clearTimeout: () => {},
    setInterval: () => 1,
    clearInterval() {},
    fetch: async () => ({ ok: true, json: async () => ({ generatorMetadata: [] }) })
  };

  vm.createContext(sandbox);
  vm.runInContext(RENDERER_SOURCE, sandbox);
  const api = sandbox.__AGContextMeter;

  try {
    // 初始轮询：宿主处于账号 A（0.85）
    hostNowMs = t0;
    await api.refreshQuotaForTest(false, { source: 'auto_poll', isBackground: false, _legacyTestBypass: true });
    const stateA = api.getQuotaGenerationStateForTest();
    assert.equal(seenGetQuotaOpts[0].expectedAccountScopeKey, undefined, '被动轮询不得把旧账号 scope 作为显式 expectedAccountScopeKey 锁定');
    assert.equal(stateA.accountScopeKey, scopeA);
    assert.equal(stateA.error, null);
    assert.equal(stateA.snapshot.pools[0].buckets[0].remainingFraction, 0.85);

    // 宿主侧账号由 A 切换为 B（0.32）
    hostEmail = emailB;
    hostTierId = 'g1-ultra-tier';
    hostTierName = 'Google AI Ultra';
    hostFrac5h = 0.32;
    hostFrac7d = 0.78;

    // 显式指定 expectedAccountScopeKey: scopeA 的定向刷新仍必须严格拒绝，不得混写缓存
    const explicitMismatch = await collectorMod.fetchQuotaSnapshotFromHost({
      origin,
      force: true,
      manual: true,
      source: 'manual_account_refresh',
      expectedAccountScopeKey: scopeA,
      nowMs: t0 + 1000,
      connect: fakeConnect
    });
    assert.equal(explicitMismatch.ok, false);
    assert.equal(explicitMismatch.accountIdentityMismatch, true);
    assert.equal(explicitMismatch.accountSwitched, false);
    assert.equal(explicitMismatch.errorKind, 'account_mismatch');

    // 切换 A -> B 后第 1 次被动轮询（仍在 15s TTL 内）：若命中缓存也只能保留 A 的缓存于 A 名下，绝不得在 B 名下展示 A 的缓存
    hostNowMs = t0 + 5000;
    await api.refreshQuotaForTest(false, { source: 'bg_poll', isBackground: true, _legacyTestBypass: true });
    const statePoll1 = api.getQuotaGenerationStateForTest();
    assert.equal(seenGetQuotaOpts[1].expectedAccountScopeKey, undefined, '后台被动轮询不得发送 expectedAccountScopeKey');
    assert.equal(seenCollectorResults[1].cacheHit, true);
    assert.equal(statePoll1.accountScopeKey, scopeA, 'TTL 缓存命中 A 时作用域必须仍为 A，不得把 A 的缓存挂到 B 名下');
    assert.equal(statePoll1.snapshot.pools[0].buckets[0].remainingFraction, 0.85);
    assert.equal(statePoll1.error, null);

    // 切换 A -> B 后第 2 次被动轮询（TTL 过期后实时重探）：通过可信身份校验收敛到 B（0.32）
    hostNowMs = t0 + 20000;
    await api.refreshQuotaForTest(false, { source: 'bg_poll', isBackground: true, _legacyTestBypass: true });
    const statePoll2 = api.getQuotaGenerationStateForTest();
    assert.equal(seenGetQuotaOpts[2].expectedAccountScopeKey, undefined, '第 2 次被动轮询同样走可信重探路径');
    assert.equal(seenCollectorResults[2].ok, true);
    assert.equal(seenCollectorResults[2].accountSwitched, true);
    assert.equal(seenCollectorResults[2].accountIdentityMismatch, false);
    assert.equal(seenCollectorResults[2].accountScopeKey, scopeB);
    assert.equal(statePoll2.accountScopeKey, scopeB, '渲染层 UI 必须收敛到新账号 B');
    assert.equal(statePoll2.error, null);
    assert.equal(statePoll2.errorKind, null);
    assert.equal(statePoll2.snapshot.pools[0].buckets[0].remainingFraction, 0.32, '渲染层必须展示 B 的实时额度 0.32');

    // 第 3 次被动轮询（稳态 B）：持续保持在 B 且可正常更新额度
    hostFrac5h = 0.29;
    hostNowMs = t0 + 40000;
    await api.refreshQuotaForTest(false, { source: 'auto_poll', isBackground: false, _legacyTestBypass: true });
    const statePoll3 = api.getQuotaGenerationStateForTest();
    assert.equal(statePoll3.accountScopeKey, scopeB);
    assert.equal(statePoll3.error, null);
    assert.equal(statePoll3.snapshot.pools[0].buckets[0].remainingFraction, 0.29);

    // 额外防线：当渲染层已收敛到 B 时，若意外收到 A 的非实时缓存回包，绝不得把 A 的缓存额度展示出来或把作用域回退到 A
    overrideNextGetQuota = async () => ({
      ok: true,
      data: {
        ok: true,
        fromCacheOnly: true,
        dataFreshness: 'auto_quota_gated_cache',
        email: emailA,
        accountScopeKey: scopeA,
        identityVerified: true,
        fetchedAtMs: t0,
        snapshot: stateA.snapshot
      }
    });
    hostNowMs = t0 + 45000;
    await api.refreshQuotaForTest(false, { source: 'auto_poll', isBackground: false, _legacyTestBypass: true });
    const stateAfterCrossCache = api.getQuotaGenerationStateForTest();
    assert.equal(stateAfterCrossCache.accountScopeKey, scopeB, '跨账号非实时缓存回包不得将渲染层作用域回退到 A');
    assert.equal(stateAfterCrossCache.snapshot.pools[0].buckets[0].remainingFraction, 0.29, '跨账号非实时缓存回包不得覆盖 B 的当前额度展示');
  } finally {
    api.dispose();
    collectorMod.resetQuotaHostCacheForTest();
  }
});
