'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const MAIN_SRC = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'main.js'), 'utf8');
const LIGHTBOX_SRC = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'media-lightbox.js'), 'utf8');

function extractPortalOverlayHarness({ api, activePinnedWcvTabKey = '', lastHostWcvTabState = { tabKey: '' } }) {
  const start = MAIN_SRC.indexOf('  const pluginPortalOverlayReasons = new Set();');
  const end = MAIN_SRC.indexOf('  earlyDisposeHooks.push(releasePluginWcvPortalOverlay);');
  assert.ok(start > 0 && end > start, '未找到 pluginPortalOverlayReasons 实现区块');
  const snippet = MAIN_SRC.slice(start, end + '  earlyDisposeHooks.push(releasePluginWcvPortalOverlay);'.length);
  const state = { disposed: false };
  const activeDisposers = new Set();
  const earlyDisposeHooks = [];
  const ctx = vm.createContext({
    Set,
    Array,
    String,
    Boolean,
    state,
    activeDisposers,
    earlyDisposeHooks,
    activePinnedWcvTabKey,
    lastHostWcvTabState,
    getHostWcvBrowserApi: () => api
  });
  vm.runInContext(
    `${snippet}\nthis.__exports = { setPluginWcvPortalOverlayReason, syncPluginWcvPortalOverlay, releasePluginWcvPortalOverlay, pluginPortalOverlayReasons };`,
    ctx
  );
  return { ...ctx.__exports, state, activeDisposers, earlyDisposeHooks };
}

test('灯箱与设置弹窗接入宿主 wcvBrowser.setPortalOverlayOpen 引用集合避让', () => {
  assert.match(MAIN_SRC, /onVisibilityChange:\s*visible\s*=>\s*\{\s*setPluginWcvPortalOverlayReason\('media-lightbox',\s*Boolean\(visible\)\);/);
  assert.match(MAIN_SRC, /onHostModalVisibilityChange:\s*\(isOpen\)\s*=>\s*\{\s*hostSettingsModalOpen\s*=\s*Boolean\(isOpen\);\s*setPluginWcvPortalOverlayReason\('host-settings-modal',\s*hostSettingsModalOpen\);/);

  const calls = [];
  const h = extractPortalOverlayHarness({
    api: {
      show() {},
      hide() {},
      setPortalOverlayOpen(open) { calls.push(Boolean(open)); }
    }
  });

  h.setPluginWcvPortalOverlayReason('media-lightbox', true);
  h.setPluginWcvPortalOverlayReason('media-lightbox', true);
  h.setPluginWcvPortalOverlayReason('host-settings-modal', true);
  assert.deepEqual(calls, [true]);

  h.setPluginWcvPortalOverlayReason('media-lightbox', false);
  assert.deepEqual(calls, [true]);

  h.setPluginWcvPortalOverlayReason('host-settings-modal', false);
  assert.deepEqual(calls, [true, false]);

  h.setPluginWcvPortalOverlayReason('media-lightbox', true);
  assert.deepEqual(calls, [true, false, true]);
  h.releasePluginWcvPortalOverlay();
  assert.deepEqual(calls, [true, false, true, false]);
});

test('旧宿主缺少 setPortalOverlayOpen 时自动回退 setOverlayActive 并成对释放', () => {
  const overlayCalls = [];
  const h = extractPortalOverlayHarness({
    activePinnedWcvTabKey: 'pinned-tab-1',
    lastHostWcvTabState: { tabKey: 'host-browser-tab-9' },
    api: {
      show() {},
      hide() {},
      setOverlayActive(tk, active) { overlayCalls.push([tk, Boolean(active)]); }
    }
  });

  h.setPluginWcvPortalOverlayReason('media-lightbox', true);
  assert.deepEqual(overlayCalls, [
    ['pinned-tab-1', true],
    ['host-browser-tab-9', true]
  ]);

  h.setPluginWcvPortalOverlayReason('media-lightbox', false);
  assert.deepEqual(overlayCalls, [
    ['pinned-tab-1', true],
    ['host-browser-tab-9', true],
    ['pinned-tab-1', false],
    ['host-browser-tab-9', false]
  ]);
});

test('media-lightbox 连续 open 切图时使用 switchingDialog 避免触发 false->true 闪烁', () => {
  assert.match(LIGHTBOX_SRC, /let switchingDialog = false;/);
  assert.match(LIGHTBOX_SRC, /if \(!switchingDialog\) options\.onVisibilityChange\?\.\(false\);/);
  assert.match(LIGHTBOX_SRC, /if \(!wasOpen && currentDialog\) options\.onVisibilityChange\?\.\(true\);/);
  assert.match(LIGHTBOX_SRC, /else if \(wasOpen && !currentDialog\) options\.onVisibilityChange\?\.\(false\);/);
});

test('media-lightbox 使用不透明基底防止背后聊天文字穿透并支持点击空白处零误触退出', () => {
  assert.match(LIGHTBOX_SRC, /--media-base-opaque:#0c1016;/);
  assert.match(LIGHTBOX_SRC, /--media-base-opaque:#eef2f7;/);
  assert.match(LIGHTBOX_SRC, /dialog\s*\{[\s\S]*?background-color:var\(--media-base-opaque\);[\s\S]*?background-image:linear-gradient\(var\(--media-bg\),var\(--media-bg\)\);/);
  assert.match(LIGHTBOX_SRC, /\[data-stage\]\s*\{[\s\S]*?background-color:var\(--media-base-opaque\);[\s\S]*?radial-gradient\(/);
  assert.match(LIGHTBOX_SRC, /const isBlankTarget = event\.target === dialog \|\| event\.target === stage;/);
  assert.match(LIGHTBOX_SRC, /if \(isBlankTarget && !hadRateMenuOpen && !wasSuppressed && matchedDown\) \{\s*dispose\(\);\s*\}/);
  assert.match(LIGHTBOX_SRC, /Math\.hypot\(event\.clientX - blankPointerDown\.x, event\.clientY - blankPointerDown\.y\) > 6/);
  assert.match(LIGHTBOX_SRC, /const endDrag = \(\) => \{[\s\S]*?drag = null;\s*blankPointerDown = null;\s*suppressNextBlankClick = true;/);
});
