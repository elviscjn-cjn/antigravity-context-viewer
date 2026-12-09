'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const convDetailsMod = require('./src/renderer/conversation-details');
const compactRightPaneMod = require('./src/renderer/compact-right-pane');

test('修复5-全部20种语言概览与会话详情两处术语统一: Skills->技能, 注入内容->注入与规则', () => {
  const { COMPACT_I18N } = compactRightPaneMod;
  const i18nSrc = fs.readFileSync(path.join(__dirname, 'src/renderer/i18n.js'), 'utf8');

  const extractInline = (key, lang) => {
    const lineRe = new RegExp(`'${key.replace(/\./g, '\\.')}':\\s*\\{([^\\n]+)\\}`);
    const m = i18nSrc.match(lineRe);
    assert.ok(m, `i18n.js 必须包含 ${key}`);
    const langRe = new RegExp(`(?:'${lang}'|${lang}):\\s*['"]([^'"]+)['"]`);
    const lm = m[1].match(langRe);
    assert.ok(lm, `i18n.js ${key} 必须包含 ${lang}`);
    return lm[1];
  };

  // 1. 简体中文、繁体中文、英文
  assert.equal(COMPACT_I18N['zh-CN'].catSkills, '技能', 'zh-CN 概览 Skills 必须改为 技能');
  assert.equal(COMPACT_I18N['zh-CN'].catInjection, '注入与规则', 'zh-CN 概览 注入内容 必须改为 注入与规则');
  for (const lang of ['zh-CN', 'zh-TW', 'en']) {
    assert.equal(COMPACT_I18N[lang].catSkills, extractInline('convDetails.catSkills', lang), `${lang} catSkills 必须与会话详情一致`);
    assert.equal(COMPACT_I18N[lang].catInjection, extractInline('convDetails.catInjection', lang), `${lang} catInjection 必须与会话详情一致`);
  }

  // 2. 其他 17 种语言 JSON
  const localesDir = path.join(__dirname, 'src/renderer/locales');
  const files = fs.readdirSync(localesDir).filter(f => f.endsWith('.json')).sort();
  assert.equal(files.length, 17, '应存在 17 个扩展语种文件');
  for (const file of files) {
    const lang = file.replace(/\.json$/, '');
    const dict = JSON.parse(fs.readFileSync(path.join(localesDir, file), 'utf8'));
    assert.equal(dict['compactRightPane.catSkills'], dict['convDetails.catSkills'], `${lang} 概览与会话详情的 skills 术语必须一致`);
    assert.equal(dict['compactRightPane.catInjection'], dict['convDetails.catInjection'], `${lang} 概览与会话详情的 injection 术语必须一致`);
  }
});

test('修复5-会话详情与概览避让判定: 窄窗暂收闭后恢复、宽窗保持并排、用户中途操作以用户为准', () => {
  assert.equal(typeof convDetailsMod.shouldTemporarilyCollapseOverview, 'function',
    'conversation-details 必须导出 shouldTemporarilyCollapseOverview');
  assert.equal(typeof convDetailsMod.createOverviewAvoidanceController, 'function',
    'conversation-details 必须导出 createOverviewAvoidanceController');

  // 窄窗：1280 宽 - 240 左侧栏 - 340 概览 - 340 详情 = 360 (< 440) -> 会盖住输入框，需要暂收概览
  assert.equal(convDetailsMod.shouldTemporarilyCollapseOverview({
    dockWidth: 1040,
    overviewWidth: 340,
    drawerWidth: 340,
    composerWidth: 360
  }), true);

  // 宽窗：1800 宽 - 340 概览 - 340 详情 = 1120 -> 宽度充足，保持并排
  assert.equal(convDetailsMod.shouldTemporarilyCollapseOverview({
    dockWidth: 1800,
    overviewWidth: 340,
    drawerWidth: 340,
    composerWidth: 1120
  }), false);

  // 场景 A: 窄窗打开详情暂收概览，关闭后恢复
  let overviewOpen = true;
  let collapseCalls = 0;
  let restoreCalls = 0;
  const ctrlA = convDetailsMod.createOverviewAvoidanceController({
    isOpen: () => overviewOpen,
    getWidth: () => (overviewOpen ? 340 : 0),
    collapse: () => { collapseCalls++; overviewOpen = false; },
    restore: () => { restoreCalls++; overviewOpen = true; }
  });
  ctrlA.onDrawerOpen({ dockWidth: 1000, drawerWidth: 340, composerWidth: 320 });
  assert.equal(collapseCalls, 1);
  assert.equal(overviewOpen, false);
  // 重建抽屉（如切语言）期间不提前恢复
  ctrlA.onDrawerClose({ preserve: true });
  assert.equal(restoreCalls, 0);
  assert.equal(overviewOpen, false);
  // 真正关闭抽屉后自动恢复概览
  ctrlA.onDrawerClose({ preserve: false });
  assert.equal(restoreCalls, 1);
  assert.equal(overviewOpen, true);

  // 场景 B: 宽窗打开详情保持并排，不收起也不误触恢复
  let wideCollapse = 0;
  let wideRestore = 0;
  const ctrlB = convDetailsMod.createOverviewAvoidanceController({
    isOpen: () => true,
    getWidth: () => 340,
    collapse: () => { wideCollapse++; },
    restore: () => { wideRestore++; }
  });
  ctrlB.onDrawerOpen({ dockWidth: 1800, drawerWidth: 340, composerWidth: 1000 });
  ctrlB.onDrawerClose({ preserve: false });
  assert.equal(wideCollapse, 0);
  assert.equal(wideRestore, 0);

  // 场景 C: 暂收后用户中途手动操作过概览 -> 关闭会话详情时以用户为准，绝不覆盖
  let openC = true;
  let restoreC = 0;
  const ctrlC = convDetailsMod.createOverviewAvoidanceController({
    isOpen: () => openC,
    getWidth: () => (openC ? 340 : 0),
    collapse: () => { openC = false; },
    restore: () => { restoreC++; openC = true; }
  });
  ctrlC.onDrawerOpen({ dockWidth: 1000, drawerWidth: 340, composerWidth: 320 });
  assert.equal(openC, false);
  // 用户中途手动操作了概览（例如手动点开或再次关闭）
  ctrlC.onUserManualOverviewChange();
  ctrlC.onDrawerClose({ preserve: false });
  assert.equal(restoreC, 0, '用户中途手动操作过概览后，关闭会话详情绝不可覆盖用户选择');
});

test('修复5-会话详情顶部标题不折行不被右侧留空挤剩单字', () => {
  const src = fs.readFileSync(path.join(__dirname, 'src/renderer/conversation-details.js'), 'utf8');
  assert.match(src, /\.ag-ws-drawer-head h3\{[^}]*white-space:nowrap/, '会话详情标题必须禁止折行避免竖排或挤剩单字');
  assert.equal(typeof convDetailsMod.computeDrawerHeadEndPadding, 'function', '必须导出 computeDrawerHeadEndPadding');

  // 模拟一个靠左很远的控件误落入 bounds.left 右侧：不能产生把 300px 抽屉挤剩 30px 的巨额 padding
  const pad = convDetailsMod.computeDrawerHeadEndPadding(
    { left: 900, right: 1200, width: 300, top: 0 },
    44,
    [{ left: 920, right: 950, width: 30, top: 8 }]
  );
  assert.ok(pad <= 100, `顶栏右侧留空不应过大导致标题被挤扁，实际=${pad}`);
});

test('修复5-2.39原生浮层概览避让: 1745窄窗必暂收，宽屏最大化保持并排，且main.js接入toggle-overview-panel', () => {
  // 2.39.0 真机实测: 窗口 1745 宽，左侧栏 256，对话区 1480，居中输入框 640，浮层概览 320，会话详情 327
  // 打开详情后对话区剩 1153，输入框右侧留白 (1153-640)/2 = 256.5 < 320 -> 盖住输入框右侧，必须暂收概览
  assert.equal(convDetailsMod.shouldTemporarilyCollapseOverview({
    dockWidth: 1480,
    paneWidth: 1480,
    overviewWidth: 320,
    drawerWidth: 327,
    composerWidth: 640,
    overviewOverlay: true
  }), true, '1745 宽下原生浮层概览会盖住输入框右侧与发送按钮，必须暂收');

  // 最大化宽屏: 对话区 1740，打开详情后剩 1413，输入框右侧留白 (1413-640)/2 = 386.5 >= 336 -> 完全不遮挡，保持并排
  assert.equal(convDetailsMod.shouldTemporarilyCollapseOverview({
    dockWidth: 1740,
    paneWidth: 1740,
    overviewWidth: 320,
    drawerWidth: 327,
    composerWidth: 640,
    overviewOverlay: true
  }), false, '最大化宽屏下原生浮层概览不遮挡输入框，必须保持并排');

  // main.js 的 overviewBridge 必须接入 2.39.0 原生概览面板与开关按钮
  const mainSrc = fs.readFileSync(path.join(__dirname, 'src/renderer/main.js'), 'utf8');
  const bridgeIdx = mainSrc.indexOf('overviewBridge:');
  assert.ok(bridgeIdx > 0, 'main.js 必须存在 overviewBridge');
  const bridgeSlice = mainSrc.slice(bridgeIdx, bridgeIdx + 3600);
  assert.match(bridgeSlice, /toggle-overview-panel/, 'overviewBridge 必须识别并控制 2.39.0 原生 toggle-overview-panel');
  assert.match(bridgeSlice, /overview-panel/, 'overviewBridge 必须测量 2.39.0 原生 overview-panel 宽度');
});

