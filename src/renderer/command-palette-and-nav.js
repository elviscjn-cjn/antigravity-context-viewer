'use strict';
(function (rootScope) {
  'use strict';

  const MODULE_NAME = 'AGCommandPaletteAndNav';
  const GLOBAL_KEY = '__AGCommandPaletteAndNav';
  const STYLE_ID = 'ag-command-palette-and-nav-styles';
  const SHORTCUTS_STORAGE_KEY = 'ag.commandPalette.shortcuts.v1';
  const BOOKMARKS_STORAGE_KEY = 'ag.sessionBookmarks.v1';
  const BOOKMARKS_CHANGED_EVENT = 'ag:session-bookmarks-changed';
  const BOOKMARK_STAR_GUIDE_STORAGE_KEY = 'ag.bookmarkStarGuideSeen.v1';
  const NAV_CAPSULE_ENABLED_STORAGE_KEY = 'ag_question_nav_capsule_enabled';
  const NAV_CAPSULE_COLLAPSED_STORAGE_KEY = 'ag_question_nav_capsule_collapsed';
  const NAV_CAPSULE_TOGGLE_EVENT = 'ag:question-nav-capsule-toggle';
  const NAV_CAPSULE_NARROW_WIDTH_PX = 520;
  const NAV_LEAVE_DEBOUNCE_MS = 240;
  const NAV_COLLAPSE_TRANSITION_MS = 140;
  const NAV_PROSE_DEFAULT_MAX_WIDTH = 768;
  const NAV_SAFE_GUTTER_MARGIN_PX = 16;
  const NAV_HYSTERESIS_ENTER_DELTA = 4;
  const NAV_HYSTERESIS_EXIT_DELTA = 12;
  const NAV_MINIMIZED_SCREEN_COORD_THRESHOLD = -30000;
  const NAV_TYPING_BURST_WINDOW_MS = 240;
  const NAV_SETTLE_STEP_DELAYS_MS = [60, 120, 160, 180, 230];
  const NAV_SETTLE_SHORT_TAIL_DELAYS_MS = [80];
  const STAR_GUIDE_AUTO_DISMISS_MS = 8000;
  const STAR_GUIDE_HOVER_GRACE_MS = 2500;
  const STAR_GUIDE_COMPOSER_COOLDOWN_MS = 1800;
  const BOOKMARK_BACKEND_TIMEOUT_MS = 8000;
  const MAX_GUIDE_STAR_RECT_SCAN = 160;
  const MAX_GUIDE_STAR_DEEP_EVAL = 12;
  const COMPOSER_OCCLUDER_SEL = [
    '[data-testid="aux-pane-floating-composer-host"]',
    '.agy-floating-composer-host',
    '[data-testid="aux-pane-floating-composer"]',
    '.surface-composer-card',
    '.surface-composer',
    '[data-testid="agent-input-box"]',
    '[data-testid="composer"]',
    '[data-testid="chat-input"]',
    '[data-testid="prompt-input"]',
    '[data-testid="message-input"]',
    '[data-testid="chat-composer-attachments"]'
  ].join(', ');
  const BOTTOM_BAR_OCCLUDER_SEL = [
    '#ag-context-meter:not([data-dock="page"])',
    '#ag-context-meter-csb-float-host',
    '#composer-status-bar',
    '.ag-csb-pane-clone',
    '[data-testid="status-bar"]'
  ].join(', ');
  const NON_CHAT_ROUTE_RE = /^\/(?:login|signin|sign-in|signup|auth|oauth|verify|verification|onboarding|welcome|__welcome__|plan|plans|choose-plan|pricing|billing|setup)(?:\/|$)/i;
  const NON_CHAT_BLOCKING_TESTID_RE = /(?:onboarding|plan-select|choose-plan|login|sign-in|auth-gate|account-verification)/i;
  const NON_CHAT_BLOCKING_CONTAINER_SEL = [
    '[data-testid*="onboarding" i]',
    '[data-testid*="plan-select" i]',
    '[data-testid*="choose-plan" i]',
    '[data-testid*="login" i]',
    '[data-testid*="sign-in" i]',
    '[data-testid*="auth-gate" i]',
    '[data-testid*="account-verification" i]'
  ].join(', ');
  const FALLBACK_CONVERSATION_EVIDENCE_SEL = [
    '[data-testid="user-message"]',
    '[data-testid="assistant-message"]',
    '[data-testid="agent-response"]',
    '[data-testid="cascade-message"]',
    '[data-testid="user-input-step"]',
    '[data-ag-message-role]',
    '[data-message-author-role]',
    '[data-ag-step-index]',
    '.ag-msg-star'
  ].join(', ');
  const DEFAULT_INCREMENTAL_FRAME_BUDGET_MS = 6;
  const DEFAULT_QUESTION_COUNT_THROTTLE_MS = 200;
  const ENHANCED_PRE_ATTR = 'data-ag-cb-enhanced';
  const COLLAPSE_BAR_ATTR = 'data-ag-code-collapse-bar';
  const LEGACY_COLLAPSE_BAR_ATTR = 'data-ag-cc-bar';
  const STAR_ATTACHED_ATTR = 'data-ag-star-attached';

  const CHAT_CODE_CONTAINER_SELECTORS = [
    '[data-testid="conversation-view"]',
    '[data-testid="chat-messages"]',
    '[data-testid="conversation-messages"]',
    'main'
  ];

  const CODE_BLOCK_EXCLUDED_ROOT_IDS = new Set([
    'ag-context-meter',
    'ag-meter-root',
    'ag-cmdk-nav-root',
    'ag-context-meter-panel',
    'ag-community-lounge-page',
    'ag-compact-right-pane-root',
    'ag-profile-home-page',
    'ag-sidebar-account-host',
    'ag-sidebar-account-popover-host',
    'ag-sidebar-quota-portal-host',
    'ag-context-insights-page',
    'ag-context-meter-radial-host',
    'ag-context-meter-csb-float-host',
    'ag-context-meter-modal-host',
    'ag-cm-host-settings-nav',
    'ag-cm-host-settings-page',
    'ag-cm-host-accounts-page',
    'ag-ns-root'
  ]);

  const CODE_BLOCK_EXCLUDED_TESTIDS = new Set([
    'pdf-text-layer',
    'pdf-viewport',
    'page-container',
    'file-viewer',
    'overview-panel',
    'sidebar'
  ]);

  const CODE_BLOCK_EXCLUDED_CLASSES = [
    'monaco-editor',
    'textLayer',
    'pdf-viewport',
    'annotationLayer',
    'page-container',
    'ag-cp-drawer',
    'ag-cp-overlay'
  ];

  const CODE_BLOCK_EXCLUDED_SELECTOR = [
    '[data-ag-cb-ignore="true"]',
    '[data-ag-command-palette-ignore="true"]',
    '[data-ag-code-collapse-ignore="true"]',
    `[${COLLAPSE_BAR_ATTR}="true"]`,
    `[${LEGACY_COLLAPSE_BAR_ATTR}="true"]`,
    '[data-ag-cb-bar="true"]',
    '[data-ag-meter-ui="true"]',
    '[data-ag-plugin-i18n="true"]',
    '[data-ag-plugin-i18n]',
    '[data-ag-ws-owned="true"]',
    '[data-ag-context-jump-viewer]',
    '[data-ag-composer-glow]',
    '[data-ag-typing-fx]',
    '[data-ag-dynbg]',
    '[data-ag-media-gallery]',
    '[data-ag-media-lightbox]',
    '[class*="ag-cbc-"]',
    '#ag-context-meter',
    '#ag-meter-root',
    '#ag-cmdk-nav-root',
    '#ag-context-meter-panel',
    '#ag-community-lounge-page',
    '#ag-compact-right-pane-root',
    '#ag-profile-home-page',
    '#ag-sidebar-account-host',
    '#ag-sidebar-account-popover-host',
    '#ag-sidebar-quota-portal-host',
    '#ag-context-insights-page',
    '#ag-cm-host-settings-nav',
    '#ag-cm-host-settings-page',
    '#ag-cm-host-accounts-page',
    '[id^="ag-cm-host-"]',
    '[contenteditable="true"]',
    'textarea',
    'input',
    '.monaco-editor',
    '.textLayer',
    '.pdf-viewport',
    '.annotationLayer',
    '.page-container',
    '.ag-cp-drawer',
    '.ag-cp-overlay',
    '[data-testid="pdf-text-layer"]',
    '[data-testid="pdf-viewport"]',
    '[data-testid="page-container"]',
    '[data-testid="file-viewer"]',
    '[data-testid="overview-panel"]',
    '[data-testid="sidebar"]',
    'aside',
    '[role="dialog"]'
  ].join(', ');
  const OVERLAY_PAGE_IDS = [
    'ag-community-lounge-page',
    'ag-context-insights-page',
    'ag-profile-home-page',
    'ag-cm-host-settings-page',
    'ag-cm-host-accounts-page',
    'ag-cm-host-models-page',
    'ag-cm-host-compact-progress-page',
    'ag-cm-host-composer-glow-page',
    'ag-cm-host-usage-billing-page'
  ];
  const OVERLAY_PAGE_ID_SET = new Set(OVERLAY_PAGE_IDS);

  const CMD_PALETTE_I18N = {
    'zh-CN': {
      paletteTitle: '全局命令与检索',
      commandPlaceholder: '输入命令名称，或输入 > 过滤快捷动作',
      searchPlaceholder: '搜索会话标题、消息全文、#标签或 project:项目名',
      modeCommand: '命令',
      modeSearch: '全文检索',
      close: '关闭',
      timeAll: '全部时间',
      timeToday: '今日',
      time7d: '近 7 天',
      time30d: '近 30 天',
      allProjects: '全部项目',
      tagCloud: '标签',
      noTags: '暂无标签',
      noCommands: '没有匹配的命令',
      noResults: '没有匹配的会话',
      searchError: '检索失败',
      bookmarkJump: '书签楼层',
      bookmarksTitle: '消息书签',
      noBookmarks: '当前会话暂无书签',
      addBookmark: '添加书签',
      removeBookmark: '移除书签',
      bookmarkThis: '收藏此楼层',
      starGuideTip: '点击星标记住此提问位置',
      starGuideDismiss: '知道了',
      prevQuestion: '上一提问',
      nextQuestion: '下一提问',
      bookmarks: '书签',
      collapseNav: '贴边收起导航条（鼠标靠近可自动展开）',
      expandNav: '固定展开提问导航条',
      hideNav: '隐藏悬浮条（可在设置「侧栏与对话」或 Ctrl+K 中重新开启）',
      atFirstQuestion: '已是第一条提问',
      atLastQuestion: '已是最后一条提问',
      loadingOlder: '正在加载更早提问…',
      shortcutsTitle: '快捷键自定义',
      recordingHint: '请按下新的按键组合…',
      reset: '恢复默认',
      resetAll: '全部恢复默认',
      shortcutConflict: '快捷键冲突',
      roleUser: '提问',
      roleAssistant: '回复',
      turnLabel: '第{count}轮',
      saveCode: '另存为文件',
      openEditor: '用默认编辑器打开',
      saved: '已保存',
      blockedInTest: '测试环境已拦截外部打开',
      copyNewTagPrompt: '输入标签名称',
      tagRemove: '移除标签',
      selected: '已选中',
      cmdExtractArtifacts: '提取当前会话全部代码块与表格',
      artifactsTitle: '代码块与表格提取',
      artifactsEmpty: '当前会话暂无可提取的代码块或表格',
      artifactsCodeSection: '代码块',
      artifactsTableSection: 'Markdown 表格',
      artifactsCopy: '复制',
      artifactsCopied: '已复制',
      artifactsCopyFailed: '复制失败',
      artifactsCopyTsv: '复制为 TSV',
      artifactsCopyMarkdown: '复制为 Markdown',
      artifactsLines: '行',
      artifactsColumns: '列',
      artifactsNoCode: '暂无代码块',
      artifactsNoTable: '暂无表格',
      artifactsCopyCode: '复制代码',
      footerHint: 'Enter 执行 · Esc 关闭 · Tab 切换模式',
      cmd_mode_toggle: '切换精简/完整模式',
      cmd_theme_cycle: '切换深色/浅色/跟随系统主题',
      cmd_theme_dark: '切换到深色主题',
      cmd_theme_light: '切换到浅色主题',
      cmd_theme_system: '跟随系统主题',
      cmd_storage_cleanup: '打开存储清理中心',
      cmd_storage_health: '运行会话空间膨胀健康快诊',
      cmd_handoff_current: '复制当前会话交接简报',
      cmd_copy_switch_profile: '复制脱敏切会话耗时采样报告',
      cmd_session_batch: '开启会话批量管理',
      cmd_export_md: '导出当前会话 (MD)',
      cmd_export_html: '导出当前会话 (HTML)',
      cmd_export_json: '导出当前会话 (JSON)',
      cmd_extract_artifacts: '提取当前会话全部代码块与表格',
      cmd_community_open: '打开社区讨论',
      cmd_context_summary: '打开上下文汇总',
      cmd_nav_prev: '跳到上一条用户提问',
      cmd_nav_next: '跳到下一条用户提问',
      cmd_nav_capsule_toggle: '显示/隐藏提问导航悬浮条',
      cmd_bookmarks_toggle: '收藏或取消收藏当前楼层',
      cmd_bookmarks_list: '打开书签列表',
      cmd_shortcuts_customize: '打开快捷键自定义面板',
      sc_palette_open: '打开命令面板',
      sc_nav_prev: '跳到上一条用户提问',
      sc_nav_next: '跳到下一条用户提问',
      sc_bookmark_toggle: '收藏当前楼层书签',
      sc_mode_toggle: '切换精简/完整模式',
      sc_storage_cleanup: '打开存储清理中心'
    },
    'zh-TW': {
      paletteTitle: '全域命令與檢索',
      commandPlaceholder: '輸入命令名稱，或輸入 > 篩選快捷動作',
      searchPlaceholder: '搜尋工作階段標題、訊息全文、#標籤或 project:專案名',
      modeCommand: '命令',
      modeSearch: '全文檢索',
      close: '關閉',
      timeAll: '全部時間',
      timeToday: '今日',
      time7d: '近 7 天',
      time30d: '近 30 天',
      allProjects: '全部專案',
      tagCloud: '標籤',
      noTags: '暫無標籤',
      noCommands: '沒有符合的命令',
      noResults: '沒有符合的工作階段',
      searchError: '檢索失敗',
      bookmarkJump: '書籤樓層',
      bookmarksTitle: '訊息書籤',
      noBookmarks: '目前工作階段暫無書籤',
      addBookmark: '新增書籤',
      removeBookmark: '移除書籤',
      bookmarkThis: '收藏此樓層',
      starGuideTip: '點擊星標記住此提問位置',
      starGuideDismiss: '知道了',
      prevQuestion: '上一提問',
      nextQuestion: '下一提問',
      bookmarks: '書籤',
      collapseNav: '貼邊收起導覽列（滑鼠靠近可自動展開）',
      expandNav: '固定展開提問導覽列',
      hideNav: '隱藏懸浮列（可在設定「側欄與對話」或 Ctrl+K 中重新開啟）',
      atFirstQuestion: '已是第一則提問',
      atLastQuestion: '已是最後一則提問',
      loadingOlder: '正在載入更早提問…',
      shortcutsTitle: '快捷鍵自訂',
      recordingHint: '請按下新的按鍵組合…',
      reset: '恢復預設',
      resetAll: '全部恢復預設',
      shortcutConflict: '快捷鍵衝突',
      roleUser: '提問',
      roleAssistant: '回覆',
      turnLabel: '第{count}輪',
      saveCode: '另存為檔案',
      openEditor: '以預設編輯器開啟',
      saved: '已儲存',
      blockedInTest: '測試環境已攔截外部開啟',
      copyNewTagPrompt: '輸入標籤名稱',
      tagRemove: '移除標籤',
      selected: '已選取',
      cmdExtractArtifacts: '擷取目前工作階段全部程式碼區塊與表格',
      artifactsTitle: '程式碼區塊與表格擷取',
      artifactsEmpty: '目前工作階段暫無可擷取的程式碼區塊或表格',
      artifactsCodeSection: '程式碼區塊',
      artifactsTableSection: 'Markdown 表格',
      artifactsCopy: '複製',
      artifactsCopied: '已複製',
      artifactsCopyFailed: '複製失敗',
      artifactsCopyTsv: '複製為 TSV',
      artifactsCopyMarkdown: '複製為 Markdown',
      artifactsLines: '行',
      artifactsColumns: '欄',
      artifactsNoCode: '暫無程式碼區塊',
      artifactsNoTable: '暫無表格',
      artifactsCopyCode: '複製程式碼',
      footerHint: 'Enter 執行 · Esc 關閉 · Tab 切換模式',
      cmd_mode_toggle: '切換精簡/完整模式',
      cmd_theme_cycle: '切換深色/淺色/跟隨系統主題',
      cmd_theme_dark: '切換到深色主題',
      cmd_theme_light: '切換到淺色主題',
      cmd_theme_system: '跟隨系統主題',
      cmd_storage_cleanup: '開啟儲存清理中心',
      cmd_storage_health: '執行工作階段空間膨脹健康快診',
      cmd_handoff_current: '複製目前工作階段交接簡報',
      cmd_copy_switch_profile: '複製去識別化切換工作階段耗時採樣報告',
      cmd_session_batch: '開啟工作階段批次管理',
      cmd_export_md: '匯出目前工作階段 (MD)',
      cmd_export_html: '匯出目前工作階段 (HTML)',
      cmd_export_json: '匯出目前工作階段 (JSON)',
      cmd_extract_artifacts: '擷取目前工作階段全部程式碼區塊與表格',
      cmd_community_open: '開啟社群討論',
      cmd_context_summary: '開啟上下文彙總',
      cmd_nav_prev: '跳到上一則使用者提問',
      cmd_nav_next: '跳到下一則使用者提問',
      cmd_nav_capsule_toggle: '顯示/隱藏提問導覽懸浮列',
      cmd_bookmarks_toggle: '收藏或取消收藏目前樓層',
      cmd_bookmarks_list: '開啟書籤列表',
      cmd_shortcuts_customize: '開啟快捷鍵自訂面板',
      sc_palette_open: '開啟命令面板',
      sc_nav_prev: '跳到上一則使用者提問',
      sc_nav_next: '跳到下一則使用者提問',
      sc_bookmark_toggle: '收藏目前樓層書籤',
      sc_mode_toggle: '切換精簡/完整模式',
      sc_storage_cleanup: '開啟儲存清理中心'
    },
    en: {
      paletteTitle: 'Global commands & search',
      commandPlaceholder: 'Type a command, or use > to filter quick actions',
      searchPlaceholder: 'Search titles, messages, #tags or project:name',
      modeCommand: 'Commands',
      modeSearch: 'Full-text search',
      close: 'Close',
      timeAll: 'All time',
      timeToday: 'Today',
      time7d: 'Last 7 days',
      time30d: 'Last 30 days',
      allProjects: 'All projects',
      tagCloud: 'Tags',
      noTags: 'No tags yet',
      noCommands: 'No matching commands',
      noResults: 'No matching sessions',
      searchError: 'Search failed',
      bookmarkJump: 'Bookmarked floor',
      bookmarksTitle: 'Message bookmarks',
      noBookmarks: 'No bookmarks in this session yet',
      addBookmark: 'Add bookmark',
      removeBookmark: 'Remove bookmark',
      bookmarkThis: 'Bookmark this floor',
      starGuideTip: 'Click the star to pin this question',
      starGuideDismiss: 'Got it',
      prevQuestion: 'Previous question',
      nextQuestion: 'Next question',
      bookmarks: 'Bookmarks',
      collapseNav: 'Auto-dock navigation bar to edge (hover to reveal)',
      expandNav: 'Pin question navigation bar expanded',
      hideNav: 'Hide floating bar (re-enable in Settings › Sidebar & Chat or via Ctrl+K)',
      atFirstQuestion: 'Already at first question',
      atLastQuestion: 'Already at last question',
      loadingOlder: 'Loading older messages…',
      shortcutsTitle: 'Shortcut customization',
      recordingHint: 'Press a new key combination…',
      reset: 'Reset',
      resetAll: 'Reset all to defaults',
      shortcutConflict: 'Shortcut conflict',
      roleUser: 'Question',
      roleAssistant: 'Reply',
      turnLabel: 'Turn {count}',
      saveCode: 'Save as file',
      openEditor: 'Open in default editor',
      saved: 'Saved',
      blockedInTest: 'External open blocked in test environment',
      copyNewTagPrompt: 'Enter tag name',
      tagRemove: 'Remove tag',
      selected: 'Selected',
      cmdExtractArtifacts: 'Extract all code blocks & tables in this session',
      artifactsTitle: 'Code block & table extractor',
      artifactsEmpty: 'No code blocks or tables to extract in this session',
      artifactsCodeSection: 'Code blocks',
      artifactsTableSection: 'Markdown tables',
      artifactsCopy: 'Copy',
      artifactsCopied: 'Copied',
      artifactsCopyFailed: 'Copy failed',
      artifactsCopyTsv: 'Copy as TSV',
      artifactsCopyMarkdown: 'Copy as Markdown',
      artifactsLines: 'lines',
      artifactsColumns: 'columns',
      artifactsNoCode: 'No code blocks',
      artifactsNoTable: 'No tables',
      artifactsCopyCode: 'Copy code',
      footerHint: 'Enter run · Esc close · Tab switch mode',
      cmd_mode_toggle: 'Toggle compact / full mode',
      cmd_theme_cycle: 'Cycle dark / light / system theme',
      cmd_theme_dark: 'Switch to dark theme',
      cmd_theme_light: 'Switch to light theme',
      cmd_theme_system: 'Follow system theme',
      cmd_storage_cleanup: 'Open storage cleanup center',
      cmd_storage_health: 'Run session storage bloat health check',
      cmd_handoff_current: 'Copy current session handoff brief',
      cmd_copy_switch_profile: 'Copy redacted session-switch timing report',
      cmd_session_batch: 'Open batch session management',
      cmd_export_md: 'Export current session (MD)',
      cmd_export_html: 'Export current session (HTML)',
      cmd_export_json: 'Export current session (JSON)',
      cmd_extract_artifacts: 'Extract all code blocks & tables in this session',
      cmd_community_open: 'Open community discussions',
      cmd_context_summary: 'Open context summary',
      cmd_nav_prev: 'Jump to previous user question',
      cmd_nav_next: 'Jump to next user question',
      cmd_nav_capsule_toggle: 'Show / hide floating question navigation bar',
      cmd_bookmarks_toggle: 'Bookmark or unbookmark current floor',
      cmd_bookmarks_list: 'Open bookmark list',
      cmd_shortcuts_customize: 'Open shortcut customization panel',
      sc_palette_open: 'Open command palette',
      sc_nav_prev: 'Previous user question',
      sc_nav_next: 'Next user question',
      sc_bookmark_toggle: 'Bookmark current floor',
      sc_mode_toggle: 'Toggle compact / full mode',
      sc_storage_cleanup: 'Open storage cleanup center'
    }
  };
  const COPY = CMD_PALETTE_I18N;

  const ICONS = {
    search: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="7" cy="7" r="4.2"/><path d="M10.4 10.4 14 14"/></svg>',
    command: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4.5h10M3 8h6M3 11.5h8"/></svg>',
    close: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>',
    closeMini: '<svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 4.5 11.5 11.5M11.5 4.5 4.5 11.5"/></svg>',
    chevron: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 4l4 4-4 4"/></svg>',
    chevronRight: '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5"/></svg>',
    chevronLeft: '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 3.5 5.5 8 10 12.5"/></svg>',
    arrowUp: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 12V4M4.5 7.5 8 4l3.5 3.5"/></svg>',
    arrowDown: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 4v8M4.5 8.5 8 12l3.5-3.5"/></svg>',
    star: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2.4l1.7 3.5 3.8.55-2.75 2.7.65 3.8L8 11.15 4.6 12.95l.65-3.8L2.5 6.45l3.8-.55z"/></svg>',
    starFilled: '<svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2.4l1.7 3.5 3.8.55-2.75 2.7.65 3.8L8 11.15 4.6 12.95l.65-3.8L2.5 6.45l3.8-.55z"/></svg>',
    bookmark: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 3h7v10.5L8 10.8l-3.5 2.7z"/></svg>',
    download: '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2.5v7M5 6.8 8 9.8l3-3M3.5 12.5h9"/></svg>',
    editor: '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.5 2.5h4v4M13 3 7.5 8.5M11.5 9.5v3a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1h3"/></svg>',
    keyboard: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="12" height="8" rx="1.6"/><path d="M4.5 6.5h.01M7 6.5h.01M9.5 6.5h.01M12 6.5h.01M5 9.5h6"/></svg>'
  };

  const TIME_RANGE_PRESETS = [
    { key: 'all', labelKey: 'timeAll', en: 'All time' },
    { key: 'today', labelKey: 'timeToday', en: 'Today' },
    { key: '7d', labelKey: 'time7d', en: 'Last 7 days' },
    { key: '30d', labelKey: 'time30d', en: 'Last 30 days' }
  ];

  const LEGACY_SESSION_CMD_PREFIX = ['ses', 'sion.'].join('');

  const COMMANDS = [
    { id: 'mode.toggle', handler: 'toggleMode', group: 'view', labelKey: 'cmd_mode_toggle', en: 'Toggle compact / full mode', keywords: ['mode', 'compact', 'full', '精简', '完整', '模式', '切换'] },
    { id: 'theme.cycle', handler: 'cycleTheme', group: 'theme', labelKey: 'cmd_theme_cycle', en: 'Cycle dark / light / system theme', keywords: ['theme', 'dark', 'light', 'system', '主题', '深色', '浅色', '跟随系统'] },
    { id: 'theme.dark', handler: 'setTheme', args: { theme: 'dark' }, group: 'theme', labelKey: 'cmd_theme_dark', en: 'Switch to dark theme', keywords: ['theme', 'dark', '深色'] },
    { id: 'theme.light', handler: 'setTheme', args: { theme: 'light' }, group: 'theme', labelKey: 'cmd_theme_light', en: 'Switch to light theme', keywords: ['theme', 'light', '浅色'] },
    { id: 'theme.system', handler: 'setTheme', args: { theme: 'system' }, group: 'theme', labelKey: 'cmd_theme_system', en: 'Follow system theme', keywords: ['theme', 'system', '跟随系统'] },
    { id: 'storage.cleanup', handler: 'openStorageCleanup', group: 'tools', labelKey: 'cmd_storage_cleanup', en: 'Open storage cleanup center', keywords: ['storage', 'cleanup', 'clean', '存储', '清理'] },
    { id: 'storage.health', handler: 'openStorageHealth', group: 'tools', labelKey: 'cmd_storage_health', en: 'Run session storage bloat health check', keywords: ['storage', 'health', 'bloat', 'advisor', '体检', '快诊', '膨胀', '空间'] },
    { id: 'handoff.current', handler: 'copyCurrentHandoff', group: 'session', labelKey: 'cmd_handoff_current', en: 'Copy current session handoff brief', keywords: ['handoff', 'brief', 'continue', '交接', '简报', '接力'] },
    { id: 'diagnostics.switchProfile', handler: 'copySwitchProfile', group: 'tools', labelKey: 'cmd_copy_switch_profile', en: 'Copy redacted session-switch timing report', keywords: ['switch', 'profile', 'perf', 'lag', 'timing', 'diagnostic', '516', '切会话', '卡顿', '耗时', '采样', '脱敏', '诊断'] },
    { id: 'batch.manage', legacySuffix: 'batchManage', handler: 'openBatchManage', group: 'session', labelKey: 'cmd_session_batch', en: 'Open batch session management', keywords: ['batch', 'manage', 'sessions', '批量', '会话'] },
    { id: 'export.session.md', legacySuffix: 'export.md', handler: 'exportSession', args: { format: 'md' }, group: 'session', labelKey: 'cmd_export_md', en: 'Export current session (MD)', keywords: ['export', 'markdown', 'md', '导出', '会话'] },
    { id: 'export.session.html', legacySuffix: 'export.html', handler: 'exportSession', args: { format: 'html' }, group: 'session', labelKey: 'cmd_export_html', en: 'Export current session (HTML)', keywords: ['export', 'html', '导出', '会话'] },
    { id: 'export.session.json', legacySuffix: 'export.json', handler: 'exportSession', args: { format: 'json' }, group: 'session', labelKey: 'cmd_export_json', en: 'Export current session (JSON)', keywords: ['export', 'json', '导出', '会话'] },
    { id: 'artifacts.session.extract', legacySuffix: 'extractArtifacts', internal: 'artifacts.extract', group: 'session', labelKey: 'cmd_extract_artifacts', en: 'Extract all code blocks & tables in this session', keywords: ['extract', 'artifact', 'snippets', 'code', 'table', 'tsv', 'markdown', '提取', '代码块', '表格', '汇总'] },
    { id: 'community.open', handler: 'openCommunity', group: 'tools', labelKey: 'cmd_community_open', en: 'Open community discussions', keywords: ['community', 'discuss', '社区', '讨论'] },
    { id: 'context.summary', handler: 'openContextSummary', group: 'tools', labelKey: 'cmd_context_summary', en: 'Open context summary', keywords: ['context', 'summary', '上下文', '汇总'] },
    { id: 'nav.prevQuestion', internal: 'nav.prevQuestion', group: 'nav', labelKey: 'cmd_nav_prev', en: 'Jump to previous user question', keywords: ['prev', 'previous', 'question', '上一', '提问', '跳转'] },
    { id: 'nav.nextQuestion', internal: 'nav.nextQuestion', group: 'nav', labelKey: 'cmd_nav_next', en: 'Jump to next user question', keywords: ['next', 'question', '下一', '提问', '跳转'] },
    { id: 'nav.capsule.toggle', internal: 'nav.capsule.toggle', group: 'nav', labelKey: 'cmd_nav_capsule_toggle', en: 'Show / hide floating question navigation bar', keywords: ['nav', 'capsule', 'floating', 'toolbar', 'question', 'hide', 'show', 'toggle', '提问导航', '悬浮条', '浮窗', '显示', '隐藏', '关闭', '开关', '书签'] },
    { id: 'bookmarks.toggle', internal: 'bookmark.toggle', group: 'bookmarks', labelKey: 'cmd_bookmarks_toggle', en: 'Bookmark or unbookmark current floor', keywords: ['bookmark', 'star', '书签', '收藏', '楼层'] },
    { id: 'bookmarks.list', internal: 'bookmarks.list', group: 'bookmarks', labelKey: 'cmd_bookmarks_list', en: 'Open bookmark list', keywords: ['bookmark', 'list', '书签', '列表'] },
    { id: 'shortcuts.customize', internal: 'shortcuts.customize', group: 'shortcuts', labelKey: 'cmd_shortcuts_customize', en: 'Open shortcut customization panel', keywords: ['shortcut', 'keyboard', 'hotkey', '快捷键', '自定义'] }
  ];

  const DEFAULT_SHORTCUTS = [
    { action: 'palette.open', combo: 'Ctrl+K', labelKey: 'sc_palette_open', en: 'Open command palette' },
    { action: 'nav.prevQuestion', combo: 'Alt+[', labelKey: 'sc_nav_prev', en: 'Previous user question' },
    { action: 'nav.nextQuestion', combo: 'Alt+]', labelKey: 'sc_nav_next', en: 'Next user question' },
    { action: 'bookmark.toggle', combo: 'Alt+B', labelKey: 'sc_bookmark_toggle', en: 'Bookmark current floor' },
    { action: 'mode.toggle', combo: 'Alt+M', labelKey: 'sc_mode_toggle', en: 'Toggle compact / full mode' },
    { action: 'storage.cleanup', combo: 'Alt+Shift+S', labelKey: 'sc_storage_cleanup', en: 'Open storage cleanup center' }
  ];

  const DEFAULT_SHORTCUT_MAP = DEFAULT_SHORTCUTS.reduce((acc, item) => {
    acc[item.action] = item.combo;
    return acc;
  }, {});

  const CODE_LANGUAGE_EXTENSIONS = {
    javascript: 'js',
    js: 'js',
    mjs: 'mjs',
    cjs: 'cjs',
    jsx: 'jsx',
    typescript: 'ts',
    ts: 'ts',
    tsx: 'tsx',
    python: 'py',
    py: 'py',
    rust: 'rs',
    rs: 'rs',
    json: 'json',
    jsonc: 'jsonc',
    shell: 'sh',
    bash: 'sh',
    sh: 'sh',
    zsh: 'sh',
    fish: 'fish',
    powershell: 'ps1',
    pwsh: 'ps1',
    ps1: 'ps1',
    batch: 'bat',
    bat: 'bat',
    cmd: 'cmd',
    vbscript: 'vbs',
    vbs: 'vbs',
    markdown: 'md',
    md: 'md',
    html: 'html',
    htm: 'htm',
    css: 'css',
    scss: 'scss',
    less: 'less',
    sql: 'sql',
    yaml: 'yml',
    yml: 'yml',
    toml: 'toml',
    go: 'go',
    golang: 'go',
    java: 'java',
    kotlin: 'kt',
    kt: 'kt',
    c: 'c',
    cpp: 'cpp',
    'c++': 'cpp',
    cxx: 'cpp',
    csharp: 'cs',
    'c#': 'cs',
    cs: 'cs',
    ruby: 'rb',
    rb: 'rb',
    php: 'php',
    lua: 'lua',
    perl: 'pl',
    xml: 'xml',
    svg: 'svg',
    diff: 'diff',
    patch: 'patch',
    ini: 'ini',
    plaintext: 'txt',
    text: 'txt',
    txt: 'txt'
  };

  const BLOCKED_CODE_SAVE_EXTENSIONS = new Set([
    'exe', 'msi', 'msix', 'msixbundle', 'appx', 'appxbundle', 'msp', 'mst', 'msu', 'msc', 'com', 'scr', 'pif', 'cpl',
    'dll', 'sys', 'ocx', 'drv', 'app', 'dmg', 'pkg', 'appimage',
    'jar', 'jnlp', 'lnk', 'url', 'website', 'desktop', 'webloc', 'scf', 'settingcontent-ms',
    'library-ms', 'searchconnector-ms', 'search-ms',
    'action', 'workflow', 'terminal', 'inetloc', 'scpt', 'scptd',
    'appref-ms', 'application', 'gadget', 'diagcab', 'xbap', 'chm',
    'deb', 'rpm', 'apk', 'ipa', 'run', 'efi', 'iso', 'img', 'vhd', 'vhdx',
    'pyz', 'pyzw'
  ]);

  function normalizeLang(lang) {
    const raw = String(lang == null ? '' : lang).trim();
    if (!raw) return 'zh-CN';
    const low = raw.toLowerCase();
    if (low.startsWith('zh-tw') || low.startsWith('zh-hk')) return 'zh-TW';
    if (low.startsWith('zh')) return 'zh-CN';
    if (low.startsWith('en')) return 'en';
    return raw;
  }

  function getCopy(lang) {
    const norm = normalizeLang(lang);
    if (typeof __AG_LOCALIZE_DICT__ === 'function') {
      try {
        return __AG_LOCALIZE_DICT__(norm, CMD_PALETTE_I18N, 'cmdPalette');
      } catch { }
    }
    return CMD_PALETTE_I18N[norm] || CMD_PALETTE_I18N.en;
  }

  function escapeHtml(text) {
    return String(text == null ? '' : text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function renderHighlightedHtml(text, highlights) {
    const src = String(text == null ? '' : text);
    const list = Array.isArray(highlights)
      ? highlights
        .filter((h) => h && Number.isFinite(h.start) && Number.isFinite(h.end) && h.start >= 0 && h.end <= src.length && h.end > h.start)
        .sort((a, b) => a.start - b.start)
      : [];
    if (!list.length) return escapeHtml(src);
    let out = '';
    let cursor = 0;
    for (const h of list) {
      if (h.start < cursor) continue;
      out += escapeHtml(src.slice(cursor, h.start));
      out += `<mark class="ag-cp-hl">${escapeHtml(src.slice(h.start, h.end))}</mark>`;
      cursor = h.end;
    }
    out += escapeHtml(src.slice(cursor));
    return out;
  }

  function normalizeLocalTag(rawTag) {
    let s = String(rawTag == null ? '' : rawTag).trim();
    if (!s) return '';
    s = s.replace(/^#+/, '').trim();
    if (!s) return '';
    s = s.replace(/[\s,，、;；]+/g, '-');
    s = s.replace(/^-+|-+$/g, '');
    return s.slice(0, 32).toLowerCase();
  }

  function isTestEnvironment(env) {
    const source = env || {};
    if (String(source.AG_METER_TEST_MODE || '').trim() === '1') return true;
    return Boolean(source.NODE_TEST_CONTEXT && String(source.NODE_TEST_CONTEXT).trim());
  }

  function normalizeShortcut(rawCombo) {
    const raw = String(rawCombo == null ? '' : rawCombo).trim();
    if (!raw) return '';
    const parts = raw.split('+').map((p) => p.trim()).filter(Boolean);
    if (parts.length < 2) {
      const onlyKey = parts[0] || '';
      if (!/^F(?:[1-9]|1[0-2])$/i.test(onlyKey)) return '';
      return onlyKey.toUpperCase();
    }
    const mods = new Set();
    for (const part of parts.slice(0, -1)) {
      const lower = part.toLowerCase();
      if (lower === 'ctrl' || lower === 'control') mods.add('Ctrl');
      else if (lower === 'alt' || lower === 'option') mods.add('Alt');
      else if (lower === 'shift') mods.add('Shift');
      else if (lower === 'meta' || lower === 'cmd' || lower === 'command' || lower === 'win' || lower === 'super') mods.add('Meta');
      else return '';
    }
    let key = parts[parts.length - 1];
    if (key.length === 1) {
      key = key.toUpperCase();
    } else {
      const keyMap = {
        escape: 'Esc',
        esc: 'Esc',
        space: 'Space',
        spacebar: 'Space',
        enter: 'Enter',
        tab: 'Tab',
        backspace: 'Backspace',
        delete: 'Delete',
        arrowup: 'Up',
        arrowdown: 'Down',
        arrowleft: 'Left',
        arrowright: 'Right',
        up: 'Up',
        down: 'Down',
        left: 'Left',
        right: 'Right'
      };
      key = keyMap[key.toLowerCase()] || (key.charAt(0).toUpperCase() + key.slice(1));
    }
    const order = ['Ctrl', 'Alt', 'Shift', 'Meta'];
    const orderedMods = order.filter((m) => mods.has(m));
    const hasStrongMod = mods.has('Ctrl') || mods.has('Alt') || mods.has('Meta');
    if (!hasStrongMod && !/^F(?:[1-9]|1[0-2])$/i.test(key)) return '';
    return orderedMods.concat([key]).join('+');
  }

  function eventToShortcut(event) {
    if (!event || typeof event !== 'object') return '';
    const keyRaw = event.key != null ? String(event.key) : '';
    const codeRaw = event.code != null ? String(event.code) : '';
    if (['Control', 'Alt', 'Shift', 'Meta', 'OS', 'AltGraph', 'Dead', 'Unidentified', 'Process'].includes(keyRaw)) return '';
    let key = keyRaw;
    if (!key || key === 'Unidentified') {
      key = codeRaw.replace(/^Key/, '').replace(/^Digit/, '');
    }
    if (codeRaw === 'BracketLeft') key = '[';
    if (codeRaw === 'BracketRight') key = ']';
    if (codeRaw === 'Space' || key === ' ') key = 'Space';
    if (key.length === 1) key = key.toUpperCase();
    const parts = [];
    if (event.ctrlKey) parts.push('Ctrl');
    if (event.altKey) parts.push('Alt');
    if (event.shiftKey) parts.push('Shift');
    if (event.metaKey) parts.push('Meta');
    if (!parts.length) return '';
    return normalizeShortcut(parts.concat([key]).join('+'));
  }

  function findShortcutConflicts(shortcutsMap) {
    const groups = new Map();
    for (const [action, rawCombo] of Object.entries(shortcutsMap || {})) {
      const combo = normalizeShortcut(rawCombo);
      if (!combo) continue;
      if (!groups.has(combo)) groups.set(combo, []);
      groups.get(combo).push(action);
    }
    const conflicts = [];
    for (const [shortcut, actions] of groups.entries()) {
      if (actions.length > 1) conflicts.push({ shortcut, actions });
    }
    return conflicts;
  }

  function createMemoryStorage() {
    const map = new Map();
    return {
      getItem(key) {
        return map.has(String(key)) ? map.get(String(key)) : null;
      },
      setItem(key, value) {
        map.set(String(key), String(value));
      },
      removeItem(key) {
        map.delete(String(key));
      }
    };
  }

  function resolveStorage(candidate) {
    if (candidate && typeof candidate.getItem === 'function' && typeof candidate.setItem === 'function') {
      return candidate;
    }
    try {
      if (rootScope && rootScope.localStorage && typeof rootScope.localStorage.getItem === 'function') {
        return rootScope.localStorage;
      }
    } catch { }
    return createMemoryStorage();
  }

  function createShortcutManager(options = {}) {
    const storage = resolveStorage(options.storage);
    const storageKey = options.storageKey || SHORTCUTS_STORAGE_KEY;
    const defaults = { ...DEFAULT_SHORTCUT_MAP, ...(options.defaults || {}) };
    let overrides = loadOverrides();

    function loadOverrides() {
      try {
        const raw = storage.getItem(storageKey);
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        const source = parsed && parsed.overrides && typeof parsed.overrides === 'object' ? parsed.overrides : {};
        const clean = {};
        for (const [action, combo] of Object.entries(source)) {
          if (!(action in defaults)) continue;
          const normalized = normalizeShortcut(combo);
          if (normalized) clean[action] = normalized;
        }
        return clean;
      } catch {
        return {};
      }
    }

    function persist() {
      try {
        storage.setItem(storageKey, JSON.stringify({ version: 1, overrides }));
        return true;
      } catch {
        return false;
      }
    }

    function getAll() {
      const out = {};
      for (const action of Object.keys(defaults)) {
        const fallback = normalizeShortcut(defaults[action]) || defaults[action];
        out[action] = overrides[action] || fallback;
      }
      return out;
    }

    function get(action) {
      return getAll()[action] || '';
    }

    function set(action, comboRaw) {
      if (!(action in defaults)) return { ok: false, error: 'UNKNOWN_ACTION', action };
      const combo = normalizeShortcut(comboRaw);
      if (!combo) return { ok: false, error: 'INVALID_SHORTCUT', action };
      const all = getAll();
      for (const [other, otherCombo] of Object.entries(all)) {
        if (other !== action && otherCombo === combo) {
          return { ok: false, error: 'SHORTCUT_CONFLICT', conflictWith: other, shortcut: combo, action };
        }
      }
      const defaultCombo = normalizeShortcut(defaults[action]) || defaults[action];
      if (combo === defaultCombo) delete overrides[action];
      else overrides[action] = combo;
      persist();
      return { ok: true, action, shortcut: combo };
    }

    function record(action, eventOrCombo) {
      const combo = typeof eventOrCombo === 'string'
        ? normalizeShortcut(eventOrCombo)
        : eventToShortcut(eventOrCombo);
      if (!combo) return { ok: false, error: 'INVALID_SHORTCUT', action };
      return set(action, combo);
    }

    function resetAction(action) {
      if (!(action in defaults)) return { ok: false, error: 'UNKNOWN_ACTION', action };
      if (Object.prototype.hasOwnProperty.call(overrides, action)) {
        delete overrides[action];
        persist();
      }
      return { ok: true, action, shortcut: get(action) };
    }

    function resetAll() {
      overrides = {};
      persist();
      return { ok: true, shortcuts: getAll() };
    }

    function match(event) {
      const combo = eventToShortcut(event);
      if (!combo) return null;
      const all = getAll();
      for (const [action, value] of Object.entries(all)) {
        if (value === combo) return action;
      }
      return null;
    }

    function getConflicts() {
      return findShortcutConflicts(getAll());
    }

    return {
      storageKey,
      defaults: { ...defaults },
      getAll,
      get,
      set,
      record,
      resetAction,
      resetAll,
      match,
      getConflicts
    };
  }

  function resolveLegacyCommandAlias(cmd) {
    if (!cmd || !cmd.legacySuffix) return '';
    return `${LEGACY_SESSION_CMD_PREFIX}${cmd.legacySuffix}`;
  }

  function findCommandDefinition(rawCommandId) {
    const id = String(rawCommandId == null ? '' : rawCommandId).trim();
    if (!id) return null;
    return COMMANDS.find((item) => item.id === id || resolveLegacyCommandAlias(item) === id) || null;
  }

  function resolveCmdTitle(cmd, copyDict) {
    if (cmd.labelKey && copyDict && copyDict[cmd.labelKey]) return copyDict[cmd.labelKey];
    if (cmd.title) return cmd.title;
    return cmd.zh || cmd.en || cmd.id || '';
  }

  function toCommandView(cmd, lang) {
    const copyDict = getCopy(lang);
    const primaryTitle = resolveCmdTitle(cmd, copyDict);
    const altDesc = (cmd.en && primaryTitle !== cmd.en) ? cmd.en : (cmd.zh && primaryTitle !== cmd.zh ? cmd.zh : (cmd.en || primaryTitle));
    const legacyAlias = resolveLegacyCommandAlias(cmd);
    return {
      id: legacyAlias || cmd.id,
      canonicalId: cmd.id,
      group: cmd.group || 'general',
      title: primaryTitle,
      description: altDesc,
      keywords: Array.isArray(cmd.keywords) ? cmd.keywords.slice() : [],
      hasHandler: Boolean(cmd.handler || cmd.internal)
    };
  }

  function filterCommands(rawQuery, options = {}) {
    const lang = normalizeLang(options.lang);
    const copyDict = getCopy(lang);
    const query = String(rawQuery == null ? '' : rawQuery).trim().toLowerCase().replace(/^>+/, '').trim();
    const list = Array.isArray(options.commands) ? options.commands : COMMANDS;
    if (!query) {
      return list.map((cmd) => ({ cmd, score: 0 }))
        .sort((a, b) => a.score - b.score)
        .map((entry) => toCommandView(entry.cmd, lang));
    }
    const tokens = query.split(/\s+/).filter(Boolean);
    const scored = [];
    for (const cmd of list) {
      const title = resolveCmdTitle(cmd, copyDict);
      const zhAlias = (cmd.labelKey && CMD_PALETTE_I18N['zh-CN'][cmd.labelKey]) || cmd.zh || '';
      const legacyAlias = resolveLegacyCommandAlias(cmd);
      const haystack = [cmd.id, legacyAlias, title, zhAlias, cmd.en || '', cmd.handler || '', cmd.internal || '', ...(cmd.keywords || [])]
        .join(' ')
        .toLowerCase();
      if (!tokens.every((token) => haystack.includes(token))) continue;
      let score = 0;
      const lowerTitle = title.toLowerCase();
      if (lowerTitle.startsWith(tokens[0])) score += 20;
      else if (lowerTitle.includes(tokens[0])) score += 10;
      if (cmd.id.toLowerCase().includes(query) || (legacyAlias && legacyAlias.toLowerCase().includes(query))) score += 5;
      scored.push({ cmd, score });
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.map((entry) => toCommandView(entry.cmd, lang));
  }

  const BOOKMARK_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const PSEUDO_SESSION_ID_SET = new Set(['default', '_new', 'new', 'home', 'null', 'undefined', '.', '..']);
  const PANE_SLOT_ID_RE = /^(?:main[-_:]?pane|pane[-_:]?\d+|split[-_:]?pane[-_:]?\d*)$/i;
  const MAX_BOOKMARK_PREVIEW_CHARS = 240;
  const MAX_BOOKMARK_POSITION_INDEX = 10000000;

  function normalizeBookmarkCascadeId(raw) {
    const value = String(raw == null ? '' : raw).trim();
    if (!value) return '';
    const lower = value.toLowerCase();
    if (PSEUDO_SESSION_ID_SET.has(lower) || PANE_SLOT_ID_RE.test(value)) return '';
    if (value.includes('+') || value.includes('..') || /[/?#\\\s]/.test(value)) return '';
    if (BOOKMARK_UUID_RE.test(value)) return lower;
    return value.length <= 160 ? value : '';
  }

  function parseNonNegBookmarkPosition(raw) {
    if (raw == null || raw === '') return null;
    const num = Number(raw);
    if (!Number.isFinite(num)) return null;
    const trunc = Math.trunc(num);
    if (trunc < 0 || trunc > MAX_BOOKMARK_POSITION_INDEX) return null;
    return trunc;
  }

  function makeBookmarkId(cascadeId, stepIndex, turnIndex) {
    const cid = normalizeBookmarkCascadeId(cascadeId);
    if (!cid) return '';
    const normStep = parseNonNegBookmarkPosition(stepIndex);
    if (normStep != null) {
      return `${cid}:s${normStep}`;
    }
    const normTurn = parseNonNegBookmarkPosition(turnIndex);
    return `${cid}:t${normTurn != null ? normTurn : 0}`;
  }

  function normalizeBookmark(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const cascadeId = normalizeBookmarkCascadeId(raw.cascadeId != null ? raw.cascadeId : raw.sessionId);
    if (!cascadeId) return null;
    const stepIndex = parseNonNegBookmarkPosition(raw.stepIndex);
    const turnIndex = parseNonNegBookmarkPosition(raw.turnIndex);
    if (stepIndex == null && turnIndex == null) return null;
    const role = raw.role === 'assistant' ? 'assistant' : 'user';
    const preview = String(raw.preview != null ? raw.preview : (raw.text != null ? raw.text : ''))
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, MAX_BOOKMARK_PREVIEW_CHARS);
    const createdAt = raw.createdAt != null && Number.isFinite(Number(raw.createdAt)) && Number(raw.createdAt) >= 0
      ? Math.trunc(Number(raw.createdAt))
      : null;
    const canonicalId = makeBookmarkId(cascadeId, stepIndex, turnIndex);
    if (!canonicalId) return null;
    return {
      id: canonicalId,
      cascadeId,
      stepIndex,
      turnIndex,
      role,
      preview,
      createdAt
    };
  }

  function createBookmarkStore(options = {}) {
    const storage = resolveStorage(options.storage);
    const storageKey = options.storageKey || BOOKMARKS_STORAGE_KEY;
    const migratedStorageKey = `${storageKey}:disk_migrated_v1`;
    let bookmarks = load();

    function isDiskMigrated() {
      try {
        return storage.getItem(migratedStorageKey) === '1';
      } catch {
        return false;
      }
    }

    function markDiskMigrated() {
      try {
        if (storage.getItem(migratedStorageKey) !== '1') {
          storage.setItem(migratedStorageKey, '1');
        }
        return true;
      } catch {
        return false;
      }
    }

    function load() {
      try {
        const raw = storage.getItem(storageKey);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        const list = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.bookmarks) ? parsed.bookmarks : []);
        const seen = new Set();
        const out = [];
        for (const item of list) {
          const bm = normalizeBookmark(item);
          if (!bm || seen.has(bm.id)) continue;
          seen.add(bm.id);
          out.push(bm);
        }
        return out;
      } catch {
        return [];
      }
    }

    function persist() {
      try {
        storage.setItem(storageKey, JSON.stringify({ version: 1, bookmarks }));
        return true;
      } catch {
        return false;
      }
    }

    function sortBookmarks(list) {
      return list.slice().sort((a, b) => {
        const cidCmp = String(a.cascadeId || '').localeCompare(String(b.cascadeId || ''));
        if (cidCmp !== 0) return cidCmp;
        const aStep = a.stepIndex == null ? Number.MAX_SAFE_INTEGER : a.stepIndex;
        const bStep = b.stepIndex == null ? Number.MAX_SAFE_INTEGER : b.stepIndex;
        if (aStep !== bStep) return aStep - bStep;
        const aTurn = a.turnIndex == null ? 0 : a.turnIndex;
        const bTurn = b.turnIndex == null ? 0 : b.turnIndex;
        if (aTurn !== bTurn) return aTurn - bTurn;
        return String(a.id || '').localeCompare(String(b.id || ''));
      });
    }

    function list(cascadeId) {
      const hasArg = cascadeId != null && String(cascadeId).trim().length > 0;
      const filter = hasArg ? normalizeBookmarkCascadeId(cascadeId) : '';
      if (hasArg && !filter) return [];
      const items = filter ? bookmarks.filter((bm) => bm.cascadeId === filter) : bookmarks;
      return sortBookmarks(items).map((bm) => ({ ...bm }));
    }

    function getById(id) {
      const target = String(id == null ? '' : id).trim();
      if (!target) return null;
      const hit = bookmarks.find((bm) => bm.id === target);
      return hit ? { ...hit } : null;
    }

    function find(cascadeId, stepIndex, turnIndex) {
      const cid = normalizeBookmarkCascadeId(cascadeId);
      if (!cid) return null;
      const id = makeBookmarkId(cid, stepIndex, turnIndex);
      if (!id) return null;
      const hit = bookmarks.find((bm) => bm.id === id);
      return hit ? { ...hit } : null;
    }

    function has(cascadeId, stepIndex, turnIndex) {
      return Boolean(find(cascadeId, stepIndex, turnIndex));
    }

    function add(raw) {
      const bm = normalizeBookmark(raw);
      if (!bm) return { ok: false, error: 'INVALID_BOOKMARK' };
      const existing = bookmarks.find((item) => item.id === bm.id);
      if (existing) return { ok: true, added: false, bookmark: { ...existing } };
      bookmarks.push(bm);
      persist();
      return { ok: true, added: true, bookmark: { ...bm } };
    }

    function remove(id) {
      const idx = bookmarks.findIndex((bm) => bm.id === id);
      if (idx < 0) return { ok: true, removed: false };
      const [removed] = bookmarks.splice(idx, 1);
      persist();
      return { ok: true, removed: true, bookmark: { ...removed } };
    }

    function removeByKey(cascadeId, stepIndex, turnIndex) {
      const id = makeBookmarkId(cascadeId, stepIndex, turnIndex);
      if (!id) return { ok: true, removed: false };
      return remove(id);
    }

    function toggle(raw) {
      const bm = normalizeBookmark(raw);
      if (!bm) return { ok: false, error: 'INVALID_BOOKMARK' };
      const existing = bookmarks.find((item) => item.id === bm.id);
      if (existing) {
        const res = remove(existing.id);
        return { ok: true, bookmarked: false, bookmark: { ...existing }, removed: res.removed };
      }
      bookmarks.push(bm);
      persist();
      return { ok: true, bookmarked: true, bookmark: { ...bm }, added: true };
    }

    function clear(cascadeId) {
      const hasArg = cascadeId != null && String(cascadeId).trim().length > 0;
      const filter = hasArg ? normalizeBookmarkCascadeId(cascadeId) : '';
      if (hasArg && !filter) return 0;
      const before = bookmarks.length;
      bookmarks = filter ? bookmarks.filter((bm) => bm.cascadeId !== filter) : [];
      const changed = bookmarks.length !== before;
      if (changed) persist();
      return { ok: true, changed, removedCount: before - bookmarks.length };
    }

    function getStats() {
      const bySession = new Map();
      for (const bm of bookmarks) bySession.set(bm.cascadeId, (bySession.get(bm.cascadeId) || 0) + 1);
      return { total: bookmarks.length, sessions: bySession.size };
    }

    function bookmarksListEqual(prevList, nextList) {
      if (prevList.length !== nextList.length) return false;
      for (let i = 0; i < prevList.length; i += 1) {
        const a = prevList[i];
        const b = nextList[i];
        if (
          a.id !== b.id
          || a.cascadeId !== b.cascadeId
          || a.stepIndex !== b.stepIndex
          || a.turnIndex !== b.turnIndex
          || a.role !== b.role
          || a.preview !== b.preview
          || a.createdAt !== b.createdAt
        ) {
          return false;
        }
      }
      return true;
    }

    function replaceAllWithDiff(nextList) {
      const seen = new Set();
      const out = [];
      for (const item of Array.isArray(nextList) ? nextList : []) {
        const bm = normalizeBookmark(item);
        if (!bm || seen.has(bm.id)) continue;
        seen.add(bm.id);
        out.push(bm);
      }
      const nextSorted = sortBookmarks(out);
      const prevSorted = sortBookmarks(bookmarks);
      if (bookmarksListEqual(prevSorted, nextSorted)) {
        return { changed: false, bookmarks: list() };
      }
      bookmarks = nextSorted;
      persist();
      return { changed: true, bookmarks: list() };
    }

    function replaceAll(nextList) {
      return replaceAllWithDiff(nextList).bookmarks;
    }

    function reload() {
      bookmarks = load();
      return list();
    }

    return {
      storageKey,
      list,
      getById,
      find,
      has,
      add,
      remove,
      removeByKey,
      toggle,
      clear,
      replaceAll,
      replaceAllWithDiff,
      getStats,
      reload,
      isDiskMigrated,
      markDiskMigrated
    };
  }

  function inferCodeExtension(language) {
    const raw = String(language == null ? '' : language).trim().toLowerCase();
    if (!raw || /[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(raw)) return 'txt';
    const withoutPrefix = raw.replace(/^(?:language|lang)-/, '');
    const baseSegment = withoutPrefix.split(/[\\/]/).pop() || '';
    if (Object.prototype.hasOwnProperty.call(CODE_LANGUAGE_EXTENSIONS, baseSegment)) {
      const mapped = CODE_LANGUAGE_EXTENSIONS[baseSegment];
      return BLOCKED_CODE_SAVE_EXTENSIONS.has(mapped) ? 'txt' : mapped;
    }
    const trimmedDots = baseSegment.replace(/^\.+|\.+$/g, '');
    const lastSegment = trimmedDots.includes('.') ? trimmedDots.split('.').pop() : trimmedDots;
    if (Object.prototype.hasOwnProperty.call(CODE_LANGUAGE_EXTENSIONS, lastSegment)) {
      const mapped = CODE_LANGUAGE_EXTENSIONS[lastSegment];
      return BLOCKED_CODE_SAVE_EXTENSIONS.has(mapped) ? 'txt' : mapped;
    }
    const cleaned = String(lastSegment || '').replace(/[^a-z0-9]/g, '');
    if (!cleaned || cleaned.length > 12 || BLOCKED_CODE_SAVE_EXTENSIONS.has(cleaned)) return 'txt';
    return cleaned;
  }

  function sanitizeFileBase(raw) {
    return String(raw == null ? '' : raw)
      .replace(/\.[A-Za-z0-9]{1,8}$/, '')
      .replace(/[^A-Za-z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64) || 'code-snippet';
  }

  function buildCodeBlockFileName(language, options = {}) {
    const ext = inferCodeExtension(language);
    const base = sanitizeFileBase(options.baseName || 'code-snippet');
    const stamp = options.timestamp != null ? options.timestamp : Date.now();
    return `${base}-${stamp}.${ext}`;
  }

  function getArtifactMessageText(message) {
    if (typeof message === 'string') return message;
    if (!message || typeof message !== 'object') return '';
    const candidate = message.text != null
      ? message.text
      : (message.content != null ? message.content : (message.message != null ? message.message : message.body));
    if (typeof candidate === 'string') return candidate;
    if (Array.isArray(candidate)) {
      return candidate.map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object' && typeof part.text === 'string') return part.text;
        return '';
      }).filter(Boolean).join('\n');
    }
    if (candidate && typeof candidate === 'object' && typeof candidate.text === 'string') return candidate.text;
    return '';
  }

  function extractCodeBlocksFromText(text) {
    const lines = String(text == null ? '' : text).replace(/\r\n?/g, '\n').split('\n');
    const blocks = [];
    let inFence = false;
    let fenceMarker = '';
    let language = '';
    let buffer = [];
    for (const line of lines) {
      if (!inFence) {
        const open = line.match(/^\s{0,3}(`{3,}|~{3,})\s*([^\s`~]*)\s*$/);
        if (open) {
          inFence = true;
          fenceMarker = open[1][0];
          language = String(open[2] || '').trim().toLowerCase();
          buffer = [];
        }
        continue;
      }
      const close = line.match(/^\s{0,3}(`{3,}|~{3,})\s*$/);
      if (close && close[1][0] === fenceMarker) {
        const code = buffer.join('\n');
        if (code.trim()) {
          blocks.push({
            language: language || 'text',
            code,
            lineCount: code.split('\n').length
          });
        }
        inFence = false;
        fenceMarker = '';
        language = '';
        buffer = [];
        continue;
      }
      buffer.push(line);
    }
    return blocks;
  }

  function parseMarkdownTableRow(line) {
    let s = String(line == null ? '' : line).trim();
    if (!s.includes('|')) return null;
    if (s.startsWith('|')) s = s.slice(1);
    if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
    const cells = [];
    let cur = '';
    let escaped = false;
    for (let i = 0; i < s.length; i += 1) {
      const ch = s[i];
      if (escaped) {
        cur += ch === '|' ? '|' : `\\${ch}`;
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        escaped = true;
        continue;
      }
      if (ch === '|') {
        cells.push(cur.trim());
        cur = '';
        continue;
      }
      cur += ch;
    }
    if (escaped) cur += '\\';
    cells.push(cur.trim());
    return cells;
  }

  function escapeTsvCell(value) {
    const raw = String(value == null ? '' : value);
    if (/[\t\n\r"]/.test(raw)) {
      return `"${raw.replace(/"/g, '""')}"`;
    }
    return raw;
  }

  function tableToTsv(table) {
    const headers = table && Array.isArray(table.headers) ? table.headers : [];
    const rows = table && Array.isArray(table.rows) ? table.rows : [];
    return [headers, ...rows]
      .map((row) => (Array.isArray(row) ? row : []).map(escapeTsvCell).join('\t'))
      .join('\n');
  }

  function extractTablesFromText(text) {
    const lines = String(text == null ? '' : text).replace(/\r\n?/g, '\n').split('\n');
    const tables = [];
    let inFence = false;
    let fenceChar = '';
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      const fenceMatch = line.match(/^\s{0,3}(`{3,}|~{3,})/);
      if (fenceMatch) {
        const marker = fenceMatch[1][0];
        if (!inFence) {
          inFence = true;
          fenceChar = marker;
        } else if (fenceChar === marker) {
          inFence = false;
          fenceChar = '';
        }
        i += 1;
        continue;
      }
      if (inFence) {
        i += 1;
        continue;
      }
      const headerCells = parseMarkdownTableRow(line);
      if (headerCells && headerCells.length > 0 && i + 1 < lines.length) {
        const sepCells = parseMarkdownTableRow(lines[i + 1]);
        const isSeparator = Boolean(sepCells)
          && sepCells.length === headerCells.length
          && sepCells.every((c) => /^:?-{1,}:?$/.test(c));
        if (isSeparator) {
          const alignments = sepCells.map((c) => {
            const left = c.startsWith(':');
            const right = c.endsWith(':');
            if (left && right) return 'center';
            if (right) return 'right';
            if (left) return 'left';
            return '';
          });
          const rows = [];
          let j = i + 2;
          while (j < lines.length) {
            const raw = lines[j];
            if (!raw.trim()) break;
            const cells = parseMarkdownTableRow(raw);
            if (!cells) break;
            rows.push(headerCells.map((_, idx) => (idx < cells.length ? cells[idx] : '')));
            j += 1;
          }
          const table = {
            headers: headerCells.slice(),
            alignments,
            rows,
            rowCount: rows.length,
            columnCount: headerCells.length,
            markdown: lines.slice(i, j).join('\n')
          };
          table.tsv = tableToTsv(table);
          tables.push(table);
          i = j;
          continue;
        }
      }
      i += 1;
    }
    return tables;
  }

  function extractSessionArtifacts(messages) {
    const list = Array.isArray(messages) ? messages : [];
    const codeBlocks = [];
    const tables = [];
    for (const message of list) {
      const text = getArtifactMessageText(message);
      if (!text) continue;
      const isObj = Boolean(message && typeof message === 'object');
      const meta = isObj
        ? {
          role: message.role || '',
          stepIndex: message.stepIndex != null && Number.isFinite(Number(message.stepIndex))
            ? Math.trunc(Number(message.stepIndex))
            : null,
          turnIndex: message.turnIndex != null && Number.isFinite(Number(message.turnIndex))
            ? Math.trunc(Number(message.turnIndex))
            : null
        }
        : { role: '', stepIndex: null, turnIndex: null };
      for (const block of extractCodeBlocksFromText(text)) {
        const blockIndex = codeBlocks.length;
        codeBlocks.push({
          id: `code:${blockIndex}`,
          index: blockIndex,
          ...meta,
          language: block.language,
          code: block.code,
          lineCount: block.lineCount,
          ext: inferCodeExtension(block.language)
        });
      }
      for (const table of extractTablesFromText(text)) {
        const tableIndex = tables.length;
        tables.push({
          id: `table:${tableIndex}`,
          index: tableIndex,
          ...meta,
          headers: table.headers,
          alignments: table.alignments,
          rows: table.rows,
          rowCount: table.rowCount,
          columnCount: table.columnCount,
          markdown: table.markdown,
          tsv: table.tsv
        });
      }
    }
    return {
      codeBlocks,
      tables,
      totalCodeBlocks: codeBlocks.length,
      totalTables: tables.length,
      total: codeBlocks.length + tables.length
    };
  }

  function isElementLike(node) {
    return Boolean(node && typeof node === 'object' && (node.nodeType === 1 || typeof node.tagName === 'string'));
  }

  function hasClassToken(node, token) {
    if (!node) return false;
    if (node.classList && typeof node.classList.contains === 'function') return node.classList.contains(token);
    return new RegExp(`(?:^|\\s)${token}(?:\\s|$)`).test(String(node.className || ''));
  }

  function isPreElement(node) {
    return Boolean(node && String(node.tagName || '').toUpperCase() === 'PRE');
  }

  function getOwnCodeLines(preEl) {
    const out = [];
    if (!preEl || typeof preEl.querySelectorAll !== 'function') return out;
    const walk = (node, depth) => {
      if (!node || depth > 12) return;
      const children = toNodeArray(node.children);
      for (const ch of children) {
        if (!isElementLike(ch)) continue;
        if (isPreElement(ch)) continue;
        if (hasClassToken(ch, 'code-line')) {
          out.push(ch);
          continue;
        }
        walk(ch, depth + 1);
      }
    };
    walk(preEl, 0);
    return out;
  }

  function findOwnCodeBlock(preEl) {
    if (!preEl) return null;
    const walk = (node, depth) => {
      if (!node || depth > 10) return null;
      const children = toNodeArray(node.children);
      for (const ch of children) {
        if (!isElementLike(ch)) continue;
        if (isPreElement(ch)) continue;
        if (hasClassToken(ch, 'code-block')) return ch;
        const found = walk(ch, depth + 1);
        if (found) return found;
      }
      return null;
    };
    return walk(preEl, 0);
  }

  function extractLineText(lineEl) {
    if (!lineEl) return '';
    const content = typeof lineEl.querySelector === 'function' ? lineEl.querySelector('.line-content') : null;
    if (content) return String(content.textContent || '');
    return String(lineEl.textContent || '');
  }

  function extractCodeBlockText(preEl) {
    if (!preEl) return '';
    const lineNodes = getOwnCodeLines(preEl);
    if (lineNodes.length) return lineNodes.map(extractLineText).join('\n');
    const codeEl = findOwnCodeElement(preEl) || (typeof preEl.querySelector === 'function' ? preEl.querySelector('code') : null);
    if (codeEl) return String(codeEl.textContent || '');
    const codeBlockEl = findOwnCodeBlock(preEl);
    if (codeBlockEl) return String(codeBlockEl.textContent || '');
    return String(preEl.textContent || '');
  }

  function toNodeArray(list) {
    if (!list || typeof list.length !== 'number') return [];
    const out = [];
    for (let i = 0; i < list.length; i += 1) out.push(list[i]);
    return out;
  }

  function isCollapseBarElement(node) {
    if (!isElementLike(node) || typeof node.getAttribute !== 'function') return false;
    return node.getAttribute(COLLAPSE_BAR_ATTR) === 'true' || node.getAttribute(LEGACY_COLLAPSE_BAR_ATTR) === 'true';
  }

  function isWhitespaceTextNode(node) {
    if (!node || node.nodeType !== 3) return false;
    const raw = node.nodeValue != null ? node.nodeValue : (node.textContent || '');
    return !String(raw).trim();
  }

  function isButtonLikeElement(node) {
    if (!isElementLike(node)) return false;
    const tag = String(node.tagName || '').toUpperCase();
    if (tag === 'BUTTON') return true;
    return typeof node.getAttribute === 'function' && String(node.getAttribute('role') || '').toLowerCase() === 'button';
  }

  function isOwnCodeActionElement(node) {
    if (!isElementLike(node) || typeof node.getAttribute !== 'function') return false;
    return node.getAttribute('data-ag-cb-bar') === 'true' || node.getAttribute('data-ag-cb-action') != null;
  }

  function hasAnyNestedPre(preEl) {
    if (!preEl) return false;
    if (typeof preEl.querySelector === 'function') {
      try {
        if (preEl.querySelector('pre')) return true;
      } catch { }
    }
    const walk = (node, depth) => {
      if (!node || depth > 24) return false;
      const children = toNodeArray(node.children);
      for (const ch of children) {
        if (!isElementLike(ch)) continue;
        if (isPreElement(ch)) return true;
        if (hasClassToken(ch, 'code-line')) continue;
        if (walk(ch, depth + 1)) return true;
      }
      return false;
    };
    return walk(preEl, 0);
  }

  function findOwnCodeElement(preEl) {
    if (!preEl) return null;
    const walk = (node, depth) => {
      if (!node || depth > 12) return null;
      const children = toNodeArray(node.children);
      for (const ch of children) {
        if (!isElementLike(ch)) continue;
        if (isPreElement(ch)) continue;
        if (String(ch.tagName || '').toUpperCase() === 'CODE') return ch;
        const found = walk(ch, depth + 1);
        if (found) return found;
      }
      return null;
    };
    return walk(preEl, 0);
  }

  function findOwnCodeSurface(preEl) {
    if (!preEl) return null;
    const walk = (node, depth) => {
      if (!node || depth > 10) return null;
      const children = toNodeArray(node.children);
      for (const ch of children) {
        if (!isElementLike(ch)) continue;
        if (isPreElement(ch)) continue;
        if (hasClassToken(ch, 'md-code-surface')) return ch;
        const found = walk(ch, depth + 1);
        if (found) return found;
      }
      return null;
    };
    return walk(preEl, 0);
  }

  function containsCodeBody(node, depth = 0) {
    if (!node || depth > 8) return false;
    if (hasClassToken(node, 'code-block') || hasClassToken(node, 'code-line')) return true;
    const tag = String(node.tagName || '').toUpperCase();
    if (tag === 'CODE' || tag === 'PRE') return true;
    const children = toNodeArray(node.children);
    for (const ch of children) {
      if (!isElementLike(ch)) continue;
      if (containsCodeBody(ch, depth + 1)) return true;
    }
    return false;
  }

  function findOwnSurfaceHeader(surface) {
    if (!surface) return null;
    let scope = surface;
    for (let depth = 0; depth < 3 && scope; depth += 1) {
      const children = toNodeArray(scope.children);
      if (!children.length) return null;
      const first = children[0];
      if (!isElementLike(first)) return null;
      const tag = String(first.tagName || '').toUpperCase();
      if (tag === 'CODE' || tag === 'PRE') return null;
      if (hasClassToken(first, 'code-block') || hasClassToken(first, 'code-line')) return null;
      if (!containsCodeBody(first, 0)) {
        return first;
      }
      if (children.length === 1) {
        scope = first;
        continue;
      }
      return null;
    }
    return null;
  }

  function collectNativeButtonsInHeader(header) {
    const out = [];
    if (!header) return out;
    const walk = (node, depth) => {
      if (!node || depth > 12) return;
      const children = toNodeArray(node.children);
      for (const ch of children) {
        if (!isElementLike(ch)) continue;
        if (isOwnCodeActionElement(ch)) continue;
        if (isButtonLikeElement(ch)) {
          out.push(ch);
          continue;
        }
        walk(ch, depth + 1);
      }
    };
    walk(header, 0);
    return out;
  }

  function branchContainsNativeButton(node, depth = 0) {
    if (!isElementLike(node) || depth > 10) return false;
    if (isOwnCodeActionElement(node)) return false;
    if (isButtonLikeElement(node)) return true;
    const children = toNodeArray(node.children);
    for (const ch of children) {
      if (branchContainsNativeButton(ch, depth + 1)) return true;
    }
    return false;
  }

  const NON_LANGUAGE_HEADER_TOKENS = new Set([
    'copy', 'copied', 'mention', 'run', 'execute', 'wrap', 'unwrap',
    'expand', 'collapse', 'save', 'open', 'edit', 'editor', 'download',
    'share', 'preview', 'raw', 'code', 'line', 'lines'
  ]);

  function isHiddenOrHelperHeaderNode(node) {
    if (!isElementLike(node)) return false;
    if (hasClassToken(node, 'sr-only') || hasClassToken(node, 'visually-hidden')) return true;
    if (typeof node.getAttribute === 'function') {
      if (String(node.getAttribute('aria-hidden') || '').toLowerCase() === 'true') return true;
      if (String(node.getAttribute('role') || '').toLowerCase() === 'tooltip') return true;
    }
    return false;
  }

  function extractHeaderLanguageLabel(header) {
    if (!header) return '';
    const checkAttr = (el) => {
      if (!isElementLike(el) || typeof el.getAttribute !== 'function') return '';
      const v = el.getAttribute('data-language') || el.getAttribute('data-lang');
      return v && String(v).trim() ? String(v).trim().toLowerCase() : '';
    };
    const directAttr = checkAttr(header);
    if (directAttr) return directAttr;

    const pieces = [];
    const collectNonButtonText = (node, depth) => {
      if (!node || depth > 8) return;
      if (node.nodeType === 3) {
        const txt = String(node.nodeValue != null ? node.nodeValue : (node.textContent || '')).trim();
        if (txt) pieces.push(txt);
        return;
      }
      if (!isElementLike(node)) return;
      if (isOwnCodeActionElement(node) || isButtonLikeElement(node) || isHiddenOrHelperHeaderNode(node)) return;
      const tag = String(node.tagName || '').toUpperCase();
      if (tag === 'SVG' || tag === 'STYLE' || tag === 'SCRIPT') return;
      if (node !== header) {
        const attrVal = checkAttr(node);
        if (attrVal) {
          pieces.push(attrVal);
          return;
        }
        if (branchContainsNativeButton(node, 0)) {
          const subKids = toNodeArray(node.children);
          for (const sub of subKids) {
            if (!isElementLike(sub) || isOwnCodeActionElement(sub) || isButtonLikeElement(sub) || isHiddenOrHelperHeaderNode(sub)) continue;
            if (!branchContainsNativeButton(sub, 0)) collectNonButtonText(sub, depth + 1);
          }
          return;
        }
      }
      const childNodes = toNodeArray(node.childNodes);
      if (childNodes.length) {
        for (const cn of childNodes) collectNonButtonText(cn, depth + 1);
        return;
      }
      const children = toNodeArray(node.children);
      if (children.length) {
        for (const ch of children) collectNonButtonText(ch, depth + 1);
        return;
      }
      const leafText = String(node.textContent || '').trim();
      if (leafText) pieces.push(leafText);
    };

    collectNonButtonText(header, 0);
    const isValidLanguageToken = (token) => {
      if (!token || token.length > 24) return false;
      if (/^\d+$/.test(token)) return false;
      if (NON_LANGUAGE_HEADER_TOKENS.has(token)) return false;
      return /^[a-z0-9][a-z0-9+#._-]*$/i.test(token);
    };
    for (const rawPiece of pieces) {
      const candidate = String(rawPiece || '').trim().toLowerCase().replace(/^language-/, '');
      if (!candidate) continue;
      if (isValidLanguageToken(candidate)) {
        return candidate;
      }
      const firstToken = candidate.split(/\s+/)[0] || '';
      if (isValidLanguageToken(firstToken)) {
        return firstToken;
      }
    }
    return '';
  }

  function findDirectChildUnder(ancestor, descendant) {
    let cur = descendant;
    let guard = 0;
    while (cur && cur.parentNode && cur.parentNode !== ancestor && guard < 24) {
      cur = cur.parentNode;
      guard += 1;
    }
    return cur && cur.parentNode === ancestor ? cur : null;
  }

  function isSingleButtonTooltipWrapper(node, header) {
    if (!isElementLike(node) || node === header) return false;
    const tag = String(node.tagName || '').toUpperCase();
    const hasTooltipHint = typeof node.getAttribute === 'function' && (
      node.getAttribute('data-state') != null
      || node.getAttribute('aria-describedby') != null
      || String(node.getAttribute('role') || '').toLowerCase() === 'tooltip'
    );
    const childCount = toNodeArray(node.children).length;
    if (tag === 'SPAN' && childCount <= 1) return true;
    if (hasTooltipHint && childCount <= 1) return true;
    return false;
  }

  function findLcaWithinRoot(nodes, rootEl) {
    if (!nodes.length || !rootEl) return null;
    const chainFor = (el) => {
      const chain = [];
      let cur = el.parentNode;
      let guard = 0;
      while (cur && guard < 24) {
        chain.push(cur);
        if (cur === rootEl) break;
        cur = cur.parentNode;
        guard += 1;
      }
      return chain;
    };
    const firstChain = chainFor(nodes[0]);
    const otherSets = nodes.slice(1).map((n) => new Set(chainFor(n)));
    for (const candidate of firstChain) {
      if (otherSets.every((set) => set.has(candidate))) {
        return candidate;
      }
    }
    return rootEl;
  }

  function findNativeHeaderMountTarget(preEl) {
    const surface = findOwnCodeSurface(preEl);
    if (!surface) return null;
    let header = findOwnSurfaceHeader(surface);
    if (!header) return null;
    for (let unwrap = 0; unwrap < 2; unwrap += 1) {
      const hKids = toNodeArray(header.children);
      if (hKids.length !== 1) break;
      const only = hKids[0];
      if (!isElementLike(only) || isButtonLikeElement(only) || isOwnCodeActionElement(only)) break;
      if (isSingleButtonTooltipWrapper(only, header)) break;
      if (!branchContainsNativeButton(only, 0)) break;
      header = only;
    }
    const nativeBtns = collectNativeButtonsInHeader(header);
    if (!nativeBtns.length) return null;

    const lastBtn = nativeBtns[nativeBtns.length - 1];
    const headerChildren = toNodeArray(header.children);
    const rightBranch = findDirectChildUnder(header, lastBtn);
    if (!rightBranch) return null;

    const isActionBranch = (node) => isElementLike(node) && !isOwnCodeActionElement(node) && branchContainsNativeButton(node, 0);
    const rightBranchIdx = headerChildren.indexOf(rightBranch);

    if (rightBranch !== lastBtn && !isSingleButtonTooltipWrapper(rightBranch, header)) {
      const rightBtns = collectNativeButtonsInHeader(rightBranch);
      if (rightBtns.length >= 2) {
        const lca = findLcaWithinRoot(rightBtns, rightBranch);
        if (lca && typeof lca.insertBefore === 'function') {
          const anchorChild = findDirectChildUnder(lca, rightBtns[0]);
          if (anchorChild) {
            return {
              surface,
              header,
              container: lca,
              beforeNode: anchorChild,
              directInHeader: false
            };
          }
        }
      }
      if (rightBtns.length === 1) {
        let container = rightBtns[0].parentNode;
        let anchor = rightBtns[0];
        let guard = 0;
        while (container && container !== header && isSingleButtonTooltipWrapper(container, header) && guard < 8) {
          anchor = container;
          container = container.parentNode;
          guard += 1;
        }
        if (container && container !== header && typeof container.insertBefore === 'function') {
          const siblings = toNodeArray(container.children);
          const hasNonButtonSibling = siblings.some((sib) => sib !== anchor && !isOwnCodeActionElement(sib) && !isHiddenOrHelperHeaderNode(sib) && !branchContainsNativeButton(sib, 0));
          if (!hasNonButtonSibling) {
            return {
              surface,
              header,
              container,
              beforeNode: anchor,
              directInHeader: false
            };
          }
        }
      }
    }

    let clusterStartIdx = rightBranchIdx;
    while (clusterStartIdx > 0) {
      const prevSib = headerChildren[clusterStartIdx - 1];
      if (!prevSib || isOwnCodeActionElement(prevSib)) {
        clusterStartIdx -= 1;
        continue;
      }
      if (isActionBranch(prevSib)) {
        const prevSibChildren = toNodeArray(prevSib.children);
        const prevIsPureButtonBranch = isButtonLikeElement(prevSib)
          || isSingleButtonTooltipWrapper(prevSib, header)
          || !prevSibChildren.some((c) => !isOwnCodeActionElement(c) && !branchContainsNativeButton(c, 0));
        if (prevIsPureButtonBranch) {
          clusterStartIdx -= 1;
          continue;
        }
      }
      break;
    }
    const headerAnchor = headerChildren[clusterStartIdx] || rightBranch;
    if (headerAnchor && typeof header.insertBefore === 'function') {
      return {
        surface,
        header,
        container: header,
        beforeNode: headerAnchor,
        directInHeader: true
      };
    }
    return null;
  }

  function isExcludedCodeBlockNode(node) {
    let cur = isElementLike(node) ? node : (node && node.parentNode);
    let guard = 0;
    while (cur && isElementLike(cur) && guard < 40) {
      const id = cur.id ? String(cur.id) : '';
      if (id && (CODE_BLOCK_EXCLUDED_ROOT_IDS.has(id) || id.startsWith('ag-cm-host-'))) return true;
      const tag = String(cur.tagName || '').toUpperCase();
      if (tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'ASIDE') return true;
      if (typeof cur.getAttribute === 'function') {
        if (cur.getAttribute('data-ag-cb-ignore') === 'true') return true;
        if (cur.getAttribute('data-ag-command-palette-ignore') === 'true') return true;
        if (cur.getAttribute('data-ag-code-collapse-ignore') === 'true') return true;
        if (cur.getAttribute(COLLAPSE_BAR_ATTR) === 'true' || cur.getAttribute(LEGACY_COLLAPSE_BAR_ATTR) === 'true') return true;
        if (cur.getAttribute('data-ag-cb-bar') === 'true') return true;
        if (cur.getAttribute('data-ag-meter-ui') === 'true') return true;
        if (cur.getAttribute('data-ag-plugin-i18n') != null) return true;
        if (cur.getAttribute('data-ag-ws-owned') === 'true') return true;
        if (cur.getAttribute('data-ag-context-jump-viewer') != null) return true;
        if (cur.getAttribute('data-ag-composer-glow') != null) return true;
        if (cur.getAttribute('data-ag-typing-fx') != null) return true;
        if (cur.getAttribute('data-ag-dynbg') != null) return true;
        if (cur.getAttribute('data-ag-media-gallery') != null) return true;
        if (cur.getAttribute('data-ag-media-lightbox') != null) return true;
        if (cur.getAttribute('contenteditable') === 'true') return true;
        if (String(cur.getAttribute('role') || '').toLowerCase() === 'dialog') return true;
        const testId = String(cur.getAttribute('data-testid') || '');
        if (testId && CODE_BLOCK_EXCLUDED_TESTIDS.has(testId)) return true;
      }
      const cls = String(cur.className || '');
      if (cls) {
        if (cls.includes('ag-cbc-')) return true;
        for (const token of CODE_BLOCK_EXCLUDED_CLASSES) {
          if (hasClassToken(cur, token)) return true;
        }
      }
      cur = cur.parentNode;
      guard += 1;
    }
    const el = isElementLike(node) ? node : (node && node.parentNode);
    if (isElementLike(el) && typeof el.closest === 'function') {
      try {
        if (el.closest(CODE_BLOCK_EXCLUDED_SELECTOR)) return true;
      } catch { }
    }
    return false;
  }

  function narrowChatScopeWithoutComposer(container) {
    if (!container || typeof container.querySelector !== 'function') return container;
    let composer = null;
    try { composer = container.querySelector('[contenteditable="true"], textarea'); } catch { }
    if (!composer) return container;
    let cur = container;
    for (let depth = 0; depth < 6 && cur; depth += 1) {
      const children = toNodeArray(cur.children);
      let nextWrapper = null;
      const msgCandidates = [];
      let nonComposerContentCount = 0;
      for (const ch of children) {
        if (!isElementLike(ch) || isExcludedCodeBlockNode(ch)) continue;
        const cls = String(ch.className || '');
        if (/\bpointer-events-none\b/.test(cls)) continue;
        const hasComposer = typeof ch.contains === 'function'
          ? ch.contains(composer)
          : Boolean(typeof ch.querySelector === 'function' && ch.querySelector('[contenteditable="true"], textarea'));
        if (hasComposer) {
          nextWrapper = ch;
          continue;
        }
        nonComposerContentCount += 1;
        const tag = String(ch.tagName || '').toUpperCase();
        if (tag === 'PRE' || tag === 'CODE' || hasClassToken(ch, 'md-code-surface')) {
          continue;
        }
        const looksLikeMessages = Boolean(
          (typeof ch.querySelector === 'function' && ch.querySelector('[data-testid="agent-response"], [data-turn-index], [data-bubble-side], pre, .md-code-surface'))
          || /\b(?:overflow-y-(?:auto|scroll)|flex-grow)\b/.test(cls)
        );
        if (looksLikeMessages) {
          msgCandidates.push(ch);
        }
      }
      if (msgCandidates.length === 1 && nonComposerContentCount === 1) return msgCandidates[0];
      if (nextWrapper && nonComposerContentCount === 0) {
        cur = nextWrapper;
        continue;
      }
      break;
    }
    return container;
  }

  function resolveChatCodeScope(doc) {
    if (!doc || typeof doc.querySelector !== 'function') return null;
    for (const sel of CHAT_CODE_CONTAINER_SELECTORS) {
      let candidate = null;
      try { candidate = doc.querySelector(sel); } catch { }
      if (candidate && !isExcludedCodeBlockNode(candidate)) {
        return narrowChatScopeWithoutComposer(candidate);
      }
    }
    return null;
  }

  function detectCodeBlockLanguage(preEl) {
    if (!preEl || typeof preEl.getAttribute !== 'function') return '';
    const direct = preEl.getAttribute('data-language') || preEl.getAttribute('data-lang');
    if (direct && String(direct).trim()) return String(direct).trim().toLowerCase();
    const codeEl = findOwnCodeElement(preEl) || (typeof preEl.querySelector === 'function' ? preEl.querySelector('code') : null);
    if (codeEl) {
      const cls = String(codeEl.className || '');
      const m = cls.match(/(?:language|lang)-([a-z0-9+#]+)/i);
      if (m) return m[1].toLowerCase();
    }
    const cls = String(preEl.className || '');
    const m2 = cls.match(/(?:language|lang)-([a-z0-9+#]+)/i);
    if (m2) return m2[1].toLowerCase();
    const surface = findOwnCodeSurface(preEl);
    if (surface) {
      const header = findOwnSurfaceHeader(surface);
      const label = extractHeaderLanguageLabel(header);
      if (label) return label;
    }
    return '';
  }

  async function openCodeBlockInEditor(payload = {}, callOptions = {}) {
    const envSource = callOptions.env !== undefined
      ? callOptions.env
      : (typeof process !== 'undefined' && process.env ? process.env : {});
    if (callOptions.testMode === true || isTestEnvironment(envSource)) {
      return { ok: true, blockedInTestMode: true };
    }
    const code = String(payload.code == null ? '' : payload.code);
    if (!code.trim()) return { ok: false, error: 'EMPTY_CODE_BLOCK' };
    const language = typeof payload.language === 'string' && payload.language.trim() ? payload.language : '';
    const extHint = typeof payload.ext === 'string' && payload.ext.trim() ? payload.ext : '';
    const effectiveLangOrExt = language || extHint;
    const nowValue = typeof callOptions.now === 'function'
      ? callOptions.now()
      : (callOptions.now != null ? callOptions.now : Date.now());
    const fileName = payload.fileName || buildCodeBlockFileName(effectiveLangOrExt, { timestamp: nowValue });
    const openerPayload = extHint
      ? { code, language, ext: inferCodeExtension(extHint), fileName }
      : { code, language, fileName };
    const opener = typeof callOptions.openCodeBlock === 'function'
      ? callOptions.openCodeBlock
      : (typeof callOptions.editorBridge === 'function' ? callOptions.editorBridge
        : (callOptions.editorBridge && typeof callOptions.editorBridge.open === 'function' ? callOptions.editorBridge.open : null));
    if (opener) {
      try {
        const res = await opener(openerPayload);
        return res && typeof res === 'object' ? res : { ok: true, status: 'opened', fileName };
      } catch (err) {
        return { ok: false, error: 'OPEN_EDITOR_FAILED', detail: String(err && err.message ? err.message : err) };
      }
    }
    const fetchFn = typeof callOptions.fetch === 'function'
      ? callOptions.fetch
      : (typeof fetch === 'function' ? fetch : null);
    const backendUrl = callOptions.backendUrl || callOptions.editorBackendUrl || '';
    if (fetchFn && backendUrl) {
      try {
        const resp = await fetchFn(backendUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(openerPayload)
        });
        const data = resp && typeof resp.json === 'function' ? await resp.json() : null;
        if (data && typeof data === 'object') return data;
        return { ok: Boolean(resp && resp.ok), status: resp && resp.ok ? 'opened' : 'failed' };
      } catch (err) {
        return { ok: false, error: 'BACKEND_REQUEST_FAILED', detail: String(err && err.message ? err.message : err) };
      }
    }
    return { ok: false, error: 'OPEN_EDITOR_BACKEND_UNAVAILABLE' };
  }

  function createCodeBlockEnhancer(options = {}) {
    const doc = options.document || (rootScope && rootScope.document) || null;
    let copy = options.copy || getCopy(options.lang);
    let lang = normalizeLang(options.lang);
    const testModeResolver = () => {
      if (typeof options.testMode === 'function') return Boolean(options.testMode());
      if (options.testMode === true) return true;
      if (options.env !== undefined) return isTestEnvironment(options.env);
      return false;
    };
    const nowFn = typeof options.now === 'function' ? options.now : () => Date.now();
    const openSnippetBridge = typeof options.openSnippetInEditor === 'function'
      ? async (payload = {}) => {
        const code = String(payload.code != null ? payload.code : (payload.content != null ? payload.content : ''));
        const language = payload.language || '';
        const ext = payload.ext || inferCodeExtension(language);
        const fileName = payload.fileName || buildCodeBlockFileName(language || ext, { timestamp: nowFn() });
        const res = await options.openSnippetInEditor({ content: code, ext, language, fileName, code });
        if (res && typeof res === 'object') return res;
        return { ok: Boolean(res), status: res ? 'opened' : 'failed', fileName };
      }
      : null;
    const mountedBars = new Set();
    const mountedPres = new Set();
    const preBarMap = new WeakMap();
    const barOwnerMap = new WeakMap();
    let enabled = options.enabled !== false;

    function isInsidePluginRoot(el) {
      return isExcludedCodeBlockNode(el);
    }

    function makeIconButton(action, iconSvg, label, btnOpts = {}) {
      if (!doc || typeof doc.createElement !== 'function') return null;
      const iconOnly = Boolean(btnOpts.iconOnly);
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = iconOnly ? 'ag-cb-btn is-icon-only' : 'ag-cb-btn';
      btn.setAttribute('data-ag-cb-action', action);
      btn.setAttribute('title', label);
      btn.setAttribute('aria-label', label);
      btn.innerHTML = iconOnly ? iconSvg : `${iconSvg}<span>${escapeHtml(label)}</span>`;
      return btn;
    }

    function findImmediateCollapseBar(preEl) {
      let cur = preEl ? preEl.nextSibling : null;
      let guard = 0;
      while (cur && isWhitespaceTextNode(cur) && guard < 16) {
        cur = cur.nextSibling;
        guard += 1;
      }
      return isCollapseBarElement(cur) ? cur : null;
    }

    function findImmediateExternalActionBar(preEl) {
      let cur = preEl ? preEl.nextSibling : null;
      let guard = 0;
      while (cur && isWhitespaceTextNode(cur) && guard < 16) {
        cur = cur.nextSibling;
        guard += 1;
      }
      if (isElementLike(cur) && typeof cur.getAttribute === 'function' && cur.getAttribute('data-ag-cb-bar') === 'true') {
        return cur;
      }
      return null;
    }

    function isNodeConnected(node) {
      if (!node || !node.parentNode) return false;
      if (typeof node.isConnected === 'boolean') return node.isConnected;
      return true;
    }

    function mountActions(preEl) {
      if (!enabled) return false;
      if (!preEl || typeof preEl.getAttribute !== 'function') return false;
      if (isInsidePluginRoot(preEl)) return false;
      if (hasAnyNestedPre(preEl)) return false;

      if (preEl.getAttribute(ENHANCED_PRE_ATTR) === 'true') {
        const trackedBar = preBarMap.get(preEl);
        const trackedPlacement = trackedBar && typeof trackedBar.getAttribute === 'function'
          ? trackedBar.getAttribute('data-ag-cb-placement')
          : '';
        if (
          trackedBar
          && (trackedPlacement === 'fallback-bar' || trackedPlacement === 'collapse-bar')
          && findNativeHeaderMountTarget(preEl)
        ) {
          mountedBars.delete(trackedBar);
          barOwnerMap.delete(trackedBar);
          if (trackedBar.parentNode && typeof trackedBar.parentNode.removeChild === 'function') {
            trackedBar.parentNode.removeChild(trackedBar);
          }
          preBarMap.delete(preEl);
          if (typeof preEl.removeAttribute === 'function') preEl.removeAttribute(ENHANCED_PRE_ATTR);
          mountedPres.delete(preEl);
        } else {
          if (trackedBar && isNodeConnected(trackedBar)) return false;
          if (trackedBar) {
            mountedBars.delete(trackedBar);
            barOwnerMap.delete(trackedBar);
            preBarMap.delete(preEl);
          }
          const existingInline = findImmediateExternalActionBar(preEl);
          if (existingInline) return false;
          const existingCollapse = findImmediateCollapseBar(preEl);
          if (existingCollapse && typeof existingCollapse.querySelector === 'function' && existingCollapse.querySelector('[data-ag-cb-bar="true"]')) {
            return false;
          }
          const ownSurface = findOwnCodeSurface(preEl);
          if (ownSurface && typeof ownSurface.querySelector === 'function' && ownSurface.querySelector('[data-ag-cb-bar="true"]')) {
            return false;
          }
          if (typeof preEl.removeAttribute === 'function') preEl.removeAttribute(ENHANCED_PRE_ATTR);
          mountedPres.delete(preEl);
        }
      }

      if (!doc || typeof doc.createElement !== 'function') return false;

      const runAction = (action) => {
        if (action === 'save') {
          const code = extractCodeBlockText(preEl);
          const language = detectCodeBlockLanguage(preEl);
          return api.saveCodeBlock({ code, language, pre: preEl });
        }
        return api.openCodeBlockWithEditor({
          code: extractCodeBlockText(preEl),
          language: detectCodeBlockLanguage(preEl),
          pre: preEl
        });
      };

      const bindButtons = (saveBtn, editorBtn) => {
        saveBtn.addEventListener('click', (event) => {
          if (event && typeof event.stopPropagation === 'function') event.stopPropagation();
          if (event && typeof event.preventDefault === 'function') event.preventDefault();
          try {
            void Promise.resolve(runAction('save')).catch(() => {});
          } catch { }
        });
        editorBtn.addEventListener('click', (event) => {
          if (event && typeof event.stopPropagation === 'function') event.stopPropagation();
          if (event && typeof event.preventDefault === 'function') event.preventDefault();
          try {
            void Promise.resolve(runAction('open-editor')).catch(() => {});
          } catch { }
        });
      };

      const headerTarget = findNativeHeaderMountTarget(preEl);
      if (headerTarget && headerTarget.container && typeof headerTarget.container.insertBefore === 'function') {
        if (typeof headerTarget.header.querySelector === 'function' && headerTarget.header.querySelector('[data-ag-cb-bar="true"]')) {
          preEl.setAttribute(ENHANCED_PRE_ATTR, 'true');
          mountedPres.add(preEl);
          return false;
        }
        const bar = doc.createElement('span');
        bar.className = headerTarget.directInHeader ? 'ag-cb-bar is-header is-header-direct' : 'ag-cb-bar is-header';
        bar.setAttribute('data-ag-cb-bar', 'true');
        bar.setAttribute('data-ag-cb-placement', 'header');
        bar.setAttribute('data-ag-cb-ignore', 'true');
        bar.setAttribute('data-ag-code-collapse-ignore', 'true');
        const saveBtn = makeIconButton('save', ICONS.download, copy.saveCode, { iconOnly: true });
        const editorBtn = makeIconButton('open-editor', ICONS.editor, copy.openEditor, { iconOnly: true });
        if (!saveBtn || !editorBtn) return false;
        bar.appendChild(saveBtn);
        bar.appendChild(editorBtn);
        bindButtons(saveBtn, editorBtn);
        headerTarget.container.insertBefore(bar, headerTarget.beforeNode);
        mountedBars.add(bar);
        preBarMap.set(preEl, bar);
        barOwnerMap.set(bar, preEl);
        preEl.setAttribute(ENHANCED_PRE_ATTR, 'true');
        mountedPres.add(preEl);
        return true;
      }

      const parent = preEl.parentNode || preEl.parentElement;
      if (!parent || typeof parent.insertBefore !== 'function') return false;

      const collapseBar = findImmediateCollapseBar(preEl);
      if (collapseBar && typeof collapseBar.querySelector === 'function' && collapseBar.querySelector('[data-ag-cb-bar="true"]')) {
        preEl.setAttribute(ENHANCED_PRE_ATTR, 'true');
        mountedPres.add(preEl);
        return false;
      }
      if (!collapseBar && findImmediateExternalActionBar(preEl)) {
        preEl.setAttribute(ENHANCED_PRE_ATTR, 'true');
        mountedPres.add(preEl);
        return false;
      }

      const bar = doc.createElement('div');
      bar.className = 'ag-cb-bar';
      bar.setAttribute('data-ag-cb-bar', 'true');
      bar.setAttribute('data-ag-cb-ignore', 'true');
      bar.setAttribute('data-ag-code-collapse-ignore', 'true');
      const saveBtn = makeIconButton('save', ICONS.download, copy.saveCode, { iconOnly: false });
      const editorBtn = makeIconButton('open-editor', ICONS.editor, copy.openEditor, { iconOnly: false });
      if (!saveBtn || !editorBtn) return false;
      bar.appendChild(saveBtn);
      bar.appendChild(editorBtn);
      bindButtons(saveBtn, editorBtn);

      if (collapseBar && typeof collapseBar.appendChild === 'function') {
        bar.className = 'ag-cb-bar is-inline';
        bar.setAttribute('data-ag-cb-placement', 'collapse-bar');
        const actionsHost = typeof collapseBar.querySelector === 'function' ? collapseBar.querySelector('.ag-cc-actions') : null;
        if (actionsHost && typeof actionsHost.insertBefore === 'function') {
          const firstAction = actionsHost.firstChild || (toNodeArray(actionsHost.children)[0] || null);
          if (firstAction) actionsHost.insertBefore(bar, firstAction);
          else actionsHost.appendChild(bar);
        } else {
          collapseBar.appendChild(bar);
        }
        mountedBars.add(bar);
      } else {
        bar.setAttribute('data-ag-cb-placement', 'fallback-bar');
        const nextNode = preEl.nextSibling || null;
        if (nextNode) {
          parent.insertBefore(bar, nextNode);
        } else {
          parent.appendChild(bar);
        }
        mountedBars.add(bar);
      }

      preBarMap.set(preEl, bar);
      barOwnerMap.set(bar, preEl);
      preEl.setAttribute(ENHANCED_PRE_ATTR, 'true');
      mountedPres.add(preEl);
      return true;
    }

    function isNodeDetachedFromScope(node, scope) {
      if (!node || !node.parentNode) return true;
      if (typeof node.isConnected === 'boolean' && !node.isConnected) {
        if (scope && typeof scope.contains === 'function' && scope.contains(node)) {
          return false;
        }
        return true;
      }
      return false;
    }

    function pruneDisconnected(scope) {
      for (const pre of Array.from(mountedPres)) {
        if (!isNodeDetachedFromScope(pre, scope)) continue;
        const trackedBar = preBarMap.get(pre);
        if (trackedBar) {
          mountedBars.delete(trackedBar);
          barOwnerMap.delete(trackedBar);
          if (!isNodeDetachedFromScope(trackedBar, scope) && trackedBar.parentNode && typeof trackedBar.parentNode.removeChild === 'function') {
            trackedBar.parentNode.removeChild(trackedBar);
          }
          preBarMap.delete(pre);
        }
        mountedPres.delete(pre);
      }
      for (const bar of Array.from(mountedBars)) {
        if (isNodeDetachedFromScope(bar, scope)) {
          mountedBars.delete(bar);
          barOwnerMap.delete(bar);
        }
      }
    }

    function enhanceAll(scope) {
      if (!enabled) return 0;
      pruneDisconnected(scope);
      const target = scope || resolveChatCodeScope(doc) || doc;
      if (!target || typeof target.querySelectorAll !== 'function') return 0;
      const pres = target.querySelectorAll('pre');
      let count = 0;
      for (const pre of pres) {
        if (mountActions(pre)) count += 1;
      }
      return count;
    }

    function refreshMountedButtonCopy() {
      for (const bar of Array.from(mountedBars)) {
        if (!bar || bar.isConnected === false) {
          if (bar && bar.isConnected === false) mountedBars.delete(bar);
          continue;
        }
        if (typeof bar.querySelector !== 'function') continue;
        const saveBtn = bar.querySelector('[data-ag-cb-action="save"]');
        const editorBtn = bar.querySelector('[data-ag-cb-action="open-editor"]');
        if (saveBtn) {
          saveBtn.setAttribute('title', copy.saveCode);
          saveBtn.setAttribute('aria-label', copy.saveCode);
          if (!hasClassToken(saveBtn, 'is-icon-only')) {
            saveBtn.innerHTML = `${ICONS.download}<span>${escapeHtml(copy.saveCode)}</span>`;
          }
        }
        if (editorBtn) {
          editorBtn.setAttribute('title', copy.openEditor);
          editorBtn.setAttribute('aria-label', copy.openEditor);
          if (!hasClassToken(editorBtn, 'is-icon-only')) {
            editorBtn.innerHTML = `${ICONS.editor}<span>${escapeHtml(copy.openEditor)}</span>`;
          }
        }
      }
    }

    function setEnabled(nextEnabled, opts = {}) {
      const normalized = Boolean(nextEnabled);
      if (enabled === normalized) return enabled;
      enabled = normalized;
      if (!enabled) {
        dispose();
      } else if (opts.scan !== false) {
        enhanceAll();
      }
      return enabled;
    }

    async function openCodeBlockWithEditor(payload = {}) {
      const pre = payload.pre || null;
      const code = payload.code != null ? String(payload.code) : extractCodeBlockText(pre);
      const language = payload.language != null ? payload.language : detectCodeBlockLanguage(pre);
      const extHint = typeof payload.ext === 'string' && payload.ext.trim() ? payload.ext : '';
      const isTest = testModeResolver();
      if (isTest) return { ok: true, blockedInTestMode: true };
      const result = await openCodeBlockInEditor(
        {
          code,
          language,
          ...(extHint ? { ext: extHint } : {}),
          fileName: payload.fileName || buildCodeBlockFileName(language || extHint, { timestamp: nowFn() }),
          pre
        },
        {
          env: { AG_METER_TEST_MODE: '0', NODE_TEST_CONTEXT: '' },
          testMode: false,
          now: nowFn(),
          openCodeBlock: options.openCodeBlock,
          editorBridge: options.editorBridge || openSnippetBridge,
          fetch: options.fetch,
          backendUrl: options.editorBackendUrl,
          editorBackendUrl: options.editorBackendUrl
        }
      );
      return result;
    }

    async function saveCodeBlock(payload = {}) {
      const pre = payload.pre || null;
      const code = String(payload.code != null ? payload.code : extractCodeBlockText(pre));
      if (!code) return { ok: false, error: 'EMPTY_CODE_BLOCK' };
      const language = payload.language != null ? payload.language : detectCodeBlockLanguage(pre);
      const ext = inferCodeExtension(language);
      const fileName = payload.fileName || buildCodeBlockFileName(language, { timestamp: nowFn() });
      if (typeof options.onSaveCodeBlock === 'function') {
        return options.onSaveCodeBlock({ code, language, ext, fileName, pre });
      }
      if (testModeResolver()) return { ok: true, blockedInTestMode: true, fileName, ext };
      const BlobCtor = rootScope && typeof rootScope.Blob === 'function' ? rootScope.Blob : null;
      const urlApi = rootScope && rootScope.URL && typeof rootScope.URL.createObjectURL === 'function' ? rootScope.URL : null;
      if (!doc || !BlobCtor || !urlApi) return { ok: false, error: 'DOWNLOAD_UNAVAILABLE' };
      const blob = new BlobCtor([code], { type: 'text/plain;charset=utf-8' });
      const url = urlApi.createObjectURL(blob);
      const anchor = doc.createElement('a');
      anchor.href = url;
      anchor.download = fileName;
      const host = doc.body || doc.documentElement;
      if (host && typeof host.appendChild === 'function') {
        host.appendChild(anchor);
        if (typeof anchor.click === 'function') anchor.click();
        if (typeof host.removeChild === 'function') host.removeChild(anchor);
      }
      const revoke = rootScope && typeof rootScope.setTimeout === 'function' ? rootScope.setTimeout : null;
      if (revoke && typeof urlApi.revokeObjectURL === 'function') revoke(() => urlApi.revokeObjectURL(url), 1000);
      return { ok: true, blockedInTestMode: false, saved: true, fileName, ext };
    }

    function isTrackedBar(node) {
      if (!node || !mountedBars.size) return false;
      if (mountedBars.has(node)) return true;
      if (isElementLike(node) && typeof node.querySelectorAll === 'function') {
        try {
          const nested = node.querySelectorAll('[data-ag-cb-bar="true"]');
          for (const el of nested) {
            if (mountedBars.has(el)) return true;
          }
        } catch { }
      }
      return false;
    }

    function findOwnerPreForBar(node) {
      if (!node) return null;
      if (barOwnerMap.has(node)) return barOwnerMap.get(node);
      if (isElementLike(node) && typeof node.querySelectorAll === 'function') {
        try {
          const nested = node.querySelectorAll('[data-ag-cb-bar="true"]');
          for (const el of nested) {
            if (barOwnerMap.has(el)) return barOwnerMap.get(el);
          }
        } catch { }
      }
      return null;
    }

    function isTrackedPre(node) {
      if (!node || !mountedPres.size) return false;
      if (mountedPres.has(node)) return true;
      if (isElementLike(node) && typeof node.querySelectorAll === 'function') {
        try {
          const nested = node.querySelectorAll('pre');
          for (const el of nested) {
            if (mountedPres.has(el)) return true;
          }
        } catch { }
      }
      return false;
    }

    function dispose() {
      const barsSnapshot = Array.from(mountedBars);
      mountedBars.clear();
      for (const bar of barsSnapshot) {
        barOwnerMap.delete(bar);
        if (bar && bar.parentNode && typeof bar.parentNode.removeChild === 'function') {
          bar.parentNode.removeChild(bar);
        }
      }
      for (const pre of mountedPres) {
        preBarMap.delete(pre);
        if (pre && typeof pre.removeAttribute === 'function') {
          pre.removeAttribute(ENHANCED_PRE_ATTR);
        }
        if (pre && typeof pre.getAttribute === 'function' && pre.getAttribute(ENHANCED_PRE_ATTR) === 'true') {
          pre.removeAttribute(ENHANCED_PRE_ATTR);
        }
      }
      mountedPres.clear();
    }

    const api = {
      mountPre: mountActions,
      enhanceAll,
      pruneDisconnected,
      saveCodeBlock,
      openCodeBlockWithEditor,
      openCodeBlockInEditor: (payload, callOptions) => openCodeBlockInEditor(payload, callOptions),
      isEnabled: () => enabled,
      isTrackedBar,
      findOwnerPreForBar,
      isTrackedPre,
      setEnabled,
      setCopy(nextCopy, nextLang) {
        if (nextCopy && typeof nextCopy === 'object') copy = nextCopy;
        if (nextLang != null) lang = normalizeLang(nextLang);
        refreshMountedButtonCopy();
      },
      dispose
    };
    return api;
  }

  function buildCommandPaletteAndNavCss() {
    return `
#ag-cmdk-nav-root {
  --ag-cp-bg: rgba(22, 24, 28, 0.86);
  --ag-cp-panel: rgba(30, 33, 39, 0.78);
  --ag-cp-border: rgba(255, 255, 255, 0.12);
  --ag-cp-border-strong: rgba(255, 255, 255, 0.22);
  --ag-cp-text: #f1f4f8;
  --ag-cp-muted: rgba(226, 232, 240, 0.62);
  --ag-cp-accent: var(--ag-host-accent, #4f8cff);
  --ag-cp-star-active: #f59e0b;
  --ag-cp-hover: rgba(255, 255, 255, 0.08);
  --ag-cp-mark: rgba(79, 140, 255, 0.32);
  --ag-cp-shadow: 0 24px 64px rgba(0, 0, 0, 0.46);
  --ag-cp-popover-shadow: 0 8px 22px rgba(0, 0, 0, 0.28);
  --ag-cp-guide-bg: rgba(30, 33, 39, 0.9);
  --ag-cp-guide-border: rgba(255, 255, 255, 0.14);
  --ag-cp-thinking-bg: rgba(24, 26, 31, 0.96);
  --ag-cp-thinking-border: rgba(255, 255, 255, 0.18);
  font-family: inherit;
  color: var(--ag-cp-text);
}
#ag-cmdk-nav-root *,
#ag-cmdk-nav-root *::before,
#ag-cmdk-nav-root *::after {
  box-sizing: border-box;
}
#ag-cmdk-nav-root .ag-cp-overlay {
  position: fixed;
  inset: 0;
  z-index: 2147482000;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding: 12vh 20px 20px;
  background: rgba(8, 9, 12, 0.46);
  backdrop-filter: blur(4px);
  opacity: 1;
  transform: translate3d(0, 0, 0);
  animation: ag-cp-fade-in 140ms ease-out both;
}
#ag-cmdk-nav-root .ag-cp-overlay[hidden] {
  display: none;
}
#ag-cmdk-nav-root .ag-cp-panel {
  width: min(720px, 100%);
  max-height: 72vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-radius: 16px;
  border: 1px solid var(--ag-cp-border);
  background: var(--ag-cp-bg);
  box-shadow: var(--ag-cp-shadow);
  backdrop-filter: blur(20px) saturate(1.2);
  transform-origin: top center;
  animation: ag-cp-panel-in 160ms ease-out both;
}
#ag-cmdk-nav-root .ag-cp-header {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 14px;
  border-bottom: 1px solid var(--ag-cp-border);
}
#ag-cmdk-nav-root .ag-cp-icon {
  display: inline-flex;
  align-items: center;
  color: var(--ag-cp-muted);
}
#ag-cmdk-nav-root .ag-cp-input {
  flex: 1 1 auto;
  min-width: 0;
  height: 34px;
  padding: 0 8px;
  border-radius: 8px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--ag-cp-text);
  font-size: 14px;
  font-family: inherit;
  outline: none;
}
#ag-cmdk-nav-root .ag-cp-mode-btn {
  height: 28px;
  padding: 0 10px;
  border-radius: 999px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--ag-cp-muted);
  font-size: 12px;
  font-family: inherit;
  cursor: pointer;
}
#ag-cmdk-nav-root .ag-cp-mode-btn.is-active {
  color: var(--ag-cp-text);
  background: var(--ag-cp-hover);
  border-color: var(--ag-cp-border-strong);
}
#ag-cmdk-nav-root .ag-cp-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 8px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--ag-cp-muted);
  cursor: pointer;
}
#ag-cmdk-nav-root .ag-cp-filters {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--ag-cp-border);
}
#ag-cmdk-nav-root .ag-cp-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  padding: 0 9px;
  border-radius: 999px;
  border: 1px solid var(--ag-cp-border);
  background: transparent;
  color: var(--ag-cp-muted);
  font-size: 12px;
  font-family: inherit;
  cursor: pointer;
  transition: opacity 120ms ease, transform 120ms ease;
}
#ag-cmdk-nav-root .ag-cp-chip:hover {
  opacity: 0.86;
  transform: translate3d(0, -1px, 0);
}
#ag-cmdk-nav-root .ag-cp-chip.is-active {
  color: var(--ag-cp-text);
  border-color: var(--ag-cp-accent);
  background: var(--ag-cp-mark);
}
#ag-cmdk-nav-root .ag-cp-chip-count {
  opacity: 0.7;
}
#ag-cmdk-nav-root .ag-cp-select {
  height: 26px;
  padding: 0 8px;
  border-radius: 8px;
  border: 1px solid var(--ag-cp-border);
  background: var(--ag-cp-panel);
  color: var(--ag-cp-text);
  font-size: 12px;
  font-family: inherit;
  outline: none;
}
#ag-cmdk-nav-root .ag-cp-list {
  flex: 1 1 auto;
  overflow-y: auto;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
#ag-cmdk-nav-root .ag-cp-item {
  display: grid;
  grid-template-columns: 18px 1fr auto;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 9px 10px;
  border-radius: 10px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--ag-cp-text);
  text-align: left;
  font-family: inherit;
  font-size: 13px;
  cursor: pointer;
  transition: opacity 120ms ease, transform 120ms ease;
}
#ag-cmdk-nav-root .ag-cp-item:hover,
#ag-cmdk-nav-root .ag-cp-item.is-selected {
  background: var(--ag-cp-hover);
  border-color: var(--ag-cp-border);
  transform: translate3d(2px, 0, 0);
}
#ag-cmdk-nav-root .ag-cp-item-icon {
  display: inline-flex;
  align-items: center;
  color: var(--ag-cp-muted);
}
#ag-cmdk-nav-root .ag-cp-item-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
#ag-cmdk-nav-root .ag-cp-item-meta,
#ag-cmdk-nav-root .ag-cp-result-meta {
  color: var(--ag-cp-muted);
  font-size: 11px;
}
#ag-cmdk-nav-root .ag-cp-result {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 3px;
}
#ag-cmdk-nav-root .ag-cp-result-title {
  font-size: 13px;
}
#ag-cmdk-nav-root .ag-cp-result-snippet {
  color: var(--ag-cp-muted);
  font-size: 12px;
  line-height: 1.45;
}
#ag-cmdk-nav-root .ag-cp-hl {
  padding: 0 2px;
  border-radius: 3px;
  background: var(--ag-cp-mark);
  color: var(--ag-cp-text);
}
#ag-cmdk-nav-root .ag-cp-muted {
  color: var(--ag-cp-muted);
  font-size: 12px;
}
#ag-cmdk-nav-root .ag-cp-empty {
  padding: 18px 12px;
  color: var(--ag-cp-muted);
  font-size: 13px;
  text-align: center;
}
#ag-cmdk-nav-root .ag-cp-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 14px;
  border-top: 1px solid var(--ag-cp-border);
  color: var(--ag-cp-muted);
  font-size: 11px;
}
#ag-cmdk-nav-root .ag-nav-capsule {
  position: fixed;
  right: 12px;
  top: 50%;
  z-index: 900;
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 4px;
  border-radius: 14px;
  border: 1px solid var(--ag-cp-border);
  background: var(--ag-cp-bg);
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.32);
  backdrop-filter: blur(14px);
  transform-origin: right center;
  transform: translate3d(0, -50%, 0) scale(1);
  opacity: 0.84;
  transition: transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease;
}
#ag-cmdk-nav-root .ag-nav-capsule[hidden],
html[data-om-fullpage-active="true"] #ag-cmdk-nav-root .ag-nav-capsule,
html[data-ag-nav-obscured="true"] #ag-cmdk-nav-root .ag-nav-capsule,
#ag-cmdk-nav-root .ag-star-guide-popover[hidden],
html[data-om-fullpage-active="true"] #ag-cmdk-nav-root .ag-star-guide-popover,
html[data-ag-nav-obscured="true"] #ag-cmdk-nav-root .ag-star-guide-popover {
  display: none !important;
}
#ag-cmdk-nav-root .ag-nav-capsule:hover,
#ag-cmdk-nav-root .ag-nav-capsule:focus-within {
  opacity: 1;
}
#ag-cmdk-nav-root .ag-nav-capsule-track {
  overflow: hidden;
  width: 100%;
  height: 100%;
  border-radius: inherit;
  display: flex;
  flex-direction: column;
  gap: 3px;
  transform-origin: right center;
  transform: translate3d(0, 0, 0) scale(1);
  opacity: 1;
  transition: transform 200ms cubic-bezier(0.22, 1, 0.36, 1), opacity 160ms ease;
}
#ag-cmdk-nav-root .ag-nav-capsule-controls {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 2px;
  padding: 0 2px 2px;
  border-bottom: 1px solid var(--ag-cp-border);
  opacity: 0.72;
  transition: opacity 180ms ease, transform 200ms cubic-bezier(0.22, 1, 0.36, 1);
}
#ag-cmdk-nav-root .ag-nav-capsule:hover .ag-nav-capsule-controls,
#ag-cmdk-nav-root .ag-nav-capsule.is-hover-expanded .ag-nav-capsule-controls {
  opacity: 1;
}
#ag-cmdk-nav-root .ag-nav-capsule-body {
  display: flex;
  flex-direction: column;
  gap: 3px;
  opacity: 1;
  visibility: visible;
  transform: translate3d(0, 0, 0) scale(1);
  transition: transform 200ms cubic-bezier(0.22, 1, 0.36, 1), opacity 160ms ease;
}
#ag-cmdk-nav-root .ag-nav-micro-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 18px;
  height: 18px;
  padding: 0;
  border-radius: 6px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--ag-cp-muted);
  visibility: visible;
  cursor: pointer;
  transition: opacity 150ms ease, transform 180ms cubic-bezier(0.22, 1, 0.36, 1);
}
#ag-cmdk-nav-root .ag-nav-micro-btn:hover {
  color: var(--ag-cp-text);
  background: var(--ag-cp-hover);
  opacity: 1;
}
#ag-cmdk-nav-root .ag-nav-micro-btn:focus-visible,
#ag-cmdk-nav-root .ag-nav-btn:focus-visible {
  outline: 2px solid var(--ag-cp-accent, CanvasText);
  outline-offset: 2px;
}
#ag-cmdk-nav-root .ag-nav-capsule [data-ag-nav-action="toggle-collapse"] {
  position: relative;
  z-index: 2;
  pointer-events: auto;
}
#ag-cmdk-nav-root .ag-nav-capsule.is-collapsed,
#ag-cmdk-nav-root .ag-nav-capsule.is-collapsing {
  clip-path: inset(-68px 0px -20px -24px);
}
#ag-cmdk-nav-root .ag-nav-capsule.is-collapsed:not(.is-hover-expanded) {
  transform: translate3d(0, -50%, 0) scale(1);
  transform-origin: right center;
}
#ag-cmdk-nav-root .ag-nav-capsule.is-collapsed:not(.is-hover-expanded):not(.is-collapsing) {
  width: 16px;
  height: 40px;
  padding: 0;
  border-radius: 10px 0 0 10px;
  border-right-width: 0;
  gap: 0;
  opacity: 0.46;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.22);
}
#ag-cmdk-nav-root .ag-nav-capsule.is-collapsing {
  opacity: 0.46;
  transform: translate3d(0, -50%, 0) scale(0.95);
  transform-origin: right center;
  pointer-events: none;
  transition: transform 140ms cubic-bezier(0.4, 0, 1, 1), opacity 140ms ease;
}
#ag-cmdk-nav-root .ag-nav-capsule.is-collapsing .ag-nav-capsule-track {
  opacity: 0.32;
  transform: translate3d(6px, 0, 0) scale(0.96);
  transition: transform 140ms cubic-bezier(0.4, 0, 1, 1), opacity 140ms ease;
}
#ag-cmdk-nav-root .ag-nav-capsule.is-collapsed:not(.is-hover-expanded)::before {
  content: '';
  position: absolute;
  top: -16px;
  bottom: -16px;
  left: -18px;
  right: 0;
  pointer-events: auto;
}
#ag-cmdk-nav-root .ag-nav-capsule.is-collapsed:not(.is-hover-expanded):not(.is-collapsing):hover {
  opacity: 0.94;
}
#ag-cmdk-nav-root .ag-nav-capsule.is-collapsed.is-hover-expanded {
  transform: translate3d(0, -50%, 0) scale(1);
  opacity: 1;
  transform-origin: right center;
  box-shadow: 0 12px 30px rgba(0, 0, 0, 0.28);
}
#ag-cmdk-nav-root .ag-nav-capsule.is-collapsed.is-hover-expanded:not(.is-collapsing) {
  clip-path: inset(-68px -12px -20px -24px);
}
#ag-cmdk-nav-root .ag-nav-capsule.is-collapsed.is-hover-expanded:not(.is-on-splitter)::after {
  content: '';
  position: absolute;
  top: -10px;
  bottom: -10px;
  right: -12px;
  width: 14px;
  pointer-events: auto;
}
#ag-cmdk-nav-root .ag-nav-capsule.is-collapsed:not(.is-hover-expanded) .ag-nav-capsule-controls {
  border-bottom-color: transparent;
  opacity: 1;
}
#ag-cmdk-nav-root .ag-nav-capsule.is-collapsed:not(.is-hover-expanded):not(.is-collapsing) .ag-nav-capsule-track {
  gap: 0;
  opacity: 1;
  transform: translate3d(0, 0, 0) scale(1);
  transition: none;
}
#ag-cmdk-nav-root .ag-nav-capsule.is-collapsed:not(.is-hover-expanded):not(.is-collapsing) .ag-nav-capsule-controls {
  width: 16px;
  height: 40px;
  padding: 0;
  gap: 0;
  border-bottom-width: 0;
  border-bottom-color: transparent;
  opacity: 1;
}
#ag-cmdk-nav-root .ag-nav-capsule.is-collapsed:not(.is-hover-expanded) .ag-nav-capsule-body,
#ag-cmdk-nav-root .ag-nav-capsule.is-collapsed:not(.is-hover-expanded) [data-ag-nav-action="hide"] {
  opacity: 0;
  transform: translate3d(4px, 0, 0);
  pointer-events: none;
}
#ag-cmdk-nav-root .ag-nav-capsule.is-collapsing .ag-nav-capsule-body,
#ag-cmdk-nav-root .ag-nav-capsule.is-collapsing [data-ag-nav-action="hide"] {
  opacity: 0;
  transform: translate3d(4px, 0, 0);
  pointer-events: none;
  transition: opacity 75ms ease-out, transform 110ms cubic-bezier(0.4, 0, 1, 1);
}
#ag-cmdk-nav-root .ag-nav-capsule.is-collapsed:not(.is-hover-expanded):not(.is-collapsing) .ag-nav-capsule-body,
#ag-cmdk-nav-root .ag-nav-capsule.is-collapsed:not(.is-hover-expanded):not(.is-collapsing) [data-ag-nav-action="hide"] {
  opacity: 0;
  visibility: hidden;
  pointer-events: none;
  transform: translate3d(4px, 0, 0);
  transition: none;
}
#ag-cmdk-nav-root .ag-nav-capsule.is-collapsed:not(.is-hover-expanded) .ag-nav-capsule-body .ag-nav-btn {
  pointer-events: none;
}
#ag-cmdk-nav-root .ag-nav-capsule.is-collapsed:not(.is-hover-expanded):not(.is-collapsing) [data-ag-nav-action="toggle-collapse"] {
  flex: 0 0 16px;
  width: 16px;
  height: 40px;
  border-radius: 10px 0 0 10px;
  color: var(--ag-cp-text);
  opacity: 1;
  transform: translate3d(-1px, 0, 0);
  pointer-events: auto;
}
#ag-cmdk-nav-root .ag-nav-capsule.is-narrow-compact:not(.is-collapsed) {
  padding: 3px;
  opacity: 0.72;
}
#ag-cmdk-nav-root .ag-nav-capsule.is-narrow-compact:not(.is-collapsed) .ag-nav-btn {
  padding: 0 6px;
}
#ag-cmdk-nav-root .ag-nav-capsule.is-narrow-compact:not(.is-collapsed) .ag-nav-btn span {
  display: none;
}
#ag-cmdk-nav-root .ag-nav-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 26px;
  padding: 0 8px;
  border-radius: 999px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--ag-cp-text);
  font-size: 11px;
  font-family: inherit;
  white-space: nowrap;
  cursor: pointer;
  transition: background 110ms ease, transform 90ms ease;
}
#ag-cmdk-nav-root .ag-nav-btn svg,
#ag-cmdk-nav-root .ag-nav-btn span {
  pointer-events: none;
}
#ag-cmdk-nav-root .ag-nav-btn:hover {
  background: var(--ag-cp-hover);
}
#ag-cmdk-nav-root .ag-nav-btn:active {
  transform: scale(0.95);
  background: var(--ag-cp-hover);
}
#ag-cmdk-nav-root .ag-nav-toast {
  position: absolute;
  right: 0;
  bottom: calc(100% + 8px);
  padding: 4px 9px;
  border-radius: 8px;
  border: 1px solid var(--ag-cp-border);
  background: var(--ag-cp-bg);
  color: var(--ag-cp-text);
  font-size: 11px;
  white-space: nowrap;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.22);
  backdrop-filter: blur(12px);
  pointer-events: none;
  opacity: 0;
  transform: translate3d(0, 4px, 0);
  transition: opacity 140ms ease, transform 140ms ease;
}
#ag-cmdk-nav-root .ag-nav-toast.is-visible {
  opacity: 1;
  transform: translate3d(0, 0, 0);
}
#ag-cmdk-nav-root .ag-cp-drawer {
  position: fixed;
  right: 16px;
  top: 12vh;
  z-index: 2147481800;
  width: min(360px, calc(100vw - 32px));
  max-height: 70vh;
  overflow-y: auto;
  padding: 12px;
  border-radius: 14px;
  border: 1px solid var(--ag-cp-border);
  background: var(--ag-cp-bg);
  box-shadow: var(--ag-cp-shadow);
  backdrop-filter: blur(18px);
  animation: ag-cp-drawer-in 150ms ease-out both;
}
#ag-cmdk-nav-root .ag-cp-drawer[hidden] {
  display: none;
}
#ag-cmdk-nav-root .ag-cp-drawer-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
  font-size: 13px;
}
#ag-cmdk-nav-root .ag-cp-drawer-head > span:first-child {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
#ag-cmdk-nav-root .ag-cp-drawer-head-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
  max-width: 65%;
  min-width: 0;
}
#ag-cmdk-nav-root .ag-cp-bookmark-add {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 1 auto;
  min-width: 0;
  max-width: 100%;
  gap: 4px;
  height: 24px;
  padding: 0 8px;
  border-radius: 7px;
  border: 1px solid var(--ag-cp-border);
  background: transparent;
  color: var(--ag-cp-text);
  font-size: 11px;
  line-height: 1.2;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-family: inherit;
  box-sizing: border-box;
  cursor: pointer;
  transition: background-color 120ms ease, border-color 120ms ease, transform 120ms ease, opacity 120ms ease;
}
#ag-cmdk-nav-root .ag-cp-bookmark-add > span {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}
#ag-cmdk-nav-root .ag-cp-bookmark-add:hover:not(:disabled) {
  background: var(--ag-cp-hover);
  border-color: var(--ag-cp-border-strong);
}
#ag-cmdk-nav-root .ag-cp-bookmark-add:active:not(:disabled) {
  transform: scale(0.97);
}
#ag-cmdk-nav-root .ag-cp-bookmark-add:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
#ag-cmdk-nav-root .ag-cp-bookmark-add:focus-visible,
#ag-cmdk-nav-root .ag-cp-bookmark-remove:focus-visible,
#ag-cmdk-nav-root .ag-cp-bookmark-jump:focus-visible {
  outline: 2px solid var(--ag-cp-accent);
  outline-offset: 1px;
}
#ag-cmdk-nav-root .ag-cp-bookmark-row,
#ag-cmdk-nav-root .ag-sc-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 4px;
  border-bottom: 1px solid var(--ag-cp-border);
  font-size: 12px;
}
#ag-cmdk-nav-root .ag-cp-bookmark-jump {
  flex: 1 1 0%;
  min-width: 0;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--ag-cp-text);
  text-align: start;
  font-family: inherit;
  font-size: 12px;
  line-height: 1.35;
  cursor: pointer;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  transition: opacity 120ms ease, transform 120ms ease;
}
#ag-cmdk-nav-root .ag-cp-bookmark-jump:active:not(:disabled) {
  transform: scale(0.99);
}
#ag-cmdk-nav-root .ag-cp-bookmark-remove,
#ag-cmdk-nav-root .ag-sc-btn,
#ag-cmdk-nav-root .ag-sc-key,
#ag-cmdk-nav-root .ag-sc-reset-all {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
  height: 24px;
  padding: 0 8px;
  border-radius: 7px;
  border: 1px solid var(--ag-cp-border);
  background: transparent;
  color: var(--ag-cp-muted);
  font-size: 11px;
  line-height: 1.2;
  white-space: nowrap;
  font-family: inherit;
  box-sizing: border-box;
  cursor: pointer;
  transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease, transform 120ms ease;
}
#ag-cmdk-nav-root .ag-cp-bookmark-remove {
  max-width: 55%;
  overflow: hidden;
  text-overflow: ellipsis;
}
#ag-cmdk-nav-root .ag-cp-bookmark-remove:hover:not(:disabled),
#ag-cmdk-nav-root .ag-sc-btn:hover:not(:disabled),
#ag-cmdk-nav-root .ag-sc-key:hover:not(:disabled),
#ag-cmdk-nav-root .ag-sc-reset-all:hover:not(:disabled) {
  color: var(--ag-cp-text);
  background: var(--ag-cp-hover);
  border-color: var(--ag-cp-border-strong);
}
#ag-cmdk-nav-root .ag-cp-bookmark-remove:active:not(:disabled),
#ag-cmdk-nav-root .ag-sc-btn:active:not(:disabled),
#ag-cmdk-nav-root .ag-sc-key:active:not(:disabled),
#ag-cmdk-nav-root .ag-sc-reset-all:active:not(:disabled) {
  transform: scale(0.97);
}
#ag-cmdk-nav-root .ag-nav-btn.is-active {
  color: var(--ag-cp-text);
  background: var(--ag-cp-hover);
  border-color: var(--ag-cp-border-strong);
}
#ag-cmdk-nav-root .ag-sc-label {
  flex: 1 1 0%;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
#ag-cmdk-nav-root .ag-sc-key.is-recording {
  color: var(--ag-cp-text);
  border-color: var(--ag-cp-accent);
}
#ag-cmdk-nav-root .ag-cp-conflict {
  margin-bottom: 8px;
  padding: 6px 8px;
  border-radius: 8px;
  border: 1px solid rgba(240, 160, 80, 0.42);
  color: #f0b070;
  font-size: 11px;
}
#ag-cmdk-nav-root .ag-sc-reset-all {
  margin-top: 10px;
  width: 100%;
}
.ag-msg-star,
#ag-cmdk-nav-root .ag-msg-star {
  position: relative;
  z-index: 2;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  margin-inline-start: 6px;
  padding: 0;
  border-radius: 6px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--ag-cp-muted, rgba(161, 161, 170, 0.78));
  cursor: pointer;
  pointer-events: auto;
  opacity: 0.48;
  vertical-align: middle;
  transition: opacity 120ms ease, transform 120ms ease, color 120ms ease;
}
.ag-msg-star:hover,
#ag-cmdk-nav-root .ag-msg-star:hover {
  opacity: 1;
  color: var(--ag-cp-accent, #4f8cff);
  transform: translate3d(0, -1px, 0);
}
.ag-msg-star.is-active,
#ag-cmdk-nav-root .ag-msg-star.is-active {
  opacity: 1;
  color: var(--ag-cp-star-active, #f59e0b);
  transform: translate3d(0, -1px, 0);
}
html[data-ag-cp-theme="light"] .ag-msg-star,
html[data-panel-tone="light"]:not([data-ag-cp-theme="dark"]) body:not([data-panel-tone="dark"]) .ag-msg-star,
html.light-theme:not(.dark):not(.dark-theme):not([data-theme="dark"]):not([data-panel-tone="dark"]):not([data-ag-cp-theme="dark"]) body:not(.dark):not(.dark-theme):not([data-theme="dark"]):not([data-panel-tone="dark"]):not([data-agy-theme*="dark" i]):not([data-om-session-tabs-tone="dark"]) .ag-msg-star,
html.ag-dynbg-light:not(.dark):not(.dark-theme):not([data-theme="dark"]):not([data-panel-tone="dark"]):not([data-ag-cp-theme="dark"]) body:not(.dark):not(.dark-theme):not([data-theme="dark"]):not([data-panel-tone="dark"]):not([data-agy-theme*="dark" i]):not([data-om-session-tabs-tone="dark"]) .ag-msg-star,
html[data-theme="light"]:not([data-panel-tone="dark"]):not([data-ag-cp-theme="dark"]) body:not(.dark):not(.dark-theme):not([data-theme="dark"]):not([data-panel-tone="dark"]):not([data-agy-theme*="dark" i]):not([data-om-session-tabs-tone="dark"]) .ag-msg-star,
html[data-om-session-tabs-tone="light"]:not([data-panel-tone="dark"]):not([data-ag-cp-theme="dark"]) body:not(.dark):not(.dark-theme):not([data-theme="dark"]):not([data-panel-tone="dark"]):not([data-agy-theme*="dark" i]):not([data-om-session-tabs-tone="dark"]) .ag-msg-star,
html[data-agy-theme*="light" i]:not([data-panel-tone="dark"]):not([data-ag-cp-theme="dark"]) body:not(.dark):not(.dark-theme):not([data-theme="dark"]):not([data-panel-tone="dark"]):not([data-agy-theme*="dark" i]):not([data-om-session-tabs-tone="dark"]) .ag-msg-star,
html:not([data-panel-tone="dark"]):not([data-ag-cp-theme="dark"]) body.light-theme:not(.dark):not(.dark-theme):not([data-theme="dark"]):not([data-panel-tone="dark"]):not([data-agy-theme*="dark" i]):not([data-om-session-tabs-tone="dark"]) .ag-msg-star,
html:not([data-panel-tone="dark"]):not([data-ag-cp-theme="dark"]) body[data-theme="light"]:not([data-panel-tone="dark"]) .ag-msg-star,
html:not([data-panel-tone="dark"]):not([data-ag-cp-theme="dark"]) body:not(.dark):not(.dark-theme):not([data-theme="dark"]):not([data-panel-tone="dark"]):not([data-agy-theme*="dark" i]):not([data-om-session-tabs-tone="dark"]) .light-theme:not([data-panel-tone="dark"]) .ag-msg-star,
html:not([data-panel-tone="dark"]):not([data-ag-cp-theme="dark"]) body:not(.dark):not(.dark-theme):not([data-theme="dark"]):not([data-panel-tone="dark"]):not([data-agy-theme*="dark" i]):not([data-om-session-tabs-tone="dark"]) [data-theme="light"]:not([data-panel-tone="dark"]) .ag-msg-star,
html:not([data-ag-cp-theme="dark"]) [data-panel-tone="light"] .ag-msg-star {
  color: rgba(71, 85, 105, 0.72);
}
html[data-ag-cp-theme="light"] .ag-msg-star:hover,
html[data-panel-tone="light"]:not([data-ag-cp-theme="dark"]) body:not([data-panel-tone="dark"]) .ag-msg-star:hover,
html.light-theme:not(.dark):not(.dark-theme):not([data-theme="dark"]):not([data-panel-tone="dark"]):not([data-ag-cp-theme="dark"]) body:not(.dark):not(.dark-theme):not([data-theme="dark"]):not([data-panel-tone="dark"]):not([data-agy-theme*="dark" i]):not([data-om-session-tabs-tone="dark"]) .ag-msg-star:hover,
html.ag-dynbg-light:not(.dark):not(.dark-theme):not([data-theme="dark"]):not([data-panel-tone="dark"]):not([data-ag-cp-theme="dark"]) body:not(.dark):not(.dark-theme):not([data-theme="dark"]):not([data-panel-tone="dark"]):not([data-agy-theme*="dark" i]):not([data-om-session-tabs-tone="dark"]) .ag-msg-star:hover,
html[data-theme="light"]:not([data-panel-tone="dark"]):not([data-ag-cp-theme="dark"]) body:not(.dark):not(.dark-theme):not([data-theme="dark"]):not([data-panel-tone="dark"]):not([data-agy-theme*="dark" i]):not([data-om-session-tabs-tone="dark"]) .ag-msg-star:hover,
html[data-om-session-tabs-tone="light"]:not([data-panel-tone="dark"]):not([data-ag-cp-theme="dark"]) body:not(.dark):not(.dark-theme):not([data-theme="dark"]):not([data-panel-tone="dark"]):not([data-agy-theme*="dark" i]):not([data-om-session-tabs-tone="dark"]) .ag-msg-star:hover,
html[data-agy-theme*="light" i]:not([data-panel-tone="dark"]):not([data-ag-cp-theme="dark"]) body:not(.dark):not(.dark-theme):not([data-theme="dark"]):not([data-panel-tone="dark"]):not([data-agy-theme*="dark" i]):not([data-om-session-tabs-tone="dark"]) .ag-msg-star:hover,
html:not([data-panel-tone="dark"]):not([data-ag-cp-theme="dark"]) body.light-theme:not(.dark):not(.dark-theme):not([data-theme="dark"]):not([data-panel-tone="dark"]):not([data-agy-theme*="dark" i]):not([data-om-session-tabs-tone="dark"]) .ag-msg-star:hover,
html:not([data-panel-tone="dark"]):not([data-ag-cp-theme="dark"]) body[data-theme="light"]:not([data-panel-tone="dark"]) .ag-msg-star:hover,
html:not([data-panel-tone="dark"]):not([data-ag-cp-theme="dark"]) body:not(.dark):not(.dark-theme):not([data-theme="dark"]):not([data-panel-tone="dark"]):not([data-agy-theme*="dark" i]):not([data-om-session-tabs-tone="dark"]) .light-theme:not([data-panel-tone="dark"]) .ag-msg-star:hover,
html:not([data-panel-tone="dark"]):not([data-ag-cp-theme="dark"]) body:not(.dark):not(.dark-theme):not([data-theme="dark"]):not([data-panel-tone="dark"]):not([data-agy-theme*="dark" i]):not([data-om-session-tabs-tone="dark"]) [data-theme="light"]:not([data-panel-tone="dark"]) .ag-msg-star:hover,
html:not([data-ag-cp-theme="dark"]) [data-panel-tone="light"] .ag-msg-star:hover {
  color: var(--ag-host-accent, #2563eb);
}
html[data-ag-cp-theme="light"] .ag-msg-star.is-active,
html[data-panel-tone="light"]:not([data-ag-cp-theme="dark"]) body:not([data-panel-tone="dark"]) .ag-msg-star.is-active,
html.light-theme:not(.dark):not(.dark-theme):not([data-theme="dark"]):not([data-panel-tone="dark"]):not([data-ag-cp-theme="dark"]) body:not(.dark):not(.dark-theme):not([data-theme="dark"]):not([data-panel-tone="dark"]):not([data-agy-theme*="dark" i]):not([data-om-session-tabs-tone="dark"]) .ag-msg-star.is-active,
html.ag-dynbg-light:not(.dark):not(.dark-theme):not([data-theme="dark"]):not([data-panel-tone="dark"]):not([data-ag-cp-theme="dark"]) body:not(.dark):not(.dark-theme):not([data-theme="dark"]):not([data-panel-tone="dark"]):not([data-agy-theme*="dark" i]):not([data-om-session-tabs-tone="dark"]) .ag-msg-star.is-active,
html[data-theme="light"]:not([data-panel-tone="dark"]):not([data-ag-cp-theme="dark"]) body:not(.dark):not(.dark-theme):not([data-theme="dark"]):not([data-panel-tone="dark"]):not([data-agy-theme*="dark" i]):not([data-om-session-tabs-tone="dark"]) .ag-msg-star.is-active,
html[data-om-session-tabs-tone="light"]:not([data-panel-tone="dark"]):not([data-ag-cp-theme="dark"]) body:not(.dark):not(.dark-theme):not([data-theme="dark"]):not([data-panel-tone="dark"]):not([data-agy-theme*="dark" i]):not([data-om-session-tabs-tone="dark"]) .ag-msg-star.is-active,
html[data-agy-theme*="light" i]:not([data-panel-tone="dark"]):not([data-ag-cp-theme="dark"]) body:not(.dark):not(.dark-theme):not([data-theme="dark"]):not([data-panel-tone="dark"]):not([data-agy-theme*="dark" i]):not([data-om-session-tabs-tone="dark"]) .ag-msg-star.is-active,
html:not([data-panel-tone="dark"]):not([data-ag-cp-theme="dark"]) body.light-theme:not(.dark):not(.dark-theme):not([data-theme="dark"]):not([data-panel-tone="dark"]):not([data-agy-theme*="dark" i]):not([data-om-session-tabs-tone="dark"]) .ag-msg-star.is-active,
html:not([data-panel-tone="dark"]):not([data-ag-cp-theme="dark"]) body[data-theme="light"]:not([data-panel-tone="dark"]) .ag-msg-star.is-active,
html:not([data-panel-tone="dark"]):not([data-ag-cp-theme="dark"]) body:not(.dark):not(.dark-theme):not([data-theme="dark"]):not([data-panel-tone="dark"]):not([data-agy-theme*="dark" i]):not([data-om-session-tabs-tone="dark"]) .light-theme:not([data-panel-tone="dark"]) .ag-msg-star.is-active,
html:not([data-panel-tone="dark"]):not([data-ag-cp-theme="dark"]) body:not(.dark):not(.dark-theme):not([data-theme="dark"]):not([data-panel-tone="dark"]):not([data-agy-theme*="dark" i]):not([data-om-session-tabs-tone="dark"]) [data-theme="light"]:not([data-panel-tone="dark"]) .ag-msg-star.is-active,
html:not([data-ag-cp-theme="dark"]) [data-panel-tone="light"] .ag-msg-star.is-active {
  color: #d97706;
}
#ag-cmdk-nav-root .ag-star-guide-popover {
  position: fixed;
  z-index: 901;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 240px;
  padding: 5px 7px 5px 9px;
  border-radius: 9px;
  border: 1px solid var(--ag-cp-guide-border, var(--ag-cp-border));
  background: var(--ag-cp-guide-bg, var(--ag-cp-bg));
  color: var(--ag-cp-text);
  font-size: 11px;
  line-height: 1.35;
  box-shadow: var(--ag-cp-popover-shadow, 0 8px 22px rgba(0, 0, 0, 0.28));
  backdrop-filter: blur(12px);
  cursor: pointer;
  user-select: none;
  animation: ag-cp-fade-in 180ms ease-out both;
  transition: opacity 160ms ease, transform 180ms cubic-bezier(0.22, 1, 0.36, 1);
}
#ag-cmdk-nav-root .ag-star-guide-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  color: var(--ag-cp-star-active, #f59e0b);
}
#ag-cmdk-nav-root .ag-star-guide-text {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
#ag-cmdk-nav-root .ag-star-guide-close {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  padding: 0;
  margin-left: 2px;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: var(--ag-cp-muted);
  cursor: pointer;
  flex-shrink: 0;
  transition: opacity 120ms ease, background 120ms ease;
}
#ag-cmdk-nav-root .ag-star-guide-close:hover {
  background: var(--ag-cp-hover);
  color: var(--ag-cp-text);
}
#ag-cmdk-nav-root .ag-star-guide-close:focus-visible {
  outline: 2px solid var(--ag-cp-accent, #4f8cff);
  outline-offset: 1px;
}
.ag-cb-bar,
#ag-cmdk-nav-root .ag-cb-bar {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 6px;
  padding: 5px 8px;
  margin-top: 4px;
  border-radius: 8px;
  color: var(--foreground, inherit);
  background: color-mix(in srgb, currentColor 5%, transparent);
  border: 1px solid color-mix(in srgb, currentColor 14%, transparent);
}
.ag-cb-bar.is-inline {
  display: inline-flex;
  padding: 0;
  margin-top: 0;
  margin-left: 6px;
  border: 0;
  background: transparent;
}
.ag-cb-bar.is-header,
#ag-cmdk-nav-root .ag-cb-bar.is-header {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 0;
  margin: 0 2px 0 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  flex-shrink: 0;
}
.ag-cb-bar.is-header.is-header-direct,
#ag-cmdk-nav-root .ag-cb-bar.is-header.is-header-direct {
  margin-inline-start: auto;
  margin-inline-end: 4px;
}
.ag-cb-btn,
#ag-cmdk-nav-root .ag-cb-btn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 23px;
  padding: 0 8px;
  border-radius: 6px;
  border: 1px solid color-mix(in srgb, currentColor 20%, rgba(128, 128, 128, 0.25));
  background: color-mix(in srgb, currentColor 7%, rgba(128, 128, 128, 0.08));
  color: var(--foreground, inherit);
  font-size: 11px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  font-family: inherit;
  cursor: pointer;
  opacity: 0.92;
  transition: opacity 120ms ease, transform 120ms ease;
}
.ag-cb-bar.is-header .ag-cb-btn,
.ag-cb-btn.is-icon-only,
#ag-cmdk-nav-root .ag-cb-btn.is-icon-only {
  width: 24px;
  height: 24px;
  min-width: 24px;
  padding: 0;
  gap: 0;
  justify-content: center;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  opacity: 0.62;
  transition: opacity 120ms ease, background-color 120ms ease, border-color 120ms ease, transform 120ms ease;
}
.light-theme .ag-cb-bar:not(.is-inline):not(.is-header),
[data-theme="light"] .ag-cb-bar:not(.is-inline):not(.is-header) {
  background: rgba(15, 23, 42, 0.035);
  border-color: rgba(15, 23, 42, 0.11);
}
.light-theme .ag-cb-btn:not(.is-icon-only),
[data-theme="light"] .ag-cb-btn:not(.is-icon-only) {
  color: #1e293b;
  border-color: rgba(15, 23, 42, 0.14);
  background: rgba(15, 23, 42, 0.04);
}
.ag-cb-btn:hover,
#ag-cmdk-nav-root .ag-cb-btn:hover {
  opacity: 0.9;
  transform: translate3d(0, -1px, 0);
}
.ag-cb-bar.is-header .ag-cb-btn:hover,
.ag-cb-bar.is-header .ag-cb-btn:focus-visible,
.ag-cb-btn.is-icon-only:hover,
.ag-cb-btn.is-icon-only:focus-visible {
  opacity: 1;
  background: color-mix(in srgb, currentColor 10%, transparent);
  border-color: color-mix(in srgb, currentColor 16%, transparent);
  transform: none;
}
.light-theme .ag-cb-bar.is-header .ag-cb-btn:hover,
[data-theme="light"] .ag-cb-bar.is-header .ag-cb-btn:hover,
.light-theme .ag-cb-bar.is-header .ag-cb-btn:focus-visible,
[data-theme="light"] .ag-cb-bar.is-header .ag-cb-btn:focus-visible {
  background: rgba(15, 23, 42, 0.08);
  border-color: rgba(15, 23, 42, 0.14);
}
.ag-cb-btn:active,
#ag-cmdk-nav-root .ag-cb-btn:active {
  transform: scale(0.95);
}
@media (prefers-color-scheme: light) {
  :root:not(.dark):not(.dark-theme):not([data-theme="dark"]):not([data-panel-tone="dark"]):not([data-agy-theme*="dark" i]):not([style*="color-scheme: dark" i]):not([style*="color-scheme:dark" i]):not([data-om-session-tabs-tone="dark"]) body:not(.dark):not(.dark-theme):not([data-theme="dark"]):not([data-panel-tone="dark"]) #ag-cmdk-nav-root:not(.dark-theme):not([data-ag-cp-theme="dark"]),
  :root:not(.dark):not(.dark-theme):not([data-theme="dark"]):not([data-panel-tone="dark"]):not([data-agy-theme*="dark" i]):not([style*="color-scheme: dark" i]):not([style*="color-scheme:dark" i]):not([data-om-session-tabs-tone="dark"]) > #ag-cmdk-nav-root:not(.dark-theme):not([data-ag-cp-theme="dark"]) {
    --ag-cp-bg: rgba(250, 251, 253, 0.9);
    --ag-cp-panel: rgba(255, 255, 255, 0.86);
    --ag-cp-border: rgba(15, 23, 42, 0.12);
    --ag-cp-border-strong: rgba(15, 23, 42, 0.22);
    --ag-cp-text: #1c2128;
    --ag-cp-muted: rgba(51, 65, 85, 0.66);
    --ag-cp-star-active: #d97706;
    --ag-cp-hover: rgba(15, 23, 42, 0.06);
    --ag-cp-mark: rgba(79, 140, 255, 0.2);
    --ag-cp-shadow: 0 20px 48px rgba(15, 23, 42, 0.18);
    --ag-cp-popover-shadow: 0 8px 20px rgba(15, 23, 42, 0.14);
    --ag-cp-guide-bg: rgba(255, 255, 255, 0.92);
    --ag-cp-guide-border: rgba(15, 23, 42, 0.14);
    --ag-cp-thinking-bg: rgba(248, 250, 252, 0.97);
    --ag-cp-thinking-border: rgba(15, 23, 42, 0.16);
  }
  :root:not(.dark):not(.dark-theme):not([data-theme="dark"]):not([data-panel-tone="dark"]):not([data-agy-theme*="dark" i]):not([style*="color-scheme: dark" i]):not([style*="color-scheme:dark" i]):not([data-om-session-tabs-tone="dark"]) body:not(.dark):not(.dark-theme):not([data-theme="dark"]):not([data-panel-tone="dark"]) #ag-cmdk-nav-root:not(.dark-theme):not([data-ag-cp-theme="dark"]) .ag-cp-overlay,
  :root:not(.dark):not(.dark-theme):not([data-theme="dark"]):not([data-panel-tone="dark"]):not([data-agy-theme*="dark" i]):not([style*="color-scheme: dark" i]):not([style*="color-scheme:dark" i]):not([data-om-session-tabs-tone="dark"]) > #ag-cmdk-nav-root:not(.dark-theme):not([data-ag-cp-theme="dark"]) .ag-cp-overlay {
    background: rgba(226, 232, 240, 0.5);
  }
  :root:not(.dark):not(.dark-theme):not([data-theme="dark"]):not([data-panel-tone="dark"]):not([data-ag-cp-theme="dark"]):not([data-agy-theme*="dark" i]):not([style*="color-scheme: dark" i]):not([style*="color-scheme:dark" i]):not([data-om-session-tabs-tone="dark"]) body:not(.dark):not(.dark-theme):not([data-theme="dark"]):not([data-panel-tone="dark"]):not([data-agy-theme*="dark" i]):not([data-om-session-tabs-tone="dark"]) .ag-msg-star {
    color: rgba(71, 85, 105, 0.72);
  }
  :root:not(.dark):not(.dark-theme):not([data-theme="dark"]):not([data-panel-tone="dark"]):not([data-ag-cp-theme="dark"]):not([data-agy-theme*="dark" i]):not([style*="color-scheme: dark" i]):not([style*="color-scheme:dark" i]):not([data-om-session-tabs-tone="dark"]) body:not(.dark):not(.dark-theme):not([data-theme="dark"]):not([data-panel-tone="dark"]):not([data-agy-theme*="dark" i]):not([data-om-session-tabs-tone="dark"]) .ag-msg-star:hover {
    color: var(--ag-host-accent, #2563eb);
  }
  :root:not(.dark):not(.dark-theme):not([data-theme="dark"]):not([data-panel-tone="dark"]):not([data-ag-cp-theme="dark"]):not([data-agy-theme*="dark" i]):not([style*="color-scheme: dark" i]):not([style*="color-scheme:dark" i]):not([data-om-session-tabs-tone="dark"]) body:not(.dark):not(.dark-theme):not([data-theme="dark"]):not([data-panel-tone="dark"]):not([data-agy-theme*="dark" i]):not([data-om-session-tabs-tone="dark"]) .ag-msg-star.is-active {
    color: #d97706;
  }
}
#ag-cmdk-nav-root.light-theme:not(.dark-theme):not([data-ag-cp-theme="dark"]),
#ag-cmdk-nav-root[data-ag-cp-theme="light"]:not(.dark-theme),
.light-theme:not([data-panel-tone="dark"]) #ag-cmdk-nav-root:not(.dark-theme):not([data-ag-cp-theme="dark"]),
.light:not([data-panel-tone="dark"]) #ag-cmdk-nav-root:not(.dark-theme):not([data-ag-cp-theme="dark"]),
.ag-dynbg-light:not([data-panel-tone="dark"]) #ag-cmdk-nav-root:not(.dark-theme):not([data-ag-cp-theme="dark"]),
[data-theme="light"]:not([data-panel-tone="dark"]) #ag-cmdk-nav-root:not(.dark-theme):not([data-ag-cp-theme="dark"]),
[data-panel-tone="light"] #ag-cmdk-nav-root:not(.dark-theme):not([data-ag-cp-theme="dark"]),
[data-om-session-tabs-tone="light"]:not([data-panel-tone="dark"]) #ag-cmdk-nav-root:not(.dark-theme):not([data-ag-cp-theme="dark"]),
[data-agy-theme*="light" i]:not([data-panel-tone="dark"]) #ag-cmdk-nav-root:not(.dark-theme):not([data-ag-cp-theme="dark"]),
:root[style*="color-scheme: light" i]:not(.dark):not(.dark-theme):not([data-theme="dark"]):not([data-panel-tone="dark"]) #ag-cmdk-nav-root:not(.dark-theme):not([data-ag-cp-theme="dark"]),
:root[style*="color-scheme:light" i]:not(.dark):not(.dark-theme):not([data-theme="dark"]):not([data-panel-tone="dark"]) #ag-cmdk-nav-root:not(.dark-theme):not([data-ag-cp-theme="dark"]) {
  --ag-cp-bg: rgba(250, 251, 253, 0.9);
  --ag-cp-panel: rgba(255, 255, 255, 0.86);
  --ag-cp-border: rgba(15, 23, 42, 0.12);
  --ag-cp-border-strong: rgba(15, 23, 42, 0.22);
  --ag-cp-text: #1c2128;
  --ag-cp-muted: rgba(51, 65, 85, 0.66);
  --ag-cp-star-active: #d97706;
  --ag-cp-hover: rgba(15, 23, 42, 0.06);
  --ag-cp-mark: rgba(79, 140, 255, 0.2);
  --ag-cp-shadow: 0 20px 48px rgba(15, 23, 42, 0.18);
  --ag-cp-popover-shadow: 0 8px 20px rgba(15, 23, 42, 0.14);
  --ag-cp-guide-bg: rgba(255, 255, 255, 0.92);
  --ag-cp-guide-border: rgba(15, 23, 42, 0.14);
  --ag-cp-thinking-bg: rgba(248, 250, 252, 0.97);
  --ag-cp-thinking-border: rgba(15, 23, 42, 0.16);
}
html[data-ag-thinking-active="true"] #ag-cmdk-nav-root .ag-nav-capsule,
html[data-ag-thinking-active="true"] #ag-cmdk-nav-root .ag-star-guide-popover,
html[data-ag-thinking-active="true"] #ag-cmdk-nav-root .ag-nav-toast,
html[data-ag-thinking-active="true"] #ag-cmdk-nav-root .ag-cp-drawer,
html[data-ag-thinking-active="true"] #ag-cmdk-nav-root .ag-cp-panel {
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
  background: var(--ag-cp-thinking-bg, rgba(24, 26, 31, 0.96)) !important;
  border-color: var(--ag-cp-thinking-border, rgba(255, 255, 255, 0.18));
  color: var(--ag-cp-text);
}
#ag-cmdk-nav-root.light-theme:not(.dark-theme):not([data-ag-cp-theme="dark"]) .ag-cp-overlay,
#ag-cmdk-nav-root[data-ag-cp-theme="light"]:not(.dark-theme) .ag-cp-overlay,
.light-theme:not([data-panel-tone="dark"]) #ag-cmdk-nav-root:not(.dark-theme):not([data-ag-cp-theme="dark"]) .ag-cp-overlay,
.light:not([data-panel-tone="dark"]) #ag-cmdk-nav-root:not(.dark-theme):not([data-ag-cp-theme="dark"]) .ag-cp-overlay,
[data-theme="light"]:not([data-panel-tone="dark"]) #ag-cmdk-nav-root:not(.dark-theme):not([data-ag-cp-theme="dark"]) .ag-cp-overlay,
[data-panel-tone="light"] #ag-cmdk-nav-root:not(.dark-theme):not([data-ag-cp-theme="dark"]) .ag-cp-overlay,
[data-agy-theme*="light" i]:not([data-panel-tone="dark"]) #ag-cmdk-nav-root:not(.dark-theme):not([data-ag-cp-theme="dark"]) .ag-cp-overlay,
:root[style*="color-scheme: light" i]:not(.dark):not(.dark-theme):not([data-theme="dark"]):not([data-panel-tone="dark"]) #ag-cmdk-nav-root:not(.dark-theme):not([data-ag-cp-theme="dark"]) .ag-cp-overlay,
:root[style*="color-scheme:light" i]:not(.dark):not(.dark-theme):not([data-theme="dark"]):not([data-panel-tone="dark"]) #ag-cmdk-nav-root:not(.dark-theme):not([data-ag-cp-theme="dark"]) .ag-cp-overlay {
  background: rgba(226, 232, 240, 0.5);
}
#ag-cmdk-nav-root .ag-art-section-title {
  padding: 8px 14px 4px;
  font-size: 12px;
  color: var(--ag-cp-muted);
}
#ag-cmdk-nav-root .ag-art-section {
  padding: 0 14px 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
#ag-cmdk-nav-root .ag-art-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
  padding: 8px 10px;
  border-radius: 10px;
  border: 1px solid var(--ag-cp-border);
  background: var(--ag-cp-panel);
}
#ag-cmdk-nav-root .ag-art-row-title {
  font-size: 12px;
  color: var(--ag-cp-text);
}
#ag-cmdk-nav-root .ag-art-preview {
  flex: 1 1 180px;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  color: var(--ag-cp-muted);
}
#ag-cmdk-nav-root .ag-art-row-actions {
  display: inline-flex;
  gap: 6px;
  margin-left: auto;
}
#ag-cmdk-nav-root .ag-art-btn {
  height: 24px;
  padding: 0 9px;
  border-radius: 999px;
  border: 1px solid var(--ag-cp-border);
  background: transparent;
  color: var(--ag-cp-text);
  font-size: 12px;
  font-family: inherit;
  cursor: pointer;
  transition: opacity 120ms ease, transform 120ms ease;
}
#ag-cmdk-nav-root .ag-art-btn:hover {
  opacity: 0.86;
  transform: translate3d(0, -1px, 0);
}
@keyframes ag-cp-fade-in {
  from { opacity: 0; }
  to { opacity: 1; }
}
@keyframes ag-cp-panel-in {
  from { opacity: 0; transform: translate3d(0, -8px, 0) scale(0.985); }
  to { opacity: 1; transform: translate3d(0, 0, 0) scale(1); }
}
@keyframes ag-cp-drawer-in {
  from { opacity: 0; transform: translate3d(16px, 0, 0); }
  to { opacity: 1; transform: translate3d(0, 0, 0); }
}
@media (prefers-reduced-motion: reduce) {
  #ag-cmdk-nav-root .ag-cp-overlay,
  #ag-cmdk-nav-root .ag-cp-panel,
  #ag-cmdk-nav-root .ag-cp-drawer,
  #ag-cmdk-nav-root .ag-nav-capsule,
  #ag-cmdk-nav-root .ag-nav-capsule-track,
  #ag-cmdk-nav-root .ag-nav-capsule-controls,
  #ag-cmdk-nav-root .ag-nav-capsule-body,
  #ag-cmdk-nav-root .ag-nav-micro-btn,
  #ag-cmdk-nav-root .ag-star-guide-popover,
  #ag-cmdk-nav-root .ag-cp-item,
  #ag-cmdk-nav-root .ag-cp-chip,
  #ag-cmdk-nav-root .ag-msg-star,
  #ag-cmdk-nav-root .ag-cb-btn {
    animation: none !important;
    transition: none !important;
  }
}
`;
  }

  function createCommandPaletteAndNavController(options = {}) {
    const doc = options.document || (rootScope && rootScope.document) || null;
    const safeInvoke = (fn, fallback) => {
      if (typeof fn !== 'function') return fallback;
      try {
        const value = fn();
        return value == null ? fallback : value;
      } catch {
        return fallback;
      }
    };
    const initialLangRaw = options.lang != null ? options.lang : safeInvoke(options.getLang, '');
    let lang = normalizeLang(initialLangRaw);
    let copy = getCopy(lang);
    const storageCandidate = options.storage
      || (options.window && options.window.localStorage)
      || (doc && doc.defaultView && doc.defaultView.localStorage)
      || null;
    const storage = resolveStorage(storageCandidate);
    const envSource = options.env !== undefined
      ? options.env
      : (typeof process !== 'undefined' && process.env ? process.env : {});
    const testMode = options.testMode === true || isTestEnvironment(envSource);
    const nowFn = typeof options.now === 'function' ? options.now : () => Date.now();
    const shortcutManager = options.shortcutManager || createShortcutManager({
      storage,
      storageKey: options.shortcutStorageKey || SHORTCUTS_STORAGE_KEY
    });
    const bookmarkStore = options.bookmarkStore || createBookmarkStore({
      storage,
      storageKey: options.bookmarkStorageKey || BOOKMARKS_STORAGE_KEY
    });
    const searchIndex = options.searchIndex || null;
    const searchBackend = typeof options.searchBackend === 'function' ? options.searchBackend : null;
    const tagsBackend = typeof options.tagsBackend === 'function' ? options.tagsBackend : null;
    const bookmarksBackend = typeof options.bookmarksBackend === 'function' ? options.bookmarksBackend : null;
    let bookmarkSyncRevision = 0;
    let bookmarkMutationChain = Promise.resolve();
    let bookmarkBackendInitialSyncSettled = !bookmarksBackend;
    let bookmarkGuideSeenSyncedToBackend = false;
    let bookmarkGuideSeenSyncInFlight = false;
    const pendingBackendTimeoutTimers = new Set();
    let lastComposerInteractionAt = 0;
    let starGuideDismissedSessionKey = '';
    const starGuideAutoDismissMs = options.starGuideAutoDismissMs != null && Number.isFinite(Number(options.starGuideAutoDismissMs))
      ? Math.max(0, Number(options.starGuideAutoDismissMs))
      : STAR_GUIDE_AUTO_DISMISS_MS;
    const bookmarkBackendTimeoutMs = options.bookmarkBackendTimeoutMs != null && Number.isFinite(Number(options.bookmarkBackendTimeoutMs))
      ? Math.max(0, Number(options.bookmarkBackendTimeoutMs))
      : BOOKMARK_BACKEND_TIMEOUT_MS;
    const getDisplayMode = typeof options.getDisplayMode === 'function' ? options.getDisplayMode : null;
    const isNavCapsuleEnabledFn = typeof options.isNavCapsuleEnabled === 'function' ? options.isNavCapsuleEnabled : null;
    const onSaveNavCapsuleEnabled = typeof options.onSaveNavCapsuleEnabled === 'function' ? options.onSaveNavCapsuleEnabled : null;
    const saveSettingsFn = typeof options.saveSettings === 'function' ? options.saveSettings : null;
    const loadSettingsFn = typeof options.loadSettings === 'function' ? options.loadSettings : null;
    const narrowCollapseWidthPx = Number.isFinite(Number(options.narrowCollapseWidthPx))
      ? Math.max(240, Number(options.narrowCollapseWidthPx))
      : NAV_CAPSULE_NARROW_WIDTH_PX;
    const frameBudgetMs = Number.isFinite(Number(options.frameBudgetMs))
      ? Math.max(1, Number(options.frameBudgetMs))
      : DEFAULT_INCREMENTAL_FRAME_BUDGET_MS;
    const questionCountThrottleMs = Number.isFinite(Number(options.questionCountThrottleMs))
      ? Math.max(0, Number(options.questionCountThrottleMs))
      : DEFAULT_QUESTION_COUNT_THROTTLE_MS;
    const perfNowFn = typeof options.perfNow === 'function'
      ? options.perfNow
      : () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now());
    const navWindow = options.window || (doc && doc.defaultView) || (typeof rootScope !== 'undefined' ? rootScope : null);
    const hasExplicitOrWindowRaf = typeof options.requestAnimationFrame === 'function'
      || Boolean(navWindow && typeof navWindow.requestAnimationFrame === 'function')
      || typeof requestAnimationFrame === 'function';
    const requestRafFn = typeof options.requestAnimationFrame === 'function'
      ? options.requestAnimationFrame
      : ((navWindow && typeof navWindow.requestAnimationFrame === 'function')
        ? (fn) => navWindow.requestAnimationFrame(fn)
        : (typeof requestAnimationFrame === 'function'
          ? (fn) => requestAnimationFrame(fn)
          : (fn) => (setTimer ? setTimer(fn, 16) : null)));
    const cancelRafFn = typeof options.cancelAnimationFrame === 'function'
      ? options.cancelAnimationFrame
      : ((navWindow && typeof navWindow.cancelAnimationFrame === 'function')
        ? (id) => navWindow.cancelAnimationFrame(id)
        : (typeof cancelAnimationFrame === 'function'
          ? (id) => cancelAnimationFrame(id)
          : (id) => (clearTimer ? clearTimer(id) : undefined)));

    function readStorageFlag(key, defaultValue) {
      try {
        const raw = storage && typeof storage.getItem === 'function' ? storage.getItem(key) : null;
        if (raw === 'true' || raw === '1') return true;
        if (raw === 'false' || raw === '0') return false;
        if (navWindow && navWindow.localStorage && navWindow.localStorage !== storage && typeof navWindow.localStorage.getItem === 'function') {
          const wRaw = navWindow.localStorage.getItem(key);
          if (wRaw === 'true' || wRaw === '1') return true;
          if (wRaw === 'false' || wRaw === '0') return false;
        }
      } catch { }
      return defaultValue;
    }

    function writeStorageRaw(key, value) {
      const str = String(value);
      try {
        if (storage && typeof storage.setItem === 'function') storage.setItem(key, str);
      } catch { }
      try {
        if (navWindow && navWindow.localStorage && navWindow.localStorage !== storage && typeof navWindow.localStorage.setItem === 'function') {
          navWindow.localStorage.setItem(key, str);
        }
      } catch { }
    }

    function writeStorageFlag(key, value) {
      writeStorageRaw(key, value ? 'true' : 'false');
    }

    let lastExternalNavEnabled = isNavCapsuleEnabledFn ? safeInvoke(isNavCapsuleEnabledFn, true) !== false : null;
    const hasExplicitShowNavCapsule = typeof options.showNavCapsule === 'boolean';
    let navCapsuleEnabledState = isNavCapsuleEnabledFn
      ? lastExternalNavEnabled
      : (hasExplicitShowNavCapsule ? options.showNavCapsule : readStorageFlag(NAV_CAPSULE_ENABLED_STORAGE_KEY, true));
    let navCapsuleCollapsedPref = readStorageFlag(NAV_CAPSULE_COLLAPSED_STORAGE_KEY, false);
    let navCapsuleAutoCollapsed = false;
    let navCapsuleNarrowTempExpanded = false;
    let navToggleRevision = 0;

    function isNavCapsuleEnabledNow() {
      if (isNavCapsuleEnabledFn) {
        const extVal = safeInvoke(isNavCapsuleEnabledFn, true) !== false;
        if (extVal !== lastExternalNavEnabled) {
          lastExternalNavEnabled = extVal;
          navCapsuleEnabledState = extVal;
        }
      }
      return navCapsuleEnabledState !== false;
    }

    function isNavCapsuleEffectivelyCollapsed() {
      if (navCapsuleCollapsedPref) return true;
      return Boolean(navCapsuleAutoCollapsed && !navCapsuleNarrowTempExpanded);
    }

    function dispatchNavCapsuleToggleEvent(enabled, source) {
      if (!navWindow || typeof navWindow.dispatchEvent !== 'function') return;
      try {
        const CEvt = typeof navWindow.CustomEvent === 'function'
          ? navWindow.CustomEvent
          : (typeof CustomEvent === 'function' ? CustomEvent : null);
        const detail = { enabled: Boolean(enabled), source: String(source || 'nav-capsule') };
        const ev = CEvt
          ? new CEvt(NAV_CAPSULE_TOGGLE_EVENT, { detail })
          : { type: NAV_CAPSULE_TOGGLE_EVENT, detail };
        navWindow.dispatchEvent(ev);
      } catch { }
    }

    function persistNavCapsuleEnabledAsync(enabled, source) {
      const payload = {
        questionNavCapsuleEnabled: Boolean(enabled),
        uiPreferences: { questionNavCapsuleEnabled: Boolean(enabled) }
      };
      if (onSaveNavCapsuleEnabled) {
        try { Promise.resolve(onSaveNavCapsuleEnabled(Boolean(enabled), { source })).catch(() => { }); } catch { }
        return;
      }
      if (saveSettingsFn) {
        try { Promise.resolve(saveSettingsFn(payload)).catch(() => { }); } catch { }
        return;
      }
      if (navWindow && navWindow.contextMeterAPI && typeof navWindow.contextMeterAPI.saveSettings === 'function') {
        try { Promise.resolve(navWindow.contextMeterAPI.saveSettings(payload)).catch(() => { }); } catch { }
        return;
      }
      const live = navWindow && navWindow.__AGContextMeterLive;
      const fetchFn = typeof options.fetch === 'function' ? options.fetch : (!testMode && typeof fetch === 'function' ? fetch : null);
      if (fetchFn && live && live.port && live.token) {
        try {
          Promise.resolve(fetchFn(`http://127.0.0.1:${live.port}/save-settings`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-AG-Context-Token': String(live.token)
            },
            body: JSON.stringify(payload)
          })).catch(() => { });
        } catch { }
      }
    }

    function syncNavCapsuleEnabledFromSettings() {
      if (isNavCapsuleEnabledFn || hasExplicitShowNavCapsule) return Promise.resolve(null);
      const revAtStart = navToggleRevision;
      let req = null;
      if (loadSettingsFn) {
        try { req = Promise.resolve(loadSettingsFn()); } catch { req = null; }
      } else if (navWindow && navWindow.contextMeterAPI && typeof navWindow.contextMeterAPI.getSettings === 'function') {
        try { req = Promise.resolve(navWindow.contextMeterAPI.getSettings({})); } catch { req = null; }
      } else {
        const live = navWindow && navWindow.__AGContextMeterLive;
        const fetchFn = typeof options.fetch === 'function' ? options.fetch : (!testMode && typeof fetch === 'function' ? fetch : null);
        if (fetchFn && live && live.port && live.token) {
          try {
            req = Promise.resolve(fetchFn(`http://127.0.0.1:${live.port}/get-settings`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'X-AG-Context-Token': String(live.token)
              },
              body: JSON.stringify({})
            })).then((resp) => (resp && typeof resp.json === 'function' ? resp.json() : null));
          } catch { req = null; }
        }
      }
      if (!req) return Promise.resolve(null);
      return req.then((res) => {
        if (revAtStart !== navToggleRevision || !res || typeof res !== 'object') return null;
        const rawVal = typeof res.questionNavCapsuleEnabled === 'boolean'
          ? res.questionNavCapsuleEnabled
          : (typeof res.uiPreferences?.questionNavCapsuleEnabled === 'boolean'
            ? res.uiPreferences.questionNavCapsuleEnabled
            : null);
        if (typeof rawVal !== 'boolean') return null;
        if (rawVal !== navCapsuleEnabledState) {
          navCapsuleEnabledState = rawVal;
          state.navCapsuleEnabled = rawVal;
          writeStorageFlag(NAV_CAPSULE_ENABLED_STORAGE_KEY, rawVal);
          applyNavCapsuleToggleSideEffects(rawVal);
          dispatchNavCapsuleToggleEvent(rawVal, 'settings-sync');
          syncNavCapsuleGeometry();
        }
        return rawVal;
      }).catch(() => null);
    }

    function setNavCapsuleEnabled(enabled, setOpts = {}) {
      const next = Boolean(enabled);
      navToggleRevision += 1;
      navCapsuleEnabledState = next;
      state.navCapsuleEnabled = next;
      if (isNavCapsuleEnabledFn) {
        lastExternalNavEnabled = next;
      }
      writeStorageFlag(NAV_CAPSULE_ENABLED_STORAGE_KEY, next);
      if (dom.navCapsule && !next) {
        dom.navCapsule.hidden = true;
        dom.navCapsule.setAttribute('data-ag-nav-hidden-reason', 'disabled');
      }
      applyNavCapsuleToggleSideEffects(next);
      syncNavCapsuleGeometry();
      if (setOpts.emitEvent !== false) {
        dispatchNavCapsuleToggleEvent(next, setOpts.source || 'nav-capsule');
      }
      if (setOpts.persist !== false) {
        persistNavCapsuleEnabledAsync(next, setOpts.source || 'nav-capsule');
      }
      return { ok: true, enabled: next };
    }

    function setNavCapsuleVisible(enabled) {
      const next = enabled !== false;
      navToggleRevision += 1;
      navCapsuleEnabledState = next;
      state.navCapsuleEnabled = next;
      if (isNavCapsuleEnabledFn) {
        lastExternalNavEnabled = next;
      }
      applyNavCapsuleToggleSideEffects(next);
      return syncNavCapsuleGeometry();
    }

    function toggleNavCapsuleEnabled(toggleOpts = {}) {
      return setNavCapsuleEnabled(!isNavCapsuleEnabledNow(), toggleOpts);
    }

    function setNavCapsuleCollapsed(collapsed, collapseOpts = {}) {
      const next = Boolean(collapsed);
      if (navCapsuleAutoCollapsed && !navCapsuleCollapsedPref && collapseOpts.persist !== true) {
        navCapsuleNarrowTempExpanded = !next;
      } else {
        navCapsuleCollapsedPref = next;
        if (next) navCapsuleNarrowTempExpanded = false;
        if (collapseOpts.persist !== false) {
          writeStorageFlag(NAV_CAPSULE_COLLAPSED_STORAGE_KEY, next);
        }
      }
      state.navCapsuleCollapsed = isNavCapsuleEffectivelyCollapsed();
      syncNavCapsuleGeometry();
      return { ok: true, collapsed: isNavCapsuleEffectivelyCollapsed(), persisted: navCapsuleCollapsedPref };
    }

    function toggleNavCapsuleCollapsed() {
      return setNavCapsuleCollapsed(!isNavCapsuleEffectivelyCollapsed());
    }
    const baseHandlers = { ...(options.handlers || {}), ...(options.actionHandlers || {}) };
    const handlerAliases = {
      toggleMode: options.onToggleDisplayMode,
      openStorageCleanup: options.onOpenStorageCleanup,
      openStorageHealth: options.onOpenStorageHealth || options.onOpenStorageCleanup,
      copyCurrentHandoff: options.onCopyCurrentHandoff,
      copySwitchProfile: options.onCopySwitchProfile,
      openBatchManage: options.onToggleBatchMode,
      exportSession: options.onExportCurrentSession,
      openCommunity: options.onOpenCommunityLounge,
      openContextSummary: options.onOpenContextInsights,
      cycleTheme: options.onCycleTheme,
      setTheme: options.onSetTheme
    };
    const actionHandlers = { ...baseHandlers };
    for (const [name, fn] of Object.entries(handlerAliases)) {
      if (typeof actionHandlers[name] !== 'function' && typeof fn === 'function') actionHandlers[name] = fn;
    }
    const getCurrentSessionId = typeof options.getCurrentSessionId === 'function' ? options.getCurrentSessionId : null;
    const getCurrentSession = typeof options.getCurrentSession === 'function'
      ? options.getCurrentSession
      : (getCurrentSessionId
        ? () => ({ cascadeId: String(safeInvoke(getCurrentSessionId, '') || '').trim() })
        : () => null);
    const getCurrentStepIndex = typeof options.getCurrentStepIndex === 'function' ? options.getCurrentStepIndex : () => null;
    const getCurrentSessionMessages = typeof options.getCurrentSessionMessages === 'function'
      ? options.getCurrentSessionMessages
      : () => [];
    const onJumpToMessage = typeof options.onJumpToMessage === 'function' ? options.onJumpToMessage : null;
    const onBookmarkToggle = typeof options.onBookmarkToggle === 'function' ? options.onBookmarkToggle : null;
    const resolveNavigationTarget = typeof options.resolveNavigationTarget === 'function' ? options.resolveNavigationTarget : null;
    const hoverCollapseDelayMs = Number.isFinite(Number(options.hoverCollapseDelayMs)) ? Math.max(0, Number(options.hoverCollapseDelayMs)) : NAV_LEAVE_DEBOUNCE_MS;
    const throttleMs = Number.isFinite(Number(options.throttleMs)) ? Math.max(0, Number(options.throttleMs)) : 16;
    const setTimer = typeof options.setTimeout === 'function' ? options.setTimeout : (typeof setTimeout === 'function' ? setTimeout : null);
    const clearTimer = typeof options.clearTimeout === 'function' ? options.clearTimeout : (typeof clearTimeout === 'function' ? clearTimeout : null);

    const state = {
      open: false,
      mode: 'command',
      modeOverride: null,
      input: '',
      selectedIndex: 0,
      commandItems: [],
      searchResults: [],
      searchTotal: 0,
      searchError: null,
      searchPending: false,
      filters: { tags: [], project: '', timeRange: 'all' },
      tagCloud: null,
      shortcutsPanelOpen: false,
      recordingAction: null,
      bookmarksPanelOpen: false,
      artifactsPanelOpen: false,
      artifacts: { codeBlocks: [], tables: [], totalCodeBlocks: 0, totalTables: 0, total: 0 },
      lastCopied: null,
      lastShortcutError: null,
      navCapsuleEnabled: navCapsuleEnabledState,
      navCapsuleCollapsed: navCapsuleCollapsedPref,
      navCollapsing: false,
      navVisuallyExpanded: false,
      navHoverExpanded: false,
      navFocused: false,
      navFreeGutterPx: null,
      navFreeGutterSource: 'none',
      navGutterCollapsed: false,
      navGutterCollapsedInitialized: false,
      questionCount: 0
    };

    const mountedStars = new Set();
    const handledStarEvents = new WeakSet();
    const boundStarButtons = new WeakSet();
    let controllerDisposed = false;
    let bookmarkStarGuideSeen = false;
    let questionCountThrottleTimer = null;
    let questionCountDirty = false;
    let lastQuestionCountRefreshAt = 0;

    const incQueue = {
      walkStack: [],
      walkVisited: new Set(),
      preList: [],
      preHead: 0,
      preSet: new Set(),
      starList: [],
      starHead: 0,
      starSet: new Set(),
      fallbackStarStepByView: new Map(),
      sessionRouteKey: '',
      framesUsed: 0,
      processedPres: 0,
      processedStars: 0,
      lastFrameDurationMs: 0,
      maxFrameDurationMs: 0,
      queueClearedCount: 0,
      observerBatches: 0,
      questionCountRefreshCount: 0
    };

    let pendingSearch = false;
    let throttleTimer = null;
    let backendSearchSeq = 0;
    let activeSearchPromise = null;
    let activeTagPromise = null;
    const dom = {
      root: null,
      overlay: null,
      input: null,
      modeCommandBtn: null,
      modeSearchBtn: null,
      filtersEl: null,
      listEl: null,
      footerEl: null,
      bookmarksPanel: null,
      shortcutsPanel: null,
      artifactsPanel: null,
      navCapsule: null,
      navTrack: null,
      navBody: null,
      navToast: null,
      navToastTimer: null,
      navCollapsingTimer: null,
      navHoverCollapseTimer: null,
      navProseSyncTimer: null,
      navProseTypingDeferTimer: null,
      navGeoTypingDeferTimer: null,
      navGeoTypingDeferOpts: null,
      navIncTypingDeferTimer: null,
      navSettleTimer: null,
      navSettleState: null,
      navSettleTimers: null,
      navPendingGeoWhileHidden: false,
      navPendingGeoSettleWhileHidden: false,
      navPendingProseSyncWhileHidden: false,
      navPendingIncrementalWhileHidden: false,
      navVisibilityChangeHandler: null,
      navWinFocusHandler: null,
      navWinBlurHandler: null,
      navDockAnchor: null,
      navResizeObserver: null,
      navObservedTargets: null,
      navWatchedAncestors: null,
      navTargetsDirty: true,
      lastNavRebindAt: 0,
      lastNavAttrBindAt: 0,
      lastNavClickSettleAt: 0,
      navKeydownRaf: null,
      observedConvEl: null,
      lastPrimaryConvEl: null,
      navLayoutObserver: null,
      observedAttrTargets: null,
      navThemeObserver: null,
      observedThemeTargets: null,
      starGuideEl: null,
      starGuideAnchorStar: null,
      starGuideSessionId: '',
      starGuideShownAt: 0,
      starGuideHovered: false,
      starGuideAutoDismissTimer: null,
      starGuideScrollHandler: null,
      starGuideScrollRaf: null,
      starGuideScrollPending: false,
      starGuideComposerResizeObserver: null,
      starGuideComposerResizeTargets: null,
      starGuideComposerResizeRaf: null,
      starGuideComposerResizePending: false,
      starGuideFocusInHandler: null,
      starGuideMouseEnterHandler: null,
      starGuideMouseLeaveHandler: null,
      navPointerMoveHandler: null,
      navPointerDownHandler: null,
      navMouseEnterHandler: null,
      navMouseLeaveHandler: null,
      navFocusInHandler: null,
      navFocusOutHandler: null,
      navDocPointerdownHandler: null,
      navDocKeydownHandler: null,
      navTransitionRunHandler: null,
      navTransitionEndHandler: null,
      navAnimationEndHandler: null,
      starDocClickHandler: null,
      lastNavPointerDownAt: 0,
      lastNavPointerType: '',
      lastExpandedCapsuleWidth: 104,
      lastNavRightPx: 12,
      lastNavIsNarrowPane: false,
      appliedDocThemeAttr: false,
      keydownBound: false,
      enhancer: null
    };

    const openSnippetBridge = typeof options.openSnippetInEditor === 'function'
      ? async (payload = {}) => {
        const code = String(payload.code != null ? payload.code : (payload.content != null ? payload.content : ''));
        const snippetLang = payload.language || '';
        const ext = payload.ext || inferCodeExtension(snippetLang);
        const fileName = payload.fileName || buildCodeBlockFileName(snippetLang, { timestamp: nowFn() });
        const res = await options.openSnippetInEditor({ content: code, ext, language: snippetLang, fileName, code });
        if (res && typeof res === 'object') return res;
        return { ok: Boolean(res), status: res ? 'opened' : 'failed', fileName };
      }
      : null;

    const codeEnhancer = createCodeBlockEnhancer({
      document: doc,
      lang,
      copy,
      enabled: options.codeBlockActionsEnabled !== false,
      testMode: () => testMode,
      now: nowFn,
      openCodeBlock: options.openCodeBlock || openSnippetBridge || undefined,
      editorBridge: options.editorBridge || openSnippetBridge || undefined,
      editorBackendUrl: options.editorBackendUrl,
      fetch: options.fetch,
      onSaveCodeBlock: options.onSaveCodeBlock
    });
    dom.enhancer = codeEnhancer;

    function refreshLang() {
      if (typeof options.getLang !== 'function') return;
      const nextLang = normalizeLang(safeInvoke(options.getLang, lang));
      if (nextLang !== lang) {
        lang = nextLang;
        copy = getCopy(lang);
        codeEnhancer.setCopy(copy, lang);
        if (dom.root) {
          try { renderAll(); } catch { }
        }
      }
    }

    function resolveTheme() {
      const raw = typeof options.getTheme === 'function' ? safeInvoke(options.getTheme, '') : options.theme;
      const value = String(raw == null ? '' : raw).toLowerCase();
      if (value.includes('light')) return 'light';
      if (value.includes('dark')) return 'dark';
      if (doc) {
        const probes = [
          typeof doc.getElementById === 'function' ? doc.getElementById('ag-context-meter') : null,
          doc.body,
          doc.documentElement
        ].filter(Boolean);
        const readElToneAttr = (el, attrNames) => {
          if (!el || typeof el.getAttribute !== 'function') return '';
          for (const attrName of attrNames) {
            const v = String(el.getAttribute(attrName) == null ? '' : el.getAttribute(attrName)).toLowerCase();
            if (v.includes('dark')) return 'dark';
            if (v.includes('light')) return 'light';
          }
          return '';
        };
        for (const el of probes) {
          const panelTone = readElToneAttr(el, ['data-panel-tone']);
          if (panelTone) return panelTone;
        }
        for (const el of probes) {
          const secondaryTone = readElToneAttr(el, ['data-om-session-tabs-tone', 'data-theme', 'data-agy-theme']);
          if (secondaryTone) return secondaryTone;
          const cls = String(el.className || '');
          if (/\bdark-theme\b|\bdark\b/.test(cls)) return 'dark';
          if (/\blight-theme\b|\bag-dynbg-light\b/.test(cls)) return 'light';
          const inlineScheme = String(el.style && el.style.colorScheme || '').toLowerCase();
          if (inlineScheme.includes('dark')) return 'dark';
          if (inlineScheme.includes('light')) return 'light';
        }
      }
      return 'system';
    }

    function applyRootTheme() {
      if (!dom.root) return;
      const theme = resolveTheme();
      const nextClassName = theme === 'light' ? 'ag-cp-nav-root light-theme' : 'ag-cp-nav-root';
      if (dom.root.className !== nextClassName) {
        dom.root.className = nextClassName;
      }
      if (typeof dom.root.setAttribute === 'function' && dom.root.getAttribute?.('data-ag-cp-theme') !== theme) {
        dom.root.setAttribute('data-ag-cp-theme', theme);
      }
      if (doc && doc.documentElement && typeof doc.documentElement.setAttribute === 'function') {
        if (doc.documentElement.getAttribute?.('data-ag-cp-theme') !== theme) {
          doc.documentElement.setAttribute('data-ag-cp-theme', theme);
        }
        dom.appliedDocThemeAttr = true;
      }
    }

    function refreshCommandItems() {
      const query = state.mode === 'command'
        ? (state.input.startsWith('>') ? state.input.slice(1) : state.input)
        : '';
      state.commandItems = filterCommands(query, { lang });
    }

    function paletteItems() {
      const items = state.commandItems.map((cmd) => ({ kind: 'command', ...cmd }));
      const rawQuery = state.mode === 'command'
        ? (state.input.startsWith('>') ? state.input.slice(1) : state.input)
        : state.input;
      const query = String(rawQuery || '').trim().toLowerCase();
      if (!query) return items;
      for (const bm of bookmarkStore.list()) {
        const haystack = `${bm.preview} ${bm.cascadeId} ${bm.role}`.toLowerCase();
        if (!haystack.includes(query)) continue;
        items.push({
          kind: 'bookmark',
          id: `bookmark:${bm.id}`,
          group: 'bookmarks',
          title: bm.preview || bm.cascadeId,
          subtitle: bm.cascadeId,
          bookmark: bm
        });
      }
      return items;
    }

    function getTagPills() {
      let cloud = [];
      if (searchIndex && typeof searchIndex.getTagCloud === 'function') {
        const res = searchIndex.getTagCloud();
        cloud = res && Array.isArray(res.cloud) ? res.cloud : [];
      } else if (Array.isArray(state.tagCloud)) {
        cloud = state.tagCloud;
      }
      return cloud.map((item) => ({
        tag: item.tag,
        count: Number(item.count) || 0,
        active: state.filters.tags.includes(item.tag)
      }));
    }

    function getProjectOptions() {
      const set = new Set();
      const push = (value) => {
        const v = String(value == null ? '' : value).trim();
        if (v) set.add(v);
      };
      if (Array.isArray(options.projects)) {
        for (const p of options.projects) {
          if (p && typeof p === 'object') push(p.name || p.projectName || p.path);
          else push(p);
        }
      }
      for (const res of state.searchResults) push(res.projectName);
      return [...set].sort((a, b) => a.localeCompare(b));
    }

    function buildSearchSpec() {
      const timeRange = state.filters.timeRange && state.filters.timeRange !== 'all'
        ? state.filters.timeRange
        : null;
      return {
        keyword: state.input,
        tags: state.filters.tags.slice(),
        project: state.filters.project || undefined,
        timeRange,
        now: nowFn(),
        maxHitsPerSession: 4
      };
    }

    function applySearchResponse(res) {
      state.searchPending = false;
      if (!res || res.ok === false) {
        state.searchError = res && res.error ? String(res.error) : 'SEARCH_FAILED';
        state.searchResults = [];
        state.searchTotal = 0;
        return state.searchResults;
      }
      const payload = res && res.result && typeof res.result === 'object' && Array.isArray(res.result.results)
        ? res.result
        : res;
      state.searchResults = Array.isArray(payload.results) ? payload.results : [];
      state.searchTotal = Number(payload.total) || state.searchResults.length;
      state.selectedIndex = Math.min(state.selectedIndex, Math.max(0, state.searchResults.length - 1));
      return state.searchResults;
    }

    function runSearchNow() {
      state.searchError = null;
      if (!searchIndex || typeof searchIndex.searchSessions !== 'function') {
        if (!searchBackend) {
          state.searchResults = [];
          state.searchTotal = 0;
          state.searchPending = false;
          return state.searchResults;
        }
        const spec = buildSearchSpec();
        backendSearchSeq += 1;
        const seq = backendSearchSeq;
        let maybe;
        try {
          maybe = searchBackend(spec);
        } catch (err) {
          state.searchPending = false;
          state.searchError = String(err && err.message ? err.message : err);
          state.searchResults = [];
          state.searchTotal = 0;
          return state.searchResults;
        }
        if (maybe && typeof maybe.then === 'function') {
          state.searchPending = true;
          activeSearchPromise = maybe.then((res) => {
            if (seq !== backendSearchSeq) return state.searchResults;
            const out = applySearchResponse(res);
            if (state.open && state.mode === 'search') {
              renderPaletteList();
              renderPaletteFooter();
            }
            return out;
          }).catch((err) => {
            if (seq !== backendSearchSeq) return state.searchResults;
            state.searchPending = false;
            state.searchError = String(err && err.message ? err.message : err);
            state.searchResults = [];
            state.searchTotal = 0;
            if (state.open && state.mode === 'search') {
              renderPaletteList();
              renderPaletteFooter();
            }
            return state.searchResults;
          });
          return state.searchResults;
        }
        return applySearchResponse(maybe);
      }
      const spec = buildSearchSpec();
      let res;
      try {
        res = searchIndex.searchSessions(spec);
      } catch (err) {
        state.searchPending = false;
        state.searchError = String(err && err.message ? err.message : err);
        state.searchResults = [];
        state.searchTotal = 0;
        return state.searchResults;
      }
      return applySearchResponse(res);
    }

    async function waitForSearch() {
      if (activeSearchPromise) {
        try { await activeSearchPromise; } catch { }
      }
      return state.searchResults.slice();
    }

    async function refreshTagCloud() {
      if (!tagsBackend) return state.tagCloud || [];
      if (activeTagPromise) return activeTagPromise;
      activeTagPromise = Promise.resolve()
        .then(() => tagsBackend({ action: 'cloud' }))
        .then((res) => {
          const payload = res && res.result && typeof res.result === 'object' ? res.result : res;
          const cloud = payload && Array.isArray(payload.cloud) ? payload.cloud : [];
          state.tagCloud = cloud.map((item) => ({ tag: item.tag, count: Number(item.count) || 0 }));
          if (state.open) renderAll();
          return state.tagCloud;
        })
        .catch(() => state.tagCloud || [])
        .finally(() => {
          activeTagPromise = null;
        });
      return activeTagPromise;
    }

    function scheduleSearch() {
      pendingSearch = true;
      if (throttleTimer || !setTimer) return;
      throttleTimer = setTimer(() => {
        throttleTimer = null;
        if (!pendingSearch) return;
        pendingSearch = false;
        runSearchNow();
        renderPaletteList();
        renderPaletteFooter();
      }, throttleMs);
    }

    function flushPendingSearch() {
      if (throttleTimer && clearTimer) {
        clearTimer(throttleTimer);
        throttleTimer = null;
      }
      if (pendingSearch) {
        pendingSearch = false;
        runSearchNow();
      }
      renderPaletteList();
      renderPaletteFooter();
      return state.searchResults;
    }

    function resolveModeForInput(value, override) {
      const raw = String(value == null ? '' : value);
      if (raw.startsWith('>')) return 'command';
      if (override === 'command' || override === 'search') return override;
      return raw.trim() === '' ? 'command' : 'search';
    }

    function setPaletteInput(rawValue) {
      const value = String(rawValue == null ? '' : rawValue);
      state.input = value;
      const prefixed = value.startsWith('>');
      if (prefixed) state.modeOverride = null;
      state.mode = resolveModeForInput(value, state.modeOverride);
      state.selectedIndex = 0;
      if (state.mode === 'command') {
        refreshCommandItems();
        state.searchError = null;
        renderPaletteList();
        renderPaletteFilters();
        renderPaletteFooter();
        renderModeButtons();
      } else {
        state.commandItems = [];
        renderPaletteList();
        renderPaletteFilters();
        renderModeButtons();
        scheduleSearch();
      }
      if (dom.input && dom.input.value !== state.input) dom.input.value = state.input;
      if (dom.input && dom.input.setAttribute) {
        dom.input.setAttribute('placeholder', state.mode === 'command' ? copy.commandPlaceholder : copy.searchPlaceholder);
      }
      return getPaletteState();
    }

    function setPaletteMode(mode) {
      const next = mode === 'search' ? 'search' : 'command';
      let value = state.input;
      if (value.startsWith('>')) value = value.slice(1);
      state.modeOverride = next;
      state.input = value;
      state.mode = next;
      state.selectedIndex = 0;
      if (next === 'command') {
        refreshCommandItems();
        state.searchError = null;
        renderPaletteList();
        renderPaletteFilters();
        renderModeButtons();
        renderPaletteFooter();
      } else {
        state.commandItems = [];
        renderPaletteFilters();
        renderModeButtons();
        scheduleSearch();
        renderPaletteList();
        renderPaletteFooter();
      }
      if (dom.input) dom.input.value = state.input;
      return getPaletteState();
    }

    function togglePaletteMode() {
      return setPaletteMode(state.mode === 'command' ? 'search' : 'command');
    }

    function openPalette(openOptions = {}) {
      refreshLang();
      state.open = true;
      state.shortcutsPanelOpen = false;
      state.bookmarksPanelOpen = false;
      state.artifactsPanelOpen = false;
      resetCollapsedNavHoverState();
      if (typeof openOptions.mode === 'string') {
        state.modeOverride = openOptions.mode === 'search' ? 'search' : 'command';
      }
      state.input = '';
      state.selectedIndex = 0;
      setPaletteInput(openOptions.input != null ? openOptions.input : '');
      renderAll();
      focusPaletteInput();
      if (tagsBackend) refreshTagCloud();
      return getPaletteState();
    }

    function closePalette() {
      state.open = false;
      state.recordingAction = null;
      renderAll();
      return true;
    }

    function togglePalette() {
      if (state.open) {
        closePalette();
        return false;
      }
      openPalette();
      return true;
    }

    const boundTriggers = new Set();

    function onTriggerClick(event) {
      safePrevent(event);
      togglePalette();
    }

    function bindSearchTrigger(element) {
      if (!element || typeof element.addEventListener !== 'function') return false;
      if (boundTriggers.has(element)) return true;
      element.addEventListener('click', onTriggerClick);
      boundTriggers.add(element);
      return true;
    }

    function attachSearchTriggers(scope) {
      const target = scope || doc;
      if (!target || typeof target.querySelectorAll !== 'function') return 0;
      const nodes = target.querySelectorAll('[data-ag-cmd-search-trigger]');
      let count = 0;
      for (const node of nodes) {
        if (bindSearchTrigger(node)) count += 1;
      }
      return count;
    }

    function focusPaletteInput() {
      if (dom.input && typeof dom.input.focus === 'function') {
        try { dom.input.focus(); } catch { }
      }
    }

    function getPaletteState() {
      return {
        open: state.open,
        mode: state.mode,
        modeOverride: state.modeOverride,
        input: state.input,
        selectedIndex: state.selectedIndex,
        commandItems: state.commandItems.slice(),
        paletteItems: paletteItems(),
        searchResults: state.searchResults.slice(),
        searchTotal: state.searchTotal,
        searchError: state.searchError,
        searchPending: state.searchPending,
        displayMode: getDisplayMode ? String(safeInvoke(getDisplayMode, '') || '') : '',
        filters: {
          tags: state.filters.tags.slice(),
          project: state.filters.project,
          timeRange: state.filters.timeRange
        },
        tagPills: getTagPills(),
        projectOptions: getProjectOptions(),
        shortcutsPanelOpen: state.shortcutsPanelOpen,
        recordingAction: state.recordingAction,
        bookmarksPanelOpen: state.bookmarksPanelOpen,
        artifactsPanelOpen: state.artifactsPanelOpen,
        lastShortcutError: state.lastShortcutError
      };
    }

    function applyFilterChange() {
      state.selectedIndex = 0;
      if (state.open && state.mode === 'search') scheduleSearch();
      renderAll();
      return getPaletteState();
    }

    function toggleTagFilter(rawTag) {
      const tag = normalizeLocalTag(rawTag);
      if (!tag) return state.filters.tags.slice();
      const idx = state.filters.tags.indexOf(tag);
      if (idx >= 0) state.filters.tags.splice(idx, 1);
      else state.filters.tags.push(tag);
      applyFilterChange();
      return state.filters.tags.slice();
    }

    function setFilters(patch = {}) {
      if (Array.isArray(patch.tags)) {
        const tags = [];
        for (const raw of patch.tags) {
          const tag = normalizeLocalTag(raw);
          if (tag && !tags.includes(tag)) tags.push(tag);
        }
        state.filters.tags = tags;
      }
      if (patch.project !== undefined) {
        state.filters.project = String(patch.project == null ? '' : patch.project).trim();
      }
      if (patch.timeRange !== undefined) {
        const tr = patch.timeRange;
        if (tr == null || tr === '' || tr === 'all') state.filters.timeRange = 'all';
        else if (typeof tr === 'string' && ['today', '7d', '30d'].includes(tr)) state.filters.timeRange = tr;
        else if (typeof tr === 'object') state.filters.timeRange = tr;
      }
      return applyFilterChange();
    }

    function setProjectFilter(project) {
      return setFilters({ project });
    }

    function setTimeRangeFilter(timeRange) {
      return setFilters({ timeRange });
    }

    function executeCommand(commandId, execOptions = {}) {
      const cmd = findCommandDefinition(commandId);
      if (!cmd) return { ok: false, id: commandId, error: 'UNKNOWN_COMMAND' };
      const resolvedId = commandId || cmd.id;
      const args = typeof cmd.args === 'function' ? cmd.args() : (cmd.args ? { ...cmd.args } : {});
      if (cmd.internal) {
        let result;
        if (cmd.internal === 'nav.prevQuestion') result = jumpToQuestion('prev');
        else if (cmd.internal === 'nav.nextQuestion') result = jumpToQuestion('next');
        else if (cmd.internal === 'nav.capsule.toggle') {
          result = toggleNavCapsuleEnabled({ source: 'command-palette' });
          if (state.open && !execOptions.keepPaletteOpen) {
            state.open = false;
            renderAll();
          }
        }
        else if (cmd.internal === 'bookmark.toggle') result = toggleBookmarkAt({});
        else if (cmd.internal === 'bookmarks.list') result = state.bookmarksPanelOpen ? closeBookmarksPanel() : openBookmarksPanel();
        else if (cmd.internal === 'shortcuts.customize') result = openShortcutPanel();
        else if (cmd.internal === 'artifacts.extract') result = openArtifactsPanel();
        else result = { ok: false, error: 'UNKNOWN_INTERNAL_ACTION' };
        return { ok: true, id: resolvedId, canonicalId: cmd.id, result };
      }
      const handler = cmd.handler ? actionHandlers[cmd.handler] : null;
      if (typeof handler !== 'function') {
        return { ok: false, id: resolvedId, canonicalId: cmd.id, error: 'HANDLER_UNAVAILABLE', handler: cmd.handler || '' };
      }
      try {
        const result = handler(args, { command: cmd, controller: api, session: getCurrentSession() });
        if (state.open && !execOptions.keepPaletteOpen) {
          state.open = false;
          renderAll();
        }
        return { ok: true, id: resolvedId, canonicalId: cmd.id, result };
      } catch (err) {
        return { ok: false, id: resolvedId, canonicalId: cmd.id, error: 'HANDLER_ERROR', detail: String(err && err.message ? err.message : err) };
      }
    }

    function selectPaletteItem(index) {
      const items = paletteItems();
      const idx = Number.isInteger(index) ? index : state.selectedIndex;
      const item = items[idx];
      if (!item) return { ok: false, error: 'NO_ITEM' };
      if (item.kind === 'bookmark') return jumpToBookmark(item.bookmark.id);
      return executeCommand(item.id);
    }

    function selectSearchResult(resultOrId, hit) {
      let result = resultOrId;
      if (typeof resultOrId === 'string') {
        result = state.searchResults.find((item) => item.cascadeId === resultOrId) || { cascadeId: resultOrId, messageHits: [] };
      }
      if (!result || !result.cascadeId) return { ok: false, error: 'RESULT_NOT_FOUND' };
      if (!onJumpToMessage) return { ok: false, error: 'JUMP_HANDLER_UNAVAILABLE' };
      const targetHit = hit || (Array.isArray(result.messageHits) && result.messageHits.length ? result.messageHits[0] : null);
      const payload = {
        cascadeId: result.cascadeId,
        stepIndex: targetHit && targetHit.stepIndex != null ? targetHit.stepIndex : null,
        turnIndex: targetHit && targetHit.turnIndex != null ? targetHit.turnIndex : null,
        query: state.input,
        source: hit ? 'search-hit' : 'search-result'
      };
      try {
        onJumpToMessage(payload);
      } catch (err) {
        return { ok: false, error: 'JUMP_HANDLER_ERROR', detail: String(err && err.message ? err.message : err) };
      }
      state.open = false;
      state.selectedIndex = 0;
      renderAll();
      return { ok: true, target: payload, result };
    }

    function moveSelection(delta) {
      const length = state.mode === 'search' ? state.searchResults.length : paletteItems().length;
      if (!length) return state.selectedIndex;
      const next = (state.selectedIndex + delta + length) % length;
      state.selectedIndex = next;
      renderPaletteList();
      return next;
    }

    const SINGLE_SESSION_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const SINGLE_SESSION_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/;

    function isValidSingleSessionUuid(raw) {
      const value = String(raw == null ? '' : raw).trim();
      return Boolean(value && SINGLE_SESSION_UUID_RE.test(value));
    }

    function isValidSingleSessionId(raw) {
      const value = normalizeBookmarkCascadeId(raw);
      if (!value) return false;
      return SINGLE_SESSION_UUID_RE.test(value) || SINGLE_SESSION_ID_RE.test(value);
    }

    function extractFocusedParamFromSearch(searchStr) {
      const rawSearch = String(searchStr == null ? '' : searchStr).trim();
      if (!rawSearch) return '';
      try {
        const query = rawSearch.startsWith('?') ? rawSearch.slice(1) : rawSearch;
        if (typeof URLSearchParams === 'function') {
          const params = new URLSearchParams(query);
          const focused = params.get('focused');
          return focused == null ? '' : String(focused).trim();
        }
        const match = query.match(/(?:^|&)focused=([^&]*)/);
        return match && match[1] ? decodeURIComponent(match[1]).trim() : '';
      } catch {
        return '';
      }
    }

    function pickFirstValidSessionIdFromSegment(segment) {
      const decoded = String(segment == null ? '' : segment).trim();
      if (!decoded) return '';
      if (decoded.includes('+')) {
        const parts = decoded.split('+').map((part) => part.trim()).filter(Boolean);
        const firstUuid = parts.find((part) => isValidSingleSessionUuid(part));
        if (firstUuid) return normalizeBookmarkCascadeId(firstUuid);
        const firstValid = parts.find((part) => isValidSingleSessionId(part));
        return firstValid ? normalizeBookmarkCascadeId(firstValid) : '';
      }
      return isValidSingleSessionId(decoded) ? normalizeBookmarkCascadeId(decoded) : '';
    }

    function normalizeSingleSessionId(raw, winObj) {
      const value = String(raw == null ? '' : raw).trim();
      if (!value || value === 'default') return '';
      if (!value.includes('+')) return isValidSingleSessionId(value) ? normalizeBookmarkCascadeId(value) : '';
      const parts = value.split('+').map((part) => part.trim()).filter(Boolean);
      const normParts = parts.map((part) => normalizeBookmarkCascadeId(part)).filter(Boolean);
      const focusedRaw = extractFocusedParamFromSearch(winObj && winObj.location && winObj.location.search);
      const normFocused = normalizeBookmarkCascadeId(focusedRaw);
      if (normFocused && isValidSingleSessionId(normFocused) && (isValidSingleSessionUuid(normFocused) || normParts.includes(normFocused))) {
        return normFocused;
      }
      return pickFirstValidSessionIdFromSegment(value);
    }

    function isBlankSplitSlotToken(raw) {
      return String(raw == null ? '' : raw).trim().toLowerCase() === '_new';
    }

    function readExplicitBlankSessionSlot(el) {
      if (!el || typeof el.getAttribute !== 'function') return false;
      const nativeRaw = String(
        el.getAttribute('data-cascade-id')
        || el.getAttribute('data-session-id')
        || ''
      ).trim();
      if (nativeRaw) return isBlankSplitSlotToken(nativeRaw);
      const pluginRaw = String(el.getAttribute('data-ag-cascade-id') || '').trim();
      return isBlankSplitSlotToken(pluginRaw);
    }

    function extractSplitPaneRouteInfo(winObj) {
      try {
        const loc = winObj && winObj.location;
        const pathStr = String((loc && loc.pathname) || '');
        const searchStr = String((loc && loc.search) || '');
        const match = pathStr.match(/\/c(?:\/([^/?#]*))?/);
        if (!match) return { isSplit: false, parts: [], slots: [], focusedId: '', isFocusedBlank: false, fallbackId: '' };
        const decodedSegment = match[1] ? decodeURIComponent(match[1]).trim() : '';
        const isSplit = decodedSegment.includes('+');
        const rawTokens = isSplit
          ? decodedSegment.split('+').map((part) => part.trim()).filter(Boolean)
          : (decodedSegment ? [decodedSegment] : []);
        const slots = rawTokens
          .map((part) => (isBlankSplitSlotToken(part) ? '_new' : (isValidSingleSessionId(part) ? normalizeBookmarkCascadeId(part) : '')))
          .filter(Boolean);
        const parts = slots.filter((part) => !isBlankSplitSlotToken(part));
        const focusedRaw = extractFocusedParamFromSearch(searchStr);
        let focusedId = '';
        let isFocusedBlank = false;
        if (focusedRaw) {
          if (isBlankSplitSlotToken(focusedRaw)) isFocusedBlank = true;
          else if (isValidSingleSessionUuid(focusedRaw)) focusedId = normalizeBookmarkCascadeId(focusedRaw);
          else if (isValidSingleSessionId(focusedRaw)) {
            const normFocused = normalizeBookmarkCascadeId(focusedRaw);
            if (parts.includes(normFocused)) focusedId = normFocused;
          }
        } else if (!isSplit && slots.length === 1 && isBlankSplitSlotToken(slots[0])) {
          isFocusedBlank = true;
        }
        const fallbackId = pickFirstValidSessionIdFromSegment(decodedSegment);
        return { isSplit, parts, slots, focusedId, isFocusedBlank, fallbackId };
      } catch {
        return { isSplit: false, parts: [], slots: [], focusedId: '', isFocusedBlank: false, fallbackId: '' };
      }
    }

    function hasSplitPaneRouteHint(winObj) {
      const info = extractSplitPaneRouteInfo(winObj);
      return Boolean(info.isSplit || info.focusedId);
    }

    function extractSessionIdFromPathname(winObj) {
      const info = extractSplitPaneRouteInfo(winObj);
      return info.focusedId || info.fallbackId || '';
    }

    function listVisibleConversationViews() {
      if (!doc || typeof doc.querySelectorAll !== 'function') return [];
      try {
        let views = Array.from(doc.querySelectorAll('[data-testid="conversation-view"]'));
        if (views.length === 0) {
          views = Array.from(doc.querySelectorAll('[data-testid="chat-pane"]'));
        }
        return views.filter((view) => view && view.isConnected !== false && view.hidden !== true && !isInsideAuxOrSideContainer(view));
      } catch {
        return [];
      }
    }

    function readExplicitSingleSessionId(el) {
      if (!el || typeof el.getAttribute !== 'function') return '';
      const nativeRaw = String(
        el.getAttribute('data-cascade-id')
        || el.getAttribute('data-session-id')
        || ''
      ).trim();
      if (nativeRaw) {
        if (nativeRaw.includes('+')) return '';
        return isValidSingleSessionId(nativeRaw) ? normalizeBookmarkCascadeId(nativeRaw) : '';
      }
      const pluginRaw = String(el.getAttribute('data-ag-cascade-id') || '').trim();
      if (!pluginRaw || pluginRaw.includes('+')) return '';
      return isValidSingleSessionId(pluginRaw) ? normalizeBookmarkCascadeId(pluginRaw) : '';
    }

    function isNodeContainedIn(ancestor, target) {
      if (!ancestor || !target) return false;
      if (ancestor === target) return true;
      if (typeof ancestor.contains === 'function') {
        try {
          return Boolean(ancestor.contains(target));
        } catch { }
      }
      let cur = target;
      let guard = 0;
      while (cur && guard < 32) {
        if (cur === ancestor) return true;
        cur = cur.parentNode;
        guard += 1;
      }
      return false;
    }

    function isNodeHiddenByAncestor(node) {
      let cur = node;
      let guard = 0;
      while (cur && guard < 24 && cur !== doc.body && cur !== doc.documentElement) {
        if (cur.hidden === true) return true;
        cur = cur.parentNode;
        guard += 1;
      }
      return false;
    }

    function isFocusedConversationView(view, allViews) {
      if (!view || typeof view.getAttribute !== 'function') return false;
      if (view.getAttribute('data-focused') === 'true') return true;
      let cur = view.parentNode;
      let depth = 0;
      while (cur && depth < 6 && cur !== doc.body && cur !== doc.documentElement) {
        if (typeof cur.getAttribute === 'function' && cur.getAttribute('data-focused') === 'true') {
          let containsOther = false;
          for (const other of allViews) {
            if (other && other !== view && isNodeContainedIn(cur, other)) {
              containsOther = true;
              break;
            }
          }
          if (!containsOther) return true;
        }
        cur = cur.parentNode;
        depth += 1;
      }
      return false;
    }

    function findActiveElementConversationView(views) {
      const activeEl = doc && doc.activeElement;
      if (!activeEl || activeEl === doc.body || activeEl === doc.documentElement) return null;
      if (dom.root && isNodeContainedIn(dom.root, activeEl)) return null;
      for (const view of views) {
        if (view && isNodeContainedIn(view, activeEl)) return view;
      }
      return null;
    }

    function resolveConversationViewSessionSlot(view, views, splitSlots) {
      if (readExplicitBlankSessionSlot(view)) return '_new';
      const explicitId = readExplicitSingleSessionId(view);
      if (explicitId) return explicitId;
      if (Array.isArray(splitSlots) && splitSlots.length > 0 && Array.isArray(views)) {
        const idx = views.indexOf(view);
        if (idx >= 0 && idx < splitSlots.length) {
          const slot = splitSlots[idx];
          if (isBlankSplitSlotToken(slot)) return '_new';
          if (isValidSingleSessionId(slot)) return slot;
        }
      }
      return '';
    }

    function resolveConversationViewSessionId(view, views, splitSlots) {
      const slot = resolveConversationViewSessionSlot(view, views, splitSlots);
      return isBlankSplitSlotToken(slot) ? '' : slot;
    }

    function extractDomFocusedConversationInfo(splitSlots) {
      const views = listVisibleConversationViews();
      for (let i = 0; i < views.length; i += 1) {
        const view = views[i];
        if (isFocusedConversationView(view, views)) {
          const slot = resolveConversationViewSessionSlot(view, views, splitSlots);
          if (isBlankSplitSlotToken(slot)) return { view, cascadeId: '', isBlank: true };
          if (slot) return { view, cascadeId: slot, isBlank: false };
        }
      }
      const activeView = findActiveElementConversationView(views);
      if (activeView) {
        const slot = resolveConversationViewSessionSlot(activeView, views, splitSlots);
        if (isBlankSplitSlotToken(slot)) return { view: activeView, cascadeId: '', isBlank: true };
        if (slot) return { view: activeView, cascadeId: slot, isBlank: false };
      }
      const activeEl = doc && doc.activeElement;
      if (activeEl && activeEl !== doc.body && activeEl !== doc.documentElement) {
        if (!(dom.root && isNodeContainedIn(dom.root, activeEl))) {
          let cur = activeEl;
          let guard = 0;
          while (cur && guard < 24 && cur !== doc.body && cur !== doc.documentElement) {
            if (readExplicitBlankSessionSlot(cur)) return { view: cur, cascadeId: '', isBlank: true };
            const cid = readExplicitSingleSessionId(cur);
            if (cid) return { view: cur, cascadeId: cid, isBlank: false };
            cur = cur.parentNode;
            guard += 1;
          }
        }
      }
      if (doc && typeof doc.querySelectorAll === 'function') {
        try {
          const focusedNodes = Array.from(doc.querySelectorAll('[data-focused="true"]'));
          for (const node of focusedNodes) {
            if (!node || node.isConnected === false || node.hidden === true) continue;
            if (readExplicitBlankSessionSlot(node)) return { view: node, cascadeId: '', isBlank: true };
            const cid = readExplicitSingleSessionId(node);
            if (cid) return { view: node, cascadeId: cid, isBlank: false };
          }
        } catch { }
      }
      return null;
    }

    function extractDomActiveSessionId() {
      const routeInfo = extractSplitPaneRouteInfo(navWindow);
      const focusedInfo = extractDomFocusedConversationInfo(routeInfo.slots);
      if (focusedInfo && focusedInfo.isBlank) return '';
      if (focusedInfo && focusedInfo.cascadeId) return focusedInfo.cascadeId;
      const views = listVisibleConversationViews();
      for (const view of views) {
        const cid = resolveConversationViewSessionId(view, views, routeInfo.slots);
        if (cid) return cid;
      }
      return '';
    }

    function buildBlankActiveSession(session) {
      return (session && typeof session === 'object') ? { ...session, cascadeId: '', isBlank: true } : { cascadeId: '', isBlank: true };
    }

    function resolveActiveSession(opts) {
      const fastOnly = Boolean(opts && opts.fastOnly);
      const routeInfo = extractSplitPaneRouteInfo(navWindow);
      const session = getCurrentSession();
      if (typeof session === 'string') {
        const rawStr = session.trim();
        if (rawStr) {
          if (isBlankSplitSlotToken(rawStr)) return { cascadeId: '', isBlank: true };
          if (rawStr.includes('+')) {
            if (routeInfo.isFocusedBlank) return { cascadeId: '', isBlank: true };
            const rawSlots = rawStr.split('+').map((part) => part.trim()).filter((part) => isValidSingleSessionId(part) || isBlankSplitSlotToken(part));
            const rawParts = rawSlots.filter((part) => isValidSingleSessionId(part));
            if (routeInfo.focusedId && (isValidSingleSessionUuid(routeInfo.focusedId) || rawParts.includes(routeInfo.focusedId))) {
              return { cascadeId: routeInfo.focusedId };
            }
            if (!fastOnly) {
              const domFocused = extractDomFocusedConversationInfo(rawSlots.length > 0 ? rawSlots : routeInfo.slots);
              if (domFocused && domFocused.isBlank) return { cascadeId: '', isBlank: true };
              if (domFocused && domFocused.cascadeId) return { cascadeId: domFocused.cascadeId };
            }
          } else if (routeInfo.isFocusedBlank && routeInfo.parts.includes(rawStr)) {
            return { cascadeId: '', isBlank: true };
          }
          const cascadeId = normalizeSingleSessionId(rawStr, navWindow);
          if (cascadeId) return { cascadeId };
        }
      } else if (session && typeof session === 'object') {
        const rawCascadeId = String(session.cascadeId || session.sessionId || session.id || '').trim();
        if (rawCascadeId) {
          if (isBlankSplitSlotToken(rawCascadeId)) return buildBlankActiveSession(session);
          if (rawCascadeId.includes('+')) {
            if (routeInfo.isFocusedBlank) return buildBlankActiveSession(session);
            const rawSlots = rawCascadeId.split('+').map((part) => part.trim()).filter((part) => isValidSingleSessionId(part) || isBlankSplitSlotToken(part));
            const rawParts = rawSlots.filter((part) => isValidSingleSessionId(part));
            if (routeInfo.focusedId && (isValidSingleSessionUuid(routeInfo.focusedId) || rawParts.includes(routeInfo.focusedId))) {
              return { ...session, cascadeId: routeInfo.focusedId };
            }
            if (!fastOnly) {
              const domFocused = extractDomFocusedConversationInfo(rawSlots.length > 0 ? rawSlots : routeInfo.slots);
              if (domFocused && domFocused.isBlank) return buildBlankActiveSession(session);
              if (domFocused && domFocused.cascadeId) {
                return { ...session, cascadeId: domFocused.cascadeId };
              }
            }
          } else if (routeInfo.isFocusedBlank && routeInfo.parts.includes(rawCascadeId)) {
            return buildBlankActiveSession(session);
          }
          const cascadeId = normalizeSingleSessionId(rawCascadeId, navWindow);
          if (cascadeId) {
            return cascadeId !== session.cascadeId ? { ...session, cascadeId } : session;
          }
        }
      }
      if (routeInfo.isFocusedBlank) {
        return buildBlankActiveSession(session);
      }
      if (routeInfo.focusedId) {
        return (session && typeof session === 'object') ? { ...session, cascadeId: routeInfo.focusedId } : { cascadeId: routeInfo.focusedId };
      }
      if (routeInfo.isSplit) {
        if (!fastOnly) {
          const domFocused = extractDomFocusedConversationInfo(routeInfo.slots);
          if (domFocused && domFocused.isBlank) {
            return buildBlankActiveSession(session);
          }
          if (domFocused && domFocused.cascadeId) {
            return (session && typeof session === 'object') ? { ...session, cascadeId: domFocused.cascadeId } : { cascadeId: domFocused.cascadeId };
          }
        } else {
          const activeEl = doc && doc.activeElement;
          if (activeEl && activeEl !== doc.body && activeEl !== doc.documentElement) {
            if (!(dom.root && isNodeContainedIn(dom.root, activeEl))) {
              let cur = activeEl;
              let guard = 0;
              while (cur && guard < 24 && cur !== doc.body && cur !== doc.documentElement) {
                if (readExplicitBlankSessionSlot(cur)) {
                  return buildBlankActiveSession(session);
                }
                const cid = readExplicitSingleSessionId(cur);
                if (cid) {
                  return (session && typeof session === 'object') ? { ...session, cascadeId: cid } : { cascadeId: cid };
                }
                cur = cur.parentNode;
                guard += 1;
              }
            }
          }
          if (
            dom.observedConvEl
            && dom.observedConvEl.isConnected !== false
            && dom.observedConvEl.hidden !== true
            && typeof dom.observedConvEl.getAttribute === 'function'
            && dom.observedConvEl.getAttribute('data-focused') === 'true'
          ) {
            if (readExplicitBlankSessionSlot(dom.observedConvEl)) {
              return buildBlankActiveSession(session);
            }
            const focusedObservedId = readExplicitSingleSessionId(dom.observedConvEl);
            if (focusedObservedId) {
              return (session && typeof session === 'object') ? { ...session, cascadeId: focusedObservedId } : { cascadeId: focusedObservedId };
            }
          }
        }
        if (routeInfo.fallbackId) {
          return (session && typeof session === 'object') ? { ...session, cascadeId: routeInfo.fallbackId } : { cascadeId: routeInfo.fallbackId };
        }
      }
      if (routeInfo.fallbackId) {
        return (session && typeof session === 'object') ? { ...session, cascadeId: routeInfo.fallbackId } : { cascadeId: routeInfo.fallbackId };
      }
      if (dom.observedConvEl && dom.observedConvEl.isConnected !== false && dom.observedConvEl.hidden !== true && typeof dom.observedConvEl.getAttribute === 'function') {
        if (readExplicitBlankSessionSlot(dom.observedConvEl)) {
          return buildBlankActiveSession(session);
        }
        const rawCachedDomId = String(dom.observedConvEl.getAttribute('data-cascade-id') || dom.observedConvEl.getAttribute('data-session-id') || '').trim();
        const cachedDomId = normalizeSingleSessionId(rawCachedDomId, navWindow);
        if (cachedDomId) {
          return (session && typeof session === 'object') ? { ...session, cascadeId: cachedDomId } : { cascadeId: cachedDomId };
        }
      }
      if (!fastOnly) {
        const domId = extractDomActiveSessionId();
        if (domId) {
          return (session && typeof session === 'object') ? { ...session, cascadeId: domId } : { cascadeId: domId };
        }
      }
      return (session && typeof session === 'object') ? session : {};
    }

    const fiberStepIndexCache = typeof WeakMap === 'function' ? new WeakMap() : null;

    function extractStepIndexFromFiber(node) {
      if (!node || typeof node !== 'object') return null;
      const routeKeyNow = String(incQueue.sessionRouteKey || '');
      if (fiberStepIndexCache) {
        const cached = fiberStepIndexCache.get(node);
        if (cached && cached.routeKey === routeKeyNow && Number.isInteger(cached.stepIndex) && cached.stepIndex > 0) {
          return cached.stepIndex;
        }
      }
      try {
        const keys = Object.keys(node);
        const fiberKey = keys.find((k) => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$'));
        if (!fiberKey) return null;
        let fiber = node[fiberKey];
        let hops = 0;
        while (fiber && hops < 12) {
          const props = fiber.memoizedProps;
          if (props && typeof props === 'object') {
            const raw = props.stepIndex
              ?? props.step?.metadata?.sourceTrajectoryStepInfo?.stepIndex
              ?? props.step?.stepIndex
              ?? props.step?.index;
            if (raw != null && raw !== '' && Number.isFinite(Number(raw)) && Number(raw) >= 0) {
              const resolved = Math.trunc(Number(raw));
              if (fiberStepIndexCache && resolved > 0) {
                fiberStepIndexCache.set(node, { routeKey: routeKeyNow, stepIndex: resolved });
              }
              return resolved;
            }
          }
          fiber = fiber.return;
          hops += 1;
        }
      } catch { }
      return null;
    }

    function findHostMessageNodeForStar(starEl) {
      if (!starEl) return null;
      let cur = starEl.parentNode;
      let guard = 0;
      while (cur && guard < 8) {
        if (typeof cur.getAttribute === 'function') {
          if (
            cur.getAttribute(STAR_ATTACHED_ATTR) === 'true'
            || cur.getAttribute('data-ag-step-index') != null
            || cur.getAttribute('data-ag-message-role') != null
            || cur.getAttribute('data-testid') === 'user-message'
            || cur.getAttribute('data-testid') === 'user-input-step'
            || cur.getAttribute('data-message-author-role') != null
          ) {
            return cur;
          }
        }
        cur = cur.parentNode;
        guard += 1;
      }
      return starEl.parentNode || null;
    }

    function findAncestorConversationView(node) {
      let cur = node;
      let guard = 0;
      while (cur && guard < 28) {
        if (typeof cur.getAttribute === 'function') {
          const tid = cur.getAttribute('data-testid');
          if (tid === 'conversation-view' || tid === 'chat-pane') return cur;
        }
        cur = cur.parentNode;
        guard += 1;
      }
      return null;
    }

    function readHostNativeSingleSessionId(el) {
      if (!el || typeof el.getAttribute !== 'function') return '';
      const rawCid = String(
        el.getAttribute('data-cascade-id')
        || el.getAttribute('data-session-id')
        || ''
      ).trim();
      if (!rawCid || rawCid.includes('+')) return '';
      return isValidSingleSessionId(rawCid) ? normalizeBookmarkCascadeId(rawCid) : '';
    }

    function resolveStarDirectOwnerInfo(starEl, msgNode, views, routeInfo) {
      let cur = msgNode || (starEl && starEl.parentNode) || starEl;
      let guard = 0;
      let ancestorView = null;
      let nodeNativeCid = '';
      let nodePluginCid = '';
      let nodeIsBlank = false;
      while (cur && guard < 28) {
        if (typeof cur.getAttribute === 'function') {
          const tid = cur.getAttribute('data-testid');
          if (!ancestorView && (tid === 'conversation-view' || tid === 'chat-pane')) {
            ancestorView = cur;
            break;
          }
          if (!nodeIsBlank && readExplicitBlankSessionSlot(cur)) {
            nodeIsBlank = true;
          }
          if (!nodeNativeCid) {
            const nativeCid = readHostNativeSingleSessionId(cur);
            if (nativeCid) nodeNativeCid = nativeCid;
          }
          if (!nodePluginCid) {
            const pluginCid = normalizeBookmarkCascadeId(cur.getAttribute('data-ag-cascade-id') || '');
            if (pluginCid && isValidSingleSessionId(pluginCid)) nodePluginCid = pluginCid;
          }
        }
        cur = cur.parentNode;
        guard += 1;
      }

      const explicitFlag = starEl && typeof starEl.getAttribute === 'function'
        ? starEl.getAttribute('data-ag-explicit-cascade-id') === 'true'
        : false;
      const starExplicitCid = explicitFlag
        ? normalizeBookmarkCascadeId(starEl.getAttribute('data-ag-cascade-id') || '')
        : '';

      if (ancestorView) {
        if (readExplicitBlankSessionSlot(ancestorView)) {
          return { cascadeId: '', view: ancestorView, isBlank: true };
        }
        const viewExplicitCid = readExplicitSingleSessionId(ancestorView);
        if (viewExplicitCid) {
          return { cascadeId: viewExplicitCid, view: ancestorView, isBlank: false };
        }
        if (routeInfo && Array.isArray(routeInfo.slots) && routeInfo.slots.length > 0) {
          const slot = resolveConversationViewSessionSlot(ancestorView, views, routeInfo.slots);
          if (isBlankSplitSlotToken(slot)) {
            return { cascadeId: '', view: ancestorView, isBlank: true };
          }
          if (slot) return { cascadeId: normalizeBookmarkCascadeId(slot), view: ancestorView, isBlank: false };
        }
        if (nodeIsBlank) {
          return { cascadeId: '', view: ancestorView, isBlank: true };
        }
        if (nodeNativeCid) {
          return { cascadeId: nodeNativeCid, view: ancestorView, isBlank: false };
        }
        if (Array.isArray(views) && views.length > 1 && !isFocusedConversationView(ancestorView, views)) {
          return { cascadeId: '', view: ancestorView, isBlank: false, blockedForeignPane: true };
        }
        return {
          cascadeId: '',
          view: ancestorView,
          isBlank: false,
          fallbackPluginCid: nodePluginCid || starExplicitCid
        };
      }

      if (nodeIsBlank) return { cascadeId: '', view: null, isBlank: true };
      if (nodeNativeCid) return { cascadeId: nodeNativeCid, view: null, isBlank: false };
      if (nodePluginCid) return { cascadeId: nodePluginCid, view: null, isBlank: false };
      if (starExplicitCid) {
        return { cascadeId: starExplicitCid, view: null, isBlank: false };
      }
      return { cascadeId: '', view: null, isBlank: false };
    }

    function resolveCascadeIdForNode(starEl, msgNode, ctx) {
      const routeInfo = (ctx && ctx.routeInfo) || extractSplitPaneRouteInfo(navWindow);
      const views = (ctx && ctx.views) || listVisibleConversationViews();
      const direct = resolveStarDirectOwnerInfo(starEl, msgNode, views, routeInfo);
      if (direct.isBlank || direct.blockedForeignPane) return '';
      if (direct.cascadeId) return direct.cascadeId;
      const activeSession = (ctx && ctx.activeSession !== undefined) ? ctx.activeSession : resolveActiveSession();
      if (activeSession && activeSession.isBlank) return '';
      const activeCid = normalizeBookmarkCascadeId(activeSession && activeSession.cascadeId);
      if (activeCid) return activeCid;
      if (direct.fallbackPluginCid) return direct.fallbackPluginCid;
      return '';
    }

    function normalizePreviewForAnchorCompare(text) {
      return String(text == null ? '' : text).replace(/\s+/g, '').trim().toLowerCase();
    }

    function isBookmarkMatchedForNode(cascadeId, stepIndex, turnIndex, hostNode) {
      const cid = normalizeBookmarkCascadeId(cascadeId);
      if (!cid || (stepIndex == null && turnIndex == null)) return false;
      const bm = typeof bookmarkStore.find === 'function'
        ? bookmarkStore.find(cid, stepIndex, turnIndex)
        : (bookmarkStore.has(cid, stepIndex, turnIndex) ? { preview: '' } : null);
      if (!bm) return false;
      if (!hostNode || typeof hostNode.getAttribute !== 'function') return true;
      const isAutoStep = hostNode.getAttribute('data-ag-star-auto-step') === 'true';
      if (!isAutoStep) return true;
      const nativeStepAttr = hostNode.getAttribute('data-step-index');
      if (nativeStepAttr != null && nativeStepAttr !== '' && Number.isFinite(Number(nativeStepAttr))) return true;
      if (extractStepIndexFromFiber(hostNode) != null) return true;
      const bmNorm = normalizePreviewForAnchorCompare(bm.preview);
      const nodeNorm = normalizePreviewForAnchorCompare(extractMessagePreviewFromNode(hostNode));
      if ((bmNorm.length > 0) !== (nodeNorm.length > 0)) {
        if (nodeNorm.length === 0 && bmNorm.length > 0) {
          const curSession = resolveActiveSession({ fastOnly: true });
          const titleNorm = normalizePreviewForAnchorCompare(curSession && curSession.title);
          if (titleNorm && bmNorm === titleNorm) return true;
        }
        return false;
      }
      if (bmNorm.length > 0 && nodeNorm.length > 0) {
        if (bmNorm.length < 8 || nodeNorm.length < 8) {
          return bmNorm === nodeNorm;
        }
        if (bmNorm.length < 12 || nodeNorm.length < 12) {
          return bmNorm === nodeNorm || nodeNorm.startsWith(bmNorm) || bmNorm.startsWith(nodeNorm);
        }
        const bmPrefix = bmNorm.slice(0, 12);
        const nodePrefix = nodeNorm.slice(0, 12);
        if (!nodeNorm.startsWith(bmPrefix) && !bmNorm.startsWith(nodePrefix)) {
          return false;
        }
      }
      return true;
    }

    function resolveTargetConversationContainer(targetCascadeId, views, routeInfo) {
      if (!Array.isArray(views) || views.length === 0) return null;
      const slots = routeInfo && Array.isArray(routeInfo.slots) ? routeInfo.slots : (routeInfo && Array.isArray(routeInfo.parts) ? routeInfo.parts : []);
      if (targetCascadeId) {
        for (const view of views) {
          if (readExplicitSingleSessionId(view) === targetCascadeId) return view;
        }
        if (slots.length > 0) {
          for (const view of views) {
            if (resolveConversationViewSessionId(view, views, slots) === targetCascadeId) {
              return view;
            }
          }
        }
      }
      for (const view of views) {
        if (isFocusedConversationView(view, views)) {
          const cid = resolveConversationViewSessionId(view, views, slots);
          if (!targetCascadeId || !cid || cid === targetCascadeId) return view;
        }
      }
      const activeView = findActiveElementConversationView(views);
      if (activeView) {
        const cid = resolveConversationViewSessionId(activeView, views, slots);
        if (!targetCascadeId || !cid || cid === targetCascadeId) return activeView;
      }
      return null;
    }

    function starBelongsToTargetScope(star, hostNode, targetCascadeId, targetPaneEl, views, routeInfo) {
      if (!star || star.isConnected === false || isNodeHiddenByAncestor(star)) return false;
      const normTarget = normalizeBookmarkCascadeId(targetCascadeId);
      const owner = resolveStarDirectOwnerInfo(star, hostNode, views, routeInfo);
      const ownerCid = normalizeBookmarkCascadeId(owner.cascadeId || '');
      if (normTarget && ownerCid && ownerCid !== normTarget) {
        return false;
      }
      if (targetPaneEl) {
        if (isNodeContainedIn(targetPaneEl, star)) return true;
        if (owner.view && owner.view !== targetPaneEl) return false;
        if (views.length > 1 || (routeInfo && routeInfo.isSplit)) return false;
        if (normTarget && ownerCid === normTarget) return true;
        return false;
      }
      if (views.length > 1 || (routeInfo && routeInfo.isSplit)) {
        if (normTarget) {
          return Boolean(ownerCid && ownerCid === normTarget);
        }
        return false;
      }
      return true;
    }

    function isIgnoredPreviewSubnode(el) {
      if (!el || typeof el !== 'object') return false;
      if (hasClassToken(el, 'ag-msg-star') || hasClassToken(el, 'ag-star-guide-popover') || hasClassToken(el, 'ag-cb-bar')) {
        return true;
      }
      if (typeof el.getAttribute === 'function') {
        if (el.getAttribute('data-ag-star-action') != null) return true;
        if (el.getAttribute('data-ag-meter-ui') === 'true') return true;
        if (el.getAttribute('data-ag-cb-bar') === 'true') return true;
      }
      return false;
    }

    function collectCleanPreviewText(node, depth = 0) {
      if (!node || depth > 12) return '';
      if (node.nodeType === 3) return String(node.nodeValue != null ? node.nodeValue : (node.textContent || ''));
      if (node.nodeType === 1 && isIgnoredPreviewSubnode(node)) return '';
      const hasRealChildNodes = Boolean(node.childNodes && typeof node.childNodes.length === 'number' && node.childNodes.length > 0);
      const childList = hasRealChildNodes
        ? node.childNodes
        : ((node.children && typeof node.children.length === 'number' && node.children.length > 0) ? node.children : null);
      if (childList) {
        let out = '';
        for (let i = 0; i < childList.length; i += 1) {
          out += collectCleanPreviewText(childList[i], depth + 1);
          if (out.length >= MAX_BOOKMARK_PREVIEW_CHARS + 64) break;
        }
        if (out || hasRealChildNodes) return out;
      }
      return typeof node.textContent === 'string' ? node.textContent : '';
    }

    function extractMessagePreviewFromNode(msgNode) {
      if (!msgNode) return '';
      try {
        const rawText = collectCleanPreviewText(msgNode, 0);
        return rawText.replace(/\s+/g, ' ').trim().slice(0, MAX_BOOKMARK_PREVIEW_CHARS);
      } catch {
        return '';
      }
    }

    function fnv1a32Base36(str, maxSamples = 0) {
      const s = String(str || '');
      let h = 0x811c9dc5;
      const step = maxSamples > 0 ? Math.max(1, Math.floor(s.length / maxSamples)) : 1;
      for (let i = 0; i < s.length; i += step) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
      }
      if (step > 1) {
        const tailStart = Math.max(0, s.length - 24);
        for (let i = tailStart; i < s.length; i += 1) {
          h ^= s.charCodeAt(i);
          h = Math.imul(h, 0x01000193) >>> 0;
        }
      }
      return h.toString(36);
    }

    function hashCompactToken(str) {
      const s = String(str || '');
      if (!s) return '';
      if (s.length <= 48) return s;
      return `${s.slice(0, 20)}#${s.length}:${fnv1a32Base36(s, 256)}`;
    }

    function computeMessageNodeContentSignature(hostNode) {
      if (!hostNode) return '';
      const textSig = extractMessagePreviewFromNode(hostNode).slice(0, 80);
      if (textSig) return textSig;

      const primaryTokens = [];
      const fallbackTokens = [];
      let visited = 0;
      const MAX_VISITED = 48;
      const MAX_DEPTH = 12;
      const PRIMARY_MEDIA_ATTRS = [
        'src',
        'href',
        'data-src',
        'data-attachment-id',
        'data-file-path',
        'data-file-name',
        'data-media-id',
        'data-blob-id',
        'data-image-id',
        'data-message-id',
        'download',
        'poster',
        'srcset'
      ];
      const DESCRIPTIVE_ATTRS = ['alt', 'title', 'aria-label', 'data-id'];
      const PRIMARY_MEDIA_TAGS = new Set(['IMG', 'PICTURE', 'SOURCE', 'VIDEO', 'AUDIO', 'CANVAS', 'IFRAME', 'EMBED', 'OBJECT', 'A']);

      const readAttrOrProp = (el, attr) => {
        if (typeof el.getAttribute === 'function') {
          const v = el.getAttribute(attr);
          if (v != null && v !== '') return v;
        }
        if ((attr === 'src' || attr === 'href' || attr === 'alt' || attr === 'title') && typeof el[attr] === 'string' && el[attr]) {
          return el[attr];
        }
        return null;
      };

      const walk = (el, depth) => {
        if (!el || depth > MAX_DEPTH || visited >= MAX_VISITED || primaryTokens.length >= 8) return;
        if (depth > 0 && isIgnoredPreviewSubnode(el)) return;
        visited += 1;
        const tag = String(el.tagName || '').toUpperCase();
        if (depth > 0 && tag === 'SVG') {
          if (fallbackTokens.length < 6) {
            const svgParts = [];
            for (const attr of ['aria-label', 'title', 'data-icon', 'viewBox']) {
              const v = readAttrOrProp(el, attr);
              if (v != null && v !== '') svgParts.push(`${attr}=${hashCompactToken(v)}`);
            }
            const svgKids = el.children || [];
            let shapeSamples = 0;
            for (let i = 0; i < svgKids.length && shapeSamples < 2; i += 1) {
              const ch = svgKids[i];
              if (!ch) continue;
              const dVal = readAttrOrProp(ch, 'd') || readAttrOrProp(ch, 'href') || readAttrOrProp(ch, 'xlink:href');
              if (dVal != null && dVal !== '') {
                svgParts.push(`s${shapeSamples}=${hashCompactToken(dVal)}`);
                shapeSamples += 1;
              }
            }
            if (svgParts.length === 0) svgParts.push(`kids=${svgKids.length}`);
            fallbackTokens.push(`SVG[${svgParts.join('|')}]`);
          }
          return;
        }

        const primaryParts = [];
        for (let i = 0; i < PRIMARY_MEDIA_ATTRS.length; i += 1) {
          const attr = PRIMARY_MEDIA_ATTRS[i];
          const val = readAttrOrProp(el, attr);
          if (val != null && val !== '') {
            primaryParts.push(`${attr}=${hashCompactToken(val)}`);
          }
        }
        const bgImg = el.style && typeof el.style.backgroundImage === 'string' ? el.style.backgroundImage.trim() : '';
        if (bgImg && bgImg.includes('url(')) {
          primaryParts.push(`bg=${hashCompactToken(bgImg)}`);
        }
        const descParts = [];
        for (let i = 0; i < DESCRIPTIVE_ATTRS.length; i += 1) {
          const attr = DESCRIPTIVE_ATTRS[i];
          const val = readAttrOrProp(el, attr);
          if (val != null && val !== '') {
            descParts.push(`${attr}=${hashCompactToken(val)}`);
          }
        }
        const isPrimaryMediaNode = primaryParts.length > 0 || (depth > 0 && PRIMARY_MEDIA_TAGS.has(tag));
        if (isPrimaryMediaNode) {
          const parts = primaryParts.concat(descParts);
          if (depth > 0 && PRIMARY_MEDIA_TAGS.has(tag)) {
            const w = typeof el.getAttribute === 'function' ? el.getAttribute('width') : null;
            const h = typeof el.getAttribute === 'function' ? el.getAttribute('height') : null;
            if (w) parts.push(`w=${w}`);
            if (h) parts.push(`h=${h}`);
            if (parts.length === 0) {
              const childCount = el.children ? el.children.length : 0;
              parts.push(`kids=${childCount}`);
            }
          }
          primaryTokens.push(`${tag}[${parts.join('|')}]`);
        } else if (fallbackTokens.length < 6) {
          if (descParts.length > 0) {
            fallbackTokens.push(`${tag}[${descParts.join('|')}]`);
          } else if (depth > 0 && typeof el.getAttribute === 'function') {
            const tid = String(el.getAttribute('data-testid') || '').trim();
            if (tid && !tid.startsWith('ag-')) {
              fallbackTokens.push(`${tag}[tid=${hashCompactToken(tid)}]`);
            }
          }
        }

        const kids = el.children;
        if (kids && kids.length > 0) {
          for (let i = 0; i < kids.length && visited < MAX_VISITED && primaryTokens.length < 8; i += 1) {
            walk(kids[i], depth + 1);
          }
        }
      };

      try {
        walk(hostNode, 0);
      } catch { }
      const chosenTokens = primaryTokens.length > 0 ? primaryTokens : fallbackTokens;
      if (chosenTokens.length === 0) return '';
      const joined = chosenTokens.join('>');
      if (joined.length <= 140) return `__media__:${joined}`;
      return `__media__:${joined.slice(0, 96)}#${joined.length}:${fnv1a32Base36(joined, 0)}`;
    }

    function isNodeStaleUnmountedFromOtherSession(hostNode, targetCascadeId, views, routeInfo) {
      if (!hostNode || typeof hostNode.getAttribute !== 'function') return false;
      const normTarget = normalizeBookmarkCascadeId(targetCascadeId);
      if (!normTarget) return false;
      const ancestorView = findAncestorConversationView(hostNode);
      const explicitDomCid = (ancestorView ? readExplicitSingleSessionId(ancestorView) : '')
        || readHostNativeSingleSessionId(hostNode);
      if (explicitDomCid) {
        return explicitDomCid !== normTarget;
      }
      const boundCid = normalizeBookmarkCascadeId(hostNode.getAttribute('data-ag-bound-cid') || '');
      if (boundCid && boundCid !== normTarget) {
        const boundSig = hostNode.getAttribute('data-ag-bound-sig');
        if (boundSig != null && boundSig.length > 0) {
          const currentSig = computeMessageNodeContentSignature(hostNode);
          if (currentSig === boundSig) return true;
        }
      }
      if ((Array.isArray(views) && views.length > 1) || (routeInfo && routeInfo.isSplit)) {
        const owner = resolveMessageDomOwnerInfo(hostNode, views, routeInfo);
        if (owner.cascadeId) {
          return owner.cascadeId !== normTarget;
        }
      }
      return false;
    }

    function resolveFallbackCurrentPosition(messages, targetCascadeId) {
      const msgList = Array.isArray(messages) ? messages : [];
      const resolvedTargetCascadeId = String(targetCascadeId || resolveActiveSession().cascadeId || '').trim();
      const routeInfo = extractSplitPaneRouteInfo(navWindow);
      const views = listVisibleConversationViews();
      const targetPaneEl = resolveTargetConversationContainer(resolvedTargetCascadeId, views, routeInfo);
      const rawStars = [];
      if (mountedStars.size > 0) {
        for (const s of Array.from(mountedStars)) {
          if (s && s.isConnected !== false) rawStars.push(s);
        }
      } else if (doc && typeof doc.querySelectorAll === 'function') {
        try {
          for (const s of doc.querySelectorAll('.ag-msg-star')) {
            if (s && s.isConnected !== false) rawStars.push(s);
          }
        } catch { }
      }
      const candidateStars = [];
      for (const star of rawStars) {
        const hostNode = findHostMessageNodeForStar(star);
        if (isNodeStaleUnmountedFromOtherSession(hostNode, resolvedTargetCascadeId, views, routeInfo)) {
          continue;
        }
        if (starBelongsToTargetScope(star, hostNode, resolvedTargetCascadeId, targetPaneEl, views, routeInfo)) {
          candidateStars.push(star);
        }
      }
      if (candidateStars.length > 0) {
        const winH = Number((navWindow && navWindow.innerHeight) || (doc && doc.documentElement && doc.documentElement.clientHeight) || 0) || 0;
        const centerY = winH > 0 ? winH * 0.45 : 0;
        let bestStar = null;
        let bestDist = Infinity;
        for (const star of candidateStars) {
          const hostNode = findHostMessageNodeForStar(star);
          const rectHost = hostNode && typeof hostNode.getBoundingClientRect === 'function'
            ? hostNode.getBoundingClientRect()
            : (typeof star.getBoundingClientRect === 'function' ? star.getBoundingClientRect() : null);
          if (rectHost && rectHost.height > 0 && winH > 0) {
            const mid = (rectHost.top + rectHost.bottom) / 2;
            const inView = rectHost.bottom >= 0 && rectHost.top <= winH;
            const dist = Math.abs(mid - centerY) + (inView ? 0 : 10000);
            if (dist < bestDist) {
              bestDist = dist;
              bestStar = star;
            }
          }
        }
        const chosenStar = bestStar || candidateStars[candidateStars.length - 1];
        if (chosenStar && typeof chosenStar.getAttribute === 'function') {
          const sRaw = chosenStar.getAttribute('data-ag-step-index');
          const tRaw = chosenStar.getAttribute('data-ag-turn-index');
          const stepIdx = sRaw != null && sRaw !== '' && Number.isFinite(Number(sRaw)) ? Math.trunc(Number(sRaw)) : null;
          const turnIdx = tRaw != null && tRaw !== '' && Number.isFinite(Number(tRaw)) ? Math.trunc(Number(tRaw)) : null;
          if (stepIdx != null || turnIdx != null) {
            const hostNode = findHostMessageNodeForStar(chosenStar);
            return {
              stepIndex: stepIdx,
              turnIndex: turnIdx,
              role: chosenStar.getAttribute('data-ag-role') || 'user',
              preview: extractMessagePreviewFromNode(hostNode)
            };
          }
        }
      }
      for (let i = msgList.length - 1; i >= 0; i -= 1) {
        const m = msgList[i];
        if (!m) continue;
        const normTargetCid = normalizeBookmarkCascadeId(resolvedTargetCascadeId);
        const normMsgCid = m.cascadeId ? normalizeBookmarkCascadeId(m.cascadeId) : '';
        if (normTargetCid && normMsgCid && normMsgCid !== normTargetCid) continue;
        const stepIdx = m.stepIndex != null && Number.isFinite(Number(m.stepIndex)) ? Math.trunc(Number(m.stepIndex)) : null;
        const turnIdx = m.turnIndex != null && Number.isFinite(Number(m.turnIndex)) ? Math.trunc(Number(m.turnIndex)) : null;
        if (stepIdx != null || turnIdx != null) {
          return {
            stepIndex: stepIdx,
            turnIndex: turnIdx,
            role: m.role || 'user',
            preview: String(m.text || '').trim()
          };
        }
      }
      return null;
    }

    function resolveMessageDomOwnerInfo(msgEl, views, routeInfo) {
      if (!msgEl || typeof msgEl !== 'object') return { cascadeId: '', view: null, isBlank: false };
      let cur = msgEl;
      let guard = 0;
      let ancestorView = null;
      let nodeNativeCid = '';
      let nodePluginCid = '';
      let nodeIsBlank = false;
      while (cur && guard < 28) {
        if (typeof cur.getAttribute === 'function') {
          const tid = cur.getAttribute('data-testid');
          if (!ancestorView && (tid === 'conversation-view' || tid === 'chat-pane')) {
            ancestorView = cur;
            break;
          }
          if (!nodeIsBlank && readExplicitBlankSessionSlot(cur)) {
            nodeIsBlank = true;
          }
          if (!nodeNativeCid) {
            const nativeCid = readHostNativeSingleSessionId(cur);
            if (nativeCid) nodeNativeCid = nativeCid;
          }
          if (!nodePluginCid) {
            const pluginCid = normalizeBookmarkCascadeId(cur.getAttribute('data-ag-cascade-id') || '');
            if (pluginCid && isValidSingleSessionId(pluginCid)) nodePluginCid = pluginCid;
          }
        }
        cur = cur.parentNode;
        guard += 1;
      }
      if (ancestorView) {
        if (readExplicitBlankSessionSlot(ancestorView)) {
          return { cascadeId: '', view: ancestorView, isBlank: true };
        }
        const viewExplicitCid = readExplicitSingleSessionId(ancestorView);
        if (viewExplicitCid) {
          return { cascadeId: viewExplicitCid, view: ancestorView, isBlank: false };
        }
        const slots = routeInfo && Array.isArray(routeInfo.slots) ? routeInfo.slots : [];
        if (slots.length > 0) {
          const slot = resolveConversationViewSessionSlot(ancestorView, views, slots);
          if (isBlankSplitSlotToken(slot)) return { cascadeId: '', view: ancestorView, isBlank: true };
          if (slot) return { cascadeId: normalizeBookmarkCascadeId(slot), view: ancestorView, isBlank: false };
        }
        if (nodeIsBlank) return { cascadeId: '', view: ancestorView, isBlank: true };
        if (nodeNativeCid) return { cascadeId: nodeNativeCid, view: ancestorView, isBlank: false };
        return { cascadeId: '', view: ancestorView, isBlank: false };
      }
      if (nodeIsBlank) return { cascadeId: '', view: null, isBlank: true };
      if (nodeNativeCid) return { cascadeId: nodeNativeCid, view: null, isBlank: false };
      if (nodePluginCid) return { cascadeId: nodePluginCid, view: null, isBlank: false };
      return { cascadeId: '', view: null, isBlank: false };
    }

    function filterMessagesForActiveScope(rawMessages, scopeOpts = {}) {
      const list = Array.isArray(rawMessages) ? rawMessages : [];
      if (!list.length) return [];
      const activeSession = scopeOpts.session || resolveActiveSession();
      const explicitCascadeId = scopeOpts.cascadeId != null ? normalizeBookmarkCascadeId(scopeOpts.cascadeId) : '';
      const hasExplicitCascade = Boolean(explicitCascadeId);
      const targetCascadeId = hasExplicitCascade
        ? explicitCascadeId
        : normalizeBookmarkCascadeId((activeSession && activeSession.cascadeId) || '');
      const routeInfo = extractSplitPaneRouteInfo(navWindow);
      const views = listVisibleConversationViews();
      const isSplitContext = Boolean(views.length > 1 || routeInfo.isSplit || routeInfo.isFocusedBlank);

      if (!hasExplicitCascade) {
        if (activeSession && activeSession.isBlank) return [];
        if (routeInfo.isFocusedBlank) return [];
        if (isSplitContext && !targetCascadeId) {
          const domFocused = extractDomFocusedConversationInfo(routeInfo.slots);
          if (domFocused && domFocused.isBlank) return [];
        }
      }

      const targetPaneEl = resolveTargetConversationContainer(targetCascadeId, views, routeInfo);
      return list.filter((m) => {
        if (!m || typeof m !== 'object') return false;
        const rawMsgCid = String(m.cascadeId || m.sessionId || '').trim();
        if (rawMsgCid) {
          if (isBlankSplitSlotToken(rawMsgCid)) return false;
          const msgCid = normalizeBookmarkCascadeId(rawMsgCid);
          if (targetCascadeId && msgCid && msgCid !== targetCascadeId) return false;
          if (!targetCascadeId && isSplitContext) return false;
        }
        const msgEl = m._domEl || m.el || m.element || m.node || null;
        if (msgEl && typeof msgEl === 'object') {
          if (targetCascadeId && isNodeStaleUnmountedFromOtherSession(msgEl, targetCascadeId, views, routeInfo)) {
            return false;
          }
          const owner = resolveMessageDomOwnerInfo(msgEl, views, routeInfo);
          const ownerCid = normalizeBookmarkCascadeId(owner.cascadeId || '');
          if (owner.isBlank) return false;
          if (targetCascadeId && ownerCid && ownerCid !== targetCascadeId) return false;
          if (targetPaneEl) {
            if (isNodeContainedIn(targetPaneEl, msgEl)) return true;
            if (owner.view && owner.view !== targetPaneEl) return false;
            if (isSplitContext) {
              if (msgEl.isConnected !== false) return false;
              const msgCid = normalizeBookmarkCascadeId(rawMsgCid);
              if (!msgCid || (targetCascadeId && msgCid !== targetCascadeId)) return false;
            }
          } else if (isSplitContext) {
            if (owner.view && !isFocusedConversationView(owner.view, views)) {
              if (!targetCascadeId || ownerCid !== targetCascadeId) return false;
            }
            if (!targetCascadeId) return false;
          }
        }
        return true;
      });
    }

    function getScopedCurrentSessionMessages(scopeOpts = {}) {
      const queryOpts = (scopeOpts && (scopeOpts.lite || scopeOpts.countOnly || scopeOpts.skipGeometry))
        ? { lite: Boolean(scopeOpts.lite), countOnly: Boolean(scopeOpts.countOnly), skipGeometry: Boolean(scopeOpts.skipGeometry) }
        : undefined;
      return filterMessagesForActiveScope(getCurrentSessionMessages(queryOpts) || [], scopeOpts);
    }

    function invokeBookmarksBackendWithTimeout(payload) {
      if (!bookmarksBackend || controllerDisposed) return Promise.resolve(null);
      if (!(bookmarkBackendTimeoutMs > 0) || !setTimer) {
        return Promise.resolve().then(() => bookmarksBackend(payload));
      }
      return new Promise((resolve, reject) => {
        let settled = false;
        let tid = null;
        const clearPendingTimer = () => {
          if (tid == null) return;
          pendingBackendTimeoutTimers.delete(tid);
          try {
            if (clearTimer) clearTimer(tid);
            else clearTimeout(tid);
          } catch { }
          tid = null;
        };
        tid = setTimer(() => {
          const firedTid = tid;
          tid = null;
          if (firedTid != null) pendingBackendTimeoutTimers.delete(firedTid);
          if (settled) return;
          settled = true;
          reject(new Error('BOOKMARKS_BACKEND_TIMEOUT'));
        }, bookmarkBackendTimeoutMs);
        if (tid && typeof tid.unref === 'function') tid.unref();
        if (tid != null) pendingBackendTimeoutTimers.add(tid);
        Promise.resolve()
          .then(() => bookmarksBackend(payload))
          .then((res) => {
            clearPendingTimer();
            if (settled) return;
            settled = true;
            resolve(res);
          })
          .catch((err) => {
            clearPendingTimer();
            if (settled) return;
            settled = true;
            reject(err);
          });
      });
    }

    function persistGuideSeenToBackendAsync() {
      if (!bookmarksBackend || controllerDisposed || bookmarkGuideSeenSyncedToBackend || bookmarkGuideSeenSyncInFlight) {
        return;
      }
      bookmarkGuideSeenSyncInFlight = true;
      bookmarkMutationChain = bookmarkMutationChain
        .catch(() => { })
        .then(() => {
          if (controllerDisposed || bookmarkGuideSeenSyncedToBackend) return null;
          return invokeBookmarksBackendWithTimeout({ action: 'setGuideSeen', guideSeen: true });
        })
        .then((res) => {
          if (!controllerDisposed && res && res.ok !== false && res.guideSeen !== false) {
            bookmarkGuideSeenSyncedToBackend = true;
          }
        })
        .catch(() => { })
        .finally(() => {
          bookmarkGuideSeenSyncInFlight = false;
        });
    }

    function applyAuthoritativeBookmarks(nextList, opts = {}) {
      if (!Array.isArray(nextList)) return false;
      if (opts && opts.guideSeen === true) {
        bookmarkGuideSeenSyncedToBackend = true;
        markBookmarkStarGuideSeen({ fromBackend: true });
      } else if (nextList.length > 0) {
        markBookmarkStarGuideSeen({ fromBackend: true });
      }
      let changed = true;
      if (typeof bookmarkStore.replaceAllWithDiff === 'function') {
        const res = bookmarkStore.replaceAllWithDiff(nextList);
        changed = Boolean(res && res.changed);
      } else if (typeof bookmarkStore.replaceAll === 'function') {
        bookmarkStore.replaceAll(nextList);
      }
      if (!controllerDisposed && dom.root) {
        if (changed || opts.forceRender === true) {
          renderAll();
          refreshStarStates();
        }
        syncBookmarkStarGuide();
      }
      return changed;
    }

    function syncBookmarksFromBackend(syncOpts = {}) {
      if (!bookmarksBackend || controllerDisposed) {
        bookmarkBackendInitialSyncSettled = true;
        return Promise.resolve(null);
      }
      const revAtStart = bookmarkSyncRevision;
      const alreadyMigrated = typeof bookmarkStore.isDiskMigrated === 'function' && bookmarkStore.isDiskMigrated();
      const localGuideSeen = bookmarkStarGuideSeen || readStorageFlag(BOOKMARK_STAR_GUIDE_STORAGE_KEY, false) === true;
      const pullOnly = Boolean(
        (syncOpts && syncOpts.pullOnly === true)
        || (alreadyMigrated && !(syncOpts && syncOpts.forcePush === true))
      );
      const payload = pullOnly
        ? { action: 'list' }
        : { action: 'sync', bookmarks: bookmarkStore.list(), ...(localGuideSeen ? { guideSeen: true } : {}) };
      return invokeBookmarksBackendWithTimeout(payload)
        .then((res) => {
          if (controllerDisposed) return null;
          bookmarkBackendInitialSyncSettled = true;
          if (!res || res.ok === false || !Array.isArray(res.bookmarks)) {
            syncBookmarkStarGuide();
            return res || null;
          }
          if (res.guideSeen === true) {
            bookmarkGuideSeenSyncedToBackend = true;
            markBookmarkStarGuideSeen({ fromBackend: true });
          } else if ((localGuideSeen || res.bookmarks.length > 0) && !bookmarkGuideSeenSyncedToBackend) {
            persistGuideSeenToBackendAsync();
          }
          if (typeof bookmarkStore.markDiskMigrated === 'function') {
            bookmarkStore.markDiskMigrated();
          }
          if (revAtStart !== bookmarkSyncRevision) {
            syncBookmarkStarGuide();
            return res;
          }
          applyAuthoritativeBookmarks(res.bookmarks, { guideSeen: res.guideSeen === true });
          return res;
        })
        .catch(() => {
          if (!controllerDisposed) {
            bookmarkBackendInitialSyncSettled = true;
            syncBookmarkStarGuide();
          }
          return null;
        });
    }

    function pushBookmarkMutationAsync(payload) {
      if (!bookmarksBackend) return;
      bookmarkSyncRevision += 1;
      const revAtPush = bookmarkSyncRevision;
      bookmarkMutationChain = bookmarkMutationChain
        .catch(() => { })
        .then(() => {
          if (controllerDisposed) return null;
          return invokeBookmarksBackendWithTimeout(payload);
        })
        .then((res) => {
          if (controllerDisposed) return;
          if (res && res.ok !== false && Array.isArray(res.bookmarks)) {
            if (res.guideSeen === true || (res.guideSeen === undefined && payload && payload.guideSeen === true)) {
              bookmarkGuideSeenSyncedToBackend = true;
            }
            if (typeof bookmarkStore.markDiskMigrated === 'function') {
              bookmarkStore.markDiskMigrated();
            }
            if (revAtPush === bookmarkSyncRevision) {
              applyAuthoritativeBookmarks(res.bookmarks, { guideSeen: res.guideSeen === true });
            }
          } else if (res && res.ok === false && revAtPush === bookmarkSyncRevision) {
            void syncBookmarksFromBackend({ pullOnly: true });
          }
        })
        .catch(() => {
          if (!controllerDisposed && revAtPush === bookmarkSyncRevision) {
            void syncBookmarksFromBackend({ pullOnly: true });
          }
        });
    }

    function toggleBookmarkAt(bookmarkInput = {}) {
      const session = resolveActiveSession();
      const rawCid = bookmarkInput.cascadeId != null && String(bookmarkInput.cascadeId).trim()
        ? bookmarkInput.cascadeId
        : (session && !session.isBlank ? session.cascadeId : '');
      const cascadeId = normalizeBookmarkCascadeId(rawCid);
      if (!cascadeId) return { ok: false, error: 'NO_ACTIVE_SESSION' };
      let stepIndex = bookmarkInput.stepIndex;
      if (stepIndex === '') stepIndex = null;
      if (stepIndex == null) stepIndex = getCurrentStepIndex();
      if (stepIndex != null && !Number.isFinite(Number(stepIndex))) stepIndex = null;
      let turnIndex = bookmarkInput.turnIndex != null && bookmarkInput.turnIndex !== '' && Number.isFinite(Number(bookmarkInput.turnIndex))
        ? Math.trunc(Number(bookmarkInput.turnIndex))
        : null;
      const messages = getScopedCurrentSessionMessages({ session, cascadeId });
      let fallbackPos = null;
      if (stepIndex == null && turnIndex == null) {
        fallbackPos = resolveFallbackCurrentPosition(messages, cascadeId);
        if (fallbackPos) {
          stepIndex = fallbackPos.stepIndex;
          turnIndex = fallbackPos.turnIndex;
        }
      }
      let message = null;
      if (stepIndex != null) {
        message = messages.find((m) => m && m.stepIndex != null && Number(m.stepIndex) === Math.trunc(Number(stepIndex))) || null;
      }
      if (!message && turnIndex != null) {
        message = messages.find((m) => m && m.turnIndex != null && Number(m.turnIndex) === turnIndex && (!bookmarkInput.role || m.role === bookmarkInput.role)) || null;
      }
      if (turnIndex == null && message && message.turnIndex != null && Number.isFinite(Number(message.turnIndex))) {
        turnIndex = Math.trunc(Number(message.turnIndex));
      }
      const normalizedStep = stepIndex != null ? Math.trunc(Number(stepIndex)) : null;
      if (normalizedStep == null && turnIndex == null) return { ok: false, error: 'MISSING_MESSAGE_POSITION' };
      const payload = {
        cascadeId,
        stepIndex: normalizedStep,
        turnIndex,
        role: bookmarkInput.role || (fallbackPos && fallbackPos.role) || (message && message.role) || 'user',
        preview: bookmarkInput.preview || (message && message.text) || (fallbackPos && fallbackPos.preview) || session.title || '',
        createdAt: bookmarkInput.createdAt != null ? bookmarkInput.createdAt : nowFn()
      };
      const result = bookmarkStore.toggle(payload);
      const willPushGuideSeen = Boolean(result && result.ok && result.bookmark);
      markBookmarkStarGuideSeen(willPushGuideSeen ? { fromBackend: true } : { persistBackend: true });
      renderAll();
      refreshStarStates();
      if (result && result.ok) {
        if (result.bookmarked && result.bookmark) {
          pushBookmarkMutationAsync({ action: 'add', bookmark: result.bookmark, guideSeen: true });
        } else if (!result.bookmarked && result.bookmark) {
          pushBookmarkMutationAsync({ action: 'remove', id: result.bookmark.id, guideSeen: true });
        }
        showNavToast(result.bookmarked ? (copy.addBookmark || '') : (copy.removeBookmark || ''));
        if (onBookmarkToggle) {
          try { onBookmarkToggle(result); } catch { }
        }
      }
      return result;
    }

    function removeBookmark(id) {
      const targetId = String(id == null ? '' : id);
      const result = bookmarkStore.remove(targetId);
      renderAll();
      refreshStarStates();
      if (result && result.ok && result.removed) {
        pushBookmarkMutationAsync({ action: 'remove', id: targetId });
        if (onBookmarkToggle) {
          try { onBookmarkToggle({ ok: true, bookmarked: false, removed: true, bookmark: result.bookmark }); } catch { }
        }
      }
      return result;
    }

    function getBookmarks(cascadeId) {
      return bookmarkStore.list(cascadeId);
    }

    function jumpToBookmark(idOrBookmark) {
      const bookmark = typeof idOrBookmark === 'string'
        ? bookmarkStore.getById(idOrBookmark)
        : (idOrBookmark && typeof idOrBookmark === 'object' ? idOrBookmark : null);
      if (!bookmark || !bookmark.cascadeId) return { ok: false, error: 'BOOKMARK_NOT_FOUND' };
      if (!onJumpToMessage) return { ok: false, error: 'JUMP_HANDLER_UNAVAILABLE' };
      const payload = {
        cascadeId: bookmark.cascadeId,
        stepIndex: bookmark.stepIndex,
        turnIndex: bookmark.turnIndex,
        bookmarkId: bookmark.id,
        source: 'bookmark'
      };
      try {
        onJumpToMessage(payload);
      } catch (err) {
        return { ok: false, error: 'JUMP_HANDLER_ERROR', detail: String(err && err.message ? err.message : err) };
      }
      state.bookmarksPanelOpen = false;
      resetCollapsedNavHoverState();
      state.open = false;
      renderAll();
      if (dom.navCapsule && !dom.navCapsule.hidden) applyNavCapsuleVisualState(dom.lastNavRightPx || 12);
      return { ok: true, bookmark, target: payload };
    }

    function openBookmarksPanel() {
      state.bookmarksPanelOpen = true;
      state.shortcutsPanelOpen = false;
      state.artifactsPanelOpen = false;
      state.open = false;
      renderAll();
      if (dom.navCapsule && !dom.navCapsule.hidden) applyNavCapsuleVisualState(dom.lastNavRightPx || 12);
      return { ok: true, open: true };
    }

    function closeBookmarksPanel() {
      state.bookmarksPanelOpen = false;
      resetCollapsedNavHoverState();
      renderAll();
      if (dom.navCapsule && !dom.navCapsule.hidden) applyNavCapsuleVisualState(dom.lastNavRightPx || 12);
      return true;
    }

    function getUserTurns(messages) {
      const list = Array.isArray(messages) ? messages : [];
      return list
        .filter((m) => m && (m.role === 'user' || m.role === 'USER_INPUT') && m.stepIndex != null && Number.isFinite(Number(m.stepIndex)))
        .map((m) => ({ ...m, stepIndex: Math.trunc(Number(m.stepIndex)) }))
        .sort((a, b) => a.stepIndex - b.stepIndex);
    }

    function showNavToast(message, durationMs = 1350) {
      if (!dom.navToast || !message) return;
      dom.navToast.textContent = String(message);
      dom.navToast.className = 'ag-nav-toast is-visible';
      if (dom.navToastTimer && clearTimer) {
        try { clearTimer(dom.navToastTimer); } catch { }
        dom.navToastTimer = null;
      }
      if (setTimer) {
        dom.navToastTimer = setTimer(() => {
          dom.navToastTimer = null;
          if (dom.navToast) dom.navToast.className = 'ag-nav-toast';
        }, durationMs);
      }
    }

    function clearNavCollapsingTimer() {
      if (dom.navCollapsingTimer != null) {
        try {
          if (clearTimer) clearTimer(dom.navCollapsingTimer);
          else clearTimeout(dom.navCollapsingTimer);
        } catch { }
        dom.navCollapsingTimer = null;
      }
    }

    function isReducedMotionPreferred() {
      const winObj = (doc && doc.defaultView) || navWindow || (typeof rootScope !== 'undefined' ? rootScope : null);
      if (winObj && typeof winObj.matchMedia === 'function') {
        try {
          const mq = winObj.matchMedia('(prefers-reduced-motion: reduce)');
          if (mq && mq.matches === true) return true;
        } catch { }
      }
      return false;
    }

    function clearNavHoverCollapseTimer() {
      if (dom.navHoverCollapseTimer && clearTimer) {
        try { clearTimer(dom.navHoverCollapseTimer); } catch { }
        dom.navHoverCollapseTimer = null;
      }
    }

    function clearNavProseSyncTimer() {
      if (dom.navProseSyncTimer != null) {
        try {
          if (clearTimer) clearTimer(dom.navProseSyncTimer);
          else clearTimeout(dom.navProseSyncTimer);
        } catch { }
        dom.navProseSyncTimer = null;
      }
    }

    function clearNavProseTypingDeferTimer() {
      if (dom.navProseTypingDeferTimer != null) {
        try {
          if (clearTimer) clearTimer(dom.navProseTypingDeferTimer);
          else clearTimeout(dom.navProseTypingDeferTimer);
        } catch { }
        dom.navProseTypingDeferTimer = null;
      }
    }

    function clearNavGeoTypingDeferTimer() {
      if (dom.navGeoTypingDeferTimer != null) {
        try {
          if (clearTimer) clearTimer(dom.navGeoTypingDeferTimer);
          else clearTimeout(dom.navGeoTypingDeferTimer);
        } catch { }
        dom.navGeoTypingDeferTimer = null;
      }
      dom.navGeoTypingDeferOpts = null;
    }

    function clearNavIncTypingDeferTimer() {
      if (dom.navIncTypingDeferTimer != null) {
        try {
          if (clearTimer) clearTimer(dom.navIncTypingDeferTimer);
          else clearTimeout(dom.navIncTypingDeferTimer);
        } catch { }
        dom.navIncTypingDeferTimer = null;
      }
    }

    function clearNavSettleTimers() {
      if (dom.navSettleTimer != null) {
        try {
          if (clearTimer) clearTimer(dom.navSettleTimer);
          else clearTimeout(dom.navSettleTimer);
        } catch { }
        dom.navSettleTimer = null;
      }
      dom.navSettleState = null;
      if (!dom.navSettleTimers) return;
      for (const tid of dom.navSettleTimers) {
        try {
          if (clearTimer) clearTimer(tid);
          else clearTimeout(tid);
        } catch { }
      }
      dom.navSettleTimers.clear();
    }

    function isNavWindowMinimizedOrHidden(winObj) {
      if (doc && (doc.hidden === true || doc.visibilityState === 'hidden')) return true;
      const w = winObj || (doc && doc.defaultView) || navWindow || null;
      if (!w) return false;
      try {
        const coords = [w.screenX, w.screenY, w.screenLeft, w.screenTop];
        for (let i = 0; i < coords.length; i += 1) {
          const val = coords[i];
          if (val !== undefined && val !== null && val !== '') {
            const n = Number(val);
            if (Number.isFinite(n) && n <= NAV_MINIMIZED_SCREEN_COORD_THRESHOLD) return true;
          }
        }
      } catch { }
      return false;
    }

    function getTypingBurstRemainingMs() {
      const lastTypingAt = Number(globalThis.__AG_METER_LAST_TYPING_AT__) || 0;
      if (!(lastTypingAt > 0) || !Number.isFinite(lastTypingAt)) return 0;
      if (lastTypingAt >= 1e11) {
        const refNow = typeof options.now === 'function' ? nowFn() : Date.now();
        const epochNow = refNow >= 1e11 ? refNow : Date.now();
        const delta = epochNow - lastTypingAt;
        if (delta >= 0 && delta < NAV_TYPING_BURST_WINDOW_MS) {
          return Math.max(16, Math.ceil(NAV_TYPING_BURST_WINDOW_MS - delta));
        }
        return 0;
      }
      const perfDelta = perfNowFn() - lastTypingAt;
      if (perfDelta >= 0 && perfDelta < NAV_TYPING_BURST_WINDOW_MS) {
        return Math.max(16, Math.ceil(NAV_TYPING_BURST_WINDOW_MS - perfDelta));
      }
      if (typeof options.now === 'function') {
        const customDelta = nowFn() - lastTypingAt;
        if (customDelta >= 0 && customDelta < NAV_TYPING_BURST_WINDOW_MS) {
          return Math.max(16, Math.ceil(NAV_TYPING_BURST_WINDOW_MS - customDelta));
        }
      }
      return 0;
    }

    function suspendNavInFlightWork() {
      if (dom.navGeoRaf != null) {
        try { cancelRafFn(dom.navGeoRaf); } catch { }
        dom.navGeoRaf = null;
        dom.navPendingGeoWhileHidden = true;
      }
      if (dom.navKeydownRaf != null) {
        try { cancelRafFn(dom.navKeydownRaf); } catch { }
        dom.navKeydownRaf = null;
      }
      if (dom.navSettleTimer != null || dom.navSettleState != null) {
        clearNavSettleTimers();
        dom.navPendingGeoWhileHidden = true;
        dom.navPendingGeoSettleWhileHidden = true;
      }
      if (dom.navGeoTypingDeferTimer != null) {
        const deferredSettle = Boolean(dom.navGeoTypingDeferOpts && dom.navGeoTypingDeferOpts.settle);
        clearNavGeoTypingDeferTimer();
        dom.navPendingGeoWhileHidden = true;
        if (deferredSettle) dom.navPendingGeoSettleWhileHidden = true;
      }
      if (dom.navProseSyncTimer != null || dom.navProseTypingDeferTimer != null) {
        clearNavProseSyncTimer();
        clearNavProseTypingDeferTimer();
        dom.navPendingProseSyncWhileHidden = true;
      }
      if (dom.enhanceRaf != null || dom.navIncTypingDeferTimer != null || hasPendingIncrementalWork()) {
        cancelEnhanceRaf();
        clearNavIncTypingDeferTimer();
        if (hasPendingIncrementalWork()) {
          dom.navPendingIncrementalWhileHidden = true;
        }
      }
      if (questionCountThrottleTimer != null && clearTimer) {
        try { clearTimer(questionCountThrottleTimer); } catch { }
        questionCountThrottleTimer = null;
      }
      clearStarGuideAutoDismissTimer();
      cancelStarGuideScrollRaf();
      cancelStarGuideComposerResizeRaf();
    }

    function resumeNavSuspendedWork() {
      if (controllerDisposed || isNavWindowMinimizedOrHidden()) return;
      const needGeo = dom.navPendingGeoWhileHidden;
      const needGeoSettle = dom.navPendingGeoSettleWhileHidden;
      const needProse = dom.navPendingProseSyncWhileHidden;
      const needInc = dom.navPendingIncrementalWhileHidden || hasPendingIncrementalWork();
      dom.navPendingGeoWhileHidden = false;
      dom.navPendingGeoSettleWhileHidden = false;
      dom.navPendingProseSyncWhileHidden = false;
      dom.navPendingIncrementalWhileHidden = false;
      if (needGeo && isNavCapsuleEnabledNow()) {
        scheduleNavGeo({ settle: needGeoSettle });
      } else if (needProse && isNavCapsuleEnabledNow()) {
        scheduleNavProseSync();
      }
      if (needInc && hasPendingIncrementalWork()) {
        scheduleIncrementalDrain();
      }
      if (questionCountDirty && isNavCapsuleEnabledNow()) {
        scheduleQuestionCountRefresh();
      }
      if (dom.starGuideEl && !dom.starGuideEl.hidden && !bookmarkStarGuideSeen) {
        if (syncBookmarkStarGuide({ skipAutoDismissSchedule: true })) {
          const elapsed = Math.max(0, nowFn() - (dom.starGuideShownAt || 0));
          const remaining = starGuideAutoDismissMs > 0
            ? Math.max(Math.min(STAR_GUIDE_HOVER_GRACE_MS, starGuideAutoDismissMs), starGuideAutoDismissMs - elapsed)
            : 0;
          if (remaining > 0) scheduleStarGuideAutoDismiss(remaining);
        }
      }
    }

    function blurResidualNavFocus() {
      if (!doc || !doc.activeElement || !dom.navCapsule || typeof dom.navCapsule.contains !== 'function') return;
      if (dom.navCapsule.contains(doc.activeElement) && typeof doc.activeElement.blur === 'function') {
        try { doc.activeElement.blur(); } catch { }
      }
    }

    function isKeyboardNavFocus(ev) {
      const target = ev && ev.target;
      const now = nowFn();
      const recentPointer = dom.lastNavPointerDownAt > 0
        && (now - dom.lastNavPointerDownAt) < 80
        && dom.lastNavPointerType !== 'keyboard';
      if (target && typeof target.matches === 'function') {
        try {
          if (target.matches(':focus-visible')) return true;
        } catch { }
      }
      if (recentPointer) {
        dom.lastNavPointerDownAt = 0;
        return false;
      }
      return true;
    }

    function resetCollapsedNavHoverState() {
      clearNavHoverCollapseTimer();
      state.navHoverExpanded = false;
      state.navFocused = false;
      if (isNavCapsuleEffectivelyCollapsed()) {
        blurResidualNavFocus();
      }
    }

    function expandNavCapsuleOnHover() {
      clearNavHoverCollapseTimer();
      if (!isNavCapsuleEnabledNow() || !isNavCapsuleEffectivelyCollapsed()) return false;
      if (!state.navHoverExpanded) {
        state.navHoverExpanded = true;
        syncNavCapsuleGeometry();
      }
      return true;
    }

    function scheduleNavHoverCollapse(delayMs = hoverCollapseDelayMs) {
      clearNavHoverCollapseTimer();
      if (!isNavCapsuleEffectivelyCollapsed() || state.bookmarksPanelOpen) return false;
      if (!state.navHoverExpanded && !state.navFocused) return false;
      const finishCollapse = () => {
        if (!isNavCapsuleEffectivelyCollapsed() || state.bookmarksPanelOpen) return;
        state.navHoverExpanded = false;
        state.navFocused = false;
        blurResidualNavFocus();
        syncNavCapsuleGeometry();
      };
      if (!setTimer || delayMs <= 0) {
        finishCollapse();
        return true;
      }
      const tid = setTimer(() => {
        dom.navHoverCollapseTimer = null;
        finishCollapse();
      }, delayMs);
      if (tid && typeof tid.unref === 'function') tid.unref();
      dom.navHoverCollapseTimer = tid;
      return true;
    }

    function jumpToQuestion(direction) {
      const session = resolveActiveSession();
      const cascadeId = String(session.cascadeId || '').trim();
      if (!cascadeId) return { ok: false, error: 'NO_ACTIVE_SESSION' };
      if (!onJumpToMessage) return { ok: false, error: 'JUMP_HANDLER_UNAVAILABLE' };
      const turns = getUserTurns(getScopedCurrentSessionMessages({ session, cascadeId }));
      if (!turns.length) {
        showNavToast(direction === 'prev' ? (copy.atFirstQuestion || '') : (copy.atLastQuestion || ''));
        return { ok: false, error: 'NO_USER_TURNS' };
      }
      let target = null;
      let customHandled = false;
      if (resolveNavigationTarget) {
        try {
          const resolved = resolveNavigationTarget(direction, turns, session, { showNavToast, copy });
          if (resolved && resolved.handled) {
            customHandled = true;
            if (resolved.boundary) {
              showNavToast(direction === 'prev' ? (copy.atFirstQuestion || '') : (copy.atLastQuestion || ''));
              return { ok: false, error: 'NO_TARGET', direction };
            }
            if (resolved.loadingOlder) {
              showNavToast(copy.loadingOlder || '', 1600);
              return { ok: true, direction, loadingOlder: true };
            }
            if (resolved.target) target = resolved.target;
          }
        } catch { }
      }
      if (!customHandled) {
        const rawCurrent = getCurrentStepIndex();
        const hasCurrent = rawCurrent != null && rawCurrent !== '' && Number.isFinite(Number(rawCurrent));
        const currentStep = hasCurrent ? Number(rawCurrent) : null;
        let targetIdx = -1;
        if (direction === 'prev') {
          if (!hasCurrent) {
            targetIdx = turns.length - 1;
          } else {
            for (let i = 0; i < turns.length; i += 1) {
              if (turns[i].stepIndex < currentStep) targetIdx = i;
            }
          }
        } else if (!hasCurrent) {
          targetIdx = 0;
        } else {
          targetIdx = turns.findIndex((item) => item.stepIndex > currentStep);
        }
        if (targetIdx < 0 || targetIdx >= turns.length) {
          showNavToast(direction === 'prev' ? (copy.atFirstQuestion || '') : (copy.atLastQuestion || ''));
          return { ok: false, error: 'NO_TARGET', direction };
        }
        target = turns[targetIdx];
      }
      if (!target) {
        showNavToast(direction === 'prev' ? (copy.atFirstQuestion || '') : (copy.atLastQuestion || ''));
        return { ok: false, error: 'NO_TARGET', direction };
      }
      const payload = {
        cascadeId,
        stepIndex: target.stepIndex,
        turnIndex: target.turnIndex != null ? target.turnIndex : null,
        ...(target._domEl ? { _domEl: target._domEl } : {}),
        source: direction === 'prev' ? 'nav-prev' : 'nav-next'
      };
      try {
        onJumpToMessage(payload);
      } catch (err) {
        return { ok: false, error: 'JUMP_HANDLER_ERROR', detail: String(err && err.message ? err.message : err) };
      }
      state.open = false;
      renderAll();
      return { ok: true, direction, target: payload };
    }

    function addCurrentSessionTag(rawTag) {
      const session = resolveActiveSession();
      const cascadeId = String(session.cascadeId || '').trim();
      if (!cascadeId) return { ok: false, error: 'NO_ACTIVE_SESSION' };
      if (searchIndex && typeof searchIndex.addTag === 'function') {
        const result = searchIndex.addTag(cascadeId, rawTag);
        if (state.open && state.mode === 'search') scheduleSearch();
        renderAll();
        return result;
      }
      if (tagsBackend) {
        return Promise.resolve()
          .then(() => tagsBackend({ action: 'add', cascadeId, tag: rawTag }))
          .then((res) => {
            const payload = res && res.result && typeof res.result === 'object' ? res.result : res;
            refreshTagCloud();
            if (state.open && state.mode === 'search') scheduleSearch();
            renderAll();
            return payload;
          })
          .catch((err) => ({ ok: false, error: String(err && err.message ? err.message : err) }));
      }
      return { ok: false, error: 'TAG_STORE_UNAVAILABLE' };
    }

    function removeCurrentSessionTag(rawTag) {
      const session = resolveActiveSession();
      const cascadeId = String(session.cascadeId || '').trim();
      if (!cascadeId) return { ok: false, error: 'NO_ACTIVE_SESSION' };
      if (searchIndex && typeof searchIndex.removeTag === 'function') {
        const result = searchIndex.removeTag(cascadeId, rawTag);
        if (state.open && state.mode === 'search') scheduleSearch();
        renderAll();
        return result;
      }
      if (tagsBackend) {
        return Promise.resolve()
          .then(() => tagsBackend({ action: 'remove', cascadeId, tag: rawTag }))
          .then((res) => {
            const payload = res && res.result && typeof res.result === 'object' ? res.result : res;
            refreshTagCloud();
            if (state.open && state.mode === 'search') scheduleSearch();
            renderAll();
            return payload;
          })
          .catch((err) => ({ ok: false, error: String(err && err.message ? err.message : err) }));
      }
      return { ok: false, error: 'TAG_STORE_UNAVAILABLE' };
    }

    async function reindex(indexOptions = {}) {
      if (!searchIndex || typeof searchIndex.indexAll !== 'function') {
        return { ok: false, error: 'SEARCH_INDEX_UNAVAILABLE' };
      }
      const summary = await searchIndex.indexAll(indexOptions);
      if (state.open && state.mode === 'search') runSearchNow();
      renderAll();
      return { ok: true, summary };
    }

    function extractCurrentSessionArtifacts(messagesOverride) {
      const messages = messagesOverride !== undefined ? messagesOverride : (getCurrentSessionMessages() || []);
      const extracted = extractSessionArtifacts(messages);
      state.artifacts = extracted;
      return extracted;
    }

    function openArtifactsPanel(messagesOverride) {
      extractCurrentSessionArtifacts(messagesOverride);
      state.artifactsPanelOpen = true;
      state.bookmarksPanelOpen = false;
      state.shortcutsPanelOpen = false;
      state.open = false;
      renderAll();
      return {
        ok: true,
        open: true,
        codeBlocks: state.artifacts.codeBlocks.length,
        tables: state.artifacts.tables.length,
        total: state.artifacts.total
      };
    }

    function closeArtifactsPanel() {
      state.artifactsPanelOpen = false;
      resetCollapsedNavHoverState();
      renderAll();
      if (dom.navCapsule && !dom.navCapsule.hidden) applyNavCapsuleVisualState(dom.lastNavRightPx || 12);
      return true;
    }

    function getArtifactsState() {
      return {
        open: state.artifactsPanelOpen,
        codeBlocks: state.artifacts.codeBlocks.map((block) => ({ ...block })),
        tables: state.artifacts.tables.map((table) => ({ ...table, rows: table.rows.map((row) => row.slice()) })),
        totalCodeBlocks: state.artifacts.codeBlocks.length,
        totalTables: state.artifacts.tables.length,
        lastCopied: state.lastCopied ? { ...state.lastCopied } : null
      };
    }

    function resolveArtifactCopyTarget(kind, index, format) {
      const idx = Number(index);
      if (!Number.isInteger(idx) || idx < 0) return { ok: false, error: 'ARTIFACT_NOT_FOUND' };
      if (kind === 'code') {
        const block = state.artifacts.codeBlocks[idx];
        if (!block) return { ok: false, error: 'ARTIFACT_NOT_FOUND' };
        return { ok: true, text: block.code, format: 'code' };
      }
      if (kind === 'table') {
        const table = state.artifacts.tables[idx];
        if (!table) return { ok: false, error: 'ARTIFACT_NOT_FOUND' };
        const fmt = format === 'md' || format === 'markdown' ? 'markdown' : 'tsv';
        return {
          ok: true,
          text: fmt === 'markdown' ? table.markdown : tableToTsv(table),
          format: fmt
        };
      }
      return { ok: false, error: 'ARTIFACT_NOT_FOUND' };
    }

    async function writeClipboardText(text) {
      if (typeof options.writeClipboard === 'function') {
        try {
          const res = await options.writeClipboard(text);
          if (res === false) return { ok: false, error: 'CLIPBOARD_FAILED' };
          return { ok: true, copied: true, text };
        } catch (err) {
          return { ok: false, error: String(err && err.message ? err.message : err), text };
        }
      }
      const nav = rootScope && rootScope.navigator;
      if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function') {
        try {
          await nav.clipboard.writeText(text);
          return { ok: true, copied: true, text };
        } catch (err) {
          return { ok: false, error: String(err && err.message ? err.message : err), text };
        }
      }
      return { ok: false, error: 'CLIPBOARD_UNAVAILABLE', text };
    }

    async function copyArtifact(kind, index, format) {
      const target = resolveArtifactCopyTarget(kind, index, format);
      if (!target.ok) return target;
      const res = await writeClipboardText(target.text);
      if (res.ok) {
        state.lastCopied = {
          kind: String(kind),
          index: Number(index),
          format: target.format,
          at: nowFn()
        };
      }
      return { ...res, format: target.format, length: target.text.length };
    }

    function getShortcutList() {
      const all = shortcutManager.getAll();
      return DEFAULT_SHORTCUTS.map((item) => ({
        action: item.action,
        combo: all[item.action] || item.combo,
        defaultCombo: normalizeShortcut(item.combo) || item.combo,
        label: (item.labelKey && copy[item.labelKey]) || item.zh || item.en || item.action,
        isDefault: (all[item.action] || item.combo) === (normalizeShortcut(item.combo) || item.combo)
      }));
    }

    function openShortcutPanel() {
      state.shortcutsPanelOpen = true;
      state.bookmarksPanelOpen = false;
      state.artifactsPanelOpen = false;
      state.open = false;
      state.recordingAction = null;
      renderAll();
      return { ok: true, open: true };
    }

    function closeShortcutPanel() {
      state.shortcutsPanelOpen = false;
      state.recordingAction = null;
      resetCollapsedNavHoverState();
      renderAll();
      if (dom.navCapsule && !dom.navCapsule.hidden) applyNavCapsuleVisualState(dom.lastNavRightPx || 12);
      return true;
    }

    function beginShortcutRecording(actionId) {
      if (!actionId) return false;
      state.recordingAction = String(actionId);
      state.lastShortcutError = null;
      renderAll();
      return true;
    }

    function cancelShortcutRecording() {
      state.recordingAction = null;
      renderAll();
      return true;
    }

    function recordShortcut(actionId, comboOrEvent) {
      const result = shortcutManager.record(actionId || state.recordingAction, comboOrEvent);
      if (result.ok) {
        state.recordingAction = null;
        state.lastShortcutError = null;
      } else if (result.error === 'SHORTCUT_CONFLICT') {
        state.lastShortcutError = result;
      }
      renderAll();
      return result;
    }

    function resetShortcuts(actionId) {
      const result = actionId ? shortcutManager.resetAction(actionId) : shortcutManager.resetAll();
      state.recordingAction = null;
      state.lastShortcutError = null;
      renderAll();
      return result;
    }

    function getShortcuts() {
      return shortcutManager.getAll();
    }

    function getShortcutConflicts() {
      return shortcutManager.getConflicts();
    }

    function isEditableTarget(target) {
      if (!target || typeof target !== 'object') return false;
      const tag = String(target.tagName || '').toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
      if (target.isContentEditable === true) return true;
      if (typeof target.getAttribute === 'function' && target.getAttribute('contenteditable') === 'true') return true;
      return false;
    }

    function safePrevent(event) {
      if (!event || typeof event !== 'object') return;
      if (typeof event.preventDefault === 'function') event.preventDefault();
      if (typeof event.stopPropagation === 'function') event.stopPropagation();
    }

    function handleKeyDown(event) {
      if (!event || typeof event !== 'object') return false;
      if (event.isComposing === true || event.keyCode === 229) return false;
      if (state.recordingAction) {
        const key = String(event.key == null ? '' : event.key);
        if (key === 'Escape' || key === 'Esc') {
          safePrevent(event);
          cancelShortcutRecording();
          return true;
        }
        if (['Control', 'Alt', 'Shift', 'Meta'].includes(key)) return true;
        safePrevent(event);
        recordShortcut(state.recordingAction, event);
        return true;
      }
      if (state.artifactsPanelOpen && (event.key === 'Escape' || event.key === 'Esc')) {
        safePrevent(event);
        closeArtifactsPanel();
        return true;
      }
      if (state.shortcutsPanelOpen && (event.key === 'Escape' || event.key === 'Esc')) {
        safePrevent(event);
        closeShortcutPanel();
        return true;
      }
      if (state.bookmarksPanelOpen && (event.key === 'Escape' || event.key === 'Esc')) {
        safePrevent(event);
        closeBookmarksPanel();
        return true;
      }
      if (state.open) {
        if (event.key === 'Escape' || event.key === 'Esc') {
          safePrevent(event);
          closePalette();
          return true;
        }
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          safePrevent(event);
          moveSelection(event.key === 'ArrowDown' ? 1 : -1);
          return true;
        }
        if (event.key === 'Enter') {
          safePrevent(event);
          if (state.mode === 'search') {
            const selected = state.searchResults[state.selectedIndex];
            if (selected) selectSearchResult(selected, null);
          } else {
            selectPaletteItem(state.selectedIndex);
          }
          return true;
        }
        if (event.key === 'Tab') {
          safePrevent(event);
          togglePaletteMode();
          return true;
        }
      }
      if (
        (event.key === 'Escape' || event.key === 'Esc')
        && dom.starGuideEl
        && !dom.starGuideEl.hidden
      ) {
        safePrevent(event);
        markBookmarkStarGuideSeen({ persistBackend: true });
        return true;
      }
      if (
        (event.key === 'Escape' || event.key === 'Esc')
        && isNavCapsuleEffectivelyCollapsed()
        && (state.navHoverExpanded || state.navFocused)
      ) {
        safePrevent(event);
        resetCollapsedNavHoverState();
        if (dom.navCapsule && !dom.navCapsule.hidden) applyNavCapsuleVisualState(dom.lastNavRightPx || 12);
        return true;
      }
      if (
        event.target
        && !event.ctrlKey
        && !event.metaKey
        && !event.altKey
        && !isOwnInjectedUiNode(event.target)
        && (isEditableTarget(event.target) || isInsideComposerNode(event.target))
      ) {
        const k = String(event.key == null ? '' : event.key);
        if (k && !NAV_MODIFIER_ONLY_KEYS.has(k)) {
          lastComposerInteractionAt = nowFn();
          if (dom.starGuideEl && !dom.starGuideEl.hidden) {
            destroyBookmarkStarGuide();
          }
        }
      }
      const action = shortcutManager.match(event);
      if (!action) return false;
      if (isEditableTarget(event.target) && !event.ctrlKey && !event.altKey && !event.metaKey) return false;
      if (action === 'palette.open') {
        safePrevent(event);
        togglePalette();
        return true;
      }
      if (action === 'nav.prevQuestion') {
        safePrevent(event);
        jumpToQuestion('prev');
        return true;
      }
      if (action === 'nav.nextQuestion') {
        safePrevent(event);
        jumpToQuestion('next');
        return true;
      }
      if (action === 'bookmark.toggle') {
        safePrevent(event);
        toggleBookmarkAt({});
        return true;
      }
      if (action === 'mode.toggle') {
        safePrevent(event);
        executeCommand('mode.toggle');
        return true;
      }
      if (action === 'storage.cleanup') {
        safePrevent(event);
        executeCommand('storage.cleanup');
        return true;
      }
      return false;
    }

    function enhanceCodeBlocks(scope) {
      return codeEnhancer.enhanceAll(scope);
    }

    function setCodeBlockActionsEnabled(nextEnabled, opts = {}) {
      return codeEnhancer.setEnabled(nextEnabled, opts);
    }

    function isCodeBlockActionsEnabled() {
      return codeEnhancer.isEnabled();
    }

    async function saveCodeBlock(payloadOrPre = {}) {
      const payload = payloadOrPre && typeof payloadOrPre.getAttribute === 'function'
        ? { pre: payloadOrPre }
        : payloadOrPre;
      return codeEnhancer.saveCodeBlock(payload);
    }

    async function openCodeBlockWithEditor(payloadOrPre = {}, callOptions = {}) {
      const payload = payloadOrPre && typeof payloadOrPre.getAttribute === 'function'
        ? { pre: payloadOrPre }
        : payloadOrPre;
      const callEnv = callOptions.env !== undefined ? callOptions.env : envSource;
      if (testMode || callOptions.testMode === true || isTestEnvironment(callEnv)) {
        return { ok: true, blockedInTestMode: true };
      }
      const pre = payload.pre || null;
      const code = payload.code != null ? String(payload.code) : extractCodeBlockText(pre);
      const language = payload.language != null ? payload.language : detectCodeBlockLanguage(pre);
      const extHint = typeof payload.ext === 'string' && payload.ext.trim() ? payload.ext : '';
      if (!code.trim()) return { ok: false, error: 'EMPTY_CODE_BLOCK' };
      return openCodeBlockInEditor(
        {
          code,
          language,
          ...(extHint ? { ext: extHint } : {}),
          fileName: payload.fileName || buildCodeBlockFileName(language || extHint, { timestamp: nowFn() })
        },
        {
          env: options.env !== undefined ? options.env : { AG_METER_TEST_MODE: '0', NODE_TEST_CONTEXT: '' },
          testMode: false,
          openCodeBlock: options.openCodeBlock || openSnippetBridge || undefined,
          editorBridge: options.editorBridge || openSnippetBridge || undefined,
          fetch: options.fetch,
          backendUrl: options.editorBackendUrl,
          editorBackendUrl: options.editorBackendUrl,
          now: nowFn(),
          ...callOptions
        }
      );
    }

    function renderPaletteFiltersMarkup() {
      const tags = getTagPills();
      const tagHtml = tags.length
        ? tags.map((item) => (
          `<button type="button" class="ag-cp-chip${item.active ? ' is-active' : ''}" data-ag-tag-pill="${escapeHtml(item.tag)}">#${escapeHtml(item.tag)}<span class="ag-cp-chip-count">${item.count}</span></button>`
        )).join('')
        : `<span class="ag-cp-muted">${escapeHtml(copy.noTags)}</span>`;
      const projectOptions = getProjectOptions();
      const projectHtml = [
        `<option value="">${escapeHtml(copy.allProjects)}</option>`,
        ...projectOptions.map((name) => `<option value="${escapeHtml(name)}"${state.filters.project === name ? ' selected' : ''}>${escapeHtml(name)}</option>`)
      ].join('');
      const timeHtml = TIME_RANGE_PRESETS.map((preset) => {
        const label = (preset.labelKey && copy[preset.labelKey]) || preset.zh || preset.en || preset.key;
        const active = state.filters.timeRange === preset.key || (preset.key === 'all' && (!state.filters.timeRange || state.filters.timeRange === 'all'));
        return `<button type="button" class="ag-cp-chip${active ? ' is-active' : ''}" data-ag-time-range="${preset.key}">${escapeHtml(label)}</button>`;
      }).join('');
      return `<span class="ag-cp-muted">${escapeHtml(copy.tagCloud)}</span>${tagHtml}<select class="ag-cp-select" data-ag-cp-project="1" aria-label="${escapeHtml(copy.allProjects)}">${projectHtml}</select>${timeHtml}`;
    }

    function renderSearchResultMarkup(result, index, selected) {
      const titleSnippet = result.titleSnippet;
      const titleHtml = titleSnippet && titleSnippet.text
        ? renderHighlightedHtml(titleSnippet.text, titleSnippet.highlights)
        : escapeHtml(result.title || result.cascadeId);
      const firstHit = Array.isArray(result.messageHits) && result.messageHits[0] ? result.messageHits[0] : null;
      let snippetHtml = '';
      if (firstHit && firstHit.snippet && firstHit.snippet.text) {
        snippetHtml = `<span class="ag-cp-result-snippet">${renderHighlightedHtml(firstHit.snippet.text, firstHit.snippet.highlights)}</span>`;
      }
      const metaParts = [];
      if (result.projectName) metaParts.push(result.projectName);
      if (Array.isArray(result.tags)) {
        for (const tag of result.tags) metaParts.push(`#${tag}`);
      }
      if (firstHit) {
        metaParts.push(firstHit.role === 'assistant' ? copy.roleAssistant : copy.roleUser);
        if (firstHit.turnIndex) {
          const tpl = copy.turnLabel || 'Turn {count}';
          metaParts.push(String(tpl).split('{count}').join(String(firstHit.turnIndex)));
        }
      }
      const metaHtml = metaParts.map((part) => escapeHtml(part)).join(' · ');
      return `<button type="button" class="ag-cp-item ag-cp-result${selected ? ' is-selected' : ''}" data-ag-result-index="${index}" data-cascade-id="${escapeHtml(result.cascadeId)}">
        <span class="ag-cp-result-title">${titleHtml}</span>
        <span class="ag-cp-result-meta">${metaHtml}</span>
        ${snippetHtml}
      </button>`;
    }

    function renderPaletteItemMarkup(item, index, selected) {
      if (item.kind === 'bookmark') {
        return `<button type="button" class="ag-cp-item ag-cp-bookmark-item${selected ? ' is-selected' : ''}" data-ag-item-index="${index}" data-ag-item-kind="bookmark" data-ag-bookmark-id="${escapeHtml(item.bookmark.id)}">
          <span class="ag-cp-item-icon">${ICONS.starFilled}</span>
          <span class="ag-cp-item-title">${escapeHtml(item.title)}</span>
          <span class="ag-cp-item-meta">${escapeHtml(copy.bookmarkJump)}</span>
        </button>`;
      }
      return `<button type="button" class="ag-cp-item${selected ? ' is-selected' : ''}" data-ag-item-index="${index}" data-ag-item-kind="command" data-command-id="${escapeHtml(item.id)}">
        <span class="ag-cp-item-icon">${ICONS.chevron}</span>
        <span class="ag-cp-item-title">${escapeHtml(item.title)}</span>
        <span class="ag-cp-item-meta">${escapeHtml(item.id)}</span>
      </button>`;
    }

    function renderPaletteListMarkup() {
      if (state.mode === 'search') {
        if (state.searchError) {
          return `<div class="ag-cp-empty">${escapeHtml(copy.searchError)}: ${escapeHtml(state.searchError)}</div>`;
        }
        if (!state.searchResults.length) {
          return `<div class="ag-cp-empty">${escapeHtml(copy.noResults)}</div>`;
        }
        return state.searchResults
          .map((result, index) => renderSearchResultMarkup(result, index, index === state.selectedIndex))
          .join('');
      }
      const items = paletteItems();
      if (!items.length) return `<div class="ag-cp-empty">${escapeHtml(copy.noCommands)}</div>`;
      return items
        .map((item, index) => renderPaletteItemMarkup(item, index, index === state.selectedIndex))
        .join('');
    }

    function renderPaletteFooterMarkup() {
      if (state.mode === 'search') {
        return `<span>${escapeHtml(copy.modeSearch)} · ${state.searchTotal}</span><span>${escapeHtml(copy.footerHint)}</span>`;
      }
      const count = paletteItems().length;
      return `<span>${escapeHtml(copy.modeCommand)} · ${count}</span><span>${escapeHtml(copy.footerHint)}</span>`;
    }

    function renderBookmarksPanelMarkup() {
      const session = resolveActiveSession();
      const cascadeId = session && !session.isBlank ? normalizeBookmarkCascadeId(session.cascadeId || '') : '';
      const items = cascadeId ? bookmarkStore.list(cascadeId) : [];
      const rows = items.length
        ? items.map((bm) => `<div class="ag-cp-bookmark-row">
            <button type="button" class="ag-cp-bookmark-jump" data-ag-bookmark-jump="${escapeHtml(bm.id)}">${escapeHtml(bm.stepIndex != null ? `#${bm.stepIndex} · ` : '')}${escapeHtml(bm.preview || bm.cascadeId)}</button>
            <button type="button" class="ag-cp-bookmark-remove" data-ag-bookmark-remove="${escapeHtml(bm.id)}" title="${escapeHtml(copy.removeBookmark)}">${escapeHtml(copy.removeBookmark)}</button>
          </div>`).join('')
        : `<div class="ag-cp-empty">${escapeHtml(copy.noBookmarks)}</div>`;
      const addDisabledAttr = cascadeId ? '' : ' disabled aria-disabled="true"';
      const addTitle = cascadeId ? copy.bookmarkThis : (copy.noBookmarks || copy.bookmarkThis);
      const addBtnHtml = `<button type="button" class="ag-cp-bookmark-add" data-ag-bookmark-add-current="1"${addDisabledAttr} title="${escapeHtml(addTitle)}">${ICONS.star}<span>${escapeHtml(copy.addBookmark)}</span></button>`;
      return `<div class="ag-cp-drawer-head"><span>${escapeHtml(copy.bookmarksTitle)}${items.length ? ` (${items.length})` : ''}</span><span class="ag-cp-drawer-head-actions">${addBtnHtml}<button type="button" class="ag-cp-close" data-ag-panel-close="bookmarks" aria-label="${escapeHtml(copy.close)}">${ICONS.close}</button></span></div>${rows}`;
    }

    function renderShortcutPanelMarkup() {
      const conflicts = getShortcutConflicts();
      const conflictHtml = conflicts.length
        ? `<div class="ag-cp-conflict">${escapeHtml(copy.shortcutConflict)}: ${conflicts.map((item) => `${escapeHtml(item.shortcut)} (${escapeHtml(item.actions.join(', '))})`).join('; ')}</div>`
        : '';
      const rows = getShortcutList().map((item) => `<div class="ag-sc-row">
        <span class="ag-sc-label">${escapeHtml(item.label)}</span>
        <button type="button" class="ag-sc-key${state.recordingAction === item.action ? ' is-recording' : ''}" data-ag-shortcut-record="${escapeHtml(item.action)}">${state.recordingAction === item.action ? escapeHtml(copy.recordingHint) : escapeHtml(item.combo)}</button>
        <button type="button" class="ag-sc-btn" data-ag-shortcut-reset="${escapeHtml(item.action)}">${escapeHtml(copy.reset)}</button>
      </div>`).join('');
      return `<div class="ag-cp-drawer-head"><span>${escapeHtml(copy.shortcutsTitle)}</span><button type="button" class="ag-cp-close" data-ag-panel-close="shortcuts" aria-label="${escapeHtml(copy.close)}">${ICONS.close}</button></div>${conflictHtml}<div class="ag-sc-list">${rows}</div><button type="button" class="ag-sc-reset-all" data-ag-shortcut-reset-all="1">${escapeHtml(copy.resetAll)}</button>`;
    }

    function renderArtifactsPanelMarkup() {
      const codeBlocks = Array.isArray(state.artifacts.codeBlocks) ? state.artifacts.codeBlocks : [];
      const tables = Array.isArray(state.artifacts.tables) ? state.artifacts.tables : [];
      const head = `<div class="ag-cp-drawer-head"><span>${escapeHtml(copy.artifactsTitle)}</span><button type="button" class="ag-cp-close" data-ag-panel-close="artifacts" aria-label="${escapeHtml(copy.close)}">${ICONS.close}</button></div>`;
      if (!codeBlocks.length && !tables.length) {
        return `${head}<div class="ag-cp-empty">${escapeHtml(copy.artifactsEmpty)}</div>`;
      }
      const codeRows = codeBlocks.length
        ? codeBlocks.map((block, idx) => {
          const preview = String(block.code || '').split('\n')[0].slice(0, 72);
          return `<div class="ag-art-row" data-ag-artifact-kind="code">
            <span class="ag-art-row-title">${escapeHtml(block.language || 'text')} · ${block.lineCount} ${escapeHtml(copy.artifactsLines)}</span>
            <span class="ag-art-preview">${escapeHtml(preview)}</span>
            <div class="ag-art-row-actions">
              <button type="button" class="ag-art-btn" data-ag-artifact-copy="code:${idx}" title="${escapeHtml(copy.artifactsCopyCode)}">${escapeHtml(copy.artifactsCopy)}</button>
              <button type="button" class="ag-art-btn" data-ag-artifact-save="code:${idx}" title="${escapeHtml(copy.saveCode)}">${escapeHtml(copy.saveCode)}</button>
              <button type="button" class="ag-art-btn" data-ag-artifact-editor="code:${idx}" title="${escapeHtml(copy.openEditor)}">${escapeHtml(copy.openEditor)}</button>
            </div>
          </div>`;
        }).join('')
        : `<div class="ag-cp-empty">${escapeHtml(copy.artifactsNoCode)}</div>`;
      const tableRows = tables.length
        ? tables.map((table, idx) => {
          const preview = (table.headers || []).join(' | ').slice(0, 72);
          return `<div class="ag-art-row" data-ag-artifact-kind="table">
            <span class="ag-art-row-title">${table.rowCount} × ${table.columnCount}</span>
            <span class="ag-art-preview">${escapeHtml(preview)}</span>
            <div class="ag-art-row-actions">
              <button type="button" class="ag-art-btn" data-ag-artifact-copy="table:${idx}:tsv" title="${escapeHtml(copy.artifactsCopyTsv)}">${escapeHtml(copy.artifactsCopyTsv)}</button>
              <button type="button" class="ag-art-btn" data-ag-artifact-copy="table:${idx}:md" title="${escapeHtml(copy.artifactsCopyMarkdown)}">${escapeHtml(copy.artifactsCopyMarkdown)}</button>
            </div>
          </div>`;
        }).join('')
        : `<div class="ag-cp-empty">${escapeHtml(copy.artifactsNoTable)}</div>`;
      return `${head}
        <div class="ag-art-section-title">${escapeHtml(copy.artifactsCodeSection)} · ${codeBlocks.length}</div>
        <div class="ag-art-section">${codeRows}</div>
        <div class="ag-art-section-title">${escapeHtml(copy.artifactsTableSection)} · ${tables.length}</div>
        <div class="ag-art-section">${tableRows}</div>`;
    }

    function renderModeButtons() {
      if (dom.modeCommandBtn) dom.modeCommandBtn.className = `ag-cp-mode-btn${state.mode === 'command' ? ' is-active' : ''}`;
      if (dom.modeSearchBtn) dom.modeSearchBtn.className = `ag-cp-mode-btn${state.mode === 'search' ? ' is-active' : ''}`;
    }

    function renderPaletteFilters() {
      if (dom.filtersEl) dom.filtersEl.innerHTML = renderPaletteFiltersMarkup();
    }

    function renderPaletteList() {
      if (dom.listEl) dom.listEl.innerHTML = renderPaletteListMarkup();
    }

    function renderPaletteFooter() {
      if (dom.footerEl) dom.footerEl.innerHTML = renderPaletteFooterMarkup();
    }

    function renderDrawers() {
      if (dom.bookmarksPanel) {
        dom.bookmarksPanel.hidden = !state.bookmarksPanelOpen;
        if (state.bookmarksPanelOpen) dom.bookmarksPanel.innerHTML = renderBookmarksPanelMarkup();
      }
      if (dom.shortcutsPanel) {
        dom.shortcutsPanel.hidden = !state.shortcutsPanelOpen;
        if (state.shortcutsPanelOpen) dom.shortcutsPanel.innerHTML = renderShortcutPanelMarkup();
      }
      if (dom.artifactsPanel) {
        dom.artifactsPanel.hidden = !state.artifactsPanelOpen;
        if (state.artifactsPanelOpen) dom.artifactsPanel.innerHTML = renderArtifactsPanelMarkup();
      }
      const bmTriggerBtn = dom.navBookmarksBtn
        || (dom.navCapsule && typeof dom.navCapsule.querySelector === 'function'
          ? dom.navCapsule.querySelector('[data-ag-nav-action="bookmarks"]')
          : null);
      if (bmTriggerBtn && typeof bmTriggerBtn.setAttribute === 'function') {
        const bmExpandedStr = state.bookmarksPanelOpen ? 'true' : 'false';
        bmTriggerBtn.setAttribute('aria-expanded', bmExpandedStr);
        bmTriggerBtn.setAttribute('aria-pressed', bmExpandedStr);
        bmTriggerBtn.className = `ag-nav-btn${state.bookmarksPanelOpen ? ' is-active' : ''}`;
      }
      if (state.bookmarksPanelOpen || state.shortcutsPanelOpen || state.artifactsPanelOpen) {
        syncDrawerSafeRightOffset(dom.lastNavRightPx || 12);
      }
    }

    function syncStarButtonWithHostNode(star, hostNode, ctx) {
      if (!star || typeof star.getAttribute !== 'function') return false;
      if (hostNode && typeof hostNode.getAttribute === 'function') {
        const nativeStepAttr = hostNode.getAttribute('data-step-index');
        const liveFiberStep = extractStepIndexFromFiber(hostNode);
        const explicitHostStep = hostNode.getAttribute('data-ag-step-index');
        const isAutoStep = hostNode.getAttribute('data-ag-star-auto-step') === 'true';

        let resolvedStep = null;
        if (nativeStepAttr != null && nativeStepAttr !== '' && Number.isFinite(Number(nativeStepAttr))) {
          resolvedStep = Math.trunc(Number(nativeStepAttr));
          try {
            if (explicitHostStep !== String(resolvedStep)) hostNode.setAttribute('data-ag-step-index', String(resolvedStep));
            if (isAutoStep && typeof hostNode.removeAttribute === 'function') hostNode.removeAttribute('data-ag-star-auto-step');
          } catch { }
        } else if (liveFiberStep != null) {
          resolvedStep = liveFiberStep;
          try {
            if (explicitHostStep !== String(resolvedStep)) hostNode.setAttribute('data-ag-step-index', String(resolvedStep));
            if (isAutoStep && typeof hostNode.removeAttribute === 'function') hostNode.removeAttribute('data-ag-star-auto-step');
          } catch { }
        } else if (explicitHostStep != null && explicitHostStep !== '' && Number.isFinite(Number(explicitHostStep))) {
          resolvedStep = Math.trunc(Number(explicitHostStep));
        }

        if (resolvedStep != null && typeof star.setAttribute === 'function' && star.getAttribute('data-ag-step-index') !== String(resolvedStep)) {
          star.setAttribute('data-ag-step-index', String(resolvedStep));
        }

        const hostTurnRaw = hostNode.getAttribute('data-ag-turn-index');
        if (hostTurnRaw != null && hostTurnRaw !== '' && typeof star.setAttribute === 'function') {
          if (star.getAttribute('data-ag-turn-index') !== hostTurnRaw) star.setAttribute('data-ag-turn-index', hostTurnRaw);
        } else if (hostTurnRaw == null && typeof star.removeAttribute === 'function' && star.getAttribute('data-ag-turn-index') != null) {
          star.removeAttribute('data-ag-turn-index');
        }

        const hostRole = hostNode.getAttribute('data-ag-message-role') || hostNode.getAttribute('data-message-author-role') || '';
        if (hostRole && typeof star.setAttribute === 'function' && star.getAttribute('data-ag-role') !== hostRole) {
          star.setAttribute('data-ag-role', hostRole);
        }
      }

      const starCascade = resolveCascadeIdForNode(star, hostNode, ctx);
      if (hostNode && typeof hostNode.getAttribute === 'function') {
        const prevBoundCid = normalizeBookmarkCascadeId(hostNode.getAttribute('data-ag-bound-cid') || '');
        const prevBoundSig = hostNode.getAttribute('data-ag-bound-sig');
        const liveNodeSig = computeMessageNodeContentSignature(hostNode);
        if (starCascade) {
          if (!prevBoundCid || prevBoundCid === starCascade || prevBoundSig !== liveNodeSig || readHostNativeSingleSessionId(findAncestorConversationView(hostNode)) === starCascade) {
            try {
              if (hostNode.getAttribute('data-ag-bound-cid') !== starCascade) {
                hostNode.setAttribute('data-ag-bound-cid', starCascade);
              }
              if (prevBoundSig !== liveNodeSig) {
                hostNode.setAttribute('data-ag-bound-sig', liveNodeSig);
              }
            } catch { }
          }
        }
        const hostExplicitCid = normalizeBookmarkCascadeId(hostNode.getAttribute('data-ag-cascade-id') || '');
        if (hostExplicitCid) {
          if (starCascade && hostExplicitCid !== starCascade) {
            if (typeof hostNode.removeAttribute === 'function') {
              try { hostNode.removeAttribute('data-ag-cascade-id'); } catch { }
            }
            if (star.getAttribute('data-ag-explicit-cascade-id') === 'true' && typeof star.removeAttribute === 'function') {
              star.removeAttribute('data-ag-cascade-id');
              star.removeAttribute('data-ag-explicit-cascade-id');
            }
          } else if (typeof star.setAttribute === 'function') {
            if (star.getAttribute('data-ag-cascade-id') !== hostExplicitCid) star.setAttribute('data-ag-cascade-id', hostExplicitCid);
            if (star.getAttribute('data-ag-explicit-cascade-id') !== 'true') star.setAttribute('data-ag-explicit-cascade-id', 'true');
          }
        } else if (star.getAttribute('data-ag-explicit-cascade-id') === 'true' && typeof star.removeAttribute === 'function') {
          star.removeAttribute('data-ag-cascade-id');
          star.removeAttribute('data-ag-explicit-cascade-id');
        }
      } else if (starCascade && star.getAttribute('data-ag-explicit-cascade-id') === 'true') {
        const cachedStarCid = normalizeBookmarkCascadeId(star.getAttribute('data-ag-cascade-id') || '');
        if (cachedStarCid && cachedStarCid !== starCascade && typeof star.removeAttribute === 'function') {
          star.removeAttribute('data-ag-cascade-id');
          star.removeAttribute('data-ag-explicit-cascade-id');
        }
      }
      const stepRaw = star.getAttribute('data-ag-step-index');
      const stepIndex = stepRaw != null && stepRaw !== '' && Number.isFinite(Number(stepRaw)) ? Math.trunc(Number(stepRaw)) : null;
      const turnRaw = star.getAttribute('data-ag-turn-index');
      const turnIndex = turnRaw != null && turnRaw !== '' && Number.isFinite(Number(turnRaw)) ? Math.trunc(Number(turnRaw)) : null;
      const active = isBookmarkMatchedForNode(starCascade, stepIndex, turnIndex, hostNode);
      const nextClassName = `ag-msg-star${active ? ' is-active' : ''}`;
      const nextPressed = active ? 'true' : 'false';
      const tip = active ? copy.removeBookmark : copy.bookmarkThis;
      const stateChanged = star.getAttribute('aria-pressed') !== nextPressed
        || star.className !== nextClassName
        || star.getAttribute('title') !== tip;
      if (stateChanged) {
        star.className = nextClassName;
        star.innerHTML = active ? ICONS.starFilled : ICONS.star;
        if (typeof star.setAttribute === 'function') {
          star.setAttribute('aria-pressed', nextPressed);
          star.setAttribute('title', tip);
          star.setAttribute('aria-label', tip);
        }
      }
      return true;
    }

    function refreshStarStates(opts) {
      const scanDom = Boolean(opts && opts.scanDom);
      const routeChanged = Boolean(opts && opts.routeChanged);
      const starSet = new Set();
      if (mountedStars.size > 0) {
        for (const star of Array.from(mountedStars)) {
          if (!star || star.isConnected === false) {
            mountedStars.delete(star);
            continue;
          }
          starSet.add(star);
        }
      }
      if ((scanDom || routeChanged) && doc && typeof doc.querySelectorAll === 'function') {
        try {
          for (const star of doc.querySelectorAll('.ag-msg-star')) {
            if (star && star.isConnected !== false) {
              mountedStars.add(star);
              starSet.add(star);
            }
          }
        } catch { }
      } else if (!starSet.size && dom.root && typeof dom.root.querySelectorAll === 'function') {
        try {
          for (const star of dom.root.querySelectorAll('.ag-msg-star')) starSet.add(star);
        } catch { }
      }
      if (!starSet.size) return 0;

      if (routeChanged) {
        const orderedStars = (doc && typeof doc.querySelectorAll === 'function')
          ? Array.from(doc.querySelectorAll('.ag-msg-star')).filter((s) => s && s.isConnected !== false)
          : Array.from(starSet);
        const autoCountersByView = new Map();
        for (const star of orderedStars) {
          const hostNode = findHostMessageNodeForStar(star);
          if (!hostNode || typeof hostNode.getAttribute !== 'function') continue;
          if (hostNode.getAttribute('data-ag-star-auto-step') !== 'true') continue;
          const nativeStep = hostNode.getAttribute('data-step-index');
          if (nativeStep != null && nativeStep !== '' && Number.isFinite(Number(nativeStep))) continue;
          if (extractStepIndexFromFiber(hostNode) != null) continue;
          const viewKey = findAncestorConversationView(hostNode) || doc;
          const nextIdx = autoCountersByView.get(viewKey) || 0;
          autoCountersByView.set(viewKey, nextIdx + 1);
          try { hostNode.setAttribute('data-ag-step-index', String(nextIdx)); } catch { }
          try { star.setAttribute('data-ag-step-index', String(nextIdx)); } catch { }
        }
      }

      const sharedCtx = {
        routeInfo: extractSplitPaneRouteInfo(navWindow),
        views: listVisibleConversationViews(),
        activeSession: resolveActiveSession()
      };

      let updated = 0;
      for (const star of starSet) {
        if (!star || typeof star.getAttribute !== 'function') continue;
        const hostNode = findHostMessageNodeForStar(star);
        if (syncStarButtonWithHostNode(star, hostNode, sharedCtx)) updated += 1;
      }
      return updated;
    }

    function scheduleIncrementalStarEnhance(scopeRoot) {
      if (controllerDisposed || !isNavCapsuleEnabledNow()) return false;
      const targetRoot = scopeRoot || (doc && (doc.body || doc.documentElement)) || null;
      if (!targetRoot) return false;
      let queued = enqueueSingleElement(targetRoot);
      if (targetRoot === (doc && doc.body) && typeof targetRoot.querySelectorAll === 'function') {
        try {
          const views = targetRoot.querySelectorAll('[data-testid="conversation-view"], [data-testid="chat-pane"]');
          for (let i = 0; i < views.length; i += 1) {
            if (enqueueSingleElement(views[i])) queued = true;
          }
        } catch { }
      }
      if (!queued && !hasPendingIncrementalWork()) return false;
      scheduleIncrementalDrain();
      if (
        hasPendingIncrementalWork()
        && ((!hasExplicitOrWindowRaf && typeof options.setTimeout !== 'function') || dom.enhanceRaf == null)
        && dom.navIncTypingDeferTimer == null
        && !dom.navPendingIncrementalWhileHidden
      ) {
        flushIncrementalQueue();
      }
      return true;
    }

    function syncSessionScope(explicitNextKey) {
      if (controllerDisposed) return 0;
      const routeChanged = checkSessionRouteChange(explicitNextKey, { skipStarRefresh: true });
      if (isNavCapsuleEnabledNow()) {
        try { scheduleIncrementalStarEnhance(doc && doc.body); } catch { }
      }
      const updated = refreshStarStates({ scanDom: true, routeChanged });
      if (state.bookmarksPanelOpen) renderDrawers();
      if (dom.starGuideEl) {
        if (routeChanged) {
          destroyBookmarkStarGuide();
        } else {
          syncBookmarkStarGuide();
        }
      }
      return updated;
    }

    function refreshQuestionCountNow() {
      questionCountDirty = false;
      lastQuestionCountRefreshAt = perfNowFn();
      incQueue.questionCountRefreshCount += 1;
      let count = 0;
      try {
        const session = resolveActiveSession();
        const turns = getUserTurns(getScopedCurrentSessionMessages({ session, lite: true, countOnly: true }));
        count = turns.length;
      } catch {
        count = 0;
      }
      state.questionCount = count;
      if (dom.navCapsule && typeof dom.navCapsule.setAttribute === 'function') {
        dom.navCapsule.setAttribute('data-ag-nav-question-count', String(count));
      }
      return count;
    }

    function scheduleQuestionCountRefresh() {
      questionCountDirty = true;
      if (questionCountThrottleMs <= 0) {
        refreshQuestionCountNow();
        return;
      }
      if (questionCountThrottleTimer != null) return;
      const elapsed = perfNowFn() - lastQuestionCountRefreshAt;
      const waitMs = elapsed >= questionCountThrottleMs ? questionCountThrottleMs : Math.max(16, Math.ceil(questionCountThrottleMs - elapsed));
      if (!setTimer) {
        refreshQuestionCountNow();
        return;
      }
      questionCountThrottleTimer = setTimer(() => {
        questionCountThrottleTimer = null;
        if (!questionCountDirty) return;
        refreshQuestionCountNow();
      }, waitMs);
    }

    function renderAll() {
      if (!dom.root) return;
      applyRootTheme();
      if (dom.overlay) {
        dom.overlay.hidden = !state.open;
        if (typeof dom.overlay.setAttribute === 'function') {
          dom.overlay.setAttribute('aria-hidden', state.open ? 'false' : 'true');
        }
      }
      if (dom.root.setAttribute) dom.root.setAttribute('data-palette-open', state.open ? 'true' : 'false');
      if (dom.input) {
        if (dom.input.value !== state.input) dom.input.value = state.input;
        if (typeof dom.input.setAttribute === 'function') {
          dom.input.setAttribute('placeholder', state.mode === 'command' ? copy.commandPlaceholder : copy.searchPlaceholder);
        }
      }
      renderModeButtons();
      renderPaletteFilters();
      renderPaletteList();
      renderPaletteFooter();
      renderDrawers();
      refreshStarStates();
    }

    function clearStarGuideAutoDismissTimer() {
      if (dom.starGuideAutoDismissTimer != null) {
        try {
          if (clearTimer) clearTimer(dom.starGuideAutoDismissTimer);
          else clearTimeout(dom.starGuideAutoDismissTimer);
        } catch { }
        dom.starGuideAutoDismissTimer = null;
      }
    }

    function cancelStarGuideScrollRaf() {
      if (dom.starGuideScrollRaf != null) {
        try { cancelRafFn(dom.starGuideScrollRaf); } catch { }
        dom.starGuideScrollRaf = null;
      }
    }

    function cancelStarGuideComposerResizeRaf() {
      if (dom.starGuideComposerResizeRaf != null) {
        try { cancelRafFn(dom.starGuideComposerResizeRaf); } catch { }
        dom.starGuideComposerResizeRaf = null;
      }
    }

    function detachStarGuideTransientListeners() {
      if (dom.starGuideComposerResizeObserver) {
        try { dom.starGuideComposerResizeObserver.disconnect(); } catch { }
        dom.starGuideComposerResizeObserver = null;
      }
      dom.starGuideComposerResizeTargets = null;
      if (doc && typeof doc.removeEventListener === 'function') {
        if (dom.starGuideScrollHandler) {
          try { doc.removeEventListener('scroll', dom.starGuideScrollHandler, true); } catch { }
          dom.starGuideScrollHandler = null;
        }
        if (dom.starGuideFocusInHandler) {
          try { doc.removeEventListener('focusin', dom.starGuideFocusInHandler, true); } catch { }
          dom.starGuideFocusInHandler = null;
        }
      }
      if (dom.starGuideEl && typeof dom.starGuideEl.removeEventListener === 'function') {
        if (dom.starGuideMouseEnterHandler) {
          try { dom.starGuideEl.removeEventListener('mouseenter', dom.starGuideMouseEnterHandler); } catch { }
        }
        if (dom.starGuideMouseLeaveHandler) {
          try { dom.starGuideEl.removeEventListener('mouseleave', dom.starGuideMouseLeaveHandler); } catch { }
        }
      }
      dom.starGuideMouseEnterHandler = null;
      dom.starGuideMouseLeaveHandler = null;
    }

    function destroyBookmarkStarGuide() {
      clearStarGuideAutoDismissTimer();
      cancelStarGuideScrollRaf();
      cancelStarGuideComposerResizeRaf();
      detachStarGuideTransientListeners();
      dom.starGuideScrollPending = false;
      dom.starGuideComposerResizePending = false;
      dom.starGuideAnchorStar = null;
      dom.starGuideSessionId = '';
      dom.starGuideShownAt = 0;
      dom.starGuideHovered = false;
      if (dom.starGuideEl) {
        try {
          if (dom.starGuideEl.parentNode && typeof dom.starGuideEl.parentNode.removeChild === 'function') {
            dom.starGuideEl.parentNode.removeChild(dom.starGuideEl);
          } else if (typeof dom.starGuideEl.remove === 'function') {
            dom.starGuideEl.remove();
          }
        } catch { }
        dom.starGuideEl = null;
      }
    }

    function scheduleStarGuideAutoDismiss(delayOverrideMs) {
      clearStarGuideAutoDismissTimer();
      if (
        controllerDisposed
        || bookmarkStarGuideSeen
        || !dom.starGuideEl
        || dom.starGuideEl.hidden
        || dom.starGuideHovered
        || isNavWindowMinimizedOrHidden()
      ) {
        return;
      }
      const delayMs = delayOverrideMs != null && Number.isFinite(Number(delayOverrideMs))
        ? Math.max(0, Number(delayOverrideMs))
        : starGuideAutoDismissMs;
      if (!(delayMs > 0) || !setTimer) return;
      const tid = setTimer(() => {
        dom.starGuideAutoDismissTimer = null;
        if (controllerDisposed || bookmarkStarGuideSeen || !dom.starGuideEl || dom.starGuideEl.hidden) return;
        markBookmarkStarGuideSeen({ persistBackend: true });
      }, delayMs);
      if (tid && typeof tid.unref === 'function') tid.unref();
      dom.starGuideAutoDismissTimer = tid;
    }

    function syncStarGuideComposerResizeObserver(composerObserveTargets) {
      if (controllerDisposed || !dom.starGuideEl || dom.starGuideEl.hidden) return;
      const targets = Array.isArray(composerObserveTargets) ? composerObserveTargets.filter(Boolean).slice(0, 4) : [];
      if (targets.length === 0) {
        if (dom.starGuideComposerResizeObserver) {
          try { dom.starGuideComposerResizeObserver.disconnect(); } catch { }
          dom.starGuideComposerResizeObserver = null;
        }
        dom.starGuideComposerResizeTargets = null;
        return;
      }
      const winObj = (doc && doc.defaultView) || navWindow || null;
      const ResizeObs = (winObj && winObj.ResizeObserver) || (typeof ResizeObserver === 'function' ? ResizeObserver : null);
      if (!ResizeObs) return;
      if (!dom.starGuideComposerResizeObserver) {
        try {
          dom.starGuideComposerResizeTargets = new Set();
          dom.starGuideComposerResizeObserver = new ResizeObs(() => {
            if (controllerDisposed || bookmarkStarGuideSeen || !dom.starGuideEl || dom.starGuideEl.hidden) return;
            dom.starGuideComposerResizePending = true;
            if (dom.starGuideComposerResizeRaf != null) return;
            dom.starGuideComposerResizeRaf = requestRafFn(() => {
              dom.starGuideComposerResizeRaf = null;
              if (controllerDisposed || !dom.starGuideEl || dom.starGuideEl.hidden) return;
              syncBookmarkStarGuide({ fromComposerResize: true });
            });
          });
        } catch {
          dom.starGuideComposerResizeObserver = null;
          dom.starGuideComposerResizeTargets = null;
          return;
        }
      }
      const nextSet = new Set(targets);
      if (dom.starGuideComposerResizeTargets) {
        for (const prev of Array.from(dom.starGuideComposerResizeTargets)) {
          if (!prev || prev.isConnected === false || !nextSet.has(prev)) {
            if (typeof dom.starGuideComposerResizeObserver.unobserve === 'function') {
              try { dom.starGuideComposerResizeObserver.unobserve(prev); } catch { }
            }
            dom.starGuideComposerResizeTargets.delete(prev);
          }
        }
        for (const nextEl of nextSet) {
          if (!dom.starGuideComposerResizeTargets.has(nextEl)) {
            try {
              dom.starGuideComposerResizeObserver.observe(nextEl);
              dom.starGuideComposerResizeTargets.add(nextEl);
            } catch { }
          }
        }
      }
    }

    function ensureStarGuideTransientListeners(pop, composerObserveTargets) {
      if (!doc || !pop || controllerDisposed) return;
      if (typeof pop.addEventListener === 'function' && !dom.starGuideMouseEnterHandler) {
        dom.starGuideMouseEnterHandler = () => {
          dom.starGuideHovered = true;
          clearStarGuideAutoDismissTimer();
        };
        dom.starGuideMouseLeaveHandler = () => {
          dom.starGuideHovered = false;
          if (controllerDisposed || bookmarkStarGuideSeen || !dom.starGuideEl || dom.starGuideEl.hidden) return;
          if (!(starGuideAutoDismissMs > 0)) return;
          const elapsed = Math.max(0, nowFn() - (dom.starGuideShownAt || 0));
          const remaining = Math.max(
            Math.min(STAR_GUIDE_HOVER_GRACE_MS, starGuideAutoDismissMs),
            starGuideAutoDismissMs - elapsed
          );
          scheduleStarGuideAutoDismiss(remaining);
        };
        pop.addEventListener('mouseenter', dom.starGuideMouseEnterHandler);
        pop.addEventListener('mouseleave', dom.starGuideMouseLeaveHandler);
      }
      if (typeof doc.addEventListener === 'function') {
        if (!dom.starGuideScrollHandler) {
          dom.starGuideScrollHandler = (ev) => {
            if (controllerDisposed || bookmarkStarGuideSeen || !dom.starGuideEl || dom.starGuideEl.hidden) return;
            const tgt = ev && ev.target;
            if (tgt && dom.root && typeof dom.root.contains === 'function' && dom.root.contains(tgt)) return;
            if (tgt && tgt !== doc && tgt !== doc.documentElement && tgt !== doc.body) {
              if (dom.starGuideAnchorStar && typeof tgt.contains === 'function' && !tgt.contains(dom.starGuideAnchorStar)) {
                return;
              }
            }
            dom.starGuideScrollPending = true;
            if (dom.starGuideScrollRaf != null) return;
            dom.starGuideScrollRaf = requestRafFn(() => {
              dom.starGuideScrollRaf = null;
              if (controllerDisposed || !dom.starGuideEl || dom.starGuideEl.hidden) return;
              syncBookmarkStarGuide({ fromScroll: true });
            });
          };
          doc.addEventListener('scroll', dom.starGuideScrollHandler, { capture: true, passive: true });
        }
        if (!dom.starGuideFocusInHandler) {
          dom.starGuideFocusInHandler = (ev) => {
            if (controllerDisposed || !dom.starGuideEl || dom.starGuideEl.hidden) return;
            const tgt = ev && ev.target;
            if (!tgt) return;
            if (dom.root && typeof dom.root.contains === 'function' && dom.root.contains(tgt)) return;
            if (isInsideComposerNode(tgt)) {
              lastComposerInteractionAt = nowFn();
              destroyBookmarkStarGuide();
            }
          };
          doc.addEventListener('focusin', dom.starGuideFocusInHandler, { capture: true, passive: true });
        }
      }
      syncStarGuideComposerResizeObserver(composerObserveTargets);
    }

    function markBookmarkStarGuideSeen(guideOpts = {}) {
      bookmarkStarGuideSeen = true;
      writeStorageRaw(BOOKMARK_STAR_GUIDE_STORAGE_KEY, '1');
      destroyBookmarkStarGuide();
      if (guideOpts && guideOpts.fromBackend === true) {
        return;
      }
      if (
        bookmarksBackend
        && !bookmarkGuideSeenSyncedToBackend
        && guideOpts
        && guideOpts.persistBackend === true
      ) {
        persistGuideSeenToBackendAsync();
      }
    }

    function hasSeenBookmarkStarGuide() {
      if (bookmarkStarGuideSeen) return true;
      if (readStorageFlag(BOOKMARK_STAR_GUIDE_STORAGE_KEY, false) === true) {
        bookmarkStarGuideSeen = true;
        return true;
      }
      try {
        if (bookmarkStore.list().length > 0) {
          markBookmarkStarGuideSeen({ fromBackend: true });
          return true;
        }
      } catch { }
      return false;
    }

    function rectsOverlap(a, b, pad = 0) {
      if (!a || !b) return false;
      return !(
        (a.right + pad) <= b.left
        || (a.left - pad) >= b.right
        || (a.bottom + pad) <= b.top
        || (a.top - pad) >= b.bottom
      );
    }

    function isUsableRect(r) {
      return Boolean(
        r
        && Number.isFinite(r.left)
        && Number.isFinite(r.top)
        && Number.isFinite(r.right)
        && Number.isFinite(r.bottom)
        && r.width > 0
        && r.height > 0
      );
    }

    function isComposerFocusedOrRecentlyActive(composerContainers) {
      if (getTypingBurstRemainingMs() > 0) return true;
      if (lastComposerInteractionAt > 0 && (nowFn() - lastComposerInteractionAt) < STAR_GUIDE_COMPOSER_COOLDOWN_MS) {
        return true;
      }
      const activeEl = doc && doc.activeElement;
      if (activeEl && activeEl !== doc.body && activeEl !== doc.documentElement) {
        if (dom.root && typeof dom.root.contains === 'function' && dom.root.contains(activeEl)) {
          return false;
        }
        if (isInsideComposerNode(activeEl, composerContainers)) return true;
      }
      return false;
    }

    function collectGuideOcclusionRects(convView, composerContainers, winW, winH) {
      const hostOccluders = [];
      const uiOccluders = [];
      const rawComposerTargets = [];
      const seen = new Set();
      const pushOccluder = (targetArr, el, maxHeightRatio = 0.72, trackComposerTarget = false) => {
        if (!el || seen.has(el)) return;
        seen.add(el);
        if (el === convView || el === doc.body || el === doc.documentElement || el === dom.starGuideEl) return;
        if (convView && typeof el.contains === 'function' && el.contains(convView)) return;
        if (typeof el.querySelector === 'function' && el.querySelector('[data-testid="autoscroll-viewport"]')) return;
        if (!isNodePotentiallyVisible(el) || isConversationViewObscuredByAncestor(el)) return;
        if (typeof el.getBoundingClientRect !== 'function') return;
        const r = el.getBoundingClientRect();
        if (!isUsableRect(r) || r.width < 16 || r.height < 12) return;
        if (winW > 0 && winH > 0 && r.width >= winW * 0.96 && r.height >= winH * maxHeightRatio) return;
        if (winW > 0 && (r.right <= 0 || r.left >= winW)) return;
        if (winH > 0 && (r.bottom <= 0 || r.top >= winH)) return;
        const rect = { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
        targetArr.push(rect);
        if (trackComposerTarget) {
          rawComposerTargets.push({ el, rect, order: rawComposerTargets.length });
        }
      };

      if (doc && typeof doc.querySelectorAll === 'function') {
        try {
          for (const el of Array.from(doc.querySelectorAll(COMPOSER_OCCLUDER_SEL) || [])) {
            pushOccluder(hostOccluders, el, 0.72, true);
          }
        } catch { }
        try {
          for (const el of Array.from(doc.querySelectorAll(BOTTOM_BAR_OCCLUDER_SEL) || [])) {
            pushOccluder(hostOccluders, el, 0.45, false);
          }
        } catch { }
      }
      if (composerContainers && composerContainers.size > 0) {
        for (const el of composerContainers) {
          pushOccluder(hostOccluders, el, 0.72, true);
        }
      }
      if (convView && doc && typeof doc.querySelectorAll === 'function') {
        try {
          const extInputs = doc.querySelectorAll('[contenteditable="true"], [contenteditable="plaintext-only"], textarea');
          const hasMultipleDistinctMatches = (nodes, filterFn) => {
            if (!nodes || nodes.length < 2) return false;
            const filtered = filterFn ? Array.from(nodes).filter(filterFn) : Array.from(nodes);
            if (filtered.length < 2) return false;
            let roots = 0;
            for (let k = 0; k < filtered.length && roots < 2; k += 1) {
              const cand = filtered[k];
              let insideOther = false;
              for (let m = 0; m < filtered.length; m += 1) {
                if (m !== k && typeof filtered[m].contains === 'function' && filtered[m].contains(cand)) {
                  insideOther = true;
                  break;
                }
              }
              if (!insideOther) roots += 1;
            }
            return roots >= 2;
          };
          let processedExt = 0;
          for (let i = 0; i < extInputs.length && i < 80 && processedExt < 16; i += 1) {
            const inp = extInputs[i];
            if (!inp || isOwnInjectedUiNode(inp) || isInsideAuxOrSideContainer(inp)) continue;
            if (typeof convView.contains === 'function' && convView.contains(inp)) continue;
            processedExt += 1;
            const ownExplicitComposer = typeof inp.closest === 'function' ? inp.closest(COMPOSER_OCCLUDER_SEL) : null;
            pushOccluder(hostOccluders, inp, 0.72, true);
            let cur = inp.parentElement || inp.parentNode;
            let depth = 0;
            while (cur && cur !== doc.body && cur !== doc.documentElement && depth < 5) {
              if (cur === convView || (typeof cur.contains === 'function' && cur.contains(convView))) break;
              if (typeof cur.querySelector === 'function' && cur.querySelector('[data-testid="autoscroll-viewport"], [data-testid="conversation-view"], [data-testid="chat-pane"]')) break;
              if (ownExplicitComposer && cur !== ownExplicitComposer && typeof cur.contains === 'function' && cur.contains(ownExplicitComposer)) break;
              if (typeof cur.querySelectorAll === 'function') {
                if (hasMultipleDistinctMatches(cur.querySelectorAll(COMPOSER_OCCLUDER_SEL))) break;
                if (hasMultipleDistinctMatches(cur.querySelectorAll('[contenteditable="true"], [contenteditable="plaintext-only"], textarea'), (n) => n && !isOwnInjectedUiNode(n))) break;
              }
              pushOccluder(hostOccluders, cur, 0.55, true);
              if (cur === ownExplicitComposer) break;
              cur = cur.parentElement || cur.parentNode;
              depth += 1;
            }
          }
        } catch { }
      }
      if (dom.navCapsule && !dom.navCapsule.hidden) {
        pushOccluder(uiOccluders, dom.navCapsule, 0.9, false);
      }
      for (const drawer of [dom.bookmarksPanel, dom.shortcutsPanel, dom.artifactsPanel]) {
        if (drawer && !drawer.hidden) pushOccluder(uiOccluders, drawer, 0.9, false);
      }

      const rawConvRect = convView && typeof convView.getBoundingClientRect === 'function'
        ? convView.getBoundingClientRect()
        : null;
      const convRect = isUsableRect(rawConvRect) ? rawConvRect : null;
      const dedupedComposerTargets = rawComposerTargets.filter((item) => {
        for (let i = 0; i < rawComposerTargets.length; i += 1) {
          const other = rawComposerTargets[i];
          if (other.el === item.el) continue;
          if (typeof other.el.contains === 'function' && other.el.contains(item.el)) {
            return false;
          }
        }
        return true;
      });
      const rankedComposerTargets = dedupedComposerTargets.map((item) => {
        const insideConv = Boolean(convView && typeof convView.contains === 'function' && convView.contains(item.el));
        let overlapW = 0;
        if (convRect) {
          overlapW = Math.max(0, Math.min(item.rect.right, convRect.right) - Math.max(item.rect.left, convRect.left));
        }
        const tier = insideConv ? 0 : (overlapW > 0 ? 1 : 2);
        return { el: item.el, tier, overlapW, order: item.order };
      });
      rankedComposerTargets.sort((a, b) => {
        if (a.tier !== b.tier) return a.tier - b.tier;
        if (a.tier === 1 && b.overlapW !== a.overlapW) return b.overlapW - a.overlapW;
        return a.order - b.order;
      });
      const composerObserveTargets = rankedComposerTargets.slice(0, 4).map((item) => item.el);

      return {
        starOccluders: hostOccluders,
        popoverOccluders: hostOccluders.concat(uiOccluders),
        composerObserveTargets
      };
    }

    function isGuideRtlLayout(winObj) {
      if (doc && doc.documentElement && typeof doc.documentElement.getAttribute === 'function') {
        const htmlDir = String(doc.documentElement.getAttribute('dir') || '').toLowerCase();
        if (htmlDir === 'rtl') return true;
        if (htmlDir === 'ltr') return false;
      }
      if (dom.root) {
        const cs = getComputedStyleSafe(dom.root, winObj);
        if (cs && String(cs.direction || '').toLowerCase() === 'rtl') return true;
      }
      return false;
    }

    function resolveStarScrollClipInfo(star, convView, winObj, winW, winH) {
      const clip = { left: 0, top: 0, right: winW, bottom: winH };
      let hasExplicitScrollClip = false;
      let hasExplicitHorizontalClip = false;
      const isClipKeyword = (v) => v === 'auto' || v === 'scroll' || v === 'hidden' || v === 'clip';
      let cur = star ? (star.parentElement || star.parentNode) : null;
      let depth = 0;
      while (cur && cur !== doc.body && cur !== doc.documentElement && depth < 28) {
        const tid = typeof cur.getAttribute === 'function' ? String(cur.getAttribute('data-testid') || '') : '';
        const st = cur.style;
        const cs = getComputedStyleSafe(cur, winObj);
        const rawBoth = String(cs?.overflow || st?.overflow || '').trim().toLowerCase();
        const bothParts = rawBoth ? rawBoth.split(/\s+/) : [];
        const rawY = String(cs?.overflowY || st?.overflowY || '').trim().toLowerCase();
        const rawX = String(cs?.overflowX || st?.overflowX || '').trim().toLowerCase();
        const ovX = (rawX && rawX !== 'visible') ? rawX : (bothParts[0] || rawX);
        const ovY = (rawY && rawY !== 'visible') ? rawY : ((bothParts.length > 1 ? bothParts[1] : bothParts[0]) || rawY);
        const isScrollClipper = tid === 'autoscroll-viewport' || isClipKeyword(ovY);
        const isHorizontalClipper = isClipKeyword(ovX);
        if ((isScrollClipper || isHorizontalClipper) && typeof cur.getBoundingClientRect === 'function') {
          const pr = cur.getBoundingClientRect();
          if (isUsableRect(pr)) {
            if (isScrollClipper) {
              hasExplicitScrollClip = true;
              clip.left = Math.max(clip.left, pr.left);
              clip.top = Math.max(clip.top, pr.top);
              clip.right = Math.min(clip.right, pr.right);
              clip.bottom = Math.min(clip.bottom, pr.bottom);
            } else if (isHorizontalClipper) {
              hasExplicitHorizontalClip = true;
              clip.left = Math.max(clip.left, pr.left);
              clip.right = Math.min(clip.right, pr.right);
            }
          }
        }
        if (cur === convView) break;
        cur = cur.parentElement || cur.parentNode;
        depth += 1;
      }
      return { clip, hasExplicitScrollClip, hasExplicitHorizontalClip };
    }

    function computeStarGuidePlacement(starRect, clipInfo, occluders, winW, winH, popW, popH, isRtl = false) {
      const EDGE_PAD = 8;
      const OCC_PAD = 6;
      const MAX_VERTICAL_NUDGE = 20;
      let minTop = EDGE_PAD;
      let maxTop = winH - EDGE_PAD - popH;
      if (clipInfo && clipInfo.hasExplicitScrollClip && clipInfo.clip) {
        minTop = Math.max(minTop, Math.floor(clipInfo.clip.top) - 2);
        maxTop = Math.min(maxTop, Math.ceil(clipInfo.clip.bottom) - popH + 2);
      }
      if (maxTop < minTop) return null;

      const isCandidateSafe = (left, top) => {
        if (!Number.isFinite(left) || !Number.isFinite(top)) return false;
        if (left < EDGE_PAD || (left + popW) > (winW - EDGE_PAD)) return false;
        if (top < minTop || top > maxTop) return false;
        if (top < EDGE_PAD || (top + popH) > (winH - EDGE_PAD)) return false;
        const cand = { left, top, right: left + popW, bottom: top + popH };
        for (let i = 0; i < occluders.length; i += 1) {
          if (rectsOverlap(cand, occluders[i], OCC_PAD)) return false;
        }
        return true;
      };

      const idealMidTop = Math.round(starRect.top + (starRect.height - popH) / 2);
      const nudgedMidTop = Math.max(minTop, Math.min(maxTop, idealMidTop));
      const canUseMidTop = Math.abs(nudgedMidTop - idealMidTop) <= MAX_VERTICAL_NUDGE;
      const alignedLeft = isRtl
        ? Math.max(EDGE_PAD, Math.min(winW - EDGE_PAD - popW, Math.round(starRect.right - popW)))
        : Math.max(EDGE_PAD, Math.min(winW - EDGE_PAD - popW, Math.round(starRect.left)));

      const candidates = [];
      if (canUseMidTop) {
        const rightCand = { left: Math.round(starRect.right + 8), top: nudgedMidTop };
        const leftCand = { left: Math.round(starRect.left - popW - 8), top: nudgedMidTop };
        if (isRtl) {
          candidates.push(leftCand, rightCand);
        } else {
          candidates.push(rightCand, leftCand);
        }
      }
      candidates.push({ left: alignedLeft, top: Math.round(starRect.top - popH - 8) });
      candidates.push({ left: alignedLeft, top: Math.round(starRect.bottom + 8) });

      for (let i = 0; i < candidates.length; i += 1) {
        const c = candidates[i];
        if (isCandidateSafe(c.left, c.top)) return c;
      }
      return null;
    }

    function evaluateStarForGuide(star, guideCtx, premeasuredRect) {
      if (!star || star.isConnected === false) return null;
      if (guideCtx.convView && typeof guideCtx.convView.contains === 'function' && !guideCtx.convView.contains(star)) {
        return null;
      }
      const starRect = premeasuredRect !== undefined
        ? premeasuredRect
        : (typeof star.getBoundingClientRect === 'function' ? star.getBoundingClientRect() : null);
      const hasGeom = isUsableRect(starRect);
      if (hasGeom) {
        if (
          starRect.bottom <= 2
          || starRect.top >= guideCtx.winH - 2
          || starRect.right <= 2
          || starRect.left >= guideCtx.winW - 2
        ) {
          return null;
        }
        const visH = Math.min(starRect.bottom, guideCtx.winH) - Math.max(starRect.top, 0);
        const visW = Math.min(starRect.right, guideCtx.winW) - Math.max(starRect.left, 0);
        if (visH < Math.min(8, starRect.height * 0.5) || visW < Math.min(8, starRect.width * 0.5)) return null;
        for (let i = 0; i < guideCtx.starOccluders.length; i += 1) {
          if (rectsOverlap(starRect, guideCtx.starOccluders[i], 2)) return null;
        }
      } else if (guideCtx.hasComputedStyle) {
        return null;
      }

      if (isOwnInjectedUiNode(star) && !hasClassToken(star, 'ag-msg-star')) return null;
      if (isInsideComposerNode(star, guideCtx.composerContainers)) return null;
      if (isInsideAuxOrSideContainer(star)) return null;
      if (!isNodePotentiallyVisible(star)) return null;
      if (isConversationViewObscuredByAncestor(star)) return null;

      const hostNode = findHostMessageNodeForStar(star);
      if (hostNode && isInsideComposerNode(hostNode, guideCtx.composerContainers)) return null;
      if (guideCtx.activeCid) {
        if (hostNode && isNodeStaleUnmountedFromOtherSession(hostNode, guideCtx.activeCid, guideCtx.views, guideCtx.routeInfo)) {
          return null;
        }
        const starExplicitCid = normalizeBookmarkCascadeId(
          (typeof star.getAttribute === 'function' && star.getAttribute('data-ag-cascade-id'))
          || (hostNode && typeof hostNode.getAttribute === 'function' && hostNode.getAttribute('data-ag-cascade-id'))
          || ''
        );
        if (starExplicitCid && starExplicitCid !== guideCtx.activeCid) {
          return null;
        }
        const isSplitContext = Boolean((guideCtx.views && guideCtx.views.length > 1) || (guideCtx.routeInfo && guideCtx.routeInfo.isSplit));
        const convExplicitCid = guideCtx.convView ? readExplicitSingleSessionId(guideCtx.convView) : '';
        if (isSplitContext || convExplicitCid) {
          if (!starBelongsToTargetScope(star, hostNode, guideCtx.activeCid, guideCtx.convView, guideCtx.views, guideCtx.routeInfo)) {
            return null;
          }
        }
      }

      if (!hasGeom) {
        return { star, left: 24, top: 72, fallbackStub: true };
      }

      const scrollInfo = resolveStarScrollClipInfo(star, guideCtx.convView, guideCtx.winObj, guideCtx.winW, guideCtx.winH);
      if (scrollInfo.hasExplicitScrollClip) {
        const c = scrollInfo.clip;
        if (c.bottom <= c.top || c.right <= c.left) return null;
        if (
          starRect.bottom <= c.top + 2
          || starRect.top >= c.bottom - 2
          || starRect.right <= c.left + 2
          || starRect.left >= c.right - 2
        ) {
          return null;
        }
        const clipVisH = Math.min(starRect.bottom, c.bottom) - Math.max(starRect.top, c.top);
        const clipVisW = Math.min(starRect.right, c.right) - Math.max(starRect.left, c.left);
        if (clipVisH < Math.min(8, starRect.height * 0.5) || clipVisW < Math.min(8, starRect.width * 0.5)) {
          return null;
        }
      } else if (scrollInfo.hasExplicitHorizontalClip) {
        const c = scrollInfo.clip;
        if (c.right <= c.left) return null;
        if (starRect.right <= c.left + 2 || starRect.left >= c.right - 2) return null;
        const clipVisW = Math.min(starRect.right, c.right) - Math.max(starRect.left, c.left);
        if (clipVisW < Math.min(8, starRect.width * 0.5)) return null;
      }

      if (guideCtx.convRect) {
        const cr = guideCtx.convRect;
        const minVisH = Math.min(8, starRect.height * 0.5);
        const minVisW = Math.min(8, starRect.width * 0.5);
        if (starRect.top >= cr.bottom - 2 || (cr.bottom - starRect.top) < minVisH) return null;
        if (starRect.right <= cr.left + 2 || starRect.left >= cr.right - 2) return null;
        const convVisW = Math.min(starRect.right, cr.right) - Math.max(starRect.left, cr.left);
        if (convVisW < minVisW) return null;
        if (starRect.bottom <= cr.top + 2 || (starRect.bottom - cr.top) < minVisH) {
          const hostRect = hostNode && typeof hostNode.getBoundingClientRect === 'function'
            ? hostNode.getBoundingClientRect()
            : null;
          if (scrollInfo.hasExplicitScrollClip || guideCtx.hasComputedStyle || !isUsableRect(hostRect) || hostRect.bottom <= cr.top + 2) {
            return null;
          }
        }
      }

      const placement = computeStarGuidePlacement(
        starRect,
        scrollInfo,
        guideCtx.popoverOccluders,
        guideCtx.winW,
        guideCtx.winH,
        guideCtx.popW,
        guideCtx.popH,
        guideCtx.isRtl === true
      );
      if (!placement) return null;
      return { star, left: placement.left, top: placement.top, fallbackStub: false };
    }

    function findFirstVisibleStarForGuide(guideCtxInput) {
      const convView = (guideCtxInput && guideCtxInput.convView) || resolveActiveConversationView();
      const winObj = (guideCtxInput && guideCtxInput.winObj) || (doc && doc.defaultView) || navWindow || (typeof rootScope !== 'undefined' ? rootScope : null);
      const winW = (guideCtxInput && guideCtxInput.winW) || Number(winObj?.innerWidth || doc?.documentElement?.clientWidth || 0) || 1280;
      const winH = (guideCtxInput && guideCtxInput.winH) || Number(winObj?.innerHeight || doc?.documentElement?.clientHeight || 0) || 800;
      const guideCtx = guideCtxInput || (() => {
        const composerContainers = collectComposerContainers(convView || doc?.body);
        const occ = collectGuideOcclusionRects(convView, composerContainers, winW, winH);
        const rawCr = convView && typeof convView.getBoundingClientRect === 'function' ? convView.getBoundingClientRect() : null;
        return {
          convView,
          convRect: isUsableRect(rawCr) ? rawCr : null,
          winObj,
          winW,
          winH,
          isRtl: isGuideRtlLayout(winObj),
          hasComputedStyle: Boolean(winObj && typeof winObj.getComputedStyle === 'function'),
          composerContainers,
          starOccluders: occ.starOccluders,
          popoverOccluders: occ.popoverOccluders,
          routeInfo: extractSplitPaneRouteInfo(navWindow),
          views: listVisibleConversationViews(),
          activeCid: normalizeBookmarkCascadeId(resolveActiveSession()?.cascadeId || ''),
          popW: 228,
          popH: 30
        };
      })();
      let candidates = [];
      let usedDomFallback = false;
      if (mountedStars.size > 0) {
        for (const star of Array.from(mountedStars)) {
          if (!star || star.isConnected === false) {
            mountedStars.delete(star);
            continue;
          }
          if (convView && typeof convView.contains === 'function' && !convView.contains(star)) continue;
          candidates.push(star);
        }
      }
      if (candidates.length === 0 && convView && typeof convView.querySelectorAll === 'function') {
        usedDomFallback = true;
        for (const star of Array.from(convView.querySelectorAll('.ag-msg-star') || [])) {
          if (star && star.isConnected !== false) candidates.push(star);
        }
      }
      if (candidates.length === 0) return null;

      let quickClipTop = 2;
      let quickClipBottom = guideCtx.winH - 2;
      let hasViewportClip = false;
      if (convView && (typeof convView.querySelectorAll === 'function' || typeof convView.querySelector === 'function')) {
        try {
          const vps = typeof convView.querySelectorAll === 'function'
            ? Array.from(convView.querySelectorAll('[data-testid="autoscroll-viewport"]') || [])
            : [convView.querySelector('[data-testid="autoscroll-viewport"]')].filter(Boolean);
          let bestVpRect = null;
          let bestVpScore = -1;
          const sampleA = candidates[0];
          const sampleB = candidates[candidates.length - 1];
          for (let i = 0; i < vps.length; i += 1) {
            const vp = vps[i];
            if (!vp || typeof vp.getBoundingClientRect !== 'function') continue;
            const vpRect = vp.getBoundingClientRect();
            if (!isUsableRect(vpRect)) continue;
            const containsSample = typeof vp.contains === 'function'
              && ((sampleA && vp.contains(sampleA)) || (sampleB && vp.contains(sampleB)));
            if (vps.length > 1 && !containsSample) continue;
            const score = (containsSample ? 1000000 : 0) + vpRect.height;
            if (score > bestVpScore) {
              bestVpScore = score;
              bestVpRect = vpRect;
            }
          }
          if (bestVpRect) {
            hasViewportClip = true;
            quickClipTop = Math.max(quickClipTop, bestVpRect.top + 2);
            quickClipBottom = Math.min(quickClipBottom, bestVpRect.bottom - 2);
          }
        } catch { }
      }
      if (guideCtx.convRect && (guideCtx.hasComputedStyle || hasViewportClip)) {
        quickClipTop = Math.max(quickClipTop, guideCtx.convRect.top);
        quickClipBottom = Math.min(quickClipBottom, guideCtx.convRect.bottom);
      }

      const rectCache = new Map();
      const readStarRectCached = (star) => {
        if (!star || typeof star.getBoundingClientRect !== 'function') return null;
        if (rectCache.has(star)) return rectCache.get(star);
        const r = star.getBoundingClientRect();
        rectCache.set(star, r);
        return r;
      };

      const readUsableNear = (list, targetIdx, minIdx, maxIdx) => {
        const clamped = Math.max(minIdx, Math.min(maxIdx, targetIdx));
        const direct = readStarRectCached(list[clamped]);
        if (isUsableRect(direct)) return { idx: clamped, rect: direct };
        for (let d = 1; d <= 4; d += 1) {
          if (clamped + d <= maxIdx) {
            const rRight = readStarRectCached(list[clamped + d]);
            if (isUsableRect(rRight)) return { idx: clamped + d, rect: rRight };
          }
          if (clamped - d >= minIdx) {
            const rLeft = readStarRectCached(list[clamped - d]);
            if (isUsableRect(rLeft)) return { idx: clamped - d, rect: rLeft };
          }
        }
        return null;
      };

      const computeMonotonicStartIndex = (list) => {
        const len = list.length;
        if (len <= 24) return { startIdx: 0, monotonic: true };
        const rawSampleIndices = [0, Math.floor(len * 0.25), Math.floor(len * 0.5), Math.floor(len * 0.75), len - 1];
        const samplePoints = [];
        for (let i = 0; i < rawSampleIndices.length; i += 1) {
          const hit = readUsableNear(list, rawSampleIndices[i], 0, len - 1);
          if (!hit) return { startIdx: 0, monotonic: false };
          if (samplePoints.length > 0) {
            const prev = samplePoints[samplePoints.length - 1];
            if (hit.idx < prev.idx || hit.rect.top < prev.rect.top) {
              return { startIdx: 0, monotonic: false };
            }
          }
          samplePoints.push(hit);
        }
        const firstP = samplePoints[0];
        const lastP = samplePoints[samplePoints.length - 1];
        if (firstP.rect.bottom > quickClipTop) {
          return { startIdx: 0, monotonic: true };
        }
        if (firstP.rect.top >= lastP.rect.top) {
          return { startIdx: 0, monotonic: false };
        }
        let lo = firstP.idx;
        let hi = lastP.idx;
        let loTop = firstP.rect.top;
        let hiTop = lastP.rect.top;
        let probeSteps = 0;
        while (lo < hi && probeSteps < 16) {
          probeSteps += 1;
          const mid = (lo + hi) >> 1;
          const midHit = readUsableNear(list, mid, lo, hi);
          if (!midHit) break;
          if (midHit.rect.top < loTop || midHit.rect.top > hiTop) return { startIdx: 0, monotonic: false };
          if (midHit.rect.bottom <= quickClipTop) {
            if (midHit.idx < lo) break;
            lo = Math.min(hi, midHit.idx + 1);
            loTop = midHit.rect.top;
          } else {
            if (midHit.idx === hi && midHit.idx === mid) break;
            hi = midHit.idx;
            hiTop = midHit.rect.top;
          }
        }
        return { startIdx: Math.max(0, lo - 4), monotonic: true };
      };

      const scanCandidates = (list, probe, isDomOrdered) => {
        let rectReads = 0;
        let deepEvals = 0;
        const tryIndex = (idx) => {
          const star = list[idx];
          const r = readStarRectCached(star);
          rectReads += 1;
          if (isUsableRect(r)) {
            if (r.bottom <= quickClipTop || r.top >= quickClipBottom || r.right <= 2 || r.left >= guideCtx.winW - 2) {
              return { hit: null, belowClip: r.top >= quickClipBottom };
            }
          } else if (guideCtx.hasComputedStyle) {
            return { hit: null, belowClip: false };
          }
          deepEvals += 1;
          return { hit: evaluateStarForGuide(star, guideCtx, r), belowClip: false };
        };

        if (isDomOrdered && !probe.monotonic && list.length > MAX_GUIDE_STAR_RECT_SCAN) {
          const halfBudget = Math.floor(MAX_GUIDE_STAR_RECT_SCAN / 2);
          const tailStart = Math.max(halfBudget, list.length - halfBudget);
          for (let i = list.length - 1; i >= tailStart && rectReads < halfBudget && deepEvals < MAX_GUIDE_STAR_DEEP_EVAL; i -= 1) {
            const step = tryIndex(i);
            if (step.hit) return { hit: step.hit, exhausted: false };
          }
          for (let i = 0; i < tailStart && rectReads < MAX_GUIDE_STAR_RECT_SCAN && deepEvals < MAX_GUIDE_STAR_DEEP_EVAL; i += 1) {
            const step = tryIndex(i);
            if (step.hit) return { hit: step.hit, exhausted: false };
          }
          return { hit: null, exhausted: rectReads >= MAX_GUIDE_STAR_RECT_SCAN || deepEvals >= MAX_GUIDE_STAR_DEEP_EVAL };
        }

        const startIdx = probe.startIdx;
        let hitBelowClip = false;
        for (let i = startIdx; i < list.length && rectReads < MAX_GUIDE_STAR_RECT_SCAN && deepEvals < MAX_GUIDE_STAR_DEEP_EVAL; i += 1) {
          const step = tryIndex(i);
          if (step.hit) return { hit: step.hit, exhausted: false };
          if (isDomOrdered && probe.monotonic && step.belowClip) {
            hitBelowClip = true;
            break;
          }
        }
        if (!hitBelowClip && startIdx > 0 && rectReads < MAX_GUIDE_STAR_RECT_SCAN && deepEvals < MAX_GUIDE_STAR_DEEP_EVAL) {
          for (let i = 0; i < startIdx && rectReads < MAX_GUIDE_STAR_RECT_SCAN && deepEvals < MAX_GUIDE_STAR_DEEP_EVAL; i += 1) {
            const step = tryIndex(i);
            if (step.hit) return { hit: step.hit, exhausted: false };
          }
        }
        return { hit: null, exhausted: rectReads >= MAX_GUIDE_STAR_RECT_SCAN || deepEvals >= MAX_GUIDE_STAR_DEEP_EVAL };
      };

      const loadDomOrderedCandidates = () => {
        if (!convView || typeof convView.querySelectorAll !== 'function') return [];
        const out = [];
        try {
          for (const star of Array.from(convView.querySelectorAll('.ag-msg-star') || [])) {
            if (star && star.isConnected !== false) out.push(star);
          }
        } catch { }
        return out;
      };

      let probe = computeMonotonicStartIndex(candidates);
      if (!probe.monotonic && candidates.length > MAX_GUIDE_STAR_RECT_SCAN && !usedDomFallback) {
        const domOrdered = loadDomOrderedCandidates();
        if (domOrdered.length > 0) {
          candidates = domOrdered;
          usedDomFallback = true;
          probe = computeMonotonicStartIndex(candidates);
        }
      }

      let scanRes = scanCandidates(candidates, probe, usedDomFallback);
      if (scanRes.hit) return guideCtxInput ? scanRes.hit : scanRes.hit.star;

      if (!usedDomFallback && (scanRes.exhausted || !probe.monotonic) && candidates.length > MAX_GUIDE_STAR_RECT_SCAN) {
        const domOrdered = loadDomOrderedCandidates();
        if (domOrdered.length > 0) {
          const domProbe = computeMonotonicStartIndex(domOrdered);
          scanRes = scanCandidates(domOrdered, domProbe, true);
          if (scanRes.hit) return guideCtxInput ? scanRes.hit : scanRes.hit.star;
        }
      }
      return null;
    }

    function syncBookmarkStarGuide(guideSyncOpts = {}) {
      if (bookmarksBackend && !bookmarkBackendInitialSyncSettled) {
        if (dom.starGuideEl) destroyBookmarkStarGuide();
        return false;
      }
      if (bookmarkStarGuideSeen) {
        if (dom.starGuideEl) destroyBookmarkStarGuide();
        return false;
      }
      if (hasSeenBookmarkStarGuide()) {
        destroyBookmarkStarGuide();
        return false;
      }
      if (
        !doc
        || !dom.root
        || isNavWindowMinimizedOrHidden()
        || !isNavCapsuleEnabledNow()
        || isStandalonePageVisibleNow()
        || !dom.navCapsule
        || dom.navCapsule.hidden
      ) {
        destroyBookmarkStarGuide();
        return false;
      }

      const activeSession = resolveActiveSession();
      if (activeSession && activeSession.isBlank) {
        destroyBookmarkStarGuide();
        return false;
      }
      const activeCid = normalizeBookmarkCascadeId(activeSession && activeSession.cascadeId);
      const curSessionKey = activeCid || '__active__';
      const fromScroll = Boolean((guideSyncOpts && guideSyncOpts.fromScroll) || dom.starGuideScrollPending);
      const fromComposerResize = Boolean((guideSyncOpts && guideSyncOpts.fromComposerResize) || dom.starGuideComposerResizePending);
      dom.starGuideScrollPending = false;
      dom.starGuideComposerResizePending = false;
      if (dom.starGuideEl && (dom.starGuideSessionId || '') !== activeCid) {
        destroyBookmarkStarGuide();
        if (fromScroll || fromComposerResize) return false;
      }
      if (!fromScroll && !fromComposerResize && starGuideDismissedSessionKey && starGuideDismissedSessionKey === curSessionKey) {
        if (dom.starGuideEl) destroyBookmarkStarGuide();
        return false;
      }

      const winObj = doc.defaultView || navWindow || (typeof rootScope !== 'undefined' ? rootScope : null);
      const winW = Number(winObj?.innerWidth || doc.documentElement?.clientWidth || 0) || 1280;
      const winH = Number(winObj?.innerHeight || doc.documentElement?.clientHeight || 0) || 800;
      const convView = resolveActiveConversationView(winObj, winW, winH);
      const composerContainers = collectComposerContainers(convView || doc.body);
      if (isComposerFocusedOrRecentlyActive(composerContainers)) {
        destroyBookmarkStarGuide();
        return false;
      }

      const rawConvRect = convView && typeof convView.getBoundingClientRect === 'function'
        ? convView.getBoundingClientRect()
        : null;
      const convRect = isUsableRect(rawConvRect) ? rawConvRect : null;
      const existingPop = dom.starGuideEl && dom.starGuideEl.isConnected !== false ? dom.starGuideEl : null;
      const measuredW = existingPop ? Number(existingPop.offsetWidth || 0) : 0;
      const measuredH = existingPop ? Number(existingPop.offsetHeight || 0) : 0;
      const popW = (Number.isFinite(measuredW) && measuredW >= 40 && measuredW <= 320) ? Math.ceil(measuredW) : 228;
      const popH = (Number.isFinite(measuredH) && measuredH >= 16 && measuredH <= 120) ? Math.ceil(measuredH) : 30;
      const occ = collectGuideOcclusionRects(convView, composerContainers, winW, winH);
      const guideCtx = {
        convView,
        convRect,
        winObj,
        winW,
        winH,
        isRtl: isGuideRtlLayout(winObj),
        hasComputedStyle: Boolean(winObj && typeof winObj.getComputedStyle === 'function'),
        composerContainers,
        starOccluders: occ.starOccluders,
        popoverOccluders: occ.popoverOccluders,
        routeInfo: extractSplitPaneRouteInfo(navWindow),
        views: listVisibleConversationViews(),
        activeCid,
        popW,
        popH
      };

      let match = null;
      if (dom.starGuideAnchorStar && dom.starGuideAnchorStar.isConnected !== false) {
        if (!convView || typeof convView.contains !== 'function' || convView.contains(dom.starGuideAnchorStar)) {
          match = evaluateStarForGuide(dom.starGuideAnchorStar, guideCtx);
        }
      }
      if (!match) {
        if (fromScroll || fromComposerResize) {
          starGuideDismissedSessionKey = curSessionKey;
          destroyBookmarkStarGuide();
          return false;
        }
        match = findFirstVisibleStarForGuide(guideCtx);
      }
      if (!match || !match.star) {
        destroyBookmarkStarGuide();
        return false;
      }

      applyRootTheme();

      const targetStar = match.star;
      let pop = existingPop;
      let freshlyCreated = false;
      if (!pop) {
        pop = makeEl('div', 'ag-star-guide-popover', {
          'data-ag-star-guide': '1',
          'data-ag-star-guide-dismiss': 'bubble',
          role: 'status',
          'aria-live': 'polite'
        });
        if (!pop) return false;
        const iconSpan = makeEl('span', 'ag-star-guide-icon');
        if (iconSpan) {
          iconSpan.innerHTML = ICONS.starFilled;
          pop.appendChild(iconSpan);
        }
        const textSpan = makeEl('span', 'ag-star-guide-text');
        if (textSpan) {
          textSpan.textContent = copy.starGuideTip;
          pop.appendChild(textSpan);
        }
        const closeBtn = makeEl('button', 'ag-star-guide-close', {
          type: 'button',
          'data-ag-star-guide-dismiss': 'close',
          title: copy.close,
          'aria-label': copy.close
        });
        if (closeBtn) {
          closeBtn.innerHTML = ICONS.closeMini;
          pop.appendChild(closeBtn);
        }
        dom.root.appendChild(pop);
        dom.starGuideEl = pop;
        dom.starGuideShownAt = nowFn();
        dom.starGuideHovered = false;
        freshlyCreated = true;
      } else {
        const textSpan = typeof pop.querySelector === 'function' ? pop.querySelector('.ag-star-guide-text') : null;
        if (textSpan && textSpan.textContent !== copy.starGuideTip) {
          textSpan.textContent = copy.starGuideTip;
        }
      }

      dom.starGuideAnchorStar = targetStar;
      dom.starGuideSessionId = activeCid;

      const stepIdx = targetStar.getAttribute?.('data-ag-step-index');
      if (stepIdx != null && typeof pop.setAttribute === 'function') {
        if (pop.getAttribute?.('data-ag-star-guide-step') !== String(stepIdx)) {
          pop.setAttribute('data-ag-star-guide-step', String(stepIdx));
        }
      }
      if (typeof pop.setAttribute === 'function') {
        if (activeCid) {
          if (pop.getAttribute?.('data-ag-star-guide-session') !== activeCid) {
            pop.setAttribute('data-ag-star-guide-session', activeCid);
          }
        } else if (typeof pop.removeAttribute === 'function') {
          pop.removeAttribute('data-ag-star-guide-session');
        }
      }

      if (pop.style) {
        const nextLeft = `${match.left}px`;
        const nextTop = `${match.top}px`;
        if (pop.style.left !== nextLeft) pop.style.left = nextLeft;
        if (pop.style.top !== nextTop) pop.style.top = nextTop;
      }
      pop.hidden = false;

      if (freshlyCreated && !match.fallbackStub) {
        const realW = Number(pop.offsetWidth || 0);
        const realH = Number(pop.offsetHeight || 0);
        const hasValidW = Number.isFinite(realW) && realW >= 40 && realW <= 320;
        const hasValidH = Number.isFinite(realH) && realH >= 16 && realH <= 120;
        const nextW = hasValidW ? Math.ceil(realW) : guideCtx.popW;
        const nextH = hasValidH ? Math.ceil(realH) : guideCtx.popH;
        if (Math.abs(nextW - guideCtx.popW) > 2 || Math.abs(nextH - guideCtx.popH) > 2) {
          guideCtx.popW = nextW;
          guideCtx.popH = nextH;
          const recheck = evaluateStarForGuide(targetStar, guideCtx);
          if (!recheck) {
            destroyBookmarkStarGuide();
            return false;
          }
          if (pop.style) {
            pop.style.left = `${recheck.left}px`;
            pop.style.top = `${recheck.top}px`;
          }
        }
      }

      ensureStarGuideTransientListeners(pop, occ.composerObserveTargets);
      if (!(guideSyncOpts && guideSyncOpts.skipAutoDismissSchedule) && (freshlyCreated || dom.starGuideAutoDismissTimer == null)) {
        scheduleStarGuideAutoDismiss();
      }
      return true;
    }

    function isNodePotentiallyVisible(el) {
      if (!el || el.hidden === true || el.isConnected === false) return false;
      const disp = el.style && el.style.display;
      if (disp === 'none') return false;
      const vis = el.style && el.style.visibility;
      if (vis === 'hidden') return false;
      if (typeof el.getAttribute === 'function' && el.getAttribute('aria-hidden') === 'true') return false;
      const winObj = (doc && doc.defaultView) || (typeof rootScope !== 'undefined' ? rootScope : null);
      if (winObj && typeof winObj.getComputedStyle === 'function') {
        try {
          const cs = winObj.getComputedStyle(el);
          if (cs && (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0')) return false;
        } catch { }
      }
      return true;
    }

    function isElementVisibleForOverlay(el, minW = 80, minH = 80) {
      if (!isNodePotentiallyVisible(el)) return false;
      if (typeof el.getBoundingClientRect === 'function') {
        const r = el.getBoundingClientRect();
        if (r && (r.width > 0 || r.height > 0)) {
          return r.width >= minW && r.height >= minH;
        }
        return false;
      }
      if (el.offsetParent !== null && el.offsetParent !== undefined) return true;
      const disp = el.style && el.style.display;
      return Boolean(disp && disp !== 'none');
    }

    function isHostOverlayMarkerActive(el) {
      if (!isNodePotentiallyVisible(el)) return false;
      const winObj = (doc && doc.defaultView) || (typeof rootScope !== 'undefined' ? rootScope : null);
      const hasComputedStyle = Boolean(winObj && typeof winObj.getComputedStyle === 'function');
      if (typeof el.getBoundingClientRect === 'function') {
        const r = el.getBoundingClientRect();
        if (r && (r.width > 0 || r.height > 0)) {
          return r.width >= 80 && r.height >= 80;
        }
        if (hasComputedStyle) return false;
      }
      return true;
    }

    function isAuxSidePanelMaximizedOrOverlaid() {
      if (!doc) return false;
      if (typeof doc.querySelector === 'function') {
        const maxEl = doc.querySelector('[data-side-panel-maximized="true"]');
        if (maxEl && isHostOverlayMarkerActive(maxEl)) return true;
      }
      const splitNodes = typeof doc.querySelectorAll === 'function'
        ? Array.from(doc.querySelectorAll('[data-testid="aux-pane-split"]') || [])
        : (typeof doc.querySelector === 'function' ? [doc.querySelector('[data-testid="aux-pane-split"]')].filter(Boolean) : []);
      for (const splitEl of splitNodes) {
        if (!isNodePotentiallyVisible(splitEl)) continue;
        if (splitEl.getAttribute?.('data-ag-has-overlaid') === 'true') return true;
        const children = Array.from(splitEl.children || []);
        for (const slot of children) {
          if (slot && slot.getAttribute?.('data-split-overlaid') === 'true') return true;
        }
      }
      if (doc.documentElement && typeof doc.documentElement.getAttribute === 'function'
        && doc.documentElement.getAttribute('data-ag-cm-aux-tab-active') === 'true') {
        if (typeof doc.querySelector === 'function' && doc.querySelector('[data-side-panel-maximized="true"], [data-split-overlaid="true"], [data-ag-has-overlaid="true"]')) {
          return true;
        }
        const meterEl = typeof doc.getElementById === 'function' ? doc.getElementById('ag-context-meter') : null;
        const winObj = doc.defaultView || (typeof rootScope !== 'undefined' ? rootScope : null);
        const winW = Number(winObj?.innerWidth || doc.documentElement?.clientWidth || 0) || 0;
        if (meterEl && isNodePotentiallyVisible(meterEl) && winW > 0 && typeof meterEl.getBoundingClientRect === 'function') {
          const mr = meterEl.getBoundingClientRect();
          if (mr && mr.width >= winW * 0.85 && mr.height >= 120) return true;
        }
      }
      return false;
    }

    function isStandalonePageVisibleNow() {
      if (!doc) return false;
      if (doc.documentElement && typeof doc.documentElement.getAttribute === 'function'
        && doc.documentElement.getAttribute('data-om-fullpage-active') === 'true') {
        return true;
      }
      if (isAuxSidePanelMaximizedOrOverlaid()) {
        return true;
      }
      if (typeof doc.getElementById === 'function') {
        const meterEl = doc.getElementById('ag-context-meter');
        if (meterEl && meterEl.getAttribute?.('data-dock') === 'page' && isHostOverlayMarkerActive(meterEl)) {
          return true;
        }
        for (const pageId of OVERLAY_PAGE_IDS) {
          const el = doc.getElementById(pageId);
          if (isElementVisibleForOverlay(el, 80, 80)) return true;
        }
      }
      if (typeof doc.querySelectorAll === 'function') {
        const hostSlotNodes = doc.querySelectorAll('[data-testid="sidecar-iframe-slot"], [data-testid="mcp-app-frame-slot"]') || [];
        for (const slot of hostSlotNodes) {
          if (!slot) continue;
          if (slot.getAttribute?.('data-visible') === 'true' && isHostOverlayMarkerActive(slot)) return true;
        }
        const settingsSel = [
          '[data-testid="settings-sidebar"]',
          '.settings-modal-container',
          '[data-ag-cm-host-open="true"]'
        ].join(', ');
        const settingsNodes = doc.querySelectorAll(settingsSel) || [];
        for (const el of settingsNodes) {
          if (!el) continue;
          if (dom.root && typeof dom.root.contains === 'function' && dom.root.contains(el)) continue;
          if (typeof el.closest === 'function' && el.closest('#ag-cmdk-nav-root')) continue;
          if (isElementVisibleForOverlay(el, 80, 80)) return true;
        }
        const modalNodes = doc.querySelectorAll('[aria-modal="true"]') || [];
        for (const el of modalNodes) {
          if (!el) continue;
          if (dom.root && typeof dom.root.contains === 'function' && dom.root.contains(el)) continue;
          if (typeof el.closest === 'function' && el.closest('#ag-cmdk-nav-root')) continue;
          if (isElementVisibleForOverlay(el, 280, 200)) return true;
        }
      }
      return false;
    }

    const RIGHT_OCCLUDER_SEL = [
      '[data-testid="overview-panel"]',
      '[data-ag-cs-overview-shell="1"]',
      '.animate-overview-panel',
      '[data-side-panel-open="true"]',
      '[data-aux-pane-open="true"]',
      '[data-side-panel-focus-scope="true"]',
      '[data-aux-pane-focus-scope="true"]',
      '[data-testid="aux-pane-split"] > [data-split-overlaid="true"]',
      '#ag-ws-pinned-aux-dock',
      '#ag-context-meter[data-display-mode="full"]'
    ].join(', ');
    const LAYOUT_WATCH_SEL = [
      '[data-testid="conversation-view"]',
      '[data-testid="chat-pane"]',
      '[data-testid="overview-panel"]',
      '[data-testid="overview-panel-host"]',
      '[data-testid="aux-pane-split"]',
      '[data-ag-cs-overview-shell="1"]',
      '.animate-overview-panel',
      '[data-side-panel-open]',
      '[data-aux-pane-open]',
      '[data-side-panel-focus-scope]',
      '[data-aux-pane-focus-scope]',
      '[data-split-overlaid]',
      '[data-ag-aux-hidden-closed]',
      '#ag-ws-pinned-aux-dock',
      '#ag-context-meter'
    ].join(', ');
    const LAYOUT_DIRECT_CHILD_HOST_SEL = '[data-testid="overview-panel-host"], [data-testid="aux-pane-split"]';
    const CHAT_STREAM_NOISE_SEL = [
      '[data-testid="autoscroll-viewport"]',
      '[data-testid="user-message"]',
      '[data-testid="assistant-message"]',
      '[data-testid="agent-response"]',
      '[data-testid="cascade-message"]',
      '[data-testid="conversation-messages"]',
      '[data-testid="chat-messages"]',
      '[data-testid="user-input-step"]',
      '[data-message-author-role]',
      '.prose',
      '.markdown-body',
      'pre',
      'code'
    ].join(', ');
    const CHAT_PROSE_WRAPPER_SEL = [
      '[data-testid="agent-response"]',
      '[data-testid="assistant-message"]',
      '[data-testid="user-message"]',
      '[data-testid="user-input-step"]',
      '[data-message-author-role]',
      '[data-testid="cascade-message"]',
      '[data-turn-index]',
      '[data-bubble-side]',
      '[data-ag-message-role]',
      '[data-ag-step-index]'
    ].join(', ');
    const CHAT_PROSE_MEASURE_SEL = [
      CHAT_PROSE_WRAPPER_SEL,
      '[data-testid="user-message-bubble"]',
      '[data-testid="user-message-content"]',
      '.prose',
      '.markdown-body'
    ].join(', ');
    const CHAT_PROSE_INNER_SEL = [
      '[data-testid="user-message-bubble"]',
      '[data-testid="user-message-content"]',
      '.prose',
      '.markdown-body',
      '.md-code-surface',
      'p',
      'pre',
      'table',
      'blockquote',
      'ul',
      'ol',
      'h1',
      'h2',
      'h3',
      'h4',
      'figure',
      'img'
    ].join(', ');
    const CHAT_PROSE_LEAF_SEL = '.md-code-surface, p, pre, table, blockquote, ul, ol, h1, h2, h3, h4, figure, img';
    const LAYOUT_MUTATION_ATTRS = [
      'hidden',
      'style',
      'class',
      'aria-hidden',
      'inert',
      'data-side-panel-open',
      'data-aux-pane-open',
      'data-side-panel-focus-scope',
      'data-aux-pane-focus-scope',
      'data-ag-aux-hidden-closed',
      'data-focused',
      'data-om-session-chat-hidden',
      'data-state',
      'data-open',
      'data-split-overlaid',
      'data-side-panel-maximized',
      'data-display-mode',
      'data-ag-cs-overview-shell'
    ];
    const LAYOUT_TRANSITION_PROPS = new Set([
      '',
      'all',
      'width',
      'min-width',
      'max-width',
      'flex',
      'flex-basis',
      'flex-grow',
      'flex-shrink',
      'grid-template-columns',
      'transform',
      'translate',
      'clip-path',
      'left',
      'right',
      'opacity',
      'visibility',
      'inset',
      'margin-right',
      'padding-right'
    ]);

    function getComputedStyleSafe(el, winObj) {
      if (!el) return null;
      const fn = (winObj && typeof winObj.getComputedStyle === 'function')
        ? winObj.getComputedStyle.bind(winObj)
        : (typeof getComputedStyle === 'function' ? getComputedStyle : null);
      if (!fn) return null;
      try { return fn(el); } catch { return null; }
    }

    function getVisibleLayoutRect(el, winObj, winW, winH, opts = {}) {
      if (!el || el.isConnected === false || el.hidden === true || el.inert === true) return null;
      if (typeof el.getAttribute === 'function') {
        if (el.getAttribute('data-state') === 'closed' || el.getAttribute('data-open') === 'false') return null;
      }
      const rejectPointerEventsNone = opts.rejectPointerEventsNone !== false;
      const rejectClosedSidePanel = opts.rejectClosedSidePanel !== false;
      let cur = el;
      let depth = 0;
      while (cur && depth < 16) {
        if (cur === doc.body || cur === doc.documentElement) break;
        if (cur.hidden === true || cur.inert === true) return null;
        if (typeof cur.getAttribute === 'function') {
          if (cur.getAttribute('hidden') !== null) return null;
          if (cur.getAttribute('aria-hidden') === 'true') return null;
          if (cur.getAttribute('inert') !== null) return null;
          if (cur.getAttribute('data-state') === 'closed') return null;
          if (cur.getAttribute('data-open') === 'false') return null;
          if (rejectClosedSidePanel) {
            const wrapsSplit = typeof cur.querySelector === 'function' && Boolean(cur.querySelector('[data-testid="aux-pane-split"]'));
            if (!wrapsSplit) {
              if (cur.getAttribute('data-side-panel-open') === 'false') return null;
              if (cur.getAttribute('data-aux-pane-open') === 'false') return null;
              if (cur.getAttribute('data-ag-aux-hidden-closed') === 'true') return null;
            }
          }
        }
        const st = cur.style;
        if (st) {
          if (st.display === 'none' || st.visibility === 'hidden' || st.visibility === 'collapse') return null;
          if (st.opacity !== undefined && st.opacity !== '' && st.opacity !== null) {
            const opVal = parseFloat(st.opacity);
            if (Number.isFinite(opVal) && opVal <= 0.02) return null;
          }
          if (rejectPointerEventsNone && st.pointerEvents === 'none') return null;
        }
        const cs = getComputedStyleSafe(cur, winObj);
        if (cs) {
          if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse') return null;
          if (cs.opacity !== undefined && cs.opacity !== '') {
            const opVal = parseFloat(cs.opacity);
            if (Number.isFinite(opVal) && opVal <= 0.02) return null;
          }
          if (cur === el && rejectPointerEventsNone && cs.pointerEvents === 'none') return null;
        }
        cur = cur.parentElement || cur.parentNode;
        depth += 1;
      }
      if (typeof el.getBoundingClientRect !== 'function') return null;
      const r = el.getBoundingClientRect();
      const minW = Number.isFinite(opts.minW) ? opts.minW : 40;
      const minH = Number.isFinite(opts.minH) ? opts.minH : 40;
      if (!r || !(r.width > minW && r.height > minH)) return null;
      let visLeft = r.left;
      let visRight = r.right;
      let visTop = r.top;
      let visBottom = r.bottom;
      let clipCur = el.parentElement || el.parentNode;
      let clipDepth = 0;
      while (clipCur && clipDepth < 12) {
        if (clipCur === doc.body || clipCur === doc.documentElement) break;
        const cst = clipCur.style;
        const ccs = getComputedStyleSafe(clipCur, winObj);
        const ovX = String(ccs?.overflowX || ccs?.overflow || cst?.overflowX || cst?.overflow || '').toLowerCase();
        const ovY = String(ccs?.overflowY || ccs?.overflow || cst?.overflowY || cst?.overflow || '').toLowerCase();
        const clipsX = ovX === 'hidden' || ovX === 'clip';
        const clipsY = ovY === 'hidden' || ovY === 'clip';
        if ((clipsX || clipsY) && typeof clipCur.getBoundingClientRect === 'function') {
          const pr = clipCur.getBoundingClientRect();
          const hasExplicitZeroW = cst?.width === '0px' || cst?.width === '0' || ccs?.width === '0px';
          const hasExplicitZeroH = cst?.height === '0px' || cst?.height === '0' || ccs?.height === '0px';
          if (clipsX && (hasExplicitZeroW || (pr && (pr.width > 0 || pr.height > 40)))) {
            if (hasExplicitZeroW && (!pr || pr.width <= 4)) return null;
            if (pr && (pr.width > 0 || pr.height > 40)) {
              visLeft = Math.max(visLeft, pr.left);
              visRight = Math.min(visRight, pr.right);
            }
          }
          if (clipsY && (hasExplicitZeroH || (pr && (pr.height > 0 || pr.width > 40)))) {
            if (hasExplicitZeroH && (!pr || pr.height <= 4)) return null;
            if (pr && (pr.height > 0 || pr.width > 40)) {
              visTop = Math.max(visTop, pr.top);
              visBottom = Math.min(visBottom, pr.bottom);
            }
          }
        }
        clipCur = clipCur.parentElement || clipCur.parentNode;
        clipDepth += 1;
      }
      const visW = visRight - visLeft;
      const visH = visBottom - visTop;
      if (!(visW > minW && visH > minH)) return null;
      if (winW > 0 && (visLeft >= winW - 4 || visRight <= 4)) return null;
      if (winH > 0 && (visTop >= winH - 4 || visBottom <= 4)) return null;
      return { left: visLeft, top: visTop, right: visRight, bottom: visBottom, width: visW, height: visH };
    }

    function isInsideAuxOrSideContainer(el) {
      let cur = el ? (el.parentElement || el.parentNode) : null;
      let depth = 0;
      while (cur && depth < 16) {
        if (cur === doc.body || cur === doc.documentElement) break;
        if (cur.id === 'ag-ws-pinned-aux-dock') return true;
        if (typeof cur.getAttribute === 'function') {
          const wrapsSplit = typeof cur.querySelector === 'function' && Boolean(cur.querySelector('[data-testid="aux-pane-split"]'));
          if (!wrapsSplit) {
            if (cur.getAttribute('data-side-panel-open') !== null) return true;
            if (cur.getAttribute('data-aux-pane-open') !== null) return true;
          }
          if (cur.getAttribute('data-side-panel-focus-scope') !== null) return true;
          if (cur.getAttribute('data-aux-pane-focus-scope') !== null) return true;
          if (cur.getAttribute('data-testid') === 'overview-panel') return true;
        }
        cur = cur.parentElement || cur.parentNode;
        depth += 1;
      }
      return false;
    }

    function isChatHiddenFlagged(el) {
      let cur = el;
      let depth = 0;
      while (cur && depth < 12) {
        if (typeof cur.getAttribute === 'function' && cur.getAttribute('data-om-session-chat-hidden') === 'true') {
          return true;
        }
        cur = cur.parentElement || cur.parentNode;
        depth += 1;
      }
      return false;
    }

    function isOwnInjectedUiNode(node) {
      if (!node || typeof node !== 'object') return false;
      if (dom.root && typeof dom.root.contains === 'function' && dom.root.contains(node)) return true;
      if (hasClassToken(node, 'ag-msg-star') || hasClassToken(node, 'ag-cb-bar')) return true;
      if (typeof node.getAttribute === 'function') {
        if (node.getAttribute('data-ag-star-action') != null) return true;
        if (node.getAttribute('data-ag-ws-owned') === 'true') return true;
        if (node.getAttribute('data-ag-cb-bar') === 'true') return true;
      }
      if (node.id === 'ag-cmdk-nav-root' || node.id === 'ag-context-meter') return true;
      if (typeof node.closest === 'function') {
        try {
          if (node.closest('#ag-cmdk-nav-root, #ag-context-meter, [data-ag-ws-owned="true"], .ag-msg-star')) return true;
        } catch { }
      }
      return false;
    }

    function isNonMessageChromeNode(node, stopAt) {
      let cur = node;
      let depth = 0;
      while (cur && cur !== stopAt && cur !== doc.body && cur !== doc.documentElement && depth < 14) {
        if (typeof cur.matches === 'function' && cur.matches(CHAT_PROSE_WRAPPER_SEL)) {
          return false;
        }
        const tag = String(cur.tagName || '').toUpperCase();
        if (tag === 'HEADER' || tag === 'NAV') return true;
        if (typeof cur.getAttribute === 'function') {
          const role = String(cur.getAttribute('role') || '').toLowerCase();
          if (role === 'banner' || role === 'navigation' || role === 'toolbar') return true;
          const tid = String(cur.getAttribute('data-testid') || '').toLowerCase();
          if (tid === 'conversation-header' || tid === 'chat-header' || tid === 'pane-titlebar-toolbar') {
            return true;
          }
        }
        cur = cur.parentElement || cur.parentNode;
        depth += 1;
      }
      return false;
    }

    function narrowChatScopeWithoutComposer(container) {
      if (!container || typeof container.querySelector !== 'function') return container;
      let composer = null;
      try { composer = container.querySelector('[contenteditable="true"], textarea'); } catch { }
      if (!composer) return container;
      let cur = container;
      for (let depth = 0; depth < 6 && cur; depth += 1) {
        const children = Array.from(cur.children || []);
        let nextWrapper = null;
        const msgCandidates = [];
        let nonComposerContentCount = 0;
        for (const ch of children) {
          if (!isElementLike(ch) || isOwnInjectedUiNode(ch)) continue;
          const cls = String(ch.className || '');
          if (/\bpointer-events-none\b/.test(cls)) continue;
          const hasComposer = typeof ch.contains === 'function'
            ? ch.contains(composer)
            : Boolean(typeof ch.querySelector === 'function' && ch.querySelector('[contenteditable="true"], textarea'));
          if (hasComposer) {
            nextWrapper = ch;
            continue;
          }
          nonComposerContentCount += 1;
          const tag = String(ch.tagName || '').toUpperCase();
          if (tag === 'PRE' || tag === 'CODE' || hasClassToken(ch, 'md-code-surface')) continue;
          const looksLikeMessages = Boolean(
            (typeof ch.querySelector === 'function' && ch.querySelector('[data-testid="agent-response"], [data-turn-index], [data-bubble-side], pre, .md-code-surface'))
            || /\b(?:overflow-y-(?:auto|scroll)|flex-grow)\b/.test(cls)
          );
          if (looksLikeMessages) msgCandidates.push(ch);
        }
        if (msgCandidates.length === 1 && nonComposerContentCount === 1) return msgCandidates[0];
        if (nextWrapper && nonComposerContentCount === 0) {
          cur = nextWrapper;
          continue;
        }
        break;
      }
      return container;
    }

    function collectComposerContainers(scopeRoot) {
      const containers = new Set();
      if (!scopeRoot || typeof scopeRoot.querySelectorAll !== 'function') return containers;
      let inputs = [];
      try {
        inputs = Array.from(scopeRoot.querySelectorAll('[contenteditable="true"], [contenteditable="plaintext-only"], [contenteditable=""], textarea'));
      } catch { }
      if (inputs.length === 0) return containers;
      const isInsideAnyInput = (el) => inputs.some((inp) => inp && (el === inp || (typeof inp.contains === 'function' && inp.contains(el))));

      for (const inputEl of inputs) {
        if (!inputEl) continue;
        containers.add(inputEl);
        let cur = inputEl.parentElement || inputEl.parentNode;
        let depth = 0;
        while (cur && cur !== scopeRoot && cur !== doc.body && cur !== doc.documentElement && depth < 10) {
          if (typeof cur.querySelector === 'function' && cur.querySelector('[data-testid="autoscroll-viewport"]')) break;
          const tag = String(cur.tagName || '').toUpperCase();
          const tid = typeof cur.getAttribute === 'function' ? String(cur.getAttribute('data-testid') || '').toLowerCase() : '';
          const role = typeof cur.getAttribute === 'function' ? String(cur.getAttribute('role') || '').toLowerCase() : '';
          if (tag === 'FORM' || role === 'textbox' || tid.includes('composer') || tid === 'chat-input' || tid === 'prompt-input' || tid === 'message-input') {
            containers.add(cur);
          }
          cur = cur.parentElement || cur.parentNode;
          depth += 1;
        }
      }

      const branchHasInput = (el) => inputs.some((inp) => el === inp || (typeof el.contains === 'function' && el.contains(inp)));
      const isHeaderLikeBranch = (el) => {
        if (!isElementLike(el)) return false;
        if (isNonMessageChromeNode(el, scopeRoot)) return true;
        const cls = String(el.className || '');
        if (/\b(?:chat-header|conversation-header|pane-header|titlebar|topbar|header)\b/i.test(cls)) {
          const hasRichChat = typeof el.querySelector === 'function'
            && Boolean(el.querySelector(`${CHAT_PROSE_WRAPPER_SEL}, [data-testid="autoscroll-viewport"], .md-code-surface, pre`));
          if (!hasRichChat) return true;
        }
        return false;
      };
      const hasExternalProseWrapper = (el) => {
        if (!el) return false;
        if (typeof el.matches === 'function' && el.matches(CHAT_PROSE_WRAPPER_SEL) && !isOwnInjectedUiNode(el) && !isInsideAnyInput(el)) return true;
        if (typeof el.querySelectorAll !== 'function') return false;
        for (const w of Array.from(el.querySelectorAll(CHAT_PROSE_WRAPPER_SEL))) {
          if (w && !isOwnInjectedUiNode(w) && !isInsideAnyInput(w)) return true;
        }
        return false;
      };
      const looksLikeMessageSubtree = (sub, precedesInput, inputKidIsWrapper) => {
        if (!isElementLike(sub) || isOwnInjectedUiNode(sub) || isHeaderLikeBranch(sub)) return false;
        if (typeof sub.matches === 'function' && sub.matches('[data-testid="autoscroll-viewport"]')) return true;
        if (typeof sub.querySelector === 'function' && sub.querySelector('[data-testid="autoscroll-viewport"]')) return true;
        if (hasExternalProseWrapper(sub)) return true;
        const cls = String(sub.className || '');
        if (/\b(?:overflow-y-(?:auto|scroll)|flex-grow|flex-1)\b/.test(cls)) return true;
        if (typeof sub.matches === 'function' && sub.matches('.md-code-surface, pre, table, blockquote, ul, ol')) return true;
        if (typeof sub.querySelector === 'function' && sub.querySelector('.md-code-surface, pre, table, blockquote, ul, ol')) return true;
        if (typeof sub.matches === 'function' && sub.matches(CHAT_PROSE_LEAF_SEL)) {
          return Boolean(precedesInput && inputKidIsWrapper);
        }
        if (typeof sub.querySelectorAll === 'function') {
          const leaves = Array.from(sub.querySelectorAll(CHAT_PROSE_LEAF_SEL))
            .filter((lf) => lf && !isOwnInjectedUiNode(lf) && !isInsideAnyInput(lf));
          if (leaves.length >= 2) return true;
          if (leaves.length === 1) {
            if (precedesInput || inputKidIsWrapper) return true;
            if (typeof sub.getBoundingClientRect === 'function') {
              const r = sub.getBoundingClientRect();
              if (r && r.height > 100) return true;
            }
          }
        }
        return false;
      };
      const isExplicitComposerEl = (el) => {
        if (!isElementLike(el)) return false;
        if (String(el.tagName || '').toUpperCase() === 'FORM') return true;
        if (typeof el.getAttribute === 'function') {
          const tid = String(el.getAttribute('data-testid') || '').toLowerCase();
          if (tid.includes('composer') || tid === 'chat-input' || tid === 'prompt-input' || tid === 'message-input') return true;
        }
        return false;
      };
      const branchNeedsDrillDown = (branch, depth = 0) => {
        if (!branch || depth >= 8 || inputs.includes(branch)) return false;
        if (typeof branch.matches === 'function' && branch.matches('[data-testid="autoscroll-viewport"]')) return true;
        if (typeof branch.querySelector === 'function' && branch.querySelector('[data-testid="autoscroll-viewport"]')) return true;
        if (hasExternalProseWrapper(branch)) return true;
        const kids = Array.from(branch.children || []).filter((ch) => isElementLike(ch) && ch.hidden !== true && !isOwnInjectedUiNode(ch) && !/\bpointer-events-none\b/.test(String(ch.className || '')));
        if (kids.length === 0) return false;
        let firstInputIdx = -1;
        let inputChildCount = 0;
        for (let i = 0; i < kids.length; i += 1) {
          if (branchHasInput(kids[i])) {
            if (firstInputIdx < 0) firstInputIdx = i;
            inputChildCount += 1;
          }
        }
        if (inputChildCount === 0) return false;
        if (kids.length === 1 && inputChildCount === 1) return branchNeedsDrillDown(kids[0], depth + 1);
        if (inputChildCount >= 2) {
          const allDirectInputs = kids.every((k) => !branchHasInput(k) || inputs.includes(k) || isExplicitComposerEl(k));
          if (!allDirectInputs) return true;
        }
        const firstInputKid = kids[firstInputIdx];
        const inputKidIsWrapper = Boolean(firstInputKid && !inputs.includes(firstInputKid) && !isExplicitComposerEl(firstInputKid));
        for (let i = 0; i < kids.length; i += 1) {
          if (branchHasInput(kids[i])) continue;
          if (looksLikeMessageSubtree(kids[i], i < firstInputIdx, inputKidIsWrapper)) return true;
        }
        return false;
      };
      const walk = (parent, depth) => {
        if (!parent || depth >= 8) return;
        const children = Array.from(parent.children || []).filter((ch) => isElementLike(ch) && ch.hidden !== true && !isOwnInjectedUiNode(ch) && !/\bpointer-events-none\b/.test(String(ch.className || '')));
        if (children.length === 0) return;
        const withComposer = [];
        const withoutComposer = [];
        for (const ch of children) {
          if (branchHasInput(ch)) withComposer.push(ch);
          else withoutComposer.push(ch);
        }
        if (withComposer.length === 0) return;
        if (withoutComposer.length === 0 && withComposer.length === 1) {
          walk(withComposer[0], depth + 1);
          return;
        }
        const siblingHasViewport = withoutComposer.some((sib) => (
          (typeof sib.matches === 'function' && sib.matches('[data-testid="autoscroll-viewport"]'))
          || (typeof sib.querySelector === 'function' && Boolean(sib.querySelector('[data-testid="autoscroll-viewport"]')))
        ));
        for (let i = 0; i < withComposer.length; i += 1) {
          const compBranch = withComposer[i];
          const isLast = i === withComposer.length - 1;
          const branchHasViewport = (typeof compBranch.matches === 'function' && compBranch.matches('[data-testid="autoscroll-viewport"]'))
            || (typeof compBranch.querySelector === 'function' && Boolean(compBranch.querySelector('[data-testid="autoscroll-viewport"]')));
          if (siblingHasViewport && !branchHasViewport) {
            containers.add(compBranch);
            continue;
          }
          if ((!isLast && !isExplicitComposerEl(compBranch)) || branchNeedsDrillDown(compBranch, 0)) {
            walk(compBranch, depth + 1);
          } else {
            containers.add(compBranch);
          }
        }
      };
      walk(scopeRoot, 0);
      return containers;
    }

    function isInsideComposerNode(node, composerContainers) {
      if (!node || isOwnInjectedUiNode(node)) return false;
      let cur = node;
      let depth = 0;
      let sawAttachmentAttr = false;
      let insideChatHistory = false;
      while (cur && cur !== doc.body && cur !== doc.documentElement && depth < 16) {
        if (dom.root && (cur === dom.root)) return false;
        if (composerContainers && composerContainers.has(cur)) return true;
        const tag = String(cur.tagName || '').toUpperCase();
        if (tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'SELECT' || tag === 'FORM') return true;
        if (cur.isContentEditable === true) return true;
        if (
          hasClassToken(cur, 'agy-floating-composer-host')
          || hasClassToken(cur, 'surface-composer-card')
          || hasClassToken(cur, 'surface-composer')
          || hasClassToken(cur, 'ag-csb-pane-clone')
          || hasClassToken(cur, 'composer-attachment')
          || cur.id === 'composer-status-bar'
        ) {
          return true;
        }
        if (typeof cur.getAttribute === 'function') {
          const ceAttr = cur.getAttribute('contenteditable');
          if (ceAttr === 'true' || ceAttr === 'plaintext-only' || ceAttr === '') return true;
          if (cur.getAttribute('data-ag-composer-glow') != null) return true;
          if (cur.getAttribute('data-attachment-id') != null) sawAttachmentAttr = true;
          const role = String(cur.getAttribute('role') || '').toLowerCase();
          if (role === 'textbox') return true;
          const tid = String(cur.getAttribute('data-testid') || '').toLowerCase();
          if (
            tid === 'autoscroll-viewport'
            || tid === 'user-message'
            || tid === 'assistant-message'
            || tid === 'user-input-step'
            || cur.getAttribute('data-message-author-role') != null
          ) {
            insideChatHistory = true;
          }
          if (
            tid.includes('composer')
            || tid === 'chat-input'
            || tid === 'prompt-input'
            || tid === 'message-input'
            || tid === 'agent-input-box'
            || tid === 'chat-composer-attachments'
            || tid.includes('input-box')
          ) {
            return true;
          }
        }
        cur = cur.parentElement || cur.parentNode;
        depth += 1;
      }
      return sawAttachmentAttr && !insideChatHistory;
    }

    function isProseNodeHidden(node, stopAt, winObj) {
      let cur = node;
      let depth = 0;
      while (cur && cur !== stopAt && cur !== doc.body && cur !== doc.documentElement && depth < 14) {
        if (cur.isConnected === false || cur.hidden === true || cur.inert === true) return true;
        if (typeof cur.getAttribute === 'function') {
          if (cur.getAttribute('hidden') !== null || cur.getAttribute('aria-hidden') === 'true') return true;
        }
        const st = cur.style;
        if (st && (st.display === 'none' || st.visibility === 'hidden' || st.visibility === 'collapse')) return true;
        const cs = getComputedStyleSafe(cur, winObj);
        if (cs && (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse')) return true;
        cur = cur.parentElement || cur.parentNode;
        depth += 1;
      }
      return false;
    }

    function sampleViewportPriorityNodes(nodes, viewTop, viewBottom, maxCount = 12) {
      const len = nodes.length;
      if (len <= maxCount) return nodes.slice();
      const sampled = [];
      const seen = new Set();
      const add = (node) => {
        if (node && !seen.has(node) && sampled.length < maxCount) {
          seen.add(node);
          sampled.push(node);
        }
      };
      const readRect = (idx) => {
        const n = nodes[idx];
        if (!n || n.isConnected === false || n.hidden === true || typeof n.getBoundingClientRect !== 'function') return null;
        const r = n.getBoundingClientRect();
        if (!r || !(r.width > 8 && r.height > 8)) return null;
        return r;
      };
      if (viewBottom > viewTop) {
        let lo = 0;
        let hi = len - 1;
        let firstInView = len;
        let guard = 0;
        while (lo <= hi && guard < 24) {
          guard += 1;
          const mid = (lo + hi) >> 1;
          let r = readRect(mid);
          let probe = mid;
          for (let step = 1; !r && step <= 3; step += 1) {
            if (mid + step <= hi) { r = readRect(mid + step); if (r) { probe = mid + step; break; } }
            if (mid - step >= lo) { r = readRect(mid - step); if (r) { probe = mid - step; break; } }
          }
          if (!r) { lo = mid + 1; continue; }
          if (r.bottom >= viewTop - 120) {
            firstInView = probe;
            hi = Math.min(mid, probe) - 1;
          } else {
            lo = Math.max(mid, probe) + 1;
          }
        }
        if (firstInView < len) {
          const start = Math.max(0, firstInView - 1);
          const scanEnd = Math.min(len, start + maxCount + 6);
          for (let i = start; i < scanEnd && sampled.length < maxCount; i += 1) {
            const r = readRect(i);
            if (!r) continue;
            if (r.top > viewBottom + 120 && sampled.length >= 2) break;
            add(nodes[i]);
          }
        }
      }
      for (let i = len - 1; i >= Math.max(0, len - 6) && sampled.length < maxCount; i -= 1) add(nodes[i]);
      if (sampled.length < maxCount) {
        const remaining = maxCount - sampled.length;
        const step = Math.max(1, Math.floor(len / Math.max(1, remaining)));
        for (let i = 0; i < len && sampled.length < maxCount; i += step) add(nodes[i]);
      }
      return sampled;
    }

    function measureChatProseFreeGutter(convView, convRect, effectiveLeft, effectiveRight, winObj) {
      let scrollbarW = 0;
      if (convView && convRect && effectiveRight >= convRect.right - 2) {
        const clientW = Number(convView.clientWidth || 0);
        const rawDiff = (Number.isFinite(clientW) && clientW > 0 && convRect.width > clientW)
          ? Math.round(convRect.width - clientW)
          : 0;
        if (rawDiff >= 4) scrollbarW = Math.min(24, rawDiff);
      }
      const contentEffectiveRight = Math.max(effectiveLeft, effectiveRight - scrollbarW);
      const visiblePaneWidth = Math.max(0, contentEffectiveRight - effectiveLeft);
      const fallbackGutter = Math.max(0, Math.round((visiblePaneWidth - NAV_PROSE_DEFAULT_MAX_WIDTH) / 2));
      if (!convView || typeof convView.querySelectorAll !== 'function') {
        return { freeGutterPx: fallbackGutter, source: 'fallback' };
      }

      const viewTop = convRect ? convRect.top : 0;
      const viewBottom = convRect ? convRect.bottom : 0;
      const composerContainers = collectComposerContainers(convView);
      const isEligibleProseCandidate = (node) => {
        if (!node || node.isConnected === false || node.hidden === true) return false;
        if (node.style && (node.style.display === 'none' || node.style.visibility === 'hidden')) return false;
        if (isOwnInjectedUiNode(node)) return false;
        if (isInsideAuxOrSideContainer(node)) return false;
        if (isNonMessageChromeNode(node, convView)) return false;
        if (isInsideComposerNode(node, composerContainers)) return false;
        return true;
      };

      const rawNodes = Array.from(convView.querySelectorAll(CHAT_PROSE_MEASURE_SEL)).filter(isEligibleProseCandidate);
      const inViewBounds = [];
      const anyBounds = [];

      if (rawNodes.length > 0) {
        const sampled = sampleViewportPriorityNodes(rawNodes, viewTop, viewBottom, 12);
        for (const node of sampled) {
          if (isProseNodeHidden(node, convView, winObj)) continue;
          if (typeof node.getBoundingClientRect !== 'function') continue;
          const r = node.getBoundingClientRect();
          if (!r || !(r.width > 8 && r.height > 8)) continue;
          if (r.right <= effectiveLeft + 4 || r.left >= contentEffectiveRight - 4) continue;
          let contentRight = r.right;
          const isMsgWrapper = typeof node.matches === 'function' && node.matches(CHAT_PROSE_WRAPPER_SEL);
          const wideContainer = (r.left <= effectiveLeft + 48 && r.right >= contentEffectiveRight - 48)
            || (visiblePaneWidth > 0 && r.width >= visiblePaneWidth * 0.72);
          if (isMsgWrapper || wideContainer) {
            let narrowed = false;
            if (typeof node.querySelectorAll === 'function') {
              const allInner = Array.from(node.querySelectorAll(CHAT_PROSE_INNER_SEL)).filter(isEligibleProseCandidate);
              const innerSample = sampleViewportPriorityNodes(allInner, viewTop, viewBottom, 16);
              let maxInnerRight = -Infinity;
              let checkedInner = 0;
              let skippedWideProseRight = -Infinity;
              for (const inner of innerSample) {
                if (!inner || inner === node || isProseNodeHidden(inner, node, winObj)) continue;
                if (typeof inner.getBoundingClientRect !== 'function') continue;
                const ir = inner.getBoundingClientRect();
                if (!ir || !(ir.width > 8 && ir.height > 8)) continue;
                const isWideProseShell = typeof inner.matches === 'function'
                  && inner.matches('.prose, .markdown-body')
                  && (
                    ir.width >= r.width - 8
                    || (visiblePaneWidth > 0 && ir.width >= visiblePaneWidth * 0.72)
                    || (ir.left <= effectiveLeft + 48 && ir.right >= contentEffectiveRight - 48)
                  )
                  && typeof inner.querySelector === 'function'
                  && Boolean(inner.querySelector(CHAT_PROSE_LEAF_SEL));
                if (isWideProseShell) {
                  if (ir.right > skippedWideProseRight) skippedWideProseRight = ir.right;
                  continue;
                }
                checkedInner += 1;
                if (ir.right > maxInnerRight) maxInnerRight = ir.right;
              }
              if (checkedInner === 0 && Number.isFinite(skippedWideProseRight)) {
                maxInnerRight = skippedWideProseRight;
                checkedInner = 1;
              }
              if (checkedInner > 0 && Number.isFinite(maxInnerRight)) {
                const cs = getComputedStyleSafe(node, winObj);
                const ovX = String(cs?.overflowX || cs?.overflow || node.style?.overflowX || node.style?.overflow || '').toLowerCase();
                const clipsX = ovX === 'hidden' || ovX === 'clip';
                contentRight = clipsX ? Math.min(r.right, maxInnerRight) : Math.min(contentEffectiveRight, maxInnerRight);
                narrowed = true;
              }
            } else if (typeof node.querySelector === 'function') {
              const inner = node.querySelector(CHAT_PROSE_INNER_SEL);
              if (inner && inner !== node && isEligibleProseCandidate(inner) && typeof inner.getBoundingClientRect === 'function') {
                const ir = inner.getBoundingClientRect();
                if (ir && ir.width > 8 && ir.height > 8) {
                  contentRight = Math.min(contentEffectiveRight, ir.right);
                  narrowed = true;
                }
              }
            }
            if (!narrowed) {
              let childMaxRight = -Infinity;
              const inspectChildren = (parentEl, depth) => {
                if (!parentEl || depth > 3) return;
                const kids = Array.from(parentEl.children || []);
                for (const kid of kids) {
                  if (!isElementLike(kid) || !isEligibleProseCandidate(kid) || isProseNodeHidden(kid, node, winObj)) continue;
                  if (typeof kid.getBoundingClientRect !== 'function') continue;
                  const kr = kid.getBoundingClientRect();
                  if (!kr || !(kr.width > 24 && kr.height > 8)) continue;
                  if (kr.width < r.width - 12) {
                    if (kr.right > childMaxRight) childMaxRight = kr.right;
                  } else if (depth < 3) {
                    inspectChildren(kid, depth + 1);
                  }
                }
              };
              inspectChildren(node, 0);
              if (Number.isFinite(childMaxRight)) {
                contentRight = Math.min(contentEffectiveRight, childMaxRight);
                narrowed = true;
              }
            }
            if (!narrowed) {
              const cs = getComputedStyleSafe(node, winObj);
              const padR = parseFloat(cs?.paddingRight || node.style?.paddingRight || '0') || 0;
              if (padR > 0) contentRight = Math.max(r.left, r.right - Math.max(0, padR));
            }
          }
          anyBounds.push(contentRight);
          if (viewBottom <= viewTop || (r.bottom > viewTop - 120 && r.top < viewBottom + 120)) {
            inViewBounds.push(contentRight);
          }
        }
      }

      if (inViewBounds.length === 0 && anyBounds.length === 0) {
        const visibleViewports = Array.from(convView.querySelectorAll('[data-testid="autoscroll-viewport"]'))
          .filter((vp) => vp && !isOwnInjectedUiNode(vp) && !isInsideAuxOrSideContainer(vp) && !isProseNodeHidden(vp, convView, winObj));
        const leafScopes = visibleViewports.length > 0
          ? visibleViewports.map((vp) => narrowChatScopeWithoutComposer(vp))
          : [narrowChatScopeWithoutComposer(convView)];
        const leafNodes = [];
        const seenLeaves = new Set();
        for (const scope of leafScopes) {
          if (!scope || typeof scope.querySelectorAll !== 'function') continue;
          for (const lf of Array.from(scope.querySelectorAll(CHAT_PROSE_LEAF_SEL))) {
            if (!lf || seenLeaves.has(lf) || !isEligibleProseCandidate(lf)) continue;
            seenLeaves.add(lf);
            leafNodes.push(lf);
          }
        }
        if (leafNodes.length > 0) {
          const sampledLeaves = sampleViewportPriorityNodes(leafNodes, viewTop, viewBottom, 12);
          for (const leaf of sampledLeaves) {
            if (isProseNodeHidden(leaf, convView, winObj)) continue;
            if (typeof leaf.getBoundingClientRect !== 'function') continue;
            const lr = leaf.getBoundingClientRect();
            if (!lr || !(lr.width > 8 && lr.height > 8)) continue;
            if (lr.right <= effectiveLeft + 4 || lr.left >= contentEffectiveRight - 4) continue;
            const contentRight = Math.min(contentEffectiveRight, lr.right);
            anyBounds.push(contentRight);
            if (viewBottom <= viewTop || (lr.bottom > viewTop - 120 && lr.top < viewBottom + 120)) {
              inViewBounds.push(contentRight);
            }
          }
        }
      }

      const activeRights = inViewBounds.length > 0 ? inViewBounds : anyBounds;
      if (activeRights.length === 0) {
        return { freeGutterPx: fallbackGutter, source: 'fallback' };
      }
      let maxRight = -Infinity;
      for (const rightEdge of activeRights) {
        if (rightEdge > maxRight) maxRight = rightEdge;
      }
      return {
        freeGutterPx: Math.max(0, Math.round(contentEffectiveRight - maxRight)),
        source: 'prose'
      };
    }

    function measureExpandedCapsuleWidth() {
      const cap = dom.navCapsule;
      if (cap && !cap.hidden && (!isNavCapsuleEffectivelyCollapsed() || state.navHoverExpanded || state.bookmarksPanelOpen)) {
        const offsetW = Number(cap.offsetWidth || 0);
        if (Number.isFinite(offsetW) && offsetW >= 64 && offsetW <= 260) {
          dom.lastExpandedCapsuleWidth = Math.max(92, Math.min(220, Math.round(offsetW)));
          return dom.lastExpandedCapsuleWidth;
        }
        if (typeof cap.getBoundingClientRect === 'function') {
          const r = cap.getBoundingClientRect();
          if (r && Number.isFinite(r.width) && r.width >= 64 && r.width <= 260) {
            dom.lastExpandedCapsuleWidth = Math.max(92, Math.min(220, Math.round(r.width)));
            return dom.lastExpandedCapsuleWidth;
          }
        }
      }
      return dom.lastExpandedCapsuleWidth || 104;
    }

    function evaluateGutterCollapsedMode(freeGutterPx) {
      const expandedWidth = measureExpandedCapsuleWidth();
      const baseThreshold = expandedWidth + NAV_SAFE_GUTTER_MARGIN_PX;
      const enterThreshold = Math.max(88, baseThreshold - NAV_HYSTERESIS_ENTER_DELTA);
      const exitThreshold = baseThreshold + NAV_HYSTERESIS_EXIT_DELTA;
      if (!state.navGutterCollapsedInitialized) {
        state.navGutterCollapsedInitialized = true;
        state.navGutterCollapsed = freeGutterPx < baseThreshold;
        return state.navGutterCollapsed;
      }
      state.navGutterCollapsed = state.navGutterCollapsed
        ? (freeGutterPx < exitThreshold)
        : (freeGutterPx < enterThreshold);
      return state.navGutterCollapsed;
    }

    function syncDrawerSafeRightOffset(rightPx) {
      const safeRight = `${Math.max(16, Math.round(Number(rightPx) || 12) + 4)}px`;
      for (const drawer of [dom.bookmarksPanel, dom.shortcutsPanel, dom.artifactsPanel]) {
        if (drawer && drawer.style && drawer.style.right !== safeRight) {
          drawer.style.right = safeRight;
        }
      }
    }

    function applyNavCapsuleVisualState(baseRightPx, meta = {}) {
      const cap = dom.navCapsule;
      if (!cap) return { collapsed: false, hoverExpanded: false, collapsing: false, appliedRightPx: baseRightPx };
      dom.lastNavRightPx = Math.max(12, Math.round(Number(baseRightPx) || 12));
      syncDrawerSafeRightOffset(dom.lastNavRightPx);

      const effectiveCollapsed = isNavCapsuleEffectivelyCollapsed();
      const wasHoverExpanded = Boolean(state.navHoverExpanded || state.navFocused || state.bookmarksPanelOpen);
      if (!effectiveCollapsed && (state.navHoverExpanded || state.navFocused)) {
        state.navHoverExpanded = false;
        state.navFocused = false;
        clearNavHoverCollapseTimer();
      }
      const hoverExpanded = effectiveCollapsed && (state.navHoverExpanded || state.navFocused || state.bookmarksPanelOpen);
      state.navCapsuleCollapsed = effectiveCollapsed;
      const isNarrowPane = meta.isNarrowPane !== undefined
        ? Boolean(meta.isNarrowPane)
        : Boolean(dom.lastNavIsNarrowPane || (navCapsuleAutoCollapsed && !state.navGutterCollapsed));
      dom.lastNavIsNarrowPane = isNarrowPane;

      const nowVisuallyExpanded = !cap.hidden && (!effectiveCollapsed || hoverExpanded);
      const wasVisuallyExpanded = Boolean(state.navVisuallyExpanded);
      const reducedMotion = isReducedMotionPreferred();
      const isAutoLayoutSqueeze = Boolean(meta.fromGeometrySync && navCapsuleAutoCollapsed && !state.navUserCollapsed && !wasHoverExpanded);
      if (nowVisuallyExpanded || cap.hidden || reducedMotion || isAutoLayoutSqueeze) {
        clearNavCollapsingTimer();
        state.navCollapsing = false;
      } else if (wasVisuallyExpanded && effectiveCollapsed && !hoverExpanded) {
        clearNavCollapsingTimer();
        if (setTimer) {
          state.navCollapsing = true;
          const tid = setTimer(() => {
            dom.navCollapsingTimer = null;
            if (controllerDisposed) return;
            state.navCollapsing = false;
            if (dom.navCapsule && !dom.navCapsule.hidden) {
              applyNavCapsuleVisualState(dom.lastNavRightPx || 12, { isNarrowPane: dom.lastNavIsNarrowPane });
            }
          }, NAV_COLLAPSE_TRANSITION_MS);
          if (tid && typeof tid.unref === 'function') tid.unref();
          dom.navCollapsingTimer = tid;
        } else {
          state.navCollapsing = false;
        }
      }
      state.navVisuallyExpanded = nowVisuallyExpanded;

      const clsParts = ['ag-nav-capsule'];
      if (effectiveCollapsed) clsParts.push('is-collapsed');
      if (hoverExpanded) clsParts.push('is-hover-expanded');
      if (state.navCollapsing) clsParts.push('is-collapsing');
      if (isNarrowPane) clsParts.push('is-narrow-compact');
      if (dom.navDockAnchor?.onSplitter) clsParts.push('is-on-splitter');
      cap.className = clsParts.join(' ');
      if (typeof cap.setAttribute === 'function') {
        cap.setAttribute('data-ag-nav-collapsed', effectiveCollapsed ? 'true' : 'false');
        cap.setAttribute('data-ag-nav-auto-collapsed', navCapsuleAutoCollapsed ? 'true' : 'false');
        cap.setAttribute('data-ag-nav-hover-expanded', hoverExpanded ? 'true' : 'false');
        cap.setAttribute('data-ag-nav-collapsing', state.navCollapsing ? 'true' : 'false');
        if (state.navFreeGutterPx != null) {
          cap.setAttribute('data-ag-nav-free-gutter', String(state.navFreeGutterPx));
        } else {
          cap.removeAttribute?.('data-ag-nav-free-gutter');
        }
        cap.setAttribute('data-ag-nav-gutter-source', String(state.navFreeGutterSource || 'none'));
      }
      if (dom.navCollapseBtn) {
        const label = effectiveCollapsed ? copy.expandNav : copy.collapseNav;
        dom.navCollapseBtn.innerHTML = effectiveCollapsed ? ICONS.chevronLeft : ICONS.chevronRight;
        dom.navCollapseBtn.setAttribute('title', label);
        dom.navCollapseBtn.setAttribute('aria-label', label);
        dom.navCollapseBtn.setAttribute('aria-expanded', effectiveCollapsed ? 'false' : 'true');
      }
      if (dom.navHideBtn) {
        dom.navHideBtn.setAttribute('title', copy.hideNav);
        dom.navHideBtn.setAttribute('aria-label', copy.hideNav);
      }
      const dockFlush = effectiveCollapsed && !hoverExpanded && !dom.navDockAnchor?.onSplitter;
      const appliedRightPx = Math.max(0, baseRightPx - (dockFlush ? 12 : 0));
      if (cap.style) cap.style.right = `${appliedRightPx}px`;
      if (!effectiveCollapsed && !cap.hidden) {
        measureExpandedCapsuleWidth();
      }
      return { collapsed: effectiveCollapsed, hoverExpanded, collapsing: state.navCollapsing, appliedRightPx };
    }

    function syncRootNavObscuredAttr(obscured) {
      const htmlEl = doc?.documentElement;
      if (!htmlEl) return;
      if (obscured) {
        if (htmlEl.getAttribute?.('data-ag-nav-obscured') !== 'true') {
          htmlEl.setAttribute?.('data-ag-nav-obscured', 'true');
        }
      } else if (htmlEl.getAttribute?.('data-ag-nav-obscured') === 'true') {
        htmlEl.removeAttribute?.('data-ag-nav-obscured');
      }
    }

    function isConversationViewObscuredByAncestor(el) {
      let cur = el;
      let guard = 0;
      while (cur && guard < 32) {
        if (cur.hidden === true) return true;
        if (cur.style && (cur.style.display === 'none' || cur.style.visibility === 'hidden')) return true;
        if (cur.inert === true) return true;
        if (typeof cur.getAttribute === 'function') {
          if (cur.getAttribute('data-split-overlaid') === 'true') return true;
          if (cur.getAttribute('inert') !== null) return true;
          if (cur.getAttribute('aria-hidden') === 'true') return true;
        }
        cur = cur.parentElement || cur.parentNode;
        guard += 1;
      }
      return false;
    }

    function resolveActiveConversationView(winObj, winW, winH) {
      if (!doc) return null;
      let allConvViews = typeof doc.querySelectorAll === 'function'
        ? Array.from(doc.querySelectorAll('[data-testid="conversation-view"]'))
        : (typeof doc.querySelector === 'function' ? [doc.querySelector('[data-testid="conversation-view"]')].filter(Boolean) : []);
      if (allConvViews.length === 0 && typeof doc.querySelectorAll === 'function') {
        allConvViews = Array.from(doc.querySelectorAll('[data-testid="chat-pane"]'));
      }
      const connectedViews = allConvViews.filter((el) => el && el.isConnected !== false && !isConversationViewObscuredByAncestor(el));
      if (connectedViews.length === 0) return null;
      const w = winObj || navWindow;
      const vw = Number(winW || w?.innerWidth || doc.documentElement?.clientWidth || 0) || 0;
      const vh = Number(winH || w?.innerHeight || doc.documentElement?.clientHeight || 0) || 0;
      const scored = [];
      for (const el of connectedViews) {
        if (!el || isChatHiddenFlagged(el) || isInsideAuxOrSideContainer(el)) continue;
        const rect = getVisibleLayoutRect(el, w, vw, vh, { minW: 80, minH: 80, rejectPointerEventsNone: false, rejectClosedSidePanel: false });
        if (!rect) continue;
        const focused = typeof el.getAttribute === 'function' && el.getAttribute('data-focused') === 'true';
        scored.push({ el, rect, focused, area: rect.width * rect.height });
      }
      if (scored.length > 0) {
        scored.sort((a, b) => {
          if (a.focused !== b.focused) return a.focused ? -1 : 1;
          return b.area - a.area;
        });
        return scored[0].el;
      }
      return connectedViews.find((el) => !isChatHiddenFlagged(el) && !isInsideAuxOrSideContainer(el) && isElementVisibleForOverlay(el, 80, 80)) || null;
    }

    function recordAncestors(targetSet, el, levels = 8) {
      let cur = el ? (el.parentElement || el.parentNode) : null;
      let depth = 0;
      while (cur && depth < levels) {
        if (cur === doc.body || cur === doc.documentElement) break;
        targetSet.add(cur);
        cur = cur.parentElement || cur.parentNode;
        depth += 1;
      }
    }

    const NAV_REBIND_THROTTLE_MS = 300;
    const NAV_ATTR_BIND_THROTTLE_MS = 250;
    const NAV_CLICK_SETTLE_DEDUPE_MS = 80;
    const NAV_MODIFIER_ONLY_KEYS = new Set(['Control', 'Meta', 'Alt', 'Shift']);
    const NAV_CLIPBOARD_SHORTCUT_KEYS = new Set(['c', 'a', 'v', 'x']);
    const CHAT_PROSE_CLICK_CONTAINER_SEL = [
      '[data-testid="autoscroll-viewport"]',
      '[data-testid="user-message"]',
      '[data-testid="assistant-message"]',
      '[data-testid="agent-response"]',
      '[data-testid="cascade-message"]',
      '[data-testid="conversation-messages"]',
      '[data-testid="chat-messages"]',
      '[data-message-author-role]',
      'pre',
      'code'
    ].join(', ');
    const NAV_INTERACTIVE_CLICK_SEL = [
      'button',
      '[role="button"]',
      '[role="tab"]',
      'a[href]',
      'summary',
      '[aria-expanded]',
      '[aria-controls]',
      '[data-side-panel-open]',
      '[data-aux-pane-open]'
    ].join(', ');

    function isPlainChatProseClickTarget(tgt) {
      const el = tgt && tgt.nodeType === 3 ? tgt.parentElement : tgt;
      if (!el || el.nodeType !== 1) return false;
      if (isEditableTarget(el)) return true;
      if (typeof el.closest !== 'function') return false;
      const proseHost = el.closest(CHAT_PROSE_CLICK_CONTAINER_SEL);
      if (!proseHost) return false;
      const interactive = el.closest(NAV_INTERACTIVE_CLICK_SEL);
      if (!interactive) return true;
      if (interactive === proseHost) return false;
      if (typeof proseHost.contains === 'function' && proseHost.contains(interactive)) {
        return false;
      }
      return true;
    }

    function rebindNavResizeObserverConvTarget(explicitConvEl, rebindOpts) {
      const force = Boolean(rebindOpts && rebindOpts.force);
      const ro = dom.navResizeObserver;
      if (!ro) {
        if (explicitConvEl !== undefined) {
          dom.lastPrimaryConvEl = (explicitConvEl && explicitConvEl.isConnected !== false) ? explicitConvEl : null;
        }
        dom.observedConvEl = null;
        dom.lastNavRebindAt = 0;
        return null;
      }

      const nowMs = nowFn();
      const observedAlive = Boolean(
        dom.observedConvEl
        && dom.observedConvEl.isConnected !== false
        && dom.observedConvEl.hidden !== true
        && dom.navObservedTargets
        && dom.navObservedTargets.has(dom.observedConvEl)
      );

      if (!force && !dom.navTargetsDirty) {
        const withinThrottle = dom.lastNavRebindAt > 0 && (nowMs - dom.lastNavRebindAt) < NAV_REBIND_THROTTLE_MS;
        if (explicitConvEl === undefined && observedAlive && withinThrottle) {
          return dom.observedConvEl;
        }
        if (explicitConvEl !== undefined && explicitConvEl === dom.observedConvEl && withinThrottle) {
          if (!explicitConvEl || observedAlive) {
            return dom.observedConvEl;
          }
        }
      }

      const nextConvEl = explicitConvEl !== undefined ? explicitConvEl : resolveActiveConversationView();
      const connectedConv = (nextConvEl && nextConvEl.isConnected !== false) ? nextConvEl : null;
      dom.lastPrimaryConvEl = connectedConv;

      const nextTargets = new Set();
      const watchedAncestors = new WeakSet();
      if (doc.body) nextTargets.add(doc.body);
      if (connectedConv) {
        nextTargets.add(connectedConv);
        recordAncestors(watchedAncestors, connectedConv, 8);
      }
      if (typeof doc.querySelectorAll === 'function') {
        const layoutNodes = doc.querySelectorAll(LAYOUT_WATCH_SEL);
        for (const node of layoutNodes) {
          if (!node || node.isConnected === false || node === connectedConv) continue;
          const tid = typeof node.getAttribute === 'function' ? node.getAttribute('data-testid') : '';
          if (tid === 'conversation-view' || tid === 'chat-pane') continue;
          nextTargets.add(node);
          recordAncestors(watchedAncestors, node, 8);
          if ((tid === 'aux-pane-split' || tid === 'overview-panel-host') && node.children) {
            for (const slot of Array.from(node.children)) {
              if (slot && slot.nodeType === 1 && slot.isConnected !== false && slot.id !== 'ag-cmdk-nav-root' && slot !== connectedConv) {
                nextTargets.add(slot);
              }
            }
          }
        }
      }
      dom.navWatchedAncestors = watchedAncestors;
      if (!dom.navObservedTargets) {
        dom.navObservedTargets = new Set();
        if (doc.body) dom.navObservedTargets.add(doc.body);
      }
      for (const prevEl of Array.from(dom.navObservedTargets)) {
        if (!prevEl || prevEl.isConnected === false || !nextTargets.has(prevEl)) {
          if (typeof ro.unobserve === 'function') {
            try { ro.unobserve(prevEl); } catch { }
          }
          dom.navObservedTargets.delete(prevEl);
        }
      }
      for (const nextEl of nextTargets) {
        if (!dom.navObservedTargets.has(nextEl)) {
          try {
            ro.observe(nextEl);
            dom.navObservedTargets.add(nextEl);
          } catch { }
        }
      }
      dom.observedConvEl = connectedConv;
      dom.lastNavRebindAt = nowMs;
      dom.navTargetsDirty = false;
      return dom.observedConvEl;
    }

    function normalizeRoutePathCandidate(raw) {
      let str = String(raw == null ? '' : raw).trim();
      if (!str) return '';
      if (str.startsWith('#')) str = str.slice(1).trim();
      if (str.startsWith('!')) str = str.slice(1).trim();
      const qIdx = str.indexOf('?');
      if (qIdx >= 0) str = str.slice(0, qIdx);
      const hIdx = str.indexOf('#');
      if (hIdx >= 0) str = str.slice(0, hIdx);
      if (!str) return '';
      if (!str.startsWith('/')) str = `/${str}`;
      return str;
    }

    function isNonChatBlockingPageOrRoute(winObj) {
      const targetWin = winObj || (doc && doc.defaultView) || navWindow || null;
      try {
        const loc = targetWin && targetWin.location;
        if (loc) {
          const pathCandidate = normalizeRoutePathCandidate(loc.pathname);
          if (pathCandidate && NON_CHAT_ROUTE_RE.test(pathCandidate)) return true;
          const hashCandidate = normalizeRoutePathCandidate(loc.hash);
          if (hashCandidate && NON_CHAT_ROUTE_RE.test(hashCandidate)) return true;
        }
      } catch { }
      if (!doc) return false;
      const winW = Number(targetWin?.innerWidth || doc.documentElement?.clientWidth || 0) || 0;
      const winH = Number(targetWin?.innerHeight || doc.documentElement?.clientHeight || 0) || 0;
      const minCoverW = winW > 0 ? Math.min(360, Math.max(160, Math.round(winW * 0.35))) : 240;
      const minCoverH = winH > 0 ? Math.min(240, Math.max(140, Math.round(winH * 0.35))) : 180;
      const candidates = new Set();
      if (typeof doc.querySelectorAll === 'function') {
        try {
          for (const el of Array.from(doc.querySelectorAll(NON_CHAT_BLOCKING_CONTAINER_SEL) || [])) {
            if (el) candidates.add(el);
          }
        } catch { }
      }
      if (doc.body && candidates.size === 0) {
        const queue = [{ node: doc.body, depth: 0 }];
        let visited = 0;
        while (queue.length > 0 && visited < 48) {
          const item = queue.shift();
          const children = item.node && item.node.children ? item.node.children : [];
          for (let i = 0; i < children.length && visited < 48; i += 1) {
            const ch = children[i];
            if (!isElementLike(ch) || isOwnInjectedUiNode(ch)) continue;
            visited += 1;
            const tid = typeof ch.getAttribute === 'function' ? String(ch.getAttribute('data-testid') || '') : '';
            if (tid && NON_CHAT_BLOCKING_TESTID_RE.test(tid)) {
              candidates.add(ch);
              continue;
            }
            if (item.depth < 3 && ch.children && ch.children.length > 0) {
              queue.push({ node: ch, depth: item.depth + 1 });
            }
          }
        }
      }
      for (const el of candidates) {
        if (!el || isOwnInjectedUiNode(el)) continue;
        if (!isNodePotentiallyVisible(el)) continue;
        const rect = getVisibleLayoutRect(el, targetWin, winW, winH, {
          minW: 80,
          minH: 80,
          rejectPointerEventsNone: false,
          rejectClosedSidePanel: false
        });
        if (rect) {
          if (rect.width >= minCoverW && rect.height >= minCoverH) return true;
          continue;
        }
        if (typeof el.getBoundingClientRect !== 'function' && isElementVisibleForOverlay(el, minCoverW, minCoverH)) {
          return true;
        }
      }
      return false;
    }

    function hasConnectedChatMessageElement(scopeRoot) {
      const target = scopeRoot || doc;
      if (!target) return false;
      if (typeof target.querySelectorAll === 'function') {
        let list = [];
        try {
          list = Array.from(target.querySelectorAll(FALLBACK_CONVERSATION_EVIDENCE_SEL) || []);
        } catch {
          list = [];
        }
        for (let i = 0; i < list.length; i += 1) {
          const node = list[i];
          if (!node || node.isConnected === false) continue;
          if (dom.root && typeof dom.root.contains === 'function' && dom.root.contains(node)) continue;
          if (!isNodePotentiallyVisible(node)) continue;
          return true;
        }
        return false;
      }
      if (typeof target.querySelector === 'function') {
        try {
          const first = target.querySelector(FALLBACK_CONVERSATION_EVIDENCE_SEL);
          if (!first || first.isConnected === false) return false;
          if (dom.root && typeof dom.root.contains === 'function' && dom.root.contains(first)) return false;
          return isNodePotentiallyVisible(first);
        } catch {
          return false;
        }
      }
      return false;
    }

    function hasExternalNonChatHostSurface() {
      if (!doc || !doc.body) return false;
      const bodyChildren = Array.from(doc.body.children || []);
      for (let i = 0; i < bodyChildren.length; i += 1) {
        const ch = bodyChildren[i];
        if (!isElementLike(ch) || isOwnInjectedUiNode(ch)) continue;
        const tag = String(ch.tagName || '').toUpperCase();
        if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'LINK' || tag === 'NOSCRIPT' || tag === 'TEMPLATE') continue;
        if (typeof ch.getAttribute === 'function' && ch.getAttribute('role') === 'dialog' && ch.getAttribute('aria-modal') === 'false') {
          continue;
        }
        if (typeof ch.matches === 'function' && ch.matches(RIGHT_OCCLUDER_SEL)) {
          continue;
        }
        if (!isNodePotentiallyVisible(ch)) continue;
        return true;
      }
      return false;
    }

    function hasFallbackConversationEvidence(winObj) {
      const targetWin = winObj || (doc && doc.defaultView) || navWindow || null;
      const routeInfo = extractSplitPaneRouteInfo(targetWin);
      if (routeInfo && !routeInfo.isFocusedBlank && Boolean(routeInfo.focusedId || routeInfo.fallbackId || routeInfo.parts.length > 0)) {
        return true;
      }
      try {
        const rawSession = getCurrentSession();
        if (typeof rawSession === 'string') {
          const cid = rawSession.trim();
          if (cid && !isBlankSplitSlotToken(cid) && Boolean(normalizeSingleSessionId(cid, targetWin))) {
            return true;
          }
        } else if (rawSession && typeof rawSession === 'object') {
          const cid = String(rawSession.cascadeId || rawSession.sessionId || rawSession.id || '').trim();
          if (cid && !isBlankSplitSlotToken(cid) && Boolean(normalizeSingleSessionId(cid, targetWin))) {
            return true;
          }
        }
      } catch { }
      if (hasConnectedChatMessageElement(doc)) return true;
      const hasWindowLocation = Boolean(targetWin && targetWin.location && typeof targetWin.location.pathname === 'string');
      if (hasWindowLocation || typeof options.getCurrentSession === 'function') return false;
      return !hasExternalNonChatHostSurface();
    }

    function resetNavCollapsingState() {
      clearNavCollapsingTimer();
      state.navCollapsing = false;
      state.navVisuallyExpanded = false;
    }

    function syncNavCapsuleGeometry() {
      const cap = dom.navCapsule;
      if (!cap || !doc) return { visible: false, rightPx: 12, reason: 'unmounted', collapsed: false, autoCollapsed: false, freeGutterPx: null, freeGutterSource: 'none' };

      if (doc.documentElement?.getAttribute?.('data-pane-resizing') === 'true') {
        return { visible: !cap.hidden, rightPx: dom.lastNavRightPx, reason: 'pane-resizing' };
      }

      if (!isNavCapsuleEnabledNow()) {
        resetNavCollapsingState();
        syncRootNavObscuredAttr(false);
        cap.hidden = true;
        cap.setAttribute('data-ag-nav-hidden-reason', 'disabled');
        destroyBookmarkStarGuide();
        return { visible: false, rightPx: 12, reason: 'disabled' };
      }

      if (isStandalonePageVisibleNow()) {
        resetNavCollapsingState();
        if (dom.observedConvEl && dom.observedConvEl.isConnected === false) {
          rebindNavResizeObserverConvTarget(null);
        }
        syncRootNavObscuredAttr(true);
        cap.hidden = true;
        cap.setAttribute('data-ag-nav-hidden-reason', 'standalone');
        destroyBookmarkStarGuide();
        return { visible: false, rightPx: 12, reason: 'standalone', collapsed: isNavCapsuleEffectivelyCollapsed(), autoCollapsed: navCapsuleAutoCollapsed, freeGutterPx: state.navFreeGutterPx, freeGutterSource: state.navFreeGutterSource };
      }

      const hideNonChatView = () => {
        resetNavCollapsingState();
        if (dom.observedConvEl && dom.observedConvEl.isConnected === false) {
          rebindNavResizeObserverConvTarget(null);
        }
        syncRootNavObscuredAttr(true);
        cap.hidden = true;
        cap.setAttribute('data-ag-nav-hidden-reason', 'non-chat-view');
        destroyBookmarkStarGuide();
        return { visible: false, rightPx: 12, reason: 'non-chat-view', collapsed: isNavCapsuleEffectivelyCollapsed(), autoCollapsed: navCapsuleAutoCollapsed, freeGutterPx: null, freeGutterSource: 'none' };
      };

      const winObj = doc.defaultView || navWindow || (typeof rootScope !== 'undefined' ? rootScope : null);
      if (isNonChatBlockingPageOrRoute(winObj)) {
        return hideNonChatView();
      }

      const winW = Number(winObj?.innerWidth || doc.documentElement?.clientWidth || 0) || 0;
      const winH = Number(winObj?.innerHeight || doc.documentElement?.clientHeight || 0) || 0;
      const convView = resolveActiveConversationView(winObj, winW, winH);
      rebindNavResizeObserverConvTarget(convView);

      const fastSession = resolveActiveSession({ fastOnly: true });
      if (fastSession && fastSession.isBlank === true && !hasConnectedChatMessageElement(convView || doc)) {
        return hideNonChatView();
      }

      if (convView && typeof convView.getBoundingClientRect === 'function') {
        const rect = getVisibleLayoutRect(convView, winObj, winW, winH, { minW: 40, minH: 40, rejectPointerEventsNone: false, rejectClosedSidePanel: false }) || convView.getBoundingClientRect();
        if (rect && (rect.width > 0 || rect.height > 0)) {
          if (rect.width < 220 || rect.height < 120) {
            return hideNonChatView();
          }
          const capHeight = 112;
          const capCenterY = winH > 0 ? (winH / 2) : ((rect.top + rect.bottom) / 2);
          const capTop = capCenterY - (capHeight / 2);
          const capBottom = capCenterY + (capHeight / 2);
          const effectiveLeft = Math.max(0, rect.left);
          let effectiveRight = rect.right;
          const ovCandidates = typeof doc.querySelectorAll === 'function'
            ? Array.from(doc.querySelectorAll(RIGHT_OCCLUDER_SEL))
            : [];
          for (const nestedOv of ovCandidates) {
            if (!nestedOv || nestedOv === convView || nestedOv === cap) continue;
            if (typeof nestedOv.contains === 'function' && (nestedOv.contains(convView) || nestedOv.contains(cap))) continue;
            const ovR = getVisibleLayoutRect(nestedOv, winObj, winW, winH, { minW: 40, minH: 40, rejectPointerEventsNone: true });
            if (!ovR || ovR.width <= 60 || ovR.height <= 60) continue;
            if (ovR.bottom <= capTop || ovR.top >= capBottom) continue;
            if (ovR.left > rect.left + 140 && ovR.left < effectiveRight) {
              effectiveRight = ovR.left;
            } else if (ovR.left <= rect.left + 140 && ovR.right >= rect.right - 24 && ovR.width >= rect.width * 0.75) {
              effectiveRight = Math.min(effectiveRight, ovR.left);
            }
          }
          const effectivePaneWidth = Math.max(0, Math.round(effectiveRight - effectiveLeft));
          const baseRightPx = winW > 0 && effectiveRight > 0
            ? Math.max(12, Math.round(winW - effectiveRight + 12))
            : 12;
          if (effectivePaneWidth < 220) {
            resetNavCollapsingState();
            syncRootNavObscuredAttr(true);
            cap.hidden = true;
            cap.setAttribute('data-ag-nav-hidden-reason', 'narrow-pane');
            syncDrawerSafeRightOffset(baseRightPx);
            destroyBookmarkStarGuide();
            return { visible: false, rightPx: baseRightPx, reason: 'narrow-pane', collapsed: isNavCapsuleEffectivelyCollapsed(), autoCollapsed: navCapsuleAutoCollapsed, paneWidth: effectivePaneWidth, freeGutterPx: 0, freeGutterSource: 'none' };
          }

          syncRootNavObscuredAttr(false);
          if (cap.hidden) {
            cap.hidden = false;
            cap.removeAttribute('data-ag-nav-hidden-reason');
          }
          const gutter = measureChatProseFreeGutter(convView, rect, effectiveLeft, effectiveRight, winObj);
          state.navFreeGutterPx = gutter.freeGutterPx;
          state.navFreeGutterSource = gutter.source;
          const isNarrowPane = effectivePaneWidth > 0 && effectivePaneWidth < narrowCollapseWidthPx;
          const isTightGutter = gutter.source === 'prose'
            ? evaluateGutterCollapsedMode(gutter.freeGutterPx)
            : false;
          if (gutter.source !== 'prose') {
            state.navGutterCollapsed = false;
            state.navGutterCollapsedInitialized = false;
          }
          const isAutoTight = isNarrowPane || isTightGutter;
          if (!isAutoTight) navCapsuleNarrowTempExpanded = false;
          navCapsuleAutoCollapsed = isAutoTight;

          const centerY = winH > 0 ? Math.round(winH * 0.5) : 400;
          const onSplitter = effectiveRight > 0 && effectiveRight < winW
            && convView.ownerDocument?.elementsFromPoint?.(Math.round(effectiveRight), centerY)
              ?.some(node => node.matches?.('[role="separator"], [data-panel-resize-handle-id], .cursor-col-resize, .cursor-ew-resize'));
          dom.navDockAnchor = {
            rightEdgeX: effectiveRight > 0 ? effectiveRight : winW,
            centerY,
            onSplitter: Boolean(onSplitter)
          };
          const visual = applyNavCapsuleVisualState(baseRightPx, { isNarrowPane, fromGeometrySync: true });
          if (!bookmarkStarGuideSeen || dom.starGuideEl) syncBookmarkStarGuide();
          return {
            visible: true,
            rightPx: visual.appliedRightPx,
            reason: 'conversation-pane',
            collapsed: visual.collapsed,
            autoCollapsed: navCapsuleAutoCollapsed,
            hoverExpanded: visual.hoverExpanded,
            paneWidth: effectivePaneWidth,
            freeGutterPx: gutter.freeGutterPx,
            freeGutterSource: gutter.source
          };
        }
      }

      const hasHostShellContext = typeof doc.querySelector === 'function'
        && Boolean(doc.querySelector('.agy-sheet, [data-testid="aux-pane-split"], [data-testid="conversation-view"], [data-testid="chat-pane"]'));
      if (hasHostShellContext || !hasFallbackConversationEvidence(winObj)) {
        return hideNonChatView();
      }

      syncRootNavObscuredAttr(false);
      let rightDockW = 0;
      if (typeof doc.querySelectorAll === 'function') {
        const dockCandidates = Array.from(doc.querySelectorAll(RIGHT_OCCLUDER_SEL));
        for (const cand of dockCandidates) {
          if (!cand || cand === cap) continue;
          const r = getVisibleLayoutRect(cand, winObj, winW, winH, { minW: 60, minH: 60, rejectPointerEventsNone: true });
          if (r && r.width > 60 && (winW === 0 || r.width < winW * 0.85)) {
            rightDockW = Math.max(rightDockW, r.width);
          }
        }
      }
      const fallbackPaneWidth = winW > 0 ? Math.max(0, Math.round(winW - rightDockW)) : 0;
      const isNarrowFallback = fallbackPaneWidth > 0 && fallbackPaneWidth < narrowCollapseWidthPx;
      if (!isNarrowFallback) navCapsuleNarrowTempExpanded = false;
      state.navGutterCollapsed = false;
      state.navGutterCollapsedInitialized = false;
      state.navFreeGutterPx = null;
      state.navFreeGutterSource = 'fallback';
      navCapsuleAutoCollapsed = isNarrowFallback;
      const fallbackRight = rightDockW > 0 ? Math.round(rightDockW + 14) : 12;
      dom.navDockAnchor = {
        rightEdgeX: (winW > 0 && rightDockW > 0) ? Math.max(0, winW - rightDockW) : winW,
        centerY: winH > 0 ? Math.round(winH * 0.5) : 400
      };
      cap.hidden = false;
      cap.removeAttribute('data-ag-nav-hidden-reason');
      const visual = applyNavCapsuleVisualState(fallbackRight, { isNarrowPane: isNarrowFallback });
      if (!bookmarkStarGuideSeen || dom.starGuideEl) syncBookmarkStarGuide();
      return {
        visible: true,
        rightPx: visual.appliedRightPx,
        reason: rightDockW > 0 ? 'dock-offset' : 'default',
        collapsed: visual.collapsed,
        autoCollapsed: navCapsuleAutoCollapsed,
        hoverExpanded: visual.hoverExpanded,
        paneWidth: fallbackPaneWidth,
        freeGutterPx: null,
        freeGutterSource: 'fallback'
      };
    }

    function makeEl(tag, className, attrs) {
      if (!doc || typeof doc.createElement !== 'function') return null;
      const el = doc.createElement(tag);
      if (className) el.className = className;
      if (attrs) {
        for (const [key, value] of Object.entries(attrs)) {
          if (value == null) continue;
          if (typeof el.setAttribute === 'function') el.setAttribute(key, String(value));
        }
      }
      return el;
    }

    function buildRootDom() {
      const root = makeEl('div', 'ag-cp-nav-root', { id: 'ag-cmdk-nav-root', 'data-ag-ws-owned': 'true' });
      if (!root) return false;

      const overlay = makeEl('div', 'ag-cp-overlay', { 'data-ag-cp-overlay': '1' });
      overlay.hidden = true;
      const panel = makeEl('div', 'ag-cp-panel', { role: 'dialog', 'aria-modal': 'true', 'aria-label': copy.paletteTitle });

      const header = makeEl('div', 'ag-cp-header');
      const icon = makeEl('span', 'ag-cp-icon');
      icon.innerHTML = ICONS.search;
      const inputEl = makeEl('input', 'ag-cp-input', {
        'data-ag-cp-input': '1',
        type: 'text',
        autocomplete: 'off',
        spellcheck: 'false',
        placeholder: copy.commandPlaceholder,
        'aria-label': copy.paletteTitle
      });
      const modeCommandBtn = makeEl('button', 'ag-cp-mode-btn', { 'data-ag-cp-mode': 'command', type: 'button' });
      modeCommandBtn.textContent = copy.modeCommand;
      const modeSearchBtn = makeEl('button', 'ag-cp-mode-btn', { 'data-ag-cp-mode': 'search', type: 'button' });
      modeSearchBtn.textContent = copy.modeSearch;
      const closeBtn = makeEl('button', 'ag-cp-close', { 'data-ag-cp-action': 'close', type: 'button', 'aria-label': copy.close });
      closeBtn.innerHTML = ICONS.close;
      for (const el of [icon, inputEl, modeCommandBtn, modeSearchBtn, closeBtn]) header.appendChild(el);

      const filtersEl = makeEl('div', 'ag-cp-filters', { 'data-ag-cp-filters': '1' });
      const listEl = makeEl('div', 'ag-cp-list', { 'data-ag-cp-list': '1', role: 'listbox' });
      const footerEl = makeEl('div', 'ag-cp-footer', { 'data-ag-cp-footer': '1' });
      panel.appendChild(header);
      panel.appendChild(filtersEl);
      panel.appendChild(listEl);
      panel.appendChild(footerEl);
      overlay.appendChild(panel);

      const navCapsule = makeEl('div', 'ag-nav-capsule', { 'data-ag-nav-capsule': '1' });
      const navToast = makeEl('div', 'ag-nav-toast', { 'data-ag-nav-toast': '1', role: 'status', 'aria-live': 'polite' });
      if (navToast) navCapsule.appendChild(navToast);
      navCapsule.hidden = true;
      navCapsule.setAttribute('data-ag-nav-hidden-reason', isNavCapsuleEnabledNow() ? 'non-chat-view' : 'disabled');
      const navTrack = makeEl('div', 'ag-nav-capsule-track', { 'data-ag-nav-track': '1' });
      const navControls = makeEl('div', 'ag-nav-capsule-controls', { 'data-ag-nav-controls': '1' });
      const collapseBtn = makeEl('button', 'ag-nav-micro-btn', {
        'data-ag-nav-action': 'toggle-collapse',
        type: 'button',
        title: copy.collapseNav,
        'aria-label': copy.collapseNav,
        'aria-expanded': 'true'
      });
      collapseBtn.innerHTML = ICONS.chevronRight;
      const hideBtn = makeEl('button', 'ag-nav-micro-btn', {
        'data-ag-nav-action': 'hide',
        type: 'button',
        title: copy.hideNav,
        'aria-label': copy.hideNav
      });
      hideBtn.innerHTML = ICONS.closeMini;
      navControls.appendChild(collapseBtn);
      navControls.appendChild(hideBtn);
      navTrack.appendChild(navControls);

      const navBody = makeEl('div', 'ag-nav-capsule-body', { 'data-ag-nav-body': '1' });
      const navDefs = [
        { action: 'prev', icon: ICONS.arrowUp, label: copy.prevQuestion },
        { action: 'next', icon: ICONS.arrowDown, label: copy.nextQuestion },
        { action: 'bookmarks', icon: ICONS.bookmark, label: copy.bookmarks }
      ];
      for (const def of navDefs) {
        const extraAttrs = def.action === 'bookmarks'
          ? { 'aria-expanded': 'false', 'aria-pressed': 'false' }
          : {};
        const btn = makeEl('button', 'ag-nav-btn', {
          'data-ag-nav-action': def.action,
          type: 'button',
          title: def.label,
          'aria-label': def.label,
          ...extraAttrs
        });
        btn.innerHTML = `${def.icon}<span>${escapeHtml(def.label)}</span>`;
        if (def.action === 'bookmarks') dom.navBookmarksBtn = btn;
        navBody.appendChild(btn);
      }
      navTrack.appendChild(navBody);
      navCapsule.appendChild(navTrack);

      const bookmarksPanel = makeEl('div', 'ag-cp-drawer', { 'data-ag-bookmarks-panel': '1' });
      bookmarksPanel.hidden = true;
      const shortcutsPanel = makeEl('div', 'ag-cp-drawer', { 'data-ag-shortcuts-panel': '1' });
      shortcutsPanel.hidden = true;
      const artifactsPanel = makeEl('div', 'ag-cp-drawer', { 'data-ag-artifacts-panel': '1' });
      artifactsPanel.hidden = true;

      root.appendChild(overlay);
      root.appendChild(navCapsule);
      root.appendChild(bookmarksPanel);
      root.appendChild(shortcutsPanel);
      root.appendChild(artifactsPanel);

      const host = doc.body || doc.documentElement;
      if (!host || typeof host.appendChild !== 'function') return false;
      host.appendChild(root);

      dom.root = root;
      dom.overlay = overlay;
      dom.input = inputEl;
      dom.modeCommandBtn = modeCommandBtn;
      dom.modeSearchBtn = modeSearchBtn;
      dom.filtersEl = filtersEl;
      dom.listEl = listEl;
      dom.footerEl = footerEl;
      dom.bookmarksPanel = bookmarksPanel;
      dom.shortcutsPanel = shortcutsPanel;
      dom.artifactsPanel = artifactsPanel;
      dom.navCapsule = navCapsule;
      dom.navTrack = navTrack;
      dom.navBody = navBody;
      dom.navToast = navToast;
      dom.navCollapseBtn = collapseBtn;
      dom.navHideBtn = hideBtn;
      return true;
    }

    function findAttrTarget(startNode, attrNames) {
      let cur = startNode;
      let guard = 0;
      while (cur && guard < 16) {
        if (typeof cur.getAttribute === 'function') {
          for (const name of attrNames) {
            const val = cur.getAttribute(name);
            if (val != null) return { node: cur, attr: name, value: val };
          }
        }
        cur = cur.parentNode;
        guard += 1;
      }
      return null;
    }

    function handleStarAction(btn, event) {
      if (controllerDisposed || !isNavCapsuleEnabledNow() || !btn || typeof btn.getAttribute !== 'function') return false;
      if (event && typeof event === 'object') {
        if (handledStarEvents.has(event)) return true;
        handledStarEvents.add(event);
        safePrevent(event);
      }
      if (isInsideComposerNode(btn)) return false;
      const hostNode = findHostMessageNodeForStar(btn);
      if (hostNode && isInsideComposerNode(hostNode)) return false;
      const routeInfo = extractSplitPaneRouteInfo(navWindow);
      const views = listVisibleConversationViews();
      const activeSession = resolveActiveSession();
      const activeCid = normalizeBookmarkCascadeId(activeSession && activeSession.cascadeId);
      if (hostNode && activeCid && isNodeStaleUnmountedFromOtherSession(hostNode, activeCid, views, routeInfo)) {
        return false;
      }
      const ctx = { routeInfo, views, activeSession };
      if (hostNode) syncStarButtonWithHostNode(btn, hostNode, ctx);
      const cascadeId = resolveCascadeIdForNode(btn, hostNode, ctx);
      if (!cascadeId) return false;
      const stepRaw = btn.getAttribute('data-ag-step-index');
      const hostStepRaw = hostNode && typeof hostNode.getAttribute === 'function' ? hostNode.getAttribute('data-ag-step-index') : null;
      const turnRaw = btn.getAttribute('data-ag-turn-index');
      const hostTurnRaw = hostNode && typeof hostNode.getAttribute === 'function' ? hostNode.getAttribute('data-ag-turn-index') : null;
      const role = btn.getAttribute('data-ag-role')
        || (hostNode && typeof hostNode.getAttribute === 'function' ? hostNode.getAttribute('data-ag-message-role') : '')
        || 'user';
      const preview = extractMessagePreviewFromNode(hostNode);
      const res = toggleBookmarkAt({
        cascadeId,
        stepIndex: (stepRaw != null && stepRaw !== '') ? stepRaw : hostStepRaw,
        turnIndex: (turnRaw != null && turnRaw !== '') ? turnRaw : hostTurnRaw,
        role,
        preview
      });
      if (!res || !res.ok) {
        markBookmarkStarGuideSeen({ persistBackend: true });
      }
      return true;
    }

    function bindStarButtonClick(btn) {
      if (!btn || boundStarButtons.has(btn) || typeof btn.addEventListener !== 'function') return;
      boundStarButtons.add(btn);
      btn.addEventListener('click', (event) => {
        handleStarAction(btn, event);
      });
    }

    function onRootClick(event) {
      const target = event && event.target;
      if (!target) return;
      const hit = findAttrTarget(target, [
        'data-ag-cp-action',
        'data-ag-cp-mode',
        'data-ag-tag-pill',
        'data-ag-time-range',
        'data-ag-result-index',
        'data-ag-item-index',
        'data-ag-nav-action',
        'data-ag-bookmark-add-current',
        'data-ag-bookmark-jump',
        'data-ag-bookmark-remove',
        'data-ag-shortcut-record',
        'data-ag-shortcut-reset',
        'data-ag-shortcut-reset-all',
        'data-ag-artifact-copy',
        'data-ag-artifact-save',
        'data-ag-artifact-editor',
        'data-ag-panel-close',
        'data-ag-star-action',
        'data-ag-star-guide-dismiss'
      ]);
      if (!hit) return;
      const { node, attr, value } = hit;
      if (attr === 'data-ag-cp-action' && value === 'close') {
        closePalette();
        return;
      }
      if (attr === 'data-ag-cp-mode') {
        setPaletteMode(value);
        focusPaletteInput();
        return;
      }
      if (attr === 'data-ag-tag-pill') {
        toggleTagFilter(value);
        return;
      }
      if (attr === 'data-ag-time-range') {
        setTimeRangeFilter(value);
        return;
      }
      if (attr === 'data-ag-result-index') {
        const idx = Number(value);
        if (Number.isFinite(idx)) selectSearchResult(state.searchResults[idx], null);
        return;
      }
      if (attr === 'data-ag-item-index') {
        const idx = Number(value);
        if (Number.isFinite(idx)) selectPaletteItem(idx);
        return;
      }
      if (attr === 'data-ag-nav-action') {
        if (value === 'prev') jumpToQuestion('prev');
        else if (value === 'next') jumpToQuestion('next');
        else if (value === 'bookmarks') {
          if (state.bookmarksPanelOpen) closeBookmarksPanel();
          else openBookmarksPanel();
        }
        else if (value === 'toggle-collapse') toggleNavCapsuleCollapsed();
        else if (value === 'hide') setNavCapsuleEnabled(false, { source: 'capsule-close' });
        return;
      }
      if (attr === 'data-ag-bookmark-add-current') {
        toggleBookmarkAt({});
        return;
      }
      if (attr === 'data-ag-bookmark-jump') {
        jumpToBookmark(value);
        return;
      }
      if (attr === 'data-ag-bookmark-remove') {
        removeBookmark(value);
        return;
      }
      if (attr === 'data-ag-shortcut-record') {
        beginShortcutRecording(value);
        return;
      }
      if (attr === 'data-ag-shortcut-reset') {
        resetShortcuts(value);
        return;
      }
      if (attr === 'data-ag-shortcut-reset-all') {
        resetShortcuts(null);
        return;
      }
      if (attr === 'data-ag-panel-close') {
        if (value === 'shortcuts') closeShortcutPanel();
        else if (value === 'artifacts') closeArtifactsPanel();
        else closeBookmarksPanel();
        return;
      }
      if (attr === 'data-ag-artifact-copy') {
        const parts = String(value || '').split(':');
        try {
          void Promise.resolve(copyArtifact(parts[0], parts[1], parts[2])).catch(() => {});
        } catch { }
        return;
      }
      if (attr === 'data-ag-artifact-save') {
        const parts = String(value || '').split(':');
        const idx = Number(parts[1]);
        const block = Number.isInteger(idx) ? state.artifacts.codeBlocks[idx] : null;
        if (block) {
          try {
            void Promise.resolve(api.saveCodeBlock({ code: block.code, language: block.language })).catch(() => {});
          } catch { }
        }
        return;
      }
      if (attr === 'data-ag-artifact-editor') {
        const parts = String(value || '').split(':');
        const idx = Number(parts[1]);
        const block = Number.isInteger(idx) ? state.artifacts.codeBlocks[idx] : null;
        if (block) {
          try {
            void Promise.resolve(api.openCodeBlockWithEditor({ code: block.code, language: block.language })).catch(() => {});
          } catch { }
        }
        return;
      }
      if (attr === 'data-ag-star-guide-dismiss') {
        markBookmarkStarGuideSeen({ persistBackend: true });
        return;
      }
      if (attr === 'data-ag-star-action') {
        handleStarAction(node, event);
      }
    }

    function onRootInput(event) {
      const target = event && event.target;
      if (!target || typeof target.getAttribute !== 'function') return;
      if (target.getAttribute('data-ag-cp-input') == null) return;
      setPaletteInput(target.value);
    }

    function onRootChange(event) {
      const target = event && event.target;
      if (!target || typeof target.getAttribute !== 'function') return;
      if (target.getAttribute('data-ag-cp-project') == null) return;
      setProjectFilter(target.value);
    }

    function resolveSessionRouteKey() {
      const loc = navWindow && navWindow.location;
      const pathStr = loc ? String(loc.pathname || '') : '';
      const searchStr = loc ? String(loc.search || '') : '';
      const hashStr = loc ? String(loc.hash || '') : '';
      const session = resolveActiveSession({ fastOnly: true });
      const cid = String(session.cascadeId || '').trim();
      if (cid) {
        return searchStr ? `${cid}|${searchStr}` : cid;
      }
      if (loc) return `${pathStr}${searchStr}${hashStr}`;
      return '';
    }

    function isPluginOwnedOrIgnoredElement(el) {
      if (!isElementLike(el)) return true;
      const id = el.id ? String(el.id) : '';
      if (id === 'ag-cmdk-nav-root' || id === 'ag-context-meter' || id === 'ag-meter-root') return true;
      if (typeof el.getAttribute === 'function') {
        if (el.getAttribute('data-ag-ws-owned') === 'true') return true;
        if (el.getAttribute('data-ag-cb-bar') === 'true') return true;
        if (el.getAttribute('data-ag-cb-ignore') === 'true') return true;
        if (el.getAttribute('data-ag-command-palette-ignore') === 'true') return true;
      }
      if (hasClassToken(el, 'ag-msg-star') || hasClassToken(el, 'ag-cb-bar')) return true;
      return false;
    }

    function isOverlayRelatedNodeQuick(node) {
      if (!isElementLike(node)) return false;
      if (dom.root && typeof dom.root.contains === 'function' && dom.root.contains(node)) return false;
      const id = node.id ? String(node.id) : '';
      if (id === 'ag-context-meter' || id === 'ag-ws-pinned-aux-dock' || (id && OVERLAY_PAGE_ID_SET.has(id))) return true;
      if (hasClassToken(node, 'settings-modal-container') || hasClassToken(node, 'animate-overview-panel') || hasClassToken(node, 'agy-sheet')) return true;
      if (typeof node.getAttribute === 'function') {
        if (node.getAttribute('aria-modal') === 'true') return true;
        if (node.getAttribute('data-ag-cm-host-open') === 'true') return true;
        if (node.getAttribute('data-side-panel-open') != null || node.getAttribute('data-aux-pane-open') != null) return true;
        if (node.getAttribute('data-ag-cs-overview-shell') === '1') return true;
        if (node.getAttribute('data-side-panel-maximized') === 'true') return true;
        if (node.getAttribute('data-split-overlaid') === 'true') return true;
        if (node.getAttribute('data-ag-has-overlaid') === 'true') return true;
        const testId = node.getAttribute('data-testid');
        if (
          testId === 'settings-sidebar'
          || testId === 'conversation-view'
          || testId === 'overview-panel'
          || testId === 'overview-panel-host'
          || testId === 'aux-pane-split'
          || testId === 'sidecar-iframe-slot'
          || testId === 'mcp-app-frame-slot'
          || (testId && NON_CHAT_BLOCKING_TESTID_RE.test(testId))
        ) {
          return true;
        }
      }
      return false;
    }

    function isNestedNativeUserNode(node) {
      if (!isElementLike(node) || typeof node.getAttribute !== 'function') return false;
      const tid = node.getAttribute('data-testid');
      if (tid !== 'user-message' && tid !== 'user-input-step') return false;
      const parent = node.parentElement || node.parentNode;
      if (!parent || typeof parent.closest !== 'function') return false;
      return Boolean(parent.closest('[data-testid="user-message"], [data-testid="user-input-step"]'));
    }

    function isStarCandidateElement(node, composerContainers) {
      if (!isElementLike(node) || typeof node.getAttribute !== 'function') return false;
      const hasStarAttr = node.getAttribute('data-ag-message-role') != null
        || node.getAttribute('data-ag-step-index') != null
        || node.getAttribute('data-message-author-role') === 'user'
        || (() => {
          const tid = node.getAttribute('data-testid');
          return tid === 'user-message' || tid === 'user-input-step';
        })();
      if (!hasStarAttr) return false;
      if (hasClassToken(node, 'ag-msg-star')) return false;
      if (node.getAttribute('data-ag-star-action') != null) return false;
      if (node.getAttribute(STAR_ATTACHED_ATTR) === 'true' && typeof node.querySelector === 'function' && node.querySelector('.ag-msg-star')) {
        return false;
      }
      if (isNestedNativeUserNode(node)) return false;
      if (isInsideComposerNode(node, composerContainers)) return false;
      if (isNonMessageChromeNode(node)) return false;
      return true;
    }

    function isUserQuestionDomNode(node) {
      if (!node || typeof node.getAttribute !== 'function') return false;
      const role = node.getAttribute('data-ag-message-role') || node.getAttribute('data-message-author-role');
      if (role === 'user' || role === 'USER_INPUT') return true;
      const tid = node.getAttribute('data-testid');
      return tid === 'user-message' || tid === 'user-input-step';
    }

    function attachStarToMessageNode(node, fallbackCountersByView, composerContainers, attachOpts) {
      if (!doc || controllerDisposed || !isStarCandidateElement(node, composerContainers)) return false;
      if (typeof node.closest === 'function' && node.closest('.ag-msg-star')) return false;
      const existingBtn = typeof node.querySelector === 'function' ? node.querySelector('.ag-msg-star') : null;
      if (existingBtn) {
        bindStarButtonClick(existingBtn);
        mountedStars.add(existingBtn);
        node.setAttribute(STAR_ATTACHED_ATTR, 'true');
        syncStarButtonWithHostNode(existingBtn, node);
        return false;
      }
      const tid = node.getAttribute('data-testid');
      const authorRole = node.getAttribute('data-message-author-role');
      const isNativeUserNode = tid === 'user-message' || tid === 'user-input-step' || authorRole === 'user';
      const isAutoStep = node.getAttribute('data-ag-star-auto-step') === 'true';
      const isFiberDerivedStep = node.getAttribute('data-ag-star-fiber-step') === 'true';
      const viewKey = findAncestorConversationView(node) || doc;
      const counterMap = (fallbackCountersByView instanceof Map) ? fallbackCountersByView : incQueue.fallbackStarStepByView;
      let stepRaw = node.getAttribute('data-ag-step-index');
      let usedAutoFallback = isAutoStep;
      if ((isAutoStep || isFiberDerivedStep) && isNativeUserNode) {
        const liveFiberStep = extractStepIndexFromFiber(node);
        if (liveFiberStep != null) {
          stepRaw = String(liveFiberStep);
          usedAutoFallback = false;
          try {
            node.setAttribute('data-ag-step-index', stepRaw);
            node.setAttribute('data-ag-star-fiber-step', 'true');
            if (typeof node.removeAttribute === 'function') node.removeAttribute('data-ag-star-auto-step');
          } catch { }
        }
      }
      if (stepRaw == null || stepRaw === '') {
        const nativeStepAttr = node.getAttribute('data-step-index');
        if (nativeStepAttr != null && nativeStepAttr !== '' && Number.isFinite(Number(nativeStepAttr))) {
          stepRaw = String(Math.trunc(Number(nativeStepAttr)));
          usedAutoFallback = false;
          try {
            node.setAttribute('data-ag-step-index', stepRaw);
            if (typeof node.removeAttribute === 'function') {
              node.removeAttribute('data-ag-star-auto-step');
              node.removeAttribute('data-ag-star-fiber-step');
            }
          } catch { }
        }
      }
      if ((stepRaw == null || stepRaw === '') && isNativeUserNode) {
        const fiberStep = extractStepIndexFromFiber(node);
        if (fiberStep != null) {
          stepRaw = String(fiberStep);
          usedAutoFallback = false;
          try {
            node.setAttribute('data-ag-step-index', stepRaw);
            node.setAttribute('data-ag-star-fiber-step', 'true');
            if (typeof node.removeAttribute === 'function') node.removeAttribute('data-ag-star-auto-step');
          } catch { }
        } else {
          const nextIdx = counterMap.get(viewKey) || 0;
          stepRaw = String(nextIdx);
          counterMap.set(viewKey, nextIdx + 1);
          usedAutoFallback = true;
          try {
            node.setAttribute('data-ag-step-index', stepRaw);
            node.setAttribute('data-ag-star-auto-step', 'true');
          } catch { }
        }
      }
      if (stepRaw == null || stepRaw === '') return false;
      const stepIndex = Number(stepRaw);
      if (!Number.isFinite(stepIndex)) return false;
      const truncStep = Math.trunc(stepIndex);
      const curNext = counterMap.get(viewKey) || 0;
      if (truncStep >= curNext) counterMap.set(viewKey, truncStep + 1);
      const explicitCascadeId = normalizeBookmarkCascadeId(node.getAttribute('data-ag-cascade-id') || '');
      const resolvedCascadeId = resolveCascadeIdForNode(null, node) || explicitCascadeId;
      const turnRaw = node.getAttribute('data-ag-turn-index');
      const turnIdx = turnRaw != null && turnRaw !== '' && Number.isFinite(Number(turnRaw)) ? Math.trunc(Number(turnRaw)) : null;
      const isActive = isBookmarkMatchedForNode(resolvedCascadeId, truncStep, turnIdx, node);
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = `ag-msg-star${isActive ? ' is-active' : ''}`;
      btn.setAttribute('data-ag-star-action', 'toggle');
      if (explicitCascadeId && (!resolvedCascadeId || resolvedCascadeId === explicitCascadeId)) {
        btn.setAttribute('data-ag-cascade-id', explicitCascadeId);
        btn.setAttribute('data-ag-explicit-cascade-id', 'true');
      }
      btn.setAttribute('data-ag-step-index', String(truncStep));
      btn.setAttribute('data-ag-role', node.getAttribute('data-ag-message-role') || authorRole || 'user');
      if (turnRaw != null && turnRaw !== '') btn.setAttribute('data-ag-turn-index', turnRaw);
      btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
      const tip = isActive ? copy.removeBookmark : copy.bookmarkThis;
      btn.setAttribute('title', tip);
      btn.setAttribute('aria-label', tip);
      btn.innerHTML = isActive ? ICONS.starFilled : ICONS.star;
      bindStarButtonClick(btn);
      node.appendChild(btn);
      node.setAttribute(STAR_ATTACHED_ATTR, 'true');
      if (resolvedCascadeId && typeof node.setAttribute === 'function') {
        try {
          const prevBoundCid = normalizeBookmarkCascadeId(node.getAttribute('data-ag-bound-cid') || '');
          const prevBoundSig = node.getAttribute('data-ag-bound-sig');
          const liveSig = computeMessageNodeContentSignature(node);
          if (!prevBoundCid || prevBoundCid === resolvedCascadeId || prevBoundSig !== liveSig || readHostNativeSingleSessionId(findAncestorConversationView(node)) === resolvedCascadeId) {
            node.setAttribute('data-ag-bound-cid', resolvedCascadeId);
            node.setAttribute('data-ag-bound-sig', liveSig);
          }
        } catch { }
      }
      mountedStars.add(btn);
      if (!bookmarkStarGuideSeen && !(attachOpts && attachOpts.deferGuideSync)) syncBookmarkStarGuide();
      return true;
    }

    function cancelEnhanceRaf() {
      if (dom.enhanceRaf == null) return;
      try { cancelRafFn(dom.enhanceRaf); } catch { }
      dom.enhanceRaf = null;
    }

    function resetIncrementalWorkQueue() {
      const hadPending = incQueue.walkStack.length > 0
        || incQueue.preHead < incQueue.preList.length
        || incQueue.starHead < incQueue.starList.length;
      incQueue.walkStack.length = 0;
      incQueue.walkVisited.clear();
      incQueue.preList.length = 0;
      incQueue.preHead = 0;
      incQueue.preSet.clear();
      incQueue.starList.length = 0;
      incQueue.starHead = 0;
      incQueue.starSet.clear();
      incQueue.fallbackStarStepByView.clear();
      cancelEnhanceRaf();
      clearNavIncTypingDeferTimer();
      dom.navPendingIncrementalWhileHidden = false;
      if (questionCountThrottleTimer != null && clearTimer) {
        try { clearTimer(questionCountThrottleTimer); } catch { }
        questionCountThrottleTimer = null;
      }
      questionCountDirty = false;
      if (hadPending) incQueue.queueClearedCount += 1;
      return hadPending;
    }

    function hasPendingIncrementalWork() {
      return incQueue.walkStack.length > 0
        || incQueue.preHead < incQueue.preList.length
        || incQueue.starHead < incQueue.starList.length;
    }

    function checkSessionRouteChange(explicitNextKey, opts = {}) {
      const nextKey = explicitNextKey !== undefined ? String(explicitNextKey || '') : resolveSessionRouteKey();
      if (nextKey !== incQueue.sessionRouteKey) {
        incQueue.sessionRouteKey = nextKey;
        starGuideDismissedSessionKey = '';
        dom.navTargetsDirty = true;
        dom.lastNavRebindAt = 0;
        dom.lastNavAttrBindAt = 0;
        destroyBookmarkStarGuide();
        resetIncrementalWorkQueue();
        rebindNavResizeObserverConvTarget(undefined, { force: true });
        scheduleQuestionCountRefresh();
        if (!opts || opts.skipStarRefresh !== true) {
          try { refreshStarStates({ scanDom: true, routeChanged: true }); } catch { }
        }
        if (state.bookmarksPanelOpen) renderDrawers();
        return true;
      }
      return false;
    }

    function enqueuePreForMount(pre, force = false) {
      if (!isPreElement(pre) || !codeEnhancer.isEnabled() || isExcludedCodeBlockNode(pre)) return false;
      if (!force && pre.getAttribute?.(ENHANCED_PRE_ATTR) === 'true') return false;
      if (incQueue.preSet.has(pre)) return false;
      incQueue.preSet.add(pre);
      incQueue.preList.push(pre);
      return true;
    }

    function findEnclosingPreElement(node) {
      let cur = isElementLike(node) ? node : (node && node.parentNode);
      let guard = 0;
      while (cur && isElementLike(cur) && guard < 18) {
        if (isPreElement(cur)) return cur;
        cur = cur.parentNode;
        guard += 1;
      }
      return null;
    }

    function enqueueSingleElement(node) {
      if (!isElementLike(node) || isPluginOwnedOrIgnoredElement(node) || isOwnCodeActionElement(node)) return false;
      let queued = false;
      if (isPreElement(node)) {
        return enqueuePreForMount(node, false);
      }
      if (isNavCapsuleEnabledNow() && isStarCandidateElement(node) && !incQueue.starSet.has(node)) {
        incQueue.starSet.add(node);
        incQueue.starList.push(node);
        queued = true;
      }
      const children = node.children;
      if (children && children.length > 0 && !incQueue.walkVisited.has(node)) {
        incQueue.walkVisited.add(node);
        incQueue.walkStack.push(node);
        queued = true;
      }
      return queued;
    }

    function enqueueAddedNodes(nodes) {
      if (!nodes) return 0;
      let count = 0;
      for (let i = 0; i < nodes.length; i += 1) {
        if (enqueueSingleElement(nodes[i])) count += 1;
      }
      if (count > 0) scheduleIncrementalDrain();
      return count;
    }

    function drainIncrementalWorkSlice(budgetMs = frameBudgetMs) {
      const limit = Number.isFinite(Number(budgetMs)) ? Math.max(0.5, Number(budgetMs)) : frameBudgetMs;
      const startTs = perfNowFn();
      if (checkSessionRouteChange()) {
        return { done: true, clearedOnRouteChange: true, elapsedMs: perfNowFn() - startTs };
      }

      let steps = 0;
      let sawQuestionNode = false;
      const withinBudget = () => (perfNowFn() - startTs) < limit;

      while (incQueue.walkStack.length > 0) {
        const container = incQueue.walkStack.pop();
        if (!container || container.isConnected === false || isPluginOwnedOrIgnoredElement(container)) continue;
        const children = container.children;
        if (children && children.length > 0) {
          for (let i = 0; i < children.length; i += 1) {
            const child = children[i];
            if (!isElementLike(child) || isPluginOwnedOrIgnoredElement(child)) continue;
            if (isPreElement(child)) {
              enqueuePreForMount(child, false);
              continue;
            }
            if (isNavCapsuleEnabledNow() && isStarCandidateElement(child) && !incQueue.starSet.has(child)) {
              incQueue.starSet.add(child);
              incQueue.starList.push(child);
            }
          }
          for (let i = children.length - 1; i >= 0; i -= 1) {
            const child = children[i];
            if (!isElementLike(child) || isPluginOwnedOrIgnoredElement(child) || isPreElement(child)) continue;
            if (child.children && child.children.length > 0 && !incQueue.walkVisited.has(child)) {
              incQueue.walkVisited.add(child);
              incQueue.walkStack.push(child);
            }
          }
        }
        steps += 1;
        if ((steps & 15) === 0 && !withinBudget()) break;
      }

      while (incQueue.preHead < incQueue.preList.length) {
        if (!withinBudget() && steps > 0) break;
        const pre = incQueue.preList[incQueue.preHead];
        incQueue.preList[incQueue.preHead] = null;
        incQueue.preHead += 1;
        if (pre) {
          incQueue.preSet.delete(pre);
          if (pre.isConnected !== false && codeEnhancer.mountPre(pre)) {
            incQueue.processedPres += 1;
          }
        }
        steps += 1;
        if ((steps & 3) === 0 && !withinBudget()) break;
      }

      let attachedAnyStarInSlice = false;
      let sliceComposerContainers;
      const getSliceComposerContainers = () => {
        if (sliceComposerContainers !== undefined) return sliceComposerContainers;
        const scopeRoot = (dom.lastPrimaryConvEl && dom.lastPrimaryConvEl.isConnected !== false)
          ? dom.lastPrimaryConvEl
          : (doc && doc.body ? doc.body : null);
        sliceComposerContainers = scopeRoot ? collectComposerContainers(scopeRoot) : null;
        return sliceComposerContainers;
      };
      while (incQueue.starHead < incQueue.starList.length) {
        if (!withinBudget() && steps > 0) break;
        const msgNode = incQueue.starList[incQueue.starHead];
        incQueue.starList[incQueue.starHead] = null;
        incQueue.starHead += 1;
        if (msgNode) {
          incQueue.starSet.delete(msgNode);
          if (msgNode.isConnected !== false) {
            if (isNavCapsuleEnabledNow() && attachStarToMessageNode(msgNode, null, getSliceComposerContainers(), { deferGuideSync: true })) {
              incQueue.processedStars += 1;
              attachedAnyStarInSlice = true;
            }
            if (isUserQuestionDomNode(msgNode)) sawQuestionNode = true;
          }
        }
        steps += 1;
        if ((steps & 3) === 0 && !withinBudget()) break;
      }
      if (attachedAnyStarInSlice && !bookmarkStarGuideSeen) {
        syncBookmarkStarGuide();
      }

      if (incQueue.preHead >= incQueue.preList.length && incQueue.preList.length > 0) {
        incQueue.preList.length = 0;
        incQueue.preHead = 0;
      }
      if (incQueue.starHead >= incQueue.starList.length && incQueue.starList.length > 0) {
        incQueue.starList.length = 0;
        incQueue.starHead = 0;
      }
      if (incQueue.walkStack.length === 0 && incQueue.walkVisited.size > 0) {
        incQueue.walkVisited.clear();
      }
      if (sawQuestionNode) scheduleQuestionCountRefresh();

      const elapsedMs = perfNowFn() - startTs;
      incQueue.framesUsed += 1;
      incQueue.lastFrameDurationMs = elapsedMs;
      if (elapsedMs > incQueue.maxFrameDurationMs) incQueue.maxFrameDurationMs = elapsedMs;

      const done = !hasPendingIncrementalWork();
      return { done, elapsedMs, pendingCount: incQueue.walkStack.length + (incQueue.preList.length - incQueue.preHead) + (incQueue.starList.length - incQueue.starHead) };
    }

    function scheduleIncrementalDrain() {
      if (controllerDisposed || !hasPendingIncrementalWork()) return;
      if (isNavWindowMinimizedOrHidden()) {
        dom.navPendingIncrementalWhileHidden = true;
        cancelEnhanceRaf();
        clearNavIncTypingDeferTimer();
        return;
      }
      const typingWaitMs = getTypingBurstRemainingMs();
      if (typingWaitMs > 0 && setTimer) {
        if (dom.navIncTypingDeferTimer != null) return;
        const tid = setTimer(() => {
          dom.navIncTypingDeferTimer = null;
          if (!controllerDisposed) scheduleIncrementalDrain();
        }, typingWaitMs);
        if (tid && typeof tid.unref === 'function') tid.unref();
        dom.navIncTypingDeferTimer = tid;
        return;
      }
      if (dom.enhanceRaf != null) return;
      dom.enhanceRaf = requestRafFn(() => {
        dom.enhanceRaf = null;
        if (controllerDisposed) return;
        if (isNavWindowMinimizedOrHidden()) {
          dom.navPendingIncrementalWhileHidden = true;
          return;
        }
        if (getTypingBurstRemainingMs() > 0 && setTimer) {
          scheduleIncrementalDrain();
          return;
        }
        const res = drainIncrementalWorkSlice(frameBudgetMs);
        if (!res.done) scheduleIncrementalDrain();
      });
    }

    function flushIncrementalQueue(maxSlices = 10000) {
      let slices = 0;
      cancelEnhanceRaf();
      clearNavIncTypingDeferTimer();
      dom.navPendingIncrementalWhileHidden = false;
      while (hasPendingIncrementalWork() && slices < maxSlices) {
        const res = drainIncrementalWorkSlice(frameBudgetMs);
        slices += 1;
        if (res.done || res.clearedOnRouteChange) break;
      }
      return { slices, done: !hasPendingIncrementalWork(), stats: getPerfStats() };
    }

    function getPerfStats() {
      return {
        framesUsed: incQueue.framesUsed,
        processedPres: incQueue.processedPres,
        processedStars: incQueue.processedStars,
        lastFrameDurationMs: incQueue.lastFrameDurationMs,
        maxFrameDurationMs: incQueue.maxFrameDurationMs,
        queueClearedCount: incQueue.queueClearedCount,
        observerBatches: incQueue.observerBatches,
        questionCountRefreshCount: incQueue.questionCountRefreshCount,
        pendingWorkCount: incQueue.walkStack.length
          + Math.max(0, incQueue.preList.length - incQueue.preHead)
          + Math.max(0, incQueue.starList.length - incQueue.starHead),
        hasActiveRaf: dom.enhanceRaf != null || dom.navGeoRaf != null
      };
    }

    function isLayoutRelevantElement(node) {
      if (!node || node.nodeType !== 1) return false;
      if (node.id === 'ag-cmdk-nav-root') return false;
      if (typeof node.closest === 'function' && node.closest('#ag-cmdk-nav-root')) return false;
      if (dom.navWatchedAncestors && dom.navWatchedAncestors.has(node)) return true;
      if (typeof node.matches === 'function' && node.matches(LAYOUT_WATCH_SEL)) return true;
      const parent = node.parentElement || node.parentNode;
      if (parent && typeof parent.matches === 'function' && parent.matches(LAYOUT_DIRECT_CHILD_HOST_SEL)) {
        return true;
      }
      return false;
    }

    function bindNavLayoutAttrTargets(force = false) {
      const obs = dom.navAttrObserver;
      if (!obs || !doc) return;
      const nowMs = nowFn();
      if (!force && !dom.navTargetsDirty && dom.lastNavAttrBindAt > 0 && (nowMs - dom.lastNavAttrBindAt) < NAV_ATTR_BIND_THROTTLE_MS) {
        return;
      }
      dom.lastNavAttrBindAt = nowMs;
      if (!dom.observedAttrTargets) dom.observedAttrTargets = new WeakSet();
      const observeOnce = (el, attributeFilter) => {
        if (!el || el.isConnected === false || dom.observedAttrTargets.has(el)) return;
        try {
          obs.observe(el, { attributes: true, attributeFilter });
          dom.observedAttrTargets.add(el);
        } catch { }
      };
      if (doc.documentElement) {
        observeOnce(doc.documentElement, ['data-pane-resizing', 'data-om-fullpage-active', 'data-ag-cm-host-open', 'data-ag-cm-aux-tab-active']);
      }
      if (typeof doc.querySelectorAll === 'function') {
        for (const sheet of Array.from(doc.querySelectorAll('.agy-sheet') || [])) {
          observeOnce(sheet, ['data-side-panel-maximized', 'data-ag-cm-aux-tab-active']);
        }
        for (const splitEl of Array.from(doc.querySelectorAll('[data-testid="aux-pane-split"]') || [])) {
          observeOnce(splitEl, ['data-ag-has-overlaid', 'data-split-overlaid', 'data-side-panel-maximized']);
          for (const slot of Array.from(splitEl.children || [])) {
            observeOnce(slot, ['data-split-overlaid', 'inert', 'aria-hidden']);
          }
        }
        for (const slotEl of Array.from(doc.querySelectorAll('[data-testid="sidecar-iframe-slot"], [data-testid="mcp-app-frame-slot"]') || [])) {
          observeOnce(slotEl, ['data-visible', 'hidden', 'style']);
        }
      }
      if (typeof doc.getElementById === 'function') {
        const meterEl = doc.getElementById('ag-context-meter');
        if (meterEl) observeOnce(meterEl, ['data-dock', 'hidden', 'style']);
      }
      bindNavThemeAttrTargets();
    }

    function bindNavThemeAttrTargets() {
      const obs = dom.navThemeObserver;
      if (!obs || !doc) return;
      if (!dom.observedThemeTargets) dom.observedThemeTargets = new WeakSet();
      const observeThemeOnce = (el, attributeFilter) => {
        if (!el || el.isConnected === false || dom.observedThemeTargets.has(el)) return;
        try {
          obs.observe(el, { attributes: true, attributeFilter });
          dom.observedThemeTargets.add(el);
        } catch { }
      };
      const rootThemeAttrs = ['class', 'data-theme', 'data-panel-tone', 'data-agy-theme', 'data-om-session-tabs-tone', 'style'];
      if (doc.documentElement) observeThemeOnce(doc.documentElement, rootThemeAttrs);
      if (doc.body) observeThemeOnce(doc.body, rootThemeAttrs);
      if (typeof doc.getElementById === 'function') {
        const meterEl = doc.getElementById('ag-context-meter');
        if (meterEl) observeThemeOnce(meterEl, ['data-panel-tone', 'data-theme', 'style']);
      }
    }

    function scheduleNavGeo(opts = {}) {
      if (controllerDisposed) return;
      if (doc?.documentElement?.getAttribute?.('data-pane-resizing') === 'true') {
        dom.navTargetsDirty = true;
        return;
      }
      if (!isNavCapsuleEnabledNow()) return;
      if (isNavWindowMinimizedOrHidden()) {
        dom.navPendingGeoWhileHidden = true;
        if (opts && opts.settle) dom.navPendingGeoSettleWhileHidden = true;
        if (dom.navGeoRaf != null) {
          try { cancelRafFn(dom.navGeoRaf); } catch { }
          dom.navGeoRaf = null;
        }
        clearNavSettleTimers();
        clearNavGeoTypingDeferTimer();
        return;
      }
      const typingWaitMs = getTypingBurstRemainingMs();
      if (typingWaitMs > 0 && setTimer) {
        const prevOpts = dom.navGeoTypingDeferOpts || {};
        const nextSettle = Boolean(prevOpts.settle || (opts && opts.settle));
        const nextShortTail = Boolean(
          nextSettle
          && (prevOpts.settle ? prevOpts.shortTail : true)
          && (opts && opts.settle ? Boolean(opts.shortTail) : true)
        );
        dom.navGeoTypingDeferOpts = { settle: nextSettle, shortTail: nextShortTail };
        if (dom.navGeoTypingDeferTimer != null) return;
        const tid = setTimer(() => {
          const deferredOpts = dom.navGeoTypingDeferOpts || {};
          dom.navGeoTypingDeferTimer = null;
          dom.navGeoTypingDeferOpts = null;
          if (!controllerDisposed) scheduleNavGeo(deferredOpts);
        }, typingWaitMs);
        if (tid && typeof tid.unref === 'function') tid.unref();
        dom.navGeoTypingDeferTimer = tid;
        return;
      }
      const needsRebind = Boolean(
        dom.navTargetsDirty
        || !dom.observedConvEl
        || dom.observedConvEl.isConnected === false
        || dom.observedConvEl.hidden === true
      );
      if (needsRebind) {
        rebindNavResizeObserverConvTarget();
        bindNavLayoutAttrTargets();
      }
      if (dom.navGeoRaf == null) {
        dom.navGeoRaf = requestRafFn(() => {
          dom.navGeoRaf = null;
          if (controllerDisposed) return;
          if (isNavWindowMinimizedOrHidden()) {
            dom.navPendingGeoWhileHidden = true;
            return;
          }
          if (getTypingBurstRemainingMs() > 0 && setTimer) {
            scheduleNavGeo({ settle: false });
            return;
          }
          try {
            const geo = syncNavCapsuleGeometry();
            if (dom.navSettleState && geo && geo.reason !== 'pane-resizing' && dom.navSettleState.prevRightPx === null) {
              dom.navSettleState.prevVisible = Boolean(geo.visible);
              dom.navSettleState.prevRightPx = geo.rightPx;
              dom.navSettleState.prevCollapsed = Boolean(geo.collapsed);
            }
          } catch { }
        });
      }
      if (opts && opts.settle && setTimer) {
        clearNavSettleTimers();
        const stepDelays = opts.shortTail ? NAV_SETTLE_SHORT_TAIL_DELAYS_MS : NAV_SETTLE_STEP_DELAYS_MS;
        const chain = {
          stepDelays,
          index: 0,
          shortTail: Boolean(opts.shortTail),
          prevVisible: null,
          prevRightPx: null,
          prevCollapsed: null
        };
        dom.navSettleState = chain;
        const scheduleNextSettleStep = () => {
          if (controllerDisposed || dom.navSettleState !== chain) return;
          if (chain.index >= chain.stepDelays.length) {
            dom.navSettleTimer = null;
            dom.navSettleState = null;
            return;
          }
          const delayMs = chain.stepDelays[chain.index];
          chain.index += 1;
          const tid = setTimer(() => {
            if (dom.navSettleTimer === tid) dom.navSettleTimer = null;
            if (controllerDisposed || dom.navSettleState !== chain) return;
            if (!isNavCapsuleEnabledNow()) {
              dom.navSettleState = null;
              return;
            }
            if (isNavWindowMinimizedOrHidden()) {
              dom.navPendingGeoWhileHidden = true;
              dom.navPendingGeoSettleWhileHidden = true;
              dom.navSettleState = null;
              return;
            }
            if (getTypingBurstRemainingMs() > 0) {
              dom.navSettleState = null;
              scheduleNavGeo({ settle: true, shortTail: chain.shortTail });
              return;
            }
            let geo = null;
            try { geo = syncNavCapsuleGeometry(); } catch { }
            if (geo && geo.reason !== 'pane-resizing') {
              const curVisible = Boolean(geo.visible);
              const curRightPx = geo.rightPx;
              const curCollapsed = Boolean(geo.collapsed);
              if (
                chain.prevRightPx !== null
                && curVisible === chain.prevVisible
                && curRightPx === chain.prevRightPx
                && curCollapsed === chain.prevCollapsed
              ) {
                dom.navSettleState = null;
                return;
              }
              chain.prevVisible = curVisible;
              chain.prevRightPx = curRightPx;
              chain.prevCollapsed = curCollapsed;
            }
            scheduleNextSettleStep();
          }, delayMs);
          if (tid && typeof tid.unref === 'function') tid.unref();
          dom.navSettleTimer = tid;
        };
        scheduleNextSettleStep();
      }
    }

    function scheduleNavProseSync() {
      if (controllerDisposed || !isNavCapsuleEnabledNow()) return;
      if (isNavWindowMinimizedOrHidden()) {
        dom.navPendingProseSyncWhileHidden = true;
        clearNavProseSyncTimer();
        clearNavProseTypingDeferTimer();
        return;
      }
      const typingWaitMs = getTypingBurstRemainingMs();
      if (typingWaitMs > 0 && setTimer) {
        if (dom.navProseTypingDeferTimer != null) return;
        const tid = setTimer(() => {
          dom.navProseTypingDeferTimer = null;
          if (!controllerDisposed) scheduleNavProseSync();
        }, typingWaitMs);
        if (tid && typeof tid.unref === 'function') tid.unref();
        dom.navProseTypingDeferTimer = tid;
        return;
      }
      if (dom.navProseSyncTimer != null) return;
      if (!setTimer) {
        try { syncNavCapsuleGeometry(); } catch { }
        return;
      }
      const tid = setTimer(() => {
        dom.navProseSyncTimer = null;
        if (controllerDisposed || !isNavCapsuleEnabledNow()) return;
        if (isNavWindowMinimizedOrHidden()) {
          dom.navPendingProseSyncWhileHidden = true;
          return;
        }
        if (getTypingBurstRemainingMs() > 0 && setTimer) {
          scheduleNavProseSync();
          return;
        }
        try { syncNavCapsuleGeometry(); } catch { }
      }, 160);
      if (tid && typeof tid.unref === 'function') tid.unref();
      dom.navProseSyncTimer = tid;
    }

    function detachNavCapsuleWatchers() {
      clearNavHoverCollapseTimer();
      clearNavCollapsingTimer();
      clearNavProseSyncTimer();
      clearNavProseTypingDeferTimer();
      clearNavGeoTypingDeferTimer();
      clearNavSettleTimers();
      destroyBookmarkStarGuide();
      dom.navPendingGeoWhileHidden = false;
      dom.navPendingGeoSettleWhileHidden = false;
      dom.navPendingProseSyncWhileHidden = false;
      state.navCollapsing = false;
      state.navVisuallyExpanded = false;
      state.navHoverExpanded = false;
      state.navFocused = false;
      if (dom.navGeoRaf != null) {
        try { cancelRafFn(dom.navGeoRaf); } catch { }
        dom.navGeoRaf = null;
      }
      if (dom.navKeydownRaf != null) {
        try { cancelRafFn(dom.navKeydownRaf); } catch { }
        dom.navKeydownRaf = null;
      }
      dom.lastNavRebindAt = 0;
      dom.lastNavAttrBindAt = 0;
      dom.lastNavClickSettleAt = 0;
      dom.navTargetsDirty = true;
      if (dom.navAttrObserver) {
        try { dom.navAttrObserver.disconnect(); } catch { }
        dom.navAttrObserver = null;
      }
      if (dom.navLayoutObserver) {
        try { dom.navLayoutObserver.disconnect(); } catch { }
        dom.navLayoutObserver = null;
      }
      if (dom.navThemeObserver) {
        try { dom.navThemeObserver.disconnect(); } catch { }
        dom.navThemeObserver = null;
      }
      dom.observedAttrTargets = null;
      dom.observedThemeTargets = null;
      if (dom.navResizeObserver) {
        if (dom.navObservedTargets && typeof dom.navResizeObserver.unobserve === 'function') {
          for (const el of Array.from(dom.navObservedTargets)) {
            try { dom.navResizeObserver.unobserve(el); } catch { }
          }
          dom.navObservedTargets.clear();
        } else if (dom.observedConvEl && typeof dom.navResizeObserver.unobserve === 'function') {
          try { dom.navResizeObserver.unobserve(dom.observedConvEl); } catch { }
        }
        try { dom.navResizeObserver.disconnect(); } catch { }
        dom.navResizeObserver = null;
      }
      dom.navObservedTargets = null;
      dom.navWatchedAncestors = null;
      dom.observedConvEl = null;
      if (navWindow && typeof navWindow.removeEventListener === 'function' && dom.navWinResizeHandler) {
        try { navWindow.removeEventListener('resize', dom.navWinResizeHandler); } catch { }
        dom.navWinResizeHandler = null;
      }
      if (doc && typeof doc.removeEventListener === 'function') {
        if (dom.navPointerMoveHandler) {
          try { doc.removeEventListener('pointermove', dom.navPointerMoveHandler); } catch { }
          dom.navPointerMoveHandler = null;
        }
        if (dom.starDocClickHandler) {
          try { doc.removeEventListener('click', dom.starDocClickHandler, true); } catch { }
          dom.starDocClickHandler = null;
        }
        if (dom.navDocClickHandler) {
          try { doc.removeEventListener('click', dom.navDocClickHandler, true); } catch { }
          dom.navDocClickHandler = null;
        }
        if (dom.navDocPointerdownHandler) {
          try { doc.removeEventListener('pointerdown', dom.navDocPointerdownHandler, true); } catch { }
          dom.navDocPointerdownHandler = null;
        }
        if (dom.navDocKeydownHandler) {
          try { doc.removeEventListener('keydown', dom.navDocKeydownHandler, true); } catch { }
          dom.navDocKeydownHandler = null;
        }
        if (dom.navDocKeyupHandler) {
          try { doc.removeEventListener('keyup', dom.navDocKeyupHandler, true); } catch { }
          dom.navDocKeyupHandler = null;
        }
        if (dom.navTransitionRunHandler) {
          try { doc.removeEventListener('transitionrun', dom.navTransitionRunHandler, true); } catch { }
          dom.navTransitionRunHandler = null;
        }
        if (dom.navTransitionEndHandler) {
          try { doc.removeEventListener('transitionend', dom.navTransitionEndHandler, true); } catch { }
          try { doc.removeEventListener('transitioncancel', dom.navTransitionEndHandler, true); } catch { }
          dom.navTransitionEndHandler = null;
        }
        if (dom.navAnimationEndHandler) {
          try { doc.removeEventListener('animationend', dom.navAnimationEndHandler, true); } catch { }
          try { doc.removeEventListener('animationcancel', dom.navAnimationEndHandler, true); } catch { }
          dom.navAnimationEndHandler = null;
        }
      }
    }

    function ensureNavCapsuleWatchers() {
      if (!doc || !dom.root || !isNavCapsuleEnabledNow()) return;
      try {
        const winObj = navWindow;
        const ResizeObs = winObj?.ResizeObserver || (typeof ResizeObserver === 'function' ? ResizeObserver : null);
        if (ResizeObs && doc.body && !dom.navResizeObserver) {
          dom.navObservedTargets = new Set();
          dom.navResizeObserver = new ResizeObs(() => scheduleNavGeo({ settle: false }));
          try {
            dom.navResizeObserver.observe(doc.body);
            dom.navObservedTargets.add(doc.body);
          } catch { }
        }
        if (dom.navResizeObserver) {
          rebindNavResizeObserverConvTarget();
        }
        if (winObj && typeof winObj.addEventListener === 'function' && !dom.navWinResizeHandler) {
          dom.navWinResizeHandler = () => scheduleNavGeo({ settle: true });
          winObj.addEventListener('resize', dom.navWinResizeHandler);
        }
        if (typeof doc.addEventListener === 'function') {
          if (!dom.navPointerMoveHandler) {
            dom.navPointerMoveHandler = (ev) => {
              if (!isNavCapsuleEnabledNow() || !isNavCapsuleEffectivelyCollapsed() || !dom.navCapsule || dom.navCapsule.hidden) return;
              const anchor = dom.navDockAnchor;
              if (!anchor || !anchor.rightEdgeX) return;
              const x = Number(ev && ev.clientX);
              const y = Number(ev && ev.clientY);
              if (!Number.isFinite(x) || !Number.isFinite(y)) return;
              if (anchor.onSplitter && x >= anchor.rightEdgeX - 10) return;
              const nearEdge = x >= anchor.rightEdgeX - 42 && x <= anchor.rightEdgeX + 8 && Math.abs(y - anchor.centerY) <= 84;
              if (nearEdge) {
                expandNavCapsuleOnHover();
              } else if (state.navHoverExpanded && !state.bookmarksPanelOpen) {
                const farAway = x < anchor.rightEdgeX - 165 || Math.abs(y - anchor.centerY) > 135;
                if (farAway && !dom.navHoverCollapseTimer) scheduleNavHoverCollapse();
              }
            };
            doc.addEventListener('pointermove', dom.navPointerMoveHandler, { passive: true });
          }
          if (!dom.starDocClickHandler) {
            dom.starDocClickHandler = (ev) => {
              if (controllerDisposed || !isNavCapsuleEnabledNow()) return;
              const tgt = ev && ev.target;
              if (!tgt) return;
              const hit = findAttrTarget(tgt, ['data-ag-star-action']);
              if (!hit) return;
              handleStarAction(hit.node, ev);
            };
            doc.addEventListener('click', dom.starDocClickHandler, true);
          }
          if (!dom.navDocClickHandler) {
            dom.navDocClickHandler = (ev) => {
              const tgt = ev && ev.target;
              if (tgt && typeof tgt.closest === 'function' && tgt.closest('#ag-cmdk-nav-root')) return;
              if (isPlainChatProseClickTarget(tgt)) return;
              const nowMs = nowFn();
              if (dom.lastNavClickSettleAt > 0 && (nowMs - dom.lastNavClickSettleAt) < NAV_CLICK_SETTLE_DEDUPE_MS) {
                scheduleNavGeo({ settle: false });
                return;
              }
              dom.lastNavClickSettleAt = nowMs;
              scheduleNavGeo({ settle: true });
            };
            doc.addEventListener('click', dom.navDocClickHandler, true);
          }
          if (!dom.navDocPointerdownHandler) {
            dom.navDocPointerdownHandler = (ev) => {
              const tgt = ev && ev.target;
              if (tgt && isInsideComposerNode(tgt)) {
                lastComposerInteractionAt = nowFn();
              }
              if (dom.starGuideEl && !dom.starGuideEl.hidden) {
                const inGuide = Boolean(tgt && typeof dom.starGuideEl.contains === 'function' && dom.starGuideEl.contains(tgt));
                const inStar = Boolean(tgt && findAttrTarget(tgt, ['data-ag-star-action']));
                if (!inGuide && !inStar) {
                  markBookmarkStarGuideSeen({ persistBackend: true });
                }
              }
              const inNav = Boolean(tgt && dom.navCapsule && typeof dom.navCapsule.contains === 'function' && dom.navCapsule.contains(tgt));
              const inBm = Boolean(tgt && dom.bookmarksPanel && typeof dom.bookmarksPanel.contains === 'function' && dom.bookmarksPanel.contains(tgt));
              const inSc = Boolean(tgt && dom.shortcutsPanel && typeof dom.shortcutsPanel.contains === 'function' && dom.shortcutsPanel.contains(tgt));
              const inArt = Boolean(tgt && dom.artifactsPanel && typeof dom.artifactsPanel.contains === 'function' && dom.artifactsPanel.contains(tgt));
              if (!inNav && !inBm && !inSc && !inArt) {
                if (state.bookmarksPanelOpen) {
                  closeBookmarksPanel();
                } else if (state.shortcutsPanelOpen) {
                  closeShortcutPanel();
                } else if (state.artifactsPanelOpen) {
                  closeArtifactsPanel();
                } else if (isNavCapsuleEffectivelyCollapsed() && (state.navHoverExpanded || state.navFocused)) {
                  resetCollapsedNavHoverState();
                  if (dom.navCapsule && !dom.navCapsule.hidden) applyNavCapsuleVisualState(dom.lastNavRightPx || 12);
                }
              }
            };
            doc.addEventListener('pointerdown', dom.navDocPointerdownHandler, true);
          }
          const isStandalonePageActiveFast = () => {
            if (!doc) return false;
            const docEl = doc.documentElement;
            if (docEl && typeof docEl.getAttribute === 'function') {
              if (docEl.getAttribute('data-om-fullpage-active') === 'true') return true;
              if (docEl.getAttribute('data-ag-cm-host-open') === 'true') return true;
            }
            if (typeof doc.getElementById === 'function') {
              const meterEl = doc.getElementById('ag-context-meter');
              if (meterEl && meterEl.getAttribute?.('data-dock') === 'page' && meterEl.hidden !== true) {
                return true;
              }
              for (const pageId of OVERLAY_PAGE_IDS) {
                const el = doc.getElementById(pageId);
                if (el && el.isConnected !== false && el.hidden !== true) {
                  const st = el.style;
                  if (!st || (st.display !== 'none' && st.visibility !== 'hidden')) return true;
                }
              }
            }
            return false;
          };
          const shouldShortCircuitNavKeyGeo = () => {
            if (isNavWindowMinimizedOrHidden()) return true;
            if (!isNavCapsuleEnabledNow()) return true;
            if (!dom.navCapsule || dom.navCapsule.hidden === true) return true;
            if (isStandalonePageActiveFast()) return true;
            return false;
          };
          if (!dom.navDocKeydownHandler) {
            dom.navDocKeydownHandler = (ev) => {
              if (!ev || ev.repeat === true) return;
              if (ev.isComposing === true || ev.keyCode === 229) return;
              const key = String(ev.key == null ? '' : ev.key);
              if (!key || NAV_MODIFIER_ONLY_KEYS.has(key)) return;
              const isEsc = key === 'Escape' || key === 'Esc';
              if (!isEsc) {
                if (!ev.ctrlKey && !ev.metaKey) return;
                if (!ev.altKey && NAV_CLIPBOARD_SHORTCUT_KEYS.has(key.toLowerCase())) return;
                if (isEditableTarget(ev.target)) return;
              }
              if (shouldShortCircuitNavKeyGeo()) return;
              if (dom.navKeydownRaf == null) {
                dom.navKeydownRaf = requestRafFn(() => {
                  dom.navKeydownRaf = null;
                  if (shouldShortCircuitNavKeyGeo()) return;
                  try { syncNavCapsuleGeometry(); } catch { }
                });
              }
            };
            doc.addEventListener('keydown', dom.navDocKeydownHandler, true);
          }
          if (!dom.navDocKeyupHandler) {
            dom.navDocKeyupHandler = (ev) => {
              if (!ev || ev.repeat === true) return;
              if (ev.isComposing === true || ev.keyCode === 229) return;
              if (ev.key !== 'Escape' && ev.key !== 'Esc') return;
              if (shouldShortCircuitNavKeyGeo()) return;
              scheduleNavGeo({ settle: true, shortTail: true });
            };
            doc.addEventListener('keyup', dom.navDocKeyupHandler, true);
          }
          if (!dom.navTransitionRunHandler) {
            dom.navTransitionRunHandler = (ev) => {
              const prop = String(ev?.propertyName || '').toLowerCase();
              if (prop && !LAYOUT_TRANSITION_PROPS.has(prop)) return;
              const tgt = ev?.target;
              if (!tgt || tgt.nodeType !== 1) return;
              if (typeof tgt.closest === 'function' && (tgt.closest('#ag-cmdk-nav-root') || tgt.closest(CHAT_STREAM_NOISE_SEL))) return;
              if (isLayoutRelevantElement(tgt) || (typeof tgt.querySelector === 'function' && tgt.querySelector(LAYOUT_WATCH_SEL))) {
                scheduleNavGeo({ settle: true });
              }
            };
            doc.addEventListener('transitionrun', dom.navTransitionRunHandler, true);
          }
          if (!dom.navTransitionEndHandler) {
            dom.navTransitionEndHandler = (ev) => {
              const prop = String(ev?.propertyName || '').toLowerCase();
              if (prop && !LAYOUT_TRANSITION_PROPS.has(prop)) return;
              const tgt = ev?.target;
              if (!tgt || tgt.nodeType !== 1) return;
              if (typeof tgt.closest === 'function' && (tgt.closest('#ag-cmdk-nav-root') || tgt.closest(CHAT_STREAM_NOISE_SEL))) return;
              if (isLayoutRelevantElement(tgt) || (typeof tgt.querySelector === 'function' && tgt.querySelector(LAYOUT_WATCH_SEL))) {
                scheduleNavGeo({ settle: true, shortTail: true });
              }
            };
            doc.addEventListener('transitionend', dom.navTransitionEndHandler, true);
            doc.addEventListener('transitioncancel', dom.navTransitionEndHandler, true);
          }
          if (!dom.navAnimationEndHandler) {
            dom.navAnimationEndHandler = (ev) => {
              const tgt = ev?.target;
              if (!tgt || tgt.nodeType !== 1) return;
              if (typeof tgt.closest === 'function' && (tgt.closest('#ag-cmdk-nav-root') || tgt.closest(CHAT_STREAM_NOISE_SEL))) return;
              if (isLayoutRelevantElement(tgt) || (typeof tgt.querySelector === 'function' && tgt.querySelector(LAYOUT_WATCH_SEL))) {
                scheduleNavGeo({ settle: true, shortTail: true });
              }
            };
            doc.addEventListener('animationend', dom.navAnimationEndHandler, true);
            doc.addEventListener('animationcancel', dom.navAnimationEndHandler, true);
          }
        }
        const MutationObs = (winObj && winObj.MutationObserver) || (rootScope && rootScope.MutationObserver) || (typeof MutationObserver === 'function' ? MutationObserver : null);
        if (MutationObs && (doc.documentElement || doc.body) && !dom.navAttrObserver) {
          dom.navAttrObserver = new MutationObs(() => scheduleNavGeo({ settle: false }));
          dom.observedAttrTargets = new WeakSet();
          bindNavLayoutAttrTargets();
        } else if (dom.navAttrObserver) {
          bindNavLayoutAttrTargets();
        }
        if (MutationObs && doc.body && options.observeLayout !== false && !dom.navLayoutObserver) {
          dom.navLayoutObserver = new MutationObs((mutations) => {
            let relevant = false;
            const noiseCache = new Map();
            const isChatStreamSubtreeTarget = (node) => {
              if (noiseCache.has(node)) return noiseCache.get(node);
              const hit = Boolean(typeof node.closest === 'function' && node.closest(CHAT_STREAM_NOISE_SEL));
              noiseCache.set(node, hit);
              return hit;
            };
            for (const m of mutations) {
              if (relevant) break;
              const tgt = m && m.target;
              if (!tgt || tgt.nodeType !== 1) continue;
              if (tgt.id === 'ag-cmdk-nav-root' || (typeof tgt.closest === 'function' && tgt.closest('#ag-cmdk-nav-root'))) continue;
              if (isChatStreamSubtreeTarget(tgt)) continue;
              if (m.type === 'attributes') {
                const attrName = String(m.attributeName || '');
                if (
                  attrName === 'data-side-panel-open'
                  || attrName === 'data-aux-pane-open'
                  || attrName === 'data-side-panel-focus-scope'
                  || attrName === 'data-aux-pane-focus-scope'
                  || attrName === 'data-ag-cs-overview-shell'
                  || attrName === 'data-split-overlaid'
                  || attrName === 'data-ag-aux-hidden-closed'
                  || attrName === 'data-display-mode'
                  || attrName === 'data-om-session-chat-hidden'
                  || attrName === 'data-focused'
                  || attrName === 'data-side-panel-maximized'
                ) {
                  relevant = true;
                  break;
                }
                if (isLayoutRelevantElement(tgt)) {
                  relevant = true;
                  break;
                }
              } else if (m.type === 'childList') {
                if (typeof tgt.matches === 'function' && tgt.matches(LAYOUT_DIRECT_CHILD_HOST_SEL)) {
                  for (const list of [m.addedNodes, m.removedNodes]) {
                    if (!list || !list.length) continue;
                    for (const n of list) {
                      if (n && n.nodeType === 1 && n.id !== 'ag-cmdk-nav-root') {
                        relevant = true;
                        break;
                      }
                    }
                    if (relevant) break;
                  }
                  if (relevant) break;
                  continue;
                }
                for (const list of [m.addedNodes, m.removedNodes]) {
                  if (!list || !list.length) continue;
                  for (const n of list) {
                    if (!n || n.nodeType !== 1 || n.id === 'ag-cmdk-nav-root') continue;
                    if (typeof n.matches === 'function' && n.matches(CHAT_STREAM_NOISE_SEL)) continue;
                    if (
                      (typeof n.matches === 'function' && n.matches(LAYOUT_WATCH_SEL))
                      || (typeof n.querySelector === 'function' && n.querySelector(LAYOUT_WATCH_SEL))
                    ) {
                      relevant = true;
                      break;
                    }
                  }
                  if (relevant) break;
                }
              }
            }
            if (relevant) {
              dom.navTargetsDirty = true;
              scheduleNavGeo({ settle: true });
            }
          });
          try {
            dom.navLayoutObserver.observe(doc.body, {
              childList: true,
              subtree: true,
              attributes: true,
              attributeFilter: LAYOUT_MUTATION_ATTRS
            });
          } catch { }
        }
        if (MutationObs && (doc.documentElement || doc.body) && !dom.navThemeObserver) {
          dom.navThemeObserver = new MutationObs(() => {
            if (controllerDisposed) return;
            applyRootTheme();
          });
          dom.observedThemeTargets = new WeakSet();
          bindNavThemeAttrTargets();
        } else if (dom.navThemeObserver) {
          bindNavThemeAttrTargets();
        }
      } catch { }
    }

    function applyNavCapsuleToggleSideEffects(enabled) {
      if (enabled) {
        ensureNavCapsuleWatchers();
        try { enhanceMessageStars(); } catch { }
      } else {
        detachNavCapsuleWatchers();
        try { clearMessageStars(); } catch { }
      }
    }

    function start() {
      if (!doc || typeof doc.createElement !== 'function') return api;
      if (dom.root && dom.root.parentNode) return api;
      controllerDisposed = false;
      refreshLang();
      incQueue.sessionRouteKey = resolveSessionRouteKey();
      const existingStyle = typeof doc.getElementById === 'function' ? doc.getElementById(STYLE_ID) : null;
      if (!existingStyle) {
        const styleEl = doc.createElement('style');
        styleEl.id = STYLE_ID;
        styleEl.textContent = buildCommandPaletteAndNavCss();
        const head = doc.head || doc.documentElement || doc.body;
        if (head && typeof head.appendChild === 'function') head.appendChild(styleEl);
      }
      if (!buildRootDom()) return api;
      if (typeof dom.root.addEventListener === 'function') {
        dom.root.addEventListener('click', onRootClick);
        dom.root.addEventListener('input', onRootInput);
        dom.root.addEventListener('change', onRootChange);
      }
      if (dom.navCapsule && typeof dom.navCapsule.addEventListener === 'function') {
        dom.navPointerDownHandler = (ev) => {
          dom.lastNavPointerDownAt = nowFn();
          dom.lastNavPointerType = String((ev && ev.pointerType) || 'mouse');
        };
        dom.navMouseEnterHandler = () => expandNavCapsuleOnHover();
        dom.navMouseLeaveHandler = () => {
          dom.lastNavPointerDownAt = 0;
          scheduleNavHoverCollapse();
        };
        dom.navFocusInHandler = (ev) => {
          if (!isKeyboardNavFocus(ev)) return;
          state.navFocused = true;
          expandNavCapsuleOnHover();
        };
        dom.navFocusOutHandler = (ev) => {
          const nextFocused = ev ? ev.relatedTarget : null;
          if (!nextFocused || !dom.navCapsule || typeof dom.navCapsule.contains !== 'function' || !dom.navCapsule.contains(nextFocused)) {
            state.navFocused = false;
            scheduleNavHoverCollapse(Math.min(400, hoverCollapseDelayMs));
          }
        };
        dom.navCapsule.addEventListener('pointerdown', dom.navPointerDownHandler);
        dom.navCapsule.addEventListener('mouseenter', dom.navMouseEnterHandler);
        dom.navCapsule.addEventListener('mouseleave', dom.navMouseLeaveHandler);
        dom.navCapsule.addEventListener('focusin', dom.navFocusInHandler);
        dom.navCapsule.addEventListener('focusout', dom.navFocusOutHandler);
      }
      if (typeof doc.addEventListener === 'function' && !dom.keydownBound) {
        doc.addEventListener('keydown', handleKeyDown, true);
        dom.keydownBound = true;
      }
      renderAll();
      syncNavCapsuleGeometry();
      refreshQuestionCountNow();
      void syncNavCapsuleEnabledFromSettings();
      void syncBookmarksFromBackend();
      try {
        const winObj = navWindow;
        if (typeof doc.addEventListener === 'function' && !dom.navVisibilityChangeHandler) {
          dom.navVisibilityChangeHandler = () => {
            if (isNavWindowMinimizedOrHidden()) {
              suspendNavInFlightWork();
            } else {
              resumeNavSuspendedWork();
            }
          };
          doc.addEventListener('visibilitychange', dom.navVisibilityChangeHandler);
        }
        if (winObj && typeof winObj.addEventListener === 'function') {
          if (!dom.navWinFocusHandler) {
            dom.navWinFocusHandler = () => {
              resumeNavSuspendedWork();
            };
            winObj.addEventListener('focus', dom.navWinFocusHandler);
          }
          if (!dom.navWinBlurHandler) {
            dom.navWinBlurHandler = () => {
              if (isNavWindowMinimizedOrHidden()) {
                suspendNavInFlightWork();
              }
            };
            winObj.addEventListener('blur', dom.navWinBlurHandler);
          }
          if (!dom.navRouteHandler) {
            dom.navRouteHandler = () => {
              checkSessionRouteChange();
              scheduleNavGeo();
            };
            winObj.addEventListener('popstate', dom.navRouteHandler);
            winObj.addEventListener('hashchange', dom.navRouteHandler);
          }
          if (!dom.navToggleEventHandler) {
            dom.navToggleEventHandler = (ev) => {
              const detail = ev && ev.detail;
              if (!detail || typeof detail.enabled !== 'boolean') return;
              if (detail.source === 'nav-capsule' || detail.source === 'capsule-close' || detail.source === 'command-palette' || detail.source === 'settings-sync') {
                return;
              }
              navToggleRevision += 1;
              navCapsuleEnabledState = Boolean(detail.enabled);
              state.navCapsuleEnabled = navCapsuleEnabledState;
              if (isNavCapsuleEnabledFn) {
                lastExternalNavEnabled = navCapsuleEnabledState;
              }
              writeStorageFlag(NAV_CAPSULE_ENABLED_STORAGE_KEY, navCapsuleEnabledState);
              applyNavCapsuleToggleSideEffects(navCapsuleEnabledState);
              syncNavCapsuleGeometry();
            };
            winObj.addEventListener(NAV_CAPSULE_TOGGLE_EVENT, dom.navToggleEventHandler);
          }
          if (!dom.navStorageHandler) {
            dom.navStorageHandler = (ev) => {
              if (!ev) return;
              if (ev.key === NAV_CAPSULE_ENABLED_STORAGE_KEY) {
                navToggleRevision += 1;
                navCapsuleEnabledState = ev.newValue !== 'false';
                state.navCapsuleEnabled = navCapsuleEnabledState;
                if (isNavCapsuleEnabledFn) {
                  lastExternalNavEnabled = navCapsuleEnabledState;
                }
                applyNavCapsuleToggleSideEffects(navCapsuleEnabledState);
                syncNavCapsuleGeometry();
              } else if (ev.key === NAV_CAPSULE_COLLAPSED_STORAGE_KEY) {
                navCapsuleCollapsedPref = ev.newValue === 'true';
                state.navCapsuleCollapsed = isNavCapsuleEffectivelyCollapsed();
                syncNavCapsuleGeometry();
              } else if (ev.key === BOOKMARK_STAR_GUIDE_STORAGE_KEY && (ev.newValue === '1' || ev.newValue === 'true')) {
                bookmarkStarGuideSeen = true;
                destroyBookmarkStarGuide();
              } else if (ev.key === bookmarkStore.storageKey && typeof bookmarkStore.reload === 'function') {
                bookmarkStore.reload();
                renderAll();
                refreshStarStates();
              }
            };
            winObj.addEventListener('storage', dom.navStorageHandler);
          }
          if (!dom.bookmarksChangedEventHandler) {
            dom.bookmarksChangedEventHandler = (ev) => {
              const detail = ev && ev.detail;
              if (detail && Array.isArray(detail.bookmarks)) {
                bookmarkSyncRevision += 1;
                if (typeof bookmarkStore.markDiskMigrated === 'function') {
                  bookmarkStore.markDiskMigrated();
                }
                applyAuthoritativeBookmarks(detail.bookmarks);
              } else if (bookmarksBackend) {
                void syncBookmarksFromBackend({ pullOnly: true });
              }
            };
            winObj.addEventListener(BOOKMARKS_CHANGED_EVENT, dom.bookmarksChangedEventHandler);
          }
        }

        if (doc.body) {
          enqueueSingleElement(doc.body);
          const initialSlice = drainIncrementalWorkSlice(frameBudgetMs);
          if (!initialSlice.done) scheduleIncrementalDrain();
        }
        if (!isNavCapsuleEnabledNow()) {
          try { clearMessageStars(); } catch { }
        }

        const MutationObs = (winObj && winObj.MutationObserver) || (rootScope && rootScope.MutationObserver) || (typeof MutationObserver === 'function' ? MutationObserver : null);
        if (MutationObs && doc.body && options.observeChatDom !== false && !dom.chatObserver) {
          dom.chatObserver = new MutationObs((mutations) => {
            incQueue.observerBatches += 1;
            const routeChanged = checkSessionRouteChange();
            let needNavGeo = routeChanged;
            let proseChanged = false;
            let addedWork = 0;
            let needPruneDisconnected = false;
            const conv = dom.lastPrimaryConvEl;
            const canCheckProse = Boolean(conv && conv.isConnected !== false && dom.navProseSyncTimer == null && isNavCapsuleEnabledNow());
            let convComposersCache;
            const getConvComposers = () => {
              if (convComposersCache !== undefined) return convComposersCache;
              convComposersCache = (conv && conv.isConnected !== false) ? collectComposerContainers(conv) : null;
              return convComposersCache;
            };
            const isEligibleProseMutationNode = (n, targetEl, isRemoved) => {
              if (!n || n.nodeType !== 1 || isOwnInjectedUiNode(n) || isInsideAuxOrSideContainer(n)) return false;
              const inConv = (targetEl && typeof conv.contains === 'function' && conv.contains(targetEl))
                || (!isRemoved && typeof conv.contains === 'function' && (conv.contains(n) || (typeof n.contains === 'function' && n.contains(conv))));
              if (!inConv) return false;
              const directHit = typeof n.matches === 'function'
                && (n.matches(CHAT_PROSE_MEASURE_SEL) || n.matches(CHAT_PROSE_LEAF_SEL));
              if (!directHit) {
                if (n.children && n.children.length === 0) return false;
                if (typeof n.querySelector !== 'function') return false;
                if (!n.querySelector(CHAT_PROSE_MEASURE_SEL) && !n.querySelector(CHAT_PROSE_LEAF_SEL)) return false;
              }
              if (isNonMessageChromeNode(n, conv) || (targetEl && isNonMessageChromeNode(targetEl, conv))) return false;
              const composers = getConvComposers();
              if (targetEl && isInsideComposerNode(targetEl, composers)) return false;
              if (!isRemoved && isInsideComposerNode(n, composers)) return false;
              return true;
            };

            for (let mIdx = 0; mIdx < mutations.length; mIdx += 1) {
              const m = mutations[mIdx];
              const tgt = m && m.target;
              if (tgt && (tgt.id === 'ag-cmdk-nav-root' || (dom.root && typeof dom.root.contains === 'function' && dom.root.contains(tgt)))) {
                continue;
              }
              if (tgt && (tgt.id === 'ag-context-meter' || tgt.id === 'ag-meter-root')) {
                continue;
              }
              const enclosingPre = findEnclosingPreElement(tgt);
              const added = m && m.addedNodes;
              if (added && added.length > 0) {
                for (let i = 0; i < added.length; i += 1) {
                  const n = added[i];
                  if (!n || n.nodeType !== 1) continue;
                  if (isOwnCodeActionElement(n)) continue;
                  if (!needNavGeo && isOverlayRelatedNodeQuick(n)) needNavGeo = true;
                  if (!proseChanged && canCheckProse && isEligibleProseMutationNode(n, tgt, false)) proseChanged = true;
                  if (enclosingPre && codeEnhancer.isEnabled() && (isButtonLikeElement(n) || branchContainsNativeButton(n, 0))) {
                    if (enqueuePreForMount(enclosingPre, true)) addedWork += 1;
                  }
                  if (enqueueSingleElement(n)) addedWork += 1;
                }
              }
              const removed = m && m.removedNodes;
              if (removed && removed.length > 0) {
                const watchRemovedStars = !controllerDisposed && isNavCapsuleEnabledNow() && mountedStars.size > 0;
                const watchRemovedProse = !proseChanged && canCheckProse;
                const watchRemovedCode = !controllerDisposed && codeEnhancer.isEnabled();
                if (!needNavGeo || watchRemovedStars || watchRemovedProse || watchRemovedCode) {
                  for (let i = 0; i < removed.length; i += 1) {
                    const n = removed[i];
                    if (!n || n.nodeType !== 1) continue;
                    if (!needNavGeo && isOverlayRelatedNodeQuick(n)) {
                      needNavGeo = true;
                    }
                    if (watchRemovedCode && (!n.parentNode || n.isConnected === false)) {
                      if (codeEnhancer.isTrackedBar(n)) {
                        const ownerPre = codeEnhancer.findOwnerPreForBar(n) || enclosingPre;
                        if (ownerPre && ownerPre.isConnected !== false) {
                          if (enqueuePreForMount(ownerPre, true)) addedWork += 1;
                        } else {
                          needPruneDisconnected = true;
                        }
                      } else if (codeEnhancer.isTrackedPre(n)) {
                        needPruneDisconnected = true;
                      }
                    }
                    if (!proseChanged && canCheckProse && isEligibleProseMutationNode(n, tgt, true)) {
                      proseChanged = true;
                    }
                    if (watchRemovedStars && mountedStars.has(n)) {
                      mountedStars.delete(n);
                      if (tgt && tgt.isConnected !== false && isStarCandidateElement(tgt) && !incQueue.starSet.has(tgt)) {
                        incQueue.starSet.add(tgt);
                        incQueue.starList.push(tgt);
                        addedWork += 1;
                      }
                    }
                    if (needNavGeo && (!canCheckProse || proseChanged) && !watchRemovedStars && !watchRemovedCode) break;
                  }
                }
              }
            }

            if (needPruneDisconnected) {
              try { codeEnhancer.pruneDisconnected(); } catch { }
            }
            if (needNavGeo) scheduleNavGeo({ settle: true });
            else if (proseChanged) scheduleNavProseSync();
            if (addedWork > 0) scheduleIncrementalDrain();
          });
          dom.chatObserver.observe(doc.body, { childList: true, subtree: true });
        }

        if (isNavCapsuleEnabledNow()) {
          ensureNavCapsuleWatchers();
        }
      } catch { }
      return api;
    }

    function dispose() {
      controllerDisposed = true;
      for (const tid of Array.from(pendingBackendTimeoutTimers)) {
        try {
          if (clearTimer) clearTimer(tid);
          else clearTimeout(tid);
        } catch { }
      }
      pendingBackendTimeoutTimers.clear();
      bookmarkGuideSeenSyncInFlight = false;
      resetIncrementalWorkQueue();
      if (questionCountThrottleTimer != null && clearTimer) {
        try { clearTimer(questionCountThrottleTimer); } catch { }
        questionCountThrottleTimer = null;
      }
      questionCountDirty = false;
      detachNavCapsuleWatchers();
      destroyBookmarkStarGuide();
      syncRootNavObscuredAttr(false);
      if (dom.navToastTimer && clearTimer) {
        try { clearTimer(dom.navToastTimer); } catch { }
        dom.navToastTimer = null;
      }
      try { clearMessageStars(); } catch { }
      if (navWindow && typeof navWindow.removeEventListener === 'function') {
        if (dom.navWinFocusHandler) {
          try { navWindow.removeEventListener('focus', dom.navWinFocusHandler); } catch { }
          dom.navWinFocusHandler = null;
        }
        if (dom.navWinBlurHandler) {
          try { navWindow.removeEventListener('blur', dom.navWinBlurHandler); } catch { }
          dom.navWinBlurHandler = null;
        }
        if (dom.navRouteHandler) {
          try {
            navWindow.removeEventListener('popstate', dom.navRouteHandler);
            navWindow.removeEventListener('hashchange', dom.navRouteHandler);
          } catch { }
          dom.navRouteHandler = null;
        }
        if (dom.navToggleEventHandler) {
          try { navWindow.removeEventListener(NAV_CAPSULE_TOGGLE_EVENT, dom.navToggleEventHandler); } catch { }
          dom.navToggleEventHandler = null;
        }
        if (dom.navStorageHandler) {
          try { navWindow.removeEventListener('storage', dom.navStorageHandler); } catch { }
          dom.navStorageHandler = null;
        }
        if (dom.bookmarksChangedEventHandler) {
          try { navWindow.removeEventListener(BOOKMARKS_CHANGED_EVENT, dom.bookmarksChangedEventHandler); } catch { }
          dom.bookmarksChangedEventHandler = null;
        }
      }
      if (dom.chatObserver) {
        try { dom.chatObserver.disconnect(); } catch { }
        dom.chatObserver = null;
      }
      if (typeof doc !== 'undefined' && doc && typeof doc.removeEventListener === 'function') {
        if (dom.navVisibilityChangeHandler) {
          try { doc.removeEventListener('visibilitychange', dom.navVisibilityChangeHandler); } catch { }
          dom.navVisibilityChangeHandler = null;
        }
        if (dom.keydownBound) {
          doc.removeEventListener('keydown', handleKeyDown, true);
          dom.keydownBound = false;
        }
      }
      if (dom.root && dom.root.parentNode && typeof dom.root.parentNode.removeChild === 'function') {
        dom.root.parentNode.removeChild(dom.root);
      }
      if (dom.appliedDocThemeAttr && doc && doc.documentElement && typeof doc.documentElement.removeAttribute === 'function') {
        const stillHasRoot = typeof doc.getElementById === 'function' ? Boolean(doc.getElementById('ag-cmdk-nav-root')) : false;
        if (!stillHasRoot) {
          try { doc.documentElement.removeAttribute('data-ag-cp-theme'); } catch { }
        }
      }
      dom.appliedDocThemeAttr = false;
      if (doc && typeof doc.getElementById === 'function') {
        const styleEl = doc.getElementById(STYLE_ID);
        if (styleEl && styleEl.parentNode && typeof styleEl.parentNode.removeChild === 'function') {
          styleEl.parentNode.removeChild(styleEl);
        }
      }
      for (const trigger of boundTriggers) {
        if (trigger && typeof trigger.removeEventListener === 'function') {
          trigger.removeEventListener('click', onTriggerClick);
        }
      }
      boundTriggers.clear();
      mountedStars.clear();
      codeEnhancer.dispose();
      dom.root = null;
      dom.overlay = null;
      dom.input = null;
      dom.modeCommandBtn = null;
      dom.modeSearchBtn = null;
      dom.filtersEl = null;
      dom.listEl = null;
      dom.footerEl = null;
      dom.bookmarksPanel = null;
      dom.shortcutsPanel = null;
      dom.artifactsPanel = null;
      if (dom.navCapsule && typeof dom.navCapsule.removeEventListener === 'function') {
        if (dom.navPointerDownHandler) { try { dom.navCapsule.removeEventListener('pointerdown', dom.navPointerDownHandler); } catch { } }
        if (dom.navMouseEnterHandler) { try { dom.navCapsule.removeEventListener('mouseenter', dom.navMouseEnterHandler); } catch { } }
        if (dom.navMouseLeaveHandler) { try { dom.navCapsule.removeEventListener('mouseleave', dom.navMouseLeaveHandler); } catch { } }
        if (dom.navFocusInHandler) { try { dom.navCapsule.removeEventListener('focusin', dom.navFocusInHandler); } catch { } }
        if (dom.navFocusOutHandler) { try { dom.navCapsule.removeEventListener('focusout', dom.navFocusOutHandler); } catch { } }
      }
      dom.navPointerDownHandler = null;
      dom.navMouseEnterHandler = null;
      dom.navMouseLeaveHandler = null;
      dom.navFocusInHandler = null;
      dom.navFocusOutHandler = null;
      dom.lastPrimaryConvEl = null;
      dom.lastNavPointerDownAt = 0;
      dom.lastNavPointerType = '';
      dom.lastExpandedCapsuleWidth = 104;
      dom.lastNavRightPx = 12;
      dom.lastNavIsNarrowPane = false;
      dom.navCapsule = null;
      dom.navTrack = null;
      dom.navBody = null;
      dom.navToast = null;
      dom.navDockAnchor = null;
      dom.observedConvEl = null;
      dom.navCollapseBtn = null;
      dom.navHideBtn = null;
      state.open = false;
      state.navCollapsing = false;
      state.navVisuallyExpanded = false;
      state.navHoverExpanded = false;
      state.navFocused = false;
      state.navFreeGutterPx = null;
      state.navFreeGutterSource = 'none';
      state.navGutterCollapsed = false;
      state.navGutterCollapsedInitialized = false;
      state.recordingAction = null;
      state.artifactsPanelOpen = false;
    }

    const api = {
      moduleName: MODULE_NAME,
      getCopy: () => ({ ...copy }),
      start,
      mount: start,
      dispose,
      handleKeyDown,
      openPalette,
      closePalette,
      togglePalette,
      bindSearchTrigger,
      attachSearchTriggers,
      setPaletteInput,
      setPaletteMode,
      togglePaletteMode,
      getPaletteState,
      flushPendingSearch,
      waitForSearch,
      refreshTagCloud,
      runSearchNow,
      executeCommand,
      selectPaletteItem,
      selectSearchResult,
      moveSelection,
      getTagPills,
      getProjectOptions,
      toggleTagFilter,
      setFilters,
      setProjectFilter,
      setTimeRangeFilter,
      addCurrentSessionTag,
      removeCurrentSessionTag,
      reindex,
      toggleBookmarkAt,
      removeBookmark,
      getBookmarks,
      syncBookmarksFromBackend,
      applyAuthoritativeBookmarks,
      jumpToBookmark,
      openBookmarksPanel,
      closeBookmarksPanel,
      openArtifactsPanel,
      closeArtifactsPanel,
      extractSessionArtifacts: extractCurrentSessionArtifacts,
      getArtifactsState,
      copyArtifact,
      getUserTurns,
      jumpToQuestion,
      openShortcutPanel,
      closeShortcutPanel,
      beginShortcutRecording,
      cancelShortcutRecording,
      recordShortcut,
      resetShortcuts,
      getShortcutList,
      getShortcuts,
      getShortcutConflicts,
      getShortcutPanelState: () => ({
        open: state.shortcutsPanelOpen,
        recordingAction: state.recordingAction,
        shortcuts: getShortcutList(),
        conflicts: getShortcutConflicts(),
        lastShortcutError: state.lastShortcutError
      }),
      enhanceCodeBlocks,
      setCodeBlockActionsEnabled,
      isCodeBlockActionsEnabled,
      enhanceMessageStars,
      scheduleIncrementalStarEnhance,
      refreshStarStates,
      syncSessionScope,
      clearMessageStars,
      saveCodeBlock,
      openCodeBlockWithEditor,
      openCodeBlockInEditor,
      renderAll,
      syncTheme: applyRootTheme,
      refreshLang,
      syncNavCapsuleGeometry,
      setNavCapsuleVisible,
      setNavCapsuleHidden: (hidden, opts) => setNavCapsuleEnabled(!Boolean(hidden), opts || {}),
      toggleNavCapsule: (opts) => toggleNavCapsuleEnabled(opts || {}),
      isNavCapsuleVisible: () => isNavCapsuleEnabledNow(),
      isNavCapsuleEnabled: isNavCapsuleEnabledNow,
      setNavCapsuleEnabled,
      toggleNavCapsuleEnabled,
      isNavCapsuleCollapsed: isNavCapsuleEffectivelyCollapsed,
      isNavCapsuleHoverExpanded: () => Boolean(state.navHoverExpanded || state.navFocused),
      getNavCapsuleState: () => ({
        collapsed: isNavCapsuleEffectivelyCollapsed(),
        collapsing: Boolean(state.navCollapsing),
        autoCollapsed: Boolean(navCapsuleAutoCollapsed),
        gutterCollapsed: Boolean(state.navGutterCollapsed),
        hoverExpanded: Boolean(isNavCapsuleEffectivelyCollapsed() && (state.navHoverExpanded || state.navFocused || state.bookmarksPanelOpen)),
        hovered: Boolean(state.navHoverExpanded),
        focused: Boolean(state.navFocused),
        bookmarkLocked: Boolean(state.bookmarksPanelOpen),
        freeGutterPx: state.navFreeGutterPx,
        freeGutterSource: state.navFreeGutterSource
      }),
      setNavCapsuleCollapsed,
      toggleNavCapsuleCollapsed,
      expandNavCapsuleOnHover,
      scheduleNavHoverCollapse,
      syncNavCapsuleEnabledFromSettings,
      enqueueAddedNodes,
      drainIncrementalWorkSlice,
      flushIncrementalQueue,
      resetIncrementalWorkQueue,
      onSessionRouteChange: checkSessionRouteChange,
      resolveSessionRouteKey,
      extractSessionIdFromPathname: (winObj) => extractSessionIdFromPathname(winObj !== undefined ? winObj : navWindow),
      scheduleQuestionCountRefresh,
      refreshQuestionCountNow,
      getPerfStats,
      getMarkup: () => ({
        filters: renderPaletteFiltersMarkup(),
        list: renderPaletteListMarkup(),
        footer: renderPaletteFooterMarkup(),
        bookmarks: renderBookmarksPanelMarkup(),
        shortcuts: renderShortcutPanelMarkup(),
        artifacts: renderArtifactsPanelMarkup()
      }),
      getState: () => state,
      getCurrentSession: resolveActiveSession,
      shortcutManager,
      bookmarkStore
    };

    function clearMessageStars(scope) {
      const target = scope || (doc && (doc.body || doc.documentElement)) || doc;
      if (!target || typeof target.querySelectorAll !== 'function') return 0;
      let removed = 0;
      const stars = Array.from(target.querySelectorAll('.ag-msg-star'));
      for (const star of stars) {
        mountedStars.delete(star);
        if (star && star.parentNode && typeof star.parentNode.removeChild === 'function') {
          star.parentNode.removeChild(star);
          removed += 1;
        }
      }
      const marked = Array.from(target.querySelectorAll(`[${STAR_ATTACHED_ATTR}]`));
      for (const node of marked) {
        if (node && typeof node.removeAttribute === 'function') {
          node.removeAttribute(STAR_ATTACHED_ATTR);
        }
      }
      if (!scope) {
        mountedStars.clear();
        destroyBookmarkStarGuide();
        incQueue.starList.length = 0;
        incQueue.starHead = 0;
        incQueue.starSet.clear();
      }
      return removed;
    }

    function enhanceMessageStars(scope, opts = {}) {
      if (controllerDisposed || !isNavCapsuleEnabledNow()) return 0;
      const target = scope || (doc && (doc.body || doc.documentElement)) || doc;
      if (!target || typeof target.querySelectorAll !== 'function') return 0;
      const nodes = target.querySelectorAll('[data-ag-message-role], [data-ag-step-index], [data-testid="user-message"], [data-testid="user-input-step"], [data-message-author-role="user"]');
      let attached = 0;
      const fallbackCountersByView = new Map();
      for (const node of nodes) {
        if (!node || typeof node.getAttribute !== 'function' || isNestedNativeUserNode(node)) continue;
        const viewKey = findAncestorConversationView(node) || doc;
        const raw = node.getAttribute('data-ag-step-index');
        if (raw != null && raw !== '' && Number.isFinite(Number(raw))) {
          const prevNext = fallbackCountersByView.get(viewKey) || 0;
          const nextCand = Math.trunc(Number(raw)) + 1;
          if (nextCand > prevNext) fallbackCountersByView.set(viewKey, nextCand);
        }
      }
      const composerContainers = collectComposerContainers(target);
      for (const node of nodes) {
        if (attachStarToMessageNode(node, fallbackCountersByView, composerContainers, { deferGuideSync: true })) attached += 1;
      }
      if (!opts || opts.skipRefresh !== true) {
        refreshStarStates();
      }
      if (!bookmarkStarGuideSeen || dom.starGuideEl) syncBookmarkStarGuide();
      return attached;
    }

    return api;
  }

  const exported = {
    MODULE_NAME,
    GLOBAL_KEY,
    STYLE_ID,
    SHORTCUTS_STORAGE_KEY,
    BOOKMARKS_STORAGE_KEY,
    BOOKMARKS_CHANGED_EVENT,
    BOOKMARK_STAR_GUIDE_STORAGE_KEY,
    NAV_CAPSULE_ENABLED_STORAGE_KEY,
    NAV_CAPSULE_COLLAPSED_STORAGE_KEY,
    NAV_CAPSULE_TOGGLE_EVENT,
    NAV_CAPSULE_NARROW_WIDTH_PX,
    ENHANCED_PRE_ATTR,
    COLLAPSE_BAR_ATTR,
    LEGACY_COLLAPSE_BAR_ATTR,
    COPY,
    ICONS,
    TIME_RANGE_PRESETS,
    COMMANDS,
    DEFAULT_SHORTCUTS,
    DEFAULT_SHORTCUT_MAP,
    CODE_LANGUAGE_EXTENSIONS,
    BLOCKED_CODE_SAVE_EXTENSIONS,
    getCopy,
    escapeHtml,
    renderHighlightedHtml,
    normalizeLocalTag,
    isTestEnvironment,
    normalizeShortcut,
    eventToShortcut,
    findShortcutConflicts,
    createMemoryStorage,
    createShortcutManager,
    filterCommands,
    normalizeBookmarkCascadeId,
    makeBookmarkId,
    normalizeBookmark,
    createBookmarkStore,
    inferCodeExtension,
    buildCodeBlockFileName,
    extractCodeBlockText,
    detectCodeBlockLanguage,
    getArtifactMessageText,
    extractCodeBlocksFromText,
    parseMarkdownTableRow,
    escapeTsvCell,
    tableToTsv,
    extractTablesFromText,
    extractSessionArtifacts,
    openCodeBlockInEditor,
    createCodeBlockEnhancer,
    buildCommandPaletteAndNavCss,
    createCommandPaletteAndNavController
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  if (rootScope && typeof rootScope === 'object') {
    rootScope[GLOBAL_KEY] = exported;
    rootScope.AGCommandPaletteAndNav = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
