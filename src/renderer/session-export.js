(function (rootScope) {
  'use strict';

  const SHARE_HOST_STYLE_ID = 'ag-session-share-host-styles';
  const TOPBAR_SHARE_BTN_ID = 'ag-topbar-share-btn';
  const TURN_SHARE_BTN_ATTR = 'data-ag-turn-share-btn';
  const MINIMIZED_SCREEN_COORD_THRESHOLD = -30000;
  const KNOWN_EXPORT_EXT_RE = /\.(?:pdf|md|markdown|html|htm|txt|json)$/i;
  const WINDOWS_RESERVED_NAME_RE = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;
  const ILLEGAL_FILENAME_CHARS_RE = /[<>:"/\\|?*\x00-\x1f\x7f]+/g;
  const PLUGIN_OWNED_ROOT_IDS = new Set([
    'ag-context-meter',
    'context-meter-root',
    'ag-meter-root',
    'ag-context-meter-panel',
    'ag-compact-right-pane-root',
    'ag-context-meter-radial-host',
    'ag-context-meter-csb-float-host',
    'ag-context-meter-modal-host',
    'ag-session-export-modal-host',
    'ag-ns-root',
    'ag-turn-branch-menu',
    'ag-turn-branch-toast'
  ]);
  const EXCLUDED_TOOLBAR_ANCESTOR_SEL = [
    '[data-testid="side-question-tab-conversation"]',
    '[data-side-question]',
    '.side-question-container',
    '.agy-sheet',
    '#ag-context-meter',
    '#context-meter-root',
    '#ag-meter-root',
    '#ag-context-meter-panel',
    '#ag-compact-right-pane-root',
    '#ag-context-meter-radial-host',
    '#ag-context-meter-csb-float-host',
    '#ag-context-meter-modal-host',
    '#ag-session-export-modal-host',
    '#ag-ns-root',
    '[data-ag-ws-owned="true"]',
    '[data-ag-meter-ui="true"]',
    '[data-ag-plugin-i18n="true"]'
  ].join(', ');

  const SESSION_EXPORT_I18N = {
    'zh-CN': {
      modalTitle: '分享与导出会话',
      modalSubtitle: '选择最适合当前场景的分享或归档格式',
      closeAria: '关闭导出窗口',
      sessionLabel: '目标会话',
      formatLabel: '选择格式与建议',
      formatPdf: 'PDF 文档',
      formatPdfBadge: '推荐分享',
      formatPdfDesc: '自带排版模板，适合直接发微信、邮件、归档或打印阅读',
      formatMd: 'Markdown .md',
      formatMdBadge: '适合编辑',
      formatMdDesc: '纯净源文本与完整链接，适合导入 Notion 或 Obsidian 二次编辑',
      formatHtml: '单文件 HTML .html',
      formatHtmlBadge: '离线交互',
      formatHtmlDesc: '单文件离线浏览，支持深浅切换与折叠查看思考和工具过程',
      rangeLabel: '轮次范围',
      rangeAll: '全部轮次',
      rangeUntil: '截至指定轮次',
      turnUnit: '轮',
      totalTurnsInfo: '共 {count} 轮对话',
      loadingMeta: '正在读取会话信息…',
      contentLabel: '包含内容',
      optUser: '用户消息',
      optAssistant: '助手回答与超链接',
      optThinking: '思考过程',
      optTools: '工具调用与输出',
      layoutSectionLabel: '版式与角色',
      userRoleLabel: '用户称呼',
      assistantRoleLabel: '助手称呼',
      userRolePlaceholder: '用户',
      assistantRolePlaceholder: '助手',
      fontSizeLabel: '正文字号',
      brandingTitle: '附带 Antigravity Context Viewer 模板落款',
      brandingDesc: '在文档版头与页脚展示简洁插件标识与链接，便于分享传播',
      attachmentsHint: '图片与附件仅保留文件名与原始路径引用',
      copyMdBtn: '复制 Markdown',
      copyMdSuccess: '已复制当前范围的 Markdown 到剪贴板',
      cancelBtn: '取消',
      exportBtn: '导出并保存',
      exportPdfBtn: '导出 PDF',
      exporting: '正在生成导出文档，请稍候…',
      exportSuccessSaved: '已导出并保存到 {path}',
      exportSuccessDownload: '已生成导出文件 {name}',
      exportSuccessPrint: '已打开系统打印面板，请选择另存为 PDF',
      exportCanceled: '已取消保存',
      exportFailed: '导出失败：{reason}',
      noSessionError: '未找到可导出的活动会话',
      openFileBtn: '打开文件',
      openFileSuccess: '已打开导出的文件',
      openFileBrowserSuccess: '已在外部浏览器中打开',
      openFileAsText: '已以纯文本安全打开',
      openFileBlocked: '出于安全考虑已禁止直接运行可执行文件',
      openFileUncBlocked: '出于安全考虑已拦截远程网络路径',
      openFileNotFound: '文件已被移动或删除',
      openFileFailed: '无法打开该文件',
      revealFileBtn: '打开所在文件夹',
      shareBtnLabel: '分享',
      shareBtnTitle: '分享或导出当前会话',
      turnShareTitle: '分享或导出截至此轮的会话'
    },
    'zh-TW': {
      modalTitle: '分享與匯出工作階段',
      modalSubtitle: '選擇最適合目前情境的分享或歸檔格式',
      closeAria: '關閉匯出視窗',
      sessionLabel: '目標工作階段',
      formatLabel: '選擇格式與建議',
      formatPdf: 'PDF 文件',
      formatPdfBadge: '推薦分享',
      formatPdfDesc: '內建排版範本，適合直接傳送、歸檔或列印閱讀',
      formatMd: 'Markdown .md',
      formatMdBadge: '適合編輯',
      formatMdDesc: '純淨原始文字與完整連結，適合匯入筆記工具二次編輯',
      formatHtml: '單檔案 HTML .html',
      formatHtmlBadge: '離線互動',
      formatHtmlDesc: '單檔案離線瀏覽，支援深淺切換與摺疊檢視思考與工具過程',
      rangeLabel: '輪次範圍',
      rangeAll: '全部輪次',
      rangeUntil: '截至指定輪次',
      turnUnit: '輪',
      totalTurnsInfo: '共 {count} 輪對話',
      loadingMeta: '正在讀取工作階段資訊…',
      contentLabel: '包含內容',
      optUser: '使用者訊息',
      optAssistant: '助手回答與超連結',
      optThinking: '思考過程',
      optTools: '工具呼叫與輸出',
      layoutSectionLabel: '版式與角色',
      userRoleLabel: '使用者稱呼',
      assistantRoleLabel: '助手稱呼',
      userRolePlaceholder: '使用者',
      assistantRolePlaceholder: '助手',
      fontSizeLabel: '正文字級',
      brandingTitle: '附帶 Antigravity Context Viewer 範本落款',
      brandingDesc: '在文件版頭與頁尾展示簡潔外掛標誌與連結，便於分享傳播',
      attachmentsHint: '圖片與附件僅保留檔名與原始路徑參照',
      copyMdBtn: '複製 Markdown',
      copyMdSuccess: '已複製目前範圍的 Markdown 至剪貼簿',
      cancelBtn: '取消',
      exportBtn: '匯出並儲存',
      exportPdfBtn: '匯出 PDF',
      exporting: '正在產生匯出文件，請稍候…',
      exportSuccessSaved: '已匯出並儲存至 {path}',
      exportSuccessDownload: '已產生匯出檔案 {name}',
      exportSuccessPrint: '已開啟系統列印面板，請選擇另存為 PDF',
      exportCanceled: '已取消儲存',
      exportFailed: '匯出失敗：{reason}',
      noSessionError: '未找到可匯出的作用中工作階段',
      openFileBtn: '開啟檔案',
      openFileSuccess: '已開啟匯出的檔案',
      openFileBrowserSuccess: '已在外部瀏覽器中開啟',
      openFileAsText: '已以純文字安全開啟',
      openFileBlocked: '出於安全考量已禁止直接執行可執行檔',
      openFileUncBlocked: '出於安全考量已攔截遠端網路路徑',
      openFileNotFound: '檔案已被移動或刪除',
      openFileFailed: '無法開啟該檔案',
      revealFileBtn: '開啟所在資料夾',
      shareBtnLabel: '分享',
      shareBtnTitle: '分享或匯出目前工作階段',
      turnShareTitle: '分享或匯出截至此輪的工作階段'
    },
    en: {
      modalTitle: 'Share & Export Conversation',
      modalSubtitle: 'Choose the format that best fits how you want to share or archive',
      closeAria: 'Close export dialog',
      sessionLabel: 'Conversation',
      formatLabel: 'Format & Recommendation',
      formatPdf: 'PDF Document',
      formatPdfBadge: 'Best for sharing',
      formatPdfDesc: 'Print-ready layout ideal for messaging, email, archiving, or reading',
      formatMd: 'Markdown .md',
      formatMdBadge: 'Best for editing',
      formatMdDesc: 'Clean source text and links for Notion, Obsidian, or editors',
      formatHtml: 'Standalone HTML .html',
      formatHtmlBadge: 'Interactive',
      formatHtmlDesc: 'Single offline page with theme toggle and collapsible steps',
      rangeLabel: 'Turn range',
      rangeAll: 'All turns',
      rangeUntil: 'Up to turn',
      turnUnit: 'turns',
      totalTurnsInfo: '{count} turns total',
      loadingMeta: 'Reading session metadata…',
      contentLabel: 'Include sections',
      optUser: 'User messages',
      optAssistant: 'Assistant replies and links',
      optThinking: 'Thinking blocks',
      optTools: 'Tool calls and outputs',
      layoutSectionLabel: 'Layout & Labels',
      userRoleLabel: 'Your label',
      assistantRoleLabel: 'Assistant label',
      userRolePlaceholder: 'You',
      assistantRolePlaceholder: 'Assistant',
      fontSizeLabel: 'Font size',
      brandingTitle: 'Include Antigravity Context Viewer template credit',
      brandingDesc: 'Add a clean header badge and footer credit when sharing',
      attachmentsHint: 'Images and attachments are exported as file names and source paths only',
      copyMdBtn: 'Copy Markdown',
      copyMdSuccess: 'Copied Markdown to clipboard',
      cancelBtn: 'Cancel',
      exportBtn: 'Export and Save',
      exportPdfBtn: 'Export PDF',
      exporting: 'Generating export document…',
      exportSuccessSaved: 'Exported and saved to {path}',
      exportSuccessDownload: 'Generated export file {name}',
      exportSuccessPrint: 'Print dialog opened. Choose Save as PDF',
      exportCanceled: 'Save canceled',
      exportFailed: 'Export failed: {reason}',
      noSessionError: 'No active conversation available to export',
      openFileBtn: 'Open file',
      openFileSuccess: 'Opened exported file',
      openFileBrowserSuccess: 'Opened in external browser',
      openFileAsText: 'Opened safely as plain text',
      openFileBlocked: 'Direct execution of executable files is blocked for safety',
      openFileUncBlocked: 'Remote network paths are blocked for safety',
      openFileNotFound: 'File was moved or deleted',
      openFileFailed: 'Unable to open file',
      revealFileBtn: 'Show in folder',
      shareBtnLabel: 'Share',
      shareBtnTitle: 'Share or export current conversation',
      turnShareTitle: 'Share or export conversation up to this turn'
    }
  };

  const SHARE_ICON_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7"/><polyline points="16 6 12 2 8 6"/><line x1="12" y1="2" x2="12" y2="15"/></svg>';
  const PDF_ICON_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><path d="M8 13h8"/><path d="M8 17h5"/></svg>';
  const MD_ICON_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 15V9l2.5 3L12 9v6"/><path d="M16 9v6"/><path d="m14 13 2 2 2-2"/></svg>';
  const HTML_ICON_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>';
  const COPY_ICON_SVG = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
  const OPEN_FILE_ICON_SVG = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3h7v7"/><path d="M10 14 21 3"/><path d="M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5"/></svg>';
  const FOLDER_ICON_SVG = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>';

  const HOST_SHARE_CSS = `
    #${TOPBAR_SHARE_BTN_ID} {
      appearance: none;
      -webkit-app-region: no-drag !important;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      height: 26px;
      width: 26px;
      padding: 0;
      margin: 0 2px;
      border-radius: 7px;
      border: 1px solid transparent;
      background: transparent;
      color: var(--muted-foreground, #a1a1aa);
      font-family: inherit;
      font-size: 12px;
      font-weight: 400;
      line-height: 1;
      white-space: nowrap;
      flex-shrink: 0;
      cursor: pointer;
      outline: none;
      transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease, box-shadow 140ms ease, transform 90ms ease;
    }
    #${TOPBAR_SHARE_BTN_ID} .ag-topbar-share-label {
      display: none;
    }
    #${TOPBAR_SHARE_BTN_ID}[data-show-label="true"] {
      width: auto;
      padding: 0 9px;
    }
    #${TOPBAR_SHARE_BTN_ID}[data-show-label="true"] .ag-topbar-share-label {
      display: inline;
    }
    #${TOPBAR_SHARE_BTN_ID}[data-ag-share-pos="top-left"] {
      margin: 0 2px 0 6px;
    }
    #${TOPBAR_SHARE_BTN_ID}[data-ag-share-pos="bottom-left"],
    #${TOPBAR_SHARE_BTN_ID}[data-ag-share-pos="bottom-right"] {
      position: fixed;
      z-index: 28;
      height: 30px;
      width: 30px;
      margin: 0;
      border-radius: 9px;
      border: 1px solid rgba(255, 255, 255, 0.10);
      background: rgba(25, 25, 29, 0.97);
      color: #d4d4d8;
      box-shadow: 0 6px 18px rgba(0, 0, 0, 0.32);
    }
    #${TOPBAR_SHARE_BTN_ID}[data-ag-share-pos="bottom-left"][data-show-label="true"],
    #${TOPBAR_SHARE_BTN_ID}[data-ag-share-pos="bottom-right"][data-show-label="true"] {
      width: auto;
      padding: 0 10px;
    }
    #${TOPBAR_SHARE_BTN_ID}[data-theme="light"][data-ag-share-pos="bottom-left"],
    #${TOPBAR_SHARE_BTN_ID}[data-theme="light"][data-ag-share-pos="bottom-right"] {
      border-color: rgba(0, 0, 0, 0.09);
      background: rgba(244, 244, 247, 0.98);
      color: #3f3f46;
      box-shadow: 0 6px 18px rgba(0, 0, 0, 0.08);
    }
    #${TOPBAR_SHARE_BTN_ID}:hover {
      background: color-mix(in srgb, var(--ag-host-accent, var(--primary, #3274f6)) 12%, rgba(128, 128, 128, 0.14));
      border-color: color-mix(in srgb, var(--ag-host-accent, var(--primary, #3274f6)) 28%, transparent);
      color: var(--foreground, #f4f4f6);
    }
    #${TOPBAR_SHARE_BTN_ID}[data-ag-share-pos="bottom-left"]:hover,
    #${TOPBAR_SHARE_BTN_ID}[data-ag-share-pos="bottom-right"]:hover {
      background: color-mix(in srgb, var(--ag-host-accent, var(--primary, #3274f6)) 14%, rgba(28, 28, 32, 0.94));
      border-color: color-mix(in srgb, var(--ag-host-accent, var(--primary, #3274f6)) 46%, rgba(255, 255, 255, 0.16));
      color: #ffffff;
    }
    #${TOPBAR_SHARE_BTN_ID}[data-theme="light"][data-ag-share-pos="bottom-left"]:hover,
    #${TOPBAR_SHARE_BTN_ID}[data-theme="light"][data-ag-share-pos="bottom-right"]:hover {
      background: color-mix(in srgb, var(--ag-host-accent, var(--primary, #3274f6)) 9%, #ffffff);
      border-color: color-mix(in srgb, var(--ag-host-accent, var(--primary, #3274f6)) 42%, rgba(15, 23, 42, 0.16));
      color: #18181b;
    }
    #${TOPBAR_SHARE_BTN_ID}:active {
      transform: scale(0.97);
    }
    #${TOPBAR_SHARE_BTN_ID}:focus-visible {
      box-shadow: 0 0 0 2px color-mix(in srgb, var(--ag-host-accent, var(--primary, #3274f6)) 55%, transparent);
    }
    #${TOPBAR_SHARE_BTN_ID} svg {
      display: block;
      width: 13.5px;
      height: 13.5px;
      flex-shrink: 0;
    }
    #${TOPBAR_SHARE_BTN_ID}[data-compact="true"] {
      width: 26px;
      padding: 0;
    }
    #${TOPBAR_SHARE_BTN_ID}[data-compact="true"] .ag-topbar-share-label {
      display: none;
    }
    @media (max-width: 960px) {
      #${TOPBAR_SHARE_BTN_ID}[data-ag-share-pos="top-right"],
      #${TOPBAR_SHARE_BTN_ID}[data-ag-share-pos="top-left"] {
        width: 26px;
        padding: 0;
      }
      #${TOPBAR_SHARE_BTN_ID}[data-ag-share-pos="top-right"] .ag-topbar-share-label,
      #${TOPBAR_SHARE_BTN_ID}[data-ag-share-pos="top-left"] .ag-topbar-share-label {
        display: none;
      }
    }
    #${TOPBAR_SHARE_BTN_ID}[data-theme="light"],
    html.light #${TOPBAR_SHARE_BTN_ID},
    html[data-theme="light"] #${TOPBAR_SHARE_BTN_ID} {
      color: var(--muted-foreground, #52525b);
    }
    #${TOPBAR_SHARE_BTN_ID}[data-theme="light"]:hover,
    html.light #${TOPBAR_SHARE_BTN_ID}:hover,
    html[data-theme="light"] #${TOPBAR_SHARE_BTN_ID}:hover {
      color: var(--foreground, #18181b);
    }
    .ag-cm-turn-share-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      opacity: 1;
      cursor: pointer;
      flex-shrink: 0;
    }
    .ag-cm-turn-share-btn:not([data-ag-inherit-host-btn="true"]) {
      width: 24px;
      height: 24px;
      padding: 0;
      border: 0;
      border-radius: 6px;
      background: transparent;
      color: var(--secondary-foreground, var(--foreground, currentColor));
      transition: background-color 140ms ease, color 140ms ease;
    }
    .ag-cm-turn-share-btn:not([data-ag-inherit-host-btn="true"]):hover,
    .ag-cm-turn-share-btn:not([data-ag-inherit-host-btn="true"]):focus-visible {
      opacity: 1;
      color: var(--foreground, currentColor);
      background: var(--accent, rgba(128, 128, 128, 0.14));
      outline: none;
    }
    .ag-cm-turn-share-btn[data-ag-inherit-host-btn="true"]:focus-visible {
      outline: none;
    }
    .ag-cm-turn-share-btn svg {
      display: block;
      width: 15.5px;
      height: 15.5px;
      stroke-width: 1.75;
    }
  `;

  function getExportCopy(lang) {
    const norm = String(lang || 'zh-CN');
    if (typeof __AG_LOCALIZE_DICT__ === 'function') {
      return __AG_LOCALIZE_DICT__(norm, SESSION_EXPORT_I18N, 'sessionExport');
    }
    return SESSION_EXPORT_I18N[norm] || SESSION_EXPORT_I18N.en;
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatStr(tpl, vars) {
    let out = String(tpl || '');
    if (vars && typeof vars === 'object') {
      for (const [k, v] of Object.entries(vars)) {
        out = out.split(`{${k}}`).join(String(v ?? ''));
      }
    }
    return out;
  }

  function computeContrastTextForColor(rawColor) {
    const s = String(rawColor || '').trim();
    let r = 50;
    let g = 116;
    let b = 246;
    const hexM = s.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if (hexM) {
      let h = hexM[1];
      if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
      r = parseInt(h.slice(0, 2), 16);
      g = parseInt(h.slice(2, 4), 16);
      b = parseInt(h.slice(4, 6), 16);
    } else {
      const rgbM = s.match(/^rgba?\(\s*([0-9.]+)\s*[,\s]\s*([0-9.]+)\s*[,\s]\s*([0-9.]+)/i);
      if (rgbM) {
        r = Number(rgbM[1]);
        g = Number(rgbM[2]);
        b = Number(rgbM[3]);
      } else {
        return '#ffffff';
      }
    }
    const yiq = ((r * 299) + (g * 587) + (b * 114)) / 1000;
    return yiq >= 165 ? '#111827' : '#ffffff';
  }

  function resolveHostAccentPalette(doc, win, customGetter) {
    let accent = '';
    let accentFg = '';
    if (typeof customGetter === 'function') {
      try {
        const res = customGetter();
        if (typeof res === 'string') accent = res.trim();
        else if (res && typeof res === 'object') {
          accent = String(res.accent || '').trim();
          accentFg = String(res.accentFg || '').trim();
        }
      } catch { }
    }
    if (!accent && doc) {
      try {
        const meterHost = doc.getElementById?.('ag-context-meter');
        const fromMeter = meterHost?.style?.getPropertyValue?.('--ag-host-accent')?.trim()
          || meterHost?.style?.getPropertyValue?.('--ag-accent')?.trim()
          || '';
        if (fromMeter) accent = fromMeter;
        if (!accentFg) {
          const fromMeterFg = meterHost?.style?.getPropertyValue?.('--ag-host-accent-fg')?.trim() || '';
          if (fromMeterFg) accentFg = fromMeterFg;
        }
      } catch { }
    }
    if (!accent && doc?.documentElement && typeof win?.getComputedStyle === 'function') {
      try {
        const cs = win.getComputedStyle(doc.documentElement);
        accent = String(cs?.getPropertyValue?.('--ag-host-accent') || cs?.getPropertyValue?.('--primary') || '').trim();
        if (!accentFg) {
          accentFg = String(cs?.getPropertyValue?.('--ag-host-accent-fg') || cs?.getPropertyValue?.('--primary-foreground') || '').trim();
        }
      } catch { }
    }
    if (!accent) accent = '#3274f6';
    if (!accentFg) accentFg = computeContrastTextForColor(accent);
    return { accent, accentFg };
  }

  const MODAL_CSS = `
    :host {
      all: initial;
      --se-accent: #3274f6;
      --se-accent-fg: #ffffff;
      position: fixed;
      inset: 0;
      z-index: 2147483644;
      -webkit-app-region: no-drag;
      app-region: no-drag;
      font-family: var(--ag-host-font-family, "Google Sans Flex", "Google Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif);
    }
    * { box-sizing: border-box; }
    .ag-se-backdrop {
      position: fixed; inset: 0;
      -webkit-app-region: no-drag;
      app-region: no-drag;
      background: rgba(0, 0, 0, 0.50);
      backdrop-filter: blur(4px);
      -webkit-backdrop-filter: blur(4px);
      display: flex; align-items: center; justify-content: center;
      padding: 16px;
      animation: agSeFadeIn 130ms ease both;
    }
    .ag-se-card {
      width: min(492px, 100%);
      max-height: min(86vh, 720px);
      display: flex;
      flex-direction: column;
      border-radius: 16px;
      background: #1a1b1f;
      color: #f4f4f6;
      color-scheme: dark;
      border: 1px solid rgba(255, 255, 255, 0.11);
      box-shadow: 0 24px 64px rgba(0, 0, 0, 0.56);
      overflow: hidden;
      animation: agSePopIn 160ms cubic-bezier(0.2, 0.9, 0.25, 1) both;
    }
    .ag-se-card[data-theme="light"] {
      background: #ffffff;
      color: #18181b;
      color-scheme: light;
      border: 1px solid rgba(15, 23, 42, 0.11);
      box-shadow: 0 22px 54px rgba(15, 23, 42, 0.18);
    }
    .ag-se-card ::-webkit-scrollbar {
      width: 6px;
      height: 6px;
    }
    .ag-se-card ::-webkit-scrollbar-button {
      display: none !important;
      width: 0 !important;
      height: 0 !important;
    }
    .ag-se-card ::-webkit-scrollbar-track,
    .ag-se-card ::-webkit-scrollbar-corner {
      background: transparent;
    }
    .ag-se-card ::-webkit-scrollbar-thumb {
      background: rgba(255, 255, 255, 0.18);
      border-radius: 999px;
      border: 1px solid transparent;
      background-clip: padding-box;
    }
    .ag-se-card ::-webkit-scrollbar-thumb:hover {
      background: color-mix(in srgb, var(--se-accent, #7c5cff) 55%, rgba(255, 255, 255, 0.32));
      border: 1px solid transparent;
      background-clip: padding-box;
    }
    .ag-se-card[data-theme="light"] ::-webkit-scrollbar-thumb {
      background: rgba(15, 23, 42, 0.18);
      border: 1px solid transparent;
      background-clip: padding-box;
    }
    .ag-se-card[data-theme="light"] ::-webkit-scrollbar-thumb:hover {
      background: color-mix(in srgb, var(--se-accent, #7c5cff) 52%, rgba(15, 23, 42, 0.34));
      border: 1px solid transparent;
      background-clip: padding-box;
    }
    .ag-se-hdr {
      display: flex; align-items: flex-start; justify-content: space-between; gap: 12px;
      padding: 15px 18px 13px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.08);
      flex-shrink: 0;
    }
    .ag-se-card[data-theme="light"] .ag-se-hdr { border-bottom-color: rgba(15, 23, 42, 0.08); }
    .ag-se-hdr-left { display: flex; align-items: center; gap: 10px; min-width: 0; }
    .ag-se-hdr-ico {
      width: 32px; height: 32px; border-radius: 9px; flex-shrink: 0;
      display: inline-flex; align-items: center; justify-content: center;
      background: color-mix(in srgb, var(--se-accent) 16%, transparent);
      color: var(--se-accent);
      border: 1px solid color-mix(in srgb, var(--se-accent) 28%, transparent);
    }
    .ag-se-hdr-text { min-width: 0; }
    .ag-se-title { font-size: 14.5px; font-weight: 450; line-height: 1.25; }
    .ag-se-subtitle { margin-top: 2px; font-size: 11.5px; color: #9ca3af; line-height: 1.35; }
    .ag-se-card[data-theme="light"] .ag-se-subtitle { color: #64748b; }
    .ag-se-close {
      width: 28px; height: 28px; border: 0; border-radius: 8px; flex-shrink: 0;
      background: transparent; color: inherit; cursor: pointer;
      display: inline-flex; align-items: center; justify-content: center; opacity: 0.68;
      transition: background-color 120ms ease, opacity 120ms ease;
    }
    .ag-se-close:hover { background: rgba(255, 255, 255, 0.1); opacity: 1; }
    .ag-se-card[data-theme="light"] .ag-se-close:hover { background: rgba(15, 23, 42, 0.06); }
    .ag-se-body {
      padding: 14px 12px 14px 18px;
      display: flex; flex-direction: column; gap: 14px;
      overflow-y: auto;
      scrollbar-gutter: stable;
      min-height: 0;
    }
    .ag-se-session-box {
      padding: 9px 12px; border-radius: 10px;
      background: rgba(255, 255, 255, 0.035); border: 1px solid rgba(255, 255, 255, 0.08);
      display: flex; align-items: center; justify-content: space-between; gap: 10px;
    }
    .ag-se-card[data-theme="light"] .ag-se-session-box {
      background: #f8fafc; border-color: rgba(15, 23, 42, 0.08);
    }
    .ag-se-session-name {
      font-size: 12.5px; font-weight: 450;
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0;
    }
    .ag-se-session-meta {
      font-size: 11.5px; color: #9ca3af; white-space: nowrap; flex-shrink: 0;
    }
    .ag-se-card[data-theme="light"] .ag-se-session-meta { color: #64748b; }
    .ag-se-field-label { font-size: 11.5px; font-weight: 450; margin-bottom: 7px; color: #cbd5e1; letter-spacing: 0.01em; }
    .ag-se-card[data-theme="light"] .ag-se-field-label { color: #475569; }
    .ag-se-format-list { display: flex; flex-direction: column; gap: 7px; }
    .ag-se-fmt-card {
      width: 100%;
      display: flex; align-items: flex-start; gap: 11px;
      padding: 10px 12px; border-radius: 11px; text-align: left;
      border: 1px solid rgba(255, 255, 255, 0.10);
      background: rgba(255, 255, 255, 0.025);
      color: inherit; cursor: pointer;
      transition: border-color 140ms ease, background-color 140ms ease, box-shadow 140ms ease;
    }
    .ag-se-card[data-theme="light"] .ag-se-fmt-card {
      border-color: rgba(15, 23, 42, 0.11);
      background: #ffffff;
    }
    .ag-se-fmt-card:hover {
      border-color: color-mix(in srgb, var(--se-accent) 44%, rgba(255, 255, 255, 0.18));
      background: color-mix(in srgb, var(--se-accent) 6%, rgba(255, 255, 255, 0.03));
    }
    .ag-se-card[data-theme="light"] .ag-se-fmt-card:hover {
      background: color-mix(in srgb, var(--se-accent) 4%, #ffffff);
    }
    .ag-se-fmt-card.is-active {
      border-color: var(--se-accent);
      background: color-mix(in srgb, var(--se-accent) 12%, transparent);
      box-shadow: 0 0 0 1px color-mix(in srgb, var(--se-accent) 30%, transparent);
    }
    .ag-se-card[data-theme="light"] .ag-se-fmt-card.is-active {
      background: color-mix(in srgb, var(--se-accent) 7%, #ffffff);
    }
    .ag-se-fmt-ico {
      width: 30px; height: 30px; border-radius: 8px; flex-shrink: 0; margin-top: 1px;
      display: inline-flex; align-items: center; justify-content: center;
      background: rgba(255, 255, 255, 0.06); color: #cbd5e1;
    }
    .ag-se-card[data-theme="light"] .ag-se-fmt-ico { background: #f1f5f9; color: #475569; }
    .ag-se-fmt-card.is-active .ag-se-fmt-ico {
      background: color-mix(in srgb, var(--se-accent) 18%, transparent);
      color: var(--se-accent);
    }
    .ag-se-fmt-main { flex: 1 1 auto; min-width: 0; }
    .ag-se-fmt-head { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
    .ag-se-fmt-name { font-size: 13px; font-weight: 450; }
    .ag-se-fmt-badge {
      font-size: 10.5px; font-weight: 450; padding: 1.5px 7px; border-radius: 999px;
      background: rgba(255, 255, 255, 0.08); color: #cbd5e1;
    }
    .ag-se-card[data-theme="light"] .ag-se-fmt-badge { background: #f1f5f9; color: #475569; }
    .ag-se-fmt-card[data-fmt="pdf"] .ag-se-fmt-badge,
    .ag-se-fmt-card.is-active .ag-se-fmt-badge {
      background: color-mix(in srgb, var(--se-accent) 18%, transparent);
      color: var(--se-accent);
    }
    .ag-se-fmt-desc { margin-top: 3px; font-size: 11.5px; color: #9ca3af; line-height: 1.4; }
    .ag-se-card[data-theme="light"] .ag-se-fmt-desc { color: #64748b; }
    .ag-se-fmt-radio {
      width: 16px; height: 16px; border-radius: 50%; flex-shrink: 0; margin-top: 3px;
      border: 1.5px solid rgba(255, 255, 255, 0.25);
      display: inline-flex; align-items: center; justify-content: center;
      transition: border-color 140ms ease;
    }
    .ag-se-card[data-theme="light"] .ag-se-fmt-radio { border-color: rgba(15, 23, 42, 0.24); }
    .ag-se-fmt-card.is-active .ag-se-fmt-radio { border-color: var(--se-accent); }
    .ag-se-fmt-radio::after {
      content: ""; width: 8px; height: 8px; border-radius: 50%;
      background: var(--se-accent); transform: scale(0); transition: transform 140ms ease;
    }
    .ag-se-fmt-card.is-active .ag-se-fmt-radio::after { transform: scale(1); }
    .ag-se-range-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
    .ag-se-radio {
      display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; cursor: pointer;
      user-select: none; -webkit-user-select: none;
    }
    .ag-se-chk input[type="checkbox"],
    .ag-se-radio input[type="radio"] {
      appearance: none;
      -webkit-appearance: none;
      width: 15px;
      height: 15px;
      min-width: 15px;
      min-height: 15px;
      margin: 0;
      padding: 0;
      flex-shrink: 0;
      cursor: pointer;
      box-sizing: border-box;
      border: 1px solid rgba(255, 255, 255, 0.24);
      background-color: rgba(255, 255, 255, 0.03);
      display: inline-grid;
      place-content: center;
      vertical-align: middle;
      transition: background-color 140ms ease, border-color 140ms ease, box-shadow 140ms ease;
    }
    .ag-se-chk input[type="checkbox"] {
      border-radius: 4px;
    }
    .ag-se-radio input[type="radio"] {
      border-radius: 50%;
    }
    .ag-se-card[data-theme="light"] .ag-se-chk input[type="checkbox"],
    .ag-se-card[data-theme="light"] .ag-se-radio input[type="radio"] {
      border-color: rgba(0, 0, 0, 0.26);
      background-color: #ffffff;
    }
    .ag-se-chk input[type="checkbox"]:hover:not(:disabled),
    .ag-se-radio input[type="radio"]:hover:not(:disabled) {
      border-color: color-mix(in srgb, var(--se-accent, #ececef) 68%, rgba(255, 255, 255, 0.36));
    }
    .ag-se-chk input[type="checkbox"]:checked {
      background-color: var(--se-accent, #3274f6);
      border-color: var(--se-accent, #3274f6);
      background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12' fill='none' stroke='%23ffffff' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M2.5 6.2 5 8.7 9.6 3.5'/%3E%3C/svg%3E");
      background-repeat: no-repeat;
      background-position: center;
      background-size: 10.5px 10.5px;
    }
    .ag-se-radio input[type="radio"]::after {
      content: "";
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: var(--se-accent, #3274f6);
      transform: scale(0);
      transition: transform 140ms ease;
    }
    .ag-se-radio input[type="radio"]:checked {
      border-color: var(--se-accent, #3274f6);
    }
    .ag-se-radio input[type="radio"]:checked::after {
      transform: scale(1);
    }
    .ag-se-chk input[type="checkbox"]:focus-visible,
    .ag-se-radio input[type="radio"]:focus-visible {
      outline: 2px solid var(--se-accent, #3274f6);
      outline-offset: 2px;
    }
    .ag-se-num {
      width: 66px; padding: 4px 8px; border-radius: 7px;
      border: 1px solid rgba(255, 255, 255, 0.16); background: rgba(255, 255, 255, 0.06);
      color: inherit; font-size: 12.5px; outline: none;
    }
    .ag-se-num:focus,
    .ag-se-num:focus-visible,
    .ag-se-text-input:focus,
    .ag-se-text-input:focus-visible {
      outline: none;
      box-shadow: none;
    }
    .ag-se-card[data-theme="light"] .ag-se-num { border-color: rgba(15, 23, 42, 0.16); background: #ffffff; }
    .ag-se-checks { display: grid; grid-template-columns: 1fr 1fr; gap: 7px; }
    .ag-se-chk {
      display: flex; align-items: center; gap: 7px; font-size: 12px; cursor: pointer;
      padding: 7px 9px; border-radius: 8px; background: rgba(255, 255, 255, 0.035);
      border: 1px solid rgba(255, 255, 255, 0.06);
      user-select: none; -webkit-user-select: none;
    }
    .ag-se-card[data-theme="light"] .ag-se-chk { background: #f8fafc; border-color: rgba(15, 23, 42, 0.07); }
    .ag-se-layout-box {
      padding: 10px 12px; border-radius: 10px;
      background: rgba(255, 255, 255, 0.03); border: 1px solid rgba(255, 255, 255, 0.08);
      display: flex; flex-direction: column; gap: 10px;
    }
    .ag-se-card[data-theme="light"] .ag-se-layout-box { background: #f8fafc; border-color: rgba(15, 23, 42, 0.08); }
    .ag-se-layout-box[hidden] { display: none !important; }
    .ag-se-role-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .ag-se-mini-field { display: flex; flex-direction: column; gap: 4px; }
    .ag-se-mini-label { font-size: 11px; color: #9ca3af; }
    .ag-se-card[data-theme="light"] .ag-se-mini-label { color: #64748b; }
    .ag-se-text-input {
      width: 100%; padding: 5px 8px; border-radius: 7px; font-size: 12px;
      border: 1px solid rgba(255, 255, 255, 0.14); background: rgba(255, 255, 255, 0.05);
      color: inherit; outline: none;
    }
    .ag-se-card[data-theme="light"] .ag-se-text-input { border-color: rgba(15, 23, 42, 0.14); background: #ffffff; }
    .ag-se-slider-row { display: flex; align-items: center; gap: 10px; }
    .ag-se-slider-row input[type="range"] { flex: 1 1 auto; --ag-range-accent: var(--se-accent); accent-color: var(--se-accent); cursor: pointer; }
    .ag-se-slider-val { font-size: 11.5px; font-weight: 450; color: var(--se-accent); min-width: 34px; text-align: right; }
    .ag-se-brand-row {
      display: flex; align-items: center; justify-content: space-between; gap: 12px;
      padding: 9px 11px; border-radius: 10px;
      background: rgba(255, 255, 255, 0.03); border: 1px solid rgba(255, 255, 255, 0.08);
      cursor: pointer;
      user-select: none; -webkit-user-select: none;
    }
    .ag-se-card[data-theme="light"] .ag-se-brand-row { background: #f8fafc; border-color: rgba(15, 23, 42, 0.08); }
    .ag-se-brand-text { min-width: 0; }
    .ag-se-brand-title { font-size: 12px; font-weight: 450; }
    .ag-se-brand-desc { margin-top: 2px; font-size: 11px; color: #9ca3af; line-height: 1.35; }
    .ag-se-card[data-theme="light"] .ag-se-brand-desc { color: #64748b; }
    .ag-se-switch {
      position: relative; width: 34px; height: 19px; flex-shrink: 0;
    }
    .ag-se-switch input { opacity: 0; width: 0; height: 0; position: absolute; }
    .ag-se-switch-track {
      position: absolute; inset: 0; border-radius: 999px;
      background: rgba(255, 255, 255, 0.18); transition: background-color 160ms ease;
    }
    .ag-se-card[data-theme="light"] .ag-se-switch-track { background: rgba(15, 23, 42, 0.18); }
    .ag-se-switch-track::after {
      content: ""; position: absolute; top: 2px; left: 2px; width: 15px; height: 15px;
      border-radius: 50%; background: #ffffff; box-shadow: 0 1px 3px rgba(0, 0, 0, 0.28);
      transition: transform 160ms ease;
    }
    .ag-se-switch input:checked + .ag-se-switch-track { background: var(--se-accent); }
    .ag-se-switch input:checked + .ag-se-switch-track::after { transform: translateX(15px); }
    .ag-se-hint { font-size: 11px; color: #9ca3af; line-height: 1.4; }
    .ag-se-card[data-theme="light"] .ag-se-hint { color: #64748b; }
    .ag-se-status-wrap {
      display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
      padding: 8px 11px; border-radius: 9px; font-size: 12px; line-height: 1.45; word-break: break-all;
      background: rgba(255, 255, 255, 0.05); color: #e4e4e7;
    }
    .ag-se-status-wrap[hidden] { display: none !important; }
    .ag-se-card[data-theme="light"] .ag-se-status-wrap { background: #f1f5f9; color: #334155; }
    .ag-se-status-wrap[data-tone="ok"] { color: #34d399; }
    .ag-se-card[data-theme="light"] .ag-se-status-wrap[data-tone="ok"] { color: #059669; }
    .ag-se-status-wrap[data-tone="err"] { color: #f87171; }
    .ag-se-card[data-theme="light"] .ag-se-status-wrap[data-tone="err"] { color: #dc2626; }
    .ag-se-status-actions {
      display: inline-flex; align-items: center; gap: 6px; flex-shrink: 0;
    }
    .ag-se-reveal-btn,
    .ag-se-open-btn {
      display: inline-flex; align-items: center; gap: 4px;
      padding: 3px 8px; border-radius: 6px; font-size: 11px; font-weight: 450;
      border: 1px solid color-mix(in srgb, var(--se-accent) 36%, transparent);
      background: color-mix(in srgb, var(--se-accent) 12%, transparent);
      color: var(--se-accent); cursor: pointer; flex-shrink: 0;
    }
    .ag-se-reveal-btn:hover,
    .ag-se-open-btn:hover {
      background: color-mix(in srgb, var(--se-accent) 20%, transparent);
    }
    .ag-se-reveal-btn:focus-visible,
    .ag-se-open-btn:focus-visible {
      outline: 1.5px solid var(--se-accent);
      outline-offset: 1px;
    }
    .ag-se-reveal-btn[hidden],
    .ag-se-open-btn[hidden] { display: none !important; }
    .ag-se-ftr {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      padding: 12px 18px; border-top: 1px solid rgba(255, 255, 255, 0.08);
      flex-shrink: 0;
    }
    .ag-se-card[data-theme="light"] .ag-se-ftr { border-top-color: rgba(15, 23, 42, 0.08); }
    .ag-se-ftr-right { display: inline-flex; align-items: center; gap: 8px; }
    .ag-se-btn {
      display: inline-flex; align-items: center; justify-content: center; gap: 5px;
      padding: 7px 13px; border-radius: 8px; font-size: 12.5px; font-weight: 400;
      border: 1px solid rgba(255, 255, 255, 0.14); background: transparent; color: inherit; cursor: pointer;
      transition: background-color 120ms ease, border-color 120ms ease, opacity 120ms ease;
    }
    .ag-se-btn:hover:not(:disabled) { background: rgba(255, 255, 255, 0.07); }
    .ag-se-card[data-theme="light"] .ag-se-btn { border-color: rgba(15, 23, 42, 0.15); }
    .ag-se-card[data-theme="light"] .ag-se-btn:hover:not(:disabled) { background: rgba(15, 23, 42, 0.05); }
    .ag-se-btn.is-ghost { border-color: transparent; color: #a1a1aa; padding: 7px 9px; }
    .ag-se-card[data-theme="light"] .ag-se-btn.is-ghost { color: #64748b; }
    .ag-se-btn.is-ghost:hover:not(:disabled) { color: inherit; }
    .ag-se-btn.is-primary {
      background: var(--se-accent); border-color: var(--se-accent); color: var(--se-accent-fg); font-weight: 450;
    }
    .ag-se-btn.is-primary:hover:not(:disabled) { filter: brightness(1.06); }
    .ag-se-btn:disabled { opacity: 0.55; cursor: wait; }
    @keyframes agSeFadeIn { from { opacity: 0; } to { opacity: 1; } }
    @keyframes agSePopIn { from { opacity: 0; transform: translateY(6px) scale(0.985); } to { opacity: 1; transform: translateY(0) scale(1); } }
  `;

  function base64ToUint8Array(b64) {
    const raw = String(b64 || '').trim();
    if (typeof Buffer !== 'undefined' && typeof Buffer.from === 'function') {
      return new Uint8Array(Buffer.from(raw, 'base64'));
    }
    const bin = typeof atob === 'function' ? atob(raw) : '';
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function saveViaBrowserFallback(win, doc, content, suggestedFilename, format, isBinary = false) {
    const mime = format === 'pdf'
      ? 'application/pdf'
      : (format === 'html' ? 'text/html;charset=utf-8' : 'text/markdown;charset=utf-8');
    const acceptKey = format === 'pdf'
      ? 'application/pdf'
      : (format === 'html' ? 'text/html' : 'text/markdown');
    const ext = format === 'pdf' ? '.pdf' : (format === 'html' ? '.html' : '.md');
    const desc = format === 'pdf' ? 'PDF Document' : (format === 'html' ? 'HTML Document' : 'Markdown Document');
    const dataPayload = isBinary ? base64ToUint8Array(content) : content;

    if (win && typeof win.showSaveFilePicker === 'function') {
      try {
        const handle = await win.showSaveFilePicker({
          suggestedName: suggestedFilename,
          types: [{ description: desc, accept: { [acceptKey]: [ext] } }]
        });
        const writable = await handle.createWritable();
        await writable.write(dataPayload);
        await writable.close();
        return { ok: true, canceled: false, savedName: handle.name || suggestedFilename, method: 'file-picker' };
      } catch (err) {
        if (err && (err.name === 'AbortError' || String(err.message || '').toLowerCase().includes('abort'))) {
          return { ok: true, canceled: true };
        }
      }
    }
    try {
      const BlobCtor = win?.Blob || (typeof Blob !== 'undefined' ? Blob : null);
      const UrlObj = win?.URL || (typeof URL !== 'undefined' ? URL : null);
      if (BlobCtor && UrlObj && typeof UrlObj.createObjectURL === 'function' && doc?.createElement) {
        const blob = new BlobCtor([dataPayload], { type: mime });
        const blobUrl = UrlObj.createObjectURL(blob);
        const a = doc.createElement('a');
        a.href = blobUrl;
        a.download = suggestedFilename;
        a.style.display = 'none';
        (doc.body || doc.documentElement)?.appendChild?.(a);
        a.click();
        setTimeout(() => {
          try { a.remove(); } catch { }
          try { UrlObj.revokeObjectURL(blobUrl); } catch { }
        }, 1200);
        return { ok: true, canceled: false, savedName: suggestedFilename, method: 'blob-download' };
      }
    } catch (err) {
      return { ok: false, error: err?.message || 'Browser save failed' };
    }
    return { ok: false, error: 'Save API unavailable' };
  }

  const PRINT_IFRAME_CLEANUP_TIMEOUT_MS = 60000;

  async function printHtmlViaHiddenIframe(win, doc, htmlText, opts = {}) {
    if (!doc || typeof doc.createElement !== 'function') {
      return { ok: false, error: 'DOM print unavailable' };
    }
    const cleanupTimeoutMs = Number.isFinite(Number(opts?.afterPrintTimeoutMs)) && Number(opts.afterPrintTimeoutMs) > 0
      ? Number(opts.afterPrintTimeoutMs)
      : PRINT_IFRAME_CLEANUP_TIMEOUT_MS;
    return await new Promise((resolve) => {
      try {
        const frame = doc.createElement('iframe');
        frame.setAttribute('data-ag-ws-owned', 'true');
        frame.setAttribute('aria-hidden', 'true');
        frame.style.cssText = 'position:fixed;left:-9999px;top:0;width:960px;height:1200px;border:0;opacity:0;pointer-events:none;';
        let settled = false;
        let cleaned = false;
        let cleanupTimer = null;
        let loadFallbackTimer = null;
        let boundFrameWin = null;
        const onAfterPrint = () => {
          cleanupFrame();
        };
        const cleanupFrame = () => {
          if (cleaned) return;
          cleaned = true;
          if (cleanupTimer !== null) {
            clearTimeout(cleanupTimer);
            cleanupTimer = null;
          }
          try { boundFrameWin?.removeEventListener?.('afterprint', onAfterPrint); } catch { }
          try { win?.removeEventListener?.('afterprint', onAfterPrint); } catch { }
          boundFrameWin = null;
          try { frame.remove(); } catch { }
        };
        const scheduleDeferredCleanup = () => {
          if (cleaned || cleanupTimer !== null) return;
          cleanupTimer = setTimeout(() => {
            cleanupTimer = null;
            cleanupFrame();
          }, cleanupTimeoutMs);
          cleanupTimer?.unref?.();
        };
        const finish = (result) => {
          if (settled) return;
          settled = true;
          if (loadFallbackTimer !== null) {
            clearTimeout(loadFallbackTimer);
            loadFallbackTimer = null;
          }
          if (!result.ok) {
            cleanupFrame();
          } else {
            scheduleDeferredCleanup();
          }
          resolve(result);
        };
        const runPrint = () => {
          if (settled) return;
          try {
            const fw = frame.contentWindow;
            if (!fw || typeof fw.print !== 'function') {
              finish({ ok: false, error: 'Print API unavailable' });
              return;
            }
            boundFrameWin = fw;
            try { fw.addEventListener?.('afterprint', onAfterPrint, { once: true }); } catch { }
            try { win?.addEventListener?.('afterprint', onAfterPrint, { once: true }); } catch { }
            fw.focus?.();
            fw.print();
            finish({ ok: true, method: 'print-iframe' });
          } catch (err) {
            finish({ ok: false, error: err?.message || 'Print failed' });
          }
        };
        frame.onload = () => setTimeout(runPrint, 80);
        (doc.body || doc.documentElement)?.appendChild?.(frame);
        if ('srcdoc' in frame) {
          frame.srcdoc = String(htmlText || '');
        } else if (frame.contentDocument) {
          frame.contentDocument.open();
          frame.contentDocument.write(String(htmlText || ''));
          frame.contentDocument.close();
          setTimeout(runPrint, 120);
        } else {
          finish({ ok: false, error: 'Print frame unsupported' });
        }
        loadFallbackTimer = setTimeout(() => {
          loadFallbackTimer = null;
          if (!settled) runPrint();
        }, 650);
        loadFallbackTimer?.unref?.();
      } catch (err) {
        resolve({ ok: false, error: err?.message || 'Print failed' });
      }
    });
  }

  async function copyTextToClipboard(win, doc, text) {
    const str = String(text || '');
    try {
      if (win?.navigator?.clipboard && typeof win.navigator.clipboard.writeText === 'function') {
        await win.navigator.clipboard.writeText(str);
        return true;
      }
    } catch { }
    try {
      if (doc && typeof doc.createElement === 'function' && typeof doc.execCommand === 'function') {
        const ta = doc.createElement('textarea');
        ta.value = str;
        ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
        (doc.body || doc.documentElement)?.appendChild?.(ta);
        ta.select();
        const ok = Boolean(doc.execCommand('copy'));
        ta.remove();
        return ok;
      }
    } catch { }
    return false;
  }

  const VALID_SHARE_POSITIONS = new Set(['off', 'top-right', 'top-left', 'bottom-right', 'bottom-left']);

  function normalizeShareButtonPosition(raw) {
    const v = String(raw || '').trim().toLowerCase();
    return VALID_SHARE_POSITIONS.has(v) ? v : 'off';
  }

  function normalizeFallbackExportFilename(rawName, format) {
    const ext = format === 'pdf' ? 'pdf' : (format === 'html' ? 'html' : 'md');
    let stem = String(rawName || '')
      .replace(ILLEGAL_FILENAME_CHARS_RE, '-')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(KNOWN_EXPORT_EXT_RE, '')
      .replace(/\.+$/, '')
      .trim();
    if (!stem || WINDOWS_RESERVED_NAME_RE.test(stem)) {
      stem = 'session';
    }
    return `${stem}.${ext}`;
  }

  function isWindowMinimizedOrHidden(doc, win) {
    try {
      if (doc && (doc.visibilityState === 'hidden' || doc.hidden === true)) return true;
      const w = win || doc?.defaultView || null;
      if (w) {
        const sx = Number(w.screenX);
        const sy = Number(w.screenY);
        if ((Number.isFinite(sx) && sx <= MINIMIZED_SCREEN_COORD_THRESHOLD)
          || (Number.isFinite(sy) && sy <= MINIMIZED_SCREEN_COORD_THRESHOLD)) {
          return true;
        }
        const sl = Number(w.screenLeft);
        const st = Number(w.screenTop);
        if ((Number.isFinite(sl) && sl <= MINIMIZED_SCREEN_COORD_THRESHOLD)
          || (Number.isFinite(st) && st <= MINIMIZED_SCREEN_COORD_THRESHOLD)) {
          return true;
        }
      }
    } catch { }
    return false;
  }

  function isExcludedToolbarNode(node) {
    if (!node || typeof node !== 'object') return true;
    if (node.getAttribute?.('data-side-question') === 'true') return true;
    if (node.closest?.(EXCLUDED_TOOLBAR_ANCESTOR_SEL)) return true;
    let cur = node;
    let hops = 0;
    while (cur && hops < 16) {
      const tag = cur.tagName;
      if (tag === 'BODY' || tag === 'HTML') return false;
      const id = cur.id;
      if (id && (
        PLUGIN_OWNED_ROOT_IDS.has(id)
        || id.startsWith('ag-sidebar-account-')
        || id.startsWith('ag-sidebar-quota-')
        || id.startsWith('ag-cm-host-')
      )) {
        return true;
      }
      if (cur.classList?.contains?.('agy-sheet') || cur.classList?.contains?.('side-question-container')) {
        return true;
      }
      if (typeof cur.getAttribute === 'function') {
        if (cur.getAttribute('data-ag-ws-owned') === 'true') return true;
        if (cur.getAttribute('data-side-question') !== null) return true;
        if (cur.getAttribute('data-testid') === 'side-question-tab-conversation') return true;
        const meterUi = cur.getAttribute('data-ag-meter-ui');
        if (meterUi !== null && meterUi !== undefined && meterUi !== 'false') return true;
        const pluginI18n = cur.getAttribute('data-ag-plugin-i18n');
        if (pluginI18n !== null && pluginI18n !== undefined && pluginI18n !== 'false') return true;
      }
      cur = cur.parentElement || cur.parentNode;
      hops += 1;
    }
    return false;
  }

  function createSessionExportController(options = {}) {
    const doc = options.document || (typeof document !== 'undefined' ? document : null);
    const win = options.window || (typeof window !== 'undefined' ? window : null);
    let currentLang = options.lang || 'zh-CN';
    let currentTheme = options.theme === 'light' ? 'light' : 'dark';
    let shareButtonPosition = normalizeShareButtonPosition(options.shareButtonPosition);
    let shareButtonShowLabel = Boolean(options.shareButtonShowLabel === true);
    let started = false;
    let modalHost = null;
    let modalGeneration = 0;
    let modalReturnFocusEl = null;
    let keydownHandler = null;
    let topbarShareBtn = null;
    let lastShareSyncSig = '';
    let lastShareAnchorParent = null;
    let lastShareAnchorBefore = null;
    let lastShareTurnSyncAt = 0;
    let lastCornerRectSig = '';
    let resizeRafId = 0;
    let resizeHandler = null;
    let focusWakeHandler = null;
    let deferredCornerRelayout = false;
    let focusInHandler = null;
    let turnClickBound = false;
    let turnClickHandler = null;
    let domIdentitySeq = 0;
    const domIdentityMap = new WeakMap();

    function getNodeIdentity(node) {
      if (!node || typeof node !== 'object') return '0';
      let id = domIdentityMap.get(node);
      if (!id) {
        domIdentitySeq += 1;
        id = domIdentitySeq;
        domIdentityMap.set(node, id);
      }
      return String(id);
    }

    function readFocusedQueryInfo() {
      const loc = win?.location || doc?.defaultView?.location || null;
      let search = '';
      let pathname = '';
      if (loc) {
        if (typeof loc.search === 'string' && loc.search) {
          search = loc.search;
        } else if (typeof loc.href === 'string' && loc.href.includes('?')) {
          const qIdx = loc.href.indexOf('?');
          const hIdx = loc.href.indexOf('#', qIdx);
          search = hIdx >= 0 ? loc.href.slice(qIdx, hIdx) : loc.href.slice(qIdx);
        }
        if (typeof loc.pathname === 'string' && loc.pathname) {
          pathname = loc.pathname;
        } else if (typeof loc.href === 'string' && loc.href) {
          try { pathname = new URL(loc.href).pathname || ''; } catch { }
        }
      }
      const decodeParam = (raw) => {
        try { return decodeURIComponent(raw).trim(); } catch { return String(raw || '').trim(); }
      };
      const focusMatch = search ? search.match(/[?&]focused=([^&#]*)/i) : null;
      const rawFocused = focusMatch ? decodeParam(focusMatch[1]) : '';
      const focusedId = rawFocused && rawFocused !== '_new' ? rawFocused : '';
      const panesMatch = search ? search.match(/[?&]panes=([^&#]*)/i) : null;
      let paneIds = panesMatch
        ? decodeParam(panesMatch[1]).split(',').map((s) => s.trim()).filter(Boolean)
        : [];
      if (paneIds.length === 0 && pathname) {
        const pathMatch = pathname.match(/^\/c\/([^/?#]+)/);
        if (pathMatch && pathMatch[1]) {
          paneIds = pathMatch[1].split('+').map((s) => decodeParam(s)).filter(Boolean);
        }
      }
      return { focusedId, paneIds };
    }

    function listVisibleConversationViews() {
      if (!doc || typeof doc.querySelectorAll !== 'function') return [];
      const raw = Array.from(doc.querySelectorAll('[data-testid="conversation-view"]') || [])
        .filter((v) => v && v.isConnected !== false && v.hidden !== true && !(
          v.closest?.('#ag-context-meter')
          || v.closest?.('#ag-session-export-modal-host')
          || v.closest?.('[data-testid="side-question-tab-conversation"]')
          || v.closest?.('[data-side-question]')
          || v.closest?.('.side-question-container')
        ));
      if (raw.length <= 1) return raw;
      const nonZero = raw.filter((v) => {
        if (typeof v.getBoundingClientRect !== 'function') return true;
        try {
          const r = v.getBoundingClientRect();
          return !r || (r.width > 0 && r.height > 0);
        } catch {
          return true;
        }
      });
      return nonZero.length > 0 ? nonZero : raw;
    }

    function collectViewIdentityTokens(view) {
      const tokens = [];
      const pushTok = (val) => {
        const clean = String(val || '').trim();
        if (clean && !tokens.includes(clean)) tokens.push(clean);
      };
      const attrNames = ['data-pane-id', 'data-cascade-id', 'data-conversation-id', 'data-session-id'];
      const paneHost = view?.closest?.('[data-pane-id], [data-cascade-id], [data-conversation-id], [data-session-id]') || null;
      const nodes = [view, paneHost].filter(Boolean);
      for (const n of nodes) {
        for (const attr of attrNames) {
          pushTok(n.getAttribute?.(attr));
        }
      }
      const nestedTagged = view?.querySelector?.('[data-cascade-id], [data-conversation-id], [data-session-id]') || null;
      if (nestedTagged) {
        for (const attr of attrNames) {
          pushTok(nestedTagged.getAttribute?.(attr));
        }
      }
      const fiberSid = resolvePaneSessionIdForContainer(view, null, '');
      pushTok(fiberSid);
      return tokens;
    }

    function isNodeInsidePluginUi(node) {
      if (!node || typeof node !== 'object') return false;
      if (node === topbarShareBtn || node === modalHost) return true;
      return Boolean(
        node.closest?.('#ag-context-meter')
        || node.closest?.('#ag-session-export-modal-host')
        || node.closest?.(`#${TOPBAR_SHARE_BTN_ID}`)
      );
    }

    function isViewExplicitlyFocused(view) {
      if (!view) return false;
      const hasFocusAttr = (el) => Boolean(
        el && (
          el.getAttribute?.('data-focused') === 'true'
          || el.getAttribute?.('data-active') === 'true'
          || el.getAttribute?.('aria-current') === 'true'
        )
      );
      if (hasFocusAttr(view)) return true;
      const paneHost = view.closest?.('[data-pane-id]');
      return hasFocusAttr(paneHost);
    }

    function resolveActiveConversationView(preferredSessionId = '') {
      const convViews = listVisibleConversationViews();
      if (convViews.length === 0) {
        if (typeof options.getConversationContainer === 'function') {
          try {
            const custom = options.getConversationContainer();
            if (custom && custom.isConnected !== false) return custom;
          } catch { }
        }
        return null;
      }
      if (convViews.length === 1) {
        if (typeof options.getConversationContainer === 'function') {
          try {
            const custom = options.getConversationContainer();
            if (custom && custom.isConnected !== false) return custom;
          } catch { }
        }
        return convViews[0];
      }

      const activeEl = doc?.activeElement || null;
      if (activeEl && activeEl !== doc.body && activeEl !== doc.documentElement && !isNodeInsidePluginUi(activeEl)) {
        const directHit = convViews.find((v) => v === activeEl || Boolean(v.contains?.(activeEl)));
        if (directHit) return directHit;
        const activePane = activeEl.closest?.('[data-pane-id]');
        if (activePane) {
          const paneViews = convViews.filter((v) => v === activePane || Boolean(activePane.contains?.(v)));
          if (paneViews.length === 1) return paneViews[0];
        }
      }

      const { focusedId, paneIds } = readFocusedQueryInfo();
      if (focusedId) {
        const targetLower = focusedId.toLowerCase();
        const urlMatch = convViews.find((v) => collectViewIdentityTokens(v).some((t) => t.toLowerCase() === targetLower));
        if (urlMatch) return urlMatch;
        if (paneIds.length === convViews.length) {
          const idx = paneIds.findIndex((id) => id.toLowerCase() === targetLower);
          if (idx >= 0 && convViews[idx]) return convViews[idx];
        }
      }

      const explicitFocused = convViews.find((v) => isViewExplicitlyFocused(v));
      if (explicitFocused) return explicitFocused;

      const sid = String(preferredSessionId || (typeof options.getActiveSessionId === 'function' ? (options.getActiveSessionId() || '') : '') || '').trim();
      if (sid && sid !== 'default') {
        const sidLower = sid.toLowerCase();
        const sidMatch = convViews.find((v) => collectViewIdentityTokens(v).some((t) => t.toLowerCase() === sidLower));
        if (sidMatch) return sidMatch;
      }

      if (typeof options.getConversationContainer === 'function') {
        try {
          const custom = options.getConversationContainer();
          if (custom && custom.isConnected !== false) return custom;
        } catch { }
      }
      return convViews[0];
    }

    function resolveFocusedPaneContext(activeConvView, fallbackSid = '') {
      const convViews = listVisibleConversationViews();
      const slotIndex = activeConvView ? convViews.indexOf(activeConvView) : -1;
      const paneHost = activeConvView?.closest?.('[data-pane-id], [data-pane-slot], [data-slot-id]') || null;
      const explicitSlotAttr = String(
        activeConvView?.getAttribute?.('data-pane-slot')
        || activeConvView?.getAttribute?.('data-pane-id')
        || paneHost?.getAttribute?.('data-pane-slot')
        || paneHost?.getAttribute?.('data-pane-id')
        || paneHost?.getAttribute?.('data-slot-id')
        || ''
      ).trim();
      const nodeId = getNodeIdentity(activeConvView);
      const slotKey = `${slotIndex >= 0 ? slotIndex : 'none'}:${explicitSlotAttr || 'anon'}:${nodeId}`;
      let paneSid = resolvePaneSessionIdForContainer(activeConvView, null, '');
      if (!paneSid || paneSid === '_new' || paneSid === 'default') {
        const paneAttrId = String(
          activeConvView?.getAttribute?.('data-pane-id')
          || paneHost?.getAttribute?.('data-pane-id')
          || ''
        ).trim();
        if (paneAttrId && paneAttrId !== '_new' && paneAttrId !== 'default') {
          paneSid = paneAttrId;
        }
      }
      if ((!paneSid || paneSid === '_new' || paneSid === 'default') && slotIndex >= 0) {
        const { paneIds } = readFocusedQueryInfo();
        const bySlot = String(paneIds[slotIndex] || '').trim();
        if (bySlot && bySlot !== '_new' && bySlot !== 'default') {
          paneSid = bySlot;
        }
      }
      const cleanFallback = String(fallbackSid || '').trim();
      const sessionId = (paneSid && paneSid !== '_new' && paneSid !== 'default')
        ? paneSid
        : cleanFallback;
      return {
        conversationView: activeConvView || null,
        slotIndex,
        slotKey,
        sessionId
      };
    }

    function findHeaderForConversationView(convView) {
      if (!convView || convView.isConnected === false) return null;
      const headerSel = '[class*="@container/titlebar"], [data-testid="conversation-header"], .conv-header';
      const scopes = [];
      const paneHost = convView.closest?.('[data-pane-id]');
      if (paneHost && paneHost !== doc?.body && paneHost !== doc?.documentElement) scopes.push(paneHost);
      if (convView.parentElement && convView.parentElement !== doc?.body && convView.parentElement !== doc?.documentElement && !scopes.includes(convView.parentElement)) {
        scopes.push(convView.parentElement);
      }
      for (const scope of scopes) {
        const found = scope.querySelector?.(headerSel);
        if (found && found.isConnected !== false && !isNodeInsidePluginUi(found)) return found;
      }
      return null;
    }

    function resolveThemeNow() {
      if (typeof options.getTheme === 'function') {
        try { return options.getTheme() === 'light' ? 'light' : 'dark'; } catch { }
      }
      return currentTheme;
    }

    function resolveLangNow() {
      if (typeof options.getLang === 'function') {
        try { return options.getLang() || currentLang; } catch { }
      }
      return currentLang;
    }

    function resolveSharePrefsNow() {
      if (typeof options.getShareButtonPrefs === 'function') {
        try {
          const p = options.getShareButtonPrefs();
          if (p && typeof p === 'object') {
            return {
              position: normalizeShareButtonPosition(p.position ?? shareButtonPosition),
              showLabel: p.showLabel !== undefined ? Boolean(p.showLabel) : shareButtonShowLabel
            };
          }
        } catch { }
      }
      return {
        position: shareButtonPosition,
        showLabel: shareButtonShowLabel
      };
    }

    function applyAccentToHost(targetHost) {
      if (!targetHost || !targetHost.style) return '#3274f6';
      const { accent, accentFg } = resolveHostAccentPalette(doc, win, options.getAccentColor);
      try {
        targetHost.style.setProperty('--se-accent', accent);
        targetHost.style.setProperty('--se-accent-fg', accentFg);
      } catch { }
      return accent;
    }

    function ensureHostShareStyles() {
      if (!doc || !doc.head || typeof doc.createElement !== 'function') return;
      if (doc.getElementById?.(SHARE_HOST_STYLE_ID)) return;
      const st = doc.createElement('style');
      st.id = SHARE_HOST_STYLE_ID;
      st.setAttribute('data-ag-ws-owned', 'true');
      st.textContent = HOST_SHARE_CSS;
      doc.head.appendChild(st);
    }

    function removeTopbarShareButton() {
      if (topbarShareBtn) {
        try { topbarShareBtn.remove(); } catch { }
        topbarShareBtn = null;
      }
      try {
        doc?.getElementById?.(TOPBAR_SHARE_BTN_ID)?.remove?.();
      } catch { }
    }

    function removeAllTurnShareButtons() {
      try {
        for (const n of Array.from(doc?.querySelectorAll?.(`[${TURN_SHARE_BTN_ATTR}="true"]`) || [])) {
          n?.remove?.();
        }
      } catch { }
    }

    function findShareMountAnchor(position, preferredSessionId = '', precomputedConvView = null) {
      if (!doc || typeof doc.querySelector !== 'function') return null;
      const pos = normalizeShareButtonPosition(position);
      const activeConvView = (precomputedConvView && precomputedConvView.isConnected !== false)
        ? precomputedConvView
        : resolveActiveConversationView(preferredSessionId);

      if (pos === 'bottom-left' || pos === 'bottom-right') {
        const bodyHost = doc.body || doc.documentElement;
        if (!bodyHost) return null;
        return {
          mode: 'corner',
          position: pos,
          parent: bodyHost,
          beforeNode: null,
          header: null,
          conversationView: activeConvView
        };
      }

      let header = null;
      const convViews = listVisibleConversationViews();
      if (convViews.length > 1 && activeConvView) {
        header = findHeaderForConversationView(activeConvView);
      }
      if (!header && typeof options.getHeaderElement === 'function') {
        try { header = options.getHeaderElement(); } catch { header = null; }
      }
      if (!header || !header.isConnected) {
        header = findHeaderForConversationView(activeConvView)
          || doc.querySelector('[class*="@container/titlebar"], [data-testid="conversation-header"], .conv-header');
      }
      if (!header || !header.isConnected) return null;

      if (pos === 'top-left') {
        const statusPillHost = header.querySelector?.('#ag-session-status-pill-host')
          || doc.getElementById?.('ag-session-status-pill-host');
        if (statusPillHost && statusPillHost.isConnected && statusPillHost.parentElement && header.contains?.(statusPillHost)) {
          return {
            mode: 'header',
            position: pos,
            parent: statusPillHost.parentElement,
            beforeNode: statusPillHost.nextElementSibling === topbarShareBtn
              ? topbarShareBtn.nextElementSibling
              : statusPillHost.nextElementSibling,
            header
          };
        }
        const segs = Array.from(header.querySelectorAll?.('[data-testid="breadcrumb-segment"]') || [])
          .filter((n) => n && n.isConnected && n.parentElement);
        if (segs.length > 0) {
          const lastSeg = segs[segs.length - 1];
          return {
            mode: 'header',
            position: pos,
            parent: lastSeg.parentElement,
            beforeNode: lastSeg.nextElementSibling === topbarShareBtn
              ? topbarShareBtn.nextElementSibling
              : lastSeg.nextElementSibling,
            header
          };
        }
        const titleNode = header.querySelector?.('[data-testid*="title" i], .conv-title, h1, h2');
        if (titleNode && titleNode.isConnected && titleNode.parentElement) {
          return {
            mode: 'header',
            position: pos,
            parent: titleNode.parentElement,
            beforeNode: titleNode.nextElementSibling === topbarShareBtn
              ? topbarShareBtn.nextElementSibling
              : titleNode.nextElementSibling,
            header
          };
        }
        const leftGroup = header.firstElementChild || header;
        return { mode: 'header', position: pos, parent: leftGroup, beforeNode: null, header };
      }

      const moreBtn = header.querySelector?.('[data-testid="titlebar-more-actions"]');
      if (moreBtn && moreBtn.isConnected && moreBtn.parentElement) {
        return { mode: 'header', position: pos, parent: moreBtn.parentElement, beforeNode: moreBtn, header };
      }
      const rightGroup = header.querySelector?.('[data-testid="pane-titlebar-toolbar"]')
        || header.querySelector?.(':scope > div.shrink-0')
        || header.lastElementChild
        || header;
      const btns = Array.from(rightGroup?.querySelectorAll?.('button, a, [role="button"]') || []);
      const openIdeBtn = btns.find((b) => {
        if (!b || b.getAttribute?.('data-ag-ws-owned') === 'true') return false;
        const txt = String(b.textContent || '').trim();
        return txt === 'Open IDE' || txt === '打开 IDE' || txt === 'Install IDE' || txt === '安装 IDE'
          || txt.includes('Open IDE') || txt.includes('打开 IDE');
      });
      if (openIdeBtn && openIdeBtn.parentElement) {
        const prev = openIdeBtn.previousElementSibling;
        if (prev && prev.tagName === 'BUTTON' && prev.getAttribute?.('data-ag-ws-owned') !== 'true') {
          return { mode: 'header', position: pos, parent: prev.parentElement, beforeNode: prev, header };
        }
        return { mode: 'header', position: pos, parent: openIdeBtn.parentElement, beforeNode: openIdeBtn, header };
      }
      return null;
    }

    function applyCornerCoordinates(btn, pos, anchorConvEl = null) {
      if (!btn || !btn.style) return;
      if (pos !== 'bottom-left' && pos !== 'bottom-right') {
        btn.style.left = '';
        btn.style.right = '';
        btn.style.top = '';
        btn.style.bottom = '';
        lastCornerRectSig = '';
        return;
      }
      if (isWindowMinimizedOrHidden(doc, win)) {
        deferredCornerRelayout = true;
        return;
      }
      const vw = Number(win?.innerWidth || 0) || 1280;
      const vh = Number(win?.innerHeight || 0) || 800;
      let convEl = (anchorConvEl && anchorConvEl.isConnected !== false)
        ? anchorConvEl
        : resolveActiveConversationView();
      if (!convEl || !convEl.isConnected) {
        convEl = doc?.querySelector?.('[data-testid="conversation-view"]') || null;
      }
      let leftPx = 16;
      let rightPx = 16;
      let bottomPx = 14;
      if (convEl && typeof convEl.getBoundingClientRect === 'function') {
        try {
          const r = convEl.getBoundingClientRect();
          if (r && r.width > 40 && r.height > 40) {
            leftPx = Math.max(10, Math.round(r.left + 14));
            rightPx = Math.max(10, Math.round((vw - r.right) + 14));
            bottomPx = Math.max(12, Math.round((vh - r.bottom) + 14));
          }
        } catch { }
      }
      if (pos === 'bottom-right' && typeof options.getRadialOrbRect === 'function') {
        try {
          const orbRect = options.getRadialOrbRect();
          if (orbRect && orbRect.width > 0 && orbRect.height > 0) {
            const btnCenterY = vh - bottomPx - 15;
            const orbCenterY = (orbRect.top + orbRect.bottom) / 2;
            const orbRightEdgeDist = vw - orbRect.left;
            if (Math.abs(btnCenterY - orbCenterY) < 48 && orbRightEdgeDist >= rightPx - 12 && orbRightEdgeDist < rightPx + 96) {
              rightPx = Math.max(rightPx, Math.round(orbRightEdgeDist + 10));
            }
          }
        } catch { }
      }
      const rectSig = `${pos}|${leftPx}|${rightPx}|${bottomPx}`;
      if (rectSig === lastCornerRectSig) return;
      lastCornerRectSig = rectSig;
      btn.style.top = 'auto';
      btn.style.bottom = `${bottomPx}px`;
      if (pos === 'bottom-left') {
        btn.style.left = `${leftPx}px`;
        btn.style.right = 'auto';
      } else {
        btn.style.right = `${rightPx}px`;
        btn.style.left = 'auto';
      }
    }

    function getReactFiberFromNode(node) {
      if (!node || typeof node !== 'object') return null;
      try {
        const keys = Object.keys(node);
        for (let i = 0; i < keys.length; i += 1) {
          const k = keys[i];
          if (k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$')) {
            return node[k] || null;
          }
        }
      } catch { }
      return null;
    }

    function readStepIndexFromObject(step) {
      if (!step || typeof step !== 'object') return -1;
      const raw = step.metadata?.sourceTrajectoryStepInfo?.stepIndex
        ?? step.metadata?.index
        ?? step.stepIndex
        ?? step.step_index;
      const num = Number(raw);
      return Number.isInteger(num) && num >= 0 ? num : -1;
    }

    function isUserStepLike(step) {
      if (!step || typeof step !== 'object') return false;
      if (step.step?.case === 'userInput') return true;
      if (step.userInput && typeof step.userInput === 'object') return true;
      const rawType = String(step.type || '').trim().toUpperCase();
      return rawType === 'USER_INPUT' || rawType === 'CORTEX_STEP_TYPE_USER_INPUT';
    }

    function resolvePaneSessionIdForContainer(container, sampleTb, fallbackSid) {
      if (typeof options.resolvePaneSessionId === 'function') {
        try {
          const resolved = String(options.resolvePaneSessionId(sampleTb || container, container) || '').trim();
          if (resolved) return resolved;
        } catch { }
      }
      const probeNodes = [sampleTb, container].filter(Boolean);
      for (const node of probeNodes) {
        let hops = 0;
        for (let f = getReactFiberFromNode(node); f && hops < 240; f = f.return, hops += 1) {
          const provider = f.tag === 10 ? f.memoizedProps?.value?.cascadeContext?.state?.agentStateProvider : null;
          if (provider && typeof provider === 'object') {
            try {
              const snap = typeof provider.getState === 'function' ? provider.getState() : provider.state;
              const cid = String(snap?.conversationId || snap?.cascadeId || '').trim();
              if (cid) return cid;
            } catch { }
          }
        }
      }
      const attrNames = ['data-cascade-id', 'data-conversation-id', 'data-session-id'];
      for (const node of probeNodes) {
        for (const attr of attrNames) {
          const direct = String(node.getAttribute?.(attr) || '').trim();
          if (direct) return direct;
        }
        const host = node.closest?.('[data-cascade-id], [data-conversation-id], [data-session-id]');
        if (host) {
          for (const attr of attrNames) {
            const val = String(host.getAttribute?.(attr) || '').trim();
            if (val) return val;
          }
        }
      }
      return String(fallbackSid || '').trim();
    }

    function inspectTurnMetadata(tb, indexInPane, totalVisibleInPane, container, paneVirtualized) {
      let explicitTurnOrder = 0;
      let isLast = null;
      let firstStepIdx = -1;
      let lastStepIdx = -1;
      let virtualDataIndex = -1;
      let allTrajectorySteps = null;

      const turnAttrHost = tb.closest?.('[data-turn-number], [data-turn-order], [data-turn-index]') || tb;
      const rawTurnNum = turnAttrHost?.getAttribute?.('data-turn-number') || turnAttrHost?.getAttribute?.('data-turn-order');
      if (rawTurnNum !== null && rawTurnNum !== undefined && rawTurnNum !== '') {
        const parsed = Number(rawTurnNum);
        if (Number.isInteger(parsed) && parsed > 0) explicitTurnOrder = parsed;
      }
      if (!explicitTurnOrder) {
        const rawTurnIdx = turnAttrHost?.getAttribute?.('data-turn-index');
        if (rawTurnIdx !== null && rawTurnIdx !== undefined && rawTurnIdx !== '') {
          const parsed = Number(rawTurnIdx);
          if (Number.isInteger(parsed) && parsed >= 0) explicitTurnOrder = parsed + 1;
        }
      }

      const virtualItemHost = tb.closest?.('[data-index]');
      if (virtualItemHost) {
        const rawDataIdx = virtualItemHost.getAttribute?.('data-index');
        if (rawDataIdx !== null && rawDataIdx !== undefined && rawDataIdx !== '') {
          const parsed = Number(rawDataIdx);
          if (Number.isInteger(parsed) && parsed >= 0) virtualDataIndex = parsed;
        }
      }

      let hops = 0;
      for (let f = getReactFiberFromNode(tb); f && hops < 240; f = f.return, hops += 1) {
        const props = f.memoizedProps;
        if (props && typeof props === 'object') {
          if (!explicitTurnOrder) {
            const pTurnNum = Number(props.turnNumber);
            if (Number.isInteger(pTurnNum) && pTurnNum > 0) {
              explicitTurnOrder = pTurnNum;
            } else {
              const pTurnIdx = Number(props.turnIndex);
              if (Number.isInteger(pTurnIdx) && pTurnIdx >= 0) {
                explicitTurnOrder = pTurnIdx + 1;
              }
            }
          }
          if (isLast === null && typeof props.isLatest === 'boolean') {
            isLast = props.isLatest;
          }
          if (firstStepIdx < 0 && Array.isArray(props.steps) && props.steps.length > 0) {
            for (let s = 0; s < props.steps.length; s += 1) {
              const idx = readStepIndexFromObject(props.steps[s]);
              if (idx >= 0) {
                if (firstStepIdx < 0 || idx < firstStepIdx) firstStepIdx = idx;
                if (idx > lastStepIdx) lastStepIdx = idx;
              }
            }
          }
          if (!allTrajectorySteps && f.tag === 10 && props.value?.cascadeContext?.state?.agentStateProvider) {
            try {
              const provider = props.value.cascadeContext.state.agentStateProvider;
              const snap = typeof provider.getState === 'function' ? provider.getState() : provider.state;
              const candidateSteps = snap?.trajectory?.steps || snap?.steps;
              if (Array.isArray(candidateSteps) && candidateSteps.length > 0) {
                allTrajectorySteps = candidateSteps;
              }
            } catch { }
          }
        }
      }

      if (!explicitTurnOrder && allTrajectorySteps && lastStepIdx >= 0) {
        let userTurnsUpToStep = 0;
        for (let s = 0; s < allTrajectorySteps.length; s += 1) {
          const st = allTrajectorySteps[s];
          const stIdx = readStepIndexFromObject(st);
          const effIdx = stIdx >= 0 ? stIdx : s;
          if (effIdx > lastStepIdx) break;
          if (isUserStepLike(st)) userTurnsUpToStep += 1;
        }
        if (userTurnsUpToStep > 0) explicitTurnOrder = userTurnsUpToStep;
      }

      const resolvedIsLast = isLast !== null ? isLast : (indexInPane === totalVisibleInPane - 1);
      if (explicitTurnOrder > 0) {
        return { turnOrder: explicitTurnOrder, reliable: true, isLast: resolvedIsLast, firstStepIdx, virtualDataIndex };
      }

      const containerTotalTurns = Number(container?.getAttribute?.('data-total-turns') || 0);
      const hasVirtualHint = Boolean(
        paneVirtualized
        || (Number.isFinite(containerTotalTurns) && containerTotalTurns > totalVisibleInPane)
        || (virtualDataIndex > indexInPane)
        || (indexInPane === 0 && firstStepIdx > 2)
      );
      if (hasVirtualHint) {
        return { turnOrder: 0, reliable: false, isLast: resolvedIsLast, firstStepIdx, virtualDataIndex };
      }
      return { turnOrder: indexInPane + 1, reliable: true, isLast: resolvedIsLast, firstStepIdx, virtualDataIndex };
    }

    function filterValidTurnToolbars(list) {
      return Array.from(list || []).filter((tb) => tb && tb.isConnected !== false && !isExcludedToolbarNode(tb));
    }

    function detectVirtualizedContainer(container, tbs) {
      if (!container) return false;
      if (container.getAttribute?.('data-virtualized') === 'true') return true;
      const totalTurnsAttr = Number(container.getAttribute?.('data-total-turns') || 0);
      if (Number.isFinite(totalTurnsAttr) && totalTurnsAttr > tbs.length) return true;
      if (tbs.length > 0) {
        const firstTb = tbs[0];
        const vHost = firstTb.closest?.('[data-index]');
        const firstDataIdx = vHost ? Number(vHost.getAttribute?.('data-index')) : NaN;
        if (Number.isInteger(firstDataIdx) && firstDataIdx > 0) return true;
        let hops = 0;
        for (let f = getReactFiberFromNode(firstTb); f && hops < 240; f = f.return, hops += 1) {
          const steps = f.memoizedProps?.steps;
          if (Array.isArray(steps) && steps.length > 0) {
            let minIdx = -1;
            for (let s = 0; s < steps.length; s += 1) {
              const idx = readStepIndexFromObject(steps[s]);
              if (idx >= 0 && (minIdx < 0 || idx < minIdx)) minIdx = idx;
            }
            if (minIdx > 2) return true;
            break;
          }
        }
      }
      return false;
    }

    function syncTurnShareButtons(copy, activeSid) {
      if (!doc || typeof doc.querySelectorAll !== 'function') return 0;
      const convViews = Array.from(doc.querySelectorAll('[data-testid="conversation-view"]') || [])
        .filter((v) => v && v.isConnected !== false && !isExcludedToolbarNode(v));
      const { paneIds } = readFocusedQueryInfo();
      const isMultiPane = convViews.length > 1 || paneIds.length > 1;
      const groups = [];
      const seenTbs = new Set();

      for (let g = 0; g < convViews.length; g += 1) {
        const view = convViews[g];
        const viewTbs = filterValidTurnToolbars(view.querySelectorAll?.('[data-testid="cascade-system-message-toolbar"]'))
          .filter((tb) => {
            if (seenTbs.has(tb)) return false;
            seenTbs.add(tb);
            return true;
          });
        if (viewTbs.length > 0) {
          groups.push({ container: view, slotIndex: g, tbs: viewTbs });
        }
      }

      const orphanTbs = filterValidTurnToolbars(doc.querySelectorAll('[data-testid="cascade-system-message-toolbar"]'))
        .filter((tb) => !seenTbs.has(tb));
      if (orphanTbs.length > 0) {
        groups.push({ container: null, slotIndex: -1, tbs: orphanTbs });
      }

      if (groups.length === 0) return 0;

      ensureHostShareStyles();
      let mountedCount = 0;

      for (let g = 0; g < groups.length; g += 1) {
        const { container, slotIndex, tbs } = groups[g];
        const totalVisible = tbs.length;
        let paneOwnSid = resolvePaneSessionIdForContainer(container, tbs[0], '');
        if ((!paneOwnSid || paneOwnSid === '_new' || paneOwnSid === 'default') && container) {
          const paneHost = container.closest?.('[data-pane-id]') || null;
          const paneAttrId = String(container.getAttribute?.('data-pane-id') || paneHost?.getAttribute?.('data-pane-id') || '').trim();
          if (paneAttrId && paneAttrId !== '_new' && paneAttrId !== 'default') {
            paneOwnSid = paneAttrId;
          } else if (slotIndex >= 0 && slotIndex < paneIds.length) {
            const bySlot = String(paneIds[slotIndex] || '').trim();
            if (bySlot && bySlot !== '_new' && bySlot !== 'default') {
              paneOwnSid = bySlot;
            }
          }
        }
        const paneVirtualized = detectVirtualizedContainer(container, tbs);

        for (let i = 0; i < totalVisible; i += 1) {
          const tb = tbs[i];
          const ownTbSid = resolvePaneSessionIdForContainer(container, tb, paneOwnSid);
          const hasResolvedOwnSid = Boolean(ownTbSid && ownTbSid !== '_new' && ownTbSid !== 'default');
          if (!container && isMultiPane && !hasResolvedOwnSid) {
            const staleBtn = tb.querySelector?.(`[${TURN_SHARE_BTN_ATTR}="true"]`) || null;
            if (staleBtn) staleBtn.remove?.();
            continue;
          }
          const resolvedSid = hasResolvedOwnSid ? ownTbSid : (isMultiPane ? '' : String(activeSid || '').trim());
          if (isMultiPane && !resolvedSid) {
            const staleBtn = tb.querySelector?.(`[${TURN_SHARE_BTN_ATTR}="true"]`) || null;
            if (staleBtn) staleBtn.remove?.();
            continue;
          }
          const row = tb.firstElementChild || tb;
          const copyBtn = row.querySelector?.(
            'button[data-agy-original-aria-label="Copy"], button[data-agy-original-aria-label="Copied"], button[aria-label="Copy"], button[aria-label="Copied"], button[aria-label="复制"], button[aria-label="已复制"], button[aria-label="複製"], button.agy-button-icon:not([data-ag-turn-ctx-btn]):not([data-ag-turn-more-btn]):not([data-ag-turn-share-btn])'
          ) || null;
          const btnContainer = (copyBtn && copyBtn.parentElement && row.contains?.(copyBtn.parentElement)) ? copyBtn.parentElement : row;
          if (!btnContainer) continue;

          let btn = tb.querySelector?.(`[${TURN_SHARE_BTN_ATTR}="true"]`) || null;
          const inheritHostClass = Boolean(copyBtn && copyBtn.className);
          const expectedClassName = inheritHostClass
            ? `${copyBtn.className} ag-cm-turn-share-btn`
            : 'ag-cm-turn-share-btn';
          if (!btn) {
            btn = doc.createElement('button');
            btn.type = 'button';
            btn.setAttribute(TURN_SHARE_BTN_ATTR, 'true');
            btn.setAttribute('data-ag-ws-owned', 'true');
            btn.setAttribute('data-testid', 'ag-turn-share-session');
            btn.className = expectedClassName;
            if (inheritHostClass) btn.setAttribute('data-ag-inherit-host-btn', 'true');
            btn.innerHTML = SHARE_ICON_SVG;
            btnContainer.appendChild?.(btn);
          } else {
            if (btn.className !== expectedClassName) btn.className = expectedClassName;
            if (inheritHostClass) {
              if (btn.getAttribute('data-ag-inherit-host-btn') !== 'true') {
                btn.setAttribute('data-ag-inherit-host-btn', 'true');
              }
            } else if (btn.getAttribute('data-ag-inherit-host-btn')) {
              btn.removeAttribute('data-ag-inherit-host-btn');
            }
          }
          const turnMeta = inspectTurnMetadata(tb, i, totalVisible, container, paneVirtualized);
          if (turnMeta.reliable && turnMeta.turnOrder > 0) {
            btn.setAttribute('data-ag-turn-order', String(turnMeta.turnOrder));
            btn.setAttribute('data-ag-turn-order-reliable', 'true');
          } else {
            btn.removeAttribute('data-ag-turn-order');
            btn.setAttribute('data-ag-turn-order-reliable', 'false');
          }
          btn.setAttribute('data-ag-turn-is-last', turnMeta.isLast ? 'true' : 'false');
          btn.setAttribute('data-ag-turn-session-id', resolvedSid || '');
          const tip = turnMeta.isLast ? copy.shareBtnTitle : copy.turnShareTitle;
          if (btn.getAttribute('aria-label') !== tip) {
            btn.setAttribute('aria-label', tip);
            btn.title = tip;
          }
          mountedCount += 1;
        }
      }
      return mountedCount;
    }

    function formatToolbarEdgeState(tb) {
      if (!tb) return '0:0';
      const explicitOrder = String(
        tb.getAttribute?.('data-turn-number')
        || tb.getAttribute?.('data-turn-order')
        || tb.getAttribute?.('data-turn-index')
        || tb.closest?.('[data-index]')?.getAttribute?.('data-index')
        || tb.id
        || ''
      ).trim();
      const tbKey = explicitOrder ? `${getNodeIdentity(tb)}#${explicitOrder}` : getNodeIdentity(tb);
      const mounted = tb.querySelector?.(`[${TURN_SHARE_BTN_ATTR}="true"]`) ? '1' : '0';
      return `${tbKey}:${mounted}`;
    }

    function inspectToolbarSyncState(activeConvView) {
      if (!doc || typeof doc.querySelectorAll !== 'function') {
        return { token: '0:0:0:0:0:0:0:0:', unmountedCount: 0 };
      }
      const allTbs = filterValidTurnToolbars(doc.querySelectorAll('[data-testid="cascade-system-message-toolbar"]'));
      const visibleViews = listVisibleConversationViews().filter((v) => !isExcludedToolbarNode(v));
      const { paneIds } = readFocusedQueryInfo();
      const isMultiPane = visibleViews.length > 1 || paneIds.length > 1;
      const seenInViews = new Set();
      const viewParts = [];
      let unmountedCount = 0;

      for (let g = 0; g < visibleViews.length; g += 1) {
        const view = visibleViews[g];
        const viewTbs = filterValidTurnToolbars(view.querySelectorAll?.('[data-testid="cascade-system-message-toolbar"]'))
          .filter((tb) => {
            if (seenInViews.has(tb)) return false;
            seenInViews.add(tb);
            return true;
          });
        for (let i = 0; i < viewTbs.length; i += 1) {
          if (!viewTbs[i].querySelector?.(`[${TURN_SHARE_BTN_ATTR}="true"]`)) {
            unmountedCount += 1;
          }
        }
        const headTb = viewTbs.length > 0 ? viewTbs[0] : null;
        const tailTb = viewTbs.length > 0 ? viewTbs[viewTbs.length - 1] : null;
        viewParts.push(`${getNodeIdentity(view)}#${viewTbs.length}#${formatToolbarEdgeState(headTb)}#${formatToolbarEdgeState(tailTb)}`);
      }

      for (let i = 0; i < allTbs.length; i += 1) {
        const tb = allTbs[i];
        if (seenInViews.has(tb)) continue;
        if (!tb.querySelector?.(`[${TURN_SHARE_BTN_ATTR}="true"]`)) {
          if (!isMultiPane || Boolean(resolvePaneSessionIdForContainer(null, tb, ''))) {
            unmountedCount += 1;
          }
        }
      }

      const scopedTbs = (activeConvView && typeof activeConvView.querySelectorAll === 'function')
        ? filterValidTurnToolbars(activeConvView.querySelectorAll('[data-testid="cascade-system-message-toolbar"]'))
        : allTbs;
      const effectiveTbs = scopedTbs.length > 0 ? scopedTbs : allTbs;
      const headActiveTb = effectiveTbs.length > 0 ? effectiveTbs[0] : null;
      const tailActiveTb = effectiveTbs.length > 0 ? effectiveTbs[effectiveTbs.length - 1] : null;
      const token = `${getNodeIdentity(activeConvView)}:${allTbs.length}:${effectiveTbs.length}:${unmountedCount}:${formatToolbarEdgeState(headActiveTb)}:${formatToolbarEdgeState(tailActiveTb)}:${viewParts.join(';')}`;
      return { token, unmountedCount };
    }

    function computeToolbarSyncToken(activeConvView) {
      return inspectToolbarSyncState(activeConvView).token;
    }

    function syncShareEntrypoints(syncOpts = {}) {
      if (!started || !doc) return { topbarMounted: false, turnButtonsMounted: 0 };
      const sid = String(typeof options.getActiveSessionId === 'function' ? (options.getActiveSessionId() || '') : '').trim();
      const convActive = typeof options.isConversationActive === 'function'
        ? Boolean(options.isConversationActive())
        : Boolean(sid && sid !== 'default');
      if (!convActive || !sid || sid === 'default') {
        lastShareSyncSig = '';
        lastShareAnchorParent = null;
        lastShareAnchorBefore = null;
        lastCornerRectSig = '';
        removeTopbarShareButton();
        removeAllTurnShareButtons();
        return { topbarMounted: false, turnButtonsMounted: 0 };
      }

      const langNow = resolveLangNow();
      const themeNow = resolveThemeNow();
      const prefsNow = resolveSharePrefsNow();
      const posNow = prefsNow.position;
      const showLabelNow = Boolean(prefsNow.showLabel);
      if (posNow === 'off') {
        lastShareSyncSig = `${sid}|${langNow}|${themeNow}|off|0`;
        lastShareAnchorParent = null;
        lastShareAnchorBefore = null;
        lastCornerRectSig = '';
        removeTopbarShareButton();
        removeAllTurnShareButtons();
        return { topbarMounted: false, turnButtonsMounted: 0 };
      }
      const activeConvView = resolveActiveConversationView(sid);
      const paneCtx = resolveFocusedPaneContext(activeConvView, sid);
      const effectiveSid = paneCtx.sessionId || sid;
      const baseSyncSig = `${sid}|${effectiveSid}|${paneCtx.slotKey}|${langNow}|${themeNow}|${posNow}|${showLabelNow ? '1' : '0'}`;
      const preSyncToolbarState = inspectToolbarSyncState(activeConvView);
      const syncSig = `${baseSyncSig}|${preSyncToolbarState.token}`;
      const nowMs = Date.now();
      if (
        !syncOpts?.force
        && preSyncToolbarState.unmountedCount === 0
        && posNow !== 'bottom-left'
        && posNow !== 'bottom-right'
        && topbarShareBtn?.isConnected
        && lastShareSyncSig === syncSig
        && lastShareAnchorParent?.isConnected
        && topbarShareBtn.parentElement === lastShareAnchorParent
        && (!lastShareAnchorBefore || topbarShareBtn.nextElementSibling === lastShareAnchorBefore)
        && (nowMs - lastShareTurnSyncAt) < 400
      ) {
        return { topbarMounted: true, turnButtonsMounted: -1, skipped: true };
      }

      const copy = getExportCopy(langNow);
      let topbarMounted = false;
      const anchor = findShareMountAnchor(posNow, effectiveSid, activeConvView);
      if (anchor && anchor.parent) {
        ensureHostShareStyles();
        if (!topbarShareBtn || !topbarShareBtn.isConnected) {
          const existing = doc.getElementById?.(TOPBAR_SHARE_BTN_ID);
          if (existing) existing.remove?.();
          const btn = doc.createElement('button');
          btn.id = TOPBAR_SHARE_BTN_ID;
          btn.type = 'button';
          btn.setAttribute('data-testid', 'ag-topbar-share-session');
          btn.setAttribute('data-ag-session-share-btn', 'true');
          btn.setAttribute('data-ag-ws-owned', 'true');
          btn.innerHTML = `${SHARE_ICON_SVG}<span class="ag-topbar-share-label"></span>`;
          btn.addEventListener('click', (ev) => {
            ev.preventDefault?.();
            ev.stopPropagation?.();
            const btnSid = String(btn.getAttribute?.('data-ag-share-session-id') || '').trim();
            openExportModal({
              triggerElement: btn,
              ...(btnSid ? { sessionId: btnSid } : {})
            });
          });
          topbarShareBtn = btn;
        }
        if (topbarShareBtn.getAttribute('data-ag-share-pos') !== posNow) {
          topbarShareBtn.setAttribute('data-ag-share-pos', posNow);
        }
        if (topbarShareBtn.getAttribute('data-ag-share-session-id') !== effectiveSid) {
          topbarShareBtn.setAttribute('data-ag-share-session-id', effectiveSid);
        }
        if (topbarShareBtn.getAttribute('data-ag-share-pane-slot') !== paneCtx.slotKey) {
          topbarShareBtn.setAttribute('data-ag-share-pane-slot', paneCtx.slotKey);
        }
        const labelFlag = showLabelNow ? 'true' : 'false';
        if (topbarShareBtn.getAttribute('data-show-label') !== labelFlag) {
          topbarShareBtn.setAttribute('data-show-label', labelFlag);
        }
        if (topbarShareBtn.getAttribute('data-theme') !== themeNow) {
          topbarShareBtn.setAttribute('data-theme', themeNow);
        }
        const labelEl = topbarShareBtn.querySelector?.('.ag-topbar-share-label');
        if (labelEl && labelEl.textContent !== copy.shareBtnLabel) {
          labelEl.textContent = copy.shareBtnLabel;
        }
        if (topbarShareBtn.getAttribute('aria-label') !== copy.shareBtnTitle) {
          topbarShareBtn.setAttribute('aria-label', copy.shareBtnTitle);
          topbarShareBtn.title = copy.shareBtnTitle;
        }
        if (topbarShareBtn.parentElement !== anchor.parent || topbarShareBtn.nextElementSibling !== anchor.beforeNode) {
          try {
            if (anchor.beforeNode && anchor.beforeNode.parentElement === anchor.parent) {
              anchor.parent.insertBefore(topbarShareBtn, anchor.beforeNode);
            } else {
              anchor.parent.appendChild(topbarShareBtn);
            }
          } catch { }
        }
        applyCornerCoordinates(topbarShareBtn, posNow, anchor.conversationView || activeConvView);
        topbarMounted = Boolean(topbarShareBtn && topbarShareBtn.isConnected);
        lastShareAnchorParent = anchor.parent;
        lastShareAnchorBefore = anchor.beforeNode || null;
      } else {
        lastShareAnchorParent = null;
        lastShareAnchorBefore = null;
        lastCornerRectSig = '';
        removeTopbarShareButton();
      }

      const turnButtonsMounted = syncTurnShareButtons(copy, effectiveSid);
      lastShareSyncSig = `${baseSyncSig}|${computeToolbarSyncToken(activeConvView)}`;
      lastShareTurnSyncAt = nowMs;
      return { topbarMounted, turnButtonsMounted };
    }

    function bindTurnShareDelegation() {
      if (turnClickBound || !doc || typeof doc.addEventListener !== 'function') return;
      turnClickBound = true;
      turnClickHandler = (ev) => {
        if (!started) return;
        const btn = ev.target?.closest?.(`[${TURN_SHARE_BTN_ATTR}="true"]`);
        if (!btn) return;
        ev.preventDefault?.();
        ev.stopPropagation?.();
        const sid = String(btn.getAttribute?.('data-ag-turn-session-id') || '').trim();
        const isLast = btn.getAttribute?.('data-ag-turn-is-last') === 'true';
        const orderReliable = btn.getAttribute?.('data-ag-turn-order-reliable') !== 'false';
        const turnOrder = Number(btn.getAttribute?.('data-ag-turn-order') || 0);
        openExportModal({
          triggerElement: btn,
          ...(sid ? { sessionId: sid } : {}),
          ...(!isLast && orderReliable && Number.isFinite(turnOrder) && turnOrder > 0 ? { initialMaxTurn: turnOrder } : {})
        });
      };
      doc.addEventListener('click', turnClickHandler, true);
    }

    function getModalFocusableElements(container) {
      if (!container || typeof container.querySelectorAll !== 'function') return [];
      const selector = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';
      const nodes = Array.from(container.querySelectorAll(selector) || []);
      return nodes.filter((el) => {
        if (!el || el.disabled === true || el.hidden === true) return false;
        if (el.getAttribute?.('aria-hidden') === 'true') return false;
        if (typeof el.closest === 'function' && el.closest('[hidden]')) return false;
        if (win && typeof win.getComputedStyle === 'function') {
          try {
            const cs = win.getComputedStyle(el);
            if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) return false;
          } catch { }
        }
        return true;
      });
    }

    function closeModal(closeOpts = {}) {
      modalGeneration += 1;
      if (keydownHandler && doc) {
        try { doc.removeEventListener('keydown', keydownHandler, true); } catch { }
        keydownHandler = null;
      }
      if (modalHost) {
        try { modalHost.remove(); } catch { }
        modalHost = null;
      }
      if (closeOpts?.restoreFocus !== false) {
        const target = modalReturnFocusEl;
        modalReturnFocusEl = null;
        if (target && target.isConnected !== false && typeof target.focus === 'function') {
          try { target.focus({ preventScroll: true }); } catch { try { target.focus(); } catch { } }
        }
      }
    }

    function openExportModal(params = {}) {
      if (!doc) return { ok: false, error: 'DOM unavailable' };
      if (!started) start();
      const explicitTrigger = params?.triggerElement || null;
      const activeBeforeOpen = doc.activeElement && doc.activeElement !== doc.body && doc.activeElement !== doc.documentElement && doc.activeElement !== modalHost
        ? doc.activeElement
        : null;
      if (explicitTrigger) {
        modalReturnFocusEl = explicitTrigger;
      } else if (!modalHost) {
        modalReturnFocusEl = activeBeforeOpen;
      }
      closeModal({ restoreFocus: false });
      let activeModalGen = ++modalGeneration;

      const lang = resolveLangNow();
      const theme = resolveThemeNow();
      const copy = getExportCopy(lang);
      const fallbackSid = String(typeof options.getActiveSessionId === 'function' ? (options.getActiveSessionId() || '') : '').trim();
      const fallbackTitle = String(typeof options.getActiveSessionTitle === 'function' ? (options.getActiveSessionTitle() || '') : '').trim();
      const explicitSessionId = String(params.sessionId || '').trim();
      const activeConvForModal = !explicitSessionId ? resolveActiveConversationView(fallbackSid) : null;
      const activePaneCtxForModal = activeConvForModal ? resolveFocusedPaneContext(activeConvForModal, fallbackSid) : null;
      const sessionId = String(explicitSessionId || activePaneCtxForModal?.sessionId || fallbackSid || '').trim();
      const explicitTitle = String(params.sessionTitle || '').trim();
      const hasLockedTitle = Boolean(explicitTitle);
      const isSameAsActiveSession = Boolean(
        sessionId
        && fallbackSid
        && sessionId.toLowerCase() === fallbackSid.toLowerCase()
      );
      let resolvedSessionTitle = hasLockedTitle
        ? explicitTitle
        : (isSameAsActiveSession ? fallbackTitle : '');
      const metaDefaultFilenames = { pdf: '', md: '', html: '' };
      const initialFormatRaw = String(params.initialFormat || 'pdf').trim().toLowerCase();
      const initialFormat = (initialFormatRaw === 'md' || initialFormatRaw === 'html' || initialFormatRaw === 'pdf') ? initialFormatRaw : 'pdf';
      const initialMaxTurn = Number(params.initialMaxTurn || 0);
      const hasInitialCutoff = Number.isFinite(initialMaxTurn) && initialMaxTurn > 0;

      modalHost = doc.createElement('div');
      modalHost.id = 'ag-session-export-modal-host';
      modalHost.setAttribute('data-ag-ws-owned', 'true');
      modalHost.setAttribute('data-ag-plugin-i18n', 'true');
      modalHost.classList?.add?.('ag-i18n-skip-editor-instance');
      const currentAccent = applyAccentToHost(modalHost);
      const sr = modalHost.attachShadow ? modalHost.attachShadow({ mode: 'open' }) : modalHost;
      const style = doc.createElement('style');
      style.textContent = MODAL_CSS;
      sr.appendChild(style);

      const state = {
        format: initialFormat,
        rangeMode: hasInitialCutoff ? 'until' : 'all',
        maxTurn: hasInitialCutoff ? Math.floor(initialMaxTurn) : 1,
        totalTurns: 0,
        includeUser: true,
        includeAssistant: true,
        includeThinking: false,
        includeTools: false,
        includeBranding: true,
        fontSizePt: 11,
        lastSavedPath: '',
        busy: false
      };

      const backdrop = doc.createElement('div');
      backdrop.className = 'ag-se-backdrop';
      backdrop.setAttribute('data-testid', 'ag-export-modal-backdrop');
      backdrop.addEventListener('mousedown', (ev) => {
        if (ev.target === backdrop && !state.busy) closeModal();
      });

      const card = doc.createElement('div');
      card.className = 'ag-se-card';
      card.setAttribute('data-theme', theme);
      card.setAttribute('role', 'dialog');
      card.setAttribute('aria-modal', 'true');
      card.setAttribute('tabindex', '-1');
      card.setAttribute('data-testid', 'ag-export-modal');

      card.innerHTML = `
        <div class="ag-se-hdr">
          <div class="ag-se-hdr-left">
            <span class="ag-se-hdr-ico">${SHARE_ICON_SVG}</span>
            <div class="ag-se-hdr-text">
              <div class="ag-se-title">${escapeHtml(copy.modalTitle)}</div>
              <div class="ag-se-subtitle">${escapeHtml(copy.modalSubtitle)}</div>
            </div>
          </div>
          <button type="button" class="ag-se-close" id="ag-se-close" aria-label="${escapeHtml(copy.closeAria)}">✕</button>
        </div>
        <div class="ag-se-body">
          <div class="ag-se-session-box">
            <div class="ag-se-session-name" id="ag-se-sname"></div>
            <div class="ag-se-session-meta" id="ag-se-smeta">${escapeHtml(copy.loadingMeta)}</div>
          </div>
          <div>
            <div class="ag-se-field-label">${escapeHtml(copy.formatLabel)}</div>
            <div class="ag-se-format-list" role="radiogroup" aria-label="${escapeHtml(copy.formatLabel)}">
              <button type="button" class="ag-se-fmt-card" id="ag-se-fmt-pdf" data-fmt="pdf" role="radio" aria-checked="false">
                <span class="ag-se-fmt-ico">${PDF_ICON_SVG}</span>
                <span class="ag-se-fmt-main">
                  <span class="ag-se-fmt-head">
                    <span class="ag-se-fmt-name">${escapeHtml(copy.formatPdf)}</span>
                    <span class="ag-se-fmt-badge">${escapeHtml(copy.formatPdfBadge)}</span>
                  </span>
                  <div class="ag-se-fmt-desc">${escapeHtml(copy.formatPdfDesc)}</div>
                </span>
                <span class="ag-se-fmt-radio" aria-hidden="true"></span>
              </button>
              <button type="button" class="ag-se-fmt-card" id="ag-se-fmt-md" data-fmt="md" role="radio" aria-checked="false">
                <span class="ag-se-fmt-ico">${MD_ICON_SVG}</span>
                <span class="ag-se-fmt-main">
                  <span class="ag-se-fmt-head">
                    <span class="ag-se-fmt-name">${escapeHtml(copy.formatMd)}</span>
                    <span class="ag-se-fmt-badge">${escapeHtml(copy.formatMdBadge)}</span>
                  </span>
                  <div class="ag-se-fmt-desc">${escapeHtml(copy.formatMdDesc)}</div>
                </span>
                <span class="ag-se-fmt-radio" aria-hidden="true"></span>
              </button>
              <button type="button" class="ag-se-fmt-card" id="ag-se-fmt-html" data-fmt="html" role="radio" aria-checked="false">
                <span class="ag-se-fmt-ico">${HTML_ICON_SVG}</span>
                <span class="ag-se-fmt-main">
                  <span class="ag-se-fmt-head">
                    <span class="ag-se-fmt-name">${escapeHtml(copy.formatHtml)}</span>
                    <span class="ag-se-fmt-badge">${escapeHtml(copy.formatHtmlBadge)}</span>
                  </span>
                  <div class="ag-se-fmt-desc">${escapeHtml(copy.formatHtmlDesc)}</div>
                </span>
                <span class="ag-se-fmt-radio" aria-hidden="true"></span>
              </button>
            </div>
          </div>
          <div>
            <div class="ag-se-field-label">${escapeHtml(copy.rangeLabel)}</div>
            <div class="ag-se-range-row">
              <label class="ag-se-radio"><input type="radio" name="ag-se-range" value="all"${hasInitialCutoff ? '' : ' checked'}> ${escapeHtml(copy.rangeAll)}</label>
              <label class="ag-se-radio"><input type="radio" name="ag-se-range" value="until"${hasInitialCutoff ? ' checked' : ''}> ${escapeHtml(copy.rangeUntil)}</label>
              <input type="number" class="ag-se-num" id="ag-se-max-turn" min="1" value="${escapeHtml(state.maxTurn)}"${hasInitialCutoff ? '' : ' disabled'}>
              <span style="font-size:12px;opacity:.75">${escapeHtml(copy.turnUnit)}</span>
            </div>
          </div>
          <div>
            <div class="ag-se-field-label">${escapeHtml(copy.contentLabel)}</div>
            <div class="ag-se-checks">
              <label class="ag-se-chk"><input type="checkbox" id="ag-se-chk-user" checked> ${escapeHtml(copy.optUser)}</label>
              <label class="ag-se-chk"><input type="checkbox" id="ag-se-chk-asst" checked> ${escapeHtml(copy.optAssistant)}</label>
              <label class="ag-se-chk"><input type="checkbox" id="ag-se-chk-think"> ${escapeHtml(copy.optThinking)}</label>
              <label class="ag-se-chk"><input type="checkbox" id="ag-se-chk-tools"> ${escapeHtml(copy.optTools)}</label>
            </div>
          </div>
          <div class="ag-se-layout-box" id="ag-se-layout-box">
            <div class="ag-se-field-label" style="margin-bottom:0">${escapeHtml(copy.layoutSectionLabel)}</div>
            <div class="ag-se-role-grid">
              <label class="ag-se-mini-field">
                <span class="ag-se-mini-label">${escapeHtml(copy.userRoleLabel)}</span>
                <input type="text" class="ag-se-text-input" id="ag-se-user-label" maxlength="32" placeholder="${escapeHtml(copy.userRolePlaceholder)}">
              </label>
              <label class="ag-se-mini-field">
                <span class="ag-se-mini-label">${escapeHtml(copy.assistantRoleLabel)}</span>
                <input type="text" class="ag-se-text-input" id="ag-se-asst-label" maxlength="32" placeholder="${escapeHtml(copy.assistantRolePlaceholder)}">
              </label>
            </div>
            <div class="ag-se-mini-field">
              <span class="ag-se-mini-label">${escapeHtml(copy.fontSizeLabel)}</span>
              <div class="ag-se-slider-row">
                <input type="range" id="ag-se-font-size" min="9" max="14" step="0.5" value="11">
                <span class="ag-se-slider-val" id="ag-se-font-size-val">11pt</span>
              </div>
            </div>
          </div>
          <label class="ag-se-brand-row">
            <div class="ag-se-brand-text">
              <div class="ag-se-brand-title">${escapeHtml(copy.brandingTitle)}</div>
              <div class="ag-se-brand-desc">${escapeHtml(copy.brandingDesc)}</div>
            </div>
            <span class="ag-se-switch">
              <input type="checkbox" id="ag-se-chk-branding" checked>
              <span class="ag-se-switch-track"></span>
            </span>
          </label>
          <div class="ag-se-hint">${escapeHtml(copy.attachmentsHint)}</div>
          <div class="ag-se-status-wrap" id="ag-se-status-wrap" hidden>
            <span id="ag-se-status"></span>
            <div class="ag-se-status-actions">
              <button type="button" class="ag-se-reveal-btn ag-se-open-btn" id="ag-se-open" hidden>${OPEN_FILE_ICON_SVG}<span>${escapeHtml(copy.openFileBtn)}</span></button>
              <button type="button" class="ag-se-reveal-btn" id="ag-se-reveal" hidden>${FOLDER_ICON_SVG}<span>${escapeHtml(copy.revealFileBtn)}</span></button>
            </div>
          </div>
        </div>
        <div class="ag-se-ftr">
          <button type="button" class="ag-se-btn is-ghost" id="ag-se-copy-md" data-testid="ag-export-copy-md">${COPY_ICON_SVG}<span>${escapeHtml(copy.copyMdBtn)}</span></button>
          <div class="ag-se-ftr-right">
            <button type="button" class="ag-se-btn" id="ag-se-cancel">${escapeHtml(copy.cancelBtn)}</button>
            <button type="button" class="ag-se-btn is-primary" id="ag-se-submit" data-testid="ag-export-submit">${escapeHtml(copy.exportPdfBtn)}</button>
          </div>
        </div>
      `;

      backdrop.appendChild(card);
      sr.appendChild(backdrop);
      if (typeof ensureUiFeedbackStyles === 'function') {
        try { ensureUiFeedbackStyles(sr); } catch { }
      } else if (typeof globalThis?.enhanceRangeSliders === 'function') {
        try { globalThis.enhanceRangeSliders(sr); } catch { }
      }
      if (typeof enhanceRangeSliders === 'function') {
        try { enhanceRangeSliders(sr); } catch { }
      }
      (doc.body || doc.documentElement)?.appendChild?.(modalHost);

      const q = (id) => sr.querySelector(`#${id}`);
      const sNameEl = q('ag-se-sname');
      const sMetaEl = q('ag-se-smeta');
      const fmtPdfBtn = q('ag-se-fmt-pdf');
      const fmtMdBtn = q('ag-se-fmt-md');
      const fmtHtmlBtn = q('ag-se-fmt-html');
      const layoutBox = q('ag-se-layout-box');
      const userLabelInput = q('ag-se-user-label');
      const asstLabelInput = q('ag-se-asst-label');
      const fontSizeInput = q('ag-se-font-size');
      const fontSizeVal = q('ag-se-font-size-val');
      const chkBranding = q('ag-se-chk-branding');
      const maxTurnInput = q('ag-se-max-turn');
      const chkUser = q('ag-se-chk-user');
      const chkAsst = q('ag-se-chk-asst');
      const chkThink = q('ag-se-chk-think');
      const chkTools = q('ag-se-chk-tools');
      const statusWrap = q('ag-se-status-wrap');
      const statusEl = q('ag-se-status');
      const openBtn = q('ag-se-open');
      const revealBtn = q('ag-se-reveal');
      const copyMdBtn = q('ag-se-copy-md');
      const submitBtn = q('ag-se-submit');
      const cancelBtn = q('ag-se-cancel');
      const closeBtn = q('ag-se-close');

      sNameEl.textContent = resolvedSessionTitle || sessionId || copy.noSessionError;
      if (!sessionId) {
        sMetaEl.textContent = copy.noSessionError;
        submitBtn.disabled = true;
        copyMdBtn.disabled = true;
      }

      const setStatus = (text, tone = 'info', savedPath = '') => {
        if (!statusWrap || !statusEl) return;
        statusWrap.hidden = !text;
        statusEl.textContent = String(text || '');
        statusWrap.setAttribute('data-tone', tone);
        state.lastSavedPath = String(savedPath || '');
        if (openBtn) {
          openBtn.hidden = !(state.lastSavedPath && typeof options.onOpenFile === 'function');
        }
        if (revealBtn) {
          revealBtn.hidden = !(state.lastSavedPath && typeof options.onRevealFile === 'function');
        }
      };

      const formatCards = [
        { btn: fmtPdfBtn, key: 'pdf' },
        { btn: fmtMdBtn, key: 'md' },
        { btn: fmtHtmlBtn, key: 'html' }
      ];
      const formatListEl = sr.querySelector('.ag-se-format-list');

      const setFormat = (fmt, focusSelected = false) => {
        const next = (fmt === 'html' || fmt === 'md' || fmt === 'pdf') ? fmt : 'pdf';
        state.format = next;
        let selectedBtn = null;
        for (let idx = 0; idx < formatCards.length; idx += 1) {
          const { btn, key } = formatCards[idx];
          const active = next === key;
          btn?.classList?.toggle?.('is-active', active);
          btn?.setAttribute?.('aria-checked', active ? 'true' : 'false');
          btn?.setAttribute?.('tabindex', active ? '0' : '-1');
          if (active) selectedBtn = btn;
        }
        if (layoutBox) layoutBox.hidden = next === 'md';
        if (submitBtn) submitBtn.textContent = next === 'pdf' ? copy.exportPdfBtn : copy.exportBtn;
        if (focusSelected && selectedBtn && typeof selectedBtn.focus === 'function') {
          try { selectedBtn.focus({ preventScroll: true }); } catch { try { selectedBtn.focus(); } catch { } }
        }
      };
      setFormat(state.format);

      fmtPdfBtn.addEventListener('click', () => setFormat('pdf'));
      fmtMdBtn.addEventListener('click', () => setFormat('md'));
      fmtHtmlBtn.addEventListener('click', () => setFormat('html'));

      formatListEl?.addEventListener('keydown', (ev) => {
        if (!ev || ev.isComposing || ev.keyCode === 229) return;
        const key = ev.key;
        let delta = 0;
        if (key === 'ArrowRight' || key === 'ArrowDown') delta = 1;
        else if (key === 'ArrowLeft' || key === 'ArrowUp') delta = -1;
        else if (key === 'Home') {
          ev.preventDefault?.();
          ev.stopPropagation?.();
          setFormat(formatCards[0].key, true);
          return;
        } else if (key === 'End') {
          ev.preventDefault?.();
          ev.stopPropagation?.();
          setFormat(formatCards[formatCards.length - 1].key, true);
          return;
        } else {
          return;
        }
        ev.preventDefault?.();
        ev.stopPropagation?.();
        const curIdx = formatCards.findIndex((item) => item.key === state.format);
        const baseIdx = curIdx >= 0 ? curIdx : 0;
        const nextIdx = (baseIdx + delta + formatCards.length) % formatCards.length;
        setFormat(formatCards[nextIdx].key, true);
      });

      fontSizeInput.addEventListener('input', () => {
        const v = Number(fontSizeInput.value) || 11;
        state.fontSizePt = v;
        if (fontSizeVal) fontSizeVal.textContent = `${v}pt`;
      });

      for (const radio of Array.from(sr.querySelectorAll('input[name="ag-se-range"]'))) {
        radio.addEventListener('change', () => {
          state.rangeMode = radio.value === 'until' ? 'until' : 'all';
          maxTurnInput.disabled = state.rangeMode !== 'until';
        });
      }

      openBtn?.addEventListener('click', async () => {
        if (state.lastSavedPath && typeof options.onOpenFile === 'function') {
          const lower = state.lastSavedPath.trim().toLowerCase();
          const mode = (lower.endsWith('.html') || lower.endsWith('.htm')) ? 'browser_html' : 'default';
          const emitFeedback = (msg, tone = 'info') => {
            if (!msg || typeof options.onToast !== 'function') return;
            try { options.onToast(msg, tone); } catch { }
          };
          try {
            const res = await Promise.resolve(options.onOpenFile(state.lastSavedPath, mode));
            if (res && res.ok === true) {
              if (res.openedAsText || res.status === 'opened_as_text') {
                emitFeedback(copy.openFileAsText, 'info');
              } else if (res.status === 'browser_opened') {
                emitFeedback(copy.openFileBrowserSuccess, 'ok');
              } else {
                emitFeedback(copy.openFileSuccess, 'ok');
              }
            } else if (res && res.ok === false) {
              const code = String(res.status || res.errorCode || res.reason || '');
              let reason = '';
              if (code === 'executable_blocked') {
                reason = copy.openFileBlocked;
              } else if (code === 'unc_blocked' || code === 'unc_path_blocked') {
                reason = copy.openFileUncBlocked;
              } else if (code === 'not_found' || code === 'file_not_found' || code === 'path_not_found') {
                reason = copy.openFileNotFound;
              } else {
                reason = copy.openFileFailed;
              }
              emitFeedback(reason, 'err');
            }
          } catch {
            emitFeedback(copy.openFileFailed, 'err');
          }
        }
      });

      revealBtn?.addEventListener('click', async () => {
        if (state.lastSavedPath && typeof options.onRevealFile === 'function') {
          try {
            const res = await Promise.resolve(options.onRevealFile(state.lastSavedPath));
            if (res && res.ok === false && typeof options.onToast === 'function') {
              const code = res.status || res.errorCode;
              const text = code === 'not_found' || code === 'file_not_found' ? copy.openFileNotFound
                : code === 'unc_blocked' ? copy.openFileUncBlocked : copy.openFileFailed;
              try { options.onToast(text, 'err'); } catch { }
            }
          } catch {
            if (typeof options.onToast === 'function') {
              try { options.onToast(copy.openFileFailed, 'err'); } catch { }
            }
          }
        }
      });

      const currentHost = modalHost;
      closeBtn.addEventListener('click', () => { if (!state.busy) closeModal(); });
      cancelBtn.addEventListener('click', () => { if (!state.busy) closeModal(); });

      const initialFocusTarget = getModalFocusableElements(card)[0] || card;
      try { initialFocusTarget?.focus?.({ preventScroll: true }); } catch { try { initialFocusTarget?.focus?.(); } catch { } }

      keydownHandler = (ev) => {
        if (activeModalGen !== modalGeneration || modalHost !== currentHost) return;
        if (!ev || ev.isComposing || ev.keyCode === 229) return;
        if (ev.key === 'Escape' && !state.busy) {
          ev.preventDefault?.();
          ev.stopPropagation?.();
          closeModal();
          return;
        }
        if (ev.key === 'Tab') {
          const focusables = getModalFocusableElements(card);
          if (!focusables.length) {
            ev.preventDefault?.();
            return;
          }
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          const activeInShadow = (sr && sr !== currentHost && sr.activeElement) ? sr.activeElement : null;
          const activeEl = activeInShadow || doc.activeElement;
          const currentIdx = focusables.indexOf(activeEl);
          if (ev.shiftKey) {
            if (currentIdx <= 0) {
              ev.preventDefault?.();
              ev.stopPropagation?.();
              try { last.focus?.({ preventScroll: true }); } catch { try { last.focus?.(); } catch { } }
            }
          } else if (currentIdx === -1 || currentIdx >= focusables.length - 1) {
            ev.preventDefault?.();
            ev.stopPropagation?.();
            try { first.focus?.({ preventScroll: true }); } catch { try { first.focus?.(); } catch { } }
          }
        }
      };
      doc.addEventListener('keydown', keydownHandler, true);

      const buildRequestPayload = (overrideFormat = null, useSaveDialog = true) => ({
        conversationId: sessionId,
        sessionTitle: resolvedSessionTitle,
        format: overrideFormat || state.format,
        maxTurn: state.rangeMode === 'until' ? Math.max(1, Number(maxTurnInput.value) || 1) : null,
        includeUser: Boolean(chkUser.checked),
        includeAssistant: Boolean(chkAsst.checked),
        includeThinking: Boolean(chkThink.checked),
        includeTools: Boolean(chkTools.checked),
        includeBranding: Boolean(chkBranding.checked),
        userLabel: String(userLabelInput?.value || '').trim(),
        assistantLabel: String(asstLabelInput?.value || '').trim(),
        fontSizePt: Number(fontSizeInput?.value || state.fontSizePt || 11),
        accentColor: currentAccent,
        useSaveDialog
      });

      if (sessionId && typeof options.fetchExportMeta === 'function') {
        Promise.resolve(options.fetchExportMeta(sessionId)).then((meta) => {
          if (activeModalGen !== modalGeneration || modalHost !== currentHost || !currentHost || !currentHost.isConnected) return;
          if (meta && meta.ok) {
            state.totalTurns = Number(meta.totalTurns || 0);
            const metaTitle = String(meta.title || '').trim();
            if (!hasLockedTitle && metaTitle) {
              resolvedSessionTitle = metaTitle;
              sNameEl.textContent = metaTitle;
            }
            if (!hasLockedTitle) {
              if (typeof meta.defaultPdfFilename === 'string' && meta.defaultPdfFilename.trim()) {
                metaDefaultFilenames.pdf = meta.defaultPdfFilename.trim();
              }
              if (typeof meta.defaultMarkdownFilename === 'string' && meta.defaultMarkdownFilename.trim()) {
                metaDefaultFilenames.md = meta.defaultMarkdownFilename.trim();
              }
              if (typeof meta.defaultHtmlFilename === 'string' && meta.defaultHtmlFilename.trim()) {
                metaDefaultFilenames.html = meta.defaultHtmlFilename.trim();
              }
            }
            sMetaEl.textContent = formatStr(copy.totalTurnsInfo, { count: state.totalTurns });
            if (state.totalTurns > 0) {
              maxTurnInput.max = String(state.totalTurns);
              if (!hasInitialCutoff) {
                maxTurnInput.value = String(state.totalTurns);
                state.maxTurn = state.totalTurns;
              } else {
                const clamped = Math.min(state.totalTurns, Math.max(1, Math.floor(initialMaxTurn)));
                maxTurnInput.value = String(clamped);
                state.maxTurn = clamped;
              }
            }
          } else {
            sMetaEl.textContent = meta?.error || sessionId;
          }
        }).catch(() => {
          if (activeModalGen !== modalGeneration || modalHost !== currentHost || !currentHost || !currentHost.isConnected) return;
          if (sMetaEl) sMetaEl.textContent = sessionId;
        });
      } else if (sessionId) {
        sMetaEl.textContent = sessionId;
      }

      const setBusy = (busy) => {
        state.busy = busy;
        if (submitBtn) submitBtn.disabled = busy || !sessionId;
        if (copyMdBtn) copyMdBtn.disabled = busy || !sessionId;
        if (cancelBtn) cancelBtn.disabled = busy;
      };

      const isStaleExportRun = (runGen) => (
        runGen !== modalGeneration
        || modalHost !== currentHost
        || !currentHost
        || !currentHost.isConnected
      );

      copyMdBtn.addEventListener('click', async () => {
        if (state.busy || !sessionId) return;
        const runGen = ++modalGeneration;
        activeModalGen = runGen;
        setBusy(true);
        setStatus(copy.exporting, 'info');
        try {
          if (typeof options.runExport !== 'function') throw new Error('Export bridge unavailable');
          const res = await options.runExport({
            ...buildRequestPayload('md', false),
            returnContent: true
          });
          if (isStaleExportRun(runGen)) return;
          if (!res || res.ok === false || typeof res.content !== 'string') {
            setStatus(formatStr(copy.exportFailed, { reason: res?.error || 'Empty export payload' }), 'err');
          } else {
            const copied = await copyTextToClipboard(win, doc, res.content);
            if (isStaleExportRun(runGen)) return;
            if (copied) {
              setStatus(copy.copyMdSuccess, 'ok');
              if (typeof options.onToast === 'function') options.onToast(copy.copyMdSuccess);
            } else {
              setStatus(formatStr(copy.exportFailed, { reason: 'Clipboard unavailable' }), 'err');
            }
          }
        } catch (err) {
          if (isStaleExportRun(runGen)) return;
          setStatus(formatStr(copy.exportFailed, { reason: err?.message || String(err) }), 'err');
        } finally {
          if (!isStaleExportRun(runGen)) setBusy(false);
        }
      });

      submitBtn.addEventListener('click', async () => {
        if (state.busy || !sessionId) return;
        const runGen = ++modalGeneration;
        activeModalGen = runGen;
        setBusy(true);
        setStatus(copy.exporting, 'info');
        const reqPayload = buildRequestPayload(null, true);

        try {
          if (typeof options.runExport !== 'function') {
            throw new Error('Export bridge unavailable');
          }
          const res = await options.runExport(reqPayload);
          if (isStaleExportRun(runGen)) return;
          if (!res || res.ok === false) {
            setStatus(formatStr(copy.exportFailed, { reason: res?.error || 'Unknown error' }), 'err');
          } else if (res.canceled) {
            setStatus(copy.exportCanceled, 'info');
          } else if (res.savedPath) {
            const okMsg = formatStr(copy.exportSuccessSaved, { path: res.savedPath });
            setStatus(okMsg, 'ok', res.savedPath);
            if (typeof options.onToast === 'function') options.onToast(okMsg);
          } else if (state.format === 'pdf' && typeof res.pdfBase64 === 'string' && res.pdfBase64.length > 0) {
            const fname = normalizeFallbackExportFilename(
              res.suggestedFilename || metaDefaultFilenames.pdf || resolvedSessionTitle,
              'pdf'
            );
            const saved = await saveViaBrowserFallback(win, doc, res.pdfBase64, fname, 'pdf', true);
            if (isStaleExportRun(runGen)) return;
            if (saved.canceled) {
              setStatus(copy.exportCanceled, 'info');
            } else if (saved.ok) {
              const okMsg = formatStr(copy.exportSuccessDownload, { name: saved.savedName || fname });
              setStatus(okMsg, 'ok');
              if (typeof options.onToast === 'function') options.onToast(okMsg);
            } else {
              setStatus(formatStr(copy.exportFailed, { reason: saved.error || 'Save failed' }), 'err');
            }
          } else if (state.format === 'pdf' && typeof (res.printHtml || res.content) === 'string') {
            const printed = await printHtmlViaHiddenIframe(win, doc, res.printHtml || res.content);
            if (isStaleExportRun(runGen)) return;
            if (printed.ok) {
              setStatus(copy.exportSuccessPrint, 'ok');
              if (typeof options.onToast === 'function') options.onToast(copy.exportSuccessPrint);
            } else {
              setStatus(formatStr(copy.exportFailed, { reason: printed.error || 'Print failed' }), 'err');
            }
          } else if (typeof res.content === 'string') {
            const fname = normalizeFallbackExportFilename(
              res.suggestedFilename || metaDefaultFilenames[state.format] || resolvedSessionTitle,
              state.format
            );
            const saved = await saveViaBrowserFallback(win, doc, res.content, fname, state.format, false);
            if (isStaleExportRun(runGen)) return;
            if (saved.canceled) {
              setStatus(copy.exportCanceled, 'info');
            } else if (saved.ok) {
              const okMsg = formatStr(copy.exportSuccessDownload, { name: saved.savedName || fname });
              setStatus(okMsg, 'ok');
              if (typeof options.onToast === 'function') options.onToast(okMsg);
            } else {
              setStatus(formatStr(copy.exportFailed, { reason: saved.error || 'Save failed' }), 'err');
            }
          } else {
            setStatus(formatStr(copy.exportFailed, { reason: 'Empty export payload' }), 'err');
          }
        } catch (err) {
          if (isStaleExportRun(runGen)) return;
          setStatus(formatStr(copy.exportFailed, { reason: err?.message || String(err) }), 'err');
        } finally {
          if (!isStaleExportRun(runGen)) setBusy(false);
        }
      });

      return { ok: true, sessionId, format: state.format };
    }

    function start() {
      started = true;
      bindTurnShareDelegation();
      if (win && typeof win.addEventListener === 'function' && !resizeHandler) {
        resizeHandler = () => {
          const prefs = resolveSharePrefsNow();
          if (prefs.position !== 'bottom-left' && prefs.position !== 'bottom-right') return;
          if (!topbarShareBtn || !topbarShareBtn.isConnected) return;
          if (isWindowMinimizedOrHidden(doc, win)) {
            deferredCornerRelayout = true;
            return;
          }
          if (resizeRafId) return;
          const schedule = typeof win.requestAnimationFrame === 'function'
            ? win.requestAnimationFrame.bind(win)
            : (fn) => setTimeout(fn, 16);
          resizeRafId = schedule(() => {
            resizeRafId = 0;
            if (isWindowMinimizedOrHidden(doc, win)) {
              deferredCornerRelayout = true;
              return;
            }
            deferredCornerRelayout = false;
            lastCornerRectSig = '';
            if (started && topbarShareBtn && topbarShareBtn.isConnected) {
              applyCornerCoordinates(topbarShareBtn, resolveSharePrefsNow().position);
            }
          });
        };
        try { win.addEventListener('resize', resizeHandler, { passive: true }); } catch { }
      }
      if (win && typeof win.addEventListener === 'function' && !focusWakeHandler) {
        focusWakeHandler = () => {
          if (!started || !deferredCornerRelayout) return;
          if (isWindowMinimizedOrHidden(doc, win)) return;
          deferredCornerRelayout = false;
          const prefs = resolveSharePrefsNow();
          if ((prefs.position === 'bottom-left' || prefs.position === 'bottom-right') && topbarShareBtn && topbarShareBtn.isConnected) {
            lastCornerRectSig = '';
            applyCornerCoordinates(topbarShareBtn, prefs.position);
          }
        };
        try { win.addEventListener('focus', focusWakeHandler, { passive: true }); } catch { }
      }
      if (doc && typeof doc.addEventListener === 'function' && !focusInHandler) {
        focusInHandler = (ev) => {
          if (!started) return;
          const target = ev?.target || doc.activeElement;
          if (!target || isNodeInsidePluginUi(target)) return;
          if (listVisibleConversationViews().length <= 1) return;
          if (target.closest?.('[data-testid="conversation-view"], [data-pane-id]')) {
            syncShareEntrypoints();
          }
        };
        try { doc.addEventListener('focusin', focusInHandler, true); } catch { }
      }
      syncShareEntrypoints();
    }

    function setShareButtonPrefs(patch = {}) {
      if (!patch || typeof patch !== 'object') return resolveSharePrefsNow();
      if (patch.position !== undefined) {
        shareButtonPosition = normalizeShareButtonPosition(patch.position);
      }
      if (patch.showLabel !== undefined) {
        shareButtonShowLabel = Boolean(patch.showLabel);
      }
      lastShareSyncSig = '';
      lastCornerRectSig = '';
      if (started) syncShareEntrypoints({ force: true });
      return resolveSharePrefsNow();
    }

    function setLang(nextLang) {
      if (nextLang) {
        currentLang = String(nextLang);
        if (started) syncShareEntrypoints();
      }
    }

    function setTheme(nextTheme) {
      if (nextTheme === 'light' || nextTheme === 'dark') {
        currentTheme = nextTheme;
        if (topbarShareBtn && topbarShareBtn.isConnected) {
          topbarShareBtn.setAttribute('data-theme', currentTheme);
        }
        const card = modalHost?.shadowRoot?.querySelector?.('.ag-se-card');
        if (card) card.setAttribute('data-theme', currentTheme);
        if (modalHost) applyAccentToHost(modalHost);
      }
    }

    function syncAccent() {
      if (modalHost) applyAccentToHost(modalHost);
    }

    function dispose() {
      started = false;
      closeModal();
      removeTopbarShareButton();
      removeAllTurnShareButtons();
      if (resizeHandler && win && typeof win.removeEventListener === 'function') {
        try { win.removeEventListener('resize', resizeHandler); } catch { }
      }
      resizeHandler = null;
      if (focusWakeHandler && win && typeof win.removeEventListener === 'function') {
        try { win.removeEventListener('focus', focusWakeHandler); } catch { }
      }
      focusWakeHandler = null;
      deferredCornerRelayout = false;
      if (resizeRafId && win && typeof win.cancelAnimationFrame === 'function') {
        try { win.cancelAnimationFrame(resizeRafId); } catch { }
      }
      resizeRafId = 0;
      if (focusInHandler && doc && typeof doc.removeEventListener === 'function') {
        try { doc.removeEventListener('focusin', focusInHandler, true); } catch { }
      }
      focusInHandler = null;
      if (turnClickBound && turnClickHandler && doc) {
        try { doc.removeEventListener('click', turnClickHandler, true); } catch { }
      }
      turnClickBound = false;
      turnClickHandler = null;
      try { doc?.getElementById?.(SHARE_HOST_STYLE_ID)?.remove?.(); } catch { }
    }

    return {
      start,
      syncShareEntrypoints,
      setShareButtonPrefs,
      getShareButtonPrefs: resolveSharePrefsNow,
      openExportModal,
      closeModal,
      setLang,
      setTheme,
      syncAccent,
      dispose,
      isOpen: () => Boolean(modalHost && modalHost.isConnected),
      getTopbarShareButton: () => topbarShareBtn
    };
  }

  const exported = {
    SESSION_EXPORT_I18N,
    VALID_SHARE_POSITIONS: Array.from(VALID_SHARE_POSITIONS),
    PRINT_IFRAME_CLEANUP_TIMEOUT_MS,
    MINIMIZED_SCREEN_COORD_THRESHOLD,
    escapeHtml,
    printHtmlViaHiddenIframe,
    normalizeShareButtonPosition,
    normalizeFallbackExportFilename,
    getExportCopy,
    resolveHostAccentPalette,
    createSessionExportController
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  if (rootScope && typeof rootScope === 'object') {
    rootScope.AGSessionExport = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
