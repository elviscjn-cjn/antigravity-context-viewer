/**
 * 左侧主导航列「社区讨论」全仓库 GitHub Issues & PRs 双向同步原生广场与可剥离悬浮卡片模块
 * (src/renderer/community-lounge.js)
 *
 * 核心职责：
 * 1. 在左侧主导航列紧贴「上下文汇总」(#ag-sidebar-insights-btn) 正下方同级挂载 #ag-sidebar-community-btn，
 *    复用宿主原生导航几何与 8px 图文间距，保留 MutationObserver 短路 + rAF 节流与无延迟深浅主题同步；
 * 2. 提供全屏独立页 (#ag-community-lounge-page)，完整铺满右侧视口 (bottom: 0) 并联动遮罩宿主顶栏残留，
 *    零 100% 绿标、零彩色 Emoji、零毛玻璃、零假种子用户、零原生 select 下拉框；
 * 3. 全仓库 GitHub Issues（每个 Issue 即独立话题频道，#161 置顶综合讨论大厅）与 Pull Requests 双向实时同步：
 *    - 优先通过 deps / HostTransport / IPC 走后端 /community-lounge-feed、/community-lounge-comment、
 *      /community-submit-issue、/community-submit-pr；
 *    - 无后端时自带纯前端 fetch GitHub REST API 双保险兜底，并按线程缓存至内存与 localStorage 实现切帖秒开；
 * 4. 支持在插件内直接「+ 开新话题（新建 Issue）」与「+ 提交 PR」，创建成功立即插入左侧列表并自动切入讨论串；
 *    支持切换任意 #Issue / #PR 查看完整主楼（含 PR 分支与 diff 统计）与时间顺序楼层评论，并在底部直接双向回帖；
 * 5. 保留可剥离悬浮卡片 (#ag-community-floating-card)：500Hz GPU translate3d 丝滑拖拽、右下角缩放、
 *    36px 极薄单轨实时动态脉冲条，以及自绘深碳圆角上拉话题/PR 选择器与直发回帖；
 * 6. 所有外链与纯 𝕏 矢量单图标按钮统一走多通道安全外链桥 openExternalSafe。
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
  const REPO_URL = `https://github.com/${REPO_FULL_NAME}`;
  const REPO_ISSUES_URL = `${REPO_URL}/issues`;
  const ISSUE_NUMBER = 161;
  const ISSUE_URL = `${REPO_ISSUES_URL}/${ISSUE_NUMBER}`;
  const ISSUE_NEW_URL = `${REPO_ISSUES_URL}/new`;
  const PR_URL = `${REPO_URL}/blob/main/CONTRIBUTING.md`;
  const AUTHOR_X_URL = 'https://x.com/nan_elvis';
  const DEFAULT_API_BASE = 'https://api.github.com';
  const SAFE_URL_RE = /^https:\/\/(?:x\.com\/nan_elvis(?:[/?#]|$)|github\.com\/elviscjn-cjn\/antigravity-context-viewer(?:[/?#]|$)|github\.com\/login\/device(?:[/?#]|$))/i;
  const SAFE_AVATAR_RE = /^https:\/\/(?:avatars\.githubusercontent\.com|github\.com)\//i;
  const SAFE_HEX_COLOR_RE = /^[0-9a-f]{6}$/i;
  const SAFE_PR_HEAD_RE = /^[A-Za-z0-9_.-]+:[A-Za-z0-9_./-]+$/;
  const SAFE_PR_BASE_RE = /^[A-Za-z0-9_.-][A-Za-z0-9_./-]*$/;
  const SENSITIVE_RE = /(?:[A-Za-z]:\\Users\\|\/(?:Users|home)\/[^\s/]+\/|gh[pousr]_[A-Za-z0-9_]{12,}|github_pat_[A-Za-z0-9_]{12,}|Bearer\s+[A-Za-z0-9._-]{12,}|sk-[A-Za-z0-9]{16,}|eyJ[A-Za-z0-9_-]{12,})/i;
  const MAX_BODY_LEN = 800;
  const MAX_ISSUE_TITLE_LEN = 200;
  const MAX_ISSUE_BODY_LEN = 12000;
  const AUTO_SYNC_INTERVAL_MS = 30 * 1000;
  const FOCUS_SYNC_COOLDOWN_MS = 5 * 1000;
  const INDEX_PER_PAGE = 40;
  const THREAD_PER_PAGE = 50;
  const THREAD_COMMENT_LIMIT = 60;
  const MAX_CACHED_THREADS = 12;

  const STORAGE_KEYS = Object.freeze({
    INDEX_CACHE: 'ag_community_hub_index_cache_v3',
    THREAD_CACHE: 'ag_community_hub_threads_cache_v3',
    VOTES: 'ag_community_lounge_votes_v2',
    CARD_GEOM: 'ag_community_lounge_card_geom_v1'
  });

  /* 筛选分段标签定义（磁吸滑块） */
  const FILTER_TABS = Object.freeze([
    { id: 'all', labelKey: 'filterAll', shortKey: 'filterAllShort', icon: 'layers' },
    { id: 'issues', labelKey: 'filterIssues', shortKey: 'filterIssuesShort', icon: 'issueOpen' },
    { id: 'prs', labelKey: 'filterPrs', shortKey: 'filterPrsShort', icon: 'prOpen' },
    { id: 'open', labelKey: 'filterOpen', shortKey: 'filterOpenShort', icon: 'dotRing' },
    { id: 'closed', labelKey: 'filterClosed', shortKey: 'filterClosedShort', icon: 'issueClosed' }
  ]);

  /* 新建 Issue 话题类型（供自绘深碳圆角下拉菜单使用，严格对齐后端 ISSUE_CATEGORY_PREFIX） */
  const ISSUE_CATEGORIES = Object.freeze([
    { id: 'feedback', labelKey: 'catDiscussion', descKey: 'catDiscussionDesc', icon: 'bubbles', dotColor: '#5f8de8', prefix: '[Feedback]' },
    { id: 'feature', labelKey: 'catFeature', descKey: 'catFeatureDesc', icon: 'spark', dotColor: '#34d399', prefix: '[Feature]' },
    { id: 'bug', labelKey: 'catBug', descKey: 'catBugDesc', icon: 'alert', dotColor: '#f43f5e', prefix: '[Bug]' }
  ]);
  const ISSUE_CATEGORY_MAP = Object.freeze(Object.fromEntries(ISSUE_CATEGORIES.map((c) => [c.id, c])));

  /* 向后兼容保留历史频道常量导出与分类器 */
  const CHANNELS = Object.freeze([
    { id: 'all', labelKey: 'communityLounge.chAll', shortKey: 'communityLounge.chAllShort', icon: 'layers', tone: 'blue', barColor: '#5f8de8' },
    { id: 'pain', labelKey: 'communityLounge.chPain', shortKey: 'communityLounge.chPainShort', icon: 'alert', tone: 'rose', barColor: '#f43f5e' },
    { id: 'quota', labelKey: 'communityLounge.chQuota', shortKey: 'communityLounge.chQuotaShort', icon: 'bolt', tone: 'amber', barColor: '#f59e0b' },
    { id: 'account', labelKey: 'communityLounge.chAccount', shortKey: 'communityLounge.chAccountShort', icon: 'key', tone: 'teal', barColor: '#2dd4bf' },
    { id: 'plugin', labelKey: 'communityLounge.chPlugin', shortKey: 'communityLounge.chPluginShort', icon: 'puzzle', tone: 'violet', barColor: '#9d86e8' },
    { id: 'aihot', labelKey: 'communityLounge.chAihot', shortKey: 'communityLounge.chAihotShort', icon: 'spark', tone: 'emerald', barColor: '#34d399' }
  ]);

  const CHANNEL_TAG_PATTERNS = Object.freeze([
    { channel: 'pain', re: /^(?:\*\*|__)?\s*\[(?:\u5ba2\u6237\u7aef\u75db\u70b9|\u5ba2\u6236\u7aef\u75db\u9ede|\u75db\u70b9|\u75db\u9ede|client\s*pain(?:\s*points?)?|pain|bug|issue)\]\s*(?:\*\*|__)?\s*[:\uff1a-]?\s*/i },
    { channel: 'quota', re: /^(?:\*\*|__)?\s*\[(?:\u6a21\u578b\u4e0e\u989d\u5ea6|\u6a21\u578b\u8207\u984d\u5ea6|\u989d\u5ea6|\u984d\u5ea6|models?\s*(?:&|and)?\s*quota|quota)\]\s*(?:\*\*|__)?\s*[:\uff1a-]?\s*/i },
    { channel: 'account', re: /^(?:\*\*|__)?\s*\[(?:\u8d26\u53f7\u4e0e\u7b56\u7565|\u5e33\u865f\u8207\u7b56\u7565|\u8d26\u53f7|\u5e33\u865f|accounts?\s*(?:&|and)?\s*strategy|account)\]\s*(?:\*\*|__)?\s*[:\uff1a-]?\s*/i },
    { channel: 'plugin', re: /^(?:\*\*|__)?\s*\[(?:\u63d2\u4ef6\u4e0e\s*skills?|\u5916\u639b\u8207\s*skills?|\u63d2\u4ef6|\u5916\u639b|plugins?\s*(?:&|and)?\s*skills?|plugin|feature)\]\s*(?:\*\*|__)?\s*[:\uff1a-]?\s*/i },
    { channel: 'aihot', re: /^(?:\*\*|__)?\s*\[(?:ai\s*\u70ed\u70b9|ai\s*\u71b1\u9ede|\u70ed\u70b9|\u71b1\u9ede|ai\s*trends?|trends?|feedback)\]\s*(?:\*\*|__)?\s*[:\uff1a-]?\s*/i }
  ]);

  const CLASSIFY_PATTERNS = Object.freeze({
    pain: /(?:bug|freeze|hang|crash|scroll|jump|flicker|disconnect|timeout|error|lag|stuck|\u75db\u70b9|\u75db\u9ede|\u5361\u987f|\u5361\u9813|\u6389\u7ebf|\u95ea\u65ad|\u5047\u6b7b|\u6eda\u52a8|\u56de\u8df3|\u95ea\u70c1|\u62a5\u9519|\u95ee\u9898)/,
    quota: /(?:quota|5h|7d|429|neon|carbon|helium|cache|tok\/s|rate|retry|token|\u989d\u5ea6|\u984d\u5ea6|\u6263\u989d|\u7f13\u5b58|\u547d\u4e2d|\u6389\u901f|\u6a21\u578b)/,
    account: /(?:account|oauth|ultra|pro|colab|billing|switch|threshold|login|\u8d26\u53f7|\u5e33\u865f|\u5207\u53f7|\u8ba2\u9605|\u98ce\u63a7|\u767b\u5f55)/,
    plugin: /(?:plugin|skill|mcp|prompt|sidebar|compact|v1\.1|widget|asar|sidecar|installer|\u63d2\u4ef6|\u5916\u639b|\u63d0\u793a\u8bcd|\u7cbe\u7b80|\u4fa7\u680f|\u811a\u672c|\u89c4\u5219|\u5b89\u88c5)/
  });

  const EXTRA_I18N = Object.freeze({
    en: Object.freeze({
      hubTitle: 'Community Hub',
      statusSynced: 'GitHub Live Sync \u00b7 {openIssues} Issues \u00b7 {openPrs} PRs',
      statusSyncing: 'Syncing GitHub Issues & PRs...',
      statusOffline: 'GitHub Offline \u00b7 Open Repository',
      statusTooltip: 'Open elviscjn-cjn/antigravity-context-viewer Issues on GitHub',
      btnNewTopic: '+ New Topic',
      btnNewPr: '+ Submit PR',
      btnSyncHub: 'Sync',
      btnBackToThread: 'Back to Thread',
      btnOpenGithubThread: 'Open on GitHub',
      btnOpenGithubOriginal: 'Open Original',
      btnOpenRepoIssues: 'Open Repository',
      btnRefreshThread: 'Refresh',
      btnRetry: 'Retry Sync',
      btnClearSearch: 'Clear',
      btnShowAllThreads: 'Show All',
      btnExpandOp: 'Expand Full Post',
      btnCollapseOp: 'Collapse',
      btnReplyAt: 'Reply @{author}',
      btnSendReply: 'Send Reply',
      btnSending: 'Sending...',
      btnSubmitting: 'Submitting...',
      filterAll: 'All',
      filterAllShort: 'All',
      filterIssues: 'Issues',
      filterIssuesShort: 'Issues',
      filterPrs: 'Pull Requests',
      filterPrsShort: 'PRs',
      filterOpen: 'Open',
      filterOpenShort: 'Open',
      filterClosed: 'Closed / Merged',
      filterClosedShort: 'Closed',
      searchPlaceholder: 'Search #number, title, label or @author...',
      searchAria: 'Search Issues and PRs',
      tickerHint: 'Live repo stream \u00b7 {count} active updates \u00b7 Click any pill to jump',
      tickerHoverPaused: 'Paused on hover \u00b7 Click to open thread',
      tickerManualPaused: 'Ticker paused',
      tickerReadyHint: 'Hover to pause \u00b7 Click to switch thread',
      leftPaneTitle: 'Repo Channels (Issues & PRs)',
      leftPaneCount: '{count} threads',
      pinnedBadge: 'Pinned',
      stateOpen: 'Open',
      stateClosed: 'Closed',
      stateDraft: 'Draft',
      stateMerged: 'Merged',
      kindIssue: 'Issue',
      kindPr: 'PR',
      filesChanged: '{count} files',
      commentsStreamTitle: 'Replies ({count})',
      sortAsc: 'Oldest First',
      sortDesc: 'Newest First',
      noOpBody: 'No description provided in the opening post.',
      noRepliesTitle: 'No replies yet in this thread',
      noRepliesSub: 'Post the first reply below \u2014 synced directly to GitHub.',
      loadingIndexTitle: 'Syncing Issues & Pull Requests from GitHub...',
      loadingIndexSub: 'Connecting to elviscjn-cjn/antigravity-context-viewer',
      loadingThreadTitle: 'Loading thread #{number}...',
      loadingThreadSub: 'Fetching opening post and latest comments from GitHub',
      errorIndexTitle: 'Unable to reach GitHub right now',
      errorIndexSub: 'Click Retry or open the repository directly in your browser.',
      emptyFilterTitle: 'No matching Issues or PRs',
      emptyFilterSub: 'Try clearing the search query or switching back to All.',
      replyTargetIssue: 'Reply #{number}',
      replyTargetPr: 'Follow PR #{number}',
      composerPlaceholderThread: 'Reply directly to #{number} ({title}), press Enter to send...',
      pickThreadAria: 'Select Issue or PR thread',
      pickCategoryAria: 'Select topic category',
      catDiscussion: 'Discussion & Feedback',
      catDiscussionDesc: 'General discussion, questions, and ideas',
      catFeature: 'Feature Request',
      catFeatureDesc: 'Propose new features or improvements',
      catBug: 'Bug Report',
      catBugDesc: 'Report freezes, glitches, or regressions',
      newIssueTitle: 'Start a New Topic (New GitHub Issue)',
      newIssueSub: 'Created directly as a real GitHub Issue and synced into this hub immediately.',
      fieldCategory: 'Topic Category',
      fieldIssueTitle: 'Topic Title',
      fieldIssueTitlePh: 'Concise summary of your topic, idea, or issue...',
      fieldIssueBody: 'Details',
      fieldIssueBodyPh: 'Describe context, steps, or suggestions clearly (Markdown supported)...',
      fieldIncludeEnv: 'Attach sanitized client environment tag',
      btnCreateIssue: 'Publish to GitHub & Chat',
      btnOpenWebIssue: 'Prefill in Browser',
      newPrTitle: 'Submit a Pull Request',
      newPrSub: 'Open a real GitHub PR from your fork branch and track it right here.',
      fieldPrHead: 'Source Branch (owner:branch)',
      fieldPrHeadPh: 'yourname:feat/my-change',
      fieldPrBase: 'Base Branch',
      fieldPrTitle: 'PR Title',
      fieldPrTitlePh: 'feat(...): clear summary of this pull request',
      fieldPrBody: 'Change Summary',
      fieldPrBodyPh: 'Explain what changed and how it was verified...',
      fieldPrChecklist: 'Auto-append standard - [x] verification checklist',
      btnCreatePr: 'Create PR & Sync',
      btnOpenWebPr: 'Open Compare in Browser',
      floatingLead: 'GitHub Hub',
      floatingCount: '{issues}I \u00b7 {prs}PR',
      floatingQuickNew: '+ Topic',
      toastSyncStart: 'Syncing GitHub Issues & PRs...',
      toastSyncDone: 'Synced {threads} threads ({openIssues} open issues, {openPrs} open PRs).',
      toastSync304: 'Already up to date.',
      toastSyncFail: 'Unable to sync from GitHub right now.',
      toastPostedReal: 'Published reply to #{number}',
      toastViewFloor: 'View on GitHub',
      toastBodyTooLong: 'Reply must be 800 characters or fewer.',
      toastPostFailed: 'Failed to publish reply: {msg}',
      toastDraftCopied: 'Draft copied. Opening GitHub thread...',
      toastIssueInvalidTitle: 'Topic title must be between 3 and 200 characters.',
      toastIssueInvalidBody: 'Topic details must be at least 3 characters.',
      toastIssueCreated: 'Created topic #{number} and synced to hub.',
      toastIssueFailed: 'Failed to create Issue: {msg}',
      toastPrInvalidHead: 'Source branch must follow owner:branch format (e.g. yourname:feat/demo).',
      toastPrInvalidBase: 'Invalid base branch name.',
      toastPrCreated: 'Created PR #{number} and synced to hub.',
      toastPrFailed: 'Failed to create PR: {msg}',
      authNeededComment: 'Connect GitHub to post directly to #{number}',
      authNeededIssue: 'Connect GitHub to publish this new topic directly',
      authNeededPr: 'Connect GitHub to create this PR directly',
      authBtnConnect: 'Passwordless GitHub Auth',
      authBtnConnecting: 'Authorizing...',
      authBtnCopyAndOpen: 'Copy & Open GitHub',
      authCodeHint: 'Code {code} (copied) \u00b7 Confirm in browser, auto-submitting next...',
      authBtnCopyCode: 'Copy Code',
      authBtnCancel: 'Cancel',
      authSuccessAutoSubmit: 'GitHub connected (@{login}). Completing your submission...',
      authSuccessOnly: 'GitHub connected (@{login}). Two-way write ready.',
      authFailed: 'GitHub authorization failed or cancelled.',
      authConnectMini: 'Connect GitHub',
      floorLinkTitle: 'Open this exact comment on GitHub',
      reactionsTitle: '{count} GitHub reactions'
    }),
    'zh-cn': Object.freeze({
      hubTitle: '\u793e\u533a\u8ba8\u8bba',
      statusSynced: 'GitHub \u5b9e\u65f6\u540c\u6b65 \u00b7 {openIssues} \u8bdd\u9898 \u00b7 {openPrs} PR',
      statusSyncing: '\u6b63\u5728\u540c\u6b65 GitHub Issues & PRs...',
      statusOffline: 'GitHub \u6682\u672a\u8fde\u901a \u00b7 \u70b9\u51fb\u524d\u5f80\u4ed3\u5e93',
      statusTooltip: '\u70b9\u51fb\u5728\u6d4f\u89c8\u5668\u6253\u5f00\u4ed3\u5e93 Issues \u9875\u9762\u6838\u5bf9\u6700\u65b0\u8bdd\u9898',
      btnNewTopic: '+ \u5f00\u65b0\u8bdd\u9898',
      btnNewPr: '+ \u63d0\u4ea4 PR',
      btnSyncHub: '\u540c\u6b65',
      btnBackToThread: '\u8fd4\u56de\u8ba8\u8bba\u4e32',
      btnOpenGithubThread: '\u5728 GitHub \u6253\u5f00\u539f\u5e16',
      btnOpenGithubOriginal: '\u6253\u5f00\u539f\u5e16',
      btnOpenRepoIssues: '\u524d\u5f80\u4ed3\u5e93\u67e5\u770b',
      btnRefreshThread: '\u5237\u65b0\u672c\u5e16',
      btnRetry: '\u91cd\u65b0\u540c\u6b65',
      btnClearSearch: '\u6e05\u7a7a',
      btnShowAllThreads: '\u67e5\u770b\u5168\u90e8',
      btnExpandOp: '\u5c55\u5f00\u5168\u6587',
      btnCollapseOp: '\u6536\u8d77\u6b63\u6587',
      btnReplyAt: '\u63a5\u8bdd @{author}',
      btnSendReply: '\u53d1\u9001\u56de\u5e16',
      btnSending: '\u53d1\u9001\u4e2d...',
      btnSubmitting: '\u53d1\u5e03\u4e2d...',
      filterAll: '\u5168\u90e8',
      filterAllShort: '\u5168\u90e8',
      filterIssues: '\u8bdd\u9898 Issues',
      filterIssuesShort: 'Issues',
      filterPrs: '\u4ee3\u7801 PRs',
      filterPrsShort: 'PRs',
      filterOpen: '\u5f00\u653e\u4e2d',
      filterOpenShort: '\u5f00\u653e',
      filterClosed: '\u5df2\u89e3\u51b3/\u5df2\u5408\u5e76',
      filterClosedShort: '\u5df2\u5b8c\u7ed3',
      searchPlaceholder: '\u641c\u7d22 #\u7f16\u53f7\u3001\u6807\u9898\u3001\u6807\u7b7e\u6216 @\u4f5c\u8005...',
      searchAria: '\u641c\u7d22\u8bdd\u9898\u4e0e PR',
      tickerHint: '\u5168\u4ed3\u5e93\u5b9e\u65f6\u52a8\u6001 \u00b7 {count} \u6761\u6700\u65b0\u8ddf\u5e16\u4e0e\u5f00\u5e16 \u00b7 \u70b9\u51fb\u5f39\u5e55\u76f4\u8fbe\u8be5\u5e16',
      tickerHoverPaused: '\u60ac\u505c\u5df2\u9a7b\u505c \u00b7 \u70b9\u51fb\u5207\u5165\u5bf9\u5e94\u8ba8\u8bba\u4e32',
      tickerManualPaused: '\u53cc\u8f68\u5df2\u6682\u505c',
      tickerReadyHint: '\u60ac\u505c\u9a7b\u505c \u00b7 \u70b9\u51fb\u5207\u5e16',
      leftPaneTitle: '\u8bdd\u9898\u9891\u9053\u4e0e PR \u5e7f\u573a',
      leftPaneCount: '{count} \u6761',
      pinnedBadge: '\u7f6e\u9876',
      stateOpen: 'Open',
      stateClosed: 'Closed',
      stateDraft: 'Draft',
      stateMerged: 'Merged',
      kindIssue: 'Issue',
      kindPr: 'PR',
      filesChanged: '{count} files',
      commentsStreamTitle: '\u5b9e\u65f6\u8ddf\u5e16\u697c\u5c42 ({count})',
      sortAsc: '\u6309\u697c\u5c42\u6b63\u5e8f',
      sortDesc: '\u6700\u65b0\u4f18\u5148',
      noOpBody: '\u4e3b\u697c\u6682\u65e0\u8865\u5145\u8bf4\u660e\u3002',
      noRepliesTitle: '\u8be5\u8bdd\u9898\u6682\u65e0\u8ddf\u5e16\u697c\u5c42',
      noRepliesSub: '\u76f4\u63a5\u5728\u4e0b\u65b9\u56de\u5e16\u5f00\u804a\uff0c\u5185\u5bb9\u5b9e\u65f6\u53cc\u5411\u540c\u6b65\u81f3 GitHub\u3002',
      loadingIndexTitle: '\u6b63\u5728\u8fde\u63a5 GitHub \u540c\u6b65\u5168\u4ed3\u5e93 Issues \u4e0e PRs...',
      loadingIndexSub: '\u6b63\u5728\u62c9\u53d6 elviscjn-cjn/antigravity-context-viewer \u6700\u65b0\u52a8\u6001',
      loadingThreadTitle: '\u6b63\u5728\u52a0\u8f7d #{number} \u4e3b\u697c\u4e0e\u697c\u5c42\u8bc4\u8bba...',
      loadingThreadSub: '\u6b63\u5728\u4ece GitHub \u540c\u6b65\u6700\u65b0\u5b8c\u6574\u8ba8\u8bba\u4e32',
      errorIndexTitle: '\u6682\u672a\u8fde\u4e0a GitHub\uff0c\u8bf7\u70b9\u51fb\u91cd\u8bd5\u6216\u524d\u5f80\u4ed3\u5e93\u67e5\u770b',
      errorIndexSub: '\u7f51\u7edc\u6ce2\u52a8\u6216\u533f\u540d\u9650\u6d41\u65f6\u53ef\u91cd\u8bd5\uff0c\u6216\u514d\u5bc6\u8fde\u63a5 GitHub \u83b7\u53d6\u9ad8\u914d\u989d\u3002',
      emptyFilterTitle: '\u6682\u65e0\u5339\u914d\u7684\u8bdd\u9898\u6216 PR',
      emptyFilterSub: '\u53ef\u6e05\u7a7a\u641c\u7d22\u8bcd\u6216\u5207\u56de\u300c\u5168\u90e8\u300d\u67e5\u770b\u5168\u4ed3\u5e93\u8ba8\u8bba\u3002',
      replyTargetIssue: '\u56de\u590d #{number}',
      replyTargetPr: '\u8ddf\u8fdb PR #{number}',
      composerPlaceholderThread: '\u76f4\u63a5\u53cc\u5411\u56de\u5e16\u81f3 #{number}\uff08{title}\uff09\uff0c\u56de\u8f66\u53d1\u9001...',
      pickThreadAria: '\u9009\u62e9\u8981\u9605\u8bfb\u6216\u56de\u590d\u7684 Issue \u6216 PR',
      pickCategoryAria: '\u9009\u62e9\u8bdd\u9898\u7c7b\u578b',
      catDiscussion: '\u8ba8\u8bba\u4e0e\u4ea4\u6d41',
      catDiscussionDesc: '\u7ecf\u9a8c\u5206\u4eab\u3001\u95ee\u9898\u6c42\u52a9\u4e0e\u7efc\u5408\u4ea4\u6d41',
      catFeature: '\u529f\u80fd\u5efa\u8bae Feature',
      catFeatureDesc: '\u63d0\u51fa\u65b0\u80fd\u529b\u6784\u60f3\u6216\u4ea4\u4e92\u6539\u8fdb\u5efa\u8bae',
      catBug: '\u95ee\u9898\u53cd\u9988 Bug',
      catBugDesc: '\u53cd\u9988\u5361\u987f\u3001\u5f02\u5e38\u3001\u6837\u5f0f\u9519\u4f4d\u6216\u56de\u5f52\u95ee\u9898',
      newIssueTitle: '\u5f00\u65b0\u8bdd\u9898\uff08\u65b0\u5efa GitHub Issue\uff09',
      newIssueSub: '\u5728\u63d2\u4ef6\u5185\u76f4\u63a5\u65b0\u5efa\u771f\u5b9e Issue\uff0c\u53d1\u5e03\u540e\u5373\u523b\u540c\u6b65\u6210\u4e3a\u5de6\u4fa7\u72ec\u7acb\u8bdd\u9898\u9891\u9053\u5f00\u804a\u3002',
      fieldCategory: '\u8bdd\u9898\u7c7b\u578b',
      fieldIssueTitle: '\u8bdd\u9898\u6807\u9898',
      fieldIssueTitlePh: '\u4e00\u53e5\u8bdd\u8bf4\u6e05\u4f60\u7684\u8bdd\u9898\u3001\u5efa\u8bae\u6216\u9047\u5230\u7684\u95ee\u9898...',
      fieldIssueBody: '\u8be6\u7ec6\u5185\u5bb9',
      fieldIssueBodyPh: '\u8865\u5145\u80cc\u666f\u3001\u590d\u73b0\u6b65\u9aa4\u6216\u60f3\u6cd5\uff08\u652f\u6301 Markdown\uff0c\u81ea\u52a8\u62e6\u622a\u654f\u611f\u8def\u5f84\u4e0e\u5bc6\u94a5\uff09...',
      fieldIncludeEnv: '\u81ea\u52a8\u9644\u5e26\u8131\u654f\u5ba2\u6237\u7aef\u73af\u5883\u7b7e\u540d',
      btnCreateIssue: '\u7acb\u5373\u53d1\u5e03\u5230 GitHub \u5e76\u5f00\u804a',
      btnOpenWebIssue: '\u5728\u6d4f\u89c8\u5668\u9884\u586b\u6253\u5f00',
      newPrTitle: '\u63d0\u4ea4 Pull Request',
      newPrSub: '\u76f4\u63a5\u4ece Fork \u5206\u652f\u53d1\u8d77\u771f\u5b9e PR\uff0c\u521b\u5efa\u540e\u7acb\u5373\u540c\u6b65\u5230\u5e7f\u573a\u96c6\u4e2d\u8ddf\u8fdb\u8bc4\u5ba1\u3002',
      fieldPrHead: 'Fork \u6e90\u5206\u652f (owner:branch)',
      fieldPrHeadPh: 'yourname:feat/my-change',
      fieldPrBase: '\u76ee\u6807\u5206\u652f',
      fieldPrTitle: 'PR \u6807\u9898',
      fieldPrTitlePh: 'feat(...): \u7b80\u660e\u6982\u62ec\u672c\u6b21\u4ee3\u7801\u6539\u52a8',
      fieldPrBody: '\u53d8\u66f4\u4e0e\u9a8c\u8bc1\u8bf4\u660e',
      fieldPrBodyPh: '\u8bf4\u660e\u6539\u52a8\u8981\u70b9\u4e0e\u6d4b\u8bd5\u7ed3\u679c...',
      fieldPrChecklist: '\u81ea\u52a8\u9644\u5e26\u4ed3\u5e93\u89c4\u8303 - [x] \u9a8c\u6536\u6e05\u5355',
      btnCreatePr: '\u7acb\u5373\u521b\u5efa PR \u5e76\u540c\u6b65',
      btnOpenWebPr: '\u5728\u6d4f\u89c8\u5668\u6253\u5f00 Compare',
      floatingLead: 'GitHub \u5e7f\u573a',
      floatingCount: '{issues} \u8bdd\u9898 \u00b7 {prs} PR',
      floatingQuickNew: '+ \u65b0\u8bdd\u9898',
      toastSyncStart: '\u6b63\u5728\u540c\u6b65 GitHub \u5168\u4ed3\u5e93 Issues & PRs...',
      toastSyncDone: '\u5df2\u540c\u6b65 {threads} \u6761\u52a8\u6001\uff08{openIssues} \u5f00\u653e\u8bdd\u9898 \u00b7 {openPrs} \u5f00\u653e PR\uff09\u3002',
      toastSync304: '\u5df2\u662f\u6700\u65b0\u72b6\u6001\u3002',
      toastSyncFail: '\u6682\u65e0\u6cd5\u8fde\u63a5 GitHub \u540c\u6b65\uff0c\u8bf7\u7a0d\u540e\u91cd\u8bd5\u3002',
      toastPostedReal: '\u5df2\u771f\u5b9e\u56de\u5e16\u81f3 #{number}',
      toastViewFloor: '\u67e5\u770b\u539f\u697c\u5c42',
      toastBodyTooLong: '\u56de\u5e16\u957f\u5ea6\u4e0d\u80fd\u8d85\u8fc7 800 \u5b57\u3002',
      toastPostFailed: '\u56de\u5e16\u5931\u8d25\uff1a{msg}',
      toastDraftCopied: '\u5df2\u590d\u5236\u8349\u7a3f\uff0c\u6b63\u5728\u6253\u5f00 GitHub \u539f\u5e16...',
      toastIssueInvalidTitle: '\u8bdd\u9898\u6807\u9898\u9700\u4e3a 3 \u5230 200 \u4e2a\u5b57\u7b26\u3002',
      toastIssueInvalidBody: '\u8bdd\u9898\u6b63\u6587\u81f3\u5c11\u8f93\u5165 3 \u4e2a\u5b57\u7b26\u3002',
      toastIssueCreated: '\u5df2\u521b\u5efa\u65b0\u8bdd\u9898 #{number} \u5e76\u5207\u5165\u8ba8\u8bba\u4e32\u3002',
      toastIssueFailed: '\u65b0\u5efa\u8bdd\u9898\u5931\u8d25\uff1a{msg}',
      toastPrInvalidHead: '\u6e90\u5206\u652f\u683c\u5f0f\u9700\u4e3a owner:branch\uff08\u4f8b\u5982 yourname:feat/demo\uff09\u3002',
      toastPrInvalidBase: '\u76ee\u6807\u5206\u652f\u540d\u79f0\u4e0d\u5408\u6cd5\u3002',
      toastPrCreated: '\u5df2\u521b\u5efa PR #{number} \u5e76\u540c\u6b65\u5230\u5e7f\u573a\u3002',
      toastPrFailed: '\u63d0\u4ea4 PR \u5931\u8d25\uff1a{msg}',
      authNeededComment: '\u9700\u8981\u514d\u5bc6\u8fde\u63a5 GitHub \u8d26\u53f7\u624d\u80fd\u76f4\u63a5\u56de\u5e16\u81f3 #{number}',
      authNeededIssue: '\u9700\u8981\u514d\u5bc6\u8fde\u63a5 GitHub \u8d26\u53f7\u624d\u80fd\u5728\u63d2\u4ef6\u5185\u76f4\u63a5\u5f00\u65b0\u8bdd\u9898',
      authNeededPr: '\u9700\u8981\u514d\u5bc6\u8fde\u63a5 GitHub \u8d26\u53f7\u624d\u80fd\u5728\u63d2\u4ef6\u5185\u76f4\u63a5\u521b\u5efa PR',
      authBtnConnect: '\u6d4f\u89c8\u5668\u514d\u5bc6\u8fde\u63a5 GitHub',
      authBtnConnecting: '\u6388\u6743\u4e2d...',
      authBtnCopyAndOpen: '\u590d\u5236\u8349\u7a3f\u53bb GitHub \u6253\u5f00',
      authCodeHint: '\u9a8c\u8bc1\u7801 {code}\uff08\u5df2\u590d\u5236\uff09\u00b7 \u5728\u6d4f\u89c8\u5668\u786e\u8ba4\u540e\u5c06\u81ea\u52a8\u63d0\u4ea4',
      authBtnCopyCode: '\u590d\u5236\u9a8c\u8bc1\u7801',
      authBtnCancel: '\u53d6\u6d88',
      authSuccessAutoSubmit: '\u5df2\u8fde\u63a5 @{login}\uff0c\u6b63\u5728\u81ea\u52a8\u5b8c\u6210\u63d0\u4ea4...',
      authSuccessOnly: '\u5df2\u8fde\u63a5 GitHub @{login}\uff0c\u73b0\u5728\u53ef\u53cc\u5411\u76f4\u53d1\u3002',
      authFailed: 'GitHub \u6388\u6743\u672a\u5b8c\u6210\u6216\u5df2\u53d6\u6d88\u3002',
      authConnectMini: '\u8fde\u63a5 GitHub',
      floorLinkTitle: '\u70b9\u51fb\u5728\u6d4f\u89c8\u5668\u76f4\u8fbe\u8be5 GitHub \u539f\u697c\u5c42',
      reactionsTitle: 'GitHub \u539f\u697c\u5c42\u771f\u5b9e\u56de\u5e94\u6570\uff1a{count}'
    }),
    'zh-tw': Object.freeze({
      hubTitle: '\u793e\u7fa4\u8a0e\u8ad6',
      statusSynced: 'GitHub \u5373\u6642\u540c\u6b65 \u00b7 {openIssues} \u8a71\u984c \u00b7 {openPrs} PR',
      statusSyncing: '\u6b63\u5728\u540c\u6b65 GitHub Issues & PRs...',
      statusOffline: 'GitHub \u66ab\u672a\u9023\u901a \u00b7 \u9ede\u64ca\u524d\u5f80\u5009\u5eab',
      statusTooltip: '\u9ede\u64ca\u5728\u700f\u89bd\u5668\u958b\u555f\u5009\u5eab Issues \u9801\u9762\u6838\u5c0d\u6700\u65b0\u8a71\u984c',
      btnNewTopic: '+ \u958b\u65b0\u8a71\u984c',
      btnNewPr: '+ \u63d0\u4ea4 PR',
      btnSyncHub: '\u540c\u6b65',
      btnBackToThread: '\u8fd4\u56de\u8a0e\u8ad6\u4e32',
      btnOpenGithubThread: '\u5728 GitHub \u958b\u555f\u539f\u5e16',
      btnOpenGithubOriginal: '\u958b\u555f\u539f\u5e16',
      btnOpenRepoIssues: '\u524d\u5f80\u5009\u5eab\u67e5\u770b',
      btnRefreshThread: '\u91cd\u65b0\u6574\u7406\u672c\u5e16',
      btnRetry: '\u91cd\u65b0\u540c\u6b65',
      btnClearSearch: '\u6e05\u7a7a',
      btnShowAllThreads: '\u67e5\u770b\u5168\u90e8',
      btnExpandOp: '\u5c55\u958b\u5168\u6587',
      btnCollapseOp: '\u6536\u8d77\u6b63\u6587',
      btnReplyAt: '\u63a5\u8a71 @{author}',
      btnSendReply: '\u767c\u9001\u56de\u5e16',
      btnSending: '\u50b3\u9001\u4e2d...',
      btnSubmitting: '\u767c\u4f48\u4e2d...',
      filterAll: '\u5168\u90e8',
      filterAllShort: '\u5168\u90e8',
      filterIssues: '\u8a71\u984c Issues',
      filterIssuesShort: 'Issues',
      filterPrs: '\u7a0b\u5f0f\u78bc PRs',
      filterPrsShort: 'PRs',
      filterOpen: '\u958b\u653e\u4e2d',
      filterOpenShort: '\u958b\u653e',
      filterClosed: '\u5df2\u89e3\u6c7a/\u5df2\u5408\u4f75',
      filterClosedShort: '\u5df2\u5b8c\u7d50',
      searchPlaceholder: '\u641c\u5c0b #\u7de8\u865f\u3001\u6a19\u984c\u3001\u6a19\u7c64\u6216 @\u4f5c\u8005...',
      searchAria: '\u641c\u5c0b\u8a71\u984c\u8207 PR',
      tickerHint: '\u5168\u5009\u5eab\u5373\u6642\u52d5\u614b \u00b7 {count} \u5247\u6700\u65b0\u8ddf\u5e16\u8207\u958b\u5e16 \u00b7 \u9ede\u64ca\u5f48\u5e55\u76f4\u9054\u8a72\u5e16',
      tickerHoverPaused: '\u61f8\u505c\u5df2\u99d0\u505c \u00b7 \u9ede\u64ca\u5207\u5165\u5c0d\u61c9\u8a0e\u8ad6\u4e32',
      tickerManualPaused: '\u96d9\u8ecc\u5df2\u66ab\u505c',
      tickerReadyHint: '\u61f8\u505c\u99d0\u505c \u00b7 \u9ede\u64ca\u5207\u5e16',
      leftPaneTitle: '\u8a71\u984c\u983b\u9053\u8207 PR \u5ee3\u5834',
      leftPaneCount: '{count} \u5247',
      pinnedBadge: '\u7f6e\u9802',
      stateOpen: 'Open',
      stateClosed: 'Closed',
      stateDraft: 'Draft',
      stateMerged: 'Merged',
      kindIssue: 'Issue',
      kindPr: 'PR',
      filesChanged: '{count} files',
      commentsStreamTitle: '\u5373\u6642\u8ddf\u5e16\u6a13\u5c64 ({count})',
      sortAsc: '\u6309\u6a13\u5c64\u6b63\u5e8f',
      sortDesc: '\u6700\u65b0\u512a\u5148',
      noOpBody: '\u4e3b\u6a13\u66ab\u7121\u88dc\u5145\u8aaa\u660e\u3002',
      noRepliesTitle: '\u8a72\u8a71\u984c\u66ab\u7121\u8ddf\u5e16\u6a13\u5c64',
      noRepliesSub: '\u76f4\u63a5\u5728\u4e0b\u65b9\u56de\u5e16\u958b\u804a\uff0c\u5167\u5bb9\u5373\u6642\u96d9\u5411\u540c\u6b65\u81f3 GitHub\u3002',
      loadingIndexTitle: '\u6b63\u5728\u9023\u63a5 GitHub \u540c\u6b65\u5168\u5009\u5eab Issues \u8207 PRs...',
      loadingIndexSub: '\u6b63\u5728\u62c9\u53d6 elviscjn-cjn/antigravity-context-viewer \u6700\u65b0\u52d5\u614b',
      loadingThreadTitle: '\u6b63\u5728\u8f09\u5165 #{number} \u4e3b\u6a13\u8207\u6a13\u5c64\u8a55\u8ad6...',
      loadingThreadSub: '\u6b63\u5728\u5f9e GitHub \u540c\u6b65\u6700\u65b0\u5b8c\u6574\u8a0e\u8ad6\u4e32',
      errorIndexTitle: '\u66ab\u672a\u9023\u4e0a GitHub\uff0c\u8acb\u9ede\u64ca\u91cd\u8a66\u6216\u524d\u5f80\u5009\u5eab\u67e5\u770b',
      errorIndexSub: '\u7db2\u8def\u6ce2\u52d5\u6216\u533f\u540d\u9650\u6d41\u6642\u53ef\u91cd\u8a66\uff0c\u6216\u514d\u5bc6\u9023\u63a5 GitHub \u7372\u53d6\u9ad8\u914d\u984d\u3002',
      emptyFilterTitle: '\u66ab\u7121\u7b26\u5408\u7684\u8a71\u984c\u6216 PR',
      emptyFilterSub: '\u53ef\u6e05\u7a7a\u641c\u5c0b\u8a5e\u6216\u5207\u56de\u300c\u5168\u90e8\u300d\u67e5\u770b\u5168\u5009\u5eab\u8a0e\u8ad6\u3002',
      replyTargetIssue: '\u56de\u8986 #{number}',
      replyTargetPr: '\u8ddf\u9032 PR #{number}',
      composerPlaceholderThread: '\u76f4\u63a5\u96d9\u5411\u56de\u5e16\u81f3 #{number}\uff08{title}\uff09\uff0cEnter \u50b3\u9001...',
      pickThreadAria: '\u9078\u64c7\u8981\u95b1\u8b80\u6216\u56de\u8986\u7684 Issue \u6216 PR',
      pickCategoryAria: '\u9078\u64c7\u8a71\u984c\u985e\u578b',
      catDiscussion: '\u8a0e\u8ad6\u8207\u4ea4\u6d41',
      catDiscussionDesc: '\u7d93\u9a57\u5206\u4eab\u3001\u554f\u984c\u6c42\u52a9\u8207\u7d9c\u5408\u4ea4\u6d41',
      catFeature: '\u529f\u80fd\u5efa\u8b70 Feature',
      catFeatureDesc: '\u63d0\u51fa\u65b0\u80fd\u529b\u69cb\u60f3\u6216\u4e92\u52d5\u6539\u9032\u5efa\u8b70',
      catBug: '\u554f\u984c\u56de\u5831 Bug',
      catBugDesc: '\u56de\u5831\u5361\u9813\u3001\u7570\u5e38\u3001\u6a23\u5f0f\u932f\u4f4d\u6216\u56de\u6b78\u554f\u984c',
      newIssueTitle: '\u958b\u65b0\u8a71\u984c\uff08\u65b0\u5efa GitHub Issue\uff09',
      newIssueSub: '\u5728\u63d2\u4ef6\u5167\u76f4\u63a5\u65b0\u5efa\u771f\u5be6 Issue\uff0c\u767c\u4f48\u5f8c\u5373\u523b\u540c\u6b65\u6210\u70ba\u5de6\u5074\u7368\u7acb\u8a71\u984c\u983b\u9053\u958b\u804a\u3002',
      fieldCategory: '\u8a71\u984c\u985e\u578b',
      fieldIssueTitle: '\u8a71\u984c\u6a19\u984c',
      fieldIssueTitlePh: '\u4e00\u53e5\u8a71\u8aaa\u6e05\u4f60\u7684\u8a71\u984c\u3001\u5efa\u8b70\u6216\u9047\u5230\u7684\u554f\u984c...',
      fieldIssueBody: '\u8a73\u7d30\u5167\u5bb9',
      fieldIssueBodyPh: '\u88dc\u5145\u80cc\u666f\u3001\u91cd\u73fe\u6b65\u9a5f\u6216\u60f3\u6cd5\uff08\u652f\u63f4 Markdown\uff0c\u81ea\u52d5\u6514\u622a\u654f\u611f\u8def\u5f91\u8207\u91d1\u9470\uff09...',
      fieldIncludeEnv: '\u81ea\u52d5\u9644\u5e36\u812b\u654f\u7528\u6236\u7aef\u74b0\u5883\u7c3d\u540d',
      btnCreateIssue: '\u7acb\u5373\u767c\u4f48\u5230 GitHub \u4e26\u958b\u804a',
      btnOpenWebIssue: '\u5728\u700f\u89bd\u5668\u9810\u586b\u958b\u555f',
      newPrTitle: '\u63d0\u4ea4 Pull Request',
      newPrSub: '\u76f4\u63a5\u5f9e Fork \u5206\u652f\u767c\u8d77\u771f\u5be6 PR\uff0c\u5efa\u7acb\u5f8c\u7acb\u5373\u540c\u6b65\u5230\u5ee3\u5834\u96c6\u4e2d\u8ddf\u9032\u8a55\u5be9\u3002',
      fieldPrHead: 'Fork \u4f86\u6e90\u5206\u652f (owner:branch)',
      fieldPrHeadPh: 'yourname:feat/my-change',
      fieldPrBase: '\u76ee\u6a19\u5206\u652f',
      fieldPrTitle: 'PR \u6a19\u984c',
      fieldPrTitlePh: 'feat(...): \u7c21\u660e\u6982\u62ec\u672c\u6b21\u7a0b\u5f0f\u78bc\u6539\u52d5',
      fieldPrBody: '\u8b8a\u66f4\u8207\u9a57\u8b49\u8aaa\u660e',
      fieldPrBodyPh: '\u8aaa\u660e\u6539\u52d5\u8981\u9ede\u8207\u6e2c\u8a66\u7d50\u679c...',
      fieldPrChecklist: '\u81ea\u52d5\u9644\u5e36\u5009\u5eab\u898f\u7bc4 - [x] \u9a57\u6536\u6e05\u55ae',
      btnCreatePr: '\u7acb\u5373\u5efa\u7acb PR \u4e26\u540c\u6b65',
      btnOpenWebPr: '\u5728\u700f\u89bd\u5668\u958b\u555f Compare',
      floatingLead: 'GitHub \u5ee3\u5834',
      floatingCount: '{issues} \u8a71\u984c \u00b7 {prs} PR',
      floatingQuickNew: '+ \u65b0\u8a71\u984c',
      toastSyncStart: '\u6b63\u5728\u540c\u6b65 GitHub \u5168\u5009\u5eab Issues & PRs...',
      toastSyncDone: '\u5df2\u540c\u6b65 {threads} \u5247\u52d5\u614b\uff08{openIssues} \u958b\u653e\u8a71\u984c \u00b7 {openPrs} \u958b\u653e PR\uff09\u3002',
      toastSync304: '\u5df2\u662f\u6700\u65b0\u72c0\u614b\u3002',
      toastSyncFail: '\u66ab\u7121\u6cd5\u9023\u63a5 GitHub \u540c\u6b65\uff0c\u8acb\u7a0d\u5f8c\u91cd\u8a66\u3002',
      toastPostedReal: '\u5df2\u771f\u5be6\u56de\u5e16\u81f3 #{number}',
      toastViewFloor: '\u67e5\u770b\u539f\u6a13\u5c64',
      toastBodyTooLong: '\u56de\u5e16\u9577\u5ea6\u4e0d\u80fd\u8d85\u904e 800 \u5b57\u3002',
      toastPostFailed: '\u56de\u5e16\u5931\u6557\uff1a{msg}',
      toastDraftCopied: '\u5df2\u8907\u88fd\u8349\u7a3f\uff0c\u6b63\u5728\u958b\u555f GitHub \u539f\u5e16...',
      toastIssueInvalidTitle: '\u8a71\u984c\u6a19\u984c\u9700\u70ba 3 \u5230 200 \u500b\u5b57\u5143\u3002',
      toastIssueInvalidBody: '\u8a71\u984c\u6b63\u6587\u81f3\u5c11\u8f38\u5165 3 \u500b\u5b57\u5143\u3002',
      toastIssueCreated: '\u5df2\u5efa\u7acb\u65b0\u8a71\u984c #{number} \u4e26\u5207\u5165\u8a0e\u8ad6\u4e32\u3002',
      toastIssueFailed: '\u65b0\u5efa\u8a71\u984c\u5931\u6557\uff1a{msg}',
      toastPrInvalidHead: '\u4f86\u6e90\u5206\u652f\u683c\u5f0f\u9700\u70ba owner:branch\uff08\u4f8b\u5982 yourname:feat/demo\uff09\u3002',
      toastPrInvalidBase: '\u76ee\u6a19\u5206\u652f\u540d\u7a31\u4e0d\u5408\u6cd5\u3002',
      toastPrCreated: '\u5df2\u5efa\u7acb PR #{number} \u4e26\u540c\u6b65\u5230\u5ee3\u5834\u3002',
      toastPrFailed: '\u63d0\u4ea4 PR \u5931\u6557\uff1a{msg}',
      authNeededComment: '\u9700\u8981\u514d\u5bc6\u9023\u63a5 GitHub \u5e33\u865f\u624d\u80fd\u76f4\u63a5\u56de\u5e16\u81f3 #{number}',
      authNeededIssue: '\u9700\u8981\u514d\u5bc6\u9023\u63a5 GitHub \u5e33\u865f\u624d\u80fd\u5728\u63d2\u4ef6\u5167\u76f4\u63a5\u958b\u65b0\u8a71\u984c',
      authNeededPr: '\u9700\u8981\u514d\u5bc6\u9023\u63a5 GitHub \u5e33\u865f\u624d\u80fd\u5728\u63d2\u4ef6\u5167\u76f4\u63a5\u5efa\u7acb PR',
      authBtnConnect: '\u700f\u89bd\u5668\u514d\u5bc6\u9023\u63a5 GitHub',
      authBtnConnecting: '\u6388\u6b0a\u4e2d...',
      authBtnCopyAndOpen: '\u8907\u88fd\u8349\u7a3f\u53bb GitHub \u958b\u555f',
      authCodeHint: '\u9a57\u8b49\u78bc {code}\uff08\u5df2\u8907\u88fd\uff09\u00b7 \u5728\u700f\u89bd\u5668\u78ba\u8a8d\u5f8c\u5c07\u81ea\u52d5\u63d0\u4ea4',
      authBtnCopyCode: '\u8907\u88fd\u9a57\u8b49\u78bc',
      authBtnCancel: '\u53d6\u6d88',
      authSuccessAutoSubmit: '\u5df2\u9023\u63a5 @{login}\uff0c\u6b63\u5728\u81ea\u52d5\u5b8c\u6210\u63d0\u4ea4...',
      authSuccessOnly: '\u5df2\u9023\u63a5 GitHub @{login}\uff0c\u73fe\u5728\u53ef\u96d9\u5411\u76f4\u767c\u3002',
      authFailed: 'GitHub \u6388\u6b0a\u672a\u5b8c\u6210\u6216\u5df2\u53d6\u6d88\u3002',
      authConnectMini: '\u9023\u63a5 GitHub',
      floorLinkTitle: '\u9ede\u64ca\u5728\u700f\u89bd\u5668\u76f4\u9054\u8a72 GitHub \u539f\u6a13\u5c64',
      reactionsTitle: 'GitHub \u539f\u6a13\u5c64\u771f\u5be6\u56de\u61c9\u6578\uff1a{count}'
    })
  });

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
    'communityLounge.btnDetach': 'Detach Card',
    'communityLounge.btnBack': 'Back to Chat',
    'communityLounge.btnReturnFull': 'Full Page',
    'communityLounge.btnCollapseBar': 'Collapse Bar',
    'communityLounge.btnExpandCard': 'Expand Card',
    'communityLounge.btnClose': 'Close',
    'communityLounge.btnPause': 'Pause Ticker',
    'communityLounge.btnResume': 'Resume Ticker',
    'communityLounge.xContactAria': 'Contact @nan_elvis on X',
    'communityLounge.badgeAuthor': 'OWNER',
    'communityLounge.badgeFresh': 'New',
    'communityLounge.composerInputAria': 'Community discussion input',
    'communityLounge.timeJustNow': 'Just now',
    'communityLounge.timeMinAgo': '{n}m ago',
    'communityLounge.timeHourAgo': '{n}h ago',
    'communityLounge.timeDayAgo': '{n}d ago',
    'communityLounge.toastSensitive': 'Blocked potential local private path or secret token.',
    'communityLounge.toastEmpty': 'Enter a message before posting.',
    'communityLounge.navAria': 'Community filter',
    'communityLounge.resizeAria': 'Drag to resize floating card'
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

  /**
   * 清洗主楼正文：保留换行结构以便阅读，同时剥离危险 HTML/脚本/内联事件与隐藏环境注释。
   */
  function sanitizeThreadBody(input, maxLen = 6000) {
    let text = String(input == null ? '' : input);
    text = text.replace(/<!--[\s\S]*?-->/g, '');
    text = text.replace(/<\s*(script|style|iframe|object|embed|svg|math)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '');
    text = text.replace(/<br\s*\/?>/gi, '\n');
    text = text.replace(/<img\b[^>]*>/gi, '[img]');
    text = text.replace(/<\/?[a-zA-Z!][^>]*>/g, '');
    text = text.replace(/\b(?:javascript|vbscript|data)\s*:/gi, '');
    text = text.replace(/\bon[a-z]+\s*=/gi, '');
    text = text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
    text = text.replace(/\r\n?/g, '\n');
    text = text.replace(/\n{3,}/g, '\n\n').trim();
    if (text.length > maxLen) {
      text = `${text.slice(0, Math.max(1, maxLen - 3)).trimEnd()}...`;
    }
    return text;
  }

  function classifyChannel(text) {
    const low = String(text || '').toLowerCase();
    if (CLASSIFY_PATTERNS.pain.test(low)) return 'pain';
    if (CLASSIFY_PATTERNS.quota.test(low)) return 'quota';
    if (CLASSIFY_PATTERNS.account.test(low)) return 'account';
    if (CLASSIFY_PATTERNS.plugin.test(low)) return 'plugin';
    return 'aihot';
  }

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
    const ver = String(version || '1.1.3').replace(/^v/i, '').replace(/[^0-9A-Za-z._-]/g, '').slice(0, 20) || '1.1.3';
    const rawPlat = String(navObj?.userAgentData?.platform || navObj?.platform || '').toLowerCase();
    let osTag = 'Desktop';
    if (rawPlat.includes('win')) osTag = 'Win';
    else if (rawPlat.includes('mac') || rawPlat.includes('darwin')) osTag = 'macOS';
    else if (rawPlat.includes('linux')) osTag = 'Linux';
    return `${osTag} · v${ver}`;
  }

  function detectRuntimePlatform(navObj) {
    const rawPlat = String(navObj?.userAgentData?.platform || navObj?.platform || '').toLowerCase();
    if (rawPlat.includes('win')) return 'Windows';
    if (rawPlat.includes('mac') || rawPlat.includes('darwin')) return 'macOS';
    if (rawPlat.includes('linux')) return 'Linux';
    return 'Desktop';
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

  function hexToRgba(hex6, alpha) {
    const clean = SAFE_HEX_COLOR_RE.test(String(hex6 || '')) ? String(hex6) : '5f8de8';
    const num = parseInt(clean, 16);
    const r = (num >> 16) & 255;
    const g = (num >> 8) & 255;
    const b = num & 255;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function extractThreadNumberFromUrl(rawUrl) {
    const s = String(rawUrl || '');
    const m = s.match(/\/(?:issues|pull|pulls)\/(\d+)\b/i);
    if (m && m[1]) {
      const n = Number(m[1]);
      if (Number.isInteger(n) && n > 0 && n < 1000000) return n;
    }
    return 0;
  }

  function countRawReactions(raw) {
    if (Number.isFinite(Number(raw?.reactionsCount))) return Math.max(0, Number(raw.reactionsCount));
    const r = raw?.reactions;
    if (!r || typeof r !== 'object') return 0;
    if (Number.isFinite(Number(r.total_count))) return Math.max(0, Number(r.total_count));
    return Math.max(
      0,
      Number(r['+1'] || 0)
      + Number(r.heart || 0)
      + Number(r.hooray || 0)
      + Number(r.rocket || 0)
      + Number(r.laugh || 0)
      + Number(r.eyes || 0)
    );
  }

  /**
   * 归一化单个 GitHub Issue / PR 话题条目（同时兼容后端规范结构与 GitHub REST 原始结构）。
   */
  function normalizeThreadItem(raw, prExtra = null) {
    if (!raw || typeof raw !== 'object') return null;
    const num = Number(raw.number);
    if (!Number.isInteger(num) || num <= 0 || num > 999999) return null;

    const rawHtmlUrl = String(raw.htmlUrl || raw.html_url || raw.url || '').trim();
    const isPr = raw.kind === 'pr'
      || Boolean(raw.pull_request)
      || Boolean(prExtra)
      || /\/pull\/\d+/i.test(rawHtmlUrl);
    const kind = isPr ? 'pr' : 'issue';

    const merged = Boolean(
      raw.merged
      || raw.mergedAt
      || raw.merged_at
      || raw.state === 'merged'
      || raw.pull_request?.merged_at
      || prExtra?.merged
      || prExtra?.mergedAt
      || prExtra?.merged_at
    );
    const draft = isPr && !merged && Boolean(raw.draft || prExtra?.draft);
    const rawState = (raw.rawState === 'closed' || raw.state === 'closed' || merged) ? 'closed' : 'open';
    const state = merged ? 'merged' : (draft ? 'draft' : rawState);

    const authorRaw = typeof raw.author === 'string' && raw.author.trim()
      ? raw.author.trim()
      : (typeof raw.user?.login === 'string' ? raw.user.login.trim() : '');
    const author = authorRaw.replace(/[^\w.-]/g, '').slice(0, 64) || 'github_user';
    const avatarRaw = String(raw.avatarUrl || raw.user?.avatar_url || '').trim();
    const avatarUrl = SAFE_AVATAR_RE.test(avatarRaw) ? avatarRaw : '';
    const assoc = String(raw.authorAssociation || raw.author_association || 'NONE').trim().toUpperCase();
    const isAuthor = assoc === 'OWNER' || author.toLowerCase() === 'elviscjn-cjn';

    const labels = Array.isArray(raw.labels)
      ? raw.labels.map((l) => {
        const name = sanitizePlainText(typeof l === 'string' ? l : (l?.name || ''), 36);
        const colRaw = String(typeof l === 'object' && l?.color ? l.color : '5f8de8').replace(/^#/, '');
        const color = SAFE_HEX_COLOR_RE.test(colRaw) ? colRaw : '5f8de8';
        return name ? { name, color } : null;
      }).filter(Boolean).slice(0, 8)
      : [];

    const createdMs = Number.isFinite(Number(raw.createdMs))
      ? Number(raw.createdMs)
      : (Number.isFinite(Date.parse(raw.createdAt || raw.created_at)) ? Date.parse(raw.createdAt || raw.created_at) : Date.now());
    const updatedMs = Number.isFinite(Number(raw.updatedMs))
      ? Number(raw.updatedMs)
      : (Number.isFinite(Date.parse(raw.updatedAt || raw.updated_at)) ? Date.parse(raw.updatedAt || raw.updated_at) : createdMs);

    const bodyText = sanitizeThreadBody(raw.body || '', 6000);
    const bodyPreview = sanitizePlainText(raw.bodyPreview || bodyText, 200);
    const title = sanitizePlainText(raw.title || `#${num}`, MAX_ISSUE_TITLE_LEN) || `#${num}`;
    const defaultUrl = `${REPO_URL}/${kind === 'pr' ? 'pull' : 'issues'}/${num}`;
    const htmlUrl = SAFE_URL_RE.test(rawHtmlUrl) ? rawHtmlUrl : defaultUrl;

    const headLabel = sanitizePlainText(
      raw.headLabel || prExtra?.headLabel || prExtra?.head?.label || prExtra?.head?.ref || raw.head?.label || raw.head?.ref || '',
      80
    );
    const baseRef = sanitizePlainText(
      raw.baseRef || prExtra?.baseRef || prExtra?.base?.ref || raw.base?.ref || (isPr ? 'main' : ''),
      40
    );

    const additionsRaw = raw.additions ?? prExtra?.additions;
    const deletionsRaw = raw.deletions ?? prExtra?.deletions;
    const changedFilesRaw = raw.changedFiles ?? raw.changed_files ?? prExtra?.changedFiles ?? prExtra?.changed_files;

    return {
      number: num,
      kind,
      state,
      rawState,
      draft,
      merged,
      title,
      body: bodyText,
      bodyPreview,
      author,
      avatarUrl,
      authorAssociation: assoc,
      isAuthor,
      labels,
      commentsCount: Math.max(0, Number(raw.commentsCount ?? raw.comments ?? 0) || 0),
      reactionsCount: countRawReactions(raw),
      createdAt: raw.createdAt || raw.created_at || new Date(createdMs).toISOString(),
      createdMs,
      updatedAt: raw.updatedAt || raw.updated_at || new Date(updatedMs).toISOString(),
      updatedMs,
      htmlUrl,
      headLabel,
      baseRef,
      additions: Number.isFinite(Number(additionsRaw)) ? Math.max(0, Number(additionsRaw)) : null,
      deletions: Number.isFinite(Number(deletionsRaw)) ? Math.max(0, Number(deletionsRaw)) : null,
      changedFiles: Number.isFinite(Number(changedFilesRaw)) ? Math.max(0, Number(changedFilesRaw)) : null,
      isPinned: Boolean(raw.isPinned) || num === ISSUE_NUMBER,
      isFresh: Boolean(raw.isFresh)
    };
  }

  /**
   * 归一化单条真实 GitHub 评论（同时支持单帖评论流与全仓库跨帖最新评论流）。
   */
  function normalizeRealComment(raw, fallbackFloor = null, fallbackThreadNumber = null) {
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
    const derivedNum = Number(raw.threadNumber)
      || extractThreadNumberFromUrl(raw.issue_url)
      || extractThreadNumberFromUrl(rawHtmlUrl)
      || Number(fallbackThreadNumber)
      || ISSUE_NUMBER;
    const threadNumber = Number.isInteger(derivedNum) && derivedNum > 0 ? derivedNum : ISSUE_NUMBER;
    const defaultCommentUrl = commentId > 0
      ? `${REPO_ISSUES_URL}/${threadNumber}#issuecomment-${commentId}`
      : `${REPO_ISSUES_URL}/${threadNumber}`;
    const htmlUrl = SAFE_URL_RE.test(rawHtmlUrl) ? rawHtmlUrl : defaultCommentUrl;

    const reactionsCount = countRawReactions(raw);
    const floor = Number.isInteger(Number(raw.floor)) && Number(raw.floor) > 0
      ? Number(raw.floor)
      : (Number.isInteger(fallbackFloor) && fallbackFloor > 0 ? fallbackFloor : null);

    return {
      id: idStr,
      commentId: commentId || Number(idStr.replace(/^gh-/, '')) || 0,
      threadNumber,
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

  /* === 1.45px 单色线性 SVG 图标集（严格零彩色 Emoji） === */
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
      comment: [
        'M2.6 3.8A1.6 1.6 0 0 1 4.2 2.2h7.6a1.6 1.6 0 0 1 1.6 1.6v5.4a1.6 1.6 0 0 1-1.6 1.6H6.8l-2.7 2.2v-2.2h-.1a1.4 1.4 0 0 1-1.4-1.4V3.8z'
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
      check: ['M3.3 8.4 6.5 11.6 12.8 4.8'],
      plus: ['M8 3.2v9.6', 'M3.2 8h9.6'],
      search: ['M7.2 2.6a4.6 4.6 0 1 0 0 9.2 4.6 4.6 0 0 0 0-9.2z', 'M10.6 10.6 13.7 13.7'],
      pin: ['M6 2.6h4l-.6 3.8 2 2v1.2H4.6V8.4l2-2L6 2.6z', 'M8 9.6v4.1'],
      refresh: ['M13.5 8a5.5 5.5 0 1 1-1.3-3.6', 'M13.5 2.5v2.7h-2.7'],
      detach: ['M6.2 2.5h7.3v7.3', 'M9.8 2.5H4a1.5 1.5 0 0 0-1.5 1.5v8A1.5 1.5 0 0 0 4 13.5h8a1.5 1.5 0 0 0 1.5-1.5V6.2', 'M7.5 8.5 13.4 2.6'],
      expandFull: ['M9.8 2.5h3.7v3.7', 'M6.2 13.5H2.5V9.8', 'M13.5 2.5 9.1 6.9', 'M2.5 13.5 6.9 9.1'],
      back: ['M10.2 3.8 5.8 8l4.4 4.2'],
      dotRing: ['M8 2.1a5.9 5.9 0 1 0 0 11.8 5.9 5.9 0 0 0 0-11.8z', 'M8 7.6a.4.4 0 1 0 0 .8.4.4 0 0 0 0-.8z'],
      issueOpen: ['M8 2.1a5.9 5.9 0 1 0 0 11.8 5.9 5.9 0 0 0 0-11.8z', 'M8 7.5a.5.5 0 1 0 0 1 .5.5 0 0 0 0-1z'],
      issueClosed: ['M8 2.1a5.9 5.9 0 1 0 0 11.8 5.9 5.9 0 0 0 0-11.8z', 'M5.4 8.2 7.3 10.1 10.8 6.3'],
      prOpen: [
        'M4.4 5.2v5.6',
        'M9.2 4.2h1a1.3 1.3 0 0 1 1.3 1.3v5.3',
        'M10.4 2.8 9 4.2l1.4 1.4',
        'M4.4 2.5a1.35 1.35 0 1 0 0 2.7 1.35 1.35 0 0 0 0-2.7z',
        'M4.4 10.8a1.35 1.35 0 1 0 0 2.7 1.35 1.35 0 0 0 0-2.7z',
        'M11.5 10.8a1.35 1.35 0 1 0 0 2.7 1.35 1.35 0 0 0 0-2.7z'
      ],
      prDraft: [
        'M4.4 5.2v5.6',
        'M11.5 6.4v1.1',
        'M11.5 9.1v1.7',
        'M4.4 2.5a1.35 1.35 0 1 0 0 2.7 1.35 1.35 0 0 0 0-2.7z',
        'M4.4 10.8a1.35 1.35 0 1 0 0 2.7 1.35 1.35 0 0 0 0-2.7z',
        'M11.5 2.5a1.35 1.35 0 1 0 0 2.7 1.35 1.35 0 0 0 0-2.7z',
        'M11.5 10.8a1.35 1.35 0 1 0 0 2.7 1.35 1.35 0 0 0 0-2.7z'
      ],
      prMerged: [
        'M4.4 5.2v5.6',
        'M4.4 5.2c0 2.7 2.1 4.2 5.7 4.2',
        'M4.4 2.5a1.35 1.35 0 1 0 0 2.7 1.35 1.35 0 0 0 0-2.7z',
        'M4.4 10.8a1.35 1.35 0 1 0 0 2.7 1.35 1.35 0 0 0 0-2.7z',
        'M11.5 8.1a1.35 1.35 0 1 0 0 2.7 1.35 1.35 0 0 0 0-2.7z'
      ],
      close: ['M4.2 4.2l7.6 7.6', 'M11.8 4.2l-7.6 7.6'],
      external: ['M9.4 2.5h4.1v4.1', 'M13.4 2.6 7.8 8.2', 'M11.5 8.6v3.4a1.5 1.5 0 0 1-1.5 1.5H4a1.5 1.5 0 0 1-1.5-1.5V6a1.5 1.5 0 0 1 1.5-1.5h3.4'],
      link: ['M6.8 9.2 9.2 6.8', 'M5.2 11.8a2.7 2.7 0 0 1 0-3.8l1.6-1.6a2.7 2.7 0 0 1 3.8 0', 'M10.8 4.2a2.7 2.7 0 0 1 0 3.8l-1.6 1.6a2.7 2.7 0 0 1-3.8 0']
    };

    const list = paths[kind] || paths.spark;
    for (const d of list) {
      const p = mk('path');
      p.setAttribute('d', d);
      if (kind === 'prDraft' && (d.startsWith('M11.5 6.4') || d.startsWith('M11.5 9.1'))) {
        p.setAttribute('stroke-dasharray', '1.8 1.6');
      }
      svg.appendChild(p);
    }
    return svg;
  }

  function resolveThreadIconMeta(thread) {
    const kind = thread?.kind === 'pr' ? 'pr' : 'issue';
    const st = String(thread?.state || 'open');
    if (kind === 'pr') {
      if (st === 'merged') return { icon: 'prMerged', tone: 'violet', stateKey: 'stateMerged' };
      if (st === 'draft') return { icon: 'prDraft', tone: 'muted', stateKey: 'stateDraft' };
      if (st === 'closed') return { icon: 'prOpen', tone: 'rose', stateKey: 'stateClosed' };
      return { icon: 'prOpen', tone: 'emerald', stateKey: 'stateOpen' };
    }
    if (st === 'closed') return { icon: 'issueClosed', tone: 'violet', stateKey: 'stateClosed' };
    return { icon: 'issueOpen', tone: 'emerald', stateKey: 'stateOpen' };
  }

  const COMMUNITY_LOUNGE_CSS = `
    /* === 独立全屏页打开时干净接管宿主顶栏（隐藏旧会话标题栏残留） === */
    html[data-ag-community-fullpage="true"] [class*="@container/titlebar"],
    html[data-ag-community-fullpage="true"] [data-testid="pane-titlebar-toolbar"] {
      visibility: hidden !important;
      opacity: 0 !important;
      pointer-events: none !important;
    }

    /* === 左侧主导航列同级按钮 #ag-sidebar-community-btn（对齐原生导航与无延迟主题同步） === */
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

    /* === 深浅双主题实色分层变量（零毛玻璃、高对比度） === */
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
      --cl-muted-bg: rgba(148, 163, 184, 0.12);
      --cl-muted-border: rgba(148, 163, 184, 0.28);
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
      --cl-selected-bg: rgba(95, 141, 232, 0.11);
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
      --cl-muted-bg: rgba(71, 85, 105, 0.09);
      --cl-muted-border: rgba(71, 85, 105, 0.24);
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
      --cl-selected-bg: rgba(37, 99, 235, 0.08);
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
    #${COMMUNITY_FULLPAGE_ID}[hidden] { display: none !important; }
    #${COMMUNITY_FULLPAGE_ID}:not([hidden]) *,
    #${COMMUNITY_FLOATING_CARD_ID}:not([hidden]),
    #${COMMUNITY_FLOATING_CARD_ID}:not([hidden]) * {
      box-sizing: border-box;
      -webkit-app-region: no-drag !important;
      app-region: no-drag !important;
    }

    .ag-cl-ico { display: inline-block; flex-shrink: 0; vertical-align: middle; }
    .ag-cl-tone-emerald { color: var(--cl-emerald-fg); }
    .ag-cl-tone-violet { color: var(--cl-violet-fg); }
    .ag-cl-tone-rose { color: var(--cl-rose-fg); }
    .ag-cl-tone-muted { color: var(--cl-fg-muted); }
    .ag-cl-tone-blue { color: var(--cl-blue-fg); }
    .ag-cl-tone-amber { color: var(--cl-amber-fg); }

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
      gap: 6px;
      flex-wrap: wrap;
      flex-shrink: 0;
    }

    /* 顶栏实时状态指示器（零 100% 绿标，点击直达仓库 Issues 页） */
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
    .ag-cl-sync-pill:hover { background: var(--cl-surface-hover); border-color: var(--cl-border-strong); color: var(--cl-fg); }
    .ag-cl-sync-pill:focus-visible { border-color: var(--cl-border-strong) !important; }
    .ag-cl-sync-dot { width: 6.5px; height: 6.5px; border-radius: 50%; flex-shrink: 0; display: inline-block; background: var(--cl-fg-muted); }
    .ag-cl-sync-pill.is-online .ag-cl-sync-dot { background: var(--cl-emerald); }
    .ag-cl-sync-pill.is-offline .ag-cl-sync-dot { background: var(--cl-amber); }
    .ag-cl-sync-pill.is-syncing .ag-cl-sync-spinner { animation: ag-cl-spin 0.9s linear infinite; }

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
    .ag-cl-seg-thumb.is-magnetic { border-color: var(--cl-border-strong); }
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
    .ag-cl-seg-btn.is-active { color: var(--cl-fg); }
    .ag-cl-seg-count {
      font-size: 9.8px;
      color: var(--cl-fg-muted);
      padding: 1px 5px;
      border-radius: 999px;
      background: var(--cl-divider);
    }
    .ag-cl-seg-btn.is-active .ag-cl-seg-count { color: var(--cl-blue-fg); background: var(--cl-blue-bg); }

    /* 通用按钮（全量去除紫色/刺眼蓝色焦点框） */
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
    .ag-cl-btn:hover { background: var(--cl-surface-hover); border-color: var(--cl-border-strong); color: var(--cl-fg); }
    .ag-cl-btn:focus-visible { border-color: var(--cl-border-strong) !important; }
    .ag-cl-btn:active { transform: scale3d(0.97, 0.97, 1); }
    .ag-cl-btn:disabled { opacity: 0.56; cursor: default; pointer-events: none; }
    .ag-cl-btn.is-sm { height: 28px; padding: 0 10px; font-size: 11.2px; }
    .ag-cl-btn.is-primary { background: var(--cl-blue); color: #ffffff; border-color: rgba(255, 255, 255, 0.16); }
    .ag-cl-btn.is-primary:hover { background: #4b7ce0; color: #ffffff; }
    .ag-cl-btn.is-active-tab { border-color: var(--cl-blue-border); background: var(--cl-blue-bg); color: var(--cl-blue-fg); }
    .ag-cl-btn.is-ghost { background: transparent; border-color: var(--cl-border); color: var(--cl-fg-muted); height: 24px; padding: 0 8px; font-size: 10.8px; }
    .ag-cl-btn.is-ghost:hover { background: var(--cl-surface-hover); color: var(--cl-fg); }

    /* 纯 X 矢量单图标按钮 */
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
    .ag-cl-x-icon-btn:hover { background: var(--cl-x-btn-hover-bg); border-color: var(--cl-x-btn-hover-border); color: var(--cl-x-btn-hover-fg); }
    .ag-cl-x-icon-btn:focus-visible { border-color: var(--cl-border-strong) !important; }

    /* 头像 */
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
    .ag-cl-avatar.is-md { width: 24px; height: 24px; font-size: 9.8px; }
    .ag-cl-avatar-img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; border-radius: 50%; display: block; }
    .ag-cl-avatar-fallback { line-height: 1; user-select: none; }

    /* 徽章与标签芯片 */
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
    .ag-cl-badge.is-emerald { background: var(--cl-emerald-bg); border-color: var(--cl-emerald-border); color: var(--cl-emerald-fg); }
    .ag-cl-badge.is-violet { background: var(--cl-violet-bg); border-color: var(--cl-violet-border); color: var(--cl-violet-fg); }
    .ag-cl-badge.is-rose { background: var(--cl-rose-bg); border-color: var(--cl-rose-border); color: var(--cl-rose-fg); }
    .ag-cl-badge.is-amber { background: var(--cl-amber-bg); border-color: var(--cl-amber-border); color: var(--cl-amber-fg); }
    .ag-cl-badge.is-blue { background: var(--cl-blue-bg); border-color: var(--cl-blue-border); color: var(--cl-blue-fg); }
    .ag-cl-badge.is-muted { background: var(--cl-muted-bg); border-color: var(--cl-muted-border); color: var(--cl-fg-muted); }
    .ag-cl-badge.is-owner { background: var(--cl-owner-bg); border-color: var(--cl-owner-border); color: var(--cl-owner-fg); font-weight: 600; }
    .ag-cl-badge.is-mono { font-family: ui-monospace, "Cascadia Mono", "Consolas", monospace; }

    .ag-cl-label-chip {
      display: inline-flex;
      align-items: center;
      height: 17px;
      padding: 0 6px;
      border-radius: 999px;
      font-size: 9.8px;
      font-weight: 500;
      line-height: 1;
      white-space: nowrap;
      border: 1px solid var(--cl-border);
      color: var(--cl-fg-2);
      max-width: 112px;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .ag-cl-branch-chip {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      height: 17px;
      padding: 0 6px;
      border-radius: 5px;
      border: 1px solid var(--cl-border);
      background: var(--cl-inset);
      color: var(--cl-fg-muted);
      font-family: ui-monospace, "Cascadia Mono", "Consolas", monospace;
      font-size: 9.8px;
      max-width: 165px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    /* 筛选与搜索栏 */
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
    .ag-cl-channel-scroll::-webkit-scrollbar { display: none; }
    .ag-cl-channel-tools {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
      flex-wrap: wrap;
    }

    /* 深碳即时搜索框 */
    .ag-cl-search-wrap {
      position: relative;
      display: inline-flex;
      align-items: center;
      width: 224px;
      max-width: 100%;
      height: 26px;
      padding: 0 6px 0 8px;
      border-radius: 7px;
      border: 1px solid var(--cl-border);
      background: var(--cl-inset);
      color: var(--cl-fg-muted);
      transition: border-color 120ms ease, background-color 120ms ease;
    }
    .ag-cl-search-wrap:focus-within { border-color: var(--cl-border-strong); background: var(--cl-bg-elev); color: var(--cl-fg); }
    .ag-cl-search-input {
      flex: 1 1 auto;
      min-width: 0;
      border: none;
      background: transparent;
      color: var(--cl-fg);
      font-family: inherit;
      font-size: 11.2px;
      padding: 0 4px 0 6px;
      outline: none !important;
      box-shadow: none !important;
    }
    .ag-cl-search-input::placeholder { color: var(--cl-fg-muted); }
    .ag-cl-search-clear {
      appearance: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 18px;
      height: 18px;
      border: none;
      border-radius: 4px;
      background: transparent;
      color: var(--cl-fg-muted);
      cursor: pointer;
      outline: none !important;
    }
    .ag-cl-search-clear:hover { background: var(--cl-hover); color: var(--cl-fg); }
    .ag-cl-search-clear[hidden] { display: none !important; }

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
    .ag-cl-b-hint { display: inline-flex; align-items: center; gap: 5px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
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
    .ag-cl-b-wrap.is-hover-paused .ag-cl-b-pause-pill { border-color: var(--cl-amber-border); background: var(--cl-amber-bg); color: var(--cl-amber-fg); }
    .ag-cl-b-stage { padding: 5px 0 7px; display: flex; flex-direction: column; gap: 6px; overflow: hidden; }
    .ag-cl-b-lane {
      width: 100%;
      height: 34px;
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
    .ag-cl-b-lane.is-slow .ag-cl-marquee-track { animation-delay: -6s; }
    .ag-cl-b-lane:hover .ag-cl-marquee-track,
    .ag-cl-pulse-vp:hover .ag-cl-marquee-track,
    [data-cl-paused="true"] .ag-cl-marquee-track { animation-play-state: paused; }
    @keyframes ag-cl-marquee-x {
      0% { transform: translate3d(0, 0, 0); }
      100% { transform: translate3d(-50%, 0, 0); }
    }
    .ag-cl-b-bubble {
      position: relative;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 30px;
      padding: 0 8px 0 6px;
      border-radius: 999px;
      border: 1px solid var(--cl-border);
      background: var(--cl-surface-2);
      color: var(--cl-fg);
      white-space: nowrap;
      cursor: pointer;
      transition: border-color 120ms ease, background-color 120ms ease, transform 120ms ease;
    }
    .ag-cl-b-bubble:hover { border-color: var(--cl-border-strong); background: var(--cl-surface-hover); transform: translate3d(0, -1px, 0); z-index: 4; }
    .ag-cl-b-bubble.is-fresh { border-color: var(--cl-emerald); }
    .ag-cl-pill-user { font-size: 11px; font-weight: 600; color: var(--cl-fg); white-space: nowrap; flex-shrink: 0; }
    .ag-cl-b-text { font-size: 11.3px; color: var(--cl-fg-2); max-width: 240px; overflow: hidden; text-overflow: ellipsis; }
    .ag-cl-b-dock { display: none; align-items: center; gap: 4px; margin-left: 2px; padding-left: 6px; border-left: 1px solid var(--cl-divider); }
    .ag-cl-b-bubble:hover .ag-cl-b-dock { display: inline-flex; }
    .ag-cl-b-dock .ag-cl-x-icon-btn { height: 22px; min-height: 22px; }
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
    .ag-cl-b-reply-pill:hover { background: var(--cl-surface-hover); border-color: var(--cl-border-strong); color: var(--cl-fg); }

    /* 主体左右双栏工作区 */
    .ag-cl-hub-grid {
      flex: 1 1 0;
      min-height: 0;
      display: grid;
      grid-template-columns: minmax(340px, 382px) minmax(0, 1fr);
      overflow: hidden;
    }
    .ag-cl-hub-left {
      display: flex;
      flex-direction: column;
      border-right: 1px solid var(--cl-divider);
      background: var(--cl-surface);
      min-width: 0;
      min-height: 0;
      overflow: hidden;
    }
    .ag-cl-hub-right {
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
    .ag-cl-pane-title { display: inline-flex; align-items: center; gap: 6px; font-size: 11.8px; font-weight: 600; color: var(--cl-fg); white-space: nowrap; min-width: 0; }

    /* 左栏：全仓库话题频道 & PR 卡片列表 */
    .ag-cl-thread-list {
      flex: 1 1 0;
      min-height: 0;
      overflow-y: auto;
      padding: 8px 9px 14px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .ag-cl-thread-card {
      position: relative;
      display: flex;
      flex-direction: column;
      gap: 5px;
      padding: 9px 10px 9px 12px;
      border-radius: 9px;
      border: 1px solid var(--cl-border);
      background: var(--cl-surface-2);
      color: var(--cl-fg);
      cursor: pointer;
      text-align: left;
      outline: none !important;
      transition: background-color 120ms ease, border-color 120ms ease;
    }
    .ag-cl-thread-card:hover { background: var(--cl-surface-hover); border-color: var(--cl-border-strong); }
    .ag-cl-thread-card.is-selected {
      background: var(--cl-selected-bg);
      border-color: var(--cl-blue-border);
      box-shadow: inset 3px 0 0 var(--cl-blue);
    }
    .ag-cl-thread-card.is-fresh { border-color: var(--cl-emerald-border); }
    .ag-cl-thread-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      min-width: 0;
    }
    .ag-cl-thread-id-row {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      min-width: 0;
      flex-wrap: wrap;
    }
    .ag-cl-thread-num {
      font-family: ui-monospace, "Cascadia Mono", "Consolas", monospace;
      font-size: 11px;
      font-weight: 600;
      color: var(--cl-fg-2);
    }
    .ag-cl-thread-time {
      font-size: 10.2px;
      color: var(--cl-fg-muted);
      white-space: nowrap;
      flex-shrink: 0;
    }
    .ag-cl-thread-title {
      font-size: 12.2px;
      font-weight: 600;
      color: var(--cl-fg);
      line-height: 1.38;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
      word-break: break-word;
    }
    .ag-cl-thread-meta {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      flex-wrap: wrap;
      margin-top: 1px;
    }
    .ag-cl-thread-meta-left {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      min-width: 0;
      flex-wrap: wrap;
    }
    .ag-cl-thread-author {
      font-size: 10.6px;
      color: var(--cl-fg-muted);
      max-width: 110px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .ag-cl-comment-count {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      font-size: 10.4px;
      color: var(--cl-fg-muted);
      white-space: nowrap;
      flex-shrink: 0;
      padding: 1px 6px;
      border-radius: 999px;
      background: var(--cl-inset);
      border: 1px solid var(--cl-divider);
    }

    /* 右栏主楼卡（OP Card） */
    .ag-cl-op-card {
      padding: 12px 14px 10px;
      border-bottom: 1px solid var(--cl-divider);
      background: var(--cl-surface);
      display: flex;
      flex-direction: column;
      gap: 7px;
      flex-shrink: 0;
    }
    .ag-cl-op-status-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .ag-cl-op-status-left {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
      min-width: 0;
    }
    .ag-cl-op-status-right {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      flex-shrink: 0;
    }
    .ag-cl-diff-stat {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      height: 18px;
      padding: 0 7px;
      border-radius: 999px;
      border: 1px solid var(--cl-border);
      background: var(--cl-inset);
      font-family: ui-monospace, "Cascadia Mono", "Consolas", monospace;
      font-size: 10px;
      white-space: nowrap;
    }
    .ag-cl-diff-add { color: var(--cl-emerald-fg); font-weight: 600; }
    .ag-cl-diff-del { color: var(--cl-rose-fg); font-weight: 600; }
    .ag-cl-diff-files { color: var(--cl-fg-muted); }
    .ag-cl-op-title {
      font-size: 14.5px;
      font-weight: 600;
      color: var(--cl-fg);
      line-height: 1.36;
      word-break: break-word;
    }
    .ag-cl-op-author-row {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
      font-size: 11px;
      color: var(--cl-fg-muted);
    }
    .ag-cl-op-body-wrap {
      position: relative;
      padding: 9px 11px;
      border-radius: 8px;
      border: 1px solid var(--cl-divider);
      background: var(--cl-card);
    }
    .ag-cl-op-body {
      font-size: 12px;
      color: var(--cl-fg-2);
      line-height: 1.52;
      white-space: pre-wrap;
      word-break: break-word;
      max-height: 260px;
      overflow-y: auto;
    }
    .ag-cl-op-body.is-collapsed {
      max-height: 92px;
      overflow: hidden;
      -webkit-mask-image: linear-gradient(to bottom, #000 58%, transparent 100%);
      mask-image: linear-gradient(to bottom, #000 58%, transparent 100%);
    }
    .ag-cl-op-toggle {
      margin-top: 6px;
      appearance: none;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 8px;
      height: 22px;
      border-radius: 6px;
      border: 1px solid var(--cl-border);
      background: var(--cl-surface-2);
      color: var(--cl-fg-2);
      font-family: inherit;
      font-size: 10.6px;
      font-weight: 500;
      cursor: pointer;
      outline: none !important;
    }
    .ag-cl-op-toggle:hover { border-color: var(--cl-border-strong); color: var(--cl-fg); background: var(--cl-surface-hover); }

    /* 讨论楼层头部与列表 */
    .ag-cl-stream-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 6px 14px;
      border-bottom: 1px solid var(--cl-divider);
      background: var(--cl-card);
      flex-shrink: 0;
    }
    .ag-cl-stream-title {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 11.4px;
      font-weight: 600;
      color: var(--cl-fg-2);
    }
    .ag-cl-stream {
      flex: 1 1 0;
      min-height: 0;
      overflow-y: auto;
      padding: 9px 14px 16px;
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
    .ag-cl-msg-row:hover { border-color: var(--cl-border-strong); background: var(--cl-surface-2); }
    .ag-cl-msg-row.is-fresh { border-color: var(--cl-emerald-border); background: var(--cl-surface-2); box-shadow: inset 2px 0 0 var(--cl-emerald); }
    .ag-cl-msg-main { display: flex; align-items: flex-start; gap: 8px; flex: 1 1 auto; min-width: 0; }
    .ag-cl-msg-content { flex: 1 1 auto; min-width: 0; }
    .ag-cl-msg-meta { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; margin-bottom: 3px; }
    .ag-cl-msg-author { font-size: 11.6px; font-weight: 600; color: var(--cl-fg); }
    .ag-cl-msg-body { font-size: 12px; color: var(--cl-fg-2); line-height: 1.48; word-break: break-word; }
    .ag-cl-msg-ops { display: inline-flex; align-items: center; gap: 5px; flex-shrink: 0; align-self: center; }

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
    }
    .ag-cl-floor-link:hover { background: var(--cl-hover); border-color: var(--cl-border); color: var(--cl-fg); }

    .ag-cl-btn-res {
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
    }
    .ag-cl-btn-res:hover,
    .ag-cl-btn-res.is-voted { background: var(--cl-amber-bg); border-color: var(--cl-amber-border); color: var(--cl-amber-fg); }

    /* 右栏内联创作抽屉（开新话题 Issue / 提交 PR） */
    .ag-cl-drawer-body {
      flex: 1 1 0;
      min-height: 0;
      overflow-y: auto;
      padding: 14px 16px 18px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .ag-cl-drawer-sub {
      font-size: 11.4px;
      color: var(--cl-fg-muted);
      line-height: 1.45;
    }
    .ag-cl-form-grid {
      display: grid;
      grid-template-columns: minmax(0, 1.5fr) minmax(130px, 0.7fr);
      gap: 10px;
    }
    .ag-cl-field {
      display: flex;
      flex-direction: column;
      gap: 5px;
      min-width: 0;
    }
    .ag-cl-field-label {
      font-size: 11.2px;
      font-weight: 600;
      color: var(--cl-fg-2);
    }
    .ag-cl-textarea {
      width: 100%;
      min-height: 136px;
      padding: 9px 11px;
      border-radius: 8px;
      border: 1px solid var(--cl-border);
      background: var(--cl-surface);
      color: var(--cl-fg);
      font-family: inherit;
      font-size: 12px;
      line-height: 1.5;
      resize: vertical;
      outline: none !important;
      box-shadow: none !important;
      transition: border-color 120ms ease, background-color 120ms ease;
    }
    .ag-cl-textarea::placeholder { color: var(--cl-fg-muted); }
    .ag-cl-textarea:focus,
    .ag-cl-textarea:focus-visible { border-color: var(--cl-border-strong) !important; background: var(--cl-surface-2); }

    .ag-cl-check-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
      padding: 8px 10px;
      border-radius: 8px;
      border: 1px solid var(--cl-divider);
      background: var(--cl-surface);
      font-size: 11.2px;
      color: var(--cl-fg-2);
    }
    .ag-cl-check-label {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      cursor: pointer;
      user-select: none;
    }
    .ag-cl-env-preview {
      font-family: ui-monospace, "Cascadia Mono", "Consolas", monospace;
      font-size: 10.4px;
      color: var(--cl-fg-muted);
      padding: 2px 7px;
      border-radius: 5px;
      background: var(--cl-inset);
      border: 1px solid var(--cl-divider);
    }
    .ag-cl-drawer-footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 10px 16px;
      border-top: 1px solid var(--cl-divider);
      background: var(--cl-inset);
      flex-shrink: 0;
      flex-wrap: wrap;
    }
    .ag-cl-drawer-footer-ops {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      flex-wrap: wrap;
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
    .ag-cl-state-title { display: inline-flex; align-items: center; gap: 7px; font-size: 12.2px; font-weight: 600; color: var(--cl-fg); }
    .ag-cl-state-sub { font-size: 11.2px; color: var(--cl-fg-muted); line-height: 1.45; }
    .ag-cl-state-ops { display: inline-flex; align-items: center; gap: 7px; flex-wrap: wrap; margin-top: 2px; }
    .ag-cl-skel-lines { width: 100%; display: flex; flex-direction: column; gap: 7px; margin-top: 4px; }
    .ag-cl-skel-bar { height: 10px; border-radius: 5px; background: var(--cl-surface-2); border: 1px solid var(--cl-divider); }

    /* 免密 GitHub 授权引导条 */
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
    .ag-cl-auth-text { display: inline-flex; align-items: center; gap: 6px; font-size: 11.2px; color: var(--cl-fg-2); min-width: 0; }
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
    .ag-cl-auth-ops { display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; flex-shrink: 0; }

    /* 底部双向同步回帖栏 + 自绘深碳圆角菜单（零原生 select、零紫框） */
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
    .ag-cl-target-pill {
      appearance: none;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      height: 30px;
      padding: 0 9px;
      border-radius: 8px;
      border: 1px solid var(--cl-border);
      background: var(--cl-bg-elev);
      color: var(--cl-fg);
      font-family: inherit;
      font-size: 11.2px;
      font-weight: 600;
      white-space: nowrap;
      cursor: pointer;
      outline: none !important;
      flex-shrink: 0;
    }
    .ag-cl-target-pill:hover { border-color: var(--cl-border-strong); background: var(--cl-surface-hover); }

    .ag-cl-ch-dropdown { position: relative; display: inline-flex; align-items: center; flex-shrink: 0; }
    .ag-cl-ch-dropdown.is-full { width: 100%; }
    .ag-cl-ch-trigger {
      appearance: none;
      display: inline-flex;
      align-items: center;
      justify-content: space-between;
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
    .ag-cl-ch-dropdown.is-full .ag-cl-ch-trigger { width: 100%; height: 32px; }
    .ag-cl-ch-trigger:hover { background: var(--cl-surface-hover); border-color: var(--cl-border-strong); }
    .ag-cl-ch-trigger:focus,
    .ag-cl-ch-trigger:focus-visible { outline: none !important; box-shadow: none !important; border-color: var(--cl-border-strong) !important; }
    .ag-cl-ch-trigger-main { display: inline-flex; align-items: center; gap: 6px; min-width: 0; overflow: hidden; }
    .ag-cl-ch-trigger-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 150px; }
    .ag-cl-ch-dropdown.is-full .ag-cl-ch-trigger-label { max-width: none; }
    .ag-cl-ch-dot { width: 7px; height: 7px; border-radius: 50%; flex-shrink: 0; display: inline-block; }
    .ag-cl-ch-chevron { margin-left: 1px; color: var(--cl-fg-muted); transition: transform 140ms ease; flex-shrink: 0; }
    .ag-cl-ch-dropdown[data-open="true"] .ag-cl-ch-chevron { transform: rotate(180deg); }
    .ag-cl-ch-popover {
      position: absolute;
      bottom: calc(100% + 6px);
      left: 0;
      min-width: 220px;
      max-width: 340px;
      max-height: 260px;
      overflow-y: auto;
      padding: 4px;
      border-radius: 10px;
      background: var(--cl-bg-card);
      border: 1px solid var(--cl-border-strong);
      box-shadow: var(--cl-popover-shadow);
      z-index: 65;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .ag-cl-ch-popover.is-down {
      bottom: auto;
      top: calc(100% + 6px);
      width: 100%;
      max-width: none;
    }
    .ag-cl-ch-popover[hidden] { display: none !important; }
    .ag-cl-ch-option {
      appearance: none;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      width: 100%;
      min-height: 30px;
      padding: 4px 8px;
      border: none;
      border-radius: 7px;
      background: transparent;
      color: var(--cl-fg-2);
      font-family: inherit;
      font-size: 11.4px;
      font-weight: 500;
      text-align: left;
      cursor: pointer;
      outline: none !important;
      box-shadow: none !important;
      transition: background-color 100ms ease, color 100ms ease;
    }
    .ag-cl-ch-option:hover,
    .ag-cl-ch-option:focus-visible { background: var(--cl-hover); color: var(--cl-fg); }
    .ag-cl-ch-option.is-selected { background: var(--cl-hover); color: var(--cl-fg); font-weight: 600; }
    .ag-cl-ch-option-left { display: inline-flex; align-items: center; gap: 6px; min-width: 0; flex: 1 1 auto; }
    .ag-cl-ch-option-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .ag-cl-ch-option-sub { font-size: 10px; color: var(--cl-fg-muted); flex-shrink: 0; }
    .ag-cl-ch-check { color: var(--cl-emerald-fg); flex-shrink: 0; }

    .ag-cl-input {
      flex: 1 1 160px;
      min-width: 120px;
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
    .ag-cl-input.is-field { width: 100%; flex: 0 0 auto; height: 32px; }
    .ag-cl-input::placeholder { color: var(--cl-fg-muted); }
    .ag-cl-input:focus,
    .ag-cl-input:focus-visible { outline: none !important; box-shadow: none !important; border-color: var(--cl-border-strong) !important; background: var(--cl-surface-2); }

    /* 轻提示 Toast */
    .ag-cl-toast {
      position: absolute;
      right: 14px;
      bottom: 54px;
      z-index: 75;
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
    .ag-cl-toast.is-visible { opacity: 1; transform: translate3d(0, 0, 0); pointer-events: auto; }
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
    .ag-cl-toast-link:hover { background: var(--cl-emerald); color: #0b1410; }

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
    #${COMMUNITY_FLOATING_CARD_ID}[hidden] { display: none !important; }
    /* 500Hz GPU 合成层丝滑拖拽态：零回流、暂停弹幕与命中测试 */
    #${COMMUNITY_FLOATING_CARD_ID}.is-dragging {
      transition: none !important;
      will-change: transform !important;
      box-shadow: 0 10px 24px rgba(0, 0, 0, 0.36) !important;
      user-select: none !important;
    }
    #${COMMUNITY_FLOATING_CARD_ID}.is-dragging .ag-cl-marquee-track { animation-play-state: paused !important; }
    #${COMMUNITY_FLOATING_CARD_ID}.is-dragging .ag-cl-fc-body { pointer-events: none !important; }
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
    #${COMMUNITY_FLOATING_CARD_ID}[data-collapsed="true"] .ag-cl-fc-head { border-bottom: none; }
    .ag-cl-fc-head.is-dragging { cursor: grabbing; }
    .ag-cl-fc-lead { display: inline-flex; align-items: center; gap: 6px; font-size: 11.4px; font-weight: 600; color: var(--cl-fg); white-space: nowrap; flex-shrink: 0; }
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
      padding: 0 8px 0 5px;
      border-radius: 999px;
      border: 1px solid var(--cl-border);
      background: var(--cl-surface-2);
      color: var(--cl-fg);
      white-space: nowrap;
      cursor: pointer;
    }
    .ag-cl-pulse-pill:hover { border-color: var(--cl-border-strong); }
    .ag-cl-pulse-text { font-size: 11px; color: var(--cl-fg-2); max-width: 190px; overflow: hidden; text-overflow: ellipsis; }
    .ag-cl-fc-actions { display: inline-flex; align-items: center; gap: 2px; flex-shrink: 0; }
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
    .ag-cl-fc-tool-btn:hover { background: var(--cl-surface-hover); border-color: var(--cl-border-strong); color: var(--cl-fg); }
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
    .ag-cl-fc-close-btn:hover { background: var(--cl-rose-bg); border-color: var(--cl-rose-border); color: var(--cl-rose-fg); }

    .ag-cl-fc-body { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; overflow: hidden; position: relative; }
    .ag-cl-fc-body[hidden] { display: none !important; }
    .ag-cl-fc-op-mini {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      padding: 6px 9px;
      background: var(--cl-surface);
      border-bottom: 1px solid var(--cl-divider);
      flex-shrink: 0;
    }
    .ag-cl-fc-op-mini-left { display: inline-flex; align-items: center; gap: 5px; min-width: 0; flex: 1 1 auto; }
    .ag-cl-fc-op-mini-title { font-size: 11.4px; font-weight: 600; color: var(--cl-fg); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .ag-cl-fc-body .ag-cl-channel-bar { padding: 6px 8px; }
    .ag-cl-fc-body .ag-cl-b-meta { padding: 4px 9px 0; }
    .ag-cl-fc-body .ag-cl-b-stage { padding: 4px 0 6px; }
    .ag-cl-fc-body .ag-cl-stream { padding: 8px 9px 14px; gap: 7px; }
    .ag-cl-fc-body .ag-cl-msg-row { flex-direction: column; gap: 6px; padding: 8px 9px; }
    .ag-cl-fc-body .ag-cl-msg-ops { align-self: flex-end; }
    .ag-cl-fc-body .ag-cl-composer { padding: 7px 9px; }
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
    #${COMMUNITY_FLOATING_CARD_ID}[data-collapsed="true"] .ag-cl-fc-resize { display: none !important; }

    @media (max-width: 880px) {
      #${COMMUNITY_FULLPAGE_ID} .ag-cl-hub-grid {
        grid-template-columns: 1fr;
        overflow-y: auto;
      }
      #${COMMUNITY_FULLPAGE_ID} .ag-cl-hub-left {
        border-right: none;
        border-bottom: 1px solid var(--cl-divider);
        max-height: 310px;
      }
      #${COMMUNITY_FULLPAGE_ID} .ag-cl-hub-right { min-height: 380px; }
      .ag-cl-form-grid { grid-template-columns: 1fr; }
    }
    @media (prefers-reduced-motion: reduce) {
      .ag-cl-live-dot::after,
      .ag-cl-marquee-track,
      .ag-cl-sync-pill.is-syncing .ag-cl-sync-spinner { animation: none !important; }
      .ag-cl-seg-thumb,
      .ag-cl-toast { transition: none !important; }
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
    return /\b(justify-center|text-center|new-chat-capsule)\b/.test(String(btn.className || ''));
  }

  function isNavBtnSelected(btn) {
    if (!btn) return false;
    if (btn.getAttribute?.('aria-current') === 'page' || btn.getAttribute?.('aria-selected') === 'true' || btn.getAttribute?.('data-active') === 'true') {
      return true;
    }
    return /\b(bg-sidebar-secondary|bg-sidebar-accent|bg-accent|is-active|active|selected)\b/.test(String(btn.className || ''));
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
    if (tr && tr.top <= 4 && tr.height >= 18 && tr.height <= 72) titleBottom = Math.round(tr.bottom);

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
    return { left, top: titleBottom, right: vw, bottom: vh, width: Math.max(0, vw - left), height: Math.max(0, vh - titleBottom) };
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

  function sortThreadsList(list) {
    return [...list].sort((a, b) => {
      if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
      if (b.updatedMs !== a.updatedMs) return b.updatedMs - a.updatedMs;
      return b.number - a.number;
    });
  }

  /**
   * 社区讨论主控制器（全仓库 GitHub Issues 话题频道 + PRs 双向原生广场 + 可剥离悬浮卡片）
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
      if (!ht) return false;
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

    // === 真实 GitHub Issues & PRs 广场状态库（严格零假种子数据） ===
    const cachedIndex = safeStorageGet(storage, STORAGE_KEYS.INDEX_CACHE);
    const cachedThreadsMapRaw = safeStorageGet(storage, STORAGE_KEYS.THREAD_CACHE);
    const persistedVotes = safeStorageGet(storage, STORAGE_KEYS.VOTES) || {};
    const persistedGeom = safeStorageGet(storage, STORAGE_KEYS.CARD_GEOM) || {};

    const hydratedThreads = Array.isArray(cachedIndex?.threads)
      ? sortThreadsList(cachedIndex.threads.map((t) => normalizeThreadItem(t)).filter(Boolean))
      : [];
    const hydratedRecent = Array.isArray(cachedIndex?.recentComments)
      ? cachedIndex.recentComments.map((c) => normalizeRealComment(c)).filter(Boolean).slice(0, 30)
      : [];

    const threadDetailsMap = new Map();
    if (cachedThreadsMapRaw && typeof cachedThreadsMapRaw === 'object') {
      for (const [k, v] of Object.entries(cachedThreadsMapRaw)) {
        const num = Number(k);
        if (!Number.isInteger(num) || num <= 0 || !v || typeof v !== 'object') continue;
        const normThread = normalizeThreadItem(v.thread);
        const normComments = Array.isArray(v.comments)
          ? v.comments.map((c, idx) => normalizeRealComment(c, idx + 1, num)).filter(Boolean)
          : [];
        if (normThread || normComments.length) {
          threadDetailsMap.set(num, {
            thread: normThread,
            comments: normComments,
            totalComments: Math.max(normComments.length, Number(v.totalComments) || 0),
            syncedAt: Number(v.syncedAt) || 0,
            etag: typeof v.etag === 'string' ? v.etag : ''
          });
        }
      }
    }

    const defaultActiveNum = hydratedThreads.some((t) => t.number === ISSUE_NUMBER)
      ? ISSUE_NUMBER
      : (hydratedThreads[0]?.number || ISSUE_NUMBER);

    const storeState = {
      threads: hydratedThreads,
      recentComments: hydratedRecent,
      openIssuesCount: Number.isFinite(Number(cachedIndex?.openIssuesCount))
        ? Math.max(0, Number(cachedIndex.openIssuesCount))
        : hydratedThreads.filter((t) => t.kind === 'issue' && t.rawState === 'open').length,
      openPrsCount: Number.isFinite(Number(cachedIndex?.openPrsCount))
        ? Math.max(0, Number(cachedIndex.openPrsCount))
        : hydratedThreads.filter((t) => t.kind === 'pr' && t.rawState === 'open').length,
      syncedAt: Number.isFinite(Number(cachedIndex?.syncedAt)) ? Number(cachedIndex.syncedAt) : 0,
      indexEtag: typeof cachedIndex?.indexEtag === 'string' ? cachedIndex.indexEtag : '',
      syncStatus: hydratedThreads.length ? 'synced' : 'idle', // idle | loading | synced | error
      syncError: '',
      filterTab: 'all', // all | issues | prs | open | closed
      floatingFilter: 'all', // all | issues | prs
      searchQuery: '',
      activeThreadNumber: defaultActiveNum,
      activeThreadStatus: threadDetailsMap.has(defaultActiveNum) ? 'synced' : 'idle', // idle | loading | synced | error
      activeThreadError: '',
      commentSort: 'asc', // asc | desc
      rightMode: 'thread', // thread | new-issue | new-pr
      expandedOpMap: {},
      paused: false,
      draftByThread: {},
      issueForm: {
        category: 'feedback',
        title: '',
        body: '',
        includeEnv: true
      },
      prForm: {
        head: '',
        base: 'main',
        title: '',
        body: '',
        appendChecklist: true
      },
      posting: false,
      creatingIssue: false,
      creatingPr: false,
      authReady: null,
      authLogin: '',
      showAuthPrompt: false,
      authPromptContext: 'comment', // comment | issue | pr
      authInProgress: false,
      authSessionId: '',
      authUserCode: '',
      authVerificationUri: '',
      pendingAction: null,
      localLikedIds: (persistedVotes.comments && typeof persistedVotes.comments === 'object') ? { ...persistedVotes.comments } : {}
    };

    const viewState = {
      fullPageOpen: false,
      floatingOpen: false,
      floatingCollapsed: Boolean(persistedGeom.collapsed),
      cardLeft: Number.isFinite(Number(persistedGeom.left)) ? Number(persistedGeom.left) : null,
      cardTop: Number.isFinite(Number(persistedGeom.top)) ? Number(persistedGeom.top) : null,
      cardWidth: Number.isFinite(Number(persistedGeom.width)) ? Number(persistedGeom.width) : 464,
      cardHeight: Number.isFinite(Number(persistedGeom.height)) ? Number(persistedGeom.height) : 540
    };

    function persistIndexCache() {
      safeStorageSet(storage, STORAGE_KEYS.INDEX_CACHE, {
        syncedAt: storeState.syncedAt,
        indexEtag: storeState.indexEtag,
        openIssuesCount: storeState.openIssuesCount,
        openPrsCount: storeState.openPrsCount,
        threads: storeState.threads.slice(0, 50),
        recentComments: storeState.recentComments.slice(0, 30)
      });
    }

    function persistThreadCache() {
      const entries = Array.from(threadDetailsMap.entries())
        .sort((a, b) => (b[1].syncedAt || 0) - (a[1].syncedAt || 0))
        .slice(0, MAX_CACHED_THREADS);
      const obj = {};
      for (const [num, entry] of entries) {
        obj[String(num)] = {
          thread: entry.thread,
          comments: (entry.comments || []).slice(-THREAD_COMMENT_LIMIT),
          totalComments: entry.totalComments || 0,
          syncedAt: entry.syncedAt || 0,
          etag: entry.etag || ''
        };
      }
      safeStorageSet(storage, STORAGE_KEYS.THREAD_CACHE, obj);
    }

    function persistLocalLikes() {
      safeStorageSet(storage, STORAGE_KEYS.VOTES, { comments: storeState.localLikedIds });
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

    function recomputeOpenCounters() {
      storeState.openIssuesCount = storeState.threads.filter((t) => t.kind === 'issue' && t.rawState === 'open').length;
      storeState.openPrsCount = storeState.threads.filter((t) => t.kind === 'pr' && t.rawState === 'open').length;
    }

    function upsertThreadInList(threadObj) {
      if (!threadObj || !threadObj.number) return;
      const idx = storeState.threads.findIndex((t) => t.number === threadObj.number);
      if (idx >= 0) {
        const prev = storeState.threads[idx];
        storeState.threads[idx] = {
          ...prev,
          ...threadObj,
          headLabel: threadObj.headLabel || prev.headLabel || '',
          baseRef: threadObj.baseRef || prev.baseRef || '',
          additions: threadObj.additions !== null ? threadObj.additions : prev.additions,
          deletions: threadObj.deletions !== null ? threadObj.deletions : prev.deletions,
          changedFiles: threadObj.changedFiles !== null ? threadObj.changedFiles : prev.changedFiles
        };
      } else {
        storeState.threads.unshift(threadObj);
      }
      storeState.threads = sortThreadsList(storeState.threads);
      recomputeOpenCounters();
    }

    function getActiveThreadSummary() {
      const num = storeState.activeThreadNumber;
      const detail = threadDetailsMap.get(num)?.thread || null;
      const inList = storeState.threads.find((t) => t.number === num) || null;
      if (detail && inList) {
        return {
          ...inList,
          ...detail,
          commentsCount: Math.max(inList.commentsCount || 0, detail.commentsCount || 0)
        };
      }
      return detail || inList || null;
    }

    function getActiveThreadComments() {
      const entry = threadDetailsMap.get(storeState.activeThreadNumber);
      const list = Array.isArray(entry?.comments) ? [...entry.comments] : [];
      if (storeState.commentSort === 'desc') {
        list.sort((a, b) => (b.createdMs - a.createdMs) || (b.commentId - a.commentId));
      } else {
        list.sort((a, b) => (a.createdMs - b.createdMs) || (a.commentId - b.commentId));
      }
      return list;
    }

    // === 前后端双通道拉取全仓库 Issues/PRs 索引与单帖详情（带纯前端 fetch 兜底） ===
    let inFlightIndexPromise = null;
    let indexSyncSeq = 0;
    let threadLoadSeq = 0;
    let autoSyncTimer = null;
    let authPollTimer = null;

    function getFetchImpl() {
      if (typeof deps.fetch === 'function') return deps.fetch;
      if (typeof win?.fetch === 'function') return win.fetch.bind(win);
      if (typeof fetch === 'function') return fetch;
      return null;
    }

    async function fetchJsonDirect(url, etagValue = '', force = false) {
      const fetchFn = getFetchImpl();
      if (!fetchFn) return { ok: false, status: 0, etag: '', data: null };
      const headers = { Accept: 'application/vnd.github+json' };
      if (!force && etagValue) headers['If-None-Match'] = etagValue;
      const controller = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = controller ? setTimeout(() => { try { controller.abort(); } catch { } }, 7500) : null;
      try {
        const resp = await fetchFn(url, {
          method: 'GET',
          headers,
          signal: controller ? controller.signal : undefined
        });
        const nextEtag = resp?.headers?.get?.('etag') || '';
        if (resp?.status === 304) return { ok: true, status: 304, etag: nextEtag || etagValue, data: null };
        if (!resp?.ok) return { ok: false, status: resp?.status || 0, etag: nextEtag, data: null };
        const data = await resp.json();
        return { ok: true, status: resp.status || 200, etag: nextEtag, data };
      } catch {
        return { ok: false, status: 0, etag: '', data: null };
      } finally {
        if (timer) clearTimeout(timer);
      }
    }

    async function fetchHubIndexViaFrontendFallback(force) {
      const issuesUrl = `${apiBaseUrl}/repos/${REPO_FULL_NAME}/issues?state=all&sort=updated&direction=desc&per_page=${INDEX_PER_PAGE}`;
      const pullsUrl = `${apiBaseUrl}/repos/${REPO_FULL_NAME}/pulls?state=all&sort=updated&direction=desc&per_page=30`;
      const recentUrl = `${apiBaseUrl}/repos/${REPO_FULL_NAME}/issues/comments?sort=created&direction=desc&per_page=25`;

      const [issuesRes, pullsRes, recentRes] = await Promise.all([
        fetchJsonDirect(issuesUrl, storeState.indexEtag, force),
        fetchJsonDirect(pullsUrl, '', true),
        fetchJsonDirect(recentUrl, '', true)
      ]);

      if (!force && issuesRes.status === 304 && storeState.threads.length > 0) {
        return {
          ok: true,
          mode: 'index',
          status: 304,
          notModified: true,
          syncedAt: Date.now(),
          indexEtag: issuesRes.etag || storeState.indexEtag,
          threads: storeState.threads,
          recentComments: storeState.recentComments,
          openIssuesCount: storeState.openIssuesCount,
          openPrsCount: storeState.openPrsCount
        };
      }

      if (!issuesRes.ok || !Array.isArray(issuesRes.data)) {
        return { ok: false, status: issuesRes.status || 0, reason: 'fetch_index_failed', message: ex('toastSyncFail') };
      }

      const prMetaMap = new Map();
      if (pullsRes.ok && Array.isArray(pullsRes.data)) {
        for (const pr of pullsRes.data) {
          const n = Number(pr?.number);
          if (Number.isInteger(n) && n > 0) prMetaMap.set(n, pr);
        }
      }

      const threadsMap = new Map();
      for (const rawItem of issuesRes.data) {
        const n = Number(rawItem?.number);
        const norm = normalizeThreadItem(rawItem, prMetaMap.get(n) || null);
        if (norm) threadsMap.set(norm.number, norm);
      }

      if (!threadsMap.has(ISSUE_NUMBER)) {
        const pinRes = await fetchJsonDirect(`${apiBaseUrl}/repos/${REPO_FULL_NAME}/issues/${ISSUE_NUMBER}`, '', true);
        if (pinRes.ok && pinRes.data && typeof pinRes.data === 'object') {
          const pinned = normalizeThreadItem({ ...pinRes.data, isPinned: true });
          if (pinned) threadsMap.set(pinned.number, pinned);
        }
      }

      const threads = sortThreadsList(Array.from(threadsMap.values()));
      const recentComments = (recentRes.ok && Array.isArray(recentRes.data))
        ? recentRes.data.map((c) => normalizeRealComment(c)).filter(Boolean)
          .sort((a, b) => (b.createdMs - a.createdMs) || (b.commentId - a.commentId))
          .slice(0, 25)
        : [];

      const openIssuesCount = threads.filter((t) => t.kind === 'issue' && t.rawState === 'open').length;
      const openPrsCount = threads.filter((t) => t.kind === 'pr' && t.rawState === 'open').length;

      return {
        ok: true,
        mode: 'index',
        status: 200,
        repo: REPO_FULL_NAME,
        syncedAt: Date.now(),
        fromCache: false,
        indexEtag: issuesRes.etag || '',
        openIssuesCount,
        openPrsCount,
        threads,
        recentComments
      };
    }

    async function fetchThreadViaFrontendFallback(number, force) {
      const num = Number(number);
      const cached = threadDetailsMap.get(num) || null;
      const issueRes = await fetchJsonDirect(`${apiBaseUrl}/repos/${REPO_FULL_NAME}/issues/${num}`, cached?.etag || '', force);
      if (!force && issueRes.status === 304 && cached && cached.thread) {
        return {
          ok: true,
          mode: 'thread',
          number: num,
          status: 304,
          notModified: true,
          syncedAt: Date.now(),
          totalComments: cached.totalComments,
          thread: cached.thread,
          comments: cached.comments
        };
      }
      if (!issueRes.ok || !issueRes.data || typeof issueRes.data !== 'object') {
        return { ok: false, status: issueRes.status || 0, reason: 'fetch_thread_failed', message: ex('toastSyncFail') };
      }

      let prExtra = null;
      if (issueRes.data.pull_request) {
        const prRes = await fetchJsonDirect(`${apiBaseUrl}/repos/${REPO_FULL_NAME}/pulls/${num}`, '', true);
        if (prRes.ok && prRes.data && typeof prRes.data === 'object') prExtra = prRes.data;
      }

      const thread = normalizeThreadItem(issueRes.data, prExtra);
      const totalComments = Math.max(0, Number(issueRes.data.comments) || 0);
      const mergedMap = new Map();

      const ingest = (arr, pageNum) => {
        if (!Array.isArray(arr)) return;
        arr.forEach((rawItem, idx) => {
          const floor = (pageNum - 1) * THREAD_PER_PAGE + idx + 1;
          const norm = normalizeRealComment(rawItem, floor, num);
          if (norm) mergedMap.set(norm.commentId, norm);
        });
      };

      if (totalComments > 0) {
        const lastPage = Math.max(1, Math.ceil(totalComments / THREAD_PER_PAGE));
        const lastRes = await fetchJsonDirect(
          `${apiBaseUrl}/repos/${REPO_FULL_NAME}/issues/${num}/comments?per_page=${THREAD_PER_PAGE}&page=${lastPage}`,
          '',
          true
        );
        if (lastRes.ok && Array.isArray(lastRes.data)) {
          ingest(lastRes.data, lastPage);
          if (lastPage > 1 && lastRes.data.length < 30) {
            const prevPage = lastPage - 1;
            const prevRes = await fetchJsonDirect(
              `${apiBaseUrl}/repos/${REPO_FULL_NAME}/issues/${num}/comments?per_page=${THREAD_PER_PAGE}&page=${prevPage}`,
              '',
              true
            );
            if (prevRes.ok && Array.isArray(prevRes.data)) ingest(prevRes.data, prevPage);
          }
        }
      }

      const comments = Array.from(mergedMap.values())
        .sort((a, b) => (a.createdMs - b.createdMs) || (a.commentId - b.commentId))
        .slice(-THREAD_COMMENT_LIMIT);

      return {
        ok: true,
        mode: 'thread',
        number: num,
        status: 200,
        syncedAt: Date.now(),
        etag: issueRes.etag || '',
        totalComments,
        thread,
        comments
      };
    }

    async function fetchFeedChannel(payload) {
      if (typeof deps.fetchLoungeFeed === 'function') {
        return await deps.fetchLoungeFeed(payload);
      }
      const ht = getHostTransportObj();
      if (ht) {
        try {
          const res = await ht.invoke('/community-lounge-feed', payload);
          if (res && typeof res === 'object' && res.code !== 'UNSUPPORTED_IN_IDE_HOST') return res;
        } catch { }
      }
      if (typeof win?.contextMeterAPI?.getCommunityLoungeFeed === 'function') {
        try {
          const res = await win.contextMeterAPI.getCommunityLoungeFeed(payload);
          if (res && typeof res === 'object') return res;
        } catch { }
      }
      if (payload.mode === 'thread' && payload.number) {
        return await fetchThreadViaFrontendFallback(payload.number, payload.force === true);
      }
      return await fetchHubIndexViaFrontendFallback(payload.force === true);
    }

    async function syncHubIndex(opts = {}) {
      const options = (opts && typeof opts === 'object') ? opts : {};
      const force = options.force === true;
      if (inFlightIndexPromise && !force) return await inFlightIndexPromise;

      const mySeq = ++indexSyncSeq;
      const prevStatus = storeState.syncStatus;
      storeState.syncStatus = 'loading';
      storeState.syncError = '';
      if (!storeState.threads.length || prevStatus !== 'synced') {
        rerenderActiveSurfaces();
      } else {
        updateSyncIndicatorOnly();
      }

      const task = (async () => {
        try {
          const res = await fetchFeedChannel({
            mode: 'index',
            state: 'all',
            perPage: INDEX_PER_PAGE,
            force
          });
          if (disposed || mySeq !== indexSyncSeq) return { ok: false, stale: true, message: '' };

          if (res && typeof res.authReady === 'boolean') storeState.authReady = res.authReady;
          if (res && typeof res.authLogin === 'string' && res.authLogin.trim()) storeState.authLogin = res.authLogin.trim();

          if (res && res.ok) {
            const nowMs = Number.isFinite(Number(res.syncedAt)) ? Number(res.syncedAt) : Date.now();
            if (typeof res.indexEtag === 'string' && res.indexEtag) storeState.indexEtag = res.indexEtag;

            if (res.notModified === true || res.status === 304) {
              storeState.syncedAt = nowMs;
              storeState.syncStatus = 'synced';
              persistIndexCache();
              rerenderActiveSurfaces();
              return { ok: true, status: 304, threadsCount: storeState.threads.length, message: ex('toastSync304') };
            }

            let threads = Array.isArray(res.threads)
              ? sortThreadsList(res.threads.map((t) => normalizeThreadItem(t)).filter(Boolean))
              : [];

            // 兼容旧版只返回 #161 comments 的后端响应
            if (!threads.length && Array.isArray(res.comments)) {
              const legacyComments = res.comments.map((c, idx) => normalizeRealComment(c, idx + 1, ISSUE_NUMBER)).filter(Boolean);
              const fallback161 = normalizeThreadItem({
                number: ISSUE_NUMBER,
                kind: 'issue',
                state: 'open',
                title: `Community Discussion #${ISSUE_NUMBER}`,
                body: '',
                author: 'elviscjn-cjn',
                authorAssociation: 'OWNER',
                commentsCount: Number(res.totalComments) || legacyComments.length,
                updatedMs: legacyComments[0]?.createdMs || nowMs,
                htmlUrl: ISSUE_URL,
                isPinned: true
              });
              if (fallback161) threads = [fallback161];
              threadDetailsMap.set(ISSUE_NUMBER, {
                thread: fallback161,
                comments: [...legacyComments].sort((a, b) => a.createdMs - b.createdMs),
                totalComments: Number(res.totalComments) || legacyComments.length,
                syncedAt: nowMs,
                etag: ''
              });
              persistThreadCache();
            }

            const recentRaw = Array.isArray(res.recentComments) ? res.recentComments : (Array.isArray(res.comments) ? res.comments : []);
            const recentComments = recentRaw.map((c) => normalizeRealComment(c)).filter(Boolean)
              .sort((a, b) => (b.createdMs - a.createdMs) || (b.commentId - a.commentId))
              .slice(0, 30);

            storeState.threads = threads;
            storeState.recentComments = recentComments;
            storeState.openIssuesCount = Number.isFinite(Number(res.openIssuesCount))
              ? Math.max(0, Number(res.openIssuesCount))
              : threads.filter((t) => t.kind === 'issue' && t.rawState === 'open').length;
            storeState.openPrsCount = Number.isFinite(Number(res.openPrsCount))
              ? Math.max(0, Number(res.openPrsCount))
              : threads.filter((t) => t.kind === 'pr' && t.rawState === 'open').length;
            storeState.syncedAt = nowMs;
            storeState.syncStatus = 'synced';
            storeState.syncError = '';

            // 确保默认选中有效话题（优先保留当前选中，其次 #161，再次第一条）
            if (!threads.some((t) => t.number === storeState.activeThreadNumber)) {
              const pinned = threads.find((t) => t.number === ISSUE_NUMBER || t.isPinned);
              storeState.activeThreadNumber = pinned ? pinned.number : (threads[0]?.number || ISSUE_NUMBER);
            }

            persistIndexCache();
            rerenderActiveSurfaces();

            // 如果当前选中帖子尚无详情缓存或显式强刷，顺带同步该帖主楼与楼层
            const activeNum = storeState.activeThreadNumber;
            const cachedActive = threadDetailsMap.get(activeNum);
            if (activeNum && (force || !cachedActive || !cachedActive.syncedAt)) {
              void loadThread(activeNum, { force, silent: true });
            }

            return {
              ok: true,
              status: Number(res.status) || 200,
              threadsCount: threads.length,
              openIssuesCount: storeState.openIssuesCount,
              openPrsCount: storeState.openPrsCount,
              message: ex('toastSyncDone', {
                threads: threads.length,
                openIssues: storeState.openIssuesCount,
                openPrs: storeState.openPrsCount
              })
            };
          }

          storeState.syncStatus = storeState.threads.length ? 'synced' : 'error';
          storeState.syncError = String(res?.message || res?.reason || ex('toastSyncFail'));
          rerenderActiveSurfaces();
          return { ok: false, status: Number(res?.status) || 0, reason: res?.reason || 'sync_failed', message: storeState.syncError };
        } catch (err) {
          if (disposed || mySeq !== indexSyncSeq) return { ok: false, stale: true, message: '' };
          storeState.syncStatus = storeState.threads.length ? 'synced' : 'error';
          storeState.syncError = String(err?.message || ex('toastSyncFail'));
          rerenderActiveSurfaces();
          return { ok: false, status: 0, reason: 'sync_exception', message: storeState.syncError };
        }
      })();

      inFlightIndexPromise = task;
      task.finally(() => {
        if (inFlightIndexPromise === task) inFlightIndexPromise = null;
      });
      return await task;
    }

    async function loadThread(number, opts = {}) {
      const num = Number(number);
      if (!Number.isInteger(num) || num <= 0) return { ok: false, reason: 'invalid_number' };
      const force = opts.force === true;
      const isCurrent = num === storeState.activeThreadNumber;
      const mySeq = ++threadLoadSeq;
      const existing = threadDetailsMap.get(num) || null;

      if (isCurrent) {
        storeState.activeThreadStatus = existing ? 'synced' : 'loading';
        storeState.activeThreadError = '';
        if (!existing) rerenderActiveSurfaces();
      }

      try {
        const res = await fetchFeedChannel({ mode: 'thread', number: num, force });
        if (disposed) return { ok: false, stale: true };

        if (res && typeof res.authReady === 'boolean') storeState.authReady = res.authReady;
        if (res && typeof res.authLogin === 'string' && res.authLogin.trim()) storeState.authLogin = res.authLogin.trim();

        if (res && res.ok) {
          const nowMs = Number.isFinite(Number(res.syncedAt)) ? Number(res.syncedAt) : Date.now();
          if (res.notModified === true && existing) {
            existing.syncedAt = nowMs;
            if (num === storeState.activeThreadNumber) {
              storeState.activeThreadStatus = 'synced';
              rerenderActiveSurfaces();
            }
            return { ok: true, status: 304, number: num, thread: existing.thread, comments: existing.comments };
          }

          const rawThread = res.thread || storeState.threads.find((t) => t.number === num) || null;
          const normThread = rawThread ? normalizeThreadItem(rawThread) : null;
          const rawComments = Array.isArray(res.comments) ? res.comments : [];
          const normComments = rawComments
            .map((c, idx) => normalizeRealComment(c, idx + 1, num))
            .filter(Boolean)
            .sort((a, b) => (a.createdMs - b.createdMs) || (a.commentId - b.commentId))
            .slice(-THREAD_COMMENT_LIMIT);
          const totalComments = Math.max(
            normComments.length,
            Number(res.totalComments ?? normThread?.commentsCount ?? 0) || 0
          );

          if (normThread) {
            normThread.commentsCount = Math.max(normThread.commentsCount, totalComments);
            upsertThreadInList(normThread);
          }

          threadDetailsMap.set(num, {
            thread: normThread || existing?.thread || null,
            comments: normComments,
            totalComments,
            syncedAt: nowMs,
            etag: typeof res.etag === 'string' ? res.etag : (existing?.etag || '')
          });
          persistThreadCache();
          persistIndexCache();

          if (num === storeState.activeThreadNumber && mySeq === threadLoadSeq) {
            storeState.activeThreadStatus = 'synced';
            storeState.activeThreadError = '';
            rerenderActiveSurfaces();
          }
          return { ok: true, number: num, thread: normThread, comments: normComments, totalComments };
        }

        if (num === storeState.activeThreadNumber && mySeq === threadLoadSeq) {
          storeState.activeThreadStatus = existing ? 'synced' : 'error';
          storeState.activeThreadError = String(res?.message || res?.reason || ex('toastSyncFail'));
          rerenderActiveSurfaces();
        }
        return { ok: false, number: num, reason: res?.reason || 'load_thread_failed', message: res?.message || ex('toastSyncFail') };
      } catch (err) {
        if (num === storeState.activeThreadNumber && mySeq === threadLoadSeq) {
          storeState.activeThreadStatus = existing ? 'synced' : 'error';
          storeState.activeThreadError = String(err?.message || ex('toastSyncFail'));
          rerenderActiveSurfaces();
        }
        return { ok: false, number: num, reason: 'load_thread_exception', message: err?.message || ex('toastSyncFail') };
      }
    }

    function selectThread(number, opts = {}) {
      const num = Number(number);
      if (!Number.isInteger(num) || num <= 0) return;
      storeState.activeThreadNumber = num;
      storeState.rightMode = 'thread';
      storeState.showAuthPrompt = false;
      const cached = threadDetailsMap.get(num);
      storeState.activeThreadStatus = cached ? 'synced' : 'loading';
      storeState.activeThreadError = '';
      rerenderActiveSurfaces();
      void loadThread(num, { force: opts.force === true });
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
        void syncHubIndex({ force: false, silent: true });
      }, AUTO_SYNC_INTERVAL_MS);
    }

    // === 双向写操作通道（任意 Issue/PR 回帖 + 新建 Issue + 新建 PR + 免密 GitHub OAuth） ===
    async function invokeCommentBackend(number, body) {
      const payload = { number, body };
      if (typeof deps.postLoungeComment === 'function') return await deps.postLoungeComment(payload);
      const ht = getHostTransportObj();
      if (ht) {
        try {
          const res = await ht.invoke('/community-lounge-comment', payload);
          if (res && typeof res === 'object' && res.code !== 'UNSUPPORTED_IN_IDE_HOST') return res;
        } catch (err) {
          return { ok: false, reason: 'transport_error', message: err?.message || 'transport_failed' };
        }
      }
      const ipcFn = win?.contextMeterAPI?.submitCommunityLoungeComment || win?.contextMeterAPI?.postCommunityLoungeComment;
      if (typeof ipcFn === 'function') {
        try {
          const res = await ipcFn(payload);
          if (res && typeof res === 'object') return res;
        } catch (err) {
          return { ok: false, reason: 'ipc_error', message: err?.message || 'ipc_failed' };
        }
      }
      return { ok: false, reason: 'auth_required', message: ex('authNeededComment', { number }) };
    }

    async function invokeCreateIssueBackend(payload) {
      if (typeof deps.createLoungeIssue === 'function') return await deps.createLoungeIssue(payload);
      const ht = getHostTransportObj();
      if (ht) {
        try {
          const res = await ht.invoke('/community-submit-issue', payload);
          if (res && typeof res === 'object' && res.code !== 'UNSUPPORTED_IN_IDE_HOST') return res;
        } catch (err) {
          return { ok: false, reason: 'transport_error', message: err?.message || 'transport_failed' };
        }
      }
      if (typeof win?.contextMeterAPI?.submitCommunityIssue === 'function') {
        try {
          const res = await win.contextMeterAPI.submitCommunityIssue(payload);
          if (res && typeof res === 'object') return res;
        } catch (err) {
          return { ok: false, reason: 'ipc_error', message: err?.message || 'ipc_failed' };
        }
      }
      return { ok: false, reason: 'auth_required', fallbackWeb: true, message: ex('authNeededIssue') };
    }

    async function invokeCreatePrBackend(payload) {
      if (typeof deps.createLoungePr === 'function') return await deps.createLoungePr(payload);
      const ht = getHostTransportObj();
      if (ht) {
        try {
          const res = await ht.invoke('/community-submit-pr', payload);
          if (res && typeof res === 'object' && res.code !== 'UNSUPPORTED_IN_IDE_HOST') return res;
        } catch (err) {
          return { ok: false, reason: 'transport_error', message: err?.message || 'transport_failed' };
        }
      }
      if (typeof win?.contextMeterAPI?.submitCommunityPr === 'function') {
        try {
          const res = await win.contextMeterAPI.submitCommunityPr(payload);
          if (res && typeof res === 'object') return res;
        } catch (err) {
          return { ok: false, reason: 'ipc_error', message: err?.message || 'ipc_failed' };
        }
      }
      return { ok: false, reason: 'auth_required', fallbackWeb: true, message: ex('authNeededPr') };
    }

    async function startGithubAuthViaBackend() {
      if (typeof deps.startGithubAuth === 'function') return await deps.startGithubAuth({ autoOpenBrowser: false });
      const ht = getHostTransportObj();
      if (ht) {
        try { return await ht.invoke('/community-auth-start', { autoOpenBrowser: false }); } catch { }
      }
      if (typeof win?.contextMeterAPI?.startCommunityGithubAuth === 'function') {
        try { return await win.contextMeterAPI.startCommunityGithubAuth({ autoOpenBrowser: false }); } catch { }
      }
      return { ok: false, reason: 'auth_unavailable' };
    }

    async function pollGithubAuthViaBackend(sessionId) {
      if (typeof deps.pollGithubAuth === 'function') return await deps.pollGithubAuth({ sessionId });
      const ht = getHostTransportObj();
      if (ht) {
        try { return await ht.invoke('/community-auth-poll', { sessionId }); } catch { }
      }
      if (typeof win?.contextMeterAPI?.pollCommunityGithubAuth === 'function') {
        try { return await win.contextMeterAPI.pollCommunityGithubAuth({ sessionId }); } catch { }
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

    function isAuthMissingReason(res) {
      const reason = String(res?.reason || '').toLowerCase();
      return (
        reason === 'auth_required'
        || reason === 'auth_failed'
        || reason === 'gh_unavailable'
        || reason === 'gh_not_authenticated'
      );
    }

    async function postMessage({ number, body }, surfaceEl = null) {
      const targetNum = Number(number || storeState.activeThreadNumber || ISSUE_NUMBER);
      const raw = String(body == null ? '' : body).trim();
      if (SENSITIVE_RE.test(raw)) {
        return { ok: false, reason: 'sensitive', message: tx('communityLounge.toastSensitive') };
      }
      const clean = sanitizePlainText(raw, MAX_BODY_LEN);
      if (!clean) {
        return { ok: false, reason: 'empty', message: tx('communityLounge.toastEmpty') };
      }
      if (clean.length > MAX_BODY_LEN) {
        return { ok: false, reason: 'body_too_long', message: ex('toastBodyTooLong') };
      }

      storeState.posting = true;
      rerenderActiveSurfaces();
      let res;
      try {
        res = await invokeCommentBackend(targetNum, clean);
      } finally {
        storeState.posting = false;
      }

      if (res && res.ok && res.comment) {
        const prevEntry = threadDetailsMap.get(targetNum) || {
          thread: storeState.threads.find((t) => t.number === targetNum) || null,
          comments: [],
          totalComments: 0,
          syncedAt: Date.now(),
          etag: ''
        };
        const nextFloor = Math.max(prevEntry.totalComments, prevEntry.comments.length) + 1;
        const norm = normalizeRealComment({
          ...res.comment,
          threadNumber: targetNum,
          floor: res.comment.floor || nextFloor,
          isFresh: true
        }, nextFloor, targetNum);

        if (norm) {
          const deduped = prevEntry.comments.filter((c) => c.id !== norm.id);
          deduped.push(norm);
          prevEntry.comments = deduped.slice(-THREAD_COMMENT_LIMIT);
          prevEntry.totalComments = Math.max(prevEntry.totalComments + 1, prevEntry.comments.length);
          prevEntry.syncedAt = Date.now();
          if (prevEntry.thread) {
            prevEntry.thread = {
              ...prevEntry.thread,
              commentsCount: Math.max(prevEntry.thread.commentsCount + 1, prevEntry.totalComments),
              updatedMs: Date.now()
            };
            upsertThreadInList(prevEntry.thread);
          } else {
            const listMatch = storeState.threads.find((t) => t.number === targetNum);
            if (listMatch) {
              listMatch.commentsCount += 1;
              listMatch.updatedMs = Date.now();
              storeState.threads = sortThreadsList(storeState.threads);
            }
          }
          threadDetailsMap.set(targetNum, prevEntry);

          // 同步写入顶部跨帖双轨微弹幕
          storeState.recentComments = [norm, ...storeState.recentComments.filter((c) => c.id !== norm.id)].slice(0, 30);
          storeState.syncedAt = Date.now();
          storeState.authReady = true;
          if (!storeState.authLogin && norm.author) storeState.authLogin = norm.author;
          storeState.showAuthPrompt = false;
          storeState.pendingAction = null;
          storeState.draftByThread[targetNum] = '';
          persistThreadCache();
          persistIndexCache();
        }

        rerenderActiveSurfaces();
        const activeSurface = surfaceEl || (viewState.fullPageOpen ? pageEl : floatingEl);
        const streamNode = activeSurface?.querySelector?.('.ag-cl-stream');
        if (streamNode) {
          streamNode.scrollTop = storeState.commentSort === 'desc' ? 0 : streamNode.scrollHeight;
        }
        if (activeSurface && norm) {
          showToastOn(activeSurface, ex('toastPostedReal', { number: targetNum }), {
            actionLabel: ex('toastViewFloor'),
            onAction: () => openExternalSafe(norm.htmlUrl)
          });
        }
        return { ok: true, number: targetNum, comment: norm };
      }

      if (isAuthMissingReason(res)) {
        storeState.authReady = false;
        storeState.showAuthPrompt = true;
        storeState.authPromptContext = 'comment';
        storeState.pendingAction = { type: 'comment', number: targetNum, body: clean };
        rerenderActiveSurfaces();
        return { ok: false, reason: 'auth_required', message: ex('authNeededComment', { number: targetNum }) };
      }

      rerenderActiveSurfaces();
      const errMsg = ex('toastPostFailed', { msg: res?.message || res?.reason || 'unknown' });
      const toastTarget = surfaceEl || (viewState.fullPageOpen ? pageEl : floatingEl);
      if (toastTarget) showToastOn(toastTarget, errMsg);
      return { ok: false, reason: res?.reason || 'post_failed', message: errMsg };
    }

    async function submitNewIssue(input = {}, surfaceEl = null) {
      const category = ISSUE_CATEGORY_MAP[input.category] ? input.category : storeState.issueForm.category;
      const title = String(input.title ?? storeState.issueForm.title ?? '').replace(/[\r\n]+/g, ' ').trim();
      const body = String(input.body ?? storeState.issueForm.body ?? '').trim();
      const includeEnv = input.includeEnv !== undefined ? Boolean(input.includeEnv) : Boolean(storeState.issueForm.includeEnv);

      if (SENSITIVE_RE.test(title) || SENSITIVE_RE.test(body)) {
        return { ok: false, reason: 'sensitive', message: tx('communityLounge.toastSensitive') };
      }
      if (title.length < 3 || title.length > MAX_ISSUE_TITLE_LEN) {
        return { ok: false, reason: 'invalid_title', message: ex('toastIssueInvalidTitle') };
      }
      if (body.length < 3 || body.length > MAX_ISSUE_BODY_LEN) {
        return { ok: false, reason: 'invalid_body', message: ex('toastIssueInvalidBody') };
      }

      const payload = {
        category,
        title,
        body,
        includeEnv,
        runtimeMeta: {
          version: String(deps.version || '1.1.3'),
          runtimeMode: 'desktop',
          platform: detectRuntimePlatform(win?.navigator)
        }
      };

      storeState.creatingIssue = true;
      rerenderActiveSurfaces();
      let res;
      try {
        res = await invokeCreateIssueBackend(payload);
      } finally {
        storeState.creatingIssue = false;
      }

      if (res && res.ok) {
        const num = Number(res.number ?? res.issueNumber) || 0;
        const url = String(res.url || res.issueUrl || (num ? `${REPO_ISSUES_URL}/${num}` : REPO_ISSUES_URL));
        const finalTitle = String(res.title || res.finalTitle || title);
        const nowMs = Date.now();
        const createdThread = num > 0 ? normalizeThreadItem({
          number: num,
          kind: 'issue',
          state: 'open',
          rawState: 'open',
          title: finalTitle,
          body,
          author: res.author || storeState.authLogin || 'github_user',
          authorAssociation: storeState.authLogin?.toLowerCase() === 'elviscjn-cjn' ? 'OWNER' : 'NONE',
          labels: [],
          commentsCount: 0,
          reactionsCount: 0,
          createdMs: nowMs,
          updatedMs: nowMs,
          htmlUrl: url,
          isPinned: num === ISSUE_NUMBER,
          isFresh: true
        }) : null;

        if (createdThread) {
          upsertThreadInList(createdThread);
          threadDetailsMap.set(createdThread.number, {
            thread: createdThread,
            comments: [],
            totalComments: 0,
            syncedAt: nowMs,
            etag: ''
          });
          storeState.activeThreadNumber = createdThread.number;
          storeState.activeThreadStatus = 'synced';
          if (storeState.filterTab === 'prs' || storeState.filterTab === 'closed') {
            storeState.filterTab = 'all';
          }
          storeState.searchQuery = '';
        }

        storeState.issueForm = { category: 'feedback', title: '', body: '', includeEnv: true };
        storeState.rightMode = 'thread';
        storeState.authReady = true;
        storeState.showAuthPrompt = false;
        storeState.pendingAction = null;
        persistIndexCache();
        persistThreadCache();
        rerenderActiveSurfaces();

        const toastTarget = surfaceEl || (viewState.fullPageOpen ? pageEl : floatingEl);
        if (toastTarget) {
          showToastOn(toastTarget, ex('toastIssueCreated', { number: num || '' }), {
            actionLabel: ex('toastViewFloor'),
            onAction: () => openExternalSafe(url)
          });
        }
        // 创建成功后后台强制拉一次索引确保两端完全一致
        void syncHubIndex({ force: true, silent: true });
        return { ok: true, number: num, url, title: finalTitle, thread: createdThread };
      }

      if (isAuthMissingReason(res)) {
        storeState.authReady = false;
        storeState.showAuthPrompt = true;
        storeState.authPromptContext = 'issue';
        storeState.pendingAction = { type: 'issue', payload };
        rerenderActiveSurfaces();
        return { ok: false, reason: 'auth_required', message: ex('authNeededIssue') };
      }

      rerenderActiveSurfaces();
      const errMsg = ex('toastIssueFailed', { msg: res?.message || res?.reason || 'unknown' });
      const toastTarget = surfaceEl || (viewState.fullPageOpen ? pageEl : floatingEl);
      if (toastTarget) showToastOn(toastTarget, errMsg);
      return { ok: false, reason: res?.reason || 'create_issue_failed', message: errMsg };
    }

    async function submitNewPr(input = {}, surfaceEl = null) {
      const head = String(input.head ?? storeState.prForm.head ?? '').trim();
      const base = String(input.base ?? storeState.prForm.base ?? 'main').trim() || 'main';
      const title = String(input.title ?? storeState.prForm.title ?? '').replace(/[\r\n]+/g, ' ').trim();
      const body = String(input.body ?? storeState.prForm.body ?? '').trim();
      const appendChecklist = input.appendChecklist !== undefined ? Boolean(input.appendChecklist) : Boolean(storeState.prForm.appendChecklist);

      if (SENSITIVE_RE.test(title) || SENSITIVE_RE.test(body) || SENSITIVE_RE.test(head)) {
        return { ok: false, reason: 'sensitive', message: tx('communityLounge.toastSensitive') };
      }
      if (!SAFE_PR_HEAD_RE.test(head) || head.startsWith('-') || head.includes('..')) {
        return { ok: false, reason: 'invalid_head', message: ex('toastPrInvalidHead') };
      }
      if (!SAFE_PR_BASE_RE.test(base) || base.startsWith('-') || base.includes('..')) {
        return { ok: false, reason: 'invalid_base', message: ex('toastPrInvalidBase') };
      }
      if (title.length < 3 || title.length > MAX_ISSUE_TITLE_LEN) {
        return { ok: false, reason: 'invalid_title', message: ex('toastIssueInvalidTitle') };
      }
      if (body.length < 3 || body.length > MAX_ISSUE_BODY_LEN) {
        return { ok: false, reason: 'invalid_body', message: ex('toastIssueInvalidBody') };
      }

      const payload = {
        head,
        base,
        title,
        body,
        appendChecklist,
        checklistConfirmed: appendChecklist,
        runtimeMeta: {
          version: String(deps.version || '1.1.3'),
          runtimeMode: 'desktop',
          platform: detectRuntimePlatform(win?.navigator)
        }
      };

      storeState.creatingPr = true;
      rerenderActiveSurfaces();
      let res;
      try {
        res = await invokeCreatePrBackend(payload);
      } finally {
        storeState.creatingPr = false;
      }

      if (res && res.ok) {
        const num = Number(res.number ?? res.prNumber) || 0;
        const url = String(res.url || res.prUrl || (num ? `${REPO_URL}/pull/${num}` : `${REPO_URL}/pulls`));
        const finalTitle = String(res.title || res.finalTitle || title);
        const nowMs = Date.now();
        const createdPr = num > 0 ? normalizeThreadItem({
          number: num,
          kind: 'pr',
          state: 'open',
          rawState: 'open',
          title: finalTitle,
          body,
          author: res.author || storeState.authLogin || 'github_user',
          authorAssociation: storeState.authLogin?.toLowerCase() === 'elviscjn-cjn' ? 'OWNER' : 'NONE',
          labels: [],
          commentsCount: 0,
          reactionsCount: 0,
          createdMs: nowMs,
          updatedMs: nowMs,
          htmlUrl: url,
          headLabel: head,
          baseRef: base,
          isPinned: false,
          isFresh: true
        }) : null;

        if (createdPr) {
          upsertThreadInList(createdPr);
          threadDetailsMap.set(createdPr.number, {
            thread: createdPr,
            comments: [],
            totalComments: 0,
            syncedAt: nowMs,
            etag: ''
          });
          storeState.activeThreadNumber = createdPr.number;
          storeState.activeThreadStatus = 'synced';
          if (storeState.filterTab === 'issues' || storeState.filterTab === 'closed') {
            storeState.filterTab = 'all';
          }
          storeState.searchQuery = '';
        }

        storeState.prForm = { head: '', base: 'main', title: '', body: '', appendChecklist: true };
        storeState.rightMode = 'thread';
        storeState.authReady = true;
        storeState.showAuthPrompt = false;
        storeState.pendingAction = null;
        persistIndexCache();
        persistThreadCache();
        rerenderActiveSurfaces();

        const toastTarget = surfaceEl || (viewState.fullPageOpen ? pageEl : floatingEl);
        if (toastTarget) {
          showToastOn(toastTarget, ex('toastPrCreated', { number: num || '' }), {
            actionLabel: ex('toastViewFloor'),
            onAction: () => openExternalSafe(url)
          });
        }
        void syncHubIndex({ force: true, silent: true });
        return { ok: true, number: num, url, title: finalTitle, thread: createdPr };
      }

      if (isAuthMissingReason(res)) {
        storeState.authReady = false;
        storeState.showAuthPrompt = true;
        storeState.authPromptContext = 'pr';
        storeState.pendingAction = { type: 'pr', payload };
        rerenderActiveSurfaces();
        return { ok: false, reason: 'auth_required', message: ex('authNeededPr') };
      }

      rerenderActiveSurfaces();
      const errMsg = ex('toastPrFailed', { msg: res?.message || res?.reason || 'unknown' });
      const toastTarget = surfaceEl || (viewState.fullPageOpen ? pageEl : floatingEl);
      if (toastTarget) showToastOn(toastTarget, errMsg);
      return { ok: false, reason: res?.reason || 'create_pr_failed', message: errMsg };
    }

    async function replayPendingActionAfterAuth(surfaceEl) {
      const pending = storeState.pendingAction;
      storeState.pendingAction = null;
      if (!pending) {
        const curDraft = String(storeState.draftByThread[storeState.activeThreadNumber] || '').trim();
        if (storeState.rightMode === 'thread' && curDraft) {
          await postMessage({ number: storeState.activeThreadNumber, body: curDraft }, surfaceEl);
        }
        return;
      }
      if (pending.type === 'comment') {
        await postMessage({ number: pending.number, body: pending.body }, surfaceEl);
      } else if (pending.type === 'issue') {
        await submitNewIssue(pending.payload, surfaceEl);
      } else if (pending.type === 'pr') {
        await submitNewPr(pending.payload, surfaceEl);
      }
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
        if (storeState.pendingAction) {
          showToastOn(surfaceEl, ex('authSuccessAutoSubmit', { login: storeState.authLogin || 'GitHub' }));
          await replayPendingActionAfterAuth(surfaceEl);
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
            if (storeState.pendingAction) {
              showToastOn(surfaceEl, ex('authSuccessAutoSubmit', { login: storeState.authLogin || 'GitHub' }));
              await replayPendingActionAfterAuth(surfaceEl);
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
          openIssues: storeState.openIssuesCount,
          openPrs: storeState.openPrsCount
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

    function updateSyncIndicatorOnly() {
      if (!pageEl) return;
      const pill = pageEl.querySelector?.('[data-action="open-repo-issues-status"]');
      if (pill) populateSyncPill(pill);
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
        if (Number.isFinite(hVal) && hVal >= 24) setImp('min-height', `${Math.round(hVal)}px`);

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
      viewState.cardWidth = Math.max(minW, Math.min(maxW, Math.round(viewState.cardWidth || 464)));
      viewState.cardHeight = Math.max(minH, Math.min(maxH, Math.round(viewState.cardHeight || 540)));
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
      floatingEl.style.height = viewState.floatingCollapsed ? '36px' : `${viewState.cardHeight}px`;
    }

    /* === 公共纯 DOM 控件工厂（零 innerHTML、零彩色 Emoji、零原生 select 下拉框） === */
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

    function makeStateBadge(thread) {
      const meta = resolveThreadIconMeta(thread);
      const b = doc.createElement('span');
      b.className = `ag-cl-badge is-${meta.tone}`;
      b.appendChild(createSvg(doc, meta.icon, 10));
      const sp = doc.createElement('span');
      sp.textContent = ex(meta.stateKey);
      b.appendChild(sp);
      return b;
    }

    function makeLabelChip(lbl) {
      const chip = doc.createElement('span');
      chip.className = 'ag-cl-label-chip';
      chip.textContent = lbl.name;
      chip.style.backgroundColor = hexToRgba(lbl.color, 0.16);
      chip.style.borderColor = hexToRgba(lbl.color, 0.42);
      return chip;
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
        btn.setAttribute('data-filter-tab', item.id);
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

    function computeFilterCounts(threads) {
      let issues = 0;
      let prs = 0;
      let open = 0;
      let closed = 0;
      for (const t of threads) {
        if (t.kind === 'pr') prs += 1;
        else issues += 1;
        if (t.rawState === 'open') open += 1;
        else closed += 1;
      }
      return { all: threads.length, issues, prs, open, closed };
    }

    function getFilteredThreads(tabId = storeState.filterTab, queryRaw = storeState.searchQuery) {
      let list = storeState.threads;
      if (tabId === 'issues') list = list.filter((t) => t.kind === 'issue');
      else if (tabId === 'prs') list = list.filter((t) => t.kind === 'pr');
      else if (tabId === 'open') list = list.filter((t) => t.rawState === 'open');
      else if (tabId === 'closed') list = list.filter((t) => t.rawState === 'closed' || t.merged);

      const q = String(queryRaw || '').trim().toLowerCase();
      if (q) {
        const qCleanNum = q.replace(/^#/, '');
        const qCleanAuthor = q.replace(/^@/, '');
        list = list.filter((t) => {
          if (String(t.number) === qCleanNum || `#${t.number}`.includes(q)) return true;
          if (t.title.toLowerCase().includes(q)) return true;
          if (t.author.toLowerCase().includes(qCleanAuthor)) return true;
          if (t.headLabel && t.headLabel.toLowerCase().includes(q)) return true;
          if (t.labels.some((l) => l.name.toLowerCase().includes(q))) return true;
          return false;
        });
      }
      return list;
    }

    /* === 双轨错速 GPU 微弹幕舞台（全仓库最新跟帖 + 最新开帖，点击直达所属 #Issue / #PR） === */
    function buildTickerItems() {
      const items = [];
      const seen = new Set();
      for (const c of storeState.recentComments) {
        const key = `c-${c.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const ownerThread = storeState.threads.find((t) => t.number === c.threadNumber) || null;
        items.push({
          key,
          type: 'comment',
          threadNumber: c.threadNumber,
          kind: ownerThread?.kind || 'issue',
          state: ownerThread?.state || 'open',
          author: c.author,
          avatarUrl: c.avatarUrl,
          isAuthor: c.isAuthor,
          isFresh: c.isFresh,
          text: c.body,
          htmlUrl: c.htmlUrl
        });
      }
      for (const t of storeState.threads.slice(0, 14)) {
        const key = `t-${t.number}`;
        if (seen.has(key)) continue;
        seen.add(key);
        items.push({
          key,
          type: 'thread',
          threadNumber: t.number,
          kind: t.kind,
          state: t.state,
          author: t.author,
          avatarUrl: t.avatarUrl,
          isAuthor: t.isAuthor,
          isFresh: t.isFresh,
          text: t.title,
          htmlUrl: t.htmlUrl
        });
      }
      return items.slice(0, 28);
    }

    function buildDualLaneTicker(isCompactCard = false) {
      const pool = buildTickerItems();
      const bWrap = doc.createElement('div');
      bWrap.className = 'ag-cl-b-wrap';
      bWrap.setAttribute('data-ag-ticker-stage', 'true');

      const bMeta = doc.createElement('div');
      bMeta.className = 'ag-cl-b-meta';
      const bHint = doc.createElement('span');
      bHint.className = 'ag-cl-b-hint';
      bHint.appendChild(createSvg(doc, 'layers', 11));
      const bHintTxt = doc.createElement('span');
      bHintTxt.textContent = ex('tickerHint', { count: pool.length });
      bHint.appendChild(bHintTxt);
      bMeta.appendChild(bHint);

      const pausePill = doc.createElement('span');
      pausePill.className = 'ag-cl-b-pause-pill';
      pausePill.textContent = storeState.paused ? ex('tickerManualPaused') : ex('tickerReadyHint');
      bMeta.appendChild(pausePill);
      bWrap.appendChild(bMeta);

      if (!pool.length) return bWrap;

      const bStage = doc.createElement('div');
      bStage.className = 'ag-cl-b-stage';

      const lane1 = pool.filter((_, i) => i % 2 === 0);
      const lane2 = pool.filter((_, i) => i % 2 === 1);
      const safeLane1 = lane1.length ? lane1 : pool;
      const safeLane2 = lane2.length ? lane2 : safeLane1;

      const makeBubble = (item, isClone) => {
        const bubble = doc.createElement('div');
        bubble.className = item.isFresh ? 'ag-cl-b-bubble is-fresh' : 'ag-cl-b-bubble';
        bubble.setAttribute('data-bubble-thread', String(item.threadNumber));
        if (isClone) bubble.setAttribute('aria-hidden', 'true');

        bubble.appendChild(makeAvatar(item.author, item.avatarUrl, false));

        const numMeta = resolveThreadIconMeta(item);
        const numBadge = doc.createElement('span');
        numBadge.className = `ag-cl-badge is-mono is-${numMeta.tone}`;
        numBadge.appendChild(createSvg(doc, numMeta.icon, 10));
        const numTxt = doc.createElement('span');
        numTxt.textContent = `#${item.threadNumber}`;
        numBadge.appendChild(numTxt);
        bubble.appendChild(numBadge);

        const u = doc.createElement('span');
        u.className = 'ag-cl-pill-user';
        u.textContent = item.author;
        bubble.appendChild(u);

        if (item.isAuthor) {
          const own = doc.createElement('span');
          own.className = 'ag-cl-badge is-owner';
          own.textContent = tx('communityLounge.badgeAuthor');
          bubble.appendChild(own);
        }

        const txt = doc.createElement('span');
        txt.className = 'ag-cl-b-text';
        txt.textContent = item.text;
        bubble.appendChild(txt);

        const dock = doc.createElement('span');
        dock.className = 'ag-cl-b-dock';

        const extBtn = doc.createElement('button');
        extBtn.type = 'button';
        extBtn.className = 'ag-cl-b-reply-pill';
        extBtn.appendChild(createSvg(doc, 'external', 10));
        const exSp = doc.createElement('span');
        exSp.textContent = `#${item.threadNumber}`;
        extBtn.appendChild(exSp);
        extBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          openExternalSafe(item.htmlUrl);
        });
        dock.appendChild(extBtn);
        dock.appendChild(makePureXIconButton());
        bubble.appendChild(dock);

        bubble.addEventListener('click', () => {
          selectThread(item.threadNumber);
        });
        return bubble;
      };

      const makeLane = (items, durSec, isSlow = false) => {
        const lane = doc.createElement('div');
        lane.className = isSlow ? 'ag-cl-b-lane is-slow' : 'ag-cl-b-lane';
        lane.addEventListener('mouseenter', () => {
          bWrap.classList.add('is-hover-paused');
          pausePill.textContent = ex('tickerHoverPaused');
        });
        lane.addEventListener('mouseleave', () => {
          bWrap.classList.remove('is-hover-paused');
          pausePill.textContent = storeState.paused ? ex('tickerManualPaused') : ex('tickerReadyHint');
        });
        const track = doc.createElement('div');
        track.className = 'ag-cl-marquee-track';
        track.style.setProperty('--ag-cl-dur', `${durSec}s`);
        items.forEach((it) => track.appendChild(makeBubble(it, false)));
        items.forEach((it) => track.appendChild(makeBubble(it, true)));
        lane.appendChild(track);
        return lane;
      };

      bStage.appendChild(makeLane(safeLane1, Math.max(30, safeLane1.length * 6.4), false));
      if (!isCompactCard || viewState.cardWidth >= 560) {
        bStage.appendChild(makeLane(safeLane2, Math.max(38, safeLane2.length * 7.6), true));
      }
      bWrap.appendChild(bStage);
      return bWrap;
    }

    /* === 左栏单张话题/PR 卡片 === */
    function buildThreadCard(thread) {
      const selected = storeState.rightMode === 'thread' && storeState.activeThreadNumber === thread.number;
      const cls = ['ag-cl-thread-card'];
      if (selected) cls.push('is-selected');
      if (thread.isFresh) cls.push('is-fresh');

      const card = doc.createElement('button');
      card.type = 'button';
      card.className = cls.join(' ');
      card.setAttribute('data-thread-number', String(thread.number));
      card.setAttribute('data-thread-kind', thread.kind);
      card.setAttribute('data-thread-state', thread.state);
      card.setAttribute('aria-pressed', selected ? 'true' : 'false');

      const top = doc.createElement('div');
      top.className = 'ag-cl-thread-top';

      const idRow = doc.createElement('span');
      idRow.className = 'ag-cl-thread-id-row';
      const iconMeta = resolveThreadIconMeta(thread);
      idRow.appendChild(createSvg(doc, iconMeta.icon, 13, `ag-cl-tone-${iconMeta.tone}`));

      const numEl = doc.createElement('span');
      numEl.className = 'ag-cl-thread-num';
      numEl.textContent = `#${thread.number}`;
      idRow.appendChild(numEl);

      idRow.appendChild(makeStateBadge(thread));

      if (thread.isPinned) {
        const pinBadge = doc.createElement('span');
        pinBadge.className = 'ag-cl-badge is-blue';
        pinBadge.appendChild(createSvg(doc, 'pin', 10));
        const pTxt = doc.createElement('span');
        pTxt.textContent = ex('pinnedBadge');
        pinBadge.appendChild(pTxt);
        idRow.appendChild(pinBadge);
      }

      const timeEl = doc.createElement('span');
      timeEl.className = 'ag-cl-thread-time';
      timeEl.textContent = formatRelativeTime(thread.updatedMs);

      top.appendChild(idRow);
      top.appendChild(timeEl);
      card.appendChild(top);

      const titleEl = doc.createElement('div');
      titleEl.className = 'ag-cl-thread-title';
      titleEl.textContent = thread.title;
      card.appendChild(titleEl);

      const meta = doc.createElement('div');
      meta.className = 'ag-cl-thread-meta';

      const metaLeft = doc.createElement('span');
      metaLeft.className = 'ag-cl-thread-meta-left';
      metaLeft.appendChild(makeAvatar(thread.author, thread.avatarUrl, false));
      const authorEl = doc.createElement('span');
      authorEl.className = 'ag-cl-thread-author';
      authorEl.textContent = thread.author;
      metaLeft.appendChild(authorEl);

      thread.labels.slice(0, 3).forEach((lbl) => metaLeft.appendChild(makeLabelChip(lbl)));

      if (thread.kind === 'pr' && thread.headLabel) {
        const br = doc.createElement('span');
        br.className = 'ag-cl-branch-chip';
        br.textContent = `${thread.headLabel} -> ${thread.baseRef || 'main'}`;
        metaLeft.appendChild(br);
      }

      const cCount = doc.createElement('span');
      cCount.className = 'ag-cl-comment-count';
      cCount.appendChild(createSvg(doc, 'comment', 10));
      const cNum = doc.createElement('span');
      cNum.textContent = String(thread.commentsCount);
      cCount.appendChild(cNum);

      meta.appendChild(metaLeft);
      meta.appendChild(cCount);
      card.appendChild(meta);

      card.addEventListener('click', () => selectThread(thread.number));
      return card;
    }

    function populateThreadListContainer(listEl, countBadgeEl) {
      if (!listEl) return;
      const filtered = getFilteredThreads();
      if (countBadgeEl) countBadgeEl.textContent = ex('leftPaneCount', { count: filtered.length });
      listEl.replaceChildren();

      if (filtered.length > 0) {
        filtered.forEach((t) => listEl.appendChild(buildThreadCard(t)));
        return;
      }

      const stateBox = doc.createElement('div');
      stateBox.className = 'ag-cl-state-card';

      if (!storeState.threads.length && storeState.syncStatus === 'loading') {
        stateBox.setAttribute('data-state', 'loading');
        const tt = doc.createElement('div');
        tt.className = 'ag-cl-state-title';
        tt.appendChild(createSvg(doc, 'refresh', 13, 'ag-cl-sync-spinner'));
        const tSp = doc.createElement('span');
        tSp.textContent = ex('loadingIndexTitle');
        tt.appendChild(tSp);
        stateBox.appendChild(tt);

        const sub = doc.createElement('div');
        sub.className = 'ag-cl-state-sub';
        sub.textContent = ex('loadingIndexSub');
        stateBox.appendChild(sub);

        const skel = doc.createElement('div');
        skel.className = 'ag-cl-skel-lines';
        ['88%', '74%', '62%'].forEach((w) => {
          const bar = doc.createElement('div');
          bar.className = 'ag-cl-skel-bar';
          bar.style.width = w;
          skel.appendChild(bar);
        });
        stateBox.appendChild(skel);
        listEl.appendChild(stateBox);
        return;
      }

      if (!storeState.threads.length && storeState.syncStatus === 'error') {
        stateBox.setAttribute('data-state', 'error');
        const tt = doc.createElement('div');
        tt.className = 'ag-cl-state-title';
        tt.appendChild(createSvg(doc, 'alert', 13));
        const tSp = doc.createElement('span');
        tSp.textContent = ex('errorIndexTitle');
        tt.appendChild(tSp);
        stateBox.appendChild(tt);

        const sub = doc.createElement('div');
        sub.className = 'ag-cl-state-sub';
        sub.textContent = ex('errorIndexSub');
        stateBox.appendChild(sub);

        const ops = doc.createElement('div');
        ops.className = 'ag-cl-state-ops';
        const retry = doc.createElement('button');
        retry.type = 'button';
        retry.className = 'ag-cl-btn is-sm is-primary';
        retry.setAttribute('data-action', 'retry-sync-hub');
        retry.appendChild(createSvg(doc, 'refresh', 11));
        const rSp = doc.createElement('span');
        rSp.textContent = ex('btnRetry');
        retry.appendChild(rSp);
        retry.addEventListener('click', () => { void syncHubIndex({ force: true }); });
        ops.appendChild(retry);

        const openRepo = doc.createElement('button');
        openRepo.type = 'button';
        openRepo.className = 'ag-cl-btn is-sm';
        openRepo.appendChild(createSvg(doc, 'external', 11));
        const oSp = doc.createElement('span');
        oSp.textContent = ex('btnOpenRepoIssues');
        openRepo.appendChild(oSp);
        openRepo.addEventListener('click', () => openExternalSafe(REPO_ISSUES_URL));
        ops.appendChild(openRepo);

        stateBox.appendChild(ops);
        listEl.appendChild(stateBox);
        return;
      }

      stateBox.setAttribute('data-state', 'empty');
      const tt = doc.createElement('div');
      tt.className = 'ag-cl-state-title';
      tt.appendChild(createSvg(doc, 'search', 13));
      const tSp = doc.createElement('span');
      tSp.textContent = ex('emptyFilterTitle');
      tt.appendChild(tSp);
      stateBox.appendChild(tt);

      const sub = doc.createElement('div');
      sub.className = 'ag-cl-state-sub';
      sub.textContent = ex('emptyFilterSub');
      stateBox.appendChild(sub);

      const ops = doc.createElement('div');
      ops.className = 'ag-cl-state-ops';
      const resetBtn = doc.createElement('button');
      resetBtn.type = 'button';
      resetBtn.className = 'ag-cl-btn is-sm';
      resetBtn.textContent = ex('btnShowAllThreads');
      resetBtn.addEventListener('click', () => {
        storeState.filterTab = 'all';
        storeState.searchQuery = '';
        rerenderActiveSurfaces();
      });
      ops.appendChild(resetBtn);
      stateBox.appendChild(ops);
      listEl.appendChild(stateBox);
    }

    /* === 自绘深碳圆角下拉菜单组件（零原生 select 下拉框，零紫/蓝默认焦点框） === */
    function buildCustomDropdown({
      ariaLabel,
      triggerAction,
      selectedId,
      options,
      direction = 'up', // 'up' | 'down'
      fullWidth = false,
      onPick
    }) {
      const current = options.find((o) => String(o.id) === String(selectedId)) || options[0] || null;
      const wrap = doc.createElement('div');
      wrap.className = fullWidth ? 'ag-cl-ch-dropdown is-full' : 'ag-cl-ch-dropdown';
      wrap.setAttribute('data-open', 'false');

      const trigger = doc.createElement('button');
      trigger.type = 'button';
      trigger.className = 'ag-cl-ch-trigger';
      if (triggerAction) trigger.setAttribute('data-action', triggerAction);
      if (current) trigger.setAttribute('data-selected-value', String(current.id));
      trigger.setAttribute('aria-haspopup', 'listbox');
      trigger.setAttribute('aria-expanded', 'false');
      trigger.setAttribute('aria-label', ariaLabel);

      const triggerMain = doc.createElement('span');
      triggerMain.className = 'ag-cl-ch-trigger-main';
      if (current?.dotColor) {
        const dot = doc.createElement('span');
        dot.className = 'ag-cl-ch-dot';
        dot.style.backgroundColor = current.dotColor;
        triggerMain.appendChild(dot);
      }
      if (current?.icon) {
        triggerMain.appendChild(createSvg(doc, current.icon, 11, current.iconTone ? `ag-cl-tone-${current.iconTone}` : ''));
      }
      const lbl = doc.createElement('span');
      lbl.className = 'ag-cl-ch-trigger-label';
      lbl.textContent = current ? current.triggerLabel || current.label : '';
      triggerMain.appendChild(lbl);
      trigger.appendChild(triggerMain);
      trigger.appendChild(createSvg(doc, direction === 'down' ? 'chevronDown' : 'chevronUp', 11, 'ag-cl-ch-chevron'));

      const popover = doc.createElement('div');
      popover.className = direction === 'down' ? 'ag-cl-ch-popover is-down' : 'ag-cl-ch-popover';
      popover.setAttribute('role', 'listbox');
      popover.setAttribute('aria-label', ariaLabel);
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

      options.forEach((opt) => {
        const btn = doc.createElement('button');
        btn.type = 'button';
        const isSel = current && String(opt.id) === String(current.id);
        btn.className = isSel ? 'ag-cl-ch-option is-selected' : 'ag-cl-ch-option';
        btn.setAttribute('role', 'option');
        btn.setAttribute('aria-selected', isSel ? 'true' : 'false');
        btn.setAttribute('data-pick-option', String(opt.id));

        const left = doc.createElement('span');
        left.className = 'ag-cl-ch-option-left';
        if (opt.dotColor) {
          const d = doc.createElement('span');
          d.className = 'ag-cl-ch-dot';
          d.style.backgroundColor = opt.dotColor;
          left.appendChild(d);
        }
        if (opt.icon) {
          left.appendChild(createSvg(doc, opt.icon, 11, opt.iconTone ? `ag-cl-tone-${opt.iconTone}` : ''));
        }
        const tSpan = doc.createElement('span');
        tSpan.className = 'ag-cl-ch-option-title';
        tSpan.textContent = opt.label;
        left.appendChild(tSpan);
        btn.appendChild(left);

        if (opt.sub) {
          const sSpan = doc.createElement('span');
          sSpan.className = 'ag-cl-ch-option-sub';
          sSpan.textContent = opt.sub;
          btn.appendChild(sSpan);
        }
        if (isSel) {
          btn.appendChild(createSvg(doc, 'check', 11, 'ag-cl-ch-check'));
        }

        btn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          closeSelf();
          if (typeof onPick === 'function') onPick(opt.id, opt);
        });
        popover.appendChild(btn);
      });

      wrap.appendChild(trigger);
      wrap.appendChild(popover);
      return wrap;
    }

    /* === 免密 GitHub 授权引导条（同时支持回帖、开新话题、提 PR） === */
    function buildAuthBannerIfNeeded(surfaceEl, context = 'comment') {
      if (!storeState.showAuthPrompt) return null;
      if (storeState.authPromptContext !== context && context !== 'any') return null;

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
        if (context === 'issue') msg.textContent = ex('authNeededIssue');
        else if (context === 'pr') msg.textContent = ex('authNeededPr');
        else msg.textContent = ex('authNeededComment', { number: storeState.activeThreadNumber || ISSUE_NUMBER });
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
        copyOpenBtn.setAttribute('data-action', 'copy-draft-open-github');
        copyOpenBtn.appendChild(createSvg(doc, 'external', 11));
        const oSp = doc.createElement('span');
        oSp.textContent = ex('authBtnCopyAndOpen');
        copyOpenBtn.appendChild(oSp);
        copyOpenBtn.addEventListener('click', async () => {
          if (context === 'issue') {
            openWebPrefilledIssue();
            return;
          }
          if (context === 'pr') {
            openWebComparePr();
            return;
          }
          const curDraft = String(storeState.draftByThread[storeState.activeThreadNumber] || '').trim();
          if (curDraft) {
            try { await win?.navigator?.clipboard?.writeText?.(curDraft); } catch { }
          }
          showToastOn(surfaceEl, ex('toastDraftCopied'));
          const activeT = getActiveThreadSummary();
          openExternalSafe(activeT?.htmlUrl || `${REPO_ISSUES_URL}/${storeState.activeThreadNumber}`);
        });
        ops.appendChild(copyOpenBtn);
      }

      bar.appendChild(ops);
      return bar;
    }

    function openWebPrefilledIssue() {
      const cat = ISSUE_CATEGORY_MAP[storeState.issueForm.category] || ISSUE_CATEGORY_MAP.feedback;
      const rawTitle = String(storeState.issueForm.title || '').trim();
      const preTitle = rawTitle && !/^\[/.test(rawTitle) ? `${cat.prefix} ${rawTitle}` : rawTitle;
      const envLine = storeState.issueForm.includeEnv ? `\n\n---\n_Environment: ${buildLocalEnvLabel(deps.version, win?.navigator)}_` : '';
      const preBody = `${String(storeState.issueForm.body || '').trim()}${envLine}`.trim();
      const params = [];
      if (preTitle) params.push(`title=${encodeURIComponent(preTitle)}`);
      if (preBody) params.push(`body=${encodeURIComponent(preBody)}`);
      const q = params.length ? `?${params.join('&')}` : '';
      openExternalSafe(`${ISSUE_NEW_URL}${q}`);
    }

    function openWebComparePr() {
      const head = String(storeState.prForm.head || '').trim();
      const base = String(storeState.prForm.base || 'main').trim() || 'main';
      if (head && SAFE_PR_HEAD_RE.test(head)) {
        openExternalSafe(`${REPO_URL}/compare/${encodeURIComponent(base)}...${encodeURIComponent(head)}?expand=1`);
        return;
      }
      openExternalSafe(PR_URL);
    }

    /* === 右栏形态 A：内联「开新话题（新建 Issue）」面板 === */
    function buildNewIssueDrawer(surfaceEl) {
      const frag = doc.createDocumentFragment();

      const head = doc.createElement('div');
      head.className = 'ag-cl-pane-head';
      const title = doc.createElement('span');
      title.className = 'ag-cl-pane-title';
      title.appendChild(createSvg(doc, 'issueOpen', 14, 'ag-cl-tone-emerald'));
      const tSp = doc.createElement('span');
      tSp.textContent = ex('newIssueTitle');
      title.appendChild(tSp);

      const backBtn = doc.createElement('button');
      backBtn.type = 'button';
      backBtn.className = 'ag-cl-btn is-ghost';
      backBtn.setAttribute('data-action', 'cancel-drawer');
      backBtn.appendChild(createSvg(doc, 'back', 11));
      const bSp = doc.createElement('span');
      bSp.textContent = ex('btnBackToThread');
      backBtn.appendChild(bSp);
      backBtn.addEventListener('click', () => {
        storeState.rightMode = 'thread';
        storeState.showAuthPrompt = false;
        rerenderActiveSurfaces();
      });

      head.appendChild(title);
      head.appendChild(backBtn);
      frag.appendChild(head);

      const form = doc.createElement('form');
      form.className = 'ag-cl-drawer-body';
      form.setAttribute('data-ag-new-issue-form', 'true');

      const sub = doc.createElement('div');
      sub.className = 'ag-cl-drawer-sub';
      sub.textContent = ex('newIssueSub');
      form.appendChild(sub);

      // 自绘深碳圆角下拉菜单选择话题类型（严禁原生 select 下拉框）
      const catField = doc.createElement('div');
      catField.className = 'ag-cl-field';
      const catLbl = doc.createElement('label');
      catLbl.className = 'ag-cl-field-label';
      catLbl.textContent = ex('fieldCategory');
      catField.appendChild(catLbl);

      catField.appendChild(buildCustomDropdown({
        ariaLabel: ex('pickCategoryAria'),
        triggerAction: 'toggle-issue-category-picker',
        selectedId: storeState.issueForm.category,
        direction: 'down',
        fullWidth: true,
        options: ISSUE_CATEGORIES.map((c) => ({
          id: c.id,
          label: ex(c.labelKey),
          sub: c.prefix,
          icon: c.icon,
          dotColor: c.dotColor
        })),
        onPick: (pickedId) => {
          storeState.issueForm.category = pickedId;
          rerenderActiveSurfaces();
        }
      }));
      form.appendChild(catField);

      const titleField = doc.createElement('div');
      titleField.className = 'ag-cl-field';
      const titleLbl = doc.createElement('label');
      titleLbl.className = 'ag-cl-field-label';
      titleLbl.textContent = ex('fieldIssueTitle');
      const titleInput = doc.createElement('input');
      titleInput.type = 'text';
      titleInput.className = 'ag-cl-input is-field';
      titleInput.maxLength = MAX_ISSUE_TITLE_LEN;
      titleInput.setAttribute('data-field', 'issue-title');
      titleInput.placeholder = ex('fieldIssueTitlePh');
      titleInput.value = storeState.issueForm.title;
      titleInput.addEventListener('input', () => {
        storeState.issueForm.title = titleInput.value;
      });
      titleField.appendChild(titleLbl);
      titleField.appendChild(titleInput);
      form.appendChild(titleField);

      const bodyField = doc.createElement('div');
      bodyField.className = 'ag-cl-field';
      const bodyLbl = doc.createElement('label');
      bodyLbl.className = 'ag-cl-field-label';
      bodyLbl.textContent = ex('fieldIssueBody');
      const bodyArea = doc.createElement('textarea');
      bodyArea.className = 'ag-cl-textarea';
      bodyArea.maxLength = MAX_ISSUE_BODY_LEN;
      bodyArea.setAttribute('data-field', 'issue-body');
      bodyArea.placeholder = ex('fieldIssueBodyPh');
      bodyArea.value = storeState.issueForm.body;
      bodyArea.addEventListener('input', () => {
        storeState.issueForm.body = bodyArea.value;
      });
      bodyField.appendChild(bodyLbl);
      bodyField.appendChild(bodyArea);
      form.appendChild(bodyField);

      const envRow = doc.createElement('div');
      envRow.className = 'ag-cl-check-row';
      const envLbl = doc.createElement('label');
      envLbl.className = 'ag-cl-check-label';
      const envCb = doc.createElement('input');
      envCb.type = 'checkbox';
      envCb.checked = storeState.issueForm.includeEnv;
      envCb.addEventListener('change', () => {
        storeState.issueForm.includeEnv = envCb.checked;
      });
      const envSpan = doc.createElement('span');
      envSpan.textContent = ex('fieldIncludeEnv');
      envLbl.appendChild(envCb);
      envLbl.appendChild(envSpan);

      const envPreview = doc.createElement('span');
      envPreview.className = 'ag-cl-env-preview';
      envPreview.textContent = buildLocalEnvLabel(deps.version, win?.navigator);
      envRow.appendChild(envLbl);
      envRow.appendChild(envPreview);
      form.appendChild(envRow);

      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        if (storeState.creatingIssue) return;
        const res = await submitNewIssue({
          category: storeState.issueForm.category,
          title: titleInput.value,
          body: bodyArea.value,
          includeEnv: envCb.checked
        }, surfaceEl);
        if (!res.ok && res.message) showToastOn(surfaceEl, res.message);
      });

      frag.appendChild(form);

      const authBar = buildAuthBannerIfNeeded(surfaceEl, 'issue');
      if (authBar) frag.appendChild(authBar);

      const footer = doc.createElement('div');
      footer.className = 'ag-cl-drawer-footer';
      const opsLeft = doc.createElement('div');
      opsLeft.className = 'ag-cl-drawer-footer-ops';

      const submitBtn = doc.createElement('button');
      submitBtn.type = 'button';
      submitBtn.className = 'ag-cl-btn is-sm is-primary';
      submitBtn.setAttribute('data-action', 'submit-new-issue');
      submitBtn.disabled = storeState.creatingIssue;
      submitBtn.appendChild(createSvg(doc, 'send', 11));
      const sSp = doc.createElement('span');
      sSp.textContent = storeState.creatingIssue ? ex('btnSubmitting') : ex('btnCreateIssue');
      submitBtn.appendChild(sSp);
      submitBtn.addEventListener('click', async () => {
        if (storeState.creatingIssue) return;
        const res = await submitNewIssue({
          category: storeState.issueForm.category,
          title: titleInput.value,
          body: bodyArea.value,
          includeEnv: envCb.checked
        }, surfaceEl);
        if (!res.ok && res.message) showToastOn(surfaceEl, res.message);
      });
      opsLeft.appendChild(submitBtn);

      const webBtn = doc.createElement('button');
      webBtn.type = 'button';
      webBtn.className = 'ag-cl-btn is-sm';
      webBtn.setAttribute('data-action', 'open-new-issue-web');
      webBtn.appendChild(createSvg(doc, 'external', 11));
      const wSp = doc.createElement('span');
      wSp.textContent = ex('btnOpenWebIssue');
      webBtn.appendChild(wSp);
      webBtn.addEventListener('click', () => openWebPrefilledIssue());
      opsLeft.appendChild(webBtn);

      footer.appendChild(opsLeft);
      footer.appendChild(makePureXIconButton());
      frag.appendChild(footer);

      return frag;
    }

    /* === 右栏形态 B：内联「提交 PR」面板 === */
    function buildNewPrDrawer(surfaceEl) {
      const frag = doc.createDocumentFragment();

      const head = doc.createElement('div');
      head.className = 'ag-cl-pane-head';
      const title = doc.createElement('span');
      title.className = 'ag-cl-pane-title';
      title.appendChild(createSvg(doc, 'prOpen', 14, 'ag-cl-tone-emerald'));
      const tSp = doc.createElement('span');
      tSp.textContent = ex('newPrTitle');
      title.appendChild(tSp);

      const backBtn = doc.createElement('button');
      backBtn.type = 'button';
      backBtn.className = 'ag-cl-btn is-ghost';
      backBtn.setAttribute('data-action', 'cancel-drawer');
      backBtn.appendChild(createSvg(doc, 'back', 11));
      const bSp = doc.createElement('span');
      bSp.textContent = ex('btnBackToThread');
      backBtn.appendChild(bSp);
      backBtn.addEventListener('click', () => {
        storeState.rightMode = 'thread';
        storeState.showAuthPrompt = false;
        rerenderActiveSurfaces();
      });

      head.appendChild(title);
      head.appendChild(backBtn);
      frag.appendChild(head);

      const form = doc.createElement('form');
      form.className = 'ag-cl-drawer-body';
      form.setAttribute('data-ag-new-pr-form', 'true');

      const sub = doc.createElement('div');
      sub.className = 'ag-cl-drawer-sub';
      sub.textContent = ex('newPrSub');
      form.appendChild(sub);

      const branchGrid = doc.createElement('div');
      branchGrid.className = 'ag-cl-form-grid';

      const headField = doc.createElement('div');
      headField.className = 'ag-cl-field';
      const headLbl = doc.createElement('label');
      headLbl.className = 'ag-cl-field-label';
      headLbl.textContent = ex('fieldPrHead');
      const headInput = doc.createElement('input');
      headInput.type = 'text';
      headInput.className = 'ag-cl-input is-field';
      headInput.setAttribute('data-field', 'pr-head');
      headInput.placeholder = ex('fieldPrHeadPh');
      headInput.value = storeState.prForm.head;
      headInput.addEventListener('input', () => { storeState.prForm.head = headInput.value; });
      headField.appendChild(headLbl);
      headField.appendChild(headInput);

      const baseField = doc.createElement('div');
      baseField.className = 'ag-cl-field';
      const baseLbl = doc.createElement('label');
      baseLbl.className = 'ag-cl-field-label';
      baseLbl.textContent = ex('fieldPrBase');
      const baseInput = doc.createElement('input');
      baseInput.type = 'text';
      baseInput.className = 'ag-cl-input is-field';
      baseInput.setAttribute('data-field', 'pr-base');
      baseInput.value = storeState.prForm.base || 'main';
      baseInput.addEventListener('input', () => { storeState.prForm.base = baseInput.value; });
      baseField.appendChild(baseLbl);
      baseField.appendChild(baseInput);

      branchGrid.appendChild(headField);
      branchGrid.appendChild(baseField);
      form.appendChild(branchGrid);

      const titleField = doc.createElement('div');
      titleField.className = 'ag-cl-field';
      const titleLbl = doc.createElement('label');
      titleLbl.className = 'ag-cl-field-label';
      titleLbl.textContent = ex('fieldPrTitle');
      const titleInput = doc.createElement('input');
      titleInput.type = 'text';
      titleInput.className = 'ag-cl-input is-field';
      titleInput.maxLength = MAX_ISSUE_TITLE_LEN;
      titleInput.setAttribute('data-field', 'pr-title');
      titleInput.placeholder = ex('fieldPrTitlePh');
      titleInput.value = storeState.prForm.title;
      titleInput.addEventListener('input', () => { storeState.prForm.title = titleInput.value; });
      titleField.appendChild(titleLbl);
      titleField.appendChild(titleInput);
      form.appendChild(titleField);

      const bodyField = doc.createElement('div');
      bodyField.className = 'ag-cl-field';
      const bodyLbl = doc.createElement('label');
      bodyLbl.className = 'ag-cl-field-label';
      bodyLbl.textContent = ex('fieldPrBody');
      const bodyArea = doc.createElement('textarea');
      bodyArea.className = 'ag-cl-textarea';
      bodyArea.maxLength = MAX_ISSUE_BODY_LEN;
      bodyArea.setAttribute('data-field', 'pr-body');
      bodyArea.placeholder = ex('fieldPrBodyPh');
      bodyArea.value = storeState.prForm.body;
      bodyArea.addEventListener('input', () => { storeState.prForm.body = bodyArea.value; });
      bodyField.appendChild(bodyLbl);
      bodyField.appendChild(bodyArea);
      form.appendChild(bodyField);

      const ckRow = doc.createElement('div');
      ckRow.className = 'ag-cl-check-row';
      const ckLbl = doc.createElement('label');
      ckLbl.className = 'ag-cl-check-label';
      const ckBox = doc.createElement('input');
      ckBox.type = 'checkbox';
      ckBox.checked = storeState.prForm.appendChecklist;
      ckBox.addEventListener('change', () => { storeState.prForm.appendChecklist = ckBox.checked; });
      const ckTxt = doc.createElement('span');
      ckTxt.textContent = ex('fieldPrChecklist');
      ckLbl.appendChild(ckBox);
      ckLbl.appendChild(ckTxt);
      ckRow.appendChild(ckLbl);
      form.appendChild(ckRow);

      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        if (storeState.creatingPr) return;
        const res = await submitNewPr({
          head: headInput.value,
          base: baseInput.value,
          title: titleInput.value,
          body: bodyArea.value,
          appendChecklist: ckBox.checked
        }, surfaceEl);
        if (!res.ok && res.message) showToastOn(surfaceEl, res.message);
      });

      frag.appendChild(form);

      const authBar = buildAuthBannerIfNeeded(surfaceEl, 'pr');
      if (authBar) frag.appendChild(authBar);

      const footer = doc.createElement('div');
      footer.className = 'ag-cl-drawer-footer';
      const opsLeft = doc.createElement('div');
      opsLeft.className = 'ag-cl-drawer-footer-ops';

      const submitBtn = doc.createElement('button');
      submitBtn.type = 'button';
      submitBtn.className = 'ag-cl-btn is-sm is-primary';
      submitBtn.setAttribute('data-action', 'submit-new-pr');
      submitBtn.disabled = storeState.creatingPr;
      submitBtn.appendChild(createSvg(doc, 'prOpen', 11));
      const sSp = doc.createElement('span');
      sSp.textContent = storeState.creatingPr ? ex('btnSubmitting') : ex('btnCreatePr');
      submitBtn.appendChild(sSp);
      submitBtn.addEventListener('click', async () => {
        if (storeState.creatingPr) return;
        const res = await submitNewPr({
          head: headInput.value,
          base: baseInput.value,
          title: titleInput.value,
          body: bodyArea.value,
          appendChecklist: ckBox.checked
        }, surfaceEl);
        if (!res.ok && res.message) showToastOn(surfaceEl, res.message);
      });
      opsLeft.appendChild(submitBtn);

      const webBtn = doc.createElement('button');
      webBtn.type = 'button';
      webBtn.className = 'ag-cl-btn is-sm';
      webBtn.setAttribute('data-action', 'open-new-pr-web');
      webBtn.appendChild(createSvg(doc, 'external', 11));
      const wSp = doc.createElement('span');
      wSp.textContent = ex('btnOpenWebPr');
      webBtn.appendChild(wSp);
      webBtn.addEventListener('click', () => openWebComparePr());
      opsLeft.appendChild(webBtn);

      footer.appendChild(opsLeft);
      footer.appendChild(makePureXIconButton());
      frag.appendChild(footer);

      return frag;
    }

    /* === 楼层跟帖单行与主楼详情渲染 === */
    function focusReplyAt(surfaceEl, author) {
      const num = storeState.activeThreadNumber || ISSUE_NUMBER;
      const mention = `@${author} `;
      const cur = String(storeState.draftByThread[num] || '');
      storeState.draftByThread[num] = cur.startsWith(mention) ? cur : `${mention}${cur}`;
      const input = surfaceEl?.querySelector?.('.ag-cl-composer .ag-cl-input');
      if (input) {
        input.value = storeState.draftByThread[num];
        try { input.focus(); } catch { }
      }
    }

    function buildCommentRow(surfaceEl, c, isCompact = false) {
      const row = doc.createElement('div');
      row.className = c.isFresh ? 'ag-cl-msg-row is-fresh' : 'ag-cl-msg-row';
      row.setAttribute('data-msg-id', c.id);
      row.setAttribute('data-msg-thread', String(c.threadNumber));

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

      if (c.isFresh) {
        const fTag = doc.createElement('span');
        fTag.className = 'ag-cl-badge is-emerald';
        fTag.textContent = tx('communityLounge.badgeFresh');
        meta.appendChild(fTag);
      }

      const floorBtn = doc.createElement('button');
      floorBtn.type = 'button';
      floorBtn.className = 'ag-cl-floor-link';
      floorBtn.setAttribute('data-action', 'open-floor-url');
      floorBtn.setAttribute('data-floor-url', c.htmlUrl);
      floorBtn.setAttribute('title', ex('floorLinkTitle'));
      const floorTag = c.floor ? `#L${c.floor}` : `#${c.threadNumber}`;
      floorBtn.textContent = `${floorTag} · ${formatRelativeTime(c.createdMs)}`;
      floorBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        openExternalSafe(c.htmlUrl);
      });
      meta.appendChild(floorBtn);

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
        storeState.localLikedIds[c.id] = true;
        persistLocalLikes();
        openExternalSafe(c.htmlUrl);
      });
      ops.appendChild(reactBtn);

      const repBtn = doc.createElement('button');
      repBtn.type = 'button';
      repBtn.className = 'ag-cl-btn is-ghost';
      repBtn.setAttribute('data-action', 'reply-at-author');
      repBtn.textContent = ex('btnReplyAt', { author: c.author });
      repBtn.addEventListener('click', () => focusReplyAt(surfaceEl, c.author));
      ops.appendChild(repBtn);

      ops.appendChild(makePureXIconButton());

      row.appendChild(main);
      row.appendChild(ops);
      return row;
    }

    function buildThreadComposer(surfaceEl, activeThread, isCompact = false) {
      const targetNum = activeThread?.number || storeState.activeThreadNumber || ISSUE_NUMBER;
      const isPr = activeThread?.kind === 'pr';
      const form = doc.createElement('form');
      form.className = 'ag-cl-composer';

      const input = doc.createElement('input');
      input.type = 'text';
      input.className = 'ag-cl-input';
      input.maxLength = MAX_BODY_LEN;
      input.setAttribute('data-composer-thread', String(targetNum));
      input.placeholder = ex('composerPlaceholderThread', {
        number: targetNum,
        title: (activeThread?.title || `#${targetNum}`).slice(0, 28)
      });
      input.value = String(storeState.draftByThread[targetNum] || '');
      input.setAttribute('aria-label', tx('communityLounge.composerInputAria'));
      input.addEventListener('input', () => {
        storeState.draftByThread[targetNum] = input.value;
      });

      if (isCompact) {
        // 悬浮卡底部左侧：自绘深碳圆角上拉话题/PR 切换菜单（零原生 select 下拉框）
        const poolThreads = getFilteredThreads(storeState.floatingFilter, '');
        const listForPicker = poolThreads.length ? poolThreads : storeState.threads;
        const options = listForPicker.slice(0, 24).map((t) => {
          const im = resolveThreadIconMeta(t);
          return {
            id: String(t.number),
            triggerLabel: `#${t.number} ${t.title.slice(0, 14)}`,
            label: `#${t.number} ${t.title}`,
            sub: `${t.commentsCount}`,
            icon: im.icon,
            iconTone: im.tone
          };
        });
        if (!options.length) {
          options.push({
            id: String(targetNum),
            triggerLabel: `#${targetNum}`,
            label: `#${targetNum}`,
            icon: 'issueOpen',
            iconTone: 'emerald'
          });
        }
        form.appendChild(buildCustomDropdown({
          ariaLabel: ex('pickThreadAria'),
          triggerAction: 'toggle-floating-thread-picker',
          selectedId: String(targetNum),
          direction: 'up',
          fullWidth: false,
          options,
          onPick: (pickedNum) => selectThread(Number(pickedNum))
        }));
      } else {
        const targetPill = doc.createElement('button');
        targetPill.type = 'button';
        targetPill.className = 'ag-cl-target-pill';
        targetPill.setAttribute('data-action', 'scroll-to-op');
        const im = resolveThreadIconMeta(activeThread || { kind: 'issue', state: 'open' });
        targetPill.appendChild(createSvg(doc, im.icon, 12, `ag-cl-tone-${im.tone}`));
        const tLbl = doc.createElement('span');
        tLbl.textContent = ex(isPr ? 'replyTargetPr' : 'replyTargetIssue', { number: targetNum });
        targetPill.appendChild(tLbl);
        targetPill.addEventListener('click', () => {
          const op = surfaceEl?.querySelector?.('.ag-cl-op-card');
          if (op && typeof op.scrollIntoView === 'function') {
            try { op.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch { }
          }
        });
        form.appendChild(targetPill);
      }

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
        authQuickBtn.addEventListener('click', () => { void triggerPasswordlessAuth(surfaceEl); });
        form.appendChild(authQuickBtn);
      }

      const sendBtn = doc.createElement('button');
      sendBtn.type = 'submit';
      sendBtn.className = 'ag-cl-btn is-sm is-primary';
      sendBtn.setAttribute('data-action', 'submit-post');
      sendBtn.disabled = storeState.posting;
      sendBtn.appendChild(createSvg(doc, 'send', 11));
      const sendTxt = doc.createElement('span');
      sendTxt.textContent = storeState.posting ? ex('btnSending') : ex('btnSendReply');
      sendBtn.appendChild(sendTxt);
      form.appendChild(sendBtn);

      if (!isCompact) {
        const openBtn = doc.createElement('button');
        openBtn.type = 'button';
        openBtn.className = 'ag-cl-btn is-sm';
        openBtn.setAttribute('data-action', 'open-active-thread');
        openBtn.appendChild(createSvg(doc, 'external', 11));
        const oTxt = doc.createElement('span');
        oTxt.textContent = ex('btnOpenGithubOriginal');
        openBtn.appendChild(oTxt);
        openBtn.addEventListener('click', () => {
          openExternalSafe(activeThread?.htmlUrl || `${REPO_ISSUES_URL}/${targetNum}`);
        });
        form.appendChild(openBtn);
      }

      form.appendChild(makePureXIconButton());

      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        if (storeState.posting) return;
        const res = await postMessage({ number: targetNum, body: input.value }, surfaceEl);
        if (!res.ok && res.message) showToastOn(surfaceEl, res.message);
      });

      return form;
    }

    function buildThreadDetailPane(surfaceEl) {
      const frag = doc.createDocumentFragment();
      const activeThread = getActiveThreadSummary();
      const comments = getActiveThreadComments();
      const targetNum = activeThread?.number || storeState.activeThreadNumber || ISSUE_NUMBER;
      const totalComments = Math.max(
        comments.length,
        Number(threadDetailsMap.get(targetNum)?.totalComments ?? activeThread?.commentsCount ?? 0) || 0
      );

      // 1. 主楼头部与正文卡（OP Card）
      const opCard = doc.createElement('div');
      opCard.className = 'ag-cl-op-card';
      opCard.setAttribute('data-active-thread-number', String(targetNum));

      const statusRow = doc.createElement('div');
      statusRow.className = 'ag-cl-op-status-row';

      const statusLeft = doc.createElement('div');
      statusLeft.className = 'ag-cl-op-status-left';
      const iconMeta = resolveThreadIconMeta(activeThread || { kind: 'issue', state: 'open' });
      const kindTag = doc.createElement('span');
      kindTag.className = `ag-cl-badge is-mono is-${iconMeta.tone}`;
      kindTag.appendChild(createSvg(doc, iconMeta.icon, 11));
      const ktSp = doc.createElement('span');
      ktSp.textContent = `${ex(activeThread?.kind === 'pr' ? 'kindPr' : 'kindIssue')} #${targetNum} · ${ex(iconMeta.stateKey)}`;
      kindTag.appendChild(ktSp);
      statusLeft.appendChild(kindTag);

      if (activeThread?.kind === 'pr' && activeThread.headLabel) {
        const brChip = doc.createElement('span');
        brChip.className = 'ag-cl-branch-chip';
        brChip.textContent = `${activeThread.headLabel} -> ${activeThread.baseRef || 'main'}`;
        statusLeft.appendChild(brChip);
      }

      if (activeThread?.kind === 'pr' && (activeThread.additions !== null || activeThread.deletions !== null || activeThread.changedFiles !== null)) {
        const diffEl = doc.createElement('span');
        diffEl.className = 'ag-cl-diff-stat';
        if (activeThread.additions !== null) {
          const addSp = doc.createElement('span');
          addSp.className = 'ag-cl-diff-add';
          addSp.textContent = `+${activeThread.additions}`;
          diffEl.appendChild(addSp);
        }
        if (activeThread.deletions !== null) {
          const delSp = doc.createElement('span');
          delSp.className = 'ag-cl-diff-del';
          delSp.textContent = `-${activeThread.deletions}`;
          diffEl.appendChild(delSp);
        }
        if (activeThread.changedFiles !== null) {
          const fSp = doc.createElement('span');
          fSp.className = 'ag-cl-diff-files';
          fSp.textContent = `· ${ex('filesChanged', { count: activeThread.changedFiles })}`;
          diffEl.appendChild(fSp);
        }
        statusLeft.appendChild(diffEl);
      }

      const statusRight = doc.createElement('div');
      statusRight.className = 'ag-cl-op-status-right';

      const refBtn = doc.createElement('button');
      refBtn.type = 'button';
      refBtn.className = 'ag-cl-btn is-ghost';
      refBtn.setAttribute('data-action', 'refresh-active-thread');
      refBtn.appendChild(createSvg(doc, 'refresh', 11));
      const rSp = doc.createElement('span');
      rSp.textContent = ex('btnRefreshThread');
      refBtn.appendChild(rSp);
      refBtn.addEventListener('click', () => { void loadThread(targetNum, { force: true }); });
      statusRight.appendChild(refBtn);

      const openGhBtn = doc.createElement('button');
      openGhBtn.type = 'button';
      openGhBtn.className = 'ag-cl-btn is-ghost';
      openGhBtn.setAttribute('data-action', 'open-op-github');
      openGhBtn.appendChild(createSvg(doc, 'external', 11));
      const ghSp = doc.createElement('span');
      ghSp.textContent = ex('btnOpenGithubThread');
      openGhBtn.appendChild(ghSp);
      openGhBtn.addEventListener('click', () => {
        openExternalSafe(activeThread?.htmlUrl || `${REPO_ISSUES_URL}/${targetNum}`);
      });
      statusRight.appendChild(openGhBtn);
      statusRight.appendChild(makePureXIconButton());

      statusRow.appendChild(statusLeft);
      statusRow.appendChild(statusRight);
      opCard.appendChild(statusRow);

      const opTitle = doc.createElement('div');
      opTitle.className = 'ag-cl-op-title';
      opTitle.textContent = activeThread?.title || `#${targetNum}`;
      opCard.appendChild(opTitle);

      const authorRow = doc.createElement('div');
      authorRow.className = 'ag-cl-op-author-row';
      if (activeThread) {
        authorRow.appendChild(makeAvatar(activeThread.author, activeThread.avatarUrl, false));
        const auName = doc.createElement('span');
        auName.className = 'ag-cl-msg-author';
        auName.textContent = activeThread.author;
        authorRow.appendChild(auName);
        if (activeThread.isAuthor) {
          const own = doc.createElement('span');
          own.className = 'ag-cl-badge is-owner';
          own.textContent = tx('communityLounge.badgeAuthor');
          authorRow.appendChild(own);
        }
        const timeSp = doc.createElement('span');
        timeSp.textContent = `· ${formatRelativeTime(activeThread.createdMs)}`;
        authorRow.appendChild(timeSp);
        activeThread.labels.slice(0, 5).forEach((lbl) => authorRow.appendChild(makeLabelChip(lbl)));
      }
      opCard.appendChild(authorRow);

      // 主楼正文卡（支持超长自动折叠，保障评论流首屏可见）
      const bodyText = activeThread?.body || '';
      const bodyWrap = doc.createElement('div');
      bodyWrap.className = 'ag-cl-op-body-wrap';
      const isLongOp = bodyText.length > 260 || bodyText.split('\n').length > 5;
      const expanded = Boolean(storeState.expandedOpMap[targetNum]);

      const bodyEl = doc.createElement('div');
      bodyEl.className = (isLongOp && !expanded) ? 'ag-cl-op-body is-collapsed' : 'ag-cl-op-body';
      bodyEl.textContent = bodyText || ex('noOpBody');
      bodyWrap.appendChild(bodyEl);

      if (isLongOp) {
        const toggleBtn = doc.createElement('button');
        toggleBtn.type = 'button';
        toggleBtn.className = 'ag-cl-op-toggle';
        toggleBtn.setAttribute('data-action', 'toggle-op-expand');
        toggleBtn.appendChild(createSvg(doc, expanded ? 'chevronUp' : 'chevronDown', 10));
        const tgTxt = doc.createElement('span');
        tgTxt.textContent = ex(expanded ? 'btnCollapseOp' : 'btnExpandOp');
        toggleBtn.appendChild(tgTxt);
        toggleBtn.addEventListener('click', () => {
          storeState.expandedOpMap[targetNum] = !expanded;
          rerenderActiveSurfaces();
        });
        bodyWrap.appendChild(toggleBtn);
      }
      opCard.appendChild(bodyWrap);
      frag.appendChild(opCard);

      // 2. 楼层讨论流头与内容
      const sHead = doc.createElement('div');
      sHead.className = 'ag-cl-stream-head';
      const sTitle = doc.createElement('span');
      sTitle.className = 'ag-cl-stream-title';
      sTitle.appendChild(createSvg(doc, 'comment', 12));
      const sTxt = doc.createElement('span');
      sTxt.textContent = ex('commentsStreamTitle', { count: totalComments });
      sTitle.appendChild(sTxt);
      sHead.appendChild(sTitle);

      sHead.appendChild(makeMagneticSeg([
        { id: 'asc', label: ex('sortAsc') },
        { id: 'desc', label: ex('sortDesc') }
      ], storeState.commentSort, (nextSort) => {
        storeState.commentSort = nextSort;
        rerenderActiveSurfaces();
      }));
      frag.appendChild(sHead);

      const stream = doc.createElement('div');
      stream.className = 'ag-cl-stream';
      if (comments.length > 0) {
        comments.forEach((c) => stream.appendChild(buildCommentRow(surfaceEl, c, false)));
      } else if (storeState.activeThreadStatus === 'loading') {
        const box = doc.createElement('div');
        box.className = 'ag-cl-state-card';
        box.setAttribute('data-state', 'loading');
        const tt = doc.createElement('div');
        tt.className = 'ag-cl-state-title';
        tt.appendChild(createSvg(doc, 'refresh', 13, 'ag-cl-sync-spinner'));
        const sp = doc.createElement('span');
        sp.textContent = ex('loadingThreadTitle', { number: targetNum });
        tt.appendChild(sp);
        box.appendChild(tt);
        const sub = doc.createElement('div');
        sub.className = 'ag-cl-state-sub';
        sub.textContent = ex('loadingThreadSub');
        box.appendChild(sub);
        const sk = doc.createElement('div');
        sk.className = 'ag-cl-skel-lines';
        ['84%', '66%'].forEach((w) => {
          const b = doc.createElement('div');
          b.className = 'ag-cl-skel-bar';
          b.style.width = w;
          sk.appendChild(b);
        });
        box.appendChild(sk);
        stream.appendChild(box);
      } else {
        const box = doc.createElement('div');
        box.className = 'ag-cl-state-card';
        box.setAttribute('data-state', 'empty');
        const tt = doc.createElement('div');
        tt.className = 'ag-cl-state-title';
        tt.appendChild(createSvg(doc, 'bubbles', 13));
        const sp = doc.createElement('span');
        sp.textContent = ex('noRepliesTitle');
        tt.appendChild(sp);
        box.appendChild(tt);
        const sub = doc.createElement('div');
        sub.className = 'ag-cl-state-sub';
        sub.textContent = ex('noRepliesSub');
        box.appendChild(sub);
        stream.appendChild(box);
      }
      frag.appendChild(stream);

      const authBar = buildAuthBannerIfNeeded(surfaceEl, 'comment');
      if (authBar) frag.appendChild(authBar);
      frag.appendChild(buildThreadComposer(surfaceEl, activeThread, false));

      return frag;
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

      const counts = computeFilterCounts(storeState.threads);

      // 1. 顶栏（Header Bar）
      const head = doc.createElement('header');
      head.className = 'ag-cl-page-head';

      const headLeft = doc.createElement('div');
      headLeft.className = 'ag-cl-page-head-left';

      const titleWrap = doc.createElement('div');
      titleWrap.className = 'ag-cl-page-title';
      titleWrap.appendChild(createSvg(doc, 'bubbles', 16));
      const titleTxt = doc.createElement('span');
      titleTxt.textContent = ex('hubTitle');
      titleWrap.appendChild(titleTxt);
      headLeft.appendChild(titleWrap);

      const syncPill = doc.createElement('button');
      syncPill.type = 'button';
      syncPill.className = 'ag-cl-sync-pill';
      syncPill.setAttribute('data-action', 'open-repo-issues-status');
      syncPill.setAttribute('title', ex('statusTooltip'));
      populateSyncPill(syncPill);
      syncPill.addEventListener('click', () => openExternalSafe(REPO_ISSUES_URL));
      headLeft.appendChild(syncPill);

      const headActions = doc.createElement('div');
      headActions.className = 'ag-cl-page-actions';

      const newIssueBtn = doc.createElement('button');
      newIssueBtn.type = 'button';
      newIssueBtn.className = storeState.rightMode === 'new-issue' ? 'ag-cl-btn is-primary is-active-tab' : 'ag-cl-btn is-primary';
      newIssueBtn.setAttribute('data-action', 'open-new-issue-drawer');
      newIssueBtn.appendChild(createSvg(doc, 'plus', 11));
      const niTxt = doc.createElement('span');
      niTxt.textContent = ex('btnNewTopic').replace(/^\+\s*/, '');
      newIssueBtn.appendChild(niTxt);
      newIssueBtn.addEventListener('click', () => {
        storeState.rightMode = storeState.rightMode === 'new-issue' ? 'thread' : 'new-issue';
        storeState.showAuthPrompt = false;
        rerenderActiveSurfaces();
      });
      headActions.appendChild(newIssueBtn);

      const newPrBtn = doc.createElement('button');
      newPrBtn.type = 'button';
      newPrBtn.className = storeState.rightMode === 'new-pr' ? 'ag-cl-btn is-active-tab' : 'ag-cl-btn';
      newPrBtn.setAttribute('data-action', 'open-new-pr-drawer');
      newPrBtn.appendChild(createSvg(doc, 'prOpen', 11));
      const npTxt = doc.createElement('span');
      npTxt.textContent = ex('btnNewPr').replace(/^\+\s*/, '');
      newPrBtn.appendChild(npTxt);
      newPrBtn.addEventListener('click', () => {
        storeState.rightMode = storeState.rightMode === 'new-pr' ? 'thread' : 'new-pr';
        storeState.showAuthPrompt = false;
        rerenderActiveSurfaces();
      });
      headActions.appendChild(newPrBtn);

      const syncBtn = doc.createElement('button');
      syncBtn.type = 'button';
      syncBtn.className = 'ag-cl-btn';
      syncBtn.setAttribute('data-action', 'sync-hub');
      syncBtn.appendChild(createSvg(doc, 'refresh', 12));
      const syncTxt = doc.createElement('span');
      syncTxt.textContent = ex('btnSyncHub');
      syncBtn.appendChild(syncTxt);
      syncBtn.addEventListener('click', async () => {
        showToastOn(pg, ex('toastSyncStart'));
        const res = await syncHubIndex({ force: true });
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

      headActions.appendChild(makePureXIconButton());

      head.appendChild(headLeft);
      head.appendChild(headActions);

      // 2. 筛选分段滑块 + 即时搜索框 + 暂停双轨
      const chBar = doc.createElement('div');
      chBar.className = 'ag-cl-channel-bar';
      const chScroll = doc.createElement('div');
      chScroll.className = 'ag-cl-channel-scroll';
      chScroll.appendChild(makeMagneticSeg(
        FILTER_TABS.map((tb) => ({
          id: tb.id,
          icon: tb.icon,
          label: ex(tb.labelKey),
          count: counts[tb.id]
        })),
        storeState.filterTab,
        (nextTab) => {
          storeState.filterTab = nextTab;
          rerenderActiveSurfaces();
        },
        tx('communityLounge.navAria')
      ));
      chBar.appendChild(chScroll);

      const chTools = doc.createElement('div');
      chTools.className = 'ag-cl-channel-tools';

      const threadListEl = doc.createElement('div');
      threadListEl.className = 'ag-cl-thread-list';
      const leftCountBadge = doc.createElement('span');
      leftCountBadge.className = 'ag-cl-badge is-blue';

      const searchWrap = doc.createElement('div');
      searchWrap.className = 'ag-cl-search-wrap';
      searchWrap.appendChild(createSvg(doc, 'search', 11));
      const searchInput = doc.createElement('input');
      searchInput.type = 'text';
      searchInput.className = 'ag-cl-search-input';
      searchInput.setAttribute('data-action', 'search-threads');
      searchInput.setAttribute('aria-label', ex('searchAria'));
      searchInput.placeholder = ex('searchPlaceholder');
      searchInput.value = storeState.searchQuery;

      const searchClearBtn = doc.createElement('button');
      searchClearBtn.type = 'button';
      searchClearBtn.className = 'ag-cl-search-clear';
      searchClearBtn.setAttribute('aria-label', ex('btnClearSearch'));
      searchClearBtn.hidden = !storeState.searchQuery;
      searchClearBtn.appendChild(createSvg(doc, 'close', 10));

      searchInput.addEventListener('input', () => {
        storeState.searchQuery = searchInput.value;
        searchClearBtn.hidden = !storeState.searchQuery;
        // 局部刷新左栏列表，确保搜索框持续保持输入焦点不中断打字
        populateThreadListContainer(threadListEl, leftCountBadge);
      });
      searchClearBtn.addEventListener('click', () => {
        storeState.searchQuery = '';
        searchInput.value = '';
        searchClearBtn.hidden = true;
        populateThreadListContainer(threadListEl, leftCountBadge);
        try { searchInput.focus(); } catch { }
      });

      searchWrap.appendChild(searchInput);
      searchWrap.appendChild(searchClearBtn);
      chTools.appendChild(searchWrap);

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

      // 3. 上方双轨错速微弹幕舞台
      const tickerStage = buildDualLaneTicker(false);

      // 4. 主体左右双栏工作区
      const hubGrid = doc.createElement('div');
      hubGrid.className = 'ag-cl-hub-grid';

      const hubLeft = doc.createElement('div');
      hubLeft.className = 'ag-cl-hub-left';
      const lHead = doc.createElement('div');
      lHead.className = 'ag-cl-pane-head';
      const lTitle = doc.createElement('span');
      lTitle.className = 'ag-cl-pane-title';
      lTitle.appendChild(createSvg(doc, 'layers', 13));
      const lTitleTxt = doc.createElement('span');
      lTitleTxt.textContent = ex('leftPaneTitle');
      lTitle.appendChild(lTitleTxt);
      lHead.appendChild(lTitle);
      lHead.appendChild(leftCountBadge);
      hubLeft.appendChild(lHead);
      populateThreadListContainer(threadListEl, leftCountBadge);
      hubLeft.appendChild(threadListEl);

      const hubRight = doc.createElement('div');
      hubRight.className = 'ag-cl-hub-right';
      if (storeState.rightMode === 'new-issue') {
        hubRight.appendChild(buildNewIssueDrawer(pg));
      } else if (storeState.rightMode === 'new-pr') {
        hubRight.appendChild(buildNewPrDrawer(pg));
      } else {
        hubRight.appendChild(buildThreadDetailPane(pg));
      }

      hubGrid.appendChild(hubLeft);
      hubGrid.appendChild(hubRight);

      const toast = doc.createElement('div');
      toast.className = 'ag-cl-toast';
      toast.setAttribute('role', 'status');
      toast.setAttribute('aria-live', 'polite');

      pg.replaceChildren(head, chBar, tickerStage, hubGrid, toast);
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
        floatingEl.setAttribute('aria-label', ex('hubTitle'));
        floatingEl.setAttribute('data-ag-floating-card', 'true');
        floatingEl.setAttribute('data-ag-plugin-i18n', 'true');
        floatingEl.setAttribute('data-ag-no-drag-surface', 'true');
        floatingEl.hidden = true;
      }
      if (floatingEl.parentElement !== host) host.appendChild(floatingEl);
      return floatingEl;
    }

    /**
     * 500Hz GPU 合成层丝滑拖拽（pointermove 期间严禁触碰 style.left/top，仅 rAF 合并写入 transform: translate3d）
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

      const counts = computeFilterCounts(storeState.threads);
      const activeThread = getActiveThreadSummary();
      const comments = getActiveThreadComments();

      const head = doc.createElement('div');
      head.className = 'ag-cl-fc-head';
      head.setAttribute('data-ag-fc-drag-handle', 'true');

      const lead = doc.createElement('span');
      lead.className = 'ag-cl-fc-lead';
      const dot = doc.createElement('span');
      dot.className = 'ag-cl-live-dot';
      lead.appendChild(dot);
      const leadTxt = doc.createElement('span');
      leadTxt.textContent = ex('floatingLead');
      lead.appendChild(leadTxt);
      if (!viewState.floatingCollapsed) {
        const cntPill = doc.createElement('span');
        cntPill.className = 'ag-cl-fc-unread';
        cntPill.textContent = ex('floatingCount', { issues: storeState.openIssuesCount, prs: storeState.openPrsCount });
        lead.appendChild(cntPill);
      }
      head.appendChild(lead);

      if (viewState.floatingCollapsed) {
        const vp = doc.createElement('div');
        vp.className = 'ag-cl-pulse-vp';
        vp.setAttribute('data-ag-pulse-strip', 'true');
        const track = doc.createElement('div');
        track.className = 'ag-cl-marquee-track';
        const source = buildTickerItems().slice(0, 10);
        track.style.setProperty('--ag-cl-dur', `${Math.max(26, Math.max(1, source.length) * 4.5)}s`);

        const makePill = (it, isClone) => {
          const pill = doc.createElement('div');
          pill.className = 'ag-cl-pulse-pill';
          if (isClone) pill.setAttribute('aria-hidden', 'true');
          const im = resolveThreadIconMeta(it);
          pill.appendChild(createSvg(doc, im.icon, 10, `ag-cl-tone-${im.tone}`));
          const u = doc.createElement('span');
          u.className = 'ag-cl-pill-user';
          u.textContent = `#${it.threadNumber}`;
          pill.appendChild(u);
          const tEl = doc.createElement('span');
          tEl.className = 'ag-cl-pulse-text';
          tEl.textContent = `${it.author}: ${it.text}`;
          pill.appendChild(tEl);
          pill.addEventListener('click', (ev) => {
            ev.stopPropagation();
            viewState.floatingCollapsed = false;
            persistCardGeom();
            selectThread(it.threadNumber);
          });
          return pill;
        };
        if (source.length) {
          source.forEach((it) => track.appendChild(makePill(it, false)));
          source.forEach((it) => track.appendChild(makePill(it, true)));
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
        chScroll.appendChild(makeMagneticSeg([
          { id: 'all', label: ex('filterAllShort'), count: counts.all },
          { id: 'issues', label: ex('filterIssuesShort'), count: counts.issues },
          { id: 'prs', label: ex('filterPrsShort'), count: counts.prs }
        ], storeState.floatingFilter, (nextFilter) => {
          storeState.floatingFilter = nextFilter;
          const filtered = getFilteredThreads(nextFilter, '');
          if (filtered.length && !filtered.some((t) => t.number === storeState.activeThreadNumber)) {
            selectThread(filtered[0].number);
          } else {
            rerenderActiveSurfaces();
          }
        }, tx('communityLounge.navAria')));
        chBar.appendChild(chScroll);

        const quickNewBtn = doc.createElement('button');
        quickNewBtn.type = 'button';
        quickNewBtn.className = 'ag-cl-btn is-ghost';
        quickNewBtn.setAttribute('data-action', 'floating-new-topic');
        quickNewBtn.appendChild(createSvg(doc, 'plus', 10));
        const qSp = doc.createElement('span');
        qSp.textContent = ex('floatingQuickNew').replace(/^\+\s*/, '');
        quickNewBtn.appendChild(qSp);
        quickNewBtn.addEventListener('click', () => {
          storeState.rightMode = 'new-issue';
          openFullPage();
        });
        chBar.appendChild(quickNewBtn);
        body.appendChild(chBar);

        body.appendChild(buildDualLaneTicker(true));

        // 悬浮卡当前选中帖子精简主楼条
        const miniOp = doc.createElement('div');
        miniOp.className = 'ag-cl-fc-op-mini';
        const miniLeft = doc.createElement('span');
        miniLeft.className = 'ag-cl-fc-op-mini-left';
        const im = resolveThreadIconMeta(activeThread || { kind: 'issue', state: 'open' });
        miniLeft.appendChild(createSvg(doc, im.icon, 12, `ag-cl-tone-${im.tone}`));
        const miniTitle = doc.createElement('span');
        miniTitle.className = 'ag-cl-fc-op-mini-title';
        miniTitle.textContent = activeThread ? `#${activeThread.number} ${activeThread.title}` : `#${storeState.activeThreadNumber}`;
        miniLeft.appendChild(miniTitle);
        miniOp.appendChild(miniLeft);

        const miniOpen = doc.createElement('button');
        miniOpen.type = 'button';
        miniOpen.className = 'ag-cl-btn is-ghost';
        miniOpen.appendChild(createSvg(doc, 'external', 10));
        miniOpen.addEventListener('click', () => {
          openExternalSafe(activeThread?.htmlUrl || `${REPO_ISSUES_URL}/${storeState.activeThreadNumber}`);
        });
        miniOp.appendChild(miniOpen);
        body.appendChild(miniOp);

        const stream = doc.createElement('div');
        stream.className = 'ag-cl-stream';
        if (comments.length > 0) {
          comments.slice(-20).forEach((c) => stream.appendChild(buildCommentRow(fc, c, true)));
        } else {
          const empty = doc.createElement('div');
          empty.className = 'ag-cl-state-card';
          const tt = doc.createElement('div');
          tt.className = 'ag-cl-state-title';
          tt.textContent = storeState.activeThreadStatus === 'loading'
            ? ex('loadingThreadTitle', { number: storeState.activeThreadNumber })
            : ex('noRepliesTitle');
          empty.appendChild(tt);
          stream.appendChild(empty);
        }
        body.appendChild(stream);

        const authBar = buildAuthBannerIfNeeded(fc, 'comment');
        if (authBar) body.appendChild(authBar);
        body.appendChild(buildThreadComposer(fc, activeThread, true));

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

    function captureInputFocusState() {
      const ae = doc?.activeElement;
      if (!ae) return null;
      const inPage = Boolean(pageEl && pageEl.contains?.(ae));
      const inCard = Boolean(floatingEl && floatingEl.contains?.(ae));
      if (!inPage && !inCard) return null;
      const tag = String(ae.tagName || '').toLowerCase();
      if (tag !== 'input' && tag !== 'textarea') return null;
      const field = ae.getAttribute?.('data-field');
      const composerThread = ae.getAttribute?.('data-composer-thread');
      const action = ae.getAttribute?.('data-action');
      let selector = '';
      if (field) selector = `[data-field="${field}"]`;
      else if (composerThread) selector = `[data-composer-thread="${composerThread}"]`;
      else if (action === 'search-threads') selector = '[data-action="search-threads"]';
      if (!selector) return null;
      return {
        surface: inCard ? 'card' : 'page',
        selector,
        selStart: typeof ae.selectionStart === 'number' ? ae.selectionStart : null,
        selEnd: typeof ae.selectionEnd === 'number' ? ae.selectionEnd : null
      };
    }

    function restoreInputFocusState(snap) {
      if (!snap) return;
      const root = snap.surface === 'card' ? floatingEl : pageEl;
      const target = root?.querySelector?.(snap.selector);
      if (!target || typeof target.focus !== 'function') return;
      try {
        target.focus({ preventScroll: true });
        if (snap.selStart !== null && typeof target.setSelectionRange === 'function') {
          target.setSelectionRange(snap.selStart, snap.selEnd ?? snap.selStart);
        }
      } catch { }
    }

    function rerenderActiveSurfaces() {
      const focusSnap = captureInputFocusState();
      if (viewState.fullPageOpen) renderFullPage();
      if (viewState.floatingOpen) renderFloatingCard();
      restoreInputFocusState(focusSnap);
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
      void syncHubIndex({ force: false, silent: true });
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
      void syncHubIndex({ force: false, silent: true });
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
        if (viewState.fullPageOpen && storeState.rightMode !== 'thread') {
          storeState.rightMode = 'thread';
          rerenderActiveSurfaces();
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
      void syncHubIndex({ force: true, silent: true });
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
      syncHubIndex,
      syncGithub161: syncHubIndex,
      loadThread,
      selectThread,
      postMessage,
      submitNewIssue,
      submitNewPr,
      notifyHostRouteChanged,
      getState: () => ({
        fullPageOpen: viewState.fullPageOpen,
        floatingOpen: viewState.floatingOpen,
        floatingCollapsed: viewState.floatingCollapsed,
        filterTab: storeState.filterTab,
        rightMode: storeState.rightMode,
        activeThreadNumber: storeState.activeThreadNumber,
        threadsCount: storeState.threads.length,
        openIssuesCount: storeState.openIssuesCount,
        openPrsCount: storeState.openPrsCount,
        recentCommentsCount: storeState.recentComments.length,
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
    FILTER_TABS,
    ISSUE_CATEGORIES,
    SAFE_URL_RE,
    sanitizePlainText,
    sanitizeThreadBody,
    classifyChannel,
    parseChannelAndCleanBody,
    normalizeThreadItem,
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
