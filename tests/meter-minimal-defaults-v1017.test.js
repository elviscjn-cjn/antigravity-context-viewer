'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const collector = require('../lib/meter-collector');
const core = require('../lib/meter-core');
const typingFxMod = require('../src/renderer/typing-prediction-fx');
const composerGlowMod = require('../src/renderer/composer-glow');
const codeCollapseMod = require('../src/renderer/code-block-collapse');
const sessionExportMod = require('../src/renderer/session-export');

test('Issue #161: 全新空白状态目录 getPluginSettings 返回 19 项附加功能默认关闭且核心上下文与精简入口默认保留', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-minimal-defaults-'));
  try {
    const s = collector.getPluginSettings({ stateDir: tmpDir });
    assert.equal(s.ok, true);

    assert.equal(s.displayMode, 'full');
    assert.equal(s.topbarMode, 'full');
    assert.equal(s.rightPaneNativePopoverEntry, true);
    assert.equal(s.rightPaneShowRecentTurns, true);
    assert.equal(s.compactAutoOpenOverviewOnNewSession, false);
    assert.equal(s.displayModePresets.full.topbarUsage, true);
    assert.equal(s.displayModePresets.compact.topbarUsage, false);

    assert.equal(s.typingPredictionFx.enabled, false);
    assert.equal(s.typingPredictionFx.predictEnabled, false);
    assert.equal(typingFxMod.TYPING_PREDICTION_FX_DEFAULTS.enabled, false);
    assert.equal(typingFxMod.TYPING_PREDICTION_FX_DEFAULTS.predictEnabled, false);

    assert.equal(s.composerGlow.enabled, false);
    assert.equal(composerGlowMod.COMPOSER_GLOW_DEFAULTS.enabled, false);

    assert.equal(s.dynamicBg.dynamicBgEnabled, false);
    assert.equal(s.dynamicBgEnabled, false);

    assert.equal(s.nextPromptEnabled, false);

    assert.equal(s.showComposerQuotaSummary, true);
    assert.equal(s.displayModePresets.compact.composerStatusBar, true);
    assert.equal(s.displayModePresets.full.composerStatusBar, true);

    assert.equal(s.showTurnFooterStats, true);

    assert.equal(s.codeCollapseEnabled, true);
    assert.equal(codeCollapseMod.normalizePrefs(null).enabled, true);
    assert.equal(codeCollapseMod.normalizePrefs({}).enabled, true);

    assert.equal(s.sessionFourViewsEnabled, false);
    assert.equal(s.displayModePresets.full.sessionFourViews, false);
    assert.equal(s.displayModePresets.compact.sessionFourViews, false);

    assert.equal(s.profileHomeEnabled, true);
    assert.equal(s.displayModePresets.full.profileHome, true);
    assert.equal(s.displayModePresets.compact.profileHome, true);

    assert.equal(s.radialOrbEnabled, false);
    assert.equal(s.radialTopbarEnabled, false);
    assert.equal(s.radialBottombarEnabled, false);
    assert.equal(s.floatingOrbHidden, true);
    assert.equal(s.displayModePresets.full.radialOrb, false);
    assert.equal(s.displayModePresets.compact.radialOrb, false);

    assert.equal(s.sessionStatusPillEnabled, false);
    assert.equal(s.autoSessionStatusEnabled, false);
    assert.equal(s.displayModePresets.full.sessionStatusPill, false);
    assert.equal(s.displayModePresets.compact.sessionStatusPill, false);

    assert.equal(s.sidebarStatusIconEnabled, false);
    assert.equal(s.sidebarStatusFilterBarEnabled, false);

    assert.equal(s.sidebarContextMenuMode, 'enhanced');
    assert.equal(s.fileLinkContextMenuEnabled, true);

    assert.equal(s.showTopbarThemeSwitch, true);

    assert.equal(s.simplifiedModelPickerEnabled, false);

    assert.equal(core.DEFAULT_AUTO_QUOTA_ENABLED, false);
    assert.equal(core.DEFAULT_PER_TURN_QUOTA_STATS_ENABLED, false);
    assert.equal(core.DEFAULT_DIRECT_BACKUP_QUOTA_QUERY_ENABLED, false);
    assert.equal(s.autoQuotaRefreshEnabled, false);
    assert.equal(s.perTurnQuotaStatsEnabled, false);
    assert.equal(s.directBackupAccountQuotaQueryEnabled, false);

    assert.equal(s.shareButtonPosition, 'off');
    assert.equal(sessionExportMod.normalizeShareButtonPosition(undefined), 'off');
    assert.equal(sessionExportMod.normalizeShareButtonPosition('off'), 'off');
    assert.equal(sessionExportMod.normalizeShareButtonPosition('top-right'), 'top-right');

    assert.equal(s.turnBranchEnabled, false);

    assert.equal(s.sidebarQuickPinEnabled, true);
    assert.equal(s.sidebarAccountWidgetEnabled, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Issue #161: 显式保存开启全部 19 项附加开关后无损持久化并可重新关闭还原', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-minimal-persist-'));
  try {
    const saveOn = collector.savePluginSettings({
      typingPredictionFx: { enabled: true, predictEnabled: true },
      composerGlow: { enabled: true },
      dynamicBg: { dynamicBgEnabled: true },
      nextPromptEnabled: true,
      showComposerQuotaSummary: true,
      showTurnFooterStats: true,
      codeCollapseEnabled: true,
      sessionFourViewsEnabled: true,
      profileHomeEnabled: true,
      radialOrbEnabled: true,
      radialTopbarEnabled: true,
      radialBottombarEnabled: true,
      sessionStatusPillEnabled: true,
      autoSessionStatusEnabled: true,
      sidebarStatusIconEnabled: true,
      sidebarStatusFilterBarEnabled: true,
      sidebarContextMenuMode: 'enhanced',
      fileLinkContextMenuEnabled: true,
      showTopbarThemeSwitch: true,
      simplifiedModelPickerEnabled: true,
      autoQuotaRefreshEnabled: true,
      perTurnQuotaStatsEnabled: true,
      shareButtonPosition: 'top-right',
      turnBranchEnabled: true,
      sidebarQuickPinEnabled: true,
      sidebarAccountWidgetEnabled: true
    }, { stateDir: tmpDir });
    assert.equal(saveOn.ok, true);

    const loadedOn = collector.getPluginSettings({ stateDir: tmpDir });
    assert.equal(loadedOn.typingPredictionFx.enabled, true);
    assert.equal(loadedOn.typingPredictionFx.predictEnabled, true);
    assert.equal(loadedOn.composerGlow.enabled, true);
    assert.equal(loadedOn.dynamicBg.dynamicBgEnabled, true);
    assert.equal(loadedOn.nextPromptEnabled, true);
    assert.equal(loadedOn.showComposerQuotaSummary, true);
    assert.equal(loadedOn.showTurnFooterStats, true);
    assert.equal(loadedOn.codeCollapseEnabled, true);
    assert.equal(loadedOn.sessionFourViewsEnabled, true);
    assert.equal(loadedOn.profileHomeEnabled, true);
    assert.equal(loadedOn.radialOrbEnabled, true);
    assert.equal(loadedOn.radialTopbarEnabled, true);
    assert.equal(loadedOn.radialBottombarEnabled, true);
    assert.equal(loadedOn.floatingOrbHidden, false);
    assert.equal(loadedOn.sessionStatusPillEnabled, true);
    assert.equal(loadedOn.autoSessionStatusEnabled, true);
    assert.equal(loadedOn.sidebarStatusIconEnabled, true);
    assert.equal(loadedOn.sidebarStatusFilterBarEnabled, true);
    assert.equal(loadedOn.sidebarContextMenuMode, 'enhanced');
    assert.equal(loadedOn.fileLinkContextMenuEnabled, true);
    assert.equal(loadedOn.showTopbarThemeSwitch, true);
    assert.equal(loadedOn.simplifiedModelPickerEnabled, true);
    assert.equal(loadedOn.autoQuotaRefreshEnabled, true);
    assert.equal(loadedOn.perTurnQuotaStatsEnabled, true);
    assert.equal(loadedOn.shareButtonPosition, 'top-right');
    assert.equal(loadedOn.turnBranchEnabled, true);
    assert.equal(loadedOn.sidebarQuickPinEnabled, true);
    assert.equal(loadedOn.sidebarAccountWidgetEnabled, true);

    const saveOff = collector.savePluginSettings({
      shareButtonPosition: 'off',
      turnBranchEnabled: false,
      sidebarQuickPinEnabled: false,
      sidebarAccountWidgetEnabled: false,
      sidebarContextMenuMode: 'native',
      codeCollapseEnabled: false
    }, { stateDir: tmpDir });
    assert.equal(saveOff.ok, true);

    const loadedOff = collector.getPluginSettings({ stateDir: tmpDir });
    assert.equal(loadedOff.shareButtonPosition, 'off');
    assert.equal(loadedOff.turnBranchEnabled, false);
    assert.equal(loadedOff.sidebarQuickPinEnabled, false);
    assert.equal(loadedOff.sidebarAccountWidgetEnabled, false);
    assert.equal(loadedOff.sidebarContextMenuMode, 'native');
    assert.equal(loadedOff.codeCollapseEnabled, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Issue #161: session-export 在 shareButtonPosition="off" 时不挂载悬浮分享按钮，切到 top-right 后挂载且切回 off 立即移除', () => {
  const appended = [];
  let currentShareBtn = null;
  const headerParent = {
    isConnected: true,
    children: [],
    insertBefore(node) {
      node.parentElement = headerParent;
      node.isConnected = true;
      currentShareBtn = node;
      appended.push(node);
      return node;
    },
    appendChild(node) {
      node.parentElement = headerParent;
      node.isConnected = true;
      currentShareBtn = node;
      appended.push(node);
      return node;
    }
  };
  const openIdeBtn = {
    tagName: 'BUTTON',
    textContent: 'Open IDE',
    parentElement: headerParent,
    getAttribute: () => '',
    getBoundingClientRect: () => ({ left: 500, top: 10, right: 580, bottom: 34, width: 80, height: 24 })
  };
  const headerEl = {
    isConnected: true,
    querySelectorAll: () => [openIdeBtn],
    querySelector: () => null,
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 800, bottom: 44, width: 800, height: 44 })
  };
  const fakeDoc = {
    head: { appendChild: () => {}, querySelector: () => null },
    body: { appendChild: () => {} },
    getElementById: (id) => (id === 'ag-topbar-share-session-btn' && currentShareBtn?.isConnected ? currentShareBtn : null),
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: (tag) => {
      const attrs = {};
      const node = {
        tagName: tag.toUpperCase(),
        id: '',
        type: '',
        innerHTML: '',
        style: {},
        isConnected: false,
        parentElement: null,
        setAttribute(k, v) { attrs[k] = String(v); },
        getAttribute(k) { return attrs[k] ?? null; },
        addEventListener() {},
        querySelector() { return { textContent: '' }; },
        remove() {
          node.isConnected = false;
          node.parentElement = null;
          if (currentShareBtn === node) currentShareBtn = null;
        }
      };
      return node;
    }
  };

  let curPos = 'off';
  const ctrl = sessionExportMod.createSessionExportController({
    document: fakeDoc,
    window: { addEventListener() {}, removeEventListener() {}, innerWidth: 1200, innerHeight: 800 },
    shareButtonPosition: 'off',
    getShareButtonPrefs: () => ({ position: curPos, showLabel: false }),
    getHeaderElement: () => headerEl,
    isConversationActive: () => true,
    getActiveSessionId: () => 'sess-minimal-001',
    getActiveSessionTitle: () => 'Minimal Test'
  });

  ctrl.start();
  assert.equal(currentShareBtn, null, '默认 off 时不得挂载悬浮分享按钮');
  assert.equal(appended.length, 0);

  curPos = 'top-right';
  ctrl.setShareButtonPrefs({ position: 'top-right' });
  assert.ok(currentShareBtn && currentShareBtn.isConnected, '切到 top-right 后应挂载悬浮分享按钮');

  curPos = 'off';
  ctrl.setShareButtonPrefs({ position: 'off' });
  assert.equal(currentShareBtn, null, '切回 off 后应立即移除悬浮分享按钮');

  ctrl.dispose();
});

test('Issue #161: 源码级静态契约确认 renderer 初始读取与 context-settings-ui 默认状态均对齐极简配置', () => {
  const mainJs = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/main.js'), 'utf8');
  const settingsUi = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/context-settings-ui.js'), 'utf8');
  const tplHtml = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/template.html'), 'utf8');

  assert.match(mainJs, /showComposerQuotaSummary\s*=\s*savedComposerQuota\s*===\s*true;/);
  assert.match(mainJs, /let turnBranchEnabled\s*=/);
  assert.match(mainJs, /let sidebarQuickPinEnabled\s*=/);
  assert.match(mainJs, /let sidebarAccountWidgetEnabled\s*=/);
  assert.match(mainJs, /if\s*\(\s*!typingPredictionFxConfig\.enabled\s*&&\s*!typingPredictionFxConfig\.predictEnabled\s*\)\s*return\s+null;/);
  assert.match(mainJs, /if\s*\(\s*composerGlowConfig\.enabled\s*===\s*true\s*\)\s*\{\s*mountComposerGlowCtrl\(\);/);
  assert.doesNotMatch(tplHtml, /id="chk-code-block-collapse"[^>]*\bchecked\b/);
  assert.match(settingsUi, /id="ag-ns-btn-share-pos-off"[^>]*data-val="off"/);
  assert.match(settingsUi, /data-ag-ns-switch="turnBranchEnabled"/);
  assert.match(settingsUi, /data-ag-ns-switch="sidebarQuickPinEnabled"/);
  assert.match(settingsUi, /data-ag-ns-switch="sidebarAccountWidgetEnabled"/);
});
