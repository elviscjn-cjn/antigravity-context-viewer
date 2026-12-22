/**
 * 左侧主导航列「社区讨论」全屏独立页与可剥离悬浮卡片模块 (src/renderer/community-lounge.js)
 *
 * 职责：
 * 1. 在左侧主导航列紧贴「上下文汇总」(#ag-sidebar-insights-btn) 正下方同级挂载 #ag-sidebar-community-btn，
 *    复用宿主原生左侧导航按钮几何、左对齐与 8px 图文间距，深浅色瞬时同步无过渡延迟；
 * 2. 提供全屏独立页 (#ag-community-lounge-page)，与「上下文汇总」「个人用量主页」及宿主原生导航双向互斥，
 *    并联动隐藏宿主会话顶栏残留且底部完整铺满视口；
 * 3. 前后端双通道直连 GitHub Issue #161 实时真实留言流（按最后一页倒序拉取最新楼层、30 秒自动静默同步、
 *    localStorage 真实缓存防白屏、真实直发回帖与免密 GitHub OAuth 授权引导，绝无任何伪造种子数据）；
 * 4. 底部发帖栏采用自绘深碳上拉频道选择器（零原生 select 下拉框、零紫色/刺眼蓝色焦点框）；
 * 5. 支持一键剥离为可 500Hz GPU 合成丝滑拖拽、可右下角缩放、可折叠为 36px 单轨脉冲条的常驻悬浮卡片；
 * 6. 所有 X 联系与 GitHub 原楼层外链统一经由宿主传输层 / Electron IPC / 临时锚点多重兜底可靠跳转系统浏览器。
 */
(function (rootScope) {
  'use strict';

  const SIDEBAR_COMMUNITY_BTN_ID = 'ag-sidebar-community-btn';
  const SIDEBAR_COMMUNITY_ROW_ATTR = 'data-ag-sidebar-community-row';
  const COMMUNITY_FULLPAGE_ID = 'ag-community-lounge-page';
  const COMMUNITY_FLOATING_CARD_ID = 'ag-community-floating-card';
  const COMMUNITY_STYLE_ID = 'ag-community-lounge-style';
  const FULLPAGE_Z_INDEX = 40;
  const FLOATING_CARD_Z_INDEX = 9200;

  const REPO_FULL_NAME = 'elviscjn-cjn/antigravity-context-viewer';
  const ISSUE_NUMBER = 161;
  const ISSUE_URL = `https://github.com/${REPO_FULL_NAME}/issues/${ISSUE_NUMBER}`;
  const ISSUE_NEW_URL = `https://github.com/${REPO_FULL_NAME}/issues/new`;
  const PR_URL = `https://github.com/${REPO_FULL_NAME}/blob/main/CONTRIBUTING.md`;
  const AUTHOR_X_URL = 'https://x.com/nan_elvis';
  const DEFAULT_API_BASE = 'https://api.github.com';
  const SAFE_URL_RE = /^https:\/\/(?:x\.com\/nan_elvis(?:[/?#]|$)|github\.com\/elviscjn-cjn\/antigravity-context-viewer(?:[/?#]|$)|github\.com\/login\/device(?:[/?#]|$))/i;
  const SAFE_AVATAR_RE = /^https:\/\/(?:avatars\.githubusercontent\.com|github\.com)\//i;
  const SENSITIVE_RE = /(?:[A-Za-z]:\\Users\\|\/(?:Users|home)\/[^\s/]+\/|gh[pousr]_[A-Za-z0-9_]{12,}|github_pat_[A-Za-z0-9_]{12,}|Bearer\s+[A-Za-z0-9._-]{12,}|sk-[A-Za-z0-9]{16,}|eyJ[A-Za-z0-9_-]{12,})/i;
  const MAX_BODY_LEN = 800;
  const AUTO_SYNC_INTERVAL_MS = 30 * 1000;
  const FOCUS_SYNC_COOLDOWN_MS = 5 * 1000;
  const FEED_PER_PAGE = 50;
  const FEED_LIMIT = 60;

  const STORAGE_KEYS = Object.freeze({
    CACHE: 'ag_community_lounge_real161_cache_v2',
    VOTES: 'ag_community_lounge_votes_v2',
    CARD_GEOM: 'ag_community_lounge_card_geom_v1'
  });

  const CHANNELS = Object.freeze([
    { id: 'all', labelKey: 'communityLounge.chAll', shortKey: 'communityLounge.chAllShort', descKey: 'communityLounge.chAllDesc', icon: 'layers', tone: 'blue', barColor: '#5f8de8' },
    { id: 'pain', labelKey: 'communityLounge.chPain', shortKey: 'communityLounge.chPainShort', descKey: 'communityLounge.chPainDesc', icon: 'alert', tone: 'rose', barColor: '#f43f5e' },
    { id: 'quota', labelKey: 'communityLounge.chQuota', shortKey: 'communityLounge.chQuotaShort', descKey: 'communityLounge.chQuotaDesc', icon: 'bolt', tone: 'amber', barColor: '#f59e0b' },
    { id: 'account', labelKey: 'communityLounge.chAccount', shortKey: 'communityLounge.chAccountShort', descKey: 'communityLounge.chAccountDesc', icon: 'key', tone: 'teal', barColor: '#2dd4bf' },
    { id: 'plugin', labelKey: 'communityLounge.chPlugin', shortKey: 'communityLounge.chPluginShort', descKey: 'communityLounge.chPluginDesc', icon: 'puzzle', tone: 'violet', barColor: '#9d86e8' },
    { id: 'aihot', labelKey: 'communityLounge.chAihot', shortKey: 'communityLounge.chAihotShort', descKey: 'communityLounge.chAihotDesc', icon: 'spark', tone: 'emerald', barColor: '#34d399' }
  ]);
  const CHANNEL_MAP = Object.freeze(Object.fromEntries(CHANNELS.map((c) => [c.id, c])));

  // 前缀频道标签标准化映射（自动识别 **[客户端痛点]** 等中英文前缀）
  const CHANNEL_TAG_PATTERNS = Object.freeze([
    { channel: 'pain', re: /^(?:\*\*|__)?\s*\[(?:\u5ba2\u6237\u7aef\u75db\u70b9|\u5ba2\u6236\u7aef\u75db\u9ede|\u75db\u70b9|\u75db\u9ede|client\s*pain(?:\s*points?)?|pain|bug|issue)\]\s*(?:\*\*|__)?\s*[:\uFF1A-]?\s*/i },
    { channel: 'quota', re: /^(?:\*\*|__)?\s*\[(?:\u6a21\u578b\u4e0e\u989d\u5ea6|\u6a21\u578b\u8207\u984d\u5ea6|\u989d\u5ea6|\u984d\u5ea6|models?\s*(?:&|and)?\s*quota|quota)\]\s*(?:\*\*|__)?\s*[:\uFF1A-]?\s*/i },
    { channel: 'account', re: /^(?:\*\*|__)?\s*\[(?:\u8d26\u53f7\u4e0e\u7b56\u7565|\u5e33\u865f\u8207\u7b56\u7565|\u8d26\u53f7|\u5e33\u865f|accounts?\s*(?:&|and)?\s*strategy|account)\]\s*(?:\*\*|__)?\s*[:\uFF1A-]?\s*/i },
    { channel: 'plugin', re: /^(?:\*\*|__)?\s*\[(?:\u63d2\u4ef6\u4e0e\s*skills?|\u5916\u639b\u8207\s*skills?|\u63d2\u4ef6|\u5916\u639b|plugins?\s*(?:&|and)?\s*skills?|plugin|feature)\]\s*(?:\*\*|__)?\s*[:\uFF1A-]?\s*/i },
    { channel: 'aihot', re: /^(?:\*\*|__)?\s*\[(?:ai\s*\u70ed\u70b9|ai\s*\u71b1\u9ede|\u70ed\u70b9|\u71b1\u9ede|ai\s*trends?|trends?|feedback)\]\s*(?:\*\*|__)?\s*[:\uFF1A-]?\s*/i }
  ]);

  const AVATAR_SWATCHES = Object.freeze([
    { bg: '#2b5ca8', fg: '#eaf2ff' },
    { bg: '#1d7668', fg: '#e5fbf6' },
    { bg: '#9b5c18', fg: '#fff5e6' },
    { bg: '#6744a5', fg: '#f3edff' },
    { bg: '#963b62', fg: '#ffeaf3' },
    { bg: '#2d6c87', fg: '#e6f7ff' }
  ]);

  const FALLBACK_EN = Object.freeze({
    'communityLounge.navLabel': 'Community',
    'communityLounge.pageTitle': 'Community Lounge',
    'communityLounge.btnSync': 'Sync #161',
    'communityLounge.btnDetach': 'Detach Card',
    'communityLounge.btnBack': 'Back to Chat',
    'communityLounge.btnReturnFull': 'Full Page',
    'communityLounge.btnCollapseBar': 'Collapse Bar',
    'communityLounge.btnExpandCard': 'Expand Card',
    'communityLounge.btnClose': 'Close',
    'communityLounge.btnPause': 'Pause Ticker',
    'communityLounge.btnResume': 'Resume Ticker',
    'communityLounge.chAll': 'All Live',
    'communityLounge.chAllShort': 'All',
    'communityLounge.chAllDesc': 'Live comments synced directly from GitHub Issue #161',
    'communityLounge.chPain': 'Client Pain Points',
    'communityLounge.chPainShort': 'Pain',
    'communityLounge.chPainDesc': 'UX friction, missing essentials, freezes and disconnects',
    'communityLounge.chQuota': 'Models & Quota',
    'communityLounge.chQuotaShort': 'Quota',
    'communityLounge.chQuotaDesc': '5H/7D burn rates, 429 retries, and model endurance',
    'communityLounge.chAccount': 'Accounts & Strategy',
    'communityLounge.chAccountShort': 'Account',
    'communityLounge.chAccountDesc': 'Multi-account thresholds, billing tips, and Ultra perks',
    'communityLounge.chPlugin': 'Plugins & Skills',
    'communityLounge.chPluginShort': 'Plugin',
    'communityLounge.chPluginDesc': 'Useful plugins, debugging Skills, and quota-saving prompts',
    'communityLounge.chAihot': 'AI Trends',
    'communityLounge.chAihotShort': 'Trends',
    'communityLounge.chAihotDesc': 'Frontier models, interconnects, and AI engineering news',
    'communityLounge.stageHint': 'Dual-lane live ticker · {channel} ({count})',
    'communityLounge.stageHoverPaused': 'Paused on hover · Click to jump or reply',
    'communityLounge.stageManualPaused': 'Ticker paused',
    'communityLounge.stageReadyHint': 'Hover any lane to pause & interact',
    'communityLounge.leftPaneTitle': 'Channel Radar & Pain-Point Board',
    'communityLounge.leftPaneBadge': 'GitHub #161 Live',
    'communityLounge.painListTitle': 'Top Real Pain Points (#161)',
    'communityLounge.painListSub': 'Sorted by real GitHub reactions',
    'communityLounge.rightPaneStream': '{channel} · Live Discussion ({count})',
    'communityLounge.rightPanePainStream': '{channel} · Selected Thread ({count})',
    'communityLounge.sortLatest': 'Latest',
    'communityLounge.sortVotes': 'Top Reactions',
    'communityLounge.btnMeToo': '+1',
    'communityLounge.btnReply': 'Reply',
    'communityLounge.btnToTicket': 'Make Ticket',
    'communityLounge.xContactAria': 'Contact @nan_elvis on X',
    'communityLounge.badgeAuthor': 'Author',
    'communityLounge.badgeFresh': 'New',
    'communityLounge.ticketHeader': 'Feature Ticket Ready · #{floor} (+{count})',
    'communityLounge.ticketCopy': 'Copy Ticket',
    'communityLounge.ticketOpenIssue': 'Open GitHub Issue',
    'communityLounge.composerPlaceholder': 'Post directly to GitHub #161 in {channel}, press Enter to send...',
    'communityLounge.composerSend': 'Post',
    'communityLounge.composerGo161': 'Open #161',
    'communityLounge.channelSelectAria': 'Select channel',
    'communityLounge.composerInputAria': 'Community discussion input',
    'communityLounge.countUnit': '{count} posts',
    'communityLounge.timeJustNow': 'Just now',
    'communityLounge.timeMinAgo': '{n}m ago',
    'communityLounge.timeHourAgo': '{n}h ago',
    'communityLounge.timeDayAgo': '{n}d ago',
    'communityLounge.floatingLead': '#161 Live',
    'communityLounge.floatingUnread': '{count} floors',
    'communityLounge.toastSensitive': 'Blocked potential local private path or secret token.',
    'communityLounge.toastEmpty': 'Enter a message before posting.',
    'communityLounge.toastTicketReady': 'Structured feature ticket ready to copy or submit.',
    'communityLounge.toastTicketCopied': 'Structured ticket copied.',
    'communityLounge.toastSyncStart': 'Syncing latest comments from GitHub #161...',
    'communityLounge.toastSync304': '#161 is already up to date.',
    'communityLounge.toastSyncAdded': 'Synced {count} real comments from GitHub #161.',
    'communityLounge.toastSyncFallback': 'Unable to reach GitHub #161 right now.',
    'communityLounge.navAria': 'Community channel filter',
    'communityLounge.resizeAria': 'Drag to resize floating card'
  });

  // 新增实况专属多语内置词典（Unicode 转义保持与严格 i18n 静态审计 100% 兼容）
  const EXTRA_I18N = Object.freeze({
    en: Object.freeze({
      statusSynced: '#161 Connected · {total} floors · Synced {time}',
      statusSyncing: 'Syncing #161...',
      statusOffline: '#161 Disconnected · Open Thread',
      statusTooltip: 'Open GitHub Issue #161 in your browser to verify live comments',
      loadingTitle: 'Connecting to GitHub #161 to sync real comments...',
      loadingSub: 'Fetching the latest page from elviscjn-cjn/antigravity-context-viewer#161',
      errorTitle: 'Unable to connect to GitHub #161 right now',
      errorSub: 'Click Retry or open GitHub #161 directly in your browser.',
      btnRetry: 'Retry Sync',
      btnOpen161: 'View on #161',
      emptyChannelTitle: 'No real comments in this channel yet',
      emptyChannelSub: 'Switch to All Live or post the first message below.',
      btnShowAll: 'Show All Live',
      emptyPainTitle: 'No pain-point threads matched yet',
      emptyPainSub: 'Real pain & quota comments from #161 appear here automatically.',
      btnOpenFloor: 'Open Floor',
      floorLinkTitle: 'Open this exact comment on GitHub #161',
      sending: 'Sending...',
      toastPostedReal: 'Published to GitHub #161',
      toastViewFloor: 'View Floor',
      toastBodyTooLong: 'Comment must be 800 characters or fewer.',
      toastPostFailed: 'Failed to post to #161: {msg}',
      toastDraftCopied: 'Formatted draft copied. Opening GitHub #161...',
      authNeededTitle: 'Connect GitHub to post directly to #161',
      authBtnConnect: 'Passwordless GitHub Auth',
      authBtnConnecting: 'Authorizing...',
      authBtnCopyAndOpen: 'Copy Draft & Open #161',
      authCodeHint: 'Code {code} (copied) · Complete sign-in in browser, auto-posting next...',
      authBtnCopyCode: 'Copy Code',
      authBtnCancel: 'Cancel',
      authSuccessAutoPost: 'GitHub connected (@{login}). Publishing your draft to #161...',
      authSuccessOnly: 'GitHub connected (@{login}). Ready to post directly.',
      authFailed: 'GitHub authorization failed or cancelled.',
      authConnectedTag: '@{login}',
      authConnectMini: 'Connect GitHub',
      reactionsTitle: '{count} GitHub reactions on this comment'
    }),
    'zh-cn': Object.freeze({
      statusSynced: '#161 \u5df2\u8fde\u901a \u00b7 \u5171 {total} \u697c \u00b7 {time}\u540c\u6b65',
      statusSyncing: '\u6b63\u5728\u540c\u6b65 #161...',
      statusOffline: '#161 \u6682\u672a\u8fde\u901a \u00b7 \u524d\u5f80\u67e5\u770b',
      statusTooltip: '\u70b9\u51fb\u76f4\u8fbe GitHub Issue #161 \u539f\u5e16\u6838\u5bf9\u5b9e\u65f6\u7559\u8a00',
      loadingTitle: '\u6b63\u5728\u8fde\u63a5 GitHub #161 \u540c\u6b65\u771f\u5b9e\u7559\u8a00...',
      loadingSub: '\u6b63\u5728\u62c9\u53d6 elviscjn-cjn/antigravity-context-viewer#161 \u6700\u65b0\u4e00\u9875\u697c\u5c42',
      errorTitle: '\u6682\u672a\u8fde\u4e0a GitHub #161\uff0c\u70b9\u51fb\u91cd\u8bd5\u6216\u524d\u5f80 #161 \u67e5\u770b',
      errorSub: '\u7f51\u7edc\u6ce2\u52a8\u6216\u533f\u540d\u9650\u6d41\u65f6\u53ef\u91cd\u8bd5\uff0c\u6216\u514d\u5bc6\u8fde\u63a5 GitHub \u4eab\u9ad8\u914d\u989d\u3002',
      btnRetry: '\u70b9\u51fb\u91cd\u8bd5',
      btnOpen161: '\u524d\u5f80 #161 \u67e5\u770b',
      emptyChannelTitle: '\u8be5\u9891\u9053\u6682\u65e0\u771f\u5b9e\u7559\u8a00',
      emptyChannelSub: '\u53ef\u5207\u56de\u300c\u5168\u90e8\u5b9e\u65f6\u300d\u6216\u5728\u4e0b\u65b9\u76f4\u53d1\u7b2c\u4e00\u6761\u8ba8\u8bba\u3002',
      btnShowAll: '\u67e5\u770b\u5168\u90e8\u5b9e\u65f6',
      emptyPainTitle: '\u6682\u65e0\u5339\u914d\u7684\u771f\u5b9e\u75db\u70b9\u697c\u5c42',
      emptyPainSub: '#161 \u4e2d\u7684\u5ba2\u6237\u7aef\u75db\u70b9\u4e0e\u989d\u5ea6\u771f\u5b9e\u8bc4\u8bba\u4f1a\u81ea\u52a8\u6c47\u805a\u5230\u8fd9\u91cc\u3002',
      btnOpenFloor: '\u76f4\u8fbe\u697c\u5c42',
      floorLinkTitle: '\u70b9\u51fb\u5728\u6d4f\u89c8\u5668\u6253\u5f00 GitHub #161 \u5bf9\u5e94\u539f\u697c\u5c42',
      sending: '\u53d1\u9001\u4e2d...',
      toastPostedReal: '\u5df2\u771f\u5b9e\u53d1\u5e03\u81f3 GitHub #161',
      toastViewFloor: '\u70b9\u51fb\u67e5\u770b\u539f\u697c\u5c42',
      toastBodyTooLong: '\u7559\u8a00\u957f\u5ea6\u4e0d\u80fd\u8d85\u8fc7 800 \u5b57\u3002',
      toastPostFailed: '\u53d1\u5e03\u5230 #161 \u5931\u8d25\uff1a{msg}',
      toastDraftCopied: '\u5df2\u590d\u5236\u8349\u7a3f\uff0c\u6b63\u5728\u6253\u5f00 GitHub #161...',
      authNeededTitle: '\u9700\u8981\u8fde\u63a5 GitHub \u8d26\u53f7\u624d\u80fd\u76f4\u53d1\u81f3 #161',
      authBtnConnect: '\u514d\u5bc6\u8fde\u63a5 GitHub \u76f4\u53d1',
      authBtnConnecting: '\u6388\u6743\u4e2d...',
      authBtnCopyAndOpen: '\u590d\u5236\u8349\u7a3f\u53bb #161 \u56de\u5e16',
      authCodeHint: '\u9a8c\u8bc1\u7801 {code}\uff08\u5df2\u590d\u5236\uff09\u00b7 \u5728\u6d4f\u89c8\u5668\u786e\u8ba4\u540e\u5c06\u81ea\u52a8\u53d1\u51fa',
      authBtnCopyCode: '\u590d\u5236\u9a8c\u8bc1\u7801',
      authBtnCancel: '\u53d6\u6d88',
      authSuccessAutoPost: '\u5df2\u8fde\u63a5 @{login}\uff0c\u6b63\u5728\u81ea\u52a8\u53d1\u5e03\u5230 #161...',
      authSuccessOnly: '\u5df2\u8fde\u63a5 GitHub @{login}\uff0c\u73b0\u5728\u53ef\u76f4\u53d1 #161\u3002',
      authFailed: 'GitHub \u6388\u6743\u672a\u5b8c\u6210\u6216\u5df2\u53d6\u6d88\u3002',
      authConnectedTag: '@{login}',
      authConnectMini: '\u8fde\u63a5 GitHub',
      reactionsTitle: 'GitHub \u539f\u697c\u5c42\u771f\u5b9e\u5171\u9e23\u6570\uff1a{count}'
    }),
    'zh-tw': Object.freeze({
      statusSynced: '#161 \u5df2\u9023\u901a \u00b7 \u5171 {total} \u6a13 \u00b7 {time}\u540c\u6b65',
      statusSyncing: '\u6b63\u5728\u540c\u6b65 #161...',
      statusOffline: '#161 \u66ab\u672a\u9023\u901a \u00b7 \u524d\u5f80\u67e5\u770b',
      statusTooltip: '\u9ede\u64ca\u76f4\u9054 GitHub Issue #161 \u539f\u5e16\u6838\u5c0d\u5373\u6642\u7559\u8a00',
      loadingTitle: '\u6b63\u5728\u9023\u63a5 GitHub #161 \u540c\u6b65\u771f\u5be6\u7559\u8a00...',
      loadingSub: '\u6b63\u5728\u62c9\u53d6 elviscjn-cjn/antigravity-context-viewer#161 \u6700\u65b0\u4e00\u9801\u6a13\u5c64',
      errorTitle: '\u66ab\u672a\u9023\u4e0a GitHub #161\uff0c\u9ede\u64ca\u91cd\u8a66\u6216\u524d\u5f80 #161 \u67e5\u770b',
      errorSub: '\u7db2\u8def\u6ce2\u52d5\u6216\u533f\u540d\u9650\u6d41\u6642\u53ef\u91cd\u8a66\uff0c\u6216\u514d\u5bc6\u9023\u63a5 GitHub \u4eab\u9ad8\u914d\u984d\u3002',
      btnRetry: '\u9ede\u64ca\u91cd\u8a66',
      btnOpen161: '\u524d\u5f80 #161 \u67e5\u770b',
      emptyChannelTitle: '\u8a72\u983b\u9053\u66ab\u7121\u771f\u5be6\u7559\u8a00',
      emptyChannelSub: '\u53ef\u5207\u56de\u300c\u5168\u90e8\u5373\u6642\u300d\u6216\u5728\u4e0b\u65b9\u76f4\u767c\u7b2c\u4e00\u5247\u8a0e\u8ad6\u3002',
      btnShowAll: '\u67e5\u770b\u5168\u90e8\u5373\u6642',
      emptyPainTitle: '\u66ab\u7121\u5339\u914d\u7684\u771f\u5be6\u75db\u9ede\u6a13\u5c64',
      emptyPainSub: '#161 \u4e2d\u7684\u5ba2\u6236\u7aef\u75db\u9ede\u8207\u984d\u5ea6\u771f\u5be6\u8a55\u8ad6\u6703\u81ea\u52d5\u532f\u805a\u5230\u9019\u88e1\u3002',
      btnOpenFloor: '\u76f4\u9054\u6a13\u5c64',
      floorLinkTitle: '\u9ede\u64ca\u5728\u700f\u89bd\u5668\u958b\u555f GitHub #161 \u5c0d\u61c9\u539f\u6a13\u5c64',
      sending: '\u50b3\u9001\u4e2d...',
      toastPostedReal: '\u5df2\u771f\u5be6\u767c\u5e03\u81f3 GitHub #161',
      toastViewFloor: '\u9ede\u64ca\u67e5\u770b\u539f\u6a13\u5c64',
      toastBodyTooLong: '\u7559\u8a00\u9577\u5ea6\u4e0d\u80fd\u8d85\u904e 800 \u5b57\u3002',
      toastPostFailed: '\u767c\u5e03\u5230 #161 \u5931\u6557\uff1a{msg}',
      toastDraftCopied: '\u5df2\u8907\u88fd\u8349\u7a3f\uff0c\u6b63\u5728\u958b\u555f GitHub #161...',
      authNeededTitle: '\u9700\u8981\u9023\u63a5 GitHub \u5e33\u865f\u624d\u80fd\u76f4\u767c\u81f3 #161',
      authBtnConnect: '\u514d\u5bc6\u9023\u63a5 GitHub \u76f4\u767c',
      authBtnConnecting: '\u6388\u6b0a\u4e2d...',
      authBtnCopyAndOpen: '\u8907\u88fd\u8349\u7a3f\u53bb #161 \u56de\u5e16',
      authCodeHint: '\u9a57\u8b49\u78bc {code}\uff08\u5df2\u8907\u88fd\uff09\u00b7 \u5728\u700f\u89bd\u5668\u78ba\u8a8d\u5f8c\u5c07\u81ea\u52d5\u767c\u51fa',
      authBtnCopyCode: '\u8907\u88fd\u9a57\u8b49\u78bc',
      authBtnCancel: '\u53d6\u6d88',
      authSuccessAutoPost: '\u5df2\u9023\u63a5 @{login}\uff0c\u6b63\u5728\u81ea\u52d5\u767c\u5e03\u5230 #161...',
      authSuccessOnly: '\u5df2\u9023\u63a5 GitHub @{login}\uff0c\u73fe\u5728\u53ef\u76f4\u767c #161\u3002',
      authFailed: 'GitHub \u6388\u6b0a\u672a\u5b8c\u6210\u6216\u5df2\u53d6\u6d88\u3002',
      authConnectedTag: '@{login}',
      authConnectMini: '\u9023\u63a5 GitHub',
      reactionsTitle: 'GitHub \u539f\u6a13\u5c64\u771f\u5be6\u5171\u9cf4\u6578\uff1a{count}'
    })
  });

  function formatParams(str, params) {
    if (!params || typeof params !== 'object') return String(str || '');
    return String(str || '').replace(/\{(\w+)\}/g, (_, k) => (
      params[k] !== undefined && params[k] !== null ? String(params[k]) : `{${k}}`
    ));
  }

  function resolveExtraLocaleKey(rawLang) {
    const low = String(rawLang || '').trim().toLowerCase().replace(/_/g, '-');
    if (Object.prototype.hasOwnProperty.call(EXTRA_I18N, low)) return low;
    if (low.startsWith('zh-tw') || low.startsWith('zh-hk') || low.startsWith('zh-mo') || low.startsWith('zh-hant')) {
      return 'zh-tw';
    }
    if (low.startsWith('zh')) return 'zh-cn';
    return 'en';
  }

  function sanitizePlainText(input, maxLen = MAX_BODY_LEN) {
    let text = String(input == null ? '' : input);
    text = text.replace(/<!--[\s\S]*?-->/g, ' ');
    text = text.replace(/<\s*(script|style|iframe|object|embed|svg|math)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, ' ');
    text = text.replace(/<img\b[^>]*>/gi, '[img]');
    text = text.replace(/<\/?[a-zA-Z!][^>]*>/g, ' ');
    // 清除冗余大段引用行与尾部自动环境签名，保持社区讨论流紧凑可读
    const lines = text.split(/\r?\n/);
    const keptLines = [];
    let quoteLines = 0;
    for (const rawLine of lines) {
      const trimmed = rawLine.trim();
      if (!trimmed) continue;
      if (/^---+$/.test(trimmed)) continue;
      if (/^_Environment:\s*v/i.test(trimmed)) continue;
      if (trimmed.startsWith('>')) {
        quoteLines += 1;
        if (quoteLines <= 1 && trimmed.length <= 120) {
          keptLines.push(trimmed.replace(/^>+\s*/, ''));
        }
        continue;
      }
      keptLines.push(trimmed);
    }
    text = keptLines.join(' ');
    text = text.replace(/!\[([^\]]*)\]\(([^)]*)\)/g, (_, alt) => (alt ? `[img:${alt}]` : '[img]'));
    text = text.replace(/\[([^\]]+)\]\(([^)]*)\)/g, '$1');
    text = text.replace(/```[\s\S]*?```/g, ' [code] ');
    text = text.replace(/\*\*([^*]+)\*\*/g, '$1');
    text = text.replace(/__([^_]+)__/g, '$1');
    text = text.replace(/\b(?:javascript|vbscript|data)\s*:/gi, '');
    text = text.replace(/\bon[a-z]+\s*=/gi, '');
    text = text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
    text = text.replace(/\s+/g, ' ').trim();
    if (text.length > maxLen) {
      text = `${text.slice(0, Math.max(1, maxLen - 1)).trimEnd()}...`;
    }
    return text;
  }

  function classifyChannel(text) {
    const low = String(text || '').toLowerCase();
    if (/(?:bug|freeze|hang|crash|scroll|jump|flicker|disconnect|timeout|error|lag|stuck|\u75db\u70b9|\u75db\u9ede|\u5361\u987f|\u5361\u9813|\u6389\u7ebf|\u95ea\u65ad|\u5047\u6b7b|\u6eda\u52a8|\u56de\u8df3|\u95ea\u70c1|\u62a5\u9519|\u95ee\u9898)/.test(low)) {
      return 'pain';
    }
    if (/(?:quota|5h|7d|429|neon|carbon|helium|cache|tok\/s|rate|retry|token|\u989d\u5ea6|\u984d\u5ea6|\u6263\u989d|\u7f13\u5b58|\u547d\u4e2d|\u6389\u901f|\u6a21\u578b)/.test(low)) {
      return 'quota';
    }
    if (/(?:account|oauth|ultra|pro|colab|billing|switch|threshold|login|\u8d26\u53f7|\u5e33\u865f|\u5207\u53f7|\u8ba2\u9605|\u98ce\u63a7|\u767b\u5f55)/.test(low)) {
      return 'account';
    }
    if (/(?:plugin|skill|mcp|prompt|sidebar|compact|v1\.1|widget|asar|sidecar|installer|\u63d2\u4ef6|\u5916\u639b|\u63d0\u793a\u8bcd|\u7cbe\u7b80|\u4fa7\u680f|\u811a\u672c|\u89c4\u5219|\u5b89\u88c5)/.test(low)) {
      return 'plugin';
    }
    return 'aihot';
  }

  /**
   * 解析评论中的频道前缀（如 **[客户端痛点]**），返回归属频道与剥离前缀后的可读纯文本。
   */
  function parseChannelAndCleanBody(rawBody) {
    const rawStr = String(rawBody == null ? '' : rawBody).trim();
    let explicitChannel = null;
    let bodyWithoutTag = rawStr;
    for (const rule of CHANNEL_TAG_PATTERNS) {
      if (rule.re.test(bodyWithoutTag)) {
        explicitChannel = rule.channel;
        bodyWithoutTag = bodyWithoutTag.replace(rule.re, '').trim();
        break;
      }
    }
    const cleanBody = sanitizePlainText(bodyWithoutTag, MAX_BODY_LEN) || sanitizePlainText(rawStr, MAX_BODY_LEN);
    const channel = explicitChannel || classifyChannel(cleanBody);
    return { channel, body: cleanBody };
  }

  function hashStr(str) {
    let h = 2166136261;
    const s = String(str || '');
    for (let i = 0; i < s.length; i += 1) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function getAvatarInfo(author) {
    const clean = String(author || 'ag').replace(/[^a-zA-Z0-9_-]/g, '') || 'ag';
    const swatch = AVATAR_SWATCHES[hashStr(clean) % AVATAR_SWATCHES.length];
    return { ...swatch, initials: clean.slice(0, 2).toUpperCase() };
  }

  function buildLocalEnvLabel(version, navObj) {
    const ver = String(version || '1.1.2').replace(/^v/i, '').replace(/[^0-9A-Za-z._-]/g, '').slice(0, 20) || '1.1.2';
    const rawPlat = String(navObj?.userAgentData?.platform || navObj?.platform || '').toLowerCase();
    let osTag = 'Desktop';
    if (rawPlat.includes('win')) osTag = 'Win';
    else if (rawPlat.includes('mac') || rawPlat.includes('darwin')) osTag = 'macOS';
    else if (rawPlat.includes('linux')) osTag = 'Linux';
    return `${osTag} · v${ver}`;
  }

  function parseCssLuminance(colorStr) {
    try {
      const raw = String(colorStr || '').trim();
      if (!raw) return null;
      let r = null;
      let g = null;
      let b = null;
      const hex = raw.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
      if (hex) {
        const full = hex[1].length === 3 ? hex[1].split('').map((c) => c + c).join('') : hex[1];
        const num = parseInt(full, 16);
        r = (num >> 16) & 255;
        g = (num >> 8) & 255;
        b = num & 255;
      } else {
        const rgb = raw.match(/rgba?\(\s*([0-9.]+)[,\s]+([0-9.]+)[,\s]+([0-9.]+)/i);
        if (!rgb) return null;
        r = Number(rgb[1]);
        g = Number(rgb[2]);
        b = Number(rgb[3]);
      }
      const toLin = (v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
    } catch {
      return null;
    }
  }

  function normalizeRealComment(raw, fallbackFloor = null) {
    if (!raw || typeof raw !== 'object') return null;
    const commentId = Number(raw.commentId ?? raw.id) || 0;
    const idStr = typeof raw.id === 'string' && raw.id.startsWith('gh-')
      ? raw.id
      : (commentId > 0 ? `gh-${commentId}` : '');
    if (!idStr) return null;
    const authorRaw = typeof raw.author === 'string' && raw.author.trim()
      ? raw.author.trim()
      : (typeof raw.user?.login === 'string' ? raw.user.login.trim() : '');
    const author = authorRaw.replace(/[^\w.-]/g, '').slice(0, 64) || 'github_user';
    const rawBody = typeof raw.body === 'string' ? raw.body : '';
    const parsed = parseChannelAndCleanBody(rawBody);
    if (!parsed.body) return null;
    const createdMs = Number.isFinite(Number(raw.createdMs))
      ? Number(raw.createdMs)
      : (Number.isFinite(Date.parse(raw.createdAt || raw.created_at)) ? Date.parse(raw.createdAt || raw.created_at) : Date.now());
    const avatarRaw = String(raw.avatarUrl || raw.user?.avatar_url || '').trim();
    const avatarUrl = SAFE_AVATAR_RE.test(avatarRaw) ? avatarRaw : '';
    const assoc = String(raw.authorAssociation || raw.author_association || 'NONE').trim().toUpperCase();
    const isOwner = assoc === 'OWNER' || author.toLowerCase() === 'elviscjn-cjn';
    const rawHtmlUrl = String(raw.htmlUrl || raw.html_url || raw.url || '').trim();
    const htmlUrl = SAFE_URL_RE.test(rawHtmlUrl)
      ? rawHtmlUrl
      : (commentId > 0 ? `${ISSUE_URL}#issuecomment-${commentId}` : ISSUE_URL);
    const reactionsCount = Number.isFinite(Number(raw.reactionsCount))
      ? Math.max(0, Number(raw.reactionsCount))
      : (Number.isFinite(Number(raw.reactions?.total_count))
        ? Math.max(0, Number(raw.reactions.total_count))
        : (Number(raw.reactions?.['+1'] || 0) + Number(raw.reactions?.heart || 0) + Number(raw.reactions?.hooray || 0) + Number(raw.reactions?.rocket || 0)));
    const floor = Number.isInteger(Number(raw.floor)) && Number(raw.floor) > 0
      ? Number(raw.floor)
      : (Number.isInteger(fallbackFloor) && fallbackFloor > 0 ? fallbackFloor : null);
    return {
      id: idStr,
      commentId: commentId || Number(idStr.replace(/^gh-/, '')) || 0,
      floor,
      author,
      avatarUrl,
      authorAssociation: assoc,
      isAuthor: isOwner,
      channel: parsed.channel,
      createdMs,
      createdAt: raw.createdAt || raw.created_at || new Date(createdMs).toISOString(),
      body: parsed.body,
      rawBody: rawBody.slice(0, 1200),
      htmlUrl,
      reactionsCount,
      isFresh: Boolean(raw.isFresh)
    };
  }

  /* === 1.45px 单色线性 SVG 图标集（不含任何彩色 Emoji） === */
  function createSvg(doc, kind, size = 13, extraClass = '') {
    const ns = 'http://www.w3.org/2000/svg';
    const mk = (tag) => (typeof doc.createElementNS === 'function' ? doc.createElementNS(ns, tag) : doc.createElement(tag));
    const svg = mk('svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('class', extraClass ? `ag-cl-ico ${extraClass}` : 'ag-cl-ico');

    if (kind === 'x') {
      svg.setAttribute('fill', 'currentColor');
      const p = mk('path');
      p.setAttribute('d', 'M12.6 1.5h2.2l-4.8 5.5 5.6 7.5h-4.4L7.7 10l-3.9 4.5H1.6l5.1-5.9L1.3 1.5h4.5l3.1 4.1 3.7-4.1zm-.8 11.7h1.2L5.1 2.7H3.8l8 10.5z');
      svg.appendChild(p);
      return svg;
    }

    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.45');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');

    const paths = {
      bubbles: [
        'M2.2 4.3a1.8 1.8 0 0 1 1.8-1.8h5.7a1.8 1.8 0 0 1 1.8 1.8v3.7a1.8 1.8 0 0 1-1.8 1.8H6.1l-2.3 1.9V9.8H4a1.8 1.8 0 0 1-1.8-1.8V4.3z',
        'M11.6 6.3h.6a1.7 1.7 0 0 1 1.7 1.7v3.2a1.7 1.7 0 0 1-1.7 1.7h-.4v1.6l-1.9-1.6H7.4a1.6 1.6 0 0 1-1.5-1.1'
      ],
      layers: ['M8 2.2 13.8 5.4 8 8.6 2.2 5.4 8 2.2z', 'M2.2 8.4 8 11.6l5.8-3.2', 'M2.2 11.2 8 14.4l5.8-3.2'],
      alert: ['M8 2.1 14 12.8a1 1 0 0 1-.86 1.5H2.86A1 1 0 0 1 2 12.8L8 2.1z', 'M8 6.2v3.3', 'M8 11.7h.01'],
      bolt: ['M9.1 1.7 3.6 8.8h4.2l-.9 5.5 5.5-7.1H8.2l.9-5.5z'],
      key: ['M5.8 9.2a3.3 3.3 0 1 1 2.8-5.1l5.2 5.2v2.4h-2.2v-1.6H9.9v-1.6L8.2 7.8'],
      puzzle: ['M6.3 2.5h3.4v1.7a1.3 1.3 0 1 0 0 2.6v1.7H13v3.4h-1.7a1.3 1.3 0 1 0-2.6 0H6.3V9.5H4.6a1.3 1.3 0 1 1 0-2.6h1.7V2.5z'],
      spark: ['M8 1.8 9.5 6.5 14.2 8 9.5 9.5 8 14.2 6.5 9.5 1.8 8 6.5 6.5 8 1.8z'],
      flame: ['M8.7 1.8c.2 2-1.1 3.2-1.1 4.6 0 .9.6 1.5 1.4 1.5 1 0 1.7-.9 1.7-2.2 1.7 1.3 2.7 3 2.7 5a5.4 5.4 0 1 1-10.8 0c0-2.4 1.4-4.5 3.5-5.9-.1 1 .4 1.8 1.1 2.1-.2-1.6.2-3.7 1.5-5.1z'],
      chevronUp: ['M4.2 9.8 8 6l3.8 3.8'],
      chevronDown: ['M4.2 6.2 8 10l3.8-3.8'],
      pause: ['M5.6 3.6v8.8', 'M10.4 3.6v8.8'],
      play: ['M5.2 3.6 12.2 8l-7 4.4z'],
      send: ['M14 2 7 9', 'M14 2l-4 12-3-5-5-3 12-4z'],
      reply: ['M6.2 4.2 2.5 7.8l3.7 3.6', 'M3 7.8h6.4a4 4 0 0 1 4 4v.4'],
      ticket: ['M2.4 4.2h11.2v2.4a1.4 1.4 0 0 0 0 2.8v2.4H2.4V9.4a1.4 1.4 0 0 0 0-2.8V4.2z', 'M6.2 4.4v7.2'],
      check: ['M3.3 8.4 6.5 11.6 12.8 4.8'],
      radar: ['M8 2.2a5.8 5.8 0 1 0 5.8 5.8', 'M8 5a3 3 0 1 0 3 3', 'M8 8 12.2 3.8'],
      refresh: ['M13.5 8a5.5 5.5 0 1 1-1.3-3.6', 'M13.5 2.5v2.7h-2.7'],
      detach: ['M6.2 2.5h7.3v7.3', 'M9.8 2.5H4a1.5 1.5 0 0 0-1.5 1.5v8A1.5 1.5 0 0 0 4 13.5h8a1.5 1.5 0 0 0 1.5-1.5V6.2', 'M7.5 8.5 13.4 2.6'],
      expandFull: ['M9.8 2.5h3.7v3.7', 'M6.2 13.5H2.5V9.8', 'M13.5 2.5 9.1 6.9', 'M2.5 13.5 6.9 9.1'],
      back: ['M10.2 3.8 5.8 8l4.4 4.2'],
      issue: ['M8 2.1a5.9 5.9 0 1 0 0 11.8 5.9 5.9 0 0 0 0-11.8z', 'M8 7.8v.4'],
      pr: ['M4.5 5.3v5.4', 'M9.5 4.2h.8a1.2 1.2 0 0 1 1.2 1.2v5.3', 'M10.4 2.8 9 4.2l1.4 1.4', 'M4.5 2.5a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6z', 'M4.5 10.9a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6z', 'M11.5 10.9a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6z'],
      close: ['M4.2 4.2l7.6 7.6', 'M11.8 4.2l-7.6 7.6'],
      external: ['M9.4 2.5h4.1v4.1', 'M13.4 2.6 7.8 8.2', 'M11.5 8.6v3.4a1.5 1.5 0 0 1-1.5 1.5H4a1.5 1.5 0 0 1-1.5-1.5V6a1.5 1.5 0 0 1 1.5-1.5h3.4'],
      link: ['M6.8 9.2 9.2 6.8', 'M5.2 11.8a2.7 2.7 0 0 1 0-3.8l1.6-1.6a2.7 2.7 0 0 1 3.8 0', 'M10.8 4.2a2.7 2.7 0 0 1 0 3.8l-1.6 1.6a2.7 2.7 0 0 1-3.8 0']
    };

    const list = paths[kind] || paths.spark;
    for (const d of list) {
      const p = mk('path');
      p.setAttribute('d', d);
      svg.appendChild(p);
    }
    return svg;
  }

  const COMMUNITY_LOUNGE_CSS = `
    /* === 独立全屏页打开时干净接管宿主顶栏（隐藏旧会话标题栏残留） === */
    html[data-ag-community-fullpage="true"] [class*="@container/titlebar"],
    html[data-ag-community-fullpage="true"] [data-testid="pane-titlebar-toolbar"] {
      visibility: hidden !important;
      opacity: 0 !important;
      pointer-events: none !important;
    }

    /* === 左侧主导航列同级按钮 #ag-sidebar-community-btn（对齐原生导航与 #471 无延迟主题同步） === */
    #${SIDEBAR_COMMUNITY_BTN_ID} {
      display: flex !important;
      flex-direction: row !important;
      align-items: center !important;
      justify-content: flex-start !important;
      width: 100% !important;
      min-width: 0 !important;
      box-sizing: border-box !important;
      border: none !important;
      text-align: left !important;
      cursor: pointer !important;
      outline: none !important;
      background: transparent !important;
      color: var(--ag-cl-nav-inactive-color, var(--secondary-foreground, var(--foreground, #3f3f46))) !important;
      gap: var(--ag-cl-nav-gap, 8px) !important;
      opacity: 1 !important;
      transition: none !important;
      user-select: none !important;
      -webkit-app-region: no-drag !important;
      app-region: no-drag !important;
    }
    #${SIDEBAR_COMMUNITY_BTN_ID}[data-ag-cl-theme="light"] {
      --ag-cl-nav-fallback-inactive: #3f3f46;
      --ag-cl-nav-fallback-active: #0a0a0c;
      --ag-cl-nav-fallback-active-bg: rgba(10, 10, 12, 0.08);
      --ag-cl-nav-fallback-hover-bg: rgba(10, 10, 12, 0.045);
    }
    #${SIDEBAR_COMMUNITY_BTN_ID}[data-ag-cl-theme="dark"] {
      --ag-cl-nav-fallback-inactive: #a1a1aa;
      --ag-cl-nav-fallback-active: #f4f4f5;
      --ag-cl-nav-fallback-active-bg: rgba(255, 255, 255, 0.09);
      --ag-cl-nav-fallback-hover-bg: rgba(255, 255, 255, 0.055);
    }
    #${SIDEBAR_COMMUNITY_BTN_ID}:hover {
      background: var(--ag-cl-nav-hover-bg, var(--sidebar-muted, var(--ag-cl-nav-fallback-hover-bg, rgba(128, 128, 128, 0.10)))) !important;
      color: var(--ag-cl-nav-active-color, var(--foreground, var(--ag-cl-nav-fallback-active, inherit))) !important;
    }
    #${SIDEBAR_COMMUNITY_BTN_ID}:focus-visible {
      outline: 1px solid var(--ag-cl-nav-active-color, rgba(128, 128, 128, 0.45)) !important;
      outline-offset: -1px !important;
    }
    #${SIDEBAR_COMMUNITY_BTN_ID}[data-active="true"],
    #${SIDEBAR_COMMUNITY_BTN_ID}[aria-current="page"] {
      background: var(--ag-cl-nav-active-bg, var(--sidebar-secondary, var(--secondary, var(--ag-cl-nav-fallback-active-bg, rgba(128, 128, 128, 0.16))))) !important;
      color: var(--ag-cl-nav-active-color, var(--foreground, var(--ag-cl-nav-fallback-active, inherit))) !important;
      opacity: 1 !important;
    }
    #${SIDEBAR_COMMUNITY_BTN_ID} .ag-sidebar-community-icon-wrap {
      display: inline-flex !important;
      align-items: center !important;
      justify-content: center !important;
      flex: 0 0 auto !important;
      margin: 0 !important;
      padding: 0 !important;
      pointer-events: none !important;
    }
    #${SIDEBAR_COMMUNITY_BTN_ID} .ag-sidebar-community-icon {
      display: block !important;
      flex: 0 0 auto !important;
      margin: 0 !important;
      pointer-events: none !important;
    }
    #${SIDEBAR_COMMUNITY_BTN_ID} .ag-sidebar-community-label {
      flex: 0 1 auto !important;
      min-width: 0 !important;
      margin: 0 !important;
      padding: 0 !important;
      text-align: left !important;
      overflow: hidden !important;
      text-overflow: ellipsis !important;
      white-space: nowrap !important;
      pointer-events: none !important;
      font: inherit !important;
      line-height: inherit !important;
      letter-spacing: inherit !important;
      color: inherit !important;
    }
    [data-ag-community-active="true"] [data-ag-cl-muted="true"] {
      background: transparent !important;
      background-color: transparent !important;
      box-shadow: none !important;
    }

    /* === 深浅双主题实色分层变量（无毛玻璃） === */
    .ag-cl-scope[data-ag-theme="dark"],
    .ag-cl-scope {
      --cl-bg: #13151b;
      --cl-bg-card: #181b22;
      --cl-bg-elev: #1d2028;
      --cl-hover: rgba(255, 255, 255, 0.075);
      --cl-header: #181b22;
      --cl-card: #181b22;
      --cl-surface: #1d2028;
      --cl-surface-2: #232732;
      --cl-surface-hover: #2b303e;
      --cl-inset: #111318;
      --cl-border: rgba(255, 255, 255, 0.105);
      --cl-border-strong: rgba(255, 255, 255, 0.22);
      --cl-divider: rgba(255, 255, 255, 0.075);
      --cl-fg: #f1f3f8;
      --cl-fg-2: #c2c9d8;
      --cl-fg-muted: #8a92a6;
      --cl-blue: #5f8de8;
      --cl-blue-fg: #90b3f7;
      --cl-blue-bg: rgba(95, 141, 232, 0.14);
      --cl-blue-border: rgba(95, 141, 232, 0.36);
      --cl-emerald: #34d399;
      --cl-emerald-fg: #4ade80;
      --cl-emerald-bg: rgba(52, 211, 153, 0.13);
      --cl-emerald-border: rgba(52, 211, 153, 0.34);
      --cl-amber: #f59e0b;
      --cl-amber-fg: #fbbf24;
      --cl-amber-bg: rgba(245, 158, 11, 0.14);
      --cl-amber-border: rgba(245, 158, 11, 0.36);
      --cl-rose: #f43f5e;
      --cl-rose-fg: #fb7185;
      --cl-rose-bg: rgba(244, 63, 94, 0.13);
      --cl-rose-border: rgba(244, 63, 94, 0.34);
      --cl-violet: #9d86e8;
      --cl-violet-fg: #c2b2f7;
      --cl-violet-bg: rgba(157, 134, 232, 0.14);
      --cl-violet-border: rgba(157, 134, 232, 0.34);
      --cl-teal: #2dd4bf;
      --cl-teal-fg: #5eead4;
      --cl-teal-bg: rgba(45, 212, 191, 0.13);
      --cl-teal-border: rgba(45, 212, 191, 0.34);
      --cl-owner-bg: rgba(234, 179, 8, 0.16);
      --cl-owner-border: rgba(234, 179, 8, 0.44);
      --cl-owner-fg: #facc15;
      --cl-seg-bg: #111318;
      --cl-seg-thumb: #292e3b;
      --cl-seg-thumb-border: rgba(255, 255, 255, 0.16);
      --cl-x-btn-bg: #20242e;
      --cl-x-btn-fg: #cbd3e2;
      --cl-x-btn-border: rgba(255, 255, 255, 0.13);
      --cl-x-btn-hover-bg: #2c3240;
      --cl-x-btn-hover-fg: #ffffff;
      --cl-x-btn-hover-border: rgba(255, 255, 255, 0.28);
      --cl-grid-line: rgba(255, 255, 255, 0.03);
      --cl-shadow-lg: 0 18px 44px rgba(0, 0, 0, 0.46), 0 2px 10px rgba(0, 0, 0, 0.30);
      --cl-shadow-md: 0 10px 26px rgba(0, 0, 0, 0.34);
      --cl-popover-shadow: 0 12px 28px rgba(0, 0, 0, 0.42);
    }
    .ag-cl-scope[data-ag-theme="light"] {
      --cl-bg: #f6f8fb;
      --cl-bg-card: #ffffff;
      --cl-bg-elev: #f3f6fb;
      --cl-hover: rgba(15, 23, 42, 0.065);
      --cl-header: #ffffff;
      --cl-card: #ffffff;
      --cl-surface: #f7f9fc;
      --cl-surface-2: #ffffff;
      --cl-surface-hover: #eaeff7;
      --cl-inset: #eef2f8;
      --cl-border: rgba(15, 23, 42, 0.13);
      --cl-border-strong: rgba(15, 23, 42, 0.26);
      --cl-divider: rgba(15, 23, 42, 0.09);
      --cl-fg: #111622;
      --cl-fg-2: #334057;
      --cl-fg-muted: #536079;
      --cl-blue: #2563eb;
      --cl-blue-fg: #1d4ed8;
      --cl-blue-bg: rgba(37, 99, 235, 0.10);
      --cl-blue-border: rgba(37, 99, 235, 0.30);
      --cl-emerald: #059669;
      --cl-emerald-fg: #047857;
      --cl-emerald-bg: rgba(5, 150, 105, 0.10);
      --cl-emerald-border: rgba(5, 150, 105, 0.30);
      --cl-amber: #d97706;
      --cl-amber-fg: #b45309;
      --cl-amber-bg: rgba(217, 119, 6, 0.11);
      --cl-amber-border: rgba(217, 119, 6, 0.32);
      --cl-rose: #e11d48;
      --cl-rose-fg: #be123c;
      --cl-rose-bg: rgba(225, 29, 72, 0.10);
      --cl-rose-border: rgba(225, 29, 72, 0.30);
      --cl-violet: #6d4ad8;
      --cl-violet-fg: #5b37c6;
      --cl-violet-bg: rgba(109, 74, 216, 0.10);
      --cl-violet-border: rgba(109, 74, 216, 0.30);
      --cl-teal: #0d9488;
      --cl-teal-fg: #0f766e;
      --cl-teal-bg: rgba(13, 148, 136, 0.10);
      --cl-teal-border: rgba(13, 148, 136, 0.30);
      --cl-owner-bg: rgba(202, 138, 4, 0.12);
      --cl-owner-border: rgba(202, 138, 4, 0.36);
      --cl-owner-fg: #a16207;
      --cl-seg-bg: #e8edf5;
      --cl-seg-thumb: #ffffff;
      --cl-seg-thumb-border: rgba(15, 23, 42, 0.16);
      --cl-x-btn-bg: #ffffff;
      --cl-x-btn-fg: #334057;
      --cl-x-btn-border: rgba(15, 23, 42, 0.16);
      --cl-x-btn-hover-bg: #eef2f8;
      --cl-x-btn-hover-fg: #0f172a;
      --cl-x-btn-hover-border: rgba(15, 23, 42, 0.32);
      --cl-grid-line: rgba(15, 23, 42, 0.045);
      --cl-shadow-lg: 0 16px 38px rgba(15, 23, 42, 0.13), 0 2px 8px rgba(15, 23, 42, 0.06);
      --cl-shadow-md: 0 8px 22px rgba(15, 23, 42, 0.10);
      --cl-popover-shadow: 0 12px 28px rgba(15, 23, 42, 0.16);
    }

    /* === 全屏独立页容器 #ag-community-lounge-page === */
    #${COMMUNITY_FULLPAGE_ID} {
      position: fixed !important;
      z-index: ${FULLPAGE_Z_INDEX} !important;
      display: flex !important;
      flex-direction: column !important;
      box-sizing: border-box !important;
      overflow: hidden !important;
      background: var(--cl-bg) !important;
      color: var(--cl-fg) !important;
      font-family: var(--ag-host-font-family, "Google Sans Flex", "Segoe UI", "PingFang SC", "Microsoft YaHei UI", system-ui, -apple-system, sans-serif) !important;
      font-size: 12.5px;
      line-height: 1.42;
      font-variant-numeric: tabular-nums;
      -webkit-app-region: no-drag !important;
      app-region: no-drag !important;
    }
    #${COMMUNITY_FULLPAGE_ID}[hidden] {
      display: none !important;
    }
    #${COMMUNITY_FULLPAGE_ID}:not([hidden]) *,
    #${COMMUNITY_FLOATING_CARD_ID}:not([hidden]),
    #${COMMUNITY_FLOATING_CARD_ID}:not([hidden]) * {
      box-sizing: border-box;
      -webkit-app-region: no-drag !important;
      app-region: no-drag !important;
    }

    .ag-cl-ico {
      display: inline-block;
      flex-shrink: 0;
      vertical-align: middle;
    }

    .ag-cl-live-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: var(--cl-emerald);
      flex-shrink: 0;
      position: relative;
      display: inline-block;
    }
    .ag-cl-live-dot::after {
      content: "";
      position: absolute;
      inset: -3px;
      border-radius: 50%;
      border: 1.5px solid var(--cl-emerald);
      opacity: 0.72;
      animation: ag-cl-pulse 2.2s cubic-bezier(0.22, 1, 0.36, 1) infinite;
    }
    @keyframes ag-cl-pulse {
      0% { transform: scale3d(0.72, 0.72, 1); opacity: 0.75; }
      75% { transform: scale3d(1.75, 1.75, 1); opacity: 0; }
      100% { transform: scale3d(1.75, 1.75, 1); opacity: 0; }
    }
    @keyframes ag-cl-spin {
      0% { transform: rotate(0deg); }
      100% { transform: rotate(360deg); }
    }

    /* 独立页顶栏 */
    .ag-cl-page-head {
      position: relative;
      z-index: 30;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      min-height: 48px;
      padding: 8px 16px;
      background: var(--cl-header);
      border-bottom: 1px solid var(--cl-border);
      flex-shrink: 0;
      flex-wrap: wrap;
    }
    .ag-cl-page-head-left {
      display: inline-flex;
      align-items: center;
      gap: 9px;
      min-width: 0;
      flex-wrap: wrap;
    }
    .ag-cl-page-title {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      font-size: 14.5px;
      font-weight: 600;
      color: var(--cl-fg);
      white-space: nowrap;
    }
    .ag-cl-page-actions {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      flex-wrap: wrap;
      flex-shrink: 0;
    }

    /* 顶栏低调清晰的 #161 实时连通状态指示器（点击可直达原帖核对） */
    .ag-cl-sync-pill {
      appearance: none;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 24px;
      padding: 0 9px;
      border-radius: 999px;
      border: 1px solid var(--cl-border);
      background: var(--cl-bg-elev);
      color: var(--cl-fg-2);
      font-family: inherit;
      font-size: 11px;
      font-weight: 500;
      white-space: nowrap;
      cursor: pointer;
      outline: none !important;
      box-shadow: none !important;
      transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease;
    }
    .ag-cl-sync-pill:hover {
      background: var(--cl-surface-hover);
      border-color: var(--cl-border-strong);
      color: var(--cl-fg);
    }
    .ag-cl-sync-pill:focus-visible {
      border-color: var(--cl-border-strong) !important;
    }
    .ag-cl-sync-dot {
      width: 6.5px;
      height: 6.5px;
      border-radius: 50%;
      flex-shrink: 0;
      display: inline-block;
      background: var(--cl-fg-muted);
    }
    .ag-cl-sync-pill.is-online .ag-cl-sync-dot {
      background: var(--cl-emerald);
    }
    .ag-cl-sync-pill.is-offline .ag-cl-sync-dot {
      background: var(--cl-amber);
    }
    .ag-cl-sync-pill.is-syncing .ag-cl-sync-spinner {
      animation: ag-cl-spin 0.9s linear infinite;
    }

    /* 磁吸分段滑块 */
    .ag-cl-seg {
      position: relative;
      display: inline-flex;
      align-items: center;
      gap: 2px;
      padding: 2px;
      border-radius: 8px;
      background: var(--cl-seg-bg);
      border: 1px solid var(--cl-border);
      flex-shrink: 0;
      max-width: 100%;
    }
    .ag-cl-seg-thumb {
      position: absolute;
      top: 2px;
      bottom: 2px;
      left: 0;
      border-radius: 6px;
      background: var(--cl-seg-thumb);
      border: 1px solid var(--cl-seg-thumb-border);
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.2);
      opacity: 0;
      pointer-events: none;
      transform: translate3d(0, 0, 0);
      transition: transform 200ms cubic-bezier(0.22, 1, 0.36, 1), width 200ms cubic-bezier(0.22, 1, 0.36, 1), opacity 140ms ease;
      will-change: transform, width;
    }
    .ag-cl-seg-thumb.is-magnetic {
      border-color: var(--cl-border-strong);
    }
    .ag-cl-seg-btn {
      position: relative;
      z-index: 1;
      appearance: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      border: none;
      background: transparent;
      color: var(--cl-fg-muted);
      font-family: inherit;
      font-size: 11.2px;
      font-weight: 500;
      line-height: 1;
      height: 24px;
      padding: 0 9px;
      border-radius: 6px;
      cursor: pointer;
      white-space: nowrap;
      outline: none !important;
      transition: color 130ms ease;
    }
    .ag-cl-seg-btn:hover,
    .ag-cl-seg-btn.is-active {
      color: var(--cl-fg);
    }
    .ag-cl-seg-count {
      font-size: 9.8px;
      color: var(--cl-fg-muted);
      padding: 1px 5px;
      border-radius: 999px;
      background: var(--cl-divider);
    }
    .ag-cl-seg-btn.is-active .ag-cl-seg-count {
      color: var(--cl-blue-fg);
      background: var(--cl-blue-bg);
    }

    /* 通用按钮与微控件（全量去除紫色/刺眼蓝色焦点框） */
    .ag-cl-btn {
      appearance: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      height: 28px;
      padding: 0 10px;
      border-radius: 7px;
      border: 1px solid var(--cl-border);
      background: var(--cl-surface-2);
      color: var(--cl-fg-2);
      font-family: inherit;
      font-size: 11.4px;
      font-weight: 500;
      line-height: 1;
      white-space: nowrap;
      cursor: pointer;
      flex-shrink: 0;
      outline: none !important;
      box-shadow: none !important;
      transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease, transform 110ms ease;
    }
    .ag-cl-btn:hover {
      background: var(--cl-surface-hover);
      border-color: var(--cl-border-strong);
      color: var(--cl-fg);
    }
    .ag-cl-btn:focus-visible {
      border-color: var(--cl-border-strong) !important;
    }
    .ag-cl-btn:active {
      transform: scale3d(0.97, 0.97, 1);
    }
    .ag-cl-btn:disabled {
      opacity: 0.58;
      cursor: default;
      pointer-events: none;
    }
    .ag-cl-btn.is-sm {
      height: 28px;
      padding: 0 10px;
      font-size: 11.2px;
    }
    .ag-cl-btn.is-primary {
      background: var(--cl-blue);
      color: #ffffff;
      border-color: rgba(255, 255, 255, 0.16);
    }
    .ag-cl-btn.is-primary:hover {
      background: #4b7ce0;
      color: #ffffff;
    }
    .ag-cl-btn.is-ghost {
      background: transparent;
      border-color: var(--cl-border);
      color: var(--cl-fg-muted);
      height: 24px;
      padding: 0 8px;
      font-size: 10.8px;
    }
    .ag-cl-btn.is-ghost:hover {
      background: var(--cl-surface-hover);
      color: var(--cl-fg);
    }

    /* 纯 X Logo 矢量单图标按钮（26x24px，暗色圆角胶囊风，无多余文字） */
    .ag-cl-x-icon-btn {
      appearance: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 26px;
      height: 24px;
      min-width: 26px;
      min-height: 24px;
      padding: 0;
      border-radius: 7px;
      border: 1px solid var(--cl-x-btn-border);
      background: var(--cl-x-btn-bg);
      color: var(--cl-x-btn-fg);
      cursor: pointer;
      flex-shrink: 0;
      outline: none !important;
      box-shadow: none !important;
      transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease;
    }
    .ag-cl-x-icon-btn:hover {
      background: var(--cl-x-btn-hover-bg);
      border-color: var(--cl-x-btn-hover-border);
      color: var(--cl-x-btn-hover-fg);
    }
    .ag-cl-x-icon-btn:focus-visible {
      border-color: var(--cl-border-strong) !important;
    }

    /* 真实 GitHub 头像 + 首字母色块平滑回退 */
    .ag-cl-avatar {
      position: relative;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 18px;
      height: 18px;
      border-radius: 50%;
      font-size: 8.6px;
      font-weight: 600;
      letter-spacing: -0.02em;
      flex-shrink: 0;
      overflow: hidden;
      border: 1px solid rgba(255, 255, 255, 0.16);
    }
    .ag-cl-avatar.is-md {
      width: 24px;
      height: 24px;
      font-size: 9.8px;
    }
    .ag-cl-avatar-img {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: cover;
      border-radius: 50%;
      display: block;
    }
    .ag-cl-avatar-fallback {
      line-height: 1;
      user-select: none;
    }

    .ag-cl-badge {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      height: 18px;
      padding: 0 6px;
      border-radius: 999px;
      font-size: 10px;
      font-weight: 500;
      line-height: 1;
      white-space: nowrap;
      flex-shrink: 0;
      border: 1px solid var(--cl-border);
      background: var(--cl-surface);
      color: var(--cl-fg-2);
    }
    .ag-cl-badge.is-rose { background: var(--cl-rose-bg); border-color: var(--cl-rose-border); color: var(--cl-rose-fg); }
    .ag-cl-badge.is-amber { background: var(--cl-amber-bg); border-color: var(--cl-amber-border); color: var(--cl-amber-fg); }
    .ag-cl-badge.is-blue { background: var(--cl-blue-bg); border-color: var(--cl-blue-border); color: var(--cl-blue-fg); }
    .ag-cl-badge.is-violet { background: var(--cl-violet-bg); border-color: var(--cl-violet-border); color: var(--cl-violet-fg); }
    .ag-cl-badge.is-teal { background: var(--cl-teal-bg); border-color: var(--cl-teal-border); color: var(--cl-teal-fg); }
    .ag-cl-badge.is-emerald { background: var(--cl-emerald-bg); border-color: var(--cl-emerald-border); color: var(--cl-emerald-fg); }
    .ag-cl-badge.is-owner { background: var(--cl-owner-bg); border-color: var(--cl-owner-border); color: var(--cl-owner-fg); font-weight: 600; }

    /* 可点击楼层与时间原帖链接 */
    .ag-cl-floor-link {
      appearance: none;
      display: inline-flex;
      align-items: center;
      gap: 3px;
      height: 18px;
      padding: 0 5px;
      border-radius: 5px;
      border: 1px solid transparent;
      background: transparent;
      color: var(--cl-fg-muted);
      font-family: ui-monospace, "Cascadia Mono", "Consolas", monospace;
      font-size: 10.2px;
      line-height: 1;
      white-space: nowrap;
      cursor: pointer;
      outline: none !important;
      transition: background-color 120ms ease, color 120ms ease, border-color 120ms ease;
    }
    .ag-cl-floor-link:hover {
      background: var(--cl-hover);
      border-color: var(--cl-border);
      color: var(--cl-fg);
    }

    .ag-cl-btn-res {
      position: relative;
      overflow: visible;
      appearance: none;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      height: 24px;
      padding: 0 8px;
      border-radius: 7px;
      border: 1px solid var(--cl-border);
      background: var(--cl-surface);
      color: var(--cl-fg-2);
      font-family: inherit;
      font-size: 10.6px;
      font-weight: 500;
      line-height: 1;
      cursor: pointer;
      white-space: nowrap;
      flex-shrink: 0;
      outline: none !important;
      transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease;
    }
    .ag-cl-btn-res:hover,
    .ag-cl-btn-res.is-voted {
      background: var(--cl-amber-bg);
      border-color: var(--cl-amber-border);
      color: var(--cl-amber-fg);
    }
    .ag-cl-mini-action {
      appearance: none;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      height: 24px;
      padding: 0 8px;
      border-radius: 7px;
      border: 1px solid var(--cl-border);
      background: var(--cl-surface);
      color: var(--cl-fg-2);
      font-family: inherit;
      font-size: 10.6px;
      font-weight: 500;
      cursor: pointer;
      white-space: nowrap;
      flex-shrink: 0;
      outline: none !important;
      transition: border-color 120ms ease, color 120ms ease, background-color 120ms ease;
    }
    .ag-cl-mini-action:hover {
      border-color: var(--cl-border-strong);
      color: var(--cl-fg);
      background: var(--cl-hover);
    }

    /* 频道栏 */
    .ag-cl-channel-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 7px 14px;
      background: var(--cl-surface);
      border-bottom: 1px solid var(--cl-divider);
      flex-shrink: 0;
      flex-wrap: wrap;
    }
    .ag-cl-channel-scroll {
      display: flex;
      align-items: center;
      min-width: 0;
      max-width: 100%;
      overflow-x: auto;
      scrollbar-width: none;
    }
    .ag-cl-channel-scroll::-webkit-scrollbar {
      display: none;
    }
    .ag-cl-channel-tools {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
    }

    /* B 双轨错速 GPU 微弹幕舞台 */
    .ag-cl-b-wrap {
      position: relative;
      background-color: var(--cl-inset);
      background-image:
        linear-gradient(to right, var(--cl-grid-line) 1px, transparent 1px),
        linear-gradient(to bottom, var(--cl-grid-line) 1px, transparent 1px);
      background-size: 22px 22px;
      border-bottom: 1px solid var(--cl-divider);
      flex-shrink: 0;
    }
    .ag-cl-b-meta {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 5px 14px 0;
      font-size: 10.6px;
      color: var(--cl-fg-muted);
    }
    .ag-cl-b-hint {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .ag-cl-b-pause-pill {
      display: inline-flex;
      align-items: center;
      height: 18px;
      padding: 0 7px;
      border-radius: 999px;
      border: 1px solid var(--cl-border);
      background: var(--cl-surface);
      color: var(--cl-fg-muted);
      font-size: 10px;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .ag-cl-b-wrap.is-hover-paused .ag-cl-b-pause-pill {
      border-color: var(--cl-amber-border);
      background: var(--cl-amber-bg);
      color: var(--cl-amber-fg);
    }
    .ag-cl-b-stage {
      padding: 5px 0 8px;
      display: flex;
      flex-direction: column;
      gap: 6px;
      overflow: hidden;
    }
    .ag-cl-b-lane {
      width: 100%;
      height: 36px;
      display: flex;
      align-items: center;
      overflow: hidden;
      -webkit-mask-image: linear-gradient(to right, transparent 0, #000 10px, #000 calc(100% - 14px), transparent 100%);
      mask-image: linear-gradient(to right, transparent 0, #000 10px, #000 calc(100% - 14px), transparent 100%);
    }
    .ag-cl-marquee-track {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding-left: 14px;
      width: max-content;
      will-change: transform;
      animation: ag-cl-marquee-x var(--ag-cl-dur, 42s) linear infinite;
    }
    .ag-cl-b-lane.is-slow .ag-cl-marquee-track {
      animation-delay: -6s;
    }
    .ag-cl-b-lane:hover .ag-cl-marquee-track,
    .ag-cl-pulse-vp:hover .ag-cl-marquee-track,
    [data-cl-paused="true"] .ag-cl-marquee-track {
      animation-play-state: paused;
    }
    @keyframes ag-cl-marquee-x {
      0% { transform: translate3d(0, 0, 0); }
      100% { transform: translate3d(-50%, 0, 0); }
    }
    .ag-cl-b-bubble {
      position: relative;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 32px;
      padding: 0 8px 0 6px;
      border-radius: 999px;
      border: 1px solid var(--cl-border);
      background: var(--cl-surface-2);
      color: var(--cl-fg);
      white-space: nowrap;
      cursor: pointer;
      transition: border-color 120ms ease, background-color 120ms ease, transform 120ms ease;
    }
    .ag-cl-b-bubble:hover {
      border-color: var(--cl-border-strong);
      background: var(--cl-surface-hover);
      transform: translate3d(0, -1px, 0);
      z-index: 4;
    }
    .ag-cl-b-bubble.is-fresh {
      border-color: var(--cl-emerald);
    }
    .ag-cl-pill-user {
      font-size: 11px;
      font-weight: 600;
      color: var(--cl-fg);
      white-space: nowrap;
      flex-shrink: 0;
    }
    .ag-cl-b-text {
      font-size: 11.4px;
      color: var(--cl-fg-2);
      max-width: 240px;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .ag-cl-b-dock {
      display: none;
      align-items: center;
      gap: 4px;
      margin-left: 2px;
      padding-left: 6px;
      border-left: 1px solid var(--cl-divider);
    }
    .ag-cl-b-bubble:hover .ag-cl-b-dock {
      display: inline-flex;
    }
    .ag-cl-b-bubble:hover .ag-cl-b-passive-res {
      display: none;
    }
    .ag-cl-b-dock .ag-cl-btn-res,
    .ag-cl-b-dock .ag-cl-x-icon-btn {
      height: 22px;
      min-height: 22px;
    }
    .ag-cl-b-reply-pill {
      appearance: none;
      display: inline-flex;
      align-items: center;
      gap: 3px;
      height: 22px;
      padding: 0 7px;
      border-radius: 6px;
      border: 1px solid var(--cl-border);
      background: var(--cl-bg-elev);
      color: var(--cl-fg-2);
      font-family: inherit;
      font-size: 10.4px;
      font-weight: 500;
      cursor: pointer;
      white-space: nowrap;
      outline: none !important;
    }
    .ag-cl-b-reply-pill:hover {
      background: var(--cl-surface-hover);
      border-color: var(--cl-border-strong);
      color: var(--cl-fg);
    }

    /* D 双栏主体：左真实痛点反哺榜单 + 右当前频道真实讨论流 */
    .ag-cl-d-grid {
      flex: 1 1 0;
      min-height: 0;
      display: grid;
      grid-template-columns: minmax(300px, 37%) minmax(0, 63%);
      overflow: hidden;
    }
    .ag-cl-d-left {
      display: flex;
      flex-direction: column;
      border-right: 1px solid var(--cl-divider);
      background: var(--cl-surface);
      min-width: 0;
      min-height: 0;
      overflow-y: auto;
    }
    .ag-cl-d-right {
      display: flex;
      flex-direction: column;
      background: var(--cl-card);
      min-width: 0;
      min-height: 0;
      overflow: hidden;
    }
    .ag-cl-pane-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 8px 12px;
      border-bottom: 1px solid var(--cl-divider);
      min-height: 38px;
      flex-shrink: 0;
      flex-wrap: wrap;
    }
    .ag-cl-pane-title {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 11.8px;
      font-weight: 600;
      color: var(--cl-fg);
      white-space: nowrap;
    }

    /* 5 大频道热度雷达 */
    .ag-cl-ch-radar {
      padding: 8px 10px;
      border-bottom: 1px solid var(--cl-divider);
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 6px;
      flex-shrink: 0;
    }
    .ag-cl-ch-item {
      appearance: none;
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding: 6px 8px;
      border-radius: 8px;
      border: 1px solid var(--cl-border);
      background: var(--cl-surface-2);
      color: var(--cl-fg);
      font-family: inherit;
      text-align: left;
      cursor: pointer;
      min-width: 0;
      outline: none !important;
    }
    .ag-cl-ch-item:hover {
      border-color: var(--cl-border-strong);
      background: var(--cl-surface-hover);
    }
    .ag-cl-ch-item.is-active {
      border-color: var(--cl-border-strong);
      background: var(--cl-card);
      box-shadow: inset 2px 0 0 var(--cl-blue);
    }
    .ag-cl-ch-item-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 5px;
      min-width: 0;
    }
    .ag-cl-ch-item-name {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-size: 11px;
      font-weight: 600;
      color: var(--cl-fg);
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .ag-cl-ch-item-num {
      font-size: 10px;
      color: var(--cl-fg-muted);
      flex-shrink: 0;
    }
    .ag-cl-heat-track {
      height: 3.5px;
      width: 100%;
      border-radius: 99px;
      background: var(--cl-divider);
      overflow: hidden;
    }
    .ag-cl-heat-fill {
      height: 100%;
      border-radius: 99px;
      transform-origin: left center;
      transition: transform 220ms cubic-bezier(0.22, 1, 0.36, 1);
    }

    /* 真实痛点反哺榜单 */
    .ag-cl-pain-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      padding: 8px 12px 4px;
      font-size: 11.2px;
      font-weight: 600;
      color: var(--cl-fg);
    }
    .ag-cl-pain-sub {
      font-size: 10.2px;
      font-weight: 400;
      color: var(--cl-fg-muted);
    }
    .ag-cl-pain-list {
      padding: 4px 10px 10px;
      display: flex;
      flex-direction: column;
      gap: 7px;
    }
    .ag-cl-pain-card {
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding: 8px 9px;
      border-radius: 9px;
      border: 1px solid var(--cl-border);
      background: var(--cl-surface-2);
      cursor: pointer;
    }
    .ag-cl-pain-card:hover {
      border-color: var(--cl-border-strong);
      background: var(--cl-surface-hover);
    }
    .ag-cl-pain-card.is-selected {
      border-color: var(--cl-amber-border);
      background: var(--cl-card);
      box-shadow: inset 2px 0 0 var(--cl-amber);
    }
    .ag-cl-pain-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
    }
    .ag-cl-pain-author {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-size: 11px;
      font-weight: 600;
      color: var(--cl-fg);
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .ag-cl-pain-desc {
      font-size: 11.2px;
      color: var(--cl-fg-2);
      line-height: 1.42;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
      word-break: break-word;
    }
    .ag-cl-pain-ops {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      flex-wrap: wrap;
    }

    /* 需求单预览抽屉 */
    .ag-cl-ticket-box {
      margin: 0 10px 10px;
      padding: 9px 10px;
      border-radius: 9px;
      border: 1px solid var(--cl-border-strong);
      background: var(--cl-card);
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .ag-cl-ticket-box[hidden] {
      display: none;
    }
    .ag-cl-ticket-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      font-size: 11.2px;
      font-weight: 600;
      color: var(--cl-blue-fg);
    }
    .ag-cl-ticket-meta {
      font-size: 10.8px;
      color: var(--cl-fg-2);
      line-height: 1.44;
      word-break: break-word;
    }
    .ag-cl-ticket-ops {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }

    /* 右侧真实讨论流 */
    .ag-cl-stream {
      flex: 1 1 0;
      min-height: 0;
      overflow-y: auto;
      padding: 9px 12px 16px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .ag-cl-msg-row {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 10px;
      padding: 9px 11px;
      border-radius: 9px;
      border: 1px solid var(--cl-divider);
      background: var(--cl-surface);
    }
    .ag-cl-msg-row:hover {
      border-color: var(--cl-border-strong);
      background: var(--cl-surface-2);
    }
    .ag-cl-msg-row.is-fresh {
      border-color: var(--cl-emerald-border);
      background: var(--cl-surface-2);
      box-shadow: inset 2px 0 0 var(--cl-emerald);
    }
    .ag-cl-msg-row.is-targeted {
      border-color: var(--cl-amber-border);
      background: var(--cl-surface-2);
      box-shadow: inset 2px 0 0 var(--cl-amber);
    }
    .ag-cl-msg-main {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      flex: 1 1 auto;
      min-width: 0;
    }
    .ag-cl-msg-content {
      flex: 1 1 auto;
      min-width: 0;
    }
    .ag-cl-msg-meta {
      display: flex;
      align-items: center;
      gap: 5px;
      flex-wrap: wrap;
      margin-bottom: 3px;
    }
    .ag-cl-msg-author {
      font-size: 11.6px;
      font-weight: 600;
      color: var(--cl-fg);
    }
    .ag-cl-msg-body {
      font-size: 12px;
      color: var(--cl-fg-2);
      line-height: 1.48;
      word-break: break-word;
    }
    .ag-cl-msg-ops {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      flex-shrink: 0;
      align-self: center;
    }

    /* 深碳加载骨架与空态/离线提示 */
    .ag-cl-state-card {
      margin: 14px auto;
      width: 100%;
      max-width: 460px;
      padding: 16px;
      border-radius: 10px;
      border: 1px solid var(--cl-border);
      background: var(--cl-surface);
      display: flex;
      flex-direction: column;
      gap: 8px;
      align-items: flex-start;
    }
    .ag-cl-state-title {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      font-size: 12.2px;
      font-weight: 600;
      color: var(--cl-fg);
    }
    .ag-cl-state-sub {
      font-size: 11.2px;
      color: var(--cl-fg-muted);
      line-height: 1.45;
    }
    .ag-cl-state-ops {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      flex-wrap: wrap;
      margin-top: 2px;
    }
    .ag-cl-skel-lines {
      width: 100%;
      display: flex;
      flex-direction: column;
      gap: 7px;
      margin-top: 4px;
    }
    .ag-cl-skel-bar {
      height: 10px;
      border-radius: 5px;
      background: var(--cl-surface-2);
      border: 1px solid var(--cl-divider);
    }
    .ag-cl-empty-pain {
      padding: 12px 10px;
      border-radius: 8px;
      border: 1px dashed var(--cl-border);
      background: var(--cl-bg-card);
      color: var(--cl-fg-muted);
      font-size: 11px;
      line-height: 1.45;
    }

    /* 免密 GitHub 授权引导条（未登录点击发帖时浮出） */
    .ag-cl-auth-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 7px 12px;
      background: var(--cl-surface-2);
      border-top: 1px solid var(--cl-border);
      flex-shrink: 0;
      flex-wrap: wrap;
    }
    .ag-cl-auth-text {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 11.2px;
      color: var(--cl-fg-2);
      min-width: 0;
    }
    .ag-cl-auth-code {
      padding: 1px 6px;
      border-radius: 5px;
      border: 1px solid var(--cl-border-strong);
      background: var(--cl-inset);
      color: var(--cl-fg);
      font-family: ui-monospace, "Cascadia Mono", "Consolas", monospace;
      font-size: 11.5px;
      font-weight: 600;
      letter-spacing: 0.04em;
    }
    .ag-cl-auth-ops {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
      flex-shrink: 0;
    }

    /* 底部发帖输入栏 + 自绘深碳上拉频道选择器（零原生 select、零紫框） */
    .ag-cl-composer {
      position: relative;
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 8px 12px;
      background: var(--cl-inset);
      border-top: 1px solid var(--cl-divider);
      flex-shrink: 0;
      flex-wrap: wrap;
    }
    .ag-cl-ch-dropdown {
      position: relative;
      display: inline-flex;
      align-items: center;
      flex-shrink: 0;
    }
    .ag-cl-ch-trigger {
      appearance: none;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 30px;
      padding: 0 9px;
      border-radius: 8px;
      border: 1px solid var(--cl-border);
      background: var(--cl-bg-elev);
      color: var(--cl-fg);
      font-family: inherit;
      font-size: 11.2px;
      font-weight: 500;
      line-height: 1;
      cursor: pointer;
      white-space: nowrap;
      outline: none !important;
      box-shadow: none !important;
      transition: background-color 120ms ease, border-color 120ms ease;
    }
    .ag-cl-ch-trigger:hover {
      background: var(--cl-surface-hover);
      border-color: var(--cl-border-strong);
    }
    .ag-cl-ch-trigger:focus,
    .ag-cl-ch-trigger:focus-visible {
      outline: none !important;
      box-shadow: none !important;
      border-color: var(--cl-border-strong) !important;
    }
    .ag-cl-ch-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      flex-shrink: 0;
      display: inline-block;
    }
    .ag-cl-ch-chevron {
      margin-left: 1px;
      color: var(--cl-fg-muted);
      transition: transform 140ms ease;
    }
    .ag-cl-ch-dropdown[data-open="true"] .ag-cl-ch-chevron {
      transform: rotate(180deg);
    }
    .ag-cl-ch-popover {
      position: absolute;
      bottom: calc(100% + 6px);
      left: 0;
      min-width: 164px;
      padding: 4px;
      border-radius: 10px;
      background: var(--cl-bg-card);
      border: 1px solid var(--cl-border-strong);
      box-shadow: var(--cl-popover-shadow);
      z-index: 60;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .ag-cl-ch-popover[hidden] {
      display: none !important;
    }
    .ag-cl-ch-option {
      appearance: none;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      width: 100%;
      height: 28px;
      padding: 0 8px;
      border: none;
      border-radius: 7px;
      background: transparent;
      color: var(--cl-fg-2);
      font-family: inherit;
      font-size: 11.4px;
      font-weight: 500;
      text-align: left;
      cursor: pointer;
      white-space: nowrap;
      outline: none !important;
      box-shadow: none !important;
      transition: background-color 100ms ease, color 100ms ease;
    }
    .ag-cl-ch-option:hover,
    .ag-cl-ch-option:focus-visible {
      background: var(--cl-hover);
      color: var(--cl-fg);
    }
    .ag-cl-ch-option.is-selected {
      background: var(--cl-hover);
      color: var(--cl-fg);
      font-weight: 600;
    }
    .ag-cl-ch-option-left {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
    }
    .ag-cl-ch-check {
      color: var(--cl-emerald-fg);
      flex-shrink: 0;
    }

    .ag-cl-input {
      flex: 1 1 180px;
      min-width: 140px;
      height: 30px;
      padding: 0 10px;
      border-radius: 8px;
      border: 1px solid var(--cl-border);
      background: var(--cl-surface);
      color: var(--cl-fg);
      font-family: inherit;
      font-size: 11.8px;
      outline: none !important;
      box-shadow: none !important;
      transition: border-color 120ms ease, background-color 120ms ease;
    }
    .ag-cl-input::placeholder {
      color: var(--cl-fg-muted);
    }
    .ag-cl-input:focus,
    .ag-cl-input:focus-visible {
      outline: none !important;
      box-shadow: none !important;
      border-color: var(--cl-border-strong) !important;
      background: var(--cl-surface-2);
    }

    /* 轻提示 Toast（支持附带可点击直达楼层链接） */
    .ag-cl-toast {
      position: absolute;
      right: 14px;
      bottom: 54px;
      z-index: 70;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 6px 11px;
      border-radius: 8px;
      border: 1px solid var(--cl-emerald-border);
      background: var(--cl-surface-2);
      color: var(--cl-emerald-fg);
      font-size: 11.2px;
      font-weight: 500;
      box-shadow: var(--cl-shadow-md);
      pointer-events: none;
      opacity: 0;
      transform: translate3d(0, 6px, 0);
      transition: opacity 160ms ease, transform 160ms ease;
    }
    .ag-cl-toast.is-visible {
      opacity: 1;
      transform: translate3d(0, 0, 0);
      pointer-events: auto;
    }
    .ag-cl-toast-link {
      appearance: none;
      border: 1px solid var(--cl-emerald-border);
      background: var(--cl-emerald-bg);
      color: var(--cl-emerald-fg);
      border-radius: 6px;
      padding: 2px 7px;
      font-family: inherit;
      font-size: 10.6px;
      font-weight: 600;
      cursor: pointer;
      outline: none !important;
    }
    .ag-cl-toast-link:hover {
      background: var(--cl-emerald);
      color: #0b1410;
    }

    /* === 可剥离常驻悬浮卡片 #ag-community-floating-card === */
    #${COMMUNITY_FLOATING_CARD_ID} {
      position: fixed !important;
      z-index: ${FLOATING_CARD_Z_INDEX} !important;
      display: flex !important;
      flex-direction: column !important;
      border-radius: 12px;
      border: 1px solid var(--cl-border-strong);
      background: var(--cl-card);
      color: var(--cl-fg);
      box-shadow: var(--cl-shadow-lg);
      overflow: hidden;
      font-family: var(--ag-host-font-family, "Google Sans Flex", "Segoe UI", "PingFang SC", "Microsoft YaHei UI", system-ui, -apple-system, sans-serif) !important;
      font-size: 12px;
      line-height: 1.42;
      font-variant-numeric: tabular-nums;
      -webkit-app-region: no-drag !important;
      app-region: no-drag !important;
    }
    #${COMMUNITY_FLOATING_CARD_ID}[hidden] {
      display: none !important;
    }
    /* 500Hz GPU 合成层丝滑拖拽态：零回流、暂停弹幕与命中测试 */
    #${COMMUNITY_FLOATING_CARD_ID}.is-dragging {
      transition: none !important;
      will-change: transform !important;
      box-shadow: 0 10px 24px rgba(0, 0, 0, 0.36) !important;
      user-select: none !important;
    }
    #${COMMUNITY_FLOATING_CARD_ID}.is-dragging .ag-cl-marquee-track {
      animation-play-state: paused !important;
    }
    #${COMMUNITY_FLOATING_CARD_ID}.is-dragging .ag-cl-fc-body {
      pointer-events: none !important;
    }
    /* 折叠态：方案 A 36px 极薄单轨实时滚动脉冲条 */
    #${COMMUNITY_FLOATING_CARD_ID}[data-collapsed="true"] {
      height: 36px !important;
      min-height: 36px !important;
      max-height: 36px !important;
      border-radius: 10px;
    }
    .ag-cl-fc-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      height: 36px;
      min-height: 36px;
      padding: 0 4px 0 9px;
      background: var(--cl-surface);
      border-bottom: 1px solid var(--cl-divider);
      cursor: grab;
      user-select: none;
      flex-shrink: 0;
    }
    #${COMMUNITY_FLOATING_CARD_ID}[data-collapsed="true"] .ag-cl-fc-head {
      border-bottom: none;
    }
    .ag-cl-fc-head.is-dragging {
      cursor: grabbing;
    }
    .ag-cl-fc-lead {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 11.4px;
      font-weight: 600;
      color: var(--cl-fg);
      white-space: nowrap;
      flex-shrink: 0;
    }
    .ag-cl-fc-unread {
      padding: 1px 6px;
      border-radius: 999px;
      background: var(--cl-emerald-bg);
      border: 1px solid var(--cl-emerald-border);
      color: var(--cl-emerald-fg);
      font-size: 10px;
      font-weight: 600;
      white-space: nowrap;
    }
    .ag-cl-pulse-vp {
      flex: 1 1 auto;
      min-width: 0;
      height: 26px;
      overflow: hidden;
      display: flex;
      align-items: center;
      -webkit-mask-image: linear-gradient(to right, transparent 0, #000 10px, #000 calc(100% - 14px), transparent 100%);
      mask-image: linear-gradient(to right, transparent 0, #000 10px, #000 calc(100% - 14px), transparent 100%);
    }
    .ag-cl-pulse-pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      height: 24px;
      padding: 0 8px 0 4px;
      border-radius: 999px;
      border: 1px solid var(--cl-border);
      background: var(--cl-surface-2);
      color: var(--cl-fg);
      white-space: nowrap;
      cursor: pointer;
    }
    .ag-cl-pulse-pill:hover {
      border-color: var(--cl-border-strong);
    }
    .ag-cl-pulse-text {
      font-size: 11px;
      color: var(--cl-fg-2);
      max-width: 190px;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .ag-cl-fc-actions {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      flex-shrink: 0;
    }
    .ag-cl-fc-tool-btn {
      appearance: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      height: 26px;
      padding: 0 7px;
      border-radius: 6px;
      border: 1px solid var(--cl-border);
      background: var(--cl-surface-2);
      color: var(--cl-fg-2);
      font-family: inherit;
      font-size: 10.6px;
      font-weight: 500;
      cursor: pointer;
      white-space: nowrap;
      outline: none !important;
    }
    .ag-cl-fc-tool-btn:hover {
      background: var(--cl-surface-hover);
      border-color: var(--cl-border-strong);
      color: var(--cl-fg);
    }
    /* 关闭按钮热区 >= 32x32 */
    .ag-cl-fc-close-btn {
      appearance: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 32px;
      height: 32px;
      min-width: 32px;
      min-height: 32px;
      padding: 0;
      border-radius: 7px;
      border: 1px solid transparent;
      background: transparent;
      color: var(--cl-fg-muted);
      cursor: pointer;
      flex-shrink: 0;
      outline: none !important;
    }
    .ag-cl-fc-close-btn:hover {
      background: var(--cl-rose-bg);
      border-color: var(--cl-rose-border);
      color: var(--cl-rose-fg);
    }

    .ag-cl-fc-body {
      flex: 1 1 0;
      min-height: 0;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      position: relative;
    }
    .ag-cl-fc-body[hidden] {
      display: none !important;
    }
    .ag-cl-fc-pains {
      padding: 7px 9px;
      border-bottom: 1px solid var(--cl-divider);
      background: var(--cl-surface);
      display: flex;
      flex-direction: column;
      gap: 6px;
      flex-shrink: 0;
    }
    .ag-cl-fc-body .ag-cl-channel-bar {
      padding: 6px 8px;
    }
    .ag-cl-fc-body .ag-cl-b-meta {
      padding: 4px 9px 0;
    }
    .ag-cl-fc-body .ag-cl-b-stage {
      padding: 4px 0 6px;
    }
    .ag-cl-fc-body .ag-cl-stream {
      padding: 8px 9px 14px;
      gap: 7px;
    }
    .ag-cl-fc-body .ag-cl-msg-row {
      flex-direction: column;
      gap: 6px;
      padding: 8px 9px;
    }
    .ag-cl-fc-body .ag-cl-msg-ops {
      align-self: flex-end;
    }
    .ag-cl-fc-body .ag-cl-composer {
      padding: 7px 9px;
    }
    .ag-cl-fc-resize {
      position: absolute;
      right: 0;
      bottom: 0;
      width: 16px;
      height: 16px;
      cursor: nwse-resize;
      z-index: 30;
      display: inline-flex;
      align-items: flex-end;
      justify-content: flex-end;
      padding: 3px;
      color: var(--cl-fg-muted);
      background: transparent;
      border: none;
      outline: none !important;
    }
    .ag-cl-fc-resize::after {
      content: "";
      width: 8px;
      height: 8px;
      border-right: 2px solid var(--cl-border-strong);
      border-bottom: 2px solid var(--cl-border-strong);
      border-radius: 0 0 2px 0;
    }
    #${COMMUNITY_FLOATING_CARD_ID}[data-collapsed="true"] .ag-cl-fc-resize {
      display: none !important;
    }

    @media (max-width: 860px) {
      #${COMMUNITY_FULLPAGE_ID} .ag-cl-d-grid {
        grid-template-columns: 1fr;
        overflow-y: auto;
      }
      #${COMMUNITY_FULLPAGE_ID} .ag-cl-d-left {
        border-right: none;
        border-bottom: 1px solid var(--cl-divider);
        overflow-y: visible;
      }
      #${COMMUNITY_FULLPAGE_ID} .ag-cl-d-right {
        min-height: 360px;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .ag-cl-live-dot::after,
      .ag-cl-marquee-track,
      .ag-cl-sync-pill.is-syncing .ag-cl-sync-spinner {
        animation: none !important;
      }
      .ag-cl-seg-thumb,
      .ag-cl-heat-fill,
      .ag-cl-toast {
        transition: none !important;
      }
    }
  `;

  function ensureStyleInjected(doc) {
    if (!doc || !doc.head) return;
    const existing = doc.getElementById?.(COMMUNITY_STYLE_ID);
    if (existing) {
      if (existing.textContent !== COMMUNITY_LOUNGE_CSS) existing.textContent = COMMUNITY_LOUNGE_CSS;
      return;
    }
    const st = doc.createElement('style');
    st.id = COMMUNITY_STYLE_ID;
    st.setAttribute('data-ag-ws-owned', 'true');
    st.textContent = COMMUNITY_LOUNGE_CSS;
    doc.head.appendChild(st);
  }

  function isCenteredCapsuleNavBtn(btn) {
    if (!btn) return false;
    const tid = String(btn.getAttribute?.('data-testid') || '').toLowerCase();
    if (tid === 'new-conversation-button') return true;
    const cls = String(btn.className || '');
    return /\b(justify-center|text-center|new-chat-capsule)\b/.test(cls);
  }

  function isNavBtnSelected(btn) {
    if (!btn) return false;
    if (btn.getAttribute?.('aria-current') === 'page' || btn.getAttribute?.('aria-selected') === 'true' || btn.getAttribute?.('data-active') === 'true') {
      return true;
    }
    const cls = String(btn.className || '');
    return /\b(bg-sidebar-secondary|bg-sidebar-accent|bg-accent|is-active|active|selected)\b/.test(cls);
  }

  function sanitizeNavClass(refBtn) {
    return String(refBtn?.className || '')
      .replace(/\b(bg-sidebar-secondary|bg-sidebar-accent|bg-accent|bg-card|bg-background|border|border-border|shadow|text-foreground|text-secondary-foreground|text-muted-foreground|text-white|text-black|is-active|active|selected|font-semibold|font-bold|justify-center|text-center|ag-sidebar-insights-nav-btn|ag-sidebar-community-nav-btn|ag-i18n-skip-editor-instance)\b/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function resolveSidebarContainer(anchorNode, doc) {
    let cur = anchorNode?.parentElement || null;
    let firstSidebar = null;
    let outerSidebar = null;
    let depth = 0;
    while (cur && cur !== doc?.body && cur !== doc?.documentElement && depth < 12) {
      const tag = String(cur.tagName || '').toUpperCase();
      const rect = typeof cur.getBoundingClientRect === 'function' ? cur.getBoundingClientRect() : null;
      if (rect && rect.width > 480) break;
      if (cur.querySelector?.('main, [data-testid="conversation-view"], [contenteditable="true"]')) break;
      const tid = String(cur.getAttribute?.('data-testid') || '').toLowerCase();
      const cls = String(cur.className || '');
      if (tag === 'ASIDE' || tid.includes('sidebar') || /\bbg-sidebar\b/.test(cls)) {
        if (!firstSidebar) firstSidebar = cur;
        if (tag === 'ASIDE' || cur.querySelector?.('[data-sidebar-section-drop-id], [data-session-id], [data-cascade-id], [data-testid="conversation-list-sidebar"]')) {
          outerSidebar = cur;
          if (tag === 'ASIDE') break;
        }
      }
      cur = cur.parentElement;
      depth += 1;
    }
    return outerSidebar || firstSidebar || anchorNode?.parentElement || null;
  }

  function findSidebarCommunityAnchor(doc) {
    if (!doc || typeof doc.querySelector !== 'function') return null;

    const insightsRow = doc.querySelector('[data-ag-sidebar-insights-row="true"]');
    const insightsBtn = doc.getElementById?.('ag-sidebar-insights-btn') || doc.querySelector('[data-ag-sidebar-insights="true"]');
    const pluginsBtn = doc.querySelector('[data-testid="plugins-button"]');
    const automationsBtn = doc.querySelector('[data-testid="automations-button"]');
    const newChatBtn = doc.querySelector('[data-testid="new-conversation-button"]');

    const ordinaryOfficialBtns = [automationsBtn, pluginsBtn].filter((b) => b && !isCenteredCapsuleNavBtn(b));
    const pickReferenceBtn = () => {
      const unselected = ordinaryOfficialBtns.find((b) => !isNavBtnSelected(b));
      if (unselected) return unselected;
      if (insightsBtn && !isNavBtnSelected(insightsBtn)) return insightsBtn;
      return ordinaryOfficialBtns[0] || insightsBtn || null;
    };

    const refBtn = pickReferenceBtn();

    if (insightsRow && insightsRow.parentElement) {
      return {
        parent: insightsRow.parentElement,
        insertBefore: insightsRow.nextSibling || null,
        useRowWrapper: true,
        referenceRow: insightsRow,
        referenceBtn: refBtn || insightsBtn,
        sidebarContainer: resolveSidebarContainer(insightsRow, doc),
        anchorKind: 'after-insights-row'
      };
    }
    if (insightsBtn && insightsBtn.parentElement) {
      const directParent = insightsBtn.parentElement;
      const grandParent = directParent.parentElement;
      const allSiblings = [pluginsBtn, automationsBtn, newChatBtn].filter(Boolean);
      const isRowWrapped = Boolean(
        grandParent
        && allSiblings.length >= 1
        && !allSiblings.some((b) => b.parentElement === directParent)
        && allSiblings.some((b) => grandParent.contains?.(b))
      );
      if (isRowWrapped) {
        return {
          parent: grandParent,
          insertBefore: directParent.nextSibling || null,
          useRowWrapper: true,
          referenceRow: directParent,
          referenceBtn: refBtn || insightsBtn,
          sidebarContainer: resolveSidebarContainer(directParent, doc),
          anchorKind: 'after-insights-wrapped'
        };
      }
      return {
        parent: directParent,
        insertBefore: insightsBtn.nextSibling || null,
        useRowWrapper: false,
        referenceRow: insightsBtn,
        referenceBtn: refBtn || insightsBtn,
        sidebarContainer: resolveSidebarContainer(insightsBtn, doc),
        anchorKind: 'after-insights-btn'
      };
    }

    const fallbackTarget = pluginsBtn || automationsBtn || newChatBtn;
    if (!fallbackTarget || !fallbackTarget.parentElement) return null;
    const directParent = fallbackTarget.parentElement;
    const grandParent = directParent.parentElement;
    const officialBtns = [pluginsBtn, automationsBtn, newChatBtn].filter(Boolean);
    const directMatches = officialBtns.filter((b) => b.parentElement === directParent).length;
    const grandContainsAll = grandParent && officialBtns.length >= 2 && officialBtns.every((b) => grandParent.contains?.(b));
    if (directMatches === 1 && grandContainsAll) {
      return {
        parent: grandParent,
        insertBefore: directParent.nextSibling || null,
        useRowWrapper: true,
        referenceRow: directParent,
        referenceBtn: refBtn || fallbackTarget,
        sidebarContainer: resolveSidebarContainer(directParent, doc),
        anchorKind: 'after-official-row'
      };
    }
    return {
      parent: directParent,
      insertBefore: fallbackTarget.nextSibling || null,
      useRowWrapper: false,
      referenceRow: fallbackTarget,
      referenceBtn: refBtn || fallbackTarget,
      sidebarContainer: resolveSidebarContainer(fallbackTarget, doc),
      anchorKind: 'after-official-btn'
    };
  }

  /**
   * 独立页几何计算：保证 right 延伸至 vw、bottom 延伸至 vh，底部绝不留出 28px 缝隙。
   */
  function computeFallbackMainRect(doc, win, sidebarContainer) {
    const safeRect = (el) => {
      if (!el || typeof el.getBoundingClientRect !== 'function') return null;
      try {
        const r = el.getBoundingClientRect();
        return r && Number.isFinite(r.left) && Number.isFinite(r.top) ? r : null;
      } catch {
        return null;
      }
    };
    const vw = Math.max(0, Math.round(Number(win?.innerWidth || doc?.documentElement?.clientWidth || 0) || 0));
    const vh = Math.max(0, Math.round(Number(win?.innerHeight || doc?.documentElement?.clientHeight || 0) || 0));

    let titleBottom = 0;
    const titleEl = doc?.querySelector?.('[data-testid="title-menu-bar"], .agy-shell > div.shrink-0');
    const tr = safeRect(titleEl);
    if (tr && tr.top <= 4 && tr.height >= 18 && tr.height <= 72) {
      titleBottom = Math.round(tr.bottom);
    }

    const sheet = doc?.querySelector?.('.agy-sheet, [data-testid="aux-pane-split"], main');
    const sr = safeRect(sheet);
    if (sr && sr.width >= 160 && sr.height >= 120) {
      const left = Math.max(0, Math.round(sr.left));
      const top = Math.max(titleBottom, Math.round(sr.top));
      const right = vw > 0 ? vw : Math.round(sr.right);
      const bottom = vh > 0 ? vh : Math.round(sr.bottom);
      return { left, top, right, bottom, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
    }

    const sb = sidebarContainer || doc?.querySelector?.('aside, [data-testid="left-sidebar"], .bg-sidebar');
    const sbr = safeRect(sb);
    const left = sbr && sbr.right >= 80 && (vw <= 0 || sbr.right < vw - 160) ? Math.round(sbr.right) : 0;
    return {
      left,
      top: titleBottom,
      right: vw,
      bottom: vh,
      width: Math.max(0, vw - left),
      height: Math.max(0, vh - titleBottom)
    };
  }

  function bindMagneticSegment(segRoot, win) {
    if (!segRoot) return () => {};
    let thumb = segRoot.querySelector('.ag-cl-seg-thumb');
    if (!thumb) {
      thumb = segRoot.ownerDocument.createElement('span');
      thumb.className = 'ag-cl-seg-thumb';
      thumb.setAttribute('aria-hidden', 'true');
      segRoot.insertBefore(thumb, segRoot.firstChild);
    }
    let hoveredBtn = null;
    let rafId = 0;
    const getActive = () => segRoot.querySelector('.ag-cl-seg-btn.is-active') || segRoot.querySelector('.ag-cl-seg-btn');
    const sync = (targetBtn, magnetic) => {
      const btn = targetBtn || getActive();
      if (!btn) return;
      const rr = segRoot.getBoundingClientRect();
      const br = btn.getBoundingClientRect();
      if (!(rr.width > 0 && br.width > 0)) return;
      const x = Math.round((br.left - rr.left) * 10) / 10;
      const w = Math.round(br.width * 10) / 10;
      thumb.style.width = `${w}px`;
      thumb.style.transform = `translate3d(${x}px, 0, 0)`;
      thumb.style.opacity = '1';
      thumb.classList.toggle('is-magnetic', Boolean(magnetic));
    };
    const schedule = (btn, magnetic) => {
      if (typeof win?.requestAnimationFrame !== 'function') {
        sync(btn, magnetic);
        return;
      }
      if (rafId) win.cancelAnimationFrame(rafId);
      rafId = win.requestAnimationFrame(() => {
        rafId = 0;
        sync(btn, magnetic);
      });
    };
    const onOver = (ev) => {
      const btn = ev.target?.closest?.('.ag-cl-seg-btn');
      if (!btn || !segRoot.contains(btn)) return;
      hoveredBtn = btn;
      schedule(btn, true);
    };
    const onLeave = () => {
      hoveredBtn = null;
      schedule(getActive(), false);
    };
    const onClick = () => schedule(getActive(), false);
    segRoot.addEventListener('pointerover', onOver);
    segRoot.addEventListener('pointerleave', onLeave);
    segRoot.addEventListener('click', onClick);
    schedule(getActive(), false);

    let ro = null;
    if (typeof win?.ResizeObserver === 'function') {
      ro = new win.ResizeObserver(() => schedule(hoveredBtn || getActive(), Boolean(hoveredBtn)));
      ro.observe(segRoot);
    }
    return () => {
      if (rafId && typeof win?.cancelAnimationFrame === 'function') win.cancelAnimationFrame(rafId);
      segRoot.removeEventListener('pointerover', onOver);
      segRoot.removeEventListener('pointerleave', onLeave);
      segRoot.removeEventListener('click', onClick);
      try { ro?.disconnect?.(); } catch { }
    };
  }

  function safeStorageGet(storage, key) {
    try {
      const raw = storage?.getItem?.(key);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function safeStorageSet(storage, key, val) {
    try {
      storage?.setItem?.(key, JSON.stringify(val));
    } catch { }
  }

  /**
   * 社区讨论主控制器（统一管理左侧同级导航入口、全屏独立页与可剥离悬浮卡片）
   */
  function createCommunityLoungeController(deps = {}) {
    const doc = deps.document || (typeof document !== 'undefined' ? document : null);
    const win = deps.window || (typeof window !== 'undefined' ? window : null);
    const storage = deps.storage || (() => { try { return win?.localStorage || localStorage; } catch { return null; } })();
    const apiBaseUrl = String(deps.apiBaseUrl || DEFAULT_API_BASE).replace(/\/+$/, '');
    let lang = String(deps.lang || 'zh-CN');
    let disposed = false;

    const getHostTransportObj = () => {
      try {
        if (typeof globalThis !== 'undefined' && globalThis.__AGContextMeterHostTransport && typeof globalThis.__AGContextMeterHostTransport.invoke === 'function') {
          return globalThis.__AGContextMeterHostTransport;
        }
      } catch { }
      try {
        if (win?.__AGContextMeterHostTransport && typeof win.__AGContextMeterHostTransport.invoke === 'function') {
          return win.__AGContextMeterHostTransport;
        }
      } catch { }
      return null;
    };

    const tx = (key, vars = null) => {
      if (typeof deps.t === 'function') {
        try {
          const out = deps.t(key, vars, lang);
          if (typeof out === 'string' && out && out !== key) return formatParams(out, vars);
        } catch { }
      }
      try {
        if (typeof tForLang === 'function') {
          const out = tForLang(lang, key, vars);
          if (typeof out === 'string' && out && out !== key) return formatParams(out, vars);
        }
      } catch { }
      try {
        if (typeof t === 'function') {
          const out = t(key, vars);
          if (typeof out === 'string' && out && out !== key) return formatParams(out, vars);
        }
      } catch { }
      return formatParams(FALLBACK_EN[key] || key, vars);
    };

    const ex = (key, vars = null) => {
      const lk = resolveExtraLocaleKey(lang);
      const pack = EXTRA_I18N[lk] || EXTRA_I18N.en;
      const tpl = pack[key] || EXTRA_I18N.en[key] || key;
      return formatParams(tpl, vars);
    };

    const openViaTempAnchor = (target) => {
      if (doc && typeof doc.createElement === 'function' && (doc.body || doc.documentElement)) {
        try {
          const a = doc.createElement('a');
          a.href = target;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          a.style.display = 'none';
          const container = doc.body || doc.documentElement;
          container.appendChild(a);
          a.click();
          try { a.remove(); } catch { }
          return true;
        } catch { }
      }
      try {
        if (typeof win?.open === 'function') {
          win.open(target, '_blank', 'noopener,noreferrer');
          return true;
        }
      } catch { }
      return false;
    };

    const invokeTransportExternal = (target) => {
      const ht = getHostTransportObj();
      if (!ht) return null;
      try {
        const res = ht.invoke('/open-external', { url: target });
        if (res && typeof res.then === 'function') {
          res.then((out) => {
            if (out && out.ok === false) {
              if (typeof win?.contextMeterAPI?.openExternal === 'function') {
                Promise.resolve(win.contextMeterAPI.openExternal(target)).then((r2) => {
                  if (r2 && r2.ok === false) openViaTempAnchor(target);
                }).catch(() => openViaTempAnchor(target));
              } else {
                openViaTempAnchor(target);
              }
            }
          }).catch(() => openViaTempAnchor(target));
        }
        return true;
      } catch {
        return false;
      }
    };

    /**
     * 安全外链打开：依次尝试 deps.onOpenExternal -> HostTransport /open-external -> contextMeterAPI.openExternal -> 临时 <a> 点击兜底。
     */
    const openExternalSafe = (url) => {
      const target = String(url || '').trim();
      if (!SAFE_URL_RE.test(target)) return false;

      if (typeof deps.onOpenExternal === 'function') {
        try {
          const out = deps.onOpenExternal(target);
          if (out === false) {
            // 显式返回 false 时继续走下一级桥接
          } else if (out && typeof out.then === 'function') {
            out.then((resolved) => {
              if (resolved === false || (resolved && resolved.ok === false)) {
                if (!invokeTransportExternal(target)) openViaTempAnchor(target);
              }
            }).catch(() => {
              if (!invokeTransportExternal(target)) openViaTempAnchor(target);
            });
            return true;
          } else {
            return true;
          }
        } catch { }
      }

      if (invokeTransportExternal(target)) return true;

      try {
        if (typeof win?.contextMeterAPI?.openExternal === 'function') {
          const ipcRes = win.contextMeterAPI.openExternal(target);
          if (ipcRes && typeof ipcRes.then === 'function') {
            ipcRes.then((r) => {
              if (r && r.ok === false) openViaTempAnchor(target);
            }).catch(() => openViaTempAnchor(target));
          }
          return true;
        }
      } catch { }

      return openViaTempAnchor(target);
    };

    // === 真实 #161 状态库（仅使用真实缓存与实况接口，零假种子数据） ===
    const cachedFeed = safeStorageGet(storage, STORAGE_KEYS.CACHE);
    const persistedVotes = safeStorageGet(storage, STORAGE_KEYS.VOTES) || {};
    const persistedGeom = safeStorageGet(storage, STORAGE_KEYS.CARD_GEOM) || {};

    const hydratedComments = Array.isArray(cachedFeed?.comments)
      ? cachedFeed.comments.map((item) => normalizeRealComment(item)).filter(Boolean).slice(0, FEED_LIMIT)
      : [];

    const storeState = {
      comments: hydratedComments,
      totalComments: Number.isFinite(Number(cachedFeed?.totalComments)) ? Math.max(0, Number(cachedFeed.totalComments)) : hydratedComments.length,
      syncedAt: Number.isFinite(Number(cachedFeed?.syncedAt)) ? Number(cachedFeed.syncedAt) : 0,
      issueEtag: typeof cachedFeed?.issueEtag === 'string' ? cachedFeed.issueEtag : '',
      lastPageUrl: typeof cachedFeed?.lastPageUrl === 'string' ? cachedFeed.lastPageUrl : '',
      lastPageEtag: typeof cachedFeed?.lastPageEtag === 'string' ? cachedFeed.lastPageEtag : '',
      syncStatus: hydratedComments.length ? 'synced' : 'idle', // idle | loading | synced | error
      syncError: '',
      authReady: null, // null | true | false
      authLogin: '',
      showAuthPrompt: false,
      authInProgress: false,
      authSessionId: '',
      authUserCode: '',
      authVerificationUri: '',
      pendingFormattedBody: '',
      posting: false,
      localLikedIds: (persistedVotes.comments && typeof persistedVotes.comments === 'object') ? { ...persistedVotes.comments } : {},
      channel: 'all',
      composerChannel: 'pain',
      sortMode: 'latest',
      selectedCommentId: null,
      activeTicketCommentId: null,
      paused: false,
      draft: ''
    };

    const viewState = {
      fullPageOpen: false,
      floatingOpen: false,
      floatingCollapsed: Boolean(persistedGeom.collapsed),
      cardLeft: Number.isFinite(Number(persistedGeom.left)) ? Number(persistedGeom.left) : null,
      cardTop: Number.isFinite(Number(persistedGeom.top)) ? Number(persistedGeom.top) : null,
      cardWidth: Number.isFinite(Number(persistedGeom.width)) ? Number(persistedGeom.width) : 456,
      cardHeight: Number.isFinite(Number(persistedGeom.height)) ? Number(persistedGeom.height) : 528
    };

    function persistFeedCache() {
      safeStorageSet(storage, STORAGE_KEYS.CACHE, {
        issueNumber: ISSUE_NUMBER,
        totalComments: storeState.totalComments,
        syncedAt: storeState.syncedAt,
        issueEtag: storeState.issueEtag,
        lastPageUrl: storeState.lastPageUrl,
        lastPageEtag: storeState.lastPageEtag,
        comments: storeState.comments.slice(0, FEED_LIMIT)
      });
    }

    function persistLocalLikes() {
      safeStorageSet(storage, STORAGE_KEYS.VOTES, {
        comments: storeState.localLikedIds
      });
    }

    function persistCardGeom() {
      safeStorageSet(storage, STORAGE_KEYS.CARD_GEOM, {
        left: viewState.cardLeft,
        top: viewState.cardTop,
        width: viewState.cardWidth,
        height: viewState.cardHeight,
        collapsed: viewState.floatingCollapsed
      });
    }

    // === 前后端双通道拉取 GitHub Issue #161 最新真实楼层 ===
    let inFlightSyncPromise = null;
    let syncSeq = 0;
    let autoSyncTimer = null;
    let authPollTimer = null;

    async function fetchFeedViaFrontendFallback(force) {
      const fetchFn = typeof deps.fetch === 'function'
        ? deps.fetch
        : (typeof win?.fetch === 'function' ? win.fetch.bind(win) : (typeof fetch === 'function' ? fetch : null));
      if (!fetchFn) {
        return { ok: false, status: 0, reason: 'offline', message: tx('communityLounge.toastSyncFallback') };
      }

      const fetchJson = async (url, etagValue = '') => {
        const headers = { Accept: 'application/vnd.github+json' };
        if (!force && etagValue) headers['If-None-Match'] = etagValue;
        const controller = typeof AbortController === 'function' ? new AbortController() : null;
        const timer = controller ? setTimeout(() => { try { controller.abort(); } catch { } }, 6500) : null;
        try {
          const resp = await fetchFn(url, {
            method: 'GET',
            headers,
            signal: controller ? controller.signal : undefined
          });
          const nextEtag = resp?.headers?.get?.('etag') || '';
          if (resp?.status === 304) {
            return { ok: true, status: 304, etag: nextEtag || etagValue, data: null };
          }
          if (!resp?.ok) {
            return { ok: false, status: resp?.status || 0, etag: nextEtag, data: null };
          }
          const data = await resp.json();
          return { ok: true, status: resp.status || 200, etag: nextEtag, data };
        } catch {
          return { ok: false, status: 0, etag: '', data: null };
        } finally {
          if (timer) clearTimeout(timer);
        }
      };

      const issueEndpoint = `${apiBaseUrl}/repos/${REPO_FULL_NAME}/issues/${ISSUE_NUMBER}`;
      const issueRes = await fetchJson(issueEndpoint, storeState.issueEtag);
      if (issueRes.status === 304 && storeState.comments.length > 0) {
        return {
          ok: true,
          status: 304,
          notModified: true,
          totalComments: storeState.totalComments,
          syncedAt: Date.now(),
          issueEtag: issueRes.etag || storeState.issueEtag,
          comments: storeState.comments
        };
      }
      if (!issueRes.ok || !issueRes.data || typeof issueRes.data !== 'object') {
        return { ok: false, status: issueRes.status || 0, reason: 'fetch_issue_failed', message: tx('communityLounge.toastSyncFallback') };
      }

      const totalComments = Math.max(0, Number(issueRes.data.comments) || 0);
      const nextIssueEtag = issueRes.etag || storeState.issueEtag;
      const mergedMap = new Map();
      let nextLastPageUrl = '';
      let nextLastPageEtag = '';

      const ingestList = (arr, pageNum) => {
        if (!Array.isArray(arr)) return;
        arr.forEach((rawItem, idx) => {
          const floor = (pageNum - 1) * FEED_PER_PAGE + idx + 1;
          const norm = normalizeRealComment(rawItem, floor);
          if (norm) mergedMap.set(norm.commentId, norm);
        });
      };

      if (totalComments > 0) {
        const lastPage = Math.max(1, Math.ceil(totalComments / FEED_PER_PAGE));
        const lastPageUrl = `${apiBaseUrl}/repos/${REPO_FULL_NAME}/issues/${ISSUE_NUMBER}/comments?per_page=${FEED_PER_PAGE}&page=${lastPage}`;
        nextLastPageUrl = lastPageUrl;
        const reuseEtag = (!force && storeState.lastPageUrl === lastPageUrl && storeState.totalComments === totalComments)
          ? storeState.lastPageEtag
          : '';
        const lastRes = await fetchJson(lastPageUrl, reuseEtag);
        if (lastRes.status === 304 && storeState.comments.length > 0) {
          return {
            ok: true,
            status: 304,
            notModified: true,
            totalComments,
            syncedAt: Date.now(),
            issueEtag: nextIssueEtag,
            lastPageUrl,
            lastPageEtag: lastRes.etag || reuseEtag,
            comments: storeState.comments
          };
        }
        if (!lastRes.ok || !Array.isArray(lastRes.data)) {
          return { ok: false, status: lastRes.status || 0, reason: 'fetch_comments_failed', message: tx('communityLounge.toastSyncFallback') };
        }
        nextLastPageEtag = lastRes.etag || '';
        ingestList(lastRes.data, lastPage);

        if (lastPage > 1 && lastRes.data.length < FEED_PER_PAGE) {
          const prevPage = lastPage - 1;
          const prevUrl = `${apiBaseUrl}/repos/${REPO_FULL_NAME}/issues/${ISSUE_NUMBER}/comments?per_page=${FEED_PER_PAGE}&page=${prevPage}`;
          const prevRes = await fetchJson(prevUrl, '');
          if (prevRes.ok && Array.isArray(prevRes.data)) {
            ingestList(prevRes.data, prevPage);
          }
        }
      }

      const comments = Array.from(mergedMap.values())
        .sort((a, b) => (b.createdMs - a.createdMs) || (b.commentId - a.commentId))
        .slice(0, FEED_LIMIT);

      return {
        ok: true,
        status: 200,
        issueNumber: ISSUE_NUMBER,
        issueUrl: ISSUE_URL,
        totalComments,
        syncedAt: Date.now(),
        fromCache: false,
        issueEtag: nextIssueEtag,
        lastPageUrl: nextLastPageUrl,
        lastPageEtag: nextLastPageEtag,
        comments
      };
    }

    async function fetchFeedFromBestChannel(force) {
      if (typeof deps.fetchLoungeFeed === 'function') {
        return await deps.fetchLoungeFeed({ force, limit: FEED_LIMIT, perPage: FEED_PER_PAGE });
      }
      const ht = getHostTransportObj();
      if (ht) {
        try {
          const res = await ht.invoke('/community-lounge-feed', { force, limit: FEED_LIMIT, perPage: FEED_PER_PAGE });
          if (res && typeof res === 'object' && res.code !== 'UNSUPPORTED_IN_IDE_HOST') {
            return res;
          }
        } catch { }
      }
      if (typeof win?.contextMeterAPI?.getCommunityLoungeFeed === 'function') {
        try {
          const res = await win.contextMeterAPI.getCommunityLoungeFeed({ force, limit: FEED_LIMIT, perPage: FEED_PER_PAGE });
          if (res && typeof res === 'object') return res;
        } catch { }
      }
      return await fetchFeedViaFrontendFallback(force);
    }

    async function syncGithub161(opts = {}) {
      const options = (opts && typeof opts === 'object') ? opts : {};
      const force = options.force === true;
      if (inFlightSyncPromise && !force) {
        return await inFlightSyncPromise;
      }

      const mySeq = ++syncSeq;
      const prevStatus = storeState.syncStatus;
      storeState.syncStatus = 'loading';
      storeState.syncError = '';
      if (!storeState.comments.length || prevStatus !== 'synced') {
        rerenderActiveSurfaces();
      } else {
        updateSyncIndicatorOnly();
      }

      const task = (async () => {
        try {
          const res = await fetchFeedFromBestChannel(force);
          if (disposed || mySeq !== syncSeq) {
            return { ok: false, stale: true, message: '' };
          }
          if (res && typeof res.authReady === 'boolean') {
            storeState.authReady = res.authReady;
          }
          if (res && typeof res.authLogin === 'string' && res.authLogin.trim()) {
            storeState.authLogin = res.authLogin.trim();
          }

          if (res && res.ok) {
            const nowMs = Number.isFinite(Number(res.syncedAt)) ? Number(res.syncedAt) : Date.now();
            if (typeof res.issueEtag === 'string' && res.issueEtag) storeState.issueEtag = res.issueEtag;
            if (typeof res.lastPageUrl === 'string' && res.lastPageUrl) storeState.lastPageUrl = res.lastPageUrl;
            if (typeof res.lastPageEtag === 'string' && res.lastPageEtag) storeState.lastPageEtag = res.lastPageEtag;

            if (res.notModified === true || res.status === 304) {
              storeState.syncedAt = nowMs;
              storeState.syncStatus = 'synced';
              persistFeedCache();
              rerenderActiveSurfaces();
              return { ok: true, status: 304, added: 0, totalComments: storeState.totalComments, message: tx('communityLounge.toastSync304') };
            }

            const rawList = Array.isArray(res.comments) ? res.comments : [];
            const prevIds = new Set(storeState.comments.map((c) => c.id));
            const normalized = rawList.map((item) => normalizeRealComment(item)).filter(Boolean)
              .sort((a, b) => (b.createdMs - a.createdMs) || (b.commentId - a.commentId))
              .slice(0, FEED_LIMIT);
            let added = 0;
            for (const c of normalized) {
              if (!prevIds.has(c.id)) added += 1;
            }
            storeState.comments = normalized;
            storeState.totalComments = Number.isFinite(Number(res.totalComments))
              ? Math.max(normalized.length, Number(res.totalComments))
              : normalized.length;
            storeState.syncedAt = nowMs;
            storeState.syncStatus = 'synced';
            storeState.syncError = '';
            persistFeedCache();
            rerenderActiveSurfaces();
            return {
              ok: true,
              status: Number(res.status) || 200,
              added,
              count: normalized.length,
              totalComments: storeState.totalComments,
              message: tx('communityLounge.toastSyncAdded', { count: normalized.length })
            };
          }

          storeState.syncStatus = storeState.comments.length ? 'synced' : 'error';
          storeState.syncError = String(res?.message || res?.reason || tx('communityLounge.toastSyncFallback'));
          rerenderActiveSurfaces();
          return {
            ok: false,
            status: Number(res?.status) || 0,
            reason: res?.reason || 'sync_failed',
            message: storeState.syncError
          };
        } catch (err) {
          if (disposed || mySeq !== syncSeq) {
            return { ok: false, stale: true, message: '' };
          }
          storeState.syncStatus = storeState.comments.length ? 'synced' : 'error';
          storeState.syncError = String(err?.message || tx('communityLounge.toastSyncFallback'));
          rerenderActiveSurfaces();
          return { ok: false, status: 0, reason: 'sync_exception', message: storeState.syncError };
        }
      })();

      inFlightSyncPromise = task;
      task.finally(() => {
        if (inFlightSyncPromise === task) inFlightSyncPromise = null;
      });
      return await task;
    }

    function ensureAutoSyncLoop() {
      const active = viewState.fullPageOpen || viewState.floatingOpen;
      if (!active || disposed) {
        if (autoSyncTimer) {
          clearInterval(autoSyncTimer);
          autoSyncTimer = null;
        }
        return;
      }
      if (autoSyncTimer) return;
      autoSyncTimer = setInterval(() => {
        if (disposed) return;
        if (!viewState.fullPageOpen && !viewState.floatingOpen) return;
        if (doc?.visibilityState === 'hidden') return;
        void syncGithub161({ force: false, silent: true });
      }, AUTO_SYNC_INTERVAL_MS);
    }

    // === 真实直发 GitHub #161 与免密浏览器 OAuth 授权联动 ===
    async function submitCommentToBackend(formattedBody) {
      if (typeof deps.postLoungeComment === 'function') {
        return await deps.postLoungeComment({ body: formattedBody });
      }
      const ht = getHostTransportObj();
      if (ht) {
        try {
          const res = await ht.invoke('/community-lounge-comment', { body: formattedBody });
          if (res && typeof res === 'object' && res.code !== 'UNSUPPORTED_IN_IDE_HOST') {
            return res;
          }
        } catch (err) {
          return { ok: false, reason: 'transport_error', message: err?.message || 'transport_failed' };
        }
      }
      if (typeof win?.contextMeterAPI?.postCommunityLoungeComment === 'function') {
        try {
          const res = await win.contextMeterAPI.postCommunityLoungeComment({ body: formattedBody });
          if (res && typeof res === 'object') return res;
        } catch (err) {
          return { ok: false, reason: 'ipc_error', message: err?.message || 'ipc_failed' };
        }
      }
      return { ok: false, reason: 'auth_required', message: ex('authNeededTitle') };
    }

    async function startGithubAuthViaBackend() {
      if (typeof deps.startGithubAuth === 'function') {
        return await deps.startGithubAuth({ autoOpenBrowser: false });
      }
      const ht = getHostTransportObj();
      if (ht) {
        try {
          return await ht.invoke('/community-auth-start', { autoOpenBrowser: false });
        } catch { }
      }
      if (typeof win?.contextMeterAPI?.startCommunityGithubAuth === 'function') {
        try {
          return await win.contextMeterAPI.startCommunityGithubAuth({ autoOpenBrowser: false });
        } catch { }
      }
      return { ok: false, reason: 'auth_unavailable' };
    }

    async function pollGithubAuthViaBackend(sessionId) {
      if (typeof deps.pollGithubAuth === 'function') {
        return await deps.pollGithubAuth({ sessionId });
      }
      const ht = getHostTransportObj();
      if (ht) {
        try {
          return await ht.invoke('/community-auth-poll', { sessionId });
        } catch { }
      }
      if (typeof win?.contextMeterAPI?.pollCommunityGithubAuth === 'function') {
        try {
          return await win.contextMeterAPI.pollCommunityGithubAuth({ sessionId });
        } catch { }
      }
      return { ok: false, status: 'error', reason: 'poll_unavailable' };
    }

    function cancelGithubAuthFlow() {
      if (authPollTimer) {
        clearTimeout(authPollTimer);
        authPollTimer = null;
      }
      const sid = storeState.authSessionId;
      storeState.authInProgress = false;
      storeState.authSessionId = '';
      storeState.authUserCode = '';
      storeState.authVerificationUri = '';
      if (sid) {
        const ht = getHostTransportObj();
        if (typeof deps.cancelGithubAuth === 'function') {
          try { void deps.cancelGithubAuth({ sessionId: sid }); } catch { }
        } else if (ht) {
          try { void ht.invoke('/community-auth-cancel', { sessionId: sid }); } catch { }
        } else if (typeof win?.contextMeterAPI?.cancelCommunityGithubAuth === 'function') {
          try { void win.contextMeterAPI.cancelCommunityGithubAuth({ sessionId: sid }); } catch { }
        }
      }
      rerenderActiveSurfaces();
    }

    function formatOutgoingCommentBody(cleanText, channelId) {
      const ch = CHANNEL_MAP[channelId] && channelId !== 'all' ? CHANNEL_MAP[channelId] : CHANNEL_MAP.pain;
      const chName = tx(ch.labelKey);
      return `**[${chName}]** ${cleanText}`;
    }

    async function postMessage({ body, channel }, surfaceEl = null) {
      const raw = String(body == null ? '' : body).trim();
      if (SENSITIVE_RE.test(raw)) {
        return { ok: false, reason: 'sensitive', message: tx('communityLounge.toastSensitive') };
      }
      const clean = sanitizePlainText(raw, MAX_BODY_LEN);
      if (!clean) {
        return { ok: false, reason: 'empty', message: tx('communityLounge.toastEmpty') };
      }
      const chId = CHANNEL_MAP[channel] && channel !== 'all' ? channel : classifyChannel(clean);
      const formattedBody = formatOutgoingCommentBody(clean, chId);
      if (formattedBody.length > MAX_BODY_LEN) {
        return { ok: false, reason: 'body_too_long', message: ex('toastBodyTooLong') };
      }

      storeState.posting = true;
      rerenderActiveSurfaces();
      let res;
      try {
        res = await submitCommentToBackend(formattedBody);
      } finally {
        storeState.posting = false;
      }

      if (res && res.ok && res.comment) {
        const nextFloor = Math.max(storeState.totalComments, storeState.comments.length) + 1;
        const norm = normalizeRealComment({
          ...res.comment,
          floor: res.comment.floor || nextFloor,
          isFresh: true
        }, nextFloor);
        if (norm) {
          storeState.comments = [norm, ...storeState.comments.filter((c) => c.id !== norm.id)].slice(0, FEED_LIMIT);
          storeState.totalComments = Math.max(storeState.totalComments + 1, storeState.comments.length);
          storeState.syncedAt = Date.now();
          storeState.syncStatus = 'synced';
          storeState.authReady = true;
          if (!storeState.authLogin && norm.author) storeState.authLogin = norm.author;
          storeState.showAuthPrompt = false;
          storeState.pendingFormattedBody = '';
          storeState.draft = '';
          if (storeState.channel !== 'all' && storeState.channel !== norm.channel) {
            storeState.channel = norm.channel;
          }
          storeState.selectedCommentId = norm.id;
          persistFeedCache();
        }
        rerenderActiveSurfaces();
        const toastTarget = surfaceEl || (viewState.fullPageOpen ? pageEl : floatingEl);
        if (toastTarget && norm) {
          showToastOn(toastTarget, ex('toastPostedReal'), {
            actionLabel: ex('toastViewFloor'),
            onAction: () => openExternalSafe(norm.htmlUrl)
          });
        }
        return { ok: true, comment: norm };
      }

      const reason = String(res?.reason || 'post_failed');
      if (reason === 'auth_required' || reason === 'auth_failed') {
        storeState.authReady = false;
        storeState.showAuthPrompt = true;
        storeState.pendingFormattedBody = formattedBody;
        rerenderActiveSurfaces();
        return { ok: false, reason, message: ex('authNeededTitle') };
      }

      rerenderActiveSurfaces();
      const errMsg = ex('toastPostFailed', { msg: res?.message || reason });
      const toastTarget = surfaceEl || (viewState.fullPageOpen ? pageEl : floatingEl);
      if (toastTarget) showToastOn(toastTarget, errMsg);
      return { ok: false, reason, message: errMsg };
    }

    async function triggerPasswordlessAuth(surfaceEl) {
      if (storeState.authInProgress) return;
      storeState.authInProgress = true;
      storeState.showAuthPrompt = true;
      rerenderActiveSurfaces();

      const res = await startGithubAuthViaBackend();
      if (disposed) return;

      if (!res || !res.ok) {
        storeState.authInProgress = false;
        rerenderActiveSurfaces();
        showToastOn(surfaceEl, ex('authFailed'));
        return;
      }

      if (res.status === 'authorized') {
        storeState.authInProgress = false;
        storeState.authReady = true;
        storeState.authLogin = res.login || storeState.authLogin;
        storeState.showAuthPrompt = false;
        rerenderActiveSurfaces();
        if (storeState.draft.trim()) {
          showToastOn(surfaceEl, ex('authSuccessAutoPost', { login: storeState.authLogin || 'GitHub' }));
          await postMessage({ body: storeState.draft, channel: storeState.composerChannel }, surfaceEl);
        } else {
          showToastOn(surfaceEl, ex('authSuccessOnly', { login: storeState.authLogin || 'GitHub' }));
        }
        return;
      }

      storeState.authSessionId = String(res.sessionId || '');
      storeState.authUserCode = String(res.userCode || '');
      storeState.authVerificationUri = String(res.verificationUri || 'https://github.com/login/device');
      if (storeState.authUserCode) {
        try { await win?.navigator?.clipboard?.writeText?.(storeState.authUserCode); } catch { }
      }
      openExternalSafe(storeState.authVerificationUri);
      rerenderActiveSurfaces();

      const scheduleNextPoll = (delaySec) => {
        if (disposed || !storeState.authInProgress || !storeState.authSessionId) return;
        const ms = Math.max(800, Math.min(15000, Math.round((Number(delaySec) || 3) * 1000)));
        authPollTimer = setTimeout(async () => {
          authPollTimer = null;
          if (disposed || !storeState.authInProgress || !storeState.authSessionId) return;
          const pollRes = await pollGithubAuthViaBackend(storeState.authSessionId);
          if (disposed || !storeState.authInProgress) return;
          if (pollRes && pollRes.status === 'authorized') {
            storeState.authInProgress = false;
            storeState.authSessionId = '';
            storeState.authUserCode = '';
            storeState.authReady = true;
            storeState.authLogin = pollRes.login || storeState.authLogin;
            storeState.showAuthPrompt = false;
            rerenderActiveSurfaces();
            if (storeState.draft.trim()) {
              showToastOn(surfaceEl, ex('authSuccessAutoPost', { login: storeState.authLogin || 'GitHub' }));
              await postMessage({ body: storeState.draft, channel: storeState.composerChannel }, surfaceEl);
            } else {
              showToastOn(surfaceEl, ex('authSuccessOnly', { login: storeState.authLogin || 'GitHub' }));
            }
            return;
          }
          if (pollRes && pollRes.status === 'pending') {
            scheduleNextPoll(pollRes.intervalSec || 3);
            return;
          }
          storeState.authInProgress = false;
          storeState.authSessionId = '';
          storeState.authUserCode = '';
          rerenderActiveSurfaces();
          showToastOn(surfaceEl, ex('authFailed'));
        }, ms);
      };

      scheduleNextPoll(res.intervalSec || 3);
    }

    function formatRelativeTime(ts) {
      const diff = Math.max(0, Math.floor((Date.now() - Number(ts || 0)) / 1000));
      if (diff < 50) return tx('communityLounge.timeJustNow');
      if (diff < 3600) return tx('communityLounge.timeMinAgo', { n: Math.max(1, Math.floor(diff / 60)) });
      if (diff < 86400) return tx('communityLounge.timeHourAgo', { n: Math.floor(diff / 3600) });
      return tx('communityLounge.timeDayAgo', { n: Math.floor(diff / 86400) });
    }

    function formatSyncClock(ts) {
      if (!ts) return '';
      try {
        const d = new Date(ts);
        const hh = String(d.getHours()).padStart(2, '0');
        const mm = String(d.getMinutes()).padStart(2, '0');
        return `${hh}:${mm}`;
      } catch {
        return formatRelativeTime(ts);
      }
    }

    // === 主题实时同步 ===
    function resolveLightTheme() {
      try {
        if (typeof deps.resolveTheme === 'function') {
          const r = String(deps.resolveTheme() || '').toLowerCase();
          if (r === 'light' || r === 'dark') return r === 'light';
        }
        const de = doc?.documentElement;
        const body = doc?.body;
        const meter = doc?.getElementById?.('ag-context-meter');
        const panelTone = meter?.getAttribute?.('data-panel-tone');
        if (panelTone === 'light' || panelTone === 'dark') return panelTone === 'light';
        const meterMode = meter?.getAttribute?.('data-theme');
        if (meterMode === 'light' || meterMode === 'dark') return meterMode === 'light';
        const hostAttr = String(
          body?.getAttribute?.('data-host-theme')
          || de?.getAttribute?.('data-theme')
          || body?.getAttribute?.('data-theme')
          || ''
        ).toLowerCase();
        if (hostAttr === 'light' || hostAttr === 'dark') return hostAttr === 'light';
        const cls = `${de?.className || ''} ${body?.className || ''}`.toLowerCase();
        if (/(^|\s)(light|theme-light|vscode-light)(\s|$)/.test(cls)) return true;
        if (/(^|\s)(dark|theme-dark|vscode-dark)(\s|$)/.test(cls)) return false;
        const bg = body && typeof win?.getComputedStyle === 'function' ? win.getComputedStyle(body).backgroundColor : '';
        const lum = parseCssLuminance(bg);
        if (lum != null) return lum > 0.35;
      } catch { }
      return false;
    }

    // === DOM 引用与观察器 ===
    let sidebarBtnEl = null;
    let sidebarRowEl = null;
    let boundSidebarContainer = null;
    let pageEl = null;
    let floatingEl = null;
    let savedFocusEl = null;
    let themeObserver = null;
    let sidebarObserver = null;
    let sidebarMutationRafId = 0;
    let lastSyncedThemeSig = '';
    let isInternalMount = false;
    let segDisposers = [];
    let activeToastTimers = [];
    let activeDropdownCloser = null;

    function disposeSegs() {
      for (const fn of segDisposers) {
        try { fn(); } catch { }
      }
      segDisposers = [];
    }

    function closeOpenDropdown() {
      if (typeof activeDropdownCloser === 'function') {
        const fn = activeDropdownCloser;
        activeDropdownCloser = null;
        try { fn(); } catch { }
        return true;
      }
      return false;
    }

    function showToastOn(rootEl, msg, opts = {}) {
      if (!rootEl) return;
      const toast = rootEl.querySelector?.('.ag-cl-toast');
      if (!toast) return;
      toast.replaceChildren();
      const txtSpan = doc.createElement('span');
      txtSpan.textContent = sanitizePlainText(msg, 120);
      toast.appendChild(txtSpan);
      if (opts && opts.actionLabel && typeof opts.onAction === 'function') {
        const actBtn = doc.createElement('button');
        actBtn.type = 'button';
        actBtn.className = 'ag-cl-toast-link';
        actBtn.textContent = String(opts.actionLabel);
        actBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          opts.onAction();
        });
        toast.appendChild(actBtn);
      }
      toast.classList.add('is-visible');
      const tid = setTimeout(() => {
        try { toast.classList.remove('is-visible'); } catch { }
      }, opts && opts.actionLabel ? 5000 : 2600);
      activeToastTimers.push(tid);
    }

    function updateSyncIndicatorOnly() {
      if (!pageEl) return;
      const pill = pageEl.querySelector?.('[data-action="open-issue-161-status"]');
      if (!pill) return;
      populateSyncPill(pill);
    }

    function populateSyncPill(pill) {
      pill.replaceChildren();
      pill.classList.remove('is-online', 'is-syncing', 'is-offline');
      if (storeState.syncStatus === 'loading') {
        pill.classList.add('is-syncing');
        pill.appendChild(createSvg(doc, 'refresh', 11, 'ag-cl-sync-spinner'));
        const sp = doc.createElement('span');
        sp.textContent = ex('statusSyncing');
        pill.appendChild(sp);
        return;
      }
      if (storeState.syncStatus === 'synced' && storeState.syncedAt > 0) {
        pill.classList.add('is-online');
        const dot = doc.createElement('span');
        dot.className = 'ag-cl-sync-dot';
        dot.setAttribute('aria-hidden', 'true');
        pill.appendChild(dot);
        const sp = doc.createElement('span');
        sp.textContent = ex('statusSynced', {
          total: storeState.totalComments,
          time: formatSyncClock(storeState.syncedAt)
        });
        pill.appendChild(sp);
        return;
      }
      pill.classList.add('is-offline');
      const dot = doc.createElement('span');
      dot.className = 'ag-cl-sync-dot';
      dot.setAttribute('aria-hidden', 'true');
      pill.appendChild(dot);
      const sp = doc.createElement('span');
      sp.textContent = ex('statusOffline');
      pill.appendChild(sp);
    }

    function syncSidebarBtnGeometryAndTheme(btn, refBtn, isLight) {
      if (!btn || !btn.style) return;
      btn.setAttribute('data-ag-cl-theme', isLight ? 'light' : 'dark');
      const getCS = typeof win?.getComputedStyle === 'function'
        ? (el) => { try { return win.getComputedStyle(el); } catch { return null; } }
        : () => null;

      if (refBtn) {
        const cs = getCS(refBtn);
        const refLabel = refBtn.querySelector?.('span.truncate, span:last-of-type') || null;
        const refLabelCs = refLabel ? getCS(refLabel) : null;
        const refSvg = refBtn.querySelector?.('svg') || null;
        const refSvgCs = refSvg ? getCS(refSvg) : null;
        const pickText = (k) => (refLabelCs && refLabelCs[k]) || (cs && cs[k]) || '';
        const pickBox = (k) => (cs && cs[k]) || '';

        const setImp = (kebab, val) => {
          if (!val) return;
          try { btn.style.setProperty(kebab, String(val), 'important'); } catch { }
        };
        setImp('font-family', pickText('fontFamily'));
        setImp('font-size', pickText('fontSize'));
        const fwNum = Number.parseInt(pickText('fontWeight'), 10);
        setImp('font-weight', Number.isFinite(fwNum) ? String(Math.min(500, fwNum)) : '400');
        setImp('line-height', pickText('lineHeight'));
        setImp('letter-spacing', pickText('letterSpacing'));
        setImp('padding-top', pickBox('paddingTop'));
        setImp('padding-right', pickBox('paddingRight'));
        setImp('padding-bottom', pickBox('paddingBottom'));
        setImp('padding-left', pickBox('paddingLeft'));
        setImp('border-radius', pickBox('borderRadius'));

        const rawGap = Number.parseFloat(pickBox('gap') || pickBox('columnGap') || '');
        const safeGap = (Number.isFinite(rawGap) && rawGap >= 6 && rawGap <= 12) ? `${rawGap}px` : '8px';
        btn.style.setProperty('--ag-cl-nav-gap', safeGap);

        const hVal = Number.parseFloat(pickBox('height') || '');
        if (Number.isFinite(hVal) && hVal >= 24) {
          setImp('min-height', `${Math.round(hVal)}px`);
        }

        const iconSz = Math.max(14, Math.min(18, Math.round(Number.parseFloat(refSvgCs?.width || refSvg?.getAttribute?.('width') || '16') || 16)));
        const svgEl = btn.querySelector?.('.ag-sidebar-community-icon');
        if (svgEl) {
          svgEl.setAttribute('width', String(iconSz));
          svgEl.setAttribute('height', String(iconSz));
        }
      }

      const btnCs = getCS(btn);
      const hostFg = btnCs?.getPropertyValue?.('--foreground')?.trim() || '';
      const hostSecFg = btnCs?.getPropertyValue?.('--secondary-foreground')?.trim() || '';
      const hostSbSec = btnCs?.getPropertyValue?.('--sidebar-secondary')?.trim() || '';
      const hostSbMuted = btnCs?.getPropertyValue?.('--sidebar-muted')?.trim() || '';
      const fgLum = parseCssLuminance(hostFg);
      const secLum = parseCssLuminance(hostSecFg);
      const fgValid = Boolean(hostFg) && (fgLum == null ? true : (isLight ? fgLum < 0.45 : fgLum > 0.45));
      const secValid = Boolean(hostSecFg) && (secLum == null ? true : (isLight ? secLum < 0.55 : secLum > 0.35));
      const hasSbSec = Boolean(hostSbSec && hostSbSec !== 'transparent' && hostSbSec !== 'rgba(0, 0, 0, 0)');
      const hasSbMuted = Boolean(hostSbMuted && hostSbMuted !== 'transparent' && hostSbMuted !== 'rgba(0, 0, 0, 0)');

      if (fgValid) btn.style.removeProperty('--ag-cl-nav-active-color');
      else btn.style.setProperty('--ag-cl-nav-active-color', isLight ? '#0a0a0c' : '#f4f4f5');

      if (secValid) btn.style.removeProperty('--ag-cl-nav-inactive-color');
      else btn.style.setProperty('--ag-cl-nav-inactive-color', isLight ? '#3f3f46' : '#a1a1aa');

      if (hasSbSec) btn.style.removeProperty('--ag-cl-nav-active-bg');
      else btn.style.setProperty('--ag-cl-nav-active-bg', isLight ? 'rgba(10, 10, 12, 0.08)' : 'rgba(255, 255, 255, 0.09)');

      if (hasSbMuted) btn.style.removeProperty('--ag-cl-nav-hover-bg');
      else btn.style.setProperty('--ag-cl-nav-hover-bg', isLight ? 'rgba(10, 10, 12, 0.045)' : 'rgba(255, 255, 255, 0.055)');
    }

    function syncAllThemes() {
      if (disposed || !doc) return;
      const isLight = resolveLightTheme();
      const themeVal = isLight ? 'light' : 'dark';
      if (sidebarBtnEl) {
        const anchor = findSidebarCommunityAnchor(doc);
        syncSidebarBtnGeometryAndTheme(sidebarBtnEl, anchor?.referenceBtn || null, isLight);
      }
      if (pageEl) pageEl.setAttribute('data-ag-theme', themeVal);
      if (floatingEl) floatingEl.setAttribute('data-ag-theme', themeVal);
    }

    function muteOtherSidebarItems() {
      if (!boundSidebarContainer) return;
      boundSidebarContainer.setAttribute?.('data-ag-community-active', 'true');
      const items = Array.from(boundSidebarContainer.querySelectorAll?.('button, a, [role="button"], [role="listitem"]') || []);
      for (const item of items) {
        if (!item || item === sidebarBtnEl) continue;
        const hadCur = item.getAttribute?.('aria-current');
        const hadSel = item.getAttribute?.('aria-selected');
        const hadAct = item.getAttribute?.('data-active');
        const activeClasses = ['bg-sidebar-secondary', 'bg-sidebar-accent', 'bg-accent', 'active', 'is-active', 'selected']
          .filter((c) => item.classList?.contains?.(c));
        if (hadCur === 'page' || hadSel === 'true' || hadAct === 'true' || activeClasses.length > 0) {
          item.setAttribute?.('data-ag-cl-muted', 'true');
          if (hadCur) item.setAttribute?.('data-ag-cl-prev-current', hadCur);
          if (hadSel) item.setAttribute?.('data-ag-cl-prev-selected', hadSel);
          if (hadAct) item.setAttribute?.('data-ag-cl-prev-active', hadAct);
          if (activeClasses.length > 0) {
            item.setAttribute?.('data-ag-cl-prev-cls', activeClasses.join(' '));
            for (const c of activeClasses) item.classList?.remove?.(c);
          }
          if (hadCur === 'page') item.setAttribute?.('aria-current', 'false');
          if (hadSel === 'true') item.setAttribute?.('aria-selected', 'false');
          if (hadAct === 'true') item.setAttribute?.('data-active', 'false');
        }
      }
    }

    function restoreMutedSidebarItems(restoreHighlight) {
      if (!boundSidebarContainer) return;
      boundSidebarContainer.removeAttribute?.('data-ag-community-active');
      const muted = Array.from(boundSidebarContainer.querySelectorAll?.('[data-ag-cl-muted="true"]') || []);
      for (const item of muted) {
        const prevCur = item.getAttribute?.('data-ag-cl-prev-current');
        const prevSel = item.getAttribute?.('data-ag-cl-prev-selected');
        const prevAct = item.getAttribute?.('data-ag-cl-prev-active');
        const prevCls = item.getAttribute?.('data-ag-cl-prev-cls') || '';
        item.removeAttribute?.('data-ag-cl-muted');
        item.removeAttribute?.('data-ag-cl-prev-current');
        item.removeAttribute?.('data-ag-cl-prev-selected');
        item.removeAttribute?.('data-ag-cl-prev-active');
        item.removeAttribute?.('data-ag-cl-prev-cls');
        if (restoreHighlight) {
          if (prevCur) item.setAttribute?.('aria-current', prevCur);
          if (prevSel) item.setAttribute?.('aria-selected', prevSel);
          if (prevAct) item.setAttribute?.('data-active', prevAct);
          for (const c of prevCls.split(/\s+/).filter(Boolean)) item.classList?.add?.(c);
        }
      }
    }

    function syncTitlebarAndFullpageAttrs() {
      try {
        const insightsOpen = Boolean(doc?.getElementById?.('ag-context-insights-page') && !doc.getElementById('ag-context-insights-page').hidden);
        const profileOpen = Boolean(doc?.getElementById?.('ag-profile-home-page') && !doc.getElementById('ag-profile-home-page').hidden);
        const anyOpen = Boolean(viewState.fullPageOpen || insightsOpen || profileOpen);
        doc?.documentElement?.setAttribute?.('data-om-fullpage-active', anyOpen ? 'true' : 'false');
        if (viewState.fullPageOpen) {
          doc?.documentElement?.setAttribute?.('data-ag-community-fullpage', 'true');
        } else {
          doc?.documentElement?.removeAttribute?.('data-ag-community-fullpage');
        }
      } catch { }
      try {
        if (typeof globalThis?.AGInsightsAndViews?.syncStandaloneTitlebarMask === 'function') {
          globalThis.AGInsightsAndViews.syncStandaloneTitlebarMask(doc, win, viewState.fullPageOpen);
        }
      } catch { }
    }

    function closeSiblingFullPages() {
      try { win?.__agContextMeterViews?.closeContextDetails?.({ viaNativeNav: true }); } catch { }
      try { win?.__agContextMeterViews?.closeProfileHome?.({ viaNativeNav: true }); } catch { }
      try { deps.onBeforeOpenFullPage?.(); } catch { }
      try {
        const ins = doc?.getElementById?.('ag-context-insights-page');
        if (ins && !ins.hidden) ins.hidden = true;
        const prof = doc?.getElementById?.('ag-profile-home-page');
        if (prof && !prof.hidden) prof.hidden = true;
        const insBtn = doc?.getElementById?.('ag-sidebar-insights-btn');
        if (insBtn) {
          insBtn.setAttribute('data-active', 'false');
          insBtn.setAttribute('aria-current', 'false');
        }
      } catch { }
    }

    function positionFullPage() {
      if (!pageEl || !doc) return;
      const vw = Math.max(0, Math.round(Number(win?.innerWidth || doc?.documentElement?.clientWidth || 0) || 0));
      const vh = Math.max(0, Math.round(Number(win?.innerHeight || doc?.documentElement?.clientHeight || 0) || 0));
      let rect = null;
      try {
        if (typeof globalThis?.AGInsightsAndViews?.computeMainContentRect === 'function') {
          rect = globalThis.AGInsightsAndViews.computeMainContentRect(doc, win, boundSidebarContainer);
        }
      } catch { }
      if (!rect || !(rect.width > 0 && rect.height > 0)) {
        rect = computeFallbackMainRect(doc, win, boundSidebarContainer);
      }
      const left = Math.max(0, Math.round(Number(rect?.left) || 0));
      const top = Math.max(0, Math.round(Number(rect?.top) || 0));
      // 始终铺满到视口右边缘与下边缘，杜绝底部 28px 缝隙
      const width = vw > 0 ? Math.max(0, vw - left) : Math.max(0, Math.round(Number(rect?.width) || 0));
      const height = vh > 0 ? Math.max(0, vh - top) : Math.max(0, Math.round(Number(rect?.height) || 0));
      if (width > 0 && height > 0) {
        pageEl.style.setProperty('left', `${left}px`, 'important');
        pageEl.style.setProperty('top', `${top}px`, 'important');
        pageEl.style.setProperty('width', `${width}px`, 'important');
        pageEl.style.setProperty('height', `${height}px`, 'important');
        pageEl.style.setProperty('right', 'auto', 'important');
        pageEl.style.setProperty('bottom', 'auto', 'important');
      } else {
        pageEl.style.setProperty('left', `${left}px`, 'important');
        pageEl.style.setProperty('top', `${top}px`, 'important');
        pageEl.style.setProperty('right', '0px', 'important');
        pageEl.style.setProperty('bottom', '0px', 'important');
        pageEl.style.setProperty('width', 'auto', 'important');
        pageEl.style.setProperty('height', 'auto', 'important');
      }
    }

    function clampFloatingCardGeom() {
      const vw = Math.max(400, Number(win?.innerWidth || doc?.documentElement?.clientWidth || 1280));
      const vh = Math.max(360, Number(win?.innerHeight || doc?.documentElement?.clientHeight || 800));
      const minW = 340;
      const maxW = Math.max(minW, Math.min(920, vw - 24));
      const minH = 340;
      const maxH = Math.max(minH, Math.min(780, vh - 24));
      viewState.cardWidth = Math.max(minW, Math.min(maxW, Math.round(viewState.cardWidth || 456)));
      viewState.cardHeight = Math.max(minH, Math.min(maxH, Math.round(viewState.cardHeight || 528)));
      const effH = viewState.floatingCollapsed ? 36 : viewState.cardHeight;

      if (viewState.cardLeft === null || !Number.isFinite(viewState.cardLeft)) {
        viewState.cardLeft = Math.max(12, vw - viewState.cardWidth - 20);
      }
      if (viewState.cardTop === null || !Number.isFinite(viewState.cardTop)) {
        viewState.cardTop = Math.max(12, vh - effH - 20);
      }
      viewState.cardLeft = Math.max(8, Math.min(Math.max(8, vw - viewState.cardWidth - 8), Math.round(viewState.cardLeft)));
      viewState.cardTop = Math.max(8, Math.min(Math.max(8, vh - effH - 8), Math.round(viewState.cardTop)));
    }

    function applyFloatingCardGeom() {
      if (!floatingEl) return;
      clampFloatingCardGeom();
      floatingEl.setAttribute('data-collapsed', viewState.floatingCollapsed ? 'true' : 'false');
      floatingEl.style.left = `${viewState.cardLeft}px`;
      floatingEl.style.top = `${viewState.cardTop}px`;
      floatingEl.style.width = `${viewState.cardWidth}px`;
      if (viewState.floatingCollapsed) {
        floatingEl.style.height = '36px';
      } else {
        floatingEl.style.height = `${viewState.cardHeight}px`;
      }
    }

    /* === 公共 UI 零件工厂（纯 DOM textContent，无 innerHTML，无彩色 Emoji） === */
    function makePureXIconButton() {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'ag-cl-x-icon-btn';
      btn.setAttribute('data-ag-x-contact', 'true');
      const ariaTxt = tx('communityLounge.xContactAria');
      btn.setAttribute('aria-label', ariaTxt);
      btn.setAttribute('title', ariaTxt);
      btn.appendChild(createSvg(doc, 'x', 11));
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        openExternalSafe(AUTHOR_X_URL);
      });
      return btn;
    }

    function makeAvatar(author, avatarUrl = '', isMd = false) {
      const info = getAvatarInfo(author);
      const el = doc.createElement('span');
      el.className = isMd ? 'ag-cl-avatar is-md' : 'ag-cl-avatar';
      el.style.backgroundColor = info.bg;
      el.style.color = info.fg;
      el.setAttribute('aria-hidden', 'true');

      const fb = doc.createElement('span');
      fb.className = 'ag-cl-avatar-fallback';
      fb.textContent = info.initials;
      el.appendChild(fb);

      if (avatarUrl && SAFE_AVATAR_RE.test(avatarUrl)) {
        const img = doc.createElement('img');
        img.className = 'ag-cl-avatar-img';
        img.setAttribute('loading', 'lazy');
        img.setAttribute('decoding', 'async');
        img.setAttribute('referrerpolicy', 'no-referrer');
        img.alt = '';
        img.src = avatarUrl;
        img.addEventListener('error', () => {
          img.style.display = 'none';
          img.setAttribute('data-avatar-fallback', 'true');
        });
        el.appendChild(img);
      }
      return el;
    }

    function makeChannelBadge(channelId, short = false) {
      const ch = CHANNEL_MAP[channelId] || CHANNEL_MAP.pain;
      const b = doc.createElement('span');
      b.className = `ag-cl-badge is-${ch.tone}`;
      b.appendChild(createSvg(doc, ch.icon, 11));
      const sp = doc.createElement('span');
      sp.textContent = tx(short ? ch.shortKey : ch.labelKey);
      b.appendChild(sp);
      return b;
    }

    function makeFloorLinkBtn(c) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'ag-cl-floor-link';
      btn.setAttribute('data-action', 'open-floor-url');
      btn.setAttribute('data-floor-url', c.htmlUrl);
      btn.setAttribute('title', ex('floorLinkTitle'));
      const floorTag = c.floor ? `#L${c.floor}` : `#${ISSUE_NUMBER}`;
      const relTime = formatRelativeTime(c.createdMs);
      btn.textContent = `${floorTag} · ${relTime}`;
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        openExternalSafe(c.htmlUrl);
      });
      return btn;
    }

    function makeMagneticSeg(items, activeId, onPick, ariaLabel = '') {
      const seg = doc.createElement('div');
      seg.className = 'ag-cl-seg';
      seg.setAttribute('role', 'tablist');
      if (ariaLabel) seg.setAttribute('aria-label', ariaLabel);
      const thumb = doc.createElement('span');
      thumb.className = 'ag-cl-seg-thumb';
      thumb.setAttribute('aria-hidden', 'true');
      seg.appendChild(thumb);
      for (const item of items) {
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = item.id === activeId ? 'ag-cl-seg-btn is-active' : 'ag-cl-seg-btn';
        btn.setAttribute('role', 'tab');
        btn.setAttribute('aria-selected', item.id === activeId ? 'true' : 'false');
        btn.setAttribute('data-channel-tab', item.id);
        if (item.icon) btn.appendChild(createSvg(doc, item.icon, 11));
        const sp = doc.createElement('span');
        sp.textContent = item.label;
        btn.appendChild(sp);
        if (item.count !== undefined) {
          const cnt = doc.createElement('span');
          cnt.className = 'ag-cl-seg-count';
          cnt.textContent = String(item.count);
          btn.appendChild(cnt);
        }
        btn.addEventListener('click', () => onPick(item.id));
        seg.appendChild(btn);
      }
      segDisposers.push(bindMagneticSegment(seg, win));
      return seg;
    }

    function getFilteredData() {
      const allComments = storeState.comments;
      const counts = { all: allComments.length };
      for (const ch of CHANNELS) {
        if (ch.id !== 'all') counts[ch.id] = 0;
      }
      for (const c of allComments) {
        if (counts[c.channel] !== undefined) counts[c.channel] += 1;
      }
      let visible = allComments;
      if (storeState.channel !== 'all') {
        visible = visible.filter((c) => c.channel === storeState.channel);
      }
      const sorted = [...visible];
      if (storeState.sortMode === 'votes') {
        sorted.sort((a, b) => (b.reactionsCount - a.reactionsCount) || (b.createdMs - a.createdMs));
      } else {
        sorted.sort((a, b) => (b.createdMs - a.createdMs) || (b.commentId - a.commentId));
      }

      // 左侧「客户端痛点反哺榜单」：直接从 #161 真实评论提取 pain / quota 频道高赞前 5 条
      const realPainComments = allComments
        .filter((c) => c.channel === 'pain' || c.channel === 'quota')
        .sort((a, b) => (b.reactionsCount - a.reactionsCount) || (b.createdMs - a.createdMs))
        .slice(0, 5);

      return { allComments, visibleComments: sorted, realPainComments, counts };
    }

    function focusReplyOn(surfaceEl, author, chId) {
      if (chId && chId !== 'all') storeState.composerChannel = chId;
      const mention = `@${author} `;
      storeState.draft = storeState.draft.startsWith(mention) ? storeState.draft : `${mention}${storeState.draft}`;
      rerenderActiveSurfaces();
      const input = surfaceEl?.querySelector?.('.ag-cl-input');
      if (input) {
        input.value = storeState.draft;
        try { input.focus(); } catch { }
      }
    }

    function locateCommentInStream(surfaceEl, comment) {
      if (!comment) return;
      storeState.selectedCommentId = comment.id;
      if (storeState.channel !== 'all' && storeState.channel !== comment.channel) {
        storeState.channel = 'all';
      }
      rerenderActiveSurfaces();
      const targetRow = surfaceEl?.querySelector?.(`[data-msg-id="${comment.id}"]`);
      if (targetRow && typeof targetRow.scrollIntoView === 'function') {
        try { targetRow.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch { }
      }
    }

    function buildTicketMarkdown(comment) {
      const floorText = comment.floor ? `#L${comment.floor}` : `#${ISSUE_NUMBER}`;
      const titleLine = comment.body.slice(0, 68);
      return `[Plugin Feature Request] ${titleLine} | Source: GitHub #161 ${floorText} (@${comment.author}, +${comment.reactionsCount}) | URL: ${comment.htmlUrl} | Detail: ${comment.body}`;
    }

    function buildDualLaneTicker(surfaceEl, visibleComments, allComments, isCompactCard = false) {
      const activeCh = CHANNEL_MAP[storeState.channel] || CHANNEL_MAP.all;
      const bWrap = doc.createElement('div');
      bWrap.className = 'ag-cl-b-wrap';
      bWrap.setAttribute('data-ag-ticker-stage', 'true');

      const bMeta = doc.createElement('div');
      bMeta.className = 'ag-cl-b-meta';
      const bHint = doc.createElement('span');
      bHint.className = 'ag-cl-b-hint';
      bHint.appendChild(createSvg(doc, 'layers', 11));
      const bHintTxt = doc.createElement('span');
      bHintTxt.textContent = tx('communityLounge.stageHint', {
        channel: tx(activeCh.labelKey),
        count: visibleComments.length
      });
      bHint.appendChild(bHintTxt);
      bMeta.appendChild(bHint);

      const pausePill = doc.createElement('span');
      pausePill.className = 'ag-cl-b-pause-pill';
      pausePill.textContent = storeState.paused ? tx('communityLounge.stageManualPaused') : tx('communityLounge.stageReadyHint');
      bMeta.appendChild(pausePill);
      bWrap.appendChild(bMeta);

      const pool = visibleComments.length ? visibleComments : allComments;
      if (!pool.length) {
        return bWrap;
      }

      const bStage = doc.createElement('div');
      bStage.className = 'ag-cl-b-stage';

      const cappedPool = pool.slice(0, 24);
      const lane1 = cappedPool.filter((_, i) => i % 2 === 0);
      const lane2 = cappedPool.filter((_, i) => i % 2 === 1);
      const safeLane1 = lane1.length ? lane1 : cappedPool;
      const safeLane2 = lane2.length ? lane2 : safeLane1;

      const makeBubble = (c, isClone) => {
        const bubble = doc.createElement('div');
        bubble.className = c.isFresh ? 'ag-cl-b-bubble is-fresh' : 'ag-cl-b-bubble';
        bubble.setAttribute('data-bubble-id', c.id);
        if (isClone) bubble.setAttribute('aria-hidden', 'true');

        bubble.appendChild(makeAvatar(c.author, c.avatarUrl, false));
        bubble.appendChild(makeChannelBadge(c.channel, true));

        const u = doc.createElement('span');
        u.className = 'ag-cl-pill-user';
        u.textContent = c.author;
        bubble.appendChild(u);

        if (c.isAuthor) {
          const own = doc.createElement('span');
          own.className = 'ag-cl-badge is-owner';
          own.textContent = tx('communityLounge.badgeAuthor');
          bubble.appendChild(own);
        }

        if (c.isFresh) {
          const freshTag = doc.createElement('span');
          freshTag.className = 'ag-cl-badge is-emerald';
          freshTag.textContent = tx('communityLounge.badgeFresh');
          bubble.appendChild(freshTag);
        }

        const txt = doc.createElement('span');
        txt.className = 'ag-cl-b-text';
        txt.textContent = c.body;
        bubble.appendChild(txt);

        if (c.reactionsCount > 0) {
          const passive = doc.createElement('span');
          passive.className = 'ag-cl-badge is-amber ag-cl-b-passive-res';
          passive.appendChild(createSvg(doc, 'flame', 10));
          const prNum = doc.createElement('span');
          prNum.textContent = `+${c.reactionsCount}`;
          passive.appendChild(prNum);
          bubble.appendChild(passive);
        }

        const dock = doc.createElement('span');
        dock.className = 'ag-cl-b-dock';

        const floorBtn = doc.createElement('button');
        floorBtn.type = 'button';
        floorBtn.className = 'ag-cl-b-reply-pill';
        floorBtn.appendChild(createSvg(doc, 'external', 10));
        const flSp = doc.createElement('span');
        flSp.textContent = c.floor ? `#L${c.floor}` : '#161';
        floorBtn.appendChild(flSp);
        floorBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          openExternalSafe(c.htmlUrl);
        });
        dock.appendChild(floorBtn);

        const repBtn = doc.createElement('button');
        repBtn.type = 'button';
        repBtn.className = 'ag-cl-b-reply-pill';
        repBtn.appendChild(createSvg(doc, 'reply', 10));
        const rSp = doc.createElement('span');
        rSp.textContent = tx('communityLounge.btnReply');
        repBtn.appendChild(rSp);
        repBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          focusReplyOn(surfaceEl, c.author, c.channel);
        });
        dock.appendChild(repBtn);

        dock.appendChild(makePureXIconButton());
        bubble.appendChild(dock);

        bubble.addEventListener('click', () => locateCommentInStream(surfaceEl, c));
        return bubble;
      };

      const makeLane = (items, durSec, isSlow = false) => {
        const lane = doc.createElement('div');
        lane.className = isSlow ? 'ag-cl-b-lane is-slow' : 'ag-cl-b-lane';
        lane.addEventListener('mouseenter', () => {
          bWrap.classList.add('is-hover-paused');
          pausePill.textContent = tx('communityLounge.stageHoverPaused');
        });
        lane.addEventListener('mouseleave', () => {
          bWrap.classList.remove('is-hover-paused');
          pausePill.textContent = storeState.paused ? tx('communityLounge.stageManualPaused') : tx('communityLounge.stageReadyHint');
        });
        const track = doc.createElement('div');
        track.className = 'ag-cl-marquee-track';
        track.style.setProperty('--ag-cl-dur', `${durSec}s`);
        items.forEach((c) => track.appendChild(makeBubble(c, false)));
        items.forEach((c) => track.appendChild(makeBubble(c, true)));
        lane.appendChild(track);
        return lane;
      };

      bStage.appendChild(makeLane(safeLane1, Math.max(30, safeLane1.length * 6.5), false));
      if (!isCompactCard || viewState.cardWidth >= 560) {
        bStage.appendChild(makeLane(safeLane2, Math.max(38, safeLane2.length * 7.8), true));
      }
      bWrap.appendChild(bStage);
      return bWrap;
    }

    function buildRealPainCard(surfaceEl, comment, maxReactions, isCompact = false) {
      const card = doc.createElement('div');
      card.className = storeState.selectedCommentId === comment.id ? 'ag-cl-pain-card is-selected' : 'ag-cl-pain-card';
      card.setAttribute('data-pain-comment-id', comment.id);

      const top = doc.createElement('div');
      top.className = 'ag-cl-pain-top';

      const authorWrap = doc.createElement('span');
      authorWrap.className = 'ag-cl-pain-author';
      authorWrap.appendChild(makeAvatar(comment.author, comment.avatarUrl, false));
      const nm = doc.createElement('span');
      nm.textContent = comment.author;
      authorWrap.appendChild(nm);
      if (comment.isAuthor) {
        const own = doc.createElement('span');
        own.className = 'ag-cl-badge is-owner';
        own.textContent = tx('communityLounge.badgeAuthor');
        authorWrap.appendChild(own);
      }
      top.appendChild(authorWrap);
      top.appendChild(makeChannelBadge(comment.channel, true));
      card.appendChild(top);

      const desc = doc.createElement('div');
      desc.className = 'ag-cl-pain-desc';
      desc.textContent = comment.body;
      card.appendChild(desc);

      const ratio = maxReactions > 0 ? Math.max(0.18, Math.min(1, comment.reactionsCount / maxReactions)) : 0.25;
      const track = doc.createElement('div');
      track.className = 'ag-cl-heat-track';
      const fill = doc.createElement('div');
      fill.className = 'ag-cl-heat-fill';
      fill.style.backgroundColor = comment.channel === 'quota' ? 'var(--cl-amber)' : 'var(--cl-rose)';
      fill.style.transform = `scale3d(${ratio}, 1, 1)`;
      track.appendChild(fill);
      card.appendChild(track);

      const ops = doc.createElement('div');
      ops.className = 'ag-cl-pain-ops';

      const reactBtn = doc.createElement('button');
      reactBtn.type = 'button';
      reactBtn.className = comment.reactionsCount > 0 ? 'ag-cl-btn-res is-voted' : 'ag-cl-btn-res';
      reactBtn.setAttribute('title', ex('reactionsTitle', { count: comment.reactionsCount }));
      reactBtn.appendChild(createSvg(doc, 'flame', 11));
      const rSp = doc.createElement('span');
      rSp.textContent = `+${comment.reactionsCount}`;
      reactBtn.appendChild(rSp);
      reactBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        openExternalSafe(comment.htmlUrl);
      });
      ops.appendChild(reactBtn);

      const floorBtn = doc.createElement('button');
      floorBtn.type = 'button';
      floorBtn.className = 'ag-cl-mini-action';
      floorBtn.setAttribute('data-action', 'open-pain-floor');
      floorBtn.appendChild(createSvg(doc, 'external', 10));
      const fSp = doc.createElement('span');
      fSp.textContent = comment.floor ? `#L${comment.floor}` : ex('btnOpenFloor');
      floorBtn.appendChild(fSp);
      floorBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        openExternalSafe(comment.htmlUrl);
      });
      ops.appendChild(floorBtn);

      if (!isCompact) {
        const ticketBtn = doc.createElement('button');
        ticketBtn.type = 'button';
        ticketBtn.className = 'ag-cl-mini-action';
        ticketBtn.setAttribute('data-pain-ticket', comment.id);
        ticketBtn.appendChild(createSvg(doc, 'ticket', 11));
        const tSp = doc.createElement('span');
        tSp.textContent = tx('communityLounge.btnToTicket');
        ticketBtn.appendChild(tSp);
        ticketBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          storeState.activeTicketCommentId = storeState.activeTicketCommentId === comment.id ? null : comment.id;
          rerenderActiveSurfaces();
          if (storeState.activeTicketCommentId) {
            showToastOn(surfaceEl, tx('communityLounge.toastTicketReady'));
          }
        });
        ops.appendChild(ticketBtn);
      }

      ops.appendChild(makePureXIconButton());
      card.appendChild(ops);

      card.addEventListener('click', () => {
        locateCommentInStream(surfaceEl, comment);
      });

      return card;
    }

    function buildStreamRow(surfaceEl, c, isCompact = false) {
      const row = doc.createElement('div');
      const cls = ['ag-cl-msg-row'];
      if (c.isFresh) cls.push('is-fresh');
      if (storeState.selectedCommentId === c.id) cls.push('is-targeted');
      row.className = cls.join(' ');
      row.setAttribute('data-msg-id', c.id);

      const main = doc.createElement('div');
      main.className = 'ag-cl-msg-main';
      main.appendChild(makeAvatar(c.author, c.avatarUrl, !isCompact));

      const content = doc.createElement('div');
      content.className = 'ag-cl-msg-content';

      const meta = doc.createElement('div');
      meta.className = 'ag-cl-msg-meta';
      const authorSp = doc.createElement('span');
      authorSp.className = 'ag-cl-msg-author';
      authorSp.textContent = c.author;
      meta.appendChild(authorSp);

      if (c.isAuthor) {
        const authBadge = doc.createElement('span');
        authBadge.className = 'ag-cl-badge is-owner';
        authBadge.textContent = tx('communityLounge.badgeAuthor');
        meta.appendChild(authBadge);
      }

      meta.appendChild(makeChannelBadge(c.channel, true));

      if (c.isFresh) {
        const fTag = doc.createElement('span');
        fTag.className = 'ag-cl-badge is-emerald';
        fTag.textContent = tx('communityLounge.badgeFresh');
        meta.appendChild(fTag);
      }

      meta.appendChild(makeFloorLinkBtn(c));

      const bodyEl = doc.createElement('div');
      bodyEl.className = 'ag-cl-msg-body';
      bodyEl.textContent = c.body;

      content.appendChild(meta);
      content.appendChild(bodyEl);
      main.appendChild(content);

      const ops = doc.createElement('div');
      ops.className = 'ag-cl-msg-ops';

      const liked = Boolean(storeState.localLikedIds[c.id]);
      const reactBtn = doc.createElement('button');
      reactBtn.type = 'button';
      reactBtn.className = (liked || c.reactionsCount > 0) ? 'ag-cl-btn-res is-voted' : 'ag-cl-btn-res';
      reactBtn.setAttribute('data-res-comment', c.id);
      reactBtn.setAttribute('title', ex('reactionsTitle', { count: c.reactionsCount }));
      reactBtn.appendChild(createSvg(doc, 'flame', 11));
      const rNum = doc.createElement('span');
      rNum.textContent = String(c.reactionsCount);
      reactBtn.appendChild(rNum);
      reactBtn.addEventListener('click', () => {
        // 真实共鸣直接跳转 GitHub 原楼层支持反应，同时本地记录访问态
        storeState.localLikedIds[c.id] = true;
        persistLocalLikes();
        openExternalSafe(c.htmlUrl);
      });
      ops.appendChild(reactBtn);

      const repBtn = doc.createElement('button');
      repBtn.type = 'button';
      repBtn.className = 'ag-cl-btn is-ghost';
      repBtn.textContent = tx('communityLounge.btnReply');
      repBtn.addEventListener('click', () => focusReplyOn(surfaceEl, c.author, c.channel));
      ops.appendChild(repBtn);

      if ((c.channel === 'pain' || c.channel === 'quota') && !isCompact) {
        const tkBtn = doc.createElement('button');
        tkBtn.type = 'button';
        tkBtn.className = 'ag-cl-mini-action';
        tkBtn.title = tx('communityLounge.btnToTicket');
        tkBtn.setAttribute('aria-label', tx('communityLounge.btnToTicket'));
        tkBtn.appendChild(createSvg(doc, 'ticket', 11));
        tkBtn.addEventListener('click', () => {
          storeState.activeTicketCommentId = storeState.activeTicketCommentId === c.id ? null : c.id;
          rerenderActiveSurfaces();
          if (storeState.activeTicketCommentId) showToastOn(surfaceEl, tx('communityLounge.toastTicketReady'));
        });
        ops.appendChild(tkBtn);
      }

      ops.appendChild(makePureXIconButton());

      row.appendChild(main);
      row.appendChild(ops);
      return row;
    }

    function buildEmptyOrLoadingState(surfaceEl, hasAnyComments) {
      const box = doc.createElement('div');
      box.className = 'ag-cl-state-card';

      if (!hasAnyComments && storeState.syncStatus === 'loading') {
        box.setAttribute('data-state', 'loading');
        const title = doc.createElement('div');
        title.className = 'ag-cl-state-title';
        title.appendChild(createSvg(doc, 'refresh', 13, 'ag-cl-sync-spinner'));
        const tSp = doc.createElement('span');
        tSp.textContent = ex('loadingTitle');
        title.appendChild(tSp);
        box.appendChild(title);

        const sub = doc.createElement('div');
        sub.className = 'ag-cl-state-sub';
        sub.textContent = ex('loadingSub');
        box.appendChild(sub);

        const skel = doc.createElement('div');
        skel.className = 'ag-cl-skel-lines';
        ['88%', '72%', '60%'].forEach((w) => {
          const bar = doc.createElement('div');
          bar.className = 'ag-cl-skel-bar';
          bar.style.width = w;
          skel.appendChild(bar);
        });
        box.appendChild(skel);
        return box;
      }

      if (!hasAnyComments && storeState.syncStatus === 'error') {
        box.setAttribute('data-state', 'error');
        const title = doc.createElement('div');
        title.className = 'ag-cl-state-title';
        title.appendChild(createSvg(doc, 'alert', 13));
        const tSp = doc.createElement('span');
        tSp.textContent = ex('errorTitle');
        title.appendChild(tSp);
        box.appendChild(title);

        const sub = doc.createElement('div');
        sub.className = 'ag-cl-state-sub';
        sub.textContent = ex('errorSub');
        box.appendChild(sub);

        const ops = doc.createElement('div');
        ops.className = 'ag-cl-state-ops';

        const retryBtn = doc.createElement('button');
        retryBtn.type = 'button';
        retryBtn.className = 'ag-cl-btn is-sm is-primary';
        retryBtn.setAttribute('data-action', 'retry-sync-161');
        retryBtn.appendChild(createSvg(doc, 'refresh', 11));
        const rSp = doc.createElement('span');
        rSp.textContent = ex('btnRetry');
        retryBtn.appendChild(rSp);
        retryBtn.addEventListener('click', () => { void syncGithub161({ force: true }); });
        ops.appendChild(retryBtn);

        const goBtn = doc.createElement('button');
        goBtn.type = 'button';
        goBtn.className = 'ag-cl-btn is-sm';
        goBtn.appendChild(createSvg(doc, 'external', 11));
        const gSp = doc.createElement('span');
        gSp.textContent = ex('btnOpen161');
        goBtn.appendChild(gSp);
        goBtn.addEventListener('click', () => openExternalSafe(ISSUE_URL));
        ops.appendChild(goBtn);

        box.appendChild(ops);
        return box;
      }

      box.setAttribute('data-state', 'empty');
      const title = doc.createElement('div');
      title.className = 'ag-cl-state-title';
      title.appendChild(createSvg(doc, 'bubbles', 13));
      const tSp = doc.createElement('span');
      tSp.textContent = ex('emptyChannelTitle');
      title.appendChild(tSp);
      box.appendChild(title);

      const sub = doc.createElement('div');
      sub.className = 'ag-cl-state-sub';
      sub.textContent = ex('emptyChannelSub');
      box.appendChild(sub);

      if (storeState.channel !== 'all') {
        const ops = doc.createElement('div');
        ops.className = 'ag-cl-state-ops';
        const showAllBtn = doc.createElement('button');
        showAllBtn.type = 'button';
        showAllBtn.className = 'ag-cl-btn is-sm';
        showAllBtn.textContent = ex('btnShowAll');
        showAllBtn.addEventListener('click', () => {
          storeState.channel = 'all';
          rerenderActiveSurfaces();
        });
        ops.appendChild(showAllBtn);
        box.appendChild(ops);
      }
      return box;
    }

    /**
     * 自绘深碳上拉频道选择器（彻底取代原生 select，零浅蓝系统框、零紫框）
     */
    function buildCustomChannelPicker(isCompact, onChannelPicked) {
      const postableChannels = CHANNELS.filter((c) => c.id !== 'all');
      const curCh = CHANNEL_MAP[storeState.composerChannel] && storeState.composerChannel !== 'all'
        ? CHANNEL_MAP[storeState.composerChannel]
        : CHANNEL_MAP.pain;

      const wrap = doc.createElement('div');
      wrap.className = 'ag-cl-ch-dropdown';
      wrap.setAttribute('data-open', 'false');

      const trigger = doc.createElement('button');
      trigger.type = 'button';
      trigger.className = 'ag-cl-ch-trigger';
      trigger.setAttribute('data-action', 'toggle-channel-picker');
      trigger.setAttribute('data-selected-channel', curCh.id);
      trigger.setAttribute('aria-haspopup', 'listbox');
      trigger.setAttribute('aria-expanded', 'false');
      trigger.setAttribute('aria-label', tx('communityLounge.channelSelectAria'));

      const dot = doc.createElement('span');
      dot.className = 'ag-cl-ch-dot';
      dot.style.backgroundColor = curCh.barColor;
      trigger.appendChild(dot);
      trigger.appendChild(createSvg(doc, curCh.icon, 11));
      const lbl = doc.createElement('span');
      lbl.className = 'ag-cl-ch-trigger-label';
      lbl.textContent = tx(isCompact ? curCh.shortKey : curCh.labelKey);
      trigger.appendChild(lbl);
      trigger.appendChild(createSvg(doc, 'chevronUp', 11, 'ag-cl-ch-chevron'));

      const popover = doc.createElement('div');
      popover.className = 'ag-cl-ch-popover';
      popover.setAttribute('role', 'listbox');
      popover.setAttribute('aria-label', tx('communityLounge.channelSelectAria'));
      popover.hidden = true;

      const closeSelf = () => {
        wrap.setAttribute('data-open', 'false');
        trigger.setAttribute('aria-expanded', 'false');
        popover.hidden = true;
        if (activeDropdownCloser === closeSelf) activeDropdownCloser = null;
      };

      const openSelf = () => {
        closeOpenDropdown();
        wrap.setAttribute('data-open', 'true');
        trigger.setAttribute('aria-expanded', 'true');
        popover.hidden = false;
        activeDropdownCloser = closeSelf;
      };

      trigger.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (popover.hidden) openSelf();
        else closeSelf();
      });

      postableChannels.forEach((ch) => {
        const opt = doc.createElement('button');
        opt.type = 'button';
        const selected = ch.id === curCh.id;
        opt.className = selected ? 'ag-cl-ch-option is-selected' : 'ag-cl-ch-option';
        opt.setAttribute('role', 'option');
        opt.setAttribute('aria-selected', selected ? 'true' : 'false');
        opt.setAttribute('data-pick-channel', ch.id);

        const left = doc.createElement('span');
        left.className = 'ag-cl-ch-option-left';
        const cDot = doc.createElement('span');
        cDot.className = 'ag-cl-ch-dot';
        cDot.style.backgroundColor = ch.barColor;
        left.appendChild(cDot);
        left.appendChild(createSvg(doc, ch.icon, 11));
        const cTxt = doc.createElement('span');
        cTxt.textContent = tx(ch.labelKey);
        left.appendChild(cTxt);
        opt.appendChild(left);

        if (selected) {
          opt.appendChild(createSvg(doc, 'check', 11, 'ag-cl-ch-check'));
        }

        opt.addEventListener('click', (ev) => {
          ev.stopPropagation();
          storeState.composerChannel = ch.id;
          closeSelf();
          if (typeof onChannelPicked === 'function') onChannelPicked(ch);
        });
        popover.appendChild(opt);
      });

      wrap.appendChild(trigger);
      wrap.appendChild(popover);
      return wrap;
    }

    function buildAuthBannerIfNeeded(surfaceEl) {
      if (!storeState.showAuthPrompt) return null;
      const bar = doc.createElement('div');
      bar.className = 'ag-cl-auth-bar';
      bar.setAttribute('data-ag-auth-bar', 'true');

      const textWrap = doc.createElement('div');
      textWrap.className = 'ag-cl-auth-text';
      textWrap.appendChild(createSvg(doc, 'key', 12));
      if (storeState.authInProgress && storeState.authUserCode) {
        const msg = doc.createElement('span');
        msg.textContent = ex('authCodeHint', { code: storeState.authUserCode });
        textWrap.appendChild(msg);
        const codeTag = doc.createElement('span');
        codeTag.className = 'ag-cl-auth-code';
        codeTag.textContent = storeState.authUserCode;
        textWrap.appendChild(codeTag);
      } else {
        const msg = doc.createElement('span');
        msg.textContent = ex('authNeededTitle');
        textWrap.appendChild(msg);
      }
      bar.appendChild(textWrap);

      const ops = doc.createElement('div');
      ops.className = 'ag-cl-auth-ops';

      if (storeState.authInProgress && storeState.authUserCode) {
        const copyCodeBtn = doc.createElement('button');
        copyCodeBtn.type = 'button';
        copyCodeBtn.className = 'ag-cl-btn is-sm';
        copyCodeBtn.textContent = ex('authBtnCopyCode');
        copyCodeBtn.addEventListener('click', async () => {
          try { await win?.navigator?.clipboard?.writeText?.(storeState.authUserCode); } catch { }
          openExternalSafe(storeState.authVerificationUri || 'https://github.com/login/device');
        });
        ops.appendChild(copyCodeBtn);

        const cancelBtn = doc.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'ag-cl-btn is-ghost';
        cancelBtn.textContent = ex('authBtnCancel');
        cancelBtn.addEventListener('click', () => cancelGithubAuthFlow());
        ops.appendChild(cancelBtn);
      } else {
        const connBtn = doc.createElement('button');
        connBtn.type = 'button';
        connBtn.className = 'ag-cl-btn is-sm is-primary';
        connBtn.setAttribute('data-action', 'start-github-auth');
        connBtn.disabled = storeState.authInProgress;
        connBtn.appendChild(createSvg(doc, 'link', 11));
        const cSp = doc.createElement('span');
        cSp.textContent = storeState.authInProgress ? ex('authBtnConnecting') : ex('authBtnConnect');
        connBtn.appendChild(cSp);
        connBtn.addEventListener('click', () => { void triggerPasswordlessAuth(surfaceEl); });
        ops.appendChild(connBtn);

        const copyOpenBtn = doc.createElement('button');
        copyOpenBtn.type = 'button';
        copyOpenBtn.className = 'ag-cl-btn is-sm';
        copyOpenBtn.setAttribute('data-action', 'copy-draft-open-161');
        copyOpenBtn.appendChild(createSvg(doc, 'external', 11));
        const oSp = doc.createElement('span');
        oSp.textContent = ex('authBtnCopyAndOpen');
        copyOpenBtn.appendChild(oSp);
        copyOpenBtn.addEventListener('click', async () => {
          const textToCopy = storeState.pendingFormattedBody || formatOutgoingCommentBody(storeState.draft.trim(), storeState.composerChannel);
          if (textToCopy) {
            try { await win?.navigator?.clipboard?.writeText?.(textToCopy); } catch { }
          }
          showToastOn(surfaceEl, ex('toastDraftCopied'));
          openExternalSafe(ISSUE_URL);
        });
        ops.appendChild(copyOpenBtn);
      }

      bar.appendChild(ops);
      return bar;
    }

    function buildComposerForm(surfaceEl, isCompact = false) {
      const form = doc.createElement('form');
      form.className = 'ag-cl-composer';

      const input = doc.createElement('input');
      input.type = 'text';
      input.className = 'ag-cl-input';
      input.maxLength = MAX_BODY_LEN;
      const targetCh = CHANNEL_MAP[storeState.composerChannel] || CHANNEL_MAP.pain;
      input.placeholder = tx('communityLounge.composerPlaceholder', { channel: tx(targetCh.labelKey) });
      input.value = storeState.draft;
      input.setAttribute('aria-label', tx('communityLounge.composerInputAria'));
      input.addEventListener('input', () => {
        storeState.draft = input.value;
      });

      const picker = buildCustomChannelPicker(isCompact, (pickedCh) => {
        input.placeholder = tx('communityLounge.composerPlaceholder', { channel: tx(pickedCh.labelKey) });
        rerenderActiveSurfaces();
        const freshInput = surfaceEl?.querySelector?.('.ag-cl-input');
        if (freshInput) {
          try { freshInput.focus(); } catch { }
        }
      });
      form.appendChild(picker);
      form.appendChild(input);

      if (!isCompact && storeState.authReady === false && !storeState.showAuthPrompt) {
        const authQuickBtn = doc.createElement('button');
        authQuickBtn.type = 'button';
        authQuickBtn.className = 'ag-cl-btn is-sm';
        authQuickBtn.setAttribute('data-action', 'quick-github-auth');
        authQuickBtn.appendChild(createSvg(doc, 'key', 11));
        const aTxt = doc.createElement('span');
        aTxt.textContent = ex('authConnectMini');
        authQuickBtn.appendChild(aTxt);
        authQuickBtn.addEventListener('click', () => {
          void triggerPasswordlessAuth(surfaceEl);
        });
        form.appendChild(authQuickBtn);
      }

      const sendBtn = doc.createElement('button');
      sendBtn.type = 'submit';
      sendBtn.className = 'ag-cl-btn is-sm is-primary';
      sendBtn.setAttribute('data-action', 'submit-post');
      sendBtn.disabled = storeState.posting;
      sendBtn.appendChild(createSvg(doc, 'send', 11));
      const sendTxt = doc.createElement('span');
      sendTxt.textContent = storeState.posting ? ex('sending') : tx('communityLounge.composerSend');
      sendBtn.appendChild(sendTxt);
      form.appendChild(sendBtn);

      if (!isCompact) {
        const go161Btn = doc.createElement('button');
        go161Btn.type = 'button';
        go161Btn.className = 'ag-cl-btn is-sm';
        go161Btn.setAttribute('data-action', 'open-issue-161');
        go161Btn.appendChild(createSvg(doc, 'issue', 11));
        const gTxt = doc.createElement('span');
        gTxt.textContent = tx('communityLounge.composerGo161');
        go161Btn.appendChild(gTxt);
        go161Btn.addEventListener('click', () => openExternalSafe(ISSUE_URL));
        form.appendChild(go161Btn);
      }

      form.appendChild(makePureXIconButton());

      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        if (storeState.posting) return;
        const res = await postMessage({ body: input.value, channel: storeState.composerChannel }, surfaceEl);
        if (!res.ok && res.message) {
          showToastOn(surfaceEl, res.message);
        }
      });

      return form;
    }

    /* === 渲染全屏独立页 #ag-community-lounge-page === */
    function ensureFullPageEl() {
      if (!doc) return null;
      const host = doc.body || doc.documentElement;
      if (!host) return null;
      if (!pageEl) {
        pageEl = doc.createElement('section');
        pageEl.id = COMMUNITY_FULLPAGE_ID;
        pageEl.className = 'ag-cl-scope ag-i18n-skip-editor-instance';
        pageEl.setAttribute('role', 'region');
        pageEl.setAttribute('data-ag-community-page', 'true');
        pageEl.setAttribute('data-ag-plugin-i18n', 'true');
        pageEl.setAttribute('data-ag-no-drag-surface', 'true');
        pageEl.hidden = true;
      }
      if (pageEl.parentElement !== host) host.appendChild(pageEl);
      return pageEl;
    }

    function renderFullPage() {
      if (disposed || !doc || !viewState.fullPageOpen) return;
      ensureStyleInjected(doc);
      const pg = ensureFullPageEl();
      if (!pg) return;
      closeOpenDropdown();
      disposeSegs();
      pg.setAttribute('data-ag-theme', resolveLightTheme() ? 'light' : 'dark');
      if (storeState.paused) pg.setAttribute('data-cl-paused', 'true');
      else pg.removeAttribute('data-cl-paused');
      positionFullPage();

      const { allComments, visibleComments, realPainComments, counts } = getFilteredData();
      const activeCh = CHANNEL_MAP[storeState.channel] || CHANNEL_MAP.all;

      // 1. 顶部栏（无 100% 绿标，改为 #161 实时连通状态指示器）
      const head = doc.createElement('header');
      head.className = 'ag-cl-page-head';

      const headLeft = doc.createElement('div');
      headLeft.className = 'ag-cl-page-head-left';

      const titleWrap = doc.createElement('div');
      titleWrap.className = 'ag-cl-page-title';
      titleWrap.appendChild(createSvg(doc, 'bubbles', 16));
      const titleTxt = doc.createElement('span');
      titleTxt.textContent = tx('communityLounge.pageTitle');
      titleWrap.appendChild(titleTxt);
      headLeft.appendChild(titleWrap);

      const syncPill = doc.createElement('button');
      syncPill.type = 'button';
      syncPill.className = 'ag-cl-sync-pill';
      syncPill.setAttribute('data-action', 'open-issue-161-status');
      syncPill.setAttribute('title', ex('statusTooltip'));
      populateSyncPill(syncPill);
      syncPill.addEventListener('click', () => openExternalSafe(ISSUE_URL));
      headLeft.appendChild(syncPill);

      const headActions = doc.createElement('div');
      headActions.className = 'ag-cl-page-actions';

      const syncBtn = doc.createElement('button');
      syncBtn.type = 'button';
      syncBtn.className = 'ag-cl-btn';
      syncBtn.setAttribute('data-action', 'sync-161');
      syncBtn.appendChild(createSvg(doc, 'refresh', 12));
      const syncTxt = doc.createElement('span');
      syncTxt.textContent = tx('communityLounge.btnSync');
      syncBtn.appendChild(syncTxt);
      syncBtn.addEventListener('click', async () => {
        showToastOn(pg, tx('communityLounge.toastSyncStart'));
        const res = await syncGithub161({ force: true });
        if (res && res.message) showToastOn(pg, res.message);
      });
      headActions.appendChild(syncBtn);

      const detachBtn = doc.createElement('button');
      detachBtn.type = 'button';
      detachBtn.className = 'ag-cl-btn';
      detachBtn.setAttribute('data-action', 'detach-floating-card');
      detachBtn.appendChild(createSvg(doc, 'detach', 12));
      const detachTxt = doc.createElement('span');
      detachTxt.textContent = tx('communityLounge.btnDetach');
      detachBtn.appendChild(detachTxt);
      detachBtn.addEventListener('click', () => detachToFloatingCard());
      headActions.appendChild(detachBtn);

      const backBtn = doc.createElement('button');
      backBtn.type = 'button';
      backBtn.className = 'ag-cl-btn';
      backBtn.setAttribute('data-action', 'back-to-chat');
      backBtn.appendChild(createSvg(doc, 'back', 12));
      const backTxt = doc.createElement('span');
      backTxt.textContent = tx('communityLounge.btnBack');
      backBtn.appendChild(backTxt);
      backBtn.addEventListener('click', () => closeFullPage({ viaNativeNav: false }));
      headActions.appendChild(backBtn);

      head.appendChild(headLeft);
      head.appendChild(headActions);

      // 2. 磁吸分段频道栏
      const chBar = doc.createElement('div');
      chBar.className = 'ag-cl-channel-bar';
      const chScroll = doc.createElement('div');
      chScroll.className = 'ag-cl-channel-scroll';
      chScroll.appendChild(makeMagneticSeg(
        CHANNELS.map((ch) => ({
          id: ch.id,
          icon: ch.icon,
          label: tx(ch.labelKey),
          count: counts[ch.id]
        })),
        storeState.channel,
        (nextCh) => {
          storeState.channel = nextCh;
          if (nextCh !== 'all') storeState.composerChannel = nextCh;
          rerenderActiveSurfaces();
        },
        tx('communityLounge.navAria')
      ));
      chBar.appendChild(chScroll);

      const chTools = doc.createElement('div');
      chTools.className = 'ag-cl-channel-tools';
      const pauseBtn = doc.createElement('button');
      pauseBtn.type = 'button';
      pauseBtn.className = 'ag-cl-btn is-ghost';
      pauseBtn.setAttribute('data-action', 'toggle-pause');
      pauseBtn.appendChild(createSvg(doc, storeState.paused ? 'play' : 'pause', 11));
      const pTxt = doc.createElement('span');
      pTxt.textContent = tx(storeState.paused ? 'communityLounge.btnResume' : 'communityLounge.btnPause');
      pauseBtn.appendChild(pTxt);
      pauseBtn.addEventListener('click', () => {
        storeState.paused = !storeState.paused;
        rerenderActiveSurfaces();
      });
      chTools.appendChild(pauseBtn);
      chBar.appendChild(chTools);

      // 3. B 双轨错速 GPU 微弹幕舞台
      const tickerStage = buildDualLaneTicker(pg, visibleComments, allComments, false);

      // 4. D 双栏区（左真实痛点反哺榜 + 右当前频道真实讨论流）
      const dGrid = doc.createElement('div');
      dGrid.className = 'ag-cl-d-grid';

      const dLeft = doc.createElement('div');
      dLeft.className = 'ag-cl-d-left';

      const lHead = doc.createElement('div');
      lHead.className = 'ag-cl-pane-head';
      const lTitle = doc.createElement('span');
      lTitle.className = 'ag-cl-pane-title';
      lTitle.appendChild(createSvg(doc, 'radar', 13));
      const lTitleTxt = doc.createElement('span');
      lTitleTxt.textContent = tx('communityLounge.leftPaneTitle');
      lTitle.appendChild(lTitleTxt);
      const lBadge = doc.createElement('span');
      lBadge.className = 'ag-cl-badge is-blue';
      lBadge.textContent = '#161';
      lHead.appendChild(lTitle);
      lHead.appendChild(lBadge);
      dLeft.appendChild(lHead);

      // 5 大频道热度雷达（按真实评论数计算）
      const chRadar = doc.createElement('div');
      chRadar.className = 'ag-cl-ch-radar';
      const maxChCount = Math.max(1, ...CHANNELS.filter((c) => c.id !== 'all').map((c) => counts[c.id] || 0));
      CHANNELS.forEach((ch) => {
        const item = doc.createElement('button');
        item.type = 'button';
        item.className = storeState.channel === ch.id ? 'ag-cl-ch-item is-active' : 'ag-cl-ch-item';
        item.setAttribute('data-radar-ch', ch.id);
        const top = doc.createElement('div');
        top.className = 'ag-cl-ch-item-top';
        const nm = doc.createElement('span');
        nm.className = 'ag-cl-ch-item-name';
        nm.appendChild(createSvg(doc, ch.icon, 11));
        const nt = doc.createElement('span');
        nt.textContent = tx(ch.labelKey);
        nm.appendChild(nt);
        const num = doc.createElement('span');
        num.className = 'ag-cl-ch-item-num';
        num.textContent = tx('communityLounge.countUnit', { count: counts[ch.id] });
        top.appendChild(nm);
        top.appendChild(num);

        const track = doc.createElement('div');
        track.className = 'ag-cl-heat-track';
        const fill = doc.createElement('div');
        fill.className = 'ag-cl-heat-fill';
        fill.style.backgroundColor = ch.barColor;
        const cnt = counts[ch.id] || 0;
        const ratio = ch.id === 'all' ? (cnt > 0 ? 1 : 0.08) : (cnt > 0 ? Math.max(0.22, cnt / maxChCount) : 0.06);
        fill.style.transform = `scale3d(${ratio}, 1, 1)`;
        track.appendChild(fill);

        item.appendChild(top);
        item.appendChild(track);
        item.addEventListener('click', () => {
          storeState.channel = ch.id;
          if (ch.id !== 'all') storeState.composerChannel = ch.id;
          rerenderActiveSurfaces();
        });
        chRadar.appendChild(item);
      });
      dLeft.appendChild(chRadar);

      const pHead = doc.createElement('div');
      pHead.className = 'ag-cl-pain-head';
      const pHeadL = doc.createElement('span');
      pHeadL.textContent = tx('communityLounge.painListTitle');
      const pHeadR = doc.createElement('span');
      pHeadR.className = 'ag-cl-pain-sub';
      pHeadR.textContent = tx('communityLounge.painListSub');
      pHead.appendChild(pHeadL);
      pHead.appendChild(pHeadR);
      dLeft.appendChild(pHead);

      const pList = doc.createElement('div');
      pList.className = 'ag-cl-pain-list';
      if (realPainComments.length > 0) {
        const maxReact = Math.max(1, ...realPainComments.map((c) => c.reactionsCount));
        realPainComments.forEach((c) => pList.appendChild(buildRealPainCard(pg, c, maxReact, false)));
      } else {
        const emptyPain = doc.createElement('div');
        emptyPain.className = 'ag-cl-empty-pain';
        emptyPain.textContent = storeState.syncStatus === 'loading' ? ex('loadingTitle') : ex('emptyPainSub');
        pList.appendChild(emptyPain);
      }
      dLeft.appendChild(pList);

      // 内联真实评论转插件需求单预览
      const ticketBox = doc.createElement('div');
      ticketBox.className = 'ag-cl-ticket-box';
      const ticketComment = allComments.find((c) => c.id === storeState.activeTicketCommentId);
      ticketBox.hidden = !ticketComment;
      if (ticketComment) {
        const th = doc.createElement('div');
        th.className = 'ag-cl-ticket-head';
        const thLeft = doc.createElement('span');
        thLeft.style.display = 'inline-flex';
        thLeft.style.alignItems = 'center';
        thLeft.style.gap = '5px';
        thLeft.appendChild(createSvg(doc, 'ticket', 12));
        const thTitle = doc.createElement('span');
        thTitle.textContent = tx('communityLounge.ticketHeader', {
          floor: ticketComment.floor || ISSUE_NUMBER,
          count: ticketComment.reactionsCount,
          pct: 100
        });
        thLeft.appendChild(thTitle);

        const closeTk = doc.createElement('button');
        closeTk.type = 'button';
        closeTk.className = 'ag-cl-mini-action';
        closeTk.setAttribute('aria-label', tx('communityLounge.btnClose'));
        closeTk.appendChild(createSvg(doc, 'close', 10));
        closeTk.addEventListener('click', () => {
          storeState.activeTicketCommentId = null;
          rerenderActiveSurfaces();
        });
        th.appendChild(thLeft);
        th.appendChild(closeTk);
        ticketBox.appendChild(th);

        const tm = doc.createElement('div');
        tm.className = 'ag-cl-ticket-meta';
        tm.textContent = `@${ticketComment.author} · ${ticketComment.body}`;
        ticketBox.appendChild(tm);

        const to = doc.createElement('div');
        to.className = 'ag-cl-ticket-ops';

        const copyBtn = doc.createElement('button');
        copyBtn.type = 'button';
        copyBtn.className = 'ag-cl-btn is-sm is-primary';
        copyBtn.textContent = tx('communityLounge.ticketCopy');
        copyBtn.addEventListener('click', async () => {
          const md = buildTicketMarkdown(ticketComment);
          try { await win?.navigator?.clipboard?.writeText?.(md); } catch { }
          showToastOn(pg, tx('communityLounge.toastTicketCopied'));
        });
        to.appendChild(copyBtn);

        const ghBtn = doc.createElement('button');
        ghBtn.type = 'button';
        ghBtn.className = 'ag-cl-btn is-sm';
        ghBtn.appendChild(createSvg(doc, 'issue', 11));
        const ghTxt = doc.createElement('span');
        ghTxt.textContent = tx('communityLounge.ticketOpenIssue');
        ghBtn.appendChild(ghTxt);
        ghBtn.addEventListener('click', () => {
          const titleShort = ticketComment.body.slice(0, 64);
          const q = `?title=${encodeURIComponent(`[Feature] ${titleShort}`)}&body=${encodeURIComponent(buildTicketMarkdown(ticketComment))}`;
          openExternalSafe(`${ISSUE_NEW_URL}${q}`);
        });
        to.appendChild(ghBtn);
        to.appendChild(makePureXIconButton());
        ticketBox.appendChild(to);
      }
      dLeft.appendChild(ticketBox);

      // 右侧实时讨论流
      const dRight = doc.createElement('div');
      dRight.className = 'ag-cl-d-right';

      const rHead = doc.createElement('div');
      rHead.className = 'ag-cl-pane-head';

      const rTitle = doc.createElement('span');
      rTitle.className = 'ag-cl-pane-title';
      const rDot = doc.createElement('span');
      rDot.className = 'ag-cl-live-dot';
      rTitle.appendChild(rDot);
      rTitle.appendChild(createSvg(doc, activeCh.icon, 12));
      const rTitleTxt = doc.createElement('span');
      rTitleTxt.textContent = tx('communityLounge.rightPaneStream', {
        channel: tx(activeCh.labelKey),
        count: visibleComments.length
      });
      rTitle.appendChild(rTitleTxt);
      rHead.appendChild(rTitle);

      const rTools = doc.createElement('div');
      rTools.className = 'ag-cl-channel-tools';
      rTools.appendChild(makeMagneticSeg([
        { id: 'latest', label: tx('communityLounge.sortLatest') },
        { id: 'votes', label: tx('communityLounge.sortVotes') }
      ], storeState.sortMode, (nextSort) => {
        storeState.sortMode = nextSort;
        rerenderActiveSurfaces();
      }));

      const issueBtn = doc.createElement('button');
      issueBtn.type = 'button';
      issueBtn.className = 'ag-cl-btn is-ghost';
      issueBtn.appendChild(createSvg(doc, 'issue', 11));
      const iTxt = doc.createElement('span');
      iTxt.textContent = 'Issue';
      issueBtn.appendChild(iTxt);
      issueBtn.addEventListener('click', () => openExternalSafe(ISSUE_NEW_URL));
      rTools.appendChild(issueBtn);

      const prBtn = doc.createElement('button');
      prBtn.type = 'button';
      prBtn.className = 'ag-cl-btn is-ghost';
      prBtn.appendChild(createSvg(doc, 'pr', 11));
      const prTxt = doc.createElement('span');
      prTxt.textContent = 'PR';
      prBtn.appendChild(prTxt);
      prBtn.addEventListener('click', () => openExternalSafe(PR_URL));
      rTools.appendChild(prBtn);

      rHead.appendChild(rTools);
      dRight.appendChild(rHead);

      const stream = doc.createElement('div');
      stream.className = 'ag-cl-stream';
      if (visibleComments.length > 0) {
        visibleComments.forEach((c) => stream.appendChild(buildStreamRow(pg, c, false)));
      } else {
        stream.appendChild(buildEmptyOrLoadingState(pg, allComments.length > 0));
      }
      dRight.appendChild(stream);

      const authBar = buildAuthBannerIfNeeded(pg);
      if (authBar) dRight.appendChild(authBar);
      dRight.appendChild(buildComposerForm(pg, false));

      dGrid.appendChild(dLeft);
      dGrid.appendChild(dRight);

      const toast = doc.createElement('div');
      toast.className = 'ag-cl-toast';
      toast.setAttribute('role', 'status');
      toast.setAttribute('aria-live', 'polite');

      pg.replaceChildren(head, chBar, tickerStage, dGrid, toast);
    }

    /* === 渲染可剥离悬浮卡片 #ag-community-floating-card === */
    function ensureFloatingCardEl() {
      if (!doc) return null;
      const host = doc.body || doc.documentElement;
      if (!host) return null;
      if (!floatingEl) {
        floatingEl = doc.createElement('aside');
        floatingEl.id = COMMUNITY_FLOATING_CARD_ID;
        floatingEl.className = 'ag-cl-scope ag-i18n-skip-editor-instance';
        floatingEl.setAttribute('role', 'dialog');
        floatingEl.setAttribute('aria-modal', 'false');
        floatingEl.setAttribute('aria-label', tx('communityLounge.pageTitle'));
        floatingEl.setAttribute('data-ag-floating-card', 'true');
        floatingEl.setAttribute('data-ag-plugin-i18n', 'true');
        floatingEl.setAttribute('data-ag-no-drag-surface', 'true');
        floatingEl.hidden = true;
      }
      if (floatingEl.parentElement !== host) host.appendChild(floatingEl);
      return floatingEl;
    }

    /**
     * 500Hz GPU 合成丝滑拖拽：
     * - pointerdown 时捕获指针、添加 .is-dragging（暂停弹幕与 body 命中测试）、预计算视口边界；
     * - pointermove 期间严禁触碰 style.left / style.top 或触发布局回流，仅 rAF 单帧合并写入 transform: translate3d(dx, dy, 0)；
     * - pointerup / pointercancel 时取消 rAF，一次性落入 left/top、清空 transform、移除 .is-dragging 并落盘几何。
     */
    function bindFloatingDrag(headEl) {
      if (!headEl || !win || !doc) return;
      const onStart = (ev) => {
        if (ev.button !== undefined && ev.button !== 0) return;
        if (ev.target?.closest?.('button, input, a, .ag-cl-pulse-pill')) return;
        if (!floatingEl) return;
        ev.preventDefault();
        closeOpenDropdown();
        clampFloatingCardGeom();

        const startX = ev.clientX;
        const startY = ev.clientY;
        const startLeft = viewState.cardLeft ?? 24;
        const startTop = viewState.cardTop ?? 24;
        const vw = Math.max(400, Number(win?.innerWidth || doc?.documentElement?.clientWidth || 1280));
        const vh = Math.max(360, Number(win?.innerHeight || doc?.documentElement?.clientHeight || 800));
        const effW = viewState.cardWidth;
        const effH = viewState.floatingCollapsed ? 36 : viewState.cardHeight;
        const minDx = 8 - startLeft;
        const maxDx = Math.max(8, vw - effW - 8) - startLeft;
        const minDy = 8 - startTop;
        const maxDy = Math.max(8, vh - effH - 8) - startTop;

        let curDx = 0;
        let curDy = 0;
        let rafId = 0;
        const capturedPointerId = ev.pointerId !== undefined ? ev.pointerId : null;
        if (capturedPointerId !== null && typeof headEl.setPointerCapture === 'function') {
          try { headEl.setPointerCapture(capturedPointerId); } catch { }
        }

        floatingEl.classList.add('is-dragging');
        headEl.classList.add('is-dragging');

        const flushTransform = () => {
          rafId = 0;
          if (!floatingEl) return;
          floatingEl.style.transform = `translate3d(${curDx}px, ${curDy}px, 0)`;
        };

        const onMove = (mv) => {
          curDx = Math.max(minDx, Math.min(maxDx, Math.round(mv.clientX - startX)));
          curDy = Math.max(minDy, Math.min(maxDy, Math.round(mv.clientY - startY)));
          if (typeof win?.requestAnimationFrame === 'function') {
            if (!rafId) rafId = win.requestAnimationFrame(flushTransform);
          } else {
            flushTransform();
          }
        };

        const onUp = () => {
          if (rafId && typeof win?.cancelAnimationFrame === 'function') {
            win.cancelAnimationFrame(rafId);
            rafId = 0;
          }
          if (capturedPointerId !== null && typeof headEl.releasePointerCapture === 'function') {
            try { headEl.releasePointerCapture(capturedPointerId); } catch { }
          }
          win.removeEventListener('pointermove', onMove, true);
          win.removeEventListener('pointerup', onUp, true);
          win.removeEventListener('pointercancel', onUp, true);
          win.removeEventListener('mousemove', onMove, true);
          win.removeEventListener('mouseup', onUp, true);

          viewState.cardLeft = startLeft + curDx;
          viewState.cardTop = startTop + curDy;
          if (floatingEl) {
            floatingEl.style.left = `${viewState.cardLeft}px`;
            floatingEl.style.top = `${viewState.cardTop}px`;
            floatingEl.style.transform = '';
            floatingEl.classList.remove('is-dragging');
          }
          headEl.classList.remove('is-dragging');
          persistCardGeom();
        };

        win.addEventListener('pointermove', onMove, true);
        win.addEventListener('pointerup', onUp, true);
        win.addEventListener('pointercancel', onUp, true);
        win.addEventListener('mousemove', onMove, true);
        win.addEventListener('mouseup', onUp, true);
      };
      headEl.addEventListener('pointerdown', onStart);
      headEl.addEventListener('mousedown', (ev) => {
        if (typeof win?.PointerEvent === 'function') return;
        onStart(ev);
      });
    }

    function bindFloatingResize(handleEl) {
      if (!handleEl || !win || !doc) return;
      const onStart = (ev) => {
        if (ev.button !== undefined && ev.button !== 0) return;
        if (!floatingEl) return;
        ev.preventDefault();
        ev.stopPropagation();
        closeOpenDropdown();
        clampFloatingCardGeom();

        const startX = ev.clientX;
        const startY = ev.clientY;
        const origW = viewState.cardWidth;
        const origH = viewState.cardHeight;
        const vw = Math.max(400, Number(win?.innerWidth || doc?.documentElement?.clientWidth || 1280));
        const vh = Math.max(360, Number(win?.innerHeight || doc?.documentElement?.clientHeight || 800));
        const maxW = Math.max(340, Math.min(920, vw - (viewState.cardLeft ?? 8) - 8));
        const maxH = Math.max(340, Math.min(780, vh - (viewState.cardTop ?? 8) - 8));
        let nextW = origW;
        let nextH = origH;
        let rafId = 0;

        floatingEl.classList.add('is-dragging');

        const flushSize = () => {
          rafId = 0;
          if (!floatingEl) return;
          floatingEl.style.width = `${nextW}px`;
          floatingEl.style.height = `${nextH}px`;
        };

        const onMove = (mv) => {
          nextW = Math.max(340, Math.min(maxW, Math.round(origW + (mv.clientX - startX))));
          nextH = Math.max(340, Math.min(maxH, Math.round(origH + (mv.clientY - startY))));
          if (typeof win?.requestAnimationFrame === 'function') {
            if (!rafId) rafId = win.requestAnimationFrame(flushSize);
          } else {
            flushSize();
          }
        };

        const onUp = () => {
          if (rafId && typeof win?.cancelAnimationFrame === 'function') {
            win.cancelAnimationFrame(rafId);
            rafId = 0;
          }
          win.removeEventListener('pointermove', onMove, true);
          win.removeEventListener('pointerup', onUp, true);
          win.removeEventListener('pointercancel', onUp, true);
          win.removeEventListener('mousemove', onMove, true);
          win.removeEventListener('mouseup', onUp, true);
          viewState.cardWidth = nextW;
          viewState.cardHeight = nextH;
          if (floatingEl) {
            floatingEl.style.width = `${nextW}px`;
            floatingEl.style.height = `${nextH}px`;
            floatingEl.classList.remove('is-dragging');
          }
          persistCardGeom();
          if (viewState.floatingOpen && !viewState.floatingCollapsed) renderFloatingCard();
        };

        win.addEventListener('pointermove', onMove, true);
        win.addEventListener('pointerup', onUp, true);
        win.addEventListener('pointercancel', onUp, true);
        win.addEventListener('mousemove', onMove, true);
        win.addEventListener('mouseup', onUp, true);
      };
      handleEl.addEventListener('pointerdown', onStart);
      handleEl.addEventListener('mousedown', (ev) => {
        if (typeof win?.PointerEvent === 'function') return;
        onStart(ev);
      });
    }

    function renderFloatingCard() {
      if (disposed || !doc || !viewState.floatingOpen) return;
      ensureStyleInjected(doc);
      const fc = ensureFloatingCardEl();
      if (!fc) return;
      closeOpenDropdown();
      disposeSegs();
      fc.setAttribute('data-ag-theme', resolveLightTheme() ? 'light' : 'dark');
      if (storeState.paused) fc.setAttribute('data-cl-paused', 'true');
      else fc.removeAttribute('data-cl-paused');
      applyFloatingCardGeom();

      const { allComments, visibleComments, realPainComments, counts } = getFilteredData();

      // 标题栏（同时承担方案 A 36px 极薄单轨实时滚动脉冲条形态）
      const head = doc.createElement('div');
      head.className = 'ag-cl-fc-head';
      head.setAttribute('data-ag-fc-drag-handle', 'true');

      const lead = doc.createElement('span');
      lead.className = 'ag-cl-fc-lead';
      const dot = doc.createElement('span');
      dot.className = 'ag-cl-live-dot';
      lead.appendChild(dot);
      const leadTxt = doc.createElement('span');
      leadTxt.textContent = viewState.floatingCollapsed ? '#161' : tx('communityLounge.floatingLead');
      lead.appendChild(leadTxt);
      if (!viewState.floatingCollapsed) {
        const unread = doc.createElement('span');
        unread.className = 'ag-cl-fc-unread';
        unread.textContent = tx('communityLounge.floatingUnread', { count: storeState.totalComments });
        lead.appendChild(unread);
      }
      head.appendChild(lead);

      if (viewState.floatingCollapsed) {
        const vp = doc.createElement('div');
        vp.className = 'ag-cl-pulse-vp';
        vp.setAttribute('data-ag-pulse-strip', 'true');
        const track = doc.createElement('div');
        track.className = 'ag-cl-marquee-track';
        const source = (visibleComments.length ? visibleComments : allComments).slice(0, 8);
        track.style.setProperty('--ag-cl-dur', `${Math.max(28, Math.max(1, source.length) * 4.5)}s`);

        const makePill = (c, isClone) => {
          const pill = doc.createElement('div');
          pill.className = 'ag-cl-pulse-pill';
          if (isClone) pill.setAttribute('aria-hidden', 'true');
          pill.appendChild(makeAvatar(c.author, c.avatarUrl, false));
          const u = doc.createElement('span');
          u.className = 'ag-cl-pill-user';
          u.textContent = c.author;
          pill.appendChild(u);
          const tEl = doc.createElement('span');
          tEl.className = 'ag-cl-pulse-text';
          tEl.textContent = c.body;
          pill.appendChild(tEl);
          pill.addEventListener('click', (ev) => {
            ev.stopPropagation();
            viewState.floatingCollapsed = false;
            persistCardGeom();
            renderFloatingCard();
          });
          return pill;
        };
        if (source.length) {
          source.forEach((c) => track.appendChild(makePill(c, false)));
          source.forEach((c) => track.appendChild(makePill(c, true)));
        } else {
          const emptyPill = doc.createElement('span');
          emptyPill.className = 'ag-cl-pulse-text';
          emptyPill.textContent = storeState.syncStatus === 'loading' ? ex('statusSyncing') : ex('statusOffline');
          track.appendChild(emptyPill);
        }
        vp.appendChild(track);
        head.appendChild(vp);
      }

      const actions = doc.createElement('div');
      actions.className = 'ag-cl-fc-actions';

      const collapseBtn = doc.createElement('button');
      collapseBtn.type = 'button';
      collapseBtn.className = 'ag-cl-fc-tool-btn';
      collapseBtn.setAttribute('data-action', 'toggle-floating-collapse');
      const colLabel = tx(viewState.floatingCollapsed ? 'communityLounge.btnExpandCard' : 'communityLounge.btnCollapseBar');
      collapseBtn.setAttribute('title', colLabel);
      collapseBtn.setAttribute('aria-label', colLabel);
      collapseBtn.appendChild(createSvg(doc, viewState.floatingCollapsed ? 'chevronDown' : 'chevronUp', 11));
      if (!viewState.floatingCollapsed) {
        const cSp = doc.createElement('span');
        cSp.textContent = colLabel;
        collapseBtn.appendChild(cSp);
      }
      collapseBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        viewState.floatingCollapsed = !viewState.floatingCollapsed;
        persistCardGeom();
        renderFloatingCard();
      });
      actions.appendChild(collapseBtn);

      const fullBtn = doc.createElement('button');
      fullBtn.type = 'button';
      fullBtn.className = 'ag-cl-fc-tool-btn';
      fullBtn.setAttribute('data-action', 'return-full-page');
      const fullLabel = tx('communityLounge.btnReturnFull');
      fullBtn.setAttribute('title', fullLabel);
      fullBtn.setAttribute('aria-label', fullLabel);
      fullBtn.appendChild(createSvg(doc, 'expandFull', 11));
      if (!viewState.floatingCollapsed) {
        const fSp = doc.createElement('span');
        fSp.textContent = fullLabel;
        fullBtn.appendChild(fSp);
      }
      fullBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        openFullPage();
      });
      actions.appendChild(fullBtn);

      const closeBtn = doc.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'ag-cl-fc-close-btn';
      closeBtn.setAttribute('data-action', 'close-floating-card');
      const closeLabel = tx('communityLounge.btnClose');
      closeBtn.setAttribute('title', closeLabel);
      closeBtn.setAttribute('aria-label', closeLabel);
      closeBtn.appendChild(createSvg(doc, 'close', 13));
      closeBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        closeFloatingCard();
      });
      actions.appendChild(closeBtn);

      head.appendChild(actions);
      bindFloatingDrag(head);

      const body = doc.createElement('div');
      body.className = 'ag-cl-fc-body';
      body.hidden = viewState.floatingCollapsed;

      if (!viewState.floatingCollapsed) {
        const chBar = doc.createElement('div');
        chBar.className = 'ag-cl-channel-bar';
        const chScroll = doc.createElement('div');
        chScroll.className = 'ag-cl-channel-scroll';
        chScroll.appendChild(makeMagneticSeg(
          CHANNELS.map((ch) => ({
            id: ch.id,
            label: tx(ch.shortKey),
            count: counts[ch.id]
          })),
          storeState.channel,
          (nextCh) => {
            storeState.channel = nextCh;
            if (nextCh !== 'all') storeState.composerChannel = nextCh;
            rerenderActiveSurfaces();
          },
          tx('communityLounge.navAria')
        ));
        chBar.appendChild(chScroll);
        body.appendChild(chBar);

        body.appendChild(buildDualLaneTicker(fc, visibleComments, allComments, true));

        if (realPainComments.length > 0) {
          const painWrap = doc.createElement('div');
          painWrap.className = 'ag-cl-fc-pains';
          const topPains = realPainComments.slice(0, 2);
          const maxReact = Math.max(1, ...topPains.map((c) => c.reactionsCount));
          topPains.forEach((c) => painWrap.appendChild(buildRealPainCard(fc, c, maxReact, true)));
          body.appendChild(painWrap);
        }

        const stream = doc.createElement('div');
        stream.className = 'ag-cl-stream';
        if (visibleComments.length > 0) {
          visibleComments.slice(0, 20).forEach((c) => stream.appendChild(buildStreamRow(fc, c, true)));
        } else {
          stream.appendChild(buildEmptyOrLoadingState(fc, allComments.length > 0));
        }
        body.appendChild(stream);

        const authBar = buildAuthBannerIfNeeded(fc);
        if (authBar) body.appendChild(authBar);
        body.appendChild(buildComposerForm(fc, true));

        const toast = doc.createElement('div');
        toast.className = 'ag-cl-toast';
        toast.setAttribute('role', 'status');
        toast.setAttribute('aria-live', 'polite');
        body.appendChild(toast);
      }

      const resizeHandle = doc.createElement('button');
      resizeHandle.type = 'button';
      resizeHandle.className = 'ag-cl-fc-resize';
      resizeHandle.setAttribute('data-action', 'resize-floating-card');
      resizeHandle.setAttribute('aria-label', tx('communityLounge.resizeAria'));
      resizeHandle.setAttribute('title', tx('communityLounge.resizeAria'));
      bindFloatingResize(resizeHandle);

      fc.replaceChildren(head, body, resizeHandle);
    }

    function rerenderActiveSurfaces() {
      if (viewState.fullPageOpen) renderFullPage();
      if (viewState.floatingOpen) renderFloatingCard();
    }

    /* === 页面与悬浮卡生命周期控制 === */
    function openFullPage() {
      if (disposed || !doc) return { active: false };
      if (viewState.floatingOpen) closeFloatingCard();
      closeSiblingFullPages();
      ensureStyleInjected(doc);
      const pg = ensureFullPageEl();
      if (!pg) return { active: false };
      if (!viewState.fullPageOpen) savedFocusEl = doc.activeElement || null;
      viewState.fullPageOpen = true;
      muteOtherSidebarItems();
      if (sidebarBtnEl) {
        sidebarBtnEl.setAttribute('data-active', 'true');
        sidebarBtnEl.setAttribute('aria-current', 'page');
      }
      renderFullPage();
      pg.hidden = false;
      syncTitlebarAndFullpageAttrs();
      ensureAutoSyncLoop();
      void syncGithub161({ force: false, silent: true });
      deps.onRouteChange?.({ route: 'community-lounge', active: true });
      return { active: true };
    }

    function closeFullPage(opts = {}) {
      closeOpenDropdown();
      if (!viewState.fullPageOpen) {
        if (pageEl) pageEl.hidden = true;
        if (sidebarBtnEl) {
          sidebarBtnEl.setAttribute('data-active', 'false');
          sidebarBtnEl.setAttribute('aria-current', 'false');
        }
        syncTitlebarAndFullpageAttrs();
        ensureAutoSyncLoop();
        return { active: false };
      }
      viewState.fullPageOpen = false;
      if (pageEl) pageEl.hidden = true;
      if (sidebarBtnEl) {
        sidebarBtnEl.setAttribute('data-active', 'false');
        sidebarBtnEl.setAttribute('aria-current', 'false');
      }
      restoreMutedSidebarItems(!opts.viaNativeNav);
      if (!opts.viaNativeNav && savedFocusEl && typeof savedFocusEl.focus === 'function' && savedFocusEl.isConnected !== false) {
        try { savedFocusEl.focus(); } catch { }
      }
      savedFocusEl = null;
      syncTitlebarAndFullpageAttrs();
      ensureAutoSyncLoop();
      deps.onRouteChange?.({ route: 'conversation', active: false, viaNativeNav: Boolean(opts.viaNativeNav) });
      return { active: false };
    }

    function detachToFloatingCard(opts = {}) {
      if (disposed || !doc) return { open: false };
      if (viewState.fullPageOpen) closeFullPage({ viaNativeNav: false });
      ensureStyleInjected(doc);
      const fc = ensureFloatingCardEl();
      if (!fc) return { open: false };
      if (typeof opts.collapsed === 'boolean') viewState.floatingCollapsed = opts.collapsed;
      viewState.floatingOpen = true;
      renderFloatingCard();
      fc.hidden = false;
      persistCardGeom();
      ensureAutoSyncLoop();
      void syncGithub161({ force: false, silent: true });
      return { open: true, collapsed: viewState.floatingCollapsed };
    }

    function closeFloatingCard() {
      closeOpenDropdown();
      viewState.floatingOpen = false;
      if (floatingEl) floatingEl.hidden = true;
      ensureAutoSyncLoop();
      return { open: false };
    }

    /* === 全局与侧栏事件联动 === */
    function isSidebarAccountOverlay(ev, target) {
      const check = (n) => {
        if (!n) return false;
        const id = String(n.id || '');
        if (id === 'ag-sidebar-account-host' || id === 'ag-sidebar-account-popover-host' || id === 'host-account-pill') return true;
        if (n.getAttribute?.('data-ag-sidebar-account') === 'true' || n.getAttribute?.('data-ag-sidebar-account-popover') === 'true') return true;
        return Boolean(n.closest?.('#ag-sidebar-account-host, #ag-sidebar-account-popover-host, #host-account-pill, [data-testid="sidebar-account-button"]'));
      };
      if (check(target)) return true;
      const path = typeof ev?.composedPath === 'function' ? ev.composedPath() : [];
      return path.some(check);
    }

    function shouldCloseFullPageOnClick(target, ev) {
      if (!target || !viewState.fullPageOpen) return false;
      if (target === sidebarBtnEl || sidebarBtnEl?.contains?.(target)) return false;
      if (pageEl?.contains?.(target) || floatingEl?.contains?.(target)) return false;
      if (isSidebarAccountOverlay(ev, target)) return false;
      const tag = String(target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || target.isContentEditable) return false;
      const closest = typeof target.closest === 'function' ? (sel) => target.closest(sel) : () => null;
      if (closest('input, textarea, [contenteditable="true"]')) return false;

      const btn = closest('button, a, [role="button"], [role="listitem"], [role="treeitem"]');
      if (btn) {
        const tid = String(btn.getAttribute?.('data-testid') || '').toLowerCase();
        if (tid === 'sidebar-toggle') return false;
        if (
          btn.id === 'ag-sidebar-insights-btn'
          || btn.getAttribute?.('data-ag-sidebar-insights') === 'true'
          || tid === 'new-conversation-button'
          || tid === 'automations-button'
          || tid === 'plugins-button'
          || tid.includes('settings')
        ) {
          return true;
        }
      }

      const sessionNode = closest('[data-session-id], [data-cascade-id], [data-testid*="conversation-row"], a[href*="/c/"]');
      if (sessionNode) return true;

      const sidebarRoot = boundSidebarContainer || closest('aside, [data-testid*="sidebar"], .bg-sidebar');
      if (sidebarRoot && (sidebarRoot === target || sidebarRoot.contains?.(target))) {
        const hit = closest('button, a, [role="button"], [role="listitem"], [role="treeitem"], [role="option"], .left-nav-item, .cursor-pointer');
        if (hit && hit !== sidebarRoot && hit !== sidebarBtnEl && !sidebarBtnEl?.contains?.(hit) && !hit.closest?.('[data-project-label]')) {
          return true;
        }
      }
      return false;
    }

    const onGlobalClickCapture = (ev) => {
      if (disposed) return;
      const target = ev?.target;
      if (activeDropdownCloser && !target?.closest?.('.ag-cl-ch-dropdown')) {
        closeOpenDropdown();
      }
      if (viewState.fullPageOpen && shouldCloseFullPageOnClick(target, ev)) {
        closeFullPage({ viaNativeNav: true });
      }
    };

    const onKeyDown = (ev) => {
      if (disposed) return;
      if (ev?.key === 'Escape' && !ev?.isComposing) {
        if (closeOpenDropdown()) {
          ev.stopPropagation?.();
          return;
        }
        if (viewState.fullPageOpen) {
          closeFullPage({ viaNativeNav: false });
        }
      }
    };

    const onSiblingOpenEvent = () => {
      if (disposed || !viewState.fullPageOpen) return;
      closeFullPage({ viaNativeNav: true });
    };

    const onWindowResize = () => {
      if (disposed) return;
      if (viewState.fullPageOpen) {
        positionFullPage();
        syncTitlebarAndFullpageAttrs();
      }
      if (viewState.floatingOpen) applyFloatingCardGeom();
    };

    const onWindowFocusOrVisible = () => {
      if (disposed) return;
      if (!viewState.fullPageOpen && !viewState.floatingOpen) return;
      if (doc?.visibilityState === 'hidden') return;
      if (Date.now() - storeState.syncedAt < FOCUS_SYNC_COOLDOWN_MS) return;
      void syncGithub161({ force: true, silent: true });
    };

    let listenersBound = false;
    function ensureGlobalListeners() {
      if (listenersBound || !doc || !win) return;
      listenersBound = true;
      doc.addEventListener('click', onGlobalClickCapture, true);
      doc.addEventListener('keydown', onKeyDown);
      doc.addEventListener('visibilitychange', onWindowFocusOrVisible);
      win.addEventListener('resize', onWindowResize);
      win.addEventListener('focus', onWindowFocusOrVisible);
      win.addEventListener('ag-open-context-details', onSiblingOpenEvent);
      win.addEventListener('ag-open-profile-home', onSiblingOpenEvent);
      win.addEventListener('ag-host-theme-palette-change', syncAllThemes);
    }

    function ensureObservers() {
      const Obs = win?.MutationObserver || (typeof MutationObserver !== 'undefined' ? MutationObserver : null);
      if (!Obs || !doc) return;
      if (!themeObserver && doc.documentElement) {
        let themeRafId = 0;
        themeObserver = new Obs(() => {
          if (disposed) return;
          const sig = `${doc.documentElement?.getAttribute?.('data-theme') || ''}|${doc.documentElement?.className || ''}|${doc.body?.getAttribute?.('data-theme') || ''}|${doc.body?.getAttribute?.('data-host-theme') || ''}|${doc.body?.className || ''}|${doc.getElementById?.('ag-context-meter')?.getAttribute?.('data-panel-tone') || ''}|${doc.getElementById?.('ag-context-meter')?.getAttribute?.('data-theme') || ''}`;
          if (sig === lastSyncedThemeSig) return;
          lastSyncedThemeSig = sig;
          if (typeof win?.requestAnimationFrame === 'function') {
            if (themeRafId) return;
            themeRafId = win.requestAnimationFrame(() => {
              themeRafId = 0;
              if (!disposed) syncAllThemes();
            });
          } else {
            syncAllThemes();
          }
        });
        themeObserver.observe(doc.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });
        if (doc.body) {
          themeObserver.observe(doc.body, { attributes: true, attributeFilter: ['data-theme', 'data-host-theme', 'class'] });
        }
        const meterNode = doc.getElementById?.('ag-context-meter');
        if (meterNode) {
          themeObserver.observe(meterNode, { attributes: true, attributeFilter: ['data-theme', 'data-panel-tone'] });
        }
      }
      if (!sidebarObserver && boundSidebarContainer) {
        sidebarObserver = new Obs(() => {
          if (disposed || isInternalMount) return;
          if (sidebarBtnEl && sidebarBtnEl.isConnected !== false && boundSidebarContainer?.contains?.(sidebarBtnEl)) {
            return;
          }
          if (sidebarMutationRafId) return;
          if (typeof win?.requestAnimationFrame === 'function') {
            sidebarMutationRafId = win.requestAnimationFrame(() => {
              sidebarMutationRafId = 0;
              if (!disposed && !isInternalMount) syncMount();
            });
          } else {
            setTimeout(() => {
              sidebarMutationRafId = 0;
              if (!disposed && !isInternalMount) syncMount();
            }, 16);
          }
        });
        sidebarObserver.observe(boundSidebarContainer, { childList: true, subtree: true });
      }
    }

    function dedupeSidebarNodes(keepBtn, keepRow) {
      if (!doc || typeof doc.querySelectorAll !== 'function') return;
      for (const n of Array.from(doc.querySelectorAll(`#${SIDEBAR_COMMUNITY_BTN_ID}, [data-ag-sidebar-community="true"]`) || [])) {
        if (n === keepBtn) continue;
        const p = n.parentElement;
        try { n.remove(); } catch { }
        if (p && p !== keepRow && p.getAttribute?.(SIDEBAR_COMMUNITY_ROW_ATTR) === 'true' && !p.children?.length) {
          try { p.remove(); } catch { }
        }
      }
      for (const row of Array.from(doc.querySelectorAll(`[${SIDEBAR_COMMUNITY_ROW_ATTR}="true"]`) || [])) {
        if (row === keepRow) continue;
        if (!keepBtn || !row.contains?.(keepBtn)) {
          try { row.remove(); } catch { }
        }
      }
    }

    function syncMount(nextLang) {
      if (disposed || !doc) return false;
      const langChanged = Boolean(nextLang && String(nextLang) !== lang);
      if (nextLang) lang = String(nextLang);
      ensureStyleInjected(doc);
      ensureGlobalListeners();

      const anchor = findSidebarCommunityAnchor(doc);
      if (!anchor || !anchor.parent) {
        if (langChanged) rerenderActiveSurfaces();
        return false;
      }

      if (anchor.sidebarContainer && anchor.sidebarContainer !== boundSidebarContainer) {
        boundSidebarContainer = anchor.sidebarContainer;
        try { sidebarObserver?.disconnect?.(); } catch { }
        sidebarObserver = null;
      }

      const refBtn = anchor.referenceBtn || null;
      const baseCls = sanitizeNavClass(refBtn);

      isInternalMount = true;
      try {
        if (!sidebarBtnEl || sidebarBtnEl.isConnected === false) {
          dedupeSidebarNodes(null, null);
          const btn = doc.createElement('button');
          btn.id = SIDEBAR_COMMUNITY_BTN_ID;
          btn.type = 'button';
          btn.className = baseCls
            ? `${baseCls} ag-sidebar-community-nav-btn ag-i18n-skip-editor-instance`
            : 'ag-sidebar-community-nav-btn ag-i18n-skip-editor-instance';
          btn.setAttribute('data-ag-sidebar-community', 'true');
          btn.setAttribute('data-ag-plugin-i18n', 'true');
          btn.setAttribute('data-active', viewState.fullPageOpen ? 'true' : 'false');
          btn.setAttribute('aria-current', viewState.fullPageOpen ? 'page' : 'false');

          const iconWrap = doc.createElement('span');
          iconWrap.className = 'flex shrink-0 ag-sidebar-community-icon-wrap';
          iconWrap.setAttribute('aria-hidden', 'true');
          iconWrap.appendChild(createSvg(doc, 'bubbles', 16, 'ag-sidebar-community-icon'));

          const labelSpan = doc.createElement('span');
          labelSpan.className = 'truncate ag-sidebar-community-label';
          labelSpan.textContent = tx('communityLounge.navLabel');

          btn.appendChild(iconWrap);
          btn.appendChild(labelSpan);

          btn.addEventListener('click', (ev) => {
            if (disposed) return;
            ev?.stopPropagation?.();
            ev?.preventDefault?.();
            if (viewState.fullPageOpen) closeFullPage({ viaNativeNav: false });
            else openFullPage();
          });
          sidebarBtnEl = btn;
        } else {
          const lbl = sidebarBtnEl.querySelector?.('.ag-sidebar-community-label');
          const nextNavText = tx('communityLounge.navLabel');
          if (lbl && lbl.textContent !== nextNavText) lbl.textContent = nextNavText;
        }

        let mountNode = sidebarBtnEl;
        if (anchor.useRowWrapper) {
          if (!sidebarRowEl || sidebarRowEl === sidebarBtnEl) {
            sidebarRowEl = doc.createElement('div');
            sidebarRowEl.setAttribute(SIDEBAR_COMMUNITY_ROW_ATTR, 'true');
          }
          const rowCls = String(anchor.referenceRow?.className || '').trim();
          if (rowCls && sidebarRowEl.className !== rowCls) sidebarRowEl.className = rowCls;
          if (sidebarBtnEl.parentElement !== sidebarRowEl) sidebarRowEl.appendChild(sidebarBtnEl);
          mountNode = sidebarRowEl;
        } else {
          if (sidebarRowEl && sidebarRowEl !== sidebarBtnEl) {
            try { sidebarRowEl.remove(); } catch { }
          }
          sidebarRowEl = sidebarBtnEl;
        }

        const expectedNext = anchor.insertBefore || null;
        const needsInsert = mountNode.parentElement !== anchor.parent
          || (expectedNext !== mountNode && mountNode.nextSibling !== expectedNext);
        if (needsInsert) {
          if (typeof anchor.parent.insertBefore === 'function') {
            anchor.parent.insertBefore(mountNode, expectedNext);
          } else {
            anchor.parent.appendChild?.(mountNode);
          }
        }

        dedupeSidebarNodes(sidebarBtnEl, anchor.useRowWrapper ? sidebarRowEl : null);
        syncSidebarBtnGeometryAndTheme(sidebarBtnEl, refBtn, resolveLightTheme());
      } finally {
        isInternalMount = false;
      }

      ensureObservers();
      if (langChanged) rerenderActiveSurfaces();
      return true;
    }

    function setLang(nextLang) {
      return syncMount(nextLang);
    }

    function notifyHostRouteChanged() {
      if (viewState.fullPageOpen) closeFullPage({ viaNativeNav: true });
    }

    function destroy() {
      disposed = true;
      closeOpenDropdown();
      disposeSegs();
      if (autoSyncTimer) {
        clearInterval(autoSyncTimer);
        autoSyncTimer = null;
      }
      if (authPollTimer) {
        clearTimeout(authPollTimer);
        authPollTimer = null;
      }
      for (const tid of activeToastTimers) {
        try { clearTimeout(tid); } catch { }
      }
      activeToastTimers = [];
      try { closeFullPage({ viaNativeNav: true }); } catch { }
      try { closeFloatingCard(); } catch { }
      if (listenersBound && doc && win) {
        doc.removeEventListener('click', onGlobalClickCapture, true);
        doc.removeEventListener('keydown', onKeyDown);
        doc.removeEventListener('visibilitychange', onWindowFocusOrVisible);
        win.removeEventListener('resize', onWindowResize);
        win.removeEventListener('focus', onWindowFocusOrVisible);
        win.removeEventListener('ag-open-context-details', onSiblingOpenEvent);
        win.removeEventListener('ag-open-profile-home', onSiblingOpenEvent);
        win.removeEventListener('ag-host-theme-palette-change', syncAllThemes);
        listenersBound = false;
      }
      if (sidebarMutationRafId && typeof win?.cancelAnimationFrame === 'function') {
        try { win.cancelAnimationFrame(sidebarMutationRafId); } catch { }
      }
      sidebarMutationRafId = 0;
      try { themeObserver?.disconnect?.(); } catch { }
      try { sidebarObserver?.disconnect?.(); } catch { }
      themeObserver = null;
      sidebarObserver = null;
      try { (sidebarRowEl || sidebarBtnEl)?.remove?.(); } catch { }
      try { sidebarBtnEl?.remove?.(); } catch { }
      dedupeSidebarNodes(null, null);
      try { pageEl?.remove?.(); } catch { }
      try { floatingEl?.remove?.(); } catch { }
      sidebarBtnEl = null;
      sidebarRowEl = null;
      pageEl = null;
      floatingEl = null;
      boundSidebarContainer = null;
    }

    return {
      syncMount,
      setLang,
      syncTheme: syncAllThemes,
      openFullPage,
      closeFullPage,
      detachToFloatingCard,
      closeFloatingCard,
      syncGithub161,
      postMessage,
      notifyHostRouteChanged,
      getState: () => ({
        fullPageOpen: viewState.fullPageOpen,
        floatingOpen: viewState.floatingOpen,
        floatingCollapsed: viewState.floatingCollapsed,
        channel: storeState.channel,
        composerChannel: storeState.composerChannel,
        totalComments: storeState.totalComments,
        commentsCount: storeState.comments.length,
        syncStatus: storeState.syncStatus,
        authReady: storeState.authReady,
        authLogin: storeState.authLogin,
        cardGeom: {
          left: viewState.cardLeft,
          top: viewState.cardTop,
          width: viewState.cardWidth,
          height: viewState.cardHeight
        }
      }),
      getSidebarBtnEl: () => sidebarBtnEl,
      getFullPageEl: () => pageEl,
      getFloatingCardEl: () => floatingEl,
      destroy
    };
  }

  const api = {
    SIDEBAR_COMMUNITY_BTN_ID,
    SIDEBAR_COMMUNITY_ROW_ATTR,
    COMMUNITY_FULLPAGE_ID,
    COMMUNITY_FLOATING_CARD_ID,
    COMMUNITY_STYLE_ID,
    CHANNELS,
    SAFE_URL_RE,
    sanitizePlainText,
    classifyChannel,
    parseChannelAndCleanBody,
    normalizeRealComment,
    buildLocalEnvLabel,
    createCommunityLoungeController
  };

  if (rootScope && typeof rootScope === 'object') {
    rootScope.AGCommunityLounge = api;
  }
  if (typeof module === 'object' && module && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
