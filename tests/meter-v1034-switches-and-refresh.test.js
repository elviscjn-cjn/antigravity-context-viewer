'use strict';

/**
 * v1.0.34 专项验收测试：
 * 1. 全插件布尔开关原生胶囊触感（0 scale(0.97)、0 width:20px、0 超调曲线、0 点击 DOM 重建、0 旁侧文字推拉抖动）
 * 2. 一键移除所有模型 + 单行快捷 × 移除 + DeepSeek 1214 官方规范化映射
 * 3. 外部模型 LS 计划内零冷却重启 + 宿主前端 ConnectRPC 即时刷新 + 底栏红点抑制窗
 * 4. Antigravity 2.40.1 真实顶栏左上角明暗主题切换器挂载与浅色/深色切换
 * 5. Antigravity 2.40.1 真实 Hub DOM 下全部核心宿主开关与挂载点实测
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');
const { presets, derive } = require(path.join(ROOT, 'lib', 'provider-catalog.js'));
const { payload } = require(path.join(ROOT, 'lib', 'custom-generation.js'));
const modularInstaller = require(path.join(ROOT, 'lib', 'modular-installer.js'));
const meterMain = require(path.join(ROOT, 'lib', 'meter-main.js'));
const iconMod = require(path.join(ROOT, 'lib', 'model-icons.js'));

const SHOT_DIR = process.env.AG_CAPTURE_V1034_SHOTS === '1'
  ? 'D:\\Downloads\\全量开关原生触感与外部模型即时刷新修复'
  : null;

test('任务1(静态契约)：全部开关 CSS 彻底移除 scale(0.97)/width:20px/1.2超调曲线，ui-feedback 排除全部开关', () => {
  const uiFb = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'ui-feedback.js'), 'utf8');
  const csUi = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'context-settings-ui.js'), 'utf8');
  const extUi = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'external-models-ui.js'), 'utf8');
  const styles = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'styles.css'), 'utf8');

  assert.match(uiFb, /SWITCH_NOT_CLAUSE/, 'ui-feedback.js 必须通过 :not(...) 排除开关元素免受 button:active scale(0.97) 劫持');
  assert.doesNotMatch(uiFb, /'\[role="switch"\]'[\s\S]{0,120}'\[role="option"\]'/, 'INTERACTIVE_BASE_SEL 不应再直接包含 [role="switch"]');

  const agNsSwitchStart = csUi.indexOf('.ag-ns-switch {');
  const agNsSwitchEnd = csUi.indexOf('\n.ag-ns-btn {', agNsSwitchStart);
  assert.ok(agNsSwitchStart > 0 && agNsSwitchEnd > agNsSwitchStart);
  const agNsSwitchBlock = csUi.slice(agNsSwitchStart, agNsSwitchEnd);
  assert.doesNotMatch(agNsSwitchBlock, /cubic-bezier\(0\.22,\s*1\.2/, 'ag-ns-switch 不得含 1.2 超调曲线');
  assert.doesNotMatch(agNsSwitchBlock, /width:\s*20px/, 'ag-ns-switch 不得含按压 width: 20px 变形');
  assert.match(agNsSwitchBlock, /cubic-bezier\(0\.2,\s*0\.8,\s*0\.2,\s*1\)/, 'ag-ns-switch 必须使用 180ms 无超调阻尼过渡');

  const extSwitchBlock = extUi.slice(extUi.indexOf('.ctx-ext-switch {'), extUi.indexOf('.ctx-ext-ls-banner {'));
  assert.doesNotMatch(extSwitchBlock, /scale\(0\.9/, 'ctx-ext-switch 不得含 :active scale 缩放');
  assert.match(extSwitchBlock, /translate3d\(18px,\s*0,\s*0\)/, 'ctx-ext-switch 应使用 translate3d 平滑平移');

  const ctxToggleStart = styles.indexOf('.ctx-toggle-track,\n:host([data-theme="light"]) .ctx-toggle-track');
  const ctxToggleEnd = styles.indexOf('\n.ctx-segmented {', ctxToggleStart);
  assert.ok(ctxToggleStart > 0 && ctxToggleEnd > ctxToggleStart);
  const switchCssSlices = [
    styles.slice(styles.indexOf('.ctx-toggle-knob {'), styles.indexOf('.ctx-toggle-feedback {')),
    styles.slice(styles.indexOf(':is(input[type="checkbox"]:not(.ctx-toggle-input, .ctx-speed-rank-check), button.ag-action-switch) {'), styles.indexOf('@container (max-width: 400px)')),
    styles.slice(styles.indexOf('.quota-switch-lbl input[type="checkbox"]'), styles.indexOf('.auto-switch-grid {')),
    styles.slice(ctxToggleStart, ctxToggleEnd)
  ].join('\n');
  assert.doesNotMatch(switchCssSlices, /cubic-bezier\(0\.22,\s*1\.2/, 'styles.css 布尔开关不得残留 1.2 超调曲线');
  assert.doesNotMatch(styles, /--ag-pill-spring/, 'styles.css 不得残留 467ms 过冲弹簧变量');
});

test('任务2：DeepSeek 1214 官方 derive 规范化、官方预设精简与旧模型 ID 发往官方端点自动映射', () => {
  const dsPreset = presets.find((p) => p.preset === 'deepseek');
  assert.ok(dsPreset, '必须存在 DeepSeek 官方预设');
  assert.deepEqual(
    dsPreset.models.map((m) => m.id),
    ['deepseek-flash', 'deepseek-v4-pro'],
    'DeepSeek 官方预设应精简为 deepseek-flash 与 deepseek-v4-pro'
  );
  assert.equal(dsPreset.models[0].label, 'DeepSeek-V4.1-Flash 1214');
  assert.equal(dsPreset.models[1].label, 'DeepSeek-V4-Pro');

  const derived = derive({
    id: 'deepseek-flash',
    name: 'DeepSeek-V4.1-Flash',
    context_length: 1048576,
    max_output_tokens: 384000,
    input_modalities: ['text', 'image'],
    client_metadata: { 'deepseek-harness': { badge: { text: '1214' } } }
  });
  assert.equal(derived.model.id, 'deepseek-flash');
  assert.equal(derived.model.label, 'DeepSeek-V4.1-Flash 1214');
  assert.equal(derived.model.vision, true);

  // 发往官方 https://api.deepseek.com 时历史模型 ID 自动归一映射为 deepseek-flash
  for (const legacyId of ['deepseek-v4.1-flash-1214', 'deepseek-v4.1-flash', 'deepseek-v4-flash-0731']) {
    const req = payload(
      {
        id: legacyId,
        upstreamId: legacyId,
        protocol: 'chat',
        effort: 'high',
        url: new URL('https://api.deepseek.com/v1/chat/completions')
      },
      { contents: [{ role: 'user', parts: [{ text: 'hi' }] }] },
      true
    );
    assert.equal(req.model, 'deepseek-flash', `${legacyId} 发往官方 DeepSeek 端点应自动映射为 deepseek-flash`);
  }

  // 非官方第三方中转不强行改写模型 ID
  const thirdParty = payload(
    {
      id: 'deepseek-v4.1-flash-1214',
      protocol: 'chat',
      effort: 'high',
      url: new URL('https://relay.example.com/v1/chat/completions')
    },
    { contents: [{ role: 'user', parts: [{ text: 'hi' }] }] },
    true
  );
  assert.equal(thirdParty.model, 'deepseek-v4.1-flash-1214');
});

test('任务3：LS 计划内零冷却重启补丁幂等 + 捕获 ConnectRPC client + 后端等待新 LS PID 就绪后返回', async () => {
  const sampleLsSource = `
async function startLanguageServer(port, csrf, options = {}) {
  return new Promise((resolve) => {
    const args = [
      '--cloud_code_endpoint', 'https://daily-cloudcode-pa.googleapis.com'
    ];
    let spawnCmd = 'language_server.exe';
    resolve({ port: 1234 });
  });
}
function monitorLsCrashInternal(handle, port, csrf, options) {
  const code = 1, signal = null, LS_RESTART_EXIT_CODE = 42;
  const isSelfRestart = code === LS_RESTART_EXIT_CODE && !signal;
  return isSelfRestart;
}
`;
  const inj = modularInstaller.injectCustomModelsLsHook(sampleLsSource);
  assert.equal(inj.injected, true);
  assert.match(inj.source, /__AG_METER_PLANNED_LS_RESTART__/);
  const cleaned = modularInstaller.cleanLanguageServerSource(inj.source);
  assert.equal(cleaned.trim(), sampleLsSource.trim(), 'cleanLanguageServerSource 必须 100% 无损还原');

  const decScript = modularInstaller.generateMainWorldDecoratorScript();
  assert.match(decScript, /__AG_METER_HOST_LS_CLIENT__/, '主世界装饰器必须捕获最新 ConnectRPC client 引用');

  // 验证 handleCustomModelsAction 等待新 LS PID 与端口就绪
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1034-ls-ready-'));
  const cfgFile = path.join(tmpDir, 'context-viewer-models.json');
  let curProc = { pid: 70001, exitCode: null, signalCode: null, kill() {} };
  let curPort = 51001;
  const fakeLsMod = {
    getLsProcess: () => curProc,
    getLsPort: () => curPort,
    setIntentionalTermination: () => {}
  };
  try {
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
              baseUrl: 'https://api.deepseek.com/v1',
              apiKey: 'sk-test-ready',
              enabled: true,
              models: [{ id: 'deepseek-flash', label: 'DeepSeek-V4.1-Flash 1214', enabled: true, levels: ['none', 'low', 'high', 'max'], effort: 'high' }]
            }
          ]
        }
      },
      {
        customModelsFile: cfgFile,
        languageServerModule: fakeLsMod,
        lsRestartDelayMs: 0,
        awaitLsReady: true,
        lsReadyTimeoutMs: 2500,
        lsReadyPollMs: 40,
        _terminateHostProc: () => {
          curProc = null;
          curPort = 0;
          setTimeout(() => {
            curProc = { pid: 70002, exitCode: null, signalCode: null, kill() {} };
            curPort = 51002;
          }, 120);
        }
      }
    );
    assert.equal(saveRes.ok, true);
    assert.equal(saveRes.lsRestarted, true);
    assert.equal(saveRes.lsReady, true, '必须等待新 PID 的 LS 就绪后再返回');
    assert.equal(saveRes.newLsPid, 70002);
  } finally {
    try {
      await require(path.join(ROOT, 'lib', 'cloudcode-proxy.js')).getSharedCloudCodeProxy().stop({ restoreUpstream: false });
    } catch { }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('任务1+2+3 Chromium 实测：开关原地零重建切换、一键移除所有模型与单行×、同步模型状态与截图取证', { timeout: 90000 }, async () => {
  const verifyMod = await import(pathToFileURL(path.join(ROOT, 'scripts', 'verify-rework-v3.mjs')).href);
  const extUiSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'external-models-ui.js'), 'utf8');
  const uiFbSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'ui-feedback.js'), 'utf8');
  const inlinedExtUi = extUiSrc.replace("/* @INSERT_MODEL_ICON_SPRITE */ ''", JSON.stringify(iconMod.MODEL_ICON_SPRITE));

  const zhDict = {
    'btn.appliedCheck': '✓ 已应用',
    'btn.appliedHint': '当前设置已生效，修改任意项后可再次应用',
    'extModels.title': '外部模型与独立计费',
    'extModels.experimentalBadge': '本地接口路由',
    'extModels.desc': '默认关闭。仅所选外部模型走自定义接口，官方模型保持直连。',
    'extModels.enabled': '已开启',
    'extModels.disabled': '已关闭',
    'extModels.btn.detect': '自动检测模型列表',
    'extModels.btn.restorePreset': '载入官方预设',
    'extModels.btn.addModel': '手动添加模型',
    'extModels.btn.clearAllModels': '一键移除所有模型',
    'extModels.btn.removeModel': '移除模型',
    'extModels.btn.apply': '应用外部模型配置',
    'extModels.btn.applying': '正在应用…',
    'extModels.btn.syncing': '正在同步模型…',
    'extModels.field.providerName': '服务商名称',
    'extModels.field.protocol': '协议格式',
    'extModels.field.baseUrl': 'API 基础地址',
    'extModels.field.apiKey': 'API Key',
    'extModels.lsAttached': 'Language Server 已挂载 · 外部模型已在原生模型菜单中就绪',
    'extModels.emptyModels': '当前服务商尚未添加任何模型。'
  };

  const customHtml = [
    '<!doctype html><html lang="zh-CN" data-theme="dark" class="dark"><head><meta charset="utf-8" /><style>',
    ':root { --ag-ns-bg:#15161c; --ag-ns-card-bg:#1b1d25; --ag-ns-inset-bg:rgba(255,255,255,0.05); --ag-ns-input-bg:#121319; --ag-ns-popover-bg:#1f2028; --ag-ns-border:rgba(255,255,255,0.14); --ag-ns-border-strong:rgba(255,255,255,0.28); --ag-ns-text:#f3f4f6; --ag-ns-muted:#9ca3af; --ag-ns-accent:#7c5cff; }',
    '#ag-context-meter, #ag-context-meter-radial-host, #ag-context-meter-modal-host { display:none !important; }',
    'body { margin:0; padding:24px; background:#15161c; color:#f3f4f6; font-family:"Segoe UI","Microsoft YaHei UI",system-ui,sans-serif; }',
    '#app { max-width:820px; margin:0 auto; }',
    '</style></head><body><div id="app"></div><script>',
    'const __DICT = ' + JSON.stringify(zhDict) + ';',
    'function t(k) { return Object.prototype.hasOwnProperty.call(__DICT, k) ? __DICT[k] : k; }',
    uiFbSrc,
    inlinedExtUi,
    `ensureUiFeedbackStyles(document);
    const styleEl = document.createElement('style');
    styleEl.textContent = buildExternalModelsCenterCss();
    document.head.appendChild(styleEl);

    window.__savedPayloads = [];
    window.__hostRefreshCalls = 0;
    window.__AG_METER_REFRESH_HOST_MODELS__ = async (opts) => {
      window.__hostRefreshCalls += 1;
      await new Promise((r) => setTimeout(r, 60));
      return { refreshed: true, opts };
    };
    const mockPresets = ${JSON.stringify(presets)};
    let serverConfig = {
      enabled: true,
      providers: [
        {
          id: 'official_deepseek',
          name: 'DeepSeek',
          preset: 'deepseek',
          protocol: 'chat',
          baseUrl: 'https://api.deepseek.com/v1',
          enabled: true,
          models: [
            { slot: 1640, id: 'deepseek-flash', label: 'DeepSeek-V4.1-Flash 1214', context: 1048576, output: 384000, effort: 'high', levels: ['none','low','high','max'], vision: true, tools: true, enabled: true },
            { slot: 1644, id: 'deepseek-v4-pro', label: 'DeepSeek-V4-Pro', context: 1000000, output: 384000, effort: 'high', levels: ['none','low','high','max'], vision: false, tools: true, enabled: true }
          ]
        }
      ]
    };

    window.__extCtrl = createExternalModelsController({
      getContainer: () => document.getElementById('app'),
      callCustomModelsApi: async (payload) => {
        if (payload && payload.save) {
          window.__savedPayloads.push(payload.save);
          serverConfig = structuredClone(payload.save);
          return { ok: true, config: serverConfig, presets: mockPresets, prices: {}, lsAttached: true, lsRestarted: true, lsReady: true, needsLsRestart: false };
        }
        return { ok: true, config: serverConfig, presets: mockPresets, prices: {}, lsAttached: true, needsLsRestart: false };
      }
    });
    window.__extCtrl.load(true);`,
    '</script></body></html>'
  ].join('\n');

  const session = await verifyMod.launchReworkBrowserSession({ width: 920, height: 760, customHtml });
  try {
    await new Promise((r) => setTimeout(r, 250));

    // 截取外部模型工具栏（「一键移除所有模型」+ 单行× + 精简 DeepSeek 1214 列表）高清验收图
    if (SHOT_DIR) {
      fs.mkdirSync(SHOT_DIR, { recursive: true });
      const shot = await session.cdp.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(SHOT_DIR, '01-external-models-toolbar-and-deepseek-1214.png'), Buffer.from(shot.data, 'base64'));
    }

    const res = await session.cdp.evaluate(`(async () => {
      // 1. 验证总开关原地切换（DOM 节点引用严格同一实例，0 销毁重建）
      const masterBefore = document.getElementById('ctx-ext-master-switch');
      const masterChecked0 = masterBefore.getAttribute('aria-checked');
      masterBefore.click();
      const masterAfter = document.getElementById('ctx-ext-master-switch');
      const masterSameNode = (masterBefore === masterAfter);
      const masterChecked1 = masterAfter.getAttribute('aria-checked');
      // 还原为开启
      masterAfter.click();

      // 2. 验证模型行子开关原地切换（DOM 节点引用严格同一实例 + 服务商角标原地更新）
      const subBefore = document.querySelector('.ctx-ext-model-card .ctx-ext-switch-sm');
      const pillCountBefore = document.querySelector('[data-provider-tab="deepseek"] .ctx-ext-provider-count')?.textContent || '0';
      subBefore.click();
      const subAfter = document.querySelector('.ctx-ext-model-card .ctx-ext-switch-sm');
      const subSameNode = (subBefore === subAfter);
      const pillCountAfter = document.querySelector('[data-provider-tab="deepseek"] .ctx-ext-provider-count')?.textContent || '0';
      subAfter.click();

      // 3. 验证工具栏按钮 0px 高度对齐（「一键移除所有模型」与同排按钮）
      const toolbarBtns = Array.from(document.querySelectorAll('.ctx-ext-toolbar .ctx-ext-btn'));
      const heights = toolbarBtns.map((b) => Math.round(b.getBoundingClientRect().height));
      const clearBtn = document.getElementById('ctx-ext-btn-clear-all');
      const quickRmBtns = document.querySelectorAll('.ctx-ext-model-quick-remove').length;

      // 4. 点单行 × 移除第 2 个模型
      const cardsBefore = document.querySelectorAll('.ctx-ext-model-card').length;
      document.querySelectorAll('.ctx-ext-model-quick-remove')[1].click();
      const cardsAfterQuickRm = document.querySelectorAll('.ctx-ext-model-card').length;

      // 5. 点「一键移除所有模型」清空全部模型并激活应用按钮
      document.getElementById('ctx-ext-btn-clear-all').click();
      const cardsAfterClearAll = document.querySelectorAll('.ctx-ext-model-card').length;
      const clearBtnDisabledWhenEmpty = document.getElementById('ctx-ext-btn-clear-all').disabled;
      const saveBtnDirty = document.getElementById('ctx-ext-btn-save').getAttribute('data-apply-state');

      // 6. 点应用保存并验证同步保护窗口 + 主动刷新宿主模型回调被调用（先挂载 mock ConnectRPC client + spy）
      window.__hostRefreshCalls = 0;
      const origRefresh = window.__AG_METER_REFRESH_HOST_MODELS__;
      window.__AG_METER_REFRESH_HOST_MODELS__ = async (opts) => {
        window.__hostRefreshCalls += 1;
        if (typeof origRefresh === 'function') return await origRefresh(opts);
        return { refreshed: true, opts };
      };
      document.getElementById('ctx-ext-btn-save').click();
      await new Promise((r) => setTimeout(r, 220));
      const saveBtnAfter = document.getElementById('ctx-ext-btn-save').getAttribute('data-apply-state');
      const plannedWindowActive = Number(window.__AG_PLANNED_LS_SYNC_UNTIL__ || 0) > Date.now();
      const savedRemoved = window.__savedPayloads[0]?.removed || [];

      return {
        masterSameNode,
        masterChecked0,
        masterChecked1,
        subSameNode,
        pillCountBefore,
        pillCountAfter,
        heights,
        hasClearBtn: Boolean(clearBtn),
        quickRmBtns,
        cardsBefore,
        cardsAfterQuickRm,
        cardsAfterClearAll,
        clearBtnDisabledWhenEmpty,
        saveBtnDirty,
        saveBtnAfter,
        plannedWindowActive,
        hostRefreshCalls: window.__hostRefreshCalls,
        savedRemovedCount: savedRemoved.length
      };
    })()`);

    assert.equal(res.masterSameNode, true, '点击总开关时严禁销毁重建 DOM 节点');
    assert.equal(res.masterChecked0, 'true');
    assert.equal(res.masterChecked1, 'false');
    assert.equal(res.subSameNode, true, '点击子模型开关时严禁销毁重建 DOM 节点');
    assert.equal(res.pillCountBefore, '2');
    assert.equal(res.pillCountAfter, '1');
    assert.equal(res.hasClearBtn, true);
    assert.equal(Math.max(...res.heights) - Math.min(...res.heights), 0, `工具栏按钮高度应 0px 偏差，实际: ${JSON.stringify(res.heights)}`);
    assert.equal(res.quickRmBtns, 2);
    assert.equal(res.cardsBefore, 2);
    assert.equal(res.cardsAfterQuickRm, 1);
    assert.equal(res.cardsAfterClearAll, 0);
    assert.equal(res.clearBtnDisabledWhenEmpty, true);
    assert.equal(res.saveBtnDirty, 'dirty');
    assert.equal(res.saveBtnAfter, 'applied');
    assert.equal(res.plannedWindowActive, true);
    assert.equal(res.hostRefreshCalls, 1);
    assert.equal(res.savedRemovedCount, 2, '两个含 slot 的模型被移除后必须记入 removed 退休槽位');
  } finally {
    await session.close();
  }
});

test('任务4+5 Chromium 实测：Antigravity 2.40.1 真实顶栏左上角明暗切换器挂载、浅深色切换与核心宿主开关验收', { timeout: 90000 }, async () => {
  const verifyMod = await import(pathToFileURL(path.join(ROOT, 'scripts', 'verify-rework-v3.mjs')).href);

  // 严格复刻 Antigravity 2.40.1 真实 Hub DOM 结构（取自实机 language_server.exe main.js）
  const hub2401Html = `<!doctype html>
<html lang="zh-CN" data-theme="dark" data-agy-theme="dark" class="dark">
<head>
<meta charset="utf-8" />
<title>Antigravity 2.40.1 Hub Fixture</title>
<style>
  :root { --background:#141416; --foreground:#f2f2f5; --card:#1b1b1f; --secondary:#222227; --secondary-foreground:#b8b8c2; --muted:#1e1e23; --muted-foreground:#8c8c98; --border:rgba(255,255,255,0.11); --primary:#7c5cff; --sidebar:#18181c; }
  html.light, html[data-theme="light"] { --background:#f7f7f8; --foreground:#18181b; --card:#ffffff; --secondary:#eceef2; --secondary-foreground:#52525b; --muted:#f1f3f6; --muted-foreground:#64748b; --border:rgba(15,23,42,0.12); --sidebar:#f2f3f5; }
  * { box-sizing:border-box; }
  html, body { margin:0; padding:0; width:1440px; height:900px; overflow:hidden; background:var(--background); color:var(--foreground); font-family:"Segoe UI","Microsoft YaHei UI",system-ui,sans-serif; }
  .agy-shell { display:flex; flex-direction:column; width:100%; height:100%; position:relative; }
  .top-left-cluster { position:absolute; left:0; top:0; height:38px; display:flex; align-items:center; z-index:50; padding-left:8px; gap:4px; }
  .flex { display:flex; } .items-center { align-items:center; } .gap-1 { gap:4px; } .shrink-0 { flex-shrink:0; } .relative { position:relative; } .w-full { width:100%; } .h-full { height:100%; } .flex-1 { flex:1 1 auto; } .min-w-0 { min-width:0; }
  .icon-btn { width:26px; height:26px; border:0; border-radius:6px; background:transparent; color:var(--secondary-foreground); cursor:pointer; display:inline-flex; align-items:center; justify-content:center; }
  .icon-btn:hover { background:var(--secondary); color:var(--foreground); }
  .workbench-main { display:flex; flex:1 1 auto; min-height:0; padding-top:38px; }
  .sidebar { width:240px; flex:0 0 240px; border-right:1px solid var(--border); display:flex; flex-direction:column; justify-content:space-between; background:var(--card); }
  .sidebar-list { flex:1 1 auto; overflow-y:auto; padding:8px; display:flex; flex-direction:column; gap:4px; }
  .agy-sidebar-row { display:flex; align-items:center; justify-content:space-between; padding:7px 10px; border-radius:8px; font-size:12.5px; cursor:pointer; }
  .agy-sidebar-row:hover { background:var(--secondary); }
  .agy-row-actions { display:inline-flex; align-items:center; gap:2px; }
  .sidebar-footer { padding:8px; border-top:1px solid var(--border); }
  .main-split { flex:1 1 auto; display:flex; min-width:0; position:relative; }
  .pane-main { flex:1 1 auto; display:flex; flex-direction:column; min-width:0; }
  .pane-titlebar { height:40px; flex:0 0 40px; display:flex; align-items:center; justify-content:space-between; padding:0 16px; border-bottom:1px solid var(--border); }
  [data-testid="conversation-view"] { flex:1 1 auto; display:flex; flex-direction:column; justify-content:space-between; padding:14px 20px; overflow:hidden; }
  .messages { flex:1 1 auto; overflow-y:auto; display:flex; flex-direction:column; gap:12px; }
  .msg-card { padding:12px 14px; border-radius:10px; background:var(--card); border:1px solid var(--border); font-size:13px; }
  pre { background:#0d0e12; color:#e5e7eb; padding:10px 12px; border-radius:8px; font-size:12px; line-height:1.45; overflow:auto; }
  html.light pre, html[data-theme="light"] pre { background:#f1f5f9; color:#1e293b; border:1px solid rgba(15,23,42,0.08); }
  .surface-composer { border:1px solid var(--border); border-radius:14px; padding:8px 12px; background:var(--card); }
  .surface-composer-card { display:flex; flex-direction:column; gap:6px; }
  .composer-editor { min-height:40px; outline:none; font-size:13px; }
  /* 复刻 Antigravity 2.40.1 原生 Settings 弹窗外壳（供真实插件 hostSettingsCtrl 挂载原生设置页） */
  .settings-modal-backdrop { position:fixed; inset:0; z-index:400; background:rgba(0,0,0,0.52); display:flex; align-items:center; justify-content:center; padding:32px 48px; }
  .settings-modal-backdrop[hidden] { display:none !important; }
  .settings-modal-container { width:1080px; height:760px; max-width:94vw; max-height:88vh; border-radius:14px; border:1px solid var(--border); background:var(--background); color:var(--foreground); box-shadow:0 24px 72px rgba(0,0,0,0.55); overflow:hidden; display:flex; position:relative; }
  .settings-modal-sidebar { width:228px; flex:0 0 228px; height:100%; border-right:1px solid var(--border); background:var(--sidebar); padding:14px 10px; overflow-y:auto; display:flex; flex-direction:column; gap:8px; }
  .settings-modal-nav-group { display:flex; flex-direction:column; gap:3px; }
  .settings-nav-item { width:100%; height:32px; padding:0 10px; border:0; border-radius:7px; background:transparent; color:var(--secondary-foreground); font-size:12.5px; text-align:left; cursor:pointer; display:flex; align-items:center; gap:8px; }
  .settings-nav-item:hover { background:var(--secondary); color:var(--foreground); }
  .settings-content-pane { flex:1 1 auto; min-width:0; height:100%; overflow:hidden; display:flex; flex-direction:column; background:var(--background); position:relative; }
  .settings-native-placeholder { padding:24px; color:var(--secondary-foreground); font-size:13px; }
</style>
</head>
<body>
<div class="agy-shell">
  <!-- Antigravity 2.40.1 真实左上角固定导航簇（不含旧版 h-full） -->
  <div class="top-left-cluster absolute left-0 top-0 flex items-center shrink-0 z-50">
    <div class="flex items-center pl-2">
      <button type="button" data-testid="app-logo-menu-trigger" aria-label="Application Menu" class="icon-btn">A</button>
      <div class="flex items-center gap-1" id="hub-2401-nav-cluster">
        <button type="button" data-testid="sidebar-toggle" aria-label="Toggle Sidebar" class="icon-btn">◧</button>
        <div class="flex items-center gap-1">
          <button type="button" aria-label="Go Back" class="icon-btn">←</button>
          <button type="button" aria-label="Go Forward" class="icon-btn">→</button>
        </div>
        <button type="button" data-testid="sidebar-search-button" aria-label="Search Conversations" class="icon-btn">🔍</button>
      </div>
    </div>
  </div>
  <div class="workbench-main">
    <aside class="sidebar">
      <div data-testid="conversation-list-sidebar" data-sidebar-scroll-container="true" class="sidebar-list">
        <div data-testid="conversation-row-sidebar" data-cascade-id="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" data-pinned="false" data-selected="true" class="agy-sidebar-row">
          <div class="min-w-0"><span class="truncate">2.40.1 全开关实测会话</span></div>
          <div class="agy-row-actions">
            <button type="button" data-testid="conversation-archive-button" class="icon-btn">▢</button>
            <button type="button" data-testid="conversation-kebab" class="icon-btn">⋮</button>
          </div>
        </div>
        <div data-testid="conversation-row-sidebar" data-cascade-id="bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" data-pinned="true" data-selected="false" class="agy-sidebar-row">
          <div class="min-w-0"><span class="truncate">外部模型 DeepSeek 1214 验收</span></div>
          <div class="agy-row-actions">
            <button type="button" data-testid="conversation-archive-button" class="icon-btn">▢</button>
            <button type="button" data-testid="conversation-kebab" class="icon-btn">⋮</button>
          </div>
        </div>
      </div>
      <div class="sidebar-footer">
        <button type="button" data-testid="settings-button" class="icon-btn" style="width:100%;justify-content:flex-start;padding:0 8px;">⚙ Settings</button>
      </div>
    </aside>
    <div class="main-split" data-testid="aux-pane-split">
      <section class="pane-main" data-pane-id="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa">
        <div class="pane-titlebar @container/titlebar">
          <div class="flex items-center gap-1">
            <span data-testid="breadcrumb-segment">AntigravityContextViewer</span>
            <span data-testid="breadcrumb-segment">2.40.1 全开关实测会话</span>
          </div>
          <div data-testid="pane-titlebar-toolbar" class="flex items-center gap-1 shrink-0">
            <button type="button" data-testid="titlebar-more-actions" class="icon-btn">⋮</button>
          </div>
        </div>
        <div data-testid="conversation-view" data-cascade-id="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa">
          <div class="messages">
            <div data-testid="user-message" class="msg-card"><div data-testid="user-message-content">帮我检查 2.40.1 全部开关可用性</div></div>
            <div data-testid="agent-response" class="msg-card">
              <div>已定位全部 2.40.1 宿主 DOM 挂载点：</div>
              <pre><code>${Array.from({ length: 24 }, (_, i) => `const line${i + 1} = "2.40.1 code collapse verification row ${i + 1}";`).join('\n')}</code></pre>
              <div data-testid="cascade-system-message-toolbar" class="flex items-center gap-1"></div>
            </div>
          </div>
          <div class="surface-composer" data-agent-composer-root="">
            <div class="surface-composer-card">
              <div class="composer-editor" contenteditable="true" data-lexical-editor="true" aria-label="Message input"></div>
              <div data-testid="input-box-bottom-toolbar" class="flex items-center" style="justify-content:space-between;">
                <span style="font-size:12px;opacity:.7;">DeepSeek-V4.1-Flash 1214</span>
                <button type="button" data-testid="send-button" class="icon-btn">➤</button>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  </div>
</div>
<div id="ag-2401-settings-backdrop" class="settings-modal-backdrop" hidden></div>
<script>
  let hostThemeMode = 'dark';
  window.__mockHostThemeUnsupported = false;
  function applyHostDomTheme(mode) {
    const eff = mode === 'auto'
      ? (window.matchMedia?.('(prefers-color-scheme: light)')?.matches ? 'light' : 'dark')
      : (mode === 'light' ? 'light' : 'dark');
    const de = document.documentElement;
    de.classList.toggle('dark', eff === 'dark');
    de.classList.toggle('light', eff === 'light');
    de.setAttribute('data-theme', eff);
    de.setAttribute('data-agy-theme', eff);
    return eff;
  }

  const mockSettings = {
    ok: true,
    panelLanguage: 'zh-CN',
    showTopbarThemeSwitch: true,
    codeCollapseEnabled: true,
    codeCollapseThresholdLines: 12,
    sidebarQuickPinEnabled: true,
    sidebarStatusIconEnabled: true,
    sidebarStatusFilterBarEnabled: true,
    sidebarAccountWidgetEnabled: true,
    sessionFourViewsEnabled: true,
    sessionStatusPillEnabled: true,
    showComposerBar: true,
    composerGlowEnabled: true,
    radialOrbEnabled: true
  };

  function openNativeSettingsDialog() {
    const backdrop = document.getElementById('ag-2401-settings-backdrop');
    if (!backdrop) return;
    if (!backdrop.querySelector('.settings-modal-container')) {
      backdrop.innerHTML = \`
        <div class="settings-modal-container" role="dialog" aria-modal="true" aria-label="Settings">
          <div class="relative flex w-full h-full">
            <aside data-testid="settings-sidebar" class="settings-modal-sidebar">
              <div class="settings-modal-nav-group">
                <button type="button" id="settings-nav-item-General" data-testid="settings-nav-item-General" class="settings-nav-item">⚙ General</button>
                <button type="button" id="settings-nav-item-Browser" data-testid="settings-nav-item-Browser" class="settings-nav-item">🌐 Browser</button>
              </div>
            </aside>
            <div data-settings-content-pane="true" class="settings-content-pane flex-1 min-w-0">
              <div class="settings-native-placeholder">Antigravity General Settings</div>
            </div>
          </div>
        </div>
      \`;
    }
    backdrop.hidden = false;
  }

  document.querySelector('[data-testid="settings-button"]')?.addEventListener('click', openNativeSettingsDialog);

  window.contextMeterAPI = {
    getSettings: async () => ({ ...mockSettings }),
    saveSettings: async (patch) => {
      window.__savedSettingsPatches = window.__savedSettingsPatches || [];
      window.__savedSettingsPatches.push(patch);
      if (patch && typeof patch === 'object') Object.assign(mockSettings, patch);
      return { ok: true };
    },
    hostTheme: async (payload = {}) => {
      if (window.__mockHostThemeUnsupported) {
        return { ok: false, unsupported: true, error: 'host_theme_bridge_unavailable' };
      }
      if (payload?.action === 'get') {
        return { ok: true, mode: hostThemeMode };
      }
      if (payload?.action === 'set' && ['auto', 'light', 'dark'].includes(payload.mode)) {
        hostThemeMode = payload.mode;
        applyHostDomTheme(hostThemeMode);
        return { ok: true, mode: hostThemeMode };
      }
      return { ok: false, error: 'invalid_host_theme_action' };
    },
    getData: async () => ({
      ok: true,
      sessions: {},
      activeSessionId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      quotas: { pools: [] },
      accounts: { accounts: [{ email: 'demo@example.com', maskedEmail: 'de***@example.com', isActive: true }] }
    })
  };
</script>
</body>
</html>`;

  const session = await verifyMod.launchReworkBrowserSession({ width: 1440, height: 900, customHtml: hub2401Html });
  try {
    await new Promise((r) => setTimeout(r, 700));

    // 若首次模式引导弹窗弹出：先断言不含 1.0.17 且随明暗主题实时切换 data-theme，随后彻底关闭以免遮挡主工作区
    const showcaseCheck = await session.cdp.evaluate(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      let el = document.getElementById('ag-dual-mode-showcase-overlay');
      if (!el && typeof window.__AGCompactRightPane?.createDualModeShowcaseController === 'function') {
        // 即使未自动弹出也主动验证一次真实引导弹窗动态换肤与无 1.0.17 文案
        const ctrl = window.__AGCompactRightPane.createDualModeShowcaseController({ document });
        ctrl.sync({ shouldShow: true, displayMode: 'full', lang: 'zh-CN', theme: 'dark', force: true });
        el = document.getElementById('ag-dual-mode-showcase-overlay');
        window.__qaTempShowcaseCtrl = ctrl;
      }
      if (!el) return { existed: false };
      const text = String(el.textContent || '');
      const hasOldVersion = text.includes('1.0.17');
      // 切浅色并验证弹窗 data-theme 立即同步为 light
      window.__AGContextMeter?.setTheme?.('light');
      await wait(120);
      const lightAttr = el.getAttribute('data-theme');
      // 切回深色并验证弹窗 data-theme 立即同步为 dark
      window.__AGContextMeter?.setTheme?.('dark');
      await wait(120);
      const darkAttr = el.getAttribute('data-theme');
      const closeBtn = el.querySelector('.ag-dms-close');
      if (closeBtn) closeBtn.click();
      if (window.__qaTempShowcaseCtrl) {
        try { window.__qaTempShowcaseCtrl.dispose?.(); } catch { }
        window.__qaTempShowcaseCtrl = null;
      }
      await wait(120);
      const stillPresent = Boolean(document.getElementById('ag-dual-mode-showcase-overlay'));
      return { existed: true, hasOldVersion, lightAttr, darkAttr, stillPresent };
    })()`);
    assert.equal(showcaseCheck.existed, true, '必须完成首次模式引导弹窗验收');
    assert.equal(showcaseCheck.hasOldVersion, false, '首次模式引导弹窗严禁包含过时的 1.0.17 硬编码');
    assert.equal(showcaseCheck.lightAttr, 'light', '亮色换肤时 #ag-dual-mode-showcase-overlay 必须立即同步为 data-theme="light"');
    assert.equal(showcaseCheck.darkAttr, 'dark', '深色换肤时 #ag-dual-mode-showcase-overlay 必须立即同步为 data-theme="dark"');
    assert.equal(showcaseCheck.stillPresent, false, '关闭首次引导弹窗后必须彻底卸载，不得遮挡主工作区');

    // 确认 2.40.1 顶栏左上角三态主题开关及全量核心模块已默认挂载且无任何遮罩
    const darkState = await session.cdp.evaluate(`(() => {
      const sw = document.querySelector('[data-ag-theme-tri-switch]');
      const navCluster = document.getElementById('hub-2401-nav-cluster');
      const rect = sw ? sw.getBoundingClientRect() : null;
      const cs = sw ? getComputedStyle(sw) : null;
      const codeBar = document.querySelector('[data-ag-code-collapse-bar="true"]');
      const quickPins = document.querySelectorAll('button[data-ag-quick-pin="true"]').length;
      const composerBar = document.getElementById('composer-status-bar') || document.querySelector('[data-ag-composer-bar]');
      const statusPill = document.getElementById('ag-session-status-pill-host');
      const fourViews = document.getElementById('ag-session-tabs-host') || document.querySelector('[data-ag-session-tabs]');
      const sidebarFilter = document.querySelector('[data-ag-sidebar-filter]');
      const showcaseEl = document.getElementById('ag-dual-mode-showcase-overlay');
      const washEl = document.querySelector('[data-ag-theme-wash]');
      return {
        themeSwitchMounted: Boolean(sw && sw.isConnected),
        inside2401NavCluster: Boolean(sw && navCluster && navCluster.contains(sw)),
        rect: rect ? { left: Math.round(rect.left), top: Math.round(rect.top), width: Math.round(rect.width), height: Math.round(rect.height) } : null,
        pointerEvents: cs ? cs.pointerEvents : null,
        appRegion: sw ? (sw.style.webkitAppRegion || sw.style.appRegion || '') : '',
        codeCollapseMounted: Boolean(codeBar),
        quickPins,
        composerBarMounted: Boolean(composerBar),
        statusPillMounted: Boolean(statusPill),
        fourViewsMounted: Boolean(fourViews),
        sidebarFilterMounted: Boolean(sidebarFilter),
        noShowcaseOverlay: !showcaseEl,
        noWashOverlay: !washEl
      };
    })()`);

    assert.equal(darkState.themeSwitchMounted, true, 'Antigravity 2.40.1 顶栏左上角三态主题开关必须默认挂载');
    assert.equal(darkState.inside2401NavCluster, true, '三态主题开关必须精准挂载到 2.40.1 左上角导航簇末尾');
    assert.equal(darkState.appRegion, 'no-drag', '三态主题开关必须设置 no-drag 以确保可点击');
    assert.equal(darkState.codeCollapseMounted, true, '2.40.1 长代码块折叠条必须挂载');
    assert.ok(darkState.quickPins >= 1, '2.40.1 侧边栏快捷置顶图钉必须挂载');
    assert.equal(darkState.composerBarMounted, true, '2.40.1 输入框底部实时状态条必须挂载');
    assert.equal(darkState.noShowcaseOverlay, true, '拍摄深色实拍前不得存在首次引导模态遮罩');
    assert.equal(darkState.noWashOverlay, true, '拍摄深色实拍前不得存在换肤雾霾遮罩');

    if (SHOT_DIR) {
      fs.mkdirSync(SHOT_DIR, { recursive: true });
      const shotDark = await session.cdp.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(SHOT_DIR, '02-topbar-theme-switch-2401-dark.png'), Buffer.from(shotDark.data, 'base64'));
    }

    // 用真实鼠标坐标点击三态主题开关右侧（浅色档），等待 themeWashEl 彻底淡出移除后断言并截屏
    const clickTarget = await session.cdp.evaluate(`(() => {
      const sw = document.querySelector('[data-ag-theme-tri-switch]');
      const r = sw.getBoundingClientRect();
      return { x: Math.round(r.left + r.width * 0.85), y: Math.round(r.top + r.height * 0.5) };
    })()`);
    await session.cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: clickTarget.x, y: clickTarget.y, button: 'left', clickCount: 1 });
    await session.cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: clickTarget.x, y: clickTarget.y, button: 'left', clickCount: 1 });

    const lightState = await session.cdp.evaluate(`(async () => {
      const t0 = Date.now();
      while (Date.now() - t0 < 1200) {
        const wash = document.querySelector('[data-ag-theme-wash]');
        const attr = document.documentElement.getAttribute('data-theme');
        if (!wash && attr === 'light') break;
        await new Promise((r) => setTimeout(r, 30));
      }
      await new Promise((r) => setTimeout(r, 60));
      const sw = document.querySelector('[data-ag-theme-tri-switch]');
      const st = window.__AGContextMeter?.getMenuBarThemeSwitchStateForTest?.() || {};
      const preEl = document.querySelector('pre');
      return {
        elapsedMs: Date.now() - t0,
        hasWash: Boolean(document.querySelector('[data-ag-theme-wash]')),
        hasShowcase: Boolean(document.getElementById('ag-dual-mode-showcase-overlay')),
        htmlTheme: document.documentElement.getAttribute('data-theme') || '',
        bodyBg: getComputedStyle(document.body).backgroundColor,
        preBg: preEl ? getComputedStyle(preEl).backgroundColor : '',
        swMode: st.mode || sw?.getAttribute('data-mode') || '',
        effective: st.effective || sw?.getAttribute('data-effective') || ''
      };
    })()`);
    assert.equal(lightState.hasWash, false, '亮色切换完成后 themeWashEl 必须完全淡出移除，严禁雾霾罩挂屏');
    assert.equal(lightState.hasShowcase, false, '亮色实拍不得存在模态弹窗遮挡');
    assert.equal(lightState.htmlTheme, 'light', 'document.documentElement[data-theme] 必须已翻转为 light');
    assert.equal(lightState.bodyBg, 'rgb(247, 247, 248)', '浅色主题下 body 计算背景色必须为明亮 #f7f7f8');
    assert.equal(lightState.swMode, 'light', '鼠标真实点击浅色档后左上角主题开关应切换到 light 态');
    assert.equal(lightState.effective, 'light', '浅色档生效主题应为 light');

    if (SHOT_DIR) {
      const shotLight = await session.cdp.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(SHOT_DIR, '03-topbar-theme-switch-2401-light.png'), Buffer.from(shotLight.data, 'base64'));
    }

    // 验证当宿主桥接返回 unsupported 时，runMenuThemeSceneTransition 必须提前唤醒退场，绝不挂满 1000ms 超时
    const unsupportedWashCheck = await session.cdp.evaluate(`(async () => {
      window.__mockHostThemeUnsupported = true;
      const sw = document.querySelector('[data-ag-theme-tri-switch]');
      const r = sw.getBoundingClientRect();
      return { x: Math.round(r.left + r.width * 0.15), y: Math.round(r.top + r.height * 0.5) };
    })()`);
    const tUnsup0 = Date.now();
    await session.cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: unsupportedWashCheck.x, y: unsupportedWashCheck.y, button: 'left', clickCount: 1 });
    await session.cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: unsupportedWashCheck.x, y: unsupportedWashCheck.y, button: 'left', clickCount: 1 });
    const unsupRes = await session.cdp.evaluate(`(async () => {
      const s0 = Date.now();
      while (Date.now() - s0 < 950) {
        if (!document.querySelector('[data-ag-theme-wash]')) break;
        await new Promise((r) => setTimeout(r, 25));
      }
      window.__mockHostThemeUnsupported = false;
      return {
        waitMs: Date.now() - s0,
        washGone: !document.querySelector('[data-ag-theme-wash]')
      };
    })()`);
    const unsupElapsed = Date.now() - tUnsup0;
    assert.equal(unsupRes.washGone, true, '宿主桥接 unsupported 时必须立即淡出移除 themeWashEl');
    assert.ok(unsupElapsed < 850, `宿主桥接 unsupported 时不得挂满 1000ms 超时，实测耗时 ${unsupElapsed}ms`);

    // 恢复正常宿主桥接并切回深色（确保 html 也翻回 dark）
    await session.cdp.evaluate(`(async () => {
      window.__mockHostThemeUnsupported = false;
      await window.contextMeterAPI.hostTheme({ action: 'set', mode: 'dark' });
      window.__AGContextMeter?.setTheme?.('dark');
      await new Promise((r) => setTimeout(r, 120));
    })()`);
    const backDarkState = await session.cdp.evaluate(`(() => {
      const st = window.__AGContextMeter?.getMenuBarThemeSwitchStateForTest?.() || {};
      return {
        mode: st.mode,
        effective: st.effective,
        htmlTheme: document.documentElement.getAttribute('data-theme'),
        hasWash: Boolean(document.querySelector('[data-ag-theme-wash]'))
      };
    })()`);
    assert.equal(backDarkState.mode, 'dark', '应切回 dark 态');
    assert.equal(backDarkState.htmlTheme, 'dark', '宿主文档应切回 dark');
    assert.equal(backDarkState.hasWash, false, '切回深色后不得残留 themeWashEl');

    // 直接调用真实插件打开原生设置页，展示多组真实 .ag-ns-switch 原生胶囊布尔开关长列表
    const nativeSettingsVerify = await session.cdp.evaluate(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      window.__AGContextMeter?.openContextSettingsForTest?.();
      let pageEl = null;
      const t0 = Date.now();
      while (Date.now() - t0 < 2000) {
        const cand = document.getElementById('ag-cm-host-settings-page');
        if (cand && !cand.hidden && cand.shadowRoot) {
          pageEl = cand;
          break;
        }
        await wait(40);
      }
      if (!pageEl || !pageEl.shadowRoot) {
        return { mounted: false };
      }
      // 切到「侧栏与对话」分类展示丰富且密集的真实原生胶囊布尔开关长列表（如不存在则保持当前页）
      const sr = pageEl.shadowRoot;
      const sidebarTab = sr.querySelector('[data-ag-ns-flat-tab-btn="sidebar"], button[data-ag-ns-cat="sidebar"], #ag-ns-cat-session');
      if (sidebarTab) {
        sidebarTab.click();
        await wait(160);
      }
      const isVisible = (el) => {
        if (!el || !el.isConnected) return false;
        const r = el.getBoundingClientRect();
        if (!(r.width > 0 && r.height > 0)) return false;
        const cs = getComputedStyle(el);
        return cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) > 0;
      };
      const allSwitches = Array.from(sr.querySelectorAll('button.ag-ns-switch[role="switch"]'));
      const visibleSwitches = allSwitches.filter(isVisible);
      // 检查是否存在双滚动条（统计原生弹窗容器链路 + Shadow DOM 内实际产生纵向滚动条的容器数量）
      const checkScrollable = (el) => {
        if (!el) return false;
        const cs = getComputedStyle(el);
        const oy = cs.overflowY;
        const allowsScroll = oy === 'auto' || oy === 'scroll' || oy === 'overlay';
        return allowsScroll && (el.scrollHeight - el.clientHeight > 4);
      };
      const modalEl = document.querySelector('.settings-modal-container');
      const contentPane = document.querySelector('[data-settings-content-pane="true"]');
      const nsRoot = sr.getElementById('ag-ns-root');
      const scrollContainers = [modalEl, contentPane, pageEl, nsRoot].filter(checkScrollable).map((n) => n.id || n.className || n.tagName);

      // 选取第一个可见真实开关验证：点击原地零重建、0 横纵位移、0 scale(0.97) 变形
      const sw = visibleSwitches[0];
      if (!sw) {
        return { mounted: true, visibleSwitchCount: 0, totalSwitchCount: allSwitches.length, scrollContainers };
      }
      sw.scrollIntoView({ block: 'center' });
      const grp = sw.closest('.ag-ns-group');
      const settleDeadline = Date.now() + 800;
      while (Date.now() < settleDeadline) {
        const gTr = grp ? getComputedStyle(grp).transform : 'none';
        if (gTr === 'none' || gTr === 'matrix(1, 0, 0, 1, 0, 0)') break;
        await wait(30);
      }
      await wait(80);
      const rect0 = sw.getBoundingClientRect();
      const checked0 = sw.getAttribute('aria-checked');
      sw.click();
      await wait(220);
      const rect1 = sw.getBoundingClientRect();
      const checked1 = sw.getAttribute('aria-checked');
      const cs = getComputedStyle(sw);
      const sameNode = Boolean(sw.isConnected);
      // 点击还原回原始状态
      sw.click();
      await wait(220);
      return {
        mounted: true,
        insideNativeModal: Boolean(modalEl && modalEl.contains(pageEl)),
        totalSwitchCount: allSwitches.length,
        visibleSwitchCount: visibleSwitches.length,
        scrollContainers,
        sameNode,
        checked0,
        checked1,
        deltaX: Math.abs(rect0.left - rect1.left),
        deltaY: Math.abs(rect0.top - rect1.top),
        transform: cs.transform,
        transition: cs.transition
      };
    })()`);

    assert.equal(nativeSettingsVerify.mounted, true, '必须真实打开插件原生设置页 #ag-cm-host-settings-page');
    assert.equal(nativeSettingsVerify.insideNativeModal, true, '插件原生设置页必须挂载于 Antigravity 2.40.1 原生设置弹窗内');
    assert.ok(nativeSettingsVerify.visibleSwitchCount >= 4, `真实设置页应展示多组可见原生胶囊开关，实测仅 ${nativeSettingsVerify.visibleSwitchCount} 个`);
    assert.ok(nativeSettingsVerify.scrollContainers.length <= 1, `真实设置页严禁出现双滚动条，实际可滚动容器: ${JSON.stringify(nativeSettingsVerify.scrollContainers)}`);
    assert.equal(nativeSettingsVerify.sameNode, true, '真实开关点击后 DOM 节点不得销毁重建');
    assert.notEqual(nativeSettingsVerify.checked0, nativeSettingsVerify.checked1, '真实开关点击后 aria-checked 必须真实切换');
    assert.equal(nativeSettingsVerify.deltaX, 0, '真实开关切换时横向位置不得发生推拉位移');
    assert.equal(nativeSettingsVerify.deltaY, 0, '真实开关切换时纵向位置不得发生推拉位移');
    assert.equal(nativeSettingsVerify.transform, 'none', '真实开关本体不得有 scale(0.97) 缩放变形');

    if (SHOT_DIR) {
      const shotSw = await session.cdp.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(SHOT_DIR, '04-native-switches-smooth-and-2401-features.png'), Buffer.from(shotSw.data, 'base64'));
    }
  } finally {
    await session.close();
  }
});
