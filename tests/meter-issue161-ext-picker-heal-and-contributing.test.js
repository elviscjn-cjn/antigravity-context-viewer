'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const vm = require('node:vm');

const { createCloudCodeContextProxy } = require('../lib/cloudcode-proxy');
const { mountModelIconsInDom } = require('../lib/model-icons');

const SAMPLE_CUSTOM_MODELS = {
  enabled: true,
  providers: [
    {
      id: 'deepseek-main',
      name: 'DeepSeek',
      preset: 'deepseek',
      protocol: 'chat',
      baseUrl: 'https://api.deepseek.com/v1',
      apiKey: 'sk-test-placeholder-only',
      enabled: true,
      models: [
        {
          slot: 10,
          id: 'deepseek-chat',
          label: 'DeepSeek-V4.1-Flash',
          enabled: true,
          effort: 'high',
          thinking: true,
          tools: true
        }
      ]
    }
  ]
};

test('1. SetCloudCodeURL 绑定至本地代理时自动触发 GetUserStatus({ forceRefresh: true }) 刷新模型目录缓存', async () => {
  const rpcCalls = [];
  const mockApi = {
    origin: 'http://127.0.0.1:61001',
    async rpc(method, payload) {
      rpcCalls.push({ method, payload });
      return { ok: true };
    }
  };
  const proxy = createCloudCodeContextProxy({
    customModels: SAMPLE_CUSTOM_MODELS
  });
  try {
    const res = await proxy.applyConfig({
      enabled: true,
      syncLs: true,
      skipProbe: true,
      rpcOptions: { api: mockApi }
    });
    assert.equal(res.ok, true);
    assert.equal(res.languageServerConnected, true);
    assert.equal(res.boundLsEndpoint, 'http://127.0.0.1:61001');
    const methods = rpcCalls.map((c) => c.method);
    assert.ok(methods.includes('SetCloudCodeURL'), '应调用 SetCloudCodeURL');
    assert.ok(methods.includes('GetMendelFlags'), '应调用 GetMendelFlags');
    const refreshCall = rpcCalls.find((c) => c.method === 'GetUserStatus');
    assert.ok(refreshCall, '应主动调用 GetUserStatus 触发宿主模型目录刷新');
    assert.deepEqual(refreshCall.payload, { forceRefresh: true });
  } finally {
    await proxy.stop({ restoreUpstream: false });
  }
});

test('2. 启用外部模型时，Google 上游探测失败不阻断本地反代挂载，且连续瞬时失败绝不自杀卸载本地反代', async () => {
  const deadPortServer = http.createServer((_req, res) => {
    res.writeHead(503, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'upstream_unavailable' }));
  });
  await new Promise((r) => deadPortServer.listen(0, '127.0.0.1', r));
  const deadPort = deadPortServer.address().port;
  const deadUpstream = `http://127.0.0.1:${deadPort}`;

  const setUrls = [];
  const proxy = createCloudCodeContextProxy({
    upstreamUrl: deadUpstream,
    allowLoopbackUpstreamForTest: true,
    proxyOptions: { _env: {} },
    customModels: SAMPLE_CUSTOM_MODELS,
    setCloudCodeUrlFn: async (u) => {
      setUrls.push(u);
      return { ok: true };
    }
  });

  try {
    // 即使 skipProbe: false 且上游返回 503，只要 custom.enabled 为 true 也必须照常启动本地反代
    const applied = await proxy.applyConfig({
      enabled: true,
      syncLs: true,
      skipProbe: false
    });
    assert.equal(applied.ok, true);
    assert.equal(applied.enabled, true);
    assert.equal(applied.running, true);
    assert.equal(applied.autoDisabled, false);
    assert.equal(setUrls.length, 1);
    assert.match(setUrls[0], /^http:\/\/127\.0\.0\.1:\d+$/);

    // 连续触发 3 次 fetchAvailableModels 503 失败，验证 custom.enabled 下绝不触发 triggerAutoFallback 自杀关停
    for (let i = 0; i < 3; i += 1) {
      const r = await fetch(`${applied.localUrl}/v1internal:fetchAvailableModels`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}'
      });
      assert.equal(r.status, 503);
    }
    await new Promise((r) => setTimeout(r, 40));
    const stAfter = proxy.getStatus();
    assert.equal(stAfter.enabled, true, '外部模型启用期间代理不得因上游波动自动停用');
    assert.equal(stAfter.running, true, '本地代理服务器必须继续运行');
    assert.equal(stAfter.autoDisabled, false);
  } finally {
    await proxy.stop({ restoreUpstream: false });
    await new Promise((r) => deadPortServer.close(r));
  }
});

test('3. ensureLanguageServerBound 在切号/LanguageServer 换端口或 catalogReady=false 时自动重绑并重刷模型目录', async () => {
  let upstreamPayload = JSON.stringify({ models: { 'gemini-neon': { displayName: 'Gemini Neon' } } });
  const fakeUpstream = http.createServer((req, res) => {
    if (req.url.includes('fetchAvailableModels')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(upstreamPayload);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{}');
  });
  await new Promise((r) => fakeUpstream.listen(0, '127.0.0.1', r));
  const upUrl = `http://127.0.0.1:${fakeUpstream.address().port}`;

  const ls1Calls = [];
  const ls2Calls = [];
  let activeApi = {
    origin: 'http://127.0.0.1:62001',
    async rpc(method, payload) {
      ls1Calls.push({ method, payload });
      return { ok: true };
    }
  };

  const proxy = createCloudCodeContextProxy({
    upstreamUrl: upUrl,
    allowLoopbackUpstreamForTest: true,
    proxyOptions: { _env: {} },
    customModels: SAMPLE_CUSTOM_MODELS
  });

  try {
    const started = await proxy.applyConfig({
      enabled: true,
      syncLs: true,
      skipProbe: true,
      rpcOptions: { api: activeApi }
    });
    assert.equal(started.ok, true);
    assert.equal(proxy.getStatus().boundLsEndpoint, 'http://127.0.0.1:62001');

    // 模拟 Language Server 首次穿过代理拉取 fetchAvailableModels -> catalogReady 变为 true
    const modelsRes = await fetch(`${started.localUrl}/v1internal:fetchAvailableModels`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}'
    });
    const modelsJson = await modelsRes.json();
    assert.ok(Object.values(modelsJson.models || {}).some((m) => String(m.displayName || '').includes('DeepSeek-V4.1-Flash')));
    assert.equal(proxy.getStatus().customModels[0].catalogReady, true);

    // 此时同一 LS 端点且 catalogReady=true，ensureLanguageServerBound 应幂等跳过不发多余 RPC
    const countBefore = ls1Calls.length;
    const noopRes = await proxy.ensureLanguageServerBound({ api: activeApi, minIntervalMs: 0 });
    assert.equal(noopRes.ok, true);
    assert.equal(noopRes.rebound, false);
    assert.equal(ls1Calls.length, countBefore);

    // 模拟用户切换账号或 Language Server 重启换到了新端口 62002
    activeApi = {
      origin: 'http://127.0.0.1:62002',
      async rpc(method, payload) {
        ls2Calls.push({ method, payload });
        return { ok: true };
      }
    };
    const rebindRes = await proxy.ensureLanguageServerBound({ api: activeApi, minIntervalMs: 0 });
    assert.equal(rebindRes.ok, true);
    assert.equal(rebindRes.rebound, true);
    assert.equal(rebindRes.endpointChanged, true);
    assert.equal(proxy.getStatus().boundLsEndpoint, 'http://127.0.0.1:62002');
    assert.ok(ls2Calls.some((c) => c.method === 'SetCloudCodeURL' && c.payload?.url === started.localUrl));
    assert.ok(ls2Calls.some((c) => c.method === 'GetUserStatus' && c.payload?.forceRefresh === true));
  } finally {
    await proxy.stop({ restoreUpstream: false });
    await new Promise((r) => fakeUpstream.close(r));
  }
});

test('4. Antigravity 2.42 model-selector-panel 打开且缺失已启用外部模型时单次自动触发 header-refresh 且绝不死循环', async () => {
  const { JSDOM } = (() => {
    try { return require('jsdom'); } catch { return {}; }
  })();

  // 构建轻量可交互 DOM 或使用内置最小 DOM 桩验证 2.42 model-selector-panel 自动刷新
  if (JSDOM) {
    const dom = new JSDOM(`<!doctype html><html><head></head><body>
      <button data-testid="model-selector-trigger"><span data-testid="model-selector-trigger-label">Gemini Hydrogen</span></button>
      <div data-testid="model-selector-panel" role="menu">
        <div data-testid="model-selector-header">
          <button type="button" data-testid="model-selector-header-refresh"></button>
        </div>
        <div data-testid="model-selector-scroll-container">
          <div data-testid="model-selector-effort-group-row"><span data-testid="model-selector-effort-group">Gemini Neon</span></div>
          <div data-testid="model-selector-effort-group-row"><span data-testid="model-selector-effort-group">Claude Sonnet 5.5</span></div>
        </div>
        <div data-testid="model-selector-plan-footer">Google AI Pro</div>
      </div>
    </body></html>`);
    const prevWin = global.window;
    const prevDoc = global.document;
    const prevMut = global.MutationObserver;
    const prevRaf = global.requestAnimationFrame;
    const prevCustEv = global.CustomEvent;
    global.window = dom.window;
    global.document = dom.window.document;
    global.MutationObserver = dom.window.MutationObserver;
    global.CustomEvent = dom.window.CustomEvent;
    global.requestAnimationFrame = (fn) => setTimeout(fn, 0);
    try {
      let refreshClicks = 0;
      const refreshBtn = dom.window.document.querySelector('[data-testid="model-selector-header-refresh"]');
      refreshBtn.addEventListener('click', () => { refreshClicks += 1; });

      const handle = mountModelIconsInDom([
        { label: 'DeepSeek-V4.1-Flash', id: 'deepseek-chat', brand: 'deepseek', slot: 10, effort: 'high', supportsEffort: true }
      ]);
      await new Promise((r) => setTimeout(r, 140));
      assert.equal(refreshClicks, 1, '缺失外部模型时应自动点击一次 model-selector-header-refresh');

      // 再次重绘同一打开面板不得重复点击造成死循环
      handle.repaint();
      await new Promise((r) => setTimeout(r, 120));
      assert.equal(refreshClicks, 1, '同一菜单实例与冷却窗口内不得重复点击刷新');

      // 验证底部“模型提供方”挂在外层 model-selector-panel 而非滚动容器内部
      const panel = dom.window.document.querySelector('[data-testid="model-selector-panel"]');
      const footer = panel.querySelector('[data-cv-external-models-footer="true"]');
      assert.ok(footer, '2.42 model-selector-panel 应正常挂载模型提供方底部入口');
      assert.equal(footer.parentElement, panel);
      handle.destroy?.();
    } finally {
      global.window = prevWin;
      global.document = prevDoc;
      global.MutationObserver = prevMut;
      global.requestAnimationFrame = prevRaf;
      global.CustomEvent = prevCustEv;
    }
  } else {
    // 无 jsdom 环境：静态与源码契约核验（本仓库无外部 npm 依赖，验证 model-icons.js 选择器与单次防抖逻辑）
    const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'model-icons.js'), 'utf8');
    assert.ok(src.includes('model-selector-panel'), '应适配 2.42 model-selector-panel');
    assert.ok(src.includes('model-selector-scroll-container'), '应适配 2.42 model-selector-scroll-container');
    assert.ok(src.includes('model-selector-header-refresh'), '应识别原生 model-selector-header-refresh 刷新按钮');
    assert.ok(src.includes('cvAutoRefreshed'), '应包含同一打开面板单次自动刷新防死循环标记');
    assert.ok(src.includes('AUTO_MENU_REFRESH_COOLDOWN_MS'), '应包含全局冷却时间保护');
  }
});

test('5. CONTRIBUTING.md、PR 准入模板与中英主 README 贡献入口契约完整性校验', () => {
  const root = path.join(__dirname, '..');
  const contributingPath = path.join(root, 'CONTRIBUTING.md');
  const prTplPath = path.join(root, '.github', 'pull_request_template.md');
  const readmeRootEnPath = path.join(root, 'README.md');
  const readmeZhPath = path.join(root, 'docs', 'readme', 'README.zh-CN.md');
  const readmeEnPath = path.join(root, 'docs', 'readme', 'README.en.md');

  assert.ok(fs.existsSync(contributingPath), '根目录应存在 CONTRIBUTING.md');
  const contributing = fs.readFileSync(contributingPath, 'utf8');
  assert.ok(contributing.includes('Ready for review') && contributing.includes('Draft'), '应明确说明 Draft -> Ready for review 协作约定');
  assert.ok(contributing.includes('npm test') && contributing.includes('check:i18n-strict') && contributing.includes('check:clean'), '应列出完整本地质量门禁命令');
  assert.ok(contributing.includes('Contributing Guide (English)'), '应同时提供中英双语贡献指南');

  const prTpl = fs.readFileSync(prTplPath, 'utf8');
  assert.ok(prTpl.includes('CONTRIBUTING.md'), 'PR 模板顶部应引导先阅读 CONTRIBUTING.md');
  assert.ok((prTpl.match(/- \[ \]/g) || []).length >= 5, 'PR 模板应包含完整的任务勾选清单');

  const rootEn = fs.readFileSync(readmeRootEnPath, 'utf8');
  const zh = fs.readFileSync(readmeZhPath, 'utf8');
  const en = fs.readFileSync(readmeEnPath, 'utf8');
  assert.ok(rootEn.includes('(CONTRIBUTING.md)'), '英文根 README.md 应包含 CONTRIBUTING.md 入口');
  assert.ok(zh.includes('(../../CONTRIBUTING.md)'), '中文 docs/readme/README.zh-CN.md 应包含 CONTRIBUTING.md 入口');
  assert.ok(en.includes('(../../CONTRIBUTING.md)'), '英文副本 docs/readme/README.en.md 应包含 CONTRIBUTING.md 入口');
});
