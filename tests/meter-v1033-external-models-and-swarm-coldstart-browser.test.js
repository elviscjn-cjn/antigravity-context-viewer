'use strict';

/**
 * v1.0.33 外部模型 Windows/跨平台全链路原生化 + Swarm 冷启动底层直连 端到端验收测试
 *
 * 覆盖：
 * 1. modular-installer.js languageServer 按需挂载/卸载字节还原 + 默认关闭零拦截断言；
 * 2. model-icons.js 服务商+模型家族双层品牌识别 + provider-catalog.js / custom-models.js 思考强度激活与 saveQuickEffort；
 * 3. swarm-native-bridge.js 磁盘真源直读（平面 UUID / v1 / worker 反查 / 防穿越）+ LS GetSidecars 幂等注册 extensionAuthorities；
 * 4. 无头 Chromium 实拍：
 *    - 01-model-selector-provider-icons-and-effort-dark.png
 *    - 02-model-selector-provider-icons-light.png
 *    - 03-settings-external-models-center-dark.png
 *    - 04-usage-external-models-billing-isolation.png
 *    - 05-swarm-coldstart-no-swarm-empty-state-dark.png
 *    - 06-swarm-coldstart-active-swarm-direct-mount.png
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');
const modularInstaller = require(path.join(ROOT, 'lib', 'modular-installer.js'));
const modelIcons = require(path.join(ROOT, 'lib', 'model-icons.js'));
const providerCatalog = require(path.join(ROOT, 'lib', 'provider-catalog.js'));
const customModels = require(path.join(ROOT, 'lib', 'custom-models.js'));
const meterMain = require(path.join(ROOT, 'lib', 'meter-main.js'));
const swarmBridge = require(path.join(ROOT, 'lib', 'swarm-native-bridge.js'));

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function resolveShotDir() {
  const explicit = String(process.env.AG_V1033_SCREENSHOT_DIR || '').trim();
  if (explicit) {
    fs.mkdirSync(explicit, { recursive: true });
    return { dir: explicit, cleanup: false };
  }
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1033-shots-'));
  return { dir: tmpDir, cleanup: true };
}

async function capturePng(cdp, dir, filename) {
  fs.mkdirSync(dir, { recursive: true });
  const outPath = path.join(dir, filename);
  const res = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  assert.ok(res && res.data, `截图返回数据为空: ${filename}`);
  const buf = Buffer.from(res.data, 'base64');
  assert.ok(buf.length > 10 * 1024, `截图体积过小 (${buf.length} bytes): ${filename}`);
  fs.writeFileSync(outPath, buf);
  return { outPath, bytes: buf.length };
}

test('v1.0.33 单元：languageServer 按需安全挂载、默认关闭零拦截、双层品牌图标与多档思考强度', async () => {
  const sampleLsSource = [
    '"use strict";',
    'async function startLanguageServer(endpointUrl) {',
    '  const args = [',
    '    "--workspace_id", "demo",',
    '    "--cloud_code_endpoint", endpointUrl',
    '  ];',
    '  let spawnCmd = "ls-bin";',
    '  return { spawnCmd, args };',
    '}'
  ].join('\n');

  const injectedOnce = modularInstaller.injectCustomModelsLsHook(sampleLsSource);
  assert.equal(injectedOnce.injected, true, '应成功注入 languageServer.js 按需钩子');
  assert.ok(injectedOnce.source.includes(modularInstaller.TAGS.CUSTOM_MODELS_LS_START), '应包含 LS 注入起始标记');
  assert.ok(injectedOnce.source.includes(modularInstaller.TAGS.CUSTOM_MODELS_LS_END), '应包含 LS 注入结束标记');
  assert.ok(injectedOnce.source.includes('resolveCustomModelsLsEndpointIfEnabled'), '应按需调用主进程安全入口');

  // 幂等注入
  const injectedTwice = modularInstaller.injectCustomModelsLsHook(injectedOnce.source);
  assert.equal(injectedTwice.injected, true);
  assert.equal(injectedTwice.source, injectedOnce.source, '重复注入 languageServer.js 必须 100% 幂等');

  // 卸载还原字节 100% 一致
  const restored = modularInstaller.cleanLanguageServerSource(injectedOnce.source);
  assert.equal(restored, sampleLsSource, '卸载清洗 languageServer.js 后必须与原始源码字节完全一致');

  // 真实 Antigravity 2.40.0 / 2.40.1 结构（const args 位于非 async 的 new Promise((resolve, reject) => { ... }) 内）
  const real2401LsSource = [
    '"use strict";',
    'async function startLanguageServer(port, csrf, options = {}) {',
    '    const [loginShellEnv] = await Promise.all([Promise.resolve({})]);',
    '    return new Promise((resolve, reject) => {',
    '        const args = [',
    '            "--cloud_code_endpoint", "https://daily-cloudcode-pa.googleapis.com",',
    '            "--api_server_url", "https://generativelanguage.googleapis.com",',
    '            "--enable_sidecars",',
    '        ];',
    '        let spawnCmd = "language_server.exe";',
    '        resolve({ spawnCmd, args, loginShellEnv });',
    '    });',
    '}'
  ].join('\r\n');
  const injected2401 = modularInstaller.injectCustomModelsLsHook(real2401LsSource);
  assert.equal(injected2401.injected, true, '2.40.1 真实 new Promise 嵌套结构下必须成功注入 languageServer.js 钩子');
  assert.equal(modularInstaller.validateSyntax(injected2401.source, 'languageServer.js'), true, '2.40.1 注入后 JS 语法必须合法');
  assert.equal(modularInstaller.cleanLanguageServerSource(injected2401.source), real2401LsSource, '2.40.1 CRLF 源码卸载清洗后必须逐字节 100% 还原');

  // 默认关闭时 100% 零拦截
  const isolatedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1033-cm-disabled-'));
  const prevEnv = process.env.AG_METER_CUSTOM_MODELS_PATH;
  const prevFileEnv = process.env.AG_METER_CUSTOM_MODELS_FILE;
  try {
    const isolatedCfgFile = path.join(isolatedDir, 'custom-models.json');
    process.env.AG_METER_CUSTOM_MODELS_PATH = isolatedCfgFile;
    process.env.AG_METER_CUSTOM_MODELS_FILE = isolatedCfgFile;
    const epDisabled = await meterMain.resolveCustomModelsLsEndpointIfEnabled('https://daily-cloudcode-pa.googleapis.com');
    assert.equal(epDisabled, null, '外部模型未启用时必须返回 null，零拦截零修改 LS 参数');

    // 服务商 + 模型家族双层品牌识别
    assert.equal(modelIcons.resolveModelBrand({ id: 'deepseek-chat', label: 'DeepSeek V4.1 (High)' }), 'deepseek');
    assert.equal(modelIcons.resolveModelBrand({ id: 'openrouter/anthropic/claude-opus-4-6' }), 'claude');
    assert.equal(modelIcons.resolveModelBrand({ id: 'gpt-5.4-codex' }), 'openai');
    assert.equal(modelIcons.resolveModelBrand({ id: 'grok-4-fast' }), 'grok');
    assert.equal(modelIcons.resolveModelBrand({ id: 'qwen3-coder-plus' }), 'qwen');
    assert.equal(modelIcons.resolveModelBrand({ id: 'my-private-model', baseUrl: 'https://api.deepseek.com/v1' }), 'deepseek');
    assert.equal(modelIcons.resolveModelBrand({ id: 'my-private-model', protocol: 'claude' }), 'claude');
    assert.equal(modelIcons.resolveModelBrand({ id: 'unknown-local-llm', baseUrl: 'http://127.0.0.1:8080/v1' }), 'custom');
    assert.equal(modelIcons.stripThinkingEffortSuffix('DeepSeek R1 (High)'), 'DeepSeek R1');
    assert.ok(modelIcons.getBrandSvgDataUri('deepseek', 'dark').startsWith('data:image/svg+xml;charset=utf-8,'));

    // 思考强度自动默认多档激活
    const dsDerived = providerCatalog.derive('deepseek-v4.1-flash');
    assert.ok(dsDerived.model.levels.length >= 2, 'DeepSeek 模型应默认激活多档思考强度');
    const claudeDerived = providerCatalog.derive('claude-opus-4-6');
    assert.ok(claudeDerived.model.levels.length >= 3, 'Claude Opus 4.6 应默认激活多档思考强度');

    // createModels().rewrite() 注入 iconDetails 且 saveConfig / saveQuickEffort 持久化
    const cfgPayload = {
      enabled: true,
      providers: [
        {
          id: 'deepseek',
          name: 'DeepSeek',
          preset: 'deepseek',
          protocol: 'chat',
          baseUrl: 'https://api.deepseek.com',
          apiKey: 'sk-test-ds',
          enabled: true,
          models: [
            {
              slot: 1620,
              id: 'deepseek-r1',
              upstreamId: 'deepseek-r1',
              label: 'DeepSeek R1',
              effort: 'medium',
              levels: ['low', 'medium', 'high'],
              context: 128000,
              enabled: true
            }
          ]
        }
      ]
    };
    const saved = customModels.saveConfig(cfgPayload);
    assert.equal(saved.enabled, true);
    const fullDiskCfg = customModels.readConfig();
    const cmInstance = customModels.createModels(fullDiskCfg);
    const rewrittenStr = cmInstance.rewrite(JSON.stringify({
      models: {
        existing: { model: 'MODEL_PLACEHOLDER_M1', displayName: 'Gemini 3.1 Pro (High)' }
      },
      groupedModels: {}
    }), false);
    const rewritten = JSON.parse(rewrittenStr);
    const dsConfigs = Object.values(rewritten.models || {}).filter((c) => String(c.displayName || '').startsWith('DeepSeek R1'));
    assert.ok(dsConfigs.length >= 3, '多档思考强度应展开为原生多槽配置');
    assert.ok(dsConfigs[0].iconDetails?.uri?.startsWith('data:image/svg+xml;charset=utf-8,'), '应自动附加原生 iconDetails.uri');
    assert.ok(dsConfigs[0].iconDetails?.darkUri?.startsWith('data:image/svg+xml;charset=utf-8,'), '应自动附加原生 iconDetails.darkUri');
    const groupVals = Object.values(rewritten.groupedModels || {});
    assert.ok(groupVals.length >= 1 && groupVals[0].supportedThinkingLevels.length >= 3, 'groupedModels 应激活多档 supportedThinkingLevels');
    assert.ok(groupVals[0].iconDetails?.uri?.startsWith('data:image/svg+xml;charset=utf-8,'), 'groupedModels 应自动附加原生 iconDetails');

    const quickRes = customModels.saveQuickEffort(1620, 'high');
    assert.equal(quickRes.providers[0].models[0].effort, 'high', 'saveQuickEffort 应返回并持久化更新后的思考强度');
    assert.equal(customModels.panelConfig(customModels.readConfig()).providers[0].models[0].effort, 'high', '单槽内联切换的思考强度应写入配置');

    // DeepSeek 2026-12-14 最新模型 DeepSeek-V4.1-Flash-1214 预设、分类池与响应真实型号升级验证
    const meterCore = require('../lib/meter-core');
    const modelPricing = require('../lib/model-pricing');
    const customGen = require('../lib/custom-generation');
    const http = require('node:http');
    const dsPreset = providerCatalog.presets.find((p) => p.preset === 'deepseek');
    assert.ok(dsPreset && dsPreset.models.some((m) => m.id === 'deepseek-flash' && m.label === 'DeepSeek-V4.1-Flash 1214' && m.vision === true), 'DeepSeek 官方预设应包含在线模型 deepseek-flash (DeepSeek-V4.1-Flash 1214, 1M 多模态)');
    assert.equal(meterCore.getModelPoolKey('deepseek-flash'), 'deepseek', 'deepseek-flash 应归入独立的 deepseek 池而非 gemini-3.8-flash');
    assert.equal(meterCore.getModelPoolKey('deepseek-v4.1-flash-1214'), 'deepseek', 'deepseek-v4.1-flash-1214 应归入独立的 deepseek 池而非 gemini-3.8-flash');
    assert.equal(meterCore.detectModelVendor('deepseek-v4.1-flash-1214'), 'DeepSeek', 'detectModelVendor 应准确识别 DeepSeek');
    assert.equal(meterCore.groupModelProduct('DeepSeek V4.1 Flash 1214', 'deepseek-v4.1-flash-1214').productLabel, 'DeepSeek V4.1 Flash 1214');

    const pricingLookup = modelPricing.index({
      providers: [{
        id: 'deepseek',
        models: [{ slot: 1621, id: 'deepseek-flash', upstreamId: 'deepseek-flash', label: 'DeepSeek V4.1 Flash' }]
      }]
    });
    const upgradedHit = pricingLookup({
      modelExactId: 'MODEL_PLACEHOLDER_M1621',
      responseModel: 'deepseek-v4.1-flash-1214'
    });
    assert.ok(upgradedHit, '应命中占位符槽位 1621');
    assert.equal(upgradedHit.id, 'deepseek-v4.1-flash-1214', '上游返回具体快照 deepseek-v4.1-flash-1214 时应自动升级识别 ID');
    assert.equal(upgradedHit.label, 'DeepSeek V4.1 Flash 1214', '上游返回 deepseek-v4.1-flash-1214 时应展示真实快照标签');
    assert.ok(upgradedHit.pricing && upgradedHit.pricing.input === 0.15, 'deepseek-v4.1-flash-1214 应匹配官方定价');

    // 验证 custom-generation.js 从上游 SSE 流提取 e.model 并回填 response.modelVersion + onMeta
    let capturedMeta = null;
    const mockDsServer = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', Connection: 'close' });
      res.write('data: ' + JSON.stringify({
        id: 'chatcmpl-1214',
        model: 'deepseek-v4.1-flash-1214',
        choices: [{ delta: { reasoning_content: '思考中...', content: '你好' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 120, completion_tokens: 18, prompt_tokens_details: { cached_tokens: 64 } }
      }) + '\n\n');
      res.end('data: [DONE]\n\n');
    });
    await new Promise((r) => mockDsServer.listen(0, '127.0.0.1', r));
    try {
      const port = mockDsServer.address().port;
      const chunks = [];
      const { EventEmitter } = require('node:events');
      const mockClientRes = Object.assign(new EventEmitter(), {
        headersSent: false,
        writableEnded: false,
        writeHead() { this.headersSent = true; },
        write(c) { chunks.push(String(c)); return true; },
        end(c) { if (c) chunks.push(String(c)); this.writableEnded = true; }
      });
      await customGen.generate(
        {
          id: 'deepseek-flash',
          upstreamId: 'deepseek-flash',
          protocol: 'deepseek',
          url: new URL(`http://127.0.0.1:${port}/chat/completions`),
          key: 'sk-mock-test',
          effort: 'high'
        },
        { request: { contents: [{ role: 'user', parts: [{ text: 'hi' }] }] } },
        true,
        mockClientRes,
        async () => undefined,
        (meta) => { capturedMeta = meta; }
      );
      const ssePayload = chunks.join('');
      assert.ok(ssePayload.includes('"modelVersion":"deepseek-v4.1-flash-1214"'), '回传给客户端的 SSE 响应必须携带真实 modelVersion: deepseek-v4.1-flash-1214');
      assert.equal(capturedMeta?.actualModel, 'deepseek-v4.1-flash-1214', 'onMeta 回调应上报上游真实型号 deepseek-v4.1-flash-1214');
    } finally {
      mockDsServer.closeAllConnections?.();
      await new Promise((r) => mockDsServer.close(r));
    }
  } finally {
    if (prevEnv === undefined) delete process.env.AG_METER_CUSTOM_MODELS_PATH;
    else process.env.AG_METER_CUSTOM_MODELS_PATH = prevEnv;
    if (prevFileEnv === undefined) delete process.env.AG_METER_CUSTOM_MODELS_FILE;
    else process.env.AG_METER_CUSTOM_MODELS_FILE = prevFileEnv;
    fs.rmSync(isolatedDir, { recursive: true, force: true });
  }
});

test('v1.0.33 单元：swarm-native-bridge 磁盘真源直读与 LS GetSidecars 幂等注册 extensionAuthorities', async () => {
  const tmpAppData = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1033-swarm-appdata-'));
  const prevAppDataEnv = process.env.AG_METER_SWARM_APP_DATA_DIR;
  let mockLsServer = null;

  try {
    process.env.AG_METER_SWARM_APP_DATA_DIR = tmpAppData;
    const convNoSwarm = '11111111-1111-4111-8111-111111111111';
    const convFlatSwarm = '22222222-2222-4222-8222-222222222222';
    const convV1Swarm = '33333333-3333-4333-8333-333333333333';
    const convWorker = '44444444-4444-4444-8444-444444444444';

    // 1. 无 Swarm 会话目录（仅普通 brain 目录，无 .system_generated/swarm）
    fs.mkdirSync(path.join(tmpAppData, 'brain', convNoSwarm), { recursive: true });
    const emptyDisk = swarmBridge.inspectConversationSwarmDiskState({ conversationId: convNoSwarm, force: true });
    assert.equal(emptyDisk.hasSwarm, false, '无 Swarm 会话应返回 hasSwarm=false');

    // 2. 平面 UUID Swarm 目录
    const flatSwarmDir = path.join(tmpAppData, 'brain', convFlatSwarm, '.system_generated', 'swarm');
    fs.mkdirSync(flatSwarmDir, { recursive: true });
    fs.writeFileSync(path.join(flatSwarmDir, 'swarm.json'), JSON.stringify({ title: 'Flat Swarm Squad' }));
    fs.writeFileSync(path.join(flatSwarmDir, 'members.json'), JSON.stringify({
      members: [
        { name: 'coordinator', status: 'working', conversation_id: convFlatSwarm },
        { name: 'ui-worker', status: 'waiting', conversation_id: convWorker }
      ]
    }));
    const flatDisk = swarmBridge.inspectConversationSwarmDiskState({ conversationId: convFlatSwarm, force: true });
    assert.equal(flatDisk.hasSwarm, true, '平面 UUID Swarm 应命中磁盘真源');
    assert.equal(flatDisk.boardSummary.title, 'Flat Swarm Squad');
    assert.equal(flatDisk.boardSummary.memberCount, 2);

    // 3. Worker 子会话反查归属 Swarm
    const workerDisk = swarmBridge.inspectConversationSwarmDiskState({ conversationId: convWorker, force: true });
    assert.equal(workerDisk.hasSwarm, true, 'Worker 会话应能反查到所属 Swarm');
    assert.equal(workerDisk.swarmId, convFlatSwarm);

    // 4. v1/<realm>/<actor>/<convId> 层级 Swarm
    const v1SwarmDir = path.join(tmpAppData, 'brain', 'v1', 'default', 'user-a', convV1Swarm, '.system_generated', 'swarm');
    fs.mkdirSync(v1SwarmDir, { recursive: true });
    fs.writeFileSync(path.join(v1SwarmDir, 'swarm.json'), JSON.stringify({ title: 'V1 Nested Swarm' }));
    const v1Disk = swarmBridge.inspectConversationSwarmDiskState({ conversationId: convV1Swarm, force: true });
    assert.equal(v1Disk.hasSwarm, true, 'v1 多级目录 Swarm 应命中磁盘真源');
    assert.equal(v1Disk.boardSummary.title, 'V1 Nested Swarm');

    // 5. 路径穿越拦截
    const traversalDisk = swarmBridge.inspectConversationSwarmDiskState({ conversationId: '../../etc/passwd', force: true });
    assert.equal(traversalDisk.hasSwarm, false, '非法 conversationId 必须被安全拒绝');

    // 6. 模拟 LS GetSidecars + customScheme.extensionAuthorities 幂等注册
    mockLsServer = http.createServer((req, res) => {
      if (req.url && req.url.includes('GetSidecars')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          sidecars: [
            {
              sidecarId: 'swarm/swarm_board',
              baseUrl: 'http://127.0.0.1:49152',
              webPort: 49152
            }
          ]
        }));
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise((resolve) => mockLsServer.listen(0, '127.0.0.1', resolve));
    const lsPort = mockLsServer.address().port;

    const fakeAuthorities = new Map([['existing-plugin.sidecar', 'http://127.0.0.1:12345']]);
    const reg1 = await swarmBridge.discoverAndRegisterNativeSwarmSidecar({
      lsPort,
      lsCsrfToken: 'csrf-demo',
      customSchemeModule: { extensionAuthorities: fakeAuthorities }
    });
    assert.equal(reg1.sidecarFound, true, '主动 GetSidecars 探测应成功找到 swarm/swarm_board');
    assert.equal(reg1.registeredInCustomScheme, true, '应成功注册进 customScheme.extensionAuthorities');
    assert.equal(fakeAuthorities.has('existing-plugin.sidecar'), true, '严禁清除既有 extensionAuthorities 条目');
    assert.equal(fakeAuthorities.get('existing-plugin.sidecar'), 'http://127.0.0.1:12345');
    assert.ok(reg1.authority && fakeAuthorities.has(reg1.authority), '应幂等写入计算出的 Swarm sidecar authority');
    assert.equal(fakeAuthorities.get(reg1.authority), 'http://127.0.0.1:49152/');
    assert.ok(String(reg1.pluginUrl || '').startsWith('plugin://'), '应返回原生 plugin:// 路由地址');

    // 二次幂等调用不覆盖已有扩展也不抛错
    const reg2 = await swarmBridge.discoverAndRegisterNativeSwarmSidecar({
      lsPort,
      lsCsrfToken: 'csrf-demo',
      customSchemeModule: { extensionAuthorities: fakeAuthorities }
    });
    assert.equal(reg2.sidecarFound, true);
    assert.equal(fakeAuthorities.size, 2);

    // 7. 验证真实 2.40.x per-sidecar gateway UI token 查询串（?token=...）在 pluginUrl 中无损保留，而 extensionAuthorities 保持纯净 origin
    const tokenLsServer = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        sidecars: [
          {
            sidecarId: 'swarm/swarm_board',
            baseUrl: 'http://localhost:61513/?token=ui_gateway_secret_tok',
            webPort: 61511
          }
        ]
      }));
    });
    await new Promise((resolve) => tokenLsServer.listen(0, '127.0.0.1', resolve));
    try {
      const tokenAuthorities = new Map();
      const regTok = await swarmBridge.discoverAndRegisterNativeSwarmSidecar({
        lsPort: tokenLsServer.address().port,
        lsCsrfToken: 'csrf-demo',
        customSchemeModule: { extensionAuthorities: tokenAuthorities }
      });
      assert.equal(regTok.authority, 'swarm--swarm_board-61511');
      assert.equal(tokenAuthorities.get('swarm--swarm_board-61511'), 'http://localhost:61513/', 'extensionAuthorities 应存储不带查询串的网关 origin');
      assert.equal(regTok.pluginUrl, 'plugin://swarm--swarm_board-61511/?token=ui_gateway_secret_tok', 'pluginUrl 必须保留网关 UI token 以免冷启动 401');
      assert.equal(regTok.baseUrl, 'http://localhost:61513/?token=ui_gateway_secret_tok', 'baseUrl 必须保留网关 UI token');
    } finally {
      await new Promise((r) => tokenLsServer.close(() => r()));
    }
  } finally {
    if (mockLsServer) {
      await new Promise((r) => mockLsServer.close(() => r()));
    }
    if (prevAppDataEnv === undefined) delete process.env.AG_METER_SWARM_APP_DATA_DIR;
    else process.env.AG_METER_SWARM_APP_DATA_DIR = prevAppDataEnv;
    fs.rmSync(tmpAppData, { recursive: true, force: true });
  }
});

test('v1.0.33 Chromium 实拍 01 & 02：模型选择器全位置品牌图标、多档思考强度子菜单、单槽内联切换与底部快捷入口（深/浅双色）', { timeout: 90000 }, async () => {
  const verifyMod = await import(pathToFileURL(path.join(ROOT, 'scripts', 'verify-rework-v3.mjs')).href);
  const { dir: shotDir, cleanup } = resolveShotDir();
  const spriteJson = JSON.stringify(modelIcons.MODEL_ICON_SPRITE);
  const installFnSrc = modelIcons.installModelIcons.toString();

  const brandMeta = [
    { label: 'DeepSeek V4.1', id: 'deepseek-v4.1', upstreamId: 'deepseek-v4.1', providerId: 'deepseek', providerName: 'DeepSeek', preset: 'deepseek', protocol: 'openai', baseUrl: 'https://api.deepseek.com', brand: 'deepseek', levels: ['low', 'medium', 'high'], effort: 'high', slot: 0, grouped: true, supportsEffort: true },
    { label: 'DeepSeek V4.1 (High)', id: 'deepseek-v4.1', upstreamId: 'deepseek-v4.1', providerId: 'deepseek', preset: 'deepseek', brand: 'deepseek', levels: ['low', 'medium', 'high'], effort: 'high', slot: 0, grouped: true, supportsEffort: true },
    { label: 'GPT-5.4 Codex', id: 'gpt-5.4-codex', upstreamId: 'gpt-5.4-codex', providerId: 'openai', providerName: 'OpenAI', preset: 'openai', protocol: 'openai', baseUrl: 'https://api.openai.com', brand: 'openai', levels: ['low', 'medium', 'high', 'xhigh'], effort: 'high', slot: 1, grouped: true, supportsEffort: true },
    { label: 'Claude Opus 4.6', id: 'claude-opus-4-6', upstreamId: 'claude-opus-4-6', providerId: 'claude', providerName: 'Anthropic', preset: 'claude', protocol: 'claude', baseUrl: 'https://api.anthropic.com', brand: 'claude', levels: ['low', 'medium', 'high', 'max'], effort: 'high', slot: 2, grouped: true, supportsEffort: true },
    { label: 'DeepSeek Reasoner', id: 'deepseek-reasoner', upstreamId: 'deepseek-reasoner', providerId: 'deepseek', preset: 'deepseek', brand: 'deepseek', quickLevels: ['low', 'medium', 'high'], effort: 'medium', slot: 3, grouped: false, supportsEffort: true },
    { label: 'Qwen3 Coder Plus', id: 'qwen3-coder-plus', upstreamId: 'qwen3-coder-plus', providerId: 'qwen', preset: 'qwen', brand: 'qwen', levels: [], effort: '', slot: 4, grouped: false, supportsEffort: false },
    { label: 'Grok 4 Fast', id: 'grok-4-fast', upstreamId: 'grok-4-fast', providerId: 'grok', preset: 'grok', brand: 'grok', levels: [], effort: '', slot: 5, grouped: false, supportsEffort: false }
  ];

  const customHtml = `<!doctype html>
<html lang="zh-CN" data-theme="dark" class="dark">
<head>
<meta charset="utf-8" />
<title>Antigravity Model Selector Native Icons</title>
<style>
  :root, html[data-theme="dark"] {
    --bg: #111215;
    --surface: #181a1f;
    --menu-bg: #1c1e24;
    --border: rgba(255,255,255,0.10);
    --text: #f3f4f6;
    --muted: #9ca3af;
    --hover: rgba(255,255,255,0.06);
    --active: rgba(96,165,250,0.14);
    --accent: #60a5fa;
  }
  html[data-theme="light"] {
    --bg: #f4f5f7;
    --surface: #ffffff;
    --menu-bg: #ffffff;
    --border: rgba(15,23,42,0.11);
    --text: #111827;
    --muted: #6b7280;
    --hover: rgba(15,23,42,0.05);
    --active: rgba(37,99,235,0.10);
    --accent: #2563eb;
  }
  * { box-sizing: border-box; }
  #ag-context-meter,
  #ag-context-meter-radial-host,
  #ag-context-meter-modal-host {
    display: none !important;
  }
  body {
    margin: 0;
    min-height: 100vh;
    background: var(--bg);
    color: var(--text);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI Variable", "Segoe UI", "Microsoft YaHei UI", sans-serif;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 28px;
  }
  .stage {
    width: 1000px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 16px;
    padding: 24px 28px 28px;
    box-shadow: 0 24px 60px rgba(0,0,0,0.28);
  }
  .stage-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 18px;
  }
  .stage-title { font-size: 15px; font-weight: 600; }
  .stage-sub { font-size: 12px; color: var(--muted); }
  .picker-layout {
    display: grid;
    grid-template-columns: 400px 235px;
    gap: 14px;
    align-items: start;
    margin-bottom: 20px;
  }
  .menu-shell {
    background: var(--menu-bg);
    border: 1px solid var(--border);
    border-radius: 12px;
    padding: 6px;
    box-shadow: 0 18px 40px rgba(0,0,0,0.24);
  }
  .menu-sec {
    font-size: 11px;
    font-weight: 600;
    color: var(--muted);
    padding: 6px 10px 4px;
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  [data-testid="model-selector-effort-group-row"],
  [data-testid="model-selector-item"] {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 7px 10px;
    border-radius: 8px;
    font-size: 13px;
    cursor: pointer;
    transition: background 0.12s ease;
  }
  [data-testid="model-selector-effort-group-row"]:hover,
  [data-testid="model-selector-item"]:hover,
  [data-testid="model-selector-effort-group-row"].is-hovered {
    background: var(--hover);
  }
  [data-testid="model-selector-effort-group-row"].is-selected {
    background: var(--active);
  }
  [data-testid="model-selector-row-label-text"],
  [data-testid="model-selector-effort-group"] {
    font-weight: 500;
    white-space: nowrap;
  }
  .row-right {
    margin-left: auto;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 11px;
    color: var(--muted);
  }
  .effort-submenu {
    background: var(--menu-bg);
    border: 1px solid var(--border);
    border-radius: 12px;
    padding: 8px 6px;
    box-shadow: 0 18px 40px rgba(0,0,0,0.24);
  }
  .effort-submenu-title {
    font-size: 11px;
    font-weight: 600;
    color: var(--muted);
    padding: 4px 10px 8px;
  }
  .effort-opt {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 7px 10px;
    border-radius: 8px;
    font-size: 13px;
  }
  .effort-opt.active {
    background: var(--active);
    color: var(--accent);
    font-weight: 600;
  }
  .composer-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 12px 14px;
    border: 1px solid var(--border);
    border-radius: 12px;
    background: var(--menu-bg);
  }
  [data-testid="model-selector-trigger"] {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 6px 10px;
    border-radius: 8px;
    border: 1px solid var(--border);
    background: var(--hover);
    color: var(--text);
    font-size: 13px;
    font-weight: 500;
    cursor: pointer;
  }
  .composer-placeholder { color: var(--muted); font-size: 13px; }
</style>
</head>
<body>
  <div class="stage">
    <div class="stage-head">
      <div>
        <div class="stage-title">Antigravity Native Model Picker · External Providers</div>
        <div class="stage-sub">Automatic provider &amp; family brand icons · Multi-tier Thinking effort · Inline effort pills</div>
      </div>
      <span id="theme-badge" class="stage-sub">Dark Theme</span>
    </div>
    <div class="picker-layout">
      <div class="menu-shell">
        <div data-testid="model-selector-list" role="menu">
          <div class="menu-sec">External Models · Thinking Effort Groups</div>
          <div data-testid="model-selector-effort-group-row" data-model-base="DeepSeek V4.1" class="is-selected is-hovered" role="menuitem">
            <span data-testid="model-selector-effort-group">DeepSeek V4.1</span>
            <span class="row-right"><span>High</span><span>›</span></span>
          </div>
          <div data-testid="model-selector-effort-group-row" data-model-base="GPT-5.4 Codex" role="menuitem">
            <span data-testid="model-selector-effort-group">GPT-5.4 Codex</span>
            <span class="row-right"><span>High</span><span>›</span></span>
          </div>
          <div data-testid="model-selector-effort-group-row" data-model-base="Claude Opus 4.6" role="menuitem">
            <span data-testid="model-selector-effort-group">Claude Opus 4.6</span>
            <span class="row-right"><span>High</span><span>›</span></span>
          </div>
          <div class="menu-sec">Single-Slot &amp; Fast External Models</div>
          <div data-testid="model-selector-item" data-model-label="DeepSeek Reasoner" role="menuitem">
            <span data-testid="model-selector-row-label-text">DeepSeek Reasoner</span>
          </div>
          <div data-testid="model-selector-item" data-model-label="Qwen3 Coder Plus" role="menuitem">
            <span data-testid="model-selector-row-label-text">Qwen3 Coder Plus</span>
          </div>
          <div data-testid="model-selector-item" data-model-label="Grok 4 Fast" role="menuitem">
            <span data-testid="model-selector-row-label-text">Grok 4 Fast</span>
          </div>
        </div>
      </div>
      <div class="effort-submenu" data-testid="thinking-effort-submenu">
        <div class="effort-submenu-title">Thinking effort · DeepSeek V4.1</div>
        <div class="effort-opt"><span>Low</span><span>Fast</span></div>
        <div class="effort-opt"><span>Medium</span><span>Balanced</span></div>
        <div class="effort-opt active"><span>High</span><span>✓</span></div>
        <div class="effort-opt"><span>Max</span><span>Deep</span></div>
      </div>
    </div>
    <div class="composer-bar">
      <span class="composer-placeholder">Ask anything or run a task with your external model…</span>
      <button type="button" data-testid="model-selector-trigger" data-model-label="DeepSeek V4.1 (High)">
        <span data-testid="model-selector-trigger-label">DeepSeek V4.1 (High)</span>
        <span aria-hidden="true">▾</span>
      </button>
    </div>
  </div>
  <script>
    window.__CV_EVENTS__ = { quickEffortCalls: [], openSettingsCalls: 0 };
    const __install = ${installFnSrc};
    window.__CV_HANDLE__ = __install(${spriteJson}, () => ${JSON.stringify(brandMeta)}, {
      getFooterCopy: () => ({ label: '模型提供方', configure: '配置' }),
      onQuickEffort: (payload) => { window.__CV_EVENTS__.quickEffortCalls.push(payload); },
      onOpenSettings: () => { window.__CV_EVENTS__.openSettingsCalls += 1; }
    });
    window.__CV_MODEL_ICONS_HANDLE__ = window.__CV_HANDLE__;
  </script>
</body>
</html>`;

  const session = await verifyMod.launchReworkBrowserSession({ width: 1120, height: 700, customHtml });
  try {
    const { cdp } = session;
    await sleep(350);

    const darkAudit = await cdp.evaluate(`(() => {
      try { window.__AGContextMeter?.dispose?.(); } catch { }
      for (const n of document.querySelectorAll('#ag-context-meter, #ag-context-meter-radial-host, #ag-context-meter-modal-host, [data-om-aux-fallback-host]')) {
        try { n.remove(); } catch { }
      }
      window.__CV_HANDLE__?.repaint?.();
      const triggerSvg = document.querySelector('[data-testid="model-selector-trigger"] svg[data-cv-brand]');
      const groupBrands = Array.from(document.querySelectorAll('[data-testid="model-selector-effort-group-row"] svg[data-cv-brand]')).map(s => s.getAttribute('data-cv-brand'));
      const itemBrands = Array.from(document.querySelectorAll('[data-testid="model-selector-item"] svg[data-cv-brand]')).map(s => s.getAttribute('data-cv-brand'));
      const effortBar = document.querySelector('[data-cv-inline-effort-bar="true"]');
      const highBtn = effortBar ? effortBar.querySelector('button[data-cv-effort-level="high"]') : null;
      if (highBtn) highBtn.click();
      const footerBtn = document.querySelector('[data-cv-external-models-footer="true"] button');
      const footerRobot = footerBtn ? footerBtn.querySelector('.cv-picker-ext-robot-icon') : null;
      const footerChev = footerBtn ? footerBtn.querySelector('.cv-picker-ext-chevron') : null;
      const footerText = footerBtn ? footerBtn.textContent.trim() : '';
      if (footerBtn) footerBtn.click();
      return {
        triggerBrand: triggerSvg ? triggerSvg.getAttribute('data-cv-brand') : null,
        groupBrands,
        itemBrands,
        hasInlineEffortBar: Boolean(effortBar),
        hasFooter: Boolean(footerBtn),
        hasFooterRobot: Boolean(footerRobot),
        hasFooterChevron: Boolean(footerChev),
        footerText,
        events: window.__CV_EVENTS__
      };
    })()`);

    assert.equal(darkAudit.triggerBrand, 'deepseek', '触发器按钮应自动渲染 DeepSeek 矢量图标');
    assert.deepEqual(darkAudit.groupBrands, ['deepseek', 'openai', 'claude'], 'effortGroup 行应精准渲染 DeepSeek/OpenAI/Claude 品牌图标');
    assert.deepEqual(darkAudit.itemBrands, ['deepseek', 'qwen', 'grok'], '普通菜单行应精准渲染 DeepSeek/Qwen/Grok 品牌图标');
    assert.equal(darkAudit.hasInlineEffortBar, true, '单槽多档模型行应出现内联思考强度切换胶囊');
    assert.equal(darkAudit.hasFooter, true, '菜单底部应挂载原生模型提供方快捷配置入口');
    assert.equal(darkAudit.hasFooterRobot, true, '菜单底部入口左侧应渲染简笔画小机器人图标');
    assert.equal(darkAudit.hasFooterChevron, true, '菜单底部入口右侧应渲染原生向右箭头');
    assert.equal(darkAudit.footerText, '模型提供方', '菜单底部入口应仅展示「模型提供方」，去掉右侧冗余「配置」文字');
    assert.doesNotMatch(darkAudit.footerText, /配置|Configure|設定|설정/, '菜单底部入口右侧不得再含「配置 / Configure」文字');
    assert.doesNotMatch(darkAudit.footerText, /↗/, '菜单底部入口不应再含斜箭头 ↗');
    assert.equal(darkAudit.events.quickEffortCalls.length, 1, '点击内联思考强度胶囊应触发 saveQuickEffort 回调');
    assert.equal(darkAudit.events.quickEffortCalls[0].effort, 'high');
    assert.equal(darkAudit.events.openSettingsCalls, 1, '点击底部配置入口应触发 onOpenSettings 回调');

    await capturePng(cdp, shotDir, '01-model-selector-provider-icons-and-effort-dark.png');

    // 切换浅色主题重拍对比度验证
    await cdp.evaluate(`(() => {
      document.documentElement.setAttribute('data-theme', 'light');
      document.documentElement.classList.remove('dark');
      document.documentElement.classList.add('light');
      const b = document.getElementById('theme-badge');
      if (b) b.textContent = 'Light Theme';
      window.__CV_HANDLE__?.repaint?.();
    })()`);
    await sleep(250);

    const lightCheck = await cdp.evaluate(`(() => {
      const svgs = Array.from(document.querySelectorAll('svg[data-cv-brand]'));
      return {
        count: svgs.length,
        allVisible: svgs.every(s => {
          const r = s.getBoundingClientRect();
          return r.width >= 12 && r.height >= 12;
        })
      };
    })()`);
    assert.ok(lightCheck.count >= 7, '浅色模式下全部 7 处品牌图标均应保持挂载');
    assert.equal(lightCheck.allVisible, true, '浅色模式下所有 SVG 图标均应可见');

    await capturePng(cdp, shotDir, '02-model-selector-provider-icons-light.png');
  } finally {
    await session.close();
    if (cleanup) fs.rmSync(shotDir, { recursive: true, force: true });
  }
});

test('v1.0.33 Chromium 实拍 03 & 04：主设置页零双滚动条外部模型配置中心 + 个人用量页外部模型独立计费隔离', { timeout: 120000 }, async () => {
  const verifyMod = await import(pathToFileURL(path.join(ROOT, 'scripts', 'verify-rework-v3.mjs')).href);
  const { dir: shotDir, cleanup } = resolveShotDir();
  const baseHtml = verifyMod.createAntigravityHostFixtureHtml({ width: 1440, height: 920 });

  const today = new Date();
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const yesterday = new Date(Date.now() - 86400000);
  const yestKey = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`;

  const mockPatch = `
  <script>
  (() => {
    document.documentElement.setAttribute('data-theme', 'dark');
    document.documentElement.classList.add('dark');
    document.body.setAttribute('data-theme', 'dark');
    const api = window.contextMeterAPI;
    if (!api) return;

    const customModelsState = {
      enabled: true,
      providers: [
        {
          id: 'deepseek',
          name: 'DeepSeek',
          preset: 'deepseek',
          protocol: 'chat',
          baseUrl: 'https://api.deepseek.com',
          apiKey: 'sk-ds-demo-9988',
          enabled: true,
          models: [
            {
              id: 'deepseek-v4.1-flash',
              upstreamId: 'deepseek-v4.1-flash',
              label: 'DeepSeek V4.1 Flash',
              effort: 'high',
              levels: ['low', 'medium', 'high'],
              maxTokens: 128000,
              slot: 1600,
              enabled: true,
              pricing: { input: 0.27, cached: 0.07, output: 1.10 }
            },
            {
              id: 'deepseek-v4-pro',
              upstreamId: 'deepseek-v4-pro',
              label: 'DeepSeek V4 Pro',
              effort: 'high',
              levels: ['low', 'medium', 'high', 'max'],
              maxTokens: 256000,
              slot: 1601,
              enabled: true,
              pricing: { input: 1.25, cached: 0.30, output: 5.00 }
            },
            {
              id: 'deepseek-r1',
              upstreamId: 'deepseek-r1',
              label: 'DeepSeek R1',
              effort: 'medium',
              levels: ['low', 'medium', 'high'],
              maxTokens: 128000,
              slot: 1602,
              enabled: true,
              pricing: { input: 0.55, cached: 0.14, output: 2.19 }
            }
          ]
        },
        {
          id: 'openai',
          name: 'OpenAI',
          preset: 'openai',
          protocol: 'responses',
          baseUrl: 'https://api.openai.com/v1',
          apiKey: 'sk-oa-demo-7766',
          enabled: true,
          models: [
            {
              id: 'gpt-5.4-codex',
              upstreamId: 'gpt-5.4-codex',
              label: 'GPT-5.4 Codex',
              effort: 'high',
              levels: ['low', 'medium', 'high', 'xhigh'],
              maxTokens: 400000,
              slot: 1610,
              enabled: true,
              pricing: { input: 2.5, cached: 0.625, output: 15.0 }
            }
          ]
        },
        {
          id: 'claude',
          name: 'Anthropic Claude',
          preset: 'claude',
          protocol: 'claude',
          baseUrl: 'https://api.anthropic.com',
          apiKey: 'sk-ant-demo-5544',
          enabled: true,
          models: [
            {
              id: 'claude-opus-4-6',
              upstreamId: 'claude-opus-4-6',
              label: 'Claude Opus 4.6',
              effort: 'high',
              levels: ['low', 'medium', 'high', 'max'],
              maxTokens: 200000,
              slot: 1620,
              enabled: true,
              pricing: { input: 5.0, cached: 0.5, output: 25.0 }
            }
          ]
        },
        {
          id: 'openrouter',
          name: 'OpenRouter',
          protocol: 'chat',
          baseUrl: 'https://openrouter.ai/api/v1',
          apiKey: '',
          enabled: true,
          models: []
        }
      ],
      roles: {}
    };

    const buildBrandMeta = (cfg) => {
      const out = [];
      for (const p of (cfg.providers || [])) {
        for (const m of (p.models || [])) {
          out.push({
            label: m.label || m.id,
            id: m.id,
            upstreamId: m.upstreamId || m.id,
            providerId: p.id,
            providerName: p.name || p.id,
            preset: p.preset || p.id,
            protocol: p.protocol || 'chat',
            baseUrl: p.baseUrl || '',
            levels: m.levels || [],
            effort: m.effort || '',
            slot: m.slot
          });
        }
      }
      return out;
    };

    api.customModels = async (payload = {}) => {
      if (payload.save) {
        Object.assign(customModelsState, payload.save);
      }
      if (payload.saveQuickEffort) {
        const hit = customModelsState.models.find((m) => Number(m.slot) === Number(payload.saveQuickEffort.slot));
        if (hit) hit.effort = payload.saveQuickEffort.effort;
      }
      return {
        ok: true,
        config: JSON.parse(JSON.stringify(customModelsState)),
        presets: [
          { preset: 'deepseek', id: 'deepseek', name: 'DeepSeek', protocol: 'chat', baseUrl: 'https://api.deepseek.com' },
          { preset: 'openai', id: 'openai', name: 'OpenAI', protocol: 'responses', baseUrl: 'https://api.openai.com/v1' },
          { preset: 'claude', id: 'claude', name: 'Claude', protocol: 'claude', baseUrl: 'https://api.anthropic.com' }
        ],
        brandMeta: buildBrandMeta(customModelsState),
        lsAttached: true,
        needsLsRestart: false
      };
    };

    const origGetTokenHistory = typeof api.getTokenHistory === 'function' ? api.getTokenHistory.bind(api) : null;
    api.getTokenHistory = async (...args) => {
      const data = origGetTokenHistory ? await origGetTokenHistory(...args) : {};
      const extSessions = [
        {
          id: 'ext-conv-ds-01',
          cascadeId: 'ext-conv-ds-01',
          conversationId: 'ext-conv-ds-01',
          title: 'DeepSeek V4.1 外部模型全链路代码重构',
          workspaceTag: 'AntigravityContextViewer',
          workspace: 'AntigravityContextViewer',
          dateKey: '${todayKey}',
          source: 'desktop',
          accountId: 'external',
          accountScopeKey: 'external',
          accountLabel: '外部模型',
          model: 'DeepSeek V4.1 Flash',
          turns: 8,
          steps: 14,
          calls: 14,
          totalTokens: 1620000,
          inputTokens: 1120000,
          cacheReadTokens: 380000,
          outputTokens: 120000,
          costUSD: 0.461,
          durationMs: 142000,
          updatedAt: Date.now() - 120000
        },
        {
          id: 'ext-conv-claude-02',
          cascadeId: 'ext-conv-claude-02',
          conversationId: 'ext-conv-claude-02',
          title: 'Claude Opus 4.6 架构评审与安全审计',
          workspaceTag: 'AntigravityContextViewer',
          workspace: 'AntigravityContextViewer',
          dateKey: '${yestKey}',
          source: 'desktop',
          accountId: 'external',
          accountScopeKey: 'external',
          accountLabel: '外部模型',
          model: 'Claude Opus 4.6',
          turns: 5,
          steps: 9,
          calls: 9,
          totalTokens: 890000,
          inputTokens: 540000,
          cacheReadTokens: 290000,
          outputTokens: 60000,
          costUSD: 4.345,
          durationMs: 96000,
          updatedAt: Date.now() - 86400000
        },
        {
          id: 'builtin-conv-01',
          cascadeId: 'builtin-conv-01',
          conversationId: 'builtin-conv-01',
          title: 'Gemini 3.1 Pro 官方账号日常会话',
          workspaceTag: 'AntigravityContextViewer',
          workspace: 'AntigravityContextViewer',
          dateKey: '${todayKey}',
          source: 'desktop',
          accountId: 'elvis@gmail.com',
          accountScopeKey: 'elvis@gmail.com',
          accountLabel: 'elvis@gmail.com',
          model: 'Gemini 3.1 Pro (High)',
          turns: 6,
          steps: 10,
          calls: 10,
          totalTokens: 980000,
          inputTokens: 610000,
          cacheReadTokens: 310000,
          outputTokens: 60000,
          costUSD: 2.18,
          durationMs: 112000,
          updatedAt: Date.now() - 3600000
        }
      ];
      const billingRows = [
        { date: '${todayKey}', source: 'desktop', account: 'external', group: 'external', label: 'DeepSeek V4.1 Flash', input: 1120000, cache: 380000, output: 120000, total: 1620000, costUSD: 0.461, missing: 0, requests: 14 },
        { date: '${yestKey}', source: 'desktop', account: 'external', group: 'external', label: 'Claude Opus 4.6', input: 540000, cache: 290000, output: 60000, total: 890000, costUSD: 4.345, missing: 0, requests: 9 },
        { date: '${todayKey}', source: 'desktop', account: 'external', group: 'external', label: 'GPT-5.4 Codex', input: 420000, cache: 180000, output: 45000, total: 645000, costUSD: 1.838, missing: 0, requests: 7 },
        { date: '${todayKey}', source: 'desktop', account: 'elvis@gmail.com', group: 'builtin', label: 'Gemini 3.1 Pro (High)', input: 610000, cache: 310000, output: 60000, total: 980000, costUSD: 2.18, missing: 0, requests: 10 }
      ];
      data.accounts = [
        { accountId: 'elvis@gmail.com', accountScopeKey: 'elvis@gmail.com', email: 'elvis@gmail.com', name: 'elvis@gmail.com' }
      ];
      data.accountScopeKeys = ['elvis@gmail.com', 'external'];
      data.billingRows = billingRows;
      data.sessions = extSessions;
      data.sessionArchives = extSessions;
      data.daily = {
        '${todayKey}': { tokens: 3245000, total: 3245000, input: 2150000, cache: 870000, output: 225000, costUSD: 4.479, sessions: 2, requests: 31 },
        '${yestKey}': { tokens: 890000, total: 890000, input: 540000, cache: 290000, output: 60000, costUSD: 4.345, sessions: 1, requests: 9 }
      };
      data.dailyByAccount = {
        'elvis@gmail.com': {
          '${todayKey}': { tokens: 980000, total: 980000, input: 610000, cache: 310000, output: 60000, costUSD: 2.18, sessions: 1, requests: 10 }
        },
        external: {
          '${todayKey}': { tokens: 2265000, total: 2265000, input: 1540000, cache: 560000, output: 165000, costUSD: 2.299, sessions: 1, requests: 21 },
          '${yestKey}': { tokens: 890000, total: 890000, input: 540000, cache: 290000, output: 60000, costUSD: 4.345, sessions: 1, requests: 9 }
        }
      };
      data.byModel = {
        'DeepSeek V4.1 Flash': { total: 1620000, input: 1120000, cache: 380000, output: 120000, costUSD: 0.461, requests: 14 },
        'Claude Opus 4.6': { total: 890000, input: 540000, cache: 290000, output: 60000, costUSD: 4.345, requests: 9 },
        'GPT-5.4 Codex': { total: 645000, input: 420000, cache: 180000, output: 45000, costUSD: 1.838, requests: 7 },
        'Gemini 3.1 Pro (High)': { total: 980000, input: 610000, cache: 310000, output: 60000, costUSD: 2.18, requests: 10 }
      };
      if (data.crossSessionInsights) {
        data.crossSessionInsights.sessions = extSessions;
        data.crossSessionInsights.sessionArchives = extSessions;
      }
      return data;
    };
  })();
  </script>`;

  const customHtml = baseHtml.replace('</body>', `${mockPatch}\n</body>`);
  const session = await verifyMod.launchReworkBrowserSession({ width: 1440, height: 920, customHtml });
  try {
    const { cdp } = session;
    await verifyMod.seedRichSessionForStage4(cdp);
    await sleep(450);

    // 1. 打开宿主设置弹窗或模型设置页并渲染 #ext-models-center
    await cdp.evaluate(`(async () => {
      const api = window.__AGContextMeter;
      if (api && typeof api.openExternalModelsCenter === 'function') {
        api.openExternalModelsCenter();
      }
      await new Promise(r => setTimeout(r, 500));
      const hostPage = document.getElementById('ag-cm-host-settings-models-page');
      const mainHost = document.getElementById('ag-context-meter');
      const roots = [hostPage?.shadowRoot, mainHost?.shadowRoot, document].filter(Boolean);
      for (const root of roots) {
        const center = root.querySelector('#ext-models-center');
        if (center && center.children.length > 0) {
          const expandBtn = center.querySelector('.ctx-ext-model-head');
          if (expandBtn) expandBtn.click();
          center.scrollIntoView({ behavior: 'instant', block: 'start' });
          break;
        }
      }
    })()`);
    await sleep(450);

    const settingsAudit = await cdp.evaluate(`(() => {
      const hostPage = document.getElementById('ag-cm-host-settings-models-page');
      const mainHost = document.getElementById('ag-context-meter');
      const roots = [hostPage?.shadowRoot, mainHost?.shadowRoot, document].filter(Boolean);
      let center = null;
      for (const root of roots) {
        const hit = root.querySelector('#ext-models-center');
        if (hit && hit.children.length > 0) { center = hit; break; }
      }
      if (!center) return { found: false, state: window.__AGContextMeter?.getExternalModelsState?.() || null };
      const nestedScrollers = [];
      const nodes = [center, ...Array.from(center.querySelectorAll('*'))];
      for (const el of nodes) {
        const cs = getComputedStyle(el);
        const oy = cs.overflowY;
        if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight + 2) {
          nestedScrollers.push({ tag: el.tagName, cls: el.className, scrollH: el.scrollHeight, clientH: el.clientHeight, oy });
        }
      }
      return {
        found: true,
        nestedScrollers,
        brandSvgs: center.querySelectorAll('svg[data-cv-brand]').length,
        modelCards: center.querySelectorAll('.ctx-ext-model-card').length,
        effortPills: center.querySelectorAll('.ctx-ext-effort-pill').length,
        providerTabs: center.querySelectorAll('.ctx-ext-provider-pill').length
      };
    })()`);

    assert.equal(settingsAudit.found, true, `主设置页模型设置必须渲染 #ext-models-center: ${JSON.stringify(settingsAudit)}`);
    assert.equal(settingsAudit.nestedScrollers.length, 0, `外部模型配置中心严禁出现内部嵌套滚动条，实际发现: ${JSON.stringify(settingsAudit.nestedScrollers)}`);
    assert.ok(settingsAudit.brandSvgs >= 3, `配置中心应展示服务商与模型品牌矢量图标，实际: ${settingsAudit.brandSvgs}`);
    assert.ok(settingsAudit.modelCards >= 3, '应展示已配置的 3 个外部模型卡片');
    assert.ok(settingsAudit.effortPills >= 3, '展开抽屉后应展示多档思考强度切换胶囊');
    assert.ok(settingsAudit.providerTabs >= 4, '应展示服务商分段胶囊导航');

    await capturePng(cdp, shotDir, '03-settings-external-models-center-dark.png');

    // 2. 打开个人用量主页并切到「外部模型」独立分类 + 费用/模型统计子页
    await cdp.evaluate(`(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      const modal = document.querySelector('[data-testid="settings-modal"], [role="dialog"]');
      if (modal) modal.style.display = 'none';
      const sr = document.getElementById('ag-context-meter')?.shadowRoot;
      const closeBtn = sr?.getElementById('btn-settings-back') || sr?.getElementById('close-panel');
      if (closeBtn) closeBtn.click();
      await new Promise(r => setTimeout(r, 200));

      const sidebarBtn = document.getElementById('ag-sidebar-insights-btn') || document.querySelector('[data-ag-sidebar-insights="true"]');
      if (sidebarBtn) sidebarBtn.click();
      await new Promise(r => setTimeout(r, 400));
      const profileBtn = document.querySelector('#ag-context-insights-page [data-ag-ci-action="profile"]');
      if (profileBtn) profileBtn.click();
      await new Promise(r => setTimeout(r, 550));

      const page = document.getElementById('ag-profile-home-page');
      if (page) {
        const trigger = page.querySelector('[data-ag-ph-account-scope], [data-ag-themed-select], .ag-themed-select-btn, button[aria-haspopup="listbox"]');
        if (trigger) {
          trigger.click();
          await new Promise(r => setTimeout(r, 180));
          const opts = Array.from(document.querySelectorAll('#ag-themed-select-menu button, [role="option"]'));
          const extOpt = opts.find((b) => b.dataset?.value === 'external' || /(外部模型|External models)/i.test(b.textContent || ''));
          if (extOpt) extOpt.click();
          await new Promise(r => setTimeout(r, 300));
        }
        const costTab = page.querySelector('[data-om-ph-subtab="cost"], [data-om-ph-subtab="models"]');
        if (costTab) {
          costTab.click();
          await new Promise(r => setTimeout(r, 350));
        }
      }
    })()`);
    await sleep(400);

    const usageAudit = await cdp.evaluate(`(() => {
      const page = document.getElementById('ag-profile-home-page');
      if (!page) return { found: false };
      const text = page.innerText || '';
      return {
        found: true,
        visible: !page.hidden && getComputedStyle(page).display !== 'none',
        hasDeepSeek: /DeepSeek V4\.1/i.test(text),
        hasClaude: /Claude Opus 4\.6/i.test(text),
        hasExternalLabel: /(外部模型|External models)/i.test(text),
        hasBuiltinLeaked: /Gemini 3\.1 Pro/i.test(text),
        preview: text.slice(0, 480)
      };
    })()`);

    assert.equal(usageAudit.found, true, '个人用量主页应正常打开');
    assert.equal(usageAudit.visible, true, '个人用量主页应可见');
    assert.equal(usageAudit.hasExternalLabel, true, `应选中并展示「外部模型」独立分类，实际: ${usageAudit.preview}`);
    assert.equal(usageAudit.hasDeepSeek, true, `外部模型账单视图应包含 DeepSeek V4.1 调用记录，实际: ${usageAudit.preview}`);
    assert.equal(usageAudit.hasClaude, true, `外部模型账单视图应包含 Claude Opus 4.6 调用记录，实际: ${usageAudit.preview}`);
    assert.equal(usageAudit.hasBuiltinLeaked, false, '选中「外部模型」独立分类时不得混入内置登录账号 Gemini 模型记录');

    await capturePng(cdp, shotDir, '04-usage-external-models-billing-isolation.png');
  } finally {
    await session.close();
    if (cleanup) fs.rmSync(shotDir, { recursive: true, force: true });
  }
});

test('v1.0.33 Chromium 实拍 05 & 06：Swarm 冷启动零预点底层直连（无 Swarm 0ms 官方空态 + 有 Swarm 直挂看板 + 跨会话实时同步）', { timeout: 120000 }, async () => {
  const verifyMod = await import(pathToFileURL(path.join(ROOT, 'scripts', 'verify-rework-v3.mjs')).href);
  const { dir: shotDir, cleanup } = resolveShotDir();

  // 本地模拟官方 Swarm Sidecar 看板页面（深色主题响应式）
  const swarmBoardServer = http.createServer((req, res) => {
    const urlObj = new URL(req.url, 'http://127.0.0.1');
    const conv = urlObj.searchParams.get('conv') || 'unknown';
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html>
<html lang="en" data-theme="dark">
<head>
<meta charset="utf-8" />
<style>
  :root {
    --background: #141416;
    --foreground: #f1f1f4;
    --card: #1c1c20;
    --border: rgba(255,255,255,0.10);
    --muted-foreground: #9a9aa6;
  }
  body {
    margin: 0;
    padding: 20px 24px;
    background: var(--background);
    color: var(--foreground);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI Variable", sans-serif;
  }
  .swarm-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-bottom: 14px;
    border-bottom: 1px solid var(--border);
    margin-bottom: 16px;
  }
  .swarm-title { font-size: 16px; font-weight: 600; }
  .swarm-badge {
    font-size: 11px;
    padding: 3px 8px;
    border-radius: 999px;
    background: rgba(52,211,153,0.14);
    color: #34d399;
    border: 1px solid rgba(52,211,153,0.3);
  }
  .swarm-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 12px;
  }
  .worker-card {
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 14px;
  }
  .worker-name { font-size: 13px; font-weight: 600; margin-bottom: 6px; }
  .worker-meta { font-size: 12px; color: var(--muted-foreground); line-height: 1.5; }
  .dot-live {
    display: inline-block;
    width: 7px;
    height: 7px;
    border-radius: 999px;
    background: #34d399;
    margin-right: 6px;
  }
</style>
</head>
<body>
  <div class="swarm-header">
    <div>
      <div class="swarm-title">v1.0.33 Native Swarm Squad</div>
      <div style="font-size:12px;color:var(--muted-foreground);margin-top:2px;">Direct Sidecar Bridge · Conversation ${conv}</div>
    </div>
    <span class="swarm-badge">3 Agents Active · Direct Mount</span>
  </div>
  <div class="swarm-grid">
    <div class="worker-card">
      <div class="worker-name"><span class="dot-live"></span>coordinator</div>
      <div class="worker-meta">Model: Gemini 4 Neon High<br/>Status: Orchestrating release gates</div>
    </div>
    <div class="worker-card">
      <div class="worker-name"><span class="dot-live"></span>ext-models-worker</div>
      <div class="worker-meta">Model: DeepSeek V4.1 Flash<br/>Status: Brand icons &amp; effort verified</div>
    </div>
    <div class="worker-card">
      <div class="worker-name"><span class="dot-live"></span>swarm-bridge-worker</div>
      <div class="worker-meta">Model: Claude Opus 4.6<br/>Status: Cold-start GetSidecars ready</div>
    </div>
  </div>
  <script>
    window.addEventListener('message', (ev) => {
      if (ev.data && ev.data.type === 'theme-change' && ev.data.payload && ev.data.payload.cssVariables) {
        for (const [k, v] of Object.entries(ev.data.payload.cssVariables)) {
          document.documentElement.style.setProperty(k, v);
        }
      }
      if (ev.data && ev.data.type === '__V1033_PROBE_SWARM__') {
        try {
          ev.source.postMessage({
            type: '__V1033_PROBE_SWARM_RES__',
            reqId: ev.data.reqId,
            text: document.body.innerText || '',
            bg: getComputedStyle(document.body).backgroundColor
          }, '*');
        } catch { }
      }
    });
  </script>
</body>
</html>`);
  });

  await new Promise((resolve) => swarmBoardServer.listen(0, '127.0.0.1', resolve));
  const boardPort = swarmBoardServer.address().port;
  const EMPTY_CONV_UUID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const ACTIVE_CONV_UUID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const activeBoardUrl = `http://127.0.0.1:${boardPort}/swarm-board?conv=${ACTIVE_CONV_UUID}`;

  const baseHtml = verifyMod.createAntigravityHostFixtureHtml({ width: 1440, height: 920 });
  // 关键：DOM 中严禁存在任何 sidecar-iframe-slot，真实模拟冷启动未点击右侧官方 Swarm 插件！
  const coldStartPatch = `
  <style>
    html[data-theme="dark"], html.dark {
      --background: #141416;
      --foreground: #f1f1f4;
      --card: #1c1c20;
      --secondary: #232329;
      --muted-foreground: #9a9aa6;
      --border: rgba(255,255,255,0.10);
      background: #141416;
      color: #f1f1f4;
    }
  </style>
  <script>
  (() => {
    document.documentElement.setAttribute('data-theme', 'dark');
    document.documentElement.classList.add('dark');
    document.body.setAttribute('data-theme', 'dark');

    // 确保冷启动状态下 DOM 绝对没有任何 sidecar-iframe-slot
    for (const s of document.querySelectorAll('[data-testid="sidecar-iframe-slot"]')) s.remove();

    window.__ACTIVE_CONV_ID__ = '${EMPTY_CONV_UUID}';
    window.__SWARM_STATUS_CALLS__ = [];

    const api = window.contextMeterAPI;
    if (!api) return;

    const origScan = typeof api.scan === 'function' ? api.scan.bind(api) : null;
    api.scan = async (...args) => {
      const base = origScan ? await origScan(...args) : { ok: true, data: {} };
      const activeId = window.__ACTIVE_CONV_ID__;
      const title = activeId === '${ACTIVE_CONV_UUID}'
        ? 'Swarm 编队冷启动直连验证会话'
        : '普通单会话（无 Swarm）';
      return {
        ...base,
        ok: true,
        data: {
          ...(base?.data || {}),
          found: true,
          cascadeId: activeId,
          conversationId: activeId,
          title
        }
      };
    };

    api.getSwarmSessionStatus = async (req = {}) => {
      const cid = String(req.conversationId || window.__ACTIVE_CONV_ID__ || '');
      window.__SWARM_STATUS_CALLS__.push(cid);
      if (cid === '${ACTIVE_CONV_UUID}') {
        return {
          ok: true,
          conversationId: cid,
          hasSwarm: true,
          sidecarFound: true,
          pluginUrl: ${JSON.stringify(activeBoardUrl)},
          baseUrl: ${JSON.stringify(activeBoardUrl)},
          boardSummary: {
            title: 'v1.0.33 Native Swarm Squad',
            memberCount: 3,
            messageCount: 12,
            members: [
              { name: 'coordinator', status: 'working' },
              { name: 'ext-models-worker', status: 'working' },
              { name: 'swarm-bridge-worker', status: 'working' }
            ]
          }
        };
      }
      return {
        ok: true,
        conversationId: cid,
        hasSwarm: false,
        sidecarFound: false,
        pluginUrl: null,
        baseUrl: null,
        boardSummary: null
      };
    };
  })();
  </script>`;

  const customHtml = baseHtml.replace('</body>', `${coldStartPatch}\n</body>`);
  const session = await verifyMod.launchReworkBrowserSession({ width: 1440, height: 920, customHtml });

  try {
    const { cdp } = session;
    await verifyMod.seedRichSessionForStage4(cdp);
    await sleep(350);

    // 确认冷启动时 DOM 里完全没有官方侧边栏的 sidecar-iframe-slot
    const slotCount = await cdp.evaluate(`document.querySelectorAll('[data-testid="sidecar-iframe-slot"]').length`);
    assert.equal(slotCount, 0, '冷启动测试前提：DOM 中必须不存在任何 sidecar-iframe-slot');

    // Step 1: 无 Swarm 会话冷启动，直接点击顶部 Swarm 按钮
    const t0 = Date.now();
    await cdp.evaluate(`(() => {
      const btn = document.querySelector('[data-om-session-tabs] [data-om-tab="collab"]');
      if (btn) btn.click();
    })()`);
    await sleep(500);
    const elapsedMs = Date.now() - t0;

    const emptySwarmState = await cdp.evaluate(`(() => {
      const ph = document.querySelector('[data-om-swarm-state]');
      const frame = document.querySelector('[data-om-swarm-frame="true"]');
      const text = ph ? (ph.innerText || '') : '';
      const hasSvg = Boolean(ph && ph.querySelector('svg'));
      return {
        state: ph ? ph.getAttribute('data-om-swarm-state') : null,
        hasFrame: Boolean(frame),
        hasSvg,
        hasTitle: /No Swarm in this conversation/i.test(text),
        hasSubtitle: /Watching for a swarm/i.test(text),
        text: text.trim(),
        calls: window.__SWARM_STATUS_CALLS__.slice()
      };
    })()`);

    assert.equal(emptySwarmState.state, 'official-empty', `无 Swarm 会话冷启动必须立出官方 empty 空状态，实际: ${JSON.stringify(emptySwarmState)}`);
    assert.equal(emptySwarmState.hasFrame, false, '无 Swarm 会话不应盲挂空 iframe');
    assert.equal(emptySwarmState.hasSvg, true, '空状态应包含官方矢量图标');
    assert.equal(emptySwarmState.hasTitle, true, '空状态标题应为 No Swarm in this conversation');
    assert.equal(emptySwarmState.hasSubtitle, true, '空状态副标题应为 Watching for a swarm');
    assert.ok(elapsedMs < 3000, `冷启动空状态渲染耗时应远低于 3s，实际 ${elapsedMs}ms`);

    await capturePng(cdp, shotDir, '05-swarm-coldstart-no-swarm-empty-state-dark.png');

    // Step 2: 停留在 Swarm 页签点击左侧「有 Swarm」会话，无需点击官方插件，直接挂载显示编队看板
    await cdp.evaluate(`(async () => {
      window.__ACTIVE_CONV_ID__ = '${ACTIVE_CONV_UUID}';
      for (const el of document.querySelectorAll('.left-nav-item[data-session-id]')) {
        el.classList.toggle('active', el.getAttribute('data-session-id') === '${ACTIVE_CONV_UUID}');
      }
      const cv = document.querySelector('[data-testid="conversation-view"]');
      if (cv) cv.setAttribute('data-cascade-id', '${ACTIVE_CONV_UUID}');
      window.__AGContextMeter?.seedSessionSnapshotForTest?.(
        '${ACTIVE_CONV_UUID}',
        { latest: { cascadeId: '${ACTIVE_CONV_UUID}', title: 'Swarm 编队冷启动直连验证会话', model: 'Gemini 4 Neon' } },
        { applyToActiveState: true }
      );
      window.__AGContextMeter?.simulateConversationSwitchForTest?.(
        '${ACTIVE_CONV_UUID}',
        { title: 'Swarm 编队冷启动直连验证会话', keepCollabTab: true }
      );
    })()`);
    await sleep(900);

    const activeSwarmState = await cdp.evaluate(`(async () => {
      const frame = document.querySelector('[data-om-swarm-frame="true"]');
      const ph = document.querySelector('[data-om-swarm-state]');
      let frameText = '';
      if (frame && frame.contentWindow) {
        frameText = await new Promise((resolve) => {
          const reqId = 'probe-' + Date.now();
          let done = false;
          const onMsg = (ev) => {
            if (ev.data && ev.data.type === '__V1033_PROBE_SWARM_RES__' && ev.data.reqId === reqId) {
              done = true;
              window.removeEventListener('message', onMsg);
              resolve(String(ev.data.text || ''));
            }
          };
          window.addEventListener('message', onMsg);
          try { frame.contentWindow.postMessage({ type: '__V1033_PROBE_SWARM__', reqId }, '*'); } catch { }
          setTimeout(() => {
            if (done) return;
            window.removeEventListener('message', onMsg);
            resolve('');
          }, 2000);
        });
      }
      return {
        slotCount: document.querySelectorAll('[data-testid="sidecar-iframe-slot"]').length,
        hasFrame: Boolean(frame),
        frameSrc: frame ? frame.getAttribute('src') : '',
        frameOpacity: frame ? getComputedStyle(frame).opacity : '',
        placeholderState: ph ? ph.getAttribute('data-om-swarm-state') : null,
        hasSquadTitle: /v1\.0\.33 Native Swarm Squad/i.test(frameText),
        hasWorkers: /ext-models-worker/i.test(frameText) && /swarm-bridge-worker/i.test(frameText),
        calls: window.__SWARM_STATUS_CALLS__.slice()
      };
    })()`);

    assert.equal(activeSwarmState.slotCount, 0, '全程严禁依赖官方右侧插件的 sidecar-iframe-slot');
    assert.equal(activeSwarmState.hasFrame, true, `有 Swarm 会话冷启动必须直接挂载直连 iframe，实际: ${JSON.stringify(activeSwarmState)}`);
    assert.ok(activeSwarmState.frameSrc.includes(ACTIVE_CONV_UUID), '直连 iframe src 应指向当前活跃 Swarm 会话');
    assert.equal(activeSwarmState.hasSquadTitle, true, '直连看板 iframe 内应完整渲染 Swarm 编队标题');
    assert.equal(activeSwarmState.hasWorkers, true, '直连看板 iframe 内应展示所有活跃 Worker 成员');

    await capturePng(cdp, shotDir, '06-swarm-coldstart-active-swarm-direct-mount.png');

    // Step 3: 停留在 Swarm 页签切回「无 Swarm」会话，验证实时卸除旧看板并恢复官方空状态
    await cdp.evaluate(`(async () => {
      window.__ACTIVE_CONV_ID__ = '${EMPTY_CONV_UUID}';
      for (const el of document.querySelectorAll('.left-nav-item[data-session-id]')) {
        el.classList.toggle('active', el.getAttribute('data-session-id') === '${EMPTY_CONV_UUID}');
      }
      const cv = document.querySelector('[data-testid="conversation-view"]');
      if (cv) cv.setAttribute('data-cascade-id', '${EMPTY_CONV_UUID}');
      window.__AGContextMeter?.seedSessionSnapshotForTest?.(
        '${EMPTY_CONV_UUID}',
        { latest: { cascadeId: '${EMPTY_CONV_UUID}', title: '普通单会话（无 Swarm）', model: 'Gemini 4 Neon' } },
        { applyToActiveState: true }
      );
      window.__AGContextMeter?.simulateConversationSwitchForTest?.(
        '${EMPTY_CONV_UUID}',
        { title: '普通单会话（无 Swarm）', keepCollabTab: true }
      );
    })()`);
    await sleep(800);

    const backToEmptyState = await cdp.evaluate(`(() => {
      const ph = document.querySelector('[data-om-swarm-state]');
      const frame = document.querySelector('[data-om-swarm-frame="true"]');
      return {
        state: ph ? ph.getAttribute('data-om-swarm-state') : null,
        hasFrame: Boolean(frame),
        text: ph ? (ph.innerText || '') : ''
      };
    })()`);

    assert.equal(backToEmptyState.state, 'official-empty', `切回无 Swarm 会话必须实时恢复官方空状态，实际: ${JSON.stringify(backToEmptyState)}`);
    assert.equal(backToEmptyState.hasFrame, false, '切回无 Swarm 会话必须卸除旧会话 Swarm iframe，绝不残留');
    assert.ok(/No Swarm in this conversation/i.test(backToEmptyState.text));
  } finally {
    await session.close();
    await new Promise((r) => swarmBoardServer.close(() => r()));
    if (cleanup) fs.rmSync(shotDir, { recursive: true, force: true });
  }
});
