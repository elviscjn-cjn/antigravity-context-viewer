'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';
process.env.NODE_ENV = 'test';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const liveI18n = require('../lib/live-i18n');

const ROOT = path.resolve(__dirname, '..');

function createMockRuntimeEnv(initial = {}) {
  const state = {
    init: Boolean(initial.init),
    hasHotUpdate: initial.hasHotUpdate !== false,
    meta: initial.meta ? { ...initial.meta } : null,
    config: initial.config ? { ...initial.config } : null,
    contextMeterActive: initial.contextMeterActive !== false,
    isHostPage: initial.isHostPage !== false,
    evalCalls: 0,
    openedClients: 0,
    closedClients: 0,
    activeClients: 0
  };
  return state;
}

function makeStatefulCdpFactory(envByWs, hooks = {}) {
  const stats = {
    opened: 0,
    closed: 0,
    evals: 0,
    clients: []
  };

  const factory = async (wsUrl, opts = {}) => {
    if (typeof hooks.onConnect === 'function') {
      const custom = await hooks.onConnect(wsUrl, opts, stats);
      if (custom !== undefined) return custom;
    }
    const env = envByWs.get(wsUrl);
    if (!env) throw new Error(`unknown mock wsUrl: ${wsUrl}`);
    stats.opened++;
    env.openedClients++;
    env.activeClients++;
    let isClosed = false;

    const client = {
      wsUrl,
      get closed() {
        return isClosed;
      },
      async evaluateValue(expression, evalOpts = {}) {
        stats.evals++;
        env.evalCalls++;
        if (typeof hooks.onEvaluate === 'function') {
          const override = await hooks.onEvaluate({ wsUrl, expression, evalOpts, env, client, stats });
          if (override !== undefined) return override;
        }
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
          const chineseActive = Boolean(
            env.init && (!env.config || (env.config.enabled !== false && env.config.language !== 'en'))
          );
          return {
            i18nActive: env.init,
            chineseActive,
            mode: env.meta?.mode || (env.init ? 'preload-or-external' : null),
            buildHash: env.meta?.buildHash || null,
            configSig: env.meta?.configSig || null,
            dictEntries: env.meta?.dictEntries || null,
            contextMeterActive: env.contextMeterActive
          };
        }
        if (expression.includes('const brandOnly =')) {
          const cfgMatch = expression.match(/const nextCfg = (\{.*?\});/);
          const sigMatch = expression.match(/const nextSig = ("[^"]*");/);
          if (cfgMatch) env.config = JSON.parse(cfgMatch[1]);
          if (sigMatch && env.meta) env.meta.configSig = JSON.parse(sigMatch[1]);
          return {
            init: env.init,
            meta: env.meta ? { ...env.meta } : null,
            contextMeterActive: env.contextMeterActive
          };
        }
        // 全量 bundle 注入模拟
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
        if (!isClosed) {
          isClosed = true;
          stats.closed++;
          env.closedClients++;
          env.activeClients--;
        }
        if (typeof hooks.onClose === 'function') {
          return hooks.onClose({ wsUrl, env, client, stats });
        }
      }
    };
    stats.clients.push(client);
    return client;
  };

  return { factory, stats };
}

// =========================================================================
// 1. 内置 plugin:// 白名单与第三方插件隔离 + 回环限制 + URL 脱敏
// =========================================================================
test('1. 内置 plugin:// 白名单放行、第三方插件隔离与回环 WS 安全过滤', () => {
  for (const prefix of liveI18n.DEFAULT_BUILTIN_PLUGIN_PREFIXES) {
    assert.equal(
      liveI18n.isAllowedPluginIframeUrl(`${prefix}panel/index.html?lang=zh`),
      true,
      `内置前缀 ${prefix} 必须被白名单放行`
    );
  }
  assert.equal(liveI18n.isAllowedPluginIframeUrl('PLUGIN://SWARM--Board-1/'), true, '白名单判断应大小写不敏感');

  for (const thirdParty of [
    'plugin://figma--canvas/',
    'plugin://thirdparty-mcp--dashboard/',
    'plugin://evil-plugin/index.html',
    'https://127.0.0.1:41000/',
    '',
    null,
    undefined
  ]) {
    assert.equal(
      liveI18n.isAllowedPluginIframeUrl(thirdParty),
      false,
      `非内置目标 ${String(thirdParty)} 必须被默认隔离拒绝`
    );
  }

  assert.equal(
    liveI18n.isAllowedPluginIframeUrl('plugin://custom-mcp--view/', {
      pluginIframeAllowlist: [/^plugin:\/\/custom-mcp--/i]
    }),
    true,
    '应支持自定义正则白名单规则'
  );
  assert.equal(
    liveI18n.isAllowedPluginIframeUrl('plugin://figma--canvas/', { includeAllPluginIframes: true }),
    true,
    '显式 includeAllPluginIframes: true 时应放行第三方 plugin://'
  );

  const collected = liveI18n.collectLocalizationTargets({
    pages: [
      { id: 'host-1', type: 'page', url: 'http://127.0.0.1:5000/chat?token=secret#top', webSocketDebuggerUrl: 'ws://127.0.0.1:58321/devtools/page/host-1' },
      { id: 'host-dup', type: 'page', url: 'http://127.0.0.1:5000/chat', webSocketDebuggerUrl: 'ws://127.0.0.1:58321/devtools/page/host-1' },
      { id: 'remote-bad', type: 'page', url: 'https://example.com/', webSocketDebuggerUrl: 'ws://10.0.0.8:58321/devtools/page/remote-bad' },
      { id: 'wss-bad', type: 'page', url: 'https://127.0.0.1/', webSocketDebuggerUrl: 'wss://127.0.0.1:58321/devtools/page/wss-bad' }
    ],
    allPages: [
      { id: 'iframe-ok', type: 'iframe', url: 'plugin://agy--inspector/?secret=1#h', webSocketDebuggerUrl: 'ws://localhost:58321/devtools/page/iframe-ok' },
      { id: 'iframe-3p', type: 'iframe', url: 'plugin://marketplace--ext/', webSocketDebuggerUrl: 'ws://127.0.0.1:58321/devtools/page/iframe-3p' }
    ]
  });

  assert.deepEqual(collected.map(t => t.id), ['host-1', 'iframe-ok']);
  assert.equal(liveI18n.sanitizeTargetUrl('http://127.0.0.1:5000/chat?token=secret#top'), 'http://127.0.0.1:5000/chat');
  assert.equal(liveI18n.sanitizeTargetUrl('plugin://agy--inspector/?secret=1#h'), 'plugin://agy--inspector/');
});

// =========================================================================
// 2. Bundle / Asset LRU 缓存命中、文件改写失效与有界淘汰
// =========================================================================
test('2. Bundle 与 Asset 有界 LRU 缓存命中、文件改写即时失效与单条淘汰', (t) => {
  liveI18n.clearRuntimeI18nCacheForTest();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w11a-lru-'));
  t.after(() => {
    liveI18n.clearRuntimeI18nCacheForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const dictPath = path.join(tmpDir, 'zh-CN.json');
  const runtimePath = path.join(tmpDir, 'i18n-runtime.js');
  fs.writeFileSync(dictPath, JSON.stringify({ exact: { Settings: '设置', Save: '保存' } }), 'utf8');
  fs.writeFileSync(runtimePath, 'window.__AGY_I18N_INITIALIZED__ = true; window.__AGY_I18N_HOT_UPDATE__ = function(){};', 'utf8');

  // 将 mtime 回拨 10 秒使其进入稳定文件窗口，触发 stat 指纹命中
  const pastDate = new Date(Date.now() - 10_000);
  fs.utimesSync(dictPath, pastDate, pastDate);
  fs.utimesSync(runtimePath, pastDate, pastDate);

  const cfg = { enabled: true, language: 'zh-CN', brandTitle: 'english' };
  const b1 = liveI18n.buildRuntimeI18nBundle({ dictPath, runtimePath, chineseConfig: cfg });
  const b2 = liveI18n.buildRuntimeI18nBundle({ dictPath, runtimePath, chineseConfig: cfg });
  assert.equal(b1, b2, '稳定文件与相同配置二次构建必须复用缓存对象');
  assert.equal(b1.dictEntries, 2);

  const s1 = liveI18n.getRuntimeI18nCacheStats();
  assert.equal(s1.assetReads, 1);
  assert.equal(s1.assetStatHits, 1);
  assert.equal(s1.bundleMisses, 1);
  assert.equal(s1.bundleHits, 1);

  // 改写词典内容后必须立即失效重新读盘并产出新 buildHash
  fs.writeFileSync(dictPath, JSON.stringify({ exact: { Settings: '设置', Save: '保存', Close: '关闭' } }), 'utf8');
  const b3 = liveI18n.buildRuntimeI18nBundle({ dictPath, runtimePath, chineseConfig: cfg });
  assert.notEqual(b3.buildHash, b1.buildHash, '词典改写后必须产出新的 buildHash');
  assert.equal(b3.dictEntries, 3);
  const s2 = liveI18n.getRuntimeI18nCacheStats();
  assert.equal(s2.assetReads, 2);
  assert.equal(s2.bundleMisses, 2);

  // 写入超过 BUNDLE_CACHE_LIMIT 个变体，验证严格有界淘汰
  for (let i = 0; i < liveI18n.BUNDLE_CACHE_LIMIT + 4; i++) {
    const p = path.join(tmpDir, `dict-${i}.json`);
    fs.writeFileSync(p, JSON.stringify({ exact: { [`K_${i}`]: `V_${i}` } }), 'utf8');
    liveI18n.buildRuntimeI18nBundle({ dictPath: p, runtimePath, chineseConfig: cfg });
  }
  const s3 = liveI18n.getRuntimeI18nCacheStats();
  assert.equal(s3.bundleSize, liveI18n.BUNDLE_CACHE_LIMIT);
  assert.ok(s3.evictions >= 4);
});

// =========================================================================
// 3. CDP 注入各阶段抛错及 close() 二次异常时 100% 调用 client.close() 无句柄泄漏
// =========================================================================
test('3. CDP 注入抛错（pre-check / hot-update / full-inject / close 二次异常）时 100% 确定性关闭客户端', async () => {
  liveI18n.clearRuntimeI18nCacheForTest();
  const bundle = liveI18n.buildRuntimeI18nBundle({
    chineseConfig: { enabled: true, language: 'zh-CN', brandTitle: 'english' }
  });
  const wsUrl = 'ws://127.0.0.1:58321/devtools/page/err-page';
  const target = { id: 'err-page', type: 'page', url: 'http://127.0.0.1:41000/c/err', webSocketDebuggerUrl: wsUrl };

  // 3.1 pre-check 阶段异步抛错 + close() 自身同步抛错不得掩盖业务错误
  {
    const env = createMockRuntimeEnv();
    const { factory, stats } = makeStatefulCdpFactory(new Map([[wsUrl, env]]), {
      onEvaluate: () => { throw new Error('pre_check_boom'); },
      onClose: () => { throw new Error('close_secondary_boom'); }
    });
    await assert.rejects(
      () => liveI18n.injectRuntimeI18nTarget(target, bundle, { _createCdpClient: factory }),
      /pre_check_boom/
    );
    assert.equal(stats.opened, 1);
    assert.equal(stats.closed, 1, 'pre-check 抛错时必须关闭 CDP 客户端');
    assert.equal(env.activeClients, 0);
  }

  // 3.2 sameBaseBundle hot-update 阶段抛错 + close() 返回 rejected Promise 不得引发未捕获拒绝
  {
    const env = createMockRuntimeEnv({
      init: true,
      hasHotUpdate: true,
      meta: { mode: 'cdp-runtime', buildHash: bundle.buildHash, configSig: '1:zh-CN:translated' },
      config: { enabled: true, language: 'zh-CN', brandTitle: 'translated' }
    });
    const { factory, stats } = makeStatefulCdpFactory(new Map([[wsUrl, env]]), {
      onEvaluate: ({ expression }) => {
        if (expression.includes('const brandOnly =')) {
          throw new Error('hot_update_boom');
        }
        return undefined;
      },
      onClose: () => Promise.reject(new Error('async_close_err'))
    });
    await assert.rejects(
      () => liveI18n.injectRuntimeI18nTarget(target, bundle, { _createCdpClient: factory }),
      /hot_update_boom/
    );
    assert.equal(stats.opened, 1);
    assert.equal(stats.closed, 1, 'hot-update 抛错时必须关闭 CDP 客户端');
    assert.equal(env.activeClients, 0);
  }

  // 3.3 全量注入阶段抛错（通过 injectRuntimeI18nIntoTargets 聚合为 failedCount: 1）
  {
    const env = createMockRuntimeEnv({ init: false });
    const { factory, stats } = makeStatefulCdpFactory(new Map([[wsUrl, env]]), {
      onEvaluate: ({ expression }) => {
        if (!expression.includes('isHostPage:')) {
          throw new Error('full_inject_boom');
        }
        return undefined;
      }
    });
    const res = await liveI18n.injectRuntimeI18nIntoTargets({
      chineseConfig: { enabled: true, language: 'zh-CN', brandTitle: 'english', shouldInject: true },
      _discoverCdp: async () => ({
        port: 58321,
        pages: [target],
        allPages: [target]
      }),
      _createCdpClient: factory
    });
    assert.equal(res.ok, false);
    assert.equal(res.failedCount, 1);
    assert.match(res.targets[0].error, /full_inject_boom/);
    assert.equal(stats.opened, 1);
    assert.equal(stats.closed, 1, '全量注入抛错时必须关闭 CDP 客户端');
    assert.equal(env.activeClients, 0);
  }
});

// =========================================================================
// 4. CDP 连接超时（含迟到 resolve 竞态）与求值挂起超时确定性回收
// =========================================================================
test('4. CDP 求值超时与连接迟到竞态均触发确定性关闭且不阻塞其他目标探测', async () => {
  liveI18n.clearRuntimeI18nCacheForTest();
  const bundle = liveI18n.buildRuntimeI18nBundle({
    chineseConfig: { enabled: true, language: 'zh-CN', brandTitle: 'english' }
  });
  const wsHangEval = 'ws://127.0.0.1:58321/devtools/page/hang-eval';
  const wsHangInject = 'ws://127.0.0.1:58321/devtools/page/hang-inject';
  const wsLateConn = 'ws://127.0.0.1:58321/devtools/page/late-conn';
  const wsHealthy = 'ws://127.0.0.1:58321/devtools/page/healthy';

  // 4.1 pre-check 永不返回 -> 在 evalTimeoutMs 内超时 reject 且立即调用 client.close()
  {
    const env = createMockRuntimeEnv();
    const { factory, stats } = makeStatefulCdpFactory(new Map([[wsHangEval, env]]), {
      onEvaluate: () => new Promise(() => {})
    });
    const t0 = Date.now();
    await assert.rejects(
      () => liveI18n.injectRuntimeI18nTarget(
        { id: 'hang-eval', type: 'page', url: 'http://127.0.0.1:41000/hang', webSocketDebuggerUrl: wsHangEval },
        bundle,
        { _createCdpClient: factory, evalTimeoutMs: 40 }
      ),
      /timeout/i
    );
    assert.ok(Date.now() - t0 < 500, '求值超时应快速触发而不能长时间挂起');
    assert.equal(stats.opened, 1);
    assert.equal(stats.closed, 1, '求值超时后必须在 finally 中关闭客户端');
    assert.equal(env.activeClients, 0);
  }

  // 4.2 全量注入永不返回 -> 在 injectTimeoutMs 内超时 reject 且调用 client.close()
  {
    const env = createMockRuntimeEnv({ init: false });
    const { factory, stats } = makeStatefulCdpFactory(new Map([[wsHangInject, env]]), {
      onEvaluate: ({ expression }) => {
        if (!expression.includes('isHostPage:')) return new Promise(() => {});
        return undefined;
      }
    });
    await assert.rejects(
      () => liveI18n.injectRuntimeI18nTarget(
        { id: 'hang-inject', type: 'page', url: 'http://127.0.0.1:41000/hang-inj', webSocketDebuggerUrl: wsHangInject },
        bundle,
        { _createCdpClient: factory, evalTimeoutMs: 200, injectTimeoutMs: 40 }
      ),
      /inject timeout/i
    );
    assert.equal(stats.opened, 1);
    assert.equal(stats.closed, 1, '全量注入超时后必须关闭客户端');
    assert.equal(env.activeClients, 0);
  }

  // 4.3 connect 超时后底层迟到 resolve 出 lateClient -> 自动补调 lateClient.close() 杜绝半开句柄
  {
    let lateClientClosed = 0;
    const lateFactory = () => new Promise((resolve) => {
      setTimeout(() => {
        resolve({
          evaluateValue: async () => ({}),
          close() { lateClientClosed++; }
        });
      }, 90);
    });
    await assert.rejects(
      () => liveI18n.injectRuntimeI18nTarget(
        { id: 'late-conn', type: 'page', url: 'http://127.0.0.1:41000/late', webSocketDebuggerUrl: wsLateConn },
        bundle,
        { _createCdpClient: lateFactory, connectTimeoutMs: 35 }
      ),
      /connect timeout/i
    );
    await new Promise((r) => setTimeout(r, 110));
    assert.equal(lateClientClosed, 1, '连接超时后迟到 resolve 的 CDP 客户端必须被自动关闭');
  }

  // 4.4 probeRuntimeI18nTargets 中前一个目标求值超时关闭，不影响后续健康目标完成探测
  {
    const hangEnv = createMockRuntimeEnv();
    const okEnv = createMockRuntimeEnv({
      init: true,
      meta: { mode: 'cdp-runtime', buildHash: bundle.buildHash, configSig: bundle.configSig, dictEntries: bundle.dictEntries },
      config: { enabled: true, language: 'zh-CN', brandTitle: 'english' }
    });
    const { factory, stats } = makeStatefulCdpFactory(new Map([
      [wsHangEval, hangEnv],
      [wsHealthy, okEnv]
    ]), {
      onEvaluate: ({ wsUrl }) => {
        if (wsUrl === wsHangEval) return new Promise(() => {});
        return undefined;
      }
    });
    const probe = await liveI18n.probeRuntimeI18nTargets({
      evalTimeoutMs: 40,
      _discoverCdp: async () => ({
        port: 58321,
        pages: [
          { id: 'hang', type: 'page', url: 'http://127.0.0.1:41000/hang', webSocketDebuggerUrl: wsHangEval },
          { id: 'ok', type: 'page', url: 'http://127.0.0.1:41000/ok', webSocketDebuggerUrl: wsHealthy }
        ],
        allPages: []
      }),
      _createCdpClient: factory
    });
    assert.equal(probe.totalTargets, 2);
    assert.equal(probe.activeTargets, 1);
    assert.equal(probe.chineseActiveTargets, 1);
    assert.equal(probe.targets[0].i18nActive, false);
    assert.match(probe.targets[0].error, /timeout/i);
    assert.equal(probe.targets[1].i18nActive, true);
    assert.equal(stats.opened, 2);
    assert.equal(stats.closed, 2, 'probe 中超时与成功目标均须 100% 关闭连接');
    assert.equal(hangEnv.activeClients, 0);
    assert.equal(okEnv.activeClients, 0);
  }
});

// =========================================================================
// 5. 目标页面短窗口签名记忆化防抖：零冗余 CDP IPC 且返回结构 100% 一致
// =========================================================================
test('5. 目标页面短窗口注入签名记忆化命中时零 CDP 连接与零 Runtime.evaluate，且返回结构 100% 一致', async () => {
  liveI18n.clearRuntimeI18nCacheForTest();
  const wsUrl = 'ws://127.0.0.1:58321/devtools/page/memo-1';
  const target = { id: 'memo-1', type: 'page', url: 'http://127.0.0.1:41000/c/memo?tab=1', webSocketDebuggerUrl: wsUrl };
  const env = createMockRuntimeEnv({ init: false });
  const { factory, stats } = makeStatefulCdpFactory(new Map([[wsUrl, env]]));
  const cfg = { enabled: true, language: 'zh-CN', brandTitle: 'english', shouldInject: true };
  const discover = async () => ({ port: 58321, pages: [target], allPages: [target] });

  // 1) 首次注入：走真实 CDP 连接与注入
  const r1 = await liveI18n.injectRuntimeI18nIntoTargets({
    chineseConfig: cfg,
    verifiedTargetTtlMs: 1500,
    _discoverCdp: discover,
    _createCdpClient: factory
  });
  assert.equal(r1.ok, true);
  assert.equal(r1.injectedCount, 1);
  assert.equal(stats.opened, 1);
  assert.equal(stats.closed, 1);

  // 2) 不带 TTL 的真实 CDP 预检跳过（作为字段结构基线）
  const baselineSkip = await liveI18n.injectRuntimeI18nIntoTargets({
    chineseConfig: cfg,
    _discoverCdp: discover,
    _createCdpClient: factory
  });
  assert.equal(baselineSkip.ok, true);
  assert.equal(baselineSkip.skippedCount, 1);
  assert.equal(stats.opened, 2, '未开启 TTL 时应保持默认每次实时预检行为');
  const openedBeforeMemo = stats.opened;
  const evalsBeforeMemo = stats.evals;

  // 3) 开启短窗口记忆化（显式 verifiedTargetTtlMs 或 useVerifiedTargetCache: true）-> 零 CDP 连接、零 evaluateValue
  const memoRes1 = await liveI18n.injectRuntimeI18nIntoTargets({
    chineseConfig: cfg,
    verifiedTargetTtlMs: 1500,
    _discoverCdp: discover,
    _createCdpClient: factory
  });
  const memoRes2 = await liveI18n.injectRuntimeI18nIntoTargets({
    chineseConfig: cfg,
    useVerifiedTargetCache: true,
    _discoverCdp: discover,
    _createCdpClient: factory
  });

  assert.equal(stats.opened, openedBeforeMemo, '记忆化命中不得新建任何 CDP WebSocket 连接');
  assert.equal(stats.evals, evalsBeforeMemo, '记忆化命中不得触发任何 Runtime.evaluate IPC');
  assert.deepEqual(memoRes1, baselineSkip, '记忆化返回结构与字段必须 100% 与真实预检跳过结果一致');
  assert.deepEqual(memoRes2, baselineSkip, 'useVerifiedTargetCache: true 返回结构必须 100% 一致');

  const cacheStats = liveI18n.getRuntimeI18nCacheStats();
  assert.equal(cacheStats.targetMemoHits, 2);
  assert.equal(cacheStats.verifiedTargetSize, 1);
});

// =========================================================================
// 6. 记忆化穿透与自动失效：URL 变化、配置签名变化、TTL 过期、force:true、clearCache、probe 失效
// =========================================================================
test('6. 目标导航/URL 变化、配置变更、TTL 过期、force:true 与 clearRuntimeI18nCacheForTest 均立即穿透重检', async () => {
  liveI18n.clearRuntimeI18nCacheForTest();
  const wsUrl = 'ws://127.0.0.1:58321/devtools/page/nav-1';
  let currentUrl = 'http://127.0.0.1:41000/c/page-a';
  const env = createMockRuntimeEnv({ init: false });
  const { factory, stats } = makeStatefulCdpFactory(new Map([[wsUrl, env]]));
  const discover = async () => ({
    port: 58321,
    pages: [{ id: 'nav-1', type: 'page', url: currentUrl, webSocketDebuggerUrl: wsUrl }],
    allPages: []
  });

  const cfgEnBrand = { enabled: true, language: 'zh-CN', brandTitle: 'english', shouldInject: true };
  const cfgZhBrand = { enabled: true, language: 'zh-CN', brandTitle: 'translated', shouldInject: true };

  // 首次注入写入验证缓存
  await liveI18n.injectRuntimeI18nIntoTargets({
    chineseConfig: cfgEnBrand,
    verifiedTargetTtlMs: 2000,
    _discoverCdp: discover,
    _createCdpClient: factory
  });
  assert.equal(stats.opened, 1);

  // 6.1 URL 变化（模拟导航/刷新到新路径）-> 立即穿透缓存重新连接并重注
  currentUrl = 'http://127.0.0.1:41000/c/page-b';
  env.init = false; // 模拟页面导航后 DOM 环境重置
  env.meta = null;
  const navRes = await liveI18n.injectRuntimeI18nIntoTargets({
    chineseConfig: cfgEnBrand,
    verifiedTargetTtlMs: 2000,
    _discoverCdp: discover,
    _createCdpClient: factory
  });
  assert.equal(navRes.ok, true);
  assert.equal(navRes.injectedCount, 1, 'URL 导航变化后必须立即穿透缓存完成重注');
  assert.equal(stats.opened, 2);

  // 6.2 configSig 变化 -> 立即穿透缓存走热更新
  const cfgChangeRes = await liveI18n.injectRuntimeI18nIntoTargets({
    chineseConfig: cfgZhBrand,
    verifiedTargetTtlMs: 2000,
    _discoverCdp: discover,
    _createCdpClient: factory
  });
  assert.equal(cfgChangeRes.ok, true);
  assert.equal(cfgChangeRes.injectedCount, 1);
  assert.equal(cfgChangeRes.targets[0].brandRefreshed, true);
  assert.equal(stats.opened, 3);

  // 6.3 options.force === true -> 立即穿透缓存
  const forceRes = await liveI18n.injectRuntimeI18nIntoTargets({
    chineseConfig: cfgZhBrand,
    verifiedTargetTtlMs: 2000,
    force: true,
    _discoverCdp: discover,
    _createCdpClient: factory
  });
  assert.equal(forceRes.ok, true);
  assert.equal(stats.opened, 4, 'options.force === true 必须绕过短窗口记忆化');

  // 6.4 clearRuntimeI18nCacheForTest() -> 立即清空缓存穿透
  liveI18n.clearRuntimeI18nCacheForTest();
  assert.equal(liveI18n.getRuntimeI18nCacheStats().verifiedTargetSize, 0);
  await liveI18n.injectRuntimeI18nIntoTargets({
    chineseConfig: cfgZhBrand,
    verifiedTargetTtlMs: 2000,
    _discoverCdp: discover,
    _createCdpClient: factory
  });
  assert.equal(stats.opened, 5);

  // 6.5 TTL 到期 -> 自动穿透重检
  await new Promise((r) => setTimeout(r, 45));
  await liveI18n.injectRuntimeI18nIntoTargets({
    chineseConfig: cfgZhBrand,
    verifiedTargetTtlMs: 30,
    _discoverCdp: discover,
    _createCdpClient: factory
  });
  assert.equal(stats.opened, 6, '超过 TTL 后必须重新连接校验');

  // 6.6 probeRuntimeI18nTargets 短窗口复用与目标掉线后自动失效
  const p1 = await liveI18n.probeRuntimeI18nTargets({
    verifiedTargetTtlMs: 2000,
    _discoverCdp: discover,
    _createCdpClient: factory
  });
  assert.equal(p1.activeTargets, 1);
  assert.equal(stats.opened, 7);

  const p2 = await liveI18n.probeRuntimeI18nTargets({
    verifiedTargetTtlMs: 2000,
    _discoverCdp: discover,
    _createCdpClient: factory
  });
  assert.deepEqual(p2, p1, '短窗口内 probe 复用必须与实时探测结构 100% 一致');
  assert.equal(stats.opened, 7, '短窗口内 probe 命中不得新建连接');

  // 强制探测发现目标已重置未初始化 -> 自动清理 verifiedTargetCache，随后注入立刻重注
  env.init = false;
  env.meta = null;
  const pReset = await liveI18n.probeRuntimeI18nTargets({
    force: true,
    _discoverCdp: discover,
    _createCdpClient: factory
  });
  assert.equal(pReset.activeTargets, 0);
  assert.equal(liveI18n.getRuntimeI18nCacheStats().verifiedTargetSize, 0);
  assert.equal(stats.opened, 8);
  assert.equal(stats.closed, 8, '全流程所有打开的 CDP 连接均已确定性关闭');
});

// =========================================================================
// 7. 永久禁用词与导出契约守卫
// =========================================================================
test('7. 零永久禁用词红线、导出契约完整与默认短窗口常量校验', () => {
  const liveI18nSrc = fs.readFileSync(path.join(ROOT, 'lib', 'live-i18n.js'), 'utf8');
  const selfTestSrc = fs.readFileSync(__filename, 'utf8');
  const forbidden = ['\u9a7e\u9a76\u8231', 'cock\x70it', '\u5723\u8bde'];

  for (const word of forbidden) {
    assert.equal(
      liveI18nSrc.toLowerCase().includes(word.toLowerCase()),
      false,
      `lib/live-i18n.js 严禁包含禁用词 ${word}`
    );
    assert.equal(
      selfTestSrc.toLowerCase().includes(word.toLowerCase()),
      false,
      '测试文件本身亦不得硬编码禁用词字面量'
    );
  }

  assert.equal(liveI18n.DEFAULT_VERIFIED_TARGET_TTL_MS, 1500);
  assert.ok(liveI18n.VERIFIED_TARGET_CACHE_LIMIT >= 32);

  for (const fnName of [
    'isAllowedPluginIframeUrl',
    'sanitizeTargetUrl',
    'shouldBlockTestCdpAccess',
    'buildEmptyRuntimeI18nProbe',
    'resolveRuntimeChineseConfig',
    'buildConfigSignature',
    'buildRuntimeI18nBundle',
    'getRuntimeI18nCacheStats',
    'clearRuntimeI18nCacheForTest',
    'collectLocalizationTargets',
    'injectRuntimeI18nTarget',
    'injectRuntimeI18nIntoTargets',
    'probeRuntimeI18nTargets'
  ]) {
    assert.equal(typeof liveI18n[fnName], 'function', `导出函数 ${fnName} 必须存在`);
  }
});
