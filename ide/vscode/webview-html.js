'use strict';

const { resolveVscodeLang, isRtlLang, t, getWebviewLocaleStrings } = require('./i18n');

function escapeHtmlAttr(raw) {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeHtmlText(raw) {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function serializeBootConfigJson(bootConfig) {
  return JSON.stringify(bootConfig || {})
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function buildWebviewHtml({
  cspSource = '',
  coreUri = '',
  bootstrapUri = '',
  rendererUri = '',
  nonce = '',
  lang = 'en',
  bootConfig = {}
} = {}) {
  const resolvedLang = resolveVscodeLang(lang || bootConfig?.lang || 'en');
  const dir = isRtlLang(resolvedLang) ? 'rtl' : 'ltr';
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
    rtl: dir === 'rtl',
    i18n: getWebviewLocaleStrings(resolvedLang)
  };
  const bootJson = serializeBootConfigJson(enrichedBoot);

  const appTitle = escapeHtmlText(t(resolvedLang, 'app.name'));
  const selectAria = escapeHtmlAttr(t(resolvedLang, 'webview.selectSessionAria'));
  const refreshTitle = escapeHtmlAttr(t(resolvedLang, 'webview.refreshTitle'));
  const refreshBtn = escapeHtmlText(t(resolvedLang, 'webview.refreshBtn'));
  const tabTitle = escapeHtmlAttr(t(resolvedLang, 'webview.openTabTitle'));
  const tabBtn = escapeHtmlText(t(resolvedLang, 'webview.openTabBtn'));
  const filesToggle = escapeHtmlText(t(resolvedLang, 'webview.filesToggle'));
  const filesTitle = escapeHtmlText(t(resolvedLang, 'webview.filesTitle'));

  return `<!DOCTYPE html>
<html lang="${escapeHtmlAttr(resolvedLang)}" dir="${dir}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="${escapeHtmlAttr(csp)}">
  <title>${appTitle}</title>
  <style>
    :root {
      --background: var(--vscode-sideBar-background, var(--vscode-editor-background, #181818));
      --ag-host-bg: var(--vscode-sideBar-background, var(--vscode-editor-background, #181818));
      --foreground: var(--vscode-foreground, #ececef);
      --secondary-foreground: var(--vscode-descriptionForeground, #b8b8c0);
      --secondary: var(--vscode-list-hoverBackground, rgba(255, 255, 255, 0.08));
      --border: var(--vscode-panel-border, var(--vscode-widget-border, rgba(255, 255, 255, 0.12)));
      --primary: var(--vscode-focusBorder, #38bdf8);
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
      height: 36px;
      padding: 4px 8px;
      flex-shrink: 0;
      border-bottom: 1px solid var(--border);
      background: var(--vscode-editorGroupHeader-tabsBackground, var(--background));
    }
    #ag-ide-session-select {
      flex: 1;
      min-width: 0;
      height: 24px;
      padding: 0 6px;
      border-radius: 4px;
      border: 1px solid var(--vscode-dropdown-border, var(--border));
      background: var(--vscode-dropdown-background, var(--vscode-input-background, rgba(255, 255, 255, 0.06)));
      color: var(--vscode-dropdown-foreground, var(--foreground));
      font-size: 11.5px;
      outline: none;
    }
    .ag-ide-btn {
      height: 24px;
      padding: 0 8px;
      border-radius: 4px;
      border: 1px solid var(--border);
      background: var(--vscode-button-secondaryBackground, rgba(255, 255, 255, 0.08));
      color: var(--vscode-button-secondaryForeground, var(--foreground));
      font-size: 11px;
      cursor: pointer;
      white-space: nowrap;
    }
    .ag-ide-btn:hover {
      background: var(--vscode-button-secondaryHoverBackground, rgba(255, 255, 255, 0.14));
    }
    .ag-ide-btn[aria-pressed="true"] {
      border-color: var(--primary);
    }
    #ag-ide-files-drawer {
      flex-shrink: 0;
      max-height: 220px;
      overflow-y: auto;
      padding: 8px;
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
      padding: 4px 6px;
      border: 1px solid transparent;
      border-radius: 4px;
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
  </style>
</head>
<body>
  <div id="ag-ide-shell">
    <div id="ag-ide-session-bar">
      <select id="ag-ide-session-select" aria-label="${selectAria}"></select>
      <button id="ag-ide-btn-files" class="ag-ide-btn" type="button" aria-pressed="false" title="${escapeHtmlAttr(filesTitle)}">${filesToggle}</button>
      <button id="ag-ide-btn-refresh" class="ag-ide-btn" type="button" title="${refreshTitle}">${refreshBtn}</button>
      <button id="ag-ide-btn-tab" class="ag-ide-btn" type="button" title="${tabTitle}">${tabBtn}</button>
    </div>
    <div id="ag-ide-files-drawer" hidden>
      <div class="ag-ide-files-hdr">
        <span>${filesTitle}</span>
        <span id="ag-ide-files-count"></span>
      </div>
      <div id="ag-ide-files-list" class="ag-ide-files-list"></div>
    </div>
    <div id="ag-ide-mount"></div>
  </div>
  <script id="ag-ide-boot-config" type="application/json">${bootJson}</script>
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
  buildWebviewHtml
};
