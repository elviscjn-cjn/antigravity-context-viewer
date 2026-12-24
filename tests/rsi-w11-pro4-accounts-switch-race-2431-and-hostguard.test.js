'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  createAccountsManager,
  validateAutoSwitchQuotaTarget,
  normalizeAutoSwitchTargets
} = require('../lib/meter-accounts');
const hostGuard = require('../lib/host-guard');
const hostRecovery = require('../lib/host-recovery');
const { PROJECT_VERSION, loadModulesConfig, saveModulesConfig } = require('../lib/modules-config');
const { builtinAsar, computeAsarTargetKey } = require('../lib/asar-engine');
const { install } = require('../lib/install');

const SAMPLE_HOST_UTILS = `"use strict";
exports.loadHubWindowUrl = loadHubWindowUrl;
async function loadHubWindowUrl(win, targetUrl, options) {
    await win.loadURL(targetUrl);
}
function setupNodeWrapper(env) {
    return env;
}
function createWindow(url, storageManager, options) {
    const windowOptions = {
        titleBarStyle: 'hidden',
    };
    const skipBootstrapMint = Boolean(options?.partition || options?.navigationPolicy);
    void loadHubWindowUrl(win, url, { skipBootstrapMint });
    return win;
}
`;

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeMemoryCredStore(initialEmail = 'a@example.com') {
  let state = {
    email: initialEmail,
    accessToken: `tok-${initialEmail}`,
    refreshToken: `ref-${initialEmail}`
  };
  return {
    getPaths: () => ({}),
    captureSnapshot: () => ({ ...state }),
    applyCredential: (next) => {
      state = { ...next };
      return { ok: true, stage: 'done' };
    },
    restoreSnapshot: (snap) => {
      state = { ...snap };
      return { ok: true };
    },
    readActiveCredential: () => ({ ...state })
  };
}

function makePoolSnapshot(pools, fetchedAtMs = Date.now()) {
  return {
    fetchedAtMs,
    pools
  };
}

function makeStandardQuotaSnap({ g5h = 0.8, g7d = 0.8, c5h = 0.8, c7d = 0.8, helium5h = null, carbon7d = null, argon5h = null } = {}, nowMs = Date.now()) {
  const futureIso = new Date(nowMs + 3600 * 1000).toISOString();
  const pools = [
    {
      poolKey: 'shared_gemini_main',
      title: 'Gemini',
      buckets: [
        { windowKey: '5h', windowShort: '5h', remainingFraction: g5h, resetTimeIso: futureIso },
        { windowKey: 'weekly', windowShort: '7d', remainingFraction: g7d, resetTimeIso: futureIso }
      ]
    },
    {
      poolKey: 'shared_3p_pool',
      title: 'Claude / GPT',
      buckets: [
        { windowKey: '5h', windowShort: '5h', remainingFraction: c5h, resetTimeIso: futureIso },
        { windowKey: 'weekly', windowShort: '7d', remainingFraction: c7d, resetTimeIso: futureIso }
      ]
    }
  ];
  if (helium5h !== null) {
    pools.push({
      poolKey: 'helium',
      title: 'Gemini Helium',
      buckets: [
        { windowKey: '5h', windowShort: '5h', remainingFraction: helium5h, resetTimeIso: futureIso }
      ]
    });
  }
  if (carbon7d !== null) {
    pools.push({
      poolKey: 'carbon',
      title: 'Gemini Carbon',
      buckets: [
        { windowKey: 'weekly', windowShort: '7d', remainingFraction: carbon7d, resetTimeIso: futureIso }
      ]
    });
  }
  if (argon5h !== null) {
    pools.push({
      poolKey: 'argon',
      title: 'Gemini Argon',
      buckets: [
        { windowKey: '5h', windowShort: '5h', remainingFraction: argon5h, resetTimeIso: futureIso }
      ]
    });
  }
  return makePoolSnapshot(pools, nowMs);
}

async function createHostAsarFixture(asarPath, hostVersion = '2.43.1') {
  const stageDir = makeTempDir('ag-w11-pro4-asar-stage-');
  try {
    fs.mkdirSync(path.join(stageDir, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(stageDir, 'package.json'), JSON.stringify({ name: 'antigravity', version: hostVersion }), 'utf8');
    fs.writeFileSync(path.join(stageDir, 'dist', 'utils.js'), SAMPLE_HOST_UTILS, 'utf8');
    fs.writeFileSync(path.join(stageDir, 'dist', 'preload.js'), '"use strict";\nconst electron_1 = require("electron");\n', 'utf8');
    fs.mkdirSync(path.dirname(asarPath), { recursive: true });
    await builtinAsar.createPackage(stageDir, asarPath);
    return asarPath;
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }
}

async function downgradeInstalledAsarEmbeddedVersion(asarPath, stateDir, oldVersion = '1.1.34') {
  const unpackDir = makeTempDir('ag-w11-pro4-downgrade-');
  try {
    builtinAsar.extractAll(asarPath, unpackDir);
    const modCfgPath = path.join(unpackDir, 'dist', 'modules-config.js');
    const raw = fs.readFileSync(modCfgPath, 'utf8');
    const patched = raw.replace(
      /const FALLBACK_PROJECT_VERSION = '[^']*';/,
      `const FALLBACK_PROJECT_VERSION = '${oldVersion}';`
    );
    fs.writeFileSync(modCfgPath, patched, 'utf8');
    await builtinAsar.createPackage(unpackDir, asarPath);
    const manifestPath = path.join(stateDir, 'installation.json');
    if (fs.existsSync(manifestPath)) {
      const m = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      m.meterVersion = oldVersion;
      if (m.targets && typeof m.targets === 'object') {
        for (const t of Object.values(m.targets)) {
          if (t && typeof t === 'object') t.meterVersion = oldVersion;
        }
      }
      fs.writeFileSync(manifestPath, JSON.stringify(m, null, 2), 'utf8');
    }
    hostRecovery.invalidateHostRecoveryCache(asarPath);
    hostRecovery.invalidateHostRecoveryCache(manifestPath);
  } finally {
    fs.rmSync(unpackDir, { recursive: true, force: true });
  }
}

function makeWinRegistryStub(initialCommand = null) {
  let registeredCmd = initialCommand;
  const exec = (file, args = []) => {
    const cmd = String(file || '').toLowerCase();
    const op = String(args[0] || '').toLowerCase();
    if (cmd === 'reg' && op === 'query') {
      if (!registeredCmd) {
        const err = new Error('ERROR: The system was unable to find the specified registry key or value.');
        err.stderr = err.message;
        throw err;
      }
      return `HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Run\r\n    AntigravityContextMeter    REG_SZ    ${registeredCmd}\r\n`;
    }
    if (cmd === 'reg' && op === 'delete') {
      registeredCmd = null;
      return 'The operation completed successfully.\r\n';
    }
    if (cmd === 'reg' && op === 'add') {
      const idx = args.indexOf('/d');
      registeredCmd = idx >= 0 ? String(args[idx + 1] || '') : 'registered';
      return 'The operation completed successfully.\r\n';
    }
    return '';
  };
  return { exec };
}

test('R11-07 1: evaluateAutoSwitch 进程内单飞复用锁防止并发重复切号', async (t) => {
  const tmpDir = makeTempDir('ag-w11-pro4-singleflight-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const nowMs = Date.now();
  const mgr = createAccountsManager({
    stateDir: tmpDir,
    credentialStore: makeMemoryCredStore('a@example.com'),
    getHostUserStatus: async () => ({ email: 'b@example.com' }),
    restartLanguageServers: async () => ({ ok: true })
  });

  mgr.addAccountWithCredential({ email: 'a@example.com', accessToken: 'ta', refreshToken: 'ra' });
  mgr.addAccountWithCredential({ email: 'b@example.com', accessToken: 'tb', refreshToken: 'rb' });
  await mgr.refreshAccountQuota('b@example.com', { mockQuotaSnapshot: makeStandardQuotaSnap({ g5h: 0.9 }, nowMs), nowMs });
  const cfgRes = mgr.updateAutoSwitchConfig({
    enabled: true,
    targets: ['shared_gemini_main:5h'],
    thresholdPct: 20,
    debounceSec: 0,
    cooldownSec: 10,
    candidates: ['b@example.com']
  });
  assert.equal(cfgRes.ok, true);

  let switchCalls = 0;
  let releaseSwitch;
  const gate = new Promise((resolve) => { releaseSwitch = resolve; });
  const switchFn = async (targetEmail) => {
    switchCalls += 1;
    await gate;
    return { ok: true, email: targetEmail, verifiedEffective: true };
  };

  const ctx = {
    activeEmail: 'a@example.com',
    activeSnapshot: makeStandardQuotaSnap({ g5h: 0.05 }, nowMs),
    syncState: 'fresh',
    skipCandidateRefresh: true,
    nowMs,
    switchFn
  };

  const p1 = mgr.evaluateAutoSwitch(ctx);
  const p2 = mgr.evaluateAutoSwitch(ctx);
  assert.equal(p1, p2, '并发进入 evaluateAutoSwitch 必须复用同一单飞 Promise');
  releaseSwitch();
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(switchCalls, 1, '并发评估只允许触发一次底层切号');
  assert.equal(r1.ok, true);
  assert.equal(r1.action, 'switched');
  assert.deepEqual(r2, r1);
});

test('R11-07 2: 瞬态并发忙/锁冲突/取消重启归入非致命跳过且严禁关闭 autoSwitch.enabled', async (t) => {
  const tmpDir = makeTempDir('ag-w11-pro4-transient-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const nowMs = Date.now();
  const mgr = createAccountsManager({
    stateDir: tmpDir,
    credentialStore: makeMemoryCredStore('a@example.com'),
    getHostUserStatus: async () => ({ email: 'a@example.com' }),
    restartLanguageServers: async () => ({ ok: true })
  });

  mgr.addAccountWithCredential({ email: 'a@example.com', accessToken: 'ta', refreshToken: 'ra' });
  mgr.addAccountWithCredential({ email: 'b@example.com', accessToken: 'tb', refreshToken: 'rb' });
  await mgr.refreshAccountQuota('b@example.com', { mockQuotaSnapshot: makeStandardQuotaSnap({ g5h: 0.9 }, nowMs), nowMs });
  mgr.updateAutoSwitchConfig({
    enabled: true,
    targets: ['shared_gemini_main:5h'],
    thresholdPct: 20,
    debounceSec: 0,
    cooldownSec: 10,
    candidates: ['b@example.com']
  });

  const transientCases = [
    { name: 'busy_flag', res: { ok: false, busy: true, reason: 'concurrent_in_flight', error: '已有切号任务正在执行' } },
    { name: 'locked_flag', res: { ok: false, busy: true, locked: true, reason: 'switch_lock_busy', error: '另一窗口正在切号' } },
    { name: 'cancelled_flag', res: { ok: false, cancelled: true, reason: 'user_cancelled_restart', error: '已取消重启' } },
    { name: 'restart_pending_reason', res: { ok: false, reason: 'restart_pending', error: '正在等待客户端重启' } },
    { name: 'concurrent_reason_only', res: { ok: false, reason: 'concurrent_in_flight', error: '并发中' } },
    { name: 'lock_reason_only', res: { ok: false, reason: 'switch_lock_busy', error: '锁忙' } }
  ];

  for (let i = 0; i < transientCases.length; i += 1) {
    const tc = transientCases[i];
    const evalRes = await mgr.evaluateAutoSwitch({
      activeEmail: 'a@example.com',
      activeSnapshot: makeStandardQuotaSnap({ g5h: 0.05 }, nowMs + i * 1000),
      syncState: 'fresh',
      skipCandidateRefresh: true,
      nowMs: nowMs + i * 1000,
      switchFn: async () => tc.res
    });
    assert.equal(evalRes.ok, true, `${tc.name} 必须归入非致命延迟跳过`);
    assert.notEqual(evalRes.action, 'switch_failed_halted', `${tc.name} 严禁进入致命停机分支`);
    const st = mgr.loadStore();
    assert.equal(st.autoSwitch.enabled, true, `${tc.name} 绝不允许关闭 autoSwitch.enabled`);
    assert.notEqual(st.autoSwitchStatus.state, 'error', `${tc.name} 不得置为 error 状态`);
    assert.equal(st.autoSwitchStatus.lastError, null, `${tc.name} 不得写入致命 lastError`);
  }

  const fatalRes = await mgr.evaluateAutoSwitch({
    activeEmail: 'a@example.com',
    activeSnapshot: makeStandardQuotaSnap({ g5h: 0.05 }, nowMs + 20000),
    syncState: 'fresh',
    skipCandidateRefresh: true,
    nowMs: nowMs + 20000,
    switchFn: async () => ({ ok: false, reason: 'credential_write_failed', error: 'fatal write error' })
  });
  assert.equal(fatalRes.ok, false);
  assert.equal(fatalRes.action, 'switch_failed_halted');
  assert.equal(mgr.loadStore().autoSwitch.enabled, false);
});

test('R11-07 3: switchCommitEpoch 双重校验阻止慢速在途旧号 hostFetcher 覆写已切号新账号', async (t) => {
  const tmpDir = makeTempDir('ag-w11-pro4-epoch-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const nowMs = Date.now();
  let hostActiveEmail = 'a@example.com';
  const mgr = createAccountsManager({
    stateDir: tmpDir,
    credentialStore: makeMemoryCredStore('a@example.com'),
    getHostUserStatus: async () => ({ email: hostActiveEmail }),
    restartLanguageServers: async () => ({ ok: true })
  });

  mgr.addAccountWithCredential({ email: 'a@example.com', accessToken: 'ta', refreshToken: 'ra' });
  mgr.addAccountWithCredential({ email: 'b@example.com', accessToken: 'tb', refreshToken: 'rb' });
  mgr.syncActiveHostQuotaSnapshot({ ok: true, email: 'a@example.com', snapshot: makeStandardQuotaSnap({ g5h: 0.5 }, nowMs) }, 'a@example.com', { nowMs });
  await mgr.refreshAccountQuota('b@example.com', { mockQuotaSnapshot: makeStandardQuotaSnap({ g5h: 0.95 }, nowMs), nowMs });

  const epochBeforeSwitch = mgr.getSwitchCommitEpoch();
  let resolveSlowFetch;
  const slowFetchPromise = new Promise((resolve) => { resolveSlowFetch = resolve; });

  const inFlightRefresh = mgr.refreshAccountQuota('a@example.com', {
    nowMs: nowMs + 100,
    fetchActiveHostSnapshot: async () => slowFetchPromise
  });

  hostActiveEmail = 'b@example.com';
  const swRes = await mgr.switchActiveAccount('b@example.com', {
    skipTokenRefresh: true,
    nowMs: nowMs + 200
  });
  assert.equal(swRes.ok, true);
  assert.equal(mgr.loadStore().activeAccountEmail, 'b@example.com');
  assert.ok(mgr.getSwitchCommitEpoch() > epochBeforeSwitch, '切号提交后 switchCommitEpoch 必须单调递增');

  resolveSlowFetch({
    ok: true,
    email: 'a@example.com',
    fetchedAtMs: nowMs + 150,
    snapshot: makeStandardQuotaSnap({ g5h: 0.12 }, nowMs + 150)
  });

  const refreshOutcome = await inFlightRefresh;
  assert.equal(refreshOutcome.ok, false);
  assert.equal(refreshOutcome.stale, true);
  assert.equal(refreshOutcome.status, 'stale_discarded');
  assert.equal(refreshOutcome.reason, 'active_account_switched_during_refresh');

  const storeAfter = mgr.loadStore();
  assert.equal(storeAfter.activeAccountEmail, 'b@example.com', '过时旧号快照绝不可把 activeAccountEmail 回滚回旧账号');
  assert.equal(storeAfter.accounts['a@example.com'].quotaSnapshot.pools[0].buckets[0].remainingFraction, 0.5, '被丢弃的过时快照不得落盘覆盖旧号');

  const mismatchedEmailRes = await mgr.refreshAccountQuota('b@example.com', {
    nowMs: nowMs + 300,
    fetchActiveHostSnapshot: async () => ({
      ok: true,
      email: 'a@example.com',
      fetchedAtMs: nowMs + 300,
      snapshot: makeStandardQuotaSnap({ g5h: 0.11 }, nowMs + 300)
    })
  });
  assert.equal(mismatchedEmailRes.ok, false);
  assert.equal(mismatchedEmailRes.stale, true);
  assert.equal(mgr.loadStore().activeAccountEmail, 'b@example.com');
});

test('R11-08 4: 放行 2.43.1 动态独立配额池键名并排除企业无桶伪共享池，loadStore 重载完整保留', async (t) => {
  const tmpDir = makeTempDir('ag-w11-pro4-2431-pools-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  for (const [pk, wk, expectedKey] of [
    ['helium', '5h', 'helium:5h'],
    ['helium', '7d', 'helium:7d'],
    ['carbon', '5h', 'carbon:5h'],
    ['carbon', 'weekly', 'carbon:7d'],
    ['argon', 'five_hour', 'argon:5h'],
    ['gemini-helium', '5h', 'gemini-helium:5h'],
    ['shared_gemini_carbon', '7d', 'shared_gemini_carbon:7d']
  ]) {
    const chk = validateAutoSwitchQuotaTarget(pk, wk);
    assert.equal(chk.valid, true, `${pk}:${wk} 应放行`);
    assert.equal(chk.targetKey, expectedKey);
  }

  for (const [pk, wk] of [
    ['shared_gemini_carbon', 'primary'],
    ['helium', 'primary'],
    ['enterprise', '5h'],
    ['payg', '5h'],
    ['unlimited', '7d'],
    ['shared_enterprise_pool', '5h'],
    ['team_standard_credit_pool', '5h'],
    ['no_bucket_enterprise', '7d'],
    ['unknown', '5h'],
    ['bad pool/name', '5h'],
    ['-invalid', '5h']
  ]) {
    const chk = validateAutoSwitchQuotaTarget(pk, wk);
    assert.equal(chk.valid, false, `${pk}:${wk} 必须被拒绝`);
  }

  const normalized = normalizeAutoSwitchTargets([
    'helium:5h',
    'shared_3p_pool:7d',
    'carbon:7d',
    'enterprise_pool:5h',
    'shared_gemini_main:5h',
    'helium:5h',
    'argon:5h'
  ]);
  assert.deepEqual(normalized, [
    'shared_gemini_main:5h',
    'shared_3p_pool:7d',
    'helium:5h',
    'carbon:7d',
    'argon:5h'
  ]);

  const nowMs = Date.now();
  const mgr1 = createAccountsManager({
    stateDir: tmpDir,
    credentialStore: makeMemoryCredStore('a@example.com'),
    getHostUserStatus: async () => ({ email: 'b@example.com' }),
    restartLanguageServers: async () => ({ ok: true })
  });
  mgr1.addAccountWithCredential({ email: 'a@example.com', accessToken: 'ta', refreshToken: 'ra' });
  mgr1.addAccountWithCredential({ email: 'b@example.com', accessToken: 'tb', refreshToken: 'rb' });
  await mgr1.refreshAccountQuota('b@example.com', {
    mockQuotaSnapshot: makeStandardQuotaSnap({ helium5h: 0.9, carbon7d: 0.85, argon5h: 0.8 }, nowMs),
    nowMs
  });

  const savedCfg = mgr1.updateAutoSwitchConfig({
    enabled: true,
    targets: ['helium:5h', 'carbon:7d', 'argon:5h'],
    thresholdPct: 20,
    debounceSec: 0,
    cooldownSec: 10,
    candidates: ['b@example.com']
  });
  assert.equal(savedCfg.ok, true);
  assert.deepEqual(savedCfg.autoSwitch.targets, ['helium:5h', 'carbon:7d', 'argon:5h']);

  const mgr2 = createAccountsManager({
    stateDir: tmpDir,
    credentialStore: makeMemoryCredStore('a@example.com'),
    getHostUserStatus: async () => ({ email: 'b@example.com' }),
    restartLanguageServers: async () => ({ ok: true })
  });
  const reloaded = mgr2.loadStore();
  assert.deepEqual(reloaded.autoSwitch.targets, ['helium:5h', 'carbon:7d', 'argon:5h'], 'loadStore 重载后必须完整保留 2.43.1 独立池切号规则');
  assert.equal(reloaded.autoSwitch.poolKey, 'helium');
  assert.equal(reloaded.autoSwitch.windowKey, '5h');

  const ov = mgr2.getOverviewState();
  assert.equal(ov.autoSwitchStatus.needsRuleMigration, false);
  assert.deepEqual(ov.autoSwitchStatus.validTargetKeys, ['helium:5h', 'carbon:7d', 'argon:5h']);

  const evalRes = await mgr2.evaluateAutoSwitch({
    activeEmail: 'a@example.com',
    activeSnapshot: makeStandardQuotaSnap({ helium5h: 0.08, carbon7d: 0.8, argon5h: 0.8 }, nowMs + 5000),
    syncState: 'fresh',
    skipCandidateRefresh: true,
    skipTokenRefresh: true,
    nowMs: nowMs + 5000
  });
  assert.equal(evalRes.ok, true);
  assert.equal(evalRes.action, 'switched');
  assert.deepEqual(evalRes.triggeredTargets, ['helium:5h']);
  assert.equal(evalRes.toEmail, 'b@example.com');
});

test('HostGuard 双模共存状态口径对齐: 双模共存返回 healthy/dual_coexist_guarded，纯原生模式行为零变更', async (t) => {
  const root = makeTempDir('ag-w11-pro4-dual-coexist-');
  const pureStateDir = path.join(root, 'pure-native');
  const dualStateDir = path.join(root, 'dual-coexist');
  const asarPath = path.join(root, 'Antigravity', 'resources', 'app.asar');
  fs.mkdirSync(pureStateDir, { recursive: true });
  fs.mkdirSync(dualStateDir, { recursive: true });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const pureReg = makeWinRegistryStub(null);
  const pureOv = hostGuard.getHostGuardOverview({
    stateDir: pureStateDir,
    platform: 'win32',
    isNativePlugin: true,
    exec: pureReg.exec
  });
  assert.equal(pureOv.enabled, false);
  assert.equal(pureOv.nativePluginMode, true);
  assert.equal(pureOv.dualCoexistGuarded, false);
  assert.equal(pureOv.managedByOfficialPlugin, true);
  assert.equal(pureOv.status, 'official_plugin_managed');
  assert.equal(pureOv.supportBoundary.diskPatchPolicy, 'official_plugin_managed');

  await createHostAsarFixture(asarPath, '2.43.1');
  await install({ path: asarPath, stateDir: dualStateDir, noHotInject: true, pureMeterOnly: true, skipGuardRefresh: true });
  const targetKey = computeAsarTargetKey(asarPath);
  const cfg = loadModulesConfig({ stateDir: dualStateDir, platform: 'win32' });
  cfg.modules.hostGuard = {
    enabled: true,
    preference: 'enabled',
    disabledBy: null,
    legacyPromptHandled: true,
    mode: 'auto',
    targetPath: asarPath
  };
  saveModulesConfig(cfg, { stateDir: dualStateDir });
  const lockRes = hostGuard.writeTargetGuardLock(dualStateDir, targetKey, {
    pid: process.pid,
    targetPath: asarPath,
    mode: 'persistent'
  });
  assert.equal(lockRes.acquired, true);
  t.after(() => {
    try { lockRes.release(); } catch {}
  });

  const dualReg = makeWinRegistryStub(`wscript.exe //B "${path.join(dualStateDir, hostGuard.WINDOWS_SILENT_LAUNCHER_NAME)}"`);
  const dualOv = hostGuard.getHostGuardOverview({
    stateDir: dualStateDir,
    platform: 'win32',
    isNativePlugin: true,
    asarPath,
    exec: dualReg.exec
  });
  assert.equal(dualOv.nativePluginMode, true);
  assert.equal(dualOv.dualCoexistGuarded, true);
  assert.equal(dualOv.enabled, true, '双模共存下 effectiveEnabled 必须为 true');
  assert.equal(dualOv.configDrift, false, 'daemon 存活且自启完备时不得误报配置漂移');
  assert.equal(dualOv.status, 'healthy', '双模共存健康态不得误标 disabled_drift');
  assert.equal(dualOv.supportBoundary.diskPatchPolicy, 'dual_coexist_guarded');

  const macOv = hostGuard.getHostGuardOverview({
    stateDir: dualStateDir,
    platform: 'darwin',
    isNativePlugin: true,
    asarPath
  });
  assert.equal(macOv.dualCoexistGuarded, false);
  assert.equal(macOv.enabled, false);
});

test('HostGuard 磁盘补丁落后于 live-runtime 时锁定时静默等待、解锁后自动无感追新', async (t) => {
  const root = makeTempDir('ag-w11-pro4-autoupgrade-');
  const stateDir = path.join(root, 'state');
  const asarPath = path.join(root, 'Antigravity', 'resources', 'app.asar');
  fs.mkdirSync(path.join(stateDir, 'live-runtime'), { recursive: true });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  await createHostAsarFixture(asarPath, '2.43.1');
  await install({ path: asarPath, stateDir, noHotInject: true, pureMeterOnly: true, skipGuardRefresh: true });
  await downgradeInstalledAsarEmbeddedVersion(asarPath, stateDir, '1.1.34');
  fs.writeFileSync(path.join(stateDir, 'live-runtime', '.runtime-manifest.json'), JSON.stringify({
    version: PROJECT_VERSION,
    updatedAt: new Date().toISOString()
  }, null, 2));

  const inspectedBefore = hostRecovery.inspectHostRecoveryState({
    asarPath,
    stateDir,
    _platform: 'win32',
    bypassCache: true
  });
  assert.equal(inspectedBefore.state, 'healthy');
  assert.equal(inspectedBefore.diskVersion, '1.1.34');
  assert.equal(inspectedBefore.liveRuntimeVersion, PROJECT_VERSION);
  assert.equal(inspectedBefore.diskPatchOutdated, true);

  const tracker = hostGuard.createGuardTracker();
  const notifications = [];
  let recoverCalls = 0;

  const lockedTick = await hostGuard.evaluateGuardTick({
    stateDir,
    platform: 'win32',
    customPath: asarPath,
    debounceStableChecks: 1,
    tracker,
    ignoreGuardLockOwnership: true,
    _isHostRunning: async () => true,
    _isInstallerRunning: async () => false,
    _probeFileWritable: () => ({ unlocked: false, locked: true, reason: 'EBUSY' }),
    _sendNotification: (rec) => { notifications.push(rec); return { ok: true }; },
    _recoverHost: async () => { recoverCalls += 1; return { ok: true, action: 'recovered' }; }
  });
  assert.equal(lockedTick.ok, true);
  assert.equal(lockedTick.action, 'waiting_for_host_unlock');
  assert.equal(lockedTick.status, 'waiting_for_host_unlock');
  assert.equal(lockedTick.diskVersion, '1.1.34');
  assert.equal(lockedTick.liveRuntimeVersion, PROJECT_VERSION);
  assert.equal(recoverCalls, 0, '文件锁定时不得强行改盘');
  assert.equal(notifications.length, 0, '等待解锁必须静默，不得弹通知打扰');

  const targetKey = computeAsarTargetKey(asarPath);
  const lockedState = hostGuard.readTargetGuardState(stateDir, targetKey);
  assert.equal(lockedState.status, 'waiting_for_host_unlock');
  assert.equal(lockedState.lastError, null);

  const unlockedTick = await hostGuard.evaluateGuardTick({
    stateDir,
    platform: 'win32',
    customPath: asarPath,
    debounceStableChecks: 1,
    tracker,
    ignoreGuardLockOwnership: true,
    _isHostRunning: async () => false,
    _isInstallerRunning: async () => false,
    _sendNotification: (rec) => { notifications.push(rec); return { ok: true }; }
  });

  assert.equal(unlockedTick.ok, true);
  assert.equal(unlockedTick.action, 'upgraded_disk_patch');
  assert.equal(unlockedTick.previousDiskVersion, '1.1.34');
  assert.equal(unlockedTick.upgradedDiskVersion, PROJECT_VERSION);
  assert.equal(notifications.length, 0, '自动追新升级应保持静默无感');

  const inspectedAfter = hostRecovery.inspectHostRecoveryState({
    asarPath,
    stateDir,
    _platform: 'win32',
    bypassCache: true
  });
  assert.equal(inspectedAfter.state, 'healthy');
  assert.equal(inspectedAfter.diskVersion, PROJECT_VERSION);
  assert.equal(inspectedAfter.diskPatchOutdated, false);
});
