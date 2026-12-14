'use strict';

/**
 * v1.0.27 UX 自洽切片 1：设置页全量开关交互自洽度与零双滚动条终极体检单测
 * 覆盖：
 * 1. 左上角品牌文字 / 客户端界面语言待重启就近一键重启客户端按钮显隐闭环
 * 2. 底栏与回复尾标字号双父从属置灰、自动压缩阈值随开关禁用联动、账号页每轮统计标准 is-sub-disabled 拦截
 * 3. Webhook 通知脏态检测（未改置灰「已保存」、空 URL 禁用测试、保存成功自动复位）与自动切号阈值钳制 1–95%
 * 4. 设置弹窗单滚动条加固：Radix Viewport 阻断、插件页内部根容器 overflow: visible、缩放/ResizeObserver 实时压制悬浮滚动条且不触碰左栏
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const CONTEXT_UI_SRC = fs.readFileSync(path.join(ROOT, 'src/renderer/context-settings-ui.js'), 'utf8');
const HOST_SETTINGS_SRC = fs.readFileSync(path.join(ROOT, 'src/renderer/host-settings.js'), 'utf8');

test('1.1 就近重启入口：品牌文字与客户端语言待重启态均具备一键重启按钮且无头提示清零', () => {
  assert.match(CONTEXT_UI_SRC, /id="ag-ns-btn-brand-restart-client"[^>]*data-ag-ns-action="restartHost"[^>]*data-i18n="ns\.btn\.restartClientNow"/, '品牌文字设置行必须内联提供立即重启客户端按钮');
  assert.match(CONTEXT_UI_SRC, /id="ag-ns-btn-client-lang-restart-client"[^>]*data-ag-ns-action="restartHost"[^>]*data-i18n="ns\.btn\.restartClientNow"/, '客户端界面语言行必须提供待重启态立即重启客户端按钮');
  assert.match(CONTEXT_UI_SRC, /container\._agNsInitialBrandTitle === undefined[\s\S]{0,360}brandRestartBtn\.hidden = !brandPending;/, '品牌文字变更偏离初始基线或 pendingRestart 时必须立即显现重启按钮');
  assert.match(CONTEXT_UI_SRC, /clientLangRestartBtn\.hidden = !Boolean\(status\.clientLangPendingRestart\);/, '客户端语言待重启态必须立即显现就近重启按钮');
});

test('1.2 全量父子从属禁用：字号双父联动、自动压缩阈值输入框联动、账号页整行点击禁用拦断', () => {
  assert.match(CONTEXT_UI_SRC, /applySubRowDisabled\('ag-ns-row-bar-font-scale',\s*composerOff && turnFooterOff,/, '底栏与回复尾标同时关闭时必须置灰禁用字号档位行');
  assert.match(CONTEXT_UI_SRC, /var autoCompactOn = settings\.autoCompactEnabled === true;[\s\S]{0,260}autoCompactInp\.disabled = !autoCompactOn;/, '自动压缩开关关闭时阈值输入框必须同步禁用');
  assert.match(CONTEXT_UI_SRC, /acPerTurnRow\.classList\?\.toggle\?\.\('is-sub-disabled',\s*!autoQuotaOn\);/, '账号页每轮额度统计必须使用统一 is-sub-disabled 语义类');
  assert.match(CONTEXT_UI_SRC, /rowEl\.addEventListener\('click',\s*function \(ev\) \{\s*if \(swEl\.disabled \|\| swEl\.getAttribute\('aria-busy'\) === 'true'\) return;/, '账号页整行点击代理必须拦断 disabled/busy 态开关');
});

test('1.3 账号页自动切号阈值钳制与 Webhook 通知脏态闭环', () => {
  assert.match(CONTEXT_UI_SRC, /var commitAutoSwitchPct = function \(\) \{[\s\S]{0,260}Math\.max\(1,\s*Math\.min\(95,\s*Math\.round\(n\)\)\)/, '自动切号阈值必须在失焦与回车时自动钳制在 1–95%');
  assert.match(CONTEXT_UI_SRC, /var syncWebhookInteractiveButtons = function \(\) \{[\s\S]{0,900}canTest = Boolean\(!testBusy && form\.url\.length > 0\)/, 'Webhook 空 URL 时必须禁用发送测试通知按钮');
  assert.match(CONTEXT_UI_SRC, /canSaveWh = Boolean\(!testBusy && \(localState\.webhookDirty \|\| hasErr\)\)/, 'Webhook 保存按钮必须启用脏态检测，无未保存更改时置灰');
  assert.match(CONTEXT_UI_SRC, /if \(localState\.webhookSavePending && !whTestState\.busy\)[\s\S]{0,220}localState\.webhookDirty = false;/, 'Webhook 保存成功后必须自动复位脏态');
});

test('1.4 设置弹窗零双滚动条终极加固：Radix Viewport 压制、单滚动视口锁死与 ResizeObserver 动态防重', () => {
  assert.match(HOST_SETTINGS_SRC, /\[data-ag-cm-right-pane="true"\] \[data-radix-scroll-area-viewport\]/, '必须强制隐藏右栏内 Radix ScrollArea Viewport 的多余滚动条');
  assert.match(HOST_SETTINGS_SRC, /#\$\{PAGE_ID\} > #ag-ns-root,[\s\S]{0,240}overflow-y:\s*visible !important;/, '5 个插件设置页内部根容器必须锁死 overflow-y: visible 防止嵌套双滚动条');
  assert.match(HOST_SETTINGS_SRC, /function suppressRightPaneOverlayScrollbarsOnce\(\)/, '必须拆分独立悬浮滚动条清扫器支持缩放后重扫');
  assert.match(HOST_SETTINGS_SRC, /body > \[data-radix-scroll-area-scrollbar\]/, '必须覆盖挂载在 body 下的 Radix 悬浮滚动条');
  assert.match(HOST_SETTINGS_SRC, /rightPaneResizeObserver = new RO\(scheduleRescan\)/, '打开插件设置页期间必须监听尺寸变化自动重扫悬浮滚动条');
  assert.match(HOST_SETTINGS_SRC, /function stopRightPaneScrollbarWatch\(\)/, '切回原生页或清理时必须完整断开 ResizeObserver 与 window resize 监听');

  // 红线复查：严禁在修改后的两文件中引入任何 :has( 或 scrollbar-width: thin
  const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/[^\n]*/g, '$1');
  assert.equal(/:has\(/.test(stripComments(CONTEXT_UI_SRC)), false, 'context-settings-ui.js 不得引入 :has(');
  assert.equal(/:has\(/.test(stripComments(HOST_SETTINGS_SRC)), false, 'host-settings.js 不得引入 :has(');
  assert.equal(/scrollbar-width:\s*thin/.test(HOST_SETTINGS_SRC), false, 'host-settings.js 不得引入 scrollbar-width: thin');
});

test('1.5 模板按钮语义与设置页弹窗焦点闭环：零无 type 按钮、零无 aria-label 符号按钮、风险确认框自动聚焦与焦点还原', () => {
  const tplSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/template.html'), 'utf8');
  assert.match(tplSrc, /id="fsp-qclear"[^>]*aria-label="清除"[^>]*data-i18n-aria="fsp\.reset"/, '搜索清除 × 按钮必须具备 aria-label 与 data-i18n-aria');
  for (const id of ['btn-dock-flow', 'btn-dock-compact', 'btn-dock-aux', 'btn-dock-page']) {
    assert.match(tplSrc, new RegExp(`id="${id}"[^>]*type="button"`), `${id} 必须显式声明 type="button"`);
  }
  assert.match(CONTEXT_UI_SRC, /var restoreModalTriggerFocus = function \(\)/, '账号页风险确认框关闭后必须自动还原触发元素焦点');
  assert.match(CONTEXT_UI_SRC, /presetTabWrap\.addEventListener\('keydown',/, '双模式预设 Tab 必须支持 ArrowLeft / ArrowRight 键盘切换');
  assert.match(CONTEXT_UI_SRC, /menu\.style\.maxHeight = Math\.max\(120, Math\.min\(260, availDirSpace\)\) \+ 'px';/, '设置页自定义下拉在矮窗下必须动态限制 maxHeight 防止裁切');
  assert.match(CONTEXT_UI_SRC, /nsDqModal\._agLastTrigger = sw;/, '主设置页风险确认框关闭后必须还原原触发开关焦点');
});

test('1.6 全量 Composer Glow 滑块 aria-labelledby/aria-valuetext、自动切号规则标签绑定与驾驶舱管理弹层 Esc 焦点闭环', () => {
  const sliderIds = [
    'ag-cg-speed', 'ag-cg-brightness', 'ag-cg-sharpness',
    'ag-cg-weight-blue', 'ag-cg-weight-green', 'ag-cg-weight-yellow', 'ag-cg-weight-red',
    'ag-cg-period', 'ag-cg-arc', 'ag-cg-line-width', 'ag-cg-intensity'
  ];
  for (const sid of sliderIds) {
    assert.match(CONTEXT_UI_SRC, new RegExp(`id="${sid}"[^>]*aria-labelledby="ag-cg-title-[^"]+"`), `${sid} 滑块必须通过 aria-labelledby 绑定多语言标题`);
  }
  assert.match(CONTEXT_UI_SRC, /speedInp\.setAttribute\('aria-valuetext', speedTxt\);/, '渲染 Composer Glow 时必须实时同步流动速度滑块 aria-valuetext');
  assert.match(CONTEXT_UI_SRC, /intInp\.setAttribute\('aria-valuetext', intTxt\);/, '渲染 Composer Glow 时必须实时同步外晕强度滑块 aria-valuetext');
  assert.match(CONTEXT_UI_SRC, /id="ag-ns-inp-autoSwitchThreshold"[^>]*aria-labelledby="ag-ns-title-autoSwitchRule"/, '自动切号阈值输入框必须绑定 aria-labelledby');
  assert.match(CONTEXT_UI_SRC, /id="ag-ns-sel-autoSwitchMetric"[^>]*aria-labelledby="ag-ns-title-autoSwitchRule"/, '自动切号口径选择框必须绑定 aria-labelledby');

  const dashSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/dashboard-grid.js'), 'utf8');
  assert.match(dashSrc, /closeCockpitWidgetManager\(\{ restoreFocus: true \}\);/, '驾驶舱卡片管理弹层按 Escape 关闭后必须将焦点归还触发按钮');
  assert.match(dashSrc, /el\('btn-ctx-widget-mgr'\)\?\.focus\?\.\(\{ preventScroll: true \}\);/, 'closeCockpitWidgetManager restoreFocus 必须安全聚焦 #btn-ctx-widget-mgr');
});

test('1.7 数字步进与阈值输入框空值安全回退默认值（防 Number("") === 0 误钳下界）与代码块折叠按钮边界禁用', () => {
  assert.match(CONTEXT_UI_SRC, /var applyCapsuleFontUiAndEmit = function \(rawPx, sourceEl, evType\) \{\s*var rawStr = String\(rawPx \?\? ''\)\.trim\(\);\s*var n = rawStr === '' \? NaN : Number\(rawStr\);/, '五槽位胶囊字号清空失焦必须回退默认 10px 而非被 Number("")===0 误钳为 8px');
  assert.match(CONTEXT_UI_SRC, /var applyCodeCollapseThresholdUi = function \(rawLines, sourceEl, evType\) \{\s*var rawStr = String\(rawLines \?\? ''\)\.trim\(\);\s*var n = rawStr === '' \? NaN : Number\(rawStr\);/, '代码块自动折叠行数清空失焦必须回退默认 12 行而非被 Number("")===0 误钳为 3 行');
  assert.match(CONTEXT_UI_SRC, /if \(codeCollapseDec\) codeCollapseDec\.disabled = clamped <= 3;\s*if \(codeCollapseInc\) codeCollapseInc\.disabled = clamped >= 200;/, '代码块自动折叠步进按钮必须在到达 3/200 边界时即时同步 disabled 态');
  assert.match(CONTEXT_UI_SRC, /var commitCompactPct = function \(\) \{\s*var rawStr = String\(inp\.value \?\? ''\)\.trim\(\);\s*var n = rawStr === '' \? NaN : Number\(rawStr\);/, '自动压缩阈值清空失焦必须回退默认 85% 而非误钳为 50%');
  assert.match(CONTEXT_UI_SRC, /var commitAutoSwitchPct = function \(\) \{\s*var rawStr = String\(acThInput\.value \?\? ''\)\.trim\(\);\s*var n = rawStr === '' \? NaN : Number\(rawStr\);/, '账号页自动切号阈值清空失焦必须回退默认 10% 而非被 Number("")===0 误钳为 1%');
  assert.match(CONTEXT_UI_SRC, /itemEls\[focusIdx\]\?\.scrollIntoView\?\.\(\{ block: 'nearest' \}\);/, '自定义下拉键盘上下翻选必须自动滚入可视区');
  assert.match(CONTEXT_UI_SRC, /else if \(ev\.key === 'Home'\)[\s\S]{0,200}else if \(ev\.key === 'End'\)[\s\S]{0,650}else if \(ev\.key === 'Tab'\)/, '自定义下拉必须支持 Home/End 快捷跳转、搜索中保光标与 Esc 先清词后关菜单及 Tab 自动收起');
  assert.match(CONTEXT_UI_SRC, /searchInput\.setAttribute\('aria-label', searchInput\.placeholder\);/, '自定义下拉内置搜索框必须具备 aria-label');
  assert.match(CONTEXT_UI_SRC, /id="ag-ac-search"[^>]*data-i18n-aria="accountsPage\.searchPlaceholder"/, '账号页搜索框必须具备多语言 aria-label');
  assert.match(CONTEXT_UI_SRC, /viewToggle\.addEventListener\('keydown',/, '账号页列表/卡片视图切换必须支持方向键键盘切换');
  assert.match(CONTEXT_UI_SRC, /filtersEl\.addEventListener\('keydown',/, '账号页套餐筛选胶囊栏必须支持方向键键盘漫游');
  assert.match(CONTEXT_UI_SRC, /id="ag-cp-bar-track"[^>]*aria-labelledby="ag-cp-stage-title"/, '压缩进度条必须通过 aria-labelledby 绑定阶段标题');
  assert.match(CONTEXT_UI_SRC, /track\.setAttribute\('aria-valuetext', roundedPct \+ '%'\);/, '压缩进度条必须实时同步 aria-valuetext');
  assert.match(HOST_SETTINGS_SRC, /el\.setAttribute\?\.\('aria-current', 'page'\);/, '宿主侧栏 5 个插件导航按钮激活时必须同步 aria-current="page"');
  for (const ck of ['panelBg', 'ringUsed', 'ringTrack', 'contextText', 'speedText', 'tokenTotal', 'tokenAccent']) {
    assert.match(CONTEXT_UI_SRC, new RegExp(`data-ag-ns-swatch="${ck}"[^>]*aria-labelledby="ag-ns-color-name-${ck}"`), `颜色色块 ${ck} 必须绑定多语言 aria-labelledby 替代硬编码中文 aria-label`);
  }
  const dashSrc2 = fs.readFileSync(path.join(ROOT, 'src/renderer/dashboard-grid.js'), 'utf8');
  assert.match(dashSrc2, /moveCockpitWidgetStep\(wId, -1\);[\s\S]{0,160}\.ctx-widget-drag-handle`\) \|\| handle\)\?\.focus\?\.\(\{ preventScroll: true \}\);/, '驾驶舱卡片键盘移动后必须保持拖拽手柄焦点不丢');
  assert.match(dashSrc2, /upBtn\.disabled = isFirst;[\s\S]{0,260}restoreMgrFocus\(w\.id, 'up'\);/, '驾驶舱卡片管理弹层上移按钮必须具备首项禁用与移动后焦点跟随');
  assert.match(dashSrc2, /downBtn\.disabled = isLast;[\s\S]{0,260}restoreMgrFocus\(w\.id, 'down'\);/, '驾驶舱卡片管理弹层下移按钮必须具备末项禁用与移动后焦点跟随');
  assert.match(CONTEXT_UI_SRC, /id="ag-cg-root" class="ag-ns-page" aria-labelledby="ag-cg-title"/, 'Composer Glow 页面必须通过 aria-labelledby 绑定多语言标题');
  assert.match(CONTEXT_UI_SRC, /id="ag-cg-sw-enabled"[^>]*aria-labelledby="ag-cg-title-enabled"/, 'Composer Glow 开关必须使用多语言 aria-labelledby');
  assert.match(CONTEXT_UI_SRC, /id="ag-ns-autoswitch-targets"[^>]*aria-labelledby="ag-ns-title-autoSwitchTarget"/, '账号页监控额度分组必须使用多语言 aria-labelledby');
  assert.match(CONTEXT_UI_SRC, /id="ag-ns-swatch-cliIcon"[^>]*aria-labelledby="ag-ns-title-cliIconColorMode"/, 'CLI 图标色块必须绑定多语言 aria-labelledby');
  assert.match(CONTEXT_UI_SRC, /id="ag-ns-capsule-font-preview"[^>]*aria-labelledby="ag-ns-title-capsuleMetricFontSize"/, '胶囊字号预览区必须绑定多语言 aria-labelledby');
  assert.match(CONTEXT_UI_SRC, /id="ag-ns-btn-capsule-font-dec"[^>]*aria-label="-"[^>]*aria-describedby="ag-ns-title-capsuleMetricFontSize"/, '胶囊字号减小按钮必须使用通用符号标签并关联多语言标题');
  assert.match(CONTEXT_UI_SRC, /id="ag-ns-btn-capsule-font-inc"[^>]*aria-label="\+"[^>]*aria-describedby="ag-ns-title-capsuleMetricFontSize"/, '胶囊字号增大按钮必须使用通用符号标签并关联多语言标题');
  assert.match(CONTEXT_UI_SRC, /id="ag-ac-view-toggle"[^>]*aria-labelledby="ag-ac-view-list ag-ac-view-cards"/, '账号页列表/卡片视图切换必须通过 aria-labelledby 联动多语言按钮文案');
  assert.match(CONTEXT_UI_SRC, /var trapModalFocusTab = function \(modalEl, ev\)/, '主设置页风险确认框必须具备 Tab/Shift+Tab 焦点陷阱函数');
  assert.match(CONTEXT_UI_SRC, /trapModalFocusTab\(nsDirectQueryModal, ev\);/, '主设置页风险确认框 keydown 必须接入 Tab 焦点陷阱');
  assert.match(CONTEXT_UI_SRC, /trapAcModalFocusTab\(directQueryModal, ev\);/, '账号页风险确认框 keydown 必须接入 Tab 焦点陷阱');
  assert.match(CONTEXT_UI_SRC, /trapAcModalFocusTab\(addBlockedModal, ev\);/, '账号页添加拦截确认框 keydown 必须接入 Tab 焦点陷阱');
  assert.match(CONTEXT_UI_SRC, /shortcutResetEl\.disabled = \(curShortcutVal === 'Ctrl\+Alt\+L'\);/, '布局切换快捷键为默认 Ctrl+Alt+L 时恢复默认按钮必须置灰禁用');
  assert.match(CONTEXT_UI_SRC, /id="ag-ac-feedback" class="ag-ns-note-box" role="status" aria-live="polite"/, '账号页反馈条必须具备 role="status" aria-live="polite"');
  assert.match(CONTEXT_UI_SRC, /id="ag-ac-page-summary" aria-live="polite" aria-atomic="true"/, '账号页分页摘要必须具备 aria-live="polite" 播报翻页与筛选变化');
});
