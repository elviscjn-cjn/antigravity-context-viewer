'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const http = require('node:http');

const {
  createAccountsManager,
  normalizeAutoSwitchTargets,
  buildAutoSwitchRuleSignature,
  describeAutoSwitchRestartBlockedReason
} = require('../lib/meter-accounts');
const {
  readOfficialPluginEnabledState,
  syncGuardStateAfterInstall,
  evaluateGuardTick,
  createGuardTracker
} = require('../lib/host-guard');
const { registerAntigravityPlugin } = require('../lib/install');
const { unregisterAntigravityPlugin } = require('../lib/restore');
const { createLiveRequestHandler } = require('../lib/live-host');
const { createPluginToggleGate } = require('../src/renderer/plugin-gate');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeQuotaSnapshot(specs = {}) {
  const pools = [];
  if (specs.gemini5h != null || specs.gemini7d != null) {
    const buckets = [];
    if (specs.gemini5h != null) buckets.push({ windowKey: '5h', windowShort: '5h', remainingFraction: specs.gemini5h });
    if (specs.gemini7d != null) buckets.push({ windowKey: 'weekly', windowShort: '7d', remainingFraction: specs.gemini7d });
    pools.push({ poolKey: 'shared_gemini_main', buckets });
  }
  if (specs.claude5h != null || specs.claude7d != null) {
    const buckets = [];
    if (specs.claude5h != null) buckets.push({ windowKey: '5h', windowShort: '5h', remainingFraction: specs.claude5h });
    if (specs.claude7d != null) buckets.push({ windowKey: 'weekly', windowShort: '7d', remainingFraction: specs.claude7d });
    pools.push({ poolKey: 'shared_3p_pool', buckets });
  }
  return { fetchedAtMs: Date.now(), pools };
}

function makeCredStoreMock() {
  let active = { email: 'active@example.com', refreshToken: 'rt_active', accessToken: 'at_active' };
  return {
    captureSnapshot: () => ({ ...active }),
    restoreSnapshot: (snap) => { active = { ...snap }; return { ok: true }; },
    applyCredential: (cred) => { active = { ...cred }; return { ok: true }; },
    getActive: () => active
  };
}

test('第 10 项: 旧版单目标配置自动无损迁移为 targets 数组，非法旧规则仍保持阻断', () => {
  assert.deepEqual(
    normalizeAutoSwitchTargets(undefined, 'shared_3p_pool', '7d'),
    ['shared_3p_pool:7d']
  );
  assert.deepEqual(
    normalizeAutoSwitchTargets(undefined, 'legacy_removed_pool', 'primary'),
    []
  );
  assert.deepEqual(
    normalizeAutoSwitchTargets(['shared_3p_pool:7d', 'shared_gemini_main:5h', 'shared_gemini_main:5h']),
    ['shared_gemini_main:5h', 'shared_3p_pool:7d']
  );

  const dir = makeTempDir('ag-r3e-migrate-');
  try {
    const storePath = path.join(dir, 'accounts_v1.json');
    fs.writeFileSync(storePath, JSON.stringify({
      version: 1,
      activeAccountEmail: 'a@example.com',
      accounts: {},
      autoSwitch: {
        enabled: true,
        poolKey: 'shared_3p_pool',
        windowKey: '7d',
        metricMode: 'remaining_pct',
        thresholdPct: 15,
        candidates: ['b@example.com']
      }
    }, null, 2));
    const mgr = createAccountsManager({ stateDir: dir, credentialStore: makeCredStoreMock() });
    const ov = mgr.getOverviewState();
    assert.deepEqual(ov.autoSwitch.targets, ['shared_3p_pool:7d']);
    assert.equal(ov.autoSwitch.autoRestartClient, true);
    assert.equal(ov.autoSwitchStatus.needsRuleMigration, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('第 10 项: 多条件自动切号任一目标达阈值即触发，且候选账号须全部已选目标达标', async () => {
  const dir = makeTempDir('ag-r3e-multi-');
  try {
    const credStore = makeCredStoreMock();
    const nowMs = Date.now();
    const storePath = path.join(dir, 'accounts_v1.json');
    fs.writeFileSync(storePath, JSON.stringify({
      version: 1,
      activeAccountEmail: 'active@example.com',
      accounts: {
        'active@example.com': {
          email: 'active@example.com',
          credential: { accessToken: 'at0', refreshToken: 'rt0' },
          lastQuotaUpdatedAtMs: nowMs,
          quotaSnapshot: makeQuotaSnapshot({ gemini5h: 0.85, claude7d: 0.08 })
        },
        'cand-bad@example.com': {
          email: 'cand-bad@example.com',
          credential: { accessToken: 'at1', refreshToken: 'rt1' },
          lastQuotaUpdatedAtMs: nowMs,
          quotaSnapshot: makeQuotaSnapshot({ gemini5h: 0.95, claude7d: 0.05 })
        },
        'cand-good@example.com': {
          email: 'cand-good@example.com',
          credential: { accessToken: 'at2', refreshToken: 'rt2' },
          lastQuotaUpdatedAtMs: nowMs,
          quotaSnapshot: makeQuotaSnapshot({ gemini5h: 0.72, claude7d: 0.88 })
        }
      },
      autoSwitch: {
        enabled: true,
        targets: ['shared_gemini_main:5h', 'shared_3p_pool:7d'],
        metricMode: 'remaining_pct',
        thresholdPct: 10,
        debounceSec: 0,
        cooldownSec: 60,
        strategy: 'highest_quota',
        candidates: ['cand-bad@example.com', 'cand-good@example.com']
      }
    }, null, 2));

    const mgr = createAccountsManager({ stateDir: dir, credentialStore: credStore });
    const ovBefore = mgr.getOverviewState();
    assert.equal(ovBefore.autoSwitchReadiness.switchableCount, 1);
    assert.deepEqual(ovBefore.autoSwitchReadiness.eligibleEmails, ['cand-good@example.com']);
    assert.deepEqual(ovBefore.autoSwitchReadiness.belowThresholdEmails, ['cand-bad@example.com']);

    const evalRes = await mgr.evaluateAutoSwitch({
      activeEmail: 'active@example.com',
      activeSnapshot: makeQuotaSnapshot({ gemini5h: 0.85, claude7d: 0.08 }),
      syncState: 'fresh',
      requiresClientRestart: false,
      skipTokenRefresh: true,
      restartLanguageServer: false,
      assumeVerifiedInDryRun: true,
      nowMs
    });
    assert.equal(evalRes.ok, true);
    assert.equal(evalRes.action, 'switched');
    assert.equal(evalRes.toEmail, 'cand-good@example.com');
    assert.deepEqual(evalRes.triggeredTargets, ['shared_3p_pool:7d']);

    const sig1 = buildAutoSwitchRuleSignature({ targets: ['shared_gemini_main:5h'], autoRestartClient: true, thresholdPct: 10 });
    const sig2 = buildAutoSwitchRuleSignature({ targets: ['shared_gemini_main:5h', 'shared_3p_pool:7d'], autoRestartClient: true, thresholdPct: 10 });
    const sig3 = buildAutoSwitchRuleSignature({ targets: ['shared_gemini_main:5h', 'shared_3p_pool:7d'], autoRestartClient: false, thresholdPct: 10 });
    assert.notEqual(sig1, sig2);
    assert.notEqual(sig2, sig3);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('第 11 项: 关闭自动重启开关后仅写凭据提示手动重启，各阻断原因输出明确人话与解决命令', async () => {
  const dir = makeTempDir('ag-r3e-restart-');
  try {
    const credStore = makeCredStoreMock();
    const nowMs = Date.now();
    const storePath = path.join(dir, 'accounts_v1.json');
    fs.writeFileSync(storePath, JSON.stringify({
      version: 1,
      activeAccountEmail: 'active@example.com',
      accounts: {
        'active@example.com': {
          email: 'active@example.com',
          credential: { accessToken: 'at0', refreshToken: 'rt0' },
          lastQuotaUpdatedAtMs: nowMs,
          quotaSnapshot: makeQuotaSnapshot({ gemini5h: 0.05 })
        },
        'backup@example.com': {
          email: 'backup@example.com',
          credential: { accessToken: 'at1', refreshToken: 'rt1' },
          lastQuotaUpdatedAtMs: nowMs,
          quotaSnapshot: makeQuotaSnapshot({ gemini5h: 0.90 })
        }
      },
      autoSwitch: {
        enabled: true,
        targets: ['shared_gemini_main:5h'],
        autoRestartClient: false,
        metricMode: 'remaining_pct',
        thresholdPct: 10,
        debounceSec: 0,
        cooldownSec: 120,
        candidates: ['backup@example.com']
      }
    }, null, 2));

    const mgr = createAccountsManager({ stateDir: dir, credentialStore: credStore });
    let restartCalled = 0;
    const resOff = await mgr.evaluateAutoSwitch({
      activeEmail: 'active@example.com',
      activeSnapshot: makeQuotaSnapshot({ gemini5h: 0.05 }),
      syncState: 'fresh',
      requiresClientRestart: true,
      skipTokenRefresh: true,
      restartClient: () => { restartCalled++; return { ok: true, supported: true }; },
      nowMs
    });
    assert.equal(resOff.ok, true);
    assert.equal(resOff.action, 'manual_restart_required');
    assert.equal(resOff.reason, 'auto_restart_disabled_by_user');
    assert.equal(restartCalled, 0);
    assert.equal(credStore.getActive().email, 'backup@example.com');

    // 重新开启自动重启但无守护通道 -> 明确阻断原因 + 一行 watch --persistent 命令提示
    const liveDesc = describeAutoSwitchRestartBlockedReason('live_mode_cannot_auto_restart');
    assert.equal(liveDesc.commandHint, 'node cli.js watch --persistent');
    assert.match(liveDesc.guidance, /watch --persistent/);

    const winDesc = describeAutoSwitchRestartBlockedReason('multi_window_open', { openWindowCount: 3 });
    assert.match(winDesc.title, /3/);

    const draftDesc = describeAutoSwitchRestartBlockedReason('unsaved_draft_present', { hasComposerDraft: true });
    assert.match(draftDesc.title, /草稿/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('第零节第 3 点: 合法升级写入新 app.asar 后，守护进程跳过回退不覆写新版', async () => {
  const dir = makeTempDir('ag-r3e-guard-');
  try {
    const fakeAsar = path.join(dir, 'app.asar');
    fs.writeFileSync(fakeAsar, 'NEW_VERSION_ASAR_PAYLOAD_V101');
    const newSha = crypto.createHash('sha256').update(fs.readFileSync(fakeAsar)).digest('hex');
    const targetKey = crypto.createHash('sha256').update(path.resolve(fakeAsar)).digest('hex').slice(0, 8);

    fs.writeFileSync(path.join(dir, 'installation.json'), JSON.stringify({
      meterVersion: '1.0.1',
      version: '2.38.0',
      installed: fakeAsar,
      patchedSha256: newSha,
      targets: {
        [targetKey]: {
          targetKey,
          installed: fakeAsar,
          version: '2.38.0',
          meterVersion: '1.0.1',
          patchedSha256: newSha
        }
      }
    }, null, 2));

    const syncRes = syncGuardStateAfterInstall({
      stateDir: dir,
      targetKey,
      targetPath: fakeAsar,
      hostVersion: '2.38.0',
      meterVersion: '1.0.1',
      asarSha256: newSha,
      diskRendererBuildId: 'newbuild1234',
      force: true
    });
    assert.equal(syncRes.ok, true);
    assert.equal(syncRes.synced, true);

    let recoverCalls = 0;
    const tickRes = await evaluateGuardTick({
      stateDir: dir,
      customPath: fakeAsar,
      platform: 'win32',
      debounceStableChecks: 1,
      tracker: createGuardTracker(),
      _resolveTarget: () => ({ ok: true, asarPath: fakeAsar, targetKey, source: 'explicit' }),
      _isHostRunning: async () => false,
      _inspectRecovery: () => ({
        ok: false,
        state: 'partial_or_corrupted',
        needsRecovery: true,
        reason: 'simulated_old_guard_false_positive',
        asarPath: fakeAsar,
        asarSha256: newSha,
        hostVersion: '2.38.0',
        diskRendererBuildId: 'newbuild1234',
        disk: { meter: true, meterReady: false },
        preflight: { ok: true, blocked: false }
      }),
      _recoverHost: async () => {
        recoverCalls++;
        return { ok: true, action: 'recovered' };
      }
    });
    assert.equal(tickRes.ok, true);
    assert.equal(tickRes.action, 'upgrade_skip_rollback');
    assert.equal(recoverCalls, 0);
    assert.equal(fs.readFileSync(fakeAsar, 'utf8'), 'NEW_VERSION_ASAR_PAYLOAD_V101');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('第 12 项: plugin.json 规范、logo.png 哈希、隔离注册/卸载三重保护、只读 config 与启停门禁全链路', async () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  const pluginJson = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'plugin.json'), 'utf8'));
  const allowedKeys = ['name', 'displayName', 'version', 'description', 'logo', 'homepage', 'repository', 'suggestedPrompts'];
  assert.deepEqual(Object.keys(pluginJson).sort(), [...allowedKeys].sort());
  assert.ok(Array.isArray(pluginJson.suggestedPrompts) && pluginJson.suggestedPrompts.length > 0);
  assert.equal(pluginJson.name, 'context-viewer');
  assert.equal(pluginJson.displayName, 'AGY-Context');
  assert.equal(pluginJson.version, pkg.version);
  assert.equal(pluginJson.logo, 'assets/logo.png');

  const logoBuf = fs.readFileSync(path.join(__dirname, '..', 'assets', 'logo.png'));
  const logoSha = crypto.createHash('sha256').update(logoBuf).digest('hex').toUpperCase();
  assert.equal(logoBuf.length, 221766);
  assert.equal(logoBuf.readUInt32BE(16), 512);
  assert.equal(logoBuf.readUInt32BE(20), 512);
  assert.equal(logoSha, '9B4AEF1211E4F37F9E7DB2953D5AA64D98C22C1AFBCDB80628538256771F2E7E');

  // 校验发布打包器 createReleaseZip 对二进制 PNG 保持原样无 UTF-8 转码损坏
  const { createReleaseZip } = require('../scripts/package-release');
  const zlib = require('node:zlib');
  const logoZip = createReleaseZip(['assets/logo.png']);
  const nameLen = logoZip.readUInt16LE(26);
  const extraLen = logoZip.readUInt16LE(28);
  const compSize = logoZip.readUInt32LE(18);
  const uncompSize = logoZip.readUInt32LE(22);
  const dataStart = 30 + nameLen + extraLen;
  const extractedLogo = zlib.inflateRawSync(logoZip.subarray(dataStart, dataStart + compSize));
  assert.equal(uncompSize, logoBuf.length);
  assert.equal(extractedLogo.length, logoBuf.length);
  assert.equal(crypto.createHash('sha256').update(extractedLogo).digest('hex').toUpperCase(), logoSha);

  const tmpRoot = makeTempDir('ag-r3e-plugin-');
  try {
    // 1) 受管注册、升级覆盖与卸载清理
    const managedDir = path.join(tmpRoot, 'managed-plugin');
    const regOk = registerAntigravityPlugin({ sourceDir: path.resolve(__dirname, '..'), pluginDir: managedDir });
    assert.equal(regOk.registered, true);
    assert.equal(regOk.managed, true);
    assert.equal(fs.existsSync(path.join(managedDir, 'plugin.json')), true);
    assert.equal(fs.existsSync(path.join(managedDir, 'assets', 'logo.png')), true);
    assert.equal(
      crypto.createHash('sha256').update(fs.readFileSync(path.join(managedDir, 'assets', 'logo.png'))).digest('hex').toUpperCase(),
      logoSha
    );
    assert.equal(fs.existsSync(path.join(managedDir, '.managed-by-context-meter')), true);

    // 模拟旧版本受管目录升级覆盖：写入占位旧图后再次注册，应刷新为最新原图
    fs.writeFileSync(path.join(managedDir, 'assets', 'logo.png'), Buffer.from('stale-old-logo'));
    const regUpgrade = registerAntigravityPlugin({ sourceDir: path.resolve(__dirname, '..'), pluginDir: managedDir });
    assert.equal(regUpgrade.registered, true);
    assert.equal(
      crypto.createHash('sha256').update(fs.readFileSync(path.join(managedDir, 'assets', 'logo.png'))).digest('hex').toUpperCase(),
      logoSha
    );

    const unregOk = unregisterAntigravityPlugin({ sourceDir: path.resolve(__dirname, '..'), pluginDir: managedDir });
    assert.equal(unregOk.unregistered, true);
    assert.equal(unregOk.removed, true);
    assert.equal(fs.existsSync(managedDir), false);

    // 2) .git 源码仓库占用保护（不改不删 + 输出版本提示与迁移命令）
    const gitRepoDir = path.join(tmpRoot, 'legacy-repo');
    fs.mkdirSync(path.join(gitRepoDir, '.git'), { recursive: true });
    const legacyManifestRaw = JSON.stringify({ name: 'context-meter', version: '0.8.0' });
    fs.writeFileSync(path.join(gitRepoDir, 'plugin.json'), legacyManifestRaw);
    const regRepo = registerAntigravityPlugin({ sourceDir: path.resolve(__dirname, '..'), pluginDir: gitRepoDir });
    assert.equal(regRepo.registered, false);
    assert.equal(regRepo.repoProtected, true);
    assert.equal(regRepo.existingVersion, '0.8.0');
    assert.match(regRepo.warning, /0\.8\.0/);
    assert.ok(regRepo.manualMigrationCommand);
    assert.equal(fs.readFileSync(path.join(gitRepoDir, 'plugin.json'), 'utf8'), legacyManifestRaw);
    assert.equal(fs.existsSync(path.join(gitRepoDir, '.managed-by-context-meter')), false);

    const unregRepo = unregisterAntigravityPlugin({ sourceDir: path.resolve(__dirname, '..'), pluginDir: gitRepoDir });
    assert.equal(unregRepo.unregistered, false);
    assert.equal(unregRepo.reason, 'repo_protected');
    assert.equal(fs.existsSync(gitRepoDir), true);

    // 3) 同目录保护
    const regSame = registerAntigravityPlugin({ sourceDir: path.resolve(__dirname, '..'), pluginDir: path.resolve(__dirname, '..') });
    assert.equal(regSame.registered, true);
    assert.equal(regSame.skippedSameDir, true);
    const unregSame = unregisterAntigravityPlugin({ sourceDir: path.resolve(__dirname, '..'), pluginDir: path.resolve(__dirname, '..') });
    assert.equal(unregSame.unregistered, false);
    assert.equal(unregSame.reason, 'same_dir_protected');

    // 4) 非受管目录保护
    const unmanagedDir = path.join(tmpRoot, 'unmanaged-dir');
    fs.mkdirSync(unmanagedDir, { recursive: true });
    fs.writeFileSync(path.join(unmanagedDir, 'plugin.json'), '{}');
    const unregUnmanaged = unregisterAntigravityPlugin({ sourceDir: path.resolve(__dirname, '..'), pluginDir: unmanagedDir });
    assert.equal(unregUnmanaged.unregistered, false);
    assert.equal(unregUnmanaged.reason, 'unmanaged_protected');
    assert.equal(fs.existsSync(unmanagedDir), true);

    // 5) 只读解析 config.json & /plugin-state 桥接 & plugin-gate 启停联动
    const cfgPath = path.join(tmpRoot, 'config.json');
    const cfgDisabledRaw = JSON.stringify({ plugins: { 'context-meter': { enabled: false } } }, null, 2);
    fs.writeFileSync(cfgPath, cfgDisabledRaw, 'utf8');
    const cfgShaBefore = crypto.createHash('sha256').update(fs.readFileSync(cfgPath)).digest('hex');

    const stOff = readOfficialPluginEnabledState({ configPath: cfgPath, bypassCache: true });
    assert.equal(stOff.enabled, false);
    assert.equal(stOff.explicit, true);
    // 严格只读不写 config.json
    assert.equal(crypto.createHash('sha256').update(fs.readFileSync(cfgPath)).digest('hex'), cfgShaBefore);

    // 测试 live-host /plugin-state 端点
    const secret = 'test-secret-r3e';
    const handler = createLiveRequestHandler({
      api: { scan: async () => ({}) },
      secret,
      getAllowedOrigins: () => ['https://127.0.0.1:1234']
    });
    const server = http.createServer(handler);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    try {
      const postPluginState = () => new Promise((resolve, reject) => {
        const body = JSON.stringify({ configPath: cfgPath });
        const req = http.request({
          hostname: '127.0.0.1',
          port,
          path: '/plugin-state',
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(body),
            'Origin': 'https://127.0.0.1:1234',
            'X-AG-Context-Token': secret
          }
        }, res => {
          let raw = '';
          res.on('data', c => { raw += c; });
          res.on('end', () => resolve(JSON.parse(raw)));
        });
        req.on('error', reject);
        req.end(body);
      });

      const events = [];
      const gate = createPluginToggleGate({ initialEnabled: true, pollIntervalMs: 500 });
      gate.register('mod-a', { order: 10, mount: () => events.push('mount:a'), dispose: () => events.push('dispose:a') });
      gate.register('mod-b', { order: 20, mount: () => events.push('mount:b'), dispose: () => events.push('dispose:b') });

      const r1 = await postPluginState();
      assert.equal(r1.enabled, false);
      gate.setEnabled(r1.enabled);
      assert.equal(gate.isSuspended(), true);
      assert.deepEqual(events, ['dispose:b', 'dispose:a']);

      // 缺省字段按 true 兼容
      fs.writeFileSync(cfgPath, JSON.stringify({ plugins: {} }, null, 2), 'utf8');
      const r2 = await postPluginState();
      assert.equal(r2.enabled, true);
      gate.setEnabled(r2.enabled);
      assert.equal(gate.isSuspended(), false);
      assert.deepEqual(events, ['dispose:b', 'dispose:a', 'mount:a', 'mount:b']);
      gate.destroy();
    } finally {
      await new Promise(resolve => server.close(resolve));
    }
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
