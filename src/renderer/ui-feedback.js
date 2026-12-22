/**
 * 统一界面交互反馈公共模块 (ui-feedback.js)
 *
 * 职责：
 * 1. 提供全插件统一的交互反馈公共 CSS（悬停手型与亮度、纯 CSS :active 按压反馈、
 *    :focus-visible 焦点框、禁用态灰显与禁用光标、加载态旋转、拖拽态半透明投影、3 秒 Toast）；
 * 2. 提供公共异步按钮反馈函数 runWithFeedback(button, asyncFn, opts)，
 *    确保所有异步按钮在 100ms 内进入加载与防重复点击状态，完成后弹出 3 秒自动消失的结果提示，
 *    失败后恢复按钮可点击并写明原因；
 * 3. 可同时注入到宿主 Light DOM 与各独立 Shadow DOM，避免每个按钮和视图各写一套。
 */
const {
  AG_UI_FEEDBACK_STYLE_ID,
  AG_UI_FEEDBACK_CSS,
  ensureUiFeedbackStyles,
  syncUiFeedbackVisibilityState,
  showFeedbackToast,
  dismissFeedbackToast,
  runWithFeedback
} = (function () {
  'use strict';

  const AG_UI_FEEDBACK_STYLE_ID = 'ag-ui-feedback-common-style';
  const GLOBAL_TOAST_ID = 'ag-global-feedback-toast';

  // 用 :where() 将开关排除子句降为零权重，避免抬高全局 button:active 优先级覆盖组件自身的 transform 位移（采用链式 :not() 避免括号内逗号干扰选择器列表拆分）
  const SWITCH_NOT_CLAUSE = ':where(:not([role="switch"]):not(.ag-ns-switch):not(.ctx-ext-switch):not(.ctx-switch):not(.toggle-switch):not(.ag-action-switch))';

  const SWITCH_EXPLICIT_SELS = [
    '[role="switch"]',
    '.ag-ns-switch',
    '.ctx-ext-switch',
    '.ctx-switch',
    '.toggle-switch',
    '.ag-action-switch'
  ];

  const INTERACTIVE_BASE_SEL = [
    `button${SWITCH_NOT_CLAUSE}`,
    'a[href]',
    'summary',
    '[role="button"]:not(.ag-cp-row):not(.ag-cp-seg)',
    '[role="tab"]',
    '[role="menuitem"]',
    '[role="option"]',
    '[role="combobox"]',
    'select',
    'input[type="radio"]',
    '[data-ag-interactive="true"]',
    '.ag-dropdown-trigger',
    '.ag-dropdown-item',
    '.ag-ns-dd-trigger',
    '.ag-ns-dd-item',
    '.ag-ph-select-trigger',
    '.ag-ci-select-trigger',
    '.ag-ts-opt',
    '.ag-ci-menu-option',
    '.ag-ci-heat-cell',
    '.ag-ci-tally-row',
    '.ag-ci-session-card',
    '.ag-ci-filter-chip',
    '.ag-ci-group-chip',
    '.ag-ci-pager-btn',
    '.ag-ph-heat-cell',
    '.ag-ph-tab',
    '.ag-ph-btn',
    '.ag-ph-pill',
    '.rt-btn',
    '.rt-seg-btn',
    '.rt-pill',
    '.rt-sort-th',
    '.rt-row',
    'tr.r',
    '.wb-t',
    '.sgd.fsp-seg',
    'canvas.overlay',
    '.rsd-trigger',
    '.rsd-option',
    '.om-st-tab',
    '.om-st-more-btn',
    '.om-st-more-item',
    '.plan-summary-price-badge',
    '.quota-help-btn',
    '#heat-legend-scale',
    '.dial-wrapper',
    '.ctx-trend-quick-row',
    '.ctx-widget-drag-handle',
    '.ag-widget-drag-handle',
    '.ctx-widget-resize-handle',
    '.ag-widget-resize-handle',
    '.ctx-widget-resize-edge',
    '.ag-widget-resize-edge',
    'svg rect[style*="cursor"]',
    'svg circle[style*="cursor"]',
    'rect[data-step-idx]',
    'circle[data-step-idx]',
    '.om-trace-bar',
    'svg rect',
    'svg circle',
    '.heat-cell',
    '.heat-dot',
    '.heat-day-cell',
    '.color-swatch',
    '.color-pill',
    '.swatch-btn',
    '.ag-ns-row.is-switch-row',
    '.ag-ac-icon-btn',
    '.ag-ac-id-email-btn',
    '.ag-ns-btn',
    '.ag-ns-seg-btn',
    '.ag-ns-theme-orb',
    '.ag-ns-color-item',
    '.ag-ns-cand-chip',
    '.ag-cm-host-nav-item',
    '.ctx-tab-btn',
    '.switch-pill-btn',
    '.save-default-btn',
    '.panel-icon-btn',
    '.ctx-action-pill',
    '.ctx-seg-btn',
    '.tl-filter-chip',
    '.ctx-widget-ctrl-btn',
    '.tfl-action-link',
    '[data-ag-turn-footer-btn]'
  ];

  const TEXT_INPUT_BASE_SEL = [
    'input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="range"]):not([type="color"])',
    'textarea'
  ];

  function prefixSelectors(sels, suffix, scopePrefix = '') {
    return sels.map((s) => `${scopePrefix}${s}${suffix}`).join(',\n');
  }

  function buildFeedbackCss(scopePrefix = '') {
    const hoverTargets = prefixSelectors(
      INTERACTIVE_BASE_SEL.filter((s) => !s.includes('ag-ns-row.is-switch-row')),
      ':hover:not(:disabled):not([aria-disabled="true"])',
      scopePrefix
    );
    const activeTargets = prefixSelectors(
      INTERACTIVE_BASE_SEL.filter((s) => !s.includes('resize') && !s.includes('ag-ns-row.is-switch-row') && !s.startsWith('svg ') && s !== '.rt-row' && s !== 'tr.r' && s !== '.wb-t' && s !== '.sgd.fsp-seg' && s !== 'canvas.overlay'),
      ':active:not(:disabled):not([aria-disabled="true"])',
      scopePrefix
    );
    const activeSubtleTargets = [
      `${scopePrefix}.ctx-widget-resize-edge:active`,
      `${scopePrefix}.ag-widget-resize-edge:active`,
      `${scopePrefix}.ctx-widget-resize-handle:active`,
      `${scopePrefix}.ag-widget-resize-handle:active`,
      `${scopePrefix}.rt-row:active`,
      `${scopePrefix}tr.r:active`,
      `${scopePrefix}.wb-t:active`,
      `${scopePrefix}.sgd.fsp-seg:active`,
      `${scopePrefix}canvas.overlay:active`,
      `${scopePrefix}svg rect:active`,
      `${scopePrefix}svg circle:active`
    ].join(',\n');
    const switchRowHoverTargets = [
      `${scopePrefix}.ag-ns-row.is-switch-row:hover:not([data-switch-disabled="true"])`,
      `${scopePrefix}.ag-ns-shortcut-row.is-switch-row:hover:not([data-switch-disabled="true"])`
    ].join(',\n');
    const switchRowActiveTargets = [
      `${scopePrefix}.ag-ns-row.is-switch-row:active:not([data-switch-disabled="true"])`,
      `${scopePrefix}.ag-ns-shortcut-row.is-switch-row:active:not([data-switch-disabled="true"])`
    ].join(',\n');
    const switchAllSels = [...SWITCH_EXPLICIT_SELS, 'input[type="checkbox"]'];
    const switchCursorTargets = prefixSelectors(
      switchAllSels,
      ':not(:disabled):not([aria-disabled="true"])',
      scopePrefix
    );
    const switchHoverTargets = prefixSelectors(
      switchAllSels,
      ':hover:not(:disabled):not([aria-disabled="true"])',
      scopePrefix
    );
    const switchActiveTargets = prefixSelectors(
      switchAllSels,
      ':active:not(:disabled):not([aria-disabled="true"])',
      scopePrefix
    );
    const focusTargets = prefixSelectors(
      [...INTERACTIVE_BASE_SEL, ...SWITCH_EXPLICIT_SELS, 'input[type="checkbox"]'],
      ':focus-visible',
      scopePrefix
    );
    const textInputFocusTargets = [
      prefixSelectors(TEXT_INPUT_BASE_SEL, ':focus', scopePrefix),
      prefixSelectors(TEXT_INPUT_BASE_SEL, ':focus-visible', scopePrefix)
    ].join(',\n');
    const disabledTargets = prefixSelectors([...INTERACTIVE_BASE_SEL, ...SWITCH_EXPLICIT_SELS, 'input[type="checkbox"]'], ':disabled', scopePrefix)
      + ',\n' + prefixSelectors([...INTERACTIVE_BASE_SEL, ...SWITCH_EXPLICIT_SELS, 'input[type="checkbox"]'], '[aria-disabled="true"]', scopePrefix);

    const hiddenPauseSelectors = scopePrefix
      ? [
          `html[data-ag-page-hidden="true"] ${scopePrefix}.ag-fb-loading:not([data-ag-fb-has-spinner="true"])::before`,
          `html[data-ag-page-hidden="true"] ${scopePrefix}[data-ag-fb-loading="true"]:not([data-ag-fb-has-spinner="true"])::before`,
          `.ag-page-hidden ${scopePrefix}.ag-fb-loading:not([data-ag-fb-has-spinner="true"])::before`,
          `.ag-page-hidden ${scopePrefix}[data-ag-fb-loading="true"]:not([data-ag-fb-has-spinner="true"])::before`
        ].join(',\n')
      : [
          ':host([data-ag-page-hidden="true"]) .ag-fb-loading:not([data-ag-fb-has-spinner="true"])::before',
          ':host([data-ag-page-hidden="true"]) [data-ag-fb-loading="true"]:not([data-ag-fb-has-spinner="true"])::before',
          '.ag-page-hidden .ag-fb-loading:not([data-ag-fb-has-spinner="true"])::before',
          '.ag-page-hidden [data-ag-fb-loading="true"]:not([data-ag-fb-has-spinner="true"])::before'
        ].join(',\n');

    return `
/* UI Feedback Common Rules */
${hoverTargets} {
  cursor: pointer;
  filter: brightness(1.06);
  transition: transform 80ms cubic-bezier(0.2, 0, 0, 1), filter 110ms ease, background-color 110ms ease, border-color 110ms ease, opacity 110ms ease;
}
${switchRowHoverTargets} {
  cursor: pointer;
  transition: background-color 110ms ease;
}
${switchRowActiveTargets} {
  background-color: color-mix(in srgb, var(--ag-ns-bg-card-subtle, rgba(128, 128, 128, 0.08)) 145%, rgba(128, 128, 128, 0.06));
  transition: background-color 80ms ease;
}
${switchCursorTargets} {
  cursor: pointer;
}
/* 布尔开关绝不使用 filter，避免按压/松手瞬间重建与销毁 GPU 合成层打断滑块 translate3d 首帧 */
${switchHoverTargets} {
  cursor: pointer;
}
${switchActiveTargets} {
  cursor: pointer;
}
${scopePrefix}.ctx-widget-drag-handle:hover,
${scopePrefix}.ag-widget-drag-handle:hover {
  cursor: grab;
}
${scopePrefix}.ctx-widget-drag-handle:active,
${scopePrefix}.ag-widget-drag-handle:active,
${scopePrefix}.sgd.fsp-seg:active {
  cursor: grabbing;
}
${activeTargets} {
  transform: translate3d(0, 0, 0) scale(0.97);
  filter: brightness(0.92);
  transition: transform 65ms cubic-bezier(0.2, 0, 0, 1), filter 65ms ease, opacity 65ms ease;
}
${activeSubtleTargets} {
  filter: brightness(0.92);
  transition: filter 65ms ease, opacity 65ms ease;
}
${scopePrefix}#quota-basis-help {
  cursor: pointer !important;
}
${focusTargets} {
  outline: 2px solid var(--ag-host-accent, var(--primary, #4f8cff));
  outline-offset: 2px;
}
${textInputFocusTargets} {
  outline: none !important;
  outline-offset: 0 !important;
  box-shadow: none !important;
}
${disabledTargets} {
  opacity: 0.45 !important;
  cursor: not-allowed !important;
  filter: grayscale(0.25);
}
${scopePrefix}.ag-fb-loading,
${scopePrefix}[data-ag-fb-loading="true"] {
  cursor: progress !important;
  pointer-events: none;
  opacity: 0.78;
}
${scopePrefix}.ag-fb-loading:not([data-ag-fb-has-spinner="true"])::before,
${scopePrefix}[data-ag-fb-loading="true"]:not([data-ag-fb-has-spinner="true"])::before {
  content: "";
  display: inline-block;
  width: 11px;
  height: 11px;
  margin-right: 5px;
  border-radius: 50%;
  border: 1.6px solid currentColor;
  border-right-color: transparent;
  vertical-align: -1.5px;
  will-change: transform;
  animation: agFbSpin 0.65s linear infinite;
  box-sizing: border-box;
  flex-shrink: 0;
}
${scopePrefix}[data-ag-dragging="true"],
${scopePrefix}.is-dragging,
${scopePrefix}.dragging,
${scopePrefix}[data-resize-active="true"] {
  opacity: 0.78 !important;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.38) !important;
}
${hiddenPauseSelectors} {
  animation-play-state: paused !important;
}
@media (prefers-reduced-motion: reduce) {
  ${hoverTargets},
  ${activeTargets},
  ${activeSubtleTargets},
  ${switchRowHoverTargets},
  ${switchRowActiveTargets} {
    transition: none !important;
  }
  ${activeTargets} {
    transform: none !important;
  }
  ${scopePrefix}.ag-fb-loading:not([data-ag-fb-has-spinner="true"])::before,
  ${scopePrefix}[data-ag-fb-loading="true"]:not([data-ag-fb-has-spinner="true"])::before {
    animation: none !important;
  }
}
`.trim();
  }

  function buildGlobalUiFeedbackCss() {
    return `
@keyframes agFbSpin {
  from { transform: translate3d(0, 0, 0) rotate(0deg); }
  to { transform: translate3d(0, 0, 0) rotate(360deg); }
}
#${GLOBAL_TOAST_ID},
.ag-fb-toast {
  position: fixed;
  left: 50%;
  bottom: var(--ag-fb-toast-bottom, 52px);
  transform: translate3d(-50%, 8px, 0) scale(0.96);
  opacity: 0;
  z-index: 2147483645;
  display: inline-flex;
  align-items: center;
  gap: 10px;
  max-width: min(460px, calc(100vw - 32px));
  padding: 9px 10px 9px 14px;
  border-radius: 10px;
  border: 1px solid var(--ag-host-control-border, rgba(255, 255, 255, 0.16));
  background: var(--ag-panel-popover-bg, rgba(24, 24, 28, 0.95));
  color: var(--ag-host-fg, #f4f4f6);
  font-family: var(--ag-host-font-family, "Google Sans Flex", "Google Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif);
  font-size: 12px;
  line-height: 1.45;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.42);
  pointer-events: auto;
  -webkit-app-region: no-drag;
  app-region: no-drag;
  will-change: transform, opacity;
  transition: transform 200ms cubic-bezier(0.23, 1, 0.32, 1), opacity 180ms cubic-bezier(0.23, 1, 0.32, 1);
}
#${GLOBAL_TOAST_ID}.is-visible,
.ag-fb-toast.is-visible {
  opacity: 1;
  transform: translate3d(-50%, 0, 0) scale(1);
}
#${GLOBAL_TOAST_ID}[data-tone="ok"],
.ag-fb-toast[data-tone="ok"] {
  border-color: rgba(34, 197, 94, 0.44);
}
#${GLOBAL_TOAST_ID}[data-tone="info"],
.ag-fb-toast[data-tone="info"] {
  border-color: rgba(96, 165, 250, 0.42);
}
#${GLOBAL_TOAST_ID}[data-tone="warn"],
.ag-fb-toast[data-tone="warn"] {
  border-color: rgba(245, 158, 11, 0.52);
  color: #fde68a;
}
#${GLOBAL_TOAST_ID}[data-tone="err"],
.ag-fb-toast[data-tone="err"] {
  border-color: rgba(239, 68, 68, 0.56);
  color: #fecaca;
}
html[data-ag-popover-tone="light"] #${GLOBAL_TOAST_ID}[data-tone="warn"],
html[data-ag-popover-tone="light"] .ag-fb-toast[data-tone="warn"],
html[data-theme="light"]:not([data-ag-popover-tone="dark"]) #${GLOBAL_TOAST_ID}[data-tone="warn"],
:root[data-theme="light"]:not([data-ag-popover-tone="dark"]) #${GLOBAL_TOAST_ID}[data-tone="warn"],
[data-ag-page-theme="light"]:not([data-ag-popover-tone="dark"]) .ag-fb-toast[data-tone="warn"],
#${GLOBAL_TOAST_ID}[data-theme="light"][data-tone="warn"],
.ag-fb-toast[data-theme="light"][data-tone="warn"] {
  border-color: rgba(180, 83, 9, 0.44);
  color: #92400e;
}
html[data-ag-popover-tone="light"] #${GLOBAL_TOAST_ID}[data-tone="err"],
html[data-ag-popover-tone="light"] .ag-fb-toast[data-tone="err"],
html[data-theme="light"]:not([data-ag-popover-tone="dark"]) #${GLOBAL_TOAST_ID}[data-tone="err"],
:root[data-theme="light"]:not([data-ag-popover-tone="dark"]) #${GLOBAL_TOAST_ID}[data-tone="err"],
[data-ag-page-theme="light"]:not([data-ag-popover-tone="dark"]) .ag-fb-toast[data-tone="err"],
#${GLOBAL_TOAST_ID}[data-theme="light"][data-tone="err"],
.ag-fb-toast[data-theme="light"][data-tone="err"] {
  border-color: rgba(185, 28, 28, 0.45);
  color: #b91c1c;
}
#${GLOBAL_TOAST_ID}.is-leaving,
.ag-fb-toast.is-leaving {
  opacity: 0;
  transform: translate3d(-50%, 8px, 0) scale(0.96);
  pointer-events: none;
}
#${GLOBAL_TOAST_ID}[hidden],
.ag-fb-toast[hidden] {
  display: none !important;
}
.ag-fb-toast-text {
  min-width: 0;
  flex: 1 1 auto;
  overflow-wrap: anywhere;
}
.ag-fb-toast-close {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  padding: 0;
  margin: -2px -2px -2px 0;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  opacity: 0.72;
  cursor: pointer;
  -webkit-app-region: no-drag;
  app-region: no-drag;
  transition: background-color 120ms ease, opacity 120ms ease, transform 100ms cubic-bezier(0.23, 1, 0.32, 1);
}
@media (hover: hover) and (pointer: fine) {
  .ag-fb-toast-close:hover {
    opacity: 1;
    background: color-mix(in srgb, var(--ag-host-fg, #f4f4f6) 14%, transparent);
  }
}
.ag-fb-toast-close:active {
  opacity: 1;
  transform: scale(0.94);
  background: color-mix(in srgb, var(--ag-host-fg, #f4f4f6) 20%, transparent);
}
.ag-fb-toast-close:focus-visible {
  opacity: 1;
  outline: 2px solid var(--ag-host-accent, var(--primary, #4f8cff));
  outline-offset: 1px;
}
@media (prefers-reduced-motion: reduce) {
  #${GLOBAL_TOAST_ID},
  .ag-fb-toast {
    transform: translate3d(-50%, 0, 0) !important;
    transition: opacity 160ms ease !important;
  }
  #${GLOBAL_TOAST_ID}.is-visible,
  .ag-fb-toast.is-visible {
    transform: translate3d(-50%, 0, 0) !important;
  }
  #${GLOBAL_TOAST_ID}.is-leaving,
  .ag-fb-toast.is-leaving {
    transform: translate3d(-50%, 0, 0) !important;
  }
  .ag-fb-toast-close:active {
    transform: none !important;
  }
}
`.trim();
  }

  // Shadow DOM 内部无须前缀，Light DOM 限定在插件所有容器下，避免影响 Antigravity 原生页面按钮
  const LIGHT_SCOPES = [
    '#ag-context-insights-page ',
    '#ag-profile-home-page ',
    '#ag-themed-select-menu ',
    '#ag-ci-archive-menu ',
    '#ag-direct-api-guard-modal ',
    '#ag-om-session-tabs-host ',
    '#ag-topbar-ws-controls ',
    '#composer-status-bar ',
    '[data-om-session-views-stage="true"] ',
    '[data-om-session-view] ',
    '[data-ag-turn-footer="true"] ',
    '#ag-compact-right-pane-root ',
    '#ag-se-modal ',
    '.ag-spd-floating-menu ',
    '.ag-ws-pinned-browser ',
    '.ag-personal-instructions '
  ];

  const AG_UI_FEEDBACK_CSS = buildGlobalUiFeedbackCss() + '\n' + buildFeedbackCss('');

  function buildLightDomFeedbackCss() {
    const parts = [buildGlobalUiFeedbackCss()];
    for (const sc of LIGHT_SCOPES) {
      parts.push(buildFeedbackCss(sc));
    }
    // 宿主设置左侧栏我们插入的 3 个导航项
    parts.push(`
.ag-cm-host-nav-item:hover:not(:disabled) { cursor: pointer; filter: brightness(1.06); transition: transform 80ms cubic-bezier(0.2, 0, 0, 1), filter 110ms ease, opacity 110ms ease; }
.ag-cm-host-nav-item:active:not(:disabled) { transform: translate3d(0, 0, 0) scale(0.97); filter: brightness(0.92); transition: transform 65ms cubic-bezier(0.2, 0, 0, 1), filter 65ms ease, opacity 65ms ease; }
.ag-cm-host-nav-item:focus-visible { outline: 2px solid var(--ag-host-accent, var(--primary, #4f8cff)); outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) {
  .ag-cm-host-nav-item:hover:not(:disabled),
  .ag-cm-host-nav-item:active:not(:disabled) {
    transition: none !important;
    transform: none !important;
  }
}
    `.trim());
    return parts.join('\n');
  }

  const trackedShadowHostsByDoc = new WeakMap();

  function syncUiFeedbackVisibilityState(docObj) {
    try {
      const d = docObj || (typeof document !== 'undefined' ? document : null);
      if (!d) return false;
      const hidden = Boolean(d.hidden === true || d.visibilityState === 'hidden');
      const attrVal = hidden ? 'true' : 'false';
      const rootEl = d.documentElement;
      if (rootEl && typeof rootEl.getAttribute === 'function' && rootEl.getAttribute('data-ag-page-hidden') !== attrVal) {
        rootEl.setAttribute('data-ag-page-hidden', attrVal);
        rootEl.classList?.toggle?.('ag-page-hidden', hidden);
      }
      const hosts = trackedShadowHostsByDoc.get(d);
      if (hosts) {
        for (const h of Array.from(hosts)) {
          if (!h || h.isConnected === false) {
            hosts.delete(h);
            continue;
          }
          if (typeof h.getAttribute === 'function' && h.getAttribute('data-ag-page-hidden') !== attrVal) {
            h.setAttribute('data-ag-page-hidden', attrVal);
          }
        }
      }
      if (!d.__agUiFeedbackVisibilityBound && typeof d.addEventListener === 'function') {
        d.__agUiFeedbackVisibilityBound = true;
        const onVis = () => { syncUiFeedbackVisibilityState(d); };
        try {
          d.addEventListener('visibilitychange', onVis, { passive: true });
        } catch {
          d.addEventListener('visibilitychange', onVis);
        }
      }
      return hidden;
    } catch {
      return false;
    }
  }

  function registerShadowHostForVisibility(rootOrDoc) {
    try {
      if (!rootOrDoc || rootOrDoc.nodeType === 9) return;
      const hostEl = rootOrDoc.host || null;
      const docObj = rootOrDoc.ownerDocument || hostEl?.ownerDocument || (typeof document !== 'undefined' ? document : null);
      if (!docObj) return;
      if (hostEl) {
        let set = trackedShadowHostsByDoc.get(docObj);
        if (!set) {
          set = new Set();
          trackedShadowHostsByDoc.set(docObj, set);
        }
        set.add(hostEl);
      }
      syncUiFeedbackVisibilityState(docObj);
    } catch { }
  }

  function ensureUiFeedbackStyles(rootOrDoc) {
    try {
      const target = rootOrDoc || (typeof document !== 'undefined' ? document : null);
      if (!target) return null;
      const isDoc = target.nodeType === 9;
      if (isDoc) syncUiFeedbackVisibilityState(target);
      else registerShadowHostForVisibility(target);
      const parent = isDoc ? (target.head || target.documentElement) : target;
      if (!parent || typeof parent.appendChild !== 'function') return null;
      const existing = isDoc
        ? (typeof target.getElementById === 'function' ? target.getElementById(AG_UI_FEEDBACK_STYLE_ID) : null)
        : (typeof target.querySelector === 'function' ? target.querySelector(`#${AG_UI_FEEDBACK_STYLE_ID}`) : null);
      if (existing) return existing;
      if (!isDoc && typeof target.querySelector === 'function') {
        const baseStyle = target.querySelector('style');
        if (baseStyle && typeof baseStyle.textContent === 'string' && !baseStyle.textContent.includes('/* UI Feedback Common Rules */')) {
          baseStyle.textContent += '\n' + AG_UI_FEEDBACK_CSS;
          return baseStyle;
        }
      }
      const docObj = isDoc ? target : (target.ownerDocument || (typeof document !== 'undefined' ? document : null));
      if (!docObj || typeof docObj.createElement !== 'function') return null;
      // 避免向精简模拟 ShadowRoot（无真实 head/querySelector 支持）额外 appendChild 干扰子节点计数
      if (!isDoc && typeof target.querySelector !== 'function') return null;
      const st = docObj.createElement('style');
      st.id = AG_UI_FEEDBACK_STYLE_ID;
      st.textContent = isDoc ? buildLightDomFeedbackCss() : AG_UI_FEEDBACK_CSS;
      parent.appendChild(st);
      return st;
    } catch {
      return null;
    }
  }

  const TOAST_EXIT_MS = 210;

  function resolveToastDurationMs(tone, opts) {
    if (opts && opts.persistent === true) return 0;
    const explicit = Number(opts?.durationMs);
    if (Number.isFinite(explicit) && explicit > 0) return explicit;
    if (tone === 'warn' || tone === 'err' || tone === 'error') return 7000;
    return 3500;
  }

  function clearToastTimers(toastEl) {
    if (!toastEl) return;
    if (toastEl._agFbLeaveTimer) {
      clearTimeout(toastEl._agFbLeaveTimer);
      toastEl._agFbLeaveTimer = null;
    }
    if (toastEl._agFbHideTimer) {
      clearTimeout(toastEl._agFbHideTimer);
      toastEl._agFbHideTimer = null;
    }
    if (toastEl._agFbEnterFrame != null && typeof cancelAnimationFrame === 'function') {
      try { cancelAnimationFrame(toastEl._agFbEnterFrame); } catch { }
      toastEl._agFbEnterFrame = null;
    }
  }

  function beginToastLeave(toastEl) {
    if (!toastEl || toastEl.hidden) return false;
    clearToastTimers(toastEl);
    toastEl._agFbPaused = false;
    toastEl._agFbRemainingMs = 0;
    toastEl.classList?.remove?.('is-visible');
    toastEl.classList?.add?.('is-leaving');
    toastEl._agFbHideTimer = setTimeout(() => {
      toastEl._agFbHideTimer = null;
      toastEl.hidden = true;
      toastEl.classList?.remove?.('is-leaving');
      toastEl.classList?.remove?.('is-visible');
      toastEl.removeAttribute?.('data-toast-key');
      toastEl.removeAttribute?.('data-persistent');
    }, TOAST_EXIT_MS);
    return true;
  }

  function scheduleToastAutoClose(toastEl, delayMs) {
    clearToastTimers(toastEl);
    if (!toastEl || !Number.isFinite(delayMs) || delayMs <= 0) {
      toastEl._agFbRemainingMs = 0;
      return;
    }
    const safeMs = Math.max(400, Math.round(delayMs));
    toastEl._agFbDeadlineAt = Date.now() + safeMs;
    toastEl._agFbRemainingMs = safeMs;
    toastEl._agFbLeaveTimer = setTimeout(() => {
      toastEl._agFbLeaveTimer = null;
      beginToastLeave(toastEl);
    }, safeMs);
  }

  function computeToastBottomPx(docObj) {
    let bottomPx = 52;
    try {
      const winObj = docObj?.defaultView || (typeof window !== 'undefined' ? window : null);
      const vh = Number(winObj?.innerHeight || 0);
      if (!vh || typeof docObj?.querySelectorAll !== 'function') return bottomPx;
      const bars = docObj.querySelectorAll('#composer-status-bar, #ag-composer-status-bar, [data-ag-bottom-bar]');
      for (const bar of bars || []) {
        if (!bar || bar.hidden || bar.getAttribute?.('aria-hidden') === 'true') continue;
        const r = typeof bar.getBoundingClientRect === 'function' ? bar.getBoundingClientRect() : null;
        if (!r || r.height <= 0 || r.height > 120) continue;
        if (r.bottom >= vh - 8 && r.top < vh) {
          bottomPx = Math.max(bottomPx, Math.round(vh - r.top + 12));
        }
      }
    } catch { }
    return Math.min(bottomPx, 160);
  }

  function ensureToastParts(docObj, toastEl) {
    let textEl = toastEl.querySelector?.('.ag-fb-toast-text') || null;
    let closeBtn = toastEl.querySelector?.('.ag-fb-toast-close') || null;
    if (!textEl) {
      textEl = docObj.createElement('span');
      textEl.className = 'ag-fb-toast-text';
      toastEl.appendChild(textEl);
    }
    if (!closeBtn) {
      closeBtn = docObj.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'ag-fb-toast-close';
      closeBtn.setAttribute('aria-label', 'Close');
      closeBtn.setAttribute('data-testid', 'ag-fb-toast-close');
      closeBtn.innerHTML = '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M2.5 2.5L9.5 9.5M9.5 2.5L2.5 9.5"/></svg>';
      closeBtn.addEventListener('click', (ev) => {
        ev.stopPropagation?.();
        beginToastLeave(toastEl);
      });
      toastEl.appendChild(closeBtn);
    }
    if (!toastEl._agFbEventsBound && typeof toastEl.addEventListener === 'function') {
      toastEl._agFbEventsBound = true;
      const pause = () => {
        if (toastEl.hidden || toastEl.classList?.contains?.('is-leaving') || toastEl._agFbPersistent) return;
        if (!toastEl._agFbLeaveTimer) return;
        toastEl._agFbPaused = true;
        toastEl._agFbRemainingMs = Math.max(1200, (toastEl._agFbDeadlineAt || Date.now()) - Date.now());
        clearToastTimers(toastEl);
      };
      const resume = () => {
        if (!toastEl._agFbPaused || toastEl.hidden || toastEl.classList?.contains?.('is-leaving') || toastEl._agFbPersistent) return;
        toastEl._agFbPaused = false;
        scheduleToastAutoClose(toastEl, Math.max(1200, toastEl._agFbRemainingMs || 1500));
      };
      toastEl.addEventListener('mouseenter', pause);
      toastEl.addEventListener('mouseleave', resume);
      toastEl.addEventListener('focusin', pause);
      toastEl.addEventListener('focusout', resume);
    }
    if (docObj && !docObj.__agFbToastEscBound && typeof docObj.addEventListener === 'function') {
      docObj.__agFbToastEscBound = true;
      docObj.addEventListener('keydown', (ev) => {
        if (ev?.key !== 'Escape') return;
        const activeToast = typeof docObj.getElementById === 'function' ? docObj.getElementById(GLOBAL_TOAST_ID) : null;
        if (activeToast && !activeToast.hidden && !activeToast.classList?.contains?.('is-leaving')) {
          beginToastLeave(activeToast);
        }
      }, true);
    }
    return { textEl, closeBtn };
  }

  function dismissFeedbackToast(docOrOpts = null, opts = {}) {
    try {
      const hasDocNode = docOrOpts && typeof docOrOpts === 'object' && (docOrOpts.nodeType === 9 || typeof docOrOpts.getElementById === 'function');
      const cfg = hasDocNode ? (opts || {}) : (docOrOpts || {});
      const docObj = hasDocNode
        ? docOrOpts
        : (cfg.document || cfg.root?.ownerDocument || (typeof document !== 'undefined' ? document : null));
      if (!docObj || typeof docObj.getElementById !== 'function') return false;
      const toastEl = docObj.getElementById(GLOBAL_TOAST_ID);
      if (!toastEl || toastEl.hidden) return false;
      if (cfg.key && toastEl.getAttribute?.('data-toast-key') !== String(cfg.key)) return false;
      return beginToastLeave(toastEl);
    } catch {
      return false;
    }
  }

  function showFeedbackToast(message, optsOrTone = {}, legacyDurationMs = undefined) {
    try {
      const msg = String(message || '').trim();
      if (!msg) return null;
      const opts = (typeof optsOrTone === 'string')
        ? { tone: optsOrTone, ...(Number(legacyDurationMs) > 0 ? { durationMs: Number(legacyDurationMs) } : {}) }
        : (optsOrTone || {});
      const rawTone = String(opts.tone || 'ok').toLowerCase();
      const tone = rawTone === 'error' ? 'err' : rawTone;
      const persistent = opts.persistent === true;
      const durationMs = resolveToastDurationMs(tone, opts);
      const docObj = opts.document || (opts.root?.ownerDocument) || (typeof document !== 'undefined' ? document : null);
      if (!docObj || typeof docObj.createElement !== 'function') return null;
      ensureUiFeedbackStyles(docObj);
      let toastEl = typeof docObj.getElementById === 'function' ? docObj.getElementById(GLOBAL_TOAST_ID) : null;
      if (!toastEl) {
        toastEl = docObj.createElement('div');
        toastEl.id = GLOBAL_TOAST_ID;
        toastEl.className = 'ag-fb-toast';
        if (typeof markPluginOwnedNode === 'function') markPluginOwnedNode(toastEl);
        else if (typeof globalThis.__AG_MARK_PLUGIN_NODE__ === 'function') globalThis.__AG_MARK_PLUGIN_NODE__(toastEl);
        else {
          try { toastEl.setAttribute('data-ag-plugin-i18n', 'true'); } catch { }
          try { toastEl.classList?.add?.('ag-i18n-skip-editor-instance'); } catch { }
        }
        toastEl.setAttribute('role', 'status');
        toastEl.setAttribute('aria-live', 'polite');
        toastEl.setAttribute('data-ag-no-drag-surface', 'true');
        (docObj.body || docObj.documentElement)?.appendChild?.(toastEl);
      }
      const { textEl } = ensureToastParts(docObj, toastEl);
      textEl.textContent = msg;
      const docEl = docObj.documentElement;
      const resolvedTheme = docEl?.getAttribute?.('data-ag-popover-tone')
        || docEl?.getAttribute?.('data-panel-tone')
        || docEl?.getAttribute?.('data-theme');
      if (resolvedTheme === 'light' || resolvedTheme === 'dark') {
        toastEl.setAttribute('data-theme', resolvedTheme);
      } else {
        toastEl.removeAttribute?.('data-theme');
      }
      toastEl.setAttribute('data-tone', tone);
      toastEl.setAttribute('role', tone === 'err' || tone === 'warn' ? 'alert' : 'status');
      toastEl.setAttribute('aria-live', tone === 'err' ? 'assertive' : 'polite');
      if (opts.key) toastEl.setAttribute('data-toast-key', String(opts.key));
      else toastEl.removeAttribute?.('data-toast-key');
      if (persistent) toastEl.setAttribute('data-persistent', 'true');
      else toastEl.removeAttribute?.('data-persistent');
      toastEl.style?.setProperty?.('--ag-fb-toast-bottom', computeToastBottomPx(docObj) + 'px');
      clearToastTimers(toastEl);
      toastEl._agFbPersistent = persistent;
      toastEl._agFbPaused = false;
      toastEl.classList?.remove?.('is-leaving');
      const wasHidden = toastEl.hidden !== false;
      toastEl.hidden = false;
      const winObj = docObj.defaultView || (typeof window !== 'undefined' ? window : null);
      if (wasHidden && typeof winObj?.requestAnimationFrame === 'function') {
        toastEl.classList?.remove?.('is-visible');
        try { void toastEl.offsetWidth; } catch { }
        toastEl._agFbEnterFrame = winObj.requestAnimationFrame(() => {
          toastEl._agFbEnterFrame = null;
          if (!toastEl.hidden && !toastEl.classList?.contains?.('is-leaving')) {
            toastEl.classList?.add?.('is-visible');
          }
        });
      } else {
        toastEl.classList?.add?.('is-visible');
      }
      if (!persistent && durationMs > 0) {
        scheduleToastAutoClose(toastEl, durationMs);
      }
      return toastEl;
    } catch {
      return null;
    }
  }

  /**
   * 统一异步按钮交互反馈封装：
   * - 同步（<100ms）进入加载态并禁用防重入；
   * - 执行 asyncFn；
   * - 完成后弹出 3 秒自动消失的结果提示（成功 / 无变化 / 失败原因）；
   * - 失败或完成后恢复按钮原始文案与可点击状态。
   */
  async function runWithFeedback(button, asyncFn, opts = {}) {
    if (typeof asyncFn !== 'function') return { ok: false, error: 'missing_async_fn' };
    if (button && (button.dataset?.agFbBusy === '1' || button.getAttribute?.('data-ag-fb-loading') === 'true')) {
      return { ok: false, busy: true };
    }
    const prevDisabled = button ? Boolean(button.disabled) : false;
    const prevText = button ? String(button.textContent || '') : '';
    const hasCustomLoadingText = typeof opts.loadingText === 'string' && opts.loadingText.length > 0;
    const preserveChildren = opts.preserveChildren === true || (button && button.children && button.children.length > 0 && !hasCustomLoadingText);
    const toastFn = typeof opts.showToast === 'function'
      ? opts.showToast
      : (msg, tone) => showFeedbackToast(msg, {
        tone,
        ...(Number(opts.toastDurationMs) > 0 ? { durationMs: Number(opts.toastDurationMs) } : {}),
        root: opts.toastRoot || button
      });

    if (button) {
      try {
        if (button.dataset) button.dataset.agFbBusy = '1';
        button.disabled = true;
        button.setAttribute?.('aria-busy', 'true');
        button.setAttribute?.('data-ag-fb-loading', 'true');
        button.classList?.add?.('ag-fb-loading');
        if (button.querySelector?.('.is-spinning')) {
          button.setAttribute?.('data-ag-fb-has-spinner', 'true');
        }
        if (hasCustomLoadingText && !preserveChildren) {
          button.textContent = opts.loadingText;
        }
      } catch { }
    }

    try {
      const res = await asyncFn();
      const fbT = (key, fb) => (typeof t === 'function' ? t(key) : fb);
      const fbTrBackend = (msg) => (typeof translateBackendText === 'function' ? translateBackendText(msg) : String(msg || ''));
      if (res && res.ok === false) {
        const rawReason = String(res.error || res.message || '').trim();
        const reason = rawReason ? fbTrBackend(rawReason) : fbT('common.actionIncomplete', 'Action not completed');
        const sep = (opts.errorPrefix && /[\u4e00-\u9fff]/.test(opts.errorPrefix)) ? '：' : ': ';
        const errMsg = opts.errorPrefix ? `${opts.errorPrefix}${sep}${reason}` : reason;
        if (!opts.silent) toastFn(errMsg, 'err');
        if (typeof opts.onError === 'function') {
          try { opts.onError(res); } catch { }
        }
        return res;
      }
      if (!opts.silent) {
        let msg = '';
        if (typeof opts.successText === 'function') {
          msg = String(opts.successText(res) || '').trim();
        } else if (res && res.unchanged && opts.unchangedText) {
          msg = String(opts.unchangedText);
        } else if (typeof opts.successText === 'string' && opts.successText) {
          msg = opts.successText;
        } else if (res && typeof res.message === 'string' && res.message.trim()) {
          msg = fbTrBackend(res.message.trim());
        } else {
          msg = fbT('common.done', 'Done');
        }
        if (msg) toastFn(msg, 'ok');
      }
      if (typeof opts.onSuccess === 'function') {
        try { opts.onSuccess(res); } catch { }
      }
      return res === undefined ? { ok: true } : res;
    } catch (err) {
      const rawReason = String(err?.message || err || '').trim();
      const reason = rawReason ? fbTrBackend(rawReason) : fbT('common.unknownError', 'Unknown error');
      const sep = (opts.errorPrefix && /[\u4e00-\u9fff]/.test(opts.errorPrefix)) ? '：' : ': ';
      const errMsg = opts.errorPrefix ? `${opts.errorPrefix}${sep}${reason}` : reason;
      if (!opts.silent) toastFn(errMsg, 'err');
      if (typeof opts.onError === 'function') {
        try { opts.onError(err); } catch { }
      }
      return { ok: false, error: reason };
    } finally {
      if (button) {
        try {
          if (button.dataset) delete button.dataset.agFbBusy;
          button.disabled = opts.keepDisabledOnFinish === true ? true : prevDisabled;
          button.removeAttribute?.('aria-busy');
          button.removeAttribute?.('data-ag-fb-loading');
          button.removeAttribute?.('data-ag-fb-has-spinner');
          button.classList?.remove?.('ag-fb-loading');
          if (hasCustomLoadingText && !preserveChildren) {
            button.textContent = prevText;
          }
        } catch { }
      }
    }
  }

  return {
    AG_UI_FEEDBACK_STYLE_ID,
    AG_UI_FEEDBACK_CSS,
    ensureUiFeedbackStyles,
    syncUiFeedbackVisibilityState,
    showFeedbackToast,
    dismissFeedbackToast,
    runWithFeedback
  };
})();

/**
 * 全插件刷新键统一整圈旋转动画。
 * - 首圈 560ms cubic-bezier(0.23, 1, 0.32, 1)，即使请求 10ms 即返回也保证转满 360deg；
 * - 仍在异步等待（Promise 未完成或 busy 判定函数为真）时以 720ms 线性整圈续转，完成后在整圈相位停稳；
 * - 旋转期间挂 .is-spin-once，并取消按钮内与之冲突的 CSS 无限旋转，避免双重旋转与半圈跳断；
 * - prefers-reduced-motion 下不旋转，仅保留按压与状态反馈。
 */
const AG_REFRESH_SPIN_SELECTOR = [
  '[data-ag-ci-action="refresh"]',
  '[data-ag-ph-action="refresh"]',
  '#ag-ns-btn-rehydrate-refresh',
  '#ag-cp-btn-refresh',
  '#ag-ac-btn-refresh',
  '[data-ac-row-action="refresh"]',
  '[data-ac-op="refresh"]',
  '#btn-refresh-unlock',
  '#ag-sa-act-refresh',
  '[data-testid="ag-compact-quota-refresh"]',
  '[data-rt-action="refresh"]',
  '#btn-quota-refresh',
  '.csb-daily-refresh-btn',
  '[data-ag-refresh-spin]'
].join(',');

function agSpinRefreshIcon(button, pending) {
  if (!button) return Promise.resolve();
  if (button.__agSpinActive) return button.__agSpinActive;
  const svg = button.querySelector?.('svg');
  const busyFn = typeof pending === 'function' ? pending : null;
  let settled = !pending || Boolean(busyFn);
  if (pending && !busyFn) Promise.resolve(pending).catch(() => { }).then(() => { settled = true; });
  const isBusy = () => {
    if (busyFn) { try { return Boolean(busyFn()); } catch { return false; } }
    return !settled;
  };
  let reduce = false;
  try { reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { }
  const cancelCssSpins = () => {
    try {
      for (const anim of button.getAnimations?.({ subtree: true }) || []) {
        if (typeof CSSAnimation !== 'undefined' && anim instanceof CSSAnimation && /spin|rotat/i.test(anim.animationName || '')) anim.cancel();
      }
    } catch { }
  };
  try { button.classList?.add?.('is-spin-once'); } catch { }
  const promise = new Promise((resolve) => {
    let finished = false;
    let guard = null;
    let currentAnim = null;
    const ownerDoc = button.ownerDocument || (typeof document !== 'undefined' ? document : null);
    const isDocHidden = () => Boolean(ownerDoc && (ownerDoc.hidden === true || ownerDoc.visibilityState === 'hidden'));
    const onVisibilityChange = () => {
      if (finished || !currentAnim) return;
      try {
        if (isDocHidden()) currentAnim.pause?.();
        else currentAnim.play?.();
      } catch { }
    };
    const finish = () => {
      if (finished) return;
      finished = true;
      if (guard) clearInterval(guard);
      if (ownerDoc && typeof ownerDoc.removeEventListener === 'function') {
        try { ownerDoc.removeEventListener('visibilitychange', onVisibilityChange); } catch { }
      }
      currentAnim = null;
      try { button.classList?.remove?.('is-spin-once'); } catch { }
      button.__agSpinActive = null;
      resolve();
    };
    if (!svg || typeof svg.animate !== 'function' || reduce) {
      const wait = () => (isBusy() ? setTimeout(wait, 120) : finish());
      setTimeout(wait, reduce ? 0 : 520);
      return;
    }
    if (ownerDoc && typeof ownerDoc.addEventListener === 'function') {
      try {
        ownerDoc.addEventListener('visibilitychange', onVisibilityChange, { passive: true });
      } catch {
        ownerDoc.addEventListener('visibilitychange', onVisibilityChange);
      }
    }
    guard = setInterval(cancelCssSpins, 90);
    let turns = 0;
    const turn = () => {
      cancelCssSpins();
      const anim = svg.animate(
        [{ transform: 'translate3d(0, 0, 0) rotate(0deg)' }, { transform: 'translate3d(0, 0, 0) rotate(360deg)' }],
        {
          duration: turns ? 720 : 560,
          easing: turns ? 'linear' : 'cubic-bezier(0.23, 1, 0.32, 1)'
        }
      );
      currentAnim = anim;
      if (isDocHidden()) {
        try { anim.pause?.(); } catch { }
      }
      turns += 1;
      anim.onfinish = () => (isBusy() && turns < 40 && svg.isConnected ? turn() : finish());
      anim.oncancel = finish;
    };
    turn();
  });
  button.__agSpinActive = promise;
  return promise;
}

function isAgRefreshButtonBusy(btn) {
  if (!btn || !btn.isConnected) return false;
  return Boolean(btn.classList?.contains?.('is-spinning')
    || btn.querySelector?.('.is-spinning')
    || btn.getAttribute?.('aria-busy') === 'true'
    || btn.getAttribute?.('data-ag-fb-loading') === 'true'
    || /^(loading|refreshing|busy)$/i.test(btn.dataset?.refreshState || ''));
}

/** 在文档捕获阶段统一接管全部刷新键点击（含各开放 Shadow DOM），保证每次点击至少整圈旋转。 */
function installRefreshSpinDelegate(doc) {
  if (!doc || typeof doc.addEventListener !== 'function' || doc.__agRefreshSpinDelegate) return false;
  doc.__agRefreshSpinDelegate = true;
  doc.addEventListener('click', (event) => {
    try {
      const path = typeof event.composedPath === 'function' ? event.composedPath() : [event.target];
      const btn = path.find((node) => node && node.nodeType === 1 && typeof node.matches === 'function' && node.matches(AG_REFRESH_SPIN_SELECTOR));
      if (!btn || btn.disabled) return;
      void agSpinRefreshIcon(btn, () => isAgRefreshButtonBusy(btn));
    } catch { }
  }, true);
  return true;
}

try {
  if (typeof globalThis !== 'undefined') {
    globalThis.__agSpinRefreshIcon = agSpinRefreshIcon;
    globalThis.__agInstallRefreshSpinDelegate = installRefreshSpinDelegate;
  }
} catch { }

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    AG_UI_FEEDBACK_STYLE_ID,
    AG_UI_FEEDBACK_CSS,
    ensureUiFeedbackStyles,
    syncUiFeedbackVisibilityState,
    showFeedbackToast,
    dismissFeedbackToast,
    runWithFeedback,
    AG_REFRESH_SPIN_SELECTOR,
    agSpinRefreshIcon,
    installRefreshSpinDelegate
  };
}
