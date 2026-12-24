'use strict';

/**
 * 设置页全量交互合理性专项测试
 * 覆盖：
 * 1. 压缩与内核：顶部无重复压缩进度卡片、Auto 智能审批护栏状态与禁用联动、回答规则无重复数字前缀、
 *    应用并重启语言服务与旁置立即重启语言服务按钮、自动压缩阈值内嵌 % 单位、免 TUN 待重启客户端按钮、安装路径自动探测态置灰
 * 2. 面板与顶栏 & 侧栏与对话：合并右上角用量呈现单一控件、全量父子从属置灰联动
 * 3. 视觉与预测：打字预测光效与动态光学背景关闭默认折叠/开启自动展开、保留迎接界面彩色 Logo 常驻独立可点、搜索直达自动展开
 * 4. 语言与关于 & 账号与额度 & 模型设置：当前已生效客户端语言置灰、移除重复 autoSwitchTarget 下拉框、阈值 % 单位、保存脏检测与待重启按钮
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const CONTEXT_UI_SRC = fs.readFileSync(path.join(ROOT, 'src/renderer/context-settings-ui.js'), 'utf8');
const TYPING_FX_SRC = fs.readFileSync(path.join(ROOT, 'src/renderer/typing-prediction-fx.js'), 'utf8');
const DYNAMIC_BG_SRC = fs.readFileSync(path.join(ROOT, 'src/renderer/dynamic-bg.js'), 'utf8');
const TEMPLATE_SRC = fs.readFileSync(path.join(ROOT, 'src/renderer/template.html'), 'utf8');
const MAIN_SRC = fs.readFileSync(path.join(ROOT, 'src/renderer/main.js'), 'utf8');
const HOST_SETTINGS_SRC = fs.readFileSync(path.join(ROOT, 'src/renderer/host-settings.js'), 'utf8');

test('5.1 压缩与内核：去重复卡片、无双重数字前缀、补齐 AutoGuard 同步与一键重启语言服务闭环', () => {
  assert.equal(CONTEXT_UI_SRC.includes('id="ag-ns-sec-compact-progress-inline"'), false, '顶部重复的压缩进度跳转空卡必须已移除');
  assert.match(CONTEXT_UI_SRC, /id="ag-ns-btn-open-compact-progress"[^>]*data-i18n="ns\.flat\.openCompactProgress"/, '压缩恢复卡查看进度按钮必须统一为查看实时进度');
  assert.match(CONTEXT_UI_SRC, /id="ag-ns-inp-autoCompactThreshold"[\s\S]{0,200}<span class="ag-ns-unit-suffix"[^>]*>%<\/span>/, '自动压缩阈值输入框必须带内嵌 % 单位后缀');
  assert.equal(/data-val="0">0 · <span/.test(CONTEXT_UI_SRC), false, '回答与工具使用规则严禁再硬编码 0 · 双重前缀');
  assert.equal(/data-val="4">4 · <span/.test(CONTEXT_UI_SRC), false, '回答与工具使用规则严禁再硬编码 4 · 双重前缀');
  assert.match(CONTEXT_UI_SRC, /id="ag-ns-btn-enhance-restart-ls"[^>]*data-ag-ns-action="restartLanguageServer"/, '回答规则徽章旁必须提供立即重启语言服务按钮');
  assert.match(CONTEXT_UI_SRC, /id="ag-ns-btn-enhance-apply"[^>]*data-i18n="enhance\.btn\.applyAndRestartLs"/, '回答规则主按钮必须升级为应用并重启语言服务');
  assert.match(CONTEXT_UI_SRC, /id="ag-ns-btn-proxy-restart-client"[^>]*data-ag-ns-action="restartHost"/, '免 TUN 代理待重启态必须提供一键立即重启客户端按钮');
  assert.match(CONTEXT_UI_SRC, /var agBadge = byId\(root, 'ag-ns-autoguard-badge'\);[\s\S]{0,2000}var enhBadge = byId\(root, 'ag-ns-enhance-badge'\);/, 'renderContextSettingsUI 必须完整更新 AutoGuard 徽章与启停卸载按钮');
  assert.match(MAIN_SRC, /activeSub === 'kernel'/, '切入扁平 Tab kernel 必须主动刷新 enhance/rehydrate/autoguard/proxy 状态');
  assert.match(MAIN_SRC, /if \(key === 'enhanceChineseTitle'\) \{\s*enhanceTitleDraft = Boolean\(value\);\s*enhanceTitleDirty = true;/, '拨动自动生成中文会话标题开关必须仅更新草稿并点亮应用按钮，禁止绕过应用按钮直接改写二进制并重启语言服务');
  assert.doesNotMatch(MAIN_SRC, /if \(key === 'enhanceChineseTitle'\) \{[\s\S]{0,420}runEnhanceApplyWithRestart/, '拨动自动生成中文会话标题开关不得直接触发 runEnhanceApplyWithRestart');
  assert.match(MAIN_SRC, /actionName === 'enhanceApply'[\s\S]{0,260}runEnhanceApplyWithRestart/, '点击应用按钮必须一并写入提示词档位与中文会话标题草稿并重启语言服务');
  assert.match(MAIN_SRC, /actionName === 'restartLanguageServer'[\s\S]{0,120}triggerRestartLanguageServerFromSettings/, '必须打通 restartLanguageServer 一键动作闭环');
});

test('5.2 & 5.3 面板与顶栏、侧栏与对话：合并打架双开关与全量父子从属置灰联动', () => {
  assert.equal(CONTEXT_UI_SRC.includes('id="ag-ns-row-main-capsule-enabled"'), false, '冗余冲突的 ag-ns-row-main-capsule-enabled 开关行必须已合并移除');
  assert.match(CONTEXT_UI_SRC, /id="ag-ns-row-topbar-usage-style"/, '右上角用量呈现三态分段器必须保留作为单一控制入口');
  for (const rowId of [
    'ag-ns-row-capsule-metric-font-size',
    'ag-ns-row-session-status-pill-lang',
    'ag-ns-row-aux-coexist-mode',
    'ag-ns-row-aux-layout-shortcut',
    'ag-ns-row-right-pane-native-popover-entry',
    'ag-ns-row-right-pane-show-recent-turns',
    'ag-ns-row-sidebar-status-reserve-space',
    'ag-ns-row-sidebar-status-filter-bar-enabled',
    'ag-ns-row-sidebar-status-remember-filter',
    'ag-ns-row-composerBarAlign',
    'ag-ns-row-footer-contrast',
    'ag-ns-row-autoQuotaRefreshIntervalMin',
    'ag-ns-row-share-button-show-label'
  ]) {
    assert.ok(CONTEXT_UI_SRC.includes(`applySubRowDisabled('${rowId}'`), `renderContextSettingsUI 必须覆盖 ${rowId} 的父子从属置灰联动`);
  }
});

test('5.3 视觉与预测：打字光效与动态背景关闭折叠、开启自动展开、保留彩色 Logo 与搜索直达自动展开', () => {
  assert.match(TYPING_FX_SRC, /id="ag-tfx-toggle-params"[^>]*aria-controls="ag-tfx-params-body"/, '打字光效必须提供紧凑参数折叠按钮');
  assert.match(TYPING_FX_SRC, /id="ag-tfx-params-body" class="ag-tfx-params-body" hidden/, '打字光效子参数默认折叠收起');
  assert.match(TYPING_FX_SRC, /const anyMasterOn = Boolean\(cfg\.enabled \|\| cfg\.predictEnabled\)/, '任一打字光效开关开启时必须自动展开参数');

  assert.match(DYNAMIC_BG_SRC, /id="ag-dbg-row-color-logo" class="ag-ns-row is-switch-row" data-ag-dbg-switch-row="dynamicBgColorLogo">/, '迎接界面彩色 Logo 必须独立常驻可见且不挂 subcontrol 禁用');
  assert.match(DYNAMIC_BG_SRC, /id="ag-dbg-toggle-params"[^>]*aria-controls="ag-dbg-params-body"/, '动态光学背景必须提供紧凑参数折叠按钮');
  assert.match(DYNAMIC_BG_SRC, /id="ag-dbg-params-body" class="ag-dbg-params-body" hidden/, '动态背景关闭时子参数默认折叠收起');
  assert.match(HOST_SETTINGS_SRC, /cur\.id === 'ag-tfx-params-body'[\s\S]{0,1500}cur\.id === 'ag-dbg-params-body'/, '设置搜索跳转命中被折叠的打字光效或动态背景子参数时必须自动展开');
});

test('5.4 语言与关于、账号与额度、模型设置：防误点重启、去重下拉框、% 单位与重启闭环', () => {
  assert.match(CONTEXT_UI_SRC, /var langAlreadyEffective = Boolean\(status\.clientLangAlreadyEffective\)/, '客户端语言按钮必须对比当前生效语言在已生效时置灰');
  assert.equal(CONTEXT_UI_SRC.includes('id="ag-ns-sel-autoSwitchTarget"'), false, '账号页底部与 4 池多选芯片重复的 ag-ns-sel-autoSwitchTarget 下拉框必须移除');
  assert.match(CONTEXT_UI_SRC, /id="ag-ns-inp-autoSwitchThreshold"[\s\S]{0,180}<span class="ag-ns-unit-suffix"[^>]*>%<\/span>/, '账号页自动切号阈值必须内嵌 % 单位后缀');
  assert.match(CONTEXT_UI_SRC, /id="ag-ac-btn-restart-client"[^>]*data-ag-ac-action="restartHost"/, '账号页待重启态必须提供一键立即重启客户端按钮');
  assert.match(CONTEXT_UI_SRC, /var isRuleDirty = rules\.dirty === true;/, '账号页保存规则按钮必须支持无变更置灰显示已保存');
  assert.match(TEMPLATE_SRC, /id="btn-models-restart-ls"[^>]*data-i18n="enhance\.btn\.restartLsNow"/, '模型设置页状态栏必须紧邻提供立即重启语言服务按钮');
  assert.match(TEMPLATE_SRC, /id="btn-unlock-result-restart-ls"[^>]*data-i18n="enhance\.btn\.restartLsNow"/, '模型设置页反馈框必须紧邻提供立即重启语言服务按钮');
});

test('5.5 第2轮终审4项细节回归：自定义安装目录自动探测、免TUN无空心句号/分号、极光限定时长从属置灰、0候选预警去冒号与Token卡零截字', () => {
  const os = require('node:os');
  const { resolveAsarTarget, buildHostInstallPathStatusPayload } = require('../lib/asar-engine');
  const i18nSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/i18n.js'), 'utf8');
  const hostGuardSrc = fs.readFileSync(path.join(ROOT, 'lib', 'host-guard.js'), 'utf8');
  const fspSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/full-session-panel.js'), 'utf8');

  // 1.1a 自定义目录宿主路径自动探测闭环（process.resourcesPath & host-guard-state.json & 默认进入首屏自动刷新）
  assert.match(MAIN_SRC, /activeSub === 'visual'\)\s*\{[\s\S]{0,650}return;\s*\}[\s\S]{0,260}refreshHostInstallPathStatus\(\)/, '首次进入 Context Viewer 默认首屏必须主动刷新宿主安装路径状态');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-r2-hostpath-'));
  try {
    const resDir = path.join(tmpDir, 'CustomApp', 'resources');
    const fakeAsar = path.join(resDir, 'app.asar');
    const stateDir = path.join(tmpDir, 'state');
    fs.mkdirSync(resDir, { recursive: true });
    fs.mkdirSync(stateDir, { recursive: true });
    fs.writeFileSync(fakeAsar, 'dummy', 'utf8');

    const byResources = resolveAsarTarget(null, { stateDir, resourcesPath: resDir, disableSystemProbe: true });
    assert.equal(byResources.ok, true);
    assert.equal(byResources.source, 'electron_host_self');
    assert.equal(byResources.asarPath, fakeAsar);

    const payload = buildHostInstallPathStatusPayload(null, byResources);
    assert.equal(payload.resolved.found, true);
    assert.equal(payload.effectiveAsarPath, fakeAsar);

    fs.writeFileSync(path.join(stateDir, 'host-guard-state.json'), JSON.stringify({ targetPath: fakeAsar, hostDiskVersion: '2.40.0' }), 'utf8');
    const byGuardState = resolveAsarTarget(null, { stateDir, useElectronSelf: false, disableSystemProbe: true });
    assert.equal(byGuardState.ok, true);
    assert.equal(byGuardState.source, 'recorded_guard_state');
    assert.equal(byGuardState.asarPath, fakeAsar);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // 1.1b 免 TUN 状态文案与 host-guard 说明无空心句号。与全角分号；
  for (const key of ['mod.proxy.descActive', 'mod.proxy.descPendingRestart', 'mod.proxy.descPendingOff', 'mod.proxy.descOn', 'mod.proxy.descOff']) {
    const line = i18nSrc.split(/\r?\n/).find((l) => l.includes(`'${key}':`));
    assert.ok(line, `必须存在词条 ${key}`);
    assert.equal(/[。；]/.test(line), false, `免 TUN 文案 ${key} 不得含空心句号或全角分号: ${line}`);
  }
  assert.equal(/安全窗口自动备份新版并恢复已启用插件；/.test(hostGuardSrc), false, 'host-guard note 不得含全角分号');

  // 1.2 动态光学背景：极光限定时长父子从属置灰
  assert.match(DYNAMIC_BG_SRC, /const durSecDisabled = disabledSubs \|\| cfg\.dynamicBgThinkingDurationMode !== 'fixed_seconds';/);
  assert.match(DYNAMIC_BG_SRC, /durSecRow\.classList\?\.toggle\?\.\('is-sub-disabled', durSecDisabled\);/);
  assert.match(DYNAMIC_BG_SRC, /const sliderDisabled = sp\.key === 'dynamicBgThinkingDurationSec' \? durSecDisabled : disabledSubs;/);

  // 1.3 账号与额度：允许切入的候选账号去冒号 + 0 候选预警胶囊
  const candLine = i18nSrc.split(/\r?\n/).find((l) => l.includes("'accounts.candidatesLabel':"));
  assert.ok(candLine, '必须存在 accounts.candidatesLabel');
  assert.equal(/[:：]'\s*[,}]/.test(candLine), false, `accounts.candidatesLabel 末尾不得带冒号: ${candLine}`);
  assert.equal(TEMPLATE_SRC.includes('允许切入的候选账号：'), false, 'template.html 中候选账号标题不得带全角冒号');
  assert.match(CONTEXT_UI_SRC, /id="ag-ac-cand-status-pill" class="ag-ns-pill"/);
  assert.match(CONTEXT_UI_SRC, /candStatusPill\.className = 'ag-ns-pill is-warn';/);

  // 1.4 宽屏双列 Token 与费用卡片防第 4 行截字（v1.0.26 起已进一步上调至 >= 220px）
  const tbMatches = [...fspSrc.matchAll(/\['token-breakdown',\s*(\d+)\]/g)].map((m) => Number(m[1]));
  assert.ok(tbMatches.length >= 2 && tbMatches.every((h) => h >= 220), `M/L 档位 token-breakdown 高度必须 >= 220px 防截字 (actual=${tbMatches.join(',')})`);
  assert.match(fspSrc, /h <= 230 \? 54 : 64|compactTokH \? 42 : 58/, '紧凑高度下 scopeH 必须收紧至 <= 54px 确保 4 行零裁切');
});

test('5.6 设置单滚动条根治、右上角全主题零色差融合、并排 46px 顶栏齐平与 Shadow DOM 细滚动条回归', () => {
  const stylesSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/styles.css'), 'utf8');
  const colorsSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/colors.js'), 'utf8');
  const fspSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/full-session-panel.js'), 'utf8');
  const auxQs = require('../src/renderer/aux-quick-switch.js');

  // 1. 设置弹窗全部 5 个插件页标记 data-native-scrollbar="true" 阻断宿主 overlay-scrollbar 双滚动条，且无冲突 scrollbar-width: thin / scrollbar-gutter: stable
  const nativeSbMatches = HOST_SETTINGS_SRC.match(/setAttribute(?:\?\.)?\('data-native-scrollbar', 'true'\)/g) || [];
  assert.ok(nativeSbMatches.length >= 6, `全部 5 个插件设置页与激活呈现都必须设置 data-native-scrollbar="true"，实际=${nativeSbMatches.length}`);
  assert.equal(/scrollbar-gutter:\s*stable/.test(HOST_SETTINGS_SRC), false, '插件设置页不得使用 scrollbar-gutter: stable 制造外侧空槽');
  assert.equal(/scrollbar-width:\s*thin/.test(HOST_SETTINGS_SRC), false, 'host-settings.js 不得使用与 ::-webkit-scrollbar 冲突的 scrollbar-width: thin');
  assert.equal(/scrollbar-width:\s*thin/.test(CONTEXT_UI_SRC), false, 'context-settings-ui.js 不得使用与 ::-webkit-scrollbar 冲突的 scrollbar-width: thin');
  assert.match(HOST_SETTINGS_SRC, /function markRightPaneAncestorsAndSuppressOverlaySbs\(/, '必须包含动态标记右栏中间层并压平残留右栏 overlay-scrollbar 的清理逻辑');
  assert.match(HOST_SETTINGS_SRC, /data-ag-cm-pane-ancestor/, '必须对 activeSplitRow 与 activeContentPane 之间的中间滚动层做精确标记并在还原时无损移除');

  // 2. 全主题右上角零色差融合、2.40.0 并排三栏完整宿主保留与 46px 顶栏齐平
  assert.match(MAIN_SRC, /html\[data-ag-aux-panel-open="true"\]:not\(\.ag-dynbg-active\)(?::not\(\[data-ag-browser-hole-active="true"\]\))?\s+\.agy-sheet/, '常规深浅色辅助栏开启态必须统一 .agy-sheet 顶栏背景色（并在浏览器挖洞态自动排除防黑屏）');
  assert.match(MAIN_SRC, /\[data-testid="window-controls-reserve"\]/, '必须消融宿主右上角 window-controls-reserve 实心矩形背景');
  assert.match(MAIN_SRC, /\[data-testid="custom-window-controls"\]/, '必须透明化 custom-window-controls 常态底色');
  assert.match(MAIN_SRC, /\[data-ag-aux-split-single="true"\]\s*>\s*\[data-side-panel-strip\]/, '无宿主内容的单插件并排态必须折叠空置的 46px 宿主原生标签条');
  assert.match(MAIN_SRC, /node\.matches\?\.\('\[data-side-panel-strip\], \[data-side-panel-body\]'\)\)\s*\{\s*return true;/, 'isMeaningfulAuxHostSibling 必须完整保留 Antigravity 2.40+ 宿主 [data-side-panel-strip] 与 [data-side-panel-body]（含 side-panel-new-tab-view 与 WcvBrowser）');
  assert.match(MAIN_SRC, /function syncHostAuxTopRightFusionState\(\{\s*active = false,\s*splitSingle = false,\s*topAligned = false,\s*auxEl = null\s*\}/, 'syncHostAuxTopRightFusionState 必须将三栏 46px 顶栏对齐 topAligned 与单栏折叠 splitSingle 解耦');
  assert.match(MAIN_SRC, /br\.left < barRect\.right - 1 && br\.left >= barRect\.right - maxScanRight/, 'measureHostTopRightButtonOverlap 必须要求真实水平相交，避免 plugin-first 中间列误算相邻宿主按钮');
  assert.match(MAIN_SRC, /\$\{auxCoexistMode\}\|\$\{auxOrder\}\|\$\{lastAuxCanTriPane/, 'syncAuxHeaderFit 缓存键必须包含 auxOrder，确保点击互换后即时重算右上角按钮避让');
  assert.match(MAIN_SRC, /auxCoexistMode === 'split' && savedAuxViewTab === 'plugin'/, '启动水合遇到历史遗留 split+plugin 组合时必须自动归一为 both 防止并排死锁');
  assert.match(MAIN_SRC, /saveSettingsPayloadBridge\(\{\s*auxCoexistMode:\s*next,\s*auxViewTab,/, '切换 auxCoexistMode 时必须同步持久化 auxViewTab 防止重启回退单栏');
  assert.match(MAIN_SRC, /const wsAvailW = typeof measureWorkspaceAvailableWidth === 'function'/, 'syncAuxQuickSwitchAndMorphToolbar 必须传入工作区总可用宽而非未展开前的窄侧栏宽，防止启动误降级 both 为 plugin');
  assert.match(DYNAMIC_BG_SRC, /html\.ag-dynbg-active\s+\[data-testid="window-controls-reserve"\]/, '动态光学背景态必须同步透明化 window-controls-reserve 消除右上角暗块');
  assert.match(colorsSrc, /data-ag-aux-panel-open/, '原生 WCO 标题栏覆盖色在辅助栏开启态下必须优先跟随 --ag-host-chat-bg');
  assert.match(stylesSrc, /\.dock-aux-context-bar\[data-aux-top-aligned="true"\]\s*\{[\s\S]{0,200}height:\s*46px;/, '并排三栏与单插件态顶栏必须上提至 46px 与左侧主会话顶栏齐平');

  // 3. 单栏态隐藏 [互换]，三栏并排态自动显示 [互换]
  const createEl = (tag) => {
    const attrs = new Map();
    const classes = new Set();
    const el = {
      tagName: tag.toUpperCase(),
      id: '',
      className: '',
      hidden: false,
      disabled: false,
      textContent: '',
      title: '',
      children: [],
      parentElement: null,
      style: {},
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      removeAttribute(k) { attrs.delete(k); },
      addEventListener() {},
      removeEventListener() {},
      appendChild(c) { c.parentElement = this; this.children.push(c); return c; },
      remove() { if (this.parentElement) this.parentElement.children = this.parentElement.children.filter((x) => x !== this); },
      querySelector(sel) {
        for (const c of this.children) {
          if (sel.startsWith('#') && c.id === sel.slice(1)) return c;
          if (sel.startsWith('.') && String(c.className || '').split(/\s+/).includes(sel.slice(1))) return c;
          const deep = c.querySelector(sel);
          if (deep) return deep;
        }
        return null;
      },
      classList: {
        toggle(c, f) { if (f) classes.add(c); else classes.delete(c); el.className = Array.from(classes).join(' '); }
      }
    };
    return el;
  };
  const fakeDoc = {
    head: createEl('head'),
    createElement: createEl,
    createElementNS: (_ns, tag) => createEl(tag),
    getElementById: () => null
  };
  const mountBox = createEl('div');
  const qsCtrl = auxQs.createAuxQuickSwitchController({
    document: fakeDoc,
    initialMode: 'both',
    initialLayoutMode: 'split',
    canSwap: false,
    lang: 'zh-CN'
  });
  qsCtrl.mount(mountBox);
  const swapBtn = mountBox.querySelector('#ag-aux-qs-swap');
  assert.equal(swapBtn.hidden, true, '并排单栏态 (canSwap=false) 必须自动隐藏互换按钮');
  assert.equal(swapBtn.disabled, true, '并排单栏态互换按钮必须禁用');
  qsCtrl.sync({ canSwap: true });
  assert.equal(swapBtn.hidden, false, '进入三栏并排态 (canSwap=true) 必须立即恢复显示互换按钮');
  assert.equal(swapBtn.disabled, false, '进入三栏并排态互换按钮必须可用');
  qsCtrl.destroy();

  // 4. 预设栏 [?] 紧凑按钮、空闲筛选栏去长句与 Shadow DOM 内部全面消除 scrollbar-width: thin
  assert.match(fspSrc, /class="fsp-gbtn fsp-gbtn-icon/, '布局说明按钮必须精简为紧凑 [?] 图标胶囊并带完整 aria-label 与 title');
  assert.equal(fspSrc.includes('fsp-idle-hint'), false, 'full-session-panel.js 不得在空闲筛选栏输出常驻长句 .fsp-idle-hint');
  for (const rel of [
    'src/renderer/styles.css',
    'src/renderer/compact-right-pane.js',
    'src/renderer/requests-table.js',
    'src/renderer/session-export.js',
    'src/renderer/sidebar-account.js'
  ]) {
    const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.equal(/scrollbar-width:\s*thin/.test(content), false, `${rel} 不得保留会废除 ::-webkit-scrollbar 的 scrollbar-width: thin`);
  }
});
