'use strict';

/**
 * v1.0.34 外部模型 LS 自动挂载重启、全局应用按钮本体状态机、自定义主题下拉框与像素级对齐自动化验证
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');

const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');
const meterEnhance = require(path.join(ROOT, 'lib', 'meter-enhance.js'));
const meterMain = require(path.join(ROOT, 'lib', 'meter-main.js'));
const { createCloudCodeContextProxy } = require(path.join(ROOT, 'lib', 'cloudcode-proxy.js'));

test('v1.0.34 任务1：Windows 多实例隔离重启仅杀当前宿主 language_server.exe，绝不误杀其他实例或 agy.exe', async () => {
  const killedPids = [];
  const fakeProcs = [
    {
      pid: 4001,
      parentPid: 9001,
      name: 'language_server.exe',
      exePath: 'D:\\AntigravityContextViewer\\antigravity-test\\resources\\bin\\language_server.exe'
    },
    {
      pid: 4002,
      parentPid: 9002,
      name: 'language_server.exe',
      exePath: 'D:\\AntigravityContextViewer\\antigravity-test\\resources\\bin\\language_server.exe'
    },
    {
      pid: 4003,
      parentPid: 9001,
      name: 'agy.exe',
      exePath: 'D:\\AntigravityContextViewer\\antigravity-test\\resources\\bin\\agy.exe'
    }
  ];

  const res = await meterEnhance.restartLanguageServersAsync({
    platform: 'win32',
    hostDir: 'D:\\AntigravityContextViewer\\antigravity-test',
    includeCli: false,
    parentPid: 9001,
    onlyCurrentHostChildren: true,
    _queryWindowsProcessesSync: () => fakeProcs,
    _terminateWindowsPid: (pid) => {
      killedPids.push(pid);
      return true;
    }
  });

  assert.equal(res.ok, true);
  assert.deepEqual(killedPids, [4001], '只应终止当前宿主 (parentPid=9001) 的 language_server.exe，绝不误杀其他实例或 agy.exe');
  assert.deepEqual(res.killed, ['language_server.exe#4001']);
});

test('v1.0.34 任务1：handleCustomModelsAction 保存启用 DeepSeek 自动启代理并精准重启当前宿主 LS 挂载本地端点', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1034-ls-hook-'));
  const cfgFile = path.join(tmpDir, 'context-viewer-models.json');
  let intentionalFlag = null;
  const terminatedHostPids = [];
  const fakeLsProc = { pid: 55123, exitCode: null, signalCode: null, kill() {} };
  const fakeLsMod = {
    getLsProcess: () => fakeLsProc,
    setIntentionalTermination: (v) => { intentionalFlag = v; }
  };

  try {
    // 1. 首次保存启用 DeepSeek，应自动启动固定端口本地代理并精准重启当前宿主 LS（不设 intentionalTermination=true）
    const saveRes = await meterMain.handleCustomModelsAction(
      {
        save: {
          enabled: true,
          providers: [
            {
              id: 'official_deepseek',
              name: 'DeepSeek',
              preset: 'deepseek',
              protocol: 'chat',
              baseUrl: 'https://api.deepseek.com',
              apiKey: 'sk-test-v1034-key',
              enabled: true,
              models: [
                {
                  id: 'deepseek-v4.1-flash-1214',
                  upstreamId: 'deepseek-v4.1-flash-1214',
                  label: 'DeepSeek V4.1 Flash 1214',
                  effort: 'high',
                  levels: ['none', 'low', 'high', 'max'],
                  vision: true,
                  tools: true,
                  enabled: true
                }
              ]
            }
          ]
        }
      },
      {
        customModelsFile: cfgFile,
        languageServerModule: fakeLsMod,
        lsRestartDelayMs: 0,
        _terminateHostProc: (_proc, pid) => { terminatedHostPids.push(pid); }
      }
    );

    assert.equal(saveRes.ok, true);
    assert.equal(saveRes.modelsEnabled, true);
    assert.equal(saveRes.lsRestartScheduled, true, '首次启用应自动触发重启当前宿主 LS');
    assert.equal(saveRes.lsRestarted, true);
    assert.equal(saveRes.needsLsRestart, false, '自动触发重启后不应再提示用户手动重启');
    assert.equal(intentionalFlag, false, '严禁将 intentionalTermination 设为 true，否则宿主不会自动重拉 LS');
    assert.deepEqual(terminatedHostPids, [55123]);

    // 2. 模拟宿主 monitorLsCrashInternal 重新调用 startLanguageServer() -> resolveCustomModelsLsEndpointIfEnabled()
    const ep = await meterMain.resolveCustomModelsLsEndpointIfEnabled({ customModelsFile: cfgFile, watch: false });
    assert.match(String(ep || ''), /^http:\/\/127\.0\.0\.1:\d+$/, '重启后应返回有效本地回环代理地址');

    // 3. 关闭外部模型后，resolveCustomModelsLsEndpointIfEnabled() 应返回 null 还原官方直连
    const disableRes = await meterMain.handleCustomModelsAction(
      {
        save: {
          enabled: false,
          providers: saveRes.config.providers
        }
      },
      {
        customModelsFile: cfgFile,
        languageServerModule: fakeLsMod,
        lsRestartDelayMs: 0,
        _terminateHostProc: (_proc, pid) => { terminatedHostPids.push(pid); }
      }
    );
    assert.equal(disableRes.ok, true);
    assert.equal(disableRes.modelsEnabled, false);
    assert.equal(terminatedHostPids.length, 2, '从开启切换为关闭时也应重启当前宿主 LS 还原官方直连');
    const epAfterDisable = await meterMain.resolveCustomModelsLsEndpointIfEnabled({ customModelsFile: cfgFile, watch: false });
    assert.equal(epAfterDisable, null, '关闭后必须返回 null 零拦截');
  } finally {
    try {
      await require(path.join(ROOT, 'lib', 'cloudcode-proxy.js')).getSharedCloudCodeProxy().stop({ restoreUpstream: false });
    } catch { }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('v1.0.34 任务1：cloudcode-proxy 同时命中 /v1internal:fetchAvailableModels 与 /v1beta/models', async (t) => {
  const upstream = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (req.url.startsWith('/v1beta/models')) {
      res.end(JSON.stringify({ models: [{ name: 'models/gemini-native', displayName: 'Gemini Native' }] }));
      return;
    }
    res.end(JSON.stringify({ models: { native: { model: 'NATIVE', displayName: 'Gemini Native' } } }));
  });
  upstream.listen(0, '127.0.0.1');
  await once(upstream, 'listening');
  const base = `http://127.0.0.1:${upstream.address().port}`;
  const proxy = createCloudCodeContextProxy({
    allowLoopbackUpstreamForTest: true,
    upstreamUrl: base,
    customModels: {
      enabled: true,
      providers: [
        {
          id: 'official_deepseek',
          name: 'DeepSeek',
          preset: 'deepseek',
          protocol: 'chat',
          baseUrl: 'https://api.deepseek.com',
          apiKey: 'sk-test-proxy',
          enabled: true,
          models: [
            {
              slot: 1640,
              id: 'deepseek-v4.1-flash-1214',
              label: 'DeepSeek V4.1 Flash 1214',
              effort: 'high',
              levels: ['none', 'low', 'high', 'max'],
              levelSlots: { none: 1641, low: 1642, max: 1643 },
              enabled: true
            }
          ]
        }
      ]
    }
  });
  t.after(async () => {
    await proxy.stop({ restoreUpstream: false });
    upstream.closeAllConnections?.();
    upstream.close();
  });
  const st = await proxy.applyConfig({ enabled: true, syncLs: false, skipProbe: true });
  const r1 = await (await fetch(`${st.localUrl}/v1internal:fetchAvailableModels`, { method: 'POST', body: '{}' })).json();
  const dsKeys = Object.keys(r1.models || {}).filter((k) => k.startsWith('cv-'));
  assert.ok(dsKeys.length >= 4, 'fetchAvailableModels 应注入多档 DeepSeek 槽位');
  assert.ok(Object.values(r1.groupedModels || {}).some((g) => g.displayName === 'DeepSeek V4.1 Flash 1214'));
  const r2 = await (await fetch(`${st.localUrl}/v1beta/models`, { method: 'GET' })).json();
  assert.ok(Array.isArray(r2.models) && r2.models.some((m) => String(m.displayName || '').includes('DeepSeek V4.1 Flash 1214')), '/v1beta/models 同样应注入 DeepSeek 模型');
});

test('v1.0.34 任务1(b)+2+3+4 Chromium 真实几何与状态机验证：自定义下拉框 0px 对齐、检测栏 0px 对齐、自动启用总开关与 ✓ 已应用按钮态', { timeout: 90000 }, async () => {
  const verifyMod = await import(pathToFileURL(path.join(ROOT, 'scripts', 'verify-rework-v3.mjs')).href);
  const extUiSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'external-models-ui.js'), 'utf8');
  const iconMod = require(path.join(ROOT, 'lib', 'model-icons.js'));
  const inlinedExtUi = extUiSrc.replace('/* @INSERT_MODEL_ICON_SPRITE */ \'\'', JSON.stringify(iconMod.MODEL_ICON_SPRITE));
  const zhDict = {
    'btn.appliedCheck': '✓ 已应用',
    'btn.appliedHint': '当前设置已生效，修改任意项后可再次应用',
    'extModels.btn.apply': '应用外部模型配置',
    'extModels.btn.applying': '正在应用…',
    'extModels.detect.search': '筛选模型…',
    'extModels.detect.selectAll': '全选',
    'extModels.detect.done': '完成',
    'extModels.field.providerName': '服务商名称',
    'extModels.field.protocol': '协议格式',
    'extModels.field.baseUrl': 'API 基础地址',
    'extModels.field.apiKey': 'API Key'
  };

  const customHtml = [
    '<!doctype html><html lang="zh-CN" data-theme="dark" class="dark"><head><meta charset="utf-8" /><style>',
    ':root { --ag-ns-bg:#15161c; --ag-ns-card-bg:#1b1d25; --ag-ns-inset-bg:rgba(255,255,255,0.05); --ag-ns-input-bg:#121319; --ag-ns-popover-bg:#1f2028; --ag-ns-border:rgba(255,255,255,0.14); --ag-ns-border-strong:rgba(255,255,255,0.28); --ag-ns-text:#f3f4f6; --ag-ns-muted:#9ca3af; --ag-ns-accent:#7c5cff; }',
    '#ag-context-meter, #ag-context-meter-radial-host, #ag-context-meter-modal-host { display:none !important; }',
    'body { margin:0; padding:24px; background:#15161c; color:#f3f4f6; font-family:"Segoe UI",system-ui,sans-serif; }',
    '#app { max-width:780px; margin:0 auto; }',
    '</style></head><body><div id="app"></div><script>',
    'window.__savedPayloads = [];',
    'const __DICT = ' + JSON.stringify(zhDict) + ';',
    'function t(k) { return Object.prototype.hasOwnProperty.call(__DICT, k) ? __DICT[k] : k; }',
    inlinedExtUi,
    `const styleEl = document.createElement('style');
    styleEl.textContent = buildExternalModelsCenterCss();
    document.head.appendChild(styleEl);

    const mockPresets = [
      {
        preset: 'deepseek',
        name: 'DeepSeek',
        protocol: 'chat',
        baseUrl: 'https://api.deepseek.com',
        bases: { chat: 'https://api.deepseek.com', claude: 'https://api.deepseek.com/anthropic' },
        models: [
          { id: 'deepseek-v4.1-flash-1214', label: 'DeepSeek V4.1 Flash 1214', context: 1000000, output: 64000, effort: 'high', levels: ['none','low','high','max'], vision: true, tools: true },
          { id: 'deepseek-v4-pro', label: 'DeepSeek-V4-Pro', context: 1000000, output: 64000, effort: 'high', levels: ['none','low','high','max'], vision: true, tools: true }
        ]
      }
    ];
    let serverConfig = { enabled: false, providers: [] };

    const ctrl = createExternalModelsController({
      getContainer: () => document.getElementById('app'),
      callCustomModelsApi: async (payload) => {
        if (payload && payload.detect) {
          return {
            ok: true,
            entries: [
              { model: { id: 'deepseek-v4.1-flash-1214', label: 'DeepSeek V4.1 Flash 1214', context: 1000000, output: 64000, effort: 'high', levels: ['none','low','high','max'], vision: true, tools: true } },
              { model: { id: 'deepseek-v4-pro', label: 'DeepSeek-V4-Pro', context: 1000000, output: 64000, effort: 'high', levels: ['none','low','high','max'], vision: true, tools: true } },
              { model: { id: 'deepseek-chat', label: 'DeepSeek Chat', context: 128000, output: 8192, effort: 'high', levels: ['none','low','high','max'], vision: false, tools: true } }
            ]
          };
        }
        if (payload && payload.save) {
          window.__savedPayloads.push(structuredClone(payload.save));
          serverConfig = {
            enabled: payload.save.enabled === true,
            providers: (payload.save.providers || []).map((p) => ({ ...p, apiKey: undefined }))
          };
          return {
            ok: true,
            config: structuredClone(serverConfig),
            presets: mockPresets,
            prices: {},
            modelsEnabled: serverConfig.enabled,
            lsAttached: serverConfig.enabled,
            lsRestartScheduled: serverConfig.enabled,
            needsLsRestart: false
          };
        }
        return {
          ok: true,
          config: structuredClone(serverConfig),
          presets: mockPresets,
          prices: {},
          modelsEnabled: serverConfig.enabled,
          lsAttached: false,
          needsLsRestart: false
        };
      }
    });
    window.__extCtrl = ctrl;
    void ctrl.load(true);`,
    '</script></body></html>'
  ].join('\n');

  const session = await verifyMod.launchReworkBrowserSession({ width: 1120, height: 920, customHtml });
  try {
    const { cdp } = session;
    await new Promise((r) => setTimeout(r, 450));

    const metrics = await cdp.evaluate(`(async () => {
      try { window.__AGContextMeter?.dispose?.(); } catch {}
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const saveBtn0 = document.querySelector('#ctx-ext-btn-save');
      const initialAppliedState = {
        disabled: saveBtn0.disabled,
        text: saveBtn0.textContent.trim(),
        state: saveBtn0.getAttribute('data-apply-state')
      };

      const nativeSelectCount = document.querySelectorAll('#app select').length;
      const nameInput = document.querySelector('#app input[data-ext-field="provider-name"]');
      const protoTrigger = document.querySelector('#ctx-ext-protocol-trigger');
      const nameRect = nameInput.getBoundingClientRect();
      const protoRect = protoTrigger.getBoundingClientRect();

      protoTrigger.click();
      await wait(50);
      const protoMenu = document.querySelector('#ctx-ext-protocol-menu');
      const menuOpenVisible = !protoMenu.hidden && protoMenu.getBoundingClientRect().height > 40;
      const menuBg = getComputedStyle(protoMenu).backgroundColor;
      const menuColor = getComputedStyle(protoMenu).color;
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await wait(40);
      const menuClosedByEsc = protoMenu.hidden;

      const detectBtn = Array.from(document.querySelectorAll('#app .ctx-ext-toolbar button'))[0];
      detectBtn.click();
      await wait(120);
      const searchInp = document.querySelector('.ctx-ext-detect-search');
      const detectBtns = Array.from(document.querySelectorAll('.ctx-ext-detect-btn'));
      if (!searchInp || detectBtns.length < 2) {
        throw new Error('DETECT_DOM_MISSING: ' + JSON.stringify({
          hasSearch: Boolean(searchInp),
          btnCount: detectBtns.length,
          appHtml: document.querySelector('#app')?.innerHTML?.slice(0, 500)
        }));
      }
      const sRect = searchInp.getBoundingClientRect();
      const b0Rect = detectBtns[0].getBoundingClientRect();
      const b1Rect = detectBtns[1].getBoundingClientRect();

      const firstDetectItem = document.querySelector('.ctx-ext-detect-item');
      const firstCb = firstDetectItem?.querySelector('input[type="checkbox"]');
      if (!firstCb) throw new Error('FIRST_CB_MISSING');
      firstCb.click();
      await wait(60);
      const checkedItem = document.querySelector('.ctx-ext-detect-item');
      const checkedCb = checkedItem?.querySelector('input[type="checkbox"]');
      const checkedSvg = checkedItem?.querySelector('svg');
      if (!checkedCb || !checkedSvg) {
        throw new Error('CHECKED_DOM_MISSING: ' + JSON.stringify({
          hasItem: Boolean(checkedItem),
          hasCb: Boolean(checkedCb),
          hasSvg: Boolean(checkedSvg),
          itemHtml: checkedItem?.outerHTML
        }));
      }
      const cbRect = checkedCb.getBoundingClientRect();
      const svgRect = checkedSvg.getBoundingClientRect();
      const cbStyle = getComputedStyle(checkedCb);

      const keyInp = document.querySelector('#app input[type="password"]');
      keyInp.value = 'sk-e2e-demo-key';
      keyInp.dispatchEvent(new Event('input', { bubbles: true }));
      await wait(40);
      const saveBtnDirty = document.querySelector('#ctx-ext-btn-save');
      const dirtyState = {
        disabled: saveBtnDirty.disabled,
        text: saveBtnDirty.textContent.trim(),
        state: saveBtnDirty.getAttribute('data-apply-state')
      };

      saveBtnDirty.click();
      await wait(120);
      const saveBtnAfter = document.querySelector('#ctx-ext-btn-save');
      const feedbackAfter = document.querySelector('#ctx-ext-feedback');
      const modelChevron = document.querySelector('.ctx-ext-model-head .ctx-ext-model-chevron');
      const afterSaveState = {
        disabled: saveBtnAfter.disabled,
        text: saveBtnAfter.textContent.trim(),
        state: saveBtnAfter.getAttribute('data-apply-state'),
        masterChecked: document.querySelector('#ctx-ext-master-switch').getAttribute('aria-checked'),
        feedbackText: feedbackAfter ? feedbackAfter.textContent.trim() : '',
        hasModelChevronSvg: Boolean(modelChevron && modelChevron.tagName.toLowerCase() === 'svg')
      };

      document.querySelector('#ctx-ext-master-switch').click();
      await wait(50);
      document.querySelector('#ctx-ext-btn-save').click();
      await wait(120);

      return {
        initialAppliedState,
        nativeSelectCount,
        protoAlignDeltaTop: Math.abs(nameRect.top - protoRect.top),
        protoAlignDeltaHeight: Math.abs(nameRect.height - protoRect.height),
        menuOpenVisible,
        menuBg,
        menuColor,
        menuClosedByEsc,
        detectDeltaTop0: Math.abs(sRect.top - b0Rect.top),
        detectDeltaHeight0: Math.abs(sRect.height - b0Rect.height),
        detectDeltaTop1: Math.abs(sRect.top - b1Rect.top),
        detectDeltaHeight1: Math.abs(sRect.height - b1Rect.height),
        cbSize: { w: Math.round(cbRect.width), h: Math.round(cbRect.height), radius: cbStyle.borderRadius, bg: cbStyle.backgroundColor },
        cbSvgCenterDeltaY: Math.abs((cbRect.top + cbRect.height / 2) - (svgRect.top + svgRect.height / 2)),
        dirtyState,
        afterSaveState,
        savedPayloads: window.__savedPayloads
      };
    })()`);

    assert.equal(metrics.initialAppliedState.disabled, true, '初始未开启且无改动时应用按钮必须 disabled=true');
    assert.equal(metrics.initialAppliedState.text, '应用外部模型配置', '初始未开启且未点过应用时文案应为低调禁用的应用外部模型配置而非绿色✓已应用');
    assert.equal(metrics.initialAppliedState.state, 'clean-idle');
    assert.equal(metrics.nativeSelectCount, 0, '外部模型面板内绝不能再出现原生 <select>');
    assert.equal(metrics.protoAlignDeltaTop, 0, '协议下拉框与服务商名称输入框 top 差值必须为 0px');
    assert.equal(metrics.protoAlignDeltaHeight, 0, '协议下拉框与服务商名称输入框 height 差值必须为 0px');
    assert.equal(metrics.menuOpenVisible, true, '自定义协议下拉菜单应正常展开');
    assert.equal(metrics.menuClosedByEsc, true, '按 Escape 应自动关闭自定义下拉菜单');
    assert.equal(metrics.detectDeltaTop0, 0, '检测搜索框与全选按钮 top 差值必须为 0px');
    assert.equal(metrics.detectDeltaHeight0, 0, '检测搜索框与全选按钮 height 差值必须为 0px');
    assert.equal(metrics.detectDeltaTop1, 0, '检测搜索框与完成按钮 top 差值必须为 0px');
    assert.equal(metrics.detectDeltaHeight1, 0, '检测搜索框与完成按钮 height 差值必须为 0px');
    assert.equal(metrics.cbSize.w, 16);
    assert.equal(metrics.cbSize.h, 16);
    assert.ok(metrics.cbSvgCenterDeltaY <= 1, `复选框与品牌图标中心垂直偏差应 <= 1px，实测 ${metrics.cbSvgCenterDeltaY}px`);
    assert.equal(metrics.dirtyState.disabled, false, '填写配置后应用按钮必须立即解禁');
    assert.equal(metrics.dirtyState.state, 'dirty');
    assert.equal(metrics.afterSaveState.disabled, true, '点击应用成功后按钮必须立刻变为 disabled=true');
    assert.equal(metrics.afterSaveState.text, '✓ 已应用');
    assert.equal(metrics.afterSaveState.state, 'applied');
    assert.equal(metrics.afterSaveState.feedbackText, '', '应用成功后左下角不得再跳出冗余小绿字');
    assert.equal(metrics.afterSaveState.hasModelChevronSvg, true, '已添加模型行卡片右侧应渲染清晰的 SVG 折叠箭头');
    assert.equal(metrics.afterSaveState.masterChecked, 'true', '未手动关闭总开关时应自动开启外部模型');
    assert.equal(metrics.savedPayloads[0]?.enabled, true, '首次未手动拨动开关但填了 Key+选了模型，应自动以 enabled=true 保存');
    assert.equal(metrics.savedPayloads[1]?.enabled, false, '用户显式手动关闭总开关后，应以 enabled=false 保存');
  } finally {
    await session.close();
  }
});
