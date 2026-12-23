'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');
const starBadgeUi = require('../src/renderer/star-founder-badge.js');

function parseHexToRgb(hex) {
  const clean = String(hex || '').trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return {
      r: parseInt(clean[0] + clean[0], 16),
      g: parseInt(clean[1] + clean[1], 16),
      b: parseInt(clean[2] + clean[2], 16)
    };
  }
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return {
      r: parseInt(clean.slice(0, 2), 16),
      g: parseInt(clean.slice(2, 4), 16),
      b: parseInt(clean.slice(4, 6), 16)
    };
  }
  throw new Error(`Invalid hex color: ${hex}`);
}

function srgbChannelToLinear(channel255) {
  const s = channel255 / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

function relativeLuminance(hex) {
  const { r, g, b } = parseHexToRgb(hex);
  return (
    0.2126 * srgbChannelToLinear(r) +
    0.7152 * srgbChannelToLinear(g) +
    0.0722 * srgbChannelToLinear(b)
  );
}

function contrastRatio(fg, bg) {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function extractCssBlockBySelectorSnippet(css, selectorSnippet) {
  const blocks = [];
  const ruleRe = /([^{}]+)\{([^{}]*)\}/g;
  let match;
  while ((match = ruleRe.exec(css)) !== null) {
    const sel = match[1].trim();
    const body = match[2].trim();
    if (sel.includes(selectorSnippet)) {
      blocks.push({ selector: sel, body });
    }
  }
  return blocks;
}

function parseCssDeclarations(body) {
  const map = new Map();
  for (const part of String(body || '').split(';')) {
    const idx = part.indexOf(':');
    if (idx <= 0) continue;
    const prop = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim().replace(/\s*!important\s*$/i, '');
    if (prop) map.set(prop, val);
  }
  return map;
}

test('1. WCAG 2.1 contrastRatio: light mode Founder Gold token hierarchy strictly meets >=10 / >=5.5 / >=4.5', () => {
  const tokens = starBadgeUi.FOUNDER_GOLD_THEME_TOKENS;
  assert.ok(tokens && tokens.light && tokens.dark, 'FOUNDER_GOLD_THEME_TOKENS must export light and dark token sets');

  const L = tokens.light;
  const mainSurfaces = [L.bgCanvas, L.bgChrome, L.bgCard, L.bgElevated];
  const badgeSurfaces = [L.bgPillStart, L.bgPillEnd, L.bgNameplateMid];

  // 主文本相对浅底对比度 >= 10（实测 >= 15）
  for (const bg of [...mainSurfaces, ...badgeSurfaces]) {
    const ratio = contrastRatio(L.textPrimary, bg);
    assert.ok(
      ratio >= 12,
      `Light mode primary text ${L.textPrimary} on ${bg} must be >= 12:1 (got ${ratio.toFixed(2)}:1)`
    );
  }

  // 次级文本相对浅底对比度 >= 5.5（实测 >= 6.6）
  for (const bg of [...mainSurfaces, ...badgeSurfaces]) {
    const ratio = contrastRatio(L.textSecondary, bg);
    assert.ok(
      ratio >= 6.5,
      `Light mode secondary text ${L.textSecondary} on ${bg} must be >= 6.5:1 (got ${ratio.toFixed(2)}:1)`
    );
  }

  // 弱提示文本与辅助文本对比度 >= 4.5（主表面 >= 4.8）
  for (const bg of mainSurfaces) {
    const mutedRatio = contrastRatio(L.textMuted, bg);
    const faintRatio = contrastRatio(L.textFaint, bg);
    assert.ok(
      mutedRatio >= 5.5,
      `Light mode muted text ${L.textMuted} on ${bg} must be >= 5.5:1 (got ${mutedRatio.toFixed(2)}:1)`
    );
    assert.ok(
      faintRatio >= 4.8,
      `Light mode faint text ${L.textFaint} on ${bg} must be >= 4.8:1 (got ${faintRatio.toFixed(2)}:1)`
    );
  }
  for (const bg of badgeSurfaces) {
    const faintOnBadge = contrastRatio(L.textFaint, bg);
    assert.ok(
      faintOnBadge >= 4.5,
      `Light mode faint text ${L.textFaint} on badge surface ${bg} must be >= 4.5:1 (got ${faintOnBadge.toFixed(2)}:1)`
    );
  }

  // 金色强调文字 / 徽章文字 / 序号文字对比度 >= 4.5（实测 >= 5.5）
  for (const goldFg of [L.goldText, L.goldTextStrong, L.goldSerialText]) {
    for (const bg of [...mainSurfaces, ...badgeSurfaces]) {
      const ratio = contrastRatio(goldFg, bg);
      assert.ok(
        ratio >= 5.5,
        `Light mode gold text ${goldFg} on ${bg} must be >= 5.5:1 (got ${ratio.toFixed(2)}:1)`
      );
    }
  }

  // 状态语义色（正常/预警/告警）与开关滑块对比度 >= 4.5
  for (const statusFg of [L.statusOk, L.statusWarn, L.statusBad]) {
    for (const bg of mainSurfaces) {
      const ratio = contrastRatio(statusFg, bg);
      assert.ok(
        ratio >= 4.5,
        `Light mode status text ${statusFg} on ${bg} must be >= 4.5:1 (got ${ratio.toFixed(2)}:1)`
      );
    }
  }
  assert.ok(
    contrastRatio('#FFFFFF', L.goldAccent) >= 4.5,
    `White switch knob/text on ${L.goldAccent} must be >= 4.5:1`
  );

  // 非文本图形/进度条金色相对浅色底满足 WCAG 2.1 非文本 3.0:1
  for (const bg of [L.bgCanvas, L.bgCard, L.bgElevated]) {
    const graphicRatio = contrastRatio(L.goldGraphic, bg);
    assert.ok(
      graphicRatio >= 3.0,
      `Light mode gold graphic ${L.goldGraphic} on ${bg} must be >= 3.0:1 (got ${graphicRatio.toFixed(2)}:1)`
    );
  }
});

test('2. WCAG 2.1 contrastRatio: dark mode Founder Gold preserves deep black-gold contrast >= 4.5 without regression', () => {
  const D = starBadgeUi.FOUNDER_GOLD_THEME_TOKENS.dark;
  const darkSurfaces = [D.bgCanvas, D.bgChrome, D.bgCard, D.bgElevated];

  for (const bg of darkSurfaces) {
    assert.ok(contrastRatio(D.textPrimary, bg) >= 12, `Dark primary ${D.textPrimary} on ${bg} must be >= 12:1`);
    assert.ok(contrastRatio(D.textSecondary, bg) >= 8, `Dark secondary ${D.textSecondary} on ${bg} must be >= 8:1`);
    assert.ok(contrastRatio(D.textMuted, bg) >= 5.5, `Dark muted ${D.textMuted} on ${bg} must be >= 5.5:1`);
    assert.ok(contrastRatio(D.textFaint, bg) >= 4.5, `Dark faint ${D.textFaint} on ${bg} must be >= 4.5:1`);
    assert.ok(contrastRatio(D.goldText, bg) >= 10, `Dark goldText ${D.goldText} on ${bg} must be >= 10:1`);
    assert.ok(contrastRatio(D.goldTextStrong, bg) >= 12, `Dark goldTextStrong ${D.goldTextStrong} on ${bg} must be >= 12:1`);
    assert.ok(contrastRatio(D.goldAccent, bg) >= 8, `Dark goldAccent ${D.goldAccent} on ${bg} must be >= 8:1`);
  }
});

test('3. CSS rules across Compact, Full 12-card/Request Table, Settings, Topbar Capsule and Profile Home enforce WCAG AA+ in light Founder Gold', () => {
  const css = starBadgeUi.buildStarBadgeCss();

  // (A) 精简模式 (#ag-compact-right-pane-root) 浅色流光金变量实测对比度校验
  const compactBlocks = extractCssBlockBySelectorSnippet(
    css,
    '#ag-compact-right-pane-root[data-theme="light"]:not([data-panel-tone="dark"])[data-founder-gold-theme="true"]'
  );
  assert.ok(compactBlocks.length >= 1, 'Compact light Founder Gold CSS rule must exist');
  const cpVars = parseCssDeclarations(compactBlocks[0].body);
  const cpBg = cpVars.get('--ag-cp-bg');
  const cpCardBg = cpVars.get('--ag-cp-card-bg');
  assert.ok(cpBg && cpCardBg, 'Compact light Founder Gold must define --ag-cp-bg and --ag-cp-card-bg');
  for (const bg of [cpBg, cpCardBg]) {
    assert.ok(contrastRatio(cpVars.get('--ag-cp-text'), bg) >= 10, 'Compact --ag-cp-text must be >= 10:1');
    assert.ok(contrastRatio(cpVars.get('--ag-cp-sub'), bg) >= 5.5, 'Compact --ag-cp-sub must be >= 5.5:1');
    assert.ok(contrastRatio(cpVars.get('--ag-cp-muted'), bg) >= 4.5, 'Compact --ag-cp-muted must be >= 4.5:1');
    assert.ok(contrastRatio(cpVars.get('--ag-cp-faint'), bg) >= 4.5, 'Compact --ag-cp-faint must be opaque hex >= 4.5:1');
    assert.ok(contrastRatio(cpVars.get('--ag-cp-accent'), bg) >= 4.5, 'Compact --ag-cp-accent must be >= 4.5:1');
  }

  // 确保精简模式上下分区未被附加 overflow: hidden，避免裁切下拉菜单与额度预测悬浮框
  const cpPartBlocks = extractCssBlockBySelectorSnippet(css, '[data-founder-gold-theme="true"] .ag-cp-part-top');
  assert.ok(cpPartBlocks.length >= 1, '.ag-cp-part-top Founder Gold rule must exist');
  for (const b of cpPartBlocks) {
    const decls = parseCssDeclarations(b.body);
    assert.notEqual(decls.get('overflow'), 'hidden', '.ag-cp-part-top/.ag-cp-part-bottom must not set overflow:hidden');
  }

  // (B) 宿主设置页激活分段按钮 (.ag-ns-seg-btn.is-active) 绝不泄漏浅黄 #ffe4a1 到浅色白底
  const lightSegActiveBlocks = extractCssBlockBySelectorSnippet(
    css,
    ':host([data-theme="light"]:not([data-panel-tone="dark"])[data-founder-gold-theme="true"]) .ag-ns-seg-btn.is-active'
  );
  assert.ok(lightSegActiveBlocks.length >= 1, 'Light Founder Gold override for .ag-ns-seg-btn.is-active must exist');
  const segActiveDecls = parseCssDeclarations(lightSegActiveBlocks[0].body);
  const segActiveColor = segActiveDecls.get('color');
  assert.ok(segActiveColor, '.ag-ns-seg-btn.is-active light override must define color');
  assert.ok(
    contrastRatio(segActiveColor, '#FFFFFF') >= 5.5,
    `.ag-ns-seg-btn.is-active light color ${segActiveColor} on #FFFFFF must be >= 5.5:1`
  );

  // 设置页主体变量校验
  const nsBlocks = extractCssBlockBySelectorSnippet(
    css,
    '.ag-ns-page[data-panel-tone="light"][data-founder-gold-theme="true"]'
  );
  assert.ok(nsBlocks.length >= 1, 'Settings page light Founder Gold variable block must exist');
  const nsVars = parseCssDeclarations(nsBlocks[0].body);
  for (const bg of [nsVars.get('--ag-ns-surface'), nsVars.get('--ag-ns-bg-card'), '#FFFFFF']) {
    assert.ok(contrastRatio(nsVars.get('--ag-ns-text-primary'), bg) >= 10);
    assert.ok(contrastRatio(nsVars.get('--ag-ns-text-secondary'), bg) >= 5.5);
    assert.ok(contrastRatio(nsVars.get('--ag-ns-text-muted'), bg) >= 4.5);
    assert.ok(contrastRatio(nsVars.get('--ag-ns-glass-tab-text-active'), bg) >= 5.5);
  }

  // (C) 完整面板 12 卡 (#fsp-root) 与请求表继承变量 (#panel)
  const fspBlocks = extractCssBlockBySelectorSnippet(
    css,
    ':host([data-theme="light"]:not([data-panel-tone="dark"])[data-founder-gold-theme="true"]) #fsp-root'
  );
  assert.ok(fspBlocks.length >= 1, 'Full panel #fsp-root light Founder Gold block must exist');
  const fspVars = parseCssDeclarations(fspBlocks[0].body);
  for (const bg of [fspVars.get('--fsp-canvas'), fspVars.get('--fsp-chrome'), fspVars.get('--fsp-card'), fspVars.get('--fsp-raise')]) {
    assert.ok(contrastRatio(fspVars.get('--fsp-t1'), bg) >= 10, `#fsp-root --fsp-t1 on ${bg} must be >= 10:1`);
    assert.ok(contrastRatio(fspVars.get('--fsp-t2'), bg) >= 5.5, `#fsp-root --fsp-t2 on ${bg} must be >= 5.5:1`);
    assert.ok(contrastRatio(fspVars.get('--fsp-t3'), bg) >= 4.5, `#fsp-root --fsp-t3 on ${bg} must be >= 4.5:1`);
    assert.ok(contrastRatio(fspVars.get('--fsp-ui-accent'), bg) >= 4.5, `#fsp-root --fsp-ui-accent on ${bg} must be >= 4.5:1`);
  }

  // (D) 个人主页与统计页 (#ag-profile-home-page / #ag-context-insights-page)
  const profileBlocks = extractCssBlockBySelectorSnippet(
    css,
    '#ag-profile-home-page[data-ag-page-theme="light"][data-founder-gold-theme="true"]'
  );
  assert.ok(profileBlocks.length >= 1, 'Personal Home light Founder Gold block must exist');
  const pfVars = parseCssDeclarations(profileBlocks[0].body);
  for (const bg of [pfVars.get('--ag-si-page-bg'), pfVars.get('--card'), pfVars.get('--popover')]) {
    assert.ok(contrastRatio(pfVars.get('--foreground'), bg) >= 10);
    assert.ok(contrastRatio(pfVars.get('--muted-foreground'), bg) >= 5.5);
    assert.ok(contrastRatio(pfVars.get('--ag-host-fg-muted'), bg) >= 4.5);
  }

  // (E) 顶栏/精简右栏创世胶囊 (.ag-star-corner-pill.is-founder) 与赛博铭牌 (.ag-star-cyber-nameplate)
  const founderPillBlocks = extractCssBlockBySelectorSnippet(
    css,
    '[data-ag-theme="light"] .ag-star-corner-pill.is-founder'
  );
  assert.ok(founderPillBlocks.length >= 1, 'Explicit light override for .ag-star-corner-pill.is-founder must exist');
  const pillColor = parseCssDeclarations(founderPillBlocks[0].body).get('color');
  assert.ok(contrastRatio(pillColor, '#FBF3DC') >= 5.5 && contrastRatio(pillColor, '#F5E4B8') >= 5.5);

  // (F) 浅色模式流光扫光层降为柔和低透微光 (alpha <= 0.16)
  const lightSweepBlocks = extractCssBlockBySelectorSnippet(
    css,
    ':host([data-theme="light"]:not([data-panel-tone="dark"])[data-founder-gold-theme="true"]) .panel-header-bar::after'
  );
  assert.ok(lightSweepBlocks.length >= 1, 'Light mode sweep sheen override must exist');
  const sweepBg = parseCssDeclarations(lightSweepBlocks[0].body).get('background') || '';
  const alphaMatch = sweepBg.match(/rgba\([^)]*,\s*(0?\.\d+)\s*\)/);
  assert.ok(alphaMatch && Number(alphaMatch[1]) <= 0.16, `Light sweep alpha must be <= 0.16, got: ${sweepBg}`);

  // (G) 顶栏主胶囊 (morph-indicator-toolbar.js) 浅色流光金对比度校验
  const mtbSrc = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'morph-indicator-toolbar.js'), 'utf8');
  const mtbBlocks = extractCssBlockBySelectorSnippet(
    mtbSrc,
    ':host([data-theme="light"]:not([data-panel-tone="dark"])[data-founder-gold-theme="true"]) .ag-v2-mtb-root'
  );
  assert.ok(mtbBlocks.length >= 1, 'Topbar morph capsule light Founder Gold block must exist');
  const mtbVars = parseCssDeclarations(mtbBlocks[0].body);
  const mtbBg = mtbVars.get('--ag-mtb-surface');
  assert.ok(contrastRatio(mtbVars.get('--ag-mtb-text-primary'), mtbBg) >= 10);
  assert.ok(contrastRatio(mtbVars.get('--ag-mtb-text-secondary'), mtbBg) >= 5.5);
  assert.ok(contrastRatio(mtbVars.get('--ag-mtb-text-muted'), mtbBg) >= 4.5);
});

test('4. Renderer bundle & main.js syncFounderGoldThemeAttrs cover dynamic compact mount, personal home, and all settings hosts', () => {
  const mainSrc = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'main.js'), 'utf8');
  const bundleSrc = fs.readFileSync(path.join(ROOT_DIR, 'lib', 'meter-renderer.js'), 'utf8');

  for (const snippet of [
    "docRef?.querySelector?.('[data-ag-compact-overview=\"true\"]')",
    "docRef?.getElementById?.('ag-profile-home-page')",
    "hostSettingsCtrl?.getUsageBillingPageHost?.()",
    '#ag-compact-right-pane-root[data-theme="light"]:not([data-panel-tone="dark"])[data-founder-gold-theme="true"]'
  ]) {
    assert.ok(bundleSrc.includes(snippet), `lib/meter-renderer.js must include ${snippet}`);
  }
  assert.ok(mainSrc.includes('ensureStarBadgeCompactHostStyle();'), 'syncCompactRightPaneAndTopbar must ensure star badge host style on dynamic mount');
});
