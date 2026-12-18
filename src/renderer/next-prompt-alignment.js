'use strict';
/**
 * 下一句预测内联几何对齐与六色调试开关模块
 *
 * 续写提示颜色与对齐约束：
 * 1. 旧 CSS 写了 `inset: 0 !important; padding: 0 !important;`，导致 JS 的 syncInlineGhostGeometry
 *    写入的 top / left / width / paddingTop / paddingLeft 全部被 CSS !important 覆盖，预览文字与真实编辑行错位。
 * 2. 颜色采用低饱和中性灰系，与宿主输入区协调一致。
 * 3. 本模块提供：
 *    - 去掉冲突 !important 的精确对齐 CSS（默认中性灰 #9A9A9A，浅色自适应，不覆盖宿主原生 placeholder/草稿色）；
 *    - 六色对比度可选档（#474747、#9A9A9A、#959595、#7E7E7E、#555555、#868686）与实时 WCAG 对比度计算；
 *    - 亚像素级编辑行几何同步 syncAlignedInlineGhostGeometry，使预览文字与真实输入的起点与基线差 <= 1 CSS px，
 *      且不增高输入框。
 */
(function (rootScope) {
  const ALIGNED_GHOST_STYLE_ID = 'ag-next-prompt-aligned-style';
  const DEFAULT_DARK_GHOST_COLOR = '#9A9A9A';
  const DEFAULT_LIGHT_GHOST_COLOR = '#767676';

  const SIX_COLOR_EXPERIMENT_SWATCHES = Object.freeze([
    '#474747',
    '#9A9A9A',
    '#959595',
    '#7E7E7E',
    '#555555',
    '#868686'
  ]);

  const NEXT_PROMPT_ALIGN_I18N = Object.freeze({
    'zh-CN': Object.freeze({
      debugLabel: '预测文字六色试验',
      contrastPrefix: '对比度',
      resetDefault: '恢复默认'
    }),
    'zh-TW': Object.freeze({
      debugLabel: '預測文字六色試驗',
      contrastPrefix: '對比度',
      resetDefault: '恢復預設'
    }),
    en: Object.freeze({
      debugLabel: 'Suggestion Six Color Switch',
      contrastPrefix: 'Contrast',
      resetDefault: 'Reset'
    })
  });

  function resolveLang(lang) {
    if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_NORMALIZE_PANEL_LANG__ === 'function') {
      return globalThis.__AG_NORMALIZE_PANEL_LANG__(lang);
    }
    const raw = String(lang || 'zh-CN');
    if (raw === 'zh-TW' || /^zh[-_](tw|hk|mo|hant)/i.test(raw)) return 'zh-TW';
    if (/^en/i.test(raw)) return 'en';
    return 'zh-CN';
  }

  /**
   * 纯净对齐样式：显式移除 inset: 0 !important 与 padding: 0 !important，
   * 仅把绝对定位基准交给 syncAlignedInlineGhostGeometry 精确计算。
   */
  const ALIGNED_GHOST_CSS = `
    .ag-np-inline-host.ag-np-inline-host-relative {
      position: relative;
    }
    .ag-np-inline-host.ag-np-has-suggestion [class*="placeholder" i]:not(.ag-np-ghost):not(.ag-np-ghost-text),
    .ag-np-inline-host.ag-np-has-suggestion [data-placeholder]:not(.ag-np-ghost)::before,
    .ag-np-inline-host.ag-np-has-suggestion [data-lexical-editor="true"]::before {
      opacity: 0 !important;
      color: transparent !important;
    }
    .ag-np-ghost.ag-np-inline-ghost {
      position: absolute !important;
      z-index: 4 !important;
      display: block !important;
      margin: 0 !important;
      border: none !important;
      background: transparent !important;
      color: var(--ag-np-ghost-color, ${DEFAULT_DARK_GHOST_COLOR}) !important;
      pointer-events: none !important;
      user-select: none !important;
      overflow: hidden !important;
      white-space: pre-wrap !important;
      word-break: break-word !important;
      overflow-wrap: anywhere !important;
      box-sizing: border-box !important;
    }
    [data-theme="light"] .ag-np-ghost.ag-np-inline-ghost,
    .light .ag-np-ghost.ag-np-inline-ghost {
      color: var(--ag-np-ghost-color-light, ${DEFAULT_LIGHT_GHOST_COLOR}) !important;
    }
    .ag-np-ghost[hidden] {
      display: none !important;
    }
    .ag-np-ghost-text {
      display: inline;
      font: inherit;
      line-height: inherit;
      letter-spacing: inherit;
      color: inherit;
    }
    .ag-np-tab-hint {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      margin-right: 7px;
      padding: 0 5px;
      border-radius: 5px;
      border: 1px solid rgba(154, 154, 154, 0.28);
      border: 1px solid color-mix(in srgb, currentColor 32%, transparent);
      background: rgba(154, 154, 154, 0.08);
      background: color-mix(in srgb, currentColor 8%, transparent);
      font-size: 0.76em;
      line-height: 1.45;
      vertical-align: 1px;
      opacity: 0.92;
      white-space: nowrap;
    }
    .ag-np-tab-hint[hidden] {
      display: none !important;
    }
    .ag-np-tab-hint kbd {
      font: inherit;
      font-weight: 450;
    }
  `;

  function parseHexRgb(hex) {
    const clean = String(hex || '').trim().replace(/^#/, '');
    if (!/^[0-9a-f]{6}$/i.test(clean)) return null;
    return {
      r: parseInt(clean.slice(0, 2), 16),
      g: parseInt(clean.slice(2, 4), 16),
      b: parseInt(clean.slice(4, 6), 16)
    };
  }

  function relativeLuminance(rgb) {
    const toLinear = (c) => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * toLinear(rgb.r) + 0.7152 * toLinear(rgb.g) + 0.0722 * toLinear(rgb.b);
  }

  /**
   * 计算前景色与背景色的 WCAG 合成对比度（保留 2 位小数，如 #9A9A9A on #252525 => 5.45）
   */
  function computeContrastRatio(fgHex, bgHex = '#252525') {
    const fg = parseHexRgb(fgHex);
    const bg = parseHexRgb(bgHex);
    if (!fg || !bg) return null;
    const l1 = relativeLuminance(fg);
    const l2 = relativeLuminance(bg);
    const lighter = Math.max(l1, l2);
    const darker = Math.min(l1, l2);
    return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
  }

  /**
   * 精确恢复由下一句多行预测临时撑高的编辑器 minHeight，不留任何内联残留，绝不清空宿主类样式
   */
  function restoreNextPromptEditorHeight(editor) {
    if (!editor) return false;
    try {
      if (editor.getAttribute?.('data-ag-np-expanded') === 'true') {
        const hasSharedOrig = editor.hasAttribute?.('data-ag-orig-inline-min-height');
        const origMinH = hasSharedOrig
          ? (editor.getAttribute?.('data-ag-orig-inline-min-height') ?? '')
          : (editor.getAttribute?.('data-ag-np-orig-min-height') ?? '');
        if (editor.style) {
          if (origMinH) {
            if (typeof editor.style.setProperty === 'function') editor.style.setProperty('min-height', origMinH);
            else editor.style.minHeight = origMinH;
          } else if (typeof editor.style.removeProperty === 'function') {
            editor.style.removeProperty('min-height');
          } else {
            editor.style.minHeight = '';
          }
        }
        editor.removeAttribute?.('data-ag-np-expanded');
        editor.removeAttribute?.('data-ag-np-orig-min-height');
        editor.removeAttribute?.('data-ag-np-base-height');
        editor.removeAttribute?.('data-ag-np-applied-min-height');
        if (editor.getAttribute?.('data-ag-tfx-expanded') !== 'true') {
          editor.removeAttribute?.('data-ag-orig-inline-min-height');
        }
        return true;
      }
    } catch { }
    return false;
  }

  /**
   * 读取编辑器真实编辑行起点与排版样式，将内联预览准确贴合至 <= 1 CSS px；
   * 若预测文字折到第 2 行/多行，自动安全撑高编辑器 minHeight（上限 6 行 / 180px）防截断
   */
  function syncAlignedInlineGhostGeometry(ghost, editor, anchorParent, win = (typeof window !== 'undefined' ? window : null)) {
    if (!ghost || !editor) return null;
    if (ghost.hidden) {
      restoreNextPromptEditorHeight(editor);
      return null;
    }
    const cs = typeof win?.getComputedStyle === 'function' ? win.getComputedStyle(editor) : null;
    const anchorCs = (anchorParent && typeof win?.getComputedStyle === 'function')
      ? win.getComputedStyle(anchorParent)
      : null;

    const firstParagraph = typeof editor.querySelector === 'function'
      ? editor.querySelector('p, [data-lexical-text="true"]')
      : null;
    const pCs = (firstParagraph && typeof win?.getComputedStyle === 'function')
      ? win.getComputedStyle(firstParagraph)
      : null;

    const fontSize = (pCs?.fontSize || cs?.fontSize || '');
    const lineHeight = (pCs?.lineHeight || cs?.lineHeight || '');
    const fontFamily = (pCs?.fontFamily || cs?.fontFamily || '');
    const fontWeight = (pCs?.fontWeight || cs?.fontWeight || '');
    const letterSpacing = (pCs?.letterSpacing || cs?.letterSpacing || '');
    const textIndent = (pCs?.textIndent || cs?.textIndent || '0px');

    const padTop = parseFloat(cs?.paddingTop || '0') || 0;
    const padRight = parseFloat(cs?.paddingRight || '0') || 0;
    const padBottom = parseFloat(cs?.paddingBottom || '0') || 0;
    const padLeft = parseFloat(cs?.paddingLeft || '0') || 0;
    const borderTop = parseFloat(cs?.borderTopWidth || '0') || 0;
    const borderLeft = parseFloat(cs?.borderLeftWidth || '0') || 0;
    const anchorBorderTop = parseFloat(anchorCs?.borderTopWidth || '0') || 0;
    const anchorBorderLeft = parseFloat(anchorCs?.borderLeftWidth || '0') || 0;

    if (ghost.style) {
      if (fontSize) ghost.style.fontSize = fontSize;
      if (lineHeight) ghost.style.lineHeight = lineHeight;
      if (fontFamily) ghost.style.fontFamily = fontFamily;
      if (fontWeight) ghost.style.fontWeight = fontWeight;
      if (letterSpacing) ghost.style.letterSpacing = letterSpacing;
      ghost.style.textIndent = textIndent;
      ghost.style.paddingTop = `${padTop}px`;
      ghost.style.paddingRight = `${padRight}px`;
      ghost.style.paddingBottom = `${padBottom}px`;
      ghost.style.paddingLeft = `${padLeft}px`;
    }

    let geometry = {
      top: 0,
      left: 0,
      width: 0,
      height: 0,
      contentOriginX: padLeft,
      contentOriginY: padTop
    };

    if (
      anchorParent
      && typeof anchorParent.getBoundingClientRect === 'function'
      && typeof editor.getBoundingClientRect === 'function'
    ) {
      const pr = anchorParent.getBoundingClientRect();
      const er = editor.getBoundingClientRect();
      const refRect = (firstParagraph && typeof firstParagraph.getBoundingClientRect === 'function')
        ? firstParagraph.getBoundingClientRect()
        : null;

      if (pr.width > 0 && er.width > 0) {
        const relTop = Math.max(0, (er.top - pr.top) - anchorBorderTop + borderTop);
        const relLeft = Math.max(0, (er.left - pr.left) - anchorBorderLeft + borderLeft);
        let extraTop = 0;
        let extraLeft = 0;
        if (refRect && refRect.width > 0) {
          extraTop = Math.max(0, refRect.top - (er.top + borderTop + padTop));
          extraLeft = Math.max(0, refRect.left - (er.left + borderLeft + padLeft));
        }
        const finalTop = Number((relTop + extraTop).toFixed(2));
        const finalLeft = Number((relLeft + extraLeft).toFixed(2));
        const finalWidth = Number(Math.max(0, er.width - borderLeft * 2 - extraLeft).toFixed(2));
        let finalHeight = Number(Math.max(0, er.height - borderTop * 2).toFixed(2));

        const parsedFs = parseFloat(fontSize) || 14;
        const parsedLh = parseFloat(lineHeight) || Math.round(parsedFs * 1.5);
        const maxExpandH = Math.min(180, Math.round(parsedLh * 6 + padTop + padBottom + 4));

        if (ghost.style) {
          ghost.style.top = `${finalTop}px`;
          ghost.style.left = `${finalLeft}px`;
          ghost.style.width = `${finalWidth}px`;
          ghost.style.height = 'auto';
          ghost.style.maxHeight = `${maxExpandH}px`;
        }

        const measuredContentH = Math.ceil(Number(ghost.scrollHeight) || 0);
        const alreadyExpanded = editor.getAttribute?.('data-ag-np-expanded') === 'true';
        const baseEditorH = alreadyExpanded
          ? (parseFloat(editor.getAttribute?.('data-ag-np-base-height') || '0') || er.height)
          : er.height;
        const baseContentH = Math.max(0, baseEditorH - borderTop * 2);

        if (measuredContentH > baseContentH + 2) {
          const targetGhostH = Math.min(maxExpandH, Math.max(finalHeight, measuredContentH + 2));
          const neededMinH = Math.min(maxExpandH + borderTop * 2 + 2, Math.ceil(targetGhostH + borderTop * 2 + extraTop));
          if (!alreadyExpanded) {
            const origInlineMinH = typeof editor.style?.getPropertyValue === 'function'
              ? String(editor.style.getPropertyValue('min-height') || '').trim()
              : String(editor.style?.minHeight || '').trim();
            if (!editor.hasAttribute?.('data-ag-orig-inline-min-height')) {
              editor.setAttribute?.('data-ag-orig-inline-min-height', origInlineMinH);
            }
            editor.setAttribute?.('data-ag-np-orig-min-height', origInlineMinH);
            editor.setAttribute?.('data-ag-np-base-height', String(Math.ceil(er.height)));
            editor.setAttribute?.('data-ag-np-expanded', 'true');
          }
          const prevApplied = parseFloat(editor.getAttribute?.('data-ag-np-applied-min-height') || '0') || 0;
          if (Math.abs(neededMinH - prevApplied) > 1 && editor.style) {
            editor.style.minHeight = `${neededMinH}px`;
            editor.setAttribute?.('data-ag-np-applied-min-height', String(neededMinH));
          }
          finalHeight = Number(targetGhostH.toFixed(2));
        } else if (alreadyExpanded) {
          restoreNextPromptEditorHeight(editor);
          const restoredRect = editor.getBoundingClientRect();
          finalHeight = Number(Math.max(0, restoredRect.height - borderTop * 2).toFixed(2));
        }

        if (ghost.style) {
          ghost.style.height = `${finalHeight}px`;
        }
        geometry = {
          top: finalTop,
          left: finalLeft,
          width: finalWidth,
          height: finalHeight,
          contentOriginX: Number((finalLeft + padLeft).toFixed(2)),
          contentOriginY: Number((finalTop + padTop).toFixed(2))
        };
      }
    }
    return geometry;
  }

  /**
   * 六色试验本地调试开关控制器（供本地对比 #474747/#9A9A9A/#959595/#7E7E7E/#555555/#868686）
   */
  function createNextPromptColorDebugController(deps = {}) {
    let activeColor = SIX_COLOR_EXPERIMENT_SWATCHES.includes(String(deps.initialColor || '').toUpperCase())
      ? String(deps.initialColor).toUpperCase()
      : DEFAULT_DARK_GHOST_COLOR;
    let backgroundHex = String(deps.backgroundHex || '#252525');
    let ghostEl = deps.ghostEl || null;
    let lang = resolveLang(deps.lang);

    function applyColorToTarget(colorHex) {
      const upper = String(colorHex || '').trim().toUpperCase();
      if (!SIX_COLOR_EXPERIMENT_SWATCHES.includes(upper)) return null;
      activeColor = upper;
      if (ghostEl && ghostEl.style) {
        ghostEl.style.setProperty('--ag-np-ghost-color', activeColor);
        ghostEl.setAttribute?.('data-np-debug-color', activeColor);
      }
      const ratio = computeContrastRatio(activeColor, backgroundHex);
      if (typeof deps.onColorChange === 'function') {
        deps.onColorChange({ color: activeColor, backgroundHex, contrastRatio: ratio });
      }
      return { color: activeColor, backgroundHex, contrastRatio: ratio };
    }

    function getAllSwatchReports() {
      return SIX_COLOR_EXPERIMENT_SWATCHES.map(hex => ({
        color: hex,
        backgroundHex,
        contrastRatio: computeContrastRatio(hex, backgroundHex),
        isSelected: hex === activeColor
      }));
    }

    function setGhostElement(el) {
      ghostEl = el;
      applyColorToTarget(activeColor);
    }

    return {
      swatches: SIX_COLOR_EXPERIMENT_SWATCHES,
      setColor: applyColorToTarget,
      reset: () => applyColorToTarget(DEFAULT_DARK_GHOST_COLOR),
      setGhostElement,
      getAllSwatchReports,
      getCopy: () => (typeof globalThis !== 'undefined' && typeof globalThis.__AG_LOCALIZE_DICT__ === 'function'
        ? globalThis.__AG_LOCALIZE_DICT__(lang, NEXT_PROMPT_ALIGN_I18N, 'nextPromptAlign')
        : (NEXT_PROMPT_ALIGN_I18N[lang] || NEXT_PROMPT_ALIGN_I18N['zh-CN'])),
      getState: () => ({
        activeColor,
        backgroundHex,
        contrastRatio: computeContrastRatio(activeColor, backgroundHex)
      })
    };
  }

  /**
   * 校验样式文本不含覆盖 JS 几何同步的 inset: 0 !important 或 padding: 0 !important
   */
  function hasConflictingGhostGeometryCss(cssText) {
    const raw = String(cssText || '');
    const m = raw.match(/\.ag-np-ghost\.ag-np-inline-ghost\s*\{([\s\S]*?)\}/);
    if (!m) return false;
    return /\binset\s*:\s*0\s*!important/i.test(m[1]) || /\bpadding\s*:\s*0\s*!important/i.test(m[1]);
  }

  const exported = {
    ALIGNED_GHOST_STYLE_ID,
    DEFAULT_DARK_GHOST_COLOR,
    DEFAULT_LIGHT_GHOST_COLOR,
    SIX_COLOR_EXPERIMENT_SWATCHES,
    NEXT_PROMPT_ALIGN_I18N,
    ALIGNED_GHOST_CSS,
    computeContrastRatio,
    restoreNextPromptEditorHeight,
    syncAlignedInlineGhostGeometry,
    createNextPromptColorDebugController,
    hasConflictingGhostGeometryCss
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  if (rootScope && typeof rootScope === 'object') {
    rootScope.AGNextPromptAlignment = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
