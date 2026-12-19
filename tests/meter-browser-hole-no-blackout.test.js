'use strict';

/**
 * Issue #354 回归测试：
 * Antigravity v2.42.0 内置浏览器在 AI 接管操作期间，宿主将 browserWcv 置于主渲染层下方，
 * 并通过 .browser-hole-ancestor 与 [data-browser-hole] 在主渲染层挖出透明通道。
 * 验证插件的工作区底色统一规则与动态背景全屏模式均不得用不透明底色遮挡挖洞祖先链或洞口区域。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const MAIN_SRC = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'main.js'), 'utf8');
const DYNBG_SRC = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'dynamic-bg.js'), 'utf8');

test('Issue #354: ensureHostWorkspaceStyles 严格保护 .browser-hole-ancestor 与激活挖洞祖先链保持透明', () => {
  assert.match(
    MAIN_SRC,
    /\.agy-sheet:not\(\.browser-hole-ancestor\):not\(\[data-browser-hole\]\):not\(\[data-ag-browser-hole-anc="true"\]\)/,
    '.agy-sheet 底色规则必须排除 .browser-hole-ancestor 与挖洞祖先标记'
  );
  assert.match(
    MAIN_SRC,
    /\[data-testid="aux-pane-split"\]:not\(\.browser-hole-ancestor\):not\(\[data-browser-hole\]\):not\(\[data-ag-browser-hole-anc="true"\]\)/,
    'aux-pane-split 底色规则必须排除 .browser-hole-ancestor 与挖洞祖先标记'
  );
  assert.match(
    MAIN_SRC,
    /:not\(\[data-ag-browser-hole-active="true"\]\)\s+\.agy-sheet/,
    '存在激活浏览器挖洞时严禁给 .agy-sheet 强刷不透明底色'
  );
  assert.match(
    MAIN_SRC,
    /\.browser-hole-ancestor,\[data-browser-hole\]:not\(\[data-browser-hole="false"\]\)\{background-color:transparent !important;background-image:none !important;\}/,
    '应显式保障 .browser-hole-ancestor 与激活 [data-browser-hole] 为透明'
  );
});

test('Issue #354: dynamic-bg 动态背景在浏览器挖洞激活时保持根祖先透明并用 evenodd 多边形裁空洞口', () => {
  assert.match(
    DYNBG_SRC,
    /html\.ag-dynbg-active:not\(\.browser-hole-ancestor\):not\(\[data-ag-browser-hole-active="true"\]\)/,
    '动态背景根容器实色背景必须排除 .browser-hole-ancestor 与 data-ag-browser-hole-active'
  );
  assert.match(
    DYNBG_SRC,
    /polygon\(evenodd,\s*0px 0px/,
    '动态背景 Canvas 在检测到可见 [data-browser-hole] 时应生成 evenodd 挖洞裁剪路径'
  );
});
