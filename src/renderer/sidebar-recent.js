(function (rootScope) {
  'use strict';

  const SIDEBAR_RECENT_I18N = {
    'zh-CN': {
      sectionTitle: '最近会话',
      sectionAria: '最近会话滑窗列表',
      collapseAria: '折叠或展开最近会话',
      configBtnAria: '配置最近会话',
      configBtnTitle: '配置最近会话',
      menuEntryLabel: '最近会话',
      menuSummaryOff: '关',
      menuSummaryCount: '{n} 条',
      toggleShowLabel: '显示最近会话',
      limitSectionLabel: '显示数量',
      limitUnit: '条',
      limitDecreaseAria: '减少显示数量',
      limitIncreaseAria: '增加显示数量',
      sortSectionLabel: '排序方式',
      sortLastUserPrompt: '最近发送',
      sortLastUserPromptHint: '仅发新消息上浮，切换不跳',
      sortLastActive: '最近更新',
      sortLastActiveHint: '含后台步骤变动',
      sortCreatedAt: '最新创建',
      sortStatusPriority: '状态优先',
      sortStatusPriorityHint: '阻塞 > 待审 > 进行中',
      orderFreezePendingTitle: '列表顺序已暂冻，移开鼠标后刷新排序',
      scopeSectionLabel: '会话范围',
      scopeAll: '全部项目',
      scopeCurrentProject: '仅当前项目',
      syncFilterLabel: '状态筛选同步前 {n} 条',
      autoPinConflictHint: '原生自动置顶已开启；使用最近会话后可关闭自动置顶，避免置顶区持续膨胀',
      emptyHint: '暂无匹配会话',
      scopeFallbackBadge: '已自动回退全部项目',
      statusBadgeTitle: '会话状态：{label}',
      relNow: '刚刚',
      relSec: '{n}s',
      relMin: '{n}m',
      relHour: '{n}h',
      relDay: '{n}d',
      relWeek: '{n}w',
      pinnedBadgeTitle: '已固定在「已固定」分区（不会重复列于下方项目分组）',
      backToRecentLabel: '返回最近会话'
    },
    'zh-TW': {
      sectionTitle: '最近工作階段',
      sectionAria: '最近工作階段滑窗清單',
      collapseAria: '摺疊或展開最近工作階段',
      configBtnAria: '設定最近工作階段',
      configBtnTitle: '設定最近工作階段',
      menuEntryLabel: '最近工作階段',
      menuSummaryOff: '關',
      menuSummaryCount: '{n} 條',
      toggleShowLabel: '顯示最近工作階段',
      limitSectionLabel: '顯示數量',
      limitUnit: '條',
      limitDecreaseAria: '減少顯示數量',
      limitIncreaseAria: '增加顯示數量',
      sortSectionLabel: '排序方式',
      sortLastUserPrompt: '最近發送',
      sortLastUserPromptHint: '僅發新訊息上浮，切換不跳',
      sortLastActive: '最近更新',
      sortLastActiveHint: '含背景步驟變動',
      sortCreatedAt: '最新建立',
      sortStatusPriority: '狀態優先',
      sortStatusPriorityHint: '阻塞 > 待審 > 進行中',
      orderFreezePendingTitle: '清單順序已暫凍，移開游標後更新排序',
      scopeSectionLabel: '工作階段範圍',
      scopeAll: '全部專案',
      scopeCurrentProject: '僅目前專案',
      syncFilterLabel: '狀態篩選同步前 {n} 條',
      autoPinConflictHint: '原生自動置頂已開啟；使用最近工作階段後可關閉自動置頂，避免置頂區持續膨脹',
      emptyHint: '暫無符合的工作階段',
      scopeFallbackBadge: '已自動回退全部專案',
      statusBadgeTitle: '工作階段狀態：{label}',
      relNow: '剛剛',
      relSec: '{n}s',
      relMin: '{n}m',
      relHour: '{n}h',
      relDay: '{n}d',
      relWeek: '{n}w',
      pinnedBadgeTitle: '已釘選於「已釘選」分區（不會重複列於下方專案分組）',
      backToRecentLabel: '返回最近工作階段'
    },
    en: {
      sectionTitle: 'Recent sessions',
      sectionAria: 'Recent sessions sliding window list',
      collapseAria: 'Collapse or expand recent sessions',
      configBtnAria: 'Configure recent sessions',
      configBtnTitle: 'Configure recent sessions',
      menuEntryLabel: 'Recent sessions',
      menuSummaryOff: 'Off',
      menuSummaryCount: '{n}',
      toggleShowLabel: 'Show recent sessions',
      limitSectionLabel: 'Max sessions',
      limitUnit: 'items',
      limitDecreaseAria: 'Decrease max sessions',
      limitIncreaseAria: 'Increase max sessions',
      sortSectionLabel: 'Sort by',
      sortLastUserPrompt: 'Last prompt',
      sortLastUserPromptHint: 'Stable when switching',
      sortLastActive: 'Last updated',
      sortLastActiveHint: 'Includes background steps',
      sortCreatedAt: 'Newest created',
      sortStatusPriority: 'Status priority',
      sortStatusPriorityHint: 'Blocked > In review > In progress',
      orderFreezePendingTitle: 'Order paused while interacting; refreshes after leaving',
      scopeSectionLabel: 'Scope',
      scopeAll: 'All projects',
      scopeCurrentProject: 'Current project',
      syncFilterLabel: 'Sync top {n} with status filter',
      autoPinConflictHint: 'Native Auto pin is on; consider turning it off to prevent the Pinned section from growing indefinitely',
      emptyHint: 'No matching sessions',
      scopeFallbackBadge: 'Showing all projects',
      statusBadgeTitle: 'Session status: {label}',
      relNow: 'now',
      relSec: '{n}s',
      relMin: '{n}m',
      relHour: '{n}h',
      relDay: '{n}d',
      relWeek: '{n}w',
      pinnedBadgeTitle: 'Pinned in the Pinned section (not duplicated under Projects)',
      backToRecentLabel: 'Back to recent sessions'
    }
  };

  const STYLE_ID = 'ag-sidebar-recent-styles';
  const SPACER_LOCK_STYLE_ID = 'ag-sidebar-recent-spacer-lock';
  const SECTION_TESTID = 'ag-sidebar-recent-section';
  const STICKY_BAR_TESTID = 'ag-sidebar-recent-sticky-bar';
  const SCROLL_SLOT_TESTID = 'ag-sidebar-recent-scroll-slot';
  const SUBMENU_TESTID = 'ag-sidebar-recent-submenu';
  const CONFIG_TRIGGER_TESTID = 'ag-sidebar-recent-config-trigger';
  const MENU_ENTRY_ATTR = 'data-ag-recent-menu-entry';
  const RECENT_ATTR = 'data-ag-sidebar-recent';
  const RECENT_ROW_ATTR = 'data-ag-recent-row';
  const NATIVE_ROW_SELECTOR = '[data-testid="conversation-row-sidebar"]';
  const SIDEBAR_LIST_SELECTOR = '[data-testid="conversation-list-sidebar"]';
  const FILTER_BAR_SELECTOR = '[data-testid="ag-sidebar-status-filter-bar"]';
  const FILTER_RESULTS_SELECTOR = '[data-testid="ag-sidebar-status-filter-results"]';
  const NATIVE_CUSTOMIZE_BTN_SELECTOR = '[data-testid="customize-sidebar-button"]';
  const PINNED_HEADER_SELECTOR = '[data-testid="pinned-section-header"], [data-testid="section-header"][data-section-id="pinned"], [data-testid="section-header"][data-title="Pinned"], [data-testid="sidebar-pinned-section"], [data-testid="pinned-conversations-section"]';
  const MAIN_HEADER_SELECTOR = '[data-testid="main-section-header"], [data-testid="section-header"][data-section-id="main-section-header"], [data-testid="section-header"][data-title="Projects"]';
  const STATUS_ICON_STACK_SELECTOR = '[data-testid="status-icon-stack"]';
  const CUSTOMIZE_DISPLAY_SWITCH_SELECTOR = '[data-testid^="customize-display-"]';
  const LIMIT_PRESETS = Object.freeze([3, 5, 8, 10, 15]);
  const VALID_SORT_BY = new Set(['last_user_prompt', 'last_active', 'created_at', 'status_priority']);
  const VALID_SCOPE = new Set(['all', 'current_project']);
  const ORDER_FREEZE_LEAVE_GRACE_MS = 350;
  const ORDER_FREEZE_BLUR_GRACE_MS = 350;
  const ORDER_FREEZE_CLICK_COOLDOWN_MS = 1500;
  const ORDER_FREEZE_FOCUS_IDLE_MS = 4000;
  const FORBIDDEN_SESSION_ID_KEYS = new Set(['__proto__', 'constructor', 'prototype', 'tostring', 'valueof']);
  const UNSAFE_CHECKED_SVG_ATTRS = new Set(['fill', 'stroke', 'transform', 'filter', 'clip-path', 'mask']);
  const STATUS_PRIORITY_WEIGHT = Object.freeze({
    blocked: 3,
    in_review: 2,
    in_progress: 1
  });
  const UUID_KEY_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  const NATIVE_CUSTOMIZER_GROUP_SORT_RE = /(?:分组依据|分組依據|分组方式|分組方式|group\s+by|排序方式|sort\s+by|グループ|정렬|gruppieren|trier\s+par|agrupar\s+por)/i;
  const NATIVE_CUSTOMIZER_FILTER_RE = /(?:最近活动|最近活動|last\s+activity|仅限已归档|僅限已歸檔|僅限已封存|仅已归档|僅已封存|archived\s+only|不限时间|不限時間|全部时间|全部時間|all\s+time|筛选条件|篩選條件|筛选器|篩選器|过滤|過濾|filters?)/i;
  const NATIVE_CUSTOMIZER_ADVANCED_RE = /(?:自动固定|自動固定|自动置顶|自動置頂|auto[\s-]*pin|全部标为已读|全部標為已讀|全部标记为已读|全部標記為已讀|mark\s+all\s+as\s+read|副标题|副標題|subtitles?|装饰项|裝飾項|装饰标识|裝飾標識|decorations?|高级|進階|advanced)/i;
  const NATIVE_CUSTOMIZER_STRONG_RE = /(?:分组依据|分組依據|分组方式|分組方式|group\s+by|排序方式|sort\s+by|最近活动|最近活動|last\s+activity|仅限已归档|僅限已歸檔|僅限已封存|仅已归档|僅已封存|archived\s+only|筛选条件|篩選條件|自动固定|自動固定|自动置顶|自動置頂|auto[\s-]*pin|全部标为已读|全部標為已讀|全部标记为已读|全部標記為已讀|mark\s+all\s+as\s+read|副标题|副標題|subtitles?|装饰项|裝飾項|装饰标识|裝飾標識|decorations?)/i;
  const NATIVE_CUSTOMIZER_ARCHIVED_ONLY_RE = /(?:仅限已归档|僅限已歸檔|僅限已封存|仅已归档|僅已封存|archived\s+only)/i;
  const NATIVE_CUSTOMIZER_ADV_HEADER_RE = /^(?:[›▸▾▶▼>‹^v]\s*)?(?:高级|進階|advanced)(?:\s*(?:选项|選項|设置|設定|options|settings))?(?:\s*[›▸▾▶▼>‹^v])?$/i;
  const NATIVE_CUSTOMIZER_AUTOPIN_RE = /(?:自动固定|自動固定|自动置顶|自動置頂|auto[\s-]*pin)/i;
  const NATIVE_CUSTOMIZER_DECORATIONS_RE = /(?:装饰项|裝飾項|装饰标识|裝飾標識|decorations?)/i;
  const NATIVE_CUSTOMIZER_MARK_READ_RE = /(?:全部标为已读|全部標為已讀|全部标记为已读|全部標記為已讀|mark\s+all\s+as\s+read)/i;
  const PINNED_GROUP_LABEL_RE = /^(?:pinned(?:\s+conversations?)?|已固定|已置顶|已置頂|已釘選|固定对话|固定会话|固定對話|固定工作階段|置顶对话|置顶会话|置頂對話|置頂工作階段)$/i;
  const REDUX_SYNC_THROTTLE_MS = 120;
  const REDUX_INPLACE_LARGE_LIMIT = 600;
  const SINGLE_ROW_KEBAB_RE = /(?:重命名|重新命名|rename)/i;
  const SINGLE_ROW_DELETE_RE = /(?:删除|刪除|delete)/i;
  const DOC_ARCHIVE_ACTION_RE = /归档|歸檔|archive|删除|刪除|delete/i;

  const ICONS_SVG = Object.freeze({
    clock: '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/></svg>',
    chevronDown: '<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>',
    chevronRight: '<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 6 15 12 9 18"/></svg>',
    sliders: '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4" y1="6" x2="20" y2="6"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="18" x2="20" y2="18"/><circle cx="9" cy="6" r="1.8" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="1.8" fill="currentColor" stroke="none"/><circle cx="11" cy="18" r="1.8" fill="currentColor" stroke="none"/></svg>',
    settings: '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
    check: '<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>',
    pinMicro: '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>',
    pinOutline: '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>',
    pinFilled: '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>',
    arrowUp: '<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/></svg>',
    archive: '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="5" rx="1.5"/><path d="M4 9v9a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9"/><path d="M10 13h4"/></svg>',
    moreVert: '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="1.65"/><circle cx="12" cy="12" r="1.65"/><circle cx="12" cy="19" r="1.65"/></svg>'
  });

  const HOST_NATIVE_MSG_IDS = Object.freeze({
    rename: '5413680289115518301',
    pinConvScoped: '7261943040321788870',
    unpinConvScoped: '879001041821314776',
    pinConvPlain: '7295136966766393703',
    unpinConvPlain: '3233101313077357303',
    pinProject: '518190502343508708',
    unpinProject: '4283223603639162917',
    markUnread: '7800389793151279406',
    markRead: '7949886799802610071',
    copy: '8774833218821766752',
    copyConvName: '4260752139683814012',
    copyConvId: '8750355875859416369',
    copyProjectName: '3342871551479417765',
    copyWorkspaceName: '3356752967645410456',
    fork: '8734561767833613398',
    split: '6218991452281835927',
    splitRight: '4310755135467480294',
    splitDown: '6127044699142925130',
    splitReplaceNew: '2685282577157755040',
    splitRemove: '3161263152087972996',
    archive: '3631461129376231284',
    deleteConv: '2131184850713411865',
    moreOptions: '1600730870208986553'
  });

  const HOST_NATIVE_FALLBACK_MAP = Object.freeze({
    '5413680289115518301': Object.freeze({ 'zh-CN': '\u91cd\u547d\u540d', 'zh-TW': '\u91cd\u65b0\u547d\u540d', en: 'Rename' }),
    '7261943040321788870': Object.freeze({ 'zh-CN': '\u4ec5\u56fa\u5b9a\u6b64\u5bf9\u8bdd', 'zh-TW': '\u50c5\u91d8\u9078\u6b64\u5c0d\u8a71', en: 'Pin This Conversation' }),
    '879001041821314776': Object.freeze({ 'zh-CN': '\u4ec5\u53d6\u6d88\u56fa\u5b9a\u6b64\u5bf9\u8bdd', 'zh-TW': '\u50c5\u53d6\u6d88\u91d8\u9078\u6b64\u5c0d\u8a71', en: 'Unpin This Conversation' }),
    '7295136966766393703': Object.freeze({ 'zh-CN': '\u56fa\u5b9a', 'zh-TW': '\u91d8\u9078', en: 'Pin' }),
    '3233101313077357303': Object.freeze({ 'zh-CN': '\u53d6\u6d88\u56fa\u5b9a', 'zh-TW': '\u53d6\u6d88\u91d8\u9078', en: 'Unpin' }),
    '518190502343508708': Object.freeze({ 'zh-CN': '\u56fa\u5b9a\u6574\u4e2a\u9879\u76ee', 'zh-TW': '\u91d8\u9078\u6574\u500b\u5c08\u6848', en: 'Pin Entire Project' }),
    '4283223603639162917': Object.freeze({ 'zh-CN': '\u53d6\u6d88\u56fa\u5b9a\u9879\u76ee', 'zh-TW': '\u53d6\u6d88\u91d8\u9078\u5c08\u6848', en: 'Unpin Project' }),
    '7800389793151279406': Object.freeze({ 'zh-CN': '\u6807\u8bb0\u4e3a\u672a\u8bfb', 'zh-TW': '\u6a19\u793a\u70ba\u672a\u8b80', en: 'Mark Unread' }),
    '7949886799802610071': Object.freeze({ 'zh-CN': '\u6807\u8bb0\u4e3a\u5df2\u8bfb', 'zh-TW': '\u6a19\u793a\u70ba\u5df2\u8b80', en: 'Mark Read' }),
    '8774833218821766752': Object.freeze({ 'zh-CN': '\u590d\u5236', 'zh-TW': '\u8907\u88fd', en: 'Copy' }),
    '4260752139683814012': Object.freeze({ 'zh-CN': '\u5bf9\u8bdd\u540d\u79f0', 'zh-TW': '\u5c0d\u8a71\u540d\u7a31', en: 'Conversation Name' }),
    '8750355875859416369': Object.freeze({ 'zh-CN': '\u5bf9\u8bdd ID', 'zh-TW': '\u5c0d\u8a71 ID', en: 'Conversation ID' }),
    '3342871551479417765': Object.freeze({ 'zh-CN': '\u9879\u76ee\u540d\u79f0', 'zh-TW': '\u5c08\u6848\u540d\u7a31', en: 'Project Name' }),
    '3356752967645410456': Object.freeze({ 'zh-CN': '\u5de5\u4f5c\u533a\u540d\u79f0', 'zh-TW': '\u5de5\u4f5c\u5340\u540d\u7a31', en: 'Workspace Name' }),
    '8734561767833613398': Object.freeze({ 'zh-CN': '\u5206\u652f\u4f1a\u8bdd', 'zh-TW': '\u5206\u652f\u6703\u8a71', en: 'Fork' }),
    '6218991452281835927': Object.freeze({ 'zh-CN': '\u5206\u5c4f', 'zh-TW': '\u5206\u5272\u756b\u9762', en: 'Split' }),
    '4310755135467480294': Object.freeze({ 'zh-CN': '\u5411\u53f3\u62c6\u5206', 'zh-TW': '\u5411\u53f3\u5206\u5272', en: 'Split Right' }),
    '6127044699142925130': Object.freeze({ 'zh-CN': '\u5411\u4e0b\u62c6\u5206', 'zh-TW': '\u5411\u4e0b\u5206\u5272', en: 'Split Down' }),
    '2685282577157755040': Object.freeze({ 'zh-CN': '\u66ff\u6362\u4e3a\u65b0\u5bf9\u8bdd', 'zh-TW': '\u53d6\u4ee3\u70ba\u65b0\u5c0d\u8a71', en: 'Replace with New' }),
    '3161263152087972996': Object.freeze({ 'zh-CN': '\u4ece\u62c6\u5206\u89c6\u56fe\u4e2d\u79fb\u9664', 'zh-TW': '\u5f9e\u5206\u5272\u6aa2\u8996\u4e2d\u79fb\u9664', en: 'Remove from Split' }),
    '3631461129376231284': Object.freeze({ 'zh-CN': '\u5f52\u6863', 'zh-TW': '\u5c01\u5b58', en: 'Archive' }),
    '2131184850713411865': Object.freeze({ 'zh-CN': '\u5220\u9664', 'zh-TW': '\u522a\u9664', en: 'Delete' }),
    '1600730870208986553': Object.freeze({ 'zh-CN': '\u66f4\u591a\u9009\u9879', 'zh-TW': '\u66f4\u591a\u9078\u9805', en: 'More options' })
  });

  function resolveLocaleBucketKey(rawLocale) {
    const clean = String(rawLocale || 'zh-CN').trim().toLowerCase();
    if (!clean) return 'zh-CN';
    if (clean.startsWith('zh-tw') || clean.startsWith('zh-hk') || clean.startsWith('zh-hant')) return 'zh-TW';
    if (clean.startsWith('zh')) return 'zh-CN';
    return 'en';
  }

  function resolveHostNativeI18n(winObj, msgId, rawLocale) {
    const idStr = String(msgId || '').trim();
    const bucketKey = resolveLocaleBucketKey(rawLocale);
    const entry = HOST_NATIVE_FALLBACK_MAP[idStr] || null;
    try {
      const chromeMsg = winObj?.chrome?.i18n?.getMessage?.(idStr);
      if (typeof chromeMsg === 'string' && chromeMsg.trim()) {
        const trimmed = chromeMsg.trim();
        if (idStr === HOST_NATIVE_MSG_IDS.fork && trimmed.toLowerCase() === 'fork' && bucketKey.startsWith('zh')) {
          return entry ? (entry[bucketKey] || entry['zh-CN']) : trimmed;
        }
        return trimmed;
      }
    } catch { }
    if (!entry) return idStr;
    return entry[bucketKey] || entry.en || idStr;
  }

  const activeRecentControllersByDoc = new WeakMap();
  const docOptimisticStateMap = new WeakMap();
  const activeRenameBridgesByDoc = new WeakMap();

  function getDocOptimisticState(doc) {
    if (!doc || typeof doc !== 'object') {
      return { titles: new Map(), pinned: new Map(), unread: new Map(), projectPinned: new Map(), archived: new Set() };
    }
    let st = docOptimisticStateMap.get(doc);
    if (!st) {
      st = { titles: new Map(), pinned: new Map(), unread: new Map(), projectPinned: new Map(), archived: new Set() };
      docOptimisticStateMap.set(doc, st);
    }
    return st;
  }

  function getRecentControllerForDocument(doc) {
    if (!doc || typeof doc !== 'object') return null;
    return activeRecentControllersByDoc.get(doc) || null;
  }

  function extractNativeRowCascadeId(row) {
    if (!row || typeof row.getAttribute !== 'function') return '';
    const direct = String(row.getAttribute('data-cascade-id') || '').trim();
    if (direct && direct.toLowerCase() !== '_new') return direct;
    if (typeof row.querySelector === 'function') {
      const link = row.querySelector('a[href*="/c/"]');
      const href = String(link?.getAttribute?.('href') || '');
      const m = href.match(/\/c\/([^/?#+]+)/i);
      if (m && m[1]) {
        try {
          const dec = decodeURIComponent(m[1]).trim();
          if (dec && dec.toLowerCase() !== '_new') return dec;
        } catch {
          return m[1].trim();
        }
      }
    }
    return '';
  }

  function findMountedNativeSidebarRow(doc, sessionId, excludeRow = null) {
    const targetLower = String(sessionId || '').trim().toLowerCase();
    if (!doc || !targetLower || typeof doc.querySelectorAll !== 'function') return null;
    const rows = Array.from(doc.querySelectorAll(NATIVE_ROW_SELECTOR) || []);
    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i];
      if (!r || r === excludeRow || r.isConnected === false) continue;
      if (r.getAttribute?.(RECENT_ROW_ATTR) === 'true') continue;
      if (r.getAttribute?.('data-ag-sb-result-row') === 'true') continue;
      const cid = extractNativeRowCascadeId(r);
      if (cid && cid.trim().toLowerCase() === targetLower) {
        return r;
      }
    }
    return null;
  }

  function isNativeRowVisibleInViewport(nativeRow, doc, winObj) {
    if (!nativeRow || nativeRow.isConnected === false || nativeRow.hidden === true) return false;
    if (nativeRow.getAttribute?.('data-out-of-viewport') === 'true') return false;
    if (nativeRow.getAttribute?.('data-ag-sb-covered') === 'true') return false;
    if (nativeRow.getAttribute?.('data-ag-sb-filtered-out') === 'true') return false;
    if (nativeRow.style && (nativeRow.style.display === 'none' || nativeRow.style.visibility === 'hidden')) return false;
    let anc = nativeRow.parentElement;
    for (let d = 0; d < 12 && anc; d += 1, anc = anc.parentElement) {
      if (anc.hidden === true) return false;
      if (anc.getAttribute?.('data-ag-sb-covered') === 'true') return false;
      if (anc.style && (anc.style.display === 'none' || anc.style.visibility === 'hidden')) return false;
    }
    if (typeof nativeRow.getBoundingClientRect === 'function') {
      try {
        const rect = nativeRow.getBoundingClientRect();
        if (!rect || Number(rect.height) <= 0 || Number(rect.width) <= 0) return false;
        const vh = Number(winObj?.innerHeight || 820);
        if (Number.isFinite(vh) && vh > 0 && (Number(rect.bottom) <= 0 || Number(rect.top) >= vh)) {
          return false;
        }
        const scroller = (typeof nativeRow.closest === 'function'
          ? nativeRow.closest('[data-sidebar-scroll-container="true"], [data-testid="conversation-list-sidebar"]')
          : null) || doc?.querySelector?.(SIDEBAR_LIST_SELECTOR);
        if (scroller && scroller !== nativeRow && typeof scroller.getBoundingClientRect === 'function') {
          const sRect = scroller.getBoundingClientRect();
          if (sRect && Number(sRect.height) > 0) {
            if (Number(rect.bottom) <= Number(sRect.top) + 2 || Number(rect.top) >= Number(sRect.bottom) - 2) {
              return false;
            }
          }
        }
      } catch { }
    }
    return true;
  }

  function looksLikeAgentService(cand) {
    if (!cand || typeof cand !== 'object') return false;
    return typeof cand.updateConversationAnnotations === 'function'
      || typeof cand.forkConversation === 'function'
      || typeof cand.archiveConversation === 'function'
      || typeof cand.deleteConversation === 'function'
      || typeof cand.deleteCascadeTrajectory === 'function'
      || typeof cand.markConversationUnread === 'function'
      || typeof cand.markConversationRead === 'function';
  }

  function looksLikeProjectManagementService(cand) {
    if (!cand || typeof cand !== 'object') return false;
    return typeof cand.pinProject === 'function'
      || typeof cand.unpinProject === 'function'
      || typeof cand.setProjectPinned === 'function'
      || typeof cand.toggleProjectPinned === 'function'
      || typeof cand.pinWorkspace === 'function'
      || typeof cand.unpinWorkspace === 'function';
  }

  function looksLikeStorageService(cand) {
    if (!cand || typeof cand !== 'object') return false;
    return typeof cand.updateItems === 'function'
      || typeof cand.setPinnedProjects === 'function'
      || typeof cand.setConversationUnread === 'function'
      || (typeof cand.getItem === 'function' && typeof cand.setItem === 'function');
  }

  function looksLikeSplitPaneController(cand) {
    if (typeof cand === 'function') return true;
    if (!cand || typeof cand !== 'object') return false;
    return typeof cand.splitRight === 'function'
      || typeof cand.splitDown === 'function'
      || typeof cand.splitPane === 'function'
      || typeof cand.openInSplit === 'function'
      || typeof cand.replaceWithNew === 'function'
      || typeof cand.removeFromSplit === 'function';
  }

  function resolveRecentHostServices(doc, winObj, extraOpts = null, hintRow = null) {
    const recentCtrl = getRecentControllerForDocument(doc);
    const ctrlOpts = recentCtrl?.getControllerOptions?.() || {};
    const mergedOpts = { ...ctrlOpts, ...(extraOpts || {}) };
    const hostActions = (typeof mergedOpts.getHostActions === 'function' ? mergedOpts.getHostActions() : null)
      || mergedOpts.hostActions
      || null;
    const injectedCtx = (typeof mergedOpts.getHostContext === 'function' ? mergedOpts.getHostContext() : null)
      || mergedOpts.hostContext
      || null;

    const statusCtx = (typeof AGSidebarStatus !== 'undefined' && typeof AGSidebarStatus.extractHostSidebarContext === 'function')
      ? AGSidebarStatus.extractHostSidebarContext(doc)
      : null;

    let agentService = injectedCtx?.agentService || mergedOpts.agentService || null;
    let reduxStore = injectedCtx?.reduxStore || injectedCtx?.store || mergedOpts.reduxStore || statusCtx?.reduxStore || null;
    let router = injectedCtx?.router || mergedOpts.router || statusCtx?.router
      || (winObj?.__TSR_ROUTER__ && typeof winObj.__TSR_ROUTER__.navigate === 'function' ? winObj.__TSR_ROUTER__ : null);
    let projectManagementService = injectedCtx?.projectManagementService || mergedOpts.projectManagementService || null;
    let storageService = injectedCtx?.storageService || mergedOpts.storageService || null;
    let splitPane = injectedCtx?.splitPane || mergedOpts.splitPane || null;

    const absorbCandidateValue = (val) => {
      if (!val || (typeof val !== 'object' && typeof val !== 'function')) return;
      if (!agentService) {
        if (looksLikeAgentService(val)) agentService = val;
        else if (looksLikeAgentService(val.agentService)) agentService = val.agentService;
      }
      if (!reduxStore) {
        const stCand = val.reduxStore || val.store || (typeof val.getState === 'function' ? val : null);
        if (stCand && typeof stCand.getState === 'function') reduxStore = stCand;
      }
      if (!router) {
        const rtCand = val.router || (typeof val.navigate === 'function' ? val : null);
        if (rtCand && typeof rtCand.navigate === 'function') router = rtCand;
      }
      if (!projectManagementService) {
        if (looksLikeProjectManagementService(val.projectManagementService)) {
          projectManagementService = val.projectManagementService;
        } else if (looksLikeProjectManagementService(val) && !looksLikeAgentService(val)) {
          projectManagementService = val;
        }
      }
      if (!storageService) {
        if (looksLikeStorageService(val.storageService)) {
          storageService = val.storageService;
        }
      }
      if (!splitPane) {
        if (val.splitPane && looksLikeSplitPaneController(val.splitPane)) {
          splitPane = val.splitPane;
        } else if (
          typeof val === 'object'
          && (typeof val.splitRight === 'function' || typeof val.splitDown === 'function')
        ) {
          splitPane = val;
        }
      }
    };

    const getFiberFromDom = (el) => {
      if (!el || typeof el !== 'object') return null;
      try {
        const keys = Object.keys(el);
        for (let i = 0; i < keys.length; i += 1) {
          const k = keys[i];
          if (k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$')) {
            return el[k] || null;
          }
        }
      } catch { }
      return null;
    };

    const needScan = () => !(agentService && reduxStore && router && projectManagementService && storageService && splitPane);

    if (doc && needScan()) {
      const seedNodes = [
        hintRow,
        doc.querySelector?.(SIDEBAR_LIST_SELECTOR),
        doc.querySelector?.(NATIVE_ROW_SELECTOR),
        doc.querySelector?.('[data-testid="conversation-view"]'),
        doc.getElementById?.('root')?.firstElementChild,
        doc.body?.firstElementChild
      ].filter(Boolean);

      const visitedFibers = new Set();
      for (let s = 0; s < seedNodes.length && needScan(); s += 1) {
        let f = getFiberFromDom(seedNodes[s]);
        for (let depth = 0; depth < 360 && f && needScan(); depth += 1, f = f.return) {
          if (visitedFibers.has(f)) break;
          visitedFibers.add(f);
          const props = f.memoizedProps || f.pendingProps;
          if (props && typeof props === 'object') {
            if (props.value !== undefined) absorbCandidateValue(props.value);
            absorbCandidateValue(props);
          }
        }
      }

      if (needScan()) {
        const rootHost = doc.getElementById?.('root') || doc.body;
        if (rootHost && typeof rootHost === 'object') {
          try {
            const cKey = Object.keys(rootHost).find((k) => k.startsWith('__reactContainer'));
            const rootFiber = cKey ? rootHost[cKey] : null;
            if (rootFiber) {
              const queue = [rootFiber];
              let count = 0;
              while (queue.length > 0 && count < 220 && needScan()) {
                const node = queue.shift();
                count += 1;
                if (!node) continue;
                const props = node.memoizedProps || node.pendingProps;
                if (props && typeof props === 'object') {
                  if (props.value !== undefined) absorbCandidateValue(props.value);
                  absorbCandidateValue(props);
                }
                if (node.child) queue.push(node.child);
                if (node.sibling) queue.push(node.sibling);
              }
            }
          } catch { }
        }
      }
    }

    if (!storageService && winObj?.nativeStorage && looksLikeStorageService(winObj.nativeStorage)) {
      storageService = winObj.nativeStorage;
    }

    return {
      hostActions,
      statusCtx,
      agentService,
      reduxStore,
      router,
      projectManagementService,
      storageService,
      splitPane
    };
  }

  function parseRoutePanesSnapshot(winObj, router = null) {
    let pathname = '';
    let search = '';
    try {
      const routers = [];
      if (router && typeof router === 'object') routers.push(router);
      if (winObj?.__TSR_ROUTER__ && typeof winObj.__TSR_ROUTER__ === 'object' && winObj.__TSR_ROUTER__ !== router) {
        routers.push(winObj.__TSR_ROUTER__);
      }
      for (const r of routers) {
        const st = r.state && typeof r.state === 'object' ? r.state : null;
        const loc = r.pendingBuiltLocation || st?.pendingBuiltLocation || st?.pendingLocation || st?.location || st?.resolvedLocation;
        if (loc && typeof loc.pathname === 'string' && loc.pathname) {
          pathname = loc.pathname;
          if (typeof loc.searchStr === 'string') search = loc.searchStr;
          else if (loc.search && typeof loc.search === 'object') {
            const sp = new URLSearchParams();
            for (const [k, v] of Object.entries(loc.search)) {
              if (v !== undefined && v !== null) sp.set(k, String(v));
            }
            const qs = sp.toString();
            search = qs ? `?${qs}` : '';
          }
          break;
        }
      }
    } catch { }
    if (!pathname) pathname = String(winObj?.location?.pathname || '');
    if (!search) search = String(winObj?.location?.search || '');
    const m = pathname.match(/\/c\/([^/?#]+)/i);
    let panes = [];
    if (m && m[1]) {
      const rawSeg = m[1];
      if (rawSeg.includes('+')) {
        panes = rawSeg.split('+').map((p) => {
          try { return decodeURIComponent(p).trim(); } catch { return p.trim(); }
        }).filter(Boolean);
      } else {
        let dec = rawSeg;
        try { dec = decodeURIComponent(rawSeg); } catch { }
        panes = dec.includes('+')
          ? dec.split('+').map((p) => p.trim()).filter(Boolean)
          : [dec.trim()].filter(Boolean);
      }
    }
    let focused = '';
    if (search) {
      try {
        const sp = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
        focused = String(sp.get('focused') || '').trim();
        if (focused.startsWith('"') && focused.endsWith('"')) {
          focused = JSON.parse(focused);
        }
      } catch { }
    }
    return { pathname, search, panes, focused };
  }

  function resolveRecentSessionFullMeta(sessionId, row, doc, winObj, services = null) {
    const cleanId = String(sessionId || '').trim();
    const normId = normalizeSessionIdKey(cleanId);
    const svc = services || resolveRecentHostServices(doc, winObj, null, row);
    const optState = getDocOptimisticState(doc);
    const recentCtrl = getRecentControllerForDocument(doc);
    const cachedItem = recentCtrl?.getRenderedItemMeta?.(cleanId) || null;
    const statusMeta = svc.statusCtx?.metaById?.get?.(normId) || null;

    let summaryRec = null;
    let storeState = null;
    if (svc.reduxStore && typeof svc.reduxStore.getState === 'function') {
      try {
        storeState = svc.reduxStore.getState();
        const summaries = storeState?.trajectorySummaries?.summaries;
        if (summaries && typeof summaries === 'object') {
          if (cleanId && Object.prototype.hasOwnProperty.call(summaries, cleanId)) {
            summaryRec = summaries[cleanId];
          } else if (normId && Object.prototype.hasOwnProperty.call(summaries, normId)) {
            summaryRec = summaries[normId];
          }
          if (!summaryRec && normId) {
            for (const [k, v] of Object.entries(summaries)) {
              if (normalizeSessionIdKey(k) === normId) {
                summaryRec = v;
                break;
              }
            }
          }
        }
      } catch { }
    }

    const rowTitleEl = row?.querySelector?.('[data-testid="conversation-title"], span.truncate, .truncate');
    const domTitle = String(rowTitleEl?.textContent || '').trim();
    const title = optState.titles.get(normId)
      || domTitle
      || String(summaryRec?.annotations?.title || summaryRec?.summary || '').trim()
      || cachedItem?.title
      || statusMeta?.title
      || svc.statusCtx?.titleById?.get?.(normId)
      || cleanId.slice(0, 8);

    let pinned;
    if (optState.pinned.has(normId)) {
      pinned = Boolean(optState.pinned.get(normId));
    } else if (summaryRec && (typeof summaryRec.annotations?.pinned === 'boolean' || typeof summaryRec.pinned === 'boolean')) {
      pinned = Boolean(summaryRec.annotations?.pinned ?? summaryRec.pinned);
    } else if (row?.getAttribute?.('data-pinned') === 'true' || row?.getAttribute?.('data-pinned') === 'false') {
      pinned = row.getAttribute('data-pinned') === 'true';
    } else {
      pinned = Boolean(cachedItem?.pinned ?? statusMeta?.pinned);
    }

    const rowGroupEl = row?.querySelector?.('[data-testid="ag-sidebar-recent-group"]');
    const domGroup = String(rowGroupEl?.textContent || '').trim();
    const wsList = extractWorkspaceUrisListSafe([
      cachedItem?.workspaceUris,
      cachedItem?.workspaceUri,
      statusMeta?.workspaceUris,
      statusMeta?.workspaceUri,
      summaryRec?.workspaces,
      summaryRec?.workspaceUris,
      summaryRec?.workspace_uris,
      summaryRec?.workspaceUri,
      summaryRec?.workspacePath
    ]);
    const workspaceUri = wsList[0] || '';
    const workspaceName = extractDisplayProjectNameFromUri(workspaceUri);
    const projectId = String(
      cachedItem?.groupId
      || statusMeta?.groupId
      || summaryRec?.projectId
      || summaryRec?.annotations?.projectId
      || ''
    ).trim();
    const projectName = resolveEffectiveGroupLabel(
      domGroup
        || cachedItem?.groupLabel
        || statusMeta?.groupLabel
        || svc.statusCtx?.groupLabelById?.get?.(normId)
        || summaryRec?.projectName
        || summaryRec?.annotations?.projectName
        || '',
      workspaceUri
    );
    const hasProject = Boolean(projectName || workspaceUri || projectId);
    const projectKey = normalizeWorkspaceKey(workspaceUri) || projectId.toLowerCase() || projectName.toLowerCase();

    let projectPinned = false;
    if (projectKey && optState.projectPinned.has(projectKey)) {
      projectPinned = Boolean(optState.projectPinned.get(projectKey));
    } else if (svc.projectManagementService && typeof svc.projectManagementService.isProjectPinned === 'function') {
      try {
        projectPinned = Boolean(svc.projectManagementService.isProjectPinned(projectId || workspaceUri || projectName));
      } catch { }
    } else if (storeState) {
      const pinnedProjList = storeState.workspace?.pinnedProjects
        || storeState.workspace?.pinnedWorkspaceUris
        || storeState.projects?.pinnedIds
        || null;
      if (Array.isArray(pinnedProjList) && projectKey) {
        projectPinned = pinnedProjList.some((x) => {
          const s = String(x || '').trim();
          return s && (normalizeWorkspaceKey(s) === projectKey || s.toLowerCase() === projectKey);
        });
      }
    }

    let unread = false;
    if (optState.unread.has(normId)) {
      unread = Boolean(optState.unread.get(normId));
    } else if (row?.getAttribute?.('data-unread') === 'true' || row?.getAttribute?.('data-unread') === 'false') {
      unread = row.getAttribute('data-unread') === 'true';
    } else if (summaryRec) {
      if (typeof summaryRec.annotations?.unread === 'boolean') unread = summaryRec.annotations.unread;
      else if (typeof summaryRec.annotations?.isUnread === 'boolean') unread = summaryRec.annotations.isUnread;
      else if (typeof summaryRec.unread === 'boolean') unread = summaryRec.unread;
      else if (typeof summaryRec.isUnread === 'boolean') unread = summaryRec.isUnread;
    }

    const routeSnap = parseRoutePanesSnapshot(winObj, svc.router);
    const inSplitView = routeSnap.panes.length > 1;
    const targetInSplit = inSplitView && routeSnap.panes.some((p) => normalizeSessionIdKey(p) === normId);

    return {
      cascadeId: cleanId,
      normId,
      title,
      pinned,
      hasProject,
      projectId,
      projectName,
      projectKey,
      workspaceUri,
      workspaceName,
      projectPinned,
      unread,
      routeSnap,
      inSplitView,
      targetInSplit
    };
  }

  function applyOptimisticReduxAnnotation(reduxStore, cascadeId, patch) {
    if (!reduxStore || !cascadeId || !patch || typeof patch !== 'object') return;
    const normId = normalizeSessionIdKey(cascadeId);
    try {
      if (typeof reduxStore.getState === 'function') {
        const st = reduxStore.getState();
        const summaries = st?.trajectorySummaries?.summaries;
        if (summaries && typeof summaries === 'object') {
          let targetKey = Object.prototype.hasOwnProperty.call(summaries, cascadeId) ? cascadeId : '';
          if (!targetKey) {
            for (const k of Object.keys(summaries)) {
              if (normalizeSessionIdKey(k) === normId) {
                targetKey = k;
                break;
              }
            }
          }
          const rec = targetKey ? summaries[targetKey] : null;
          if (rec && typeof rec === 'object' && !Object.isFrozen(rec)) {
            if (typeof patch.title === 'string' && !rec.annotations) {
              rec.summary = patch.title;
            }
            const baseAnn = (rec.annotations && typeof rec.annotations === 'object') ? rec.annotations : {};
            if (!Object.isFrozen(baseAnn) && rec.annotations) {
              Object.assign(baseAnn, patch);
            } else {
              rec.annotations = { ...baseAnn, ...patch };
            }
          }
        }
      }
    } catch { }
    if (typeof reduxStore.dispatch === 'function') {
      try {
        reduxStore.dispatch({
          type: 'trajectorySummaries/updateAnnotations',
          payload: { cascadeId, annotations: { ...patch } }
        });
      } catch { }
    }
  }

  function syncValueToNativeRenameInput(nativeInput, nextTitle, commit = true) {
    if (!nativeInput || typeof nativeInput !== 'object') return false;
    try {
      const view = nativeInput.ownerDocument?.defaultView || null;
      const proto = view?.HTMLInputElement?.prototype || (typeof HTMLInputElement !== 'undefined' ? HTMLInputElement.prototype : null);
      const desc = proto ? Object.getOwnPropertyDescriptor(proto, 'value') : null;
      if (desc && typeof desc.set === 'function') {
        desc.set.call(nativeInput, nextTitle);
      } else {
        nativeInput.value = nextTitle;
      }
    } catch {
      try { nativeInput.value = nextTitle; } catch { }
    }
    const fireEvt = (type, extra = {}) => {
      try {
        const view = nativeInput.ownerDocument?.defaultView || null;
        if (type === 'keydown') {
          const KeyCtor = view?.KeyboardEvent || (typeof KeyboardEvent === 'function' ? KeyboardEvent : null);
          const ev = KeyCtor ? new KeyCtor('keydown', { bubbles: true, cancelable: true, ...extra }) : { type: 'keydown', bubbles: true, cancelable: true, ...extra };
          nativeInput.dispatchEvent?.(ev);
        } else {
          const EvCtor = view?.Event || (typeof Event === 'function' ? Event : null);
          const ev = EvCtor ? new EvCtor(type, { bubbles: true, cancelable: true }) : { type, bubbles: true, cancelable: true };
          nativeInput.dispatchEvent?.(ev);
        }
      } catch { }
    };
    if (commit) {
      fireEvt('input');
      fireEvt('change');
      fireEvt('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13 });
      try { nativeInput.blur?.(); } catch { }
    } else {
      fireEvt('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27 });
      try { nativeInput.blur?.(); } catch { }
    }
    return true;
  }

  function startInlineRenameForRecentRow(recentRow, sessionId, opts = {}) {
    if (!recentRow || recentRow.isConnected === false) return null;
    const existingInput = recentRow.querySelector?.('input[data-testid="ag-sbr-rename-input"]');
    if (existingInput) {
      try { existingInput.focus?.(); existingInput.select?.(); } catch { }
      return existingInput;
    }
    const doc = opts.document || recentRow.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (!doc) return null;
    const winObj = opts.window || doc.defaultView || (typeof window !== 'undefined' ? window : null);
    const services = opts.services || resolveRecentHostServices(doc, winObj, opts, recentRow);
    const meta = resolveRecentSessionFullMeta(sessionId, recentRow, doc, winObj, services);
    const originalTitle = String(opts.initialTitle ?? meta.title ?? '').trim();

    const titleNode = recentRow.querySelector?.('[data-testid="conversation-title"]')
      || recentRow.querySelector?.('.ag-sbr-title');
    const hostParent = titleNode?.parentElement || recentRow.querySelector?.('.ag-sbr-row-left') || recentRow;

    const input = doc.createElement('input');
    input.type = 'text';
    input.className = 'ag-sbr-rename-input';
    input.setAttribute('data-testid', 'ag-sbr-rename-input');
    input.setAttribute('data-cascade-id', meta.cascadeId);
    input.value = originalTitle;
    if (input.style) {
      input.style.outline = 'none';
      input.style.boxShadow = 'none';
    }
    markPluginOwned(input);

    recentRow.setAttribute('data-renaming', 'true');
    if (titleNode) {
      titleNode.hidden = true;
      if (titleNode.style) titleNode.style.display = 'none';
      hostParent.insertBefore(input, titleNode);
    } else {
      hostParent.appendChild(input);
    }

    let settled = false;
    const cleanup = () => {
      recentRow.removeAttribute?.('data-renaming');
      if (titleNode) {
        titleNode.hidden = false;
        if (titleNode.style) titleNode.style.display = '';
      }
      try { input.remove(); } catch { }
    };

    const finishRename = (shouldCommit) => {
      if (settled) return;
      settled = true;
      const nextTitle = String(input.value || '').trim();
      const liveNativeRow = opts.nativeRow || findMountedNativeSidebarRow(doc, meta.cascadeId, recentRow);
      const liveNativeInput = opts.nativeInput || liveNativeRow?.querySelector?.('input') || null;
      cleanup();

      if (!shouldCommit || !nextTitle || nextTitle === originalTitle) {
        if (liveNativeInput) {
          syncValueToNativeRenameInput(liveNativeInput, originalTitle, false);
        }
        const recentCtrl = getRecentControllerForDocument(doc);
        recentCtrl?.notifyInlineRenameFinished?.();
        return;
      }

      const optState = getDocOptimisticState(doc);
      optState.titles.set(meta.normId, nextTitle);
      if (titleNode) titleNode.textContent = nextTitle;
      recentRow.title = meta.projectName ? `${nextTitle} \u00b7 ${meta.projectName}` : nextTitle;

      if (liveNativeInput) {
        syncValueToNativeRenameInput(liveNativeInput, nextTitle, true);
      }
      if (liveNativeRow) {
        const nativeTitleEl = liveNativeRow.querySelector?.('[data-testid="conversation-title"], span.truncate, .truncate');
        if (nativeTitleEl && nativeTitleEl !== liveNativeInput) {
          nativeTitleEl.textContent = nextTitle;
        }
      }

      if (typeof services.hostActions?.rename === 'function') {
        try {
          void services.hostActions.rename({ cascadeId: meta.cascadeId, title: nextTitle, previousTitle: originalTitle });
        } catch { }
      }
      if (typeof services.agentService?.updateConversationAnnotations === 'function') {
        try {
          void services.agentService.updateConversationAnnotations({
            cascadeId: meta.cascadeId,
            annotations: { title: nextTitle }
          });
        } catch { }
      }
      applyOptimisticReduxAnnotation(services.reduxStore, meta.cascadeId, { title: nextTitle });
      if (typeof AGSidebarStatus !== 'undefined' && typeof AGSidebarStatus.invalidateHostSidebarContextCache === 'function') {
        AGSidebarStatus.invalidateHostSidebarContextCache(doc);
      }
      const recentCtrl = getRecentControllerForDocument(doc);
      recentCtrl?.notifyInlineRenameFinished?.();
    };

    const stopBubble = (ev) => { ev?.stopPropagation?.(); };
    input.addEventListener('click', stopBubble);
    input.addEventListener('mousedown', stopBubble);
    input.addEventListener('pointerdown', stopBubble);
    input.addEventListener('contextmenu', stopBubble);
    input.addEventListener('keydown', (ev) => {
      if (!ev || ev.isComposing || ev.keyCode === 229) return;
      ev.stopPropagation?.();
      if (ev.key === 'Enter') {
        ev.preventDefault?.();
        finishRename(true);
      } else if (ev.key === 'Escape') {
        ev.preventDefault?.();
        finishRename(false);
      }
    });
    input.addEventListener('blur', () => {
      finishRename(true);
    });

    try {
      input.focus?.({ preventScroll: true });
    } catch {
      try { input.focus?.(); } catch { }
    }
    try { input.select?.(); } catch { }
    return input;
  }

  function disarmNativeRenameBridge(doc) {
    if (!doc || typeof doc !== 'object') return;
    const prev = activeRenameBridgesByDoc.get(doc);
    if (prev && typeof prev.cleanup === 'function') {
      activeRenameBridgesByDoc.delete(doc);
      try { prev.cleanup(); } catch { }
    }
  }

  function armNativeRenameBridge(recentRow, nativeRow, sessionId, opts = {}) {
    const doc = opts.document || recentRow?.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (!doc || !recentRow || !nativeRow) return null;
    const winObj = opts.window || doc.defaultView || (typeof window !== 'undefined' ? window : null);
    disarmNativeRenameBridge(doc);

    let bridged = false;
    let timerId = null;
    let observer = null;

    const triggerBridgeIfNeeded = (detectedInput = null) => {
      if (bridged) return true;
      const nativeInput = detectedInput || nativeRow.querySelector?.('input') || null;
      if (!nativeInput) return false;
      if (isNativeRowVisibleInViewport(nativeRow, doc, winObj)) {
        disarmNativeRenameBridge(doc);
        return false;
      }
      bridged = true;
      disarmNativeRenameBridge(doc);
      startInlineRenameForRecentRow(recentRow, sessionId, {
        ...opts,
        document: doc,
        window: winObj,
        nativeRow,
        nativeInput
      });
      return true;
    };

    const onFocusIn = (ev) => {
      const tgt = ev?.target;
      if (tgt && tgt.tagName === 'INPUT' && nativeRow.contains?.(tgt)) {
        triggerBridgeIfNeeded(tgt);
      }
    };

    const MO = winObj?.MutationObserver || (typeof MutationObserver === 'function' ? MutationObserver : null);
    if (MO) {
      try {
        observer = new MO(() => {
          triggerBridgeIfNeeded();
        });
        observer.observe(nativeRow, { childList: true, subtree: true });
      } catch {
        observer = null;
      }
    }
    try { doc.addEventListener?.('focusin', onFocusIn, true); } catch { }

    const setT = winObj?.setTimeout ? winObj.setTimeout.bind(winObj) : setTimeout;
    const clearT = winObj?.clearTimeout ? winObj.clearTimeout.bind(winObj) : clearTimeout;
    timerId = setT(() => {
      disarmNativeRenameBridge(doc);
    }, 15000);
    timerId?.unref?.();

    const cleanup = () => {
      if (observer) {
        try { observer.disconnect(); } catch { }
        observer = null;
      }
      try { doc.removeEventListener?.('focusin', onFocusIn, true); } catch { }
      if (timerId !== null) {
        try { clearT(timerId); } catch { }
        timerId = null;
      }
    };

    const handle = { cleanup, checkNow: () => triggerBridgeIfNeeded() };
    activeRenameBridgesByDoc.set(doc, handle);
    return handle;
  }

  async function copyPlainTextSafe(text, doc, winObj, services = null) {
    const val = String(text ?? '');
    if (typeof services?.hostActions?.copyText === 'function') {
      try {
        await services.hostActions.copyText(val);
        return true;
      } catch { }
    }
    try {
      if (winObj?.navigator?.clipboard && typeof winObj.navigator.clipboard.writeText === 'function') {
        await winObj.navigator.clipboard.writeText(val);
        return true;
      }
    } catch { }
    if (doc && typeof doc.createElement === 'function') {
      try {
        const ta = doc.createElement('textarea');
        ta.value = val;
        if (ta.style) {
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
        }
        (doc.body || doc.documentElement)?.appendChild?.(ta);
        ta.select?.();
        const ok = doc.execCommand?.('copy');
        ta.remove?.();
        if (ok) return true;
      } catch { }
    }
    return false;
  }

  function navigateHostRoute(winObj, router, pathname, focusedId = '') {
    const cleanPath = String(pathname || '/');
    const segMatch = cleanPath.match(/^\/c\/([^/?#]+)$/i);
    const cascadeParam = segMatch ? decodeURIComponent(segMatch[1]) : '';
    const fullUrl = focusedId
      ? `${cleanPath}?focused=${encodeURIComponent(focusedId)}`
      : cleanPath;

    const applyHistoryFallback = () => {
      try {
        if (winObj?.history && typeof winObj.history.pushState === 'function') {
          winObj.history.pushState({}, '', fullUrl);
          if (winObj.location && typeof winObj.location === 'object') {
            try {
              if (winObj.location.pathname !== cleanPath) winObj.location.pathname = cleanPath;
              const nextSearch = focusedId ? `?focused=${encodeURIComponent(focusedId)}` : '';
              if (winObj.location.search !== nextSearch) winObj.location.search = nextSearch;
            } catch { }
          }
          if (typeof winObj.dispatchEvent === 'function') {
            const EvCtor = winObj.PopStateEvent || (typeof PopStateEvent === 'function' ? PopStateEvent : (winObj.Event || (typeof Event === 'function' ? Event : null)));
            if (EvCtor) winObj.dispatchEvent(new EvCtor('popstate'));
          }
          return true;
        }
      } catch { }
      return false;
    };

    if (router && typeof router.navigate === 'function' && cascadeParam) {
      try {
        const navOpts = focusedId
          ? {
            to: '/c/$cascadeId',
            params: { cascadeId: cascadeParam },
            search: (prev) => {
              const next = (prev && typeof prev === 'object') ? { ...prev } : {};
              next.focused = focusedId;
              return next;
            }
          }
          : {
            to: '/c/$cascadeId',
            params: { cascadeId: cascadeParam },
            search: (prev) => {
              if (!prev || typeof prev !== 'object') return {};
              const next = { ...prev };
              delete next.focused;
              return next;
            }
          };
        const ret = router.navigate(navOpts);
        if (ret && typeof ret.then === 'function') {
          ret.catch(() => { applyHistoryFallback(); });
        }
        return true;
      } catch { }
    }
    return applyHistoryFallback();
  }

  async function executeRecentHostNativeAction(actionKey, targetInfo = {}, opts = {}) {
    const doc = opts.document || targetInfo.row?.ownerDocument || (typeof document !== 'undefined' ? document : null);
    const winObj = opts.window || doc?.defaultView || (typeof window !== 'undefined' ? window : null);
    const row = targetInfo.row || null;
    const services = opts.services || resolveRecentHostServices(doc, winObj, opts, row);
    const meta = resolveRecentSessionFullMeta(targetInfo.sessionId, row, doc, winObj, services);
    const cascadeId = meta.cascadeId;
    if (!cascadeId) return { ok: false, reason: 'missing_session_id' };

    const optState = getDocOptimisticState(doc);
    const recentCtrl = getRecentControllerForDocument(doc);
    const nativeRow = findMountedNativeSidebarRow(doc, cascadeId, row);

    if (actionKey === 'rename' || actionKey === 'ag_recent_rename') {
      const input = startInlineRenameForRecentRow(row, cascadeId, {
        ...opts,
        document: doc,
        window: winObj,
        services,
        initialTitle: meta.title
      });
      return { ok: Boolean(input), action: 'rename' };
    }

    if (actionKey === 'pin-conv' || actionKey === 'ag_recent_pin_conv') {
      const nextPinned = !meta.pinned;
      optState.pinned.set(meta.normId, nextPinned);
      if (row) row.setAttribute?.('data-pinned', nextPinned ? 'true' : 'false');
      if (nativeRow) nativeRow.setAttribute?.('data-pinned', nextPinned ? 'true' : 'false');
      let invoked = false;
      if (typeof services.hostActions?.pinConversation === 'function') {
        await services.hostActions.pinConversation({ cascadeId, pinned: nextPinned });
        invoked = true;
      } else if (typeof services.hostActions?.togglePin === 'function') {
        await services.hostActions.togglePin({ cascadeId, pinned: nextPinned });
        invoked = true;
      }
      if (typeof services.agentService?.updateConversationAnnotations === 'function') {
        await services.agentService.updateConversationAnnotations({
          cascadeId,
          annotations: { pinned: nextPinned }
        });
        invoked = true;
      } else if (!invoked && nativeRow && typeof AGSidebarQuickPin !== 'undefined' && typeof AGSidebarQuickPin.invokeNativePinAction === 'function') {
        AGSidebarQuickPin.invokeNativePinAction(nativeRow, doc);
        invoked = true;
      }
      applyOptimisticReduxAnnotation(services.reduxStore, cascadeId, { pinned: nextPinned });
      if (typeof AGSidebarStatus !== 'undefined' && typeof AGSidebarStatus.invalidateHostSidebarContextCache === 'function') {
        AGSidebarStatus.invalidateHostSidebarContextCache(doc);
      }
      recentCtrl?.refresh?.();
      return { ok: true, action: 'pin-conv', pinned: nextPinned, invoked };
    }

    if (actionKey === 'pin-project' || actionKey === 'ag_recent_pin_project') {
      const nextProjectPinned = !meta.projectPinned;
      if (meta.projectKey) {
        optState.projectPinned.set(meta.projectKey, nextProjectPinned);
      }
      const payload = {
        cascadeId,
        projectId: meta.projectId,
        workspaceUri: meta.workspaceUri,
        projectName: meta.projectName,
        pinned: nextProjectPinned
      };
      if (typeof services.hostActions?.pinProject === 'function') {
        await services.hostActions.pinProject(payload);
      }
      const pms = services.projectManagementService;
      if (pms) {
        if (nextProjectPinned && typeof pms.pinProject === 'function') {
          await pms.pinProject(meta.projectId || meta.workspaceUri || payload);
        } else if (!nextProjectPinned && typeof pms.unpinProject === 'function') {
          await pms.unpinProject(meta.projectId || meta.workspaceUri || payload);
        } else if (typeof pms.setProjectPinned === 'function') {
          await pms.setProjectPinned(payload);
        } else if (typeof pms.toggleProjectPinned === 'function') {
          await pms.toggleProjectPinned(meta.projectId || meta.workspaceUri || payload);
        } else if (nextProjectPinned && typeof pms.pinWorkspace === 'function') {
          await pms.pinWorkspace(meta.workspaceUri || meta.projectId);
        } else if (!nextProjectPinned && typeof pms.unpinWorkspace === 'function') {
          await pms.unpinWorkspace(meta.workspaceUri || meta.projectId);
        }
      }
      if (services.storageService) {
        if (typeof services.storageService.setProjectPinned === 'function') {
          try { await services.storageService.setProjectPinned(payload); } catch { }
        } else if (typeof services.storageService.updateItems === 'function' && meta.projectKey) {
          try { await services.storageService.updateItems({ [`pinnedProject:${meta.projectKey}`]: nextProjectPinned }); } catch { }
        }
      }
      if (services.reduxStore && typeof services.reduxStore.dispatch === 'function') {
        try {
          services.reduxStore.dispatch({
            type: nextProjectPinned ? 'workspace/pinProject' : 'workspace/unpinProject',
            payload
          });
        } catch { }
      }
      return { ok: true, action: 'pin-project', pinned: nextProjectPinned };
    }

    if (actionKey === 'toggle-unread' || actionKey === 'ag_recent_toggle_unread') {
      const nextUnread = !meta.unread;
      optState.unread.set(meta.normId, nextUnread);
      if (row) row.setAttribute?.('data-unread', nextUnread ? 'true' : 'false');
      if (nativeRow) nativeRow.setAttribute?.('data-unread', nextUnread ? 'true' : 'false');
      if (typeof services.hostActions?.markUnread === 'function') {
        await services.hostActions.markUnread({ cascadeId, unread: nextUnread });
      } else if (typeof services.hostActions?.toggleUnread === 'function') {
        await services.hostActions.toggleUnread({ cascadeId, unread: nextUnread });
      }
      if (nextUnread && typeof services.agentService?.markConversationUnread === 'function') {
        await services.agentService.markConversationUnread({ cascadeId });
      } else if (!nextUnread && typeof services.agentService?.markConversationRead === 'function') {
        await services.agentService.markConversationRead({ cascadeId });
      } else if (typeof services.agentService?.updateConversationAnnotations === 'function') {
        await services.agentService.updateConversationAnnotations({
          cascadeId,
          annotations: { unread: nextUnread }
        });
      }
      if (services.storageService && typeof services.storageService.setConversationUnread === 'function') {
        try { await services.storageService.setConversationUnread(cascadeId, nextUnread); } catch { }
      }
      applyOptimisticReduxAnnotation(services.reduxStore, cascadeId, { unread: nextUnread });
      recentCtrl?.refresh?.();
      return { ok: true, action: 'toggle-unread', unread: nextUnread };
    }

    if (actionKey === 'copy-name' || actionKey === 'ag_recent_copy_name') {
      const copied = await copyPlainTextSafe(meta.title, doc, winObj, services);
      return { ok: copied, action: 'copy-name', text: meta.title };
    }

    if (actionKey === 'copy-id' || actionKey === 'ag_recent_copy_id') {
      const copied = await copyPlainTextSafe(cascadeId, doc, winObj, services);
      return { ok: copied, action: 'copy-id', text: cascadeId };
    }

    if (actionKey === 'copy-project' || actionKey === 'ag_recent_copy_project') {
      const text = meta.projectName || meta.workspaceName || '';
      if (!text) return { ok: false, action: 'copy-project', text: '' };
      const copied = await copyPlainTextSafe(text, doc, winObj, services);
      return { ok: copied, action: 'copy-project', text };
    }

    if (actionKey === 'copy-workspace' || actionKey === 'ag_recent_copy_workspace') {
      const text = meta.workspaceName || meta.projectName || '';
      if (!text) return { ok: false, action: 'copy-workspace', text: '' };
      const copied = await copyPlainTextSafe(text, doc, winObj, services);
      return { ok: copied, action: 'copy-workspace', text };
    }

    if (actionKey === 'fork' || actionKey === 'ag_recent_fork') {
      let forkRes = null;
      if (typeof services.hostActions?.forkConversation === 'function') {
        forkRes = await services.hostActions.forkConversation({ sourceCascadeId: cascadeId, cascadeId });
      } else if (typeof services.hostActions?.fork === 'function') {
        forkRes = await services.hostActions.fork({ sourceCascadeId: cascadeId, cascadeId });
      }
      if (!forkRes && typeof services.agentService?.forkConversation === 'function') {
        const reqPayload = {
          sourceCascadeId: cascadeId,
          targetForkWorkspace: 1
        };
        if (typeof services.agentService.getCascadeTrajectory === 'function') {
          try {
            const traj = await services.agentService.getCascadeTrajectory({ cascadeId });
            const steps = traj?.trajectory?.steps;
            if (Array.isArray(steps) && steps.length > 0) {
              const lastStep = steps[steps.length - 1];
              const rawIdx = lastStep?.metadata?.sourceTrajectoryStepInfo?.stepIndex
                ?? lastStep?.metadata?.index
                ?? lastStep?.stepIndex
                ?? (steps.length - 1);
              if (Number.isInteger(Number(rawIdx)) && Number(rawIdx) >= 0) {
                reqPayload.forkAtStepIndex = Number(rawIdx);
              }
            }
          } catch { }
        }
        forkRes = await services.agentService.forkConversation(reqPayload);
      }
      const newCascadeId = String(forkRes?.newCascadeId || forkRes?.cascadeId || '').trim();
      if (newCascadeId) {
        navigateHostRoute(winObj, services.router, `/c/${encodeURIComponent(newCascadeId)}`);
      }
      return { ok: Boolean(forkRes || newCascadeId), action: 'fork', newCascadeId };
    }

    if (
      actionKey === 'split-right' || actionKey === 'ag_recent_split_right'
      || actionKey === 'split-down' || actionKey === 'ag_recent_split_down'
    ) {
      const isDown = actionKey === 'split-down' || actionKey === 'ag_recent_split_down';
      const direction = isDown ? 'vertical' : 'horizontal';
      const dirAlias = isDown ? 'down' : 'right';

      if (isDown && typeof services.hostActions?.splitDown === 'function') {
        await services.hostActions.splitDown({ cascadeId, direction });
      } else if (!isDown && typeof services.hostActions?.splitRight === 'function') {
        await services.hostActions.splitRight({ cascadeId, direction });
      } else if (typeof services.hostActions?.splitPane === 'function') {
        await services.hostActions.splitPane({ cascadeId, direction, splitDirection: dirAlias });
      }

      let handledByHostSplit = false;
      if (services.splitPane) {
        try {
          if (isDown && typeof services.splitPane.splitDown === 'function') {
            await services.splitPane.splitDown(cascadeId);
            handledByHostSplit = true;
          } else if (!isDown && typeof services.splitPane.splitRight === 'function') {
            await services.splitPane.splitRight(cascadeId);
            handledByHostSplit = true;
          } else if (typeof services.splitPane.splitPane === 'function') {
            await services.splitPane.splitPane(cascadeId, dirAlias);
            handledByHostSplit = true;
          } else if (typeof services.splitPane.openInSplit === 'function') {
            await services.splitPane.openInSplit(cascadeId, { direction, split: dirAlias });
            handledByHostSplit = true;
          } else if (typeof services.splitPane === 'function') {
            await services.splitPane(cascadeId, dirAlias);
            handledByHostSplit = true;
          }
        } catch { }
      }

      if (!handledByHostSplit) {
        const routeSnap = meta.routeSnap;
        let activeBaseId = '';
        if (routeSnap.panes.length > 0) {
          const focusedMatch = routeSnap.focused
            ? routeSnap.panes.find((p) => normalizeSessionIdKey(p) === normalizeSessionIdKey(routeSnap.focused))
            : '';
          const candidateBase = focusedMatch || routeSnap.panes[0];
          if (normalizeSessionIdKey(candidateBase) !== meta.normId) {
            activeBaseId = candidateBase;
          } else if (routeSnap.panes.length > 1) {
            activeBaseId = routeSnap.panes.find((p) => normalizeSessionIdKey(p) !== meta.normId) || candidateBase;
          } else {
            activeBaseId = candidateBase;
          }
        } else if (services.reduxStore && typeof services.reduxStore.getState === 'function') {
          try {
            const st = services.reduxStore.getState();
            activeBaseId = String(
              st?.activeCascadeId
              || st?.currentCascadeId
              || st?.activeConversationId
              || st?.cascade?.activeCascadeId
              || ''
            ).trim();
          } catch { }
        }
        const firstPane = activeBaseId && normalizeSessionIdKey(activeBaseId) !== meta.normId
          ? activeBaseId
          : '_new';
        const nextPanes = [firstPane, cascadeId];
        if (services.reduxStore && typeof services.reduxStore.dispatch === 'function') {
          try {
            services.reduxStore.dispatch({
              type: 'multiConvoLayout/setLayout',
              payload: {
                direction,
                orientation: direction,
                splitDirection: dirAlias,
                panes: nextPanes,
                focusedCascadeId: cascadeId
              }
            });
          } catch { }
        }
        const compositePath = `/c/${encodeURIComponent(nextPanes[0])}+${encodeURIComponent(nextPanes[1])}`;
        navigateHostRoute(winObj, services.router, compositePath, cascadeId);
      }
      return { ok: true, action: isDown ? 'split-down' : 'split-right', direction };
    }

    if (actionKey === 'split-replace-new' || actionKey === 'ag_recent_split_replace_new') {
      if (typeof services.hostActions?.replaceWithNew === 'function') {
        await services.hostActions.replaceWithNew({ cascadeId });
      }
      let handled = false;
      if (services.splitPane && typeof services.splitPane.replaceWithNew === 'function') {
        try {
          await services.splitPane.replaceWithNew(cascadeId);
          handled = true;
        } catch { }
      }
      if (!handled) {
        const panes = meta.routeSnap.panes;
        if (panes.length > 1 && panes.some((p) => normalizeSessionIdKey(p) === meta.normId)) {
          const nextPanes = panes.map((p) => (normalizeSessionIdKey(p) === meta.normId ? '_new' : p));
          if (services.reduxStore && typeof services.reduxStore.dispatch === 'function') {
            try {
              services.reduxStore.dispatch({
                type: 'multiConvoLayout/setLayout',
                payload: { panes: nextPanes, focusedCascadeId: '_new' }
              });
            } catch { }
          }
          const compositePath = `/c/${nextPanes.map((p) => encodeURIComponent(p)).join('+')}`;
          navigateHostRoute(winObj, services.router, compositePath, '_new');
        } else {
          navigateHostRoute(winObj, services.router, '/c/_new');
        }
      }
      return { ok: true, action: 'split-replace-new' };
    }

    if (actionKey === 'split-remove' || actionKey === 'ag_recent_split_remove') {
      if (typeof services.hostActions?.removeFromSplit === 'function') {
        await services.hostActions.removeFromSplit({ cascadeId });
      }
      let handled = false;
      if (services.splitPane && typeof services.splitPane.removeFromSplit === 'function') {
        try {
          await services.splitPane.removeFromSplit(cascadeId);
          handled = true;
        } catch { }
      }
      if (!handled) {
        const panes = meta.routeSnap.panes;
        const remaining = panes.filter((p) => normalizeSessionIdKey(p) !== meta.normId);
        if (remaining.length >= 1) {
          if (services.reduxStore && typeof services.reduxStore.dispatch === 'function') {
            try {
              services.reduxStore.dispatch({
                type: 'multiConvoLayout/setLayout',
                payload: { panes: remaining, focusedCascadeId: remaining[0] }
              });
            } catch { }
          }
          if (remaining.length === 1) {
            navigateHostRoute(winObj, services.router, `/c/${encodeURIComponent(remaining[0])}`);
          } else {
            const compositePath = `/c/${remaining.map((p) => encodeURIComponent(p)).join('+')}`;
            navigateHostRoute(winObj, services.router, compositePath, remaining[0]);
          }
        }
      }
      return { ok: true, action: 'split-remove' };
    }

    if (actionKey === 'archive' || actionKey === 'ag_recent_archive') {
      optState.archived.add(meta.normId);
      let invoked = false;
      if (typeof services.hostActions?.archive === 'function') {
        await services.hostActions.archive({ cascadeId });
        invoked = true;
      }
      if (typeof services.agentService?.archiveConversation === 'function') {
        await services.agentService.archiveConversation({ cascadeId });
        invoked = true;
      } else if (typeof services.agentService?.updateConversationAnnotations === 'function') {
        await services.agentService.updateConversationAnnotations({
          cascadeId,
          annotations: { archived: true }
        });
        invoked = true;
      }
      if (!invoked && nativeRow) {
        const nativeArchBtn = nativeRow.querySelector?.('button[data-testid="conversation-archive-button"]');
        if (nativeArchBtn && typeof nativeArchBtn.click === 'function') {
          nativeArchBtn.click();
          invoked = true;
        }
      }
      applyOptimisticReduxAnnotation(services.reduxStore, cascadeId, { archived: true });
      if (typeof AGSidebarStatus !== 'undefined' && typeof AGSidebarStatus.invalidateHostSidebarContextCache === 'function') {
        AGSidebarStatus.invalidateHostSidebarContextCache(doc);
      }
      recentCtrl?.markSessionArchivedOrDeleted?.(cascadeId);
      return { ok: true, action: 'archive', invoked };
    }

    if (actionKey === 'delete' || actionKey === 'ag_recent_delete') {
      optState.archived.add(meta.normId);
      let invoked = false;
      if (typeof services.hostActions?.delete === 'function') {
        await services.hostActions.delete({ cascadeId });
        invoked = true;
      } else if (typeof services.hostActions?.deleteConversation === 'function') {
        await services.hostActions.deleteConversation({ cascadeId });
        invoked = true;
      }
      if (typeof services.agentService?.deleteCascadeTrajectory === 'function') {
        await services.agentService.deleteCascadeTrajectory({ cascadeId });
        invoked = true;
      } else if (typeof services.agentService?.deleteConversation === 'function') {
        await services.agentService.deleteConversation({ cascadeId });
        invoked = true;
      } else if (typeof services.agentService?.removeConversation === 'function') {
        await services.agentService.removeConversation({ cascadeId });
        invoked = true;
      }
      if (services.reduxStore && typeof services.reduxStore.dispatch === 'function') {
        try {
          services.reduxStore.dispatch({
            type: 'trajectorySummaries/removeSummary',
            payload: { cascadeId }
          });
        } catch { }
      }
      if (typeof AGSidebarStatus !== 'undefined' && typeof AGSidebarStatus.invalidateHostSidebarContextCache === 'function') {
        AGSidebarStatus.invalidateHostSidebarContextCache(doc);
      }
      recentCtrl?.markSessionArchivedOrDeleted?.(cascadeId);
      return { ok: true, action: 'delete', invoked };
    }

    return { ok: false, reason: 'unknown_action' };
  }

  function buildRecentNativeMenuSpec(sessionId, row, doc, winObj, rawLocale, opts = {}) {
    const services = opts.services || resolveRecentHostServices(doc, winObj, opts, row);
    const meta = resolveRecentSessionFullMeta(sessionId, row, doc, winObj, services);
    const msg = (id) => resolveHostNativeI18n(winObj, id, rawLocale);

    const pinConvLabel = meta.hasProject
      ? msg(meta.pinned ? HOST_NATIVE_MSG_IDS.unpinConvScoped : HOST_NATIVE_MSG_IDS.pinConvScoped)
      : msg(meta.pinned ? HOST_NATIVE_MSG_IDS.unpinConvPlain : HOST_NATIVE_MSG_IDS.pinConvPlain);

    const pinProjectLabel = msg(meta.projectPinned ? HOST_NATIVE_MSG_IDS.unpinProject : HOST_NATIVE_MSG_IDS.pinProject);
    const pinProjectDisabled = !meta.hasProject && typeof services.hostActions?.pinProject !== 'function' && !services.projectManagementService;

    const unreadLabel = msg(meta.unread ? HOST_NATIVE_MSG_IDS.markRead : HOST_NATIVE_MSG_IDS.markUnread);

    const copySubitems = [
      {
        id: 'ag_recent_copy_name',
        actionKey: 'copy-name',
        testId: 'ag-cm-recent-copy-name',
        label: msg(HOST_NATIVE_MSG_IDS.copyConvName),
        disabled: false
      },
      {
        id: 'ag_recent_copy_id',
        actionKey: 'copy-id',
        testId: 'ag-cm-recent-copy-id',
        label: msg(HOST_NATIVE_MSG_IDS.copyConvId),
        disabled: false
      },
      {
        id: 'ag_recent_copy_project',
        actionKey: 'copy-project',
        testId: 'ag-cm-recent-copy-project',
        label: msg(HOST_NATIVE_MSG_IDS.copyProjectName),
        disabled: !meta.projectName && !meta.workspaceName
      }
    ];
    if (meta.workspaceName && meta.projectName && meta.workspaceName !== meta.projectName) {
      copySubitems.push({
        id: 'ag_recent_copy_workspace',
        actionKey: 'copy-workspace',
        testId: 'ag-cm-recent-copy-workspace',
        label: msg(HOST_NATIVE_MSG_IDS.copyWorkspaceName),
        disabled: false
      });
    }

    const canRemoveSplit = meta.targetInSplit
      || meta.inSplitView
      || typeof services.hostActions?.removeFromSplit === 'function'
      || typeof services.splitPane?.removeFromSplit === 'function';

    const splitSubitems = [
      {
        id: 'ag_recent_split_right',
        actionKey: 'split-right',
        testId: 'ag-cm-recent-split-right',
        label: msg(HOST_NATIVE_MSG_IDS.splitRight),
        disabled: false
      },
      {
        id: 'ag_recent_split_down',
        actionKey: 'split-down',
        testId: 'ag-cm-recent-split-down',
        label: msg(HOST_NATIVE_MSG_IDS.splitDown),
        disabled: false
      },
      { type: 'separator' },
      {
        id: 'ag_recent_split_replace_new',
        actionKey: 'split-replace-new',
        testId: 'ag-cm-recent-split-replace-new',
        label: msg(HOST_NATIVE_MSG_IDS.splitReplaceNew),
        disabled: false
      },
      {
        id: 'ag_recent_split_remove',
        actionKey: 'split-remove',
        testId: 'ag-cm-recent-split-remove',
        label: msg(HOST_NATIVE_MSG_IDS.splitRemove),
        disabled: !canRemoveSplit
      }
    ];

    const hostItems = [
      {
        id: 'ag_recent_rename',
        actionKey: 'rename',
        testId: 'ag-cm-recent-rename',
        label: msg(HOST_NATIVE_MSG_IDS.rename),
        disabled: false
      },
      {
        id: 'ag_recent_pin_conv',
        actionKey: 'pin-conv',
        testId: 'ag-cm-recent-pin-conv',
        label: pinConvLabel,
        disabled: false
      },
      {
        id: 'ag_recent_pin_project',
        actionKey: 'pin-project',
        testId: 'ag-cm-recent-pin-project',
        label: pinProjectLabel,
        disabled: pinProjectDisabled
      },
      {
        id: 'ag_recent_toggle_unread',
        actionKey: 'toggle-unread',
        testId: 'ag-cm-recent-toggle-unread',
        label: unreadLabel,
        disabled: false
      },
      { type: 'separator' },
      {
        id: 'ag_recent_copy_menu',
        type: 'submenu',
        testId: 'ag-cm-recent-copy-trigger',
        submenuTestId: 'ag-cm-recent-copy-submenu',
        label: msg(HOST_NATIVE_MSG_IDS.copy),
        submenu: copySubitems
      },
      {
        id: 'ag_recent_fork',
        actionKey: 'fork',
        testId: 'ag-cm-recent-fork',
        label: msg(HOST_NATIVE_MSG_IDS.fork),
        disabled: false
      },
      {
        id: 'ag_recent_split_menu',
        type: 'submenu',
        testId: 'ag-cm-recent-split-trigger',
        submenuTestId: 'ag-cm-recent-split-submenu',
        label: msg(HOST_NATIVE_MSG_IDS.split),
        submenu: splitSubitems
      },
      { type: 'separator' },
      {
        id: 'ag_recent_archive',
        actionKey: 'archive',
        testId: 'ag-cm-recent-archive',
        label: msg(HOST_NATIVE_MSG_IDS.archive),
        disabled: false
      },
      {
        id: 'ag_recent_delete',
        actionKey: 'delete',
        testId: 'ag-cm-recent-delete',
        label: msg(HOST_NATIVE_MSG_IDS.deleteConv),
        danger: true,
        disabled: false
      }
    ];

    return { meta, services, hostItems };
  }

  function clampRecentLimit(raw) {
    if (raw === null || raw === undefined || raw === '') return 5;
    const n = Number(raw);
    if (!Number.isFinite(n)) return 5;
    return Math.max(1, Math.min(30, Math.round(n)));
  }

  function normalizeRecentSortBy(raw) {
    const s = String(raw || '').trim().toLowerCase();
    return VALID_SORT_BY.has(s) ? s : 'last_user_prompt';
  }

  function normalizeRecentScope(raw) {
    const s = String(raw || '').trim().toLowerCase();
    return VALID_SCOPE.has(s) ? s : 'all';
  }

  function normalizeSessionIdKey(rawId) {
    const sid = String(rawId || '').trim();
    if (!sid || sid.length > 160) return '';
    if (/[\u0000-\u001f\u007f]/.test(sid)) return '';
    if (FORBIDDEN_SESSION_ID_KEYS.has(sid.toLowerCase())) return '';
    return UUID_KEY_RE.test(sid) ? sid.toLowerCase() : sid;
  }

  function normalizeWorkspaceKey(raw) {
    if (typeof AGSidebarStatus !== 'undefined' && typeof AGSidebarStatus.normalizeWorkspaceKey === 'function') {
      return AGSidebarStatus.normalizeWorkspaceKey(raw);
    }
    const s = String(raw || '').trim();
    if (!s) return '';
    let decoded = s;
    try { decoded = decodeURIComponent(s); } catch { }
    return decoded
      .replace(/^file:\/\//i, '')
      .replace(/^\/([a-zA-Z]:)/, '$1')
      .replace(/\\/g, '/')
      .replace(/\/+$/, '')
      .toLowerCase();
  }

  function extractWorkspaceBaseName(raw) {
    const norm = normalizeWorkspaceKey(raw);
    if (!norm) return '';
    const parts = norm.split('/').filter(Boolean);
    return parts.length ? parts[parts.length - 1] : norm;
  }

  function extractDisplayProjectNameFromUri(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    let decoded = s;
    try { decoded = decodeURIComponent(s); } catch { }
    const cleaned = decoded
      .replace(/[?#].*$/, '')
      .replace(/^file:\/\//i, '')
      .replace(/^\/([a-zA-Z]:)/, '$1')
      .replace(/\\/g, '/')
      .replace(/\/+$/, '');
    const parts = cleaned.split('/').filter(Boolean);
    return parts.length ? parts[parts.length - 1] : cleaned;
  }

  function resolveEffectiveGroupLabel(rawLabel, fallbackWsUri) {
    const clean = String(rawLabel || '').trim();
    const isPinnedLabel = Boolean(clean && PINNED_GROUP_LABEL_RE.test(clean));
    if (clean && !isPinnedLabel) return clean;
    const wsName = extractDisplayProjectNameFromUri(fallbackWsUri);
    if (wsName) return wsName;
    return isPinnedLabel ? '' : clean;
  }

  function extractWorkspaceUrisListSafe(raw) {
    if (typeof AGSidebarStatus !== 'undefined' && typeof AGSidebarStatus.extractWorkspaceUrisList === 'function') {
      return AGSidebarStatus.extractWorkspaceUrisList(raw);
    }
    const out = [];
    const seen = new Set();
    const pushOne = (val) => {
      if (!val) return;
      if (Array.isArray(val)) {
        for (const item of val) pushOne(item);
        return;
      }
      if (typeof val === 'object') {
        pushOne(val.workspaceFolderAbsoluteUri || val.uri || val.path || val.workspaceUri || val.workspacePath || '');
        return;
      }
      const s = String(val).trim();
      if (!s) return;
      if (s.startsWith('[') && s.endsWith(']')) {
        try {
          const parsed = JSON.parse(s);
          if (Array.isArray(parsed)) {
            for (const item of parsed) pushOne(item);
            return;
          }
        } catch { }
      }
      const norm = normalizeWorkspaceKey(s);
      if (norm && !seen.has(norm)) {
        seen.add(norm);
        out.push(s);
      }
    };
    pushOne(raw);
    return out;
  }

  function parseTimestampMsSafe(raw) {
    if (typeof AGSidebarStatus !== 'undefined' && typeof AGSidebarStatus.parseTimestampMs === 'function') {
      return AGSidebarStatus.parseTimestampMs(raw);
    }
    if (raw === null || raw === undefined || raw === '') return 0;
    if (typeof raw === 'number') {
      if (!Number.isFinite(raw) || raw <= 0) return 0;
      const ms = raw < 1e11 ? Math.round(raw * 1000) : Math.round(raw);
      return ms >= 86400000 ? ms : 0;
    }
    if (typeof raw === 'object') {
      const sec = Number(raw.seconds ?? raw.secs);
      if (Number.isFinite(sec) && sec > 0) {
        const nanos = Number(raw.nanos ?? raw.nanoseconds ?? 0);
        const ms = Math.round(sec * 1000 + (Number.isFinite(nanos) ? nanos / 1e6 : 0));
        return ms >= 86400000 ? ms : 0;
      }
      return 0;
    }
    const str = String(raw).trim();
    if (!str) return 0;
    if (/^\d+(?:\.\d+)?$/.test(str)) {
      const n = Number(str);
      if (!Number.isFinite(n) || n <= 0) return 0;
      const ms = n < 1e11 ? Math.round(n * 1000) : Math.round(n);
      return ms >= 86400000 ? ms : 0;
    }
    if (/^000[01]-/.test(str)) return 0;
    let parsed = Date.parse(str);
    if (!Number.isFinite(parsed)) {
      const m = str.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(?:\.(\d+))?([Zz]|[+-]\d{2}:?\d{2})?$/);
      if (m) {
        const frac = m[3] ? `.${m[3].slice(0, 3).padEnd(3, '0')}` : '';
        const tz = m[4] ? (m[4] === 'z' ? 'Z' : m[4]) : 'Z';
        parsed = Date.parse(`${m[1]}T${m[2]}${frac}${tz}`);
      }
    }
    return Number.isFinite(parsed) && parsed >= 86400000 ? Math.round(parsed) : 0;
  }

  function resolveEffectiveLastPromptMs(item) {
    if (!item || typeof item !== 'object') return 0;
    const promptMs = Number(item.lastUserPromptMs || 0);
    if (Number.isFinite(promptMs) && promptMs > 0) return promptMs;
    const createdMs = Number(item.createdAtMs || 0);
    if (Number.isFinite(createdMs) && createdMs > 0) return createdMs;
    const activeMs = Number(item.lastActiveMs || 0);
    if (Number.isFinite(activeMs) && activeMs > 0) return activeMs;
    return 0;
  }

  function resolveRecentDisplayTimeMs(item, sortBy) {
    if (!item || typeof item !== 'object') return 0;
    if (sortBy === 'created_at') {
      const createdMs = Number(item.createdAtMs || 0);
      if (Number.isFinite(createdMs) && createdMs > 0) return createdMs;
      return resolveEffectiveLastPromptMs(item);
    }
    if (sortBy === 'last_active') {
      const activeMs = Number(item.lastActiveMs || 0);
      return Number.isFinite(activeMs) && activeMs > 0 ? activeMs : 0;
    }
    return resolveEffectiveLastPromptMs(item);
  }

  function getSidebarRecentCopy(lang) {
    const norm = String(lang || 'zh-CN');
    if (typeof __AG_LOCALIZE_DICT__ === 'function') {
      return __AG_LOCALIZE_DICT__(norm, SIDEBAR_RECENT_I18N, 'sidebarRecent');
    }
    return SIDEBAR_RECENT_I18N[norm] || SIDEBAR_RECENT_I18N.en;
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

  function formatRelativeTimeCompact(tsMs, nowMs, copy) {
    const ts = Number(tsMs || 0);
    if (!Number.isFinite(ts) || ts <= 0) return '';
    const diffMs = Math.max(0, Number(nowMs || Date.now()) - ts);
    const sec = Math.floor(diffMs / 1000);
    if (sec < 45) return copy.relNow || 'now';
    if (sec < 60) return formatStr(copy.relSec || '{n}s', { n: sec });
    const min = Math.floor(sec / 60);
    if (min < 60) return formatStr(copy.relMin || '{n}m', { n: min });
    const hr = Math.floor(min / 60);
    if (hr < 24) return formatStr(copy.relHour || '{n}h', { n: hr });
    const day = Math.floor(hr / 24);
    if (day < 14) return formatStr(copy.relDay || '{n}d', { n: day });
    const wk = Math.floor(day / 7);
    return formatStr(copy.relWeek || '{n}w', { n: wk });
  }

  function markPluginOwned(node) {
    if (!node) return;
    if (typeof markPluginOwnedNode === 'function') {
      try { markPluginOwnedNode(node); } catch { }
    } else if (typeof globalThis.__AG_MARK_PLUGIN_NODE__ === 'function') {
      try { globalThis.__AG_MARK_PLUGIN_NODE__(node); } catch { }
    } else {
      try { node.setAttribute?.('data-ag-plugin-i18n', 'true'); } catch { }
      try { node.classList?.add?.('ag-i18n-skip-editor-instance'); } catch { }
    }
    try { node.setAttribute?.('data-ag-ws-owned', 'true'); } catch { }
  }

  function setAttrIfChanged(el, attrName, value) {
    if (!el) return false;
    const nextVal = String(value ?? '');
    if (typeof el.getAttribute === 'function' && el.getAttribute(attrName) === nextVal) {
      return false;
    }
    try { el.setAttribute?.(attrName, nextVal); } catch { }
    return true;
  }

  function getExplicitStatusSafe(statusMap, sid) {
    if (typeof AGSidebarStatus !== 'undefined' && typeof AGSidebarStatus.getExplicitStatusFromMap === 'function') {
      return AGSidebarStatus.getExplicitStatusFromMap(statusMap, sid);
    }
    if (!statusMap || typeof statusMap !== 'object') return null;
    const norm = normalizeSessionIdKey(sid);
    const rawKey = typeof sid === 'string' ? sid : String(sid || '');
    const rec = (norm && Object.prototype.hasOwnProperty.call(statusMap, norm) ? statusMap[norm] : null)
      || (norm && rawKey && Object.prototype.hasOwnProperty.call(statusMap, rawKey) ? statusMap[rawKey] : null)
      || null;
    if (!rec) return null;
    return typeof rec === 'string' ? rec : (rec.status || null);
  }

  function getStatusLabelSafe(status, lang) {
    if (typeof AGStatusPill !== 'undefined' && typeof AGStatusPill.getStatusLabel === 'function') {
      return AGStatusPill.getStatusLabel(status, lang);
    }
    return String(status || '');
  }

  function buildStatusSvgSafe(size) {
    if (typeof AGStatusPill !== 'undefined' && typeof AGStatusPill.buildFaceSvgInner === 'function') {
      return AGStatusPill.buildFaceSvgInner(size);
    }
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8" fill="currentColor"/></svg>`;
  }

  function getStatusPriorityWeight(status) {
    if (!status) return 0;
    return STATUS_PRIORITY_WEIGHT[status] || 0;
  }

  function matchesWorkspace(item, activeWs) {
    if (!activeWs) return false;
    const targetUri = normalizeWorkspaceKey(activeWs.uri || activeWs.path || '');
    const targetLabel = String(activeWs.label || '').trim().toLowerCase();
    const targetGroupId = String(activeWs.groupId || '').trim().toLowerCase();
    const targetBase = targetUri ? extractWorkspaceBaseName(targetUri) : targetLabel;

    const itemUris = extractWorkspaceUrisListSafe([item.workspaceUris, item.workspaceUri]);
    const itemLabel = String(item.groupLabel || '').trim().toLowerCase();
    const itemGroupId = String(item.groupId || '').trim().toLowerCase();

    for (const rawItemUri of itemUris) {
      const normItemUri = normalizeWorkspaceKey(rawItemUri);
      if (targetUri && normItemUri && normItemUri === targetUri) return true;
      const base = extractWorkspaceBaseName(normItemUri);
      if (targetBase && base && base === targetBase) return true;
    }
    if (targetGroupId && itemGroupId && itemGroupId === targetGroupId) return true;
    if (targetLabel && itemLabel && itemLabel === targetLabel) return true;
    if (targetBase && itemLabel && itemLabel === targetBase) return true;
    return false;
  }

  function selectRecentSessions(candidates, statusMap, config = {}) {
    const limit = clampRecentLimit(config.limit);
    const sortBy = normalizeRecentSortBy(config.sortBy);
    const scope = normalizeRecentScope(config.scope);
    const archivedSet = config.archivedSet instanceof Set ? config.archivedSet : new Set();
    const activeWorkspace = config.activeWorkspace || null;

    const cleanCandidates = [];
    const seen = new Set();
    const rawList = Array.isArray(candidates) ? candidates : [];
    for (let i = 0; i < rawList.length; i += 1) {
      const c = rawList[i];
      if (!c) continue;
      const rawId = String(c.id || c.cascadeId || '').trim();
      const normId = normalizeSessionIdKey(rawId);
      if (!normId || seen.has(normId) || archivedSet.has(normId) || c.archived === true || c.deleted === true) {
        continue;
      }
      seen.add(normId);
      const status = c.status !== undefined ? c.status : getExplicitStatusSafe(statusMap, rawId);
      const lastActiveMs = parseTimestampMsSafe(c.lastActiveMs ?? c.lastModifiedTime ?? c.updatedAt);
      const lastUserPromptMs = parseTimestampMsSafe(
        c.lastUserPromptMs
        ?? c.lastUserInputTime
        ?? c.last_user_input_time
        ?? c.lastUserPromptTime
        ?? c.lastUserPromptAt
      );
      const createdAtMs = parseTimestampMsSafe(c.createdAtMs ?? c.createdTime ?? c.createdAt);
      const wsList = extractWorkspaceUrisListSafe([c.workspaceUris, c.workspaceUri]);
      cleanCandidates.push({
        id: rawId,
        normId,
        title: String(c.title || rawId.slice(0, 8)).trim() || rawId.slice(0, 8),
        groupLabel: String(c.groupLabel || '').trim(),
        groupId: String(c.groupId || '').trim(),
        workspaceUri: wsList[0] || String(c.workspaceUri || '').trim(),
        workspaceUris: wsList,
        pinned: Boolean(c.pinned),
        status: status || null,
        lastActiveMs,
        lastUserPromptMs,
        createdAtMs,
        orderIndex: Number.isFinite(Number(c.orderIndex)) ? Number(c.orderIndex) : i
      });
    }

    let pool = cleanCandidates;
    let scopeFallback = false;
    if (scope === 'current_project') {
      const hasActiveWs = Boolean(
        activeWorkspace
        && (String(activeWorkspace.uri || activeWorkspace.path || '').trim()
          || String(activeWorkspace.label || '').trim()
          || String(activeWorkspace.groupId || '').trim())
      );
      const anyItemHasWorkspaceMeta = cleanCandidates.some((it) => Boolean(it.workspaceUri || (it.workspaceUris && it.workspaceUris.length > 0) || it.groupLabel || it.groupId));
      if (!hasActiveWs || !anyItemHasWorkspaceMeta) {
        scopeFallback = true;
      } else {
        pool = cleanCandidates.filter((it) => matchesWorkspace(it, activeWorkspace));
      }
    }

    const sorted = pool.slice().sort((a, b) => {
      if (sortBy === 'status_priority') {
        const pDiff = getStatusPriorityWeight(b.status) - getStatusPriorityWeight(a.status);
        if (pDiff !== 0) return pDiff;
        const uDiff = resolveEffectiveLastPromptMs(b) - resolveEffectiveLastPromptMs(a);
        if (uDiff !== 0) return uDiff;
        const cDiff = b.createdAtMs - a.createdAtMs;
        if (cDiff !== 0) return cDiff;
      } else if (sortBy === 'created_at') {
        const cDiff = b.createdAtMs - a.createdAtMs;
        if (cDiff !== 0) return cDiff;
        const uDiff = resolveEffectiveLastPromptMs(b) - resolveEffectiveLastPromptMs(a);
        if (uDiff !== 0) return uDiff;
      } else if (sortBy === 'last_active') {
        const aDiff = b.lastActiveMs - a.lastActiveMs;
        if (aDiff !== 0) return aDiff;
        const cDiff = b.createdAtMs - a.createdAtMs;
        if (cDiff !== 0) return cDiff;
      } else {
        const uDiff = resolveEffectiveLastPromptMs(b) - resolveEffectiveLastPromptMs(a);
        if (uDiff !== 0) return uDiff;
        const cDiff = b.createdAtMs - a.createdAtMs;
        if (cDiff !== 0) return cDiff;
      }
      if (a.orderIndex !== b.orderIndex) return a.orderIndex - b.orderIndex;
      return a.normId.localeCompare(b.normId);
    });

    return {
      items: sorted.slice(0, limit),
      allSorted: sorted,
      totalEligible: sorted.length,
      limit,
      sortBy,
      scope,
      scopeFallback
    };
  }

  function isElementHiddenOrClosed(el) {
    if (!el || el.nodeType !== 1 || el.isConnected === false) return true;
    if (el.hidden === true) return true;
    if (el.getAttribute?.('data-state') === 'closed') return true;
    if (el.getAttribute?.('aria-hidden') === 'true') return true;
    if (el.style && (el.style.display === 'none' || el.style.visibility === 'hidden')) return true;
    return false;
  }

  const NATIVE_MENU_CANDIDATE_SELECTOR = [
    '[role="menu"]',
    '[role="dialog"]',
    '[data-radix-menu-content]',
    '[data-radix-popover-content]',
    '[data-slot="popover-content"]',
    '[data-slot="dropdown-menu-content"]',
    '[data-radix-popper-content-wrapper] > *'
  ].join(', ');

  const CHAT_STREAM_TESTIDS = new Set(['conversation-view', 'chat-pane', 'message-list']);
  const CHAT_STREAM_TAGS = new Set(['PRE', 'CODE']);
  const CHAT_STREAM_MRU_MAX = 8;
  const MINIMIZED_SCREEN_COORD_THRESHOLD = -30000;

  function isWindowMinimizedOffscreen(winObj) {
    if (!winObj) return false;
    try {
      const sx = winObj.screenX;
      if (sx !== undefined && sx !== null && sx !== '') {
        const nx = Number(sx);
        if (Number.isFinite(nx) && nx <= MINIMIZED_SCREEN_COORD_THRESHOLD) return true;
      }
      const sy = winObj.screenY;
      if (sy !== undefined && sy !== null && sy !== '') {
        const ny = Number(sy);
        if (Number.isFinite(ny) && ny <= MINIMIZED_SCREEN_COORD_THRESHOLD) return true;
      }
    } catch { }
    return false;
  }

  function isChatStreamContainerNode(el) {
    if (!el || el.nodeType !== 1) return false;
    const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
    if (tag && CHAT_STREAM_TAGS.has(tag)) return true;
    const tid = typeof el.getAttribute === 'function' ? el.getAttribute('data-testid') : '';
    if (tid && CHAT_STREAM_TESTIDS.has(tid)) return true;
    if (el.classList && typeof el.classList.contains === 'function') {
      if (el.classList.contains('markdown-body') || el.classList.contains('prose')) return true;
    } else {
      const cls = typeof el.className === 'string' ? el.className : '';
      if (cls && /(?:^|\s)(?:markdown-body|prose)(?:\s|$)/.test(cls)) return true;
    }
    return false;
  }

  function isNativePortalOrMenuNode(el) {
    if (!el || el.nodeType !== 1) return false;
    if (typeof el.getAttribute === 'function') {
      const role = el.getAttribute('role');
      if (role === 'menu' || role === 'dialog') return true;
      const slot = el.getAttribute('data-slot');
      if (slot === 'popover-content' || slot === 'dropdown-menu-content') return true;
    }
    if (typeof el.hasAttribute === 'function') {
      if (
        el.hasAttribute('data-radix-menu-content')
        || el.hasAttribute('data-radix-popover-content')
        || el.hasAttribute('data-radix-popper-content-wrapper')
      ) {
        return true;
      }
    }
    return false;
  }

  function hasChildElements(node) {
    if (!node) return false;
    if (typeof node.childElementCount === 'number') {
      return node.childElementCount > 0;
    }
    if (node.children && typeof node.children.length === 'number') {
      return node.children.length > 0;
    }
    return true;
  }

  function createChatStreamSubtreeDetector(ownerDoc) {
    const cache = new WeakMap();
    const mruList = [];
    const mruSet = new Set();

    function rememberContainer(container) {
      if (!container || container.isConnected === false) return;
      if (mruSet.has(container)) {
        const idx = mruList.indexOf(container);
        if (idx > 0) {
          mruList.splice(idx, 1);
          mruList.unshift(container);
        }
        return;
      }
      for (let i = mruList.length - 1; i >= 0; i -= 1) {
        if (mruList[i].isConnected === false) {
          mruSet.delete(mruList[i]);
          mruList.splice(i, 1);
        }
      }
      mruList.unshift(container);
      mruSet.add(container);
      while (mruList.length > CHAT_STREAM_MRU_MAX) {
        const evicted = mruList.pop();
        mruSet.delete(evicted);
      }
    }

    function isInsideChatStreamSubtree(node) {
      if (!node || typeof node !== 'object') return false;
      const el = node.nodeType === 1 ? node : (node.parentElement || node.parentNode || null);
      if (!el || el.nodeType !== 1) return false;
      const docRef = ownerDoc || el.ownerDocument || null;
      if (el === docRef?.body || el === docRef?.documentElement) return false;
      const topTag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
      if (topTag === 'BODY' || topTag === 'HTML') return false;

      const parentRef = el.parentElement || el.parentNode || null;
      const cached = cache.get(el);
      if (cached && cached.parent === parentRef) {
        if (cached.inside) {
          if (cached.container && cached.container.isConnected !== false) {
            return true;
          }
        } else if (!isChatStreamContainerNode(el)) {
          return false;
        }
      }

      let cur = el;
      let guard = 0;
      let matchedContainer = null;
      const trail = [];
      while (cur && cur.nodeType === 1 && guard < 48) {
        if (cur === docRef?.body || cur === docRef?.documentElement) break;
        const curTag = typeof cur.tagName === 'string' ? cur.tagName.toUpperCase() : '';
        if (curTag === 'BODY' || curTag === 'HTML') break;
        if (isNativePortalOrMenuNode(cur)) {
          matchedContainer = null;
          break;
        }
        if (mruSet.has(cur)) {
          if (cur.isConnected !== false) {
            matchedContainer = cur;
            break;
          }
          mruSet.delete(cur);
          const idx = mruList.indexOf(cur);
          if (idx >= 0) mruList.splice(idx, 1);
        }
        if (cur !== el) {
          const curParent = cur.parentElement || cur.parentNode || null;
          const curHit = cache.get(cur);
          if (curHit && curHit.parent === curParent) {
            if (curHit.inside && curHit.container && curHit.container.isConnected !== false) {
              matchedContainer = curHit.container;
              break;
            }
            if (!curHit.inside && !isChatStreamContainerNode(cur)) {
              matchedContainer = null;
              break;
            }
          }
        }
        if (isChatStreamContainerNode(cur)) {
          matchedContainer = cur;
          rememberContainer(cur);
          break;
        }
        trail.push(cur);
        cur = cur.parentElement || cur.parentNode || null;
        guard += 1;
      }

      const inside = Boolean(matchedContainer);
      if (inside && matchedContainer) {
        const mcParent = matchedContainer.parentElement || matchedContainer.parentNode || null;
        cache.set(matchedContainer, { parent: mcParent, inside: true, container: matchedContainer });
      }
      for (let i = 0; i < trail.length; i += 1) {
        const t = trail[i];
        cache.set(t, {
          parent: t.parentElement || t.parentNode || null,
          inside,
          container: matchedContainer
        });
      }
      return inside;
    }

    function clear() {
      mruList.length = 0;
      mruSet.clear();
    }

    return { isInsideChatStreamSubtree, clear };
  }

  const defaultChatStreamDetector = createChatStreamSubtreeDetector(null);

  function isInsideChatStreamSubtree(node) {
    return defaultChatStreamDetector.isInsideChatStreamSubtree(node);
  }

  function detectNativeSidebarCustomizerMenu(node, win) {
    if (!node || node.nodeType !== 1 || isElementHiddenOrClosed(node)) return false;
    if (node.getAttribute?.('data-ag-ws-owned') === 'true') return false;
    if (node.getAttribute?.('data-testid') === SUBMENU_TESTID) return false;
    if (typeof node.closest === 'function' && node.closest('#ag-context-meter, [data-ag-ws-owned="true"]')) return false;

    const role = String(node.getAttribute?.('role') || '').toLowerCase();
    const dataSlot = String(node.getAttribute?.('data-slot') || '').toLowerCase();
    const parentIsPopperWrapper = Boolean(node.parentElement && node.parentElement.hasAttribute?.('data-radix-popper-content-wrapper'));
    const isMenuLike = role === 'menu'
      || role === 'dialog'
      || node.hasAttribute?.('data-radix-menu-content')
      || node.hasAttribute?.('data-radix-popover-content')
      || dataSlot === 'popover-content'
      || dataSlot === 'dropdown-menu-content'
      || parentIsPopperWrapper
      || String(node.getAttribute?.('data-testid') || '').toLowerCase().includes('sidebar-customize');
    if (!isMenuLike) return false;

    if (typeof node.querySelector === 'function') {
      if (node.querySelector('[data-testid="conversation-pin-menu-item"], [data-testid="conversation-archive-menu-item"], [data-testid="conversation-delete-menu-item"], [data-testid="conversation-rename-menu-item"]')) {
        return false;
      }
    }

    const fullText = String(node.textContent || '').replace(/\s+/g, ' ').trim();
    if (!fullText || fullText.length > 2400) return false;

    let fingerprintHits = 0;
    if (NATIVE_CUSTOMIZER_GROUP_SORT_RE.test(fullText)) fingerprintHits += 1;
    if (NATIVE_CUSTOMIZER_FILTER_RE.test(fullText)) fingerprintHits += 1;
    if (NATIVE_CUSTOMIZER_ADVANCED_RE.test(fullText)) fingerprintHits += 1;
    if (fingerprintHits < 2 || !NATIVE_CUSTOMIZER_STRONG_RE.test(fullText)) return false;

    if (SINGLE_ROW_KEBAB_RE.test(fullText) && SINGLE_ROW_DELETE_RE.test(fullText) && !NATIVE_CUSTOMIZER_GROUP_SORT_RE.test(fullText)) {
      return false;
    }

    if (typeof node.getBoundingClientRect === 'function') {
      try {
        const rect = node.getBoundingClientRect();
        if (rect && rect.width > 0 && rect.height > 0) {
          const vw = Number(win?.innerWidth || 1280);
          if (rect.width > 460) return false;
          if (rect.left > Math.max(480, vw * 0.52)) return false;
        }
      } catch { }
    }
    return true;
  }

  function detectNativeAutoPinEnabled(menuEl) {
    if (!menuEl || typeof menuEl.querySelectorAll !== 'function') return false;
    const isSwitchChecked = (sw) => Boolean(
      sw
      && (sw.checked === true
        || sw.getAttribute?.('aria-checked') === 'true'
        || sw.getAttribute?.('data-state') === 'checked')
    );
    const switchSel = '[role="switch"], [role="checkbox"], input[type="checkbox"]';
    const items = Array.from(menuEl.querySelectorAll('[role="menuitem"], [role="menuitemcheckbox"], [role="switch"], label, div, button') || []);
    let bestRow = null;
    let bestLen = Infinity;
    for (const el of items) {
      if (!el || el.getAttribute?.('data-ag-ws-owned') === 'true') continue;
      const txt = String(el.textContent || '').replace(/\s+/g, ' ').trim();
      if (!txt || txt.length > 96 || !NATIVE_CUSTOMIZER_AUTOPIN_RE.test(txt)) continue;
      const isSelfSwitch = el.getAttribute?.('role') === 'switch'
        || el.getAttribute?.('role') === 'menuitemcheckbox'
        || el.getAttribute?.('aria-checked') !== null;
      const childSwitches = typeof el.querySelectorAll === 'function'
        ? Array.from(el.querySelectorAll(switchSel) || [])
        : [];
      if (!isSelfSwitch && childSwitches.length !== 1) continue;
      if (txt.length < bestLen) {
        bestLen = txt.length;
        bestRow = { el, isSelfSwitch, sw: childSwitches[0] || null };
      }
    }
    if (!bestRow) return false;
    if (bestRow.isSelfSwitch && isSwitchChecked(bestRow.el)) return true;
    return isSwitchChecked(bestRow.sw);
  }

  function isDecorSwitchElement(el) {
    if (!el || el.nodeType !== 1) return false;
    const role = String(el.getAttribute?.('role') || '').toLowerCase();
    if (role === 'switch' || role === 'checkbox' || role === 'menuitemcheckbox') return true;
    const ariaChecked = el.getAttribute?.('aria-checked');
    if (ariaChecked === 'true' || ariaChecked === 'false') return true;
    const dataState = el.getAttribute?.('data-state');
    if (dataState === 'checked' || dataState === 'unchecked') return true;
    if (String(el.tagName || '').toUpperCase() === 'INPUT' && String(el.type || '').toLowerCase() === 'checkbox') return true;
    return false;
  }

  function isDecorSwitchChecked(sw) {
    return Boolean(
      sw
      && (sw.checked === true
        || sw.getAttribute?.('aria-checked') === 'true'
        || sw.getAttribute?.('data-state') === 'checked')
    );
  }

  function hasClosedOrHiddenAncestor(el, stopRoot = null) {
    let cur = el;
    let guard = 0;
    while (cur && cur !== stopRoot && guard < 12) {
      if (isElementHiddenOrClosed(cur)) return true;
      cur = cur.parentElement;
      guard += 1;
    }
    return false;
  }

  const CUSTOMIZE_DISPLAY_SWITCH_CHILD_SELECTOR = '[role="switch"], [role="checkbox"], [role="menuitemcheckbox"], input[type="checkbox"], [aria-checked="true"], [aria-checked="false"], [data-state="checked"], [data-state="unchecked"]';

  function resolveCustomizeDisplaySwitchElement(node, stopRoot = null) {
    if (!node || node.nodeType !== 1) return null;
    if (isDecorSwitchElement(node)) return node;
    const childSw = typeof node.querySelector === 'function'
      ? node.querySelector(CUSTOMIZE_DISPLAY_SWITCH_CHILD_SELECTOR)
      : null;
    if (childSw) return childSw;
    let cur = node.parentElement;
    let guard = 0;
    while (cur && cur !== stopRoot && guard < 3) {
      if (isDecorSwitchElement(cur)) return cur;
      cur = cur.parentElement;
      guard += 1;
    }
    return null;
  }

  function collectCustomizeDisplaySwitchEntries(rootEl) {
    if (!rootEl || typeof rootEl.querySelectorAll !== 'function') return [];
    const displayNodes = Array.from(rootEl.querySelectorAll(CUSTOMIZE_DISPLAY_SWITCH_SELECTOR) || []);
    if (displayNodes.length === 0) return [];
    const entries = [];
    const seenSwitches = new Set();
    for (let i = 0; i < displayNodes.length; i += 1) {
      const node = displayNodes[i];
      if (!node || node.getAttribute?.('data-ag-ws-owned') === 'true') continue;
      if (hasClosedOrHiddenAncestor(node, rootEl === node ? null : rootEl)) continue;
      const switchEl = resolveCustomizeDisplaySwitchElement(node, rootEl === node ? null : rootEl);
      if (!switchEl || seenSwitches.has(switchEl)) continue;
      seenSwitches.add(switchEl);
      entries.push({
        node,
        switchEl,
        testId: String(node.getAttribute?.('data-testid') || switchEl.getAttribute?.('data-testid') || '').trim(),
        checked: isDecorSwitchChecked(switchEl)
      });
    }
    return entries;
  }

  function readCustomizeDisplaySwitchesState(rootEl) {
    const entries = collectCustomizeDisplaySwitchEntries(rootEl);
    if (entries.length === 0) return null;
    return entries.some((entry) => entry.checked);
  }

  function detectNativeDecorationsEnabled(menuEl) {
    if (!menuEl || typeof menuEl.querySelectorAll !== 'function') return null;
    const displaySubmenuState = readCustomizeDisplaySwitchesState(menuEl);
    if (typeof displaySubmenuState === 'boolean') return displaySubmenuState;
    const switchSel = '[role="switch"], [role="checkbox"], input[type="checkbox"]';
    const items = Array.from(menuEl.querySelectorAll('[role="menuitem"], [role="menuitemcheckbox"], [role="switch"], label, div, button') || []);
    let bestRow = null;
    let bestLen = Infinity;
    for (const el of items) {
      if (!el || el.getAttribute?.('data-ag-ws-owned') === 'true') continue;
      const txt = String(el.textContent || '').replace(/\s+/g, ' ').trim();
      if (!txt || txt.length > 96 || !NATIVE_CUSTOMIZER_DECORATIONS_RE.test(txt)) continue;
      const isSelfSwitch = el.getAttribute?.('role') === 'switch'
        || el.getAttribute?.('role') === 'menuitemcheckbox'
        || el.getAttribute?.('aria-checked') !== null;
      const childSwitches = typeof el.querySelectorAll === 'function'
        ? Array.from(el.querySelectorAll(switchSel) || [])
        : [];
      if (!isSelfSwitch && childSwitches.length !== 1) continue;
      if (txt.length < bestLen) {
        bestLen = txt.length;
        bestRow = { el, isSelfSwitch, sw: childSwitches[0] || null };
      }
    }
    if (!bestRow) return null;
    if (bestRow.isSelfSwitch) return isDecorSwitchChecked(bestRow.el);
    return isDecorSwitchChecked(bestRow.sw);
  }

  const ALLOWED_DECOR_HTML_TAGS = new Set(['SPAN', 'DIV']);
  const FLATTEN_DECOR_HTML_TAGS = new Set(['BUTTON', 'A', 'I', 'SMALL', 'STRONG', 'EM', 'LABEL']);
  const ALLOWED_DECOR_SVG_TAGS = new Set(['SVG', 'G', 'PATH', 'CIRCLE', 'RECT', 'LINE', 'POLYLINE', 'POLYGON', 'ELLIPSE']);
  const ALLOWED_DECOR_HTML_ATTRS = new Set(['class', 'title', 'aria-label', 'aria-hidden', 'data-status', 'data-state']);
  const ALLOWED_DECOR_SVG_ATTRS = new Set([
    'viewBox', 'viewbox', 'width', 'height', 'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin',
    'stroke-opacity', 'fill-opacity', 'stroke-dasharray', 'stroke-miterlimit',
    'd', 'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'points', 'transform', 'opacity',
    'fill-rule', 'clip-rule', 'class', 'aria-hidden'
  ]);
  const ALLOWED_DECOR_STYLE_PROPS = new Set(['color', 'fill', 'stroke', 'opacity', 'width', 'height']);
  const UNSAFE_CSS_VALUE_RE = /url\s*\(|expression\s*\(|javascript:|data:|@import|behavior\s*:/i;
  const SAFE_DECOR_TRANSFORM_RE = /^(?:(?:translate|scale|rotate|skewX|skewY|matrix)\s*\(\s*[-+]?(?:\d+\.?\d*|\.\d+)(?:[\s,]+[-+]?(?:\d+\.?\d*|\.\d+)){0,5}\s*\)\s*)+$/;
  const SENSITIVE_DECOR_TEXT_RE = /(?:gh[pousr]_[A-Za-z0-9_]{12,}|github_pat_[A-Za-z0-9_]{12,}|Bearer\s+[A-Za-z0-9._~+/=-]{8,}|AIza[0-9A-Za-z_-]{20,}|sk-[A-Za-z0-9_-]{16,}|https?:\/\/[^\s]+|(?:www\.)?github\.com\/[^/\s?#]+\/[^/\s?#]+|\b[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+#\d+\b|file:\/\/|[A-Za-z]:[\\/][^\s]+|\/(?:Users|home|root|var|tmp|etc)\/[^\s]+)/i;
  const SIDEBAR_DECORATIONS_CHANGED_EVENT = 'ag:sidebar-decorations-changed';
  const GITHUB_PR_URL_RE = /(?:https?:\/\/)?(?:www\.)?github\.com\/([^/\s?#]+)\/([^/\s?#]+)\/pull\/(\d+)/i;
  const GITHUB_PR_SHORTHAND_RE = /^([a-z0-9_.-]+)\/([a-z0-9_.-]+)(?:#|\/pull\/)(\d+)$/i;
  const PR_REVIEW_STATE_PRIORITY = Object.freeze({ open: 4, draft: 3, merged: 2, closed: 1 });
  const SYNTHESIZED_PR_SPEC_CACHE = new Map();
  const SYNTHESIZED_PR_SIG_SET = new Set();

  function computeStableFingerprintHex(rawInput, prefix = '') {
    const s = String(rawInput == null ? '' : rawInput);
    if (!s) return '';
    let h1 = 0x811c9dc5;
    let h2 = 0x01000193;
    for (let i = 0; i < s.length; i += 1) {
      const ch = s.charCodeAt(i);
      h1 ^= ch;
      h1 = Math.imul(h1, 0x01000193) >>> 0;
      h2 ^= (ch ^ (i & 0xff));
      h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
    }
    const hex = `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
    return prefix ? `${prefix}${hex}` : hex;
  }

  function normalizePrRefLookupKeys(item) {
    const keys = new Set();
    let fingerprintKey = '';
    const addStringRef = (rawStr) => {
      const cleaned = String(rawStr || '').trim().toLowerCase();
      if (!cleaned) return '';
      keys.add(cleaned);
      const trimmedSlash = cleaned.replace(/[?#].*$/, '').replace(/\/+$/, '');
      if (trimmedSlash && trimmedSlash !== cleaned) keys.add(trimmedSlash);
      const urlMatch = cleaned.match(GITHUB_PR_URL_RE);
      if (urlMatch) {
        const canonical = `https://github.com/${urlMatch[1].toLowerCase()}/${urlMatch[2].toLowerCase()}/pull/${urlMatch[3]}`;
        keys.add(canonical);
        keys.add(`${urlMatch[1].toLowerCase()}/${urlMatch[2].toLowerCase()}#${urlMatch[3]}`);
      } else {
        const shortMatch = cleaned.match(GITHUB_PR_SHORTHAND_RE);
        if (shortMatch) {
          const canonical = `https://github.com/${shortMatch[1].toLowerCase()}/${shortMatch[2].toLowerCase()}/pull/${shortMatch[3]}`;
          keys.add(canonical);
          keys.add(`${shortMatch[1].toLowerCase()}/${shortMatch[2].toLowerCase()}#${shortMatch[3]}`);
        }
      }
      return cleaned;
    };

    if (typeof item === 'string') {
      fingerprintKey = addStringRef(item);
    } else if (item && typeof item === 'object' && !Array.isArray(item)) {
      const direct = item.url
        || item.html_url
        || item.htmlUrl
        || item.prUrl
        || item.pr_url
        || item.pullRequestUrl
        || item.pull_request_url
        || item.reviewUrl
        || item.review_url
        || item.uri
        || item.codeReviewId
        || item.code_review_id
        || item.id
        || item.githubPr?.url
        || item.github_pr?.url
        || item.pullRequest?.url
        || item.pullRequest?.html_url
        || item.pull_request?.url
        || item.pull_request?.html_url
        || '';
      if (direct) {
        fingerprintKey = addStringRef(direct);
      }
      let owner = String(
        item.owner
        || item.repoOwner
        || item.repo_owner
        || item.githubPr?.owner
        || item.github_pr?.owner
        || item.pullRequest?.owner
        || item.pull_request?.owner
        || item.repository?.owner?.login
        || (typeof item.repository?.owner === 'string' ? item.repository.owner : '')
        || ''
      ).trim().toLowerCase();
      let repo = String(
        item.repo
        || item.repoName
        || item.repo_name
        || item.githubPr?.repo
        || item.github_pr?.repo
        || item.pullRequest?.repo
        || item.pull_request?.repo
        || item.repository?.name
        || ''
      ).trim().toLowerCase();
      if ((!owner || !repo) && typeof item.base?.repo?.full_name === 'string') {
        const parts = item.base.repo.full_name.trim().toLowerCase().split('/');
        if (parts.length === 2 && parts[0] && parts[1]) {
          if (!owner) owner = parts[0];
          if (!repo) repo = parts[1];
        }
      }
      const num = item.number
        ?? item.prNumber
        ?? item.pr_number
        ?? item.pullNumber
        ?? item.pull_number
        ?? item.githubPr?.number
        ?? item.github_pr?.number
        ?? item.pullRequest?.number
        ?? item.pull_request?.number
        ?? '';
      const cleanNum = String(num).trim().toLowerCase();
      if (owner && repo && cleanNum !== '') {
        const canonical = `https://github.com/${owner}/${repo}/pull/${cleanNum}`;
        keys.add(canonical);
        keys.add(`${owner}/${repo}#${cleanNum}`);
        if (!fingerprintKey) fingerprintKey = canonical;
      }
    }
    if (!fingerprintKey && keys.size === 0) return null;
    return { fingerprintKey: fingerprintKey || Array.from(keys)[0], lookupKeys: Array.from(keys) };
  }

  function hasPrUnavailableMessage(rec) {
    if (!rec || typeof rec !== 'object' || Array.isArray(rec)) return false;
    const prObj = (rec.pullRequest && typeof rec.pullRequest === 'object')
      ? rec.pullRequest
      : (rec.pull_request && typeof rec.pull_request === 'object' ? rec.pull_request : null);
    const msg = rec.unavailableMessage
      ?? rec.unavailable_message
      ?? prObj?.unavailableMessage
      ?? prObj?.unavailable_message
      ?? '';
    return typeof msg === 'string' && msg.trim().length > 0;
  }

  function normalizePrReviewState(rawVal, rec = null) {
    const obj = rec && typeof rec === 'object' && !Array.isArray(rec) ? rec : null;
    const prObj = (obj?.pullRequest && typeof obj.pullRequest === 'object')
      ? obj.pullRequest
      : (obj?.pull_request && typeof obj.pull_request === 'object' ? obj.pull_request : null);
    const rawCandidate = rawVal
      ?? obj?.reviewState
      ?? obj?.review_state
      ?? obj?.prState
      ?? obj?.pr_state
      ?? obj?.pullRequestState
      ?? obj?.pull_request_state
      ?? prObj?.reviewState
      ?? prObj?.review_state
      ?? prObj?.prState
      ?? prObj?.pr_state
      ?? obj?.state
      ?? prObj?.state
      ?? null;
    const isDraftFlag = Boolean(
      obj?.isDraft === true
      || obj?.is_draft === true
      || obj?.draft === true
      || prObj?.isDraft === true
      || prObj?.is_draft === true
      || prObj?.draft === true
    );
    const isMergedFlag = Boolean(
      obj?.merged === true
      || obj?.isMerged === true
      || obj?.is_merged === true
      || prObj?.merged === true
      || prObj?.isMerged === true
      || prObj?.is_merged === true
      || obj?.mergedAt
      || obj?.merged_at
      || prObj?.mergedAt
      || prObj?.merged_at
    );

    if (typeof rawCandidate === 'string' && rawCandidate.trim()) {
      const norm = rawCandidate.trim().toLowerCase().replace(/[\s-]+/g, '_');
      if (norm === 'merged' || norm.endsWith('_merged')) return 'merged';
      if (norm === 'draft' || norm.endsWith('_draft')) return 'draft';
      if (norm === 'closed' || norm.endsWith('_closed')) return isMergedFlag ? 'merged' : 'closed';
      if (norm === 'open' || norm.endsWith('_open')) return isDraftFlag ? 'draft' : 'open';
    }
    if (obj && hasPrUnavailableMessage(obj)) {
      return '';
    }
    if (isMergedFlag) return 'merged';
    if (isDraftFlag) return 'draft';
    return '';
  }

  function buildGhQueriesSig(ghSnap) {
    if (!ghSnap || typeof ghSnap !== 'object') return '';
    const pendingTag = ghSnap.prQueryPending ? 'p1' : 'p0';
    const map = ghSnap.prStatusByKey;
    if (!map || map.size === 0) return `${pendingTag}|0`;
    const sortedKeys = Array.from(map.keys()).sort();
    const parts = [];
    for (let i = 0; i < sortedKeys.length; i += 1) {
      const sk = sortedKeys[i];
      const rec = map.get(sk);
      const valTag = rec?.unavailable ? 'u' : (rec?.reviewState || '');
      parts.push(`${sk}=${valTag}:${Number(rec?.ts || 0)}`);
    }
    return `${pendingTag}|${sortedKeys.length}|${computeStableFingerprintHex(parts.join('\n'), 'g1_')}`;
  }

  function extractFulfilledGithubPrStatuses(ghQueries) {
    let prQueryPending = false;
    const prStatusByKey = new Map();
    if (!ghQueries || typeof ghQueries !== 'object') {
      return { prQueryPending, prStatusByKey };
    }
    const recordEntry = (refList, nextRec, ts) => {
      for (let i = 0; i < refList.length; i += 1) {
        const info = normalizePrRefLookupKeys(refList[i]);
        if (!info) continue;
        for (let j = 0; j < info.lookupKeys.length; j += 1) {
          const k = info.lookupKeys[j];
          const prev = prStatusByKey.get(k);
          if (!prev || ts >= prev.ts) {
            prStatusByKey.set(k, nextRec);
          }
        }
      }
    };
    const recordStatus = (refList, reviewState, ts) => {
      if (!reviewState || !Object.prototype.hasOwnProperty.call(PR_REVIEW_STATE_PRIORITY, reviewState)) return;
      recordEntry(refList, { reviewState, unavailable: false, ts }, ts);
    };
    const recordUnavailable = (refList, ts) => {
      recordEntry(refList, { reviewState: '', unavailable: true, ts }, ts);
    };

    const extractArgRefList = (origArgs) => {
      if (!origArgs) return [];
      if (Array.isArray(origArgs)) return origArgs;
      if (typeof origArgs === 'string') return [origArgs];
      if (typeof origArgs === 'object') {
        const arr = origArgs.prUrls
          || origArgs.pr_urls
          || origArgs.codeReviewIds
          || origArgs.code_review_ids
          || origArgs.pullRequests
          || origArgs.pull_requests
          || origArgs.prs
          || origArgs.urls
          || origArgs.ids
          || null;
        if (Array.isArray(arr)) return arr;
        const single = normalizePrRefLookupKeys(origArgs);
        if (single) return [origArgs];
      }
      return [];
    };

    const collectDataNode = (node, fallbackRef, argRefList, ts, depth) => {
      if (node == null || depth > 5) return;
      if (Array.isArray(node)) {
        const canPairArgs = Array.isArray(argRefList) && argRefList.length === node.length && argRefList.length > 0;
        for (let i = 0; i < node.length && i < 400; i += 1) {
          const item = node[i];
          const itemFallback = canPairArgs ? argRefList[i] : null;
          if (typeof item === 'string') {
            const stStr = normalizePrReviewState(item, null);
            if (stStr && itemFallback) recordStatus([itemFallback], stStr, ts);
          } else {
            collectDataNode(item, itemFallback, null, ts, depth + 1);
          }
        }
        return;
      }
      if (typeof node !== 'object') return;
      const directState = normalizePrReviewState(null, node);
      const isUnavailable = !directState && hasPrUnavailableMessage(node);
      if (directState || isUnavailable) {
        const refs = [];
        if (normalizePrRefLookupKeys(node)) refs.push(node);
        if (node.pullRequest && normalizePrRefLookupKeys(node.pullRequest)) refs.push(node.pullRequest);
        if (node.pull_request && normalizePrRefLookupKeys(node.pull_request)) refs.push(node.pull_request);
        if (refs.length === 0 && fallbackRef) refs.push(fallbackRef);
        if (refs.length > 0) {
          if (directState) recordStatus(refs, directState, ts);
          else recordUnavailable(refs, ts);
        }
      }
      const containerKeys = [
        'statuses', 'prStatuses', 'pullRequestStatuses', 'reviewStatuses',
        'prs', 'pullRequests', 'pull_requests', 'codeReviews', 'reviews',
        'results', 'result', 'items', 'entries', 'byUrl', 'byId', 'prStatusByUrl', 'data',
        'pullRequest', 'pull_request'
      ];
      let visitedContainer = false;
      for (let i = 0; i < containerKeys.length; i += 1) {
        const ck = containerKeys[i];
        if (!Object.prototype.hasOwnProperty.call(node, ck)) continue;
        const child = node[ck];
        if (child && typeof child === 'object') {
          visitedContainer = true;
          collectDataNode(child, Array.isArray(child) ? null : fallbackRef, argRefList, ts, depth + 1);
        }
      }
      if (!directState && !isUnavailable && !visitedContainer) {
        const entries = Object.entries(node);
        for (let i = 0; i < entries.length && i < 400; i += 1) {
          const [rawK, rawV] = entries[i];
          if (FORBIDDEN_SESSION_ID_KEYS.has(rawK.toLowerCase())) continue;
          if (typeof rawV === 'string') {
            const stStr = normalizePrReviewState(rawV, null);
            if (stStr) recordStatus([rawK], stStr, ts);
          } else if (rawV && typeof rawV === 'object') {
            collectDataNode(rawV, Array.isArray(rawV) ? null : rawK, Array.isArray(rawV) ? argRefList : null, ts, depth + 1);
          }
        }
      }
    };

    const rawQueryList = Object.values(ghQueries);
    const fulfilledQueries = [];
    for (let i = 0; i < rawQueryList.length; i += 1) {
      const q = rawQueryList[i];
      if (!q || typeof q !== 'object') continue;
      if (q.status === 'pending') {
        prQueryPending = true;
        continue;
      }
      if (q.status !== 'fulfilled' || q.data == null) continue;
      const ts = Number(q.fulfilledTimeStamp || q.startedTimeStamp || 0) || 0;
      fulfilledQueries.push({ q, ts, seq: i });
    }
    if (fulfilledQueries.length > 1000) {
      fulfilledQueries.sort((a, b) => (b.ts - a.ts) || (b.seq - a.seq));
      fulfilledQueries.length = 1000;
    }
    fulfilledQueries.sort((a, b) => (a.ts - b.ts) || (a.seq - b.seq));
    for (let i = 0; i < fulfilledQueries.length; i += 1) {
      const { q, ts } = fulfilledQueries[i];
      const argRefs = extractArgRefList(q.originalArgs);
      const singleFallback = argRefs.length === 1 ? argRefs[0] : null;
      collectDataNode(q.data, singleFallback, argRefs, ts, 0);
    }
    return { prQueryPending, prStatusByKey };
  }

  function resolveHostAuthIdentityFromState(st) {
    if (!st || typeof st !== 'object') {
      return { hostUserToken: '', hostAuthExplicitEmpty: false };
    }
    const hasAuth = Object.prototype.hasOwnProperty.call(st, 'auth');
    const hasUser = Object.prototype.hasOwnProperty.call(st, 'user');
    const hasAccount = Object.prototype.hasOwnProperty.call(st, 'account');
    const hasProfile = Object.prototype.hasOwnProperty.call(st, 'profile');
    if (!hasAuth && !hasUser && !hasAccount && !hasProfile) {
      return { hostUserToken: '', hostAuthExplicitEmpty: false };
    }
    const authSlice = hasAuth ? st.auth : null;
    if (authSlice && typeof authSlice === 'object') {
      if (
        authSlice.isAuthenticated === false
        || authSlice.authenticated === false
        || authSlice.signedIn === false
        || authSlice.loggedIn === false
        || authSlice.loggedOut === true
      ) {
        return { hostUserToken: '', hostAuthExplicitEmpty: true };
      }
      if (
        authSlice.loading === true
        || authSlice.isLoading === true
        || authSlice.status === 'loading'
        || authSlice.status === 'pending'
      ) {
        return { hostUserToken: '', hostAuthExplicitEmpty: false };
      }
    }
    const rawUser = String(
      st.auth?.user?.email
      || st.auth?.user?.id
      || st.user?.email
      || st.user?.id
      || st.account?.email
      || st.account?.id
      || st.profile?.email
      || st.profile?.id
      || ''
    ).trim().toLowerCase();
    if (rawUser) {
      return {
        hostUserToken: computeStableFingerprintHex(rawUser, 'hu_'),
        hostAuthExplicitEmpty: false
      };
    }
    const anyDefinedSlice = (hasAuth && st.auth !== undefined)
      || (hasUser && st.user !== undefined)
      || (hasAccount && st.account !== undefined)
      || (hasProfile && st.profile !== undefined);
    return {
      hostUserToken: '',
      hostAuthExplicitEmpty: anyDefinedSlice
    };
  }

  function sanitizeDecorInlineStyle(rawStyle) {
    const s = String(rawStyle || '').trim();
    if (!s || s.length > 512) return '';
    const out = [];
    const parts = s.split(';');
    for (let i = 0; i < parts.length; i += 1) {
      const seg = parts[i].trim();
      if (!seg) continue;
      const colonIdx = seg.indexOf(':');
      if (colonIdx <= 0) continue;
      const prop = seg.slice(0, colonIdx).trim().toLowerCase();
      const val = seg.slice(colonIdx + 1).trim();
      if (!ALLOWED_DECOR_STYLE_PROPS.has(prop)) continue;
      if (!val || val.length > 64 || UNSAFE_CSS_VALUE_RE.test(val) || /[{}<>]/.test(val)) continue;
      out.push(`${prop}: ${val}`);
    }
    return out.join('; ');
  }

  function sanitizeDecorationStack(stackEl) {
    if (!stackEl || stackEl.nodeType !== 1) return null;
    let nodeCount = 0;
    const MAX_NODES = 36;
    const MAX_DEPTH = 6;

    const readAttrs = (el, isSvg) => {
      const allowed = isSvg ? ALLOWED_DECOR_SVG_ATTRS : ALLOWED_DECOR_HTML_ATTRS;
      const attrs = {};
      const attrList = el.attributes;
      if (attrList && typeof attrList.length === 'number') {
        for (let i = 0; i < attrList.length; i += 1) {
          const item = attrList[i];
          if (!item || !item.name) continue;
          const rawName = String(item.name);
          const lowerName = rawName.toLowerCase();
          if (lowerName.startsWith('on') || lowerName === 'id' || lowerName === 'href' || lowerName === 'xlink:href' || lowerName === 'src') {
            continue;
          }
          if (lowerName === 'style') {
            const safeStyle = sanitizeDecorInlineStyle(item.value);
            if (safeStyle) attrs.style = safeStyle;
            continue;
          }
          if (allowed.has(rawName) || allowed.has(lowerName)) {
            const canonicalName = lowerName === 'viewbox' ? 'viewBox' : rawName;
            let val = String(item.value ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim();
            if (!val || val.length > 512) continue;
            if (isSvg && UNSAFE_CHECKED_SVG_ATTRS.has(lowerName) && UNSAFE_CSS_VALUE_RE.test(val)) {
              continue;
            }
            if (canonicalName === 'title' || canonicalName === 'aria-label') {
              if (SENSITIVE_DECOR_TEXT_RE.test(val)) continue;
              val = val.slice(0, 160);
            } else if (canonicalName === 'transform') {
              if (!SAFE_DECOR_TRANSFORM_RE.test(val)) continue;
            } else if (canonicalName === 'class') {
              if (/[<>'"`{};]/.test(val) || UNSAFE_CSS_VALUE_RE.test(val)) continue;
              val = val.slice(0, 256);
            } else if (UNSAFE_CSS_VALUE_RE.test(val) || /[<>]/.test(val)) {
              continue;
            }
            attrs[canonicalName] = val;
          }
        }
      } else if ((el._attrs && typeof el._attrs.entries === 'function') || (el.attrs && typeof el.attrs.entries === 'function')) {
        const attrMap = (el._attrs && typeof el._attrs.entries === 'function') ? el._attrs : el.attrs;
        for (const [rawName, rawVal] of attrMap.entries()) {
          const lowerName = String(rawName || '').toLowerCase();
          if (lowerName.startsWith('on') || lowerName === 'id' || lowerName === 'href' || lowerName === 'xlink:href' || lowerName === 'src') {
            continue;
          }
          if (lowerName === 'style') {
            const safeStyle = sanitizeDecorInlineStyle(rawVal);
            if (safeStyle) attrs.style = safeStyle;
            continue;
          }
          if (allowed.has(rawName) || allowed.has(lowerName)) {
            const canonicalName = lowerName === 'viewbox' ? 'viewBox' : rawName;
            let val = String(rawVal ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim();
            if (!val || val.length > 512) continue;
            if (isSvg && UNSAFE_CHECKED_SVG_ATTRS.has(lowerName) && UNSAFE_CSS_VALUE_RE.test(val)) {
              continue;
            }
            if (canonicalName === 'title' || canonicalName === 'aria-label') {
              if (SENSITIVE_DECOR_TEXT_RE.test(val)) continue;
              val = val.slice(0, 160);
            } else if (canonicalName === 'transform') {
              if (!SAFE_DECOR_TRANSFORM_RE.test(val)) continue;
            } else if (canonicalName === 'class') {
              if (/[<>'"`{};]/.test(val) || UNSAFE_CSS_VALUE_RE.test(val)) continue;
              val = val.slice(0, 256);
            } else if (UNSAFE_CSS_VALUE_RE.test(val) || /[<>]/.test(val)) {
              continue;
            }
            attrs[canonicalName] = val;
          }
        }
      }
      if (!attrs.class) {
        const rawCls = typeof el.className === 'string'
          ? el.className
          : (typeof el.className?.baseVal === 'string' ? el.className.baseVal : '');
        const cleanCls = rawCls.replace(/[\u0000-\u001f\u007f]/g, '').trim();
        if (cleanCls && !/[<>'"`{};]/.test(cleanCls) && !UNSAFE_CSS_VALUE_RE.test(cleanCls)) {
          attrs.class = cleanCls.slice(0, 256);
        }
      }
      if (!attrs.style && el.style && typeof el.style === 'object') {
        const styleParts = [];
        for (const prop of ALLOWED_DECOR_STYLE_PROPS) {
          const v = el.style[prop];
          if (typeof v === 'string' && v.trim() && v.length <= 64 && !UNSAFE_CSS_VALUE_RE.test(v)) {
            styleParts.push(`${prop}: ${v.trim()}`);
          }
        }
        if (styleParts.length > 0) attrs.style = styleParts.join('; ');
      }
      const sortedAttrs = {};
      const attrKeys = Object.keys(attrs).sort();
      for (let i = 0; i < attrKeys.length; i += 1) {
        sortedAttrs[attrKeys[i]] = attrs[attrKeys[i]];
      }
      return sortedAttrs;
    };

    const walk = (node, depth, insideSvg) => {
      if (!node || depth > MAX_DEPTH || nodeCount >= MAX_NODES) return null;
      if (node.nodeType === 3) {
        if (insideSvg) return null;
        const txt = String(node.textContent || '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim();
        if (!txt || txt.length > 10 || SENSITIVE_DECOR_TEXT_RE.test(txt)) return null;
        nodeCount += 1;
        return { kind: 'text', text: txt };
      }
      if (node.nodeType !== 1) return null;
      const tagUpper = String(node.tagName || '').toUpperCase();
      const isSvgTag = ALLOWED_DECOR_SVG_TAGS.has(tagUpper);
      const isHtmlTag = ALLOWED_DECOR_HTML_TAGS.has(tagUpper);
      const isFlattenHtmlTag = !insideSvg && FLATTEN_DECOR_HTML_TAGS.has(tagUpper);
      if (!isSvgTag && !isHtmlTag && !isFlattenHtmlTag) return null;
      if (insideSvg && !isSvgTag) return null;
      nodeCount += 1;
      const tagLower = isFlattenHtmlTag ? 'span' : tagUpper.toLowerCase();
      const attrs = readAttrs(node, isSvgTag);
      const children = [];
      const rawChildren = Array.from(node.childNodes || node.children || []);
      for (let i = 0; i < rawChildren.length && nodeCount < MAX_NODES; i += 1) {
        const childSpec = walk(rawChildren[i], depth + 1, insideSvg || tagUpper === 'SVG');
        if (childSpec) children.push(childSpec);
      }
      return { kind: isSvgTag ? 'svg' : 'html', tag: tagLower, attrs, children };
    };

    const topChildren = [];
    const rawKids = Array.from(stackEl.childNodes || stackEl.children || []);
    for (let i = 0; i < rawKids.length && nodeCount < MAX_NODES; i += 1) {
      const childSpec = walk(rawKids[i], 0, false);
      if (childSpec) topChildren.push(childSpec);
    }
    if (topChildren.length === 0) return null;
    const hasMeaningfulGraphic = (list) => list.some((it) => (
      it && (it.kind === 'svg' || it.kind === 'text' || (Array.isArray(it.children) && hasMeaningfulGraphic(it.children)))
    ));
    if (!hasMeaningfulGraphic(topChildren)) return null;
    const rootAttrs = readAttrs(stackEl, false);
    const spec = { attrs: rootAttrs, children: topChildren };
    let sig = '';
    try { sig = JSON.stringify(spec); } catch { sig = `${topChildren.length}`; }
    return { spec, sig };
  }

  function sanitizeHydratedDecorationSpec(rawSpec) {
    if (!rawSpec || typeof rawSpec !== 'object' || Array.isArray(rawSpec) || !Array.isArray(rawSpec.children) || rawSpec.children.length === 0) {
      return null;
    }
    let nodeCount = 0;
    const MAX_NODES = 36;
    const MAX_DEPTH = 6;
    const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

    const cleanAttrs = (rawAttrs, isSvg) => {
      const attrs = {};
      if (!rawAttrs || typeof rawAttrs !== 'object' || Array.isArray(rawAttrs)) return attrs;
      const allowed = isSvg ? ALLOWED_DECOR_SVG_ATTRS : ALLOWED_DECOR_HTML_ATTRS;
      const keys = Object.keys(rawAttrs).sort();
      for (let i = 0; i < keys.length; i += 1) {
        const rawName = keys[i];
        const lowerName = rawName.toLowerCase();
        if (FORBIDDEN_KEYS.has(lowerName) || FORBIDDEN_SESSION_ID_KEYS.has(lowerName)) continue;
        if (lowerName.startsWith('on') || lowerName === 'id' || lowerName === 'href' || lowerName === 'xlink:href' || lowerName === 'src' || lowerName === 'srcdoc') {
          continue;
        }
        if (lowerName === 'style') {
          const safeStyle = sanitizeDecorInlineStyle(rawAttrs[rawName]);
          if (safeStyle) attrs.style = safeStyle;
          continue;
        }
        if (!allowed.has(rawName) && !allowed.has(lowerName)) continue;
        const canonicalName = lowerName === 'viewbox' ? 'viewBox' : rawName;
        let val = String(rawAttrs[rawName] ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim();
        if (!val || val.length > 512) continue;
        if (isSvg && UNSAFE_CHECKED_SVG_ATTRS.has(lowerName) && UNSAFE_CSS_VALUE_RE.test(val)) {
          continue;
        }
        if (canonicalName === 'title' || canonicalName === 'aria-label') {
          if (SENSITIVE_DECOR_TEXT_RE.test(val)) continue;
          val = val.slice(0, 160);
        } else if (canonicalName === 'transform') {
          if (!SAFE_DECOR_TRANSFORM_RE.test(val)) continue;
        } else if (canonicalName === 'class') {
          if (/[<>'"`{};]/.test(val) || UNSAFE_CSS_VALUE_RE.test(val)) continue;
          val = val.slice(0, 256);
        } else if (UNSAFE_CSS_VALUE_RE.test(val) || /[<>]/.test(val)) {
          continue;
        }
        attrs[canonicalName] = val;
      }
      return attrs;
    };

    const walk = (node, depth, insideSvg) => {
      if (!node || typeof node !== 'object' || Array.isArray(node) || depth > MAX_DEPTH || nodeCount >= MAX_NODES) {
        return null;
      }
      const kind = String(node.kind || '').trim().toLowerCase();
      if (kind === 'text') {
        if (insideSvg) return null;
        const txt = String(node.text || '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim();
        if (!txt || txt.length > 12 || SENSITIVE_DECOR_TEXT_RE.test(txt)) return null;
        nodeCount += 1;
        return { kind: 'text', text: txt };
      }
      const tagUpper = String(node.tag || '').trim().toUpperCase();
      const isSvgTag = kind === 'svg' && ALLOWED_DECOR_SVG_TAGS.has(tagUpper);
      const isHtmlTag = kind === 'html' && !insideSvg && ALLOWED_DECOR_HTML_TAGS.has(tagUpper);
      if (!isSvgTag && !isHtmlTag) return null;
      if (insideSvg && !isSvgTag) return null;
      nodeCount += 1;
      const attrs = cleanAttrs(node.attrs, isSvgTag);
      const children = [];
      const rawChildren = Array.isArray(node.children) ? node.children : [];
      for (let i = 0; i < rawChildren.length && nodeCount < MAX_NODES; i += 1) {
        const ch = walk(rawChildren[i], depth + 1, insideSvg || tagUpper === 'SVG');
        if (ch) children.push(ch);
      }
      return { kind: isSvgTag ? 'svg' : 'html', tag: tagUpper.toLowerCase(), attrs, children };
    };

    const topChildren = [];
    for (let i = 0; i < rawSpec.children.length && nodeCount < MAX_NODES; i += 1) {
      const ch = walk(rawSpec.children[i], 0, false);
      if (ch) topChildren.push(ch);
    }
    if (topChildren.length === 0) return null;
    const hasGraphic = (list) => list.some((it) => (
      it && (it.kind === 'svg' || it.kind === 'text' || (Array.isArray(it.children) && hasGraphic(it.children)))
    ));
    if (!hasGraphic(topChildren)) return null;
    const rootAttrs = cleanAttrs(rawSpec.attrs, false);
    const spec = { attrs: rootAttrs, children: topChildren };
    let sig = '';
    try { sig = JSON.stringify(spec); } catch { sig = `${topChildren.length}`; }
    if (sig.length > 6144) return null;
    return { spec, sig };
  }

  function buildSynthesizedPrDecorationSpec(reviewState) {
    const normState = normalizePrReviewState(reviewState, null);
    if (!normState) return null;
    if (SYNTHESIZED_PR_SPEC_CACHE.has(normState)) {
      return SYNTHESIZED_PR_SPEC_CACHE.get(normState);
    }
    const defs = {
      open: {
        stroke: '#22c55e',
        ariaLabel: 'Pull Request (open)',
        shapes: [
          { kind: 'svg', tag: 'circle', attrs: { cx: '18', cy: '18', r: '3' }, children: [] },
          { kind: 'svg', tag: 'circle', attrs: { cx: '6', cy: '6', r: '3' }, children: [] },
          { kind: 'svg', tag: 'path', attrs: { d: 'M13 6h3a2 2 0 0 1 2 2v7' }, children: [] },
          { kind: 'svg', tag: 'line', attrs: { x1: '6', y1: '9', x2: '6', y2: '21' }, children: [] }
        ]
      },
      draft: {
        stroke: '#9ca3af',
        ariaLabel: 'Pull Request (draft)',
        shapes: [
          { kind: 'svg', tag: 'circle', attrs: { cx: '18', cy: '18', r: '3' }, children: [] },
          { kind: 'svg', tag: 'circle', attrs: { cx: '6', cy: '6', r: '3' }, children: [] },
          { kind: 'svg', tag: 'path', attrs: { d: 'M18 6V5' }, children: [] },
          { kind: 'svg', tag: 'path', attrs: { d: 'M18 11v-1' }, children: [] },
          { kind: 'svg', tag: 'line', attrs: { x1: '6', y1: '9', x2: '6', y2: '21' }, children: [] }
        ]
      },
      merged: {
        stroke: '#a855f7',
        ariaLabel: 'Pull Request (merged)',
        shapes: [
          { kind: 'svg', tag: 'circle', attrs: { cx: '18', cy: '18', r: '3' }, children: [] },
          { kind: 'svg', tag: 'circle', attrs: { cx: '6', cy: '6', r: '3' }, children: [] },
          { kind: 'svg', tag: 'path', attrs: { d: 'M6 21V9a9 9 0 0 0 9 9' }, children: [] }
        ]
      },
      closed: {
        stroke: '#ef4444',
        ariaLabel: 'Pull Request (closed)',
        shapes: [
          { kind: 'svg', tag: 'circle', attrs: { cx: '6', cy: '6', r: '3' }, children: [] },
          { kind: 'svg', tag: 'circle', attrs: { cx: '18', cy: '18', r: '3' }, children: [] },
          { kind: 'svg', tag: 'path', attrs: { d: 'M18 11.5V15' }, children: [] },
          { kind: 'svg', tag: 'path', attrs: { d: 'M21 3l-6 6' }, children: [] },
          { kind: 'svg', tag: 'path', attrs: { d: 'M21 9l-6-6' }, children: [] },
          { kind: 'svg', tag: 'line', attrs: { x1: '6', y1: '9', x2: '6', y2: '21' }, children: [] }
        ]
      }
    };
    const def = defs[normState];
    if (!def) return null;
    const rawSpec = {
      attrs: {
        'aria-label': def.ariaLabel,
        'data-state': normState,
        'data-status': normState
      },
      children: [
        {
          kind: 'svg',
          tag: 'svg',
          attrs: {
            viewBox: '0 0 24 24',
            width: '14',
            height: '14',
            fill: 'none',
            stroke: def.stroke,
            'stroke-width': '2',
            'stroke-linecap': 'round',
            'stroke-linejoin': 'round',
            'aria-hidden': 'true'
          },
          children: def.shapes
        }
      ]
    };
    const sanitized = sanitizeHydratedDecorationSpec(rawSpec);
    if (!sanitized) return null;
    SYNTHESIZED_PR_SPEC_CACHE.set(normState, sanitized);
    SYNTHESIZED_PR_SIG_SET.add(sanitized.sig);
    return sanitized;
  }

  function isSynthesizedPrSpecSig(sig) {
    if (!sig) return false;
    if (SYNTHESIZED_PR_SIG_SET.size < 4) {
      buildSynthesizedPrDecorationSpec('open');
      buildSynthesizedPrDecorationSpec('draft');
      buildSynthesizedPrDecorationSpec('merged');
      buildSynthesizedPrDecorationSpec('closed');
    }
    return SYNTHESIZED_PR_SIG_SET.has(sig);
  }

  function buildDecorationDomFromSpec(doc, entry) {
    if (!doc || !entry || !entry.spec || !Array.isArray(entry.spec.children) || entry.spec.children.length === 0) {
      return null;
    }
    const SVG_NS = 'http://www.w3.org/2000/svg';
    const wrap = doc.createElement('span');
    wrap.className = 'ag-sbr-decor-mirror';
    wrap.setAttribute('data-testid', 'ag-sbr-decor-mirror');
    wrap.setAttribute('data-ag-decor-mirror', 'true');
    if (entry.spec.attrs?.title) wrap.setAttribute('title', entry.spec.attrs.title);
    if (entry.spec.attrs?.['aria-label']) wrap.setAttribute('aria-label', entry.spec.attrs['aria-label']);
    if (entry.spec.attrs?.['data-state']) wrap.setAttribute('data-state', entry.spec.attrs['data-state']);
    if (entry.spec.attrs?.['data-status']) wrap.setAttribute('data-status', entry.spec.attrs['data-status']);

    const createNode = (spec) => {
      if (!spec) return null;
      if (spec.kind === 'text') {
        if (typeof doc.createTextNode === 'function') return doc.createTextNode(spec.text);
        const sp = doc.createElement('span');
        sp.textContent = spec.text;
        return sp;
      }
      const el = (spec.kind === 'svg' && typeof doc.createElementNS === 'function')
        ? doc.createElementNS(SVG_NS, spec.tag)
        : doc.createElement(spec.tag);
      if (spec.attrs && typeof spec.attrs === 'object') {
        for (const [k, v] of Object.entries(spec.attrs)) {
          try { el.setAttribute?.(k, String(v)); } catch { }
        }
      }
      if (Array.isArray(spec.children)) {
        for (let i = 0; i < spec.children.length; i += 1) {
          const ch = createNode(spec.children[i]);
          if (ch) el.appendChild(ch);
        }
      }
      return el;
    };

    for (let i = 0; i < entry.spec.children.length; i += 1) {
      const ch = createNode(entry.spec.children[i]);
      if (ch) wrap.appendChild(ch);
    }
    return wrap;
  }

  function findNativeMenuInsertionPoint(menuEl) {
    if (!menuEl) return null;

    let container = menuEl;
    for (let depth = 0; depth < 4; depth += 1) {
      const kids = Array.from(container.children || []).filter(
        (ch) => ch && ch.nodeType === 1 && ch.getAttribute?.(MENU_ENTRY_ATTR) !== 'true'
      );
      if (kids.length === 1 && kids[0].children && kids[0].children.length > 1) {
        container = kids[0];
        continue;
      }
      break;
    }

    const directChildren = Array.from(container.children || []).filter(
      (ch) => ch && ch.nodeType === 1 && ch.getAttribute?.(MENU_ENTRY_ATTR) !== 'true'
    );
    if (directChildren.length === 0) return { parent: container, beforeNode: null };

    const isSepLike = (node) => {
      if (!node || node.nodeType !== 1) return false;
      if (node.getAttribute?.('role') === 'separator' || node.tagName === 'HR') return true;
      const cls = String(node.className || '');
      if (/\bh-px\b/.test(cls) || cls.includes('separator')) return true;
      const txt = String(node.textContent || '').trim();
      if (!txt) {
        const tag = String(node.tagName || '').toUpperCase();
        const role = String(node.getAttribute?.('role') || '').toLowerCase();
        if (tag === 'BUTTON' || tag === 'A' || tag === 'INPUT' || role === 'menuitem' || role === 'menuitemcheckbox' || role === 'switch' || role === 'button') {
          return false;
        }
        if (typeof node.querySelector === 'function' && node.querySelector('button, [role="menuitem"], [role="switch"], input, a')) {
          return false;
        }
        return true;
      }
      return false;
    };

    const liftToContainerBlock = (leaf, forbidReList) => {
      if (!leaf || !leaf.parentElement) return null;
      let top = leaf;
      while (top.parentElement && top.parentElement !== container) {
        top = top.parentElement;
      }
      if (top.parentElement === container) {
        const topTxt = String(top.textContent || '').replace(/\s+/g, ' ').trim();
        const blocked = forbidReList.some((re) => re.test(topTxt));
        if (!blocked) {
          const idx = directChildren.indexOf(top);
          const prev = idx > 0 ? directChildren[idx - 1] : null;
          return { parent: container, beforeNode: isSepLike(prev) ? prev : top };
        }
      }
      const prev = leaf.previousElementSibling || null;
      return { parent: leaf.parentElement, beforeNode: isSepLike(prev) ? prev : leaf };
    };

    for (let i = 0; i < directChildren.length; i += 1) {
      const ch = directChildren[i];
      const txt = String(ch.textContent || '').replace(/\s+/g, ' ').trim();
      if (NATIVE_CUSTOMIZER_ADV_HEADER_RE.test(txt)) {
        const prev = i > 0 ? directChildren[i - 1] : null;
        return { parent: container, beforeNode: isSepLike(prev) ? prev : ch };
      }
      if (txt.length <= 80 && NATIVE_CUSTOMIZER_AUTOPIN_RE.test(txt) && !NATIVE_CUSTOMIZER_ARCHIVED_ONLY_RE.test(txt) && !NATIVE_CUSTOMIZER_GROUP_SORT_RE.test(txt)) {
        const prev = i > 0 ? directChildren[i - 1] : null;
        return { parent: container, beforeNode: isSepLike(prev) ? prev : ch };
      }
    }

    for (let i = 0; i < directChildren.length; i += 1) {
      const ch = directChildren[i];
      const txt = String(ch.textContent || '').replace(/\s+/g, ' ').trim();
      if (txt.length <= 80 && NATIVE_CUSTOMIZER_ARCHIVED_ONLY_RE.test(txt)) {
        return { parent: container, beforeNode: directChildren[i + 1] || null };
      }
    }

    if (typeof container.querySelectorAll === 'function') {
      const allItems = Array.from(container.querySelectorAll('[role="menuitem"], [role="menuitemcheckbox"], [role="group"], label, div, button') || []);
      let archivedLeaf = null;
      for (const item of allItems) {
        if (!item || item.getAttribute?.(MENU_ENTRY_ATTR) === 'true' || !item.parentElement) continue;
        const txt = String(item.textContent || '').replace(/\s+/g, ' ').trim();
        if (NATIVE_CUSTOMIZER_ADV_HEADER_RE.test(txt)) {
          return liftToContainerBlock(item, [NATIVE_CUSTOMIZER_GROUP_SORT_RE, NATIVE_CUSTOMIZER_ARCHIVED_ONLY_RE]);
        }
        if (txt.length > 0 && txt.length <= 48 && NATIVE_CUSTOMIZER_ARCHIVED_ONLY_RE.test(txt)) {
          if (!archivedLeaf || txt.length <= String(archivedLeaf.textContent || '').trim().length) {
            archivedLeaf = item;
          }
        }
      }
      if (archivedLeaf && archivedLeaf.parentElement) {
        return { parent: archivedLeaf.parentElement, beforeNode: archivedLeaf.nextElementSibling || null };
      }
    }

    for (let i = 0; i < directChildren.length; i += 1) {
      const ch = directChildren[i];
      const txt = String(ch.textContent || '').replace(/\s+/g, ' ').trim();
      if (txt.length <= 80 && NATIVE_CUSTOMIZER_MARK_READ_RE.test(txt)) {
        const prev = i > 0 ? directChildren[i - 1] : null;
        return { parent: container, beforeNode: isSepLike(prev) ? prev : ch };
      }
    }

    if (typeof container.querySelectorAll === 'function') {
      const allItems = Array.from(container.querySelectorAll('[role="menuitem"], [role="menuitemcheckbox"], button, div') || []);
      let markReadLeaf = null;
      for (const item of allItems) {
        if (!item || item.getAttribute?.(MENU_ENTRY_ATTR) === 'true' || !item.parentElement) continue;
        const txt = String(item.textContent || '').replace(/\s+/g, ' ').trim();
        if (txt.length > 0 && txt.length <= 64 && NATIVE_CUSTOMIZER_MARK_READ_RE.test(txt)) {
          if (!markReadLeaf || txt.length <= String(markReadLeaf.textContent || '').trim().length) {
            markReadLeaf = item;
          }
        }
      }
      if (markReadLeaf && markReadLeaf.parentElement) {
        return liftToContainerBlock(markReadLeaf, [NATIVE_CUSTOMIZER_GROUP_SORT_RE, NATIVE_CUSTOMIZER_FILTER_RE, NATIVE_CUSTOMIZER_ARCHIVED_ONLY_RE]);
      }
    }

    return { parent: container, beforeNode: null };
  }

  function buildSidebarRecentCss() {
    const tokenCss = (typeof AGStatusPill !== 'undefined' && AGStatusPill.SHARED_STATUS_TOKEN_CSS)
      ? AGStatusPill.SHARED_STATUS_TOKEN_CSS
      : '';
    const animCss = (typeof AGStatusPill !== 'undefined' && AGStatusPill.SHARED_STATUS_ANIMATION_CSS)
      ? AGStatusPill.SHARED_STATUS_ANIMATION_CSS
      : '';
    return `
      ${tokenCss}
      ${animCss}
      [data-ag-sb-host-wrap="true"] {
        display: flex !important;
        flex-direction: column !important;
        position: relative !important;
      }
      [data-ag-sb-host-scroll="true"] {
        flex: 1 1 0% !important;
        height: auto !important;
        min-height: 0 !important;
      }

      .ag-sbr-sticky-slot {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 4px;
        flex-shrink: 0;
        width: 100%;
        height: 0;
        min-height: 0;
        padding: 0 12px;
        overflow: hidden;
        opacity: 0;
        pointer-events: none;
        box-sizing: border-box;
        position: relative;
        z-index: 2;
        background: var(--sidebar, transparent);
        color: var(--muted-foreground, rgba(161, 161, 170, 0.92));
        user-select: none;
        contain: layout style;
        transition: height 150ms ease, opacity 130ms ease;
      }
      .ag-sbr-sticky-slot[data-active="true"] {
        height: 32px;
        min-height: 32px;
        opacity: 1;
        pointer-events: auto;
      }
      .ag-sbr-sticky-slot[hidden] {
        display: none !important;
      }
      .ag-sbr-sticky-slot[data-theme="light"] {
        color: var(--muted-foreground, #71717a);
      }
      .ag-sbr-sticky-toggle {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        min-width: 0;
        flex: 1 1 auto;
        height: 28px;
        padding: 0 2px;
        border: 0;
        border-radius: 6px;
        background: transparent;
        color: inherit;
        font-family: inherit;
        font-size: var(--text-sm, 12px);
        font-weight: 400;
        line-height: var(--text-sm--line-height, 1.3333);
        text-align: left;
        cursor: pointer;
        white-space: nowrap;
        overflow: hidden;
        transition: color 130ms ease;
      }
      .ag-sbr-sticky-toggle:hover {
        color: var(--foreground, #f4f4f5);
      }
      .ag-sbr-sticky-slot[data-theme="light"] .ag-sbr-sticky-toggle:hover {
        color: var(--foreground, #18181b);
      }
      .ag-sbr-sticky-toggle:focus-visible {
        outline: 2px solid var(--ring, #60a5fa);
        outline-offset: 1px;
      }
      .ag-sbr-sticky-slot[data-collapsed="true"] .ag-sbr-sticky-chevron {
        transform: rotate(-90deg);
      }
      .ag-sbr-sticky-chevron {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 14px;
        height: 14px;
        flex-shrink: 0;
        opacity: 0.78;
        transition: transform 140ms ease;
      }
      .ag-sbr-sticky-back {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 24px;
        height: 24px;
        padding: 0;
        border: 0;
        border-radius: 6px;
        background: transparent;
        color: inherit;
        cursor: pointer;
        flex-shrink: 0;
        transition: background-color 130ms ease, color 130ms ease;
      }
      .ag-sbr-sticky-back:hover {
        background: var(--sidebar-muted, rgba(255, 255, 255, 0.08));
        color: var(--foreground, #f4f4f5);
      }
      .ag-sbr-sticky-slot[data-theme="light"] .ag-sbr-sticky-back:hover {
        background: var(--sidebar-muted, rgba(15, 23, 42, 0.06));
        color: var(--foreground, #18181b);
      }
      .ag-sbr-sticky-back:focus-visible {
        outline: 2px solid var(--ring, #60a5fa);
        outline-offset: 1px;
      }

      .ag-sbr-scroll-slot {
        display: block;
        flex: 0 0 auto;
        width: 100%;
        min-height: 0;
        overflow: hidden;
        position: relative;
        z-index: 1;
        padding: 0 8px;
        box-sizing: border-box;
        background: transparent;
        contain: layout style;
      }
      .ag-sbr-scroll-slot[hidden] {
        display: none !important;
      }

      .ag-sbr-section {
        --ag-sbr-row-hover-bg: var(--sidebar-muted, rgba(255, 255, 255, 0.07));
        --ag-sbr-row-selected-bg: var(--sidebar-secondary, rgba(255, 255, 255, 0.11));
        display: flex;
        flex-direction: column;
        flex-shrink: 0;
        min-height: 0;
        width: 100%;
        padding: 0 0 12px;
        position: relative;
        z-index: 1;
        background: transparent;
        user-select: none;
        box-sizing: border-box;
        contain: layout style;
      }
      .ag-sbr-section[data-theme="light"] {
        --ag-sbr-row-hover-bg: var(--sidebar-muted, rgba(15, 23, 42, 0.05));
        --ag-sbr-row-selected-bg: var(--sidebar-secondary, rgba(15, 23, 42, 0.09));
      }
      .ag-sbr-section[data-mount-mode="pinned-spacer"] {
        padding: 0 0 12px;
        max-height: none;
        overflow: visible;
      }
      .ag-sbr-section[data-mount-mode="fallback-scroll-away"],
      .ag-sbr-section[data-mount-mode="fallback-flow"],
      .ag-sbr-section[data-mount-mode="outer-scroll"] {
        padding: 0 0 12px;
        max-height: none;
        overflow: visible;
      }
      .ag-sbr-section[data-mount-mode="external-fallback"] {
        padding: 0 8px 12px;
        max-height: max(76px, calc(100% - 176px));
        overflow-y: auto;
        overflow-x: hidden;
      }
      .ag-sbr-section[hidden] {
        display: none !important;
      }
      .ag-sbr-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 4px;
        height: 32px;
        min-height: 32px;
        padding: 0 4px 0 6px;
        min-width: 0;
        box-sizing: border-box;
      }
      .ag-sbr-toggle {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        min-width: 0;
        flex: 1 1 auto;
        height: 32px;
        padding: 0;
        border: 0;
        border-radius: 6px;
        background: transparent;
        color: var(--muted-foreground, rgba(161, 161, 170, 0.9));
        font-family: inherit;
        font-size: var(--text-sm, 12px);
        font-weight: 400;
        line-height: var(--text-sm--line-height, 1.3333);
        text-align: left;
        cursor: pointer;
        white-space: nowrap;
        overflow: hidden;
        transition: color 130ms ease;
      }
      .ag-sbr-toggle:hover {
        color: var(--foreground, #f4f4f5);
      }
      .ag-sbr-section[data-theme="light"] .ag-sbr-toggle {
        color: var(--muted-foreground, #71717a);
      }
      .ag-sbr-section[data-theme="light"] .ag-sbr-toggle:hover {
        color: var(--foreground, #18181b);
      }
      .ag-sbr-toggle:focus-visible {
        outline: 2px solid var(--ring, #60a5fa);
        outline-offset: 1px;
      }
      .ag-sbr-header-title {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .ag-sbr-header-count {
        font-size: var(--text-xs, 11px);
        font-weight: 400;
        font-variant-numeric: tabular-nums;
        opacity: 0.72;
        flex-shrink: 0;
      }
      .ag-sbr-order-dirty-dot {
        display: inline-block;
        width: 5px;
        height: 5px;
        border-radius: 999px;
        background: var(--ag-host-accent, var(--primary, #3274f6));
        opacity: 0.85;
        flex-shrink: 0;
        vertical-align: middle;
        transition: opacity 140ms ease, transform 140ms ease;
      }
      .ag-sbr-order-dirty-dot[hidden] {
        display: none !important;
      }
      .ag-sbr-chevron {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 14px;
        height: 14px;
        flex-shrink: 0;
        opacity: 0;
        transition: transform 140ms ease, opacity 130ms ease;
      }
      .ag-sbr-header:hover .ag-sbr-chevron,
      .ag-sbr-toggle:focus-visible .ag-sbr-chevron {
        opacity: 0.78;
      }
      .ag-sbr-section[data-collapsed="true"] .ag-sbr-chevron {
        transform: rotate(-90deg);
        opacity: 0.78;
      }
      .ag-sbr-cfg-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 24px;
        height: 24px;
        padding: 0;
        border: 0;
        border-radius: 6px;
        background: transparent;
        color: var(--muted-foreground, rgba(161, 161, 170, 0.85));
        font-family: inherit;
        line-height: 1;
        cursor: pointer;
        flex-shrink: 0;
        white-space: nowrap;
        transition: background-color 130ms ease, color 130ms ease;
      }
      .ag-sbr-cfg-btn:hover,
      .ag-sbr-cfg-btn[aria-expanded="true"] {
        background: var(--sidebar-muted, rgba(255, 255, 255, 0.08));
        color: var(--foreground, #f4f4f5);
      }
      .ag-sbr-section[data-theme="light"] .ag-sbr-cfg-btn {
        color: var(--muted-foreground, #71717a);
      }
      .ag-sbr-section[data-theme="light"] .ag-sbr-cfg-btn:hover,
      .ag-sbr-section[data-theme="light"] .ag-sbr-cfg-btn[aria-expanded="true"] {
        background: var(--sidebar-muted, rgba(15, 23, 42, 0.06));
        color: var(--foreground, #18181b);
      }
      .ag-sbr-cfg-btn:focus-visible {
        outline: 2px solid var(--ring, #60a5fa);
        outline-offset: 1px;
      }

      .ag-sbr-list {
        display: flex;
        flex-direction: column;
        flex: 0 0 auto;
        min-height: 0;
        gap: 1px;
        overflow: visible;
        padding-bottom: 0;
        border-bottom: 0;
      }
      .ag-sbr-list[hidden] {
        display: none !important;
      }

      .ag-sbr-row {
        position: relative;
        display: flex;
        align-items: center;
        justify-content: space-between;
        width: 100%;
        min-height: 32px;
        height: auto;
        padding: 0 8px;
        border-radius: 7px;
        background: transparent;
        color: var(--foreground, #e4e4e7);
        font-family: inherit;
        font-size: var(--text-base, 14px);
        font-weight: 400;
        line-height: var(--text-base--line-height, 1.4286);
        cursor: pointer;
        user-select: none;
        outline: none;
        box-sizing: border-box;
        transition: background-color 130ms ease, color 130ms ease, box-shadow 130ms ease;
      }
      .ag-sbr-row[data-has-group="true"] {
        height: auto;
        min-height: 46px;
        padding: 5px 8px;
      }
      .ag-sbr-row:hover,
      .ag-sbr-row:focus-within,
      .ag-sbr-row[data-menu-open="true"] {
        --ag-sbr-fade-bg: var(--ag-sbr-row-hover-bg);
        background: var(--ag-sbr-row-hover-bg);
      }
      .ag-sbr-row[data-selected="true"] {
        --ag-sbr-fade-bg: var(--ag-sbr-row-selected-bg);
        background: var(--ag-sbr-row-selected-bg);
      }
      .ag-sbr-row[data-ag-batch-selected="true"] {
        background: color-mix(in srgb, var(--ag-host-accent, var(--primary, #3274f6)) 14%, transparent);
        box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ag-host-accent, var(--primary, #3274f6)) 34%, transparent);
      }
      .ag-sbr-row:focus-visible {
        outline: 2px solid var(--ring, #60a5fa);
        outline-offset: -2px;
      }
      .ag-sbr-section[data-theme="light"] .ag-sbr-row {
        color: var(--foreground, #18181b);
      }
      .ag-sbr-section[data-theme="light"] .ag-sbr-row:hover,
      .ag-sbr-section[data-theme="light"] .ag-sbr-row:focus-within,
      .ag-sbr-section[data-theme="light"] .ag-sbr-row[data-menu-open="true"] {
        --ag-sbr-fade-bg: var(--ag-sbr-row-hover-bg);
        background: var(--ag-sbr-row-hover-bg);
      }
      .ag-sbr-section[data-theme="light"] .ag-sbr-row[data-selected="true"] {
        --ag-sbr-fade-bg: var(--ag-sbr-row-selected-bg);
        background: var(--ag-sbr-row-selected-bg);
      }
      .ag-sbr-section[data-theme="light"] .ag-sbr-row[data-ag-batch-selected="true"] {
        background: color-mix(in srgb, var(--ag-host-accent, var(--primary, #3274f6)) 12%, transparent);
        box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ag-host-accent, var(--primary, #3274f6)) 30%, transparent);
      }
      .ag-sbr-row-left {
        display: flex;
        align-items: center;
        min-width: 0;
        flex: 1 1 auto;
        overflow: hidden;
      }
      .ag-sbr-row-main {
        display: flex;
        flex-direction: column;
        gap: 1px;
        min-width: 0;
        flex: 1 1 auto;
        overflow: hidden;
      }
      .ag-sbr-title {
        display: block;
        min-width: 0;
        flex: 1 1 auto;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .ag-sbr-row-main .ag-sbr-title {
        flex: 0 0 auto;
        line-height: 19px;
      }
      .ag-sbr-group {
        display: block;
        min-width: 0;
        font-size: var(--text-sm, 12px);
        line-height: var(--text-sm--line-height, 1.3333);
        color: var(--muted-foreground, rgba(161, 161, 170, 0.78));
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .ag-sbr-section[data-theme="light"] .ag-sbr-group {
        color: var(--muted-foreground, rgba(82, 82, 91, 0.76));
      }
      .ag-sbr-row-right {
        position: relative;
        display: flex;
        align-items: center;
        justify-content: flex-end;
        flex-shrink: 0;
        margin-left: 6px;
        min-width: 24px;
        min-height: 24px;
      }
      .ag-sbr-section[data-ag-batch-mode="true"] .ag-sbr-row-right {
        min-width: 0;
      }
      .ag-sbr-row-status {
        display: inline-flex;
        align-items: center;
        justify-content: flex-end;
        gap: 4px;
        flex-shrink: 0;
        transition: opacity 120ms ease;
      }
      .ag-sbr-pin-micro {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 12px;
        height: 12px;
        flex-shrink: 0;
        color: var(--muted-foreground, rgba(161, 161, 170, 0.72));
        opacity: 0.76;
        pointer-events: auto;
      }
      .ag-sbr-section[data-theme="light"] .ag-sbr-pin-micro {
        color: var(--muted-foreground, rgba(82, 82, 91, 0.72));
      }
      .ag-sbr-decor-mirror {
        display: inline-flex;
        align-items: center;
        gap: 3px;
        flex-shrink: 0;
        line-height: 1;
        color: var(--muted-foreground, rgba(161, 161, 170, 0.85));
      }
      .ag-sbr-decor-mirror svg {
        width: 14px;
        height: 14px;
        display: block;
        flex-shrink: 0;
      }
      .ag-sbr-time {
        font-size: var(--text-sm, 12px);
        line-height: var(--text-sm--line-height, 1.3333);
        font-variant-numeric: tabular-nums;
        color: var(--muted-foreground, rgba(161, 161, 170, 0.78));
        white-space: nowrap;
        flex-shrink: 0;
        transition: opacity 120ms ease;
      }
      .ag-sbr-section[data-theme="light"] .ag-sbr-time {
        color: var(--muted-foreground, rgba(82, 82, 91, 0.78));
      }
      .ag-sbr-row-status > span[data-ag-session-storage-badge="true"] {
        margin-inline-start: 0 !important;
      }
      .ag-sbr-actions {
        position: absolute;
        top: 0;
        bottom: 0;
        right: 0;
        display: inline-flex;
        align-items: center;
        gap: 2px;
        opacity: 0;
        pointer-events: none;
        transition: opacity 120ms ease;
      }
      .ag-sbr-action-btn {
        display: none;
        align-items: center;
        justify-content: center;
        width: 24px;
        height: 24px;
        padding: 0;
        border: 0;
        border-radius: 6px;
        background: transparent;
        color: #83868a;
        cursor: pointer;
        flex-shrink: 0;
        transition: color 130ms ease, background-color 130ms ease, transform 130ms ease;
      }
      .ag-sbr-row:hover .ag-sbr-action-btn,
      .ag-sbr-row:focus-within .ag-sbr-action-btn,
      .ag-sbr-row[data-menu-open="true"] .ag-sbr-action-btn {
        display: inline-flex;
      }
      .ag-sbr-action-btn:hover,
      .ag-sbr-action-btn:focus-visible,
      .ag-sbr-action-btn[aria-expanded="true"] {
        color: var(--foreground, #f4f4f5);
        background-color: rgba(128, 128, 128, 0.14);
      }
      .ag-sbr-section[data-theme="light"] .ag-sbr-action-btn:hover,
      .ag-sbr-section[data-theme="light"] .ag-sbr-action-btn:focus-visible,
      .ag-sbr-section[data-theme="light"] .ag-sbr-action-btn[aria-expanded="true"] {
        color: var(--foreground, #18181b);
        background-color: rgba(128, 128, 128, 0.14);
      }
      .ag-sbr-action-btn:active {
        transform: scale(0.9);
      }
      .ag-sbr-action-btn:focus-visible {
        outline: 2px solid var(--ring, #60a5fa);
        outline-offset: 1px;
      }
      .ag-sbr-row:hover .ag-sbr-actions:not(:empty),
      .ag-sbr-row:focus-within .ag-sbr-actions:not(:empty),
      .ag-sbr-row[data-menu-open="true"] .ag-sbr-actions:not(:empty) {
        position: static;
        opacity: 1;
        pointer-events: auto;
      }
      .ag-sbr-row:hover .ag-sbr-actions:not(:empty)::before,
      .ag-sbr-row:focus-within .ag-sbr-actions:not(:empty)::before,
      .ag-sbr-row[data-menu-open="true"] .ag-sbr-actions:not(:empty)::before {
        content: '';
        position: absolute;
        top: 0;
        bottom: 0;
        left: -18px;
        width: 18px;
        pointer-events: none;
        background: linear-gradient(to right, transparent, var(--ag-sbr-fade-bg, var(--ag-sbr-row-hover-bg)));
      }
      .ag-sbr-row:hover .ag-sbr-actions:not(:empty) + .ag-sbr-row-status,
      .ag-sbr-row:focus-within .ag-sbr-actions:not(:empty) + .ag-sbr-row-status,
      .ag-sbr-row[data-menu-open="true"] .ag-sbr-actions:not(:empty) + .ag-sbr-row-status {
        display: none;
        opacity: 0;
      }
      .ag-sbr-rename-input {
        width: 100%;
        min-width: 0;
        height: 24px;
        padding: 1px 6px;
        margin: 0;
        border-radius: 5px;
        border: 1px solid var(--border, rgba(255, 255, 255, 0.22));
        background: var(--background, rgba(0, 0, 0, 0.24));
        color: inherit;
        font-family: inherit;
        font-size: var(--text-base, 14px);
        line-height: 1.25;
        outline: none !important;
        box-shadow: none !important;
        box-sizing: border-box;
      }
      .ag-sbr-rename-input:focus,
      .ag-sbr-rename-input:focus-visible {
        outline: none !important;
        box-shadow: none !important;
        border-color: var(--border, rgba(255, 255, 255, 0.34));
      }
      .ag-sbr-section[data-theme="light"] .ag-sbr-rename-input {
        border-color: var(--border, rgba(15, 23, 42, 0.2));
        background: var(--background, rgba(255, 255, 255, 0.94));
      }
      .ag-sbr-section[data-theme="light"] .ag-sbr-rename-input:focus,
      .ag-sbr-section[data-theme="light"] .ag-sbr-rename-input:focus-visible {
        outline: none !important;
        box-shadow: none !important;
        border-color: var(--border, rgba(15, 23, 42, 0.34));
      }
      .ag-sbr-row[data-renaming="true"] .ag-sbr-row-right {
        display: none !important;
      }
      .ag-sbr-section[data-ag-batch-mode="true"] .ag-sbr-actions,
      [data-ag-batch-mode="true"] .ag-sbr-section .ag-sbr-actions {
        display: none !important;
      }
      .ag-sbr-section[data-ag-batch-mode="true"] .ag-sbr-row:hover .ag-sbr-row-status,
      .ag-sbr-section[data-ag-batch-mode="true"] .ag-sbr-row:focus-within .ag-sbr-row-status,
      [data-ag-batch-mode="true"] .ag-sbr-section .ag-sbr-row:hover .ag-sbr-row-status,
      [data-ag-batch-mode="true"] .ag-sbr-section .ag-sbr-row:focus-within .ag-sbr-row-status {
        display: inline-flex !important;
        opacity: 1 !important;
      }
      .ag-sbr-empty {
        padding: 6px 8px;
        font-size: 12px;
        color: var(--muted-foreground, rgba(161, 161, 170, 0.78));
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .ag-sbr-row .ag-sb-status-icon {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 14px;
        height: 14px;
        margin-right: 6px;
        flex-shrink: 0;
        pointer-events: none;
      }
      .ag-sbr-row .ag-sb-status-icon .ag-status-pill-svg {
        width: 14px;
        height: 14px;
        display: block;
      }
      .ag-sbr-row .ag-sb-status-spacer {
        display: inline-block;
        width: 14px;
        height: 14px;
        margin-right: 6px;
        flex-shrink: 0;
        pointer-events: none;
      }

      html.ag-dynbg-active.ag-dynbg-full-immersive .ag-sbr-section,
      html.ag-dynbg-active.ag-dynbg-full-immersive .ag-sbr-scroll-slot,
      html.ag-dynbg-active.ag-dynbg-full-immersive .ag-sbr-sticky-slot,
      html.ag-dynbg-active.ag-dynbg-full-immersive .ag-sbr-row,
      html.ag-dynbg-active.ag-dynbg-full-immersive .ag-sbr-row-status,
      html.ag-dynbg-active.ag-dynbg-full-immersive .ag-sbr-pin-micro,
      html.ag-dynbg-active.ag-dynbg-full-immersive .ag-sbr-decor-mirror,
      html.ag-dynbg-active.ag-dynbg-full-immersive .ag-sbr-row .ag-sb-status-icon,
      html.ag-dynbg-active.ag-dynbg-full-immersive .ag-sbr-row .ag-sb-status-icon .ag-status-pill-svg {
        backdrop-filter: none !important;
        -webkit-backdrop-filter: none !important;
        transform: none;
        will-change: auto !important;
        isolation: auto;
        backface-visibility: visible;
      }
      html.ag-dynbg-active.ag-dynbg-full-immersive .ag-sbr-sticky-slot,
      html.ag-dynbg-active.ag-dynbg-thinking .ag-sbr-sticky-slot {
        background: transparent !important;
      }
      html.ag-dynbg-active.ag-dynbg-full-immersive .ag-sbr-actions::before,
      html.ag-dynbg-active.ag-dynbg-thinking .ag-sbr-actions::before {
        display: none !important;
      }

      .ag-sbr-menu-entry {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        width: 100%;
        min-height: 28px;
        padding: 5px 8px;
        border: 0;
        border-radius: 6px;
        background: transparent;
        color: inherit;
        font-family: inherit;
        font-size: 13px;
        line-height: 1.3;
        text-align: left;
        cursor: pointer;
        user-select: none;
        outline: none;
        box-sizing: border-box;
      }
      .ag-sbr-menu-entry:hover,
      .ag-sbr-menu-entry[aria-expanded="true"],
      .ag-sbr-menu-entry:focus-visible {
        background: var(--accent, rgba(255, 255, 255, 0.08));
      }
      .ag-sbr-menu-entry[data-theme="light"]:hover,
      .ag-sbr-menu-entry[data-theme="light"][aria-expanded="true"],
      .ag-sbr-menu-entry[data-theme="light"]:focus-visible {
        background: var(--accent, rgba(15, 23, 42, 0.06));
      }
      .ag-sbr-menu-entry-left {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
        flex: 1 1 auto;
      }
      .ag-sbr-menu-entry-ico {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 14px;
        height: 14px;
        opacity: 0.82;
        flex-shrink: 0;
      }
      .ag-sbr-menu-entry-label {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .ag-sbr-menu-entry-right {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        flex-shrink: 0;
        color: var(--muted-foreground, rgba(161, 161, 170, 0.88));
        font-size: 12px;
      }

      .ag-sbr-submenu {
        position: fixed;
        z-index: 2147483646;
        width: 244px;
        max-width: calc(100vw - 16px);
        max-height: calc(100vh - 16px);
        overflow-y: auto;
        padding: 6px;
        border-radius: 10px;
        border: 1px solid var(--border, rgba(255, 255, 255, 0.12));
        background: var(--popover, #1e1f22);
        color: var(--popover-foreground, #f4f4f5);
        box-shadow: 0 10px 30px rgba(0, 0, 0, 0.42), 0 1px 2px rgba(0, 0, 0, 0.24);
        font-family: inherit;
        font-size: 12.5px;
        line-height: 1.35;
        user-select: none;
        box-sizing: border-box;
      }
      .ag-sbr-submenu[data-theme="light"] {
        border-color: var(--border, rgba(15, 23, 42, 0.12));
        background: var(--popover, #ffffff);
        color: var(--popover-foreground, #18181b);
        box-shadow: 0 10px 28px rgba(15, 23, 42, 0.14), 0 1px 2px rgba(15, 23, 42, 0.08);
      }
      .ag-sbr-submenu[hidden] {
        display: none !important;
      }
      .ag-sbr-sub-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        min-height: 30px;
        padding: 4px 7px;
        border-radius: 6px;
        cursor: pointer;
      }
      .ag-sbr-sub-row:hover {
        background: var(--accent, rgba(255, 255, 255, 0.07));
      }
      .ag-sbr-submenu[data-theme="light"] .ag-sbr-sub-row:hover {
        background: var(--accent, rgba(15, 23, 42, 0.05));
      }
      .ag-sbr-sub-row-label {
        font-size: 12.5px;
        font-weight: 450;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .ag-sbr-sub-switch {
        position: relative;
        width: 30px;
        height: 17px;
        padding: 0;
        border: 0;
        border-radius: 999px;
        background: rgba(161, 161, 170, 0.34);
        cursor: pointer;
        flex-shrink: 0;
        transition: background-color 140ms ease;
      }
      .ag-sbr-sub-switch::after {
        content: '';
        position: absolute;
        top: 2px;
        left: 2px;
        width: 13px;
        height: 13px;
        border-radius: 50%;
        background: #ffffff;
        box-shadow: 0 1px 2px rgba(0, 0, 0, 0.28);
        transition: transform 140ms ease;
      }
      .ag-sbr-sub-switch[aria-checked="true"] {
        background: var(--primary, #3274f6);
      }
      .ag-sbr-sub-switch[aria-checked="true"]::after {
        transform: translateX(13px);
      }
      .ag-sbr-sub-sep {
        height: 1px;
        margin: 5px 4px;
        background: rgba(255, 255, 255, 0.09);
      }
      .ag-sbr-submenu[data-theme="light"] .ag-sbr-sub-sep {
        background: rgba(15, 23, 42, 0.08);
      }
      .ag-sbr-sub-group-title {
        padding: 3px 7px 2px;
        font-size: 11px;
        font-weight: 500;
        color: var(--muted-foreground, rgba(161, 161, 170, 0.85));
      }
      .ag-sbr-submenu[data-theme="light"] .ag-sbr-sub-group-title {
        color: var(--muted-foreground, #71717a);
      }
      .ag-sbr-limit-bar {
        display: flex;
        flex-direction: column;
        gap: 6px;
        padding: 4px 7px 5px;
      }
      .ag-sbr-presets {
        display: flex;
        align-items: center;
        gap: 4px;
      }
      .ag-sbr-preset-btn {
        flex: 1 1 0%;
        height: 24px;
        padding: 0 4px;
        border: 1px solid rgba(255, 255, 255, 0.12);
        border-radius: 6px;
        background: rgba(255, 255, 255, 0.04);
        color: inherit;
        font-family: inherit;
        font-size: 11.5px;
        font-variant-numeric: tabular-nums;
        cursor: pointer;
        transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease;
      }
      .ag-sbr-submenu[data-theme="light"] .ag-sbr-preset-btn {
        border-color: rgba(15, 23, 42, 0.12);
        background: rgba(15, 23, 42, 0.03);
      }
      .ag-sbr-preset-btn:hover {
        background: rgba(255, 255, 255, 0.1);
      }
      .ag-sbr-submenu[data-theme="light"] .ag-sbr-preset-btn:hover {
        background: rgba(15, 23, 42, 0.08);
      }
      .ag-sbr-preset-btn[aria-pressed="true"] {
        border-color: var(--primary, #3274f6);
        background: color-mix(in srgb, var(--primary, #3274f6) 20%, transparent);
        color: var(--foreground, #ffffff);
        font-weight: 500;
      }
      .ag-sbr-submenu[data-theme="light"] .ag-sbr-preset-btn[aria-pressed="true"] {
        color: var(--primary, #2563eb);
      }
      .ag-sbr-stepper {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        height: 26px;
        padding: 2px;
        border-radius: 6px;
        border: 1px solid rgba(255, 255, 255, 0.12);
        background: rgba(255, 255, 255, 0.03);
      }
      .ag-sbr-submenu[data-theme="light"] .ag-sbr-stepper {
        border-color: rgba(15, 23, 42, 0.12);
        background: rgba(15, 23, 42, 0.02);
      }
      .ag-sbr-step-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 24px;
        height: 20px;
        border: 0;
        border-radius: 4px;
        background: transparent;
        color: inherit;
        font-size: 14px;
        line-height: 1;
        cursor: pointer;
      }
      .ag-sbr-step-btn:hover:not(:disabled) {
        background: rgba(255, 255, 255, 0.1);
      }
      .ag-sbr-submenu[data-theme="light"] .ag-sbr-step-btn:hover:not(:disabled) {
        background: rgba(15, 23, 42, 0.07);
      }
      .ag-sbr-step-btn:disabled {
        opacity: 0.35;
        cursor: not-allowed;
      }
      .ag-sbr-step-val {
        font-size: 12px;
        font-variant-numeric: tabular-nums;
        font-weight: 500;
        white-space: nowrap;
      }
      .ag-sbr-radio-item {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        width: 100%;
        min-height: 28px;
        padding: 4px 7px;
        border: 0;
        border-radius: 6px;
        background: transparent;
        color: inherit;
        font-family: inherit;
        font-size: 12.5px;
        text-align: left;
        cursor: pointer;
      }
      .ag-sbr-radio-item:hover {
        background: var(--accent, rgba(255, 255, 255, 0.07));
      }
      .ag-sbr-submenu[data-theme="light"] .ag-sbr-radio-item:hover {
        background: var(--accent, rgba(15, 23, 42, 0.05));
      }
      .ag-sbr-radio-main {
        display: flex;
        flex-direction: column;
        min-width: 0;
        flex: 1 1 auto;
      }
      .ag-sbr-radio-hint {
        font-size: 10.5px;
        color: var(--muted-foreground, rgba(161, 161, 170, 0.76));
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .ag-sbr-submenu[data-theme="light"] .ag-sbr-radio-hint {
        color: var(--muted-foreground, #71717a);
      }
      .ag-sbr-radio-check {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 14px;
        height: 14px;
        flex-shrink: 0;
        color: var(--primary, #3274f6);
        opacity: 0;
      }
      .ag-sbr-radio-item[aria-checked="true"] .ag-sbr-radio-check {
        opacity: 1;
      }
      .ag-sbr-hint-box {
        margin: 5px 4px 2px;
        padding: 6px 8px;
        border-radius: 7px;
        border: 1px solid rgba(245, 158, 11, 0.28);
        background: rgba(245, 158, 11, 0.1);
        color: #fcd34d;
        font-size: 11px;
        line-height: 1.4;
      }
      .ag-sbr-submenu[data-theme="light"] .ag-sbr-hint-box {
        border-color: rgba(217, 119, 6, 0.26);
        background: rgba(254, 243, 199, 0.72);
        color: #92400e;
      }

      html.ag-theme-switching .ag-sbr-section,
      html.ag-theme-switching .ag-sbr-section *,
      html.ag-theme-switching .ag-sbr-sticky-slot,
      html.ag-theme-switching .ag-sbr-sticky-slot *,
      html.ag-theme-switching .ag-sbr-submenu,
      html.ag-theme-switching .ag-sbr-submenu * {
        transition: none !important;
      }
      html[data-ag-lite-mode="true"] .ag-sbr-sticky-slot,
      html[data-ag-lite-mode="true"] .ag-sbr-sticky-toggle,
      html[data-ag-lite-mode="true"] .ag-sbr-sticky-chevron,
      html[data-ag-lite-mode="true"] .ag-sbr-sticky-back,
      html[data-ag-lite-mode="true"] .ag-sbr-toggle,
      html[data-ag-lite-mode="true"] .ag-sbr-chevron,
      html[data-ag-lite-mode="true"] .ag-sbr-cfg-btn,
      html[data-ag-lite-mode="true"] .ag-sbr-row,
      html[data-ag-lite-mode="true"] .ag-sbr-row-status,
      html[data-ag-lite-mode="true"] .ag-sbr-time,
      html[data-ag-lite-mode="true"] .ag-sbr-actions,
      html[data-ag-lite-mode="true"] .ag-sbr-action-btn,
      html[data-ag-lite-mode="true"] .ag-sbr-order-dirty-dot,
      html[data-ag-lite-mode="true"] .ag-sbr-sub-switch,
      html[data-ag-lite-mode="true"] .ag-sbr-sub-switch::after,
      html[data-ag-lite-mode="true"] .ag-sbr-preset-btn,
      html[data-ag-lite-mode="true"] .ag-sbr-section .ag-sb-status-icon,
      html[data-ag-lite-mode="true"] .ag-sbr-section .ag-sb-status-icon *,
      body[data-ag-lite-mode="true"] .ag-sbr-sticky-slot,
      body[data-ag-lite-mode="true"] .ag-sbr-sticky-toggle,
      body[data-ag-lite-mode="true"] .ag-sbr-sticky-chevron,
      body[data-ag-lite-mode="true"] .ag-sbr-sticky-back,
      body[data-ag-lite-mode="true"] .ag-sbr-toggle,
      body[data-ag-lite-mode="true"] .ag-sbr-chevron,
      body[data-ag-lite-mode="true"] .ag-sbr-cfg-btn,
      body[data-ag-lite-mode="true"] .ag-sbr-row,
      body[data-ag-lite-mode="true"] .ag-sbr-row-status,
      body[data-ag-lite-mode="true"] .ag-sbr-time,
      body[data-ag-lite-mode="true"] .ag-sbr-actions,
      body[data-ag-lite-mode="true"] .ag-sbr-action-btn,
      body[data-ag-lite-mode="true"] .ag-sbr-order-dirty-dot,
      body[data-ag-lite-mode="true"] .ag-sbr-sub-switch,
      body[data-ag-lite-mode="true"] .ag-sbr-sub-switch::after,
      body[data-ag-lite-mode="true"] .ag-sbr-preset-btn,
      body[data-ag-lite-mode="true"] .ag-sbr-section .ag-sb-status-icon,
      body[data-ag-lite-mode="true"] .ag-sbr-section .ag-sb-status-icon * {
        transition: none !important;
        animation: none !important;
      }
      @media (prefers-reduced-motion: reduce) {
        .ag-sbr-sticky-slot,
        .ag-sbr-sticky-toggle,
        .ag-sbr-sticky-chevron,
        .ag-sbr-sticky-back,
        .ag-sbr-toggle,
        .ag-sbr-chevron,
        .ag-sbr-cfg-btn,
        .ag-sbr-row,
        .ag-sbr-row-status,
        .ag-sbr-time,
        .ag-sbr-actions,
        .ag-sbr-sub-switch,
        .ag-sbr-sub-switch::after {
          transition: none !important;
          animation: none !important;
        }
      }
    `;
  }

  function ensureStyles(doc) {
    if (!doc || !doc.head) return;
    if (doc.getElementById(STYLE_ID)) return;
    const style = doc.createElement('style');
    style.id = STYLE_ID;
    style.textContent = buildSidebarRecentCss();
    doc.head.appendChild(style);
  }

  function removeStyles(doc) {
    try { doc?.getElementById?.(STYLE_ID)?.remove?.(); } catch { }
    try { doc?.getElementById?.(SPACER_LOCK_STYLE_ID)?.remove?.(); } catch { }
  }

  function ensureSpacerLockStyle(doc) {
    if (!doc || !doc.head) return null;
    let st = doc.getElementById(SPACER_LOCK_STYLE_ID);
    if (!st) {
      st = doc.createElement('style');
      st.id = SPACER_LOCK_STYLE_ID;
      st.setAttribute(RECENT_ATTR, 'spacer-lock');
      doc.head.appendChild(st);
    }
    return st;
  }

  function isSidebarListOwnScrollContainer(sidebarList, win) {
    if (!sidebarList) return false;
    if (sidebarList.getAttribute?.('data-sidebar-scroll-container') === 'true') return true;
    const parentEl = sidebarList.parentElement;
    if (parentEl && typeof parentEl.closest === 'function') {
      const outerScroller = parentEl.closest('[data-sidebar-scroll-container="true"]');
      if (outerScroller && outerScroller !== sidebarList) return false;
    }
    try {
      const cs = win?.getComputedStyle?.(sidebarList);
      if (cs) {
        const oy = String(cs.overflowY || cs.overflow || '').toLowerCase();
        if (oy === 'auto' || oy === 'scroll' || oy === 'overlay') return true;
      }
    } catch { }
    return true;
  }

  function getOuterSidebarScroller(sidebarList) {
    if (!sidebarList || !sidebarList.parentElement || typeof sidebarList.parentElement.closest !== 'function') {
      return null;
    }
    const sc = sidebarList.parentElement.closest('[data-sidebar-scroll-container="true"]');
    return (sc && sc !== sidebarList) ? sc : null;
  }

  function getNodeReactFiber(el) {
    if (!el || typeof el !== 'object') return null;
    try {
      const keys = Object.keys(el);
      for (let i = 0; i < keys.length; i += 1) {
        const k = keys[i];
        if (k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$')) {
          return el[k] || null;
        }
      }
    } catch { }
    return null;
  }

  function isFiberPinnedSpacer(el) {
    const base = getNodeReactFiber(el);
    if (!base) return false;
    const matchesKey = (f) => {
      if (!f || typeof f !== 'object') return false;
      const keyStr = String(f.key || '');
      if (keyStr === 'spacer-section-pinned' || keyStr.includes('spacer-section-pinned')) return true;
      const p = f.memoizedProps || f.pendingProps;
      if (p && typeof p === 'object') {
        const item = p.item || p.row || null;
        if (item && typeof item === 'object') {
          const idStr = String(item.id || item.key || '');
          if (idStr === 'spacer-section-pinned' || (item.type === 'spacer' && idStr.includes('pinned'))) {
            return true;
          }
        }
      }
      return false;
    };
    let cur = base;
    for (let d = 0; d < 4 && cur; d += 1, cur = cur.return) {
      if (matchesKey(cur)) return true;
    }
    if (base.child && matchesKey(base.child)) return true;
    return false;
  }

  function getElementNonRecentText(el) {
    if (!el) return '';
    const kids = Array.from(el.childNodes || el.children || []);
    if (kids.length === 0) return String(el.textContent || '').trim();
    let out = '';
    for (let i = 0; i < kids.length; i += 1) {
      const ch = kids[i];
      if (!ch) continue;
      if (ch.nodeType === 1 && (ch.getAttribute?.('data-testid') === SECTION_TESTID || ch.getAttribute?.(RECENT_ATTR) === 'section')) {
        continue;
      }
      out += String(ch.textContent || '');
    }
    return out.replace(/\s+/g, ' ').trim();
  }

  function looksLikeHostSpacerItem(el) {
    if (!el || el.nodeType !== 1) return false;
    if (typeof el.querySelector === 'function') {
      if (el.querySelector(`${NATIVE_ROW_SELECTOR}, [data-testid="section-header"], [data-testid="section-header"][data-section-id="pinned"], [data-testid="section-header"][data-section-id="main-section-header"], [data-testid="pinned-section-header"], [data-testid="main-section-header"]`)) {
        return false;
      }
    }
    if (getElementNonRecentText(el).length > 0) return false;
    return true;
  }

  function detectPinnedSectionHasFolders(doc, sidebarList, spacerIndexStr, activePinnedCount, hostCtx) {
    try {
      const st = hostCtx?.reduxStore?.getState?.();
      if (st && typeof st === 'object') {
        const wsSources = [
          st.sidebar?.pinnedWorkspaces,
          st.sidebar?.pinnedFolders,
          st.sidebar?.pinnedProjects,
          st.sidebarPreferences?.pinnedWorkspaces,
          st.workspaces?.pinnedWorkspaces,
          st.workspaces?.pinned,
          st.workspace?.pinnedWorkspaces,
          st.pinnedWorkspaces
        ];
        for (let i = 0; i < wsSources.length; i += 1) {
          const src = wsSources[i];
          if (Array.isArray(src) && src.length > 0) return true;
          if (src instanceof Set && src.size > 0) return true;
          if (src && typeof src === 'object' && !Array.isArray(src) && Object.keys(src).some((k) => Boolean(src[k]))) return true;
        }
      }
    } catch { }

    const listEl = sidebarList || doc?.querySelector?.(SIDEBAR_LIST_SELECTOR) || null;
    if (!listEl || typeof listEl.querySelectorAll !== 'function') return null;
    const spacerIdx = Number.parseInt(String(spacerIndexStr ?? ''), 10);
    if (!Number.isInteger(spacerIdx) || spacerIdx <= 0) {
      return null;
    }

    const pinnedHeader = listEl.querySelector?.(PINNED_HEADER_SELECTOR) || null;
    const pinnedWrap = pinnedHeader && typeof pinnedHeader.closest === 'function'
      ? pinnedHeader.closest('[data-index]')
      : null;
    const pinnedIdx = pinnedWrap ? Number.parseInt(String(pinnedWrap.getAttribute?.('data-index') ?? ''), 10) : NaN;
    const hasPinnedIdx = Number.isInteger(pinnedIdx);
    if (hasPinnedIdx && spacerIdx <= pinnedIdx) {
      return null;
    }

    const hostPinnedSet = new Set();
    let hasHostTruth = false;
    if (Array.isArray(hostCtx?.pinnedIds)) {
      hasHostTruth = true;
      for (const id of hostCtx.pinnedIds) {
        const norm = normalizeSessionIdKey(id);
        if (norm) hostPinnedSet.add(norm);
      }
    }
    if (hostCtx?.metaById instanceof Map && hostCtx.metaById.size > 0) {
      hasHostTruth = true;
      for (const [norm, m] of hostCtx.metaById.entries()) {
        if (!norm || m?.isSubagent === true) continue;
        if (m?.pinned === true) hostPinnedSet.add(norm);
        else if (m?.pinned === false) hostPinnedSet.delete(norm);
      }
    }
    const docOptPinned = doc ? getDocOptimisticState(doc).pinned : null;
    if (docOptPinned instanceof Map) {
      for (const [norm, pv] of docOptPinned.entries()) {
        if (!norm) continue;
        if (pv) hostPinnedSet.add(norm);
        else hostPinnedSet.delete(norm);
      }
    }

    const indexedItems = Array.from(listEl.querySelectorAll('[data-index]') || []).filter((el) => (
      el && el.nodeType === 1 && !el.closest?.(`[data-testid="${SECTION_TESTID}"]`)
    ));
    const lowerIdx = hasPinnedIdx ? pinnedIdx : -1;
    let mountedBetween = 0;
    for (let i = 0; i < indexedItems.length; i += 1) {
      const item = indexedItems[i];
      const idx = Number.parseInt(String(item.getAttribute?.('data-index') ?? ''), 10);
      if (!Number.isInteger(idx) || idx <= lowerIdx || idx >= spacerIdx) continue;
      if (typeof item.querySelector === 'function' && item.querySelector(`${PINNED_HEADER_SELECTOR}, ${MAIN_HEADER_SELECTOR}, [data-testid="section-header"]`)) {
        continue;
      }
      mountedBetween += 1;
      const convRow = typeof item.querySelector === 'function' ? item.querySelector(NATIVE_ROW_SELECTOR) : null;
      if (!convRow) {
        const hasText = getElementNonRecentText(item).length > 0;
        const hasFolderLikeEl = typeof item.querySelector === 'function'
          && Boolean(item.querySelector('button, [role="button"], [role="treeitem"], [data-workspace-uri], [data-testid*="workspace"], [data-testid*="folder"], [data-testid*="project"], [data-testid*="group"]'));
        if (hasText || hasFolderLikeEl) {
          return true;
        }
      } else {
        if (convRow.getAttribute?.('data-pinned') === 'false') {
          return true;
        }
        if (hasHostTruth) {
          const cid = (typeof AGSidebarStatus !== 'undefined' && typeof AGSidebarStatus.extractRowSessionId === 'function')
            ? AGSidebarStatus.extractRowSessionId(convRow)
            : String(convRow.getAttribute?.('data-cascade-id') || '').trim();
          const norm = normalizeSessionIdKey(cid);
          if (norm && !hostPinnedSet.has(norm)) {
            return true;
          }
        }
      }
    }

    if (hasPinnedIdx) {
      const totalSlotsBetween = Math.max(0, spacerIdx - pinnedIdx - 1);
      if (activePinnedCount === 0 && totalSlotsBetween > 0) {
        return true;
      }
      if (hasHostTruth && totalSlotsBetween > activePinnedCount) {
        return true;
      }
      if (mountedBetween >= totalSlotsBetween) {
        return false;
      }
      return null;
    }

    if (activePinnedCount === 0 && spacerIdx >= 2) {
      return true;
    }
    return null;
  }

  function findPinnedSectionSpacer(doc, sidebarList) {
    const listEl = sidebarList || doc?.querySelector?.(SIDEBAR_LIST_SELECTOR) || null;
    if (!listEl || typeof listEl.querySelectorAll !== 'function') return null;
    const indexedItems = Array.from(listEl.querySelectorAll('[data-index]') || []).filter((el) => (
      el && el.nodeType === 1 && !el.closest?.(`[data-testid="${SECTION_TESTID}"]`)
    ));
    if (indexedItems.length === 0) return null;

    for (let i = 0; i < indexedItems.length; i += 1) {
      const item = indexedItems[i];
      if (!looksLikeHostSpacerItem(item)) continue;
      if (isFiberPinnedSpacer(item) || item.getAttribute?.('data-testid') === 'spacer-section-pinned' || item.querySelector?.('[data-testid="spacer-section-pinned"]')) {
        const idxStr = String(item.getAttribute?.('data-index') ?? '').trim();
        return { spacerEl: item, spacerIndex: idxStr, sidebarList: listEl, method: 'fiber' };
      }
    }

    const pinnedHeader = listEl.querySelector?.(PINNED_HEADER_SELECTOR) || null;
    if (!pinnedHeader) return null;
    const pinnedWrap = typeof pinnedHeader.closest === 'function' ? pinnedHeader.closest('[data-index]') : null;
    const pinnedIdx = pinnedWrap ? Number.parseInt(String(pinnedWrap.getAttribute?.('data-index') ?? ''), 10) : NaN;
    if (!Number.isInteger(pinnedIdx)) return null;

    const mainHeader = listEl.querySelector?.(MAIN_HEADER_SELECTOR) || null;
    const mainWrap = mainHeader && typeof mainHeader.closest === 'function' ? mainHeader.closest('[data-index]') : null;
    const mainIdx = mainWrap ? Number.parseInt(String(mainWrap.getAttribute?.('data-index') ?? ''), 10) : NaN;

    if (Number.isInteger(mainIdx) && mainIdx > pinnedIdx) {
      let bestSpacer = null;
      let bestIdx = -1;
      for (let i = 0; i < indexedItems.length; i += 1) {
        const item = indexedItems[i];
        const idx = Number.parseInt(String(item.getAttribute?.('data-index') ?? ''), 10);
        if (!Number.isInteger(idx) || idx <= pinnedIdx || idx >= mainIdx) continue;
        if (!looksLikeHostSpacerItem(item)) continue;
        if (idx > bestIdx) {
          bestIdx = idx;
          bestSpacer = item;
        }
      }
      if (bestSpacer) {
        return { spacerEl: bestSpacer, spacerIndex: String(bestIdx), sidebarList: listEl, method: 'dom' };
      }
    }

    const sortedAfterPinned = indexedItems
      .map((item) => ({ item, idx: Number.parseInt(String(item.getAttribute?.('data-index') ?? ''), 10) }))
      .filter((entry) => Number.isInteger(entry.idx) && entry.idx > pinnedIdx)
      .sort((a, b) => a.idx - b.idx);
    for (let i = 0; i < sortedAfterPinned.length; i += 1) {
      const { item, idx } = sortedAfterPinned[i];
      if (!looksLikeHostSpacerItem(item)) continue;
      const nonRecentChild = Array.from(item.children || []).find((ch) => ch && ch.getAttribute?.('data-testid') !== SECTION_TESTID);
      const rawH = String(nonRecentChild?.style?.height || '');
      const hasSpacerHint = /\b(?:8|10|12|14|16)px\b/.test(rawH)
        || /\bh-3\b/.test(String(nonRecentChild?.className || ''))
        || item.querySelector?.('[data-testid="spacer-section-pinned"]');
      if (hasSpacerHint) {
        return { spacerEl: item, spacerIndex: String(idx), sidebarList: listEl, method: 'dom' };
      }
    }

    return null;
  }

  function findVirtualInnerInSidebarList(sidebarList) {
    if (!sidebarList) return null;
    const kids = Array.from(sidebarList.children || []).filter((ch) => (
      ch && ch.nodeType === 1
      && ch.getAttribute?.('data-testid') !== SECTION_TESTID
      && ch.getAttribute?.(RECENT_ATTR) !== 'section'
      && ch.getAttribute?.('data-ag-sidebar-filter') !== 'bar'
    ));
    for (let i = 0; i < kids.length; i += 1) {
      const ch = kids[i];
      if (ch.hasAttribute?.('data-index')) continue;
      if (typeof ch.querySelector === 'function' && ch.querySelector('[data-index]')) {
        return ch;
      }
    }
    return null;
  }

  function isNativeCustomizeButtonVisible(doc, win, scrollHost = null) {
    if (!doc || typeof doc.querySelectorAll !== 'function') return false;
    const btns = Array.from(doc.querySelectorAll(NATIVE_CUSTOMIZE_BTN_SELECTOR) || []);
    if (btns.length === 0) return false;
    const vh = Number(win?.innerHeight || 820);
    const shelvesEl = doc.querySelector?.('[data-testid="bottom-sticky-shelves"]') || null;
    let shelvesTop = Infinity;
    if (shelvesEl && shelvesEl.isConnected !== false && !isElementHiddenOrClosed(shelvesEl) && typeof shelvesEl.getBoundingClientRect === 'function') {
      try {
        const sr = shelvesEl.getBoundingClientRect();
        if (sr && Number(sr.height) > 0 && Number(sr.top) > 0) shelvesTop = Number(sr.top);
      } catch { }
    }
    let clipTop = 0;
    let clipBottom = Math.min(Number.isFinite(vh) && vh > 0 ? vh : 820, shelvesTop);
    let scrollHostCollapsed = false;
    if (scrollHost && typeof scrollHost.getBoundingClientRect === 'function') {
      try {
        const scr = scrollHost.getBoundingClientRect();
        if (scr) {
          const scrH = Number(scr.height);
          const scrW = Number(scr.width);
          if (scrW > 0 && scrH <= 4) {
            scrollHostCollapsed = true;
          } else if (scrH > 0) {
            clipTop = Math.max(clipTop, Number(scr.top));
            clipBottom = Math.min(clipBottom, Number(scr.bottom));
          }
        }
      } catch { }
    }
    for (let i = 0; i < btns.length; i += 1) {
      const btn = btns[i];
      if (!btn || btn.isConnected === false || isElementHiddenOrClosed(btn)) continue;
      if (btn.getAttribute?.('data-out-of-viewport') === 'true') continue;
      if (scrollHostCollapsed && scrollHost && typeof scrollHost.contains === 'function' && scrollHost.contains(btn)) {
        continue;
      }
      if (typeof btn.getBoundingClientRect === 'function') {
        try {
          const r = btn.getBoundingClientRect();
          if (r && (Number(r.width) > 0 || Number(r.height) > 0)) {
            if (Number(r.height) <= 0 || Number(r.width) <= 0) continue;
            if (Number(r.bottom) > clipTop + 4 && Number(r.top) < clipBottom - 4 && Number(r.bottom) <= shelvesTop + 2) {
              return true;
            }
            continue;
          }
        } catch { }
      }
      return true;
    }
    return false;
  }

  function findRecentSectionAnchor(doc, win) {
    if (!doc) return null;
    const sidebarList = doc.querySelector?.(SIDEBAR_LIST_SELECTOR) || null;
    if (sidebarList) {
      const ownScroll = isSidebarListOwnScrollContainer(sidebarList, win);
      const outerScroller = ownScroll ? null : getOuterSidebarScroller(sidebarList);
      const scrollHost = ownScroll ? sidebarList : (outerScroller || sidebarList);
      const stickySlotParent = (scrollHost && scrollHost.parentElement && scrollHost.parentElement !== doc.body && scrollHost.parentElement !== doc.documentElement)
        ? scrollHost.parentElement
        : null;

      const spacerInfo = findPinnedSectionSpacer(doc, sidebarList);
      if (spacerInfo && spacerInfo.spacerEl) {
        return {
          mode: 'pinned-spacer',
          parent: spacerInfo.spacerEl,
          beforeNode: null,
          sidebarList,
          scrollHost,
          stickySlotParent,
          stickySlotBefore: scrollHost,
          spacerEl: spacerInfo.spacerEl,
          spacerIndex: spacerInfo.spacerIndex,
          spacerMethod: spacerInfo.method,
          externalToScroll: false,
          ownScroll
        };
      }

      if (sidebarList.parentElement && sidebarList.parentElement !== doc.body && sidebarList.parentElement !== doc.documentElement) {
        if (!ownScroll) {
          const boundsWrap = sidebarList.parentElement;
          const grandParent = boundsWrap.parentElement;
          const hasPluginBarInBounds = Array.from(boundsWrap.children || []).some((ch) => (
            ch && ch.nodeType === 1 && (
              ch.getAttribute?.('data-testid') === 'ag-sidebar-status-filter-bar'
              || ch.getAttribute?.('data-testid') === 'ag-sidebar-status-filter-results'
              || ch.classList?.contains?.('ag-sbm-header-bar')
            )
          ));
          if (!hasPluginBarInBounds && grandParent && grandParent !== doc.body && grandParent !== doc.documentElement) {
            return {
              mode: 'outer-scroll',
              parent: grandParent,
              beforeNode: boundsWrap,
              sidebarList,
              scrollHost,
              stickySlotParent,
              stickySlotBefore: scrollHost,
              externalToScroll: false,
              ownScroll: false
            };
          }
          return {
            mode: 'outer-scroll',
            parent: boundsWrap,
            beforeNode: sidebarList,
            sidebarList,
            scrollHost,
            stickySlotParent,
            stickySlotBefore: scrollHost,
            externalToScroll: false,
            ownScroll: false
          };
        }

        const virtualInner = findVirtualInnerInSidebarList(sidebarList);
        const hasPinnedHeaderInList = Boolean(sidebarList.querySelector?.(PINNED_HEADER_SELECTOR));
        if (virtualInner && !hasPinnedHeaderInList) {
          return {
            mode: 'fallback-scroll-away',
            parent: sidebarList.parentElement,
            beforeNode: sidebarList,
            sidebarList,
            scrollHost: sidebarList,
            stickySlotParent: sidebarList.parentElement,
            stickySlotBefore: sidebarList,
            scrollSlotParent: sidebarList.parentElement,
            scrollSlotBefore: sidebarList,
            externalToScroll: true,
            ownScroll: true
          };
        }

        return {
          mode: 'external-fallback',
          parent: sidebarList.parentElement,
          beforeNode: sidebarList,
          sidebarList,
          scrollHost: sidebarList,
          stickySlotParent: null,
          stickySlotBefore: null,
          externalToScroll: true,
          ownScroll: true
        };
      }
      const firstReal = Array.from(sidebarList.children || []).find((ch) => {
        if (!ch || ch.nodeType !== 1) return false;
        if (ch.getAttribute?.('data-ag-sidebar-filter') === 'bar') return false;
        if (ch.getAttribute?.(RECENT_ATTR) === 'section') return false;
        return true;
      }) || null;
      return {
        mode: 'fallback-flow',
        parent: sidebarList,
        beforeNode: firstReal,
        sidebarList,
        scrollHost: sidebarList,
        stickySlotParent: null,
        stickySlotBefore: null,
        externalToScroll: false,
        ownScroll: true
      };
    }
    const pinnedHeader = doc.querySelector?.(PINNED_HEADER_SELECTOR);
    if (pinnedHeader && pinnedHeader.parentElement) {
      return {
        mode: 'external-fallback',
        parent: pinnedHeader.parentElement,
        beforeNode: pinnedHeader,
        sidebarList: null,
        scrollHost: null,
        stickySlotParent: null,
        stickySlotBefore: null,
        externalToScroll: false
      };
    }
    const firstRow = doc.querySelector?.(NATIVE_ROW_SELECTOR);
    if (firstRow && firstRow.parentElement) {
      return {
        mode: 'external-fallback',
        parent: firstRow.parentElement,
        beforeNode: firstRow,
        sidebarList: null,
        scrollHost: null,
        stickySlotParent: null,
        stickySlotBefore: null,
        externalToScroll: false
      };
    }
    return null;
  }

  function createSidebarRecentController(options = {}) {
    const doc = options.document || (typeof document !== 'undefined' ? document : null);
    const win = options.window || (typeof window !== 'undefined' ? window : null);
    const storage = options.storage || (typeof localStorage !== 'undefined' ? localStorage : null);

    let enabled = options.enabled === true;
    let limit = clampRecentLimit(options.limit);
    let sortBy = normalizeRecentSortBy(options.sortBy);
    let scope = normalizeRecentScope(options.scope);
    let syncFilterLimit = options.syncFilterLimit === true;
    let collapsed = options.collapsed === true;
    let statusIconEnabled = options.statusIconEnabled === true;
    let statusReserveSpace = options.statusReserveSpace === true;
    let currentLang = options.lang || 'zh-CN';
    let currentTheme = options.theme === 'light' ? 'light' : 'dark';
    let started = false;
    let disposed = false;

    let sectionEl = null;
    let stickySlotEl = null;
    let scrollSlotEl = null;
    let scrollSlotHostWrap = null;
    let scrollAwayOffset = 0;
    let lastScrollAwayNaturalHeight = 0;
    let stickyBarActive = false;
    let activeMountMode = '';
    let activeScrollHost = null;
    let lockedSpacerIndex = '';
    let lockedPinnedCount = 0;
    let pinnedSectionHasFolders = false;
    let isSyncingAll = false;
    let lastMeasuredSpacerHeight = 0;
    let lastMeasuredSpacerBaseHeight = 12;
    let lastKnownSectionScrollTop = 0;
    let lastSelectedCount = 0;
    let lastScopeFallback = false;
    let isUpdatingSpacerLock = false;
    let pendingScrollBackAlignUntil = 0;
    let renderChangedWhileOffscreen = false;
    let wasYieldedByFilter = false;
    let scrollSyncRafId = null;
    let spacerRemeasureRafId = null;
    let sectionResizeObserver = null;
    let observedResizeSectionEl = null;
    let nativeDecorationsEnabled = true;
    const decorationCacheById = new Map();
    const MAX_DECORATION_CACHE = 400;
    const decorationsBackend = typeof options.decorationsBackend === 'function' ? options.decorationsBackend : null;
    const decorPersistDebounceMs = Number.isFinite(Number(options.decorPersistDebounceMs))
      ? Math.max(0, Number(options.decorPersistDebounceMs))
      : 600;
    const hydratedDecorGraceMs = Number.isFinite(Number(options.hydratedDecorGraceMs))
      ? Math.max(0, Number(options.hydratedDecorGraceMs))
      : 6000;
    let currentAccountScopeKey = typeof options.accountScopeKey === 'string' ? options.accountScopeKey.trim() : '';
    let lastEffectiveDecorScopeSig = '';
    let lastKnownHostUserScopeToken = '';
    let activeDecorBackendScopeKey = '';
    let decorHydrationEpoch = 0;
    let decorMutationEpoch = 0;
    let decorPersistRetryCount = 0;
    let decorHydratedOnce = false;
    let decorClearedAt = 0;
    let clearedGhQueriesSig = '';
    let hostAuthExplicitlyLoggedOut = false;
    const persistedDecorSigById = new Map();
    const pendingDecorUpserts = new Map();
    const pendingDecorRemovals = new Set();
    let decorPersistTimer = null;
    let hydratedReconcileTimer = null;
    const decorSubmenuObservers = new Map();
    let decorSwitchSnapshot = null;
    let decorInteractTimer = null;
    let decorInteractPending = null;
    let decorInteractObservedDom = false;
    let submenuEl = null;
    let submenuAnchorEl = null;
    let submenuReturnFocusEl = null;
    let submenuNativeMenuEl = null;
    let submenuSource = '';
    let submenuCloseTimer = null;
    let submenuOpenTimer = null;
    let detachedWatchdogTimer = null;
    let detachedEnteredAt = 0;
    let lastSubmenuInteractAt = 0;
    let submenuPointerActive = false;
    const detachedIdleMs = Number.isFinite(Number(options.detachedSubmenuIdleMs))
      ? Math.max(40, Number(options.detachedSubmenuIdleMs))
      : 8000;
    const detachedMaxMs = Number.isFinite(Number(options.detachedSubmenuMaxMs))
      ? Math.max(detachedIdleMs, Number(options.detachedSubmenuMaxMs))
      : 20000;
    let nativeAutoPinDetected = false;
    let statusFilterYieldActive = false;
    let lastRenderSig = '';
    let lastRenderedIds = [];
    let lastPatchedCollapsed = null;
    let lastPatchedShowProjectSubLabel = null;
    let frozenOrderIds = [];
    let pendingOrderDirty = false;
    let bypassOrderFreezeOnce = false;
    let sectionPointerHovering = false;
    let hoverLeaveGraceTimer = null;
    let sectionFocusInside = false;
    let sectionFocusIsTextEdit = false;
    let focusBlurGraceTimer = null;
    let focusIdleReleaseTimer = null;
    let clickCooldownUntil = 0;
    let clickCooldownTimer = null;
    let menuScanNeeded = true;
    let optimisticSelectedNorm = '';
    let optimisticOriginRouteNorm = '';
    let optimisticSelectedUntil = 0;
    let optimisticSelectTimer = null;
    const optimisticSelectGraceMs = Number.isFinite(Number(options.optimisticSelectGraceMs))
      ? Math.max(0, Number(options.optimisticSelectGraceMs))
      : 500;
    const orderFreezeLeaveGraceMs = Number.isFinite(Number(options.orderFreezeLeaveGraceMs))
      ? Math.max(0, Number(options.orderFreezeLeaveGraceMs))
      : ORDER_FREEZE_LEAVE_GRACE_MS;
    const orderFreezeBlurGraceMs = Number.isFinite(Number(options.orderFreezeBlurGraceMs))
      ? Math.max(0, Number(options.orderFreezeBlurGraceMs))
      : ORDER_FREEZE_BLUR_GRACE_MS;
    const orderFreezeClickCooldownMs = Number.isFinite(Number(options.orderFreezeClickCooldownMs))
      ? Math.max(0, Number(options.orderFreezeClickCooldownMs))
      : ORDER_FREEZE_CLICK_COOLDOWN_MS;
    const orderFreezeFocusIdleMs = Number.isFinite(Number(options.orderFreezeFocusIdleMs))
      ? Math.max(0, Number(options.orderFreezeFocusIdleMs))
      : ORDER_FREEZE_FOCUS_IDLE_MS;
    let unsubscribeQuickPin = null;
    let boundReduxStore = null;
    let unsubscribeRedux = null;
    let lastReduxSnap = null;
    let lastInPlaceProbeAt = 0;
    let reduxSyncTimerId = null;
    let lastReduxSyncAt = 0;
    let domObserver = null;
    let observerSuspended = false;
    let syncRafId = null;
    let syncTimerId = null;
    let relTimeIntervalId = null;
    let pendingHiddenSync = false;
    const chatStreamDetector = createChatStreamSubtreeDetector(doc);
    const actionTimers = new Set();
    const locallyRemovedIds = new Set();
    const renderedItemsById = new Map();
    let fallbackMenuHub = null;

    function resolveContextMenuHubApi() {
      if (typeof AGContextMenuHub !== 'undefined' && AGContextMenuHub) return AGContextMenuHub;
      if (rootScope && rootScope.AGContextMenuHub) return rootScope.AGContextMenuHub;
      if (win && win.AGContextMenuHub) return win.AGContextMenuHub;
      if (typeof require === 'function') {
        try { return require('./context-menu-hub.js'); } catch { }
      }
      return null;
    }

    function resolveMenuHubInstance() {
      const hubMod = resolveContextMenuHubApi();
      if (!hubMod) return null;
      if (typeof hubMod.getContextMenuHubForDocument === 'function') {
        const activeHub = hubMod.getContextMenuHubForDocument(doc);
        if (activeHub) return activeHub;
      }
      if (!fallbackMenuHub && typeof hubMod.createContextMenuHub === 'function') {
        fallbackMenuHub = hubMod.createContextMenuHub({
          document: doc,
          window: win,
          lang: currentLang,
          theme: currentTheme,
          getLang: () => currentLang,
          getTheme: () => currentTheme,
          hostActions: options.hostActions,
          getHostActions: options.getHostActions,
          hostContext: options.hostContext,
          getHostContext: options.getHostContext,
          getSessionStatus: (sid) => {
            if (typeof options.getSessionStatus === 'function') return options.getSessionStatus(sid);
            return getExplicitStatusSafe(getStatusMap(), sid);
          },
          onSetSessionStatus: (sid, stKey) => {
            if (typeof options.onSetSessionStatus === 'function') {
              options.onSetSessionStatus(sid, stKey);
              return;
            }
            if (typeof AGSidebarStatus !== 'undefined' && typeof AGSidebarStatus.writeStatusMapToStorage === 'function') {
              const cur = { ...getStatusMap() };
              const norm = normalizeSessionIdKey(sid);
              if (norm) {
                cur[norm] = { status: stKey, updatedAt: Date.now(), source: 'manual' };
                AGSidebarStatus.writeStatusMapToStorage(cur, storage);
              }
            }
            lastRenderSig = '';
            syncAll();
          },
          onClearSessionStatus: (sid) => {
            if (typeof options.onClearSessionStatus === 'function') {
              options.onClearSessionStatus(sid);
              return;
            }
            if (typeof AGSidebarStatus !== 'undefined' && typeof AGSidebarStatus.writeStatusMapToStorage === 'function') {
              const cur = { ...getStatusMap() };
              const norm = normalizeSessionIdKey(sid);
              if (norm) delete cur[norm];
              if (sid && normalizeSessionIdKey(sid) && Object.prototype.hasOwnProperty.call(cur, sid)) delete cur[sid];
              AGSidebarStatus.writeStatusMapToStorage(cur, storage);
            }
            lastRenderSig = '';
            syncAll();
          },
          onExportSession: options.onExportSession
        });
      }
      return fallbackMenuHub;
    }

    const setTimeoutFn = (cb, ms) => (win?.setTimeout || setTimeout)(cb, ms);
    const clearTimeoutFn = (id) => (win?.clearTimeout || clearTimeout)(id);
    const setIntervalFn = (cb, ms) => (win?.setInterval || setInterval)(cb, ms);
    const clearIntervalFn = (id) => (win?.clearInterval || clearInterval)(id);
    const requestRafFn = () => win?.requestAnimationFrame || (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null);
    const cancelRafFn = (id) => (win?.cancelAnimationFrame || cancelAnimationFrame)(id);

    function stopRelTimeTimer() {
      if (relTimeIntervalId !== null) {
        try { clearIntervalFn(relTimeIntervalId); } catch { }
        relTimeIntervalId = null;
      }
    }

    function ensureRelTimeTimer() {
      const shouldRun = started && !disposed && enabled && !collapsed && !isPageHiddenNow();
      if (!shouldRun) {
        stopRelTimeTimer();
        return;
      }
      if (relTimeIntervalId !== null) return;
      relTimeIntervalId = setIntervalFn(() => {
        if (disposed || !started || !enabled || collapsed || isPageHiddenNow()) {
          stopRelTimeTimer();
          return;
        }
        scheduleSync();
      }, 60000);
      if (relTimeIntervalId && typeof relTimeIntervalId.unref === 'function') {
        try { relTimeIntervalId.unref(); } catch { }
      }
    }

    function isPageHiddenNow() {
      try {
        if (doc && (doc.hidden === true || doc.visibilityState === 'hidden')) return true;
        if (isWindowMinimizedOffscreen(win || doc?.defaultView)) return true;
      } catch { }
      return false;
    }

    function isLiteModeNow() {
      try {
        if (doc?.documentElement?.getAttribute?.('data-ag-lite-mode') === 'true') return true;
        if (doc?.body?.getAttribute?.('data-ag-lite-mode') === 'true') return true;
      } catch { }
      return false;
    }

    function isReducedMotionNow() {
      if (isLiteModeNow()) return true;
      try { return Boolean(win?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches); } catch { return false; }
    }

    function cancelPendingSync() {
      if (syncRafId !== null) {
        try { cancelRafFn(syncRafId); } catch { }
        syncRafId = null;
      }
      if (syncTimerId !== null) {
        try { clearTimeoutFn(syncTimerId); } catch { }
        syncTimerId = null;
      }
      clearReduxSyncTimer();
    }

    function clearReduxSyncTimer() {
      if (reduxSyncTimerId !== null) {
        try { clearTimeoutFn(reduxSyncTimerId); } catch { }
        reduxSyncTimerId = null;
      }
    }

    function hashTimestampFieldLite(raw) {
      if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
      if (raw && typeof raw === 'object') {
        const sec = Number(raw.seconds ?? raw.secs ?? 0);
        const nanos = Number(raw.nanos ?? raw.nanoseconds ?? 0);
        return (Number.isFinite(sec) ? sec * 1000 : 0) + (Number.isFinite(nanos) ? Math.floor(nanos / 1e6) : 0);
      }
      if (typeof raw === 'string' && raw.length > 0) {
        let h = raw.length;
        const start = Math.max(0, raw.length - 16);
        for (let i = start; i < raw.length; i += 1) {
          h = ((h * 31) + raw.charCodeAt(i)) | 0;
        }
        return h;
      }
      return 0;
    }

    function computeSummariesInPlaceDigest(summaries) {
      if (!summaries || typeof summaries !== 'object') return '';
      let count = 0;
      let lmAcc = 0;
      let luAcc = 0;
      let crAcc = 0;
      let flags = 0;
      let titleAcc = 0;
      for (const k in summaries) {
        if (!Object.prototype.hasOwnProperty.call(summaries, k)) continue;
        count += 1;
        if (count > REDUX_INPLACE_LARGE_LIMIT) {
          return `large:${count}`;
        }
        const v = summaries[k];
        if (!v || typeof v !== 'object') continue;
        lmAcc += hashTimestampFieldLite(
          v.lastModifiedTime ?? v.lastActivityTime ?? v.updatedAt ?? v.lastActiveAt ?? v.annotations?.lastModifiedTime ?? v.annotations?.updatedAt
        );
        luAcc += hashTimestampFieldLite(
          v.lastUserInputTime ?? v.last_user_input_time ?? v.lastUserPromptTime ?? v.lastUserPromptAt ?? v.annotations?.lastUserInputTime ?? v.annotations?.last_user_input_time
        );
        crAcc += hashTimestampFieldLite(
          v.createdTime ?? v.creationTime ?? v.createdAt ?? v.startTime ?? v.annotations?.createdTime ?? v.annotations?.createdAt
        );
        if (v.annotations?.archived === true || v.archived === true || v.isArchived === true) flags += 1;
        if (v.annotations?.pinned === true || v.pinned === true) flags += 10000;
        const t = v.annotations?.title || v.summary;
        if (typeof t === 'string' && t.length > 0) {
          titleAcc = ((titleAcc * 31) + t.length + t.charCodeAt(0) + t.charCodeAt(t.length - 1)) | 0;
        }
      }
      return `${count}:${lmAcc}:${luAcc}:${crAcc}:${flags}:${titleAcc}`;
    }

    function computeTrackedSummariesSig(summaries) {
      if (!summaries || typeof summaries !== 'object') return '';
      const activeCid = resolveCurrentActiveRouteId();
      const ids = activeCid && !lastRenderedIds.includes(activeCid)
        ? [...lastRenderedIds, activeCid]
        : lastRenderedIds;
      if (ids.length === 0) return '';
      let out = '';
      for (let i = 0; i < ids.length; i += 1) {
        const id = ids[i];
        const v = (id && Object.prototype.hasOwnProperty.call(summaries, id)) ? summaries[id] : null;
        if (!v || typeof v !== 'object') {
          out += `|${id}:-`;
          continue;
        }
        const lm = hashTimestampFieldLite(v.lastModifiedTime ?? v.lastActivityTime ?? v.updatedAt ?? v.lastActiveAt ?? v.annotations?.lastModifiedTime ?? v.annotations?.updatedAt);
        const lu = hashTimestampFieldLite(v.lastUserInputTime ?? v.last_user_input_time ?? v.lastUserPromptTime ?? v.lastUserPromptAt ?? v.annotations?.lastUserInputTime ?? v.annotations?.last_user_input_time);
        const ar = (v.annotations?.archived === true || v.archived === true || v.isArchived === true) ? 1 : 0;
        const pn = (v.annotations?.pinned === true || v.pinned === true) ? 1 : 0;
        const tt = String(v.annotations?.title || v.summary || '');
        out += `|${id}:${lm}:${lu}:${ar}:${pn}:${tt.length}`;
      }
      return out;
    }

    function readReduxTrackSnapshot(store, opts = {}) {
      if (!store || typeof store.getState !== 'function') return null;
      try {
        const st = store.getState();
        if (!st || typeof st !== 'object') return null;
        const ts = st.trajectorySummaries || null;
        const summaries = ts?.summaries || null;
        const ws = st.workspace || null;
        const wss = st.workspaces || null;
        const activeWs = st.activeWorkspace || null;
        const activeWsKey = `${ws?.activeWorkspaceUri || ws?.currentWorkspaceUri || wss?.activeWorkspaceUri || activeWs?.uri || activeWs?.path || ''}|${ws?.activeWorkspaceName || activeWs?.name || activeWs?.label || ''}`;
        const routePath = `${String(win?.location?.pathname || '')}${String(win?.location?.search || '')}|${resolveCurrentActiveRouteId()}`;
        const activeCid = String(
          st.activeCascadeId
          || st.currentCascadeId
          || st.activeConversationId
          || st.cascade?.activeCascadeId
          || st.navigation?.activeCascadeId
          || ''
        );
        const trackedSig = computeTrackedSummariesSig(summaries);
        const includeDigest = opts.includeDigest !== false;
        const inPlaceDigest = includeDigest ? computeSummariesInPlaceDigest(summaries) : null;
        const ghQueries = st.githubApi?.queries || null;
        const ghQueriesSig = (ghQueries && typeof ghQueries === 'object')
          ? buildGhQueriesSig(extractFulfilledGithubPrStatuses(ghQueries))
          : '';
        const authInfo = resolveHostAuthIdentityFromState(st);
        const authSig = `${authInfo.hostUserToken}|${authInfo.hostAuthExplicitEmpty ? 1 : 0}`;
        return { ts, summaries, ws, wss, activeWs, activeWsKey, routePath, activeCid, trackedSig, inPlaceDigest, ghQueries, ghQueriesSig, authSig };
      } catch {
        return null;
      }
    }

    function unbindReduxStore() {
      clearReduxSyncTimer();
      if (typeof unsubscribeRedux === 'function') {
        try { unsubscribeRedux(); } catch { }
      }
      unsubscribeRedux = null;
      boundReduxStore = null;
      lastReduxSnap = null;
      lastInPlaceProbeAt = 0;
    }

    function scheduleReduxSync() {
      if (disposed || !started || !enabled) return;
      if (isPageHiddenNow()) {
        pendingHiddenSync = true;
        suspendObserverForHidden();
        return;
      }
      const now = Date.now();
      const elapsed = now - lastReduxSyncAt;
      if (elapsed < 0 || elapsed >= REDUX_SYNC_THROTTLE_MS) {
        clearReduxSyncTimer();
        lastReduxSyncAt = now;
        scheduleSync();
        return;
      }
      if (reduxSyncTimerId !== null) return;
      reduxSyncTimerId = setTimeoutFn(() => {
        reduxSyncTimerId = null;
        if (disposed || !started || !enabled) return;
        if (isPageHiddenNow()) {
          pendingHiddenSync = true;
          return;
        }
        lastReduxSyncAt = Date.now();
        scheduleSync();
      }, Math.max(16, REDUX_SYNC_THROTTLE_MS - elapsed));
    }

    function bindReduxStore(nextStore) {
      if (!nextStore || typeof nextStore.subscribe !== 'function' || typeof nextStore.getState !== 'function') {
        return;
      }
      if (boundReduxStore === nextStore && typeof unsubscribeRedux === 'function') {
        lastReduxSnap = readReduxTrackSnapshot(nextStore, { includeDigest: true });
        return;
      }
      unbindReduxStore();
      boundReduxStore = nextStore;
      lastReduxSnap = readReduxTrackSnapshot(nextStore, { includeDigest: true });
      lastInPlaceProbeAt = Date.now();
      try {
        const unsub = nextStore.subscribe(() => {
          if (disposed || !started || !enabled) return;
          if (isPageHiddenNow()) {
            pendingHiddenSync = true;
            return;
          }
          const now = Date.now();
          const shouldProbeInPlace = !lastReduxSnap
            || !lastReduxSnap.inPlaceDigest
            || !lastReduxSnap.inPlaceDigest.startsWith('large:')
            || (now - lastInPlaceProbeAt) >= REDUX_SYNC_THROTTLE_MS
            || (now - lastInPlaceProbeAt) < 0;
          const nextSnap = readReduxTrackSnapshot(boundReduxStore, { includeDigest: shouldProbeInPlace });
          if (shouldProbeInPlace) lastInPlaceProbeAt = now;
          if (
            nextSnap
            && lastReduxSnap
            && nextSnap.ts === lastReduxSnap.ts
            && nextSnap.summaries === lastReduxSnap.summaries
            && nextSnap.ws === lastReduxSnap.ws
            && nextSnap.wss === lastReduxSnap.wss
            && nextSnap.activeWs === lastReduxSnap.activeWs
            && nextSnap.activeWsKey === lastReduxSnap.activeWsKey
            && nextSnap.routePath === lastReduxSnap.routePath
            && nextSnap.activeCid === lastReduxSnap.activeCid
            && nextSnap.trackedSig === lastReduxSnap.trackedSig
            && nextSnap.ghQueries === lastReduxSnap.ghQueries
            && nextSnap.ghQueriesSig === lastReduxSnap.ghQueriesSig
            && nextSnap.authSig === lastReduxSnap.authSig
            && (!shouldProbeInPlace || nextSnap.inPlaceDigest === lastReduxSnap.inPlaceDigest)
          ) {
            return;
          }
          if (nextSnap && nextSnap.inPlaceDigest === null && lastReduxSnap) {
            nextSnap.inPlaceDigest = lastReduxSnap.inPlaceDigest;
          }
          lastReduxSnap = nextSnap;
          if (typeof AGSidebarStatus !== 'undefined' && typeof AGSidebarStatus.invalidateHostSidebarContextCache === 'function') {
            AGSidebarStatus.invalidateHostSidebarContextCache(doc);
          }
          if (
            activeMountMode === 'pinned-spacer'
            && !pinnedSectionHasFolders
            && sectionEl
            && sectionEl.isConnected === false
            && activeScrollHost
            && Number(activeScrollHost.scrollTop || 0) > 20
            && lockedPinnedCount > 0
            && /^\d+$/.test(lockedSpacerIndex)
            && lastMeasuredSpacerHeight >= 24
          ) {
            try {
              const liveCtx = (typeof AGSidebarStatus !== 'undefined' && typeof AGSidebarStatus.extractHostSidebarContext === 'function')
                ? AGSidebarStatus.extractHostSidebarContext(doc)
                : null;
              const livePinned = countActivePinnedSessions(liveCtx);
              if (livePinned > 0 && livePinned !== lockedPinnedCount) {
                const nextIdx = Math.max(1, Number(lockedSpacerIndex) + (livePinned - lockedPinnedCount));
                applySpacerHeightLock(String(nextIdx), lastMeasuredSpacerHeight);
                lockedPinnedCount = livePinned;
              }
            } catch { }
          }
          scheduleReduxSync();
        });
        unsubscribeRedux = typeof unsub === 'function' ? unsub : null;
      } catch {
        boundReduxStore = null;
        unsubscribeRedux = null;
        lastReduxSnap = null;
      }
    }

    function clearDetachedWatchdogTimer() {
      if (detachedWatchdogTimer !== null) {
        try { clearTimeoutFn(detachedWatchdogTimer); } catch { }
        detachedWatchdogTimer = null;
      }
    }

    function checkDetachedWatchdog() {
      if (disposed || !started || !submenuEl || submenuEl.isConnected === false || submenuSource !== 'detached-native') {
        clearDetachedWatchdogTimer();
        return;
      }
      const now = Date.now();
      const maxRemaining = (detachedEnteredAt + detachedMaxMs) - now;
      if (maxRemaining <= 0) {
        closeSubmenu();
        return;
      }
      if (submenuPointerActive) {
        scheduleDetachedWatchdog();
        return;
      }
      const idleBase = Math.max(lastSubmenuInteractAt, detachedEnteredAt);
      const idleRemaining = (idleBase + detachedIdleMs) - now;
      if (idleRemaining <= 0) {
        closeSubmenu();
        return;
      }
      scheduleDetachedWatchdog();
    }

    function scheduleDetachedWatchdog() {
      clearDetachedWatchdogTimer();
      if (disposed || !started || !submenuEl || submenuEl.isConnected === false || submenuSource !== 'detached-native') {
        return;
      }
      const now = Date.now();
      const maxRemaining = (detachedEnteredAt + detachedMaxMs) - now;
      if (maxRemaining <= 0) {
        closeSubmenu();
        return;
      }
      let delay;
      if (submenuPointerActive) {
        delay = Math.min(maxRemaining, Math.max(20, Math.min(detachedIdleMs, 250)));
      } else {
        const idleBase = Math.max(lastSubmenuInteractAt, detachedEnteredAt);
        const idleRemaining = (idleBase + detachedIdleMs) - now;
        if (idleRemaining <= 0) {
          closeSubmenu();
          return;
        }
        delay = Math.min(maxRemaining, idleRemaining);
      }
      detachedWatchdogTimer = setTimeoutFn(() => {
        detachedWatchdogTimer = null;
        checkDetachedWatchdog();
      }, Math.max(10, Math.round(delay)));
      if (detachedWatchdogTimer && typeof detachedWatchdogTimer.unref === 'function') {
        try { detachedWatchdogTimer.unref(); } catch { }
      }
    }

    function clearSubmenuTimers() {
      if (submenuCloseTimer !== null) {
        try { clearTimeoutFn(submenuCloseTimer); } catch { }
        submenuCloseTimer = null;
      }
      if (submenuOpenTimer !== null) {
        try { clearTimeoutFn(submenuOpenTimer); } catch { }
        submenuOpenTimer = null;
      }
      clearDetachedWatchdogTimer();
    }

    function clearActionTimers() {
      for (const tid of Array.from(actionTimers)) {
        try { clearTimeoutFn(tid); } catch { }
      }
      actionTimers.clear();
    }

    function isTextEditingElement(el) {
      if (!el || el.nodeType !== 1) return false;
      const tag = String(el.tagName || '').toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA') return true;
      if (el.isContentEditable === true || el.getAttribute?.('contenteditable') === 'true') return true;
      return false;
    }

    function clearFocusIdleReleaseTimer() {
      if (focusIdleReleaseTimer !== null) {
        try { clearTimeoutFn(focusIdleReleaseTimer); } catch { }
        focusIdleReleaseTimer = null;
      }
    }

    function armFocusIdleReleaseTimer() {
      clearFocusIdleReleaseTimer();
      if (disposed || !started || !sectionFocusInside || sectionFocusIsTextEdit || isInlineRenameActiveNow()) {
        return;
      }
      if (orderFreezeFocusIdleMs <= 0) {
        return;
      }
      focusIdleReleaseTimer = setTimeoutFn(() => {
        focusIdleReleaseTimer = null;
        if (disposed || !started) return;
        if (sectionFocusIsTextEdit || isInlineRenameActiveNow() || isTextEditingElement(doc?.activeElement)) {
          return;
        }
        sectionFocusInside = false;
        sectionFocusIsTextEdit = false;
        maybeFlushOrderFreeze();
      }, orderFreezeFocusIdleMs);
      if (focusIdleReleaseTimer && typeof focusIdleReleaseTimer.unref === 'function') {
        try { focusIdleReleaseTimer.unref(); } catch { }
      }
    }

    function clearOrderFreezeTimers() {
      if (hoverLeaveGraceTimer !== null) {
        try { clearTimeoutFn(hoverLeaveGraceTimer); } catch { }
        hoverLeaveGraceTimer = null;
      }
      if (focusBlurGraceTimer !== null) {
        try { clearTimeoutFn(focusBlurGraceTimer); } catch { }
        focusBlurGraceTimer = null;
      }
      clearFocusIdleReleaseTimer();
      if (clickCooldownTimer !== null) {
        try { clearTimeoutFn(clickCooldownTimer); } catch { }
        clickCooldownTimer = null;
      }
    }

    function isSubmenuOpenNow() {
      return Boolean(submenuEl && submenuEl.isConnected !== false);
    }

    function isRowMenuOpenNow() {
      return Boolean(sectionEl && sectionEl.isConnected !== false && sectionEl.querySelector?.('[data-menu-open="true"]'));
    }

    function isBatchModeActiveNow() {
      return Boolean(doc?.querySelector?.('[data-ag-batch-mode="true"]'));
    }

    function isInlineRenameActiveNow() {
      return Boolean(sectionEl && sectionEl.isConnected !== false && sectionEl.querySelector?.('input[data-testid="ag-sbr-rename-input"], [data-renaming="true"]'));
    }

    function isClickCooldownActiveNow() {
      return clickCooldownUntil > Date.now();
    }

    function isOrderLockHeldNow() {
      const sectionScrolledAway = Boolean(
        activeMountMode === 'fallback-scroll-away'
        && scrollSlotEl
        && scrollSlotEl.getAttribute?.('data-scrolled-away') === 'true'
      );
      if (!sectionEl || sectionEl.isConnected === false || sectionEl.hidden === true || sectionScrolledAway) {
        sectionPointerHovering = false;
        if (hoverLeaveGraceTimer !== null) {
          try { clearTimeoutFn(hoverLeaveGraceTimer); } catch { }
          hoverLeaveGraceTimer = null;
        }
        if (!sectionFocusIsTextEdit && !isInlineRenameActiveNow()) {
          sectionFocusInside = false;
          sectionFocusIsTextEdit = false;
          clearFocusIdleReleaseTimer();
          if (focusBlurGraceTimer !== null) {
            try { clearTimeoutFn(focusBlurGraceTimer); } catch { }
            focusBlurGraceTimer = null;
          }
        }
      }
      return Boolean(
        sectionPointerHovering
        || hoverLeaveGraceTimer !== null
        || sectionFocusInside
        || focusBlurGraceTimer !== null
        || isClickCooldownActiveNow()
        || isSubmenuOpenNow()
        || isRowMenuOpenNow()
        || isBatchModeActiveNow()
        || isInlineRenameActiveNow()
      );
    }

    function captureFrozenOrderSnapshot() {
      if (frozenOrderIds.length > 0) return;
      if (lastRenderedIds.length > 0) {
        frozenOrderIds = lastRenderedIds.map((id) => normalizeSessionIdKey(id)).filter(Boolean);
      }
    }

    function syncOrderFreezeIndicatorsDom() {
      if (!sectionEl || sectionEl.isConnected === false) return;
      const frozenActive = Boolean(isOrderLockHeldNow() && frozenOrderIds.length > 0);
      setAttrIfChanged(sectionEl, 'data-order-frozen', frozenActive ? 'true' : 'false');
      setAttrIfChanged(sectionEl, 'data-order-dirty', pendingOrderDirty ? 'true' : 'false');
      const dot = sectionEl.querySelector?.('[data-testid="ag-sidebar-recent-order-dirty"]');
      if (dot) {
        dot.hidden = !pendingOrderDirty;
        if (pendingOrderDirty) {
          const copy = getSidebarRecentCopy(currentLang);
          setAttrIfChanged(dot, 'title', copy.orderFreezePendingTitle);
          setAttrIfChanged(dot, 'aria-label', copy.orderFreezePendingTitle);
        }
      }
    }

    function breakOrderFreeze(opts = {}) {
      const clearLocks = Boolean(opts && opts.clearLocks === true);
      frozenOrderIds = [];
      pendingOrderDirty = false;
      bypassOrderFreezeOnce = true;
      clickCooldownUntil = 0;
      if (clickCooldownTimer !== null) {
        try { clearTimeoutFn(clickCooldownTimer); } catch { }
        clickCooldownTimer = null;
      }
      if (clearLocks) {
        sectionPointerHovering = false;
        sectionFocusInside = false;
        sectionFocusIsTextEdit = false;
        clearOrderFreezeTimers();
      }
      syncOrderFreezeIndicatorsDom();
    }

    function pruneFrozenOrderIds(removedNormIds) {
      if (!removedNormIds || frozenOrderIds.length === 0) return;
      const dropSet = removedNormIds instanceof Set ? removedNormIds : new Set(removedNormIds);
      if (dropSet.size === 0) return;
      frozenOrderIds = frozenOrderIds.filter((nid) => !dropSet.has(nid));
    }

    function maybeFlushOrderFreeze() {
      if (disposed || !started || !enabled) return;
      if (isOrderLockHeldNow()) {
        syncOrderFreezeIndicatorsDom();
        return;
      }
      const hadPending = pendingOrderDirty;
      frozenOrderIds = [];
      pendingOrderDirty = false;
      syncOrderFreezeIndicatorsDom();
      if (hadPending) {
        lastRenderSig = '';
        syncAll();
      }
    }

    function clearOptimisticSelectionState() {
      optimisticSelectedNorm = '';
      optimisticOriginRouteNorm = '';
      optimisticSelectedUntil = 0;
      if (optimisticSelectTimer !== null) {
        try { clearTimeoutFn(optimisticSelectTimer); } catch { }
        optimisticSelectTimer = null;
      }
    }

    function applySelectionStateToRecentRows(selectedNorm) {
      const targetNorm = normalizeSessionIdKey(selectedNorm || '');
      const allRows = Array.from(sectionEl?.querySelectorAll?.(`[${RECENT_ROW_ATTR}="true"]`) || []);
      for (let ri = 0; ri < allRows.length; ri += 1) {
        const rEl = allRows[ri];
        const rNorm = normalizeSessionIdKey(rEl.getAttribute?.('data-cascade-id') || '');
        setAttrIfChanged(rEl, 'data-selected', targetNorm && rNorm === targetNorm ? 'true' : 'false');
      }
    }

    function resolveEffectiveSelectedNorm(activeRouteNorm) {
      if (!optimisticSelectedNorm) return activeRouteNorm;
      const now = Date.now();
      if (activeRouteNorm === optimisticSelectedNorm || now >= optimisticSelectedUntil || activeRouteNorm !== optimisticOriginRouteNorm) {
        clearOptimisticSelectionState();
        return activeRouteNorm;
      }
      return optimisticSelectedNorm;
    }

    function armClickReviewCooldown() {
      captureFrozenOrderSnapshot();
      const cooldownMs = orderFreezeClickCooldownMs;
      if (clickCooldownTimer !== null) {
        try { clearTimeoutFn(clickCooldownTimer); } catch { }
        clickCooldownTimer = null;
      }
      if (cooldownMs <= 0) {
        clickCooldownUntil = 0;
        return;
      }
      clickCooldownUntil = Date.now() + cooldownMs;
      syncOrderFreezeIndicatorsDom();
      clickCooldownTimer = setTimeoutFn(() => {
        clickCooldownTimer = null;
        if (Date.now() >= clickCooldownUntil) {
          clickCooldownUntil = 0;
        }
        maybeFlushOrderFreeze();
      }, cooldownMs + 16);
      if (clickCooldownTimer && typeof clickCooldownTimer.unref === 'function') {
        try { clickCooldownTimer.unref(); } catch { }
      }
    }

    function bindSectionInteractionListeners(el) {
      if (!el || el.__agSbrFreezeBound) return;
      el.__agSbrFreezeBound = true;
      let lastPointerDownAt = 0;
      const markPointerDown = () => { lastPointerDownAt = Date.now(); };
      el.addEventListener('pointerdown', markPointerDown, true);
      el.addEventListener('mousedown', markPointerDown, true);
      el.addEventListener('mouseenter', () => {
        if (disposed || !started) return;
        if (hoverLeaveGraceTimer !== null) {
          try { clearTimeoutFn(hoverLeaveGraceTimer); } catch { }
          hoverLeaveGraceTimer = null;
        }
        sectionPointerHovering = true;
        captureFrozenOrderSnapshot();
        syncOrderFreezeIndicatorsDom();
      });
      el.addEventListener('mouseleave', () => {
        if (disposed || !started) return;
        sectionPointerHovering = false;
        if (hoverLeaveGraceTimer !== null) {
          try { clearTimeoutFn(hoverLeaveGraceTimer); } catch { }
          hoverLeaveGraceTimer = null;
        }
        if (orderFreezeLeaveGraceMs <= 0) {
          maybeFlushOrderFreeze();
          return;
        }
        hoverLeaveGraceTimer = setTimeoutFn(() => {
          hoverLeaveGraceTimer = null;
          maybeFlushOrderFreeze();
        }, orderFreezeLeaveGraceMs);
        if (hoverLeaveGraceTimer && typeof hoverLeaveGraceTimer.unref === 'function') {
          try { hoverLeaveGraceTimer.unref(); } catch { }
        }
      });
      el.addEventListener('focusin', (ev) => {
        if (disposed || !started) return;
        const tgt = ev?.target || null;
        const isTextInput = isTextEditingElement(tgt);
        if (!isTextInput && (Date.now() - lastPointerDownAt) < 400) {
          return;
        }
        if (focusBlurGraceTimer !== null) {
          try { clearTimeoutFn(focusBlurGraceTimer); } catch { }
          focusBlurGraceTimer = null;
        }
        sectionFocusInside = true;
        sectionFocusIsTextEdit = isTextInput;
        if (isTextInput) {
          clearFocusIdleReleaseTimer();
        } else {
          armFocusIdleReleaseTimer();
        }
        captureFrozenOrderSnapshot();
        syncOrderFreezeIndicatorsDom();
      });
      el.addEventListener('keydown', (ev) => {
        if (disposed || !started) return;
        const tgt = ev?.target || null;
        if (isTextEditingElement(tgt)) {
          sectionFocusIsTextEdit = true;
          clearFocusIdleReleaseTimer();
          return;
        }
        const key = String(ev?.key || '');
        if (sectionFocusInside) {
          armFocusIdleReleaseTimer();
          return;
        }
        if (key === 'ArrowDown' || key === 'ArrowUp' || key === 'Home' || key === 'End' || key === 'Tab') {
          sectionFocusInside = true;
          sectionFocusIsTextEdit = false;
          captureFrozenOrderSnapshot();
          armFocusIdleReleaseTimer();
          syncOrderFreezeIndicatorsDom();
        }
      });
      el.addEventListener('focusout', (ev) => {
        if (disposed || !started) return;
        const nextFocus = ev?.relatedTarget || null;
        if (nextFocus && sectionEl && (nextFocus === sectionEl || sectionEl.contains?.(nextFocus))) {
          const nextIsTextEdit = isTextEditingElement(nextFocus);
          sectionFocusIsTextEdit = nextIsTextEdit;
          if (nextIsTextEdit) {
            clearFocusIdleReleaseTimer();
          } else if (sectionFocusInside) {
            armFocusIdleReleaseTimer();
          }
          return;
        }
        sectionFocusInside = false;
        sectionFocusIsTextEdit = false;
        clearFocusIdleReleaseTimer();
        if (focusBlurGraceTimer !== null) {
          try { clearTimeoutFn(focusBlurGraceTimer); } catch { }
          focusBlurGraceTimer = null;
        }
        if (orderFreezeBlurGraceMs <= 0) {
          maybeFlushOrderFreeze();
          return;
        }
        focusBlurGraceTimer = setTimeoutFn(() => {
          focusBlurGraceTimer = null;
          maybeFlushOrderFreeze();
        }, orderFreezeBlurGraceMs);
        if (focusBlurGraceTimer && typeof focusBlurGraceTimer.unref === 'function') {
          try { focusBlurGraceTimer.unref(); } catch { }
        }
      });
    }

    function getStatusMap() {
      if (typeof options.readStatusMap === 'function') {
        try { return options.readStatusMap() || {}; } catch { }
      }
      if (typeof AGSidebarStatus !== 'undefined' && typeof AGSidebarStatus.readStatusMapFromStorage === 'function') {
        return AGSidebarStatus.readStatusMapFromStorage(storage);
      }
      return {};
    }

    function isPlaceholderSessionToken(rawId) {
      const token = String(rawId || '').trim().toLowerCase();
      return !token || token === '_new';
    }

    function findFocusedPaneIndexFromDom(panes) {
      const domDoc = doc || win?.document || null;
      if (!domDoc || !Array.isArray(panes) || panes.length <= 1) return -1;
      let views = [];
      try {
        if (typeof domDoc.querySelectorAll === 'function') {
          views = Array.from(domDoc.querySelectorAll('[data-testid="conversation-view"]') || []);
        } else if (typeof domDoc.querySelector === 'function') {
          const one = domDoc.querySelector('[data-testid="conversation-view"]');
          if (one) views = [one];
        }
      } catch {
        return -1;
      }
      if (views.length === 0) return -1;
      const connectedViews = views.filter((v) => v && v.isConnected !== false);
      const list = connectedViews.length > 0 ? connectedViews : views;
      for (let i = 0; i < list.length; i += 1) {
        const view = list[i];
        const focusedAttr = String(view?.getAttribute?.('data-focused') ?? view?.dataset?.focused ?? '').toLowerCase();
        if (focusedAttr !== 'true') continue;
        const viewSid = String(
          view.getAttribute?.('data-cascade-id')
          || view.getAttribute?.('data-conversation-id')
          || view.dataset?.cascadeId
          || ''
        ).trim();
        if (viewSid && !isPlaceholderSessionToken(viewSid)) {
          const normViewSid = normalizeSessionIdKey(viewSid);
          const matchedIdx = panes.findIndex((p) => !isPlaceholderSessionToken(p) && normalizeSessionIdKey(p) === normViewSid);
          if (matchedIdx >= 0) return matchedIdx;
        }
        if (i < panes.length) return i;
      }
      return -1;
    }

    function parseRecentRoutePanes(pathname) {
      const segMatch = String(pathname || '').match(/\/c\/([^/?#]+)/i);
      if (!segMatch || !segMatch[1]) return [];
      const rawSeg = segMatch[1];
      if (rawSeg.includes('+')) {
        return rawSeg.split('+').map((part) => {
          try { return decodeURIComponent(part).trim(); } catch { return String(part || '').trim(); }
        }).filter(Boolean);
      }
      let decoded = rawSeg;
      try { decoded = decodeURIComponent(rawSeg); } catch { }
      return decoded.includes('+')
        ? decoded.split('+').map((part) => part.trim()).filter(Boolean)
        : [decoded.trim()].filter(Boolean);
    }

    function resolveCurrentActiveRouteId() {
      const statusMod = (typeof AGSidebarStatus !== 'undefined' && AGSidebarStatus)
        || win?.AGSidebarStatus
        || null;
      if (statusMod && typeof statusMod.resolveActiveRouteSessionId === 'function') {
        return statusMod.resolveActiveRouteSessionId(win, doc);
      }
      try {
        let routerLoc = null;
        const tsr = win?.__TSR_ROUTER__;
        if (tsr && typeof tsr === 'object') {
          const st = (tsr.state && typeof tsr.state === 'object') ? tsr.state : null;
          const candidates = [tsr.pendingBuiltLocation, st?.pendingBuiltLocation, st?.pendingLocation, st?.location, st?.resolvedLocation];
          for (const loc of candidates) {
            if (loc && typeof loc === 'object') {
              routerLoc = loc;
              break;
            }
          }
        }
        const unwrapParam = (raw) => {
          if (raw == null || typeof raw !== 'string') return '';
          let val = raw.trim();
          for (let i = 0; i < 2; i += 1) {
            if (val.length >= 2 && val.startsWith('"') && val.endsWith('"')) {
              try {
                const parsed = JSON.parse(val);
                if (typeof parsed === 'string') {
                  val = parsed.trim();
                  continue;
                }
              } catch {
                break;
              }
            }
            break;
          }
          return val;
        };
        const readFocused = (src) => {
          if (src == null) return '';
          if (typeof src === 'string') {
            const qIdx = src.indexOf('?');
            const rawQs = qIdx >= 0 ? src.slice(qIdx + 1) : src;
            const hIdx = rawQs.indexOf('#');
            const cleanQs = hIdx >= 0 ? rawQs.slice(0, hIdx) : rawQs;
            if (!cleanQs) return '';
            try { return unwrapParam(new URLSearchParams(cleanQs).get('focused')); } catch { return ''; }
          }
          if (typeof src === 'object') return unwrapParam(src.focused);
          return '';
        };
        let focused = readFocused(routerLoc?.search)
          || readFocused(routerLoc?.searchStr)
          || readFocused(routerLoc?.href)
          || readFocused(win?.location?.search)
          || readFocused(win?.location?.href);
        if (focused) {
          try { focused = decodeURIComponent(focused); } catch { }
          if (isPlaceholderSessionToken(focused)) return '';
          return normalizeSessionIdKey(focused);
        }
        const pathname = String(
          (routerLoc && typeof routerLoc.pathname === 'string' && routerLoc.pathname)
            ? routerLoc.pathname
            : (win?.location?.pathname || '')
        );
        const panes = parseRecentRoutePanes(pathname);
        if (panes.length === 0) return '';
        if (panes.length === 1) {
          return isPlaceholderSessionToken(panes[0]) ? '' : normalizeSessionIdKey(panes[0]);
        }
        const focusedPaneIdx = findFocusedPaneIndexFromDom(panes);
        if (focusedPaneIdx >= 0 && focusedPaneIdx < panes.length) {
          const focusedPaneId = panes[focusedPaneIdx];
          return isPlaceholderSessionToken(focusedPaneId) ? '' : normalizeSessionIdKey(focusedPaneId);
        }
        const validPanes = panes.filter((p) => !isPlaceholderSessionToken(p));
        if (validPanes.length === 0) return '';
        return normalizeSessionIdKey(validPanes[0]);
      } catch {
        return '';
      }
    }

    function isStatusFilterCurrentlyActive() {
      if (statusFilterYieldActive) return true;
      if (typeof options.isStatusFilterActive === 'function') {
        try {
          return options.isStatusFilterActive() === true;
        } catch { }
      }
      if (!doc) return false;
      const resultsEl = doc.querySelector?.(FILTER_RESULTS_SELECTOR);
      if (resultsEl && resultsEl.isConnected !== false && resultsEl.hidden !== true && resultsEl.style?.display !== 'none') {
        return true;
      }
      const bannerEl = doc.querySelector?.('[data-testid="ag-sb-filter-banner"]');
      if (bannerEl && bannerEl.isConnected !== false && bannerEl.hidden !== true && bannerEl.style?.display !== 'none') {
        return true;
      }
      return false;
    }

    function emitConfigChange(patch) {
      if (typeof options.onConfigChange === 'function') {
        try { options.onConfigChange({ ...patch }); } catch { }
      }
    }

    function notifyRecentRendered(detail = {}) {
      if (typeof options.onRecentRendered === 'function') {
        try { options.onRecentRendered(detail); } catch { }
      }
      try {
        const target = win || doc;
        if (target && typeof target.dispatchEvent === 'function') {
          const EvtCtor = (win && typeof win.CustomEvent === 'function')
            ? win.CustomEvent
            : (typeof CustomEvent === 'function' ? CustomEvent : null);
          const evt = EvtCtor
            ? new EvtCtor('ag-sidebar-recent-rendered', { detail })
            : { type: 'ag-sidebar-recent-rendered', detail };
          target.dispatchEvent(evt);
        }
      } catch { }
    }

    function hasVisibleStatusFilterUi(parentEl) {
      if (!parentEl || typeof parentEl.querySelector !== 'function') return false;
      const bar = parentEl.querySelector(FILTER_BAR_SELECTOR);
      if (bar && bar.isConnected !== false && bar.hidden !== true) return true;
      const res = parentEl.querySelector(FILTER_RESULTS_SELECTOR);
      if (res && res.isConnected !== false && res.hidden !== true) return true;
      return false;
    }

    function releaseHostLayoutMarksIfUnused() {
      if (!doc) return;
      for (const wrap of Array.from(doc.querySelectorAll?.('[data-ag-sb-host-wrap="true"]') || [])) {
        if (hasVisibleStatusFilterUi(wrap)) continue;
        wrap?.removeAttribute?.('data-ag-sb-host-wrap');
        for (const sc of Array.from(wrap?.querySelectorAll?.('[data-ag-sb-host-scroll="true"]') || [])) {
          sc?.removeAttribute?.('data-ag-sb-host-scroll');
        }
      }
    }

    function collectCandidateSessions(hostCtx) {
      const archivedSet = new Set();
      const docOptState = getDocOptimisticState(doc);
      for (const id of docOptState.archived) {
        const norm = normalizeSessionIdKey(id);
        if (norm) archivedSet.add(norm);
      }
      for (const id of locallyRemovedIds) {
        const norm = normalizeSessionIdKey(id);
        if (norm) archivedSet.add(norm);
      }
      const extArchived = typeof options.getArchivedSessionIds === 'function' ? options.getArchivedSessionIds() : null;
      if (Array.isArray(extArchived)) {
        for (const id of extArchived) {
          const norm = normalizeSessionIdKey(id);
          if (norm) archivedSet.add(norm);
        }
      }
      if (Array.isArray(hostCtx?.archivedIds)) {
        for (const id of hostCtx.archivedIds) {
          const norm = normalizeSessionIdKey(id);
          if (norm) archivedSet.add(norm);
        }
      }

      const collectorMetaRaw = typeof options.getCollectorSessionMeta === 'function'
        ? options.getCollectorSessionMeta()
        : null;
      const getColMeta = (normId) => {
        if (!collectorMetaRaw || !normId) return null;
        if (collectorMetaRaw instanceof Map) return collectorMetaRaw.get(normId) || null;
        if (typeof collectorMetaRaw === 'object') return collectorMetaRaw[normId] || null;
        return null;
      };

      const candidateMap = new Map();
      let seq = 0;
      const mergeCandidate = (rawId, fields = {}) => {
        const clean = String(rawId || '').trim();
        const norm = normalizeSessionIdKey(clean);
        if (!norm || archivedSet.has(norm)) return;
        let rec = candidateMap.get(norm);
        if (!rec) {
          rec = {
            id: clean,
            normId: norm,
            title: '',
            groupLabel: '',
            groupId: '',
            workspaceUri: '',
            workspaceUris: [],
            pinned: false,
            lastActiveMs: 0,
            lastUserPromptMs: 0,
            createdAtMs: 0,
            orderIndex: Number.isFinite(Number(fields.orderIndex)) ? Number(fields.orderIndex) : seq++
          };
          candidateMap.set(norm, rec);
        }
        if (fields.title && !rec.title) rec.title = String(fields.title).trim();
        if (fields.groupLabel && !rec.groupLabel) rec.groupLabel = String(fields.groupLabel).trim();
        if (fields.groupId && !rec.groupId) rec.groupId = String(fields.groupId).trim();
        const mergedWsUris = extractWorkspaceUrisListSafe([rec.workspaceUris, rec.workspaceUri, fields.workspaceUris, fields.workspaceUri]);
        if (mergedWsUris.length > 0) {
          rec.workspaceUris = mergedWsUris;
          if (!rec.workspaceUri) rec.workspaceUri = mergedWsUris[0];
        }
        if (fields.pinned === true) rec.pinned = true;
        const la = parseTimestampMsSafe(fields.lastActiveMs);
        if (la > rec.lastActiveMs) rec.lastActiveMs = la;
        const lu = parseTimestampMsSafe(fields.lastUserPromptMs ?? fields.lastUserInputTime ?? fields.last_user_input_time);
        if (lu > rec.lastUserPromptMs) rec.lastUserPromptMs = lu;
        const cr = parseTimestampMsSafe(fields.createdAtMs);
        if (cr > 0 && (rec.createdAtMs === 0 || cr < rec.createdAtMs)) rec.createdAtMs = cr;
      };

      const mergeCollectorFields = (col) => ({
        title: col?.title || '',
        groupLabel: col?.projectName || col?.project || col?.workspaceTag || '',
        groupId: col?.projectId || '',
        workspaceUris: extractWorkspaceUrisListSafe([col?.workspaceUris, col?.workspacePath, col?.workspaceUri]),
        lastActiveMs: parseTimestampMsSafe(col?.updatedAt ?? col?.lastActiveMs),
        lastUserPromptMs: parseTimestampMsSafe(col?.lastUserPromptMs ?? col?.lastUserInputTime ?? col?.last_user_input_time),
        createdAtMs: parseTimestampMsSafe(col?.createdAt || col?.firstTimestamp || col?.startedAt || 0)
      });

      if (Array.isArray(hostCtx?.unarchivedIds) && hostCtx.unarchivedIds.length > 0) {
        for (let i = 0; i < hostCtx.unarchivedIds.length; i += 1) {
          const cid = hostCtx.unarchivedIds[i];
          const norm = normalizeSessionIdKey(cid);
          if (!norm || archivedSet.has(norm)) continue;
          const m = hostCtx.metaById?.get?.(norm) || null;
          const col = getColMeta(norm);
          if (col?.archived === true) {
            archivedSet.add(norm);
            continue;
          }
          const colF = mergeCollectorFields(col);
          const wsUriBest = m?.workspaceUri || colF.workspaceUris[0] || '';
          const hostLastActiveMs = parseTimestampMsSafe(m?.lastActiveMs);
          const hostLastUserPromptMs = parseTimestampMsSafe(m?.lastUserPromptMs);
          mergeCandidate(m?.id || cid, {
            title: m?.title || hostCtx.titleById?.get?.(norm) || colF.title,
            groupLabel: resolveEffectiveGroupLabel(m?.groupLabel || hostCtx.groupLabelById?.get?.(norm) || colF.groupLabel, wsUriBest),
            groupId: m?.groupId || colF.groupId,
            workspaceUri: wsUriBest,
            workspaceUris: [...(m?.workspaceUris || []), ...colF.workspaceUris],
            pinned: Boolean(m?.pinned),
            lastActiveMs: hostLastActiveMs > 0 ? hostLastActiveMs : colF.lastActiveMs,
            lastUserPromptMs: hostLastUserPromptMs > 0 ? hostLastUserPromptMs : colF.lastUserPromptMs,
            createdAtMs: parseTimestampMsSafe(m?.createdAtMs || colF.createdAtMs || 0),
            orderIndex: Number.isFinite(Number(m?.orderIndex)) ? Number(m.orderIndex) : i
          });
        }
      } else if (hostCtx?.metaById instanceof Map && hostCtx.metaById.size > 0) {
        for (const [normId, m] of hostCtx.metaById.entries()) {
          if (archivedSet.has(normId) || m?.isSubagent === true) continue;
          const col = getColMeta(normId);
          if (col?.archived === true) {
            archivedSet.add(normId);
            continue;
          }
          const colF = mergeCollectorFields(col);
          const wsUriBest = m.workspaceUri || colF.workspaceUris[0] || '';
          const hostLastActiveMs = parseTimestampMsSafe(m.lastActiveMs);
          const hostLastUserPromptMs = parseTimestampMsSafe(m.lastUserPromptMs);
          mergeCandidate(m.id || normId, {
            title: m.title || hostCtx.titleById?.get?.(normId) || colF.title,
            groupLabel: resolveEffectiveGroupLabel(m.groupLabel || hostCtx.groupLabelById?.get?.(normId) || colF.groupLabel, wsUriBest),
            groupId: m.groupId || colF.groupId,
            workspaceUri: wsUriBest,
            workspaceUris: [...(m.workspaceUris || []), ...colF.workspaceUris],
            pinned: Boolean(m.pinned),
            lastActiveMs: hostLastActiveMs > 0 ? hostLastActiveMs : colF.lastActiveMs,
            lastUserPromptMs: hostLastUserPromptMs > 0 ? hostLastUserPromptMs : colF.lastUserPromptMs,
            createdAtMs: parseTimestampMsSafe(m.createdAtMs || colF.createdAtMs || 0),
            orderIndex: m.orderIndex
          });
        }
      }

      const domRows = Array.from(doc?.querySelectorAll?.(NATIVE_ROW_SELECTOR) || []);
      const nowMs = Date.now();
      for (let i = 0; i < domRows.length; i += 1) {
        const row = domRows[i];
        if (!row || row.getAttribute?.(RECENT_ROW_ATTR) === 'true' || row.getAttribute?.('data-ag-sb-result-row') === 'true') {
          continue;
        }
        const cid = (typeof AGSidebarStatus !== 'undefined' && typeof AGSidebarStatus.extractRowSessionId === 'function')
          ? AGSidebarStatus.extractRowSessionId(row)
          : String(row.getAttribute?.('data-cascade-id') || '').trim();
        const norm = normalizeSessionIdKey(cid);
        if (!norm) continue;
        if (row.getAttribute?.('data-ag-batch-deleted') === 'true') {
          archivedSet.add(norm);
          candidateMap.delete(norm);
          continue;
        }
        if (archivedSet.has(norm)) continue;
        const titleEl = row.querySelector?.('[data-testid="conversation-title"], span.truncate, .truncate');
        const domTitle = String(titleEl?.textContent || '').replace(/\s+/g, ' ').trim();
        const rawDomPinned = row.getAttribute?.('data-pinned');
        const hasDomPinnedAttr = rawDomPinned === 'true' || rawDomPinned === 'false';
        const domPinned = rawDomPinned === 'true';
        const timeEl = row.querySelector?.('[data-ag-row-time="true"], .agy-row-status, time');
        const domRelTs = (typeof AGSidebarStatus !== 'undefined' && typeof AGSidebarStatus.parseRelativeTimeToMs === 'function')
          ? AGSidebarStatus.parseRelativeTimeToMs(timeEl?.textContent || '', nowMs)
          : 0;
        const domPromptAttr = parseTimestampMsSafe(
          row.getAttribute?.('data-last-user-input-time')
          || row.getAttribute?.('data-last-user-prompt-ms')
        );
        const col = getColMeta(norm);
        const colF = mergeCollectorFields(col);
        const existing = candidateMap.get(norm);
        if (existing) {
          if (hasDomPinnedAttr) existing.pinned = domPinned;
          if (!existing.title && domTitle) existing.title = domTitle;
          if (!existing.lastActiveMs && domRelTs > 0) existing.lastActiveMs = domRelTs;
          if (!existing.lastUserPromptMs && domPromptAttr > 0) existing.lastUserPromptMs = domPromptAttr;
        } else {
          mergeCandidate(cid, {
            title: domTitle || colF.title,
            groupLabel: resolveEffectiveGroupLabel(colF.groupLabel, colF.workspaceUris[0] || ''),
            groupId: colF.groupId,
            workspaceUri: colF.workspaceUris[0] || '',
            workspaceUris: colF.workspaceUris,
            pinned: domPinned,
            lastActiveMs: domRelTs > 0 ? domRelTs : colF.lastActiveMs,
            lastUserPromptMs: domPromptAttr > 0 ? domPromptAttr : (colF.lastUserPromptMs > 0 ? colF.lastUserPromptMs : domRelTs),
            createdAtMs: colF.createdAtMs,
            orderIndex: seq + i
          });
        }
      }

      if (candidateMap.size === 0 && typeof options.getFallbackCandidates === 'function') {
        try {
          const fb = options.getFallbackCandidates();
          if (Array.isArray(fb)) {
            for (let i = 0; i < fb.length; i += 1) {
              const item = fb[i];
              if (!item) continue;
              const fbWsList = extractWorkspaceUrisListSafe([item.workspaceUris, item.workspaceUri]);
              mergeCandidate(item.id || item.cascadeId, {
                ...item,
                groupLabel: resolveEffectiveGroupLabel(item.groupLabel, fbWsList[0] || item.workspaceUri || ''),
                workspaceUri: fbWsList[0] || item.workspaceUri || '',
                workspaceUris: fbWsList,
                orderIndex: i
              });
            }
          }
        } catch { }
      }

      let activeWorkspace = null;
      if (typeof options.getActiveWorkspace === 'function') {
        try {
          const extWs = options.getActiveWorkspace();
          if (typeof extWs === 'string' && extWs.trim()) {
            activeWorkspace = { uri: extWs.trim(), label: extractWorkspaceBaseName(extWs), groupId: '' };
          } else if (extWs && typeof extWs === 'object' && (extWs.uri || extWs.path || extWs.label || extWs.groupId)) {
            activeWorkspace = {
              uri: String(extWs.uri || extWs.path || '').trim(),
              label: String(extWs.label || '').trim(),
              groupId: String(extWs.groupId || '').trim()
            };
          }
        } catch { }
      }
      const activeRouteNorm = resolveCurrentActiveRouteId();
      if (!activeWorkspace && activeRouteNorm && candidateMap.has(activeRouteNorm)) {
        const curRec = candidateMap.get(activeRouteNorm);
        if (curRec.workspaceUri || curRec.groupLabel || curRec.groupId) {
          activeWorkspace = {
            uri: curRec.workspaceUri,
            label: curRec.groupLabel,
            groupId: curRec.groupId
          };
        }
      }
      if (!activeWorkspace && hostCtx?.activeWorkspace) {
        activeWorkspace = hostCtx.activeWorkspace;
      }

      for (const [normId, rec] of candidateMap.entries()) {
        if (docOptState.titles.has(normId)) {
          rec.title = docOptState.titles.get(normId);
        }
        if (docOptState.pinned.has(normId)) {
          rec.pinned = Boolean(docOptState.pinned.get(normId));
        }
        if (docOptState.unread.has(normId)) {
          rec.unread = Boolean(docOptState.unread.get(normId));
        }
      }

      return {
        candidates: Array.from(candidateMap.values()),
        archivedSet,
        activeWorkspace,
        activeRouteNorm
      };
    }

    function resolveRecentSplitPaneNavTarget(sid, extraRouter = null) {
      const statusMod = (typeof AGSidebarStatus !== 'undefined' && AGSidebarStatus)
        || win?.AGSidebarStatus
        || null;
      if (statusMod && typeof statusMod.resolveSplitPaneNavigationTarget === 'function') {
        return statusMod.resolveSplitPaneNavigationTarget(win, sid, extraRouter, doc);
      }
      const singlePath = `/c/${encodeURIComponent(sid)}`;
      const fallbackSingle = {
        inSplit: false,
        cascadeParam: sid,
        focused: '',
        pathname: singlePath,
        search: '',
        url: singlePath
      };
      if (!sid || isPlaceholderSessionToken(sid)) return fallbackSingle;
      try {
        let routerLoc = null;
        const routers = [];
        if (extraRouter && typeof extraRouter === 'object') routers.push(extraRouter);
        if (win?.__TSR_ROUTER__ && typeof win.__TSR_ROUTER__ === 'object' && win.__TSR_ROUTER__ !== extraRouter) {
          routers.push(win.__TSR_ROUTER__);
        }
        for (const r of routers) {
          const st = (r.state && typeof r.state === 'object') ? r.state : null;
          const candidates = [r.pendingBuiltLocation, st?.pendingBuiltLocation, st?.pendingLocation, st?.location, st?.resolvedLocation];
          for (const loc of candidates) {
            if (loc && typeof loc === 'object') {
              routerLoc = loc;
              break;
            }
          }
          if (routerLoc) break;
        }
        const pathname = String(
          (routerLoc && typeof routerLoc.pathname === 'string' && routerLoc.pathname)
            ? routerLoc.pathname
            : (win?.location?.pathname || '')
        );
        const panes = parseRecentRoutePanes(pathname);
        if (panes.length <= 1) return fallbackSingle;

        const unwrapParam = (raw) => {
          if (raw == null || typeof raw !== 'string') return '';
          let val = raw.trim();
          for (let i = 0; i < 2; i += 1) {
            if (val.length >= 2 && val.startsWith('"') && val.endsWith('"')) {
              try {
                const parsed = JSON.parse(val);
                if (typeof parsed === 'string') {
                  val = parsed.trim();
                  continue;
                }
              } catch {
                break;
              }
            }
            break;
          }
          return val;
        };
        const readFocused = (src) => {
          if (src == null) return '';
          if (typeof src === 'string') {
            const qIdx = src.indexOf('?');
            const rawQs = qIdx >= 0 ? src.slice(qIdx + 1) : src;
            const hIdx = rawQs.indexOf('#');
            const cleanQs = hIdx >= 0 ? rawQs.slice(0, hIdx) : rawQs;
            if (!cleanQs) return '';
            try { return unwrapParam(new URLSearchParams(cleanQs).get('focused')); } catch { return ''; }
          }
          if (typeof src === 'object') return unwrapParam(src.focused);
          return '';
        };
        let decodedFocused = readFocused(routerLoc?.search)
          || readFocused(routerLoc?.searchStr)
          || readFocused(routerLoc?.href)
          || readFocused(win?.location?.search)
          || readFocused(win?.location?.href);
        if (decodedFocused) {
          try { decodedFocused = decodeURIComponent(decodedFocused); } catch { }
        }
        const normSid = normalizeSessionIdKey(sid);
        const isFocusedPlaceholder = Boolean(decodedFocused) && isPlaceholderSessionToken(decodedFocused);
        const focusedNorm = (!decodedFocused || isFocusedPlaceholder)
          ? ''
          : normalizeSessionIdKey(decodedFocused);
        const existingIdx = panes.findIndex((p) => !isPlaceholderSessionToken(p) && normalizeSessionIdKey(p) === normSid);
        let nextPanes;
        let nextFocused;
        if (existingIdx >= 0) {
          nextPanes = panes.slice();
          nextFocused = panes[existingIdx] || sid;
        } else {
          let replaceIdx = -1;
          if (isFocusedPlaceholder) {
            replaceIdx = panes.findIndex((p) => isPlaceholderSessionToken(p));
          } else if (focusedNorm) {
            replaceIdx = panes.findIndex((p) => !isPlaceholderSessionToken(p) && normalizeSessionIdKey(p) === focusedNorm);
          } else {
            replaceIdx = findFocusedPaneIndexFromDom(panes);
            if (replaceIdx < 0) {
              const placeholderIdx = panes.findIndex((p) => isPlaceholderSessionToken(p));
              if (placeholderIdx >= 0) replaceIdx = placeholderIdx;
            }
          }
          if (replaceIdx < 0 || replaceIdx >= panes.length) replaceIdx = 0;
          nextPanes = panes.map((p, idx) => (idx === replaceIdx ? sid : p));
          nextFocused = sid;
        }
        const cascadeParam = nextPanes.join('+');
        const nextPathname = `/c/${nextPanes.map((p) => encodeURIComponent(p)).join('+')}`;
        let rawSearch = '';
        if (routerLoc && typeof routerLoc.searchStr === 'string' && routerLoc.searchStr) {
          rawSearch = routerLoc.searchStr;
        } else if (routerLoc && routerLoc.search && typeof routerLoc.search === 'object') {
          const tmp = new URLSearchParams();
          for (const [k, v] of Object.entries(routerLoc.search)) {
            if (v !== undefined && v !== null) tmp.set(k, typeof v === 'string' ? unwrapParam(v) : String(v));
          }
          rawSearch = tmp.toString();
        } else if (typeof win?.location?.search === 'string') {
          rawSearch = win.location.search;
        }
        const params = new URLSearchParams(rawSearch.startsWith('?') ? rawSearch.slice(1) : rawSearch);
        params.set('focused', nextFocused);
        const nextSearch = `?${params.toString()}`;
        return {
          inSplit: true,
          cascadeParam,
          focused: nextFocused,
          pathname: nextPathname,
          search: nextSearch,
          url: `${nextPathname}${nextSearch}`
        };
      } catch {
        return fallbackSingle;
      }
    }

    function navigateToSession(sessionId, hostCtx) {
      if (typeof options.onNavigateSession === 'function') {
        try {
          const handled = options.onNavigateSession(sessionId, hostCtx);
          if (handled === true) return true;
        } catch { }
      }
      const statusMod = (typeof AGSidebarStatus !== 'undefined' && AGSidebarStatus)
        || win?.AGSidebarStatus
        || null;
      if (statusMod && typeof statusMod.navigateToConversation === 'function') {
        return statusMod.navigateToConversation(doc, win, sessionId, hostCtx);
      }
      const sid = String(sessionId || '').trim();
      const normSid = normalizeSessionIdKey(sid);
      if (!sid || isPlaceholderSessionToken(sid)) return false;
      const router = hostCtx?.router
        || (win?.__TSR_ROUTER__ && typeof win.__TSR_ROUTER__.navigate === 'function' ? win.__TSR_ROUTER__ : null);
      const navTarget = resolveRecentSplitPaneNavTarget(sid, router);
      if (!navTarget.inSplit) {
        try {
          const sidebarList = doc?.querySelector?.(SIDEBAR_LIST_SELECTOR);
          if (sidebarList && typeof sidebarList.querySelectorAll === 'function') {
            const domRows = Array.from(sidebarList.querySelectorAll(NATIVE_ROW_SELECTOR) || []);
            const matchedRow = domRows.find((r) => {
              const direct = String(r?.getAttribute?.('data-cascade-id') || '').trim();
              if (direct && !isPlaceholderSessionToken(direct)) return normalizeSessionIdKey(direct) === normSid;
              const link = r?.querySelector?.('a[href*="/c/"]');
              const href = String(link?.getAttribute?.('href') || '');
              const m = href.match(/\/c\/([^/?#+]+)/i);
              return (m && !isPlaceholderSessionToken(decodeURIComponent(m[1])))
                ? normalizeSessionIdKey(decodeURIComponent(m[1])) === normSid
                : false;
            });
            const linkEl = matchedRow?.querySelector?.('a[href]');
            if (linkEl && typeof linkEl.click === 'function') {
              linkEl.click();
              return true;
            }
          }
        } catch { }
      }
      const fallbackHistoryPush = () => {
        try {
          if (win?.history && typeof win.history.pushState === 'function') {
            const curFull = `${String(win.location?.pathname || '')}${String(win.location?.search || '')}`;
            if (curFull !== navTarget.url) {
              win.history.pushState({}, '', navTarget.url);
              if (typeof win.dispatchEvent === 'function') {
                const evt = typeof PopStateEvent === 'function'
                  ? new PopStateEvent('popstate')
                  : (typeof Event === 'function' ? new Event('popstate') : null);
                if (evt) win.dispatchEvent(evt);
              }
            }
            return true;
          }
        } catch { }
        return false;
      };
      try {
        if (router && typeof router.navigate === 'function') {
          const navOptions = navTarget.inSplit
            ? {
              to: '/c/$cascadeId',
              params: { cascadeId: navTarget.cascadeParam },
              search: (prev) => {
                const next = (prev && typeof prev === 'object') ? { ...prev } : {};
                next.focused = navTarget.focused;
                return next;
              }
            }
            : { to: '/c/$cascadeId', params: { cascadeId: sid } };
          const navRet = router.navigate(navOptions);
          if (navRet && typeof navRet.then === 'function') {
            navRet.catch(() => { fallbackHistoryPush(); });
          }
          return true;
        }
      } catch { }
      return fallbackHistoryPush();
    }

    const SUBMENU_FOCUSABLE_SELECTOR = 'button, [role="switch"], [role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"]';

    function getSubmenuFocusableItems(panel) {
      if (!panel || typeof panel.querySelectorAll !== 'function') return [];
      return Array.from(panel.querySelectorAll(SUBMENU_FOCUSABLE_SELECTOR) || []).filter((el) => {
        if (!el || el.disabled === true || el.hidden === true) return false;
        if (el.getAttribute?.('aria-disabled') === 'true') return false;
        return true;
      });
    }

    function focusElementSafely(el) {
      if (!el || typeof el.focus !== 'function') return false;
      try {
        el.focus({ preventScroll: true });
        return true;
      } catch {
        try {
          el.focus();
          return true;
        } catch {
          return false;
        }
      }
    }

    function focusFirstSubmenuItem(panel) {
      if (!panel) return false;
      const items = getSubmenuFocusableItems(panel);
      if (items.length > 0) {
        return focusElementSafely(items[0]);
      }
      return focusElementSafely(panel);
    }

    function handleSubmenuKeyDown(ev) {
      if (disposed || !started || !submenuEl || submenuEl.isConnected === false || !ev) return false;
      if (ev.__agSbrKeyHandled) return false;
      const key = String(ev.key || '');
      if (key === 'Escape') {
        ev.__agSbrKeyHandled = true;
        ev.preventDefault?.();
        ev.stopPropagation?.();
        ev.stopImmediatePropagation?.();
        closeSubmenu({ restoreFocus: true });
        return true;
      }
      if (key === 'ArrowLeft' && submenuSource === 'native-menu') {
        const tgt = ev.target;
        const activeEl = doc?.activeElement || null;
        const inside = Boolean(
          (tgt && (tgt === submenuEl || submenuEl.contains?.(tgt)))
          || (activeEl && (activeEl === submenuEl || submenuEl.contains?.(activeEl)))
        );
        if (inside) {
          ev.__agSbrKeyHandled = true;
          ev.preventDefault?.();
          ev.stopPropagation?.();
          ev.stopImmediatePropagation?.();
          closeSubmenu({ restoreFocus: true });
          return true;
        }
      }
      if (key !== 'ArrowDown' && key !== 'ArrowUp' && key !== 'Home' && key !== 'End') {
        return false;
      }
      const tgt = ev.target;
      const activeEl = doc?.activeElement || null;
      const inside = Boolean(
        (tgt && (tgt === submenuEl || submenuEl.contains?.(tgt)))
        || (activeEl && (activeEl === submenuEl || submenuEl.contains?.(activeEl)))
      );
      if (!inside) return false;
      const items = getSubmenuFocusableItems(submenuEl);
      if (items.length === 0) return false;
      ev.__agSbrKeyHandled = true;
      ev.preventDefault?.();
      ev.stopPropagation?.();
      ev.stopImmediatePropagation?.();
      lastSubmenuInteractAt = Date.now();
      if (submenuSource === 'detached-native') {
        scheduleDetachedWatchdog();
      }
      if (key === 'Home') {
        focusElementSafely(items[0]);
        return true;
      }
      if (key === 'End') {
        focusElementSafely(items[items.length - 1]);
        return true;
      }
      const currentEl = (activeEl && items.includes(activeEl))
        ? activeEl
        : ((tgt && items.includes(tgt)) ? tgt : null);
      const curIdx = currentEl ? items.indexOf(currentEl) : -1;
      let nextIdx;
      if (key === 'ArrowDown') {
        nextIdx = curIdx === -1 ? 0 : (curIdx + 1) % items.length;
      } else {
        nextIdx = curIdx === -1 ? (items.length - 1) : (curIdx - 1 + items.length) % items.length;
      }
      focusElementSafely(items[nextIdx]);
      return true;
    }

    function closeSubmenu(opts = null) {
      const shouldRestoreFocus = Boolean(opts && opts.restoreFocus === true);
      const returnTarget = (submenuAnchorEl && submenuAnchorEl.isConnected !== false)
        ? submenuAnchorEl
        : (submenuReturnFocusEl && submenuReturnFocusEl.isConnected !== false
          ? submenuReturnFocusEl
          : (sectionEl?.querySelector?.(`[data-testid="${CONFIG_TRIGGER_TESTID}"]`) || null));
      clearSubmenuTimers();
      submenuPointerActive = false;
      detachedEnteredAt = 0;
      if (submenuAnchorEl && typeof submenuAnchorEl.setAttribute === 'function') {
        try { submenuAnchorEl.setAttribute('aria-expanded', 'false'); } catch { }
      }
      if (submenuEl) {
        try { submenuEl.remove(); } catch { }
        submenuEl = null;
      }
      submenuAnchorEl = null;
      submenuReturnFocusEl = null;
      submenuNativeMenuEl = null;
      submenuSource = '';
      if (shouldRestoreFocus && returnTarget && returnTarget.isConnected !== false) {
        focusElementSafely(returnTarget);
      }
      if (started && !disposed) {
        maybeFlushOrderFreeze();
      }
    }

    function resolveSidebarRightEdge(anchorEl) {
      let bestRight = 0;
      const candidates = [
        sectionEl,
        anchorEl?.closest?.(`[data-testid="${SECTION_TESTID}"]`),
        doc?.querySelector?.(SIDEBAR_LIST_SELECTOR),
        anchorEl?.closest?.('[role="navigation"], aside, [data-testid="left-sidebar"]'),
        anchorEl
      ];
      for (const cand of candidates) {
        if (!cand || cand.isConnected === false || typeof cand.getBoundingClientRect !== 'function') continue;
        try {
          const r = cand.getBoundingClientRect();
          if (r && r.width > 0 && r.width <= 640 && r.right > bestRight) {
            bestRight = r.right;
          }
        } catch { }
      }
      return bestRight;
    }

    function positionSubmenu(panel, anchorEl, sourceKind) {
      if (!panel || !anchorEl) return;
      const vw = Number(win?.innerWidth || 1280);
      const vh = Number(win?.innerHeight || 820);
      const panelW = Number(panel.offsetWidth || 244);
      const panelH = Number(panel.offsetHeight || 310);
      let left = 240;
      let top = 80;
      if (typeof anchorEl.getBoundingClientRect === 'function') {
        try {
          const rect = anchorEl.getBoundingClientRect();
          if (rect && (rect.width > 0 || rect.height > 0 || rect.left > 0 || rect.top > 0)) {
            if (sourceKind === 'native-menu') {
              const rightSide = rect.right + 6;
              if (rightSide + panelW <= vw - 8) {
                left = rightSide;
              } else {
                left = Math.max(8, rect.left - panelW - 6);
              }
              top = rect.top - 4;
            } else {
              const sidebarRight = resolveSidebarRightEdge(anchorEl);
              const outsideRight = Math.max(rect.right, sidebarRight) + 6;
              if (outsideRight + panelW <= vw - 8) {
                left = outsideRight;
                top = rect.top - 4;
              } else if (rect.left - panelW - 6 >= 8) {
                left = rect.left - panelW - 6;
                top = rect.top - 4;
              } else {
                left = Math.max(8, vw - panelW - 8);
                top = rect.bottom + 4;
              }
            }
          }
        } catch { }
      }
      top = Math.max(8, Math.min(top, Math.max(8, vh - panelH - 8)));
      left = Math.max(8, Math.min(left, Math.max(8, vw - panelW - 8)));
      if (panel.style) {
        panel.style.left = `${Math.round(left)}px`;
        panel.style.top = `${Math.round(top)}px`;
      }
    }

    function applyUserSettingPatch(patch) {
      let changed = false;
      const emitted = {};
      if (typeof patch.enabled === 'boolean' && patch.enabled !== enabled) {
        enabled = patch.enabled;
        emitted.sidebarRecentEnabled = enabled;
        changed = true;
      }
      if (patch.limit !== undefined) {
        const nextLimit = clampRecentLimit(patch.limit);
        if (nextLimit !== limit) {
          limit = nextLimit;
          emitted.sidebarRecentLimit = limit;
          changed = true;
        }
      }
      if (typeof patch.sortBy === 'string') {
        const nextSort = normalizeRecentSortBy(patch.sortBy);
        if (nextSort !== sortBy) {
          sortBy = nextSort;
          emitted.sidebarRecentSortBy = sortBy;
          changed = true;
        }
      }
      if (typeof patch.scope === 'string') {
        const nextScope = normalizeRecentScope(patch.scope);
        if (nextScope !== scope) {
          scope = nextScope;
          emitted.sidebarRecentScope = scope;
          changed = true;
        }
      }
      if (typeof patch.syncFilterLimit === 'boolean' && patch.syncFilterLimit !== syncFilterLimit) {
        syncFilterLimit = patch.syncFilterLimit;
        emitted.sidebarRecentSyncFilterLimit = syncFilterLimit;
        changed = true;
      }
      if (typeof patch.collapsed === 'boolean' && patch.collapsed !== collapsed) {
        collapsed = patch.collapsed;
        emitted.sidebarRecentCollapsed = collapsed;
        changed = true;
      }
      if (changed) {
        breakOrderFreeze();
        lastRenderSig = '';
        emitConfigChange(emitted);
        updateInjectedMenuEntrySummaries();
        if (submenuEl && submenuEl.isConnected !== false) {
          renderSubmenuContent(submenuEl);
        }
        syncAll();
      }
      return changed;
    }

    function renderSubmenuContent(panel) {
      if (!panel || !doc) return;
      const prevScrollTop = Number(panel.scrollTop || 0);
      const activeBefore = doc.activeElement || null;
      const focusedTestId = (activeBefore && panel.contains?.(activeBefore))
        ? String(activeBefore.getAttribute?.('data-testid') || '')
        : '';
      const copy = getSidebarRecentCopy(currentLang);
      setAttrIfChanged(panel, 'data-theme', currentTheme);

      const children = [];

      const toggleRow = doc.createElement('div');
      toggleRow.className = 'ag-sbr-sub-row';
      toggleRow.setAttribute('data-testid', 'ag-sbr-sub-toggle-row');
      const toggleLbl = doc.createElement('span');
      toggleLbl.className = 'ag-sbr-sub-row-label';
      toggleLbl.textContent = copy.toggleShowLabel;
      const toggleSw = doc.createElement('button');
      toggleSw.type = 'button';
      toggleSw.className = 'ag-sbr-sub-switch';
      toggleSw.setAttribute('role', 'switch');
      toggleSw.setAttribute('aria-checked', enabled ? 'true' : 'false');
      toggleSw.setAttribute('aria-label', copy.toggleShowLabel);
      toggleSw.setAttribute('data-testid', 'ag-sbr-sub-enabled-switch');
      const doToggleEnabled = (ev) => {
        ev?.stopPropagation?.();
        applyUserSettingPatch({ enabled: !enabled });
      };
      toggleSw.addEventListener('click', doToggleEnabled);
      toggleRow.addEventListener('click', doToggleEnabled);
      toggleRow.appendChild(toggleLbl);
      toggleRow.appendChild(toggleSw);
      children.push(toggleRow);

      const sep1 = doc.createElement('div');
      sep1.className = 'ag-sbr-sub-sep';
      children.push(sep1);

      const limitTitle = doc.createElement('div');
      limitTitle.className = 'ag-sbr-sub-group-title';
      limitTitle.textContent = copy.limitSectionLabel;
      children.push(limitTitle);

      const limitBar = doc.createElement('div');
      limitBar.className = 'ag-sbr-limit-bar';

      const presetsWrap = doc.createElement('div');
      presetsWrap.className = 'ag-sbr-presets';
      for (const presetN of LIMIT_PRESETS) {
        const pBtn = doc.createElement('button');
        pBtn.type = 'button';
        pBtn.className = 'ag-sbr-preset-btn';
        pBtn.setAttribute('data-testid', `ag-sbr-sub-limit-${presetN}`);
        pBtn.setAttribute('aria-pressed', limit === presetN ? 'true' : 'false');
        pBtn.textContent = String(presetN);
        pBtn.addEventListener('click', (ev) => {
          ev?.stopPropagation?.();
          applyUserSettingPatch({ limit: presetN, ...(enabled ? {} : { enabled: true }) });
        });
        presetsWrap.appendChild(pBtn);
      }

      const stepper = doc.createElement('div');
      stepper.className = 'ag-sbr-stepper';
      const decBtn = doc.createElement('button');
      decBtn.type = 'button';
      decBtn.className = 'ag-sbr-step-btn';
      decBtn.setAttribute('data-testid', 'ag-sbr-sub-limit-dec');
      decBtn.setAttribute('aria-label', copy.limitDecreaseAria);
      decBtn.textContent = '−';
      decBtn.disabled = limit <= 1;
      decBtn.addEventListener('click', (ev) => {
        ev?.stopPropagation?.();
        applyUserSettingPatch({ limit: limit - 1, ...(enabled ? {} : { enabled: true }) });
      });

      const valEl = doc.createElement('span');
      valEl.className = 'ag-sbr-step-val';
      valEl.setAttribute('data-testid', 'ag-sbr-sub-limit-value');
      valEl.textContent = `${limit} ${copy.limitUnit}`;

      const incBtn = doc.createElement('button');
      incBtn.type = 'button';
      incBtn.className = 'ag-sbr-step-btn';
      incBtn.setAttribute('data-testid', 'ag-sbr-sub-limit-inc');
      incBtn.setAttribute('aria-label', copy.limitIncreaseAria);
      incBtn.textContent = '+';
      incBtn.disabled = limit >= 30;
      incBtn.addEventListener('click', (ev) => {
        ev?.stopPropagation?.();
        applyUserSettingPatch({ limit: limit + 1, ...(enabled ? {} : { enabled: true }) });
      });

      stepper.appendChild(decBtn);
      stepper.appendChild(valEl);
      stepper.appendChild(incBtn);
      limitBar.appendChild(presetsWrap);
      limitBar.appendChild(stepper);
      children.push(limitBar);

      const sep2 = doc.createElement('div');
      sep2.className = 'ag-sbr-sub-sep';
      children.push(sep2);

      const sortTitle = doc.createElement('div');
      sortTitle.className = 'ag-sbr-sub-group-title';
      sortTitle.textContent = copy.sortSectionLabel;
      children.push(sortTitle);

      const sortOptions = [
        { val: 'last_user_prompt', label: copy.sortLastUserPrompt, hint: copy.sortLastUserPromptHint },
        { val: 'last_active', label: copy.sortLastActive, hint: copy.sortLastActiveHint },
        { val: 'created_at', label: copy.sortCreatedAt, hint: '' },
        { val: 'status_priority', label: copy.sortStatusPriority, hint: copy.sortStatusPriorityHint }
      ];
      for (const opt of sortOptions) {
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = 'ag-sbr-radio-item';
        btn.setAttribute('role', 'menuitemradio');
        btn.setAttribute('aria-checked', sortBy === opt.val ? 'true' : 'false');
        btn.setAttribute('data-testid', `ag-sbr-sub-sort-${opt.val}`);
        const mainSpan = doc.createElement('span');
        mainSpan.className = 'ag-sbr-radio-main';
        const lblSpan = doc.createElement('span');
        lblSpan.textContent = opt.label;
        mainSpan.appendChild(lblSpan);
        if (opt.hint) {
          const hintSpan = doc.createElement('span');
          hintSpan.className = 'ag-sbr-radio-hint';
          hintSpan.textContent = opt.hint;
          mainSpan.appendChild(hintSpan);
        }
        const chk = doc.createElement('span');
        chk.className = 'ag-sbr-radio-check';
        chk.innerHTML = ICONS_SVG.check;
        btn.appendChild(mainSpan);
        btn.appendChild(chk);
        btn.addEventListener('click', (ev) => {
          ev?.stopPropagation?.();
          applyUserSettingPatch({ sortBy: opt.val });
        });
        children.push(btn);
      }

      const sep3 = doc.createElement('div');
      sep3.className = 'ag-sbr-sub-sep';
      children.push(sep3);

      const scopeTitle = doc.createElement('div');
      scopeTitle.className = 'ag-sbr-sub-group-title';
      scopeTitle.textContent = copy.scopeSectionLabel;
      children.push(scopeTitle);

      const scopeOptions = [
        { val: 'all', label: copy.scopeAll },
        { val: 'current_project', label: copy.scopeCurrentProject }
      ];
      for (const opt of scopeOptions) {
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = 'ag-sbr-radio-item';
        btn.setAttribute('role', 'menuitemradio');
        btn.setAttribute('aria-checked', scope === opt.val ? 'true' : 'false');
        btn.setAttribute('data-testid', `ag-sbr-sub-scope-${opt.val}`);
        const lblSpan = doc.createElement('span');
        lblSpan.textContent = opt.label;
        const chk = doc.createElement('span');
        chk.className = 'ag-sbr-radio-check';
        chk.innerHTML = ICONS_SVG.check;
        btn.appendChild(lblSpan);
        btn.appendChild(chk);
        btn.addEventListener('click', (ev) => {
          ev?.stopPropagation?.();
          applyUserSettingPatch({ scope: opt.val });
        });
        children.push(btn);
      }

      const sep4 = doc.createElement('div');
      sep4.className = 'ag-sbr-sub-sep';
      children.push(sep4);

      const syncRow = doc.createElement('div');
      syncRow.className = 'ag-sbr-sub-row';
      syncRow.setAttribute('data-testid', 'ag-sbr-sub-sync-filter-row');
      const syncLbl = doc.createElement('span');
      syncLbl.className = 'ag-sbr-sub-row-label';
      const syncText = formatStr(copy.syncFilterLabel, { n: limit });
      syncLbl.textContent = syncText;
      syncLbl.title = syncText;
      const syncSw = doc.createElement('button');
      syncSw.type = 'button';
      syncSw.className = 'ag-sbr-sub-switch';
      syncSw.setAttribute('role', 'switch');
      syncSw.setAttribute('aria-checked', syncFilterLimit ? 'true' : 'false');
      syncSw.setAttribute('aria-label', syncText);
      syncSw.setAttribute('data-testid', 'ag-sbr-sub-sync-filter-switch');
      const doToggleSync = (ev) => {
        ev?.stopPropagation?.();
        applyUserSettingPatch({ syncFilterLimit: !syncFilterLimit });
      };
      syncSw.addEventListener('click', doToggleSync);
      syncRow.addEventListener('click', doToggleSync);
      syncRow.appendChild(syncLbl);
      syncRow.appendChild(syncSw);
      children.push(syncRow);

      if (nativeAutoPinDetected && enabled) {
        const hintBox = doc.createElement('div');
        hintBox.className = 'ag-sbr-hint-box';
        hintBox.setAttribute('data-testid', 'ag-sbr-autopin-hint');
        hintBox.textContent = copy.autoPinConflictHint;
        children.push(hintBox);
      }

      if (typeof panel.replaceChildren === 'function') {
        panel.replaceChildren(...children);
      } else {
        panel.innerHTML = '';
        for (const ch of children) panel.appendChild(ch);
      }
      if (prevScrollTop > 0) {
        try { panel.scrollTop = prevScrollTop; } catch { }
      }
      if (focusedTestId) {
        const restored = panel.querySelector?.(`[data-testid="${focusedTestId}"]`);
        if (restored && !restored.disabled && restored.getAttribute?.('aria-disabled') !== 'true') {
          focusElementSafely(restored);
        } else {
          focusFirstSubmenuItem(panel);
        }
      }
    }

    function openSubmenuForAnchor(anchorEl, sourceKind, nativeMenuEl = null, openOpts = null) {
      if (!doc || !doc.body || !anchorEl) return;
      ensureStyles(doc);
      clearSubmenuTimers();
      captureFrozenOrderSnapshot();
      if (nativeMenuEl) {
        nativeAutoPinDetected = detectNativeAutoPinEnabled(nativeMenuEl);
      }
      if (submenuAnchorEl && submenuAnchorEl !== anchorEl) {
        try { submenuAnchorEl.setAttribute?.('aria-expanded', 'false'); } catch { }
      }
      submenuAnchorEl = anchorEl;
      submenuReturnFocusEl = anchorEl;
      submenuNativeMenuEl = nativeMenuEl;
      submenuSource = sourceKind;
      detachedEnteredAt = 0;
      anchorEl.setAttribute?.('aria-expanded', 'true');

      const copy = getSidebarRecentCopy(currentLang);
      if (!submenuEl || submenuEl.isConnected === false) {
        submenuEl = doc.createElement('div');
        submenuEl.className = 'ag-sbr-submenu';
        submenuEl.tabIndex = -1;
        submenuEl.setAttribute('data-testid', SUBMENU_TESTID);
        submenuEl.setAttribute('role', 'menu');
        submenuEl.setAttribute('aria-label', copy.menuEntryLabel);
        submenuEl.setAttribute(RECENT_ATTR, 'submenu');
        markPluginOwned(submenuEl);
        const touchDetachedActivity = () => {
          lastSubmenuInteractAt = Date.now();
          if (submenuSource === 'detached-native') {
            scheduleDetachedWatchdog();
          }
        };
        const shouldPreventSubmenuFocusLoss = (ev) => {
          const rawTarget = ev?.target;
          if (!rawTarget || rawTarget === submenuEl) return false;
          const target = rawTarget.nodeType === 3 ? rawTarget.parentElement : rawTarget;
          if (!target || target === submenuEl || typeof target.closest !== 'function') return false;
          const interactive = target.closest(
            'button, [role="switch"], [role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"], .ag-sbr-sub-row'
          );
          return Boolean(interactive && submenuEl.contains?.(interactive));
        };
        submenuEl.addEventListener('pointerdown', (ev) => {
          submenuPointerActive = true;
          touchDetachedActivity();
          if (shouldPreventSubmenuFocusLoss(ev)) {
            ev?.preventDefault?.();
          }
        }, true);
        submenuEl.addEventListener('pointerdown', (ev) => {
          submenuPointerActive = true;
          touchDetachedActivity();
          ev?.stopPropagation?.();
          if (shouldPreventSubmenuFocusLoss(ev)) {
            ev?.preventDefault?.();
          }
        });
        submenuEl.addEventListener('mousedown', (ev) => {
          touchDetachedActivity();
          ev?.stopPropagation?.();
          if (shouldPreventSubmenuFocusLoss(ev)) {
            ev?.preventDefault?.();
          }
        });
        submenuEl.addEventListener('scroll', () => {
          touchDetachedActivity();
        });
        submenuEl.addEventListener('wheel', () => {
          touchDetachedActivity();
        }, { passive: true });
        submenuEl.addEventListener('focusin', (ev) => {
          touchDetachedActivity();
          ev?.stopPropagation?.();
        });
        submenuEl.addEventListener('click', (ev) => {
          touchDetachedActivity();
          ev?.stopPropagation?.();
        });
        submenuEl.addEventListener('keydown', (ev) => {
          handleSubmenuKeyDown(ev);
        });
        submenuEl.addEventListener('mouseenter', () => {
          if (submenuSource === 'detached-native') {
            touchDetachedActivity();
          } else {
            clearSubmenuTimers();
          }
        });
        submenuEl.addEventListener('mouseleave', () => {
          if (submenuSource === 'native-menu' && submenuNativeMenuEl && submenuNativeMenuEl.isConnected !== false) {
            scheduleCloseSubmenu(220);
          }
        });
        doc.body.appendChild(submenuEl);
      } else {
        setAttrIfChanged(submenuEl, 'aria-label', copy.menuEntryLabel);
      }
      renderSubmenuContent(submenuEl);
      positionSubmenu(submenuEl, anchorEl, sourceKind);
      if (!openOpts || openOpts.autoFocus !== false) {
        focusFirstSubmenuItem(submenuEl);
      }
    }

    function scheduleCloseSubmenu(delayMs = 160) {
      clearSubmenuTimers();
      submenuCloseTimer = setTimeoutFn(() => {
        submenuCloseTimer = null;
        if (!disposed) closeSubmenu();
      }, delayMs);
    }

    function formatEntrySummaryText(copy) {
      return enabled ? formatStr(copy.menuSummaryCount, { n: limit }) : copy.menuSummaryOff;
    }

    function updateInjectedMenuEntrySummaries() {
      if (!doc || typeof doc.querySelectorAll !== 'function') return;
      const copy = getSidebarRecentCopy(currentLang);
      const summaryText = formatEntrySummaryText(copy);
      for (const entry of Array.from(doc.querySelectorAll(`[${MENU_ENTRY_ATTR}="true"]`) || [])) {
        setAttrIfChanged(entry, 'data-theme', currentTheme);
        const lbl = entry.querySelector?.('.ag-sbr-menu-entry-label');
        if (lbl) lbl.textContent = copy.menuEntryLabel;
        const val = entry.querySelector?.('[data-testid="ag-sbr-menu-entry-summary"]');
        if (val) val.textContent = summaryText;
      }
    }

    function injectIntoNativeCustomizerMenu(menuEl) {
      if (!doc || !menuEl || menuEl.isConnected === false) return null;
      ensureStyles(doc);
      const copy = getSidebarRecentCopy(currentLang);
      nativeAutoPinDetected = detectNativeAutoPinEnabled(menuEl);
      const decorState = detectNativeDecorationsEnabled(menuEl);
      if (typeof decorState === 'boolean') {
        syncNativeDecorationsEnabledState(decorState, { syncImmediate: false });
      }
      if (menuEl.getAttribute?.('data-ag-sbr-menu-watched') !== 'true') {
        try { menuEl.setAttribute?.('data-ag-sbr-menu-watched', 'true'); } catch { }
        menuEl.addEventListener?.('click', () => {
          const tid = setTimeoutFn(() => {
            actionTimers.delete(tid);
            if (disposed || !started || !menuEl || menuEl.isConnected === false) return;
            const nextAutoPin = detectNativeAutoPinEnabled(menuEl);
            const nextDecor = detectNativeDecorationsEnabled(menuEl);
            if (nextAutoPin !== nativeAutoPinDetected) {
              nativeAutoPinDetected = nextAutoPin;
              if (submenuEl && submenuEl.isConnected !== false) renderSubmenuContent(submenuEl);
            }
            if (typeof nextDecor === 'boolean') {
              syncNativeDecorationsEnabledState(nextDecor, { syncImmediate: true });
            }
          }, 40);
          actionTimers.add(tid);
        });
      }

      let entry = typeof menuEl.querySelector === 'function'
        ? menuEl.querySelector(`[${MENU_ENTRY_ATTR}="true"]`)
        : null;
      if (entry && entry.isConnected !== false) {
        updateInjectedMenuEntrySummaries();
        return entry;
      }

      const insertion = findNativeMenuInsertionPoint(menuEl);
      if (!insertion || !insertion.parent) return null;

      entry = doc.createElement('button');
      entry.type = 'button';
      entry.className = 'ag-sbr-menu-entry';
      entry.setAttribute(MENU_ENTRY_ATTR, 'true');
      entry.setAttribute('data-testid', 'ag-sidebar-recent-menu-entry');
      entry.setAttribute('role', 'menuitem');
      entry.setAttribute('aria-haspopup', 'menu');
      entry.setAttribute('aria-expanded', 'false');
      entry.setAttribute('data-theme', currentTheme);
      markPluginOwned(entry);

      const leftSpan = doc.createElement('span');
      leftSpan.className = 'ag-sbr-menu-entry-left';
      const icoSpan = doc.createElement('span');
      icoSpan.className = 'ag-sbr-menu-entry-ico';
      icoSpan.innerHTML = ICONS_SVG.clock;
      const lblSpan = doc.createElement('span');
      lblSpan.className = 'ag-sbr-menu-entry-label';
      lblSpan.textContent = copy.menuEntryLabel;
      leftSpan.appendChild(icoSpan);
      leftSpan.appendChild(lblSpan);

      const rightSpan = doc.createElement('span');
      rightSpan.className = 'ag-sbr-menu-entry-right';
      const sumSpan = doc.createElement('span');
      sumSpan.setAttribute('data-testid', 'ag-sbr-menu-entry-summary');
      sumSpan.textContent = formatEntrySummaryText(copy);
      const chevSpan = doc.createElement('span');
      chevSpan.innerHTML = ICONS_SVG.chevronRight;
      rightSpan.appendChild(sumSpan);
      rightSpan.appendChild(chevSpan);

      entry.appendChild(leftSpan);
      entry.appendChild(rightSpan);

      entry.addEventListener('pointerdown', (ev) => { ev?.stopPropagation?.(); });
      entry.addEventListener('mousedown', (ev) => { ev?.stopPropagation?.(); });
      entry.addEventListener('mouseenter', () => {
        clearSubmenuTimers();
        submenuOpenTimer = setTimeoutFn(() => {
          submenuOpenTimer = null;
          if (!disposed && entry.isConnected !== false) {
            openSubmenuForAnchor(entry, 'native-menu', menuEl, { autoFocus: false });
          }
        }, 90);
      });
      entry.addEventListener('mouseleave', () => {
        if (submenuOpenTimer !== null) {
          clearTimeoutFn(submenuOpenTimer);
          submenuOpenTimer = null;
        }
        if (submenuSource === 'native-menu' && submenuAnchorEl === entry) {
          scheduleCloseSubmenu(220);
        }
      });
      entry.addEventListener('keydown', (ev) => {
        if (!ev) return;
        if (ev.key === 'ArrowRight' || ev.key === 'Enter' || ev.key === ' ' || ev.key === 'Spacebar') {
          ev.preventDefault?.();
          ev.stopPropagation?.();
          openSubmenuForAnchor(entry, 'native-menu', menuEl, { autoFocus: true });
        }
      });
      entry.addEventListener('click', (ev) => {
        ev?.preventDefault?.();
        ev?.stopPropagation?.();
        if (submenuEl && submenuEl.isConnected !== false && submenuAnchorEl === entry) {
          closeSubmenu({ restoreFocus: true });
        } else {
          openSubmenuForAnchor(entry, 'native-menu', menuEl, { autoFocus: true });
        }
      });

      if (insertion.beforeNode && insertion.beforeNode.parentElement === insertion.parent) {
        insertion.parent.insertBefore(entry, insertion.beforeNode);
      } else {
        insertion.parent.appendChild(entry);
      }
      return entry;
    }

    function handleNativeMenuClosed() {
      if (submenuSource !== 'native-menu' || !submenuEl) return;

      if (submenuPointerActive || (Date.now() - lastSubmenuInteractAt) < 400) {
        submenuNativeMenuEl = null;
        submenuAnchorEl = null;
        submenuSource = 'detached-native';
        detachedEnteredAt = Date.now();
        clearSubmenuTimers();
        scheduleDetachedWatchdog();
        return;
      }
      closeSubmenu();
    }

    function syncNativeDecorationsEnabledState(nextDecor, { syncImmediate = false } = {}) {
      if (typeof nextDecor !== 'boolean') return false;
      if (nextDecor === nativeDecorationsEnabled) return false;
      nativeDecorationsEnabled = nextDecor;
      lastRenderSig = '';
      if (enabled && started && !disposed) {
        if (syncImmediate && !isSyncingAll) {
          syncAll();
        } else if (!isSyncingAll) {
          scheduleSync();
        }
      }
      return true;
    }

    function pruneDisconnectedDecorSubmenuObservers() {
      for (const [el, obs] of Array.from(decorSubmenuObservers.entries())) {
        if (!el || el.isConnected === false) {
          try { obs?.disconnect?.(); } catch { }
          decorSubmenuObservers.delete(el);
        }
      }
    }

    function disconnectAllDecorSubmenuObservers() {
      for (const obs of decorSubmenuObservers.values()) {
        try { obs?.disconnect?.(); } catch { }
      }
      decorSubmenuObservers.clear();
      decorSwitchSnapshot = null;
      decorInteractPending = null;
      decorInteractObservedDom = false;
      if (decorInteractTimer !== null) {
        try { clearTimeoutFn(decorInteractTimer); } catch { }
        actionTimers.delete(decorInteractTimer);
        decorInteractTimer = null;
      }
    }

    function captureVisibleDecorSwitchSnapshot() {
      const entries = collectCustomizeDisplaySwitchEntries(doc);
      if (entries.length > 0) {
        decorSwitchSnapshot = { entries, ts: Date.now() };
      }
      return entries;
    }

    function isSwitchTargetDisabled(el) {
      if (!el || el.nodeType !== 1) return false;
      return Boolean(
        el.disabled === true
        || el.getAttribute?.('aria-disabled') === 'true'
        || el.hasAttribute?.('data-disabled')
      );
    }

    function resolveClickedDecorSwitchTarget(rawTarget, subEl, beforeEntries) {
      const el = rawTarget?.nodeType === 3 ? rawTarget.parentElement : rawTarget;
      if (!el || el.nodeType !== 1) return null;
      const matchedNode = typeof el.closest === 'function' ? el.closest(CUSTOMIZE_DISPLAY_SWITCH_SELECTOR) : null;
      if (matchedNode) {
        const sw = resolveCustomizeDisplaySwitchElement(matchedNode, subEl);
        if (isSwitchTargetDisabled(matchedNode) || isSwitchTargetDisabled(sw)) return null;
        return {
          node: matchedNode,
          switchEl: sw || matchedNode,
          testId: String(matchedNode.getAttribute?.('data-testid') || sw?.getAttribute?.('data-testid') || '').trim()
        };
      }
      if (Array.isArray(beforeEntries) && beforeEntries.length > 0) {
        for (let i = 0; i < beforeEntries.length; i += 1) {
          const item = beforeEntries[i];
          if (item.node === el || item.switchEl === el || item.switchEl?.contains?.(el) || item.node?.contains?.(el)) {
            if (isSwitchTargetDisabled(item.node) || isSwitchTargetDisabled(item.switchEl)) return null;
            return { node: item.node, switchEl: item.switchEl, testId: item.testId };
          }
        }
      }
      return null;
    }

    function watchDecorationsSubmenu(subEl) {
      if (!subEl || subEl.isConnected === false) return;
      if (subEl.getAttribute?.('data-ag-sbr-decor-watched') === 'true') return;
      try { subEl.setAttribute?.('data-ag-sbr-decor-watched', 'true'); } catch { }

      const MO = win?.MutationObserver || (typeof MutationObserver === 'function' ? MutationObserver : null);
      if (MO && !decorSubmenuObservers.has(subEl)) {
        try {
          const obs = new MO(() => {
            if (disposed || !started) return;
            if (subEl.isConnected === false) {
              try { obs.disconnect(); } catch { }
              decorSubmenuObservers.delete(subEl);
              return;
            }
            const liveEntries = captureVisibleDecorSwitchSnapshot();
            if (liveEntries.length === 0) return;
            decorInteractObservedDom = true;
            const nextDecor = liveEntries.some((e) => e.checked);
            const changed = syncNativeDecorationsEnabledState(nextDecor, { syncImmediate: true });
            if (!changed && enabled && !isSyncingAll) {
              lastRenderSig = '';
              scheduleSync();
            }
          });
          obs.observe(subEl, { attributes: true, attributeFilter: ['aria-checked', 'data-state'], subtree: true });
          decorSubmenuObservers.set(subEl, obs);
        } catch { }
      }

      const handlePointerDownCapture = () => {
        if (disposed || !started) return;
        captureVisibleDecorSwitchSnapshot();
      };

      const handleInteract = (ev) => {
        if (disposed || !started) return;
        if (ev && ev.type === 'keydown') {
          if (ev.key !== 'Enter' && ev.key !== ' ' && ev.key !== 'Spacebar') return;
        }
        if (decorInteractTimer === null) {
          let beforeEntries = collectCustomizeDisplaySwitchEntries(doc);
          if (beforeEntries.length === 0 && decorSwitchSnapshot && (Date.now() - decorSwitchSnapshot.ts) <= 1500) {
            beforeEntries = decorSwitchSnapshot.entries;
          } else if (beforeEntries.length > 0) {
            decorSwitchSnapshot = { entries: beforeEntries, ts: Date.now() };
          }
          const clickedInfo = resolveClickedDecorSwitchTarget(ev?.target, subEl, beforeEntries);
          decorInteractPending = { beforeEntries, clickedInfo };
          decorInteractObservedDom = false;
        }
        if (decorInteractTimer !== null) {
          try { clearTimeoutFn(decorInteractTimer); } catch { }
          actionTimers.delete(decorInteractTimer);
          decorInteractTimer = null;
        }
        const tid = setTimeoutFn(() => {
          actionTimers.delete(tid);
          decorInteractTimer = null;
          const pendingSnapshot = decorInteractPending;
          const sawDomUpdate = decorInteractObservedDom;
          decorInteractPending = null;
          decorInteractObservedDom = false;
          if (disposed || !started) return;
          const liveEntries = captureVisibleDecorSwitchSnapshot();
          if (liveEntries.length > 0) {
            const nextDecor = liveEntries.some((e) => e.checked);
            const changed = syncNativeDecorationsEnabledState(nextDecor, { syncImmediate: true });
            if (!changed && enabled && !isSyncingAll) {
              lastRenderSig = '';
              scheduleSync();
            }
            return;
          }
          if (!sawDomUpdate && pendingSnapshot && pendingSnapshot.clickedInfo && Array.isArray(pendingSnapshot.beforeEntries) && pendingSnapshot.beforeEntries.length > 0) {
            const ci = pendingSnapshot.clickedInfo;
            let matchedAny = false;
            let toggledOffOne = false;
            const inferredEntries = pendingSnapshot.beforeEntries.map((item) => {
              const isMatch = (ci.switchEl && item.switchEl === ci.switchEl)
                || (ci.node && item.node === ci.node)
                || (ci.testId && item.testId && item.testId === ci.testId);
              if (isMatch) {
                matchedAny = true;
                if (item.checked) toggledOffOne = true;
                return { ...item, checked: !item.checked };
              }
              return item;
            });
            if (matchedAny) {
              decorSwitchSnapshot = { entries: inferredEntries, ts: Date.now() };
              const nextDecor = inferredEntries.some((e) => e.checked);
              const changed = syncNativeDecorationsEnabledState(nextDecor, { syncImmediate: true });
              if (!changed && toggledOffOne && enabled && !isSyncingAll) {
                lastRenderSig = '';
                scheduleSync();
              }
            }
          }
        }, 40);
        decorInteractTimer = tid;
        actionTimers.add(tid);
      };
      subEl.addEventListener?.('pointerdown', handlePointerDownCapture, true);
      subEl.addEventListener?.('click', handleInteract, true);
      subEl.addEventListener?.('keydown', handleInteract, true);
      subEl.addEventListener?.('change', handleInteract);
    }

    function scanNativeCustomizerMenus() {
      menuScanNeeded = false;
      if (disposed || !started || !doc || typeof doc.querySelectorAll !== 'function') return 0;
      pruneDisconnectedDecorSubmenuObservers();
      const rawCandidates = Array.from(doc.querySelectorAll(NATIVE_MENU_CANDIDATE_SELECTOR) || []);
      const seen = new Set();
      const matched = [];
      for (const el of rawCandidates) {
        if (!el || seen.has(el)) continue;
        seen.add(el);
        if (detectNativeSidebarCustomizerMenu(el, win)) matched.push(el);
      }
      const leafMenus = matched.filter((el) => !matched.some((other) => other !== el && typeof el.contains === 'function' && el.contains(other)));
      let injectedCount = 0;
      let activeNativeMenuStillOpen = false;
      for (const el of leafMenus) {
        if (el === submenuNativeMenuEl) activeNativeMenuStillOpen = true;
        if (injectIntoNativeCustomizerMenu(el)) injectedCount += 1;
      }

      const displayNodes = Array.from(doc.querySelectorAll(CUSTOMIZE_DISPLAY_SWITCH_SELECTOR) || []).filter((n) => (
        n && n.nodeType === 1 && n.getAttribute?.('data-ag-ws-owned') !== 'true' && !hasClosedOrHiddenAncestor(n, doc.body)
      ));
      if (displayNodes.length > 0) {
        const subContainers = new Set();
        for (let i = 0; i < displayNodes.length; i += 1) {
          const dn = displayNodes[i];
          const popup = (typeof dn.closest === 'function' ? dn.closest(NATIVE_MENU_CANDIDATE_SELECTOR) : null) || dn.parentElement;
          if (popup) subContainers.add(popup);
        }
        for (const subEl of subContainers) {
          watchDecorationsSubmenu(subEl);
        }
        const liveEntries = captureVisibleDecorSwitchSnapshot();
        if (liveEntries.length > 0) {
          syncNativeDecorationsEnabledState(liveEntries.some((e) => e.checked), { syncImmediate: false });
        }
      }

      if (submenuSource === 'native-menu' && submenuEl && !activeNativeMenuStillOpen) {
        if (!submenuNativeMenuEl || submenuNativeMenuEl.isConnected === false || isElementHiddenOrClosed(submenuNativeMenuEl)) {
          handleNativeMenuClosed();
        }
      }
      return injectedCount;
    }

    function cancelSpacerRemeasureRaf() {
      if (spacerRemeasureRafId !== null) {
        try { cancelRafFn(spacerRemeasureRafId); } catch { }
        spacerRemeasureRafId = null;
      }
    }

    function cancelScrollSyncRaf() {
      if (scrollSyncRafId !== null) {
        try { cancelRafFn(scrollSyncRafId); } catch { }
        scrollSyncRafId = null;
      }
    }

    function applySpacerHeightLock(indexStr, heightPx) {
      if (!doc || !enabled || statusFilterYieldActive) return false;
      const cleanIdx = String(indexStr ?? '').trim();
      const h = Math.round(Number(heightPx) || 0);
      if (!/^\d+$/.test(cleanIdx) || h < 24) return false;
      const st = ensureSpacerLockStyle(doc);
      if (!st) return false;
      const rule = `[data-testid="conversation-list-sidebar"] [data-index="${cleanIdx}"]:empty, [data-testid="conversation-list-sidebar"] [data-index="${cleanIdx}"] > :only-child:empty { min-height: ${h}px !important; }`;
      if (st.textContent !== rule) {
        st.textContent = rule;
      }
      lockedSpacerIndex = cleanIdx;
      lastMeasuredSpacerHeight = h;
      return true;
    }

    function clearSpacerHeightLock(opts = null) {
      const keepMemory = Boolean(opts && opts.keepMemory === true);
      cancelSpacerRemeasureRaf();
      try {
        const st = doc?.getElementById?.(SPACER_LOCK_STYLE_ID);
        if (st && st.textContent) st.textContent = '';
      } catch { }
      if (!keepMemory) {
        lockedSpacerIndex = '';
        lockedPinnedCount = 0;
        lastMeasuredSpacerHeight = 0;
        lastMeasuredSpacerBaseHeight = 12;
      }
    }

    function measureElementHeightPx(el) {
      if (!el || el.isConnected === false) return 0;
      let h = 0;
      if (typeof el.getBoundingClientRect === 'function') {
        try {
          const r = el.getBoundingClientRect();
          if (r && Number.isFinite(Number(r.height)) && Number(r.height) > 0) {
            h = Number(r.height);
          }
        } catch { }
      }
      if (h <= 0 && Number.isFinite(Number(el.offsetHeight)) && Number(el.offsetHeight) > 0) {
        h = Number(el.offsetHeight);
      }
      return Math.round(h);
    }

    function measureSpacerBaseHeightPx(spacerEl, sectionNode = null) {
      if (!spacerEl || spacerEl.isConnected === false) return lastMeasuredSpacerBaseHeight;
      const kids = Array.from(spacerEl.children || []);
      let baseSum = 0;
      let foundOther = false;
      for (let i = 0; i < kids.length; i += 1) {
        const ch = kids[i];
        if (!ch || ch === sectionNode || ch.getAttribute?.('data-testid') === SECTION_TESTID || ch.getAttribute?.(RECENT_ATTR) === 'section') {
          continue;
        }
        foundOther = true;
        const chH = measureElementHeightPx(ch);
        if (chH > 0) baseSum += chH;
      }
      if (foundOther && baseSum > 0) {
        lastMeasuredSpacerBaseHeight = baseSum;
        return baseSum;
      }
      return foundOther ? 0 : lastMeasuredSpacerBaseHeight;
    }

    function measureAndLockSpacerHeight(spacerEl, indexStr) {
      if (disposed || !started || !enabled || statusFilterYieldActive) return 0;
      if (!spacerEl || spacerEl.isConnected === false) return 0;
      const idx = String(indexStr ?? spacerEl.getAttribute?.('data-index') ?? '').trim();
      if (!/^\d+$/.test(idx)) return 0;
      isUpdatingSpacerLock = true;
      try {
        const secNode = (sectionEl && sectionEl.parentElement === spacerEl) ? sectionEl : null;
        const secH = secNode ? measureElementHeightPx(secNode) : 0;
        const baseH = measureSpacerBaseHeightPx(spacerEl, secNode);
        const naturalH = secH > 0 ? (secH + baseH) : measureElementHeightPx(spacerEl);
        if (naturalH >= 24) {
          applySpacerHeightLock(idx, naturalH);
          return naturalH;
        }
      } finally {
        isUpdatingSpacerLock = false;
      }
      return 0;
    }

    function scheduleSpacerRemeasure(spacerEl, indexStr) {
      cancelSpacerRemeasureRaf();
      const rafFn = requestRafFn();
      const run = () => {
        spacerRemeasureRafId = null;
        if (disposed || !started || !enabled || statusFilterYieldActive || activeMountMode !== 'pinned-spacer') return;
        const targetSpacer = (spacerEl && spacerEl.isConnected !== false)
          ? spacerEl
          : (sectionEl && sectionEl.isConnected !== false ? sectionEl.parentElement : null);
        if (!targetSpacer || targetSpacer.isConnected === false) return;
        clearSpacerHeightLock({ keepMemory: true });
        measureAndLockSpacerHeight(targetSpacer, indexStr || targetSpacer.getAttribute?.('data-index') || lockedSpacerIndex);
        updateStickyBarState();
      };
      if (typeof rafFn === 'function') {
        spacerRemeasureRafId = rafFn(run);
      } else {
        run();
      }
    }

    function disconnectSectionResizeObserver() {
      if (sectionResizeObserver) {
        try { sectionResizeObserver.disconnect(); } catch { }
        sectionResizeObserver = null;
      }
      observedResizeSectionEl = null;
    }

    function attachSectionResizeObserver() {
      const wantObserve = Boolean(
        sectionEl
        && sectionEl.isConnected !== false
        && (activeMountMode === 'pinned-spacer' || activeMountMode === 'fallback-scroll-away')
      );
      if (!wantObserve) {
        disconnectSectionResizeObserver();
        return;
      }
      if (sectionResizeObserver && observedResizeSectionEl === sectionEl) return;
      disconnectSectionResizeObserver();
      const RO = win?.ResizeObserver || (typeof ResizeObserver === 'function' ? ResizeObserver : null);
      if (!RO) return;
      try {
        sectionResizeObserver = new RO(() => {
          if (disposed || !started || !enabled || statusFilterYieldActive || isUpdatingSpacerLock) return;
          if (!sectionEl || sectionEl.isConnected === false) return;
          if (activeMountMode === 'pinned-spacer') {
            const spacerEl = sectionEl.parentElement;
            if (!spacerEl || spacerEl.isConnected === false) return;
            const secH = measureElementHeightPx(sectionEl);
            if (secH <= 0) return;
            const baseH = measureSpacerBaseHeightPx(spacerEl, sectionEl);
            const expectedSpacerH = secH + baseH;
            if (Math.abs(expectedSpacerH - lastMeasuredSpacerHeight) > 1) {
              clearSpacerHeightLock({ keepMemory: true });
              measureAndLockSpacerHeight(spacerEl, spacerEl.getAttribute?.('data-index') || lockedSpacerIndex);
            }
            updateStickyBarState();
          } else if (activeMountMode === 'fallback-scroll-away') {
            const prevNat = lastScrollAwayNaturalHeight;
            const curNat = measureFallbackNaturalHeight();
            if (curNat > 0 && Math.abs(curNat - prevNat) > 1) {
              const keepCollapsed = Number(activeScrollHost?.scrollTop || 0) > 0
                || (prevNat > 0 && scrollAwayOffset >= prevNat - 4);
              applyFallbackScrollAwayLayout({ naturalH: curNat, keepFullyScrolledAway: keepCollapsed });
            } else {
              updateStickyBarState();
              updateHeaderConfigTriggerVisibility();
            }
          }
        });
        sectionResizeObserver.observe(sectionEl);
        observedResizeSectionEl = sectionEl;
      } catch {
        sectionResizeObserver = null;
        observedResizeSectionEl = null;
      }
    }

    function resolveExternalQuickPinCtrl() {
      try {
        return typeof options.getQuickPinController === 'function'
          ? (options.getQuickPinController() || null)
          : (options.quickPinController || null);
      } catch {
        return null;
      }
    }

    function countActivePinnedSessions(hostCtx) {
      const docOptState = getDocOptimisticState(doc);
      const archivedNorms = new Set();
      for (const id of docOptState.archived) {
        const norm = normalizeSessionIdKey(id);
        if (norm) archivedNorms.add(norm);
      }
      for (const id of locallyRemovedIds) {
        const norm = normalizeSessionIdKey(id);
        if (norm) archivedNorms.add(norm);
      }
      if (Array.isArray(hostCtx?.archivedIds)) {
        for (const id of hostCtx.archivedIds) {
          const norm = normalizeSessionIdKey(id);
          if (norm) archivedNorms.add(norm);
        }
      }

      const activePinned = new Set();
      let hasHostTruth = false;
      if (Array.isArray(hostCtx?.pinnedIds)) {
        hasHostTruth = true;
        for (const id of hostCtx.pinnedIds) {
          const norm = normalizeSessionIdKey(id);
          if (norm && !archivedNorms.has(norm)) activePinned.add(norm);
        }
      }
      if (hostCtx?.metaById instanceof Map && hostCtx.metaById.size > 0) {
        hasHostTruth = true;
        for (const [norm, m] of hostCtx.metaById.entries()) {
          if (!norm || archivedNorms.has(norm) || m?.isSubagent === true) continue;
          if (m?.pinned === true) activePinned.add(norm);
          else if (m?.pinned === false) activePinned.delete(norm);
        }
      }
      for (const [norm, pinnedVal] of docOptState.pinned.entries()) {
        if (!norm) continue;
        if (pinnedVal && !archivedNorms.has(norm)) activePinned.add(norm);
        else activePinned.delete(norm);
      }
      if (hasHostTruth) {
        return activePinned.size;
      }
      if (doc && typeof doc.querySelectorAll === 'function') {
        for (const row of Array.from(doc.querySelectorAll(`${NATIVE_ROW_SELECTOR}[data-pinned="true"]`) || [])) {
          const cid = String(row.getAttribute?.('data-cascade-id') || '').trim();
          const norm = normalizeSessionIdKey(cid);
          if (norm && !archivedNorms.has(norm)) activePinned.add(norm);
        }
        if (activePinned.size > 0) return activePinned.size;
        if (doc.querySelector?.(PINNED_HEADER_SELECTOR)) return 1;
      }
      return 0;
    }

    function buildReduxSummaryLookup(hostCtx) {
      const map = new Map();
      let prQueryPending = false;
      let prStatusByKey = new Map();
      let ghQueriesSig = '';
      let hostUserToken = '';
      let hostAuthExplicitEmpty = false;
      try {
        const st = hostCtx?.reduxStore?.getState?.();
        if (st && typeof st === 'object') {
          const summaries = st.trajectorySummaries?.summaries;
          if (summaries && typeof summaries === 'object') {
            for (const [rawId, rec] of Object.entries(summaries)) {
              const norm = normalizeSessionIdKey(rawId);
              if (norm && rec && typeof rec === 'object') map.set(norm, rec);
            }
          }
          const ghInfo = extractFulfilledGithubPrStatuses(st.githubApi?.queries);
          prQueryPending = ghInfo.prQueryPending;
          prStatusByKey = ghInfo.prStatusByKey;
          ghQueriesSig = (st.githubApi?.queries && typeof st.githubApi.queries === 'object')
            ? buildGhQueriesSig(ghInfo)
            : '';
          const authInfo = resolveHostAuthIdentityFromState(st);
          hostUserToken = authInfo.hostUserToken;
          hostAuthExplicitEmpty = authInfo.hostAuthExplicitEmpty;
        }
      } catch { }
      return { byNorm: map, prQueryPending, prStatusByKey, ghQueriesSig, hostUserToken, hostAuthExplicitEmpty };
    }

    function extractSessionPrStateFromSummary(summaryRec) {
      if (!summaryRec || typeof summaryRec !== 'object') {
        return { known: false, empty: false, fingerprint: '', lookupKeys: [] };
      }
      const rawIds = Array.isArray(summaryRec.codeReviewIds)
        ? summaryRec.codeReviewIds
        : (Array.isArray(summaryRec.code_review_ids)
          ? summaryRec.code_review_ids
          : (Array.isArray(summaryRec.annotations?.codeReviewIds) ? summaryRec.annotations.codeReviewIds : null));
      if (!rawIds) {
        return { known: false, empty: false, fingerprint: '', lookupKeys: [] };
      }
      const normSet = new Set();
      const lookupSet = new Set();
      for (let i = 0; i < rawIds.length; i += 1) {
        const refInfo = normalizePrRefLookupKeys(rawIds[i]);
        if (!refInfo) continue;
        if (refInfo.fingerprintKey) normSet.add(refInfo.fingerprintKey);
        for (let j = 0; j < refInfo.lookupKeys.length; j += 1) {
          lookupSet.add(refInfo.lookupKeys[j]);
        }
      }
      if (normSet.size === 0) {
        return { known: true, empty: true, fingerprint: '', lookupKeys: [] };
      }
      const sorted = Array.from(normSet).sort();
      return {
        known: true,
        empty: false,
        fingerprint: computeStableFingerprintHex(sorted.join('\n'), 'p1_'),
        lookupKeys: Array.from(lookupSet)
      };
    }

    function resolveFulfilledPrReviewStateForSession(prState, prStatusByKey) {
      if (!prState || !prState.known || prState.empty || !prStatusByKey || prStatusByKey.size === 0) {
        return { reviewState: '', ts: 0 };
      }
      let bestState = '';
      let bestPriority = 0;
      let bestTs = 0;
      const keys = Array.isArray(prState.lookupKeys) ? prState.lookupKeys : [];
      for (let i = 0; i < keys.length; i += 1) {
        const hit = prStatusByKey.get(keys[i]);
        if (!hit || hit.unavailable || !hit.reviewState) continue;
        const prio = PR_REVIEW_STATE_PRIORITY[hit.reviewState] || 0;
        const hitTs = Number(hit.ts || 0);
        if (prio > bestPriority || (prio === bestPriority && hitTs > bestTs)) {
          bestPriority = prio;
          bestState = hit.reviewState;
          bestTs = hitTs;
        }
      }
      return { reviewState: bestState, ts: bestTs };
    }

    function computeWorkspaceHashForSession(normId, hostCtx, summaryRec, fallbackWsUri = '') {
      const meta = hostCtx?.metaById?.get?.(normId) || null;
      const wsList = extractWorkspaceUrisListSafe([
        summaryRec?.workspaces,
        summaryRec?.workspaceUris,
        summaryRec?.workspace_uris,
        summaryRec?.workspaceUri,
        summaryRec?.workspacePath,
        fallbackWsUri,
        meta?.workspaceUri,
        meta?.workspaceUris
      ]);
      const wsKey = wsList[0] ? normalizeWorkspaceKey(wsList[0]) : '';
      return wsKey ? computeStableFingerprintHex(wsKey, 'w1_') : '';
    }

    function resolveCurrentAccountScopeKeyValue() {
      if (currentAccountScopeKey) return currentAccountScopeKey;
      if (typeof options.getAccountScopeKey === 'function') {
        try {
          const val = String(options.getAccountScopeKey() || '').trim();
          if (val && val.toLowerCase() !== 'anonymous') return val;
        } catch { }
      }
      return '';
    }

    function clearDecorationPersistTimers() {
      if (decorPersistTimer !== null) {
        try { clearTimeoutFn(decorPersistTimer); } catch { }
        decorPersistTimer = null;
      }
      if (hydratedReconcileTimer !== null) {
        try { clearTimeoutFn(hydratedReconcileTimer); } catch { }
        hydratedReconcileTimer = null;
      }
    }

    function scheduleHydratedReconcileTimer(delayMs) {
      if (disposed || !started || hydratedReconcileTimer !== null) return;
      const waitMs = Math.max(50, Math.min(hydratedDecorGraceMs + 100, Number(delayMs) || (hydratedDecorGraceMs + 50)));
      hydratedReconcileTimer = setTimeoutFn(() => {
        hydratedReconcileTimer = null;
        if (disposed || !started || !enabled) return;
        scheduleSync();
      }, waitMs);
      if (hydratedReconcileTimer && typeof hydratedReconcileTimer.unref === 'function') {
        try { hydratedReconcileTimer.unref(); } catch { }
      }
    }

    async function flushDecorationsPersistNow() {
      if (decorPersistTimer !== null) {
        try { clearTimeoutFn(decorPersistTimer); } catch { }
        decorPersistTimer = null;
      }
      if (!decorationsBackend || disposed) return { ok: true, skipped: true };
      if (pendingDecorUpserts.size === 0 && pendingDecorRemovals.size === 0) {
        return { ok: true, skipped: true };
      }
      const mutationEpochAtSend = decorMutationEpoch;
      const upserts = Array.from(pendingDecorUpserts.values());
      const removals = Array.from(pendingDecorRemovals.values());
      pendingDecorUpserts.clear();
      pendingDecorRemovals.clear();
      const acctKey = resolveCurrentAccountScopeKeyValue();
      const hostTok = lastKnownHostUserScopeToken;
      const requeuePendingOnTransientFailure = () => {
        if (disposed || mutationEpochAtSend !== decorMutationEpoch || decorPersistRetryCount >= 2) return;
        decorPersistRetryCount += 1;
        for (let i = 0; i < upserts.length; i += 1) {
          const u = upserts[i];
          if (u && u.cascadeId && !pendingDecorUpserts.has(u.cascadeId) && !pendingDecorRemovals.has(u.cascadeId)) {
            pendingDecorUpserts.set(u.cascadeId, u);
          }
        }
        for (let i = 0; i < removals.length; i += 1) {
          const cid = removals[i];
          if (cid && !pendingDecorUpserts.has(cid)) {
            pendingDecorRemovals.add(cid);
          }
        }
        if (started && (pendingDecorUpserts.size > 0 || pendingDecorRemovals.size > 0)) {
          scheduleDecorationPersist();
        }
      };
      try {
        const res = await Promise.resolve(decorationsBackend({
          action: 'upsertBatch',
          ...(acctKey ? { accountScopeKey: acctKey } : {}),
          ...(hostTok ? { hostScopeToken: hostTok } : {}),
          entries: upserts,
          removeSessionIds: removals
        }));
        if (disposed || mutationEpochAtSend !== decorMutationEpoch) return res || { ok: false, staleEpoch: true };
        if (res && res.ok !== false && !res.skippedSwitchInProgress) {
          decorPersistRetryCount = 0;
          if (res.scopeKey) activeDecorBackendScopeKey = String(res.scopeKey);
          const skippedSet = new Set(Array.isArray(res.skippedStaleIds) ? res.skippedStaleIds : []);
          const allUpsertsSkippedStale = skippedSet.size === 0
            && Number(res.skippedStaleCount) > 0
            && Number(res.upsertedCount || 0) === 0
            && res.written !== true;
          for (let i = 0; i < upserts.length; i += 1) {
            const u = upserts[i];
            if (skippedSet.has(u.cascadeId) || allUpsertsSkippedStale) continue;
            const liveEntry = decorationCacheById.get(u.cascadeId);
            if (liveEntry && !liveEntry.hydrated) {
              persistedDecorSigById.set(u.cascadeId, `${liveEntry.sig}|${u.workspaceHash || ''}|${u.prFingerprint || ''}|${u.reviewState || ''}`);
            }
          }
          for (let i = 0; i < removals.length; i += 1) {
            persistedDecorSigById.delete(removals[i]);
          }
        } else if (!res || (res.ok === false && res.code !== 'ACCOUNT_SCOPE_MISMATCH' && res.error !== 'ACCOUNT_SCOPE_MISMATCH')) {
          requeuePendingOnTransientFailure();
        }
        return res || { ok: false };
      } catch (err) {
        requeuePendingOnTransientFailure();
        return { ok: false, error: err?.message || 'persist_failed' };
      }
    }

    function scheduleDecorationPersist() {
      if (!decorationsBackend || disposed || !started) return;
      if (pendingDecorUpserts.size === 0 && pendingDecorRemovals.size === 0) return;
      if (decorPersistTimer !== null) return;
      if (decorPersistDebounceMs <= 0) {
        void flushDecorationsPersistNow();
        return;
      }
      decorPersistTimer = setTimeoutFn(() => {
        decorPersistTimer = null;
        void flushDecorationsPersistNow();
      }, decorPersistDebounceMs);
      if (decorPersistTimer && typeof decorPersistTimer.unref === 'function') {
        try { decorPersistTimer.unref(); } catch { }
      }
    }

    async function hydrateDecorationsFromBackend(opts = {}) {
      if (!decorationsBackend || disposed) return { ok: false, skipped: true };
      const acctKey = resolveCurrentAccountScopeKeyValue();
      const hostTok = lastKnownHostUserScopeToken;
      if (!acctKey && !hostTok && hostAuthExplicitlyLoggedOut) {
        return { ok: true, hydratedCount: 0, skippedUnauthenticated: true };
      }
      const reqEpoch = ++decorHydrationEpoch;
      try {
        const res = await Promise.resolve(decorationsBackend({
          action: 'load',
          ...(acctKey ? { accountScopeKey: acctKey } : {}),
          ...(hostTok ? { hostScopeToken: hostTok } : {})
        }));
        if (disposed || reqEpoch !== decorHydrationEpoch) {
          return { ok: false, staleEpoch: true };
        }
        if (!res || res.ok === false || res.switchInProgress === true) {
          return res || { ok: false };
        }
        decorHydratedOnce = true;
        const nextScopeKey = typeof res.scopeKey === 'string' ? res.scopeKey : '';
        const scopeKeyChanged = Boolean(nextScopeKey && activeDecorBackendScopeKey && nextScopeKey !== activeDecorBackendScopeKey);
        if (nextScopeKey) {
          activeDecorBackendScopeKey = nextScopeKey;
        }
        let cacheMutated = false;
        let needsLivePersistForNewScope = false;
        if (opts && opts.replaceHydratedOnScopeChange === true && scopeKeyChanged) {
          for (const [k, v] of Array.from(decorationCacheById.entries())) {
            if (v && v.hydrated === true) {
              decorationCacheById.delete(k);
              cacheMutated = true;
            }
          }
          persistedDecorSigById.clear();
          needsLivePersistForNewScope = true;
        }
        const serverClearedAt = Number(res.clearedAt) || 0;
        if (serverClearedAt > decorClearedAt) decorClearedAt = serverClearedAt;
        const entries = (res.entries && typeof res.entries === 'object' && !Array.isArray(res.entries)) ? res.entries : {};
        let hydratedCount = 0;
        for (const [rawCid, item] of Object.entries(entries)) {
          if (!item || typeof item !== 'object') continue;
          const norm = normalizeSessionIdKey(item.cascadeId || rawCid);
          if (!norm || locallyRemovedIds.has(norm)) continue;
          const obsAt = Number(item.observedAt || item.updatedAt || 0);
          if (decorClearedAt > 0 && obsAt > 0 && obsAt <= decorClearedAt) continue;
          const sanitized = sanitizeHydratedDecorationSpec(item.spec);
          if (!sanitized) continue;
          const wsHash = typeof item.workspaceHash === 'string' ? item.workspaceHash.trim().toLowerCase() : '';
          const prFp = typeof item.prFingerprint === 'string' ? item.prFingerprint.trim().toLowerCase() : '';
          const reviewSt = normalizePrReviewState(item.reviewState || sanitized.spec.attrs?.['data-state'] || '', null);
          persistedDecorSigById.set(norm, `${sanitized.sig}|${wsHash}|${prFp}|${reviewSt}`);
          const existing = decorationCacheById.get(norm);
          if (existing && existing.hydrated !== true) {
            continue;
          }
          if (decorationCacheById.size >= MAX_DECORATION_CACHE && !decorationCacheById.has(norm)) {
            const oldestKey = decorationCacheById.keys().next().value;
            if (oldestKey !== undefined) decorationCacheById.delete(oldestKey);
          }
          decorationCacheById.set(norm, {
            spec: sanitized.spec,
            sig: sanitized.sig,
            hydrated: true,
            synthesized: isSynthesizedPrSpecSig(sanitized.sig),
            reviewState: reviewSt,
            observedAt: obsAt,
            workspaceHash: wsHash,
            prFingerprint: prFp,
            firstMissingNativeAt: 0
          });
          hydratedCount += 1;
          cacheMutated = true;
        }
        if (needsLivePersistForNewScope && decorationsBackend) {
          let queuedLive = false;
          for (const [cid, entry] of decorationCacheById.entries()) {
            if (!entry || entry.hydrated === true || locallyRemovedIds.has(cid)) continue;
            if (decorClearedAt > 0 && Number(entry.observedAt || 0) <= decorClearedAt) continue;
            const fullSig = `${entry.sig}|${entry.workspaceHash || ''}|${entry.prFingerprint || ''}|${entry.reviewState || ''}`;
            if (persistedDecorSigById.get(cid) === fullSig) continue;
            pendingDecorRemovals.delete(cid);
            pendingDecorUpserts.set(cid, {
              cascadeId: cid,
              spec: entry.spec,
              ...(entry.workspaceHash ? { workspaceHash: entry.workspaceHash } : {}),
              ...(entry.prFingerprint ? { prFingerprint: entry.prFingerprint } : {}),
              ...(entry.reviewState ? { reviewState: entry.reviewState } : {}),
              observedAt: Number(entry.observedAt) || Date.now()
            });
            queuedLive = true;
          }
          if (queuedLive) scheduleDecorationPersist();
        }
        if (cacheMutated && started && !disposed && enabled) {
          lastRenderSig = '';
          scheduleSync();
        }
        return { ok: true, hydratedCount, scopeKey: activeDecorBackendScopeKey };
      } catch (err) {
        return { ok: false, error: err?.message || 'hydrate_failed' };
      }
    }

    function applyDecorationScopeChange(nextAccountKey, nextHostTok, opts = {}) {
      const cleanAcct = String(nextAccountKey || '').trim();
      const cleanHost = String(nextHostTok || '').trim();
      const nextSig = `${cleanAcct}|${cleanHost}`;
      if (nextSig === lastEffectiveDecorScopeSig && opts.force !== true) return false;
      const prevParts = lastEffectiveDecorScopeSig.split('|');
      const prevAcct = prevParts[0] || '';
      const prevHost = prevParts[1] || '';
      const isTrueAccountSwitch = Boolean(
        (prevAcct && cleanAcct && prevAcct !== cleanAcct)
        || (prevAcct && !cleanAcct)
        || (prevHost && cleanHost && prevHost !== cleanHost)
        || (!cleanAcct && prevHost && !cleanHost)
      );
      lastEffectiveDecorScopeSig = nextSig;
      currentAccountScopeKey = cleanAcct;
      if (cleanHost) lastKnownHostUserScopeToken = cleanHost;
      else if (opts.clearHostToken === true) lastKnownHostUserScopeToken = '';

      if (isTrueAccountSwitch) {
        decorHydrationEpoch += 1;
        decorMutationEpoch += 1;
        decorPersistRetryCount = 0;
        clearDecorationPersistTimers();
        pendingDecorUpserts.clear();
        pendingDecorRemovals.clear();
        persistedDecorSigById.clear();
        decorationCacheById.clear();
        activeDecorBackendScopeKey = '';
        if (started && !disposed) {
          lastRenderSig = '';
          if (decorationsBackend && (cleanAcct || cleanHost)) {
            void hydrateDecorationsFromBackend({ reason: 'account-switch' });
          }
          if (opts.skipSync !== true) scheduleSync();
        }
        return true;
      }

      if (started && !disposed && decorationsBackend) {
        void hydrateDecorationsFromBackend({ reason: 'scope-ready', replaceHydratedOnScopeChange: true });
      }
      return true;
    }

    function onExternalDecorationsChanged(ev) {
      if (disposed || !started) return;
      const detail = ev?.detail && typeof ev.detail === 'object' ? ev.detail : {};
      decorHydrationEpoch += 1;
      decorMutationEpoch += 1;
      decorPersistRetryCount = 0;
      clearDecorationPersistTimers();
      pendingDecorUpserts.clear();
      pendingDecorRemovals.clear();
      if (detail.restored === true) {
        decorClearedAt = 0;
        clearedGhQueriesSig = '';
        persistedDecorSigById.clear();
        if (decorationsBackend) void hydrateDecorationsFromBackend({ reason: 'storage-restore' });
        lastRenderSig = '';
        scheduleSync();
        return;
      }
      if (detail.clearedAll === true || detail.mode === 'all') {
        const ts = Number(detail.clearedAt) || Date.now();
        if (ts > decorClearedAt) decorClearedAt = ts;
        try {
          const stNow = boundReduxStore?.getState?.()
            || (typeof AGSidebarStatus !== 'undefined' && typeof AGSidebarStatus.extractHostSidebarContext === 'function'
              ? AGSidebarStatus.extractHostSidebarContext(doc)?.reduxStore?.getState?.()
              : null);
          clearedGhQueriesSig = (stNow?.githubApi?.queries && typeof stNow.githubApi.queries === 'object')
            ? buildGhQueriesSig(extractFulfilledGithubPrStatuses(stNow.githubApi.queries))
            : (lastReduxSnap?.ghQueriesSig || '');
        } catch {
          clearedGhQueriesSig = lastReduxSnap?.ghQueriesSig || '';
        }
        decorationCacheById.clear();
        persistedDecorSigById.clear();
        lastRenderSig = '';
        scheduleSync();
        return;
      }
      if (Array.isArray(detail.removedSessionIds) && detail.removedSessionIds.length > 0) {
        let changed = false;
        for (let i = 0; i < detail.removedSessionIds.length; i += 1) {
          const norm = normalizeSessionIdKey(detail.removedSessionIds[i]);
          if (!norm) continue;
          if (decorationCacheById.delete(norm)) changed = true;
          persistedDecorSigById.delete(norm);
        }
        if (changed) {
          lastRenderSig = '';
          scheduleSync();
        }
      }
    }

    function resolveSafeDecorationForItem(it, hostCtx, summaryLookup) {
      if (!nativeDecorationsEnabled || !it || !it.normId) return null;
      const entry = decorationCacheById.get(it.normId) || null;
      if (!entry) return null;
      if (entry.hydrated === true) {
        const summaryRec = summaryLookup?.byNorm?.get?.(it.normId) || null;
        if (entry.workspaceHash) {
          const liveWsHash = computeWorkspaceHashForSession(it.normId, hostCtx, summaryRec, it.workspaceUri || it.workspaceUris?.[0] || '');
          if (liveWsHash && liveWsHash !== entry.workspaceHash) {
            return null;
          }
        }
        const prState = extractSessionPrStateFromSummary(summaryRec);
        if (prState.known && prState.empty) {
          return null;
        }
        if (prState.known && !prState.empty && entry.prFingerprint && entry.prFingerprint !== prState.fingerprint) {
          return null;
        }
      }
      return entry;
    }

    function syncNativeDecorationsFromDom(hostCtx, summaryLookupArg = null) {
      if (!doc || typeof doc.querySelectorAll !== 'function') return;
      try {
        const st = hostCtx?.reduxStore?.getState?.();
        if (st && typeof st === 'object') {
          const explicitDecor = st.sidebar?.showDecorations
            ?? st.ui?.showDecorations
            ?? st.preferences?.showDecorations
            ?? st.sidebarPreferences?.showDecorations;
          if (typeof explicitDecor === 'boolean') {
            nativeDecorationsEnabled = explicitDecor;
          }
        }
      } catch { }
      const summaryLookup = summaryLookupArg || buildReduxSummaryLookup(hostCtx);
      const acctNow = resolveCurrentAccountScopeKeyValue();
      const explicitHostLogout = Boolean(summaryLookup.hostAuthExplicitEmpty);
      const isExplicitUnauthenticated = Boolean(explicitHostLogout && !acctNow);
      hostAuthExplicitlyLoggedOut = isExplicitUnauthenticated;
      const hostTokNow = summaryLookup.hostUserToken
        ? summaryLookup.hostUserToken
        : (explicitHostLogout ? '' : lastKnownHostUserScopeToken);
      if (acctNow || hostTokNow || (explicitHostLogout && lastKnownHostUserScopeToken)) {
        applyDecorationScopeChange(acctNow, hostTokNow, { skipSync: true, clearHostToken: explicitHostLogout });
      }
      if (isExplicitUnauthenticated) {
        if (decorationCacheById.size > 0 || pendingDecorUpserts.size > 0 || pendingDecorRemovals.size > 0) {
          decorHydrationEpoch += 1;
          decorMutationEpoch += 1;
          decorPersistRetryCount = 0;
          clearDecorationPersistTimers();
          pendingDecorUpserts.clear();
          pendingDecorRemovals.clear();
          persistedDecorSigById.clear();
          decorationCacheById.clear();
          activeDecorBackendScopeKey = '';
        }
        return;
      }

      const nowMs = Date.now();
      const nativeRows = Array.from(doc.querySelectorAll(NATIVE_ROW_SELECTOR) || []);
      const seenNativeIds = new Set();
      const seenWithDecor = new Set();
      for (let i = 0; i < nativeRows.length; i += 1) {
        const row = nativeRows[i];
        if (!row || row.isConnected === false) continue;
        if (row.getAttribute?.(RECENT_ROW_ATTR) === 'true' || row.getAttribute?.('data-ag-sb-result-row') === 'true') continue;
        const cid = (typeof AGSidebarStatus !== 'undefined' && typeof AGSidebarStatus.extractRowSessionId === 'function')
          ? AGSidebarStatus.extractRowSessionId(row)
          : String(row.getAttribute?.('data-cascade-id') || '').trim();
        const norm = normalizeSessionIdKey(cid);
        if (!norm) continue;
        seenNativeIds.add(norm);
        const stackEl = row.querySelector?.(STATUS_ICON_STACK_SELECTOR) || null;
        if (stackEl) {
          const sanitized = sanitizeDecorationStack(stackEl);
          if (sanitized) {
            const summaryRec = summaryLookup.byNorm.get(norm) || null;
            const wsHash = computeWorkspaceHashForSession(norm, hostCtx, summaryRec);
            const prState = extractSessionPrStateFromSummary(summaryRec);
            const livePrHit = resolveFulfilledPrReviewStateForSession(prState, summaryLookup.prStatusByKey);
            const liveReviewState = livePrHit.reviewState
              || normalizePrReviewState(sanitized.spec.attrs?.['data-state'] || sanitized.spec.attrs?.['data-status'] || '', null);
            if (decorationCacheById.size >= MAX_DECORATION_CACHE && !decorationCacheById.has(norm)) {
              const oldestKey = decorationCacheById.keys().next().value;
              if (oldestKey !== undefined) decorationCacheById.delete(oldestKey);
            }
            decorationCacheById.set(norm, {
              spec: sanitized.spec,
              sig: sanitized.sig,
              hydrated: false,
              synthesized: false,
              reviewState: liveReviewState,
              observedAt: nowMs,
              workspaceHash: wsHash,
              prFingerprint: prState.fingerprint,
              firstMissingNativeAt: 0
            });
            seenWithDecor.add(norm);
            const fullPersistSig = `${sanitized.sig}|${wsHash}|${prState.fingerprint}|${liveReviewState}`;
            if (decorationsBackend && persistedDecorSigById.get(norm) !== fullPersistSig) {
              pendingDecorRemovals.delete(norm);
              pendingDecorUpserts.set(norm, {
                cascadeId: norm,
                spec: sanitized.spec,
                ...(wsHash ? { workspaceHash: wsHash } : {}),
                ...(prState.fingerprint ? { prFingerprint: prState.fingerprint } : {}),
                ...(liveReviewState ? { reviewState: liveReviewState } : {}),
                observedAt: nowMs
              });
              scheduleDecorationPersist();
            }
          }
        }
      }
      let triggeredGlobalHide = false;
      if (nativeDecorationsEnabled !== false) {
        for (const [cachedId, cachedEntry] of decorationCacheById.entries()) {
          if (cachedEntry && cachedEntry.firstMissingNativeAt && !seenNativeIds.has(cachedId)) {
            cachedEntry.firstMissingNativeAt = 0;
          }
        }
        let lostLiveDecorCount = 0;
        const removedLiveIds = [];
        for (const norm of seenNativeIds) {
          if (seenWithDecor.has(norm) || !decorationCacheById.has(norm)) continue;
          const existing = decorationCacheById.get(norm);
          const summaryRec = summaryLookup.byNorm.get(norm) || null;
          const prState = extractSessionPrStateFromSummary(summaryRec);
          if (existing && existing.hydrated === true) {
            if (prState.known && prState.empty) {
              decorationCacheById.delete(norm);
              if (decorationsBackend) {
                pendingDecorUpserts.delete(norm);
                pendingDecorRemovals.add(norm);
                scheduleDecorationPersist();
              }
              continue;
            }
            if (summaryLookup.prQueryPending) {
              existing.firstMissingNativeAt = 0;
              scheduleHydratedReconcileTimer(hydratedDecorGraceMs);
              continue;
            }
            if (!existing.firstMissingNativeAt) {
              existing.firstMissingNativeAt = nowMs;
              if (hydratedDecorGraceMs > 0) {
                scheduleHydratedReconcileTimer(hydratedDecorGraceMs);
                continue;
              }
            }
            if (hydratedDecorGraceMs > 0 && (nowMs - existing.firstMissingNativeAt) < hydratedDecorGraceMs) {
              scheduleHydratedReconcileTimer(hydratedDecorGraceMs - (nowMs - existing.firstMissingNativeAt));
              continue;
            }
            decorationCacheById.delete(norm);
            if (decorationsBackend) {
              pendingDecorUpserts.delete(norm);
              pendingDecorRemovals.add(norm);
              scheduleDecorationPersist();
            }
            continue;
          }
          if (
            existing
            && existing.prFingerprint
            && summaryLookup.prQueryPending
            && !(prState.known && prState.empty)
          ) {
            scheduleHydratedReconcileTimer(hydratedDecorGraceMs);
            continue;
          }
          decorationCacheById.delete(norm);
          lostLiveDecorCount += 1;
          removedLiveIds.push(norm);
        }
        if (lostLiveDecorCount >= 2 && seenWithDecor.size === 0) {
          triggeredGlobalHide = true;
          decorationCacheById.clear();
        } else if (removedLiveIds.length > 0 && decorationsBackend) {
          for (let i = 0; i < removedLiveIds.length; i += 1) {
            pendingDecorUpserts.delete(removedLiveIds[i]);
            pendingDecorRemovals.add(removedLiveIds[i]);
          }
          scheduleDecorationPersist();
        }
        if (
          !triggeredGlobalHide
          && !isExplicitUnauthenticated
          && summaryLookup.prStatusByKey
          && summaryLookup.prStatusByKey.size > 0
        ) {
          for (const [norm, summaryRec] of summaryLookup.byNorm.entries()) {
            if (!norm || seenNativeIds.has(norm) || locallyRemovedIds.has(norm)) continue;
            const prState = extractSessionPrStateFromSummary(summaryRec);
            if (!prState.known || prState.empty) continue;
            const prHit = resolveFulfilledPrReviewStateForSession(prState, summaryLookup.prStatusByKey);
            const reviewState = prHit.reviewState;
            if (!reviewState) continue;
            if (decorClearedAt > 0) {
              if (prHit.ts > 0 && prHit.ts <= decorClearedAt) continue;
              if (prHit.ts <= 0 && clearedGhQueriesSig && summaryLookup.ghQueriesSig === clearedGhQueriesSig) continue;
            }
            const synth = buildSynthesizedPrDecorationSpec(reviewState);
            if (!synth) continue;
            const wsHash = computeWorkspaceHashForSession(norm, hostCtx, summaryRec);
            const existing = decorationCacheById.get(norm) || null;
            if (existing) {
              const prMatches = !existing.prFingerprint || existing.prFingerprint === prState.fingerprint;
              const wsMatches = !existing.workspaceHash || !wsHash || existing.workspaceHash === wsHash;
              const stateUnchanged = !existing.reviewState || existing.reviewState === reviewState;
              if (existing.synthesized !== true && prMatches && wsMatches && stateUnchanged) {
                continue;
              }
              if (existing.synthesized === true && existing.sig === synth.sig && prMatches && wsMatches) {
                continue;
              }
            }
            if (decorationCacheById.size >= MAX_DECORATION_CACHE && !decorationCacheById.has(norm)) {
              const oldestKey = decorationCacheById.keys().next().value;
              if (oldestKey !== undefined) decorationCacheById.delete(oldestKey);
            }
            decorationCacheById.set(norm, {
              spec: synth.spec,
              sig: synth.sig,
              hydrated: false,
              synthesized: true,
              reviewState,
              observedAt: nowMs,
              workspaceHash: wsHash,
              prFingerprint: prState.fingerprint,
              firstMissingNativeAt: 0
            });
            const fullPersistSig = `${synth.sig}|${wsHash}|${prState.fingerprint}|${reviewState}`;
            if (decorationsBackend && persistedDecorSigById.get(norm) !== fullPersistSig) {
              pendingDecorRemovals.delete(norm);
              pendingDecorUpserts.set(norm, {
                cascadeId: norm,
                spec: synth.spec,
                ...(wsHash ? { workspaceHash: wsHash } : {}),
                ...(prState.fingerprint ? { prFingerprint: prState.fingerprint } : {}),
                reviewState,
                observedAt: nowMs
              });
              scheduleDecorationPersist();
            }
          }
        }
      }
    }

    function getPinnedStickyOffsetPx(scrollHost, scrollRect, opts = null) {
      if (activeMountMode !== 'pinned-spacer' || !scrollHost || !scrollRect) return 0;
      const pinnedHdr = scrollHost.querySelector?.(PINNED_HEADER_SELECTOR) || null;
      if (!pinnedHdr || pinnedHdr.isConnected === false || typeof pinnedHdr.getBoundingClientRect !== 'function') {
        return 32;
      }
      try {
        const pr = pinnedHdr.getBoundingClientRect();
        const stickyWrap = typeof pinnedHdr.closest === 'function' ? pinnedHdr.closest('[data-index]') : null;
        const wr = (stickyWrap && stickyWrap !== pinnedHdr && typeof stickyWrap.getBoundingClientRect === 'function')
          ? stickyWrap.getBoundingClientRect()
          : null;
        const prH = Number(pr?.height) || 0;
        const wrH = Number(wr?.height) || 0;
        const hdrH = Math.max(prH, wrH);
        if (hdrH <= 0) return 0;
        const topVals = [pr?.top, wr?.top].map((v) => Number(v)).filter((v) => Number.isFinite(v));
        const bottomVals = [pr?.bottom, wr?.bottom].map((v) => Number(v)).filter((v) => Number.isFinite(v));
        const hdrTop = topVals.length > 0 ? Math.min(...topVals) : Number(scrollRect.top);
        const hdrBottom = bottomVals.length > 0 ? Math.max(...bottomVals) : (Number(scrollRect.top) + hdrH);
        const scrollTopPx = Number(scrollHost.scrollTop || 0);
        if (opts && opts.forScrollTarget === true) {
          const stickyOverlap = hdrTop <= Number(scrollRect.top) + 16
            ? Math.round(hdrBottom - Number(scrollRect.top))
            : Math.round(hdrH);
          return Math.min(52, Math.max(Math.round(hdrH), stickyOverlap));
        }
        if (hdrTop <= Number(scrollRect.top) + 16) {
          return Math.min(52, Math.max(Math.round(hdrH), Math.round(hdrBottom - Number(scrollRect.top))));
        }
        if (scrollTopPx > 0 && hdrBottom > Number(scrollRect.top)) {
          return Math.min(52, Math.max(0, Math.round(hdrBottom - Number(scrollRect.top))));
        }
      } catch { }
      return 0;
    }

    function measureFallbackNaturalHeight() {
      if (!sectionEl || sectionEl.isConnected === false || sectionEl.hidden === true) return 0;
      let h = measureElementHeightPx(sectionEl);
      if (h <= 0 && Number.isFinite(Number(sectionEl.scrollHeight)) && Number(sectionEl.scrollHeight) > 0) {
        h = Math.round(Number(sectionEl.scrollHeight));
      }
      if (h > 0) {
        lastScrollAwayNaturalHeight = h;
        return h;
      }
      return lastScrollAwayNaturalHeight;
    }

    function computeFallbackStickyActive(naturalH, offsetPx, scrollTopPx, prevStickyActive) {
      if (naturalH <= 0) {
        return scrollTopPx > 20;
      }
      const remainingH = Math.max(0, naturalH - offsetPx);
      if (!prevStickyActive) {
        return scrollTopPx > 4 || offsetPx >= Math.max(20, naturalH - 4);
      }
      const reopenMargin = Math.min(20, Math.max(8, Math.floor(naturalH * 0.35)));
      return scrollTopPx > 2 || remainingH <= reopenMargin;
    }

    function measureFallbackAvailableHeight(projectedStickyActive = stickyBarActive) {
      const wrap = scrollSlotEl?.parentElement || scrollSlotHostWrap || null;
      if (!wrap || wrap.isConnected === false) return 0;
      let wrapH = measureElementHeightPx(wrap);
      if (wrapH <= 0 && Number.isFinite(Number(wrap.clientHeight)) && Number(wrap.clientHeight) > 0) {
        wrapH = Math.round(Number(wrap.clientHeight));
      }
      if (wrapH <= 0) return 0;
      let siblingFixedH = 0;
      const kids = Array.from(wrap.children || []);
      for (let i = 0; i < kids.length; i += 1) {
        const ch = kids[i];
        if (!ch || ch.nodeType !== 1 || ch.hidden === true) continue;
        if (ch === scrollSlotEl || ch === activeScrollHost) continue;
        if (ch === stickySlotEl) {
          if (projectedStickyActive) siblingFixedH += 32;
          continue;
        }
        if (ch.getAttribute?.('data-testid') === 'conversation-list-sidebar') continue;
        siblingFixedH += measureElementHeightPx(ch);
      }
      return Math.max(0, Math.floor(wrapH - siblingFixedH));
    }

    function applyFallbackScrollAwayLayout(opts = {}) {
      if (activeMountMode !== 'fallback-scroll-away' || !scrollSlotEl || !sectionEl) return;
      if (statusFilterYieldActive || sectionEl.hidden === true) {
        scrollSlotEl.hidden = true;
        return;
      }
      scrollSlotEl.hidden = false;
      const naturalH = Number(opts.naturalH) > 0 ? Math.round(Number(opts.naturalH)) : measureFallbackNaturalHeight();
      if (naturalH <= 0) {
        if (scrollSlotEl.style) scrollSlotEl.style.height = '';
        if (sectionEl.style) sectionEl.style.marginTop = '';
        setAttrIfChanged(scrollSlotEl, 'data-scrolled-away', 'false');
        return;
      }
      if (opts.keepFullyScrolledAway && (scrollAwayOffset > 0 || Number(activeScrollHost?.scrollTop || 0) > 0)) {
        scrollAwayOffset = naturalH;
      }
      scrollAwayOffset = Math.max(0, Math.min(naturalH, scrollAwayOffset));
      const remainingH = Math.max(0, naturalH - scrollAwayOffset);
      const projectedStickyActive = computeFallbackStickyActive(
        naturalH,
        scrollAwayOffset,
        Number(activeScrollHost?.scrollTop || 0),
        stickyBarActive
      );
      const availH = measureFallbackAvailableHeight(projectedStickyActive);
      if (scrollAwayOffset <= 0) {
        if (scrollSlotEl.style) {
          scrollSlotEl.style.height = (availH > 0 && naturalH > availH) ? `${availH}px` : '';
        }
        if (sectionEl.style) sectionEl.style.marginTop = '';
      } else {
        const slotH = availH > 0 ? Math.min(remainingH, availH) : remainingH;
        if (scrollSlotEl.style) scrollSlotEl.style.height = `${Math.round(slotH)}px`;
        if (sectionEl.style) sectionEl.style.marginTop = `${-Math.round(scrollAwayOffset)}px`;
      }
      setAttrIfChanged(scrollSlotEl, 'data-scrolled-away', remainingH <= 4 ? 'true' : 'false');
      if (opts.skipStickyUpdate !== true) {
        updateStickyBarState();
        updateHeaderConfigTriggerVisibility();
      }
    }

    function setScrollAwayOffset(nextOffset, opts = {}) {
      const naturalH = Number(opts.naturalH) > 0 ? Math.round(Number(opts.naturalH)) : measureFallbackNaturalHeight();
      if (naturalH <= 0) {
        scrollAwayOffset = 0;
        return 0;
      }
      scrollAwayOffset = Math.max(0, Math.min(naturalH, Number(nextOffset) || 0));
      applyFallbackScrollAwayLayout({ naturalH, skipStickyUpdate: opts.skipStickyUpdate });
      return scrollAwayOffset;
    }

    function onFallbackWheel(ev) {
      if (disposed || !started || !enabled || statusFilterYieldActive || activeMountMode !== 'fallback-scroll-away') {
        return;
      }
      if (!ev || ev.ctrlKey || ev.metaKey || !scrollSlotEl || !sectionEl || sectionEl.hidden === true) return;
      const rawDy = Number(ev.deltaY || 0);
      if (!Number.isFinite(rawDy) || rawDy === 0) return;
      const rawDx = Number(ev.deltaX || 0);
      let dy = rawDy;
      if (ev.deltaMode === 1) {
        dy = rawDy * 32;
      } else if (ev.deltaMode === 2) {
        const pageH = Math.max(200, measureElementHeightPx(scrollSlotHostWrap) || 400);
        dy = rawDy * pageH;
      }
      if (Math.abs(rawDx) > Math.abs(dy) * 1.5) return;

      const naturalH = measureFallbackNaturalHeight();
      if (naturalH <= 0) return;
      pendingScrollBackAlignUntil = 0;

      const target = ev.target;
      const isInsideScrollHost = Boolean(
        activeScrollHost
        && target
        && (target === activeScrollHost || activeScrollHost.contains?.(target))
      );

      if (dy > 0) {
        if (scrollAwayOffset < naturalH) {
          ev.preventDefault?.();
          const canConsume = naturalH - scrollAwayOffset;
          const consumed = Math.min(canConsume, dy);
          const leftover = dy - consumed;
          setScrollAwayOffset(scrollAwayOffset + consumed, { naturalH });
          if (leftover > 0 && activeScrollHost) {
            try {
              activeScrollHost.scrollTop = Math.max(0, Number(activeScrollHost.scrollTop || 0) + leftover);
            } catch { }
            updateStickyBarState();
          }
          return;
        }
        if (!isInsideScrollHost && activeScrollHost) {
          ev.preventDefault?.();
          try {
            activeScrollHost.scrollTop = Math.max(0, Number(activeScrollHost.scrollTop || 0) + dy);
          } catch { }
          updateStickyBarState();
        }
        return;
      }

      const upPx = -dy;
      const curListTop = Number(activeScrollHost?.scrollTop || 0);
      if (curListTop <= 0 && scrollAwayOffset > 0) {
        ev.preventDefault?.();
        setScrollAwayOffset(Math.max(0, scrollAwayOffset - upPx), { naturalH });
        return;
      }
      if (curListTop > 0 && curListTop < upPx && scrollAwayOffset > 0) {
        ev.preventDefault?.();
        try { activeScrollHost.scrollTop = 0; } catch { }
        const leftoverUp = upPx - curListTop;
        setScrollAwayOffset(Math.max(0, scrollAwayOffset - leftoverUp), { naturalH });
        return;
      }
      if (!isInsideScrollHost && curListTop > 0 && activeScrollHost) {
        ev.preventDefault?.();
        try {
          activeScrollHost.scrollTop = Math.max(0, curListTop - upPx);
        } catch { }
        updateStickyBarState();
      }
    }

    function onFallbackFocusIn(ev) {
      if (disposed || !started || !enabled || statusFilterYieldActive || activeMountMode !== 'fallback-scroll-away') {
        return;
      }
      if (!scrollSlotEl || !sectionEl || sectionEl.hidden === true) return;
      const target = ev?.target;
      if (!target || target.nodeType !== 1) return;
      const naturalH = measureFallbackNaturalHeight();
      if (naturalH <= 0) return;

      if (activeScrollHost && (target === activeScrollHost || activeScrollHost.contains?.(target))) {
        if (scrollAwayOffset < naturalH) {
          let needsReveal = false;
          if (typeof activeScrollHost.getBoundingClientRect === 'function') {
            try {
              const hr = activeScrollHost.getBoundingClientRect();
              if (Number(hr.height) < 80) {
                needsReveal = true;
              } else if (typeof target.getBoundingClientRect === 'function') {
                const tr = target.getBoundingClientRect();
                if (Number(tr.height) > 0 && (Number(tr.top) < Number(hr.top) || Number(tr.bottom) > Number(hr.bottom))) {
                  needsReveal = true;
                }
              }
            } catch { }
          } else {
            needsReveal = true;
          }
          if (needsReveal) {
            setScrollAwayOffset(naturalH, { naturalH });
          }
        }
        return;
      }

      if (sectionEl.contains?.(target) && typeof scrollSlotEl.getBoundingClientRect === 'function' && typeof target.getBoundingClientRect === 'function') {
        try {
          const sr = scrollSlotEl.getBoundingClientRect();
          const tr = target.getBoundingClientRect();
          if (Number(tr.height) <= 0) return;
          if (Number(sr.height) <= 4) {
            if (activeScrollHost) {
              try { activeScrollHost.scrollTop = 0; } catch { }
            }
            setScrollAwayOffset(0, { naturalH });
            const sr2 = scrollSlotEl.getBoundingClientRect();
            const tr2 = target.getBoundingClientRect();
            if (Number(sr2.height) > 0 && Number(tr2.bottom) > Number(sr2.bottom)) {
              setScrollAwayOffset(Math.ceil(Number(tr2.bottom) - Number(sr2.bottom) + 4), { naturalH });
            }
            return;
          }
          if (Number(tr.top) < Number(sr.top)) {
            const deltaUp = Math.ceil(Number(sr.top) - Number(tr.top) + 4);
            setScrollAwayOffset(Math.max(0, scrollAwayOffset - deltaUp), { naturalH });
          } else if (Number(tr.bottom) > Number(sr.bottom)) {
            const deltaDown = Math.ceil(Number(tr.bottom) - Number(sr.bottom) + 4);
            setScrollAwayOffset(Math.min(naturalH, scrollAwayOffset + deltaDown), { naturalH });
          }
        } catch { }
      }
    }

    function unbindFallbackWheelHost() {
      if (scrollSlotHostWrap && typeof scrollSlotHostWrap.removeEventListener === 'function') {
        try { scrollSlotHostWrap.removeEventListener('wheel', onFallbackWheel); } catch { }
        try { scrollSlotHostWrap.removeEventListener('focusin', onFallbackFocusIn); } catch { }
      }
      scrollSlotHostWrap = null;
    }

    function bindFallbackWheelHost(nextWrap) {
      if (scrollSlotHostWrap === nextWrap) return;
      unbindFallbackWheelHost();
      if (nextWrap && typeof nextWrap.addEventListener === 'function') {
        scrollSlotHostWrap = nextWrap;
        try { scrollSlotHostWrap.addEventListener('wheel', onFallbackWheel, { passive: false }); } catch { }
        try { scrollSlotHostWrap.addEventListener('focusin', onFallbackFocusIn); } catch { }
      }
    }

    function ensureScrollAwaySlot(anchor) {
      if (!doc || !anchor || anchor.mode !== 'fallback-scroll-away' || !anchor.scrollSlotParent || !anchor.scrollSlotBefore) {
        removeScrollAwaySlot();
        return null;
      }
      const slotParent = anchor.scrollSlotParent;
      const slotBefore = anchor.scrollSlotBefore;
      if (slotParent !== doc.body && slotParent !== doc.documentElement) {
        setAttrIfChanged(slotParent, 'data-ag-sb-host-wrap', 'true');
        if (anchor.sidebarList && anchor.sidebarList.parentElement === slotParent) {
          setAttrIfChanged(anchor.sidebarList, 'data-ag-sb-host-scroll', 'true');
        }
      }
      if (!scrollSlotEl || scrollSlotEl.isConnected === false) {
        scrollSlotEl = doc.createElement('div');
        scrollSlotEl.className = 'ag-sbr-scroll-slot';
        scrollSlotEl.setAttribute('data-testid', SCROLL_SLOT_TESTID);
        scrollSlotEl.setAttribute(RECENT_ATTR, 'scroll-slot');
        scrollSlotEl.setAttribute('data-scrolled-away', 'false');
        markPluginOwned(scrollSlotEl);
      }
      if (scrollSlotEl.parentElement !== slotParent || scrollSlotEl.nextElementSibling !== slotBefore) {
        if (slotBefore.parentElement === slotParent) {
          slotParent.insertBefore(scrollSlotEl, slotBefore);
        } else {
          slotParent.appendChild(scrollSlotEl);
        }
      }
      bindFallbackWheelHost(slotParent);
      return scrollSlotEl;
    }

    function removeScrollAwaySlot() {
      unbindFallbackWheelHost();
      scrollAwayOffset = 0;
      lastScrollAwayNaturalHeight = 0;
      if (sectionEl && sectionEl.style) {
        try { sectionEl.style.marginTop = ''; } catch { }
      }
      if (scrollSlotEl) {
        try {
          if (sectionEl && sectionEl.parentElement === scrollSlotEl) {
            sectionEl.remove();
          }
        } catch { }
        try { scrollSlotEl.remove(); } catch { }
        scrollSlotEl = null;
      }
    }

    function scrollBackToRecent() {
      if (!activeScrollHost) return false;
      if (activeMountMode === 'fallback-scroll-away') {
        pendingScrollBackAlignUntil = 0;
        try { activeScrollHost.scrollTop = 0; } catch { }
        setScrollAwayOffset(0);
        updateStickyBarState();
        updateHeaderConfigTriggerVisibility();
        return true;
      }
      let targetTop = 0;
      if (sectionEl && sectionEl.isConnected !== false && typeof sectionEl.getBoundingClientRect === 'function' && typeof activeScrollHost.getBoundingClientRect === 'function') {
        try {
          const scrollRect = activeScrollHost.getBoundingClientRect();
          const secRect = sectionEl.getBoundingClientRect();
          const pinnedOff = getPinnedStickyOffsetPx(activeScrollHost, scrollRect, { forScrollTarget: true });
          targetTop = Math.max(0, Math.round(Number(activeScrollHost.scrollTop || 0) + (secRect.top - scrollRect.top) - pinnedOff - 4));
        } catch {
          targetTop = Math.max(0, Math.round(lastKnownSectionScrollTop - 36));
        }
      } else {
        targetTop = Math.max(0, Math.round(lastKnownSectionScrollTop - 36));
        pendingScrollBackAlignUntil = Date.now() + 1500;
      }
      const behavior = isReducedMotionNow() ? 'auto' : 'smooth';
      if (typeof activeScrollHost.scrollTo === 'function') {
        try {
          activeScrollHost.scrollTo({ top: targetTop, behavior });
        } catch {
          try { activeScrollHost.scrollTop = targetTop; } catch { }
        }
      } else {
        try { activeScrollHost.scrollTop = targetTop; } catch { }
      }
      updateStickyBarState();
      return true;
    }

    function renderStickySlotContent(countVal) {
      if (!stickySlotEl || !doc) return;
      const copy = getSidebarRecentCopy(currentLang);
      setAttrIfChanged(stickySlotEl, 'data-theme', currentTheme);
      setAttrIfChanged(stickySlotEl, 'data-collapsed', collapsed ? 'true' : 'false');
      const toggleBtn = doc.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'ag-sbr-sticky-toggle';
      toggleBtn.setAttribute('data-testid', 'ag-sbr-sticky-toggle');
      toggleBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
      toggleBtn.setAttribute('aria-label', copy.collapseAria);

      const titleSpan = doc.createElement('span');
      titleSpan.className = 'ag-sbr-header-title';
      titleSpan.textContent = copy.sectionTitle;

      const countSpan = doc.createElement('span');
      countSpan.className = 'ag-sbr-header-count';
      countSpan.setAttribute('data-testid', 'ag-sbr-sticky-count');
      countSpan.textContent = String(countVal);

      const chevSpan = doc.createElement('span');
      chevSpan.className = 'ag-sbr-sticky-chevron';
      chevSpan.innerHTML = ICONS_SVG.chevronDown;

      toggleBtn.appendChild(titleSpan);
      toggleBtn.appendChild(countSpan);
      toggleBtn.appendChild(chevSpan);
      toggleBtn.addEventListener('click', (ev) => {
        ev?.stopPropagation?.();
        const wasCollapsed = collapsed;
        applyUserSettingPatch({ collapsed: !collapsed });
        if (wasCollapsed) {
          scrollBackToRecent();
        }
      });

      const backBtn = doc.createElement('button');
      backBtn.type = 'button';
      backBtn.className = 'ag-sbr-sticky-back';
      backBtn.setAttribute('data-testid', 'ag-sbr-sticky-back-btn');
      backBtn.setAttribute('aria-label', copy.backToRecentLabel || copy.sectionTitle);
      backBtn.title = copy.backToRecentLabel || copy.sectionTitle;
      backBtn.innerHTML = ICONS_SVG.arrowUp;
      backBtn.addEventListener('click', (ev) => {
        ev?.preventDefault?.();
        ev?.stopPropagation?.();
        scrollBackToRecent();
      });

      if (typeof stickySlotEl.replaceChildren === 'function') {
        stickySlotEl.replaceChildren(toggleBtn, backBtn);
      } else {
        stickySlotEl.innerHTML = '';
        stickySlotEl.appendChild(toggleBtn);
        stickySlotEl.appendChild(backBtn);
      }
    }

    function ensureStickySlot(anchor) {
      if (!doc || !anchor || !anchor.stickySlotParent || !anchor.stickySlotBefore) {
        removeStickySlot();
        return null;
      }
      if (
        anchor.mode !== 'pinned-spacer'
        && anchor.mode !== 'fallback-scroll-away'
        && anchor.mode !== 'fallback-flow'
        && anchor.mode !== 'outer-scroll'
      ) {
        removeStickySlot();
        return null;
      }
      const slotParent = anchor.stickySlotParent;
      const slotBefore = (scrollSlotEl && scrollSlotEl.parentElement === slotParent)
        ? scrollSlotEl
        : anchor.stickySlotBefore;
      if (slotParent !== doc.body && slotParent !== doc.documentElement) {
        setAttrIfChanged(slotParent, 'data-ag-sb-host-wrap', 'true');
        if (anchor.scrollHost && anchor.scrollHost.parentElement === slotParent) {
          setAttrIfChanged(anchor.scrollHost, 'data-ag-sb-host-scroll', 'true');
        }
      }
      if (!stickySlotEl || stickySlotEl.isConnected === false) {
        stickySlotEl = doc.createElement('div');
        stickySlotEl.className = 'ag-sbr-sticky-slot';
        stickySlotEl.setAttribute('data-testid', STICKY_BAR_TESTID);
        stickySlotEl.setAttribute(RECENT_ATTR, 'sticky-bar');
        stickySlotEl.setAttribute('data-active', stickyBarActive ? 'true' : 'false');
        stickySlotEl.setAttribute('data-theme', currentTheme);
        stickySlotEl.setAttribute('data-collapsed', collapsed ? 'true' : 'false');
        markPluginOwned(stickySlotEl);
        stickySlotEl.addEventListener('contextmenu', (ev) => {
          ev?.preventDefault?.();
          ev?.stopPropagation?.();
          openSubmenuForAnchor(stickySlotEl, 'section-trigger', null, { autoFocus: true });
        });
      }
      if (stickySlotEl.parentElement !== slotParent || stickySlotEl.nextElementSibling !== slotBefore) {
        if (slotBefore.parentElement === slotParent) {
          slotParent.insertBefore(stickySlotEl, slotBefore);
        } else {
          slotParent.appendChild(stickySlotEl);
        }
      }
      return stickySlotEl;
    }

    function removeStickySlot() {
      stickyBarActive = false;
      if (stickySlotEl) {
        try { setAttrIfChanged(stickySlotEl, 'data-active', 'false'); } catch { }
        try { stickySlotEl.remove(); } catch { }
        stickySlotEl = null;
      }
    }

    function updateStickyBarState() {
      if (!stickySlotEl || stickySlotEl.isConnected === false) {
        stickyBarActive = false;
        return;
      }
      if (!enabled || statusFilterYieldActive || !activeScrollHost || !sectionEl || sectionEl.hidden === true) {
        stickyBarActive = false;
        setAttrIfChanged(stickySlotEl, 'data-active', 'false');
        return;
      }
      const scrollTop = Number(activeScrollHost.scrollTop || 0);
      let nextActive = stickyBarActive;
      if (activeMountMode === 'fallback-scroll-away') {
        const naturalH = (stickyBarActive && scrollTop > 20 && lastScrollAwayNaturalHeight > 0 && scrollAwayOffset >= lastScrollAwayNaturalHeight)
          ? lastScrollAwayNaturalHeight
          : measureFallbackNaturalHeight();
        nextActive = computeFallbackStickyActive(naturalH, scrollAwayOffset, scrollTop, stickyBarActive);
      } else if (sectionEl.isConnected === false) {
        nextActive = activeMountMode === 'pinned-spacer' && scrollTop > 20;
      } else if (typeof activeScrollHost.getBoundingClientRect === 'function' && typeof sectionEl.getBoundingClientRect === 'function') {
        try {
          const scrollRect = activeScrollHost.getBoundingClientRect();
          const secRect = sectionEl.getBoundingClientRect();
          if (Number(scrollRect.height) > 0 && Number(secRect.height) > 0) {
            lastKnownSectionScrollTop = Math.max(0, scrollTop + (secRect.top - scrollRect.top));
            const pinnedOff = getPinnedStickyOffsetPx(activeScrollHost, scrollRect);
            const secRelBottom = secRect.bottom - scrollRect.top;
            if (!stickyBarActive) {
              nextActive = scrollTop > 20 && secRelBottom <= pinnedOff + 4;
            } else {
              nextActive = scrollTop > 4 && secRelBottom <= pinnedOff + 20;
            }
          } else {
            nextActive = false;
          }
        } catch {
          nextActive = false;
        }
      } else {
        nextActive = false;
      }
      stickyBarActive = Boolean(nextActive);
      setAttrIfChanged(stickySlotEl, 'data-active', stickyBarActive ? 'true' : 'false');
    }

    function createOnDemandConfigTrigger(copy, scopeFallback) {
      const cfgBtn = doc.createElement('button');
      cfgBtn.type = 'button';
      cfgBtn.className = 'ag-sbr-cfg-btn';
      cfgBtn.setAttribute('data-testid', CONFIG_TRIGGER_TESTID);
      cfgBtn.setAttribute('aria-haspopup', 'menu');
      cfgBtn.setAttribute('aria-expanded', (submenuSource === 'section-trigger' && submenuEl && submenuEl.isConnected !== false) ? 'true' : 'false');
      cfgBtn.setAttribute('aria-label', copy.configBtnAria);
      cfgBtn.title = scopeFallback ? `${copy.configBtnTitle} · ${copy.scopeFallbackBadge}` : copy.configBtnTitle;
      cfgBtn.innerHTML = ICONS_SVG.sliders;
      cfgBtn.addEventListener('click', (ev) => {
        ev?.preventDefault?.();
        ev?.stopPropagation?.();
        if (submenuEl && submenuEl.isConnected !== false && submenuSource === 'section-trigger') {
          closeSubmenu({ restoreFocus: true });
        } else {
          openSubmenuForAnchor(cfgBtn, 'section-trigger', null, { autoFocus: true });
        }
      });
      return cfgBtn;
    }

    function updateHeaderConfigTriggerVisibility(copyArg = null, scopeFallbackArg = null) {
      if (!sectionEl || sectionEl.isConnected === false || !doc) return;
      const headerEl = sectionEl.querySelector?.('[data-testid="ag-sidebar-recent-header"]') || null;
      if (!headerEl) return;
      const existing = headerEl.querySelector?.(`[data-testid="${CONFIG_TRIGGER_TESTID}"]`) || null;
      const needTrigger = activeMountMode !== 'pinned-spacer'
        && !isNativeCustomizeButtonVisible(doc, win, activeScrollHost);
      if (!needTrigger) {
        if (existing) {
          if (submenuSource === 'section-trigger' && submenuAnchorEl === existing) {
            if (submenuEl && submenuEl.isConnected !== false && headerEl.isConnected !== false) {
              submenuAnchorEl = headerEl;
              submenuReturnFocusEl = headerEl;
              positionSubmenu(submenuEl, headerEl, 'section-trigger');
            } else {
              closeSubmenu();
            }
          }
          try { existing.remove(); } catch { }
        }
        return;
      }
      const copy = copyArg || getSidebarRecentCopy(currentLang);
      const sf = scopeFallbackArg !== null ? scopeFallbackArg : lastScopeFallback;
      if (!existing) {
        const cfgBtn = createOnDemandConfigTrigger(copy, sf);
        headerEl.appendChild(cfgBtn);
      } else {
        existing.setAttribute('aria-label', copy.configBtnAria);
        existing.title = sf ? `${copy.configBtnTitle} · ${copy.scopeFallbackBadge}` : copy.configBtnTitle;
      }
    }

    function onScrollHostScroll() {
      if (disposed || !started || !enabled) return;
      if (scrollSyncRafId !== null) return;
      const rafFn = requestRafFn();
      const flush = () => {
        scrollSyncRafId = null;
        if (disposed || !started || !enabled) return;
        if (activeMountMode === 'fallback-scroll-away' && activeScrollHost && !statusFilterYieldActive) {
          const st = Number(activeScrollHost.scrollTop || 0);
          if (st > 0 && (lastScrollAwayNaturalHeight <= 0 || scrollAwayOffset < lastScrollAwayNaturalHeight)) {
            const naturalH = measureFallbackNaturalHeight();
            if (naturalH > 0 && scrollAwayOffset < naturalH) {
              scrollAwayOffset = naturalH;
              applyFallbackScrollAwayLayout({ naturalH, skipStickyUpdate: true });
            }
          }
        }
        updateStickyBarState();
        updateHeaderConfigTriggerVisibility();
      };
      if (typeof rafFn === 'function') {
        scrollSyncRafId = rafFn(flush);
      } else {
        flush();
      }
    }

    function onScrollHostUserInteract() {
      pendingScrollBackAlignUntil = 0;
    }

    function unbindScrollHost() {
      cancelScrollSyncRaf();
      if (activeScrollHost && typeof activeScrollHost.removeEventListener === 'function') {
        try { activeScrollHost.removeEventListener('scroll', onScrollHostScroll); } catch { }
        try { activeScrollHost.removeEventListener('wheel', onScrollHostUserInteract); } catch { }
        try { activeScrollHost.removeEventListener('pointerdown', onScrollHostUserInteract); } catch { }
      }
      activeScrollHost = null;
    }

    function bindScrollHost(nextHost) {
      if (activeScrollHost === nextHost) return;
      unbindScrollHost();
      if (nextHost && typeof nextHost.addEventListener === 'function') {
        activeScrollHost = nextHost;
        try { activeScrollHost.addEventListener('scroll', onScrollHostScroll, { passive: true }); } catch { }
        try { activeScrollHost.addEventListener('wheel', onScrollHostUserInteract, { passive: true }); } catch { }
        try { activeScrollHost.addEventListener('pointerdown', onScrollHostUserInteract, { passive: true }); } catch { }
      }
    }

    function tryReattachCachedSectionToSpacer() {
      if (disposed || !started || !enabled || statusFilterYieldActive || activeMountMode !== 'pinned-spacer' || !sectionEl) {
        return false;
      }
      const sidebarList = doc?.querySelector?.(SIDEBAR_LIST_SELECTOR) || null;
      if (!sidebarList) return false;
      const liveSpacer = findPinnedSectionSpacer(doc, sidebarList);
      if (!liveSpacer || !liveSpacer.spacerEl) return false;
      if (liveSpacer.spacerIndex && liveSpacer.spacerIndex !== lockedSpacerIndex) {
        if (lastMeasuredSpacerHeight >= 24) {
          applySpacerHeightLock(liveSpacer.spacerIndex, lastMeasuredSpacerHeight);
        } else {
          lockedSpacerIndex = liveSpacer.spacerIndex;
        }
      }
      if (sectionEl.parentElement !== liveSpacer.spacerEl) {
        liveSpacer.spacerEl.appendChild(sectionEl);
        attachSectionResizeObserver();
        if (renderChangedWhileOffscreen) {
          renderChangedWhileOffscreen = false;
          scheduleSpacerRemeasure(liveSpacer.spacerEl, liveSpacer.spacerIndex);
        }
        if (pendingScrollBackAlignUntil > Date.now() && activeScrollHost) {
          pendingScrollBackAlignUntil = 0;
          scrollBackToRecent();
        } else {
          pendingScrollBackAlignUntil = 0;
        }
        updateStickyBarState();
        return true;
      }
      return false;
    }

    function removeSectionDom() {
      disconnectSectionResizeObserver();
      unbindScrollHost();
      clearSpacerHeightLock();
      pinnedSectionHasFolders = false;
      removeScrollAwaySlot();
      removeStickySlot();
      activeMountMode = '';
      if (sectionEl) {
        try { sectionEl.remove(); } catch { }
        sectionEl = null;
      }
      lastRenderSig = '';
      lastRenderedIds = [];
      lastPatchedCollapsed = null;
      lastPatchedShowProjectSubLabel = null;
      lastSelectedCount = 0;
      releaseHostLayoutMarksIfUnused();
    }

    function syncAll() {
      if (isSyncingAll) return { enabled, count: lastRenderedIds.length, ids: lastRenderedIds.slice(), reentrant: true };
      isSyncingAll = true;
      try {
        return syncAllCore();
      } finally {
        isSyncingAll = false;
      }
    }

    function syncAllCore() {
      if (disposed || !started || !doc) return { enabled, count: 0, ids: [] };
      if (isPageHiddenNow()) {
        pendingHiddenSync = true;
        suspendObserverForHidden();
        return { enabled, count: lastRenderedIds.length, ids: lastRenderedIds.slice(), deferredHidden: true };
      }
      resumeObserverFromHidden();
      pendingHiddenSync = false;

      if (menuScanNeeded || (submenuSource === 'native-menu' && submenuEl)) {
        scanNativeCustomizerMenus();
      }

      if (!enabled) {
        stopRelTimeTimer();
        unbindReduxStore();
        const hadSection = Boolean(sectionEl && sectionEl.isConnected !== false);
        removeSectionDom();
        if (submenuSource === 'section-trigger') closeSubmenu();
        if (hadSection) {
          notifyRecentRendered({ enabled: false, collapsed, count: 0, limit, ids: [] });
        }
        return { enabled: false, count: 0, ids: [] };
      }
      ensureRelTimeTimer();

      const hostCtx = (typeof AGSidebarStatus !== 'undefined' && typeof AGSidebarStatus.extractHostSidebarContext === 'function')
        ? AGSidebarStatus.extractHostSidebarContext(doc)
        : null;
      if (hostCtx?.reduxStore) {
        bindReduxStore(hostCtx.reduxStore);
      }

      const summaryLookup = buildReduxSummaryLookup(hostCtx);
      syncNativeDecorationsFromDom(hostCtx, summaryLookup);

      const activePinnedCount = countActivePinnedSessions(hostCtx);
      let anchor = findRecentSectionAnchor(doc, win);
      let heldOffscreenPinnedSpacer = false;
      if (
        activeMountMode === 'pinned-spacer'
        && (!anchor || anchor.mode !== 'pinned-spacer')
        && activeScrollHost
        && Number(activeScrollHost.scrollTop || 0) > 20
        && (activePinnedCount > 0 || pinnedSectionHasFolders === true)
      ) {
        heldOffscreenPinnedSpacer = true;
        if (
          !pinnedSectionHasFolders
          && lockedPinnedCount > 0
          && activePinnedCount !== lockedPinnedCount
          && /^\d+$/.test(lockedSpacerIndex)
          && lastMeasuredSpacerHeight >= 24
        ) {
          const delta = activePinnedCount - lockedPinnedCount;
          const predictedIdx = Math.max(1, Number(lockedSpacerIndex) + delta);
          applySpacerHeightLock(String(predictedIdx), lastMeasuredSpacerHeight);
          lockedPinnedCount = activePinnedCount;
        }
      }

      if (!heldOffscreenPinnedSpacer && (!anchor || !anchor.parent)) {
        return { enabled: true, count: 0, ids: [] };
      }

      ensureStyles(doc);

      if (!heldOffscreenPinnedSpacer) {
        const prevMountMode = activeMountMode;
        const prevStickyParent = stickySlotEl?.parentElement || null;
        activeMountMode = anchor.mode || 'external-fallback';
        if (prevMountMode === 'pinned-spacer' && activeMountMode !== 'pinned-spacer') {
          clearSpacerHeightLock();
          pinnedSectionHasFolders = false;
          disconnectSectionResizeObserver();
        }
        if (prevMountMode === 'fallback-scroll-away' && activeMountMode !== 'fallback-scroll-away') {
          removeScrollAwaySlot();
          disconnectSectionResizeObserver();
        }
        if (anchor.mode === 'external-fallback' && anchor.sidebarList && anchor.externalToScroll && anchor.ownScroll !== false) {
          setAttrIfChanged(anchor.parent, 'data-ag-sb-host-wrap', 'true');
          setAttrIfChanged(anchor.sidebarList, 'data-ag-sb-host-scroll', 'true');
        }
        bindScrollHost(anchor.scrollHost || anchor.sidebarList || null);
        const activeScrollSlot = activeMountMode === 'fallback-scroll-away'
          ? ensureScrollAwaySlot(anchor)
          : null;
        ensureStickySlot(anchor);
        if (prevStickyParent && (!stickySlotEl || stickySlotEl.parentElement !== prevStickyParent)) {
          if (activeMountMode !== 'external-fallback' && activeMountMode !== 'fallback-scroll-away' && !hasVisibleStatusFilterUi(prevStickyParent)) {
            prevStickyParent.removeAttribute?.('data-ag-sb-host-wrap');
            for (const sc of Array.from(prevStickyParent.querySelectorAll?.('[data-ag-sb-host-scroll="true"]') || [])) {
              sc?.removeAttribute?.('data-ag-sb-host-scroll');
            }
          }
        }

        const resultsEl = doc.querySelector?.(FILTER_RESULTS_SELECTOR);
        const mountParent = (activeMountMode === 'fallback-scroll-away' && activeScrollSlot)
          ? activeScrollSlot
          : anchor.parent;
        const targetBefore = (activeMountMode === 'fallback-scroll-away' && activeScrollSlot)
          ? null
          : ((anchor.mode === 'external-fallback' && resultsEl && resultsEl.parentElement === anchor.parent)
            ? resultsEl
            : anchor.beforeNode);
        if (!sectionEl) {
          sectionEl = doc.createElement('section');
          sectionEl.className = 'ag-sbr-section';
          sectionEl.setAttribute('data-testid', SECTION_TESTID);
          sectionEl.setAttribute(RECENT_ATTR, 'section');
          markPluginOwned(sectionEl);
          bindSectionInteractionListeners(sectionEl);
          lastRenderSig = '';
        }
        if (sectionEl.parentElement !== mountParent) {
          if (targetBefore && targetBefore.parentElement === mountParent && targetBefore !== sectionEl) {
            mountParent.insertBefore(sectionEl, targetBefore);
          } else {
            mountParent.appendChild(sectionEl);
          }
        } else if (targetBefore && targetBefore.parentElement === mountParent && targetBefore !== sectionEl) {
          const kids = Array.from(mountParent.children || []);
          const idxSec = kids.indexOf(sectionEl);
          const idxTarget = kids.indexOf(targetBefore);
          if (idxSec > idxTarget) {
            mountParent.insertBefore(sectionEl, targetBefore);
          }
        }
        setAttrIfChanged(sectionEl, 'data-mount-mode', activeMountMode);
        if (activeMountMode === 'pinned-spacer') {
          if (activePinnedCount > 0) lockedPinnedCount = activePinnedCount;
          const detectedFolders = detectPinnedSectionHasFolders(doc, anchor.sidebarList, anchor.spacerIndex, activePinnedCount, hostCtx);
          if (typeof detectedFolders === 'boolean') {
            pinnedSectionHasFolders = detectedFolders;
          }
          if (anchor.spacerIndex && anchor.spacerIndex !== lockedSpacerIndex && lastMeasuredSpacerHeight >= 24) {
            applySpacerHeightLock(anchor.spacerIndex, lastMeasuredSpacerHeight);
          }
          attachSectionResizeObserver();
        } else if (activeMountMode === 'fallback-scroll-away') {
          attachSectionResizeObserver();
        }
      }

      const yieldedByFilter = isStatusFilterCurrentlyActive();
      if (yieldedByFilter) {
        const wasVisible = Boolean(sectionEl && sectionEl.hidden !== true);
        wasYieldedByFilter = true;
        if (sectionEl) {
          sectionEl.hidden = true;
          setAttrIfChanged(sectionEl, 'data-yielded-by-filter', 'true');
        }
        if (scrollSlotEl) {
          scrollSlotEl.hidden = true;
        }
        clearSpacerHeightLock({ keepMemory: false });
        updateStickyBarState();
        if (submenuSource === 'section-trigger') closeSubmenu();
        if (wasVisible) {
          notifyRecentRendered({ enabled: true, yieldedByFilter: true, collapsed, count: 0, limit, ids: [] });
        }
        return { enabled: true, yieldedByFilter: true, count: 0, ids: [] };
      }
      if (wasYieldedByFilter) {
        wasYieldedByFilter = false;
        lastRenderSig = '';
      }
      if (sectionEl) {
        sectionEl.hidden = false;
        sectionEl.removeAttribute?.('data-yielded-by-filter');
        setAttrIfChanged(sectionEl, 'data-theme', currentTheme);
        setAttrIfChanged(sectionEl, 'data-collapsed', collapsed ? 'true' : 'false');
      }
      if (scrollSlotEl && activeMountMode === 'fallback-scroll-away') {
        scrollSlotEl.hidden = false;
      }

      const activeRenamingInput = sectionEl?.querySelector?.('input[data-testid="ag-sbr-rename-input"]');
      if (activeRenamingInput && activeRenamingInput.isConnected !== false) {
        return {
          enabled: true,
          collapsed,
          count: lastRenderedIds.length,
          limit,
          ids: lastRenderedIds.slice(),
          deferredRenaming: true
        };
      }

      const statusMap = getStatusMap();
      const { candidates, archivedSet, activeWorkspace, activeRouteNorm } = collectCandidateSessions(hostCtx);
      const effectiveSelectedNorm = resolveEffectiveSelectedNorm(activeRouteNorm);
      const selected = selectRecentSessions(candidates, statusMap, {
        limit,
        sortBy,
        scope,
        archivedSet,
        activeWorkspace
      });

      const bypassFreezeThisSync = bypassOrderFreezeOnce;
      bypassOrderFreezeOnce = false;
      const lockHeldNow = isOrderLockHeldNow();
      let displayItems = selected.items;
      if (lockHeldNow && bypassFreezeThisSync) {
        displayItems = selected.items;
        frozenOrderIds = selected.items.map((it) => it.normId);
        pendingOrderDirty = false;
      } else if (lockHeldNow) {
        if (frozenOrderIds.length === 0 && lastRenderedIds.length > 0) {
          frozenOrderIds = lastRenderedIds.map((id) => normalizeSessionIdKey(id)).filter(Boolean);
        }
        if (frozenOrderIds.length > 0) {
          const eligibleByNorm = new Map();
          const poolList = Array.isArray(selected.allSorted) ? selected.allSorted : selected.items;
          for (let i = 0; i < poolList.length; i += 1) {
            eligibleByNorm.set(poolList[i].normId, poolList[i]);
          }
          const frozenResolved = [];
          const includedNorms = new Set();
          for (let i = 0; i < frozenOrderIds.length && frozenResolved.length < limit; i += 1) {
            const nid = frozenOrderIds[i];
            if (!nid || includedNorms.has(nid)) continue;
            const liveItem = eligibleByNorm.get(nid);
            if (!liveItem) continue;
            frozenResolved.push(liveItem);
            includedNorms.add(nid);
          }
          if (frozenResolved.length < limit) {
            for (let i = 0; i < selected.items.length && frozenResolved.length < limit; i += 1) {
              const cand = selected.items[i];
              if (!includedNorms.has(cand.normId)) {
                frozenResolved.push(cand);
                includedNorms.add(cand.normId);
              }
            }
          }
          frozenOrderIds = frozenResolved.map((it) => it.normId);
          displayItems = frozenResolved;
          const idealNorms = selected.items.map((it) => it.normId);
          pendingOrderDirty = displayItems.length !== idealNorms.length
            || displayItems.some((it, idx) => it.normId !== idealNorms[idx]);
        } else {
          pendingOrderDirty = false;
        }
      } else {
        frozenOrderIds = [];
        pendingOrderDirty = false;
      }

      const showProjectSubLabel = scope === 'all' || selected.scopeFallback === true;
      const motionAllowed = !isReducedMotionNow();
      const copy = getSidebarRecentCopy(currentLang);
      const nowMs = Date.now();
      const docOpt = getDocOptimisticState(doc);
      const hasExternalQuickPin = Boolean(resolveExternalQuickPinCtrl());
      const itemsSig = displayItems.map((it) => {
        const rel = formatRelativeTimeCompact(resolveRecentDisplayTimeMs(it, sortBy), nowMs, copy);
        const grpSig = showProjectSubLabel ? (it.groupLabel || '') : '';
        const unreadFlag = docOpt.unread.get(it.normId) ? 1 : 0;
        const safeDecor = resolveSafeDecorationForItem(it, hostCtx, summaryLookup);
        const decorSig = safeDecor?.sig || '';
        return `${it.normId}:${it.title}:${grpSig}:${it.status || '_'}:${it.pinned ? 1 : 0}:${unreadFlag}:${rel}:${decorSig}`;
      }).join('|');
      const renderSig = [
        `en:1`,
        `mm:${activeMountMode}`,
        `qp:${hasExternalQuickPin ? 1 : 0}`,
        `dc:${nativeDecorationsEnabled ? 1 : 0}`,
        `col:${collapsed ? 1 : 0}`,
        `lim:${limit}`,
        `sb:${sortBy}`,
        `sc:${scope}:${selected.scopeFallback ? 1 : 0}`,
        `st:${statusIconEnabled ? 1 : 0}:${statusReserveSpace ? 1 : 0}`,
        `th:${currentTheme}`,
        `lg:${currentLang}`,
        `mt:${motionAllowed ? 1 : 0}`,
        `rt:${effectiveSelectedNorm}`,
        `fr:${lockHeldNow && frozenOrderIds.length > 0 ? 1 : 0}:${pendingOrderDirty ? 1 : 0}`,
        `it:${itemsSig}`
      ].join('#');

      lastSelectedCount = displayItems.length;
      lastScopeFallback = Boolean(selected.scopeFallback);

      if (renderSig === lastRenderSig && sectionEl && sectionEl.children && sectionEl.children.length > 0) {
        syncOrderFreezeIndicatorsDom();
        if (stickySlotEl && stickySlotEl.isConnected !== false && (!stickySlotEl.children || stickySlotEl.children.length === 0)) {
          renderStickySlotContent(displayItems.length);
        }
        if (activeMountMode === 'fallback-scroll-away') {
          const keepCollapsed = Number(activeScrollHost?.scrollTop || 0) > 0
            || (lastScrollAwayNaturalHeight > 0 && scrollAwayOffset >= lastScrollAwayNaturalHeight - 4);
          applyFallbackScrollAwayLayout({ keepFullyScrolledAway: keepCollapsed, skipStickyUpdate: true });
        }
        updateHeaderConfigTriggerVisibility(copy, selected.scopeFallback);
        updateStickyBarState();
        if (!heldOffscreenPinnedSpacer && activeMountMode === 'pinned-spacer' && anchor?.spacerEl && lastMeasuredSpacerHeight < 24) {
          measureAndLockSpacerHeight(anchor.spacerEl, anchor.spacerIndex);
        }
        return {
          enabled: true,
          collapsed,
          mountMode: activeMountMode,
          count: displayItems.length,
          totalEligible: selected.totalEligible,
          limit,
          scopeFallback: selected.scopeFallback,
          orderFrozen: Boolean(lockHeldNow && frozenOrderIds.length > 0),
          pendingOrderDirty,
          ids: displayItems.map((it) => it.id),
          skipped: true
        };
      }
      lastRenderSig = renderSig;
      lastRenderedIds = displayItems.map((it) => it.id);
      if (boundReduxStore) {
        lastReduxSnap = readReduxTrackSnapshot(boundReduxStore, { includeDigest: true });
      }

      const pinActionLabel = resolveHostNativeI18n(win, HOST_NATIVE_MSG_IDS.pinConvPlain, currentLang);
      const unpinActionLabel = resolveHostNativeI18n(win, HOST_NATIVE_MSG_IDS.unpinConvPlain, currentLang);
      const archiveActionLabel = resolveHostNativeI18n(win, HOST_NATIVE_MSG_IDS.archive, currentLang);
      const moreActionLabel = resolveHostNativeI18n(win, HOST_NATIVE_MSG_IDS.moreOptions, currentLang);
      const pinnedMicroLabel = copy.pinnedBadgeTitle || pinActionLabel;

      const patchRowElementInPlace = (row, it) => {
        row.__agSbrNormId = it.normId;
        setAttrIfChanged(row, 'data-cascade-id', it.id);
        setAttrIfChanged(row, 'data-pinned', it.pinned ? 'true' : 'false');
        if (docOpt.unread.has(it.normId)) {
          setAttrIfChanged(row, 'data-unread', docOpt.unread.get(it.normId) ? 'true' : 'false');
        } else if (row.hasAttribute?.('data-unread')) {
          row.removeAttribute?.('data-unread');
        }
        setAttrIfChanged(row, 'data-status', it.status || '');
        setAttrIfChanged(row, 'data-selected', effectiveSelectedNorm && it.normId === effectiveSelectedNorm ? 'true' : 'false');
        const nextRowTitle = it.groupLabel ? `${it.title} · ${it.groupLabel}` : it.title;
        if (row.title !== nextRowTitle) row.title = nextRowTitle;

        const hasProjectSubLabel = Boolean(showProjectSubLabel && it.groupLabel);
        if (hasProjectSubLabel) {
          setAttrIfChanged(row, 'data-has-group', 'true');
        } else if (row.hasAttribute?.('data-has-group')) {
          row.removeAttribute?.('data-has-group');
        }

        const leftWrap = row.querySelector?.('.ag-sbr-row-left');
        if (leftWrap) {
          const existingIcon = leftWrap.querySelector?.('[data-ag-sidebar-status="icon"]') || null;
          const existingSpacer = leftWrap.querySelector?.('[data-ag-sidebar-status="spacer"]') || null;
          const mainOrTitle = leftWrap.querySelector?.('.ag-sbr-row-main') || leftWrap.querySelector?.('[data-testid="conversation-title"]') || null;
          if (statusIconEnabled && it.status) {
            if (existingSpacer) { try { existingSpacer.remove(); } catch { } }
            let ico = existingIcon;
            if (!ico) {
              ico = doc.createElement('span');
              ico.className = 'ag-sb-status-icon ag-status-pill-scope';
              ico.setAttribute('data-ag-sidebar-status', 'icon');
              ico.setAttribute('data-testid', 'ag-sidebar-recent-status-icon');
              ico.setAttribute('data-page-hidden', 'false');
              ico.innerHTML = buildStatusSvgSafe(14);
              try {
                const spinOffsetSec = ((Date.now() % 3400) / 1000).toFixed(3);
                ico.style?.setProperty?.('--ag-sb-spin-offset', `-${spinOffsetSec}s`);
              } catch { }
              if (mainOrTitle && mainOrTitle.parentElement === leftWrap) {
                leftWrap.insertBefore(ico, mainOrTitle);
              } else {
                leftWrap.appendChild(ico);
              }
            }
            setAttrIfChanged(ico, 'data-status', it.status);
            setAttrIfChanged(ico, 'data-theme', currentTheme);
            setAttrIfChanged(ico, 'data-animated', motionAllowed ? 'true' : 'false');
            const stLabel = getStatusLabelSafe(it.status, currentLang);
            const badgeTitle = formatStr(copy.statusBadgeTitle, { label: stLabel });
            setAttrIfChanged(ico, 'title', badgeTitle);
            setAttrIfChanged(ico, 'aria-label', badgeTitle);
          } else if (statusIconEnabled && statusReserveSpace) {
            if (existingIcon) { try { existingIcon.remove(); } catch { } }
            if (!existingSpacer) {
              const spacer = doc.createElement('span');
              spacer.className = 'ag-sb-status-spacer';
              spacer.setAttribute('data-ag-sidebar-status', 'spacer');
              spacer.setAttribute('aria-hidden', 'true');
              if (mainOrTitle && mainOrTitle.parentElement === leftWrap) {
                leftWrap.insertBefore(spacer, mainOrTitle);
              } else {
                leftWrap.appendChild(spacer);
              }
            }
          } else {
            if (existingIcon) { try { existingIcon.remove(); } catch { } }
            if (existingSpacer) { try { existingSpacer.remove(); } catch { } }
          }

          let mainWrap = leftWrap.querySelector?.('.ag-sbr-row-main') || null;
          let titleNode = leftWrap.querySelector?.('[data-testid="conversation-title"]') || null;
          if (!titleNode) {
            titleNode = doc.createElement('span');
            titleNode.className = 'ag-sbr-title truncate';
            titleNode.setAttribute('data-testid', 'conversation-title');
          }
          if (titleNode.textContent !== it.title) titleNode.textContent = it.title;
          if (hasProjectSubLabel) {
            if (!mainWrap) {
              mainWrap = doc.createElement('div');
              mainWrap.className = 'ag-sbr-row-main min-w-0';
              leftWrap.appendChild(mainWrap);
            }
            if (titleNode.parentElement !== mainWrap) mainWrap.appendChild(titleNode);
            let groupNode = mainWrap.querySelector?.('[data-testid="ag-sidebar-recent-group"]') || null;
            if (!groupNode) {
              groupNode = doc.createElement('span');
              groupNode.className = 'ag-sbr-group';
              groupNode.setAttribute('data-testid', 'ag-sidebar-recent-group');
              mainWrap.appendChild(groupNode);
            }
            if (groupNode.textContent !== it.groupLabel) groupNode.textContent = it.groupLabel;
          } else {
            if (mainWrap) {
              if (titleNode.parentElement !== leftWrap) leftWrap.appendChild(titleNode);
              try { mainWrap.remove(); } catch { }
            } else if (titleNode.parentElement !== leftWrap) {
              leftWrap.appendChild(titleNode);
            }
          }
        }

        const actionsWrap = row.querySelector?.('.ag-sbr-actions');
        if (actionsWrap) {
          let pinBtn = actionsWrap.querySelector?.('[data-ag-sbr-pin="true"]') || null;
          if (hasExternalQuickPin) {
            if (pinBtn) { try { pinBtn.remove(); } catch { } }
          } else {
            if (!pinBtn) {
              pinBtn = doc.createElement('button');
              pinBtn.type = 'button';
              pinBtn.className = 'ag-sbr-action-btn';
              pinBtn.setAttribute('data-testid', 'conversation-pin-button');
              pinBtn.setAttribute('data-ag-sbr-pin', 'true');
              pinBtn.addEventListener('pointerdown', (ev) => { ev?.stopPropagation?.(); });
              pinBtn.addEventListener('mousedown', (ev) => { ev?.stopPropagation?.(); });
              pinBtn.addEventListener('click', (ev) => {
                ev?.preventDefault?.();
                ev?.stopPropagation?.();
                const cur = renderedItemsById.get(row.__agSbrNormId) || it;
                void executeRecentHostNativeAction('pin-conv', { sessionId: cur.id, sessionTitle: cur.title, row }, {
                  ...options,
                  document: doc,
                  window: win
                });
              });
              const firstAction = actionsWrap.firstElementChild || null;
              if (firstAction) actionsWrap.insertBefore(pinBtn, firstAction);
              else actionsWrap.appendChild(pinBtn);
            }
            setAttrIfChanged(pinBtn, 'data-cascade-id', it.id);
            const prevPinnedState = pinBtn.getAttribute?.('data-pinned-state');
            const nextPinnedState = it.pinned ? 'true' : 'false';
            setAttrIfChanged(pinBtn, 'data-pinned-state', nextPinnedState);
            setAttrIfChanged(pinBtn, 'aria-pressed', nextPinnedState);
            const pLabel = it.pinned ? unpinActionLabel : pinActionLabel;
            setAttrIfChanged(pinBtn, 'aria-label', pLabel);
            if (pinBtn.title !== pLabel) pinBtn.title = pLabel;
            if (prevPinnedState !== nextPinnedState || !pinBtn.innerHTML) {
              pinBtn.innerHTML = it.pinned ? ICONS_SVG.pinFilled : ICONS_SVG.pinOutline;
            }
          }
          const archiveBtn = actionsWrap.querySelector?.('[data-testid="ag-sbr-archive-btn"]');
          if (archiveBtn) {
            setAttrIfChanged(archiveBtn, 'data-cascade-id', it.id);
            setAttrIfChanged(archiveBtn, 'aria-label', archiveActionLabel);
            if (archiveBtn.title !== archiveActionLabel) archiveBtn.title = archiveActionLabel;
          }
          const kebabBtn = actionsWrap.querySelector?.('[data-testid="ag-sbr-kebab-btn"]');
          if (kebabBtn) {
            setAttrIfChanged(kebabBtn, 'data-cascade-id', it.id);
            setAttrIfChanged(kebabBtn, 'aria-label', moreActionLabel);
            if (kebabBtn.title !== moreActionLabel) kebabBtn.title = moreActionLabel;
          }
        }

        const statusWrap = row.querySelector?.('[data-testid="ag-sbr-row-status"]');
        if (statusWrap) {
          const timeNode = statusWrap.querySelector?.('[data-ag-row-time="true"]') || null;
          let pinMicro = statusWrap.querySelector?.('[data-testid="ag-sbr-pin-micro"]') || null;
          if (it.pinned) {
            if (!pinMicro) {
              pinMicro = doc.createElement('span');
              pinMicro.className = 'ag-sbr-pin-micro';
              pinMicro.setAttribute('data-testid', 'ag-sbr-pin-micro');
              pinMicro.innerHTML = ICONS_SVG.pinMicro;
              const firstChild = statusWrap.firstElementChild || null;
              if (firstChild) statusWrap.insertBefore(pinMicro, firstChild);
              else statusWrap.appendChild(pinMicro);
            }
            setAttrIfChanged(pinMicro, 'title', pinnedMicroLabel);
            setAttrIfChanged(pinMicro, 'aria-label', pinnedMicroLabel);
          } else if (pinMicro) {
            try { pinMicro.remove(); } catch { }
          }

          const existingDecor = statusWrap.querySelector?.('.ag-sbr-decor-mirror') || null;
          const decorEntry = resolveSafeDecorationForItem(it, hostCtx, summaryLookup);
          const nextDecorSig = decorEntry?.sig || '';
          const prevDecorSig = existingDecor ? String(existingDecor.getAttribute?.('data-ag-decor-sig') || '') : '';
          if (decorEntry) {
            if (!existingDecor || prevDecorSig !== nextDecorSig) {
              if (existingDecor) { try { existingDecor.remove(); } catch { } }
              const decorEl = buildDecorationDomFromSpec(doc, decorEntry);
              if (decorEl) {
                decorEl.setAttribute?.('data-ag-decor-sig', nextDecorSig);
                if (timeNode && timeNode.parentElement === statusWrap) {
                  statusWrap.insertBefore(decorEl, timeNode);
                } else {
                  statusWrap.appendChild(decorEl);
                }
              }
            }
          } else if (existingDecor) {
            try { existingDecor.remove(); } catch { }
          }

          const relText = formatRelativeTimeCompact(resolveRecentDisplayTimeMs(it, sortBy), nowMs, copy);
          if (timeNode) {
            if (timeNode.textContent !== relText) timeNode.textContent = relText;
          } else {
            const newTime = doc.createElement('span');
            newTime.className = 'ag-sbr-time agy-row-status';
            newTime.setAttribute('data-ag-row-time', 'true');
            newTime.textContent = relText;
            const storageBadge = statusWrap.querySelector?.('span[data-ag-session-storage-badge="true"]') || null;
            if (storageBadge && storageBadge.parentElement === statusWrap) {
              statusWrap.insertBefore(newTime, storageBadge);
            } else {
              statusWrap.appendChild(newTime);
            }
          }
        }
      };

      const createRowElement = (it) => {
        const row = doc.createElement('div');
        row.className = 'ag-sbr-row';
        row.setAttribute('role', 'listitem');
        row.setAttribute('tabindex', '0');
        row.setAttribute(RECENT_ROW_ATTR, 'true');
        row.__agSbrNormId = it.normId;

        const leftWrap = doc.createElement('div');
        leftWrap.className = 'ag-sbr-row-left min-w-0';
        const titleNode = doc.createElement('span');
        titleNode.className = 'ag-sbr-title truncate';
        titleNode.setAttribute('data-testid', 'conversation-title');
        leftWrap.appendChild(titleNode);

        const rightWrap = doc.createElement('div');
        rightWrap.className = 'ag-sbr-row-right';

        const actionsWrap = doc.createElement('div');
        actionsWrap.className = 'agy-row-actions ag-sbr-actions';

        const archiveBtn = doc.createElement('button');
        archiveBtn.type = 'button';
        archiveBtn.className = 'ag-sbr-action-btn';
        archiveBtn.setAttribute('data-testid', 'ag-sbr-archive-btn');
        archiveBtn.innerHTML = ICONS_SVG.archive;
        archiveBtn.addEventListener('pointerdown', (ev) => { ev?.stopPropagation?.(); });
        archiveBtn.addEventListener('mousedown', (ev) => { ev?.stopPropagation?.(); });
        archiveBtn.addEventListener('click', (ev) => {
          ev?.preventDefault?.();
          ev?.stopPropagation?.();
          const cur = renderedItemsById.get(row.__agSbrNormId) || it;
          void executeRecentHostNativeAction('archive', { sessionId: cur.id, sessionTitle: cur.title, row }, {
            ...options,
            document: doc,
            window: win
          });
        });

        const kebabBtn = doc.createElement('button');
        kebabBtn.type = 'button';
        kebabBtn.className = 'ag-sbr-action-btn';
        kebabBtn.setAttribute('data-testid', 'ag-sbr-kebab-btn');
        kebabBtn.setAttribute('aria-haspopup', 'menu');
        kebabBtn.setAttribute('aria-expanded', 'false');
        kebabBtn.innerHTML = ICONS_SVG.moreVert;
        kebabBtn.addEventListener('pointerdown', (ev) => { ev?.stopPropagation?.(); });
        kebabBtn.addEventListener('mousedown', (ev) => { ev?.stopPropagation?.(); });
        kebabBtn.addEventListener('click', (ev) => {
          ev?.preventDefault?.();
          ev?.stopPropagation?.();
          const cur = renderedItemsById.get(row.__agSbrNormId) || it;
          captureFrozenOrderSnapshot();
          const hub = resolveMenuHubInstance();
          if (hub && typeof hub.toggleRecentSessionMenu === 'function') {
            hub.toggleRecentSessionMenu({
              anchorEl: kebabBtn,
              row,
              sessionId: cur.id,
              sessionTitle: cur.title
            });
          }
        });
        kebabBtn.addEventListener('keydown', (ev) => {
          if (!ev) return;
          if (ev.key === 'Enter' || ev.key === ' ' || ev.key === 'Spacebar' || ev.key === 'ArrowDown') {
            ev.preventDefault?.();
            ev.stopPropagation?.();
            const cur = renderedItemsById.get(row.__agSbrNormId) || it;
            captureFrozenOrderSnapshot();
            const hub = resolveMenuHubInstance();
            if (hub && typeof hub.toggleRecentSessionMenu === 'function') {
              hub.toggleRecentSessionMenu({
                anchorEl: kebabBtn,
                row,
                sessionId: cur.id,
                sessionTitle: cur.title,
                focusFirst: true
              });
            }
          }
        });

        actionsWrap.appendChild(archiveBtn);
        actionsWrap.appendChild(kebabBtn);
        rightWrap.appendChild(actionsWrap);

        const statusWrap = doc.createElement('div');
        statusWrap.className = 'ag-sbr-row-status';
        statusWrap.setAttribute('data-testid', 'ag-sbr-row-status');
        const timeNode = doc.createElement('span');
        timeNode.className = 'ag-sbr-time agy-row-status';
        timeNode.setAttribute('data-ag-row-time', 'true');
        statusWrap.appendChild(timeNode);
        rightWrap.appendChild(statusWrap);

        row.appendChild(leftWrap);
        row.appendChild(rightWrap);

        const triggerActivate = (ev) => {
          if (doc?.querySelector?.('[data-ag-batch-mode="true"]')) {
            return;
          }
          if (row.getAttribute?.('data-renaming') === 'true') {
            return;
          }
          const tgt = ev?.target;
          if (tgt && typeof tgt.closest === 'function' && tgt.closest('.agy-row-actions, [data-ag-batch-checkbox="true"], input')) {
            return;
          }
          ev?.stopPropagation?.();
          const cur = renderedItemsById.get(row.__agSbrNormId) || it;
          const originRouteNorm = resolveCurrentActiveRouteId();
          armClickReviewCooldown();
          clearOptimisticSelectionState();
          applySelectionStateToRecentRows(cur.normId);
          const liveCtx = (typeof AGSidebarStatus !== 'undefined' && typeof AGSidebarStatus.extractHostSidebarContext === 'function')
            ? AGSidebarStatus.extractHostSidebarContext(doc)
            : hostCtx;
          const navigated = navigateToSession(cur.id, liveCtx || hostCtx);
          if (navigated === false) {
            applySelectionStateToRecentRows(resolveCurrentActiveRouteId());
            return;
          }
          const postRouteNorm = resolveCurrentActiveRouteId();
          if (cur.normId && postRouteNorm !== cur.normId && optimisticSelectGraceMs > 0) {
            optimisticSelectedNorm = cur.normId;
            optimisticOriginRouteNorm = originRouteNorm;
            optimisticSelectedUntil = Date.now() + optimisticSelectGraceMs;
            optimisticSelectTimer = setTimeoutFn(() => {
              optimisticSelectTimer = null;
              if (disposed || !started) return;
              const liveNorm = resolveCurrentActiveRouteId();
              clearOptimisticSelectionState();
              applySelectionStateToRecentRows(liveNorm);
              lastRenderSig = '';
            }, optimisticSelectGraceMs + 16);
            if (optimisticSelectTimer && typeof optimisticSelectTimer.unref === 'function') {
              try { optimisticSelectTimer.unref(); } catch { }
            }
          } else if (cur.normId && postRouteNorm !== cur.normId) {
            applySelectionStateToRecentRows(postRouteNorm);
          }
        };

        row.addEventListener('click', triggerActivate);
        row.addEventListener('keydown', (ev) => {
          if (!ev) return;
          if (ev.target && ev.target !== row && typeof ev.target.closest === 'function'
            && ev.target.closest('button, [role="checkbox"], [role="button"], a, input')) {
            return;
          }
          if (ev.key === 'Enter' || ev.key === ' ' || ev.key === 'Spacebar') {
            if (doc?.querySelector?.('[data-ag-batch-mode="true"]')) {
              ev.preventDefault?.();
              row.click?.();
              return;
            }
            ev.preventDefault?.();
            triggerActivate(ev);
          }
        });

        patchRowElementInPlace(row, it);
        return row;
      };

      const existingHeader = sectionEl?.querySelector?.('[data-testid="ag-sidebar-recent-header"]') || null;
      const existingList = sectionEl?.querySelector?.('[data-testid="ag-sidebar-recent-list"]') || null;
      const existingRows = existingList
        ? Array.from(existingList.querySelectorAll?.(`[${RECENT_ROW_ATTR}="true"]`) || [])
        : [];
      const existingRowIds = existingRows.map((r) => normalizeSessionIdKey(r.getAttribute?.('data-cascade-id') || ''));
      const canPatchInPlace = Boolean(
        existingHeader
        && existingList
        && displayItems.length > 0
        && existingRows.length === displayItems.length
        && existingRowIds.every((nid, idx) => nid === displayItems[idx].normId)
      );

      renderedItemsById.clear();
      for (let i = 0; i < displayItems.length; i += 1) {
        renderedItemsById.set(displayItems[i].normId, displayItems[i]);
      }

      const wasScrolledAwayBeforeRender = activeMountMode === 'fallback-scroll-away' && (
        Number(activeScrollHost?.scrollTop || 0) > 0
        || (lastScrollAwayNaturalHeight > 0 && scrollAwayOffset >= lastScrollAwayNaturalHeight - 4)
      );

      let header = existingHeader;
      let activeCfgBtn = null;
      const geometryChangedInPlace = Boolean(
        canPatchInPlace
        && (lastPatchedCollapsed !== collapsed || lastPatchedShowProjectSubLabel !== showProjectSubLabel)
      );
      lastPatchedCollapsed = collapsed;
      lastPatchedShowProjectSubLabel = showProjectSubLabel;
      if (canPatchInPlace) {
        if (geometryChangedInPlace && !heldOffscreenPinnedSpacer && activeMountMode === 'pinned-spacer') {
          clearSpacerHeightLock({ keepMemory: true });
        }
        const toggleBtn = existingHeader.querySelector?.('[data-testid="ag-sidebar-recent-toggle"]');
        if (toggleBtn) {
          setAttrIfChanged(toggleBtn, 'aria-expanded', collapsed ? 'false' : 'true');
          setAttrIfChanged(toggleBtn, 'aria-label', copy.collapseAria);
          const nextTitle = selected.scopeFallback
            ? `${copy.sectionTitle} (${displayItems.length}/${limit}) · ${copy.scopeFallbackBadge}`
            : `${copy.sectionTitle} (${displayItems.length}/${limit})`;
          if (toggleBtn.title !== nextTitle) toggleBtn.title = nextTitle;
          const titleSpan = toggleBtn.querySelector?.('.ag-sbr-header-title');
          if (titleSpan && titleSpan.textContent !== copy.sectionTitle) titleSpan.textContent = copy.sectionTitle;
          const countSpan = toggleBtn.querySelector?.('[data-testid="ag-sidebar-recent-count"]');
          if (countSpan) {
            setAttrIfChanged(countSpan, 'data-limit', String(limit));
            if (countSpan.textContent !== String(displayItems.length)) countSpan.textContent = String(displayItems.length);
          }
          let dirtyDot = toggleBtn.querySelector?.('[data-testid="ag-sidebar-recent-order-dirty"]');
          if (!dirtyDot) {
            dirtyDot = doc.createElement('span');
            dirtyDot.className = 'ag-sbr-order-dirty-dot';
            dirtyDot.setAttribute('data-testid', 'ag-sidebar-recent-order-dirty');
            const chev = toggleBtn.querySelector?.('.ag-sbr-chevron');
            if (chev && chev.parentElement === toggleBtn) toggleBtn.insertBefore(dirtyDot, chev);
            else toggleBtn.appendChild(dirtyDot);
          }
          dirtyDot.hidden = !pendingOrderDirty;
          if (pendingOrderDirty) {
            setAttrIfChanged(dirtyDot, 'title', copy.orderFreezePendingTitle);
            setAttrIfChanged(dirtyDot, 'aria-label', copy.orderFreezePendingTitle);
          }
        }
        setAttrIfChanged(existingList, 'aria-label', copy.sectionAria);
        existingList.hidden = collapsed;
        for (let i = 0; i < displayItems.length; i += 1) {
          patchRowElementInPlace(existingRows[i], displayItems[i]);
        }
      } else {
        if (!heldOffscreenPinnedSpacer && activeMountMode === 'pinned-spacer') {
          clearSpacerHeightLock({ keepMemory: true });
        }

        header = doc.createElement('div');
        header.className = 'ag-sbr-header';
        header.setAttribute('data-testid', 'ag-sidebar-recent-header');
        header.addEventListener('contextmenu', (ev) => {
          ev?.preventDefault?.();
          ev?.stopPropagation?.();
          openSubmenuForAnchor(header, 'section-trigger', null, { autoFocus: true });
        });

        const toggleBtn = doc.createElement('button');
        toggleBtn.type = 'button';
        toggleBtn.className = 'ag-sbr-toggle';
        toggleBtn.setAttribute('data-testid', 'ag-sidebar-recent-toggle');
        toggleBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
        toggleBtn.setAttribute('aria-label', copy.collapseAria);
        toggleBtn.title = selected.scopeFallback
          ? `${copy.sectionTitle} (${displayItems.length}/${limit}) · ${copy.scopeFallbackBadge}`
          : `${copy.sectionTitle} (${displayItems.length}/${limit})`;

        const titleSpan = doc.createElement('span');
        titleSpan.className = 'ag-sbr-header-title';
        titleSpan.textContent = copy.sectionTitle;

        const countSpan = doc.createElement('span');
        countSpan.className = 'ag-sbr-header-count';
        countSpan.setAttribute('data-testid', 'ag-sidebar-recent-count');
        countSpan.setAttribute('data-limit', String(limit));
        countSpan.textContent = String(displayItems.length);

        const dirtyDot = doc.createElement('span');
        dirtyDot.className = 'ag-sbr-order-dirty-dot';
        dirtyDot.setAttribute('data-testid', 'ag-sidebar-recent-order-dirty');
        dirtyDot.hidden = !pendingOrderDirty;
        if (pendingOrderDirty) {
          dirtyDot.setAttribute('title', copy.orderFreezePendingTitle);
          dirtyDot.setAttribute('aria-label', copy.orderFreezePendingTitle);
        }

        const chevSpan = doc.createElement('span');
        chevSpan.className = 'ag-sbr-chevron';
        chevSpan.innerHTML = ICONS_SVG.chevronDown;

        toggleBtn.appendChild(titleSpan);
        toggleBtn.appendChild(countSpan);
        toggleBtn.appendChild(dirtyDot);
        toggleBtn.appendChild(chevSpan);
        toggleBtn.addEventListener('click', (ev) => {
          ev?.stopPropagation?.();
          applyUserSettingPatch({ collapsed: !collapsed });
        });

        header.appendChild(toggleBtn);

        const needOnDemandTrigger = activeMountMode !== 'pinned-spacer'
          && !isNativeCustomizeButtonVisible(doc, win, activeScrollHost);
        if (needOnDemandTrigger) {
          activeCfgBtn = createOnDemandConfigTrigger(copy, selected.scopeFallback);
          header.appendChild(activeCfgBtn);
        }

        const listEl = doc.createElement('div');
        listEl.className = 'ag-sbr-list';
        listEl.setAttribute('role', 'list');
        listEl.setAttribute('aria-label', copy.sectionAria);
        listEl.setAttribute('data-testid', 'ag-sidebar-recent-list');
        listEl.hidden = collapsed;

        if (displayItems.length === 0) {
          const emptyEl = doc.createElement('div');
          emptyEl.className = 'ag-sbr-empty';
          emptyEl.setAttribute('data-testid', 'ag-sidebar-recent-empty');
          emptyEl.textContent = copy.emptyHint;
          listEl.appendChild(emptyEl);
        } else {
          const reusableByNorm = new Map();
          for (let ri = 0; ri < existingRows.length; ri += 1) {
            const rNorm = existingRowIds[ri];
            if (rNorm && !reusableByNorm.has(rNorm)) reusableByNorm.set(rNorm, existingRows[ri]);
          }
          for (let i = 0; i < displayItems.length; i += 1) {
            const it = displayItems[i];
            const reused = reusableByNorm.get(it.normId) || null;
            if (reused) {
              patchRowElementInPlace(reused, it);
              listEl.appendChild(reused);
            } else {
              listEl.appendChild(createRowElement(it));
            }
          }
        }

        if (sectionEl) {
          if (typeof sectionEl.replaceChildren === 'function') {
            sectionEl.replaceChildren(header, listEl);
          } else {
            sectionEl.innerHTML = '';
            sectionEl.appendChild(header);
            sectionEl.appendChild(listEl);
          }
        }
      }

      syncOrderFreezeIndicatorsDom();

      if (stickySlotEl && stickySlotEl.isConnected !== false) {
        renderStickySlotContent(displayItems.length);
      }

      if (!heldOffscreenPinnedSpacer && activeMountMode === 'pinned-spacer' && anchor?.spacerEl) {
        renderChangedWhileOffscreen = false;
        if (!canPatchInPlace || geometryChangedInPlace) {
          measureAndLockSpacerHeight(anchor.spacerEl, anchor.spacerIndex);
          scheduleSpacerRemeasure(anchor.spacerEl, anchor.spacerIndex);
        }
      } else if (heldOffscreenPinnedSpacer) {
        renderChangedWhileOffscreen = true;
      } else if (activeMountMode === 'fallback-scroll-away') {
        applyFallbackScrollAwayLayout({ keepFullyScrolledAway: wasScrolledAwayBeforeRender, skipStickyUpdate: true });
      }
      updateHeaderConfigTriggerVisibility(copy, selected.scopeFallback);
      activeCfgBtn = sectionEl?.querySelector?.(`[data-testid="${CONFIG_TRIGGER_TESTID}"]`) || null;
      updateStickyBarState();

      if (submenuSource === 'section-trigger' && submenuEl && submenuEl.isConnected !== false) {
        const nextAnchor = activeCfgBtn || header;
        submenuAnchorEl = nextAnchor;
        submenuReturnFocusEl = nextAnchor;
        positionSubmenu(submenuEl, nextAnchor, 'section-trigger');
      }

      notifyRecentRendered({
        enabled: true,
        collapsed,
        mountMode: activeMountMode,
        count: displayItems.length,
        totalEligible: selected.totalEligible,
        limit,
        sortBy,
        scope,
        scopeFallback: selected.scopeFallback,
        orderFrozen: Boolean(lockHeldNow && frozenOrderIds.length > 0),
        pendingOrderDirty,
        patchedInPlace: canPatchInPlace,
        ids: lastRenderedIds.slice()
      });

      return {
        enabled: true,
        collapsed,
        mountMode: activeMountMode,
        count: displayItems.length,
        totalEligible: selected.totalEligible,
        limit,
        scopeFallback: selected.scopeFallback,
        orderFrozen: Boolean(lockHeldNow && frozenOrderIds.length > 0),
        pendingOrderDirty,
        patchedInPlace: canPatchInPlace,
        ids: lastRenderedIds.slice()
      };
    }

    function scheduleSync() {
      if (disposed || !started) return;
      if (isPageHiddenNow()) {
        pendingHiddenSync = true;
        suspendObserverForHidden();
        return;
      }
      if (syncRafId !== null || syncTimerId !== null) return;
      const rafFn = requestRafFn();
      if (typeof rafFn === 'function') {
        syncRafId = rafFn(() => {
          syncRafId = null;
          if (!disposed && started) syncAll();
        });
        return;
      }
      syncTimerId = setTimeoutFn(() => {
        syncTimerId = null;
        if (!disposed && started) syncAll();
      }, 16);
    }

    function suspendObserverForHidden() {
      cancelPendingSync();
      stopRelTimeTimer();
      if (domObserver && !observerSuspended) {
        try { domObserver.disconnect(); } catch { }
        observerSuspended = true;
      }
    }

    const DOM_OBSERVER_OPTS = {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-menu-open', 'data-ag-batch-mode', 'data-renaming']
    };

    function resumeObserverFromHidden() {
      if (observerSuspended && domObserver && doc?.body) {
        try { domObserver.observe(doc.body, DOM_OBSERVER_OPTS); } catch { }
        observerSuspended = false;
      }
      ensureRelTimeTimer();
    }

    function onVisibilityChange() {
      if (disposed || !started) return;
      if (isPageHiddenNow()) {
        pendingHiddenSync = true;
        if (submenuSource === 'detached-native') {
          closeSubmenu();
        }
        suspendObserverForHidden();
        return;
      }
      resumeObserverFromHidden();
      breakOrderFreeze({ clearLocks: true });
      if (pendingHiddenSync) {
        pendingHiddenSync = false;
        scheduleSync();
      } else if (enabled) {
        lastRenderSig = '';
        scheduleSync();
      }
    }

    function onWinPointerDownCapture(ev) {
      if (disposed || !started || !submenuEl) return;
      const target = ev?.target;
      const targetEl = target?.nodeType === 3 ? target.parentElement : target;
      if (targetEl && typeof targetEl.closest === 'function' && targetEl.closest(`[data-testid="${SUBMENU_TESTID}"]`)) {
        submenuPointerActive = true;
        lastSubmenuInteractAt = Date.now();
        if (submenuSource === 'detached-native') {
          scheduleDetachedWatchdog();
        }
      }
    }

    function onWinPointerEndCapture() {
      if (!submenuPointerActive) return;
      submenuPointerActive = false;
      lastSubmenuInteractAt = Date.now();
      if (submenuSource === 'detached-native') {
        scheduleDetachedWatchdog();
      }
    }

    function onDocPointerDown(ev) {
      if (disposed || !started || !submenuEl) return;
      const rawTarget = ev?.target;
      const target = rawTarget?.nodeType === 3 ? rawTarget.parentElement : rawTarget;
      if (!target || typeof target.closest !== 'function') return;
      if (target.closest(`[data-testid="${SUBMENU_TESTID}"]`)) {
        lastSubmenuInteractAt = Date.now();
        if (submenuSource === 'detached-native') {
          scheduleDetachedWatchdog();
        }
        return;
      }
      if (submenuAnchorEl && (target === submenuAnchorEl || submenuAnchorEl.contains?.(target))) return;
      if (submenuNativeMenuEl && (target === submenuNativeMenuEl || submenuNativeMenuEl.contains?.(target))) return;
      closeSubmenu();
    }

    function onDocKeyDown(ev) {
      if (disposed || !started || !submenuEl) return;
      handleSubmenuKeyDown(ev);
    }

    function onDocArchiveClick(ev) {
      if (disposed || !started) return;
      const target = ev?.target;
      if (!target || typeof target.closest !== 'function') return;
      const btn = target.closest('button, [role="menuitem"], [role="option"]');
      if (!btn || btn.closest?.(`[data-testid="${SUBMENU_TESTID}"]`)) return;
      const tidAttr = String(btn.getAttribute?.('data-testid') || '').trim();
      const isDirectArchiveTestId = tidAttr === 'conversation-archive-button'
        || tidAttr === 'conversation-archive-menu-item'
        || tidAttr === 'conversation-delete-menu-item';
      const txt = `${btn.textContent || ''} ${btn.getAttribute?.('aria-label') || ''} ${btn.getAttribute?.('title') || ''}`;
      if (isDirectArchiveTestId || DOC_ARCHIVE_ACTION_RE.test(txt)) {
        const hostRow = btn.closest?.(NATIVE_ROW_SELECTOR);
        const rowCid = hostRow ? normalizeSessionIdKey(hostRow.getAttribute?.('data-cascade-id') || '') : '';
        if (rowCid) {
          locallyRemovedIds.add(rowCid);
          pruneFrozenOrderIds([rowCid]);
          lastRenderSig = '';
          scheduleSync();
        }
        const tid = setTimeoutFn(() => {
          actionTimers.delete(tid);
          if (!disposed && started) {
            lastRenderSig = '';
            syncAll();
          }
        }, 320);
        actionTimers.add(tid);
      }
    }

    function onStatusChanged() {
      if (!disposed && started) {
        lastRenderSig = '';
        scheduleSync();
      }
    }

    function onFilterRendered(ev) {
      if (disposed || !started) return;
      const detail = ev?.detail;
      if (detail && typeof detail.active === 'boolean') {
        statusFilterYieldActive = detail.active;
      } else {
        statusFilterYieldActive = false;
      }
      lastRenderSig = '';
      syncAll();
    }

    function onBatchMutated(ev) {
      if (disposed || !started) return;
      const detail = ev?.detail || {};
      const act = String(detail.action || '').trim().toLowerCase();
      if ((act === 'set_archived' && detail.archived !== false) || act === 'delete') {
        const pruned = [];
        for (const sid of (Array.isArray(detail.sessionIds) ? detail.sessionIds : [])) {
          const norm = normalizeSessionIdKey(sid);
          if (norm) {
            locallyRemovedIds.add(norm);
            pruned.push(norm);
            if (act === 'delete') {
              decorationCacheById.delete(norm);
              pendingDecorUpserts.delete(norm);
              persistedDecorSigById.delete(norm);
            }
          }
        }
        pruneFrozenOrderIds(pruned);
      } else if (act === 'set_archived' && detail.archived === false) {
        for (const sid of (Array.isArray(detail.sessionIds) ? detail.sessionIds : [])) {
          const norm = normalizeSessionIdKey(sid);
          if (norm) locallyRemovedIds.delete(norm);
        }
        breakOrderFreeze();
      } else if (act === 'undo') {
        for (const sid of (Array.isArray(detail.restoredIds) ? detail.restoredIds : [])) {
          const norm = normalizeSessionIdKey(sid);
          if (norm) locallyRemovedIds.delete(norm);
        }
        breakOrderFreeze();
        if (decorationsBackend) {
          void hydrateDecorationsFromBackend({ reason: 'batch-undo' });
        }
      }
      lastRenderSig = '';
      syncAll();
    }

    function onStorageEvent(ev) {
      const storageKey = (typeof AGStatusPill !== 'undefined' && AGStatusPill.STATUS_STORAGE_KEY)
        ? AGStatusPill.STATUS_STORAGE_KEY
        : 'ag_session_status_map_v1';
      if (!ev || ev.key === storageKey) {
        if (!disposed && started) {
          lastRenderSig = '';
          scheduleSync();
        }
      }
    }

    function onRouteOrFocus() {
      if (!disposed && started) {
        scheduleSync();
      }
    }

    function onWindowBlur() {
      if (disposed || !started) return;
      if (isPageHiddenNow()) {
        pendingHiddenSync = true;
        if (submenuSource === 'detached-native') {
          closeSubmenu();
        }
        suspendObserverForHidden();
        return;
      }
      const hadHoverLock = sectionPointerHovering;
      const hadNonEditFocusLock = sectionFocusInside && !sectionFocusIsTextEdit && !isInlineRenameActiveNow();
      if (hadHoverLock) {
        sectionPointerHovering = false;
        if (hoverLeaveGraceTimer !== null) {
          try { clearTimeoutFn(hoverLeaveGraceTimer); } catch { }
          hoverLeaveGraceTimer = null;
        }
      }
      if (hadNonEditFocusLock) {
        sectionFocusInside = false;
        sectionFocusIsTextEdit = false;
        clearFocusIdleReleaseTimer();
      }
      if (hadHoverLock || hadNonEditFocusLock) {
        if (focusBlurGraceTimer !== null) {
          try { clearTimeoutFn(focusBlurGraceTimer); } catch { }
          focusBlurGraceTimer = null;
        }
        if (orderFreezeBlurGraceMs <= 0) {
          maybeFlushOrderFreeze();
        } else {
          focusBlurGraceTimer = setTimeoutFn(() => {
            focusBlurGraceTimer = null;
            maybeFlushOrderFreeze();
          }, orderFreezeBlurGraceMs);
          if (focusBlurGraceTimer && typeof focusBlurGraceTimer.unref === 'function') {
            try { focusBlurGraceTimer.unref(); } catch { }
          }
        }
      }
    }

    function onLiteModeChange() {
      if (disposed || !started) return;
      const motionAllowed = !isReducedMotionNow();
      try {
        if (sectionEl && sectionEl.isConnected !== false) {
          for (const ico of Array.from(sectionEl.querySelectorAll?.('[data-ag-sidebar-status="icon"]') || [])) {
            setAttrIfChanged(ico, 'data-animated', motionAllowed ? 'true' : 'false');
          }
        }
      } catch { }
      lastRenderSig = '';
      scheduleSync();
    }

    function onWindowFocus() {
      if (disposed || !started) return;
      if (isPageHiddenNow()) {
        pendingHiddenSync = true;
        if (submenuSource === 'detached-native') {
          closeSubmenu();
        }
        suspendObserverForHidden();
        return;
      }
      resumeObserverFromHidden();
      if (pendingHiddenSync) {
        breakOrderFreeze({ clearLocks: true });
        pendingHiddenSync = false;
        scheduleSync();
      }
    }

    function onWinResize() {
      if (disposed || !started) return;
      if (enabled) {
        if (activeMountMode === 'fallback-scroll-away') {
          applyFallbackScrollAwayLayout({ keepFullyScrolledAway: Number(activeScrollHost?.scrollTop || 0) > 0, skipStickyUpdate: true });
        }
        updateStickyBarState();
        updateHeaderConfigTriggerVisibility();
      }
      if (!submenuEl || submenuEl.isConnected === false) return;
      if (submenuAnchorEl && submenuAnchorEl.isConnected !== false) {
        positionSubmenu(submenuEl, submenuAnchorEl, submenuSource || 'section-trigger');
      } else if (submenuSource === 'detached-native') {
        const vw = Number(win?.innerWidth || 1280);
        const panelW = Number(submenuEl.offsetWidth || 244);
        const sidebarRight = resolveSidebarRightEdge(sectionEl);
        if (sidebarRight > 0 && sidebarRight + 6 + panelW <= vw - 8 && submenuEl.style) {
          const curLeft = parseFloat(submenuEl.style.left || '0') || 0;
          if (curLeft < sidebarRight + 6) {
            submenuEl.style.left = `${Math.round(sidebarRight + 6)}px`;
          }
        }
      }
    }

    function attachObservers() {
      const quickPinCtrl = resolveExternalQuickPinCtrl();
      if (quickPinCtrl && typeof quickPinCtrl.addMutationListener === 'function') {
        unsubscribeQuickPin = quickPinCtrl.addMutationListener(() => {
          if (disposed || !started) return;
          if (isPageHiddenNow()) {
            pendingHiddenSync = true;
            return;
          }
          scheduleSync();
        });
      }

      const MO = win?.MutationObserver || (typeof MutationObserver === 'function' ? MutationObserver : null);
      if (MO && doc?.body) {
        domObserver = new MO((mutations) => {
          if (disposed || !started) return;
          if (isPageHiddenNow()) {
            pendingHiddenSync = true;
            suspendObserverForHidden();
            return;
          }
          let reattachedSync = false;
          if (enabled && !statusFilterYieldActive && activeMountMode === 'pinned-spacer' && sectionEl && sectionEl.isConnected === false) {
            reattachedSync = tryReattachCachedSectionToSpacer();
          }

          let needMenuScan = false;
          let needSectionSync = false;
          let needLockAttrSync = false;
          for (let mi = 0; mi < mutations.length; mi += 1) {
            const m = mutations[mi];
            if (!m) continue;
            if (m.type === 'attributes') {
              if (
                m.attributeName === 'data-menu-open'
                || m.attributeName === 'data-ag-batch-mode'
                || m.attributeName === 'data-renaming'
              ) {
                needLockAttrSync = true;
              }
              continue;
            }
            if (m.type !== 'childList') continue;
            const target = m.target;
            if (chatStreamDetector.isInsideChatStreamSubtree(target)) {
              continue;
            }
            if (
              target === sectionEl
              || target === stickySlotEl
              || target === scrollSlotEl
              || target === submenuEl
              || (target !== doc.body && target?.closest?.(`[data-testid="${SECTION_TESTID}"], [data-testid="${STICKY_BAR_TESTID}"], [data-testid="${SCROLL_SLOT_TESTID}"], [data-testid="${SUBMENU_TESTID}"]`))
            ) {
              continue;
            }
            const added = m.addedNodes;
            const removed = m.removedNodes;
            const addedLen = added ? added.length : 0;
            const removedLen = removed ? removed.length : 0;
            if (addedLen === 0 && removedLen === 0) continue;
            let onlyOwn = true;
            for (let ai = 0; ai < addedLen; ai += 1) {
              const an = added[ai];
              if (!(an?.getAttribute?.(MENU_ENTRY_ATTR) === 'true' || an?.getAttribute?.(RECENT_ATTR))) {
                onlyOwn = false;
                break;
              }
            }
            if (onlyOwn) {
              for (let ri = 0; ri < removedLen; ri += 1) {
                const rn = removed[ri];
                if (!(rn?.getAttribute?.(MENU_ENTRY_ATTR) === 'true' || rn?.getAttribute?.(RECENT_ATTR))) {
                  onlyOwn = false;
                  break;
                }
              }
            }
            if (onlyOwn) continue;

            for (let ai = 0; ai < addedLen; ai += 1) {
              const n = added[ai];
              if (!n || n.nodeType !== 1) continue;
              if (isChatStreamContainerNode(n) && !isNativePortalOrMenuNode(n)) continue;
              const nTid = String(n.getAttribute?.('data-testid') || '');
              const canQueryDesc = hasChildElements(n);
              if (!needMenuScan && (
                isNativePortalOrMenuNode(n)
                || nTid.startsWith('customize-display-')
                || (canQueryDesc && n.querySelector?.(`${NATIVE_MENU_CANDIDATE_SELECTOR}, ${CUSTOMIZE_DISPLAY_SWITCH_SELECTOR}`))
              )) {
                needMenuScan = true;
              }
              if (enabled && !needSectionSync && (
                nTid === 'conversation-row-sidebar'
                || nTid === 'conversation-list-sidebar'
                || nTid === 'status-icon-stack'
                || nTid === 'section-header'
                || nTid === 'pinned-section-header'
                || nTid === 'main-section-header'
                || nTid === 'customize-sidebar-button'
                || n.hasAttribute?.('data-index')
                || (canQueryDesc && n.querySelector?.(`${NATIVE_ROW_SELECTOR}, ${SIDEBAR_LIST_SELECTOR}, ${STATUS_ICON_STACK_SELECTOR}, [data-testid="section-header"], ${NATIVE_CUSTOMIZE_BTN_SELECTOR}, [data-index]`))
              )) {
                needSectionSync = true;
              }
            }
            for (let ri = 0; ri < removedLen; ri += 1) {
              const n = removed[ri];
              if (!n || n.nodeType !== 1) continue;
              const nTid = String(n.getAttribute?.('data-testid') || '');
              if (submenuNativeMenuEl && (n === submenuNativeMenuEl || n.contains?.(submenuNativeMenuEl))) {
                handleNativeMenuClosed();
              }
              if (isChatStreamContainerNode(n) && !isNativePortalOrMenuNode(n)) continue;
              if (enabled && !needSectionSync) {
                const canQueryDesc = hasChildElements(n);
                if (
                  nTid === 'conversation-row-sidebar'
                  || nTid === 'conversation-list-sidebar'
                  || nTid === 'status-icon-stack'
                  || nTid === 'section-header'
                  || nTid === 'pinned-section-header'
                  || nTid === 'main-section-header'
                  || nTid === 'customize-sidebar-button'
                  || n.hasAttribute?.('data-index')
                  || (canQueryDesc && n.querySelector?.(`${NATIVE_ROW_SELECTOR}, ${SIDEBAR_LIST_SELECTOR}, ${STATUS_ICON_STACK_SELECTOR}, [data-testid="section-header"], ${NATIVE_CUSTOMIZE_BTN_SELECTOR}, [data-index]`))
                ) {
                  needSectionSync = true;
                }
              }
            }
          }
          if (!reattachedSync && enabled && !statusFilterYieldActive && activeMountMode === 'pinned-spacer' && sectionEl && sectionEl.isConnected === false) {
            tryReattachCachedSectionToSpacer();
          }
          if (needLockAttrSync && enabled) {
            if (isOrderLockHeldNow()) {
              captureFrozenOrderSnapshot();
              syncOrderFreezeIndicatorsDom();
            } else if (pendingOrderDirty || frozenOrderIds.length > 0) {
              maybeFlushOrderFreeze();
            }
          }
          if (needMenuScan) {
            menuScanNeeded = true;
            scanNativeCustomizerMenus();
          }
          if (needSectionSync) scheduleSync();
        });
        if (!isPageHiddenNow()) {
          try { domObserver.observe(doc.body, DOM_OBSERVER_OPTS); } catch { }
          observerSuspended = false;
        } else {
          observerSuspended = true;
        }
      }
    }

    function start() {
      if (started || !doc) return;
      disposed = false;
      started = true;
      menuScanNeeded = true;
      activeRecentControllersByDoc.set(doc, controllerApi);
      attachObservers();
      try { doc.addEventListener?.('visibilitychange', onVisibilityChange); } catch { }
      try { doc.addEventListener?.('ag-lite-mode-change', onLiteModeChange); } catch { }
      try { win?.addEventListener?.('pointerdown', onWinPointerDownCapture, true); } catch { }
      try { win?.addEventListener?.('pointerup', onWinPointerEndCapture, true); } catch { }
      try { win?.addEventListener?.('pointercancel', onWinPointerEndCapture, true); } catch { }
      try { doc.addEventListener?.('pointerdown', onDocPointerDown, true); } catch { }
      try { doc.addEventListener?.('keydown', onDocKeyDown, true); } catch { }
      try { doc.addEventListener?.('click', onDocArchiveClick, true); } catch { }
      try { win?.addEventListener?.('ag-session-status-changed', onStatusChanged); } catch { }
      try { win?.addEventListener?.('ag-sidebar-filter-rendered', onFilterRendered); } catch { }
      try { win?.addEventListener?.('ag-sidebar-batch-mutated', onBatchMutated); } catch { }
      try { win?.addEventListener?.(SIDEBAR_DECORATIONS_CHANGED_EVENT, onExternalDecorationsChanged); } catch { }
      try { win?.addEventListener?.('ag-lite-mode-change', onLiteModeChange); } catch { }
      try { win?.addEventListener?.('storage', onStorageEvent); } catch { }
      try { win?.addEventListener?.('popstate', onRouteOrFocus); } catch { }
      try { win?.addEventListener?.('blur', onWindowBlur); } catch { }
      try { win?.addEventListener?.('focus', onWindowFocus); } catch { }
      try { win?.addEventListener?.('resize', onWinResize); } catch { }
      if (decorationsBackend) {
        const initAcct = resolveCurrentAccountScopeKeyValue();
        try {
          const initCtx = (typeof AGSidebarStatus !== 'undefined' && typeof AGSidebarStatus.extractHostSidebarContext === 'function')
            ? AGSidebarStatus.extractHostSidebarContext(doc)
            : null;
          const initAuth = resolveHostAuthIdentityFromState(initCtx?.reduxStore?.getState?.());
          if (initAuth.hostUserToken) {
            lastKnownHostUserScopeToken = initAuth.hostUserToken;
            hostAuthExplicitlyLoggedOut = false;
          } else if (initAuth.hostAuthExplicitEmpty && !initAcct) {
            lastKnownHostUserScopeToken = '';
            hostAuthExplicitlyLoggedOut = true;
          }
        } catch { }
        lastEffectiveDecorScopeSig = `${initAcct}|${lastKnownHostUserScopeToken}`;
        if (!hostAuthExplicitlyLoggedOut || initAcct) {
          void hydrateDecorationsFromBackend({ reason: 'start' });
        }
      }
      if (isPageHiddenNow()) {
        pendingHiddenSync = true;
        suspendObserverForHidden();
        return;
      }
      syncAll();
    }

    function setConfig(patch = {}) {
      let changed = false;
      if (typeof patch.enabled === 'boolean' && patch.enabled !== enabled) {
        enabled = patch.enabled;
        changed = true;
      }
      if (patch.limit !== undefined) {
        const nextLimit = clampRecentLimit(patch.limit);
        if (nextLimit !== limit) {
          limit = nextLimit;
          changed = true;
        }
      }
      if (typeof patch.sortBy === 'string') {
        const nextSort = normalizeRecentSortBy(patch.sortBy);
        if (nextSort !== sortBy) {
          sortBy = nextSort;
          changed = true;
        }
      }
      if (typeof patch.scope === 'string') {
        const nextScope = normalizeRecentScope(patch.scope);
        if (nextScope !== scope) {
          scope = nextScope;
          changed = true;
        }
      }
      if (typeof patch.syncFilterLimit === 'boolean' && patch.syncFilterLimit !== syncFilterLimit) {
        syncFilterLimit = patch.syncFilterLimit;
        changed = true;
      }
      if (typeof patch.collapsed === 'boolean' && patch.collapsed !== collapsed) {
        collapsed = patch.collapsed;
        changed = true;
      }
      if (typeof patch.statusIconEnabled === 'boolean' && patch.statusIconEnabled !== statusIconEnabled) {
        statusIconEnabled = patch.statusIconEnabled;
        changed = true;
      }
      if (typeof patch.statusReserveSpace === 'boolean' && patch.statusReserveSpace !== statusReserveSpace) {
        statusReserveSpace = patch.statusReserveSpace;
        changed = true;
      }
      if (changed && started && !disposed) {
        if (
          typeof patch.sortBy === 'string'
          || patch.limit !== undefined
          || typeof patch.scope === 'string'
          || typeof patch.collapsed === 'boolean'
          || typeof patch.enabled === 'boolean'
        ) {
          breakOrderFreeze();
        }
        lastRenderSig = '';
        updateInjectedMenuEntrySummaries();
        if (submenuEl && submenuEl.isConnected !== false) {
          renderSubmenuContent(submenuEl);
        }
        syncAll();
      }
    }

    function setLang(nextLang) {
      if (!nextLang || nextLang === currentLang) return;
      currentLang = String(nextLang);
      try { fallbackMenuHub?.setLang?.(currentLang); } catch { }
      if (started && !disposed) {
        lastRenderSig = '';
        updateInjectedMenuEntrySummaries();
        if (submenuEl && submenuEl.isConnected !== false) {
          renderSubmenuContent(submenuEl);
        }
        syncAll();
      }
    }

    function setTheme(nextTheme) {
      if (nextTheme !== 'light' && nextTheme !== 'dark') return;
      if (nextTheme === currentTheme) return;
      currentTheme = nextTheme;
      try { fallbackMenuHub?.setTheme?.(currentTheme); } catch { }
      if (!started || disposed) return;
      try {
        if (sectionEl && sectionEl.isConnected !== false) {
          setAttrIfChanged(sectionEl, 'data-theme', currentTheme);
          for (const ico of Array.from(sectionEl.querySelectorAll?.('[data-ag-sidebar-status="icon"]') || [])) {
            setAttrIfChanged(ico, 'data-theme', currentTheme);
          }
        }
        if (stickySlotEl && stickySlotEl.isConnected !== false) {
          setAttrIfChanged(stickySlotEl, 'data-theme', currentTheme);
        }
        if (submenuEl && submenuEl.isConnected !== false) {
          setAttrIfChanged(submenuEl, 'data-theme', currentTheme);
        }
        updateInjectedMenuEntrySummaries();
      } catch { }
    }

    function markSessionArchivedOrDeleted(sessionIds) {
      const list = Array.isArray(sessionIds) ? sessionIds : [sessionIds];
      let touched = false;
      const pruned = [];
      for (const sid of list) {
        const norm = normalizeSessionIdKey(sid);
        if (norm) {
          decorationCacheById.delete(norm);
          pendingDecorUpserts.delete(norm);
          persistedDecorSigById.delete(norm);
          if (!locallyRemovedIds.has(norm)) {
            locallyRemovedIds.add(norm);
            pruned.push(norm);
            touched = true;
          }
        }
      }
      if (pruned.length > 0) pruneFrozenOrderIds(pruned);
      if (touched && started && !disposed) {
        lastRenderSig = '';
        syncAll();
      }
    }

    function setAccountScopeKey(nextAccountScopeKey) {
      const clean = String(nextAccountScopeKey || '').trim();
      const normalized = clean.toLowerCase() === 'anonymous' ? '' : clean;
      return applyDecorationScopeChange(normalized, lastKnownHostUserScopeToken, { clearHostToken: false });
    }

    function restoreRemovedSessions(sessionIds) {
      const list = Array.isArray(sessionIds) ? sessionIds : [sessionIds];
      const docOpt = getDocOptimisticState(doc);
      let touched = false;
      for (const sid of list) {
        const norm = normalizeSessionIdKey(sid);
        if (norm) {
          if (locallyRemovedIds.delete(norm)) touched = true;
          if (docOpt.archived.delete(norm)) touched = true;
        }
      }
      if (touched && started && !disposed) {
        breakOrderFreeze();
        if (decorationsBackend) {
          void hydrateDecorationsFromBackend({ reason: 'restore-removed' });
        }
        lastRenderSig = '';
        syncAll();
      }
    }

    function dispose() {
      if (disposed && !started) return;
      disposed = true;
      started = false;
      if (doc && activeRecentControllersByDoc.get(doc) === controllerApi) {
        activeRecentControllersByDoc.delete(doc);
      }
      disarmNativeRenameBridge(doc);
      if (fallbackMenuHub) {
        try { fallbackMenuHub.dispose(); } catch { }
        fallbackMenuHub = null;
      }
      renderedItemsById.clear();
      chatStreamDetector.clear();
      decorHydrationEpoch += 1;
      decorMutationEpoch += 1;
      decorPersistRetryCount = 0;
      clearedGhQueriesSig = '';
      hostAuthExplicitlyLoggedOut = false;
      clearDecorationPersistTimers();
      pendingDecorUpserts.clear();
      pendingDecorRemovals.clear();
      persistedDecorSigById.clear();
      decorationCacheById.clear();
      disconnectAllDecorSubmenuObservers();
      pendingHiddenSync = false;
      observerSuspended = false;
      statusFilterYieldActive = false;
      wasYieldedByFilter = false;
      pendingScrollBackAlignUntil = 0;
      renderChangedWhileOffscreen = false;
      cancelPendingSync();
      cancelSpacerRemeasureRaf();
      cancelScrollSyncRaf();
      stopRelTimeTimer();
      unbindReduxStore();
      clearOrderFreezeTimers();
      clearOptimisticSelectionState();
      lastPatchedCollapsed = null;
      lastPatchedShowProjectSubLabel = null;
      frozenOrderIds = [];
      pendingOrderDirty = false;
      bypassOrderFreezeOnce = false;
      sectionPointerHovering = false;
      sectionFocusInside = false;
      sectionFocusIsTextEdit = false;
      clickCooldownUntil = 0;
      menuScanNeeded = true;
      clearSubmenuTimers();
      clearActionTimers();
      closeSubmenu();
      if (typeof unsubscribeQuickPin === 'function') {
        try { unsubscribeQuickPin(); } catch { }
        unsubscribeQuickPin = null;
      }
      if (domObserver) {
        try { domObserver.disconnect(); } catch { }
        domObserver = null;
      }
      try { doc?.removeEventListener?.('visibilitychange', onVisibilityChange); } catch { }
      try { doc?.removeEventListener?.('ag-lite-mode-change', onLiteModeChange); } catch { }
      try { win?.removeEventListener?.('pointerdown', onWinPointerDownCapture, true); } catch { }
      try { win?.removeEventListener?.('pointerup', onWinPointerEndCapture, true); } catch { }
      try { win?.removeEventListener?.('pointercancel', onWinPointerEndCapture, true); } catch { }
      try { doc?.removeEventListener?.('pointerdown', onDocPointerDown, true); } catch { }
      try { doc?.removeEventListener?.('keydown', onDocKeyDown, true); } catch { }
      try { doc?.removeEventListener?.('click', onDocArchiveClick, true); } catch { }
      try { win?.removeEventListener?.('ag-session-status-changed', onStatusChanged); } catch { }
      try { win?.removeEventListener?.('ag-sidebar-filter-rendered', onFilterRendered); } catch { }
      try { win?.removeEventListener?.('ag-sidebar-batch-mutated', onBatchMutated); } catch { }
      try { win?.removeEventListener?.(SIDEBAR_DECORATIONS_CHANGED_EVENT, onExternalDecorationsChanged); } catch { }
      try { win?.removeEventListener?.('ag-lite-mode-change', onLiteModeChange); } catch { }
      try { win?.removeEventListener?.('storage', onStorageEvent); } catch { }
      try { win?.removeEventListener?.('popstate', onRouteOrFocus); } catch { }
      try { win?.removeEventListener?.('blur', onWindowBlur); } catch { }
      try { win?.removeEventListener?.('focus', onWindowFocus); } catch { }
      try { win?.removeEventListener?.('resize', onWinResize); } catch { }

      if (doc && typeof doc.querySelectorAll === 'function') {
        for (const entry of Array.from(doc.querySelectorAll(`[${MENU_ENTRY_ATTR}="true"]`) || [])) {
          try { entry?.remove?.(); } catch { }
        }
      }
      removeSectionDom();
      removeStyles(doc);
    }

    const controllerApi = {
      start,
      syncAll,
      refresh: () => {
        lastRenderSig = '';
        return syncAll();
      },
      scanNativeCustomizerMenus,
      setConfig,
      setLang,
      setTheme,
      setAccountScopeKey,
      hydrateDecorationsNow: () => hydrateDecorationsFromBackend({ reason: 'manual' }),
      flushDecorationsPersistNow,
      markSessionArchivedOrDeleted,
      restoreRemovedSessions,
      getControllerOptions: () => options,
      getRenderedItemMeta: (sid) => renderedItemsById.get(normalizeSessionIdKey(sid)) || null,
      notifyInlineRenameFinished: () => {
        if (!disposed && started) {
          lastRenderSig = '';
          maybeFlushOrderFreeze();
          syncAll();
        }
      },
      startInlineRename: (sid) => {
        const norm = normalizeSessionIdKey(sid);
        const rows = Array.from(sectionEl?.querySelectorAll?.(`[${RECENT_ROW_ATTR}="true"]`) || []);
        const targetRow = rows.find((r) => normalizeSessionIdKey(r.getAttribute?.('data-cascade-id') || '') === norm) || null;
        return targetRow ? startInlineRenameForRecentRow(targetRow, sid, { ...options, document: doc, window: win }) : null;
      },
      executeRowAction: (actionKey, sid) => {
        const norm = normalizeSessionIdKey(sid);
        const rows = Array.from(sectionEl?.querySelectorAll?.(`[${RECENT_ROW_ATTR}="true"]`) || []);
        const targetRow = rows.find((r) => normalizeSessionIdKey(r.getAttribute?.('data-cascade-id') || '') === norm) || null;
        return executeRecentHostNativeAction(actionKey, { sessionId: sid, row: targetRow }, { ...options, document: doc, window: win });
      },
      getSectionEl: () => sectionEl,
      getStickyBarEl: () => stickySlotEl,
      getScrollSlotEl: () => scrollSlotEl,
      getSubmenuEl: () => submenuEl,
      scrollBackToRecent,
      updateStickyBarState,
      getState: () => ({
        enabled,
        limit,
        sortBy,
        scope,
        syncFilterLimit,
        collapsed,
        mountMode: activeMountMode,
        lockedSpacerIndex,
        lastMeasuredSpacerHeight,
        pinnedSectionHasFolders,
        scrollAwayOffset,
        stickyBarActive,
        nativeDecorationsEnabled,
        persistedDecorHydrated: decorHydratedOnce,
        decorationCacheSize: decorationCacheById.size,
        activeDecorScopeKey: activeDecorBackendScopeKey,
        statusIconEnabled,
        statusReserveSpace,
        renderedIds: lastRenderedIds.slice(),
        orderFrozen: Boolean(isOrderLockHeldNow() && frozenOrderIds.length > 0),
        pendingOrderDirty,
        frozenOrderIds: frozenOrderIds.slice(),
        clickCooldownActive: isClickCooldownActiveNow(),
        yieldedByFilter: Boolean(sectionEl && sectionEl.getAttribute?.('data-yielded-by-filter') === 'true'),
        observerSuspended,
        relTimeTimerActive: relTimeIntervalId !== null,
        pendingHiddenSync
      }),
      dispose
    };

    return controllerApi;
  }

  const exported = {
    SIDEBAR_RECENT_I18N,
    HOST_NATIVE_MSG_IDS,
    HOST_NATIVE_FALLBACK_MAP,
    STYLE_ID,
    SPACER_LOCK_STYLE_ID,
    SECTION_TESTID,
    STICKY_BAR_TESTID,
    SCROLL_SLOT_TESTID,
    SUBMENU_TESTID,
    CONFIG_TRIGGER_TESTID,
    MENU_ENTRY_ATTR,
    RECENT_ROW_ATTR,
    LIMIT_PRESETS,
    STATUS_PRIORITY_WEIGHT,
    clampRecentLimit,
    normalizeRecentSortBy,
    normalizeRecentScope,
    normalizeSessionIdKey,
    resolveEffectiveLastPromptMs,
    resolveRecentDisplayTimeMs,
    getSidebarRecentCopy,
    resolveHostNativeI18n,
    formatRelativeTimeCompact,
    selectRecentSessions,
    detectNativeSidebarCustomizerMenu,
    detectNativeAutoPinEnabled,
    detectNativeDecorationsEnabled,
    computeStableFingerprintHex,
    normalizePrReviewState,
    extractFulfilledGithubPrStatuses,
    buildSynthesizedPrDecorationSpec,
    resolveHostAuthIdentityFromState,
    sanitizeDecorationStack,
    sanitizeHydratedDecorationSpec,
    buildDecorationDomFromSpec,
    findPinnedSectionSpacer,
    isNativeCustomizeButtonVisible,
    findNativeMenuInsertionPoint,
    findMountedNativeSidebarRow,
    isNativeRowVisibleInViewport,
    resolveRecentHostServices,
    resolveRecentSessionFullMeta,
    buildRecentNativeMenuSpec,
    executeRecentHostNativeAction,
    startInlineRenameForRecentRow,
    armNativeRenameBridge,
    disarmNativeRenameBridge,
    getRecentControllerForDocument,
    isInsideChatStreamSubtree,
    isWindowMinimizedOffscreen,
    buildSidebarRecentCss,
    createSidebarRecentController
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  if (rootScope && typeof rootScope === 'object') {
    rootScope.AGSidebarRecent = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
