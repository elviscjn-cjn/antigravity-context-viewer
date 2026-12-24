'use strict';

const { resolveVscodeLang, isRtlLang, t, getWebviewLocaleStrings } = require('./i18n');

const HTML_ATTR_ESCAPE_MAP = Object.freeze({
  '&': '&amp;',
  '"': '&quot;',
  '<': '&lt;',
  '>': '&gt;'
});

const HTML_TEXT_ESCAPE_MAP = Object.freeze({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;'
});

const JSON_SCRIPT_ESCAPE_MAP = Object.freeze({
  '<': '\\u003c',
  '>': '\\u003e',
  '&': '\\u0026',
  '\u2028': '\\u2028',
  '\u2029': '\\u2029'
});

function escapeHtmlAttr(raw) {
  return String(raw || '').replace(/[&"<>]/g, ch => HTML_ATTR_ESCAPE_MAP[ch]);
}

function escapeHtmlText(raw) {
  return String(raw || '').replace(/[&<>]/g, ch => HTML_TEXT_ESCAPE_MAP[ch]);
}

function serializeBootConfigJson(bootConfig) {
  return JSON.stringify(bootConfig || {}).replace(/[<>&\u2028\u2029]/g, ch => JSON_SCRIPT_ESCAPE_MAP[ch]);
}

const WEBVIEW_STATIC_STYLE = `  <style>
    :root {
      --background: var(--vscode-sideBar-background, var(--vscode-editor-background, #141416));
      --ag-host-bg: var(--vscode-sideBar-background, var(--vscode-editor-background, #141416));
      --foreground: var(--vscode-foreground, #eceef2);
      --secondary-foreground: var(--vscode-descriptionForeground, #9aa0ad);
      --secondary: var(--vscode-list-hoverBackground, rgba(255, 255, 255, 0.06));
      --border: var(--vscode-panel-border, var(--vscode-widget-border, rgba(128, 134, 148, 0.22)));
      --primary: var(--vscode-focusBorder, #3b82f6);
      --ag-sc-card: rgba(255, 255, 255, 0.04);
      --ag-sc-ok: #10b981;
      --ag-sc-warn: #f59e0b;
    }
    body.vscode-light,
    body.vscode-high-contrast-light {
      --ag-sc-card: rgba(0, 0, 0, 0.035);
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
      height: 100%;
      overflow: hidden;
      background: var(--background);
      color: var(--foreground);
      font-family: var(--vscode-font-family, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif);
      font-size: 12px;
      -webkit-font-smoothing: antialiased;
    }
    #ag-ide-shell {
      display: flex;
      flex-direction: column;
      width: 100%;
      height: 100%;
      overflow: hidden;
    }
    #ag-ide-session-bar {
      display: flex;
      align-items: center;
      gap: 6px;
      height: 38px;
      padding: 6px 8px;
      flex-shrink: 0;
      border-bottom: 1px solid var(--border);
      background: var(--vscode-editorGroupHeader-tabsBackground, var(--background));
    }
    #ag-ide-status-dot {
      width: 8px;
      height: 8px;
      border-radius: 999px;
      flex-shrink: 0;
      background: var(--secondary-foreground);
      opacity: 0.65;
      transition: background-color 180ms ease, box-shadow 180ms ease, opacity 180ms ease;
    }
    #ag-ide-status-dot[data-state="connected"] {
      background: var(--ag-sc-ok);
      opacity: 1;
      box-shadow: 0 0 0 2px rgba(16, 185, 129, 0.22);
    }
    #ag-ide-status-dot[data-state="unmatched"] {
      background: var(--ag-sc-warn);
      opacity: 1;
      box-shadow: 0 0 0 2px rgba(245, 158, 11, 0.2);
    }
    #ag-ide-session-select {
      flex: 1;
      min-width: 0;
      height: 26px;
      padding: 0 8px;
      border-radius: 7px;
      border: 1px solid var(--vscode-dropdown-border, var(--border));
      background: var(--vscode-dropdown-background, var(--vscode-input-background, var(--ag-sc-card)));
      color: var(--vscode-dropdown-foreground, var(--foreground));
      font-size: 11.5px;
      font-weight: 500;
      outline: none;
      transition: border-color 140ms ease;
    }
    #ag-ide-session-select:focus-visible {
      border-color: var(--primary);
    }
    .ag-ide-icon-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 26px;
      height: 26px;
      padding: 0;
      flex-shrink: 0;
      border-radius: 7px;
      border: 1px solid var(--border);
      background: var(--ag-sc-card);
      color: var(--secondary-foreground);
      cursor: pointer;
      transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease;
    }
    .ag-ide-icon-btn svg {
      width: 14px;
      height: 14px;
      display: block;
    }
    .ag-ide-icon-btn:hover,
    .ag-ide-icon-btn:focus-visible {
      background: var(--secondary);
      color: var(--foreground);
      border-color: var(--primary);
      outline: none;
    }
    .ag-ide-icon-btn[aria-pressed="true"] {
      color: var(--foreground);
      border-color: var(--primary);
      background: rgba(59, 130, 246, 0.14);
    }
    .ag-ide-icon-btn[hidden] {
      display: none !important;
    }
    .ag-ide-icon-btn.is-spinning svg {
      animation: ag-ide-spin 700ms linear infinite;
    }
    @keyframes ag-ide-spin {
      from { transform: rotate(0deg); }
      to { transform: rotate(360deg); }
    }
    #ag-ide-view-tabs {
      display: flex;
      align-items: center;
      gap: 4px;
      padding: 5px 8px;
      flex-shrink: 0;
      border-bottom: 1px solid var(--border);
      background: var(--background);
    }
    .ag-ide-seg-track {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 3px;
      width: 100%;
      padding: 2px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--ag-sc-card);
    }
    .ag-ide-seg-btn {
      height: 24px;
      padding: 0 6px;
      border: none;
      border-radius: 6px;
      background: transparent;
      color: var(--secondary-foreground);
      font-size: 11.5px;
      font-weight: 500;
      cursor: pointer;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      transition: background-color 140ms ease, color 140ms ease, box-shadow 140ms ease;
    }
    .ag-ide-seg-btn:hover,
    .ag-ide-seg-btn:focus-visible {
      color: var(--foreground);
      outline: none;
    }
    .ag-ide-seg-btn[aria-selected="true"],
    .ag-ide-seg-btn.active {
      background: var(--vscode-button-background, var(--primary));
      color: var(--vscode-button-foreground, #ffffff);
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.22);
    }
    #ag-ide-files-drawer {
      flex-shrink: 0;
      max-height: 220px;
      overflow-y: auto;
      padding: 8px 10px;
      border-bottom: 1px solid var(--border);
      background: var(--vscode-sideBarSectionHeader-background, var(--background));
    }
    #ag-ide-files-drawer[hidden] { display: none; }
    .ag-ide-files-hdr {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 11px;
      font-weight: 600;
      color: var(--secondary-foreground);
      margin-bottom: 6px;
    }
    .ag-ide-files-list {
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .ag-ide-file-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      width: 100%;
      padding: 5px 8px;
      border: 1px solid transparent;
      border-radius: 6px;
      background: transparent;
      color: var(--foreground);
      font-size: 11.5px;
      text-align: start;
      cursor: pointer;
    }
    .ag-ide-file-item:hover,
    .ag-ide-file-item:focus-visible {
      background: var(--secondary);
      border-color: var(--primary);
      outline: none;
    }
    .ag-ide-file-name {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      flex: 1;
      min-width: 0;
    }
    .ag-ide-file-meta {
      flex-shrink: 0;
      font-size: 10.5px;
      color: var(--secondary-foreground);
    }
    .ag-ide-files-empty {
      font-size: 11px;
      color: var(--secondary-foreground);
      padding: 4px 2px;
    }
    #ag-ide-mount {
      position: relative;
      flex: 1;
      min-height: 0;
      overflow: hidden;
    }
    #ag-ide-boot-overlay {
      position: absolute;
      inset: 0;
      z-index: 5;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 10px;
      padding: 16px;
      text-align: center;
      background: var(--background);
      color: var(--secondary-foreground);
    }
    #ag-ide-boot-overlay[hidden] {
      display: none !important;
    }
    #ag-ide-boot-spinner {
      width: 22px;
      height: 22px;
      border-radius: 999px;
      border: 2px solid var(--border);
      border-top-color: var(--primary);
      animation: ag-ide-spin 780ms linear infinite;
    }
    #ag-ide-boot-overlay.is-error #ag-ide-boot-spinner {
      display: none;
    }
    #ag-ide-boot-text {
      font-size: 12px;
      line-height: 1.45;
    }
    #ag-ide-boot-retry {
      height: 28px;
      padding: 0 12px;
      border-radius: 7px;
      border: 1px solid var(--border);
      background: var(--vscode-button-background, var(--primary));
      color: var(--vscode-button-foreground, #ffffff);
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
    }
    #ag-ide-boot-retry[hidden] {
      display: none !important;
    }
  </style>`;

const localizedShellCache = new Map();
const serializedLocaleBundleCache = new WeakMap();

function getLocalizedShellParts(resolvedLang) {
  const cached = localizedShellCache.get(resolvedLang);
  if (cached) return cached;

  const dir = isRtlLang(resolvedLang) ? 'rtl' : 'ltr';
  const appTitle = escapeHtmlText(t(resolvedLang, 'app.name'));
  const selectAria = escapeHtmlAttr(t(resolvedLang, 'webview.selectSessionAria'));
  const refreshTitle = escapeHtmlAttr(t(resolvedLang, 'webview.refreshTitle'));
  const tabTitle = escapeHtmlAttr(t(resolvedLang, 'webview.openTabTitle'));
  const filesTitle = escapeHtmlText(t(resolvedLang, 'webview.filesTitle'));
  const filesTitleAttr = escapeHtmlAttr(t(resolvedLang, 'webview.filesTitle'));
  const exportTitle = escapeHtmlAttr(t(resolvedLang, 'webview.exportTitle'));
  const tabContextText = escapeHtmlText(t(resolvedLang, 'webview.tabContext'));
  const tabQuotaText = escapeHtmlText(t(resolvedLang, 'webview.tabQuota'));
  const tabTokensText = escapeHtmlText(t(resolvedLang, 'webview.tabTokens'));
  const loadingText = escapeHtmlText(t(resolvedLang, 'webview.loading'));
  const bootErrorText = escapeHtmlAttr(t(resolvedLang, 'webview.bootError'));
  const retryText = escapeHtmlText(t(resolvedLang, 'webview.retryBtn'));

  const parts = Object.freeze({
    dir,
    htmlOpenTag: `<!DOCTYPE html>\n<html lang="${escapeHtmlAttr(resolvedLang)}" dir="${dir}">`,
    titleAndStyle: `  <title>${appTitle}</title>\n${WEBVIEW_STATIC_STYLE}`,
    connTitles: Object.freeze({
      connected: escapeHtmlAttr(t(resolvedLang, 'webview.statusConnected')),
      unmatched: escapeHtmlAttr(t(resolvedLang, 'webview.statusUnmatched')),
      waiting: escapeHtmlAttr(t(resolvedLang, 'webview.statusWaiting'))
    }),
    sessionBarTail: `      <select id="ag-ide-session-select" aria-label="${selectAria}"></select>
      <button id="ag-ide-btn-files" class="ag-ide-icon-btn" type="button" aria-pressed="false" title="${filesTitleAttr}" aria-label="${filesTitleAttr}">
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 3.5A1.5 1.5 0 0 1 3.5 2h3l1.3 1.5h4.7A1.5 1.5 0 0 1 14 5v7.5A1.5 1.5 0 0 1 12.5 14h-9A1.5 1.5 0 0 1 2 12.5v-9Z"/></svg>
      </button>
      <button id="ag-ide-btn-export" class="ag-ide-icon-btn" type="button" title="${exportTitle}" aria-label="${exportTitle}">
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2.5v7.5"/><path d="M5.2 5.3 8 2.5l2.8 2.8"/><path d="M3 10.5v2A1.5 1.5 0 0 0 4.5 14h7a1.5 1.5 0 0 0 1.5-1.5v-2"/></svg>
      </button>
      <button id="ag-ide-btn-refresh" class="ag-ide-icon-btn" type="button" title="${refreshTitle}" aria-label="${refreshTitle}">
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.5 8a5.5 5.5 0 1 1-1.45-3.72"/><path d="M13.5 2.5v2.75h-2.75"/></svg>
      </button>
      <button id="ag-ide-btn-tab" class="ag-ide-icon-btn" type="button" title="${tabTitle}" aria-label="${tabTitle}">
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.5 2.5h4v4"/><path d="M13.5 2.5 8 8"/><path d="M12.5 9v3.5a1 1 0 0 1-1 1h-8a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1H7"/></svg>
      </button>
    </div>`,
    tabContextText,
    tabQuotaText,
    tabTokensText,
    drawerAndMount: `    <div id="ag-ide-files-drawer" hidden>
      <div class="ag-ide-files-hdr">
        <span>${filesTitle}</span>
        <span id="ag-ide-files-count"></span>
      </div>
      <div id="ag-ide-files-list" class="ag-ide-files-list"></div>
    </div>
    <div id="ag-ide-mount">
      <div id="ag-ide-boot-overlay" data-error-text="${bootErrorText}">
        <div id="ag-ide-boot-spinner" aria-hidden="true"></div>
        <div id="ag-ide-boot-text">${loadingText}</div>
        <button id="ag-ide-boot-retry" type="button" hidden>${retryText}</button>
      </div>
    </div>
  </div>`
  });

  localizedShellCache.set(resolvedLang, parts);
  return parts;
}

function serializePreloadedPanelLocalesTag(preloadedPanelLocales) {
  if (!preloadedPanelLocales || typeof preloadedPanelLocales !== 'object') return '';
  const keys = Object.keys(preloadedPanelLocales);
  if (keys.length === 0) return '';
  if (keys.length === 1) {
    const langKey = keys[0];
    const bundleObj = preloadedPanelLocales[langKey];
    if (bundleObj && typeof bundleObj === 'object') {
      let langMap = serializedLocaleBundleCache.get(bundleObj);
      if (langMap && langMap.has(langKey)) {
        return langMap.get(langKey);
      }
      const tag = `\n  <script id="ag-ide-panel-locales" type="application/json">${serializeBootConfigJson(preloadedPanelLocales)}</script>`;
      if (!langMap) {
        langMap = new Map();
        serializedLocaleBundleCache.set(bundleObj, langMap);
      }
      langMap.set(langKey, tag);
      return tag;
    }
  }
  return `\n  <script id="ag-ide-panel-locales" type="application/json">${serializeBootConfigJson(preloadedPanelLocales)}</script>`;
}

function clearWebviewHtmlCaches() {
  localizedShellCache.clear();
}

function resolveInitialConnectionState(bootConfig) {
  if (!bootConfig?.connected) return 'waiting';
  const hasPinned = typeof bootConfig.pinnedSessionId === 'string' && bootConfig.pinnedSessionId.trim().length > 0;
  const hasActive = typeof bootConfig.activeSessionId === 'string' && bootConfig.activeSessionId.trim().length > 0;
  if ((bootConfig.workspaceUnmatched || bootConfig.noWorkspaceFolder) && !hasPinned && !hasActive) {
    return 'unmatched';
  }
  return 'connected';
}

function buildWebviewHtml({
  cspSource = '',
  coreUri = '',
  bootstrapUri = '',
  rendererUri = '',
  nonce = '',
  lang = 'en',
  preloadedPanelLocales = null,
  bootConfig = {}
} = {}) {
  const resolvedLang = resolveVscodeLang(lang || bootConfig?.lang || 'en');
  const shell = getLocalizedShellParts(resolvedLang);
  const safeNonce = escapeHtmlAttr(nonce);
  const safeCsp = String(cspSource || '').trim() || "'self'";
  const csp = [
    "default-src 'none'",
    `img-src ${safeCsp} data: https:`,
    `style-src ${safeCsp} 'unsafe-inline'`,
    `script-src 'nonce-${safeNonce}' ${safeCsp}`,
    `font-src ${safeCsp} data:`
  ].join('; ');

  const enrichedBoot = {
    ...(bootConfig || {}),
    lang: resolvedLang,
    rtl: shell.dir === 'rtl',
    i18n: getWebviewLocaleStrings(resolvedLang)
  };
  const localeJsonTag = serializePreloadedPanelLocalesTag(preloadedPanelLocales);
  const bootJson = serializeBootConfigJson(enrichedBoot);

  const initialPanel = ['context', 'quota', 'tokens'].includes(bootConfig?.defaultPanel)
    ? bootConfig.defaultPanel
    : 'context';
  const initialConnState = resolveInitialConnectionState(bootConfig);
  const initialConnTitleAttr = shell.connTitles[initialConnState];

  return `${shell.htmlOpenTag}
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="${escapeHtmlAttr(csp)}">
${shell.titleAndStyle}
</head>
<body>
  <div id="ag-ide-shell">
    <div id="ag-ide-session-bar">
      <span id="ag-ide-status-dot" data-state="${initialConnState}" title="${initialConnTitleAttr}" aria-label="${initialConnTitleAttr}"></span>
${shell.sessionBarTail}
    <div id="ag-ide-view-tabs" role="tablist">
      <div class="ag-ide-seg-track">
        <button class="ag-ide-seg-btn${initialPanel === 'context' ? ' active' : ''}" type="button" role="tab" data-ide-panel="context" tabindex="${initialPanel === 'context' ? '0' : '-1'}" aria-selected="${initialPanel === 'context' ? 'true' : 'false'}">${shell.tabContextText}</button>
        <button class="ag-ide-seg-btn${initialPanel === 'quota' ? ' active' : ''}" type="button" role="tab" data-ide-panel="quota" tabindex="${initialPanel === 'quota' ? '0' : '-1'}" aria-selected="${initialPanel === 'quota' ? 'true' : 'false'}">${shell.tabQuotaText}</button>
        <button class="ag-ide-seg-btn${initialPanel === 'tokens' ? ' active' : ''}" type="button" role="tab" data-ide-panel="tokens" tabindex="${initialPanel === 'tokens' ? '0' : '-1'}" aria-selected="${initialPanel === 'tokens' ? 'true' : 'false'}">${shell.tabTokensText}</button>
      </div>
    </div>
${shell.drawerAndMount}
  <script id="ag-ide-boot-config" type="application/json">${bootJson}</script>${localeJsonTag}
  <script nonce="${safeNonce}" src="${escapeHtmlAttr(coreUri)}"></script>
  <script nonce="${safeNonce}" src="${escapeHtmlAttr(bootstrapUri)}"></script>
  <script nonce="${safeNonce}" src="${escapeHtmlAttr(rendererUri)}"></script>
</body>
</html>`;
}

module.exports = {
  escapeHtmlAttr,
  escapeHtmlText,
  serializeBootConfigJson,
  resolveInitialConnectionState,
  buildWebviewHtml,
  clearWebviewHtmlCaches
};
