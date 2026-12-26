const AGStatusPill = (function () {
  'use strict';

  const STATUS_ORDER = Object.freeze([
    'draft',
    'todo',
    'in_progress',
    'in_review',
    'completed',
    'shipped',
    'canceled',
    'paused',
    'blocked'
  ]);

  const STATUS_LABELS = Object.freeze({
    'zh-CN': Object.freeze({
      draft: '草稿',
      todo: '待办',
      in_progress: '进行中',
      in_review: '待确认',
      completed: '已完成',
      shipped: '已交付',
      canceled: '已取消',
      paused: '已暂停',
      blocked: '已阻塞'
    }),
    'zh-TW': Object.freeze({
      draft: '草稿',
      todo: '待辦',
      in_progress: '進行中',
      in_review: '待確認',
      completed: '已完成',
      shipped: '已交付',
      canceled: '已取消',
      paused: '已暫停',
      blocked: '已阻塞'
    }),
    en: Object.freeze({
      draft: 'Draft',
      todo: 'To do',
      in_progress: 'In progress',
      in_review: 'In review',
      completed: 'Completed',
      shipped: 'Shipped',
      canceled: 'Canceled',
      paused: 'Paused',
      blocked: 'Blocked'
    })
  });

  const UI_COPY = Object.freeze({
    'zh-CN': Object.freeze({
      pillTitle: '单击切换下一个状态，右键打开菜单',
      pillTitleNone: '点击添加会话状态或展开菜单',
      menuTriggerTitle: '选择会话状态、清除或归档',
      menuTitle: '会话状态',
      noneLabel: '状态',
      autoStatusOn: '自动监测状态 · 已开启',
      autoStatusOff: '自动监测状态 · 已关闭',
      clearStatusBtn: '清除状态',
      clearStatusDone: '已清除会话状态',
      archiveBtn: '归档当前会话',
      archiveDone: '已归档当前会话',
      archiveFail: '未找到宿主归档入口',
      archiving: '正在归档…',
      ariaPrefix: '会话状态：'
    }),
    'zh-TW': Object.freeze({
      pillTitle: '單擊切換下一個狀態，右鍵開啟選單',
      pillTitleNone: '點擊新增工作階段狀態或展開選單',
      menuTriggerTitle: '選擇工作階段狀態、清除或封存',
      menuTitle: '工作階段狀態',
      noneLabel: '狀態',
      autoStatusOn: '自動監測狀態 · 已開啟',
      autoStatusOff: '自動監測狀態 · 已關閉',
      clearStatusBtn: '清除狀態',
      clearStatusDone: '已清除工作階段狀態',
      archiveBtn: '封存目前工作階段',
      archiveDone: '已封存目前工作階段',
      archiveFail: '未找到宿主封存入口',
      archiving: '正在封存…',
      ariaPrefix: '工作階段狀態：'
    }),
    en: Object.freeze({
      pillTitle: 'Click to cycle next status, right-click for menu',
      pillTitleNone: 'Click to add session status or open menu',
      menuTriggerTitle: 'Choose, clear status or archive',
      menuTitle: 'Session Status',
      noneLabel: 'Status',
      autoStatusOn: 'Auto status · On',
      autoStatusOff: 'Auto status · Off',
      clearStatusBtn: 'Clear status',
      clearStatusDone: 'Session status cleared',
      archiveBtn: 'Archive conversation',
      archiveDone: 'Conversation archived',
      archiveFail: 'Native archive action unavailable',
      archiving: 'Archiving…',
      ariaPrefix: 'Session status: '
    })
  });

  function resolvePillLang(langPref, pluginLang) {
    const pref = String(langPref || 'auto').trim().toLowerCase();
    if (pref === 'en' || pref.startsWith('en-')) return 'en';
    if (pref === 'zh-tw' || pref === 'zh_tw') return 'zh-TW';
    if (pref === 'zh' || pref === 'zh-cn' || pref === 'zh_cn') return 'zh-CN';
    if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_NORMALIZE_PANEL_LANG__ === 'function') {
      return globalThis.__AG_NORMALIZE_PANEL_LANG__(pluginLang || 'zh-CN');
    }
    const pl = String(pluginLang || 'zh-CN').trim().toLowerCase();
    if (pl.startsWith('en')) return 'en';
    if (pl.includes('tw') || pl.includes('hk') || pl.includes('hant')) return 'zh-TW';
    return 'zh-CN';
  }

  function getPillUiCopy(langKey) {
    if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_LOCALIZE_DICT__ === 'function') {
      return globalThis.__AG_LOCALIZE_DICT__(langKey, UI_COPY, 'statusPillUi');
    }
    return UI_COPY[langKey] || UI_COPY['zh-CN'];
  }

  function normalizeStatus(status, opts = {}) {
    if (opts && opts.allowNone && (status === null || status === '' || status === 'none')) return 'none';
    if (typeof status === 'string' && STATUS_ORDER.includes(status)) return status;
    return 'draft';
  }

  const STATUS_TIER_COLORS = Object.freeze({
    dark: Object.freeze({
      none: 'rgba(161, 161, 170, 0.72)',
      draft: '#8a8a94',
      todo: 'rgb(167, 139, 250)',
      in_progress: '#fb923c',
      in_review: '#60a5fa',
      completed: '#16a34a',
      shipped: '#db2777',
      canceled: '#8a8a94',
      paused: '#f59e0b',
      blocked: '#ef4444'
    }),
    light: Object.freeze({
      none: 'rgba(113, 113, 122, 0.75)',
      draft: '#6b6b73',
      todo: 'rgb(124, 58, 237)',
      in_progress: '#d97736',
      in_review: '#2563eb',
      completed: '#16803d',
      shipped: '#c8286b',
      canceled: '#6e6a75',
      paused: '#9a6700',
      blocked: '#dc2626'
    })
  });

  function normalizePillPercent(val) {
    if (val === null || val === undefined || val === '') return null;
    const n = Number(val);
    if (!Number.isFinite(n)) return null;
    return Math.max(0, Math.min(100, Math.round(n * 10) / 10));
  }

  function resolveStatusTierColor(status, theme = 'dark', explicitTierColor = '') {
    const custom = typeof explicitTierColor === 'string' ? explicitTierColor.trim() : '';
    if (custom) return custom;
    const clean = normalizeStatus(status, { allowNone: true });
    const palette = theme === 'light' ? STATUS_TIER_COLORS.light : STATUS_TIER_COLORS.dark;
    return palette[clean] || palette.draft;
  }

  function getStatusLabel(status, langKey) {
    if (status === null || status === '' || status === 'none') {
      return getPillUiCopy(langKey).noneLabel || 'Status';
    }
    const norm = normalizeStatus(status);
    const dict = (typeof globalThis !== 'undefined' && typeof globalThis.__AG_LOCALIZE_DICT__ === 'function')
      ? globalThis.__AG_LOCALIZE_DICT__(langKey, STATUS_LABELS, 'statusPillLabels')
      : (STATUS_LABELS[langKey] || STATUS_LABELS['zh-CN']);
    return dict[norm] || STATUS_LABELS.en[norm] || norm;
  }

  function formatPillDisplayLabel(status, langKey, percent = null, customLabel = '') {
    const base = (typeof customLabel === 'string' && customLabel.trim())
      ? customLabel.trim()
      : getStatusLabel(status, langKey);
    const normPct = normalizePillPercent(percent);
    return normPct === null ? base : `${base} ${normPct}%`;
  }

  function buildStatusPillSignature(params = {}) {
    const cleanStatus = normalizeStatus(params.status, { allowNone: true });
    const cleanTheme = params.theme === 'light' ? 'light' : 'dark';
    const langKey = String(params.langKey || 'zh-CN');
    const normPct = normalizePillPercent(params.percent);
    const pctPart = normPct === null ? '' : String(normPct);
    const labelText = (typeof params.label === 'string' && params.label)
      ? params.label
      : formatPillDisplayLabel(cleanStatus, langKey, normPct, params.customLabel);
    const tierColor = resolveStatusTierColor(cleanStatus, cleanTheme, params.tierColor);
    const collapsedBit = params.collapsed ? '1' : '0';
    const autoBit = params.autoEnabled !== false ? '1' : '0';
    const motionBit = params.motionAllowed !== false ? '1' : '0';
    return `${String(params.sessionId || '')}|${cleanStatus}|${labelText}|${pctPart}|${tierColor}|${collapsedBit}|${autoBit}|${cleanTheme}|${langKey}|${motionBit}`;
  }

  function buildFaceSvgInner(svgSize = 15) {
    return `
      <svg class="ag-status-pill-svg" viewBox="0 0 24 24" width="${svgSize}" height="${svgSize}" fill="none" xmlns="http://www.w3.org/2000/svg">
        <circle class="ag-status-pill-ring ag-status-pill-ring-fill" cx="12" cy="12" r="9.5"></circle>
        <circle class="ag-status-pill-ring ag-status-pill-ring-dashed" cx="12" cy="12" r="9" stroke-width="1.85" stroke-linecap="round" stroke-dasharray="3.2 3.1"></circle>
        <circle class="ag-status-pill-ring ag-status-pill-ring-solid" cx="12" cy="12" r="9" stroke-width="1.85"></circle>
        <g class="ag-status-pill-progress-group">
          <circle class="ag-status-pill-ring ag-status-pill-ring-track" cx="12" cy="12" r="9" stroke-width="1.85"></circle>
          <circle class="ag-status-pill-ring ag-status-pill-ring-arc" cx="12" cy="12" r="9" stroke-width="1.95" stroke-linecap="round"></circle>
        </g>
        <g class="ag-status-pill-face ag-status-pill-face-none">
          <path class="ag-status-pill-stroke" d="M12 8.7V15.3M8.7 12H15.3" stroke-width="1.45" stroke-linecap="round"></path>
        </g>
        <g class="ag-status-pill-face ag-status-pill-face-draft">
          <path class="ag-status-pill-stroke" d="M8.1 11.4C8.45 12.15 9.55 12.15 9.9 11.4" stroke-width="1.45" stroke-linecap="round"></path>
          <path class="ag-status-pill-stroke" d="M14.1 11.4C14.45 12.15 15.55 12.15 15.9 11.4" stroke-width="1.45" stroke-linecap="round"></path>
          <path class="ag-status-pill-stroke" d="M10.9 14.9H13.1" stroke-width="1.4" stroke-linecap="round"></path>
        </g>
        <g class="ag-status-pill-face ag-status-pill-face-todo">
          <circle class="ag-status-pill-dot ag-status-pill-eye-left" cx="9.2" cy="10.8" r="1.15"></circle>
          <circle class="ag-status-pill-dot ag-status-pill-eye-right" cx="14.8" cy="10.8" r="1.15"></circle>
          <path class="ag-status-pill-stroke" d="M9.8 14.1C10.5 15.1 13.5 15.1 14.2 14.1" stroke-width="1.45" stroke-linecap="round"></path>
        </g>
        <g class="ag-status-pill-face ag-status-pill-face-in-progress">
          <circle class="ag-status-pill-dot ag-status-pill-eye-left" cx="9.2" cy="10.8" r="1.15"></circle>
          <circle class="ag-status-pill-dot ag-status-pill-eye-right" cx="14.8" cy="10.8" r="1.15"></circle>
          <path class="ag-status-pill-stroke" d="M10.1 14.1C10.8 14.95 13.2 14.95 13.9 14.1" stroke-width="1.45" stroke-linecap="round"></path>
        </g>
        <g class="ag-status-pill-face ag-status-pill-face-in-review">
          <g class="ag-status-pill-review-eyes">
            <circle class="ag-status-pill-dot" cx="9.5" cy="10.6" r="1.15"></circle>
            <circle class="ag-status-pill-dot" cx="15.1" cy="10.6" r="1.15"></circle>
          </g>
          <path class="ag-status-pill-stroke" d="M10.8 14.5C11.5 14.85 12.6 14.85 13.3 14.5" stroke-width="1.4" stroke-linecap="round"></path>
        </g>
        <g class="ag-status-pill-face ag-status-pill-face-completed">
          <path class="ag-status-pill-inverse-stroke" d="M7.9 11.4C8.4 10.3 9.7 10.3 10.2 11.4" stroke-width="1.55" stroke-linecap="round"></path>
          <path class="ag-status-pill-inverse-stroke" d="M13.8 11.4C14.3 10.3 15.6 10.3 16.1 11.4" stroke-width="1.55" stroke-linecap="round"></path>
          <path class="ag-status-pill-inverse-stroke" d="M9.6 14.0C10.45 15.35 13.55 15.35 14.4 14.0" stroke-width="1.55" stroke-linecap="round"></path>
        </g>
        <g class="ag-status-pill-face ag-status-pill-face-shipped">
          <path class="ag-status-pill-inverse-fill" d="M9.05 12.25C9.05 12.25 7.2 11.15 7.2 9.95C7.2 9.25 7.72 8.75 8.32 8.75C8.68 8.75 8.93 8.95 9.05 9.2C9.17 8.95 9.42 8.75 9.78 8.75C10.38 8.75 10.9 9.25 10.9 9.95C10.9 11.15 9.05 12.25 9.05 12.25Z"></path>
          <path class="ag-status-pill-inverse-fill" d="M14.95 12.25C14.95 12.25 13.1 11.15 13.1 9.95C13.1 9.25 13.62 8.75 14.22 8.75C14.58 8.75 14.83 8.95 14.95 9.2C15.07 8.95 15.32 8.75 15.68 8.75C16.28 8.75 16.8 9.25 16.8 9.95C16.8 11.15 14.95 12.25 14.95 12.25Z"></path>
          <path class="ag-status-pill-inverse-stroke" d="M9.8 14.3C10.6 15.4 13.4 15.4 14.2 14.3" stroke-width="1.5" stroke-linecap="round"></path>
        </g>
        <g class="ag-status-pill-face ag-status-pill-face-canceled">
          <path class="ag-status-pill-stroke" d="M8.0 11.6C8.45 12.3 9.55 12.3 10.0 11.6" stroke-width="1.45" stroke-linecap="round"></path>
          <path class="ag-status-pill-stroke" d="M14.0 11.6C14.45 12.3 15.55 12.3 16.0 11.6" stroke-width="1.45" stroke-linecap="round"></path>
          <path class="ag-status-pill-stroke" d="M10.7 14.8H13.3" stroke-width="1.4" stroke-linecap="round"></path>
        </g>
        <g class="ag-status-pill-face ag-status-pill-face-paused">
          <circle class="ag-status-pill-dot ag-status-pill-eye-left" cx="9.2" cy="10.9" r="1.15"></circle>
          <circle class="ag-status-pill-dot ag-status-pill-eye-right" cx="14.8" cy="10.9" r="1.15"></circle>
          <path class="ag-status-pill-stroke" d="M10.2 14.6H13.8" stroke-width="1.45" stroke-linecap="round"></path>
        </g>
        <g class="ag-status-pill-face ag-status-pill-face-blocked">
          <circle class="ag-status-pill-dot" cx="9.2" cy="10.6" r="1.15"></circle>
          <circle class="ag-status-pill-dot" cx="14.8" cy="10.6" r="1.15"></circle>
          <path class="ag-status-pill-stroke" d="M9.8 15.1C10.55 14.0 13.45 14.0 14.2 15.1" stroke-width="1.45" stroke-linecap="round"></path>
        </g>
      </svg>
    `;
  }

  const SHARED_STATUS_TOKEN_CSS = `
    .ag-status-pill-scope {
      --ag-status-pill-bg: var(--ag-panel-surface, var(--ag-host-surface, #1e1e22));
      --ag-status-pill-text: var(--ag-host-fg, #ececef);
      --ag-status-pill-accent: var(--ag-host-fg-secondary, #c8c8d0);
      --ag-status-pill-border: var(--ag-host-border, rgba(255, 255, 255, 0.1));
      --ag-status-pill-hover-overlay: rgba(255, 255, 255, 0.08);
      --ag-status-pill-track: rgba(255, 255, 255, 0.16);
      --ag-status-pill-inverse: #ffffff;
      --ag-status-pill-focus-ring: rgb(167, 139, 250);
    }
    .ag-status-pill-scope[data-status="none"] {
      --ag-status-pill-bg: var(--ag-panel-surface, var(--ag-host-surface, #1e1e22));
      --ag-status-pill-text: var(--ag-host-fg-secondary, #c8c8d0);
      --ag-status-pill-accent: var(--ag-host-fg-muted, rgba(161, 161, 170, 0.8));
      --ag-status-pill-border: var(--ag-host-border, rgba(255, 255, 255, 0.09));
    }
    .ag-status-pill-scope[data-status="draft"] {
      --ag-status-pill-bg: var(--ag-panel-row-bg, color-mix(in srgb, var(--ag-panel-surface, var(--ag-host-card, #18181b)) 90%, var(--ag-host-fg, #ececef)));
      --ag-status-pill-text: var(--ag-host-fg, #ececef);
      --ag-status-pill-accent: var(--ag-host-fg-muted, #8a8a94);
      --ag-status-pill-border: var(--ag-host-border, rgba(255, 255, 255, 0.1));
    }
    .ag-status-pill-scope[data-status="todo"] {
      --ag-status-pill-bg: color-mix(in srgb, rgb(167, 139, 250) 14%, var(--ag-panel-surface, var(--ag-host-card, #18181b)));
      --ag-status-pill-text: color-mix(in srgb, #e9d5ff 55%, var(--ag-host-fg, #ffffff));
      --ag-status-pill-accent: rgb(167, 139, 250);
      --ag-status-pill-border: rgba(167, 139, 250, 0.28);
    }
    .ag-status-pill-scope[data-status="in_progress"] {
      --ag-status-pill-bg: color-mix(in srgb, #fb923c 14%, var(--ag-panel-surface, var(--ag-host-card, #18181b)));
      --ag-status-pill-text: color-mix(in srgb, #fed7aa 55%, var(--ag-host-fg, #ffffff));
      --ag-status-pill-accent: #fb923c;
      --ag-status-pill-border: rgba(251, 146, 60, 0.28);
      --ag-status-pill-track: rgba(251, 146, 60, 0.24);
    }
    .ag-status-pill-scope[data-status="in_review"] {
      --ag-status-pill-bg: color-mix(in srgb, #60a5fa 14%, var(--ag-panel-surface, var(--ag-host-card, #18181b)));
      --ag-status-pill-text: color-mix(in srgb, #bfdbfe 55%, var(--ag-host-fg, #ffffff));
      --ag-status-pill-accent: #60a5fa;
      --ag-status-pill-border: rgba(96, 165, 250, 0.28);
      --ag-status-pill-track: rgba(96, 165, 250, 0.24);
    }
    .ag-status-pill-scope[data-status="completed"] {
      --ag-status-pill-bg: color-mix(in srgb, #22c55e 14%, var(--ag-panel-surface, var(--ag-host-card, #18181b)));
      --ag-status-pill-text: color-mix(in srgb, #bbf7d0 55%, var(--ag-host-fg, #ffffff));
      --ag-status-pill-accent: #16a34a;
      --ag-status-pill-border: rgba(34, 197, 94, 0.28);
      --ag-status-pill-inverse: #ffffff;
    }
    .ag-status-pill-scope[data-status="shipped"] {
      --ag-status-pill-bg: color-mix(in srgb, #ec4899 14%, var(--ag-panel-surface, var(--ag-host-card, #18181b)));
      --ag-status-pill-text: color-mix(in srgb, #fbcfe8 55%, var(--ag-host-fg, #ffffff));
      --ag-status-pill-accent: #db2777;
      --ag-status-pill-border: rgba(236, 72, 153, 0.28);
      --ag-status-pill-inverse: #ffffff;
    }
    .ag-status-pill-scope[data-status="canceled"] {
      --ag-status-pill-bg: var(--ag-panel-row-bg, color-mix(in srgb, var(--ag-panel-surface, var(--ag-host-card, #18181b)) 90%, var(--ag-host-fg, #ececef)));
      --ag-status-pill-text: var(--ag-host-fg, #ececef);
      --ag-status-pill-accent: var(--ag-host-fg-muted, #8a8a94);
      --ag-status-pill-border: var(--ag-host-border, rgba(255, 255, 255, 0.08));
    }
    .ag-status-pill-scope[data-status="paused"] {
      --ag-status-pill-bg: color-mix(in srgb, #f59e0b 14%, var(--ag-panel-surface, var(--ag-host-card, #18181b)));
      --ag-status-pill-text: color-mix(in srgb, #fde68a 55%, var(--ag-host-fg, #ffffff));
      --ag-status-pill-accent: #f59e0b;
      --ag-status-pill-border: rgba(245, 158, 11, 0.28);
    }
    .ag-status-pill-scope[data-status="blocked"] {
      --ag-status-pill-bg: color-mix(in srgb, #ef4444 14%, var(--ag-panel-surface, var(--ag-host-card, #18181b)));
      --ag-status-pill-text: color-mix(in srgb, #fecaca 55%, var(--ag-host-fg, #ffffff));
      --ag-status-pill-accent: #ef4444;
      --ag-status-pill-border: rgba(239, 68, 68, 0.28);
    }
    .ag-status-pill-scope[data-theme="light"] {
      --ag-status-pill-hover-overlay: rgba(15, 23, 42, 0.04);
      --ag-status-pill-focus-ring: rgb(124, 58, 237);
    }
    .ag-status-pill-scope[data-theme="light"][data-status="none"] {
      --ag-status-pill-bg: var(--ag-panel-surface, var(--ag-host-bg, #ffffff));
      --ag-status-pill-text: var(--ag-host-fg-secondary, #3f3f46);
      --ag-status-pill-accent: var(--ag-host-fg-muted, rgba(113, 113, 122, 0.85));
      --ag-status-pill-border: var(--ag-host-control-border, rgba(15, 23, 42, 0.14));
    }
    .ag-status-pill-scope[data-theme="light"][data-status="draft"] {
      --ag-status-pill-bg: var(--ag-panel-row-bg, color-mix(in srgb, var(--ag-panel-surface, var(--ag-host-bg, #ffffff)) 90%, var(--ag-host-fg, #27272a)));
      --ag-status-pill-text: var(--ag-host-fg, #27272a);
      --ag-status-pill-accent: var(--ag-host-fg-secondary, #52525b);
      --ag-status-pill-border: var(--ag-host-control-border, rgba(39, 39, 42, 0.14));
    }
    .ag-status-pill-scope[data-theme="light"][data-status="todo"] {
      --ag-status-pill-bg: color-mix(in srgb, var(--ag-panel-surface, var(--ag-panel-card, var(--ag-host-bg, #ffffff))) 82%, rgb(124, 58, 237));
      --ag-status-pill-text: #4c1d95;
      --ag-status-pill-accent: rgb(124, 58, 237);
      --ag-status-pill-border: rgba(124, 58, 237, 0.22);
    }
    .ag-status-pill-scope[data-theme="light"][data-status="in_progress"] {
      --ag-status-pill-bg: color-mix(in srgb, var(--ag-panel-surface, var(--ag-panel-card, var(--ag-host-bg, #ffffff))) 82%, #d97736);
      --ag-status-pill-text: #7c2d12;
      --ag-status-pill-accent: #d97736;
      --ag-status-pill-border: rgba(217, 119, 54, 0.24);
      --ag-status-pill-track: rgba(217, 119, 54, 0.24);
    }
    .ag-status-pill-scope[data-theme="light"][data-status="in_review"] {
      --ag-status-pill-bg: color-mix(in srgb, var(--ag-panel-surface, var(--ag-panel-card, var(--ag-host-bg, #ffffff))) 84%, #2563eb);
      --ag-status-pill-text: #1e3a8a;
      --ag-status-pill-accent: #2563eb;
      --ag-status-pill-border: rgba(37, 99, 235, 0.24);
      --ag-status-pill-track: rgba(37, 99, 235, 0.22);
    }
    .ag-status-pill-scope[data-theme="light"][data-status="completed"] {
      --ag-status-pill-bg: color-mix(in srgb, var(--ag-panel-surface, var(--ag-panel-card, var(--ag-host-bg, #ffffff))) 84%, #16803d);
      --ag-status-pill-text: #14532d;
      --ag-status-pill-accent: #16803d;
      --ag-status-pill-border: rgba(22, 128, 61, 0.24);
      --ag-status-pill-inverse: #ffffff;
    }
    .ag-status-pill-scope[data-theme="light"][data-status="shipped"] {
      --ag-status-pill-bg: color-mix(in srgb, var(--ag-panel-surface, var(--ag-panel-card, var(--ag-host-bg, #ffffff))) 84%, #c8286b);
      --ag-status-pill-text: #831843;
      --ag-status-pill-accent: #c8286b;
      --ag-status-pill-border: rgba(200, 40, 107, 0.24);
      --ag-status-pill-inverse: #ffffff;
    }
    .ag-status-pill-scope[data-theme="light"][data-status="canceled"] {
      --ag-status-pill-bg: var(--ag-panel-row-bg, color-mix(in srgb, var(--ag-panel-surface, var(--ag-host-bg, #ffffff)) 90%, var(--ag-host-fg, #27272a)));
      --ag-status-pill-text: var(--ag-host-fg, #27272a);
      --ag-status-pill-accent: var(--ag-host-fg-secondary, #52525b);
      --ag-status-pill-border: var(--ag-host-control-border, rgba(39, 39, 42, 0.14));
    }
    .ag-status-pill-scope[data-theme="light"][data-status="paused"] {
      --ag-status-pill-bg: color-mix(in srgb, var(--ag-panel-surface, var(--ag-panel-card, var(--ag-host-bg, #ffffff))) 80%, #ca8a04);
      --ag-status-pill-text: #78350f;
      --ag-status-pill-accent: #9a6700;
      --ag-status-pill-border: rgba(154, 103, 0, 0.24);
    }
    .ag-status-pill-scope[data-theme="light"][data-status="blocked"] {
      --ag-status-pill-bg: color-mix(in srgb, var(--ag-panel-surface, var(--ag-panel-card, var(--ag-host-bg, #ffffff))) 84%, #dc2626);
      --ag-status-pill-text: #991b1b;
      --ag-status-pill-accent: #dc2626;
      --ag-status-pill-border: rgba(220, 38, 38, 0.24);
    }
    .ag-status-pill-svg { display: block; overflow: visible; transform-origin: center; }
    .ag-status-pill-ring { opacity: 0; transform-origin: 12px 12px; transition: opacity 220ms ease, stroke 260ms ease, fill 260ms ease; }
    .ag-status-pill-ring-fill { fill: var(--ag-status-pill-accent); stroke: none; }
    .ag-status-pill-ring-dashed, .ag-status-pill-ring-solid { fill: none; stroke: var(--ag-status-pill-accent); }
    .ag-status-pill-progress-group { opacity: 0; transform-origin: 12px 12px; transition: opacity 220ms ease; }
    .ag-status-pill-ring-track { opacity: 1; fill: none; stroke: var(--ag-status-pill-track); }
    .ag-status-pill-ring-arc {
      opacity: 1; fill: none; stroke: var(--ag-status-pill-accent);
      stroke-dasharray: 56.55; stroke-dashoffset: 56.55;
      transform: rotate(-90deg); transform-origin: 12px 12px;
      transition: stroke-dashoffset 440ms cubic-bezier(0.22, 1, 0.36, 1), stroke 260ms ease;
    }
    .ag-status-pill-stroke { fill: none; stroke: var(--ag-status-pill-accent); transition: stroke 260ms ease; }
    .ag-status-pill-dot { fill: var(--ag-status-pill-accent); transform-origin: center; transform-box: fill-box; transition: fill 260ms ease; }
    .ag-status-pill-inverse-stroke { fill: none; stroke: var(--ag-status-pill-inverse); }
    .ag-status-pill-inverse-fill { fill: var(--ag-status-pill-inverse); }
    .ag-status-pill-scope[data-status="none"] .ag-status-pill-ring-dashed,
    .ag-status-pill-scope[data-status="draft"] .ag-status-pill-ring-dashed { opacity: 1; }
    .ag-status-pill-scope[data-status="todo"] .ag-status-pill-ring-solid,
    .ag-status-pill-scope[data-status="canceled"] .ag-status-pill-ring-solid,
    .ag-status-pill-scope[data-status="paused"] .ag-status-pill-ring-solid,
    .ag-status-pill-scope[data-status="blocked"] .ag-status-pill-ring-solid { opacity: 1; }
    .ag-status-pill-scope[data-status="in_progress"] .ag-status-pill-progress-group { opacity: 1; }
    .ag-status-pill-scope[data-status="in_progress"] .ag-status-pill-ring-arc { stroke-dashoffset: 27; }
    .ag-status-pill-scope[data-status="in_review"] .ag-status-pill-progress-group { opacity: 1; }
    .ag-status-pill-scope[data-status="in_review"] .ag-status-pill-ring-arc { stroke-dashoffset: 14; }
    .ag-status-pill-scope[data-status="completed"] .ag-status-pill-ring-fill,
    .ag-status-pill-scope[data-status="shipped"] .ag-status-pill-ring-fill { opacity: 1; }
    .ag-status-pill-face { opacity: 0; pointer-events: none; transform-origin: 12px 12px; transition: opacity 180ms ease; }
    .ag-status-pill-scope[data-status="none"] .ag-status-pill-face-none,
    .ag-status-pill-scope[data-status="draft"] .ag-status-pill-face-draft,
    .ag-status-pill-scope[data-status="todo"] .ag-status-pill-face-todo,
    .ag-status-pill-scope[data-status="in_progress"] .ag-status-pill-face-in-progress,
    .ag-status-pill-scope[data-status="in_review"] .ag-status-pill-face-in-review,
    .ag-status-pill-scope[data-status="completed"] .ag-status-pill-face-completed,
    .ag-status-pill-scope[data-status="shipped"] .ag-status-pill-face-shipped,
    .ag-status-pill-scope[data-status="canceled"] .ag-status-pill-face-canceled,
    .ag-status-pill-scope[data-status="paused"] .ag-status-pill-face-paused,
    .ag-status-pill-scope[data-status="blocked"] .ag-status-pill-face-blocked { opacity: 1; }
  `;

  const STATUS_STORAGE_KEY = 'ag_session_status_map_v1';
  const THINKING_ACTIVE_ATTR = 'data-ag-thinking-active';
  const LITE_MODE_ATTR = 'data-ag-lite-mode';
  const LITE_MODE_EVENT_NAMES = Object.freeze(['ag:lite-mode-changed', 'ag-lite-mode-change']);
  const THINKING_IDLE_TIMEOUT_MS = 12000;

  function readDomLiteModeFlag(docObj) {
    if (!docObj) return null;
    try {
      const rootVal = typeof docObj.documentElement?.getAttribute === 'function'
        ? docObj.documentElement.getAttribute(LITE_MODE_ATTR)
        : null;
      const bodyVal = typeof docObj.body?.getAttribute === 'function'
        ? docObj.body.getAttribute(LITE_MODE_ATTR)
        : null;
      if (rootVal === 'true' || bodyVal === 'true') return true;
      if (rootVal === 'false' || bodyVal === 'false') return false;
    } catch { }
    return null;
  }

  function extractLiteModeEventFlag(ev) {
    if (!ev || typeof ev !== 'object') return null;
    const detail = ev.detail;
    if (typeof detail === 'boolean') return detail;
    if (detail && typeof detail === 'object') {
      const keys = ['enabled', 'active', 'liteMode', 'lite', 'litePerformanceMode'];
      for (let i = 0; i < keys.length; i += 1) {
        if (typeof detail[keys[i]] === 'boolean') return detail[keys[i]];
      }
    }
    return null;
  }
  const MINIMIZED_SCREEN_COORD_THRESHOLD = -30000;
  const CHAT_STREAM_NOISE_TESTIDS = new Set([
    'conversation-view',
    'agent-response',
    'user-message',
    'message-list',
    'chat-messages',
    'cascade-system-message-toolbar',
    'tool-call',
    'thinking-block',
    'thought-block',
    'code-block',
    'conversation-messages'
  ]);
  const CHAT_STREAM_NOISE_SELECTOR = '[data-testid="conversation-view"], [data-testid="agent-response"], [data-testid="user-message"], [data-testid="message-list"], [data-testid="chat-messages"], [data-testid="cascade-system-message-toolbar"], [data-testid="tool-call"], [data-testid="thinking-block"], [data-testid="thought-block"], [data-testid="code-block"], [data-testid="conversation-messages"], .markdown-body, .prose';
  const activeMenuEntriesByDoc = new WeakMap();
  let statusPillThinkingSourceSeq = 0;

  function normalizeScopeSuffix(raw) {
    const cleaned = String(raw ?? '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '');
    if (!cleaned || cleaned === 'primary' || cleaned === 'default' || cleaned === 'main') {
      return '';
    }
    return cleaned;
  }

  function registerDocMenuEntry(doc, entry) {
    if (!doc || typeof doc !== 'object' || !entry) return;
    let set = activeMenuEntriesByDoc.get(doc);
    if (!set) {
      set = new Set();
      activeMenuEntriesByDoc.set(doc, set);
    }
    set.add(entry);
  }

  function unregisterDocMenuEntry(doc, entry) {
    if (!doc || typeof doc !== 'object' || !entry) return;
    const set = activeMenuEntriesByDoc.get(doc);
    if (!set) return;
    set.delete(entry);
    if (set.size === 0) activeMenuEntriesByDoc.delete(doc);
  }

  function closeSiblingMenusInDoc(doc, selfEntry) {
    if (!doc || typeof doc !== 'object') return;
    const set = activeMenuEntriesByDoc.get(doc);
    if (!set || set.size <= 1) return;
    for (const entry of Array.from(set)) {
      if (entry !== selfEntry && entry.isOpen()) {
        try { entry.closeMenu({ restoreFocus: false }); } catch { }
      }
    }
  }

  function syncDocThinkingActiveSource(doc, sourceKey, active) {
    try {
      const rootEl = doc?.documentElement;
      if (!rootEl || typeof rootEl.setAttribute !== 'function') return false;
      let sources = rootEl.__agThinkingActiveSources;
      if (!(sources instanceof Set)) {
        sources = new Set();
        rootEl.__agThinkingActiveSources = sources;
      }
      if (active) {
        sources.add(sourceKey);
        if (rootEl.getAttribute?.(THINKING_ACTIVE_ATTR) !== 'true') {
          rootEl.setAttribute(THINKING_ACTIVE_ATTR, 'true');
        }
        return true;
      }
      sources.delete(sourceKey);
      if (sources.size === 0) {
        rootEl.removeAttribute?.(THINKING_ACTIVE_ATTR);
      }
      return sources.size > 0;
    } catch {
      return false;
    }
  }

  function resolveThinkingActiveFromPatch(patch, resolvedStatus) {
    if (patch && typeof patch === 'object') {
      if (patch.thinking === false || patch.isThinking === false || patch.generating === false || patch.isGenerating === false || patch.streaming === false || patch.isStreaming === false) {
        return false;
      }
      if (patch.thinking === true || patch.isThinking === true || patch.generating === true || patch.isGenerating === true || patch.streaming === true || patch.isStreaming === true) {
        return true;
      }
      const rawPhase = String(patch.phase || patch.streamState || patch.rawStatus || '').trim().toLowerCase();
      if (rawPhase === 'thinking' || rawPhase === 'generating' || rawPhase === 'streaming') return true;
      if (rawPhase === 'idle' || rawPhase === 'done' || rawPhase === 'completed' || rawPhase === 'aborted' || rawPhase === 'failed') return false;
      const rawStatusStr = typeof patch.status === 'string' ? patch.status.trim().toLowerCase() : '';
      if (rawStatusStr === 'thinking' || rawStatusStr === 'generating' || rawStatusStr === 'streaming') return true;
    }
    return resolvedStatus === 'in_progress';
  }

  const SHARED_STATUS_ANIMATION_CSS = `
    .ag-status-pill-scope[data-animated="true"][data-status="draft"]:hover .ag-status-pill-ring-dashed,
    .ag-status-pill-scope[data-animated="true"][data-status="draft"]:focus-visible .ag-status-pill-ring-dashed,
    .ag-status-pill-scope[data-animated="true"][data-status="draft"]:has(:focus-visible) .ag-status-pill-ring-dashed,
    .ag-status-pill-scope[data-animated="true"][data-status="draft"].ag-status-pill-is-morphing .ag-status-pill-ring-dashed { animation: ag-status-pill-spin-slow 1.6s linear 1; }
    .ag-status-pill-scope[data-animated="true"][data-status="todo"]:hover .ag-status-pill-eye-left,
    .ag-status-pill-scope[data-animated="true"][data-status="todo"]:hover .ag-status-pill-eye-right,
    .ag-status-pill-scope[data-animated="true"][data-status="todo"]:focus-visible .ag-status-pill-eye-left,
    .ag-status-pill-scope[data-animated="true"][data-status="todo"]:focus-visible .ag-status-pill-eye-right,
    .ag-status-pill-scope[data-animated="true"][data-status="todo"].ag-status-pill-is-morphing .ag-status-pill-eye-left,
    .ag-status-pill-scope[data-animated="true"][data-status="todo"].ag-status-pill-is-morphing .ag-status-pill-eye-right { animation: ag-status-pill-blink 0.8s ease-in-out 1; }
    .ag-status-pill-scope[data-animated="true"][data-status="in_progress"] .ag-status-pill-progress-group {
      transform-box: view-box;
      transform-origin: 12px 12px;
      will-change: transform;
      animation: ag-status-pill-spin-medium 3.4s linear infinite;
      animation-delay: var(--ag-sb-spin-offset, 0s);
    }
    .ag-status-pill-scope[data-animated="true"][data-status="in_review"]:hover .ag-status-pill-review-eyes,
    .ag-status-pill-scope[data-animated="true"][data-status="in_review"]:focus-visible .ag-status-pill-review-eyes,
    .ag-status-pill-scope[data-animated="true"][data-status="in_review"].ag-status-pill-is-morphing .ag-status-pill-review-eyes { animation: ag-status-pill-curious-look 1.1s ease-in-out 1; }
    .ag-status-pill-scope[data-animated="true"][data-status="completed"]:hover .ag-status-pill-face-completed,
    .ag-status-pill-scope[data-animated="true"][data-status="completed"]:focus-visible .ag-status-pill-face-completed,
    .ag-status-pill-scope[data-animated="true"][data-status="completed"].ag-status-pill-is-morphing .ag-status-pill-face-completed { animation: ag-status-pill-happy-bob 0.8s ease-in-out 1; }
    .ag-status-pill-scope[data-animated="true"][data-status="shipped"]:hover .ag-status-pill-face-shipped,
    .ag-status-pill-scope[data-animated="true"][data-status="shipped"]:focus-visible .ag-status-pill-face-shipped,
    .ag-status-pill-scope[data-animated="true"][data-status="shipped"].ag-status-pill-is-morphing .ag-status-pill-face-shipped { animation: ag-status-pill-heart-pulse 0.85s ease-in-out 1; }
    .ag-status-pill-scope[data-animated="true"][data-status="paused"]:hover .ag-status-pill-svg,
    .ag-status-pill-scope[data-animated="true"][data-status="paused"]:focus-visible .ag-status-pill-svg,
    .ag-status-pill-scope[data-animated="true"][data-status="paused"].ag-status-pill-is-morphing .ag-status-pill-svg { animation: ag-status-pill-breathe 0.9s ease-in-out 1; }
    @keyframes ag-status-pill-spin-slow { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
    @keyframes ag-status-pill-spin-medium { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
    @keyframes ag-status-pill-blink { 0%, 44%, 50%, 100% { transform: scaleY(1); } 47% { transform: scaleY(0.15); } }
    @keyframes ag-status-pill-curious-look {
      0%, 100% { transform: translate(0, 0); }
      30%, 48% { transform: translate(0.9px, -0.4px); }
      68%, 82% { transform: translate(-0.8px, 0.2px); }
    }
    @keyframes ag-status-pill-happy-bob { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-0.9px); } }
    @keyframes ag-status-pill-heart-pulse { 0%, 100% { transform: scale(1); } 45% { transform: scale(1.07); } 70% { transform: scale(0.98); } }
    @keyframes ag-status-pill-breathe { 0%, 100% { transform: scale(1); } 50% { transform: scale(0.96); } }
    .ag-status-pill-scope[data-page-hidden="true"] *,
    .ag-status-pill-scope[data-page-hidden="true"] *::before,
    .ag-status-pill-scope[data-page-hidden="true"] *::after,
    html[data-ag-idle-sleep="true"] .ag-status-pill-scope *,
    html[data-ag-idle-sleep="true"] .ag-status-pill-scope *::before,
    html[data-ag-idle-sleep="true"] .ag-status-pill-scope *::after {
      animation: none !important;
      animation-play-state: paused !important;
      will-change: auto !important;
    }
    @media (prefers-reduced-motion: reduce) {
      .ag-status-pill-scope *, .ag-status-pill-scope *::before, .ag-status-pill-scope *::after { animation: none !important; will-change: auto !important; }
    }
  `;

  const PILL_CSS = `
    :host {
      all: initial;
      display: inline-flex;
      align-items: center;
      vertical-align: middle;
      margin-left: 6px;
      flex-shrink: 0;
      -webkit-app-region: no-drag;
      app-region: no-drag;
      font-family: var(--ag-host-font-family, "Google Sans Flex", "Google Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif);
    }
    * { box-sizing: border-box; }
    ${SHARED_STATUS_TOKEN_CSS}
    .ag-status-pill-host { display: inline-flex; align-items: center; }
    .ag-status-pill-shell {
      position: relative;
      display: inline-flex;
      align-items: stretch;
      height: 24px;
      margin: 0;
      padding: 0;
      border: 1px solid var(--ag-status-pill-border);
      border-radius: 8px;
      background-color: var(--ag-status-pill-bg);
      color: var(--ag-status-pill-text);
      overflow: hidden;
      user-select: none;
      transition:
        width 420ms cubic-bezier(0.34, 1.48, 0.64, 1),
        background-color 240ms ease,
        border-color 240ms ease,
        color 200ms ease,
        box-shadow 180ms ease;
    }
    :host([data-dynbg-thinking="true"]) .ag-status-pill-shell,
    :host-context(html.ag-dynbg-active.ag-dynbg-thinking) .ag-status-pill-shell {
      background-color: color-mix(in srgb, var(--ag-status-pill-bg) 48%, rgba(255, 255, 255, 0.06)) !important;
      border-color: color-mix(in srgb, var(--ag-status-pill-border) 68%, rgba(255, 255, 255, 0.16)) !important;
      backdrop-filter: blur(14px) saturate(1.28);
      -webkit-backdrop-filter: blur(14px) saturate(1.28);
    }
    :host([data-dynbg-thinking="true"]) .ag-status-pill-scope[data-theme="light"] .ag-status-pill-shell,
    :host-context(html.ag-dynbg-active.ag-dynbg-thinking.ag-dynbg-light) .ag-status-pill-shell {
      background-color: color-mix(in srgb, var(--ag-status-pill-bg) 46%, rgba(255, 255, 255, 0.34)) !important;
      border-color: color-mix(in srgb, var(--ag-status-pill-border) 62%, rgba(15, 23, 42, 0.10)) !important;
      backdrop-filter: blur(14px) saturate(1.28);
      -webkit-backdrop-filter: blur(14px) saturate(1.28);
    }
    html[data-ag-thinking-active="true"] .ag-status-pill-shell,
    :host-context(html[data-ag-thinking-active="true"]) .ag-status-pill-shell,
    :host([data-ag-thinking-active="true"]) .ag-status-pill-shell {
      background-color: color-mix(in srgb, var(--ag-status-pill-bg) 94%, rgba(24, 24, 30, 0.96)) !important;
      border-color: color-mix(in srgb, var(--ag-status-pill-border) 86%, rgba(255, 255, 255, 0.14)) !important;
      backdrop-filter: none !important;
      -webkit-backdrop-filter: none !important;
    }
    html[data-ag-thinking-active="true"].ag-dynbg-light .ag-status-pill-shell,
    :host-context(html[data-ag-thinking-active="true"].ag-dynbg-light) .ag-status-pill-shell,
    :host-context(html[data-ag-thinking-active="true"]) .ag-status-pill-scope[data-theme="light"] .ag-status-pill-shell,
    :host([data-ag-thinking-active="true"]) .ag-status-pill-scope[data-theme="light"] .ag-status-pill-shell {
      background-color: color-mix(in srgb, var(--ag-status-pill-bg) 95%, rgba(255, 255, 255, 0.98)) !important;
      border-color: color-mix(in srgb, var(--ag-status-pill-border) 84%, rgba(15, 23, 42, 0.12)) !important;
      backdrop-filter: none !important;
      -webkit-backdrop-filter: none !important;
    }
    .ag-status-pill-shell:has(:focus-visible) { box-shadow: 0 0 0 2px var(--ag-status-pill-focus-ring); }
    .ag-status-pill-btn {
      position: relative;
      display: inline-flex;
      align-items: center;
      justify-content: flex-start;
      gap: 5px;
      height: 100%;
      padding: 0 6px 0 6px;
      margin: 0;
      border: 0;
      background: transparent;
      color: inherit;
      font-family: inherit;
      font-size: 12px;
      font-weight: 400;
      line-height: 1;
      letter-spacing: -0.01em;
      white-space: nowrap;
      cursor: pointer;
      user-select: none;
      outline: none;
      transition: transform 140ms cubic-bezier(0.22, 1, 0.36, 1), background-color 140ms ease;
    }
    .ag-status-pill-btn:hover { background: var(--ag-status-pill-hover-overlay); }
    .ag-status-pill-btn:active { transform: scale(0.965); }
    .ag-status-pill-btn:focus-visible,
    .ag-status-pill-caret-btn:focus-visible { outline: 2px solid var(--ag-status-pill-focus-ring); outline-offset: -2px; }
    .ag-status-pill-caret-btn {
      position: relative;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 20px;
      height: 100%;
      padding: 0;
      margin: 0;
      border: 0;
      border-left: 1px solid var(--ag-status-pill-border);
      background: transparent;
      color: inherit;
      cursor: pointer;
      user-select: none;
      outline: none;
      flex-shrink: 0;
      transition: transform 140ms cubic-bezier(0.22, 1, 0.36, 1), background-color 140ms ease;
    }
    .ag-status-pill-caret-btn:hover { background: var(--ag-status-pill-hover-overlay); }
    .ag-status-pill-caret-btn:active { background: var(--ag-status-pill-hover-overlay); transform: scale(0.92); }
    .ag-status-pill-icon-wrap { position: relative; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
    .ag-status-pill-label-wrap { display: inline-flex; align-items: center; overflow: hidden; }
    .ag-status-pill-host[data-collapsed="true"] .ag-status-pill-label-wrap { display: none; }
    .ag-status-pill-label { display: inline-block; line-height: 1.15; }
    .ag-status-pill-caret {
      display: inline-flex; align-items: center; justify-content: center; opacity: 0.66;
      transition: transform 180ms ease, opacity 150ms ease;
    }
    .ag-status-pill-caret-btn:hover .ag-status-pill-caret { opacity: 0.95; }
    .ag-status-pill-host[data-menu-open="true"] .ag-status-pill-caret { transform: rotate(180deg); opacity: 0.95; }
    .ag-status-pill-host[data-animated="true"].ag-status-pill-is-morphing .ag-status-pill-label {
      animation: ag-status-pill-label-in 340ms cubic-bezier(0.22, 1, 0.36, 1) both;
    }
    .ag-status-pill-host[data-animated="true"][data-morph-phase="b"].ag-status-pill-is-morphing .ag-status-pill-label {
      animation-name: ag-status-pill-label-in-b;
    }
    .ag-status-pill-host[data-animated="true"].ag-status-pill-is-morphing .ag-status-pill-svg {
      animation: ag-status-pill-icon-pop 420ms cubic-bezier(0.34, 1.56, 0.64, 1) both;
    }
    .ag-status-pill-host[data-animated="true"][data-morph-phase="b"].ag-status-pill-is-morphing .ag-status-pill-svg {
      animation-name: ag-status-pill-icon-pop-b;
    }
    .ag-status-pill-host[data-animated="true"][data-status="blocked"].ag-status-pill-is-morphing .ag-status-pill-svg {
      animation: ag-status-pill-blocked-shake 420ms cubic-bezier(0.36, 0.07, 0.19, 0.97) both;
    }
    .ag-status-pill-host[data-animated="true"][data-status="blocked"][data-morph-phase="b"].ag-status-pill-is-morphing .ag-status-pill-svg {
      animation-name: ag-status-pill-blocked-shake-b;
    }
    ${SHARED_STATUS_ANIMATION_CSS}
    @keyframes ag-status-pill-label-in {
      0% { opacity: 0; transform: translate3d(0, 4px, 0); }
      100% { opacity: 1; transform: translate3d(0, 0, 0); }
    }
    @keyframes ag-status-pill-label-in-b {
      0% { opacity: 0; transform: translate3d(0, 4px, 0); }
      100% { opacity: 1; transform: translate3d(0, 0, 0); }
    }
    @keyframes ag-status-pill-icon-pop {
      0% { transform: scale(0.76) rotate(-8deg); }
      60% { transform: scale(1.08) rotate(3deg); }
      100% { transform: scale(1) rotate(0deg); }
    }
    @keyframes ag-status-pill-icon-pop-b {
      0% { transform: scale(0.76) rotate(-8deg); }
      60% { transform: scale(1.08) rotate(3deg); }
      100% { transform: scale(1) rotate(0deg); }
    }
    @keyframes ag-status-pill-blocked-shake {
      0%, 100% { transform: translateX(0); }
      20% { transform: translateX(-2px); }
      40% { transform: translateX(2px); }
      60% { transform: translateX(-1.5px); }
      80% { transform: translateX(1px); }
    }
    @keyframes ag-status-pill-blocked-shake-b {
      0%, 100% { transform: translateX(0); }
      20% { transform: translateX(-2px); }
      40% { transform: translateX(2px); }
      60% { transform: translateX(-1.5px); }
      80% { transform: translateX(1px); }
    }
    .ag-status-pill-host[data-page-hidden="true"] *,
    .ag-status-pill-host[data-page-hidden="true"] *::before,
    .ag-status-pill-host[data-page-hidden="true"] *::after {
      animation-play-state: paused !important;
    }
    @media (prefers-reduced-motion: reduce) {
      .ag-status-pill-shell, .ag-status-pill-btn, .ag-status-pill-caret-btn, .ag-status-pill-caret, .ag-status-pill-ring, .ag-status-pill-ring-arc, .ag-status-pill-face { transition: none !important; }
      .ag-status-pill-btn:active, .ag-status-pill-caret-btn:active { transform: none !important; }
      .ag-status-pill-host *, .ag-status-pill-host *::before, .ag-status-pill-host *::after { animation: none !important; }
    }
    html[data-ag-lite-mode="true"] .ag-status-pill-scope .ag-status-pill-shell,
    body[data-ag-lite-mode="true"] .ag-status-pill-scope .ag-status-pill-shell,
    :host([data-ag-lite-mode="true"]) .ag-status-pill-scope .ag-status-pill-shell,
    :host([data-dynbg-thinking="true"][data-ag-lite-mode="true"]) .ag-status-pill-scope .ag-status-pill-shell,
    :host-context(html[data-ag-lite-mode="true"]) .ag-status-pill-scope .ag-status-pill-shell,
    :host-context(html.ag-dynbg-active[data-ag-lite-mode="true"]) .ag-status-pill-scope .ag-status-pill-shell,
    :host-context(body[data-ag-lite-mode="true"]) .ag-status-pill-scope .ag-status-pill-shell,
    .ag-status-pill-scope[data-ag-lite-mode="true"] .ag-status-pill-shell {
      background-color: color-mix(in srgb, #181a20 84%, var(--ag-status-pill-text, #f59e0b) 16%) !important;
      border-color: color-mix(in srgb, #181a20 64%, var(--ag-status-pill-text, #f59e0b) 36%) !important;
      backdrop-filter: none !important;
      -webkit-backdrop-filter: none !important;
      box-shadow: none !important;
    }
    html[data-ag-lite-mode="true"].ag-dynbg-light .ag-status-pill-scope .ag-status-pill-shell,
    :host([data-ag-lite-mode="true"]) .ag-status-pill-scope[data-theme="light"] .ag-status-pill-shell,
    :host([data-dynbg-thinking="true"][data-ag-lite-mode="true"]) .ag-status-pill-scope[data-theme="light"] .ag-status-pill-shell,
    :host-context(html[data-ag-lite-mode="true"].ag-dynbg-light) .ag-status-pill-scope .ag-status-pill-shell,
    :host-context(html.ag-dynbg-active.ag-dynbg-light[data-ag-lite-mode="true"]) .ag-status-pill-scope .ag-status-pill-shell,
    :host-context(html[data-ag-lite-mode="true"]) .ag-status-pill-scope[data-theme="light"] .ag-status-pill-shell,
    :host-context(body[data-ag-lite-mode="true"]) .ag-status-pill-scope[data-theme="light"] .ag-status-pill-shell,
    .ag-status-pill-scope[data-theme="light"][data-ag-lite-mode="true"] .ag-status-pill-shell {
      background-color: color-mix(in srgb, #ffffff 86%, var(--ag-status-pill-text, #b45309) 14%) !important;
      border-color: color-mix(in srgb, #ffffff 68%, var(--ag-status-pill-text, #b45309) 32%) !important;
      backdrop-filter: none !important;
      -webkit-backdrop-filter: none !important;
      box-shadow: none !important;
    }
    :host([data-ag-lite-mode="true"]) .ag-status-pill-shell:has(:focus-visible),
    :host-context(html[data-ag-lite-mode="true"]) .ag-status-pill-shell:has(:focus-visible),
    :host-context(body[data-ag-lite-mode="true"]) .ag-status-pill-shell:has(:focus-visible),
    .ag-status-pill-scope[data-ag-lite-mode="true"] .ag-status-pill-shell:has(:focus-visible) {
      box-shadow: 0 0 0 2px var(--ag-status-pill-focus-ring) !important;
    }
    :host([data-ag-lite-mode="true"]) *,
    :host([data-ag-lite-mode="true"]) *::before,
    :host([data-ag-lite-mode="true"]) *::after,
    :host-context(html[data-ag-lite-mode="true"]) *,
    :host-context(html[data-ag-lite-mode="true"]) *::before,
    :host-context(html[data-ag-lite-mode="true"]) *::after,
    :host-context(body[data-ag-lite-mode="true"]) *,
    :host-context(body[data-ag-lite-mode="true"]) *::before,
    :host-context(body[data-ag-lite-mode="true"]) *::after,
    .ag-status-pill-scope[data-ag-lite-mode="true"],
    .ag-status-pill-scope[data-ag-lite-mode="true"] *,
    .ag-status-pill-scope[data-ag-lite-mode="true"] *::before,
    .ag-status-pill-scope[data-ag-lite-mode="true"] *::after {
      backdrop-filter: none !important;
      -webkit-backdrop-filter: none !important;
      animation: none !important;
      animation-play-state: paused !important;
      transition: none !important;
      transition-duration: 0s !important;
      will-change: auto !important;
    }
    :host([data-ag-lite-mode="true"]) .ag-status-pill-btn:active,
    :host([data-ag-lite-mode="true"]) .ag-status-pill-caret-btn:active,
    :host-context(html[data-ag-lite-mode="true"]) .ag-status-pill-btn:active,
    :host-context(html[data-ag-lite-mode="true"]) .ag-status-pill-caret-btn:active,
    :host-context(body[data-ag-lite-mode="true"]) .ag-status-pill-btn:active,
    :host-context(body[data-ag-lite-mode="true"]) .ag-status-pill-caret-btn:active,
    .ag-status-pill-scope[data-ag-lite-mode="true"] .ag-status-pill-btn:active,
    .ag-status-pill-scope[data-ag-lite-mode="true"] .ag-status-pill-caret-btn:active {
      transform: none !important;
    }
  `;

  const MENU_CSS = `
    :host {
      all: initial;
      position: fixed;
      top: 0;
      left: 0;
      width: 0;
      height: 0;
      margin: 0;
      padding: 0;
      border: 0;
      background: transparent;
      box-shadow: none;
      overflow: visible;
      z-index: 2147483640;
      pointer-events: none;
      font-family: var(--ag-host-font-family, "Google Sans Flex", "Google Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif);
    }
    :host([hidden]) {
      display: none !important;
    }
    .ag-sp-menu[hidden] {
      display: none !important;
    }
    * { box-sizing: border-box; }
    ${SHARED_STATUS_TOKEN_CSS}
    .ag-sp-menu {
      position: fixed;
      min-width: 196px;
      padding: 6px;
      border-radius: 12px;
      -webkit-app-region: no-drag;
      app-region: no-drag;
      background: var(--ag-panel-popover-bg, var(--ag-panel-elevated, #1d1d21));
      border: 1px solid var(--ag-host-control-border, rgba(255, 255, 255, 0.12));
      box-shadow: 0 16px 38px rgba(0, 0, 0, 0.56), 0 2px 8px rgba(0, 0, 0, 0.34);
      color: var(--ag-host-fg, #f4f4f6);
      pointer-events: auto;
      transform-origin: top left;
      animation: agSpMenuIn 160ms cubic-bezier(0.22, 1, 0.36, 1) both;
    }
    .ag-sp-menu[data-placement="top"] {
      transform-origin: bottom left;
      animation-name: agSpMenuInTop;
    }
    .ag-sp-menu[data-theme="light"] {
      background: var(--ag-panel-popover-bg, var(--ag-panel-elevated, #ffffff));
      border: 1px solid var(--ag-host-control-border, rgba(15, 23, 42, 0.12));
      box-shadow: 0 12px 32px rgba(15, 23, 42, 0.14), 0 2px 8px rgba(15, 23, 42, 0.08);
      color: var(--ag-host-fg, #18181b);
    }
    .ag-sp-menu-hdr {
      padding: 4px 8px 6px;
      font-size: 11px;
      font-weight: 450;
      color: var(--ag-host-fg-secondary, #a1a1aa);
      letter-spacing: 0.02em;
    }
    .ag-sp-menu[data-theme="light"] .ag-sp-menu-hdr { color: var(--ag-host-fg-secondary, #52525b); }
    .ag-sp-list { display: flex; flex-direction: column; gap: 2px; }
    .ag-sp-item {
      display: flex; align-items: center; gap: 8px; width: 100%;
      padding: 6px 8px; border: 0; border-radius: 8px;
      background: transparent; color: inherit; cursor: pointer;
      font-family: inherit; font-size: 12.5px; font-weight: 400; text-align: left;
      transition: transform 120ms cubic-bezier(0.22, 1, 0.36, 1), background-color 120ms ease;
    }
    .ag-sp-item:hover { background: rgba(255, 255, 255, 0.08); }
    .ag-sp-item:active { transform: scale(0.975); }
    .ag-sp-item:focus-visible { outline: 2px solid var(--ag-status-pill-focus-ring); outline-offset: -2px; }
    .ag-sp-menu[data-theme="light"] .ag-sp-item:hover { background: rgba(15, 23, 42, 0.05); }
    .ag-sp-item[aria-checked="true"],
    .ag-sp-item[aria-selected="true"] { background: rgba(255, 255, 255, 0.11); font-weight: 450; }
    .ag-sp-menu[data-theme="light"] .ag-sp-item[aria-checked="true"],
    .ag-sp-menu[data-theme="light"] .ag-sp-item[aria-selected="true"] { background: rgba(15, 23, 42, 0.07); }
    .ag-sp-item-label { flex: 1; }
    .ag-sp-check { width: 14px; height: 14px; opacity: 0; color: #60a5fa; flex-shrink: 0; }
    .ag-sp-menu[data-theme="light"] .ag-sp-check { color: #2563eb; }
    .ag-sp-item[aria-checked="true"] .ag-sp-check,
    .ag-sp-item[aria-selected="true"] .ag-sp-check { opacity: 1; }
    .ag-sp-sep { height: 1px; margin: 6px 4px; background: rgba(255, 255, 255, 0.09); }
    .ag-sp-menu[data-theme="light"] .ag-sp-sep { background: rgba(15, 23, 42, 0.09); }
    .ag-sp-auto-btn,
    .ag-sp-clear-btn {
      display: flex; align-items: center; gap: 8px; width: 100%;
      padding: 6.5px 8px; border: 0; border-radius: 8px;
      background: transparent; color: var(--ag-host-fg, #d4d4d8); cursor: pointer;
      font-family: inherit; font-size: 12.5px; font-weight: 400; text-align: left;
      transition: transform 120ms cubic-bezier(0.22, 1, 0.36, 1), background-color 120ms ease, opacity 120ms ease, color 120ms ease;
    }
    .ag-sp-auto-btn:active,
    .ag-sp-clear-btn:active:not(:disabled) { transform: scale(0.975); }
    .ag-sp-auto-btn:focus-visible,
    .ag-sp-clear-btn:focus-visible,
    .ag-sp-archive-btn:focus-visible { outline: 2px solid var(--ag-status-pill-focus-ring); outline-offset: -2px; }
    .ag-sp-menu[data-theme="light"] .ag-sp-auto-btn,
    .ag-sp-menu[data-theme="light"] .ag-sp-clear-btn { color: var(--ag-host-fg, #3f3f46); }
    .ag-sp-auto-btn[data-enabled="true"] { color: #93c5fd; }
    .ag-sp-menu[data-theme="light"] .ag-sp-auto-btn[data-enabled="true"] { color: #1d4ed8; }
    .ag-sp-auto-btn:hover,
    .ag-sp-clear-btn:hover:not(:disabled) { background: rgba(255, 255, 255, 0.08); }
    .ag-sp-menu[data-theme="light"] .ag-sp-auto-btn:hover,
    .ag-sp-menu[data-theme="light"] .ag-sp-clear-btn:hover:not(:disabled) { background: rgba(15, 23, 42, 0.06); }
    .ag-sp-clear-btn:disabled { opacity: 0.42; cursor: default; }
    .ag-sp-archive-btn {
      display: flex; align-items: center; gap: 8px; width: 100%;
      padding: 7px 8px; border: 0; border-radius: 8px;
      background: transparent; color: #fcd34d; cursor: pointer;
      font-family: inherit; font-size: 12.5px; font-weight: 400; text-align: left;
      transition: transform 120ms cubic-bezier(0.22, 1, 0.36, 1), background-color 120ms ease, opacity 120ms ease;
    }
    .ag-sp-menu[data-theme="light"] .ag-sp-archive-btn { color: #92400e; }
    .ag-sp-archive-btn:hover:not(:disabled) { background: rgba(245, 158, 11, 0.12); }
    .ag-sp-archive-btn:active:not(:disabled) { transform: scale(0.975); }
    .ag-sp-archive-btn:disabled { opacity: 0.55; cursor: wait; }
    .ag-sp-feedback {
      margin: 4px 6px 2px;
      padding: 4px 8px;
      border-radius: 6px;
      font-size: 11px;
      line-height: 1.35;
      background: rgba(255, 255, 255, 0.06);
      color: var(--ag-host-fg, #d4d4d8);
    }
    .ag-sp-menu[data-theme="light"] .ag-sp-feedback {
      background: rgba(15, 23, 42, 0.05);
      color: var(--ag-host-fg, #3f3f46);
    }
    .ag-sp-feedback[data-tone="ok"] { color: #6ee7b7; }
    .ag-sp-menu[data-theme="light"] .ag-sp-feedback[data-tone="ok"] { color: #065f46; }
    .ag-sp-feedback[data-tone="err"] { color: #fecaca; }
    .ag-sp-menu[data-theme="light"] .ag-sp-feedback[data-tone="err"] { color: #b91c1c; }
    @keyframes agSpMenuIn {
      from { opacity: 0; transform: translate3d(0, -4px, 0) scale(0.97); }
      to { opacity: 1; transform: translate3d(0, 0, 0) scale(1); }
    }
    @keyframes agSpMenuInTop {
      from { opacity: 0; transform: translate3d(0, 4px, 0) scale(0.97); }
      to { opacity: 1; transform: translate3d(0, 0, 0) scale(1); }
    }
    @media (prefers-reduced-motion: reduce) {
      .ag-sp-menu { animation: none !important; will-change: auto; }
      .ag-sp-item, .ag-sp-auto-btn, .ag-sp-clear-btn, .ag-sp-archive-btn { transition: none !important; }
      .ag-sp-item:active, .ag-sp-auto-btn:active, .ag-sp-clear-btn:active, .ag-sp-archive-btn:active { transform: none !important; }
    }
    :host([data-ag-lite-mode="true"]) .ag-sp-menu,
    :host-context(html[data-ag-lite-mode="true"]) .ag-sp-menu,
    :host-context(body[data-ag-lite-mode="true"]) .ag-sp-menu,
    .ag-sp-menu[data-ag-lite-mode="true"] {
      background: #1b1d24 !important;
      border-color: rgba(255, 255, 255, 0.22) !important;
      color: #f4f4f7 !important;
      backdrop-filter: none !important;
      -webkit-backdrop-filter: none !important;
      box-shadow: none !important;
      animation: none !important;
      transition: none !important;
      transition-duration: 0s !important;
      will-change: auto !important;
    }
    :host([data-ag-lite-mode="true"]) .ag-sp-menu[data-theme="light"],
    :host-context(html[data-ag-lite-mode="true"]) .ag-sp-menu[data-theme="light"],
    :host-context(body[data-ag-lite-mode="true"]) .ag-sp-menu[data-theme="light"],
    .ag-sp-menu[data-theme="light"][data-ag-lite-mode="true"] {
      background: #ffffff !important;
      border-color: rgba(15, 23, 42, 0.22) !important;
      color: #111827 !important;
      backdrop-filter: none !important;
      -webkit-backdrop-filter: none !important;
      box-shadow: none !important;
    }
    :host([data-ag-lite-mode="true"]) .ag-sp-menu *,
    :host([data-ag-lite-mode="true"]) .ag-sp-menu *::before,
    :host([data-ag-lite-mode="true"]) .ag-sp-menu *::after,
    :host-context(html[data-ag-lite-mode="true"]) .ag-sp-menu *,
    :host-context(html[data-ag-lite-mode="true"]) .ag-sp-menu *::before,
    :host-context(html[data-ag-lite-mode="true"]) .ag-sp-menu *::after,
    :host-context(body[data-ag-lite-mode="true"]) .ag-sp-menu *,
    :host-context(body[data-ag-lite-mode="true"]) .ag-sp-menu *::before,
    :host-context(body[data-ag-lite-mode="true"]) .ag-sp-menu *::after,
    .ag-sp-menu[data-ag-lite-mode="true"] *,
    .ag-sp-menu[data-ag-lite-mode="true"] *::before,
    .ag-sp-menu[data-ag-lite-mode="true"] *::after {
      backdrop-filter: none !important;
      -webkit-backdrop-filter: none !important;
      animation: none !important;
      transition: none !important;
      transition-duration: 0s !important;
      will-change: auto !important;
    }
    :host([data-ag-lite-mode="true"]) .ag-sp-item:active,
    :host([data-ag-lite-mode="true"]) .ag-sp-auto-btn:active,
    :host([data-ag-lite-mode="true"]) .ag-sp-clear-btn:active,
    :host([data-ag-lite-mode="true"]) .ag-sp-archive-btn:active,
    :host-context(html[data-ag-lite-mode="true"]) .ag-sp-item:active,
    :host-context(html[data-ag-lite-mode="true"]) .ag-sp-auto-btn:active,
    :host-context(html[data-ag-lite-mode="true"]) .ag-sp-clear-btn:active,
    :host-context(html[data-ag-lite-mode="true"]) .ag-sp-archive-btn:active,
    :host-context(body[data-ag-lite-mode="true"]) .ag-sp-item:active,
    :host-context(body[data-ag-lite-mode="true"]) .ag-sp-auto-btn:active,
    :host-context(body[data-ag-lite-mode="true"]) .ag-sp-clear-btn:active,
    :host-context(body[data-ag-lite-mode="true"]) .ag-sp-archive-btn:active,
    .ag-sp-menu[data-ag-lite-mode="true"] .ag-sp-item:active,
    .ag-sp-menu[data-ag-lite-mode="true"] .ag-sp-auto-btn:active,
    .ag-sp-menu[data-ag-lite-mode="true"] .ag-sp-clear-btn:active,
    .ag-sp-menu[data-ag-lite-mode="true"] .ag-sp-archive-btn:active {
      transform: none !important;
    }
  `;

  function animatePillWidth(button, previousWidth, isAnimated, hooks = {}) {
    if (!button) return { targetWidth: 0, animating: false, anim: null, frame: null };
    if (!isAnimated || !previousWidth || previousWidth <= 0 || typeof button.getBoundingClientRect !== 'function') {
      if (button.style.width) button.style.width = '';
      return { targetWidth: 0, animating: false, anim: null, frame: null };
    }
    if (button.style.width) button.style.width = '';
    const targetWidth = Math.ceil(button.getBoundingClientRect().width);
    if (!targetWidth || Math.abs(targetWidth - previousWidth) < 1) {
      return { targetWidth, animating: false, anim: null, frame: null };
    }
    if (typeof button.animate === 'function') {
      try {
        const anim = button.animate(
          [{ width: `${previousWidth}px` }, { width: `${targetWidth}px` }],
          { duration: 420, easing: 'cubic-bezier(0.34, 1.48, 0.64, 1)' }
        );
        if (anim) {
          return { targetWidth, animating: true, anim, frame: null };
        }
      } catch { }
    }
    button.style.width = `${previousWidth}px`;
    const scheduleNext = typeof hooks.scheduleFrame === 'function' ? hooks.scheduleFrame : null;
    if (scheduleNext) {
      const frame = scheduleNext(() => {
        if (typeof hooks.isDisposed === 'function' && hooks.isDisposed()) return;
        button.style.width = `${targetWidth}px`;
        if (typeof hooks.onFrameApplied === 'function') hooks.onFrameApplied(targetWidth);
      });
      return { targetWidth, animating: true, anim: null, frame };
    }
    button.style.width = `${targetWidth}px`;
    return { targetWidth, animating: true, anim: null, frame: null };
  }

  function createSessionStatusPillController(opts = {}) {
    const doc = opts.document || document;
    const win = opts.window || window;
    const scopeSuffix = normalizeScopeSuffix(opts.scopeId ?? opts.instanceId ?? opts.paneId ?? opts.scope);
    const scopeKey = scopeSuffix || 'primary';
    const hostElementId = scopeSuffix ? `ag-session-status-pill-host-${scopeSuffix}` : 'ag-session-status-pill-host';
    const menuHostElementId = scopeSuffix ? `ag-status-pill-menu-host-${scopeSuffix}` : 'ag-status-pill-menu-host';

    let currentSessionId = '';
    let currentStatus = 'draft';
    let currentAutoEnabled = opts.autoEnabled !== false;
    let currentTheme = opts.theme === 'light' ? 'light' : 'dark';
    let currentLangKey = resolvePillLang(opts.langPref, opts.pluginLang);
    let currentCollapsed = Boolean(opts.collapsed);
    let currentPercent = normalizePillPercent(opts.percent);
    let currentCustomLabel = typeof opts.customLabel === 'string' ? opts.customLabel : '';
    let currentTierColor = typeof opts.tierColor === 'string' ? opts.tierColor.trim() : '';
    let menuOpen = false;
    let disposed = false;
    let morphTimer = null;
    let widthTimer = null;
    let widthCommitFrame = null;
    let activeWidthAnim = null;
    let measuredShellWidth = 0;
    let measuredShellWidthValid = false;
    let morphPhase = 'a';
    let feedbackTimer = null;
    let blurCheckTimer = null;
    let thinkingIdleTimer = null;
    let thinkingActive = false;
    let liteModeActive = false;
    let liteModeEventState = null;
    let liteModeObserver = null;
    const thinkingSourceKey = `status-pill-${++statusPillThinkingSourceSeq}`;
    let deferredHiddenPatch = null;
    let appliedCount = 0;
    let skippedCount = 0;
    let hiddenDeferredCount = 0;
    let flushCount = 0;
    let labelWriteCount = 0;
    let timerSkippedCount = 0;
    let observerSkippedCount = 0;
    let lastLabelText = '';

    function isWindowMinimizedByCoords() {
      try {
        const sx = Number(win?.screenX);
        const sy = Number(win?.screenY);
        return (Number.isFinite(sx) && sx <= MINIMIZED_SCREEN_COORD_THRESHOLD)
          || (Number.isFinite(sy) && sy <= MINIMIZED_SCREEN_COORD_THRESHOLD);
      } catch {
        return false;
      }
    }

    function isDocumentHidden() {
      try {
        if (typeof doc.visibilityState === 'string' && doc.visibilityState === 'hidden') {
          return true;
        }
        if (Boolean(doc.hidden)) {
          return true;
        }
      } catch { }
      return isWindowMinimizedByCoords();
    }

    const hostEl = doc.createElement('div');
    hostEl.id = hostElementId;
    hostEl.setAttribute('data-ag-ws-owned', 'true');
    hostEl.setAttribute('data-ag-status-pill', 'true');
    hostEl.setAttribute('data-ag-status-pill-scope', scopeKey);
    const sr = hostEl.attachShadow ? hostEl.attachShadow({ mode: 'open' }) : hostEl;
    const st = doc.createElement('style');
    st.textContent = PILL_CSS;
    sr.appendChild(st);

    const rootBox = doc.createElement('div');
    rootBox.id = 'ag-status-pill-root';
    rootBox.className = 'ag-status-pill-host ag-status-pill-scope';
    rootBox.setAttribute('data-status', currentStatus);
    rootBox.setAttribute('data-theme', currentTheme);
    rootBox.setAttribute('data-animated', 'true');
    rootBox.setAttribute('data-menu-open', 'false');
    rootBox.setAttribute('data-collapsed', currentCollapsed ? 'true' : 'false');

    const shellEl = doc.createElement('div');
    shellEl.id = 'ag-status-pill-shell';
    shellEl.className = 'ag-status-pill-shell';

    const btn = doc.createElement('button');
    btn.id = 'ag-status-pill-button';
    btn.type = 'button';
    btn.className = 'ag-status-pill-btn';
    btn.setAttribute('data-ag-status-pill-cycle', 'true');

    const iconWrap = doc.createElement('span');
    iconWrap.className = 'ag-status-pill-icon-wrap';
    iconWrap.setAttribute('aria-hidden', 'true');
    iconWrap.innerHTML = buildFaceSvgInner(15);

    const labelWrap = doc.createElement('span');
    labelWrap.className = 'ag-status-pill-label-wrap';
    const labelSpan = doc.createElement('span');
    labelSpan.id = 'ag-status-pill-label';
    labelSpan.className = 'ag-status-pill-label';
    lastLabelText = getStatusLabel(currentStatus, currentLangKey);
    labelSpan.textContent = lastLabelText;
    labelWrap.appendChild(labelSpan);

    btn.appendChild(iconWrap);
    btn.appendChild(labelWrap);

    const caretBtn = doc.createElement('button');
    caretBtn.id = 'ag-status-pill-caret-btn';
    caretBtn.type = 'button';
    caretBtn.className = 'ag-status-pill-caret-btn';
    caretBtn.setAttribute('data-ag-status-pill-menu-trigger', 'true');
    caretBtn.setAttribute('aria-haspopup', 'menu');
    caretBtn.setAttribute('aria-expanded', 'false');

    const caretSpan = doc.createElement('span');
    caretSpan.className = 'ag-status-pill-caret';
    caretSpan.setAttribute('aria-hidden', 'true');
    caretSpan.innerHTML = '<svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4.5 6 7.5 9 4.5"/></svg>';
    caretBtn.appendChild(caretSpan);

    shellEl.appendChild(btn);
    shellEl.appendChild(caretBtn);
    rootBox.appendChild(shellEl);
    sr.appendChild(rootBox);

    let menuHost = null;
    let menuSr = null;
    let menuCard = null;
    let menuFeedbackEl = null;
    let menuClearBtn = null;
    let menuAutoBtn = null;
    let menuArchiveBtn = null;
    let menuRenderedLang = '';
    let lastVisualSig = '';
    let menuOptionEls = [];
    let menuReturnFocusEl = null;
    let menuOpenedAtMs = 0;
    let archivingSessionId = '';
    let archiveOpSeq = 0;
    let feedbackSessionId = '';
    let pendingSyncPatch = null;
    let syncRafId = 0;
    let mountObserver = null;
    let mountObsRafId = 0;
    const VIEWPORT_EDGE_PAD = 8;

    function isReducedMotion() {
      try { return Boolean(win.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches); } catch { return false; }
    }

    function isLiteModeActive() {
      const domFlag = readDomLiteModeFlag(doc);
      if (domFlag !== null) return domFlag;
      return liteModeEventState === true;
    }

    function syncLiteModeAttr(ev = null) {
      if (disposed) return false;
      if (ev) {
        const domFlag = readDomLiteModeFlag(doc);
        const evFlag = extractLiteModeEventFlag(ev);
        if (domFlag !== null) {
          liteModeEventState = null;
        } else if (evFlag !== null) {
          liteModeEventState = evFlag;
        } else {
          liteModeEventState = null;
        }
      }
      const next = isLiteModeActive();
      liteModeActive = next;
      const targets = [hostEl, rootBox, menuHost, menuCard];
      for (let i = 0; i < targets.length; i += 1) {
        const el = targets[i];
        if (!el) continue;
        if (next) {
          if (el.getAttribute?.(LITE_MODE_ATTR) !== 'true') el.setAttribute?.(LITE_MODE_ATTR, 'true');
        } else if (el.hasAttribute?.(LITE_MODE_ATTR) || el.getAttribute?.(LITE_MODE_ATTR) !== null) {
          el.removeAttribute?.(LITE_MODE_ATTR);
        }
      }
      const motionAllowedNow = !isReducedMotion() && !next;
      const animStr = motionAllowedNow ? 'true' : 'false';
      if (rootBox.getAttribute?.('data-animated') !== animStr) {
        rootBox.setAttribute?.('data-animated', animStr);
      }
      if (next) {
        if (morphTimer) {
          cancelTimeout(morphTimer);
          morphTimer = null;
        }
        rootBox.classList?.remove?.('ag-status-pill-is-morphing');
        clearActiveWidthTransition({ resetInline: true });
        measuredShellWidthValid = false;
      }
      return next;
    }

    function scheduleTimeout(fn, delayMs) {
      if (typeof win?.setTimeout === 'function') return win.setTimeout(fn, delayMs);
      return setTimeout(fn, delayMs);
    }

    function cancelTimeout(id) {
      if (id == null) return;
      try {
        if (typeof win?.clearTimeout === 'function') win.clearTimeout(id);
        else clearTimeout(id);
      } catch { }
    }

    function scheduleFrame(fn) {
      if (typeof win?.requestAnimationFrame === 'function') {
        return { kind: 'raf', id: win.requestAnimationFrame(fn) };
      }
      return { kind: 'timer', id: scheduleTimeout(fn, 16) };
    }

    function cancelFrame(handle) {
      if (!handle) return;
      try {
        if (handle.kind === 'raf') win?.cancelAnimationFrame?.(handle.id);
        else cancelTimeout(handle.id);
      } catch { }
    }

    function clearMenuFeedback() {
      if (feedbackTimer != null) {
        cancelTimeout(feedbackTimer);
        feedbackTimer = null;
      }
      feedbackSessionId = '';
      if (menuFeedbackEl) {
        menuFeedbackEl.textContent = '';
        menuFeedbackEl.hidden = true;
        menuFeedbackEl.removeAttribute?.('data-tone');
      }
    }

    function resetMenuArchiveState({ force = false } = {}) {
      const isSameSessionArchiving = !force && archivingSessionId !== '' && archivingSessionId === currentSessionId;
      if (!isSameSessionArchiving && menuArchiveBtn) {
        menuArchiveBtn.disabled = false;
        menuArchiveBtn.setAttribute('aria-disabled', 'false');
      }
      if (force || (feedbackSessionId !== '' && feedbackSessionId !== currentSessionId)) {
        clearMenuFeedback();
      }
    }

    function patchMenuSelectionAndTheme() {
      if (!menuCard) return;
      const copy = getPillUiCopy(currentLangKey);
      if (menuCard.getAttribute('data-theme') !== currentTheme) {
        menuCard.setAttribute('data-theme', currentTheme);
      }
      for (const item of menuOptionEls) {
        if (!item) continue;
        const stKey = item.getAttribute('data-status');
        const nextSel = stKey === currentStatus ? 'true' : 'false';
        if (item.getAttribute('aria-checked') !== nextSel) {
          item.setAttribute('aria-checked', nextSel);
        }
        if (item.getAttribute('aria-selected') !== nextSel) {
          item.setAttribute('aria-selected', nextSel);
        }
        if (item.getAttribute('data-theme') !== currentTheme) {
          item.setAttribute('data-theme', currentTheme);
        }
      }
      if (menuClearBtn) {
        menuClearBtn.disabled = currentStatus === 'none';
        menuClearBtn.setAttribute('aria-disabled', menuClearBtn.disabled ? 'true' : 'false');
      }
      if (menuAutoBtn) {
        menuAutoBtn.setAttribute('data-enabled', currentAutoEnabled ? 'true' : 'false');
        menuAutoBtn.setAttribute('aria-checked', currentAutoEnabled ? 'true' : 'false');
        const lbl = menuAutoBtn.querySelector?.('.ag-sp-auto-label');
        if (lbl) lbl.textContent = currentAutoEnabled ? copy.autoStatusOn : copy.autoStatusOff;
      }
      resetMenuArchiveState({ force: false });
    }

    function clearThinkingIdleWatchdog() {
      if (thinkingIdleTimer != null) {
        cancelTimeout(thinkingIdleTimer);
        thinkingIdleTimer = null;
      }
    }

    function setThinkingActive(nextActive) {
      const next = Boolean(nextActive);
      if (disposed || !next) {
        clearThinkingIdleWatchdog();
        thinkingActive = false;
        if (hostEl.hasAttribute?.(THINKING_ACTIVE_ATTR)) {
          hostEl.removeAttribute(THINKING_ACTIVE_ATTR);
        }
        syncDocThinkingActiveSource(doc, thinkingSourceKey, false);
        return false;
      }
      thinkingActive = true;
      if (hostEl.getAttribute?.(THINKING_ACTIVE_ATTR) !== 'true') {
        hostEl.setAttribute(THINKING_ACTIVE_ATTR, 'true');
      }
      syncDocThinkingActiveSource(doc, thinkingSourceKey, true);
      clearThinkingIdleWatchdog();
      thinkingIdleTimer = scheduleTimeout(() => {
        thinkingIdleTimer = null;
        if (disposed) return;
        thinkingActive = false;
        if (hostEl.hasAttribute?.(THINKING_ACTIVE_ATTR)) {
          hostEl.removeAttribute(THINKING_ACTIVE_ATTR);
        }
        syncDocThinkingActiveSource(doc, thinkingSourceKey, false);
      }, THINKING_IDLE_TIMEOUT_MS);
      return true;
    }

    function clearActiveWidthTransition({ resetInline = true } = {}) {
      if (widthCommitFrame) {
        cancelFrame(widthCommitFrame);
        widthCommitFrame = null;
      }
      if (widthTimer) {
        cancelTimeout(widthTimer);
        widthTimer = null;
      }
      if (activeWidthAnim) {
        const anim = activeWidthAnim;
        activeWidthAnim = null;
        try { anim.cancel?.(); } catch { }
      }
      if (resetInline && shellEl.style.width) {
        shellEl.style.width = '';
      }
    }

    function updateThinkingTimerText(nextText) {
      if (disposed) return false;
      if (isDocumentHidden()) {
        timerSkippedCount += 1;
        return false;
      }
      const textStr = String(nextText ?? '');
      if (textStr === lastLabelText) {
        timerSkippedCount += 1;
        return false;
      }
      lastLabelText = textStr;
      measuredShellWidthValid = false;
      if (labelSpan.textContent !== textStr) {
        labelSpan.textContent = textStr;
        labelWriteCount += 1;
      }
      return true;
    }

    function applyStatusVisual(nextStatus, { animate = true, precomputedSig = '', precomputedLabel = '', precomputedMotionAllowed = null } = {}) {
      const clean = normalizeStatus(nextStatus, { allowNone: true });
      const copy = getPillUiCopy(currentLangKey);
      const nextLabel = precomputedLabel || formatPillDisplayLabel(clean, currentLangKey, currentPercent, currentCustomLabel);
      const hiddenNow = isDocumentHidden();
      const motionAllowed = typeof precomputedMotionAllowed === 'boolean' ? precomputedMotionAllowed : (!isReducedMotion() && !isLiteModeActive());
      const animated = animate && motionAllowed && !hiddenNow;
      const effectiveTierColor = resolveStatusTierColor(clean, currentTheme, currentTierColor);
      const visualSig = precomputedSig || buildStatusPillSignature({
        sessionId: currentSessionId,
        status: clean,
        label: nextLabel,
        percent: currentPercent,
        tierColor: effectiveTierColor,
        collapsed: currentCollapsed,
        autoEnabled: currentAutoEnabled,
        theme: currentTheme,
        langKey: currentLangKey,
        motionAllowed
      });
      if (lastVisualSig !== '' && visualSig === lastVisualSig) {
        skippedCount += 1;
        return false;
      }
      appliedCount += 1;
      const statusChanged = clean !== currentStatus;
      const needsWidthTransition = statusChanged && animated && !currentCollapsed && typeof shellEl.getBoundingClientRect === 'function';
      const prevW = needsWidthTransition
        ? (measuredShellWidthValid && measuredShellWidth > 0 && !activeWidthAnim && !widthCommitFrame
          ? measuredShellWidth
          : Math.ceil(shellEl.getBoundingClientRect().width))
        : 0;

      currentStatus = clean;
      lastVisualSig = visualSig;
      const labelChanged = lastLabelText !== nextLabel || labelSpan.textContent !== nextLabel;
      const collapsedStr = currentCollapsed ? 'true' : 'false';
      const collapsedChanged = rootBox.getAttribute('data-collapsed') !== collapsedStr;
      if (labelChanged || collapsedChanged || statusChanged) {
        measuredShellWidthValid = false;
      }

      if (statusChanged) {
        clearActiveWidthTransition({ resetInline: true });
        if (morphTimer) { cancelTimeout(morphTimer); morphTimer = null; }
      }

      if (hostEl.dataset) hostEl.dataset.agStatusPillSig = visualSig;
      else hostEl.setAttribute('data-ag-status-pill-sig', visualSig);
      if (rootBox.getAttribute('data-status') !== clean) rootBox.setAttribute('data-status', clean);
      if (rootBox.getAttribute('data-theme') !== currentTheme) rootBox.setAttribute('data-theme', currentTheme);
      if (collapsedChanged) rootBox.setAttribute('data-collapsed', collapsedStr);
      if (rootBox.getAttribute('data-tier-color') !== effectiveTierColor) {
        rootBox.setAttribute('data-tier-color', effectiveTierColor);
      }
      if (currentTierColor) {
        if (rootBox.style?.getPropertyValue?.('--ag-status-pill-accent') !== currentTierColor) {
          rootBox.style?.setProperty?.('--ag-status-pill-accent', currentTierColor);
        }
      } else if (rootBox.style?.getPropertyValue?.('--ag-status-pill-accent')) {
        rootBox.style?.removeProperty?.('--ag-status-pill-accent');
      }
      const animStr = motionAllowed ? 'true' : 'false';
      if (rootBox.getAttribute('data-animated') !== animStr) rootBox.setAttribute('data-animated', animStr);
      const pillTitleNow = clean === 'none' ? (copy.pillTitleNone || copy.pillTitle) : copy.pillTitle;
      if (btn.title !== pillTitleNow) btn.title = pillTitleNow;
      const nextAria = `${copy.ariaPrefix}${nextLabel}`;
      if (btn.getAttribute('aria-label') !== nextAria) btn.setAttribute('aria-label', nextAria);
      if (caretBtn.title !== copy.menuTriggerTitle) caretBtn.title = copy.menuTriggerTitle;
      if (caretBtn.getAttribute('aria-label') !== copy.menuTriggerTitle) caretBtn.setAttribute('aria-label', copy.menuTriggerTitle);
      if (labelChanged) {
        lastLabelText = nextLabel;
        labelSpan.textContent = nextLabel;
        labelWriteCount += 1;
      }

      if (statusChanged) {
        if (animated) {
          morphPhase = morphPhase === 'a' ? 'b' : 'a';
          rootBox.setAttribute('data-morph-phase', morphPhase);
          if (!rootBox.classList.contains('ag-status-pill-is-morphing')) {
            rootBox.classList.add('ag-status-pill-is-morphing');
          }
          morphTimer = scheduleTimeout(() => {
            rootBox.classList.remove('ag-status-pill-is-morphing');
            morphTimer = null;
          }, 460);
        } else {
          rootBox.classList.remove('ag-status-pill-is-morphing');
        }
        const widthRes = animatePillWidth(shellEl, prevW, animated && !currentCollapsed, {
          scheduleFrame,
          isDisposed: () => disposed,
          onFrameApplied: () => {
            widthCommitFrame = null;
          }
        });
        if (widthRes.targetWidth > 0) {
          measuredShellWidth = widthRes.targetWidth;
        }
        if (widthRes.anim) {
          activeWidthAnim = widthRes.anim;
          const finishAnim = () => {
            if (activeWidthAnim === widthRes.anim) {
              activeWidthAnim = null;
              measuredShellWidthValid = !currentCollapsed && measuredShellWidth > 0;
            }
          };
          if (typeof widthRes.anim.finished?.then === 'function') {
            widthRes.anim.finished.then(finishAnim, finishAnim);
          } else {
            widthRes.anim.onfinish = finishAnim;
            widthRes.anim.oncancel = finishAnim;
          }
        } else if (widthRes.animating) {
          widthCommitFrame = widthRes.frame;
          widthTimer = scheduleTimeout(() => {
            shellEl.style.width = '';
            widthTimer = null;
            measuredShellWidthValid = !currentCollapsed && measuredShellWidth > 0;
          }, 480);
        } else if (widthRes.targetWidth > 0 && !currentCollapsed) {
          measuredShellWidthValid = true;
        }
      }
      if (menuOpen) {
        if (menuRenderedLang === currentLangKey && menuOptionEls.length === STATUS_ORDER.length) {
          patchMenuSelectionAndTheme();
        } else {
          renderMenuItems();
        }
      }
      return true;
    }

    function positionMenu() {
      if (!menuCard || !menuOpen) return false;
      const rect = shellEl.getBoundingClientRect ? shellEl.getBoundingClientRect() : { left: 200, top: 40, bottom: 64, width: 80, height: 24 };
      if (!rect || (Number(rect.width) <= 0 && Number(rect.height) <= 0)) {
        menuCard.hidden = true;
        if (menuHost) menuHost.hidden = true;
        return false;
      }
      const vw = Math.max(220, Number(win.innerWidth || 1280));
      const vh = Math.max(180, Number(win.innerHeight || 800));
      const maxH = Math.max(160, vh - VIEWPORT_EDGE_PAD * 2);
      menuCard.style.maxHeight = `${maxH}px`;
      menuCard.style.overflowY = 'auto';
      const cardRect = menuCard.getBoundingClientRect ? menuCard.getBoundingClientRect() : { width: 200, height: 340 };
      const menuW = Math.min(vw - VIEWPORT_EDGE_PAD * 2, Math.max(196, Math.round(cardRect.width || 200)));
      const menuH = Math.min(maxH, Math.round(cardRect.height || 340));
      const maxLeft = Math.max(VIEWPORT_EDGE_PAD, vw - menuW - VIEWPORT_EDGE_PAD);
      const left = Math.max(VIEWPORT_EDGE_PAD, Math.min(Math.round(rect.left || 0), maxLeft));
      const spaceBelow = vh - (Number(rect.bottom) || 0) - VIEWPORT_EDGE_PAD;
      const spaceAbove = (Number(rect.top) || 0) - VIEWPORT_EDGE_PAD;
      const openAbove = spaceBelow < menuH + 6 && spaceAbove > spaceBelow;
      const rawTop = openAbove ? Math.round((Number(rect.top) || 0) - menuH - 6) : Math.round((Number(rect.bottom) || 0) + 6);
      const maxTop = Math.max(VIEWPORT_EDGE_PAD, vh - menuH - VIEWPORT_EDGE_PAD);
      const top = Math.max(VIEWPORT_EDGE_PAD, Math.min(rawTop, maxTop));
      menuCard.setAttribute('data-placement', openAbove ? 'top' : 'bottom');
      menuCard.style.left = `${left}px`;
      menuCard.style.top = `${top}px`;
      return true;
    }

    function showMenuFeedback(text, tone = 'info', autoCloseMs = 0, ownerSessionId = currentSessionId) {
      if (!menuFeedbackEl) return;
      const msg = String(text || '');
      feedbackSessionId = msg ? String(ownerSessionId || '') : '';
      menuFeedbackEl.textContent = msg;
      menuFeedbackEl.setAttribute('data-tone', tone);
      menuFeedbackEl.hidden = !msg;
      if (feedbackTimer != null) { cancelTimeout(feedbackTimer); feedbackTimer = null; }
      if (autoCloseMs > 0) {
        const scheduledSid = feedbackSessionId;
        feedbackTimer = scheduleTimeout(() => {
          feedbackTimer = null;
          if (!disposed && scheduledSid === currentSessionId) {
            closeMenu();
          }
        }, autoCloseMs);
      }
    }

    function renderMenuItems() {
      if (!menuCard) return;
      const copy = getPillUiCopy(currentLangKey);
      menuCard.setAttribute('data-theme', currentTheme);
      menuCard.innerHTML = '';
      menuRenderedLang = currentLangKey;
      menuOptionEls = [];

      const hdr = doc.createElement('div');
      hdr.className = 'ag-sp-menu-hdr';
      hdr.textContent = copy.menuTitle;
      menuCard.appendChild(hdr);

      const list = doc.createElement('div');
      list.className = 'ag-sp-list';
      list.setAttribute('role', 'group');
      list.setAttribute('aria-label', copy.menuTitle);

      for (const stKey of STATUS_ORDER) {
        const item = doc.createElement('button');
        item.type = 'button';
        item.className = 'ag-sp-item ag-status-pill-scope';
        item.setAttribute('role', 'menuitemradio');
        item.setAttribute('data-status-option', stKey);
        item.setAttribute('data-status', stKey);
        item.setAttribute('data-theme', currentTheme);
        const isChecked = stKey === currentStatus ? 'true' : 'false';
        item.setAttribute('aria-checked', isChecked);
        item.setAttribute('aria-selected', isChecked);
        menuOptionEls.push(item);

        const ico = doc.createElement('span');
        ico.className = 'ag-status-pill-icon-wrap';
        ico.setAttribute('aria-hidden', 'true');
        ico.innerHTML = buildFaceSvgInner(16);

        const lbl = doc.createElement('span');
        lbl.className = 'ag-sp-item-label';
        lbl.textContent = getStatusLabel(stKey, currentLangKey);

        const chk = doc.createElement('span');
        chk.className = 'ag-sp-check';
        chk.setAttribute('aria-hidden', 'true');
        chk.innerHTML = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 8.5 6.5 11.5 12.5 5"/></svg>';

        item.appendChild(ico);
        item.appendChild(lbl);
        item.appendChild(chk);
        item.addEventListener('click', (ev) => {
          ev.stopPropagation?.();
          selectStatus(stKey, 'menu');
          closeMenu();
        });
        list.appendChild(item);
      }
      menuCard.appendChild(list);

      const sep = doc.createElement('div');
      sep.className = 'ag-sp-sep';
      sep.setAttribute('role', 'separator');
      menuCard.appendChild(sep);

      const autoBtn = doc.createElement('button');
      autoBtn.id = 'ag-sp-auto-btn';
      autoBtn.type = 'button';
      autoBtn.className = 'ag-sp-auto-btn';
      autoBtn.setAttribute('role', 'menuitemcheckbox');
      autoBtn.setAttribute('data-ag-sp-auto', 'true');
      autoBtn.setAttribute('data-enabled', currentAutoEnabled ? 'true' : 'false');
      autoBtn.setAttribute('aria-checked', currentAutoEnabled ? 'true' : 'false');
      autoBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2v2M8 12v2M2 8h2M12 8h2M3.8 3.8l1.4 1.4M10.8 10.8l1.4 1.4M12.2 3.8l-1.4 1.4M5.2 10.8l-1.4 1.4"/></svg>';
      const autoLbl = doc.createElement('span');
      autoLbl.className = 'ag-sp-auto-label';
      autoLbl.textContent = currentAutoEnabled ? copy.autoStatusOn : copy.autoStatusOff;
      autoBtn.appendChild(autoLbl);
      autoBtn.addEventListener('click', (ev) => {
        ev.stopPropagation?.();
        currentAutoEnabled = !currentAutoEnabled;
        patchMenuSelectionAndTheme();
        if (typeof opts.onAutoToggle === 'function') {
          try { opts.onAutoToggle(currentAutoEnabled, currentSessionId); } catch { }
        }
      });
      menuAutoBtn = autoBtn;
      menuCard.appendChild(autoBtn);

      const clearBtn = doc.createElement('button');
      clearBtn.id = 'ag-sp-clear-btn';
      clearBtn.type = 'button';
      clearBtn.className = 'ag-sp-clear-btn';
      clearBtn.setAttribute('role', 'menuitem');
      clearBtn.setAttribute('data-ag-sp-clear', 'true');
      clearBtn.disabled = currentStatus === 'none';
      clearBtn.setAttribute('aria-disabled', clearBtn.disabled ? 'true' : 'false');
      clearBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="6"/><path d="M5.6 5.6l4.8 4.8M10.4 5.6l-4.8 4.8"/></svg>';
      const clearLbl = doc.createElement('span');
      clearLbl.textContent = copy.clearStatusBtn;
      clearBtn.appendChild(clearLbl);
      clearBtn.addEventListener('click', (ev) => {
        ev.stopPropagation?.();
        if (clearBtn.disabled) return;
        clearStatus('menu');
        closeMenu();
      });
      menuClearBtn = clearBtn;
      menuCard.appendChild(clearBtn);

      const archBtn = doc.createElement('button');
      archBtn.id = 'ag-sp-archive-btn';
      archBtn.type = 'button';
      archBtn.className = 'ag-sp-archive-btn';
      archBtn.setAttribute('role', 'menuitem');
      archBtn.setAttribute('data-ag-sp-archive', 'true');
      archBtn.setAttribute('aria-disabled', 'false');
      archBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="2.5" width="12" height="3" rx="0.8"/><path d="M3.2 5.5v7.2a1 1 0 0 0 1 1h7.6a1 1 0 0 0 1-1V5.5"/><path d="M6.4 8.5h3.2"/></svg>';
      const archLbl = doc.createElement('span');
      archLbl.textContent = copy.archiveBtn;
      archBtn.appendChild(archLbl);
      archBtn.addEventListener('click', async (ev) => {
        ev.stopPropagation?.();
        if (archBtn.disabled) return;
        const targetSessionId = currentSessionId;
        const opSeq = ++archiveOpSeq;
        archivingSessionId = targetSessionId;
        archBtn.disabled = true;
        archBtn.setAttribute('aria-disabled', 'true');
        showMenuFeedback(getPillUiCopy(currentLangKey).archiving, 'info', 0, targetSessionId);
        try {
          const res = typeof opts.onArchive === 'function' ? await opts.onArchive(targetSessionId) : { ok: false };
          if (archivingSessionId === targetSessionId && opSeq === archiveOpSeq) {
            archivingSessionId = '';
          }
          if (disposed || opSeq !== archiveOpSeq || targetSessionId !== currentSessionId) return;
          const activeCopy = getPillUiCopy(currentLangKey);
          if (res?.ok) {
            showMenuFeedback(res.message || activeCopy.archiveDone, 'ok', 900, targetSessionId);
          } else {
            if (menuArchiveBtn) {
              menuArchiveBtn.disabled = false;
              menuArchiveBtn.setAttribute('aria-disabled', 'false');
            }
            showMenuFeedback(res?.message || activeCopy.archiveFail, 'err', 0, targetSessionId);
          }
        } catch (err) {
          if (archivingSessionId === targetSessionId && opSeq === archiveOpSeq) {
            archivingSessionId = '';
          }
          if (disposed || opSeq !== archiveOpSeq || targetSessionId !== currentSessionId) return;
          const activeCopy = getPillUiCopy(currentLangKey);
          if (menuArchiveBtn) {
            menuArchiveBtn.disabled = false;
            menuArchiveBtn.setAttribute('aria-disabled', 'false');
          }
          showMenuFeedback(err?.message || activeCopy.archiveFail, 'err', 0, targetSessionId);
        }
      });
      menuArchiveBtn = archBtn;
      menuCard.appendChild(archBtn);

      menuFeedbackEl = doc.createElement('div');
      menuFeedbackEl.id = 'ag-sp-feedback';
      menuFeedbackEl.className = 'ag-sp-feedback';
      menuFeedbackEl.hidden = true;
      menuCard.appendChild(menuFeedbackEl);
    }

    function getMenuFocusableItems() {
      const candidates = [...menuOptionEls, menuAutoBtn, menuClearBtn, menuArchiveBtn];
      return candidates.filter((el) => el && !el.disabled && !el.hidden && el.isConnected !== false);
    }

    function getActiveMenuItem(items) {
      const shadowActive = menuSr && menuSr !== menuHost ? menuSr.activeElement : null;
      if (shadowActive && items.includes(shadowActive)) return shadowActive;
      const docActive = doc?.activeElement || null;
      if (docActive && items.includes(docActive)) return docActive;
      return null;
    }

    function focusMenuItem(item) {
      if (!item || typeof item.focus !== 'function') return;
      try { item.focus({ preventScroll: true }); } catch {
        try { item.focus(); } catch { }
      }
    }

    function focusInitialMenuItem() {
      const items = getMenuFocusableItems();
      if (items.length === 0) return;
      const activeStatusItem = currentStatus !== 'none'
        ? menuOptionEls.find((el) => el && el.getAttribute('data-status') === currentStatus && items.includes(el))
        : null;
      focusMenuItem(activeStatusItem || items[0]);
    }

    const selfMenuEntry = {
      isOpen: () => menuOpen,
      closeMenu: (closeOpts) => closeMenu(closeOpts)
    };
    registerDocMenuEntry(doc, selfMenuEntry);

    function openMenu(openOpts = {}) {
      if (disposed || menuOpen) return;
      closeSiblingMenusInDoc(doc, selfMenuEntry);
      menuOpen = true;
      menuOpenedAtMs = Date.now();
      menuReturnFocusEl = openOpts?.triggerEl || caretBtn;
      rootBox.setAttribute('data-menu-open', 'true');
      caretBtn.setAttribute('aria-expanded', 'true');
      if (!menuHost || !menuHost.isConnected) {
        menuHost = doc.createElement('div');
        menuHost.id = menuHostElementId;
        menuHost.setAttribute('data-ag-ws-owned', 'true');
        menuHost.setAttribute('data-ag-status-pill-scope', scopeKey);
        menuHost.hidden = true;
        if (menuHost.style) {
          menuHost.style.cssText = 'position:fixed;top:0;left:0;width:0;height:0;margin:0;padding:0;border:0;background:transparent;box-shadow:none;overflow:visible;pointer-events:none;z-index:2147483640;';
        }
        menuSr = menuHost.attachShadow ? menuHost.attachShadow({ mode: 'open' }) : menuHost;
        const mStyle = doc.createElement('style');
        mStyle.textContent = MENU_CSS;
        menuSr.appendChild(mStyle);
        menuCard = doc.createElement('div');
        menuCard.className = 'ag-sp-menu';
        menuCard.setAttribute('role', 'menu');
        menuCard.hidden = true;
        menuSr.appendChild(menuCard);
        (doc.body || doc.documentElement)?.appendChild?.(menuHost);
        menuRenderedLang = '';
        menuOptionEls = [];
      }
      if (menuRenderedLang !== currentLangKey || menuOptionEls.length !== STATUS_ORDER.length) {
        renderMenuItems();
      } else {
        patchMenuSelectionAndTheme();
      }
      resetMenuArchiveState({ force: true });
      syncLiteModeAttr();
      menuCard.hidden = false;
      menuHost.hidden = false;
      if (!positionMenu()) {
        closeMenu({ restoreFocus: false });
        return;
      }
      focusInitialMenuItem();
      try { doc.addEventListener('pointerdown', onOutsidePointerDown, true); } catch { }
      try { doc.addEventListener('keydown', onMenuKeyDown, true); } catch { }
      try { win.addEventListener('resize', onViewportChange); } catch { }
      try { doc.addEventListener('scroll', onViewportChange, true); } catch { }
    }

    function closeMenu(closeOpts = {}) {
      if (!menuOpen && !menuHost) return;
      const shouldRestore = Boolean(closeOpts && closeOpts.restoreFocus);
      const returnTarget = menuReturnFocusEl || caretBtn;
      menuOpen = false;
      menuReturnFocusEl = null;
      rootBox.setAttribute('data-menu-open', 'false');
      caretBtn.setAttribute('aria-expanded', 'false');
      if (menuCard) menuCard.hidden = true;
      if (menuHost) menuHost.hidden = true;
      resetMenuArchiveState({ force: true });
      try { doc.removeEventListener('pointerdown', onOutsidePointerDown, true); } catch { }
      try { doc.removeEventListener('keydown', onMenuKeyDown, true); } catch { }
      try { win.removeEventListener('resize', onViewportChange); } catch { }
      try { doc.removeEventListener('scroll', onViewportChange, true); } catch { }
      if (shouldRestore && returnTarget && returnTarget.isConnected !== false) {
        try { returnTarget.focus?.(); } catch { }
      }
    }

    function onViewportChange(ev) {
      if (!menuOpen) return;
      if (ev && ev.type === 'scroll') {
        if (Date.now() - menuOpenedAtMs < 240) return;
        const path = typeof ev.composedPath === 'function' ? ev.composedPath() : [ev.target];
        if (menuHost && path.includes(menuHost)) return;
      }
      positionMenu();
    }

    function onOutsidePointerDown(ev) {
      if (!menuOpen) return;
      const path = typeof ev.composedPath === 'function' ? ev.composedPath() : [ev.target];
      if (path.includes(hostEl) || (menuHost && path.includes(menuHost))) return;
      closeMenu({ restoreFocus: false });
    }

    function onMenuKeyDown(ev) {
      if (!menuOpen || !ev) return;
      if (ev.isComposing || ev.keyCode === 229) return;
      const key = ev.key;
      if (key === 'Escape') {
        ev.preventDefault?.();
        ev.stopPropagation?.();
        closeMenu({ restoreFocus: true });
        return;
      }
      if (key === 'Tab') {
        ev.preventDefault?.();
        ev.stopPropagation?.();
        closeMenu({ restoreFocus: true });
        return;
      }
      if (key !== 'ArrowDown' && key !== 'ArrowUp' && key !== 'Home' && key !== 'End') return;
      const items = getMenuFocusableItems();
      if (items.length === 0) return;
      ev.preventDefault?.();
      ev.stopPropagation?.();
      const activeItem = getActiveMenuItem(items);
      const curIdx = activeItem ? items.indexOf(activeItem) : -1;
      let nextIdx = 0;
      if (key === 'Home') {
        nextIdx = 0;
      } else if (key === 'End') {
        nextIdx = items.length - 1;
      } else if (key === 'ArrowDown') {
        nextIdx = curIdx < 0 ? 0 : (curIdx + 1) % items.length;
      } else {
        nextIdx = curIdx < 0 ? items.length - 1 : (curIdx - 1 + items.length) % items.length;
      }
      focusMenuItem(items[nextIdx]);
    }

    function selectStatus(nextStatus, source = 'api') {
      const clean = normalizeStatus(nextStatus, { allowNone: true });
      if (clean === 'none') return clearStatus(source);
      const changed = clean !== currentStatus;
      applyStatusVisual(clean, { animate: true });
      if (changed && typeof opts.onStatusChange === 'function') {
        try { opts.onStatusChange(clean, currentSessionId, source); } catch { }
      }
      return clean;
    }

    function clearStatus(source = 'api') {
      const hadStatus = currentStatus !== 'none';
      applyStatusVisual('none', { animate: hadStatus });
      if (hadStatus && typeof opts.onClearStatus === 'function') {
        try { opts.onClearStatus(currentSessionId, source); } catch { }
      }
      return 'none';
    }

    function cycleNextStatus(source = 'click', delta = 1) {
      if (currentStatus === 'none') {
        return selectStatus(STATUS_ORDER[0], source);
      }
      const idx = STATUS_ORDER.indexOf(currentStatus);
      const step = Number(delta) < 0 ? -1 : 1;
      const next = STATUS_ORDER[(idx + step + STATUS_ORDER.length) % STATUS_ORDER.length];
      return selectStatus(next, source);
    }

    btn.addEventListener('click', (ev) => {
      ev.stopPropagation?.();
      cycleNextStatus('click', 1);
    });
    btn.addEventListener('contextmenu', (ev) => {
      ev.preventDefault?.();
      ev.stopPropagation?.();
      if (menuOpen) closeMenu({ restoreFocus: false });
      else openMenu({ triggerEl: btn });
    });
    btn.addEventListener('keydown', (ev) => {
      if (!ev || ev.isComposing || ev.keyCode === 229) return;
      if (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') {
        ev.preventDefault?.();
        cycleNextStatus('keyboard', ev.key === 'ArrowRight' ? 1 : -1);
      } else if (ev.key === 'ArrowDown') {
        ev.preventDefault?.();
        openMenu({ triggerEl: btn });
      } else if (ev.key === 'Escape' && menuOpen) {
        ev.preventDefault?.();
        closeMenu({ restoreFocus: true });
      }
    });
    caretBtn.addEventListener('click', (ev) => {
      ev.stopPropagation?.();
      if (menuOpen) closeMenu({ restoreFocus: false });
      else openMenu({ triggerEl: caretBtn });
    });
    caretBtn.addEventListener('keydown', (ev) => {
      if (!ev || ev.isComposing || ev.keyCode === 229) return;
      if (ev.key === 'ArrowDown' || ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault?.();
        if (menuOpen) closeMenu({ restoreFocus: false });
        else openMenu({ triggerEl: caretBtn });
      } else if (ev.key === 'Escape' && menuOpen) {
        ev.preventDefault?.();
        closeMenu({ restoreFocus: true });
      }
    });
    shellEl.addEventListener('transitionend', (ev) => {
      if (ev.target === shellEl && ev.propertyName === 'width') {
        shellEl.style.width = '';
        measuredShellWidthValid = !currentCollapsed && measuredShellWidth > 0;
      }
    });

    function sync(patch = {}) {
      if (disposed) return false;
      if (isDocumentHidden()) {
        if (patch.sessionId !== undefined && String(patch.sessionId || '') !== currentSessionId) {
          archiveOpSeq += 1;
          archivingSessionId = '';
          resetMenuArchiveState({ force: true });
          if (menuOpen) closeMenu({ restoreFocus: false });
        }
        deferredHiddenPatch = deferredHiddenPatch ? { ...deferredHiddenPatch, ...patch } : { ...patch };
        hiddenDeferredCount += 1;
        return false;
      }
      const effPatch = deferredHiddenPatch ? { ...deferredHiddenPatch, ...patch } : patch;
      deferredHiddenPatch = null;

      const nextSid = effPatch.sessionId !== undefined ? String(effPatch.sessionId || '') : currentSessionId;
      const sessionSwitched = effPatch.sessionId !== undefined && nextSid !== currentSessionId;
      if (sessionSwitched) {
        archiveOpSeq += 1;
        archivingSessionId = '';
        resetMenuArchiveState({ force: true });
        if (menuOpen) closeMenu({ restoreFocus: false });
      }
      const nextTheme = (effPatch.theme === 'light' || effPatch.theme === 'dark') ? effPatch.theme : currentTheme;
      const nextLangKey = (effPatch.langPref !== undefined || effPatch.pluginLang !== undefined)
        ? resolvePillLang(effPatch.langPref ?? opts.langPref, effPatch.pluginLang ?? opts.pluginLang)
        : currentLangKey;
      const nextAuto = typeof effPatch.autoEnabled === 'boolean' ? effPatch.autoEnabled : currentAutoEnabled;
      const nextCollapsed = typeof effPatch.collapsed === 'boolean' ? effPatch.collapsed : currentCollapsed;
      const nextPercent = effPatch.percent !== undefined ? normalizePillPercent(effPatch.percent) : currentPercent;
      const nextCustomLabel = effPatch.customLabel !== undefined ? String(effPatch.customLabel || '') : currentCustomLabel;
      const nextTierColor = effPatch.tierColor !== undefined ? String(effPatch.tierColor || '').trim() : currentTierColor;
      const nextSt = effPatch.status !== undefined
        ? normalizeStatus(effPatch.status, { allowNone: true })
        : currentStatus;
      setThinkingActive(resolveThinkingActiveFromPatch(effPatch, nextSt));
      syncLiteModeAttr();
      const motionAllowed = !isReducedMotion() && !isLiteModeActive();
      const nextLabel = formatPillDisplayLabel(nextSt, nextLangKey, nextPercent, nextCustomLabel);
      const effectiveTierColor = resolveStatusTierColor(nextSt, nextTheme, nextTierColor);
      const nextSig = buildStatusPillSignature({
        sessionId: nextSid,
        status: nextSt,
        label: nextLabel,
        percent: nextPercent,
        tierColor: effectiveTierColor,
        collapsed: nextCollapsed,
        autoEnabled: nextAuto,
        theme: nextTheme,
        langKey: nextLangKey,
        motionAllowed
      });
      if (lastVisualSig !== '' && nextSig === lastVisualSig) {
        skippedCount += 1;
        return false;
      }
      const prevStatus = currentStatus;
      currentSessionId = nextSid;
      currentTheme = nextTheme;
      currentLangKey = nextLangKey;
      currentAutoEnabled = nextAuto;
      currentCollapsed = nextCollapsed;
      currentPercent = nextPercent;
      currentCustomLabel = nextCustomLabel;
      currentTierColor = nextTierColor;
      const shouldAnim = Boolean(effPatch.animate && nextSt !== prevStatus);
      applyStatusVisual(nextSt, {
        animate: shouldAnim,
        precomputedSig: nextSig,
        precomputedLabel: nextLabel,
        precomputedMotionAllowed: motionAllowed
      });
      if (menuOpen) positionMenu();
      return true;
    }

    const syncPillPageHidden = () => {
      try {
        const hiddenNow = isDocumentHidden();
        const nextVal = hiddenNow ? 'true' : 'false';
        if (rootBox.getAttribute?.('data-page-hidden') !== nextVal) {
          rootBox.setAttribute('data-page-hidden', nextVal);
        }
        if (hiddenNow) {
          if (syncRafId) {
            cancelFrame(syncRafId);
            syncRafId = 0;
          }
          if (pendingSyncPatch) {
            deferredHiddenPatch = deferredHiddenPatch
              ? { ...deferredHiddenPatch, ...pendingSyncPatch }
              : { ...pendingSyncPatch };
            pendingSyncPatch = null;
          }
          if (morphTimer) {
            cancelTimeout(morphTimer);
            morphTimer = null;
            rootBox.classList.remove('ag-status-pill-is-morphing');
          }
          clearActiveWidthTransition({ resetInline: true });
          measuredShellWidthValid = false;
          return;
        }
        measuredShellWidthValid = false;
        syncLiteModeAttr();
        if (deferredHiddenPatch && !disposed) {
          const patchToFlush = deferredHiddenPatch;
          deferredHiddenPatch = null;
          flushCount += 1;
          sync({ ...patchToFlush, animate: false });
        }
      } catch { }
    };
    const onPillBlurCheck = () => {
      syncPillPageHidden();
      if (blurCheckTimer) {
        cancelTimeout(blurCheckTimer);
        blurCheckTimer = null;
      }
      try {
        blurCheckTimer = scheduleTimeout(() => {
          blurCheckTimer = null;
          if (!disposed) syncPillPageHidden();
        }, 80);
      } catch { }
    };
    const onLiteModeEvent = (ev) => {
      syncLiteModeAttr(ev);
    };
    syncLiteModeAttr();
    syncPillPageHidden();
    doc.addEventListener?.('visibilitychange', syncPillPageHidden);
    win.addEventListener?.('resize', syncPillPageHidden);
    win.addEventListener?.('focus', syncPillPageHidden);
    win.addEventListener?.('blur', onPillBlurCheck);
    for (let i = 0; i < LITE_MODE_EVENT_NAMES.length; i += 1) {
      win.addEventListener?.(LITE_MODE_EVENT_NAMES[i], onLiteModeEvent);
      doc.addEventListener?.(LITE_MODE_EVENT_NAMES[i], onLiteModeEvent);
    }
    const LiteMoCtor = win?.MutationObserver || (typeof MutationObserver === 'function' ? MutationObserver : null);
    if (typeof LiteMoCtor === 'function' && (doc.documentElement || doc.body)) {
      try {
        liteModeObserver = new LiteMoCtor(() => {
          syncLiteModeAttr();
        });
        if (doc.documentElement) liteModeObserver.observe(doc.documentElement, { attributes: true, attributeFilter: [LITE_MODE_ATTR] });
        if (doc.body && doc.body !== doc.documentElement) liteModeObserver.observe(doc.body, { attributes: true, attributeFilter: [LITE_MODE_ATTR] });
      } catch {
        liteModeObserver = null;
      }
    }

    function scheduleSync(patch = {}) {
      if (disposed) return;
      if (isDocumentHidden()) {
        if (syncRafId) {
          cancelFrame(syncRafId);
          syncRafId = 0;
        }
        if (pendingSyncPatch) {
          deferredHiddenPatch = deferredHiddenPatch
            ? { ...deferredHiddenPatch, ...pendingSyncPatch }
            : { ...pendingSyncPatch };
          pendingSyncPatch = null;
        }
        deferredHiddenPatch = deferredHiddenPatch ? { ...deferredHiddenPatch, ...patch } : { ...patch };
        hiddenDeferredCount += 1;
        return;
      }
      pendingSyncPatch = pendingSyncPatch ? { ...pendingSyncPatch, ...patch } : { ...patch };
      if (syncRafId) return;
      syncRafId = scheduleFrame(() => {
        syncRafId = 0;
        const nextPatch = pendingSyncPatch;
        pendingSyncPatch = null;
        if (nextPatch && !disposed) sync(nextPatch);
      });
    }

    function observeMountContainer(container, onReconcile) {
      if (mountObserver) {
        try { mountObserver.disconnect(); } catch { }
        mountObserver = null;
      }
      if (!container || typeof onReconcile !== 'function' || typeof win?.MutationObserver !== 'function') return null;
      let chatStreamTargetCache = new WeakMap();
      let cachedHostParent = hostEl.parentNode;
      const isOwnedNode = (node) => Boolean(
        node && node.nodeType === 1 && (
          node === hostEl
          || node === menuHost
          || node.getAttribute?.('data-ag-ws-owned') === 'true'
          || node.dataset?.agStatusPill === 'true'
        )
      );
      const isChatStreamNoiseTarget = (rawTarget) => {
        if (!rawTarget) return false;
        const target = rawTarget.nodeType === 1 ? rawTarget : rawTarget.parentElement;
        if (!target || target.nodeType !== 1) return false;
        if (hostEl.parentNode !== cachedHostParent) {
          cachedHostParent = hostEl.parentNode;
          chatStreamTargetCache = new WeakMap();
        }
        const cached = chatStreamTargetCache.get(target);
        if (cached !== undefined) return cached;
        let isNoise = false;
        if (target !== container && target !== hostEl && target !== hostEl.parentElement && !target.contains?.(hostEl)) {
          const testId = target.getAttribute?.('data-testid');
          if (testId && CHAT_STREAM_NOISE_TESTIDS.has(testId)) {
            isNoise = true;
          } else if (typeof target.closest === 'function') {
            const streamRoot = target.closest(CHAT_STREAM_NOISE_SELECTOR);
            if (streamRoot && streamRoot !== container && !streamRoot.contains?.(hostEl)) {
              isNoise = true;
            }
          } else {
            let cur = target.parentElement;
            let depth = 0;
            while (cur && cur !== container && depth < 8) {
              if (cur === hostEl || cur.contains?.(hostEl)) break;
              const curTestId = cur.getAttribute?.('data-testid');
              if ((curTestId && CHAT_STREAM_NOISE_TESTIDS.has(curTestId))
                || cur.classList?.contains?.('markdown-body')
                || cur.classList?.contains?.('prose')) {
                isNoise = true;
                break;
              }
              cur = cur.parentElement;
              depth += 1;
            }
          }
        }
        chatStreamTargetCache.set(target, isNoise);
        return isNoise;
      };
      mountObserver = new win.MutationObserver((records) => {
        if (disposed || !Array.isArray(records) || records.length === 0) return;
        let needsCheck = !hostEl.isConnected;
        if (!needsCheck) {
          for (let i = 0; i < records.length; i++) {
            const rec = records[i];
            if (rec.type !== 'childList') continue;
            if (isChatStreamNoiseTarget(rec.target)) {
              observerSkippedCount += 1;
              continue;
            }
            const removed = rec.removedNodes || [];
            for (let j = 0; j < removed.length; j++) {
              const rn = removed[j];
              if (rn === hostEl || (rn && rn.nodeType === 1 && rn.contains?.(hostEl))) {
                needsCheck = true;
                break;
              }
            }
            if (needsCheck) break;
            const added = rec.addedNodes || [];
            for (let j = 0; j < added.length; j++) {
              const an = added[j];
              if (an && an.nodeType === 1 && !isOwnedNode(an) && an.dataset?.agStatusPillReady !== '1') {
                needsCheck = true;
                break;
              }
            }
            if (needsCheck) break;
          }
        }
        if (!needsCheck || mountObsRafId) return;
        mountObsRafId = scheduleFrame(() => {
          mountObsRafId = 0;
          if (!disposed) {
            chatStreamTargetCache = new WeakMap();
            cachedHostParent = hostEl.parentNode;
            try { onReconcile(hostEl); } catch { }
          }
        });
      });
      try {
        mountObserver.observe(container, { childList: true, subtree: true });
      } catch {
        mountObserver = null;
      }
      return mountObserver;
    }

    function destroy() {
      disposed = true;
      unregisterDocMenuEntry(doc, selfMenuEntry);
      archiveOpSeq += 1;
      archivingSessionId = '';
      setThinkingActive(false);
      cancelFrame(syncRafId);
      syncRafId = 0;
      pendingSyncPatch = null;
      deferredHiddenPatch = null;
      cancelFrame(mountObsRafId);
      mountObsRafId = 0;
      try { mountObserver?.disconnect?.(); } catch { }
      mountObserver = null;
      try { liteModeObserver?.disconnect?.(); } catch { }
      liteModeObserver = null;
      liteModeActive = false;
      liteModeEventState = null;
      try { hostEl.removeAttribute?.(LITE_MODE_ATTR); } catch { }
      try { rootBox.removeAttribute?.(LITE_MODE_ATTR); } catch { }
      try { menuHost?.removeAttribute?.(LITE_MODE_ATTR); } catch { }
      try { menuCard?.removeAttribute?.(LITE_MODE_ATTR); } catch { }
      for (let i = 0; i < LITE_MODE_EVENT_NAMES.length; i += 1) {
        try { win.removeEventListener?.(LITE_MODE_EVENT_NAMES[i], onLiteModeEvent); } catch { }
        try { doc.removeEventListener?.(LITE_MODE_EVENT_NAMES[i], onLiteModeEvent); } catch { }
      }
      try { doc.removeEventListener?.('visibilitychange', syncPillPageHidden); } catch { }
      try { win.removeEventListener?.('resize', syncPillPageHidden); } catch { }
      try { win.removeEventListener?.('focus', syncPillPageHidden); } catch { }
      try { win.removeEventListener?.('blur', onPillBlurCheck); } catch { }
      closeMenu({ restoreFocus: false });
      if (morphTimer) cancelTimeout(morphTimer);
      clearActiveWidthTransition({ resetInline: true });
      measuredShellWidth = 0;
      measuredShellWidthValid = false;
      if (blurCheckTimer) { cancelTimeout(blurCheckTimer); blurCheckTimer = null; }
      try { menuHost?.remove?.(); } catch { }
      try { hostEl.remove?.(); } catch { }
      menuHost = null;
      menuSr = null;
      menuCard = null;
      menuAutoBtn = null;
      menuClearBtn = null;
      menuArchiveBtn = null;
      menuOptionEls = [];
      menuRenderedLang = '';
    }

    return {
      host: hostEl,
      sync,
      scheduleSync,
      observeMountContainer,
      openMenu,
      closeMenu,
      selectStatus,
      clearStatus,
      cycleNextStatus,
      setThinkingActive,
      updateThinkingTimerText,
      getState: () => ({
        sessionId: currentSessionId,
        scopeId: scopeKey,
        status: currentStatus,
        autoEnabled: currentAutoEnabled,
        collapsed: currentCollapsed,
        percent: currentPercent,
        tierColor: resolveStatusTierColor(currentStatus, currentTheme, currentTierColor),
        theme: currentTheme,
        lang: currentLangKey,
        menuOpen,
        label: labelSpan.textContent,
        signature: lastVisualSig,
        thinkingActive,
        liteMode: liteModeActive,
        pendingHiddenSync: Boolean(deferredHiddenPatch)
      }),
      getPerfStats: () => ({
        appliedCount,
        skippedCount,
        hiddenDeferredCount,
        flushCount,
        labelWriteCount,
        timerSkippedCount,
        observerSkippedCount,
        thinkingActive,
        hasDeferredPatch: Boolean(deferredHiddenPatch),
        lastSignature: lastVisualSig
      }),
      getMenuHost: () => menuHost,
      destroy,
      dispose: destroy
    };
  }

  return {
    STATUS_ORDER,
    STATUS_LABELS,
    STATUS_TIER_COLORS,
    STATUS_STORAGE_KEY,
    THINKING_ACTIVE_ATTR,
    LITE_MODE_ATTR,
    THINKING_IDLE_TIMEOUT_MS,
    MINIMIZED_SCREEN_COORD_THRESHOLD,
    UI_COPY,
    SHARED_STATUS_TOKEN_CSS,
    SHARED_STATUS_ANIMATION_CSS,
    buildFaceSvgInner,
    getPillUiCopy,
    resolvePillLang,
    normalizeStatus,
    normalizePillPercent,
    resolveStatusTierColor,
    getStatusLabel,
    formatPillDisplayLabel,
    buildStatusPillSignature,
    createSessionStatusPillController
  };
})();
if (typeof window !== 'undefined') window.AGStatusPill = AGStatusPill;
if (typeof module !== 'undefined' && module.exports) module.exports = AGStatusPill;
