'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';
process.env.NODE_ENV = 'test';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const liveI18n = require('../lib/live-i18n');
const {
  evaluatePageNeedsReinject,
  reinjectMissingCdpPagesIfNeeded
} = require('../lib/live-host');
const { loadModulesConfig, saveModulesConfig } = require('../lib/modules-config');

const ROOT = path.resolve(__dirname, '..');
const MAIN_MJS_URL = pathToFileURL(path.join(ROOT, 'sidecars', 'panel', 'main.mjs')).href;

function createMockRuntimeEnv(initial = {}) {
  return {
    init: Boolean(initial.init),
    hasHotUpdate: initial.hasHotUpdate !== false,
    meta: initial.meta ? { ...initial.meta } : null,
    config: initial.config ? { ...initial.config } : null,
    contextMeterActive: initial.contextMeterActive !== false,
    isHostPage: initial.isHostPage !== false
  };
}

function makeStatefulCdpFactory(envByWs) {
  const stats = { opened: 0, closed: 0, evals: 0 };
  const factory = async (wsUrl) => {
    const env = envByWs.get(wsUrl);
    if (!env) throw new Error(`unknown mock wsUrl: ${wsUrl}`);
    stats.opened += 1;
    let closed = false;
    return {
      async evaluateValue(expression) {
        stats.evals += 1;
        if (expression.includes('isHostPage:')) {
          return {
            init: env.init,
            hasHotUpdate: env.hasHotUpdate,
            meta: env.meta ? { ...env.meta } : null,
            config: env.config ? { ...env.config } : null,
            contextMeterActive: env.contextMeterActive,
            isHostPage: env.isHostPage
          };
        }
        if (expression.includes('i18nActive:')) {
          return {
            i18nActive: env.init,
            chineseActive: Boolean(env.init && (!env.config || (env.config.enabled !== false && env.config.language !== 'en'))),
            mode: env.meta?.mode || (env.init ? 'preload-or-external' : null),
            buildHash: env.meta?.buildHash || null,
            configSig: env.meta?.configSig || null,
            dictEntries: env.meta?.dictEntries || null,
            contextMeterActive: env.contextMeterActive
          };
        }
        const hashMatch = expression.match(/buildHash:\s*("[^"]+")/);
        const sigMatch = expression.match(/configSig:\s*("[^"]+")/);
        const entriesMatch = expression.match(/dictEntries:\s*(\d+)/);
        const cfgMatch = expression.match(/var _cfg = (\{.*?\});/);
        const wasInit = env.init;
        env.init = true;
        env.hasHotUpdate = true;
        if (cfgMatch) env.config = JSON.parse(cfgMatch[1]);
        env.meta = {
          mode: 'cdp-runtime',
          source: 'bundled-i18n',
          dictEntries: entriesMatch ? Number(entriesMatch[1]) : 0,
          buildHash: hashMatch ? JSON.parse(hashMatch[1]) : null,
          configSig: sigMatch ? JSON.parse(sigMatch[1]) : null,
          injectedAt: Date.now()
        };
        return {
          init: true,
          hotUpdated: wasInit,
          reloadRequired: false,
          meta: { ...env.meta },
          contextMeterActive: env.contextMeterActive
        };
      },
      close() {
        if (!closed) {
          closed = true;
          stats.closed += 1;
        }
      }
    };
  };
  return { factory, stats };
}

function createStubEmbeddedHost(port = 49123) {
  const origins = new Set();
  return {
    port,
    setWindowCount() {},
    registerOrigin(o) { origins.add(o); },
    cdpBridgeMgr: {
      async syncPages() {}
    },
    getLiveInfo(extra = {}) {
      return {
        port,
        token: 'stub-token',
        version: '1.1.6',
        origins: Array.from(origins),
        ...extra
      };
    },
    async invokeLocal() { return { ok: true }; },
    async stop() {}
  };
}

function writeChineseModuleConfig(stateDir, { enabled = true, language = 'zh-CN', brandTitle = 'english', meterEnabled = true } = {}) {
  const cfg = loadModulesConfig({ stateDir });
  cfg.modules.meter.enabled = meterEnabled;
  cfg.modules.chinese.enabled = enabled;
  cfg.modules.chinese.language = language;
  cfg.modules.chinese.brandTitle = brandTitle;
  saveModulesConfig(cfg, { stateDir });
}

test('live-i18n: 主页面冷启动未水合返回 non_host_page 时，即使内置 plugin:// iframe 成功也不得整体误报 ok:true', async () => {
  liveI18n.clearRuntimeI18nCacheForTest();
  const wsMain = 'ws://127.0.0.1:58321/devtools/page/main-boot';
  const wsIframe = 'ws://127.0.0.1:58321/devtools/page/swarm-boot';
  const mainEnv = createMockRuntimeEnv({ init: false, isHostPage: false });
  const iframeEnv = createMockRuntimeEnv({ init: false, isHostPage: true });
  const { factory } = makeStatefulCdpFactory(new Map([
    [wsMain, mainEnv],
    [wsIframe, iframeEnv]
  ]));

  const discover = async () => ({
    port: 58321,
    pages: [
      { id: 'main-boot', type: 'page', url: 'http://127.0.0.1:41000/', webSocketDebuggerUrl: wsMain }
    ],
    allPages: [
      { id: 'main-boot', type: 'page', url: 'http://127.0.0.1:41000/', webSocketDebuggerUrl: wsMain },
      { id: 'swarm-boot', type: 'iframe', url: 'plugin://swarm--board-1/', webSocketDebuggerUrl: wsIframe }
    ]
  });

  const cfg = { enabled: true, language: 'zh-CN', brandTitle: 'english', shouldInject: true };

  // 1. 首次调用：主页面尚未水合（non_host_page），iframe 成功 -> 整体仍必须返回 ok: false + no_host_page_targets
  const bootRes = await liveI18n.injectRuntimeI18nIntoTargets({
    chineseConfig: cfg,
    _discoverCdp: discover,
    _createCdpClient: factory
  });
  assert.equal(bootRes.ok, false);
  assert.equal(bootRes.reason, 'no_host_page_targets');
  assert.equal(mainEnv.init, false);
  assert.equal(iframeEnv.init, true);

  // 2. 主页面水合完成后再次注入 -> 整体返回 ok: true 且主页面完成注入
  mainEnv.isHostPage = true;
  const readyRes = await liveI18n.injectRuntimeI18nIntoTargets({
    chineseConfig: cfg,
    _discoverCdp: discover,
    _createCdpClient: factory
  });
  assert.equal(readyRes.ok, true);
  assert.equal(mainEnv.init, true);
  assert.equal(readyRes.targets.find(t => t.id === 'main-boot')?.ok, true);
  assert.equal(readyRes.targets.find(t => t.id === 'main-boot')?.reason, undefined);
});

test('live-host: inspectPageInjectionState 在单次复检中回传运行时汉化存活态并在重注后置为待补注', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-livehost-i18n-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  writeChineseModuleConfig(tmpDir, { enabled: true, language: 'zh-CN', meterEnabled: true });

  const page = {
    id: 'page-1',
    type: 'page',
    url: 'http://127.0.0.1:41000/c/abc',
    webSocketDebuggerUrl: 'ws://127.0.0.1:58321/devtools/page/page-1'
  };
  let pageState = {
    mounted: true,
    suspended: false,
    version: '1.1.6',
    port: 49123,
    pid: process.pid,
    token: 'tok',
    runtimeI18nActive: false,
    runtimeI18nChineseActive: false,
    runtimeI18nBuildHash: null,
    runtimeI18nConfigSig: null
  };
  let evalCalls = 0;
  const cdpClientFactory = async () => ({
    async evaluateValue() {
      evalCalls += 1;
      return { ...pageState };
    },
    close() {}
  });

  // 1. evaluatePageNeedsReinject 单次调用即返回 runtimeI18nActive
  const verdict = await evaluatePageNeedsReinject(page, {
    expectedVer: '1.1.6',
    expectedPort: 49123,
    cdpClientFactory,
    probeOwnerHealthFn: async () => true
  });
  assert.equal(verdict.status, 'owned_by_self');
  assert.equal(verdict.needsInject, false);
  assert.equal(verdict.runtimeI18nActive, false);
  assert.equal(evalCalls, 1);

  // 2. reinjectMissingCdpPagesIfNeeded 将 runtimeI18nActive 同步写入 verifiedPageMap
  const verifiedPageMap = new Map();
  const cdpSnap = { port: 58321, pages: [page], allTargets: [page] };
  const liveInfo = { port: 49123, version: '1.1.6' };
  const r1 = await reinjectMissingCdpPagesIfNeeded(cdpSnap, liveInfo, {
    stateDir: tmpDir,
    _ignoreWatchLock: true,
    verifiedPageMap,
    reverifyIntervalMs: 0,
    _createCdpClient: cdpClientFactory,
    _probeOwnerHealth: async () => true
  });
  assert.equal(r1.reinjected, false);
  assert.equal(verifiedPageMap.get('page-1')?.runtimeI18nActive, false);

  // 3. 当页面完全失活后触发热重注，verifiedPageMap 应显式将 runtimeI18nActive 置为 false 驱动后续补注汉化
  pageState = { mounted: false };
  verifiedPageMap.get('page-1').runtimeI18nActive = true;
  const r2 = await reinjectMissingCdpPagesIfNeeded(cdpSnap, liveInfo, {
    stateDir: tmpDir,
    _ignoreWatchLock: true,
    verifiedPageMap,
    reverifyIntervalMs: 0,
    _createCdpClient: cdpClientFactory,
    _probeOwnerHealth: async () => true,
    _hotInject: async () => ({ ok: true, injectedCount: 1 })
  });
  assert.equal(r2.reinjected, true);
  assert.equal(verifiedPageMap.get('page-1')?.runtimeI18nActive, false);
});

test('sidecar runDualModePollCycle: 同 page.id 重载、单汉化失活、冷启动竞态、内置子框架与 reloadRequired 全链路自动恢复', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-sidecar-i18n-'));
  const prevAgDir = process.env.AG_DIR;
  process.env.AG_DIR = tmpDir;
  t.after(() => {
    if (prevAgDir !== undefined) process.env.AG_DIR = prevAgDir;
    else delete process.env.AG_DIR;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
  writeChineseModuleConfig(tmpDir, { enabled: true, language: 'zh-CN', brandTitle: 'english', meterEnabled: true });

  const mainMod = await import(MAIN_MJS_URL);
  const pageMain = {
    id: 'page-stable-id',
    type: 'page',
    url: 'http://127.0.0.1:41000/c/session-1',
    webSocketDebuggerUrl: 'ws://127.0.0.1:58321/devtools/page/page-stable-id'
  };
  const swarmIframe = {
    id: 'iframe-swarm-1',
    type: 'iframe',
    url: 'plugin://swarm--swarm_board-60000/',
    webSocketDebuggerUrl: 'ws://127.0.0.1:58321/devtools/page/iframe-swarm-1'
  };
  const thirdPartyIframe = {
    id: 'iframe-figma-1',
    type: 'iframe',
    url: 'plugin://figma--canvas/',
    webSocketDebuggerUrl: 'ws://127.0.0.1:58321/devtools/page/iframe-figma-1'
  };

  let currentCdpSnap = {
    cdpPortAlive: true,
    port: 58321,
    pages: [pageMain],
    allTargets: [pageMain]
  };
  let nextReinjectPlan = {
    reinjected: true,
    ownedByAnother: false,
    setRuntimeI18n: false
  };
  let injectCalls = [];
  let nextInjectResult = null;
  let probeCalls = 0;
  let nextProbeResult = null;

  const rt = await mainMod.bootNativeSidecarRuntime({
    testMode: true,
    forceStandalone: true,
    standalonePort: 0,
    skipAutoLauncherSync: true,
    lsAddress: '127.0.0.1:41000',
    stateDir: tmpDir,
    embeddedHost: createStubEmbeddedHost(49123),
    i18nReverifyIntervalMs: 0,
    i18nRetryBaseMs: 0,
    _inspectLiveCdpState: async () => currentCdpSnap,
    _reinjectMissingCdpPages: async (ownedSnap, _liveInfo, opts) => {
      for (const p of ownedSnap.pages) {
        const key = p.id || p.webSocketDebuggerUrl;
        const prev = opts.verifiedPageMap.get(key) || {
          url: p.url,
          verifiedAt: Date.now(),
          ownedByAnother: false,
          ownerPort: 49123
        };
        if (nextReinjectPlan.setRuntimeI18n !== undefined) {
          prev.runtimeI18nActive = nextReinjectPlan.setRuntimeI18n;
          prev.runtimeI18nChineseActive = Boolean(nextReinjectPlan.setRuntimeI18n);
          prev.runtimeI18nConfigSig = nextReinjectPlan.configSig !== undefined
            ? nextReinjectPlan.configSig
            : (nextReinjectPlan.setRuntimeI18n ? '1:zh-CN:english' : null);
          prev.runtimeI18nBuildHash = nextReinjectPlan.setRuntimeI18n ? 'hash12345678' : null;
        }
        opts.verifiedPageMap.set(key, prev);
      }
      return {
        checked: ownedSnap.pages.length,
        reinjected: Boolean(nextReinjectPlan.reinjected),
        ownedByAnother: Boolean(nextReinjectPlan.ownedByAnother),
        skippedReason: nextReinjectPlan.skippedReason
      };
    },
    _injectRuntimeI18n: async (opts) => {
      injectCalls.push({
        port: opts.port,
        config: opts.chineseConfig
      });
      if (typeof nextInjectResult === 'function') return nextInjectResult(opts);
      return nextInjectResult || {
        ok: true,
        buildHash: 'hash12345678',
        configSig: '1:zh-CN:english',
        injectedCount: 1,
        skippedCount: 0,
        failedCount: 0,
        targets: [
          { id: pageMain.id, type: 'page', url: pageMain.url, ok: true, skipped: false }
        ]
      };
    },
    _probeRuntimeI18n: async () => {
      probeCalls += 1;
      return nextProbeResult || {
        activeTargets: 2,
        chineseActiveTargets: 2,
        totalTargets: 2,
        targets: [
          { id: pageMain.id, type: 'page', url: pageMain.url, i18nActive: true, chineseActive: true, buildHash: 'hash12345678', configSig: '1:zh-CN:english' },
          { id: swarmIframe.id, type: 'iframe', url: swarmIframe.url, i18nActive: true, chineseActive: true, buildHash: 'hash12345678', configSig: '1:zh-CN:english' }
        ]
      };
    }
  });
  t.after(() => rt.shutdown({ disposeWindows: false }));

  // 1. 冷启动竞态：第 1 轮主页面返回 non_host_page（即使整体返回 ok:true 也不能写死缓存）
  nextInjectResult = {
    ok: true,
    buildHash: 'hash12345678',
    configSig: '1:zh-CN:english',
    injectedCount: 1,
    skippedCount: 1,
    failedCount: 0,
    targets: [
      { id: pageMain.id, type: 'page', url: pageMain.url, ok: true, skipped: true, reason: 'non_host_page' },
      { id: swarmIframe.id, type: 'iframe', url: swarmIframe.url, ok: true, skipped: false }
    ]
  };
  await rt.runDualModePollCycle();
  assert.equal(injectCalls.length, 1, '第 1 轮应尝试注入');

  // 2. 第 2 轮主页面水合完成，因上轮未锁死缓存，应自动补注并成功
  nextReinjectPlan = { reinjected: false, ownedByAnother: false, setRuntimeI18n: undefined };
  nextInjectResult = null;
  await rt.runDualModePollCycle();
  assert.equal(injectCalls.length, 2, '冷启动 non_host_page 后下轮必须自动重试补注');

  // 3. 稳态轮询（主页面 runtimeI18nActive=true 且配置未变）应跳过多余注入
  nextReinjectPlan = { reinjected: false, ownedByAnother: false, setRuntimeI18n: true };
  await rt.runDualModePollCycle();
  assert.equal(injectCalls.length, 2, '稳态下不应重复触发 CDP 汉化注入');

  // 4. 模拟窗口原地刷新（同 page.id、同 url）：插件本体被重注 (reinjected: true) -> 必须立即同步重注汉化
  nextReinjectPlan = { reinjected: true, ownedByAnother: false, setRuntimeI18n: false };
  await rt.runDualModePollCycle();
  assert.equal(injectCalls.length, 3, '同 page.id 重载导致本体重注后，必须自动重新注入汉化');

  // 5. 模拟仅汉化丢失（插件本体仍在 reinjected: false，但页面探活返回 runtimeI18nActive: false）-> 自动补注
  nextReinjectPlan = { reinjected: false, ownedByAnother: false, setRuntimeI18n: false };
  await rt.runDualModePollCycle();
  assert.equal(injectCalls.length, 4, '仅汉化失活时复检必须自动补注汉化');

  // 6. 后打开第三方 plugin:// iframe 不触发注入；后打开内置 plugin://swarm iframe 立即触发补注
  nextReinjectPlan = { reinjected: false, ownedByAnother: false, setRuntimeI18n: true };
  currentCdpSnap = {
    ...currentCdpSnap,
    allTargets: [pageMain, thirdPartyIframe]
  };
  await rt.runDualModePollCycle();
  assert.equal(injectCalls.length, 4, '第三方 plugin:// 子框架不应触发汉化注入');

  currentCdpSnap = {
    ...currentCdpSnap,
    allTargets: [pageMain, thirdPartyIframe, swarmIframe]
  };
  await rt.runDualModePollCycle();
  assert.equal(injectCalls.length, 5, '后打开的内置 plugin:// 子框架必须自动补注汉化');

  // 7. 内置 plugin:// 子框架原地刷新（同 id 与 url）时，周期探活发现 i18nActive=false 后自动补注
  nextProbeResult = {
    activeTargets: 1,
    chineseActiveTargets: 1,
    totalTargets: 2,
    targets: [
      { id: pageMain.id, type: 'page', url: pageMain.url, i18nActive: true, chineseActive: true, buildHash: 'hash12345678', configSig: '1:zh-CN:english' },
      { id: swarmIframe.id, type: 'iframe', url: swarmIframe.url, i18nActive: false, chineseActive: false }
    ]
  };
  await rt.runDualModePollCycle();
  assert.ok(probeCalls >= 1, '存在内置子框架时应执行子框架存活探测');
  assert.equal(injectCalls.length, 6, '内置子框架原地刷新失活后必须自动补注');

  // 8. 窗口列表短暂为空后恢复（同 page.id）-> lastChineseSig 已被清空，应重新注入
  currentCdpSnap = { cdpPortAlive: true, port: 58321, pages: [], allTargets: [] };
  await rt.runDualModePollCycle();
  currentCdpSnap = { cdpPortAlive: true, port: 58321, pages: [pageMain], allTargets: [pageMain] };
  nextReinjectPlan = { reinjected: false, ownedByAnother: false, setRuntimeI18n: undefined };
  await rt.runDualModePollCycle();
  assert.equal(injectCalls.length, 7, 'pages 短暂清空后恢复时必须重新注入汉化');

  // 9. 关闭中文后再重新开启 -> 必须重新触发注入
  writeChineseModuleConfig(tmpDir, { enabled: false, language: 'en', brandTitle: 'english', meterEnabled: true });
  await rt.runDualModePollCycle();
  assert.equal(injectCalls.length, 7, '关闭中文且品牌为英文时不应注入');
  writeChineseModuleConfig(tmpDir, { enabled: true, language: 'zh-CN', brandTitle: 'english', meterEnabled: true });
  await rt.runDualModePollCycle();
  assert.equal(injectCalls.length, 8, '重新开启中文后必须重新注入');

  // 10. 若窗口存在外部旧运行时返回 reloadRequired: true，同签名后续轮询不得重复刷 CDP；直到窗口重载失活后才恢复重试
  writeChineseModuleConfig(tmpDir, { enabled: true, language: 'zh-CN', brandTitle: 'translated', meterEnabled: true });
  nextInjectResult = {
    ok: false,
    reloadRequired: true,
    targets: [{ id: pageMain.id, type: 'page', url: pageMain.url, ok: false, reloadRequired: true }]
  };
  nextReinjectPlan = { reinjected: false, ownedByAnother: false, setRuntimeI18n: true, configSig: '1:zh-CN:english' };
  await rt.runDualModePollCycle();
  assert.equal(injectCalls.length, 9);
  await rt.runDualModePollCycle();
  assert.equal(injectCalls.length, 9, 'reloadRequired 同签名不应反复刷 CDP');

  // 页面真实重载后解除 reloadRequired 锁定
  nextInjectResult = {
    ok: true,
    buildHash: 'hash12345678',
    configSig: '1:zh-CN:translated',
    injectedCount: 1,
    skippedCount: 0,
    failedCount: 0,
    targets: [{ id: pageMain.id, type: 'page', url: pageMain.url, ok: true, skipped: false }]
  };
  nextReinjectPlan = { reinjected: true, ownedByAnother: false, setRuntimeI18n: false };
  await rt.runDualModePollCycle();
  assert.equal(injectCalls.length, 10, '窗口真实重载后必须解除 reloadRequired 并完成注入');

  // 11. 即使 meter 模块被关闭（skippedReason: 'meter_disabled'），周期探活发现页面失去汉化后仍应自动补注
  writeChineseModuleConfig(tmpDir, { enabled: true, language: 'zh-CN', brandTitle: 'translated', meterEnabled: false });
  nextReinjectPlan = { reinjected: false, ownedByAnother: false, setRuntimeI18n: undefined, skippedReason: 'meter_disabled' };
  nextProbeResult = {
    activeTargets: 0,
    chineseActiveTargets: 0,
    totalTargets: 1,
    targets: [{ id: pageMain.id, type: 'page', url: pageMain.url, i18nActive: false, chineseActive: false }]
  };
  const probesBeforeMeterDisabled = probeCalls;
  await rt.runDualModePollCycle();
  assert.ok(probeCalls > probesBeforeMeterDisabled, 'meter_disabled 模式下应走只读探活检查汉化存活态');
  assert.equal(injectCalls.length, 11, 'meter_disabled 模式下探活发现汉化失活后必须自动补注');
});
