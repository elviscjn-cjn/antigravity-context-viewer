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
          `html[data-ag-page-hidden="true"] #${GLOBAL_TOAST_ID}`,
          `html[data-ag-page-hidden="true"] .ag-fb-toast`,
          `.ag-page-hidden ${scopePrefix}.ag-fb-loading:not([data-ag-fb-has-spinner="true"])::before`,
          `.ag-page-hidden ${scopePrefix}[data-ag-fb-loading="true"]:not([data-ag-fb-has-spinner="true"])::before`
        ].join(',\n')
      : [
          ':host([data-ag-page-hidden="true"]) .ag-fb-loading:not([data-ag-fb-has-spinner="true"])::before',
          ':host([data-ag-page-hidden="true"]) [data-ag-fb-loading="true"]:not([data-ag-fb-has-spinner="true"])::before',
          ':host([data-ag-page-hidden="true"]) .ag-fb-toast',
          '.ag-page-hidden .ag-fb-loading:not([data-ag-fb-has-spinner="true"])::before',
          '.ag-page-hidden [data-ag-fb-loading="true"]:not([data-ag-fb-has-spinner="true"])::before',
          `#${GLOBAL_TOAST_ID}[data-ag-page-hidden="true"]`,
          '.ag-fb-toast[data-ag-page-hidden="true"]'
        ].join(',\n');

    return `
/* UI Feedback Common Rules */
@keyframes agFbSpin {
  from { transform: translate3d(0, 0, 0) rotate(0deg); }
  to { transform: translate3d(0, 0, 0) rotate(360deg); }
}
@keyframes agFbToastIn {
  from { opacity: 0; transform: translate3d(-50%, 6px, 0) scale(0.98); }
  to { opacity: 1; transform: translate3d(-50%, 0, 0) scale(1); }
}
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
#${GLOBAL_TOAST_ID},
.ag-fb-toast {
  position: fixed;
  left: 50%;
  bottom: 24px;
  transform: translate3d(-50%, 0, 0) scale(1);
  z-index: 2147483645;
  max-width: min(440px, calc(100vw - 32px));
  padding: 8px 14px;
  border-radius: 9px;
  border: 1px solid rgba(255, 255, 255, 0.16);
  background: rgba(24, 24, 28, 0.94);
  color: #f4f4f6;
  font-family: var(--ag-host-font-family, "Google Sans Flex", "Google Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif);
  font-size: 12px;
  line-height: 1.45;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.42);
  pointer-events: none;
  -webkit-app-region: no-drag;
  app-region: no-drag;
  will-change: transform, opacity;
  animation: agFbToastIn 140ms cubic-bezier(0.2, 0, 0, 1) both;
  transition: transform 180ms cubic-bezier(0.2, 0, 0, 1), opacity 180ms ease;
}
#${GLOBAL_TOAST_ID}[data-tone="ok"],
.ag-fb-toast[data-tone="ok"] {
  border-color: rgba(34, 197, 94, 0.42);
}
#${GLOBAL_TOAST_ID}[data-tone="err"],
.ag-fb-toast[data-tone="err"] {
  border-color: rgba(239, 68, 68, 0.52);
  color: #fecaca;
}
#${GLOBAL_TOAST_ID}.is-leaving,
.ag-fb-toast.is-leaving {
  opacity: 0;
  transform: translate3d(-50%, 4px, 0) scale(0.985);
}
#${GLOBAL_TOAST_ID}[hidden],
.ag-fb-toast[hidden] {
  display: none !important;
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
  #${GLOBAL_TOAST_ID},
  .ag-fb-toast {
    animation: none !important;
    transition: none !important;
    transform: translate3d(-50%, 0, 0) !important;
  }
  #${GLOBAL_TOAST_ID}.is-leaving,
  .ag-fb-toast.is-leaving {
    transform: translate3d(-50%, 0, 0) !important;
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

  const AG_UI_FEEDBACK_CSS = buildFeedbackCss('');

  function buildLightDomFeedbackCss() {
    const parts = [];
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

  function showFeedbackToast(message, opts = {}) {
    try {
      const msg = String(message || '').trim();
      if (!msg) return null;
      const durationMs = Number(opts.durationMs) > 0 ? Number(opts.durationMs) : 3000;
      const tone = opts.tone || 'ok';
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
      toastEl.textContent = msg;
      toastEl.setAttribute('data-tone', tone);
      toastEl.classList?.remove?.('is-leaving');
      toastEl.hidden = false;
      if (toastEl._agFbLeaveTimer) clearTimeout(toastEl._agFbLeaveTimer);
      if (toastEl._agFbHideTimer) clearTimeout(toastEl._agFbHideTimer);
      toastEl._agFbLeaveTimer = setTimeout(() => {
        toastEl.classList?.add?.('is-leaving');
      }, Math.max(200, durationMs - 200));
      toastEl._agFbHideTimer = setTimeout(() => {
        toastEl.hidden = true;
        toastEl.classList?.remove?.('is-leaving');
      }, durationMs);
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
      : (msg, tone) => showFeedbackToast(msg, { tone, durationMs: opts.toastDurationMs || 3000, root: opts.toastRoot || button });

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
    runWithFeedback,
    AG_REFRESH_SPIN_SELECTOR,
    agSpinRefreshIcon,
    installRefreshSpinDelegate
  };
}
