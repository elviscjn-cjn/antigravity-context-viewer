(function (rootScope) {
  'use strict';

  const SIDEBAR_COMMUNITY_BTN_ID = 'ag-sidebar-community-btn';
  const SIDEBAR_COMMUNITY_ROW_ATTR = 'data-ag-sidebar-community-row';
  const COMMUNITY_FULLPAGE_ID = 'ag-community-lounge-page';
  const COMMUNITY_FLOATING_CARD_ID = 'ag-community-floating-card';
  const COMMUNITY_STYLE_ID = 'ag-community-lounge-style';
  const FULLPAGE_Z_INDEX = 40;
  const FLOATING_CARD_Z_INDEX = 9200;

  const REPO_FULL_NAME = 'elvisc06/antigravity-context-viewer';
  const LEGACY_REPO_FULL_NAME = 'elviscjn-cjn/antigravity-context-viewer';
  const KNOWN_REPO_OWNER_LOGINS = new Set(['elvisc06', 'elviscjn-cjn']);
  const isKnownRepoOwnerLogin = (login) => KNOWN_REPO_OWNER_LOGINS.has(String(login || '').trim().toLowerCase());
  const REPO_URL = `https://github.com/${REPO_FULL_NAME}`;
  const REPO_ISSUES_URL = `${REPO_URL}/issues`;
  const ISSUE_NUMBER = 161;
  const ISSUE_URL = `${REPO_ISSUES_URL}/${ISSUE_NUMBER}`;
  const ISSUE_NEW_URL = `${REPO_ISSUES_URL}/new`;
  const PR_URL = `${REPO_URL}/blob/main/CONTRIBUTING.md`;
  const AUTHOR_X_URL = 'https://x.com/nan_elvis';
  const DEFAULT_API_BASE = 'https://api.github.com';
  const SAFE_URL_RE = /^https:\/\/(?:x\.com\/nan_elvis(?:[/?#]|$)|github\.com\/(?:elviscjn-cjn|elvisc06)\/antigravity-context-viewer(?:[/?#]|$)|github\.com\/login\/device(?:[/?#]|$))/i;
  const SAFE_AVATAR_RE = /^https:\/\/(?:avatars\.githubusercontent\.com|github\.com)\//i;
  const SAFE_HEX_COLOR_RE = /^[0-9a-f]{6}$/i;
  const SAFE_PR_HEAD_RE = /^[A-Za-z0-9_.-]+:[A-Za-z0-9_./-]+$/;
  const SAFE_PR_BASE_RE = /^[A-Za-z0-9_.-][A-Za-z0-9_./-]*$/;
  const SENSITIVE_RE = /(?:[A-Za-z]:\\Users\\|\/(?:Users|home)\/[^\s/]+\/|gh[pousr]_[A-Za-z0-9_]{12,}|github_pat_[A-Za-z0-9_]{12,}|Bearer\s+[A-Za-z0-9._-]{12,}|sk-[A-Za-z0-9]{16,}|eyJ[A-Za-z0-9_-]{12,})/i;
  const MAX_BODY_LEN = 4000;
  const MAX_UPLOAD_IMAGE_BYTES = 8 * 1024 * 1024;
  const UPLOAD_IMAGE_ACCEPT = 'image/png,image/jpeg,image/gif,image/webp';
  const UPLOAD_IMAGE_EXT_RE = /\.(?:png|jpe?g|gif|webp)$/i;
  const MAX_ISSUE_TITLE_LEN = 200;
  const MAX_ISSUE_BODY_LEN = 15000;
  const AUTO_SYNC_INTERVAL_MS = 30 * 1000;
  const AUTO_SYNC_BACKOFF_STEPS_MS = Object.freeze([15 * 1000, 30 * 1000, 60 * 1000, 120 * 1000, 300 * 1000]);
  const FOCUS_SYNC_COOLDOWN_MS = 5 * 1000;
  const INDEX_PER_PAGE = 100;
  const MAX_INDEX_PAGES = 20;
  const THREAD_PER_PAGE = 100;
  const MAX_THREAD_PAGES = 15;
  const THREAD_CACHE_COMMENT_LIMIT = 200;
  const LEFT_LIST_PAGE_SIZE = 80;
  const PROGRESSIVE_LIST_THRESHOLD = 60;
  const PROGRESSIVE_INITIAL_BATCH = 50;
  const HOST_STYLE_CACHE_TTL_MS = 2000;
  const SEARCH_INPUT_DEBOUNCE_MS = 80;
  const MAX_CACHED_THREADS = 12;
  const TICKER_SPEED_OPTIONS = Object.freeze([0.5, 1, 1.5, 2]);
  const TICKER_LANE_ITEM_LIMIT = 14;
  const COMPOSER_DEFAULT_HEIGHT = 78;
  const COMPOSER_MIN_HEIGHT = 60;
  const COMPOSER_MAX_HEIGHT = 540;
  const COMPOSER_EXPANDED_HEIGHT = 240;
  const SAFE_HTTPS_LINK_RE = /^https:\/\/[^\s<>"'`]+$/i;
  const SAFE_MEDIA_URL_RE = /^(?:https:\/\/[^\s<>"'`]+|http:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?\/[^\s<>"'`]+)$/i;
  const BARE_MEDIA_URL_RE = /^(?:https:\/\/github\.com\/user-attachments\/assets\/[0-9a-f-]+(?:[/?#][^\s<>"'`]*)?|https:\/\/(?:user-images|private-user-images|camo)\.githubusercontent\.com\/[^\s<>"'`]+|(?:https:\/\/|http:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?\/)[^\s<>"'`]+\.(?:png|jpe?g|gif|webp|svg)(?:[?#][^\s<>"'`]*)?)$/i;

  const REACTION_DEFS = Object.freeze([
    { id: '+1', icon: 'thumbUp', labelKey: 'reactPlusOne' },
    { id: 'heart', icon: 'heart', labelKey: 'reactHeart' },
    { id: 'hooray', icon: 'spark', labelKey: 'reactHooray' },
    { id: 'rocket', icon: 'rocket', labelKey: 'reactRocket' },
    { id: 'eyes', icon: 'eye', labelKey: 'reactEyes' }
  ]);

  const STORAGE_KEYS = Object.freeze({
    INDEX_CACHE: 'ag_community_hub_index_cache_v4',
    THREAD_CACHE: 'ag_community_hub_threads_cache_v4',
    VOTES: 'ag_community_lounge_votes_v3',
    CARD_GEOM: 'ag_community_lounge_card_geom_v1',
    TICKER_SPEED: 'ag_community_lounge_ticker_speed_v1',
    COMPOSER_HEIGHT: 'ag_cl_composer_height_v1',
    LEFT_COLLAPSED: 'ag_cl_left_collapsed_v1'
  });

  const FILTER_TABS = Object.freeze([
    { id: 'all', labelKey: 'filterAll', shortKey: 'filterAllShort', icon: 'layers' },
    { id: 'issues', labelKey: 'filterIssues', shortKey: 'filterIssuesShort', icon: 'issueOpen' },
    { id: 'prs', labelKey: 'filterPrs', shortKey: 'filterPrsShort', icon: 'prOpen' },
    { id: 'open', labelKey: 'filterOpen', shortKey: 'filterOpenShort', icon: 'dotRing' },
    { id: 'closed', labelKey: 'filterClosed', shortKey: 'filterClosedShort', icon: 'issueClosed' }
  ]);

  const ISSUE_CATEGORIES = Object.freeze([
    { id: 'feedback', labelKey: 'catDiscussion', descKey: 'catDiscussionDesc', icon: 'bubbles', dotColor: '#5f8de8', prefix: '[Feedback]' },
    { id: 'feature', labelKey: 'catFeature', descKey: 'catFeatureDesc', icon: 'spark', dotColor: '#34d399', prefix: '[Feature]' },
    { id: 'bug', labelKey: 'catBug', descKey: 'catBugDesc', icon: 'alert', dotColor: '#f43f5e', prefix: '[Bug]' }
  ]);
  const ISSUE_CATEGORY_MAP = Object.freeze(Object.fromEntries(ISSUE_CATEGORIES.map((c) => [c.id, c])));

  const CHANNELS = Object.freeze([
    { id: 'all', labelKey: 'communityLounge.chAll', shortKey: 'communityLounge.chAllShort', icon: 'layers', tone: 'blue', barColor: '#5f8de8' },
    { id: 'pain', labelKey: 'communityLounge.chPain', shortKey: 'communityLounge.chPainShort', icon: 'alert', tone: 'rose', barColor: '#f43f5e' },
    { id: 'quota', labelKey: 'communityLounge.chQuota', shortKey: 'communityLounge.chQuotaShort', icon: 'bolt', tone: 'amber', barColor: '#f59e0b' },
    { id: 'account', labelKey: 'communityLounge.chAccount', shortKey: 'communityLounge.chAccountShort', icon: 'key', tone: 'teal', barColor: '#2dd4bf' },
    { id: 'plugin', labelKey: 'communityLounge.chPlugin', shortKey: 'communityLounge.chPluginShort', icon: 'puzzle', tone: 'violet', barColor: '#38bdf8' },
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
      statusTooltip: 'Open elvisc06/antigravity-context-viewer Issues on GitHub',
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
      loadingIndexSub: 'Connecting to elvisc06/antigravity-context-viewer',
      loadingThreadTitle: 'Loading thread #{number}...',
      loadingThreadSub: 'Fetching opening post and latest comments from GitHub',
      errorIndexTitle: 'Unable to reach GitHub right now',
      errorIndexSub: 'Click Retry or open the repository directly in your browser.',
      emptyFilterTitle: 'No matching Issues or PRs',
      emptyFilterSub: 'Try clearing the search query or switching back to All.',
      replyTargetIssue: 'Reply #{number}',
      replyTargetPr: 'Follow PR #{number}',
      composerPlaceholderThread: 'Reply directly to #{number} ({title}), press Enter to send...',
      composerPlaceholderThreadSimple: 'Reply directly to #{number}, press Enter to send...',
      cachedAtBadge: 'Cached at {time}',
      pillRateLimited: 'Rate limited \u00b7 resets in {countdown}',
      pillRateLimitedCached: 'Cached at {time} \u00b7 resets in {countdown}',
      pillNetworkOffline: 'Offline \u00b7 Click to retry',
      pillNetworkOfflineCached: 'Cached at {time} \u00b7 Offline',
      pillAuthExpired: 'Auth expired \u00b7 Read-only fallback',
      pillAuthExpiredCached: 'Cached at {time} \u00b7 Auth expired',
      bannerRateLimited: 'GitHub API rate limit reached \u00b7 Auto-resets in {countdown} (Connect GitHub passwordlessly for 5,000 req/hr)',
      bannerNetworkOfflineCached: 'Network disconnected or local proxy unresponsive \u00b7 Showing local cache',
      bannerNetworkOfflineEmpty: 'Network disconnected or local proxy unresponsive \u00b7 Check network/proxy and retry',
      bannerAuthExpired: 'GitHub credentials expired \u00b7 Reconnect passwordlessly (auto-degraded to read-only browsing)',
      btnConnectGithubHighQuota: 'Connect GitHub',
      btnReconnectGithub: 'Reconnect GitHub',
      rightOfflineRateLimitedTitle: 'GitHub API rate limit reached',
      rightOfflineNetworkTitle: 'Network or local proxy unavailable',
      rightOfflineAuthTitle: 'GitHub credentials expired',
      rightLoadingTitle: 'Syncing community threads from GitHub...',
      rightLoadingSub: 'Waiting for real Issues & Pull Requests to arrive.',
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
      toastBodyTooLong: 'Reply must be 4000 characters or fewer.',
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
      authNeededReact: 'Connect GitHub to add reactions',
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
      reactionsTitle: '{count} GitHub reactions',
      bannerText: 'This space makes it easy to share tips and experiences across all AI tools (not just Antigravity). Feel free to discuss and share feedback here — UI tweaks, new features, or new projects and apps you want built.',
      bannerDismissAria: 'Hide community guide banner',
      bannerToggleTitle: 'Show or hide community guide',
      quickTopicPlaceholder: 'Type a title and press Enter to create a new Issue directly...',
      quickTopicSubmit: 'Create',
      quickTopicExpand: 'Add Details',
      loadMoreThreads: 'Load more ({shown} / {total})',
      fieldIssueBodyOptional: 'Details (optional — leave blank to create with title only, supports Markdown & images/GIFs)',
      fieldIssueBodyPhOptional: 'Optional context, steps, or images/GIFs (Markdown supported; leave blank to create directly)...',
      toastIssueInvalidTitleMin2: 'Topic title must be between 2 and 200 characters.',
      danmakuGuide: 'How to appear in ticker: send a danmaku right here, or open/reply to any Issue or PR below.',
      danmakuPlaceholder: 'Send a live danmaku directly (syncs to #161 general hall)...',
      danmakuSubmit: 'Send Danmaku',
      danmakuSpeedAria: 'Danmaku scroll speed',
      danmakuSentToast: 'Danmaku launched and syncing to #161',
      composerWriteTab: 'Write',
      composerPreviewTab: 'Preview',
      composerPreviewEmpty: 'Nothing to preview yet.',
      composerKeyHint: 'Enter to send · Shift+Enter for newline',
      tbBold: 'Bold',
      tbItalic: 'Italic',
      tbCode: 'Code',
      tbQuote: 'Quote',
      tbList: 'List',
      tbImage: 'Insert Image / GIF',
      insertImgUrlPh: 'Paste image or GIF HTTPS URL...',
      insertImgAltPh: 'Caption (optional)',
      insertImgApply: 'Insert',
      insertImgInvalid: 'Please enter a valid https:// image or GIF URL.',
      pasteImgHint: 'Clipboard image detected. Open GitHub thread to paste-upload, or insert an image URL.',
      pasteImgOpenGh: 'Upload on GitHub',
      uploadPickLocalBtn: 'Choose Local Image',
      uploadPickLocalShort: 'Upload Image',
      uploadUploadingToast: 'Uploading image ({name})...',
      uploadSuccessToast: 'Image uploaded and inserted.',
      uploadAuthNeeded: 'Connect GitHub to upload images directly, or insert an HTTPS image URL.',
      uploadTooLarge: 'Image exceeds the 8 MB size limit.',
      uploadUnsupportedFormat: 'Only PNG, JPEG, GIF, and WebP images are supported.',
      uploadRepoPrivate: 'Your acv-community-assets repo is private. Set it public to display images.',
      uploadFailed: 'Image upload failed: {msg}',
      uploadDropHint: 'Drop image to upload',
      uploadOpenUrlFallback: 'Insert HTTPS URL',
      btnQuoteReply: 'Quote',
      btnCopyCode: 'Copy',
      btnCopiedCode: 'Copied',
      mediaFallbackText: 'Image unavailable directly — click to open original',
      lightboxOpenOriginal: 'Open Original',
      lightboxClose: 'Close (Esc)',
      reactPlusOne: '+1',
      reactHeart: 'Heart',
      reactHooray: 'Hooray',
      reactRocket: 'Rocket',
      reactEyes: 'Eyes',
      reactAddAria: 'Add reaction',
      reactSyncedToast: 'Reaction synced to GitHub',
      reactFailedToast: 'Failed to sync reaction: {msg}',
      noThreadSelectedTitle: 'No topic selected',
      noThreadSelectedSub: 'Click any Issue or PR on the left to read details and reply.'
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
      loadingIndexSub: '\u6b63\u5728\u62c9\u53d6 elvisc06/antigravity-context-viewer \u6700\u65b0\u52a8\u6001',
      loadingThreadTitle: '\u6b63\u5728\u52a0\u8f7d #{number} \u4e3b\u697c\u4e0e\u697c\u5c42\u8bc4\u8bba...',
      loadingThreadSub: '\u6b63\u5728\u4ece GitHub \u540c\u6b65\u6700\u65b0\u5b8c\u6574\u8ba8\u8bba\u4e32',
      errorIndexTitle: '\u6682\u672a\u8fde\u4e0a GitHub\uff0c\u8bf7\u70b9\u51fb\u91cd\u8bd5\u6216\u524d\u5f80\u4ed3\u5e93\u67e5\u770b',
      errorIndexSub: '\u7f51\u7edc\u6ce2\u52a8\u6216\u533f\u540d\u9650\u6d41\u65f6\u53ef\u91cd\u8bd5\uff0c\u6216\u514d\u5bc6\u8fde\u63a5 GitHub \u83b7\u53d6\u9ad8\u914d\u989d\u3002',
      emptyFilterTitle: '\u6682\u65e0\u5339\u914d\u7684\u8bdd\u9898\u6216 PR',
      emptyFilterSub: '\u53ef\u6e05\u7a7a\u641c\u7d22\u8bcd\u6216\u5207\u56de\u300c\u5168\u90e8\u300d\u67e5\u770b\u5168\u4ed3\u5e93\u8ba8\u8bba\u3002',
      replyTargetIssue: '\u56de\u590d #{number}',
      replyTargetPr: '\u8ddf\u8fdb PR #{number}',
      composerPlaceholderThread: '\u76f4\u63a5\u53cc\u5411\u56de\u5e16\u81f3 #{number}\uff08{title}\uff09\uff0c\u56de\u8f66\u53d1\u9001...',
      composerPlaceholderThreadSimple: '\u76f4\u63a5\u53cc\u5411\u56de\u5e16\u81f3 #{number}\uff0c\u56de\u8f66\u53d1\u9001...',
      cachedAtBadge: '\u7f13\u5b58\u4e8e {time}',
      pillRateLimited: '\u914d\u989d\u53d7\u9650 \u00b7 {countdown} \u540e\u91cd\u7f6e',
      pillRateLimitedCached: '\u7f13\u5b58\u4e8e {time} \u00b7 {countdown} \u540e\u91cd\u7f6e',
      pillNetworkOffline: '\u7f51\u7edc\u672a\u8fde\u63a5 \u00b7 \u70b9\u51fb\u91cd\u8bd5',
      pillNetworkOfflineCached: '\u7f13\u5b58\u4e8e {time} \u00b7 \u7f51\u7edc\u79bb\u7ebf',
      pillAuthExpired: '\u51ed\u8bc1\u5df2\u8fc7\u671f \u00b7 \u5df2\u964d\u7ea7\u53ea\u8bfb',
      pillAuthExpiredCached: '\u7f13\u5b58\u4e8e {time} \u00b7 \u51ed\u8bc1\u5df2\u8fc7\u671f',
      bannerRateLimited: 'GitHub \u533f\u540d/\u63a5\u53e3\u914d\u989d\u5df2\u8fbe\u4e0a\u9650 \u00b7 \u5c06\u4e8e {countdown} \u540e\u81ea\u52a8\u91cd\u7f6e\uff08\u514d\u5bc6\u8fde\u63a5 GitHub \u53ef\u4eab 5,000 \u6b21/\u5c0f\u65f6\u9ad8\u914d\u989d\uff09',
      bannerNetworkOfflineCached: '\u7f51\u7edc\u8fde\u63a5\u4e2d\u65ad\u6216\u672c\u5730\u4ee3\u7406\u672a\u54cd\u5e94 \u00b7 \u6b63\u5728\u5c55\u793a\u672c\u5730\u7f13\u5b58',
      bannerNetworkOfflineEmpty: '\u7f51\u7edc\u8fde\u63a5\u4e2d\u65ad\u6216\u672c\u5730\u4ee3\u7406\u672a\u54cd\u5e94 \u00b7 \u8bf7\u68c0\u67e5\u7f51\u7edc\u6216\u4ee3\u7406\u540e\u91cd\u8bd5',
      bannerAuthExpired: 'GitHub \u767b\u5f55\u51ed\u8bc1\u5df2\u8fc7\u671f \u00b7 \u8bf7\u91cd\u65b0\u514d\u5bc6\u8fde\u63a5\uff08\u5df2\u81ea\u52a8\u964d\u7ea7\u53ea\u8bfb\u6d4f\u89c8\uff09',
      btnConnectGithubHighQuota: '\u514d\u5bc6\u8fde\u63a5 GitHub',
      btnReconnectGithub: '\u91cd\u65b0\u514d\u5bc6\u8fde\u63a5',
      rightOfflineRateLimitedTitle: 'GitHub \u63a5\u53e3\u914d\u989d\u5df2\u8fbe\u4e0a\u9650',
      rightOfflineNetworkTitle: '\u7f51\u7edc\u8fde\u63a5\u4e2d\u65ad\u6216\u672c\u5730\u4ee3\u7406\u672a\u54cd\u5e94',
      rightOfflineAuthTitle: 'GitHub \u767b\u5f55\u51ed\u8bc1\u5df2\u8fc7\u671f',
      rightLoadingTitle: '\u6b63\u5728\u4ece GitHub \u540c\u6b65\u793e\u533a\u8bdd\u9898...',
      rightLoadingSub: '\u6b63\u5728\u62c9\u53d6\u771f\u5b9e Issues \u4e0e Pull Requests \u8ba8\u8bba\u4e32\u3002',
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
      toastBodyTooLong: '\u56de\u5e16\u957f\u5ea6\u4e0d\u80fd\u8d85\u8fc7 4000 \u5b57\u3002',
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
      authNeededReact: '\u9700\u8981\u514d\u5bc6\u8fde\u63a5 GitHub \u8d26\u53f7\u624d\u80fd\u6dfb\u52a0\u8868\u60c5\u56de\u5e94',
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
      reactionsTitle: 'GitHub \u539f\u697c\u5c42\u771f\u5b9e\u56de\u5e94\u6570\uff1a{count}',
      bannerText: '\u6b64\u529f\u80fd\u662f\u4e3a\u4e86\u65b9\u4fbf\u5927\u5bb6\u5728\u4f7f\u7528\u8fc7\u7a0b\u4e2d, \u76f4\u63a5\u4e92\u76f8\u4ea4\u6d41\u6240\u6709 AI \u7684\u4f7f\u7528\u5fc3\u5f97 (\u4e0d\u53ea\u662f Antigravity). \u6b22\u8fce\u5728\u8fd9\u91cc\u5feb\u6377\u8ba8\u8bba\u548c\u53cd\u9988, \u65e0\u8bba\u662f\u60f3\u4f18\u5316\u7684\u754c\u9762, \u60f3\u52a0\u7684\u529f\u80fd, \u8fd8\u662f\u5e0c\u671b\u6211\u5f00\u53d1\u4ec0\u4e48\u65b0\u9879\u76ee\u6216\u8f6f\u4ef6, \u90fd\u53ef\u4ee5\u63d0\u51fa\u6765.',
      bannerDismissAria: '\u6536\u8d77\u793e\u533a\u5bfc\u8bed',
      bannerToggleTitle: '\u5c55\u5f00\u6216\u6536\u8d77\u793e\u533a\u8bf4\u660e',
      quickTopicPlaceholder: '\u8f93\u5165\u4e00\u4e2a\u6807\u9898\u56de\u8f66\u5373\u53ef\u76f4\u63a5\u521b\u5efa\u65b0\u8bdd\u9898 (Issue)...',
      quickTopicSubmit: '\u76f4\u63a5\u521b\u5efa',
      quickTopicExpand: '\u5199\u8be6\u60c5/\u8d34\u56fe',
      loadMoreThreads: '\u52a0\u8f7d\u66f4\u591a (\u5df2\u663e\u793a {shown} / {total} \u6761)',
      fieldIssueBodyOptional: '\u8865\u5145\u5185\u5bb9 (\u9009\u586b, \u53ef\u7559\u7a7a\u76f4\u63a5\u4ec5\u51ed\u6807\u9898\u521b\u5efa, \u652f\u6301 Markdown \u4e0e\u56fe\u7247/GIF)',
      fieldIssueBodyPhOptional: '\u9009\u586b\u80cc\u666f\u3001\u6b65\u9aa4\u6216\u56fe\u7247/GIF \u94fe\u63a5 (\u652f\u6301 Markdown, \u53ef\u76f4\u63a5\u7559\u7a7a\u521b\u5efa)...',
      toastIssueInvalidTitleMin2: '\u8bdd\u9898\u6807\u9898\u9700\u4e3a 2 \u5230 200 \u4e2a\u5b57\u7b26.',
      danmakuGuide: '\u5982\u4f55\u4e0a\u5f39\u5e55: \u5728\u6b64\u76f4\u63a5\u53d1\u5c04\u5f39\u5e55, \u6216\u5728\u4e0b\u65b9\u4efb\u610f Issue / PR \u5f00\u5e16\u4e0e\u8ddf\u5e16, \u90fd\u4f1a\u5b9e\u65f6\u6eda\u5165\u5168\u7ad9\u5f39\u5e55',
      danmakuPlaceholder: '\u76f4\u63a5\u53d1\u4e00\u6761\u5f39\u5e55\u4e0a\u5c4f (\u540c\u6b65\u81f3 #161 \u7efc\u5408\u8ba8\u8bba\u5385)...',
      danmakuSubmit: '\u53d1\u5c04\u5f39\u5e55',
      danmakuSpeedAria: '\u5f39\u5e55\u6eda\u52a8\u901f\u5ea6',
      danmakuSentToast: '\u5f39\u5e55\u5df2\u4e0a\u5c4f\u5e76\u540c\u6b65\u81f3 #161',
      composerWriteTab: '\u7f16\u8f91',
      composerPreviewTab: '\u9884\u89c8',
      composerPreviewEmpty: '\u6682\u65e0\u53ef\u9884\u89c8\u5185\u5bb9.',
      composerKeyHint: 'Enter \u53d1\u9001 \u00b7 Shift+Enter \u6362\u884c',
      tbBold: '\u52a0\u7c97',
      tbItalic: '\u659c\u4f53',
      tbCode: '\u4ee3\u7801',
      tbQuote: '\u5f15\u7528',
      tbList: '\u5217\u8868',
      tbImage: '\u63d2\u5165\u56fe\u7247 / GIF',
      insertImgUrlPh: '\u7c98\u8d34\u56fe\u7247\u6216 GIF \u7684 HTTPS \u94fe\u63a5...',
      insertImgAltPh: '\u56fe\u7247\u8bf4\u660e (\u9009\u586b)',
      insertImgApply: '\u63d2\u5165',
      insertImgInvalid: '\u8bf7\u8f93\u5165\u6709\u6548\u7684 https:// \u56fe\u7247\u6216 GIF \u94fe\u63a5.',
      pasteImgHint: '\u68c0\u6d4b\u5230\u526a\u8d34\u677f\u56fe\u7247, \u53ef\u6253\u5f00 GitHub \u539f\u5e16\u76f4\u63a5\u7c98\u8d34\u4e0a\u4f20, \u6216\u63d2\u5165\u56fe\u7247\u94fe\u63a5.',
      pasteImgOpenGh: '\u53bb GitHub \u7c98\u8d34\u4e0a\u4f20',
      uploadPickLocalBtn: '\u9009\u62e9\u672c\u5730\u56fe\u7247\u4e0a\u4f20',
      uploadPickLocalShort: '\u4e0a\u4f20\u56fe\u7247',
      uploadUploadingToast: '\u6b63\u5728\u4e0a\u4f20\u56fe\u7247 ({name})...',
      uploadSuccessToast: '\u56fe\u7247\u4e0a\u4f20\u6210\u529f\uff0c\u5df2\u63d2\u5165\u6b63\u6587',
      uploadAuthNeeded: '\u514d\u5bc6\u8fde\u63a5 GitHub \u540e\u5373\u53ef\u76f4\u63a5\u7c98\u8d34/\u62d6\u653e\u4e0a\u4f20\u56fe\u7247\uff0c\u4e5f\u53ef\u6539\u7528 HTTPS \u5916\u94fe',
      uploadTooLarge: '\u56fe\u7247\u4f53\u79ef\u8d85\u8fc7 8 MB \u9650\u5236',
      uploadUnsupportedFormat: '\u4ec5\u652f\u6301 PNG\u3001JPEG\u3001GIF \u4e0e WebP \u683c\u5f0f\u56fe\u7247',
      uploadRepoPrivate: '\u4f60\u7684 acv-community-assets \u4ed3\u5e93\u4e3a\u79c1\u6709\uff0c\u8bf7\u8bbe\u4e3a\u516c\u5f00\u4ee5\u5c55\u793a\u793e\u533a\u56fe\u7247',
      uploadFailed: '\u56fe\u7247\u4e0a\u4f20\u5931\u8d25\uff1a{msg}',
      uploadDropHint: '\u677e\u5f00\u9f20\u6807\u5373\u53ef\u4e0a\u4f20\u56fe\u7247',
      uploadOpenUrlFallback: '\u6539\u7528\u5916\u94fe\u63d2\u5165',
      btnQuoteReply: '\u5f15\u7528\u56de\u590d',
      btnCopyCode: '\u590d\u5236\u4ee3\u7801',
      btnCopiedCode: '\u5df2\u590d\u5236',
      mediaFallbackText: '\u56fe\u7247\u6682\u4e0d\u53ef\u76f4\u8fde, \u70b9\u51fb\u5728\u6d4f\u89c8\u5668\u67e5\u770b\u539f\u56fe',
      lightboxOpenOriginal: '\u67e5\u770b\u539f\u56fe',
      lightboxClose: '\u5173\u95ed (Esc)',
      reactPlusOne: '\u8d5e\u540c',
      reactHeart: '\u559c\u6b22',
      reactHooray: '\u5e86\u795d',
      reactRocket: '\u706b\u7bad',
      reactEyes: '\u5173\u6ce8',
      reactAddAria: '\u6dfb\u52a0\u8868\u60c5\u56de\u5e94',
      reactSyncedToast: '\u5df2\u540c\u6b65\u8868\u60c5\u56de\u5e94\u81f3 GitHub',
      reactFailedToast: '\u8868\u60c5\u56de\u5e94\u540c\u6b65\u5931\u8d25: {msg}',
      noThreadSelectedTitle: '\u672a\u9009\u4e2d\u8bdd\u9898',
      noThreadSelectedSub: '\u70b9\u51fb\u5de6\u4fa7\u4efb\u610f Issue \u6216 PR \u5361\u7247\u5373\u53ef\u5c55\u5f00\u8be6\u60c5\u4e0e\u56de\u5e16.'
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
      loadingIndexSub: '\u6b63\u5728\u62c9\u53d6 elvisc06/antigravity-context-viewer \u6700\u65b0\u52d5\u614b',
      loadingThreadTitle: '\u6b63\u5728\u8f09\u5165 #{number} \u4e3b\u6a13\u8207\u6a13\u5c64\u8a55\u8ad6...',
      loadingThreadSub: '\u6b63\u5728\u5f9e GitHub \u540c\u6b65\u6700\u65b0\u5b8c\u6574\u8a0e\u8ad6\u4e32',
      errorIndexTitle: '\u66ab\u672a\u9023\u4e0a GitHub\uff0c\u8acb\u9ede\u64ca\u91cd\u8a66\u6216\u524d\u5f80\u5009\u5eab\u67e5\u770b',
      errorIndexSub: '\u7db2\u8def\u6ce2\u52d5\u6216\u533f\u540d\u9650\u6d41\u6642\u53ef\u91cd\u8a66\uff0c\u6216\u514d\u5bc6\u9023\u63a5 GitHub \u7372\u53d6\u9ad8\u914d\u984d\u3002',
      emptyFilterTitle: '\u66ab\u7121\u7b26\u5408\u7684\u8a71\u984c\u6216 PR',
      emptyFilterSub: '\u53ef\u6e05\u7a7a\u641c\u5c0b\u8a5e\u6216\u5207\u56de\u300c\u5168\u90e8\u300d\u67e5\u770b\u5168\u5009\u5eab\u8a0e\u8ad6\u3002',
      replyTargetIssue: '\u56de\u8986 #{number}',
      replyTargetPr: '\u8ddf\u9032 PR #{number}',
      composerPlaceholderThread: '\u76f4\u63a5\u96d9\u5411\u56de\u5e16\u81f3 #{number}\uff08{title}\uff09\uff0cEnter \u50b3\u9001...',
      composerPlaceholderThreadSimple: '\u76f4\u63a5\u96d9\u5411\u56de\u5e16\u81f3 #{number}\uff0cEnter \u50b3\u9001...',
      cachedAtBadge: '\u5feb\u53d6\u65bc {time}',
      pillRateLimited: '\u914d\u984d\u53d7\u9650 \u00b7 {countdown} \u5f8c\u91cd\u7f6e',
      pillRateLimitedCached: '\u5feb\u53d6\u65bc {time} \u00b7 {countdown} \u5f8c\u91cd\u7f6e',
      pillNetworkOffline: '\u7db2\u8def\u672a\u9023\u7dda \u00b7 \u9ede\u64ca\u91cd\u8a66',
      pillNetworkOfflineCached: '\u5feb\u53d6\u65bc {time} \u00b7 \u7db2\u8def\u96e2\u7dda',
      pillAuthExpired: '\u6191\u8b49\u5df2\u904e\u671f \u00b7 \u5df2\u964d\u7d1a\u552f\u8b80',
      pillAuthExpiredCached: '\u5feb\u53d6\u65bc {time} \u00b7 \u6191\u8b49\u5df2\u904e\u671f',
      bannerRateLimited: 'GitHub \u533f\u540d/\u4ecb\u9762\u914d\u984d\u5df2\u9054\u4e0a\u9650 \u00b7 \u5c07\u65bc {countdown} \u5f8c\u81ea\u52d5\u91cd\u7f6e\uff08\u514d\u5bc6\u9023\u63a5 GitHub \u53ef\u4eab 5,000 \u6b21/\u5c0f\u6642\u9ad8\u914d\u984d\uff09',
      bannerNetworkOfflineCached: '\u7db2\u8def\u9023\u7dda\u4e2d\u65b7\u6216\u672c\u6a5f\u4ee3\u7406\u672a\u56de\u61c9 \u00b7 \u6b63\u5728\u5c55\u793a\u672c\u6a5f\u5feb\u53d6',
      bannerNetworkOfflineEmpty: '\u7db2\u8def\u9023\u7dda\u4e2d\u65b7\u6216\u672c\u6a5f\u4ee3\u7406\u672a\u56de\u61c9 \u00b7 \u8acb\u6aa2\u67e5\u7db2\u8def\u6216\u4ee3\u7406\u5f8c\u91cd\u8a66',
      bannerAuthExpired: 'GitHub \u767b\u5165\u6191\u8b49\u5df2\u904e\u671f \u00b7 \u8acb\u91cd\u65b0\u514d\u5bc6\u9023\u63a5\uff08\u5df2\u81ea\u52d5\u964d\u7d1a\u552f\u8b80\u700f\u89bd\uff09',
      btnConnectGithubHighQuota: '\u514d\u5bc6\u9023\u63a5 GitHub',
      btnReconnectGithub: '\u91cd\u65b0\u514d\u5bc6\u9023\u63a5',
      rightOfflineRateLimitedTitle: 'GitHub \u4ecb\u9762\u914d\u984d\u5df2\u9054\u4e0a\u9650',
      rightOfflineNetworkTitle: '\u7db2\u8def\u9023\u7dda\u4e2d\u65b7\u6216\u672c\u6a5f\u4ee3\u7406\u672a\u56de\u61c9',
      rightOfflineAuthTitle: 'GitHub \u767b\u5165\u6191\u8b49\u5df2\u904e\u671f',
      rightLoadingTitle: '\u6b63\u5728\u5f9e GitHub \u540c\u6b65\u793e\u7fa4\u8a71\u984c...',
      rightLoadingSub: '\u6b63\u5728\u62c9\u53d6\u771f\u5be6 Issues \u8207 Pull Requests \u8a0e\u8ad6\u4e32\u3002',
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
      toastBodyTooLong: '\u56de\u5e16\u9577\u5ea6\u4e0d\u80fd\u8d85\u904e 4000 \u5b57\u3002',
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
      authNeededReact: '\u9700\u8981\u514d\u5bc6\u9023\u63a5 GitHub \u5e33\u865f\u624d\u80fd\u65b0\u589e\u8868\u60c5\u56de\u61c9',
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
      reactionsTitle: 'GitHub \u539f\u6a13\u5c64\u771f\u5be6\u56de\u61c9\u6578\uff1a{count}',
      bannerText: '\u6b64\u529f\u80fd\u662f\u70ba\u4e86\u65b9\u4fbf\u5927\u5bb6\u5728\u4f7f\u7528\u904e\u7a0b\u4e2d, \u76f4\u63a5\u4e92\u76f8\u4ea4\u6d41\u6240\u6709 AI \u7684\u4f7f\u7528\u5fc3\u5f97 (\u4e0d\u53ea\u662f Antigravity). \u6b61\u8fce\u5728\u9019\u88e1\u5feb\u6377\u8a0e\u8ad6\u8207\u56de\u994b, \u7121\u8ad6\u662f\u60f3\u512a\u5316\u7684\u4ecb\u9762, \u60f3\u52a0\u7684\u529f\u80fd, \u9084\u662f\u5e0c\u671b\u6211\u958b\u767c\u4ec0\u9ebc\u65b0\u5c08\u6848\u6216\u8edf\u9ad4, \u90fd\u53ef\u4ee5\u63d0\u51fa\u4f86.',
      bannerDismissAria: '\u6536\u8d77\u793e\u7fa4\u5c0e\u8a9e',
      bannerToggleTitle: '\u5c55\u958b\u6216\u6536\u8d77\u793e\u7fa4\u8aaa\u660e',
      quickTopicPlaceholder: '\u8f38\u5165\u4e00\u500b\u6a19\u984c\u6309 Enter \u5373\u53ef\u76f4\u63a5\u5efa\u7acb\u65b0\u8a71\u984c (Issue)...',
      quickTopicSubmit: '\u76f4\u63a5\u5efa\u7acb',
      quickTopicExpand: '\u5beb\u8a73\u60c5/\u8cbc\u5716',
      loadMoreThreads: '\u8f09\u5165\u66f4\u591a (\u5df2\u986f\u793a {shown} / {total} \u5247)',
      fieldIssueBodyOptional: '\u88dc\u5145\u5167\u5bb9 (\u9078\u586b, \u53ef\u7559\u7a7a\u76f4\u63a5\u50c5\u6191\u6a19\u984c\u5efa\u7acb, \u652f\u63f4 Markdown \u8207\u5716\u7247/GIF)',
      fieldIssueBodyPhOptional: '\u9078\u586b\u80cc\u666f\u3001\u6b65\u9a5f\u6216\u5716\u7247/GIF \u9023\u7d50 (\u652f\u63f4 Markdown, \u53ef\u76f4\u63a5\u7559\u7a7a\u5efa\u7acb)...',
      toastIssueInvalidTitleMin2: '\u8a71\u984c\u6a19\u984c\u9700\u70ba 2 \u5230 200 \u500b\u5b57\u5143.',
      danmakuGuide: '\u5982\u4f55\u4e0a\u5f48\u5e55: \u5728\u6b64\u76f4\u63a5\u767c\u5c04\u5f48\u5e55, \u6216\u5728\u4e0b\u65b9\u4efb\u610f Issue / PR \u958b\u5e16\u8207\u8ddf\u5e16, \u90fd\u6703\u5373\u6642\u6efe\u5165\u5168\u7ad9\u5f48\u5e55',
      danmakuPlaceholder: '\u76f4\u63a5\u767c\u4e00\u5247\u5f48\u5e55\u4e0a\u5c4f (\u540c\u6b65\u81f3 #161 \u7d9c\u5408\u8a0e\u8ad6\u5ef3)...',
      danmakuSubmit: '\u767c\u5c04\u5f48\u5e55',
      danmakuSpeedAria: '\u5f48\u5e55\u6efe\u52d5\u901f\u5ea6',
      danmakuSentToast: '\u5f48\u5e55\u5df2\u4e0a\u5c4f\u4e26\u540c\u6b65\u81f3 #161',
      composerWriteTab: '\u7de8\u8f2f',
      composerPreviewTab: '\u9810\u89bd',
      composerPreviewEmpty: '\u66ab\u7121\u53ef\u9810\u89bd\u5167\u5bb9.',
      composerKeyHint: 'Enter \u50b3\u9001 \u00b7 Shift+Enter \u63db\u884c',
      tbBold: '\u7c97\u9ad4',
      tbItalic: '\u659c\u9ad4',
      tbCode: '\u7a0b\u5f0f\u78bc',
      tbQuote: '\u5f15\u7528',
      tbList: '\u6e05\u55ae',
      tbImage: '\u63d2\u5165\u5716\u7247 / GIF',
      insertImgUrlPh: '\u8cbc\u4e0a\u5716\u7247\u6216 GIF \u7684 HTTPS \u9023\u7d50...',
      insertImgAltPh: '\u5716\u7247\u8aaa\u660e (\u9078\u586b)',
      insertImgApply: '\u63d2\u5165',
      insertImgInvalid: '\u8acb\u8f38\u5165\u6709\u6548\u7684 https:// \u5716\u7247\u6216 GIF \u9023\u7d50.',
      pasteImgHint: '\u5075\u6e2c\u5230\u526a\u8cbc\u7c3f\u5716\u7247, \u53ef\u958b\u555f GitHub \u539f\u5e16\u76f4\u63a5\u8cbc\u4e0a\u4e0a\u50b3, \u6216\u63d2\u5165\u5716\u7247\u9023\u7d50.',
      pasteImgOpenGh: '\u53bb GitHub \u8cbc\u4e0a\u4e0a\u50b3',
      uploadPickLocalBtn: '\u9078\u64c7\u672c\u6a5f\u5716\u7247\u4e0a\u50b3',
      uploadPickLocalShort: '\u4e0a\u50b3\u5716\u7247',
      uploadUploadingToast: '\u6b63\u5728\u4e0a\u50b3\u5716\u7247 ({name})...',
      uploadSuccessToast: '\u5716\u7247\u4e0a\u50b3\u6210\u529f\uff0c\u5df2\u63d2\u5165\u6b63\u6587',
      uploadAuthNeeded: '\u514d\u5bc6\u9023\u63a5 GitHub \u5f8c\u5373\u53ef\u76f4\u63a5\u8cbc\u4e0a/\u62d6\u653e\u4e0a\u50b3\u5716\u7247\uff0c\u4e5f\u53ef\u6539\u7528 HTTPS \u5916\u9023',
      uploadTooLarge: '\u5716\u7247\u9ad4\u7a4d\u8d85\u904e 8 MB \u9650\u5236',
      uploadUnsupportedFormat: '\u50c5\u652f\u63f4 PNG\u3001JPEG\u3001GIF \u8207 WebP \u683c\u5f0f\u5716\u7247',
      uploadRepoPrivate: '\u4f60\u7684 acv-community-assets \u5009\u5eab\u70ba\u79c1\u6709\uff0c\u8acb\u8a2d\u70ba\u516c\u958b\u4ee5\u5c55\u793a\u793e\u7fa4\u5716\u7247',
      uploadFailed: '\u5716\u7247\u4e0a\u50b3\u5931\u6557\uff1a{msg}',
      uploadDropHint: '\u653e\u958b\u6ed1\u9f20\u5373\u53ef\u4e0a\u50b3\u5716\u7247',
      uploadOpenUrlFallback: '\u6539\u7528\u5916\u9023\u63d2\u5165',
      btnQuoteReply: '\u5f15\u7528\u56de\u8986',
      btnCopyCode: '\u8907\u88fd\u7a0b\u5f0f\u78bc',
      btnCopiedCode: '\u5df2\u8907\u88fd',
      mediaFallbackText: '\u5716\u7247\u66ab\u7121\u6cd5\u76f4\u9023, \u9ede\u64ca\u5728\u700f\u89bd\u5668\u67e5\u770b\u539f\u5716',
      lightboxOpenOriginal: '\u67e5\u770b\u539f\u5716',
      lightboxClose: '\u95dc\u9589 (Esc)',
      reactPlusOne: '\u8d0a\u540c',
      reactHeart: '\u559c\u6b61',
      reactHooray: '\u6176\u795d',
      reactRocket: '\u706b\u7bad',
      reactEyes: '\u95dc\u6ce8',
      reactAddAria: '\u65b0\u589e\u8868\u60c5\u56de\u61c9',
      reactSyncedToast: '\u5df2\u540c\u6b65\u8868\u60c5\u56de\u61c9\u81f3 GitHub',
      reactFailedToast: '\u8868\u60c5\u56de\u61c9\u540c\u6b65\u5931\u6557: {msg}',
      noThreadSelectedTitle: '\u672a\u9078\u53d6\u8a71\u984c',
      noThreadSelectedSub: '\u9ede\u64ca\u5de6\u5074\u4efb\u610f Issue \u6216 PR \u5361\u7247\u5373\u53ef\u5c55\u958b\u8a73\u60c5\u8207\u56de\u5e16.'
    })
  });

  const EXTRA_UX_I18N_21 = Object.freeze({
    en: Object.freeze({
      jumpToBottom: 'Jump to bottom',
      jumpToBottomTitle: 'Jump to the latest reply at the bottom',
      collapseTopicList: 'Collapse topic list',
      expandTopicList: 'Expand topic list',
      topicsShort: 'Topics'
    }),
    'zh-cn': Object.freeze({
      jumpToBottom: '\u56de\u5230\u5e95\u90e8',
      jumpToBottomTitle: '\u4e00\u952e\u56de\u5230\u5e95\u90e8\u6700\u65b0\u697c\u5c42',
      collapseTopicList: '\u6536\u8d77\u8bdd\u9898\u5217\u8868',
      expandTopicList: '\u5c55\u5f00\u8bdd\u9898\u5217\u8868',
      topicsShort: '\u8bdd\u9898\u5e7f\u573a'
    }),
    'zh-tw': Object.freeze({
      jumpToBottom: '\u56de\u5230\u5e95\u90e8',
      jumpToBottomTitle: '\u4e00\u9375\u56de\u5230\u5e95\u90e8\u6700\u65b0\u6a13\u5c64',
      collapseTopicList: '\u6536\u8d77\u8a71\u984c\u5217\u8868',
      expandTopicList: '\u5c55\u958b\u8a71\u984c\u5217\u8868',
      topicsShort: '\u8a71\u984c\u5ee3\u5834'
    }),
    ja: Object.freeze({
      jumpToBottom: '\u6700\u4e0b\u90e8\u3078\u79fb\u52d5',
      jumpToBottomTitle: '\u4e00\u756a\u4e0b\u306e\u6700\u65b0\u8fd4\u4fe1\u3078\u79fb\u52d5',
      collapseTopicList: '\u30c8\u30d4\u30c3\u30af\u4e00\u89a7\u3092\u6298\u308a\u305f\u305f\u3080',
      expandTopicList: '\u30c8\u30d4\u30c3\u30af\u4e00\u89a7\u3092\u5c55\u958b',
      topicsShort: '\u30c8\u30d4\u30c3\u30af\u5e83\u5834'
    }),
    ko: Object.freeze({
      jumpToBottom: '\ub9e8 \uc544\ub798\ub85c \uc774\ub3d9',
      jumpToBottomTitle: '\ub9e8 \uc544\ub798 \ucd5c\uc2e0 \ub313\uae00\ub85c \uc774\ub3d9',
      collapseTopicList: '\ud1a0\ud53d \ubaa9\ub85d \uc811\uae30',
      expandTopicList: '\ud1a0\ud53d \ubaa9\ub85d \ud3bc\uce58\uae30',
      topicsShort: '\ud1a0\ud53d \uad11\uc7a5'
    }),
    es: Object.freeze({
      jumpToBottom: 'Ir al final',
      jumpToBottomTitle: 'Saltar a la \u00faltima respuesta abajo',
      collapseTopicList: 'Ocultar lista de temas',
      expandTopicList: 'Mostrar lista de temas',
      topicsShort: 'Temas'
    }),
    fr: Object.freeze({
      jumpToBottom: 'Aller en bas',
      jumpToBottomTitle: 'Aller \u00e0 la derni\u00e8re r\u00e9ponse en bas',
      collapseTopicList: 'R\u00e9duire la liste des sujets',
      expandTopicList: 'D\u00e9velopper la liste des sujets',
      topicsShort: 'Sujets'
    }),
    de: Object.freeze({
      jumpToBottom: 'Nach unten',
      jumpToBottomTitle: 'Zur neuesten Antwort ganz unten springen',
      collapseTopicList: 'Themenliste einklappen',
      expandTopicList: 'Themenliste ausklappen',
      topicsShort: 'Themen'
    }),
    'pt-br': Object.freeze({
      jumpToBottom: 'Ir para o fim',
      jumpToBottomTitle: 'Ir para a resposta mais recente no final',
      collapseTopicList: 'Recolher lista de t\u00f3picos',
      expandTopicList: 'Expandir lista de t\u00f3picos',
      topicsShort: 'T\u00f3picos'
    }),
    it: Object.freeze({
      jumpToBottom: 'Vai in fondo',
      jumpToBottomTitle: "Vai all'ultima risposta in fondo",
      collapseTopicList: 'Comprimi elenco argomenti',
      expandTopicList: 'Espandi elenco argomenti',
      topicsShort: 'Argomenti'
    }),
    ru: Object.freeze({
      jumpToBottom: '\u0412 \u0441\u0430\u043c\u044b\u0439 \u043d\u0438\u0437',
      jumpToBottomTitle: '\u041f\u0435\u0440\u0435\u0439\u0442\u0438 \u043a \u043f\u043e\u0441\u043b\u0435\u0434\u043d\u0435\u043c\u0443 \u043e\u0442\u0432\u0435\u0442\u0443 \u0432\u043d\u0438\u0437\u0443',
      collapseTopicList: '\u0421\u0432\u0435\u0440\u043d\u0443\u0442\u044c \u0441\u043f\u0438\u0441\u043e\u043a \u0442\u0435\u043c',
      expandTopicList: '\u0420\u0430\u0437\u0432\u0435\u0440\u043d\u0443\u0442\u044c \u0441\u043f\u0438\u0441\u043e\u043a \u0442\u0435\u043c',
      topicsShort: '\u0422\u0435\u043c\u044b'
    }),
    uk: Object.freeze({
      jumpToBottom: '\u0414\u043e\u043d\u0438\u0437\u0443',
      jumpToBottomTitle: '\u041f\u0435\u0440\u0435\u0439\u0442\u0438 \u0434\u043e \u043e\u0441\u0442\u0430\u043d\u043d\u044c\u043e\u0457 \u0432\u0456\u0434\u043f\u043e\u0432\u0456\u0434\u0456 \u0432\u043d\u0438\u0437\u0443',
      collapseTopicList: '\u0417\u0433\u043e\u0440\u043d\u0443\u0442\u0438 \u0441\u043f\u0438\u0441\u043e\u043a \u0442\u0435\u043c',
      expandTopicList: '\u0420\u043e\u0437\u0433\u043e\u0440\u043d\u0443\u0442\u0438 \u0441\u043f\u0438\u0441\u043e\u043a \u0442\u0435\u043c',
      topicsShort: '\u0422\u0435\u043c\u0438'
    }),
    ar: Object.freeze({
      jumpToBottom: '\u0627\u0644\u0627\u0646\u062a\u0642\u0627\u0644 \u0644\u0644\u0623\u0633\u0641\u0644',
      jumpToBottomTitle: '\u0627\u0644\u0627\u0646\u062a\u0642\u0627\u0644 \u0625\u0644\u0649 \u0623\u062d\u062f\u062b \u0631\u062f \u0641\u064a \u0627\u0644\u0623\u0633\u0641\u0644',
      collapseTopicList: '\u0637\u064a \u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u0645\u0648\u0627\u0636\u064a\u0639',
      expandTopicList: '\u062a\u0648\u0633\u064a\u0639 \u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u0645\u0648\u0627\u0636\u064a\u0639',
      topicsShort: '\u0627\u0644\u0645\u0648\u0627\u0636\u064a\u0639'
    }),
    hi: Object.freeze({
      jumpToBottom: '\u0928\u0940\u091a\u0947 \u091c\u093e\u090f\u0902',
      jumpToBottomTitle: '\u0938\u092c\u0938\u0947 \u0928\u0940\u091a\u0947 \u0928\u0935\u0940\u0928\u0924\u092e \u0909\u0924\u094d\u0924\u0930 \u092a\u0930 \u091c\u093e\u090f\u0902',
      collapseTopicList: '\u0935\u093f\u0937\u092f \u0938\u0942\u091a\u0940 \u091b\u093f\u092a\u093e\u090f\u0902',
      expandTopicList: '\u0935\u093f\u0937\u092f \u0938\u0942\u091a\u0940 \u0926\u093f\u0916\u093e\u090f\u0902',
      topicsShort: '\u0935\u093f\u0937\u092f'
    }),
    id: Object.freeze({
      jumpToBottom: 'Ke paling bawah',
      jumpToBottomTitle: 'Lompat ke balasan terbaru di paling bawah',
      collapseTopicList: 'Ciutkan daftar topik',
      expandTopicList: 'Bentangkan daftar topik',
      topicsShort: 'Topik'
    }),
    vi: Object.freeze({
      jumpToBottom: 'Xu\u1ed1ng cu\u1ed1i',
      jumpToBottomTitle: 'Chuy\u1ec3n nhanh xu\u1ed1ng ph\u1ea3n h\u1ed3i m\u1edbi nh\u1ea5t \u1edf cu\u1ed1i',
      collapseTopicList: 'Thu g\u1ecdn danh s\u00e1ch ch\u1ee7 \u0111\u1ec1',
      expandTopicList: 'M\u1edf r\u1ed9ng danh s\u00e1ch ch\u1ee7 \u0111\u1ec1',
      topicsShort: 'Ch\u1ee7 \u0111\u1ec1'
    }),
    th: Object.freeze({
      jumpToBottom: '\u0e44\u0e1b\u0e25\u0e48\u0e32\u0e07\u0e2a\u0e38\u0e14',
      jumpToBottomTitle: '\u0e02\u0e49\u0e32\u0e21\u0e44\u0e1b\u0e22\u0e31\u0e07\u0e04\u0e33\u0e15\u0e2d\u0e1a\u0e25\u0e48\u0e32\u0e2a\u0e38\u0e14\u0e17\u0e35\u0e48\u0e14\u0e49\u0e32\u0e19\u0e25\u0e48\u0e32\u0e07\u0e2a\u0e38\u0e14',
      collapseTopicList: '\u0e22\u0e38\u0e1a\u0e23\u0e32\u0e22\u0e01\u0e32\u0e23\u0e2b\u0e31\u0e27\u0e02\u0e49\u0e2d',
      expandTopicList: '\u0e02\u0e22\u0e32\u0e22\u0e23\u0e32\u0e22\u0e01\u0e32\u0e23\u0e2b\u0e31\u0e27\u0e02\u0e49\u0e2d',
      topicsShort: '\u0e2b\u0e31\u0e27\u0e02\u0e49\u0e2d'
    }),
    tr: Object.freeze({
      jumpToBottom: 'En alta git',
      jumpToBottomTitle: 'En alttaki en son yan\u0131ta atla',
      collapseTopicList: 'Konu listesini daralt',
      expandTopicList: 'Konu listesini geni\u015flet',
      topicsShort: 'Konular'
    }),
    nl: Object.freeze({
      jumpToBottom: 'Naar beneden',
      jumpToBottomTitle: 'Spring naar het nieuwste antwoord onderaan',
      collapseTopicList: 'Onderwerpenlijst inklappen',
      expandTopicList: 'Onderwerpenlijst uitklappen',
      topicsShort: 'Onderwerpen'
    }),
    pl: Object.freeze({
      jumpToBottom: 'Na sam d\u00f3\u0142',
      jumpToBottomTitle: 'Przejd\u017a do najnowszej odpowiedzi na dole',
      collapseTopicList: 'Zwi\u0144 list\u0119 temat\u00f3w',
      expandTopicList: 'Rozwi\u0144 list\u0119 temat\u00f3w',
      topicsShort: 'Tematy'
    }),
    'nb-no': Object.freeze({
      jumpToBottom: 'Hopp til bunnen',
      jumpToBottomTitle: 'Hopp til det nyeste svaret nederst',
      collapseTopicList: 'Skjul emneliste',
      expandTopicList: 'Vis emneliste',
      topicsShort: 'Emner'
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
    'communityLounge.resizeAria': 'Drag to resize floating card',
    'communityLounge.composerResizeAria': 'Drag to resize editor height (double-click to reset)',
    'communityLounge.composerExpandAria': 'Expand editor height',
    'communityLounge.composerRestoreAria': 'Restore default editor height',
    'communityLounge.jumpToBottom': 'Jump to bottom',
    'communityLounge.jumpToBottomTitle': 'Jump to the latest reply at the bottom',
    'communityLounge.collapseTopicList': 'Collapse topic list',
    'communityLounge.expandTopicList': 'Expand topic list',
    'communityLounge.topicsShort': 'Topics'
  });

  function formatParams(str, params) {
    if (!params || typeof params !== 'object') return String(str || '');
    return String(str || '').replace(/\{(\w+)\}/g, (_, k) => (
      params[k] !== undefined && params[k] !== null ? String(params[k]) : `{${k}}`
    ));
  }

  function formatCountdownMmSs(remainingSec) {
    const safeSec = Math.max(0, Math.ceil(Number(remainingSec) || 0));
    const mins = Math.floor(safeSec / 60);
    const secs = safeSec % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }

  function formatCachedAtClock(cachedAtMs) {
    const ms = Number(cachedAtMs);
    if (!Number.isFinite(ms) || ms <= 0) return '';
    const d = new Date(ms);
    if (!Number.isFinite(d.getTime())) return '';
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  }

  function formatComposerPlaceholder(number, rawTitle, exFn, maxTitleLen = 32) {
    const num = Math.max(1, Number(number) || ISSUE_NUMBER);
    const cleanTitle = String(rawTitle || '').replace(/\s+/g, ' ').trim();
    const low = cleanTitle.toLowerCase();
    const isDuplicate = !cleanTitle
      || low === `#${num}`
      || low === `issue #${num}`
      || low === `pr #${num}`
      || low === `pull #${num}`;
    if (isDuplicate) {
      return typeof exFn === 'function'
        ? exFn('composerPlaceholderThreadSimple', { number: num })
        : `\u76f4\u63a5\u53cc\u5411\u56de\u5e16\u81f3 #${num}\uff0c\u56de\u8f66\u53d1\u9001...`;
    }
    const truncated = cleanTitle.length > maxTitleLen ? cleanTitle.slice(0, maxTitleLen) : cleanTitle;
    return typeof exFn === 'function'
      ? exFn('composerPlaceholderThread', { number: num, title: truncated })
      : `\u76f4\u63a5\u53cc\u5411\u56de\u5e16\u81f3 #${num}\uff08${truncated}\uff09\uff0c\u56de\u8f66\u53d1\u9001...`;
  }

  function parseFrontendRateLimitHeaders(headers, nowMs = Date.now()) {
    const readH = (name) => {
      if (!headers) return '';
      if (typeof headers.get === 'function') return String(headers.get(name) || '');
      for (const [k, v] of Object.entries(headers)) {
        if (String(k).toLowerCase() === name.toLowerCase()) return String(v || '');
      }
      return '';
    };
    const limRaw = readH('x-ratelimit-limit').trim();
    const remRaw = readH('x-ratelimit-remaining').trim();
    const rstRaw = readH('x-ratelimit-reset').trim();
    const retryRaw = readH('retry-after').trim();

    const limit = limRaw !== '' && Number.isFinite(Number(limRaw)) ? Math.floor(Number(limRaw)) : null;
    const remaining = remRaw !== '' && Number.isFinite(Number(remRaw)) ? Math.floor(Number(remRaw)) : null;
    let retryAfterSec = null;
    if (retryRaw !== '') {
      const n = Number(retryRaw);
      if (Number.isFinite(n) && n >= 0) retryAfterSec = Math.ceil(n);
      else {
        const dt = Date.parse(retryRaw);
        if (Number.isFinite(dt)) retryAfterSec = Math.max(0, Math.ceil((dt - nowMs) / 1000));
      }
    }
    let resetEpochSec = rstRaw !== '' && Number.isFinite(Number(rstRaw)) && Number(rstRaw) > 0 ? Math.floor(Number(rstRaw)) : null;
    if (resetEpochSec === null && retryAfterSec !== null) {
      resetEpochSec = Math.ceil(nowMs / 1000) + retryAfterSec;
    }
    return {
      limit,
      remaining,
      resetEpochSec,
      resetAtIso: resetEpochSec ? new Date(resetEpochSec * 1000).toISOString() : null,
      retryAfterSec
    };
  }

  function inferErrorCategoryFromResponse(res) {
    if (!res || typeof res !== 'object') return 'network_offline';
    if (res.errorCategory === 'rate_limited' || res.errorCategory === 'auth_expired' || res.errorCategory === 'network_offline') {
      return res.errorCategory;
    }
    if (res.authExpired === true) return 'auth_expired';
    if (res.ok) return null;
    const status = Number(res.status || 0);
    const rl = res.rateLimit || null;
    const msg = `${res.reason || ''} ${res.message || ''}`.toLowerCase();
    if (status === 401 || /auth_failed|bad credentials|token revoked|token expired/i.test(msg)) {
      return 'auth_expired';
    }
    if (
      status === 429
      || (status === 403 && (
        rl?.remaining === 0
        || (rl?.retryAfterSec !== null && rl?.retryAfterSec !== undefined)
        || /rate[\s_-]*limit|abuse/i.test(msg)
      ))
      || /rate_limited/i.test(String(res.reason || ''))
    ) {
      return 'rate_limited';
    }
    if (status === 0 || (status >= 500 && status <= 599) || /network|timeout|econn|enotfound|proxy|offline/i.test(msg)) {
      return 'network_offline';
    }
    return 'network_offline';
  }

  function computeAutoSyncBackoffDelayMs({
    errorCategory = null,
    rateLimit = null,
    retryAttempt = 0,
    nowMs = Date.now(),
    randomFn = Math.random
  } = {}) {
    const rand = typeof randomFn === 'function' ? Number(randomFn()) : Math.random();
    const safeRand = Number.isFinite(rand) ? Math.max(0, Math.min(1, rand)) : 0.5;
    const jitterFactor = 0.9 + safeRand * 0.2;

    if (!errorCategory && (!retryAttempt || retryAttempt <= 0)) {
      return AUTO_SYNC_INTERVAL_MS;
    }
    if (errorCategory === 'rate_limited') {
      const resetSec = Number(rateLimit?.resetEpochSec);
      if (Number.isFinite(resetSec) && resetSec > 0) {
        const waitMs = (resetSec * 1000) - nowMs + 1500;
        if (waitMs > 0) {
          return Math.min(60 * 60 * 1000, Math.max(5000, Math.round(waitMs)));
        }
      }
      const retrySec = Number(rateLimit?.retryAfterSec);
      if (Number.isFinite(retrySec) && retrySec > 0) {
        return Math.min(60 * 60 * 1000, Math.max(5000, Math.round(retrySec * 1000 + 1000)));
      }
    }
    const idx = Math.max(0, Math.min(AUTO_SYNC_BACKOFF_STEPS_MS.length - 1, Math.max(1, Number(retryAttempt) || 1) - 1));
    const baseMs = AUTO_SYNC_BACKOFF_STEPS_MS[idx];
    return Math.round(baseMs * jitterFactor);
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

  function resolveUxLocaleKey21(rawLang) {
    const low = String(rawLang || '').trim().toLowerCase().replace(/_/g, '-');
    if (Object.prototype.hasOwnProperty.call(EXTRA_UX_I18N_21, low)) return low;
    if (low.startsWith('zh-tw') || low.startsWith('zh-hk') || low.startsWith('zh-mo') || low.startsWith('zh-hant')) {
      return 'zh-tw';
    }
    if (low.startsWith('zh')) return 'zh-cn';
    if (low.startsWith('pt')) return 'pt-br';
    if (low.startsWith('nb') || low.startsWith('no')) return 'nb-no';
    const base = low.split('-')[0];
    if (Object.prototype.hasOwnProperty.call(EXTRA_UX_I18N_21, base)) return base;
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

  function sanitizeMarkdownSource(input, maxLen = 16000) {
    let text = String(input == null ? '' : input);
    text = text.replace(/<!--[\s\S]*?-->/g, '');
    text = text.replace(/<\s*(script|style|iframe|object|embed|svg|math|form|input|button|textarea|select)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '');
    text = text.replace(/<br\s*\/?>/gi, '\n');
    text = text.replace(/<img\b([^>]*)>/gi, (_, attrs) => {
      const srcMatch = String(attrs || '').match(/\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
      const rawSrc = (srcMatch && (srcMatch[1] || srcMatch[2] || srcMatch[3]) || '').trim();
      if (!SAFE_MEDIA_URL_RE.test(rawSrc)) return '';
      const altMatch = String(attrs || '').match(/\balt\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
      const rawAlt = String((altMatch && (altMatch[1] ?? altMatch[2])) || '').replace(/[\r\n"<>]/g, ' ').trim().slice(0, 120);
      const wMatch = String(attrs || '').match(/\bwidth\s*=\s*(?:"(\d{1,4})"|'(\d{1,4})'|(\d{1,4}))/i);
      const rawW = wMatch ? Number(wMatch[1] || wMatch[2] || wMatch[3]) : 0;
      const wAttr = rawW >= 24 && rawW <= 1600 ? ` width="${rawW}"` : '';
      return `<img src="${rawSrc}" alt="${rawAlt}"${wAttr}>`;
    });
    text = text.replace(/<(?!img\s+src=")(?:\/?[a-zA-Z!][^>]*)>/g, '');
    text = text.replace(/\b(?:javascript|vbscript|data)\s*:/gi, '');
    text = text.replace(/\bon[a-z]+\s*=/gi, '');
    text = text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
    text = text.replace(/\r\n?/g, '\n');
    text = text.replace(/\n{4,}/g, '\n\n\n').trim();
    if (text.length > maxLen) {
      text = `${text.slice(0, Math.max(1, maxLen - 3)).trimEnd()}...`;
    }
    return text;
  }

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

  function normalizeReactionsMap(raw) {
    const r = raw && typeof raw === 'object' ? (raw.reactions && typeof raw.reactions === 'object' ? raw.reactions : raw) : {};
    return {
      '+1': Math.max(0, Number(r['+1'] ?? r.plusOne ?? 0) || 0),
      heart: Math.max(0, Number(r.heart || 0) || 0),
      hooray: Math.max(0, Number(r.hooray || 0) || 0),
      rocket: Math.max(0, Number(r.rocket || 0) || 0),
      eyes: Math.max(0, Number(r.eyes || 0) || 0)
    };
  }

  function sumReactionsMap(map) {
    if (!map || typeof map !== 'object') return 0;
    return REACTION_DEFS.reduce((acc, d) => acc + Math.max(0, Number(map[d.id] || 0) || 0), 0);
  }

  function isSafeMediaUrl(rawUrl) {
    const s = String(rawUrl || '').trim();
    return Boolean(s && SAFE_MEDIA_URL_RE.test(s));
  }

  function isBareMediaUrl(rawUrl) {
    const s = String(rawUrl || '').trim();
    return Boolean(s && BARE_MEDIA_URL_RE.test(s));
  }

  function parseCleanImgTag(rawTag) {
    const s = String(rawTag || '');
    const srcM = s.match(/\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
    const src = (srcM && (srcM[1] || srcM[2] || srcM[3]) || '').trim();
    if (!isSafeMediaUrl(src)) return null;
    const altM = s.match(/\balt\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    const alt = String((altM && (altM[1] ?? altM[2])) || '').trim().slice(0, 140);
    const wM = s.match(/\bwidth\s*=\s*(?:"(\d{1,4})"|'(\d{1,4})'|(\d{1,4}))/i);
    const width = wM ? Number(wM[1] || wM[2] || wM[3]) : 0;
    return { src, alt, width: (width >= 24 && width <= 1600) ? width : 0 };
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

  function buildThreadSearchText(t) {
    if (!t || typeof t !== 'object') return '';
    const num = t.number != null ? String(t.number) : '';
    const title = t.title ? String(t.title) : '';
    const author = t.author ? String(t.author) : '';
    const head = t.headLabel ? String(t.headLabel) : '';
    const labelsStr = Array.isArray(t.labels) && t.labels.length
      ? t.labels.map((l) => (l && l.name ? String(l.name) : '')).join(' ')
      : '';
    return `#${num} ${title} @${author} ${head} ${labelsStr}`.toLowerCase();
  }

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
    const isAuthor = assoc === 'OWNER' || isKnownRepoOwnerLogin(author);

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

    const markdownBody = sanitizeMarkdownSource(raw.markdownBody ?? raw.body ?? '', 16000);
    const bodyText = sanitizeThreadBody(raw.body || '', 6000);
    const bodyPreview = sanitizePlainText(raw.bodyPreview || bodyText, 200);
    const title = sanitizePlainText(raw.title || `#${num}`, MAX_ISSUE_TITLE_LEN) || `#${num}`;
    const defaultUrl = `${REPO_URL}/${kind === 'pr' ? 'pull' : 'issues'}/${num}`;
    const htmlUrl = SAFE_URL_RE.test(rawHtmlUrl) ? rawHtmlUrl : defaultUrl;
    const reactionsMap = normalizeReactionsMap(raw);
    const reactionsCount = Math.max(countRawReactions(raw), sumReactionsMap(reactionsMap));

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

    const threadObj = {
      number: num,
      kind,
      state,
      rawState,
      draft,
      merged,
      title,
      body: bodyText,
      markdownBody,
      bodyPreview,
      author,
      avatarUrl,
      authorAssociation: assoc,
      isAuthor,
      labels,
      commentsCount: Math.max(0, Number(raw.commentsCount ?? raw.comments ?? 0) || 0),
      reactions: reactionsMap,
      reactionsCount,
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
    threadObj._searchText = buildThreadSearchText(threadObj);
    return threadObj;
  }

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
    const rawBody = typeof raw.markdownBody === 'string' && raw.markdownBody.trim()
      ? raw.markdownBody
      : (typeof raw.rawBody === 'string' && raw.rawBody.trim() ? raw.rawBody : (typeof raw.body === 'string' ? raw.body : ''));
    const parsed = parseChannelAndCleanBody(rawBody);
    const markdownBody = sanitizeMarkdownSource(rawBody, 12000);
    if (!parsed.body && !markdownBody) return null;

    const createdMs = Number.isFinite(Number(raw.createdMs))
      ? Number(raw.createdMs)
      : (Number.isFinite(Date.parse(raw.createdAt || raw.created_at)) ? Date.parse(raw.createdAt || raw.created_at) : Date.now());
    const avatarRaw = String(raw.avatarUrl || raw.user?.avatar_url || '').trim();
    const avatarUrl = SAFE_AVATAR_RE.test(avatarRaw) ? avatarRaw : '';
    const assoc = String(raw.authorAssociation || raw.author_association || 'NONE').trim().toUpperCase();
    const isOwner = assoc === 'OWNER' || isKnownRepoOwnerLogin(author);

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

    const reactionsMap = normalizeReactionsMap(raw);
    const reactionsCount = Math.max(countRawReactions(raw), sumReactionsMap(reactionsMap));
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
      body: parsed.body || sanitizePlainText(markdownBody, MAX_BODY_LEN),
      markdownBody: markdownBody || parsed.body,
      rawBody: markdownBody || rawBody.slice(0, 12000),
      htmlUrl,
      reactions: reactionsMap,
      reactionsCount,
      isFresh: Boolean(raw.isFresh)
    };
  }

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
      expandDiag: ['M9.6 2.8h3.6v3.6', 'M6.4 13.2H2.8V9.6', 'M13.2 2.8 8.8 7.2', 'M2.8 13.2 7.2 8.8'],
      collapseDiag: ['M9.2 6.8h3.6V3.2', 'M6.8 9.2H3.2v3.6', 'M13.2 2.8 9.2 6.8', 'M2.8 13.2 6.8 9.2'],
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
      link: ['M6.8 9.2 9.2 6.8', 'M5.2 11.8a2.7 2.7 0 0 1 0-3.8l1.6-1.6a2.7 2.7 0 0 1 3.8 0', 'M10.8 4.2a2.7 2.7 0 0 1 0 3.8l-1.6 1.6a2.7 2.7 0 0 1-3.8 0'],
      thumbUp: ['M5.5 7.2V13H3.1a.9.9 0 0 1-.9-.9V8.1a.9.9 0 0 1 .9-.9h2.4z', 'M5.5 7.2 7.8 2.9a1.2 1.2 0 0 1 2.2.7l-.4 2.8h2.8a1.3 1.3 0 0 1 1.3 1.6l-.8 3.9a1.4 1.4 0 0 1-1.4 1.1H5.5'],
      heart: ['M8 13.4 3.2 8.7a3.2 3.2 0 0 1 4.6-4.5L8 4.4l.2-.2a3.2 3.2 0 0 1 4.6 4.5L8 13.4z'],
      rocket: ['M9.8 2.2c2.2-.2 3.6.2 3.9.5.3.3.7 1.7.5 3.9-.3 2.1-1.8 4.2-3.9 5.5l-2.6-2.6c1.3-2.1 3.4-3.6 5.5-3.9', 'M7.7 9.5 4.4 6.2c1.2-1.9 3.3-3.5 5.4-4', 'M5.8 10.6 3 13l.8-2.9', 'M4.7 6.8 2.6 7.4l1.5 1.5', 'M9.2 11.3l-.6 2.1-1.5-1.5'],
      eye: ['M1.8 8s2.3-4.2 6.2-4.2S14.2 8 14.2 8s-2.3 4.2-6.2 4.2S1.8 8 1.8 8z', 'M8 6.1a1.9 1.9 0 1 0 0 3.8 1.9 1.9 0 0 0 0-3.8z'],
      smilePlus: ['M8 2.2a5.8 5.8 0 1 0 0 11.6 5.8 5.8 0 0 0 0-11.6z', 'M5.8 9.2c.6.9 1.4 1.3 2.2 1.3s1.6-.4 2.2-1.3', 'M6.1 6.6h.01', 'M9.9 6.6h.01'],
      image: ['M2.5 3.6A1.3 1.3 0 0 1 3.8 2.3h8.4a1.3 1.3 0 0 1 1.3 1.3v8.8a1.3 1.3 0 0 1-1.3 1.3H3.8a1.3 1.3 0 0 1-1.3-1.3V3.6z', 'M5.8 6.2a1.1 1.1 0 1 0 0 .01', 'M3.1 12.1 6.6 8.5l2.3 2.3 1.8-1.8 2.4 3.1'],
      quote: ['M3 6.2h3.4v3.4H4.2c0 1.4.6 2.1 1.8 2.5', 'M9.4 6.2h3.4v3.4h-2.2c0 1.4.6 2.1 1.8 2.5'],
      code: ['M5.6 4.4 2.2 8l3.4 3.6', 'M10.4 4.4 13.8 8l-3.4 3.6', 'M9 3.2 7 12.8'],
      list: ['M5.5 4.2h8', 'M5.5 8h8', 'M5.5 11.8h8', 'M2.7 4.2h.01', 'M2.7 8h.01', 'M2.7 11.8h.01'],
      bold: ['M4.6 3h4.2a2.4 2.4 0 0 1 0 4.8H4.6V3z', 'M4.6 7.8h4.8a2.6 2.6 0 0 1 0 5.2H4.6V7.8z'],
      italic: ['M6.8 3h4.8', 'M4.4 13h4.8', 'M9.2 3 6.8 13'],
      help: ['M8 2.1a5.9 5.9 0 1 0 0 11.8 5.9 5.9 0 0 0 0-11.8z', 'M6.3 6.3a1.8 1.8 0 0 1 3.5.6c0 1.2-1.8 1.4-1.8 2.4', 'M8 11.6h.01'],
      copy: ['M5.4 5.4h7.4v7.4H5.4V5.4z', 'M3.2 10.6V3.2h7.4'],
      zoomIn: ['M7.2 2.6a4.6 4.6 0 1 0 0 9.2 4.6 4.6 0 0 0 0-9.2z', 'M10.6 10.6 13.7 13.7', 'M7.2 5.2v4', 'M5.2 7.2h4'],
      arrowToBottom: ['M8 2.5v8.2', 'M4.6 7.5 8 10.9l3.4-3.4', 'M3.5 13.2h9'],
      sidebarCollapse: [
        'M2.3 3.2A1.2 1.2 0 0 1 3.5 2h9a1.2 1.2 0 0 1 1.2 1.2v9.6a1.2 1.2 0 0 1-1.2 1.2h-9a1.2 1.2 0 0 1-1.2-1.2V3.2z',
        'M6.2 2v12',
        'M11.1 8H8.2',
        'M9.7 6.3 8 8l1.7 1.7'
      ],
      sidebarExpand: [
        'M2.3 3.2A1.2 1.2 0 0 1 3.5 2h9a1.2 1.2 0 0 1 1.2 1.2v9.6a1.2 1.2 0 0 1-1.2 1.2h-9a1.2 1.2 0 0 1-1.2-1.2V3.2z',
        'M6.2 2v12',
        'M8.2 8h2.9',
        'M9.6 6.3 11.3 8l-1.7 1.7'
      ]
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

  function renderGfmToElement(doc, rawMarkdown, opts = {}) {
    const root = doc.createElement('div');
    root.className = 'ag-cl-md';
    const src = sanitizeMarkdownSource(rawMarkdown, 16000);
    if (!src) return root;

    const onOpenLink = typeof opts.onOpenLink === 'function' ? opts.onOpenLink : () => {};
    const onOpenLightbox = typeof opts.onOpenLightbox === 'function' ? opts.onOpenLightbox : () => {};
    const onJumpThread = typeof opts.onJumpThread === 'function' ? opts.onJumpThread : null;
    const onCopyCode = typeof opts.onCopyCode === 'function' ? opts.onCopyCode : null;
    const labelFn = typeof opts.ex === 'function' ? opts.ex : (k) => k;

    const createMediaFigure = (mediaUrl, altText = '', explicitWidth = 0) => {
      const fig = doc.createElement('div');
      fig.className = 'ag-cl-md-media-wrap';

      const img = doc.createElement('img');
      img.className = 'ag-cl-md-media';
      img.src = mediaUrl;
      img.alt = altText || '';
      img.setAttribute('loading', 'lazy');
      img.setAttribute('decoding', 'async');
      img.setAttribute('referrerpolicy', 'no-referrer');
      img.setAttribute('data-ag-media-src', mediaUrl);
      if (explicitWidth >= 24 && explicitWidth <= 1200) {
        img.style.maxWidth = `min(100%, ${explicitWidth}px)`;
      }
      img.addEventListener('click', (ev) => {
        ev.stopPropagation();
        onOpenLightbox(mediaUrl, altText || '');
      });
      img.addEventListener('error', () => {
        img.style.display = 'none';
        if (fig.querySelector('.ag-cl-md-media-fallback')) return;
        const fb = doc.createElement('button');
        fb.type = 'button';
        fb.className = 'ag-cl-md-media-fallback';
        fb.appendChild(createSvg(doc, 'image', 13));
        const sp = doc.createElement('span');
        sp.textContent = altText
          ? `${altText} · ${labelFn('mediaFallbackText')}`
          : labelFn('mediaFallbackText');
        fb.appendChild(sp);
        fb.appendChild(createSvg(doc, 'external', 11));
        fb.addEventListener('click', (ev) => {
          ev.stopPropagation();
          onOpenLink(mediaUrl);
        });
        fig.appendChild(fb);
      });

      fig.appendChild(img);
      return fig;
    };

    const appendInlineNodes = (parent, text) => {
      const str = String(text || '');
      if (!str) return;
      const tokenRe = /(<img\b[^>]+>)|(!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\))|(`([^`]+)`)|(\[([^\]]+)\]\((https:\/\/[^)\s]+)\))|((?:https:\/\/|http:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?\/)[^\s<>"'`)\]]+)|(\*\*([^*]+)\*\*|__([^_]+)__)|(~~([^~]+)~~)|(\*([^*\n]+)\*)|((?:^|[\s([（])#(\d{1,6})\b)|((?:^|[\s([（])@([A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?)\b)/g;
      let lastIdx = 0;
      let m;
      while ((m = tokenRe.exec(str)) !== null) {
        if (m.index > lastIdx) {
          parent.appendChild(doc.createTextNode(str.slice(lastIdx, m.index)));
        }
        lastIdx = tokenRe.lastIndex;

        if (m[1]) {
          const parsedImg = parseCleanImgTag(m[1]);
          if (parsedImg) parent.appendChild(createMediaFigure(parsedImg.src, parsedImg.alt, parsedImg.width));
          continue;
        }
        if (m[2]) {
          const alt = m[3] || '';
          const url = String(m[4] || '').trim();
          if (isSafeMediaUrl(url)) {
            parent.appendChild(createMediaFigure(url, alt, 0));
          } else {
            parent.appendChild(doc.createTextNode(alt ? `[${alt}]` : ''));
          }
          continue;
        }
        if (m[5]) {
          const codeEl = doc.createElement('code');
          codeEl.className = 'ag-cl-md-inline-code';
          codeEl.textContent = m[6];
          parent.appendChild(codeEl);
          continue;
        }
        if (m[7]) {
          const linkText = m[8];
          const url = m[9];
          if (SAFE_HTTPS_LINK_RE.test(url)) {
            const a = doc.createElement('a');
            a.className = 'ag-cl-md-link';
            a.href = url;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            a.textContent = linkText;
            a.addEventListener('click', (ev) => {
              ev.preventDefault();
              ev.stopPropagation();
              onOpenLink(url);
            });
            parent.appendChild(a);
          } else {
            parent.appendChild(doc.createTextNode(linkText));
          }
          continue;
        }
        if (m[10]) {
          let rawUrl = m[10];
          let trail = '';
          while (/[.,;:!?)]$/.test(rawUrl)) {
            trail = rawUrl.slice(-1) + trail;
            rawUrl = rawUrl.slice(0, -1);
          }
          if (isBareMediaUrl(rawUrl)) {
            parent.appendChild(createMediaFigure(rawUrl, '', 0));
          } else if (SAFE_HTTPS_LINK_RE.test(rawUrl)) {
            const a = doc.createElement('a');
            a.className = 'ag-cl-md-link';
            a.href = rawUrl;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            a.textContent = rawUrl;
            a.addEventListener('click', (ev) => {
              ev.preventDefault();
              ev.stopPropagation();
              onOpenLink(rawUrl);
            });
            parent.appendChild(a);
          } else {
            parent.appendChild(doc.createTextNode(rawUrl));
          }
          if (trail) parent.appendChild(doc.createTextNode(trail));
          continue;
        }
        if (m[11]) {
          const strong = doc.createElement('strong');
          appendInlineNodes(strong, m[12] || m[13] || '');
          parent.appendChild(strong);
          continue;
        }
        if (m[14]) {
          const del = doc.createElement('del');
          appendInlineNodes(del, m[15] || '');
          parent.appendChild(del);
          continue;
        }
        if (m[16]) {
          const em = doc.createElement('em');
          appendInlineNodes(em, m[17] || '');
          parent.appendChild(em);
          continue;
        }
        if (m[18]) {
          const whole = m[18];
          const numStr = m[19];
          const lead = whole.slice(0, whole.indexOf('#'));
          if (lead) parent.appendChild(doc.createTextNode(lead));
          const num = Number(numStr);
          if (onJumpThread && Number.isInteger(num) && num > 0) {
            const btn = doc.createElement('button');
            btn.type = 'button';
            btn.className = 'ag-cl-md-issue-ref';
            btn.setAttribute('data-jump-thread', String(num));
            btn.textContent = `#${num}`;
            btn.addEventListener('click', (ev) => {
              ev.stopPropagation();
              onJumpThread(num);
            });
            parent.appendChild(btn);
          } else {
            parent.appendChild(doc.createTextNode(`#${numStr}`));
          }
          continue;
        }
        if (m[20]) {
          const whole = m[20];
          const handle = m[21];
          const lead = whole.slice(0, whole.indexOf('@'));
          if (lead) parent.appendChild(doc.createTextNode(lead));
          const sp = doc.createElement('span');
          sp.className = 'ag-cl-md-mention';
          sp.textContent = `@${handle}`;
          parent.appendChild(sp);
        }
      }
      if (lastIdx < str.length) {
        parent.appendChild(doc.createTextNode(str.slice(lastIdx)));
      }
    };

    const splitTableRow = (line) => {
      let s = String(line || '').trim();
      if (s.startsWith('|')) s = s.slice(1);
      if (s.endsWith('|')) s = s.slice(0, -1);
      return s.split('|').map((c) => c.trim());
    };
    const isTableSepLine = (line) => /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(String(line || ''));

    const renderBlocks = (container, lines, depth = 0) => {
      let i = 0;
      while (i < lines.length) {
        const line = lines[i];
        const trimmed = line.trim();
        if (!trimmed) {
          i += 1;
          continue;
        }

        const fenceM = line.match(/^\s*(`{3,}|~{3,})\s*([A-Za-z0-9_+.#-]*)\s*$/);
        if (fenceM) {
          const fenceCh = fenceM[1][0];
          const fenceLen = fenceM[1].length;
          const langTag = fenceM[2] || '';
          const codeLines = [];
          i += 1;
          const closeRe = new RegExp(`^\\s*${fenceCh}{${fenceLen},}\\s*$`);
          while (i < lines.length && !closeRe.test(lines[i])) {
            codeLines.push(lines[i]);
            i += 1;
          }
          if (i < lines.length) i += 1;

          const codeText = codeLines.join('\n');
          const box = doc.createElement('div');
          box.className = 'ag-cl-md-codeblock';
          const bar = doc.createElement('div');
          bar.className = 'ag-cl-md-code-head';
          const langEl = doc.createElement('span');
          langEl.className = 'ag-cl-md-code-lang';
          langEl.textContent = langTag || 'code';
          bar.appendChild(langEl);

          const copyBtn = doc.createElement('button');
          copyBtn.type = 'button';
          copyBtn.className = 'ag-cl-md-code-copy';
          copyBtn.setAttribute('data-action', 'copy-code-block');
          copyBtn.appendChild(createSvg(doc, 'copy', 10));
          const cLbl = doc.createElement('span');
          cLbl.textContent = labelFn('btnCopyCode');
          copyBtn.appendChild(cLbl);
          copyBtn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            if (onCopyCode) onCopyCode(codeText);
            cLbl.textContent = labelFn('btnCopiedCode');
            setTimeout(() => { cLbl.textContent = labelFn('btnCopyCode'); }, 1500);
          });
          bar.appendChild(copyBtn);
          box.appendChild(bar);

          const pre = doc.createElement('pre');
          pre.className = 'ag-cl-md-pre';
          const code = doc.createElement('code');
          code.textContent = codeText;
          pre.appendChild(code);
          box.appendChild(pre);
          container.appendChild(box);
          continue;
        }

        if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(trimmed)) {
          const hr = doc.createElement('hr');
          hr.className = 'ag-cl-md-hr';
          container.appendChild(hr);
          i += 1;
          continue;
        }

        const headM = line.match(/^\s*(#{1,4})\s+(.+)$/);
        if (headM) {
          const level = Math.min(4, headM[1].length);
          const hEl = doc.createElement(`h${level + 2}`);
          hEl.className = `ag-cl-md-h ag-cl-md-h${level}`;
          appendInlineNodes(hEl, headM[2].trim());
          container.appendChild(hEl);
          i += 1;
          continue;
        }

        if (/^\s*>/.test(line)) {
          const qLines = [];
          while (i < lines.length && (/^\s*>/.test(lines[i]) || (lines[i].trim() === '' && i + 1 < lines.length && /^\s*>/.test(lines[i + 1])))) {
            qLines.push(lines[i].replace(/^\s*>\s?/, ''));
            i += 1;
          }
          const bq = doc.createElement('blockquote');
          bq.className = 'ag-cl-md-quote';
          if (depth < 3) renderBlocks(bq, qLines, depth + 1);
          else bq.textContent = qLines.join('\n');
          container.appendChild(bq);
          continue;
        }

        if (line.includes('|') && i + 1 < lines.length && isTableSepLine(lines[i + 1])) {
          const headers = splitTableRow(line);
          i += 2;
          const rows = [];
          while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
            rows.push(splitTableRow(lines[i]));
            i += 1;
          }
          const tWrap = doc.createElement('div');
          tWrap.className = 'ag-cl-md-table-wrap';
          const tbl = doc.createElement('table');
          tbl.className = 'ag-cl-md-table';
          const thead = doc.createElement('thead');
          const htr = doc.createElement('tr');
          headers.forEach((h) => {
            const th = doc.createElement('th');
            appendInlineNodes(th, h);
            htr.appendChild(th);
          });
          thead.appendChild(htr);
          tbl.appendChild(thead);
          const tbody = doc.createElement('tbody');
          rows.forEach((r) => {
            const tr = doc.createElement('tr');
            for (let ci = 0; ci < headers.length; ci += 1) {
              const td = doc.createElement('td');
              appendInlineNodes(td, r[ci] || '');
              tr.appendChild(td);
            }
            tbody.appendChild(tr);
          });
          tbl.appendChild(tbody);
          tWrap.appendChild(tbl);
          container.appendChild(tWrap);
          continue;
        }

        const ulMatch = line.match(/^\s*[-*+]\s+(.*)$/);
        const olMatch = !ulMatch ? line.match(/^\s*(\d+)\.\s+(.*)$/) : null;
        if (ulMatch || olMatch) {
          const isOrdered = Boolean(olMatch);
          const listEl = doc.createElement(isOrdered ? 'ol' : 'ul');
          listEl.className = isOrdered ? 'ag-cl-md-list is-ol' : 'ag-cl-md-list is-ul';
          while (i < lines.length) {
            const mItem = isOrdered
              ? lines[i].match(/^\s*\d+\.\s+(.*)$/)
              : lines[i].match(/^\s*[-*+]\s+(.*)$/);
            if (!mItem) break;
            const li = doc.createElement('li');
            const itemTxt = mItem[1];
            const taskM = !isOrdered ? itemTxt.match(/^\[([ xX])\]\s+(.*)$/) : null;
            if (taskM) {
              const checked = taskM[1].toLowerCase() === 'x';
              li.className = 'ag-cl-md-task-item';
              const box = doc.createElement('span');
              box.className = checked ? 'ag-cl-md-task-box is-checked' : 'ag-cl-md-task-box';
              box.setAttribute('aria-hidden', 'true');
              if (checked) box.appendChild(createSvg(doc, 'check', 9));
              li.appendChild(box);
              const contentSpan = doc.createElement('span');
              contentSpan.className = 'ag-cl-md-task-text';
              appendInlineNodes(contentSpan, taskM[2]);
              li.appendChild(contentSpan);
            } else {
              appendInlineNodes(li, itemTxt);
            }
            listEl.appendChild(li);
            i += 1;
          }
          container.appendChild(listEl);
          continue;
        }

        if (/^<img\b[^>]+>$/i.test(trimmed)) {
          const parsedImg = parseCleanImgTag(trimmed);
          if (parsedImg) container.appendChild(createMediaFigure(parsedImg.src, parsedImg.alt, parsedImg.width));
          i += 1;
          continue;
        }
        const soloMdImg = trimmed.match(/^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)$/);
        if (soloMdImg && isSafeMediaUrl(soloMdImg[2])) {
          container.appendChild(createMediaFigure(soloMdImg[2].trim(), soloMdImg[1] || '', 0));
          i += 1;
          continue;
        }
        if (isBareMediaUrl(trimmed)) {
          container.appendChild(createMediaFigure(trimmed, '', 0));
          i += 1;
          continue;
        }

        const pLines = [];
        while (i < lines.length) {
          const cur = lines[i];
          const curTrim = cur.trim();
          if (!curTrim) break;
          if (
            /^\s*(`{3,}|~{3,})/.test(cur)
            || /^\s*#{1,4}\s+/.test(cur)
            || /^\s*>/.test(cur)
            || /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(curTrim)
            || /^\s*[-*+]\s+/.test(cur)
            || /^\s*\d+\.\s+/.test(cur)
            || (cur.includes('|') && i + 1 < lines.length && isTableSepLine(lines[i + 1]))
            || /^<img\b[^>]+>$/i.test(curTrim)
            || /^!\[[^\]]*\]\([^)\s]+(?:\s+"[^"]*")?\)$/.test(curTrim)
            || isBareMediaUrl(curTrim)
          ) {
            break;
          }
          pLines.push(cur);
          i += 1;
        }
        if (pLines.length) {
          const p = doc.createElement('p');
          p.className = 'ag-cl-md-p';
          pLines.forEach((pl, idx) => {
            if (idx > 0) p.appendChild(doc.createElement('br'));
            appendInlineNodes(p, pl);
          });
          container.appendChild(p);
        } else {
          i += 1;
        }
      }
    };

    renderBlocks(root, src.split('\n'), 0);
    return root;
  }

  const COMMUNITY_LOUNGE_CSS = `
    /* === 独立全屏页打开时干净接管宿主顶栏（隐藏旧会话标题栏残留与右上角会话侧边栏按钮） === */
    html[data-ag-community-fullpage="true"] [class*="@container/titlebar"],
    html[data-ag-community-fullpage="true"] [data-testid="pane-titlebar-toolbar"] {
      visibility: hidden !important;
      opacity: 0 !important;
      pointer-events: none !important;
    }
    html[data-om-fullpage-active="true"] [data-testid="toggle-aux-sidebar"],
    html[data-om-fullpage-active="true"] [data-testid="toggle-overview-panel"],
    html[data-om-fullpage-active="true"] [data-testid="open-editor-empty"],
    html[data-om-fullpage-active="true"] [data-testid="titlebar-more-actions"],
    html[data-om-fullpage-active="true"] [data-testid="aux-pane-floating-composer-host"],
    html[data-om-fullpage-active="true"] .agy-floating-composer-host,
    html[data-om-fullpage-active="true"] [data-testid="aux-pane-floating-composer"],
    html[data-ag-community-fullpage="true"] [data-testid="toggle-aux-sidebar"],
    html[data-ag-community-fullpage="true"] [data-testid="toggle-overview-panel"],
    html[data-ag-community-fullpage="true"] [data-testid="open-editor-empty"],
    html[data-ag-community-fullpage="true"] [data-testid="titlebar-more-actions"],
    html[data-ag-community-fullpage="true"] [data-testid="aux-pane-floating-composer-host"],
    html[data-ag-community-fullpage="true"] .agy-floating-composer-host,
    html[data-ag-community-fullpage="true"] [data-testid="aux-pane-floating-composer"] {
      display: none !important;
      visibility: hidden !important;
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

    /* === 深浅双主题原生宿主色板令牌（完全对齐 --ag-host-bg / --ag-host-card，零毛玻璃） === */
    .ag-cl-scope[data-ag-theme="dark"],
    .ag-cl-scope {
      --cl-bg-page: var(--ag-host-bg, #181818);
      --cl-bg-stage: var(--ag-host-surface-inset, color-mix(in srgb, var(--cl-bg-page) 88%, #000000));
      --cl-bg-pane: var(--ag-host-bg, #181818);
      --cl-bg-card: var(--ag-host-card, color-mix(in srgb, var(--cl-bg-page) 92%, #ffffff));
      --cl-bg-elev: var(--ag-host-surface, color-mix(in srgb, var(--cl-bg-page) 86%, #ffffff));
      --cl-bg-input: var(--ag-host-surface-inset, color-mix(in srgb, var(--cl-bg-page) 94%, #000000));
      --cl-border: var(--ag-host-border, rgba(255, 255, 255, 0.09));
      --cl-border-strong: rgba(255, 255, 255, 0.22);
      --cl-divider: rgba(255, 255, 255, 0.075);
      --cl-text: var(--ag-host-fg, #f4f4f5);
      --cl-text-sec: var(--ag-host-fg-secondary, #d4d4d8);
      --cl-text-muted: var(--ag-host-fg-muted, #a1a1aa);

      --cl-bg: var(--cl-bg-page);
      --cl-header: var(--cl-bg-page);
      --cl-card: var(--cl-bg-pane);
      --cl-surface: var(--cl-bg-card);
      --cl-surface-2: var(--cl-bg-elev);
      --cl-surface-hover: var(--ag-host-surface-elevated, color-mix(in srgb, var(--cl-bg-page) 80%, #ffffff));
      --cl-inset: var(--cl-bg-input);
      --cl-hover: rgba(255, 255, 255, 0.07);
      --cl-fg: var(--cl-text);
      --cl-fg-2: var(--cl-text-sec);
      --cl-fg-muted: var(--cl-text-muted);

      --cl-primary-bg: var(--ag-host-fg, #f4f4f5);
      --cl-primary-fg: var(--ag-host-bg, #181818);
      --cl-primary-hover: color-mix(in srgb, var(--cl-primary-bg) 88%, var(--cl-bg-page));
      --cl-accent-bar: var(--ag-host-fg, #e4e4e7);

      --cl-blue: #9ca3af;
      --cl-blue-fg: var(--cl-text);
      --cl-blue-bg: rgba(255, 255, 255, 0.09);
      --cl-blue-border: rgba(255, 255, 255, 0.22);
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
      --cl-violet: #38bdf8;
      --cl-violet-fg: #7dd3fc;
      --cl-violet-bg: rgba(56, 189, 248, 0.14);
      --cl-violet-border: rgba(56, 189, 248, 0.34);
      --cl-muted-bg: rgba(161, 161, 170, 0.12);
      --cl-muted-border: rgba(161, 161, 170, 0.28);
      --cl-owner-bg: rgba(234, 179, 8, 0.15);
      --cl-owner-border: rgba(234, 179, 8, 0.42);
      --cl-owner-fg: #facc15;
      --cl-seg-bg: var(--cl-bg-input);
      --cl-seg-thumb: var(--cl-surface-hover);
      --cl-seg-thumb-border: rgba(255, 255, 255, 0.15);
      --cl-x-btn-bg: var(--cl-bg-elev);
      --cl-x-btn-fg: var(--cl-text-sec);
      --cl-x-btn-border: var(--cl-border);
      --cl-x-btn-hover-bg: var(--cl-surface-hover);
      --cl-x-btn-hover-fg: var(--cl-text);
      --cl-x-btn-hover-border: var(--cl-border-strong);
      --cl-grid-line: rgba(255, 255, 255, 0.024);
      --cl-selected-bg: color-mix(in srgb, var(--cl-bg-page) 84%, #ffffff);
      --cl-link-fg: #d4d4d8;
      --cl-shadow-lg: 0 18px 44px rgba(0, 0, 0, 0.46), 0 2px 10px rgba(0, 0, 0, 0.30);
      --cl-shadow-md: 0 10px 26px rgba(0, 0, 0, 0.34);
      --cl-popover-shadow: 0 12px 28px rgba(0, 0, 0, 0.42);
    }
    .ag-cl-scope[data-ag-theme="light"] {
      --cl-bg-page: var(--ag-host-bg, #f9fafb);
      --cl-bg-stage: var(--ag-host-surface-inset, color-mix(in srgb, var(--cl-bg-page) 94%, #000000));
      --cl-bg-pane: var(--ag-host-bg, #f9fafb);
      --cl-bg-card: var(--ag-host-card, #ffffff);
      --cl-bg-elev: var(--ag-host-surface, color-mix(in srgb, var(--cl-bg-page) 96%, #000000));
      --cl-bg-input: var(--ag-host-surface-inset, color-mix(in srgb, var(--cl-bg-page) 93%, #000000));
      --cl-border: var(--ag-host-border, rgba(15, 23, 42, 0.12));
      --cl-border-strong: rgba(15, 23, 42, 0.26);
      --cl-divider: rgba(15, 23, 42, 0.085);
      --cl-text: var(--ag-host-fg, #18181b);
      --cl-text-sec: var(--ag-host-fg-secondary, #3f3f46);
      --cl-text-muted: var(--ag-host-fg-muted, #52525b);

      --cl-bg: var(--cl-bg-page);
      --cl-header: var(--cl-bg-page);
      --cl-card: var(--cl-bg-pane);
      --cl-surface: var(--cl-bg-card);
      --cl-surface-2: var(--cl-bg-elev);
      --cl-surface-hover: var(--ag-host-surface-elevated, color-mix(in srgb, var(--cl-bg-page) 90%, #000000));
      --cl-inset: var(--cl-bg-input);
      --cl-hover: rgba(15, 23, 42, 0.055);
      --cl-fg: var(--cl-text);
      --cl-fg-2: var(--cl-text-sec);
      --cl-fg-muted: var(--cl-text-muted);

      --cl-primary-bg: var(--ag-host-fg, #18181b);
      --cl-primary-fg: var(--ag-host-bg, #ffffff);
      --cl-primary-hover: color-mix(in srgb, var(--cl-primary-bg) 86%, var(--cl-bg-page));
      --cl-accent-bar: var(--ag-host-fg, #18181b);

      --cl-blue: #52525b;
      --cl-blue-fg: var(--cl-text);
      --cl-blue-bg: rgba(15, 23, 42, 0.075);
      --cl-blue-border: rgba(15, 23, 42, 0.22);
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
      --cl-violet: #0284c7;
      --cl-violet-fg: #0369a1;
      --cl-violet-bg: rgba(2, 132, 199, 0.10);
      --cl-violet-border: rgba(2, 132, 199, 0.30);
      --cl-muted-bg: rgba(71, 85, 105, 0.09);
      --cl-muted-border: rgba(71, 85, 105, 0.24);
      --cl-owner-bg: rgba(202, 138, 4, 0.12);
      --cl-owner-border: rgba(202, 138, 4, 0.36);
      --cl-owner-fg: #a16207;
      --cl-seg-bg: var(--cl-bg-input);
      --cl-seg-thumb: var(--cl-bg-card);
      --cl-seg-thumb-border: rgba(15, 23, 42, 0.15);
      --cl-x-btn-bg: var(--cl-bg-card);
      --cl-x-btn-fg: var(--cl-text-sec);
      --cl-x-btn-border: var(--cl-border);
      --cl-x-btn-hover-bg: var(--cl-surface-hover);
      --cl-x-btn-hover-fg: var(--cl-text);
      --cl-x-btn-hover-border: var(--cl-border-strong);
      --cl-grid-line: rgba(15, 23, 42, 0.035);
      --cl-selected-bg: color-mix(in srgb, var(--cl-bg-page) 92%, #000000);
      --cl-link-fg: #27272a;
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
    /* 社区在线圆点常态静态显示，仅在悬停或同步态脉冲，避免后台无限扩散重绘 (#515) */
    .ag-cl-live-dot::after {
      content: "";
      position: absolute;
      inset: -3px;
      border-radius: 50%;
      border: 1.5px solid var(--cl-emerald);
      opacity: 0.45;
      animation: none;
    }
    #${COMMUNITY_FULLPAGE_ID}:not([hidden]):not([data-cl-page-hidden="true"]) .ag-cl-live-dot:hover::after,
    #${COMMUNITY_FLOATING_CARD_ID}:not([hidden]):not([data-cl-page-hidden="true"]) .ag-cl-live-dot:hover::after,
    #${COMMUNITY_FULLPAGE_ID}:not([hidden]):not([data-cl-page-hidden="true"]) .ag-cl-sync-pill.is-syncing .ag-cl-live-dot::after {
      animation: ag-cl-pulse 1.4s cubic-bezier(0.22, 1, 0.36, 1) 1;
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
    @keyframes ag-cl-refresh-turn {
      0% { transform: rotate(0deg); }
      100% { transform: rotate(360deg); }
    }
    @keyframes ag-cl-refresh-turn-alt {
      0% { transform: rotate(0deg); }
      100% { transform: rotate(360deg); }
    }
    @keyframes ag-cl-subtle-breathe {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.78; }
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
      flex: 1 1 auto;
      flex-wrap: wrap;
    }
    .ag-cl-page-title {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      min-width: 0;
      max-width: 100%;
      font-size: 14.5px;
      font-weight: 500;
      color: var(--cl-fg);
      white-space: nowrap;
    }
    .ag-cl-page-title > span {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .ag-cl-page-actions {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
      min-width: 0;
      max-width: 100%;
      flex-shrink: 0;
    }

    .ag-cl-sync-pill {
      appearance: none;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 24px;
      max-width: 100%;
      min-width: 0;
      padding: 0 9px;
      border-radius: 999px;
      border: 1px solid var(--cl-border);
      background: var(--cl-bg-elev);
      color: var(--cl-fg-2);
      font-family: inherit;
      font-size: 11px;
      font-weight: 500;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      cursor: pointer;
      outline: none !important;
      box-shadow: none !important;
      transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease, transform 110ms ease;
    }
    .ag-cl-sync-pill:hover { background: var(--cl-surface-hover); border-color: var(--cl-border-strong); color: var(--cl-fg); }
    .ag-cl-sync-pill:focus-visible { outline: 2px solid var(--cl-fg) !important; outline-offset: 2px; border-color: var(--cl-border-strong) !important; }
    .ag-cl-sync-pill:active { transform: scale(0.97); }
    .ag-cl-sync-dot { width: 6.5px; height: 6.5px; border-radius: 50%; flex-shrink: 0; display: inline-block; background: var(--cl-fg-muted); }
    .ag-cl-sync-pill.is-online .ag-cl-sync-dot { background: var(--cl-emerald); }
    .ag-cl-sync-pill.is-offline .ag-cl-sync-dot { background: var(--cl-amber); }
    .ag-cl-sync-pill.is-rate-limited { border-color: color-mix(in srgb, var(--cl-amber) 45%, var(--cl-border)); color: var(--cl-fg); }
    .ag-cl-sync-pill.is-rate-limited .ag-cl-sync-dot { background: var(--cl-amber); }
    .ag-cl-sync-pill.is-auth-expired { border-color: color-mix(in srgb, var(--cl-rose) 45%, var(--cl-border)); color: var(--cl-fg); }
    .ag-cl-sync-pill.is-auth-expired .ag-cl-sync-dot { background: var(--cl-rose); }
    .ag-cl-sync-pill.is-syncing .ag-cl-sync-spinner { animation: ag-cl-spin 0.9s linear infinite; }

    /* 三态韧性柔和横条（限流倒计时 / 断网缓存兜底 / 凭证过期降级只读） */
    .ag-cl-resilience-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 6px 16px;
      background: var(--cl-bg-elev);
      border-bottom: 1px solid var(--cl-divider);
      color: var(--cl-fg-2);
      font-size: 11.5px;
      line-height: 1.45;
      flex-shrink: 0;
    }
    .ag-cl-resilience-bar[hidden] { display: none !important; }
    .ag-cl-resilience-bar.is-rate-limited {
      background: color-mix(in srgb, var(--cl-amber) 11%, var(--cl-bg-elev));
      border-bottom-color: color-mix(in srgb, var(--cl-amber) 30%, var(--cl-divider));
    }
    .ag-cl-resilience-bar.is-auth-expired {
      background: color-mix(in srgb, var(--cl-rose) 10%, var(--cl-bg-elev));
      border-bottom-color: color-mix(in srgb, var(--cl-rose) 28%, var(--cl-divider));
    }
    .ag-cl-resilience-bar.is-network-offline {
      background: color-mix(in srgb, var(--cl-blue) 9%, var(--cl-bg-elev));
      border-bottom-color: color-mix(in srgb, var(--cl-blue) 26%, var(--cl-divider));
    }
    .ag-cl-resilience-main {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
      flex: 1 1 auto;
      flex-wrap: wrap;
    }
    .ag-cl-resilience-msg {
      min-width: 0;
      color: var(--cl-fg);
      font-weight: 500;
    }
    .ag-cl-resilience-cache-pill {
      display: inline-flex;
      align-items: center;
      padding: 1px 7px;
      border-radius: 999px;
      border: 1px solid var(--cl-border);
      background: var(--cl-bg-card);
      color: var(--cl-fg-muted);
      font-size: 10.5px;
      white-space: nowrap;
    }
    .ag-cl-resilience-actions {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
    }

    /* 顶部社区定位导语横幅 */
    .ag-cl-banner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 7px 16px;
      background: var(--cl-bg-card);
      border-bottom: 1px solid var(--cl-divider);
      color: var(--cl-text-sec);
      font-size: 11.6px;
      line-height: 1.48;
      flex-shrink: 0;
    }
    .ag-cl-banner[hidden] { display: none !important; }
    .ag-cl-banner-main {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
      flex: 1 1 auto;
    }
    .ag-cl-banner-icon { color: var(--cl-text-muted); flex-shrink: 0; }
    .ag-cl-banner-text { min-width: 0; color: var(--cl-text-sec); }
    .ag-cl-banner-close {
      appearance: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 24px;
      height: 24px;
      border: 1px solid transparent;
      border-radius: 6px;
      background: transparent;
      color: var(--cl-text-muted);
      cursor: pointer;
      flex-shrink: 0;
      outline: none !important;
    }
    .ag-cl-banner-close:hover { background: var(--cl-hover); border-color: var(--cl-border); color: var(--cl-text); }
    .ag-cl-banner-close:focus-visible { outline: 2px solid var(--cl-fg) !important; outline-offset: 2px; }
    .ag-cl-banner-close:active { transform: scale(0.97); }
    .ag-cl-help-btn {
      appearance: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 24px;
      height: 24px;
      border: 1px solid var(--cl-border);
      border-radius: 999px;
      background: var(--cl-bg-elev);
      color: var(--cl-text-muted);
      cursor: pointer;
      flex-shrink: 0;
      outline: none !important;
      transition: background-color 120ms ease, color 120ms ease, border-color 120ms ease, transform 110ms ease;
    }
    .ag-cl-help-btn:hover,
    .ag-cl-help-btn.is-active { background: var(--cl-surface-hover); border-color: var(--cl-border-strong); color: var(--cl-text); }
    .ag-cl-help-btn:focus-visible { outline: 2px solid var(--cl-fg) !important; outline-offset: 2px; }
    .ag-cl-help-btn:active { transform: scale(0.97); }

    /* 持久化磁吸分段滑块（视觉框线唯一由 .ag-cl-seg-thumb 承载，消除双框抽搐） */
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
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.16);
      opacity: 0;
      pointer-events: none;
      transform: translate3d(0, 0, 0);
      transition: transform 180ms cubic-bezier(0.22, 1, 0.36, 1), width 180ms cubic-bezier(0.22, 1, 0.36, 1), opacity 120ms ease;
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
      border: none !important;
      background: transparent !important;
      box-shadow: none !important;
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
      transition: color 140ms ease, transform 110ms ease;
    }
    .ag-cl-seg-btn:hover,
    .ag-cl-seg-btn.is-active { color: var(--cl-fg); }
    .ag-cl-seg-btn:focus-visible { outline: 2px solid var(--cl-fg) !important; outline-offset: 1px; }
    .ag-cl-seg-btn:active { transform: scale(0.97); }
    .ag-cl-seg-count {
      font-size: 9.8px;
      font-variant-numeric: tabular-nums;
      color: var(--cl-fg-muted);
      padding: 1px 5px;
      border-radius: 999px;
      background: var(--cl-divider);
      opacity: 0.82;
      transition: opacity 140ms ease, color 140ms ease;
    }
    .ag-cl-seg-btn.is-active .ag-cl-seg-count { color: var(--cl-fg); opacity: 1; }

    /* 通用按钮（原生中性高对比表面，无刺眼亮蓝与紫框） */
    .ag-cl-btn {
      appearance: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      height: 28px;
      padding: 0 10px;
      border-radius: 8px;
      border: 1px solid var(--cl-border);
      background: var(--cl-bg-elev);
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
    .ag-cl-btn:focus-visible { outline: 2px solid var(--cl-fg) !important; outline-offset: 2px; border-color: var(--cl-border-strong) !important; }
    .ag-cl-btn:active { transform: scale(0.97); }
    .ag-cl-btn:disabled { opacity: 0.56; cursor: default; pointer-events: none; }
    .ag-cl-btn.is-sm { height: 28px; padding: 0 10px; font-size: 11.2px; }
    .ag-cl-btn.is-primary { background: var(--cl-primary-bg); color: var(--cl-primary-fg); border-color: transparent; font-weight: 500; }
    .ag-cl-btn.is-primary:hover { background: var(--cl-primary-hover); color: var(--cl-primary-fg); border-color: transparent; }
    .ag-cl-btn.is-active-tab { border-color: var(--cl-border-strong); background: var(--cl-surface-hover); color: var(--cl-fg); }
    .ag-cl-btn.is-ghost { background: transparent; border-color: var(--cl-border); color: var(--cl-fg-muted); height: 24px; padding: 0 8px; font-size: 10.8px; }
    .ag-cl-btn.is-ghost:hover { background: var(--cl-surface-hover); color: var(--cl-fg); }
    .ag-cl-refresh-icon-wrap {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .ag-cl-refresh-icon-wrap .ag-cl-ico-done {
      display: none;
    }
    .ag-cl-btn.is-refreshing .ag-cl-refresh-icon-wrap .ag-cl-ico-refresh {
      transform-origin: 50% 50%;
      animation: ag-cl-refresh-turn 540ms cubic-bezier(0.22, 1, 0.36, 1) 1 both;
    }
    .ag-cl-btn.is-refreshing.is-spin-alt .ag-cl-refresh-icon-wrap .ag-cl-ico-refresh {
      transform-origin: 50% 50%;
      animation: ag-cl-refresh-turn-alt 540ms cubic-bezier(0.22, 1, 0.36, 1) 1 both;
    }
    .ag-cl-btn.is-refresh-done .ag-cl-refresh-icon-wrap .ag-cl-ico-refresh {
      display: none;
    }
    .ag-cl-btn.is-refresh-done .ag-cl-refresh-icon-wrap .ag-cl-ico-done {
      display: inline-block;
      color: var(--cl-emerald, #34d399);
    }
    .ag-cl-thread-list.is-syncing-subtle,
    .ag-cl-detail-scroll.is-syncing-subtle .ag-cl-op-card,
    .ag-cl-comments-list.is-syncing-subtle,
    .ag-cl-stream.is-syncing-subtle {
      animation: ag-cl-subtle-breathe 960ms cubic-bezier(0.22, 1, 0.36, 1) 2;
      transition: opacity 180ms ease;
    }

    /* 自绘原生深碳圆角勾选框（替代所有系统原生 checkbox） */
    .ag-cl-checkbox {
      appearance: none;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 2px 0;
      border: none;
      background: transparent;
      color: var(--cl-fg-2);
      font-family: inherit;
      font-size: 11.4px;
      cursor: pointer;
      user-select: none;
      outline: none !important;
    }
    .ag-cl-checkbox-box {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 16px;
      height: 16px;
      border-radius: 4px;
      border: 1px solid var(--cl-border-strong);
      background: var(--cl-bg-input);
      color: var(--cl-primary-fg);
      flex-shrink: 0;
      transition: background-color 120ms ease, border-color 120ms ease;
    }
    .ag-cl-checkbox:hover .ag-cl-checkbox-box { border-color: var(--cl-fg); }
    .ag-cl-checkbox:focus-visible .ag-cl-checkbox-box { border-color: var(--cl-fg); }
    .ag-cl-checkbox[aria-checked="true"] .ag-cl-checkbox-box {
      background: var(--cl-primary-bg);
      border-color: var(--cl-primary-bg);
      color: var(--cl-primary-fg);
    }
    .ag-cl-checkbox[aria-checked="false"] .ag-cl-checkbox-box svg { opacity: 0; }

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
    .ag-cl-x-icon-btn:focus-visible { outline: 2px solid var(--cl-fg) !important; outline-offset: 2px; border-color: var(--cl-border-strong) !important; }
    .ag-cl-x-icon-btn:active { transform: scale(0.97); }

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
      font-weight: 500;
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
    .ag-cl-badge.is-owner { background: var(--cl-owner-bg); border-color: var(--cl-owner-border); color: var(--cl-owner-fg); font-weight: 500; }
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
      min-width: 0;
      max-width: 100%;
      flex: 1 1 auto;
      justify-content: flex-end;
      flex-wrap: wrap;
    }

    .ag-cl-search-wrap {
      position: relative;
      display: inline-flex;
      align-items: center;
      flex: 1 1 160px;
      min-width: 0;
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
    .ag-cl-search-clear:focus-visible { outline: 2px solid var(--cl-fg) !important; outline-offset: 1px; }
    .ag-cl-search-clear:active { transform: scale(0.97); }
    .ag-cl-search-clear[hidden] { display: none !important; }

    /* B 双轨错速 GPU 微弹幕舞台（无 mask-image，左右纯静态边缘遮罩 + 速度控制 + 直接发弹幕） */
    .ag-cl-b-wrap {
      position: relative;
      background-color: var(--cl-bg-stage);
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
      padding: 5px 14px 2px;
      font-size: 10.6px;
      color: var(--cl-fg-muted);
      flex-wrap: wrap;
    }
    .ag-cl-b-meta-left {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
      flex: 1 1 280px;
      flex-wrap: wrap;
    }
    .ag-cl-b-hint { display: inline-flex; align-items: center; gap: 5px; min-width: 0; white-space: nowrap; font-weight: 500; color: var(--cl-fg-2); }
    .ag-cl-b-guide {
      font-size: 10.4px;
      color: var(--cl-fg-muted);
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .ag-cl-b-meta-right {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
    }
    .ag-cl-speed-group {
      display: inline-flex;
      align-items: center;
      gap: 1px;
      padding: 2px;
      border-radius: 7px;
      border: 1px solid var(--cl-border);
      background: var(--cl-bg-card);
    }
    .ag-cl-speed-btn {
      appearance: none;
      border: none;
      background: transparent;
      color: var(--cl-fg-muted);
      font-family: inherit;
      font-size: 10px;
      font-weight: 500;
      font-variant-numeric: tabular-nums;
      height: 19px;
      padding: 0 6px;
      border-radius: 5px;
      cursor: pointer;
      outline: none !important;
      transition: background-color 120ms ease, color 120ms ease, transform 110ms ease;
    }
    .ag-cl-speed-btn:hover { color: var(--cl-fg); background: var(--cl-hover); }
    .ag-cl-speed-btn:focus-visible { outline: 2px solid var(--cl-fg) !important; outline-offset: 1px; }
    .ag-cl-speed-btn:active { transform: scale(0.97); }
    .ag-cl-speed-btn.is-active { background: var(--cl-primary-bg); color: var(--cl-primary-fg); font-weight: 500; }
    .ag-cl-b-pause-pill {
      display: inline-flex;
      align-items: center;
      height: 20px;
      padding: 0 7px;
      border-radius: 999px;
      border: 1px solid var(--cl-border);
      background: var(--cl-bg-card);
      color: var(--cl-fg-muted);
      font-size: 10px;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .ag-cl-b-wrap.is-hover-paused .ag-cl-b-pause-pill { border-color: var(--cl-amber-border); background: var(--cl-amber-bg); color: var(--cl-amber-fg); }
    .ag-cl-b-stage { position: relative; padding: 4px 0 6px; display: flex; flex-direction: column; gap: 5px; overflow: hidden; }
    .ag-cl-b-fade-l,
    .ag-cl-b-fade-r {
      position: absolute;
      top: 0;
      bottom: 0;
      width: 28px;
      pointer-events: none;
      z-index: 6;
    }
    .ag-cl-b-fade-l { left: 0; background: linear-gradient(to right, var(--cl-bg-stage), transparent); }
    .ag-cl-b-fade-r { right: 0; background: linear-gradient(to left, var(--cl-bg-stage), transparent); }
    .ag-cl-b-lane {
      position: relative;
      width: 100%;
      height: 32px;
      display: flex;
      align-items: center;
      overflow: hidden;
    }
    /* 弹幕轨道仅在社区页/悬浮卡真实展开可见且非隐藏/非暂停时激活动画，关闭或页面隐藏时彻底停帧 0 合成层 (#515) */
    .ag-cl-marquee-track {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding-left: 14px;
      width: max-content;
      will-change: auto;
      transform: translate3d(0, 0, 0);
      backface-visibility: hidden;
      contain: layout style;
      animation: none;
    }
    #${COMMUNITY_FULLPAGE_ID}:not([hidden]):not([data-cl-paused="true"]):not([data-cl-page-hidden="true"]) .ag-cl-marquee-track,
    #${COMMUNITY_FLOATING_CARD_ID}:not([hidden]):not([data-cl-paused="true"]):not([data-cl-page-hidden="true"]):not([data-collapsed="true"]) .ag-cl-marquee-track {
      will-change: transform;
      animation: ag-cl-marquee-x var(--ag-cl-dur, 42s) linear infinite;
    }
    .ag-cl-b-lane.is-slow .ag-cl-marquee-track { animation-delay: -6s; }
    .ag-cl-b-lane:hover .ag-cl-marquee-track,
    .ag-cl-pulse-vp:hover .ag-cl-marquee-track,
    [data-cl-paused="true"] .ag-cl-marquee-track { animation-play-state: paused; }
    #${COMMUNITY_FULLPAGE_ID}[hidden] .ag-cl-marquee-track,
    #${COMMUNITY_FLOATING_CARD_ID}[hidden] .ag-cl-marquee-track,
    #${COMMUNITY_FLOATING_CARD_ID}[data-collapsed="true"] .ag-cl-marquee-track,
    [data-collapsed="true"] .ag-cl-marquee-track,
    [data-cl-page-hidden="true"] .ag-cl-marquee-track,
    [data-cl-page-hidden="true"] .ag-cl-sync-spinner,
    [data-cl-page-hidden="true"] .ag-cl-live-dot::after,
    html[data-ag-idle-sleep="true"] #${COMMUNITY_FULLPAGE_ID} .ag-cl-marquee-track,
    html[data-ag-idle-sleep="true"] #${COMMUNITY_FLOATING_CARD_ID} .ag-cl-marquee-track {
      animation: none !important;
      animation-play-state: paused !important;
      will-change: auto !important;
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
      height: 28px;
      padding: 0 8px 0 6px;
      border-radius: 999px;
      border: 1px solid var(--cl-border);
      background: var(--cl-bg-card);
      color: var(--cl-fg);
      white-space: nowrap;
      cursor: pointer;
      box-shadow: none;
      transition: border-color 120ms ease, background-color 120ms ease;
    }
    .ag-cl-b-bubble:hover { border-color: var(--cl-border-strong); background: var(--cl-surface-hover); z-index: 4; }
    .ag-cl-b-bubble.is-fresh { border-color: var(--cl-emerald-border); }
    .ag-cl-b-bubble.is-danmaku-shot { border-color: var(--cl-fg); background: var(--cl-surface-hover); }
    .ag-cl-b-send-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
      padding: 4px 14px 7px;
      min-width: 0;
    }
    .ag-cl-b-send-input {
      flex: 1 1 140px;
      min-width: 0;
      height: 26px;
      padding: 0 10px;
      border-radius: 7px;
      border: 1px solid var(--cl-border);
      background: var(--cl-bg-card);
      color: var(--cl-fg);
      font-family: inherit;
      font-size: 11.2px;
      outline: none !important;
      box-shadow: none !important;
      transition: border-color 120ms ease, background-color 120ms ease;
    }
    .ag-cl-b-send-input::placeholder { color: var(--cl-fg-muted); }
    .ag-cl-b-send-input:focus { border-color: var(--cl-border-strong); background: var(--cl-bg-elev); }
    .ag-cl-b-send-btn {
      height: 26px;
      padding: 0 10px;
      font-size: 11px;
    }
    .ag-cl-pill-user { font-size: 11px; font-weight: 500; color: var(--cl-fg); white-space: nowrap; flex-shrink: 0; }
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
    .ag-cl-b-reply-pill:focus-visible { outline: 2px solid var(--cl-fg) !important; outline-offset: 1px; }
    .ag-cl-b-reply-pill:active { transform: scale(0.97); }

    /* 主体左右双栏工作区 */
    .ag-cl-hub-grid {
      flex: 1 1 0;
      min-height: 0;
      display: grid;
      grid-template-columns: minmax(340px, 382px) minmax(0, 1fr);
      overflow: hidden;
    }
    .ag-cl-hub-grid.is-left-collapsed {
      grid-template-columns: minmax(0, 1fr) !important;
    }
    .ag-cl-hub-grid.is-left-collapsed > .ag-cl-hub-left {
      display: none !important;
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
    .ag-cl-pane-head-left {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
      flex-wrap: wrap;
    }
    .ag-cl-pane-head-right {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
    }
    .ag-cl-pane-title { display: inline-flex; align-items: center; gap: 6px; font-size: 11.8px; font-weight: 500; color: var(--cl-fg); white-space: nowrap; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
    .ag-cl-pane-title > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
    .ag-cl-collapse-left-btn {
      appearance: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 26px;
      height: 26px;
      padding: 0;
      border-radius: 7px;
      border: 1px solid var(--cl-border);
      background: var(--cl-bg-elev);
      color: var(--cl-fg-2);
      cursor: pointer;
      flex-shrink: 0;
      outline: none !important;
      box-shadow: none !important;
      transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease, transform 110ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    .ag-cl-collapse-left-btn:hover {
      background: var(--cl-surface-hover);
      border-color: var(--cl-border-strong);
      color: var(--cl-fg);
    }
    .ag-cl-collapse-left-btn:focus-visible {
      border-color: var(--cl-border-strong) !important;
    }
    .ag-cl-collapse-left-btn:active {
      transform: scale(0.89);
    }
    .ag-cl-expand-left-btn {
      appearance: none;
      display: none;
      align-items: center;
      justify-content: center;
      gap: 5px;
      height: 24px;
      padding: 0 9px;
      border-radius: 999px;
      border: 1px solid var(--cl-border-strong);
      background: var(--cl-bg-elev);
      color: var(--cl-fg);
      font-family: inherit;
      font-size: 11px;
      font-weight: 500;
      line-height: 1;
      white-space: nowrap;
      cursor: pointer;
      flex-shrink: 0;
      outline: none !important;
      box-shadow: none !important;
      transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease, transform 110ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    .ag-cl-expand-left-btn[hidden] {
      display: none !important;
    }
    .ag-cl-hub-grid.is-left-collapsed .ag-cl-expand-left-btn:not([hidden]) {
      display: inline-flex;
    }
    .ag-cl-expand-left-btn:hover {
      background: var(--cl-surface-hover);
      border-color: var(--cl-fg);
      color: var(--cl-fg);
    }
    .ag-cl-expand-left-btn:focus-visible {
      border-color: var(--cl-fg) !important;
    }
    .ag-cl-expand-left-btn:active {
      transform: scale(0.92);
    }
    .ag-cl-expand-left-count {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 16px;
      height: 16px;
      padding: 0 5px;
      border-radius: 999px;
      background: var(--cl-divider);
      color: var(--cl-fg-2);
      font-size: 10px;
      font-variant-numeric: tabular-nums;
      line-height: 1;
    }

    /* 左栏顶部常驻「一键极速开话题」输入条 */
    .ag-cl-quick-topic-bar {
      display: flex;
      align-items: center;
      gap: 5px;
      padding: 7px 9px;
      border-bottom: 1px solid var(--cl-divider);
      background: var(--cl-bg-pane);
      flex-shrink: 0;
    }
    .ag-cl-quick-topic-input {
      flex: 1 1 auto;
      min-width: 0;
      height: 28px;
      padding: 0 9px;
      border-radius: 7px;
      border: 1px solid var(--cl-border);
      background: var(--cl-bg-input);
      color: var(--cl-fg);
      font-family: inherit;
      font-size: 11.2px;
      outline: none !important;
      box-shadow: none !important;
      transition: border-color 120ms ease, background-color 120ms ease;
    }
    .ag-cl-quick-topic-input::placeholder { color: var(--cl-fg-muted); }
    .ag-cl-quick-topic-input:focus { border-color: var(--cl-border-strong); background: var(--cl-bg-card); }
    .ag-cl-load-more-btn {
      width: 100%;
      margin-top: 4px;
      height: 30px;
      justify-content: center;
    }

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
      background: var(--cl-bg-card);
      color: var(--cl-fg);
      cursor: pointer;
      text-align: left;
      outline: none !important;
      transition: background-color 120ms ease, border-color 120ms ease;
    }
    .ag-cl-thread-card:hover { background: var(--cl-surface-hover); border-color: var(--cl-border-strong); }
    .ag-cl-thread-card.is-selected {
      background: var(--cl-selected-bg);
      border-color: var(--cl-border-strong);
      box-shadow: inset 3px 0 0 var(--cl-accent-bar);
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
      font-weight: 500;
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
      font-weight: 500;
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

    /* 右栏持久化视图容器与滚动区 */
    .ag-cl-right-view {
      flex: 1 1 0;
      min-height: 0;
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }
    .ag-cl-right-view[hidden] { display: none !important; }
    .ag-cl-detail-scroll-wrap {
      position: relative;
      flex: 1 1 0;
      min-height: 0;
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }
    .ag-cl-detail-scroll {
      flex: 1 1 0;
      min-height: 0;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      background: var(--cl-bg-pane);
    }
    .ag-cl-jump-bottom-pill {
      position: absolute;
      left: 50%;
      bottom: 10px;
      z-index: 12;
      appearance: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      height: 28px;
      padding: 0 12px;
      border-radius: 999px;
      background: var(--cl-bg-elev);
      border: 1px solid var(--cl-border-strong);
      color: var(--cl-fg);
      box-shadow: 0 6px 18px rgba(0, 0, 0, 0.32);
      font-family: inherit;
      font-size: 11.2px;
      font-weight: 500;
      line-height: 1;
      white-space: nowrap;
      cursor: pointer;
      outline: none !important;
      opacity: 0;
      pointer-events: none;
      transform: translate3d(-50%, 8px, 0);
      transition: opacity 150ms ease, transform 160ms cubic-bezier(0.22, 1, 0.36, 1), background-color 120ms ease, border-color 120ms ease, color 120ms ease;
      will-change: auto;
    }
    .ag-cl-jump-bottom-pill.is-compact {
      height: 24px;
      padding: 0 10px;
      bottom: 8px;
      font-size: 10.5px;
    }
    .ag-cl-jump-bottom-pill.is-visible {
      opacity: 1;
      pointer-events: auto;
      transform: translate3d(-50%, 0, 0);
      will-change: opacity, transform;
    }
    .ag-cl-jump-bottom-pill:hover {
      background: var(--cl-surface-hover);
      border-color: var(--cl-fg);
      color: var(--cl-fg);
    }
    .ag-cl-jump-bottom-pill:focus-visible {
      border-color: var(--cl-fg) !important;
    }
    .ag-cl-jump-bottom-pill:active,
    .ag-cl-jump-bottom-pill.is-visible:active {
      transform: translate3d(-50%, 0, 0) scale(0.91);
    }
    .ag-cl-stream-head-right {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
    }
    .ag-cl-stream-jump-bottom-btn {
      appearance: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      height: 24px;
      padding: 0 8px;
      border-radius: 7px;
      border: 1px solid var(--cl-border);
      background: var(--cl-bg-elev);
      color: var(--cl-fg-2);
      font-family: inherit;
      font-size: 10.6px;
      font-weight: 500;
      line-height: 1;
      white-space: nowrap;
      cursor: pointer;
      flex-shrink: 0;
      outline: none !important;
      box-shadow: none !important;
      transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease, transform 110ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    .ag-cl-stream-jump-bottom-btn:hover {
      background: var(--cl-surface-hover);
      border-color: var(--cl-border-strong);
      color: var(--cl-fg);
    }
    .ag-cl-stream-jump-bottom-btn:focus-visible {
      border-color: var(--cl-border-strong) !important;
    }
    .ag-cl-stream-jump-bottom-btn:active {
      transform: scale(0.92);
    }
    .ag-cl-stream-jump-bottom-btn[hidden] {
      display: none !important;
    }
    .ag-cl-comments-list {
      padding: 9px 14px 18px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    /* 右栏主楼卡（OP Card） */
    .ag-cl-op-card {
      padding: 12px 14px 10px;
      border-bottom: 1px solid var(--cl-divider);
      background: var(--cl-bg-card);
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
    .ag-cl-diff-add { color: var(--cl-emerald-fg); font-weight: 500; }
    .ag-cl-diff-del { color: var(--cl-rose-fg); font-weight: 500; }
    .ag-cl-diff-files { color: var(--cl-fg-muted); }
    .ag-cl-op-title {
      font-size: 14.5px;
      font-weight: 500;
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
      position: relative;
      font-size: 12.2px;
      color: var(--cl-fg-2);
      line-height: 1.56;
      word-break: break-word;
    }
    .ag-cl-op-body.is-collapsed {
      max-height: 120px;
      overflow: hidden;
    }
    .ag-cl-op-body.is-collapsed::after {
      content: "";
      position: absolute;
      left: 0;
      right: 0;
      bottom: 0;
      height: 44px;
      pointer-events: none;
      background: linear-gradient(to bottom, transparent, var(--cl-bg-pane));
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
      font-weight: 500;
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
    .ag-cl-msg-author { font-size: 11.6px; font-weight: 500; color: var(--cl-fg); }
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
      font-weight: 500;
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
    .ag-cl-state-title { display: inline-flex; align-items: center; gap: 7px; font-size: 12.2px; font-weight: 500; color: var(--cl-fg); }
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
      font-weight: 500;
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
      font-weight: 500;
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
    .ag-cl-ch-option.is-selected { background: var(--cl-hover); color: var(--cl-fg); font-weight: 500; }
    .ag-cl-ch-option-left { display: inline-flex; align-items: center; gap: 6px; min-width: 0; flex: 1 1 auto; }
    .ag-cl-ch-option-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .ag-cl-ch-option-sub { font-size: 10px; color: var(--cl-fg-muted); flex-shrink: 0; }
    .ag-cl-ch-check { color: var(--cl-emerald-fg); flex-shrink: 0; }

    .ag-cl-input,
    .ag-cl-media-input {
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
    .ag-cl-input::placeholder,
    .ag-cl-media-input::placeholder { color: var(--cl-fg-muted); }
    .ag-cl-input:focus,
    .ag-cl-input:focus-visible,
    .ag-cl-media-input:focus,
    .ag-cl-media-input:focus-visible { outline: none !important; box-shadow: none !important; border-color: var(--cl-border-strong) !important; background: var(--cl-surface-2); }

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
      font-weight: 500;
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
    .ag-cl-fc-lead { display: inline-flex; align-items: center; gap: 6px; min-width: 0; overflow: hidden; text-overflow: ellipsis; font-size: 11.4px; font-weight: 500; color: var(--cl-fg); white-space: nowrap; flex-shrink: 1; }
    .ag-cl-fc-unread {
      padding: 1px 6px;
      border-radius: 999px;
      background: var(--cl-emerald-bg);
      border: 1px solid var(--cl-emerald-border);
      color: var(--cl-emerald-fg);
      font-size: 10px;
      font-weight: 500;
      white-space: nowrap;
    }
    .ag-cl-pulse-vp {
      position: relative;
      flex: 1 1 auto;
      min-width: 0;
      height: 26px;
      overflow: hidden;
      display: flex;
      align-items: center;
    }
    .ag-cl-pulse-vp::before,
    .ag-cl-pulse-vp::after {
      content: "";
      position: absolute;
      top: 0;
      bottom: 0;
      width: 18px;
      pointer-events: none;
      z-index: 4;
    }
    .ag-cl-pulse-vp::before { left: 0; background: linear-gradient(to right, var(--cl-bg-card), transparent); }
    .ag-cl-pulse-vp::after { right: 0; background: linear-gradient(to left, var(--cl-bg-card), transparent); }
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
    .ag-cl-fc-tool-btn:focus-visible { outline: 2px solid var(--cl-fg) !important; outline-offset: 1px; }
    .ag-cl-fc-tool-btn:active { transform: scale(0.97); }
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
      transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease, transform 110ms ease;
    }
    .ag-cl-fc-close-btn:hover { background: var(--cl-rose-bg); border-color: var(--cl-rose-border); color: var(--cl-rose-fg); }
    .ag-cl-fc-close-btn:focus-visible { outline: 2px solid var(--cl-fg) !important; outline-offset: 1px; }
    .ag-cl-fc-close-btn:active { transform: scale(0.97); }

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
    .ag-cl-fc-op-mini-title { font-size: 11.4px; font-weight: 500; color: var(--cl-fg); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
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

    /* === 完整 GFM 富文本、图片/GIF 媒体框、代码块、表格与自绘任务清单 === */
    .ag-cl-md {
      display: flex;
      flex-direction: column;
      gap: 7px;
      font-size: 12.2px;
      line-height: 1.56;
      color: var(--cl-fg-2);
      word-break: break-word;
    }
    .ag-cl-md-p { margin: 0; }
    .ag-cl-md-h { margin: 4px 0 2px; font-weight: 500; color: var(--cl-fg); line-height: 1.35; }
    .ag-cl-md-h1 { font-size: 15px; border-bottom: 1px solid var(--cl-divider); padding-bottom: 4px; }
    .ag-cl-md-h2 { font-size: 13.8px; }
    .ag-cl-md-h3 { font-size: 12.8px; }
    .ag-cl-md-h4 { font-size: 12.2px; }
    .ag-cl-md-hr { border: none; border-top: 1px solid var(--cl-divider); margin: 4px 0; }
    .ag-cl-md-quote {
      margin: 2px 0;
      padding: 5px 10px;
      border-left: 3px solid var(--cl-border-strong);
      border-radius: 0 6px 6px 0;
      background: var(--cl-bg-input);
      color: var(--cl-fg-muted);
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .ag-cl-md-codeblock {
      border: 1px solid var(--cl-border);
      border-radius: 8px;
      background: var(--cl-bg-input);
      overflow: hidden;
    }
    .ag-cl-md-code-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 4px 9px;
      border-bottom: 1px solid var(--cl-divider);
      background: var(--cl-bg-card);
      font-size: 10.4px;
      color: var(--cl-fg-muted);
    }
    .ag-cl-md-code-lang {
      font-family: ui-monospace, "Cascadia Mono", "Consolas", monospace;
      text-transform: lowercase;
    }
    .ag-cl-md-code-copy {
      appearance: none;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      height: 20px;
      padding: 0 6px;
      border-radius: 5px;
      border: 1px solid var(--cl-border);
      background: var(--cl-bg-elev);
      color: var(--cl-fg-2);
      font-family: inherit;
      font-size: 10px;
      cursor: pointer;
      outline: none !important;
    }
    .ag-cl-md-code-copy:hover { background: var(--cl-surface-hover); color: var(--cl-fg); border-color: var(--cl-border-strong); }
    .ag-cl-md-pre {
      margin: 0;
      padding: 9px 11px;
      overflow-x: auto;
      font-family: ui-monospace, "Cascadia Mono", "Consolas", monospace;
      font-size: 11.4px;
      line-height: 1.48;
      color: var(--cl-fg);
      white-space: pre;
    }
    .ag-cl-md-inline-code {
      padding: 1px 5px;
      border-radius: 5px;
      border: 1px solid var(--cl-divider);
      background: var(--cl-bg-input);
      font-family: ui-monospace, "Cascadia Mono", "Consolas", monospace;
      font-size: 11.2px;
      color: var(--cl-fg);
    }
    .ag-cl-md-list { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 3px; }
    .ag-cl-md-task-item { list-style: none; margin-left: -18px; display: flex; align-items: flex-start; gap: 6px; }
    .ag-cl-md-task-box {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 14px;
      height: 14px;
      margin-top: 2px;
      border-radius: 3px;
      border: 1px solid var(--cl-border-strong);
      background: var(--cl-bg-input);
      color: var(--cl-primary-fg);
      flex-shrink: 0;
    }
    .ag-cl-md-task-box.is-checked { background: var(--cl-primary-bg); border-color: var(--cl-primary-bg); }
    .ag-cl-md-table-wrap { overflow-x: auto; border: 1px solid var(--cl-border); border-radius: 8px; }
    .ag-cl-md-table { width: 100%; border-collapse: collapse; font-size: 11.4px; }
    .ag-cl-md-table th,
    .ag-cl-md-table td { padding: 6px 9px; border-bottom: 1px solid var(--cl-divider); text-align: left; vertical-align: top; }
    .ag-cl-md-table th { background: var(--cl-bg-card); color: var(--cl-fg); font-weight: 500; }
    .ag-cl-md-table tr:last-child td { border-bottom: none; }
    .ag-cl-md-link { color: var(--cl-link-fg); text-decoration: underline; text-underline-offset: 2px; cursor: pointer; }
    .ag-cl-md-link:hover { color: var(--cl-fg); }
    .ag-cl-md-issue-ref {
      appearance: none;
      display: inline-flex;
      align-items: center;
      padding: 0 5px;
      border-radius: 5px;
      border: 1px solid var(--cl-border);
      background: var(--cl-bg-elev);
      color: var(--cl-fg);
      font-family: ui-monospace, "Cascadia Mono", "Consolas", monospace;
      font-size: 11px;
      font-weight: 500;
      cursor: pointer;
      outline: none !important;
    }
    .ag-cl-md-issue-ref:hover { border-color: var(--cl-border-strong); background: var(--cl-surface-hover); }
    .ag-cl-md-mention {
      display: inline-flex;
      padding: 0 5px;
      border-radius: 5px;
      background: var(--cl-bg-elev);
      border: 1px solid var(--cl-divider);
      color: var(--cl-fg);
      font-weight: 500;
      font-size: 11.2px;
    }
    .ag-cl-md-media-wrap {
      display: inline-flex;
      flex-direction: column;
      align-items: flex-start;
      max-width: 100%;
      margin: 2px 0;
    }
    .ag-cl-md-media {
      display: block;
      max-width: 100%;
      max-height: 360px;
      width: auto;
      height: auto;
      object-fit: contain;
      border-radius: 8px;
      border: 1px solid var(--cl-border);
      background: var(--cl-bg-input);
      cursor: zoom-in;
      transition: border-color 120ms ease;
    }
    .ag-cl-md-media:hover { border-color: var(--cl-border-strong); }
    .ag-cl-md-media-fallback {
      appearance: none;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 7px 10px;
      border-radius: 8px;
      border: 1px dashed var(--cl-border-strong);
      background: var(--cl-bg-input);
      color: var(--cl-fg-2);
      font-family: inherit;
      font-size: 11.2px;
      cursor: pointer;
      outline: none !important;
    }
    .ag-cl-md-media-fallback:hover { background: var(--cl-surface-hover); color: var(--cl-fg); }

    /* === 图片 / GIF 高清灯箱 Lightbox === */
    .ag-cl-lightbox {
      position: absolute;
      inset: 0;
      z-index: 95;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 12px;
      padding: 20px;
      background: rgba(10, 10, 12, 0.86);
    }
    .ag-cl-lightbox[hidden] { display: none !important; }
    .ag-cl-lightbox-img {
      max-width: min(92%, 1080px);
      max-height: calc(100% - 76px);
      object-fit: contain;
      border-radius: 10px;
      border: 1px solid rgba(255, 255, 255, 0.18);
      background: #141414;
      box-shadow: var(--cl-shadow-lg);
    }
    .ag-cl-lightbox-bar {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 6px 12px;
      border-radius: 999px;
      border: 1px solid rgba(255, 255, 255, 0.16);
      background: #1c1c1e;
      color: #f4f4f5;
      font-size: 11.4px;
      max-width: 90%;
    }
    .ag-cl-lightbox-cap { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 340px; }

    /* === 楼层多表情 Reactions 反应栏与微浮层 === */
    .ag-cl-msg-footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      margin-top: 6px;
      padding-top: 6px;
      border-top: 1px solid var(--cl-divider);
    }
    .ag-cl-reactions-bar {
      position: relative;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      flex-wrap: wrap;
    }
    .ag-cl-react-pill {
      appearance: none;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      height: 22px;
      padding: 0 7px;
      border-radius: 999px;
      border: 1px solid var(--cl-border);
      background: var(--cl-bg-elev);
      color: var(--cl-fg-2);
      font-family: inherit;
      font-size: 10.6px;
      font-weight: 500;
      font-variant-numeric: tabular-nums;
      cursor: pointer;
      outline: none !important;
      transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease;
    }
    .ag-cl-react-pill:hover { background: var(--cl-surface-hover); border-color: var(--cl-border-strong); color: var(--cl-fg); }
    .ag-cl-react-pill.is-reacted {
      background: var(--cl-surface-hover);
      border-color: var(--cl-fg);
      color: var(--cl-fg);
      font-weight: 500;
    }
    .ag-cl-react-add-btn {
      appearance: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 22px;
      height: 22px;
      border-radius: 999px;
      border: 1px solid var(--cl-border);
      background: transparent;
      color: var(--cl-fg-muted);
      cursor: pointer;
      outline: none !important;
    }
    .ag-cl-react-add-btn:hover { background: var(--cl-surface-hover); border-color: var(--cl-border-strong); color: var(--cl-fg); }
    .ag-cl-react-picker {
      position: absolute;
      bottom: calc(100% + 5px);
      left: 0;
      z-index: 55;
      display: inline-flex;
      align-items: center;
      gap: 3px;
      padding: 4px 5px;
      border-radius: 999px;
      border: 1px solid var(--cl-border-strong);
      background: var(--cl-bg-card);
      box-shadow: var(--cl-popover-shadow);
    }
    .ag-cl-react-picker[hidden] { display: none !important; }
    .ag-cl-react-pick-opt {
      appearance: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 3px;
      height: 24px;
      padding: 0 7px;
      border-radius: 999px;
      border: 1px solid transparent;
      background: transparent;
      color: var(--cl-fg-2);
      font-family: inherit;
      font-size: 10.4px;
      cursor: pointer;
      outline: none !important;
    }
    .ag-cl-react-pick-opt:hover { background: var(--cl-hover); border-color: var(--cl-border); color: var(--cl-fg); }

    /* === GitHub 同款富文本编辑器（Write/Preview + Markdown 工具条 + 贴图气泡 + 顶部 2x5 裸点阵拉伸把手） === */
    .ag-cl-composer.is-rich {
      position: relative;
      flex-direction: column;
      align-items: stretch;
      gap: 6px;
      padding: 8px 12px 9px;
      background: var(--cl-bg-card);
      border-top: 1px solid var(--cl-divider);
      transition: border-top-color 140ms ease;
    }
    .ag-cl-composer.is-rich:has(.ag-cl-composer-resize-grip:hover),
    .ag-cl-composer.is-rich.is-resizing {
      border-top-color: var(--cl-border-strong);
    }
    .ag-cl-composer.is-rich.is-resizing {
      user-select: none;
    }
    body.ag-cl-composer-resizing-global,
    body.ag-cl-composer-resizing-global * {
      cursor: ns-resize !important;
      user-select: none !important;
    }
    .ag-cl-composer-resize-grip {
      height: 14px;
      margin: -6px -12px 0;
      padding: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: ns-resize;
      user-select: none;
      touch-action: none;
      position: relative;
      flex-shrink: 0;
      background: transparent;
      border: none;
      border-radius: 0;
      color: var(--cl-fg-muted);
      outline: none !important;
    }
    .ag-cl-composer-resize-dots {
      display: block;
      width: 28px;
      height: 10px;
      color: var(--cl-fg-muted);
      opacity: 0.52;
      transform: scale(1);
      pointer-events: none;
      transition: opacity 120ms ease, color 120ms ease, transform 110ms ease;
    }
    .ag-cl-composer-resize-grip:hover .ag-cl-composer-resize-dots,
    .ag-cl-composer-resize-grip:focus-visible .ag-cl-composer-resize-dots {
      color: var(--cl-fg);
      opacity: 0.95;
      transform: scale(1.08);
    }
    .ag-cl-composer-resize-grip:active .ag-cl-composer-resize-dots,
    .ag-cl-composer.is-resizing .ag-cl-composer-resize-dots {
      color: var(--cl-fg);
      opacity: 1;
      transform: scale(0.93);
    }
    .ag-cl-editor-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .ag-cl-editor-tabs {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      padding: 2px;
      border-radius: 7px;
      border: 1px solid var(--cl-border);
      background: var(--cl-bg-input);
    }
    .ag-cl-editor-tab {
      appearance: none;
      height: 22px;
      padding: 0 9px;
      border: none;
      border-radius: 5px;
      background: transparent;
      color: var(--cl-fg-muted);
      font-family: inherit;
      font-size: 11px;
      font-weight: 500;
      cursor: pointer;
      outline: none !important;
      transition: background-color 120ms ease, color 120ms ease, transform 110ms ease;
    }
    .ag-cl-editor-tab:hover { color: var(--cl-fg); background: var(--cl-hover); }
    .ag-cl-editor-tab:focus-visible { outline: 2px solid var(--cl-fg) !important; outline-offset: 1px; }
    .ag-cl-editor-tab:active { transform: scale(0.97); }
    .ag-cl-editor-tab.is-active { background: var(--cl-bg-elev); color: var(--cl-fg); font-weight: 500; }
    .ag-cl-editor-toolbar {
      position: relative;
      display: inline-flex;
      align-items: center;
      gap: 3px;
      flex-wrap: wrap;
    }
    .ag-cl-tb-btn {
      appearance: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      height: 24px;
      min-width: 24px;
      padding: 0 6px;
      border-radius: 6px;
      border: 1px solid transparent;
      background: transparent;
      color: var(--cl-fg-muted);
      font-family: inherit;
      font-size: 10.6px;
      cursor: pointer;
      outline: none !important;
      transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease, transform 90ms ease;
    }
    .ag-cl-tb-btn:hover,
    .ag-cl-tb-btn.is-active,
    .ag-cl-tb-expand-btn.is-expanded { background: var(--cl-hover); border-color: var(--cl-border); color: var(--cl-fg); }
    .ag-cl-tb-btn:focus-visible { outline: 2px solid var(--cl-fg) !important; outline-offset: 1px; }
    .ag-cl-tb-btn:active { transform: scale(0.97); }
    .ag-cl-insert-media-pop {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 6px 8px;
      border-radius: 8px;
      border: 1px solid var(--cl-border-strong);
      background: var(--cl-bg-elev);
      flex-wrap: wrap;
    }
    .ag-cl-insert-media-pop[hidden] { display: none !important; }
    .ag-cl-paste-hint {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 5px 9px;
      border-radius: 7px;
      border: 1px solid var(--cl-border);
      background: var(--cl-bg-elev);
      color: var(--cl-fg-2);
      font-size: 11px;
      flex-wrap: wrap;
    }
    .ag-cl-paste-hint[hidden] { display: none !important; }
    .ag-cl-upload-file-input { display: none !important; }
    .ag-cl-composer.is-dragover,
    .ag-cl-field.is-dragover {
      border-color: var(--cl-border-strong);
      background: var(--cl-hover);
    }
    .ag-cl-field-head-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .ag-cl-drawer-media-ops {
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
    .ag-cl-upload-divider {
      width: 1px;
      height: 16px;
      background: var(--cl-divider);
      flex: 0 0 auto;
    }
    .ag-cl-md-editor {
      width: 100%;
      flex: 0 0 auto;
      min-height: 60px;
      max-height: 540px;
      padding: 8px 10px;
      height: 78px;
      line-height: 1.5;
      resize: none !important;
      overflow-y: auto;
      box-sizing: border-box;
    }
    .ag-cl-md-preview {
      min-height: 60px;
      max-height: 540px;
      overflow-y: auto;
      padding: 8px 10px;
      border-radius: 8px;
      border: 1px solid var(--cl-border);
      background: var(--cl-bg-input);
      box-sizing: border-box;
    }
    .ag-cl-md-preview[hidden],
    .ag-cl-md-editor[hidden] { display: none !important; }
    .ag-cl-editor-bottom {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .ag-cl-editor-bottom-left,
    .ag-cl-editor-bottom-right {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }
    .ag-cl-key-hint { font-size: 10.4px; color: var(--cl-fg-muted); }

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
    @media (max-width: 640px) {
      #${COMMUNITY_FULLPAGE_ID} .ag-cl-page-head,
      #${COMMUNITY_FULLPAGE_ID} .ag-cl-channel-bar {
        padding-left: 10px;
        padding-right: 10px;
      }
      #${COMMUNITY_FULLPAGE_ID} .ag-cl-search-wrap {
        width: 100%;
        flex-basis: 100%;
      }
      #${COMMUNITY_FULLPAGE_ID} .ag-cl-b-send-bar {
        padding-left: 10px;
        padding-right: 10px;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .ag-cl-live-dot::after,
      .ag-cl-marquee-track,
      .ag-cl-sync-pill.is-syncing .ag-cl-sync-spinner,
      .ag-cl-btn.is-refreshing .ag-cl-refresh-icon-wrap .ag-cl-ico-refresh,
      .ag-cl-btn.is-refreshing.is-spin-alt .ag-cl-refresh-icon-wrap .ag-cl-ico-refresh,
      .ag-cl-thread-list.is-syncing-subtle,
      .ag-cl-detail-scroll.is-syncing-subtle .ag-cl-op-card,
      .ag-cl-comments-list.is-syncing-subtle,
      .ag-cl-stream.is-syncing-subtle { animation: none !important; }
      .ag-cl-seg-thumb,
      .ag-cl-toast,
      .ag-cl-btn,
      .ag-cl-seg-btn,
      .ag-cl-speed-btn,
      .ag-cl-sync-pill,
      .ag-cl-help-btn,
      .ag-cl-banner-close,
      .ag-cl-x-icon-btn,
      .ag-cl-search-clear,
      .ag-cl-b-reply-pill,
      .ag-cl-editor-tab,
      .ag-cl-tb-btn,
      .ag-cl-fc-tool-btn,
      .ag-cl-fc-close-btn,
      .ag-cl-collapse-left-btn,
      .ag-cl-expand-left-btn,
      .ag-cl-jump-bottom-pill,
      .ag-cl-stream-jump-bottom-btn { transition: none !important; }
      .ag-cl-btn:active,
      .ag-cl-seg-btn:active,
      .ag-cl-speed-btn:active,
      .ag-cl-sync-pill:active,
      .ag-cl-help-btn:active,
      .ag-cl-banner-close:active,
      .ag-cl-x-icon-btn:active,
      .ag-cl-search-clear:active,
      .ag-cl-b-reply-pill:active,
      .ag-cl-editor-tab:active,
      .ag-cl-tb-btn:active,
      .ag-cl-fc-tool-btn:active,
      .ag-cl-fc-close-btn:active,
      .ag-cl-collapse-left-btn:active,
      .ag-cl-expand-left-btn:active,
      .ag-cl-stream-jump-bottom-btn:active { transform: none !important; }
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
      const isOuterSidebarCandidate = tag === 'ASIDE'
        || tid === 'left-sidebar'
        || /\bbg-sidebar\b/.test(cls);
      if (isOuterSidebarCandidate || tid.includes('sidebar')) {
        if (!firstSidebar) firstSidebar = cur;
        if (
          isOuterSidebarCandidate
          || cur.querySelector?.('[data-sidebar-section-drop-id], [data-session-id], [data-cascade-id], [data-testid="conversation-list-sidebar"]')
        ) {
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
    if (!segRoot) {
      return { sync: () => {}, syncActive: () => {}, dispose: () => {} };
    }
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
    const onClick = () => {
      hoveredBtn = null;
      schedule(getActive(), false);
    };
    segRoot.addEventListener('pointerover', onOver);
    segRoot.addEventListener('pointerleave', onLeave);
    segRoot.addEventListener('click', onClick);
    schedule(getActive(), false);

    let ro = null;
    if (typeof win?.ResizeObserver === 'function') {
      ro = new win.ResizeObserver(() => schedule(hoveredBtn || getActive(), Boolean(hoveredBtn)));
      ro.observe(segRoot);
    }
    const dispose = () => {
      if (rafId && typeof win?.cancelAnimationFrame === 'function') win.cancelAnimationFrame(rafId);
      segRoot.removeEventListener('pointerover', onOver);
      segRoot.removeEventListener('pointerleave', onLeave);
      segRoot.removeEventListener('click', onClick);
      try { ro?.disconnect?.(); } catch { }
    };
    return {
      sync: (btn, mag) => schedule(btn, mag),
      syncActive: () => schedule(getActive(), false),
      dispose
    };
  }

  function parseGithubLastPage(linkHeader) {
    const raw = String(linkHeader || '');
    if (!raw) return 1;
    const m = raw.match(/[?&]page=(\d+)[^>]*>;\s*rel="last"/i);
    if (!m || !m[1]) return 1;
    const n = Number(m[1]);
    return Number.isInteger(n) && n >= 1 ? n : 1;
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

  function createCommunityLoungeController(deps = {}) {
    const doc = deps.document || (typeof document !== 'undefined' ? document : null);
    const win = deps.window || (typeof window !== 'undefined' ? window : null);
    const storage = deps.storage || (() => { try { return win?.localStorage || localStorage; } catch { return null; } })();
    const apiBaseUrl = String(deps.apiBaseUrl || DEFAULT_API_BASE).replace(/\/+$/, '');
    let lang = String(deps.lang || 'zh-CN');
    let disposed = false;
    let sidebarEntryVisible = deps.sidebarEntryVisible !== false;
    const controllerInstanceId = `cl-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    let adoptedExistingBtn = false;
    let boundClickBtnEl = null;
    const handledClickEvents = typeof WeakSet === 'function' ? new WeakSet() : null;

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

    const ux21 = (key, vars = null) => {
      const i18nKey = `communityLounge.${key}`;
      const fromI18n = tx(i18nKey, vars);
      if (fromI18n && fromI18n !== i18nKey && fromI18n !== FALLBACK_EN[i18nKey]) {
        return fromI18n;
      }
      const lk21 = resolveUxLocaleKey21(lang);
      const pack21 = EXTRA_UX_I18N_21[lk21] || EXTRA_UX_I18N_21.en;
      const tpl = pack21[key] || EXTRA_UX_I18N_21.en[key] || fromI18n || key;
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

    const openExternalSafe = (url, allowAnyHttps = false) => {
      const target = String(url || '').trim();
      const valid = allowAnyHttps ? SAFE_HTTPS_LINK_RE.test(target) : SAFE_URL_RE.test(target);
      if (!valid) return false;

      if (typeof deps.onOpenExternal === 'function') {
        try {
          const out = deps.onOpenExternal(target);
          if (out === false) {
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

    const cachedIndex = safeStorageGet(storage, STORAGE_KEYS.INDEX_CACHE);
    const cachedThreadsMapRaw = safeStorageGet(storage, STORAGE_KEYS.THREAD_CACHE);
    const persistedVotes = safeStorageGet(storage, STORAGE_KEYS.VOTES) || {};
    const persistedGeom = safeStorageGet(storage, STORAGE_KEYS.CARD_GEOM) || {};
    const persistedSpeedRaw = Number(safeStorageGet(storage, STORAGE_KEYS.TICKER_SPEED));
    const initialTickerSpeed = TICKER_SPEED_OPTIONS.includes(persistedSpeedRaw) ? persistedSpeedRaw : 1;
    const persistedComposerHeightRaw = Number(safeStorageGet(storage, STORAGE_KEYS.COMPOSER_HEIGHT));
    const initialComposerHeight = Number.isFinite(persistedComposerHeightRaw)
      && persistedComposerHeightRaw >= COMPOSER_MIN_HEIGHT
      && persistedComposerHeightRaw <= COMPOSER_MAX_HEIGHT
      ? Math.round(persistedComposerHeightRaw)
      : COMPOSER_DEFAULT_HEIGHT;
    const persistedLeftCollapsedRaw = safeStorageGet(storage, STORAGE_KEYS.LEFT_COLLAPSED);
    const initialLeftPaneCollapsed = persistedLeftCollapsedRaw === true || persistedLeftCollapsedRaw === 'true';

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
      syncStatus: hydratedThreads.length ? 'synced' : 'idle',
      syncError: '',
      errorCategory: null,
      rateLimit: null,
      cachedFallback: false,
      cachedAtMs: Number.isFinite(Number(cachedIndex?.syncedAt)) ? Number(cachedIndex.syncedAt) : 0,
      authExpiredDegraded: false,
      retryAttempt: 0,
      nextRetryAtMs: 0,
      filterTab: 'all',
      floatingFilter: 'all',
      searchQuery: '',
      activeThreadNumber: defaultActiveNum,
      activeThreadStatus: threadDetailsMap.has(defaultActiveNum) ? 'synced' : 'idle',
      activeThreadError: '',
      commentSort: 'asc',
      rightMode: 'thread',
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
      authPromptContext: 'comment',
      authInProgress: false,
      authSessionId: '',
      authUserCode: '',
      authVerificationUri: '',
      pendingAction: null,
      localLikedIds: (persistedVotes.comments && typeof persistedVotes.comments === 'object') ? { ...persistedVotes.comments } : {},
      localReactedKeys: (persistedVotes.reacted && typeof persistedVotes.reacted === 'object') ? { ...persistedVotes.reacted } : {},
      bannerDismissed: false,
      leftPaneCollapsed: initialLeftPaneCollapsed,
      tickerSpeed: initialTickerSpeed,
      renderedThreadLimit: LEFT_LIST_PAGE_SIZE,
      composerMode: 'write',
      composerEditorHeight: initialComposerHeight,
      insertMediaOpen: false,
      pasteImageHintVisible: false,
      quickTopicDraft: '',
      danmakuDraft: '',
      danmakuShots: [],
      lightboxOpen: false,
      lightboxSrc: '',
      lightboxAlt: ''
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
        threads: storeState.threads.slice(0, 120),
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
          comments: (entry.comments || []).slice(-THREAD_CACHE_COMMENT_LIMIT),
          totalComments: entry.totalComments || 0,
          syncedAt: entry.syncedAt || 0,
          etag: entry.etag || ''
        };
      }
      safeStorageSet(storage, STORAGE_KEYS.THREAD_CACHE, obj);
    }

    function persistLocalLikes() {
      safeStorageSet(storage, STORAGE_KEYS.VOTES, {
        comments: storeState.localLikedIds,
        reacted: storeState.localReactedKeys
      });
    }

    function persistTickerSpeed() {
      safeStorageSet(storage, STORAGE_KEYS.TICKER_SPEED, storeState.tickerSpeed);
    }

    function persistComposerHeight(heightPx) {
      const clamped = Math.max(COMPOSER_MIN_HEIGHT, Math.min(COMPOSER_MAX_HEIGHT, Math.round(Number(heightPx) || COMPOSER_DEFAULT_HEIGHT)));
      storeState.composerEditorHeight = clamped;
      safeStorageSet(storage, STORAGE_KEYS.COMPOSER_HEIGHT, clamped);
    }

    function clearPersistedComposerHeight() {
      storeState.composerEditorHeight = COMPOSER_DEFAULT_HEIGHT;
      try {
        if (storage && typeof storage.removeItem === 'function') {
          storage.removeItem(STORAGE_KEYS.COMPOSER_HEIGHT);
        }
      } catch { }
    }

    function persistLeftPaneCollapsed() {
      safeStorageSet(storage, STORAGE_KEYS.LEFT_COLLAPSED, Boolean(storeState.leftPaneCollapsed));
    }

    const REFRESH_SPIN_TURN_MS = 540;
    const REFRESH_DONE_FEEDBACK_MS = 400;
    const activeRefreshTimers = new Set();
    const refreshBtnStateMap = new WeakMap();
    let activeSubtleIndexSyncCount = 0;
    const activeSubtleThreadSyncNums = new Set();

    function isReducedMotionPreferred() {
      try {
        return Boolean(win?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
      } catch {
        return false;
      }
    }

    function clearAllRefreshTimers() {
      for (const tid of Array.from(activeRefreshTimers)) {
        try { clearTimeout(tid); } catch { }
      }
      activeRefreshTimers.clear();
    }

    function mountRefreshIconSlot(btn, iconSize = 12) {
      if (!btn || !doc) return null;
      let wrap = btn.querySelector?.('.ag-cl-refresh-icon-wrap') || null;
      if (!wrap) {
        wrap = doc.createElement('span');
        wrap.className = 'ag-cl-refresh-icon-wrap';
        wrap.setAttribute('aria-hidden', 'true');
        wrap.appendChild(createSvg(doc, 'refresh', iconSize, 'ag-cl-ico-refresh'));
        wrap.appendChild(createSvg(doc, 'check', iconSize, 'ag-cl-ico-done'));
        if (btn.firstChild) btn.insertBefore(wrap, btn.firstChild);
        else btn.appendChild(wrap);
      }
      if (!btn.hasAttribute('data-refresh-state')) {
        btn.setAttribute('data-refresh-state', 'idle');
      }
      return wrap;
    }

    function triggerSmoothRefreshButton(btn, taskFn) {
      if (!btn || typeof taskFn !== 'function') {
        return Promise.resolve(typeof taskFn === 'function' ? taskFn() : null);
      }
      let st = refreshBtnStateMap.get(btn);
      if (st && st.phase === 'spinning' && st.promise) {
        return st.promise;
      }
      if (st) {
        if (st.turnTimer) {
          clearTimeout(st.turnTimer);
          activeRefreshTimers.delete(st.turnTimer);
          st.turnTimer = null;
        }
        if (st.doneTimer) {
          clearTimeout(st.doneTimer);
          activeRefreshTimers.delete(st.doneTimer);
          st.doneTimer = null;
        }
      } else {
        st = { phase: 'idle', turnTimer: null, doneTimer: null, promise: null };
        refreshBtnStateMap.set(btn, st);
      }

      const reduced = isReducedMotionPreferred();
      st.phase = 'spinning';
      btn.classList.remove('is-refresh-done', 'is-spin-alt');
      if (!reduced) btn.classList.add('is-refreshing');
      btn.setAttribute('data-refresh-state', 'spinning');

      let settled = false;
      let succeeded = true;

      const enterDoneOrIdle = () => {
        if (disposed) return;
        btn.classList.remove('is-refreshing', 'is-spin-alt');
        if (!succeeded) {
          st.phase = 'idle';
          btn.classList.remove('is-refresh-done');
          btn.setAttribute('data-refresh-state', 'idle');
          return;
        }
        st.phase = 'done';
        btn.classList.add('is-refresh-done');
        btn.setAttribute('data-refresh-state', 'done');
        const dt = setTimeout(() => {
          activeRefreshTimers.delete(dt);
          if (st.doneTimer === dt) st.doneTimer = null;
          if (disposed || st.phase !== 'done') return;
          st.phase = 'idle';
          btn.classList.remove('is-refresh-done');
          btn.setAttribute('data-refresh-state', 'idle');
        }, REFRESH_DONE_FEEDBACK_MS);
        activeRefreshTimers.add(dt);
        st.doneTimer = dt;
      };

      const scheduleTurnTick = () => {
        const tt = setTimeout(() => {
          activeRefreshTimers.delete(tt);
          if (st.turnTimer === tt) st.turnTimer = null;
          if (disposed || st.phase !== 'spinning') return;
          if (!settled) {
            btn.classList.toggle('is-spin-alt');
            scheduleTurnTick();
            return;
          }
          enterDoneOrIdle();
        }, REFRESH_SPIN_TURN_MS);
        activeRefreshTimers.add(tt);
        st.turnTimer = tt;
      };

      if (!reduced) {
        scheduleTurnTick();
      }

      const runPromise = (async () => {
        try {
          const res = await taskFn();
          if (res && typeof res === 'object' && res.ok === false && !res.stale) {
            succeeded = false;
          }
          return res;
        } catch (err) {
          succeeded = false;
          throw err;
        } finally {
          settled = true;
          st.promise = null;
          if (reduced && !disposed && st.phase === 'spinning') {
            enterDoneOrIdle();
          }
        }
      })();

      st.promise = runPromise;
      return runPromise;
    }

    function syncSubtleLoadingSurfaces() {
      const indexSubtle = activeSubtleIndexSyncCount > 0 && storeState.threads.length > 0;
      const curNum = Number(storeState.activeThreadNumber || 0);
      const threadSubtle = curNum > 0 && activeSubtleThreadSyncNums.has(curNum);
      if (pageShell?.threadListEl) {
        pageShell.threadListEl.classList.toggle('is-syncing-subtle', indexSubtle);
      }
      if (pageShell?.detailScroll) {
        pageShell.detailScroll.classList.toggle('is-syncing-subtle', threadSubtle);
      }
      if (pageShell?.commentsListHost) {
        pageShell.commentsListHost.classList.toggle('is-syncing-subtle', threadSubtle);
      }
      if (floatingEl) {
        const fcStream = floatingEl.querySelector?.('.ag-cl-stream');
        if (fcStream) fcStream.classList.toggle('is-syncing-subtle', threadSubtle || indexSubtle);
      }
    }

    function syncScrollBottomPillVisibility(scrollEl, pillEl) {
      if (!scrollEl || !pillEl) return false;
      const distToBottom = Math.max(0, (scrollEl.scrollHeight || 0) - (scrollEl.scrollTop || 0) - (scrollEl.clientHeight || 0));
      const shouldShow = distToBottom > 64;
      const hasCls = pillEl.classList.contains('is-visible');
      if (shouldShow && !hasCls) {
        pillEl.classList.add('is-visible');
      } else if (!shouldShow && hasCls) {
        pillEl.classList.remove('is-visible');
      }
      const nextAria = shouldShow ? 'false' : 'true';
      if (pillEl.getAttribute('aria-hidden') !== nextAria) {
        pillEl.setAttribute('aria-hidden', nextAria);
      }
      return shouldShow;
    }

    function jumpScrollContainerToBottom(scrollEl, pillEl) {
      if (!scrollEl) return;
      const maxScroll = Math.max(0, (scrollEl.scrollHeight || 0) - (scrollEl.clientHeight || 0));
      const dist = Math.max(0, maxScroll - (scrollEl.scrollTop || 0));
      if (dist > 3200) {
        scrollEl.scrollTop = Math.max(0, maxScroll - 700);
      }
      if (typeof scrollEl.scrollTo === 'function') {
        try {
          scrollEl.scrollTo({ top: scrollEl.scrollHeight, behavior: 'smooth' });
        } catch {
          scrollEl.scrollTop = scrollEl.scrollHeight;
        }
      } else {
        scrollEl.scrollTop = scrollEl.scrollHeight;
      }
      if (pillEl) syncScrollBottomPillVisibility(scrollEl, pillEl);
    }

    function buildExpandLeftPaneBtn() {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'ag-cl-expand-left-btn';
      btn.setAttribute('data-testid', 'ag-cl-expand-left-btn');
      btn.setAttribute('data-action', 'expand-left-pane');
      const tip = ux21('expandTopicList');
      btn.setAttribute('aria-label', tip);
      btn.setAttribute('title', tip);
      btn.hidden = !storeState.leftPaneCollapsed;
      btn.appendChild(createSvg(doc, 'sidebarExpand', 13));
      const lbl = doc.createElement('span');
      lbl.className = 'ag-cl-expand-left-label';
      lbl.textContent = ux21('topicsShort');
      btn.appendChild(lbl);
      const cnt = doc.createElement('span');
      cnt.className = 'ag-cl-expand-left-count';
      cnt.textContent = String(storeState.threads.length);
      btn.appendChild(cnt);
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        setLeftPaneCollapsed(false);
      });
      return btn;
    }

    function syncLeftPaneCollapsedView() {
      if (!pageShell) return;
      const collapsed = Boolean(storeState.leftPaneCollapsed);
      if (pageShell.hubGrid) {
        pageShell.hubGrid.classList.toggle('is-left-collapsed', collapsed);
        pageShell.hubGrid.setAttribute('data-left-collapsed', collapsed ? 'true' : 'false');
      }
      const expandTip = ux21('expandTopicList');
      const topicsLbl = ux21('topicsShort');
      const totalStr = String(storeState.threads.length);
      const expandBtns = Array.from(pageShell.pg?.querySelectorAll?.('[data-testid="ag-cl-expand-left-btn"]') || []);
      for (const b of expandBtns) {
        b.hidden = !collapsed;
        b.setAttribute('aria-label', expandTip);
        b.setAttribute('title', expandTip);
        const lNode = b.querySelector?.('.ag-cl-expand-left-label');
        if (lNode) lNode.textContent = topicsLbl;
        const cNode = b.querySelector?.('.ag-cl-expand-left-count');
        if (cNode) cNode.textContent = totalStr;
      }
      pageShell.syncDetailScrollBottomPill?.();
    }

    function setLeftPaneCollapsed(nextCollapsed) {
      const normalized = Boolean(nextCollapsed);
      if (storeState.leftPaneCollapsed === normalized && pageShell?.hubGrid?.classList?.contains?.('is-left-collapsed') === normalized) {
        return normalized;
      }
      storeState.leftPaneCollapsed = normalized;
      persistLeftPaneCollapsed();
      syncLeftPaneCollapsedView();
      return normalized;
    }

    function toggleLeftPaneCollapsed() {
      return setLeftPaneCollapsed(!storeState.leftPaneCollapsed);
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
      let latestObj = threadObj;
      if (idx >= 0) {
        const prev = storeState.threads[idx];
        const merged = {
          ...prev,
          ...threadObj,
          headLabel: threadObj.headLabel || prev.headLabel || '',
          baseRef: threadObj.baseRef || prev.baseRef || '',
          additions: threadObj.additions !== null ? threadObj.additions : prev.additions,
          deletions: threadObj.deletions !== null ? threadObj.deletions : prev.deletions,
          changedFiles: threadObj.changedFiles !== null ? threadObj.changedFiles : prev.changedFiles
        };
        merged._searchText = buildThreadSearchText(merged);
        storeState.threads[idx] = merged;
        latestObj = merged;
      } else {
        if (typeof threadObj._searchText !== 'string') {
          threadObj._searchText = buildThreadSearchText(threadObj);
        }
        storeState.threads.unshift(threadObj);
      }
      if (recentlyCreatedThreads.has(latestObj.number)) {
        const entry = recentlyCreatedThreads.get(latestObj.number);
        if (entry) {
          recentlyCreatedThreads.set(latestObj.number, { thread: latestObj, expiresAt: entry.expiresAt });
        }
      }
      storeState.threads = sortThreadsList(storeState.threads);
      recomputeOpenCounters();
    }

    function getActiveThreadSummary() {
      const num = storeState.activeThreadNumber;
      if (num == null) return null;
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
      if (storeState.activeThreadNumber == null) return [];
      const entry = threadDetailsMap.get(storeState.activeThreadNumber);
      const list = Array.isArray(entry?.comments) ? [...entry.comments] : [];
      if (storeState.commentSort === 'desc') {
        list.sort((a, b) => (b.createdMs - a.createdMs) || (b.commentId - a.commentId));
      } else {
        list.sort((a, b) => (a.createdMs - b.createdMs) || (a.commentId - b.commentId));
      }
      return list;
    }

    const RECENTLY_CREATED_TTL_MS = 180 * 1000;
    const POST_CREATE_SYNC_DELAY_MS = 2500;
    const recentlyCreatedThreads = new Map();
    const postCreateSyncTimers = new Set();
    let inFlightIndexPromise = null;
    let indexSyncSeq = 0;
    let requestSeq = 0;
    let activeThreadSelectionEpoch = 0;
    const threadLoadSeqByNum = new Map();
    const inFlightThreadLoadByNum = new Map();
    const threadMutationEpochByNum = new Map();
    let autoSyncTimer = null;
    let rateLimitCountdownTimer = null;
    let authPollTimer = null;
    let frontendCanonicalRepoPrefix = '';

    function bumpThreadMutationEpoch(num) {
      const n = Number(num);
      if (!Number.isInteger(n) || n <= 0) return 0;
      const next = (threadMutationEpochByNum.get(n) || 0) + 1;
      threadMutationEpochByNum.set(n, next);
      return next;
    }

    function mergeReactionsPreservingMax(remoteRaw, localRaw) {
      const remoteMap = normalizeReactionsMap(remoteRaw);
      const localMap = normalizeReactionsMap(localRaw);
      const merged = {};
      for (const def of REACTION_DEFS) {
        merged[def.id] = Math.max(remoteMap[def.id] || 0, localMap[def.id] || 0);
      }
      return merged;
    }

    function mergeCommentsPreservingMutations(remoteComments, localComments) {
      const byKey = new Map();
      const keyOf = (c) => (c?.id || (Number(c?.commentId) > 0 ? `gh-${c.commentId}` : ''));
      for (const rc of (Array.isArray(remoteComments) ? remoteComments : [])) {
        const k = keyOf(rc);
        if (k) byKey.set(k, rc);
      }
      for (const lc of (Array.isArray(localComments) ? localComments : [])) {
        const k = keyOf(lc);
        if (!k) continue;
        const existingRemote = byKey.get(k);
        if (!existingRemote) {
          byKey.set(k, lc);
          continue;
        }
        const mergedReactions = mergeReactionsPreservingMax(existingRemote.reactions, lc.reactions);
        const mergedReactionsCount = Math.max(
          Number(existingRemote.reactionsCount) || 0,
          Number(lc.reactionsCount) || 0,
          sumReactionsMap(mergedReactions)
        );
        byKey.set(k, {
          ...existingRemote,
          reactions: mergedReactions,
          reactionsCount: mergedReactionsCount,
          isFresh: Boolean(existingRemote.isFresh || lc.isFresh)
        });
      }
      return Array.from(byKey.values())
        .sort((a, b) => (a.createdMs - b.createdMs) || (a.commentId - b.commentId));
    }

    function mergeThreadPreservingMutations(remoteThread, localThread, mergedCommentCount) {
      if (!remoteThread && !localThread) return null;
      if (!remoteThread) return localThread;
      if (!localThread) return remoteThread;
      const mergedReactions = mergeReactionsPreservingMax(remoteThread.reactions, localThread.reactions);
      const mergedReactionsCount = Math.max(
        Number(remoteThread.reactionsCount) || 0,
        Number(localThread.reactionsCount) || 0,
        sumReactionsMap(mergedReactions)
      );
      const merged = {
        ...remoteThread,
        reactions: mergedReactions,
        reactionsCount: mergedReactionsCount,
        commentsCount: Math.max(
          Number(remoteThread.commentsCount) || 0,
          Number(localThread.commentsCount) || 0,
          Number(mergedCommentCount) || 0
        ),
        updatedMs: Math.max(Number(remoteThread.updatedMs) || 0, Number(localThread.updatedMs) || 0)
      };
      merged._searchText = buildThreadSearchText(merged);
      return merged;
    }

    function pruneExpiredRecentlyCreated(nowMs = Date.now()) {
      for (const [num, entry] of Array.from(recentlyCreatedThreads.entries())) {
        if (!entry || entry.expiresAt <= nowMs) {
          recentlyCreatedThreads.delete(num);
        }
      }
    }

    function clearSearchQueryAndInputDom() {
      cancelSearchDebounceTimer();
      storeState.searchQuery = '';
      if (pageShell?.searchInput) {
        pageShell.searchInput.value = '';
      }
      if (pageShell?.searchClearBtn) {
        pageShell.searchClearBtn.hidden = true;
      }
      const fallbackSearch = pageEl?.querySelector?.('[data-action="search-threads"]');
      if (fallbackSearch && fallbackSearch.value) {
        fallbackSearch.value = '';
      }
    }

    function ensureCreatedThreadVisibleInFilters(kind, threadNum) {
      if (kind === 'issue') {
        if (storeState.filterTab === 'prs' || storeState.filterTab === 'closed') {
          storeState.filterTab = 'all';
        }
        if (storeState.floatingFilter === 'prs') {
          storeState.floatingFilter = 'all';
        }
      } else if (kind === 'pr') {
        if (storeState.filterTab === 'issues' || storeState.filterTab === 'closed') {
          storeState.filterTab = 'all';
        }
        if (storeState.floatingFilter === 'issues') {
          storeState.floatingFilter = 'all';
        }
      }
      clearSearchQueryAndInputDom();
      const visibleList = getFilteredThreads(storeState.filterTab, '');
      if (!visibleList.some((t) => t.number === threadNum)) {
        storeState.filterTab = 'all';
      }
    }

    function revealAndFocusCreatedThread(threadNum, surfaceEl) {
      const listEl = pageShell?.threadListEl || pageEl?.querySelector?.('.ag-cl-thread-list') || null;
      if (listEl) {
        try { listEl.scrollTop = 0; } catch { }
        const card = listEl.querySelector?.(`[data-thread-number="${threadNum}"]`) || null;
        if (card && typeof card.scrollIntoView === 'function') {
          try { card.scrollIntoView({ block: 'nearest' }); } catch { }
        }
      }

      const focusReplyInput = () => {
        if (disposed || storeState.rightMode !== 'thread' || storeState.activeThreadNumber !== threadNum) return;
        const activeSurface = (surfaceEl && !surfaceEl.hidden && surfaceEl.isConnected !== false)
          ? surfaceEl
          : (viewState.fullPageOpen ? pageEl : (viewState.floatingOpen ? floatingEl : null));
        if (!activeSurface || activeSurface.hidden) return;
        const textarea = activeSurface.querySelector?.(`textarea[data-composer-thread="${threadNum}"]`)
          || activeSurface.querySelector?.('textarea[data-composer-thread]')
          || null;
        if (textarea && !textarea.hidden && typeof textarea.focus === 'function') {
          try { textarea.focus(); } catch { }
        }
      };

      focusReplyInput();
      Promise.resolve().then(focusReplyInput);
    }

    function schedulePostCreateBackgroundSync(threadNum) {
      const rawDelay = Number(deps.postCreateSyncDelayMs);
      const delayMs = Number.isFinite(rawDelay) ? Math.max(0, rawDelay) : POST_CREATE_SYNC_DELAY_MS;
      const timerId = setTimeout(() => {
        postCreateSyncTimers.delete(timerId);
        if (disposed) return;
        void loadThread(threadNum, { force: true, silent: true });
        void syncHubIndex({ force: true, silent: true });
      }, delayMs);
      if (timerId && typeof timerId.unref === 'function') {
        timerId.unref();
      }
      postCreateSyncTimers.add(timerId);
    }

    function getFetchImpl() {
      if (typeof deps.fetch === 'function') return deps.fetch;
      if (typeof win?.fetch === 'function') return win.fetch.bind(win);
      if (typeof fetch === 'function') return fetch;
      return null;
    }

    function getFrontendRepoApiBase() {
      if (frontendCanonicalRepoPrefix) return `${apiBaseUrl}${frontendCanonicalRepoPrefix}`;
      return `${apiBaseUrl}/repos/${REPO_FULL_NAME}`;
    }

    async function fetchJsonDirect(url, etagValue = '', force = false) {
      const fetchFn = getFetchImpl();
      if (!fetchFn) {
        return {
          ok: false,
          status: 0,
          etag: '',
          linkHeader: '',
          rateLimit: parseFrontendRateLimitHeaders({}),
          errorCategory: 'network_offline',
          data: null
        };
      }
      const headers = { Accept: 'application/vnd.github+json' };
      if (!force && etagValue) headers['If-None-Match'] = etagValue;
      const controller = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = controller ? setTimeout(() => { try { controller.abort(); } catch { } }, 9000) : null;
      try {
        const resp = await fetchFn(url, {
          method: 'GET',
          headers,
          redirect: 'follow',
          signal: controller ? controller.signal : undefined
        });
        const nextEtag = resp?.headers?.get?.('etag') || '';
        const linkHeader = resp?.headers?.get?.('link') || '';
        const rateLimit = parseFrontendRateLimitHeaders(resp?.headers);
        if (typeof resp?.url === 'string' && resp.url) {
          try {
            const resolvedUrl = new URL(resp.url);
            const repoIdMatch = /^(\/repositories\/\d+)(?:\/|$)/i.exec(resolvedUrl.pathname);
            if (repoIdMatch) frontendCanonicalRepoPrefix = repoIdMatch[1];
          } catch { }
        }
        if (resp?.status === 304) {
          return { ok: true, status: 304, etag: nextEtag || etagValue, linkHeader, rateLimit, errorCategory: null, data: null };
        }
        let data = null;
        try {
          if (typeof resp?.json === 'function') data = await resp.json();
        } catch { data = null; }
        if (!resp?.ok) {
          const status = resp?.status || 0;
          const errorCategory = inferErrorCategoryFromResponse({
            ok: false,
            status,
            rateLimit,
            message: typeof data?.message === 'string' ? data.message : ''
          });
          return { ok: false, status, etag: nextEtag, linkHeader, rateLimit, errorCategory, data };
        }
        return { ok: true, status: resp.status || 200, etag: nextEtag, linkHeader, rateLimit, errorCategory: null, data };
      } catch {
        return {
          ok: false,
          status: 0,
          etag: '',
          linkHeader: '',
          rateLimit: parseFrontendRateLimitHeaders({}),
          errorCategory: 'network_offline',
          data: null
        };
      } finally {
        if (timer) clearTimeout(timer);
      }
    }

    async function fetchHubIndexViaFrontendFallback(force) {
      let repoBase = getFrontendRepoApiBase();
      let issuesBase = `${repoBase}/issues?state=all&sort=updated&direction=desc&per_page=${INDEX_PER_PAGE}`;
      let pullsBase = `${repoBase}/pulls?state=all&sort=updated&direction=desc&per_page=${INDEX_PER_PAGE}`;
      let recentUrl = `${repoBase}/issues/comments?sort=created&direction=desc&per_page=35`;

      let [issuesP1, pullsP1, recentRes] = await Promise.all([
        fetchJsonDirect(`${issuesBase}&page=1`, storeState.indexEtag, force),
        fetchJsonDirect(`${pullsBase}&page=1`, '', true),
        fetchJsonDirect(recentUrl, '', true)
      ]);

      if (!issuesP1.ok && issuesP1.status === 404 && !frontendCanonicalRepoPrefix) {
        const legacyPrefix = `/repos/${LEGACY_REPO_FULL_NAME}`;
        const legacyBase = `${apiBaseUrl}${legacyPrefix}`;
        const legacyIssuesBase = `${legacyBase}/issues?state=all&sort=updated&direction=desc&per_page=${INDEX_PER_PAGE}`;
        const legacyPullsBase = `${legacyBase}/pulls?state=all&sort=updated&direction=desc&per_page=${INDEX_PER_PAGE}`;
        const legacyRecentUrl = `${legacyBase}/issues/comments?sort=created&direction=desc&per_page=35`;
        const [legacyIssuesP1, legacyPullsP1, legacyRecentRes] = await Promise.all([
          fetchJsonDirect(`${legacyIssuesBase}&page=1`, storeState.indexEtag, force),
          fetchJsonDirect(`${legacyPullsBase}&page=1`, '', true),
          fetchJsonDirect(legacyRecentUrl, '', true)
        ]);
        if (legacyIssuesP1.ok || legacyIssuesP1.status === 304) {
          frontendCanonicalRepoPrefix = legacyPrefix;
          repoBase = legacyBase;
          issuesBase = legacyIssuesBase;
          pullsBase = legacyPullsBase;
          recentUrl = legacyRecentUrl;
          issuesP1 = legacyIssuesP1;
          pullsP1 = legacyPullsP1;
          recentRes = legacyRecentRes;
        }
      }

      if (!force && issuesP1.status === 304 && storeState.threads.length > 0) {
        return {
          ok: true,
          mode: 'index',
          status: 304,
          notModified: true,
          rateLimit: issuesP1.rateLimit,
          errorCategory: null,
          syncedAt: Date.now(),
          indexEtag: issuesP1.etag || storeState.indexEtag,
          threads: storeState.threads,
          recentComments: storeState.recentComments,
          openIssuesCount: storeState.openIssuesCount,
          openPrsCount: storeState.openPrsCount
        };
      }

      if (!issuesP1.ok || !Array.isArray(issuesP1.data)) {
        return {
          ok: false,
          status: issuesP1.status || 0,
          reason: issuesP1.errorCategory === 'rate_limited' ? 'rate_limited_or_forbidden' : 'fetch_index_failed',
          errorCategory: issuesP1.errorCategory || 'network_offline',
          rateLimit: issuesP1.rateLimit || parseFrontendRateLimitHeaders({}),
          message: typeof issuesP1.data?.message === 'string' && issuesP1.data.message ? issuesP1.data.message : ex('toastSyncFail')
        };
      }

      const allRawIssues = issuesP1.data.slice();
      const linkLastIssues = parseGithubLastPage(issuesP1.linkHeader);
      if (linkLastIssues > 1) {
        const pages = [];
        for (let p = 2; p <= Math.min(MAX_INDEX_PAGES, linkLastIssues); p += 1) pages.push(p);
        for (let i = 0; i < pages.length; i += 4) {
          const batch = pages.slice(i, i + 4);
          const batchRes = await Promise.all(batch.map((p) => fetchJsonDirect(`${issuesBase}&page=${p}`, '', true)));
          for (const br of batchRes) {
            if (br.ok && Array.isArray(br.data)) allRawIssues.push(...br.data);
          }
        }
      } else if (issuesP1.data.length >= INDEX_PER_PAGE) {
        for (let startP = 2; startP <= MAX_INDEX_PAGES; startP += 4) {
          const batch = [];
          for (let p = startP; p < startP + 4 && p <= MAX_INDEX_PAGES; p += 1) batch.push(p);
          const batchRes = await Promise.all(batch.map((p) => fetchJsonDirect(`${issuesBase}&page=${p}`, '', true)));
          let reachedEnd = false;
          for (const br of batchRes) {
            if (!br.ok || !Array.isArray(br.data) || br.data.length === 0) {
              reachedEnd = true;
              continue;
            }
            allRawIssues.push(...br.data);
            if (br.data.length < INDEX_PER_PAGE) reachedEnd = true;
          }
          if (reachedEnd) break;
        }
      }

      const prMetaMap = new Map();
      const ingestPulls = (arr) => {
        if (!Array.isArray(arr)) return;
        for (const pr of arr) {
          const n = Number(pr?.number);
          if (Number.isInteger(n) && n > 0) prMetaMap.set(n, pr);
        }
      };
      if (pullsP1.ok && Array.isArray(pullsP1.data)) {
        ingestPulls(pullsP1.data);
        const linkLastPulls = parseGithubLastPage(pullsP1.linkHeader);
        const targetPullPages = linkLastPulls > 1
          ? Math.min(8, linkLastPulls)
          : (pullsP1.data.length >= INDEX_PER_PAGE ? 5 : 1);
        if (targetPullPages > 1) {
          const pullBatch = [];
          for (let p = 2; p <= targetPullPages; p += 1) pullBatch.push(p);
          const pullResList = await Promise.all(pullBatch.map((p) => fetchJsonDirect(`${pullsBase}&page=${p}`, '', true)));
          for (const prRes of pullResList) {
            if (prRes.ok && Array.isArray(prRes.data)) ingestPulls(prRes.data);
          }
        }
      }

      const threadsMap = new Map();
      for (const rawItem of allRawIssues) {
        const n = Number(rawItem?.number);
        const norm = normalizeThreadItem(rawItem, prMetaMap.get(n) || null);
        if (norm) threadsMap.set(norm.number, norm);
      }

      if (!threadsMap.has(ISSUE_NUMBER)) {
        const pinRes = await fetchJsonDirect(`${getFrontendRepoApiBase()}/issues/${ISSUE_NUMBER}`, '', true);
        if (pinRes.ok && pinRes.data && typeof pinRes.data === 'object') {
          const pinned = normalizeThreadItem({ ...pinRes.data, isPinned: true });
          if (pinned) threadsMap.set(pinned.number, pinned);
        }
      }

      const threads = sortThreadsList(Array.from(threadsMap.values()));
      const recentComments = (recentRes.ok && Array.isArray(recentRes.data))
        ? recentRes.data.map((c) => normalizeRealComment(c)).filter(Boolean)
          .sort((a, b) => (b.createdMs - a.createdMs) || (b.commentId - a.commentId))
          .slice(0, 35)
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
        indexEtag: issuesP1.etag || '',
        rateLimit: issuesP1.rateLimit,
        errorCategory: null,
        openIssuesCount,
        openPrsCount,
        threads,
        recentComments
      };
    }

    async function fetchThreadViaFrontendFallback(number, force) {
      const num = Number(number);
      const cached = threadDetailsMap.get(num) || null;
      const repoBase = getFrontendRepoApiBase();
      let issueRes = await fetchJsonDirect(`${repoBase}/issues/${num}`, cached?.etag || '', force);
      if (!issueRes.ok && issueRes.status === 404 && !frontendCanonicalRepoPrefix) {
        const legacyPrefix = `/repos/${LEGACY_REPO_FULL_NAME}`;
        const legacyIssueRes = await fetchJsonDirect(`${apiBaseUrl}${legacyPrefix}/issues/${num}`, cached?.etag || '', force);
        if (legacyIssueRes.ok || legacyIssueRes.status === 304) {
          frontendCanonicalRepoPrefix = legacyPrefix;
          issueRes = legacyIssueRes;
        }
      }
      if (!force && issueRes.status === 304 && cached && cached.thread) {
        return {
          ok: true,
          mode: 'thread',
          number: num,
          status: 304,
          notModified: true,
          rateLimit: issueRes.rateLimit,
          errorCategory: null,
          syncedAt: Date.now(),
          totalComments: cached.totalComments,
          thread: cached.thread,
          comments: cached.comments
        };
      }
      if (!issueRes.ok || !issueRes.data || typeof issueRes.data !== 'object') {
        return {
          ok: false,
          status: issueRes.status || 0,
          reason: issueRes.errorCategory === 'rate_limited' ? 'rate_limited_or_forbidden' : 'fetch_thread_failed',
          errorCategory: issueRes.errorCategory || 'network_offline',
          rateLimit: issueRes.rateLimit || parseFrontendRateLimitHeaders({}),
          message: typeof issueRes.data?.message === 'string' && issueRes.data.message ? issueRes.data.message : ex('toastSyncFail')
        };
      }

      let prExtra = null;
      if (issueRes.data.pull_request) {
        const prRes = await fetchJsonDirect(`${getFrontendRepoApiBase()}/pulls/${num}`, '', true);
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
        const totalPages = Math.min(MAX_THREAD_PAGES, Math.max(1, Math.ceil(totalComments / THREAD_PER_PAGE)));
        const pageNums = [];
        for (let p = 1; p <= totalPages; p += 1) pageNums.push(p);
        for (let i = 0; i < pageNums.length; i += 4) {
          const batch = pageNums.slice(i, i + 4);
          const batchRes = await Promise.all(
            batch.map((p) => fetchJsonDirect(
              `${getFrontendRepoApiBase()}/issues/${num}/comments?per_page=${THREAD_PER_PAGE}&page=${p}`,
              '',
              true
            ))
          );
          batchRes.forEach((resItem, bi) => {
            if (resItem.ok && Array.isArray(resItem.data)) ingest(resItem.data, batch[bi]);
          });
        }
      }

      const comments = Array.from(mergedMap.values())
        .sort((a, b) => (a.createdMs - b.createdMs) || (a.commentId - b.commentId));

      return {
        ok: true,
        mode: 'thread',
        number: num,
        status: 200,
        syncedAt: Date.now(),
        etag: issueRes.etag || '',
        totalComments: Math.max(totalComments, comments.length),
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
      const hadThreadsBeforeSync = storeState.threads.length > 0;
      const prevStatus = storeState.syncStatus;
      storeState.syncStatus = 'loading';
      storeState.syncError = '';
      if (hadThreadsBeforeSync) {
        activeSubtleIndexSyncCount += 1;
        syncSubtleLoadingSurfaces();
      }
      if (!hadThreadsBeforeSync || prevStatus !== 'synced') {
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
            else if (typeof res.etag === 'string' && res.etag) storeState.indexEtag = res.etag;
            if (res.rateLimit && typeof res.rateLimit === 'object') storeState.rateLimit = res.rateLimit;

            const isAuthDegraded = Boolean(res.authExpired === true || res.errorCategory === 'auth_expired');
            storeState.authExpiredDegraded = isAuthDegraded;
            storeState.errorCategory = isAuthDegraded ? 'auth_expired' : null;
            storeState.cachedFallback = false;
            storeState.retryAttempt = 0;
            storeState.nextRetryAtMs = 0;

            if (res.notModified === true || res.status === 304) {
              storeState.syncedAt = nowMs;
              storeState.cachedAtMs = nowMs;
              storeState.syncStatus = 'synced';
              persistIndexCache();
              ensureRateLimitCountdownLoop();
              ensureAutoSyncLoop(true);
              rerenderActiveSurfaces();
              return { ok: true, status: 304, threadsCount: storeState.threads.length, message: ex('toastSync304') };
            }

            let threads = Array.isArray(res.threads)
              ? sortThreadsList(res.threads.map((t) => normalizeThreadItem(t)).filter(Boolean))
              : [];

            if (!threads.length && Array.isArray(res.comments)) {
              const legacyComments = res.comments.map((c, idx) => normalizeRealComment(c, idx + 1, ISSUE_NUMBER)).filter(Boolean);
              const fallback161 = normalizeThreadItem({
                number: ISSUE_NUMBER,
                kind: 'issue',
                state: 'open',
                title: `Community Discussion #${ISSUE_NUMBER}`,
                body: '',
                author: 'elvisc06',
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

            pruneExpiredRecentlyCreated(Date.now());
            let mergedLocalCreated = false;
            for (const [createdNum, entry] of Array.from(recentlyCreatedThreads.entries())) {
              const remoteMatch = threads.find((t) => t.number === createdNum);
              if (remoteMatch) {
                recentlyCreatedThreads.set(createdNum, { thread: remoteMatch, expiresAt: entry.expiresAt });
              } else if (entry?.thread) {
                threads.push(entry.thread);
                mergedLocalCreated = true;
              }
            }
            if (mergedLocalCreated) {
              threads = sortThreadsList(threads);
            }

            const computedOpenIssues = threads.filter((t) => t.kind === 'issue' && t.rawState === 'open').length;
            const computedOpenPrs = threads.filter((t) => t.kind === 'pr' && t.rawState === 'open').length;

            storeState.threads = threads;
            storeState.recentComments = recentComments;
            storeState.openIssuesCount = (!mergedLocalCreated && Number.isFinite(Number(res.openIssuesCount)))
              ? Math.max(0, Number(res.openIssuesCount))
              : computedOpenIssues;
            storeState.openPrsCount = (!mergedLocalCreated && Number.isFinite(Number(res.openPrsCount)))
              ? Math.max(0, Number(res.openPrsCount))
              : computedOpenPrs;
            storeState.syncedAt = nowMs;
            storeState.cachedAtMs = nowMs;
            storeState.syncStatus = 'synced';
            storeState.syncError = '';

            const currentActiveNum = storeState.activeThreadNumber;
            const activeStillValid = threads.some((t) => t.number === currentActiveNum)
              || recentlyCreatedThreads.has(currentActiveNum)
              || threadDetailsMap.has(currentActiveNum);
            if (!activeStillValid && !(currentActiveNum === null && storeState.userDismissedThread)) {
              const pinned = threads.find((t) => t.number === ISSUE_NUMBER || t.isPinned);
              storeState.activeThreadNumber = pinned ? pinned.number : (threads[0]?.number || ISSUE_NUMBER);
              storeState.userDismissedThread = false;
            }

            persistIndexCache();
            ensureRateLimitCountdownLoop();
            ensureAutoSyncLoop(true);
            rerenderActiveSurfaces();

            const activeNum = storeState.activeThreadNumber;
            const cachedActive = threadDetailsMap.get(activeNum);
            if (activeNum && (force || ((!cachedActive || !cachedActive.syncedAt) && !inFlightThreadLoadByNum.has(activeNum)))) {
              void loadThread(activeNum, { force, silent: true });
            }

            return {
              ok: true,
              status: Number(res.status) || 200,
              threadsCount: threads.length,
              openIssuesCount: storeState.openIssuesCount,
              openPrsCount: storeState.openPrsCount,
              errorCategory: storeState.errorCategory,
              message: ex('toastSyncDone', {
                threads: threads.length,
                openIssues: storeState.openIssuesCount,
                openPrs: storeState.openPrsCount
              })
            };
          }

          const errCat = inferErrorCategoryFromResponse(res);
          const nextRl = (res && res.rateLimit && typeof res.rateLimit === 'object') ? res.rateLimit : storeState.rateLimit;
          storeState.errorCategory = errCat;
          storeState.rateLimit = nextRl;
          if (res?.authExpired === true || errCat === 'auth_expired') {
            storeState.authExpiredDegraded = true;
          }

          if (res && res.cachedFallback === true && Array.isArray(res.threads) && res.threads.length > 0 && storeState.threads.length === 0) {
            const fallbackThreads = sortThreadsList(res.threads.map((t) => normalizeThreadItem(t)).filter(Boolean));
            const fallbackRecentRaw = Array.isArray(res.recentComments) ? res.recentComments : (Array.isArray(res.comments) ? res.comments : []);
            const fallbackRecent = fallbackRecentRaw.map((c) => normalizeRealComment(c)).filter(Boolean)
              .sort((a, b) => (b.createdMs - a.createdMs) || (b.commentId - a.commentId))
              .slice(0, 30);
            if (fallbackThreads.length > 0) {
              storeState.threads = fallbackThreads;
              storeState.recentComments = fallbackRecent;
              storeState.openIssuesCount = Number.isFinite(Number(res.openIssuesCount))
                ? Math.max(0, Number(res.openIssuesCount))
                : fallbackThreads.filter((t) => t.kind === 'issue' && t.rawState === 'open').length;
              storeState.openPrsCount = Number.isFinite(Number(res.openPrsCount))
                ? Math.max(0, Number(res.openPrsCount))
                : fallbackThreads.filter((t) => t.kind === 'pr' && t.rawState === 'open').length;
              const fallbackTs = Number(res.cachedAtMs || res.syncedAt) || Date.now();
              storeState.syncedAt = fallbackTs;
              storeState.cachedAtMs = fallbackTs;
              const pinned = fallbackThreads.find((t) => t.number === ISSUE_NUMBER || t.isPinned);
              if (!(storeState.activeThreadNumber === null && storeState.userDismissedThread) && !fallbackThreads.some((t) => t.number === storeState.activeThreadNumber)) {
                storeState.activeThreadNumber = pinned ? pinned.number : fallbackThreads[0].number;
                storeState.userDismissedThread = false;
              }
              persistIndexCache();
            }
          }

          const hasCachedThreads = storeState.threads.length > 0;
          storeState.cachedFallback = hasCachedThreads;
          if (hasCachedThreads) {
            storeState.cachedAtMs = Number(res?.cachedAtMs) || storeState.cachedAtMs || storeState.syncedAt || Date.now();
          }
          storeState.syncStatus = hasCachedThreads ? 'synced' : 'error';
          storeState.syncError = String(res?.message || res?.reason || ex('toastSyncFail'));
          storeState.retryAttempt = Math.min(10, (Number(storeState.retryAttempt) || 0) + 1);
          ensureRateLimitCountdownLoop();
          ensureAutoSyncLoop(true);
          rerenderActiveSurfaces();
          return {
            ok: false,
            status: Number(res?.status) || 0,
            reason: res?.reason || 'sync_failed',
            errorCategory: errCat,
            rateLimit: nextRl,
            cachedFallback: hasCachedThreads,
            cachedAtMs: storeState.cachedAtMs,
            message: storeState.syncError
          };
        } catch (err) {
          if (disposed || mySeq !== indexSyncSeq) return { ok: false, stale: true, message: '' };
          const hasCachedThreads = storeState.threads.length > 0;
          storeState.errorCategory = 'network_offline';
          storeState.cachedFallback = hasCachedThreads;
          if (hasCachedThreads) {
            storeState.cachedAtMs = storeState.cachedAtMs || storeState.syncedAt || Date.now();
          }
          storeState.syncStatus = hasCachedThreads ? 'synced' : 'error';
          storeState.syncError = String(err?.message || ex('toastSyncFail'));
          storeState.retryAttempt = Math.min(10, (Number(storeState.retryAttempt) || 0) + 1);
          ensureRateLimitCountdownLoop();
          ensureAutoSyncLoop(true);
          rerenderActiveSurfaces();
          return {
            ok: false,
            status: 0,
            reason: 'sync_exception',
            errorCategory: 'network_offline',
            cachedFallback: hasCachedThreads,
            cachedAtMs: storeState.cachedAtMs,
            message: storeState.syncError
          };
        }
      })();

      inFlightIndexPromise = task;
      task.finally(() => {
        if (hadThreadsBeforeSync) {
          activeSubtleIndexSyncCount = Math.max(0, activeSubtleIndexSyncCount - 1);
          syncSubtleLoadingSurfaces();
        }
        if (inFlightIndexPromise === task) inFlightIndexPromise = null;
      });
      return await task;
    }

    async function loadThread(number, opts = {}) {
      if (disposed) return { ok: false, stale: true };
      const num = Number(number);
      if (!Number.isInteger(num) || num <= 0) return { ok: false, reason: 'invalid_number' };
      const force = opts.force === true;
      const startedAsActive = num === storeState.activeThreadNumber;
      const startSelectionEpoch = activeThreadSelectionEpoch;
      const startMutationEpoch = threadMutationEpochByNum.get(num) || 0;
      const myThreadSeq = (threadLoadSeqByNum.get(num) || 0) + 1;
      threadLoadSeqByNum.set(num, myThreadSeq);
      inFlightThreadLoadByNum.set(num, myThreadSeq);
      const mySeq = ++requestSeq;
      const existing = threadDetailsMap.get(num) || null;
      const hasOnScreenRowsForNum = Boolean(
        startedAsActive
        && pageShell
        && pageShell.lastDetailNumber === num
        && pageShell.commentsListHost?.querySelector?.('.ag-cl-msg-row')
      );
      const hasExistingThreadContent = Boolean(existing || hasOnScreenRowsForNum);

      if (hasExistingThreadContent) {
        activeSubtleThreadSyncNums.add(num);
        syncSubtleLoadingSurfaces();
      }

      if (startedAsActive) {
        storeState.activeThreadStatus = hasExistingThreadContent ? 'synced' : 'loading';
        storeState.activeThreadError = '';
        if (!hasExistingThreadContent) rerenderActiveSurfaces();
      }

      const isActiveViewStillMatching = () => (
        num === storeState.activeThreadNumber
        && (!startedAsActive || activeThreadSelectionEpoch === startSelectionEpoch)
      );

      try {
        const res = await fetchFeedChannel({ mode: 'thread', number: num, force });
        if (disposed || threadLoadSeqByNum.get(num) !== myThreadSeq) {
          return { ok: false, stale: true, number: num, requestSeq: mySeq, threadSeq: myThreadSeq };
        }

        if (res && typeof res.authReady === 'boolean') storeState.authReady = res.authReady;
        if (res && typeof res.authLogin === 'string' && res.authLogin.trim()) storeState.authLogin = res.authLogin.trim();

        const latestExisting = threadDetailsMap.get(num) || existing || null;

        if (res && res.ok) {
          const nowMs = Number.isFinite(Number(res.syncedAt)) ? Number(res.syncedAt) : Date.now();
          if (res.notModified === true && latestExisting) {
            latestExisting.syncedAt = nowMs;
            if (isActiveViewStillMatching()) {
              storeState.activeThreadStatus = 'synced';
              rerenderActiveSurfaces();
            }
            return {
              ok: true,
              status: 304,
              number: num,
              requestSeq: mySeq,
              threadSeq: myThreadSeq,
              thread: latestExisting.thread,
              comments: latestExisting.comments
            };
          }

          const rawThread = res.thread || storeState.threads.find((t) => t.number === num) || null;
          let normThread = rawThread ? normalizeThreadItem(rawThread) : null;
          const rawComments = Array.isArray(res.comments) ? res.comments : [];
          let normComments = rawComments
            .map((c, idx) => normalizeRealComment(c, idx + 1, num))
            .filter(Boolean)
            .sort((a, b) => (a.createdMs - b.createdMs) || (a.commentId - b.commentId));

          const hadConcurrentMutation = (threadMutationEpochByNum.get(num) || 0) !== startMutationEpoch;
          if (hadConcurrentMutation) {
            normComments = mergeCommentsPreservingMutations(normComments, latestExisting?.comments || []);
            const localThreadSnapshot = latestExisting?.thread
              || storeState.threads.find((t) => t.number === num)
              || null;
            normThread = mergeThreadPreservingMutations(normThread, localThreadSnapshot, normComments.length);
          }

          const totalComments = Math.max(
            normComments.length,
            Number(res.totalComments ?? normThread?.commentsCount ?? 0) || 0,
            hadConcurrentMutation ? (Number(latestExisting?.totalComments) || 0) : 0
          );

          if (normThread) {
            normThread.commentsCount = Math.max(normThread.commentsCount, totalComments);
            upsertThreadInList(normThread);
          }

          threadDetailsMap.set(num, {
            thread: normThread || latestExisting?.thread || null,
            comments: normComments,
            totalComments,
            syncedAt: nowMs,
            etag: typeof res.etag === 'string' ? res.etag : (latestExisting?.etag || '')
          });
          persistThreadCache();
          persistIndexCache();

          if (isActiveViewStillMatching()) {
            storeState.activeThreadStatus = 'synced';
            storeState.activeThreadError = '';
            rerenderActiveSurfaces();
          }
          return {
            ok: true,
            number: num,
            requestSeq: mySeq,
            threadSeq: myThreadSeq,
            thread: normThread,
            comments: normComments,
            totalComments
          };
        }

        if (res && res.cachedFallback === true && res.thread && !latestExisting) {
          const normFallbackThread = normalizeThreadItem(res.thread);
          const normFallbackComments = Array.isArray(res.comments)
            ? res.comments.map((c, idx) => normalizeRealComment(c, idx + 1, num)).filter(Boolean)
            : [];
          if (normFallbackThread) {
            threadDetailsMap.set(num, {
              thread: normFallbackThread,
              comments: normFallbackComments,
              totalComments: Math.max(normFallbackComments.length, Number(res.totalComments ?? normFallbackThread.commentsCount ?? 0) || 0),
              syncedAt: Number(res.cachedAtMs || res.syncedAt) || Date.now(),
              etag: ''
            });
          }
        }
        const errCat = inferErrorCategoryFromResponse(res);
        if (errCat && !storeState.errorCategory) {
          storeState.errorCategory = errCat;
        }
        if (res?.rateLimit && typeof res.rateLimit === 'object') {
          storeState.rateLimit = res.rateLimit;
        }
        if (isActiveViewStillMatching()) {
          const hasAfterFallback = Boolean(latestExisting || threadDetailsMap.get(num));
          storeState.activeThreadStatus = hasAfterFallback ? 'synced' : 'error';
          storeState.activeThreadError = String(res?.message || res?.reason || ex('toastSyncFail'));
          ensureRateLimitCountdownLoop();
          rerenderActiveSurfaces();
        }
        return {
          ok: false,
          number: num,
          requestSeq: mySeq,
          threadSeq: myThreadSeq,
          reason: res?.reason || 'load_thread_failed',
          errorCategory: errCat,
          rateLimit: res?.rateLimit || null,
          message: res?.message || ex('toastSyncFail')
        };
      } catch (err) {
        if (disposed || threadLoadSeqByNum.get(num) !== myThreadSeq) {
          return { ok: false, stale: true, number: num, requestSeq: mySeq, threadSeq: myThreadSeq };
        }
        const latestExisting = threadDetailsMap.get(num) || existing || null;
        if (isActiveViewStillMatching()) {
          storeState.activeThreadStatus = latestExisting ? 'synced' : 'error';
          storeState.activeThreadError = String(err?.message || ex('toastSyncFail'));
          rerenderActiveSurfaces();
        }
        return {
          ok: false,
          number: num,
          requestSeq: mySeq,
          threadSeq: myThreadSeq,
          reason: 'load_thread_exception',
          message: err?.message || ex('toastSyncFail')
        };
      } finally {
        if (inFlightThreadLoadByNum.get(num) === myThreadSeq) {
          inFlightThreadLoadByNum.delete(num);
          activeSubtleThreadSyncNums.delete(num);
          syncSubtleLoadingSurfaces();
        }
      }
    }

    function isSecondClickToggleDismissEnabled() {
      try {
        const ls = win?.localStorage || (typeof localStorage !== 'undefined' ? localStorage : null);
        return !ls || ls.getItem('ag_second_click_toggle_dismiss_enabled') !== 'false';
      } catch {
        return true;
      }
    }

    function selectThread(number, opts = {}) {
      if (disposed) return;
      const num = Number(number);
      if (!Number.isInteger(num) || num <= 0) return;
      if (
        storeState.rightMode === 'thread'
        && storeState.activeThreadNumber === num
        && !opts?.force
        && isSecondClickToggleDismissEnabled()
      ) {
        activeThreadSelectionEpoch += 1;
        storeState.activeThreadNumber = null;
        storeState.userDismissedThread = true;
        storeState.showAuthPrompt = false;
        storeState.activeThreadStatus = 'idle';
        storeState.activeThreadError = '';
        rerenderActiveSurfaces();
        return;
      }
      activeThreadSelectionEpoch += 1;
      storeState.activeThreadNumber = num;
      storeState.userDismissedThread = false;
      storeState.rightMode = 'thread';
      storeState.showAuthPrompt = false;
      const cached = threadDetailsMap.get(num);
      storeState.activeThreadStatus = cached ? 'synced' : 'loading';
      storeState.activeThreadError = '';
      rerenderActiveSurfaces();
      void loadThread(num, { force: opts.force === true });
    }

    function getRateLimitRemainingSec(nowMs = Date.now()) {
      const resetSec = Number(storeState.rateLimit?.resetEpochSec);
      if (Number.isFinite(resetSec) && resetSec > 0) {
        return Math.max(0, Math.ceil((resetSec * 1000 - nowMs) / 1000));
      }
      if (storeState.nextRetryAtMs > nowMs) {
        return Math.max(0, Math.ceil((storeState.nextRetryAtMs - nowMs) / 1000));
      }
      const retrySec = Number(storeState.rateLimit?.retryAfterSec);
      if (Number.isFinite(retrySec) && retrySec > 0) {
        return Math.ceil(retrySec);
      }
      return 0;
    }

    function stopRateLimitCountdownLoop() {
      if (rateLimitCountdownTimer) {
        clearInterval(rateLimitCountdownTimer);
        rateLimitCountdownTimer = null;
      }
    }

    function stopAutoSyncLoop() {
      if (autoSyncTimer) {
        clearTimeout(autoSyncTimer);
        autoSyncTimer = null;
      }
    }

    function isCommunityDocHidden() {
      try {
        if (doc && (doc.hidden === true || doc.visibilityState === 'hidden')) return true;
        if (win) {
          const sx = Number(win.screenX);
          const sy = Number(win.screenY);
          if ((Number.isFinite(sx) && sx <= -30000) || (Number.isFinite(sy) && sy <= -30000)) return true;
        }
      } catch { }
      return false;
    }

    function ensureRateLimitCountdownLoop() {
      const active = (viewState.fullPageOpen || viewState.floatingOpen) && !disposed && !isCommunityDocHidden();
      const needCountdown = active && storeState.errorCategory === 'rate_limited';
      if (!needCountdown) {
        stopRateLimitCountdownLoop();
        return;
      }
      if (rateLimitCountdownTimer) return;
      rateLimitCountdownTimer = setInterval(() => {
        if (disposed || isCommunityDocHidden() || (!viewState.fullPageOpen && !viewState.floatingOpen) || storeState.errorCategory !== 'rate_limited') {
          stopRateLimitCountdownLoop();
          return;
        }
        const remSec = getRateLimitRemainingSec(Date.now());
        updateSyncIndicatorOnly();
        if (remSec <= 0) {
          stopRateLimitCountdownLoop();
          if (!isCommunityDocHidden()) {
            void syncHubIndex({ force: true, silent: true });
          }
        }
      }, 1000);
      if (rateLimitCountdownTimer && typeof rateLimitCountdownTimer.unref === 'function') {
        rateLimitCountdownTimer.unref();
      }
    }

    function ensureAutoSyncLoop(reschedule = false) {
      const active = viewState.fullPageOpen || viewState.floatingOpen;
      if (!active || disposed) {
        stopAutoSyncLoop();
        stopRateLimitCountdownLoop();
        return;
      }
      if (isCommunityDocHidden()) {
        stopAutoSyncLoop();
        stopRateLimitCountdownLoop();
        if (reschedule && storeState.retryAttempt > 0) {
          const nowMs = Date.now();
          const delayMs = computeAutoSyncBackoffDelayMs({
            errorCategory: storeState.errorCategory === 'auth_expired' && !storeState.cachedFallback ? null : storeState.errorCategory,
            rateLimit: storeState.rateLimit,
            retryAttempt: storeState.retryAttempt,
            nowMs,
            randomFn: deps.random
          });
          storeState.nextRetryAtMs = nowMs + delayMs;
        }
        return;
      }
      if (autoSyncTimer && !reschedule) return;
      stopAutoSyncLoop();
      const nowMs = Date.now();
      const delayMs = computeAutoSyncBackoffDelayMs({
        errorCategory: storeState.errorCategory === 'auth_expired' && !storeState.cachedFallback ? null : storeState.errorCategory,
        rateLimit: storeState.rateLimit,
        retryAttempt: storeState.retryAttempt,
        nowMs,
        randomFn: deps.random
      });
      storeState.nextRetryAtMs = nowMs + delayMs;
      autoSyncTimer = setTimeout(() => {
        autoSyncTimer = null;
        if (disposed) return;
        if (!viewState.fullPageOpen && !viewState.floatingOpen) return;
        if (isCommunityDocHidden()) {
          stopAutoSyncLoop();
          return;
        }
        void syncHubIndex({ force: false, silent: true });
      }, delayMs);
      if (autoSyncTimer && typeof autoSyncTimer.unref === 'function') {
        autoSyncTimer.unref();
      }
      ensureRateLimitCountdownLoop();
    }

    async function invokeCommentChannelPayload(payload) {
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
      return { ok: false, reason: 'auth_required', message: ex('authNeededComment', { number: payload?.number || ISSUE_NUMBER }) };
    }

    async function invokeCommentBackend(number, body) {
      return await invokeCommentChannelPayload({ number, body });
    }

    async function invokeUploadImageBackend(payload) {
      if (typeof deps.uploadCommunityImage === 'function') {
        return await deps.uploadCommunityImage(payload);
      }
      const ht = getHostTransportObj();
      if (ht) {
        try {
          const res = await ht.invoke('/community-upload-image', payload, { timeoutMs: 35000 });
          if (res && typeof res === 'object' && res.code !== 'UNSUPPORTED_IN_IDE_HOST') return res;
        } catch (err) {
          return { ok: false, errorCode: 'transport_error', error: err?.message || 'transport_failed' };
        }
      }
      if (typeof win?.contextMeterAPI?.uploadCommunityImage === 'function') {
        try {
          const res = await win.contextMeterAPI.uploadCommunityImage(payload);
          if (res && typeof res === 'object') return res;
        } catch (err) {
          return { ok: false, errorCode: 'ipc_error', error: err?.message || 'ipc_failed' };
        }
      }
      return { ok: false, errorCode: 'auth_required', requiresAuth: true, error: ex('uploadAuthNeeded') };
    }

    async function sendReaction({ targetType = 'comment', number, commentId = 0, content = '+1' }, surfaceEl = null) {
      if (disposed) return { ok: false, reason: 'disposed', message: '' };
      const targetNum = Number(number || storeState.activeThreadNumber || ISSUE_NUMBER);
      const reactKey = `${targetType}:${targetType === 'comment' ? commentId : targetNum}:${content}`;
      if (inFlightReactionKeys.has(reactKey)) {
        return { ok: false, reason: 'busy', message: '' };
      }

      const hasPrevReactedKey = Object.prototype.hasOwnProperty.call(storeState.localReactedKeys, reactKey);
      const prevReacted = Boolean(storeState.localReactedKeys[reactKey]);
      const entry = threadDetailsMap.get(targetNum);
      let commentSnap = null;
      let entryThreadSnap = null;
      let listThreadSnap = null;
      let didOptimisticUpdate = false;

      if (!prevReacted) {
        didOptimisticUpdate = true;
        storeState.localReactedKeys[reactKey] = true;
        persistLocalLikes();
        bumpThreadMutationEpoch(targetNum);
        if (targetType === 'comment' && entry && Array.isArray(entry.comments)) {
          const match = entry.comments.find((c) => Number(c.commentId) === Number(commentId));
          if (match) {
            const baseMap = normalizeReactionsMap(match);
            commentSnap = {
              target: match,
              reactions: { ...baseMap },
              reactionsCount: Number(match.reactionsCount) || 0
            };
            match.reactions = { ...baseMap };
            match.reactions[content] = (Number(match.reactions[content]) || 0) + 1;
            match.reactionsCount = Math.max(commentSnap.reactionsCount + 1, sumReactionsMap(match.reactions));
          }
        } else if (targetType === 'issue') {
          if (entry && entry.thread) {
            const baseMap = normalizeReactionsMap(entry.thread);
            entryThreadSnap = {
              target: entry.thread,
              reactions: { ...baseMap },
              reactionsCount: Number(entry.thread.reactionsCount) || 0
            };
            entry.thread.reactions = { ...baseMap };
            entry.thread.reactions[content] = (Number(entry.thread.reactions[content]) || 0) + 1;
            entry.thread.reactionsCount = Math.max(entryThreadSnap.reactionsCount + 1, sumReactionsMap(entry.thread.reactions));
          }
          const inList = storeState.threads.find((t) => t.number === targetNum);
          if (inList && inList !== entry?.thread) {
            const baseMap = normalizeReactionsMap(inList);
            listThreadSnap = {
              target: inList,
              reactions: { ...baseMap },
              reactionsCount: Number(inList.reactionsCount) || 0
            };
            inList.reactions = { ...baseMap };
            inList.reactions[content] = (Number(inList.reactions[content]) || 0) + 1;
            inList.reactionsCount = Math.max(listThreadSnap.reactionsCount + 1, sumReactionsMap(inList.reactions));
          }
        }
      }

      updateReactionsInPlace(surfaceEl || pageEl, targetType, targetNum, commentId);

      inFlightReactionKeys.add(reactKey);
      let res = null;
      try {
        res = await invokeCommentChannelPayload({
          action: 'react',
          targetType,
          number: targetNum,
          ...(targetType === 'comment' ? { commentId } : {}),
          content
        });
      } catch (err) {
        res = { ok: false, reason: 'transport_error', message: err?.message || 'transport_failed' };
      } finally {
        inFlightReactionKeys.delete(reactKey);
      }

      if (res && res.ok === true) {
        if (!disposed) {
          const toastTarget = surfaceEl || (viewState.fullPageOpen ? pageEl : floatingEl);
          if (toastTarget) showToastOn(toastTarget, ex('reactSyncedToast'));
        }
        return { ok: true, content };
      }

      if (didOptimisticUpdate) {
        if (hasPrevReactedKey && prevReacted) {
          storeState.localReactedKeys[reactKey] = true;
        } else {
          delete storeState.localReactedKeys[reactKey];
        }
        persistLocalLikes();
        if (commentSnap) {
          commentSnap.target.reactions = { ...commentSnap.reactions };
          commentSnap.target.reactionsCount = commentSnap.reactionsCount;
        }
        if (entryThreadSnap) {
          entryThreadSnap.target.reactions = { ...entryThreadSnap.reactions };
          entryThreadSnap.target.reactionsCount = entryThreadSnap.reactionsCount;
        }
        if (listThreadSnap) {
          listThreadSnap.target.reactions = { ...listThreadSnap.reactions };
          listThreadSnap.target.reactionsCount = listThreadSnap.reactionsCount;
        }
        bumpThreadMutationEpoch(targetNum);
        if (!disposed) {
          updateReactionsInPlace(surfaceEl || pageEl, targetType, targetNum, commentId);
        }
      }

      if (disposed) {
        return { ok: false, reason: res?.reason || 'react_failed', message: res?.message || '' };
      }

      const toastTarget = surfaceEl || (viewState.fullPageOpen ? pageEl : floatingEl);
      if (isAuthMissingReason(res)) {
        storeState.authReady = false;
        storeState.showAuthPrompt = true;
        storeState.authPromptContext = 'comment';
        storeState.pendingAction = {
          type: 'react',
          targetType,
          number: targetNum,
          commentId,
          content
        };
        rerenderActiveSurfaces();
        const authMsg = ex('authNeededReact');
        if (toastTarget) showToastOn(toastTarget, authMsg);
        return { ok: false, reason: res?.reason || res?.errorCode || 'auth_required', message: authMsg };
      }

      const errMsg = ex('reactFailedToast', { msg: res?.message || res?.reason || 'unknown' });
      if (toastTarget) showToastOn(toastTarget, errMsg);
      return { ok: false, reason: res?.reason || 'react_failed', message: errMsg };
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
      if (res?.requiresAuth === true) return true;
      const reason = String(res?.reason || res?.errorCode || '').toLowerCase();
      return (
        reason === 'auth_required'
        || reason === 'auth_expired'
        || reason === 'auth_failed'
        || reason === 'gh_unavailable'
        || reason === 'gh_not_authenticated'
      );
    }

    async function postMessage({ number, body, fromDanmaku = false, skipLiveDanmakuInject = false }, surfaceEl = null) {
      if (disposed) return { ok: false, reason: 'disposed', message: '' };
      if (storeState.posting) return { ok: false, reason: 'busy', message: '' };
      const targetNum = Number(number || storeState.activeThreadNumber || ISSUE_NUMBER);
      const raw = String(body == null ? '' : body).trim();
      if (SENSITIVE_RE.test(raw)) {
        return { ok: false, reason: 'sensitive', message: tx('communityLounge.toastSensitive') };
      }
      const cleanMd = sanitizeMarkdownSource(raw, MAX_BODY_LEN);
      if (!cleanMd) {
        return { ok: false, reason: 'empty', message: tx('communityLounge.toastEmpty') };
      }
      if (cleanMd.length > MAX_BODY_LEN) {
        return { ok: false, reason: 'body_too_long', message: ex('toastBodyTooLong') };
      }

      if (fromDanmaku && !skipLiveDanmakuInject) {
        const shotItem = {
          key: `shot-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          type: 'comment',
          threadNumber: targetNum,
          kind: 'issue',
          state: 'open',
          author: storeState.authLogin || 'community',
          avatarUrl: '',
          isAuthor: isKnownRepoOwnerLogin(storeState.authLogin),
          isFresh: true,
          isDanmakuShot: true,
          text: sanitizePlainText(cleanMd, 160),
          htmlUrl: `${REPO_ISSUES_URL}/${targetNum}`
        };
        storeState.danmakuShots = [shotItem, ...storeState.danmakuShots].slice(0, 6);
        injectLiveDanmakuBubble(shotItem);
      }

      storeState.posting = true;
      updateComposerBusyState();
      let res;
      try {
        res = await invokeCommentBackend(targetNum, cleanMd);
      } finally {
        storeState.posting = false;
        if (!disposed) updateComposerBusyState();
      }
      if (disposed) return { ok: false, reason: 'disposed', message: '' };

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
          body: res.comment.body || cleanMd,
          markdownBody: res.comment.markdownBody || res.comment.body || cleanMd,
          threadNumber: targetNum,
          floor: res.comment.floor || nextFloor,
          isFresh: true
        }, nextFloor, targetNum);

        if (norm) {
          bumpThreadMutationEpoch(targetNum);
          const deduped = prevEntry.comments.filter((c) => c.id !== norm.id);
          deduped.push(norm);
          prevEntry.comments = deduped;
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

          storeState.recentComments = [norm, ...storeState.recentComments.filter((c) => c.id !== norm.id)].slice(0, 35);
          storeState.syncedAt = Date.now();
          storeState.authReady = true;
          if (!storeState.authLogin && norm.author) storeState.authLogin = norm.author;
          storeState.showAuthPrompt = false;
          storeState.pendingAction = null;
          if (!fromDanmaku) {
            storeState.draftByThread[targetNum] = '';
            storeState.composerMode = 'write';
            storeState.insertMediaOpen = false;
            storeState.pasteImageHintVisible = false;
          } else {
            storeState.danmakuDraft = '';
            if (pageShell?.ticker?.danmakuInput) {
              pageShell.ticker.danmakuInput.value = '';
            }
          }
          persistThreadCache();
          persistIndexCache();
        }

        rerenderActiveSurfaces({ scrollToNewComment: !fromDanmaku && targetNum === storeState.activeThreadNumber });
        const activeSurface = surfaceEl || (viewState.fullPageOpen ? pageEl : floatingEl);
        if (activeSurface && norm) {
          showToastOn(activeSurface, fromDanmaku ? ex('danmakuSentToast') : ex('toastPostedReal', { number: targetNum }), {
            actionLabel: ex('toastViewFloor'),
            onAction: () => openExternalSafe(norm.htmlUrl)
          });
        }
        return { ok: true, number: targetNum, comment: norm, fromDanmaku: Boolean(fromDanmaku) };
      }

      if (isAuthMissingReason(res)) {
        storeState.authReady = false;
        storeState.showAuthPrompt = true;
        storeState.authPromptContext = 'comment';
        storeState.pendingAction = {
          type: 'comment',
          number: targetNum,
          body: cleanMd,
          fromDanmaku: Boolean(fromDanmaku),
          danmakuInjected: Boolean(fromDanmaku)
        };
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
      if (disposed) return { ok: false, reason: 'disposed', message: '' };
      if (storeState.creatingIssue) return { ok: false, reason: 'busy', message: '' };
      const rawCat = String(input.category || storeState.issueForm.category || 'feedback').trim().toLowerCase();
      const category = (rawCat === 'discussion' || ISSUE_CATEGORY_MAP[rawCat]) ? rawCat : 'feedback';
      const title = String(input.title ?? storeState.issueForm.title ?? '').replace(/[\r\n]+/g, ' ').trim();
      const body = String(input.body !== undefined ? input.body : (storeState.issueForm.body ?? '')).trim();
      const minimalTitleOnly = Boolean(input.minimalTitleOnly) || body.length === 0;
      const includeEnv = input.includeEnv !== undefined ? Boolean(input.includeEnv) : Boolean(storeState.issueForm.includeEnv);

      if (SENSITIVE_RE.test(title) || SENSITIVE_RE.test(body)) {
        return { ok: false, reason: 'sensitive', message: tx('communityLounge.toastSensitive') };
      }
      if (title.length < 2 || title.length > MAX_ISSUE_TITLE_LEN) {
        return { ok: false, reason: 'invalid_title', message: ex('toastIssueInvalidTitleMin2') };
      }
      if (body.length > MAX_ISSUE_BODY_LEN) {
        return { ok: false, reason: 'invalid_body', message: ex('toastIssueInvalidBody') };
      }

      const payload = {
        category,
        title,
        body,
        includeEnv,
        minimalTitleOnly,
        runtimeMeta: {
          version: String(deps.version || '1.1.6'),
          runtimeMode: 'desktop',
          platform: detectRuntimePlatform(win?.navigator)
        }
      };

      storeState.creatingIssue = true;
      updateComposerBusyState();
      rerenderActiveSurfaces();
      let res;
      try {
        res = await invokeCreateIssueBackend(payload);
      } finally {
        storeState.creatingIssue = false;
        if (!disposed) updateComposerBusyState();
      }
      if (disposed) return { ok: false, reason: 'disposed', message: '' };

      if (res && res.ok) {
        const backendThread = (res.thread && typeof res.thread === 'object') ? res.thread : null;
        const num = Number(res.number ?? res.issueNumber ?? backendThread?.number) || 0;
        const url = String(res.url || res.issueUrl || backendThread?.htmlUrl || (num ? `${REPO_ISSUES_URL}/${num}` : REPO_ISSUES_URL));
        const finalTitle = String(res.title || res.finalTitle || backendThread?.title || title);
        const resolvedBody = typeof res.body === 'string'
          ? res.body
          : (typeof backendThread?.body === 'string' ? backendThread.body : body);
        const resolvedAuthor = String(res.author || backendThread?.author || storeState.authLogin || 'github_user').trim() || 'github_user';
        const resolvedAssoc = String(
          backendThread?.authorAssociation
          || (isKnownRepoOwnerLogin(resolvedAuthor) || isKnownRepoOwnerLogin(storeState.authLogin) ? 'OWNER' : 'NONE')
        );
        const maxNonPinnedUpdated = storeState.threads.reduce((m, t) => (t.isPinned ? m : Math.max(m, Number(t.updatedMs) || 0)), 0);
        const nowMs = Math.max(Date.now(), Number(backendThread?.updatedMs) || 0, maxNonPinnedUpdated + 1);
        const createdThread = num > 0 ? normalizeThreadItem({
          ...(backendThread || {}),
          number: num,
          kind: 'issue',
          state: backendThread?.state || 'open',
          rawState: backendThread?.rawState || 'open',
          title: finalTitle,
          body: resolvedBody,
          markdownBody: resolvedBody,
          author: resolvedAuthor,
          authorAssociation: resolvedAssoc,
          labels: Array.isArray(backendThread?.labels) ? backendThread.labels : [],
          commentsCount: Math.max(0, Number(backendThread?.commentsCount) || 0),
          reactionsCount: Math.max(0, Number(backendThread?.reactionsCount) || 0),
          createdMs: Number(backendThread?.createdMs) || nowMs,
          updatedMs: nowMs,
          htmlUrl: url,
          isPinned: num === ISSUE_NUMBER,
          isFresh: true
        }) : null;

        if (createdThread) {
          recentlyCreatedThreads.set(createdThread.number, {
            thread: createdThread,
            expiresAt: Date.now() + RECENTLY_CREATED_TTL_MS
          });
          upsertThreadInList(createdThread);
          threadDetailsMap.set(createdThread.number, {
            thread: createdThread,
            comments: [],
            totalComments: 0,
            syncedAt: nowMs,
            etag: ''
          });
          ensureCreatedThreadVisibleInFilters('issue', createdThread.number);
          activeThreadSelectionEpoch += 1;
          bumpThreadMutationEpoch(createdThread.number);
          storeState.activeThreadNumber = createdThread.number;
          storeState.userDismissedThread = false;
          storeState.activeThreadStatus = 'synced';
          storeState.activeThreadError = '';
          storeState.composerMode = 'write';
        }

        storeState.issueForm = { category: 'feedback', title: '', body: '', includeEnv: true };
        storeState.rightMode = 'thread';
        storeState.authReady = true;
        storeState.showAuthPrompt = false;
        storeState.pendingAction = null;
        persistIndexCache();
        persistThreadCache();
        rerenderActiveSurfaces();

        if (createdThread) {
          revealAndFocusCreatedThread(createdThread.number, surfaceEl);
        }

        const toastTarget = surfaceEl || (viewState.fullPageOpen ? pageEl : floatingEl);
        if (toastTarget) {
          showToastOn(toastTarget, ex('toastIssueCreated', { number: num || '' }), {
            actionLabel: ex('toastViewFloor'),
            onAction: () => openExternalSafe(url)
          });
        }
        if (createdThread) {
          schedulePostCreateBackgroundSync(createdThread.number);
        }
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
      if (disposed) return { ok: false, reason: 'disposed', message: '' };
      if (storeState.creatingPr) return { ok: false, reason: 'busy', message: '' };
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
          version: String(deps.version || '1.1.6'),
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
      if (disposed) return { ok: false, reason: 'disposed', message: '' };

      if (res && res.ok) {
        const backendThread = (res.thread && typeof res.thread === 'object') ? res.thread : null;
        const num = Number(res.number ?? res.prNumber ?? backendThread?.number) || 0;
        const url = String(res.url || res.prUrl || backendThread?.htmlUrl || (num ? `${REPO_URL}/pull/${num}` : `${REPO_URL}/pulls`));
        const finalTitle = String(res.title || res.finalTitle || backendThread?.title || title);
        const resolvedBody = typeof res.body === 'string'
          ? res.body
          : (typeof backendThread?.body === 'string' ? backendThread.body : body);
        const resolvedAuthor = String(res.author || backendThread?.author || storeState.authLogin || 'github_user').trim() || 'github_user';
        const resolvedAssoc = String(
          backendThread?.authorAssociation
          || (isKnownRepoOwnerLogin(resolvedAuthor) || isKnownRepoOwnerLogin(storeState.authLogin) ? 'OWNER' : 'NONE')
        );
        const maxNonPinnedUpdated = storeState.threads.reduce((m, t) => (t.isPinned ? m : Math.max(m, Number(t.updatedMs) || 0)), 0);
        const nowMs = Math.max(Date.now(), Number(backendThread?.updatedMs) || 0, maxNonPinnedUpdated + 1);
        const createdPr = num > 0 ? normalizeThreadItem({
          ...(backendThread || {}),
          number: num,
          kind: 'pr',
          state: backendThread?.state || 'open',
          rawState: backendThread?.rawState || 'open',
          title: finalTitle,
          body: resolvedBody,
          markdownBody: resolvedBody,
          author: resolvedAuthor,
          authorAssociation: resolvedAssoc,
          labels: Array.isArray(backendThread?.labels) ? backendThread.labels : [],
          commentsCount: Math.max(0, Number(backendThread?.commentsCount) || 0),
          reactionsCount: Math.max(0, Number(backendThread?.reactionsCount) || 0),
          createdMs: Number(backendThread?.createdMs) || nowMs,
          updatedMs: nowMs,
          htmlUrl: url,
          headLabel: String(backendThread?.headLabel || head),
          baseRef: String(backendThread?.baseRef || base),
          isPinned: false,
          isFresh: true
        }) : null;

        if (createdPr) {
          recentlyCreatedThreads.set(createdPr.number, {
            thread: createdPr,
            expiresAt: Date.now() + RECENTLY_CREATED_TTL_MS
          });
          upsertThreadInList(createdPr);
          threadDetailsMap.set(createdPr.number, {
            thread: createdPr,
            comments: [],
            totalComments: 0,
            syncedAt: nowMs,
            etag: ''
          });
          ensureCreatedThreadVisibleInFilters('pr', createdPr.number);
          activeThreadSelectionEpoch += 1;
          bumpThreadMutationEpoch(createdPr.number);
          storeState.activeThreadNumber = createdPr.number;
          storeState.userDismissedThread = false;
          storeState.activeThreadStatus = 'synced';
          storeState.activeThreadError = '';
          storeState.composerMode = 'write';
        }

        storeState.prForm = { head: '', base: 'main', title: '', body: '', appendChecklist: true };
        storeState.rightMode = 'thread';
        storeState.authReady = true;
        storeState.showAuthPrompt = false;
        storeState.pendingAction = null;
        persistIndexCache();
        persistThreadCache();
        rerenderActiveSurfaces();

        if (createdPr) {
          revealAndFocusCreatedThread(createdPr.number, surfaceEl);
        }

        const toastTarget = surfaceEl || (viewState.fullPageOpen ? pageEl : floatingEl);
        if (toastTarget) {
          showToastOn(toastTarget, ex('toastPrCreated', { number: num || '' }), {
            actionLabel: ex('toastViewFloor'),
            onAction: () => openExternalSafe(url)
          });
        }
        if (createdPr) {
          schedulePostCreateBackgroundSync(createdPr.number);
        }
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
        const fromDanmaku = Boolean(pending.fromDanmaku);
        const res = await postMessage({
          number: pending.number,
          body: pending.body,
          fromDanmaku,
          skipLiveDanmakuInject: Boolean(pending.danmakuInjected)
        }, surfaceEl);
        if (fromDanmaku && res && res.ok) {
          storeState.danmakuDraft = '';
          if (pageShell?.ticker?.danmakuInput) {
            pageShell.ticker.danmakuInput.value = '';
          }
        }
      } else if (pending.type === 'issue') {
        await submitNewIssue(pending.payload, surfaceEl);
      } else if (pending.type === 'pr') {
        await submitNewPr(pending.payload, surfaceEl);
      } else if (pending.type === 'react') {
        await sendReaction({
          targetType: pending.targetType,
          number: pending.number,
          commentId: pending.commentId,
          content: pending.content
        }, surfaceEl);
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
        const wasDegraded = storeState.errorCategory === 'rate_limited' || storeState.errorCategory === 'auth_expired';
        if (wasDegraded) {
          storeState.errorCategory = null;
          storeState.authExpiredDegraded = false;
          storeState.retryAttempt = 0;
          stopRateLimitCountdownLoop();
        }
        rerenderActiveSurfaces();
        if (wasDegraded) {
          void syncHubIndex({ force: true, silent: true });
        }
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
            const wasDegraded = storeState.errorCategory === 'rate_limited' || storeState.errorCategory === 'auth_expired';
            if (wasDegraded) {
              storeState.errorCategory = null;
              storeState.authExpiredDegraded = false;
              storeState.retryAttempt = 0;
              stopRateLimitCountdownLoop();
            }
            rerenderActiveSurfaces();
            if (wasDegraded) {
              void syncHubIndex({ force: true, silent: true });
            }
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

    let lightThemeFallbackCache = { sig: '', ts: 0, isLight: false };
    let sidebarBtnStyleCache = { refBtn: null, isLight: false, sig: '', ts: 0, box: null, cssVars: null };
    let hostPaletteTokensCache = { isLight: false, sig: '', ts: 0, tokens: null };

    function readZeroReflowHostThemeSig() {
      const meter = doc?.getElementById?.('ag-context-meter') || null;
      const de = doc?.documentElement || null;
      const body = doc?.body || null;
      return [
        meter?.getAttribute?.('data-panel-tone') || '',
        meter?.getAttribute?.('data-theme') || '',
        meter?.style?.getPropertyValue?.('--ag-host-bg') || '',
        meter?.style?.getPropertyValue?.('--ag-custom-panel-bg') || '',
        meter?.style?.getPropertyValue?.('--ag-host-card') || '',
        meter?.style?.getPropertyValue?.('--ag-host-fg') || '',
        de?.getAttribute?.('data-theme') || '',
        de?.className || '',
        de?.style?.getPropertyValue?.('--ag-host-bg') || '',
        de?.style?.getPropertyValue?.('--ag-custom-panel-bg') || '',
        body?.getAttribute?.('data-host-theme') || '',
        body?.getAttribute?.('data-theme') || '',
        body?.className || ''
      ].join('|');
    }

    function invalidateHostStyleCaches() {
      lightThemeFallbackCache.ts = 0;
      sidebarBtnStyleCache.ts = 0;
      hostPaletteTokensCache.ts = 0;
      if (pageEl) pageEl._agLastPaletteSig = '';
      if (floatingEl) floatingEl._agLastPaletteSig = '';
    }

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
        const now = Date.now();
        const sig = readZeroReflowHostThemeSig();
        if (lightThemeFallbackCache.sig === sig && (now - lightThemeFallbackCache.ts) < HOST_STYLE_CACHE_TTL_MS) {
          return lightThemeFallbackCache.isLight;
        }
        const bg = body && typeof win?.getComputedStyle === 'function' ? win.getComputedStyle(body).backgroundColor : '';
        const lum = parseCssLuminance(bg);
        const resolved = lum != null ? lum > 0.35 : false;
        lightThemeFallbackCache = { sig, ts: now, isLight: resolved };
        return resolved;
      } catch { }
      return false;
    }

    let sidebarBtnEl = null;
    let sidebarRowEl = null;
    let boundSidebarContainer = null;
    let pageEl = null;
    let pageShell = null;
    let floatingEl = null;
    let savedFocusEl = null;
    let floatingReturnFocusEl = null;
    let lightboxReturnFocusEl = null;
    let rightDrawerReturnFocusEl = null;
    let dropdownReturnFocusEl = null;
    const tickerRafIds = new Set();
    let themeObserver = null;
    let sidebarObserver = null;
    let bodyAnchorObserver = null;
    let sidebarMutationRafId = 0;
    let sidebarMutationFallbackTimer = null;
    let syncMountExecCount = 0;
    let lastSyncedThemeSig = '';
    let activeSingletonToken = null;
    const isSupersededInstance = () => Boolean(
      activeSingletonToken
      && doc
      && doc.__agCommunityLoungeActiveCtrl
      && doc.__agCommunityLoungeActiveCtrl !== activeSingletonToken
    );
    let isInternalMount = false;
    let segDisposers = [];
    let persistentSegDisposers = [];
    const activeToastTimers = new Set();
    const toastTimerByEl = typeof WeakMap === 'function' ? new WeakMap() : null;
    const inFlightReactionKeys = new Set();
    let searchDebounceTimer = null;
    let searchPendingTrailing = false;
    let searchComposing = false;
    let activeDropdownCloser = null;
    const activePointerSessionCleanups = new Set();
    let progressiveRenderHandle = null;

    function cancelSearchDebounceTimer() {
      if (searchDebounceTimer) {
        clearTimeout(searchDebounceTimer);
        searchDebounceTimer = null;
      }
      searchPendingTrailing = false;
    }

    function isImeComposingEvent(ev) {
      return Boolean(ev && (ev.isComposing || ev.keyCode === 229));
    }

    function isMousePrimaryButtonReleased(ev) {
      return Boolean(
        ev
        && ev.isTrusted !== false
        && ev.pointerType === 'mouse'
        && ev.buttons === 0
      );
    }

    function bindImeEnterGuard(inputNode) {
      if (!inputNode) return;
      inputNode.addEventListener('keydown', (ev) => {
        if (ev?.key === 'Enter' && isImeComposingEvent(ev)) {
          ev.preventDefault();
        }
      });
    }
    let progressiveRenderKind = '';
    let progressiveRenderToken = 0;

    function cancelProgressiveThreadRender() {
      progressiveRenderToken += 1;
      if (progressiveRenderHandle !== null) {
        try {
          if (progressiveRenderKind === 'idle' && typeof win?.cancelIdleCallback === 'function') {
            win.cancelIdleCallback(progressiveRenderHandle);
          } else if (progressiveRenderKind === 'raf' && typeof win?.cancelAnimationFrame === 'function') {
            win.cancelAnimationFrame(progressiveRenderHandle);
          } else {
            clearTimeout(progressiveRenderHandle);
          }
        } catch { }
        progressiveRenderHandle = null;
        progressiveRenderKind = '';
      }
    }

    function disposeSegs() {
      for (const fn of segDisposers) {
        try { fn(); } catch { }
      }
      segDisposers = [];
    }

    function disposePersistentSegs() {
      for (const fn of persistentSegDisposers) {
        try { fn(); } catch { }
      }
      persistentSegDisposers = [];
    }

    function restoreFocusSafely(el, fallbackEl = null) {
      for (const node of [el, fallbackEl]) {
        if (!node || typeof node.focus !== 'function' || node.isConnected === false || node.hidden) continue;
        try {
          node.focus();
          return true;
        } catch { }
      }
      return false;
    }

    function cancelPendingTickerRafs() {
      if (tickerRafIds.size === 0) return;
      for (const rafId of Array.from(tickerRafIds)) {
        try {
          if (typeof win?.cancelAnimationFrame === 'function') win.cancelAnimationFrame(rafId);
          else if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId);
        } catch { }
      }
      tickerRafIds.clear();
    }

    function shouldSuspendTickerAnimations(surface = 'any') {
      if (disposed || isCommunityDocHidden() || storeState.paused) return true;
      if (surface === 'floating') return !viewState.floatingOpen || viewState.floatingCollapsed;
      if (surface === 'fullpage') return !viewState.fullPageOpen;
      return (!viewState.fullPageOpen && (!viewState.floatingOpen || viewState.floatingCollapsed));
    }

    function syncTrackWebAnimationsState(track, shouldPause) {
      if (!track || typeof track.getAnimations !== 'function') return;
      try {
        const anims = track.getAnimations();
        if (!Array.isArray(anims)) return;
        for (const anim of anims) {
          if (!anim) continue;
          if (shouldPause) {
            if (typeof anim.pause === 'function') anim.pause();
          } else {
            if (typeof anim.playbackRate === 'number') anim.playbackRate = storeState.tickerSpeed;
            if (typeof anim.play === 'function') anim.play();
          }
        }
      } catch { }
    }

    function syncAllTickerTracksPlayState() {
      const hiddenOrPaused = isCommunityDocHidden() || storeState.paused;
      if (pageEl) {
        const pauseFull = hiddenOrPaused || !viewState.fullPageOpen;
        for (const tr of Array.from(pageEl.querySelectorAll?.('.ag-cl-marquee-track') || [])) {
          syncTrackWebAnimationsState(tr, pauseFull);
        }
      }
      if (floatingEl) {
        const pauseFloat = hiddenOrPaused || !viewState.floatingOpen || viewState.floatingCollapsed;
        for (const tr of Array.from(floatingEl.querySelectorAll?.('.ag-cl-marquee-track') || [])) {
          syncTrackWebAnimationsState(tr, pauseFloat);
        }
      }
    }

    function scheduleTickerTrackRateSync(track, surface) {
      if (!track) return;
      applyTickerSpeedToTrack(track, storeState.tickerSpeed);
      if (shouldSuspendTickerAnimations(surface)) {
        syncTrackWebAnimationsState(track, true);
        return;
      }
      if (typeof win?.requestAnimationFrame === 'function') {
        const rafId = win.requestAnimationFrame(() => {
          tickerRafIds.delete(rafId);
          if (disposed || track.isConnected === false) return;
          applyTickerSpeedToTrack(track, storeState.tickerSpeed);
          if (shouldSuspendTickerAnimations(surface)) {
            syncTrackWebAnimationsState(track, true);
          }
        });
        tickerRafIds.add(rafId);
      }
    }

    function closeOpenDropdown(opts = {}) {
      if (typeof activeDropdownCloser === 'function') {
        const fn = activeDropdownCloser;
        const focusBack = dropdownReturnFocusEl;
        activeDropdownCloser = null;
        dropdownReturnFocusEl = null;
        try { fn(); } catch { }
        if (opts?.restoreFocus === true) restoreFocusSafely(focusBack);
        return true;
      }
      dropdownReturnFocusEl = null;
      return false;
    }

    function clearToastTimerFor(toast) {
      if (!toast) return;
      const prevTid = toastTimerByEl ? toastTimerByEl.get(toast) : toast._agToastHideTimer;
      if (prevTid) {
        try { clearTimeout(prevTid); } catch { }
        activeToastTimers.delete(prevTid);
        if (toastTimerByEl) toastTimerByEl.delete(toast);
        else toast._agToastHideTimer = null;
      }
    }

    function showToastOn(rootEl, msg, opts = {}) {
      if (disposed || !rootEl) return;
      const toast = rootEl.querySelector?.('.ag-cl-toast');
      if (!toast) return;
      clearToastTimerFor(toast);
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
        activeToastTimers.delete(tid);
        const curTid = toastTimerByEl ? toastTimerByEl.get(toast) : toast._agToastHideTimer;
        if (curTid === tid) {
          if (toastTimerByEl) toastTimerByEl.delete(toast);
          else toast._agToastHideTimer = null;
          try { toast.classList.remove('is-visible'); } catch { }
        }
      }, opts && opts.actionLabel ? 5000 : 2600);
      activeToastTimers.add(tid);
      if (toastTimerByEl) toastTimerByEl.set(toast, tid);
      else toast._agToastHideTimer = tid;
    }

    function buildResilienceMessageText() {
      const cat = storeState.errorCategory;
      if (cat === 'rate_limited') {
        const countdown = formatCountdownMmSs(getRateLimitRemainingSec(Date.now()));
        return ex('bannerRateLimited', { countdown });
      }
      if (cat === 'auth_expired') {
        return ex('bannerAuthExpired');
      }
      if (cat === 'network_offline') {
        return storeState.cachedFallback && storeState.threads.length > 0
          ? ex('bannerNetworkOfflineCached')
          : ex('bannerNetworkOfflineEmpty');
      }
      return '';
    }

    function populateSyncPill(pill) {
      pill.replaceChildren();
      pill.classList.remove('is-online', 'is-syncing', 'is-offline', 'is-rate-limited', 'is-auth-expired');
      const cat = storeState.errorCategory;
      const cacheClock = formatCachedAtClock(storeState.cachedAtMs || storeState.syncedAt);
      const hasCached = Boolean(storeState.cachedFallback && storeState.threads.length > 0 && cacheClock);

      if (storeState.syncStatus === 'loading') {
        pill.classList.add('is-syncing');
        pill.appendChild(createSvg(doc, 'refresh', 11, 'ag-cl-sync-spinner'));
        const sp = doc.createElement('span');
        sp.textContent = ex('statusSyncing');
        pill.appendChild(sp);
        return;
      }
      if (cat === 'rate_limited') {
        pill.classList.add('is-rate-limited');
        const dot = doc.createElement('span');
        dot.className = 'ag-cl-sync-dot';
        dot.setAttribute('aria-hidden', 'true');
        pill.appendChild(dot);
        const sp = doc.createElement('span');
        const countdown = formatCountdownMmSs(getRateLimitRemainingSec(Date.now()));
        sp.textContent = hasCached
          ? ex('pillRateLimitedCached', { time: cacheClock, countdown })
          : ex('pillRateLimited', { countdown });
        pill.appendChild(sp);
        return;
      }
      if (cat === 'auth_expired') {
        pill.classList.add('is-auth-expired');
        const dot = doc.createElement('span');
        dot.className = 'ag-cl-sync-dot';
        dot.setAttribute('aria-hidden', 'true');
        pill.appendChild(dot);
        const sp = doc.createElement('span');
        sp.textContent = hasCached
          ? ex('pillAuthExpiredCached', { time: cacheClock })
          : ex('pillAuthExpired');
        pill.appendChild(sp);
        return;
      }
      if (cat === 'network_offline') {
        pill.classList.add('is-offline');
        const dot = doc.createElement('span');
        dot.className = 'ag-cl-sync-dot';
        dot.setAttribute('aria-hidden', 'true');
        pill.appendChild(dot);
        const sp = doc.createElement('span');
        sp.textContent = hasCached
          ? ex('pillNetworkOfflineCached', { time: cacheClock })
          : ex('pillNetworkOffline');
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

    function syncResilienceBar() {
      if (!pageShell?.resilience) return;
      const r = pageShell.resilience;
      const cat = storeState.errorCategory;
      const show = Boolean(cat && (cat === 'rate_limited' || cat === 'auth_expired' || cat === 'network_offline'));
      r.bar.hidden = !show;
      r.bar.classList.remove('is-rate-limited', 'is-auth-expired', 'is-network-offline');
      if (!show) {
        r.bar.removeAttribute('data-error-category');
        return;
      }
      r.bar.setAttribute('data-error-category', cat);
      if (cat === 'rate_limited') r.bar.classList.add('is-rate-limited');
      else if (cat === 'auth_expired') r.bar.classList.add('is-auth-expired');
      else r.bar.classList.add('is-network-offline');

      r.msgTxt.textContent = buildResilienceMessageText();

      const cacheClock = formatCachedAtClock(storeState.cachedAtMs || storeState.syncedAt);
      const showCachePill = Boolean(storeState.cachedFallback && storeState.threads.length > 0 && cacheClock);
      r.cachePill.hidden = !showCachePill;
      if (showCachePill) {
        r.cachePill.textContent = ex('cachedAtBadge', { time: cacheClock });
      }

      const showConnectBtn = cat === 'auth_expired' || (cat === 'rate_limited' && storeState.authReady !== true);
      r.connectBtn.hidden = !showConnectBtn;
      if (showConnectBtn) {
        r.connectTxt.textContent = cat === 'auth_expired' ? ex('btnReconnectGithub') : ex('btnConnectGithubHighQuota');
      }
      r.retryTxt.textContent = ex('btnRetry');
    }

    function updateSyncIndicatorOnly() {
      if (!pageEl) return;
      const pill = pageEl.querySelector?.('[data-action="open-repo-issues-status"]');
      if (pill) populateSyncPill(pill);
      syncResilienceBar();
      const countdownNodes = pageEl.querySelectorAll?.('[data-ag-rate-limit-countdown="true"]') || [];
      if (countdownNodes.length > 0 && storeState.errorCategory === 'rate_limited') {
        const msg = buildResilienceMessageText();
        for (const node of countdownNodes) {
          node.textContent = msg;
        }
      }
    }

    function syncSidebarBtnGeometryAndTheme(btn, refBtn, isLight) {
      if (!btn || !btn.style) return;
      btn.setAttribute('data-ag-cl-theme', isLight ? 'light' : 'dark');
      const now = Date.now();
      const cacheSig = `${isLight ? '1' : '0'}|${readZeroReflowHostThemeSig()}|${refBtn?.className || ''}|${btn.className || ''}`;
      let box = null;
      let cssVars = null;

      if (
        sidebarBtnStyleCache.refBtn === (refBtn || null)
        && sidebarBtnStyleCache.isLight === isLight
        && sidebarBtnStyleCache.sig === cacheSig
        && (now - sidebarBtnStyleCache.ts) < HOST_STYLE_CACHE_TTL_MS
        && sidebarBtnStyleCache.cssVars
      ) {
        box = sidebarBtnStyleCache.box;
        cssVars = sidebarBtnStyleCache.cssVars;
      } else {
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
          const fwNum = Number.parseInt(pickText('fontWeight'), 10);
          const rawGap = Number.parseFloat(pickBox('gap') || pickBox('columnGap') || '');
          const hVal = Number.parseFloat(pickBox('height') || '');
          const iconSz = Math.max(14, Math.min(18, Math.round(Number.parseFloat(refSvgCs?.width || refSvg?.getAttribute?.('width') || '16') || 16)));
          box = {
            fontFamily: pickText('fontFamily'),
            fontSize: pickText('fontSize'),
            fontWeight: Number.isFinite(fwNum) ? String(Math.min(500, fwNum)) : '400',
            lineHeight: pickText('lineHeight'),
            letterSpacing: pickText('letterSpacing'),
            paddingTop: pickBox('paddingTop'),
            paddingRight: pickBox('paddingRight'),
            paddingBottom: pickBox('paddingBottom'),
            paddingLeft: pickBox('paddingLeft'),
            borderRadius: pickBox('borderRadius'),
            safeGap: (Number.isFinite(rawGap) && rawGap >= 6 && rawGap <= 12) ? `${rawGap}px` : '8px',
            minHeight: (Number.isFinite(hVal) && hVal >= 24) ? `${Math.round(hVal)}px` : '',
            iconSz
          };
        }

        const btnCs = getCS(btn);
        const hostFg = btnCs?.getPropertyValue?.('--foreground')?.trim() || '';
        const hostSecFg = btnCs?.getPropertyValue?.('--secondary-foreground')?.trim() || '';
        const hostSbSec = btnCs?.getPropertyValue?.('--sidebar-secondary')?.trim() || '';
        const hostSbMuted = btnCs?.getPropertyValue?.('--sidebar-muted')?.trim() || '';
        const fgLum = parseCssLuminance(hostFg);
        const secLum = parseCssLuminance(hostSecFg);
        cssVars = {
          fgValid: Boolean(hostFg) && (fgLum == null ? true : (isLight ? fgLum < 0.45 : fgLum > 0.45)),
          secValid: Boolean(hostSecFg) && (secLum == null ? true : (isLight ? secLum < 0.55 : secLum > 0.35)),
          hasSbSec: Boolean(hostSbSec && hostSbSec !== 'transparent' && hostSbSec !== 'rgba(0, 0, 0, 0)'),
          hasSbMuted: Boolean(hostSbMuted && hostSbMuted !== 'transparent' && hostSbMuted !== 'rgba(0, 0, 0, 0)')
        };
        sidebarBtnStyleCache = { refBtn: refBtn || null, isLight, sig: cacheSig, ts: now, box, cssVars };
      }

      if (box) {
        const setImp = (kebab, val) => {
          if (!val) return;
          try { btn.style.setProperty(kebab, String(val), 'important'); } catch { }
        };
        setImp('font-family', box.fontFamily);
        setImp('font-size', box.fontSize);
        setImp('font-weight', box.fontWeight);
        setImp('line-height', box.lineHeight);
        setImp('letter-spacing', box.letterSpacing);
        setImp('padding-top', box.paddingTop);
        setImp('padding-right', box.paddingRight);
        setImp('padding-bottom', box.paddingBottom);
        setImp('padding-left', box.paddingLeft);
        setImp('border-radius', box.borderRadius);
        btn.style.setProperty('--ag-cl-nav-gap', box.safeGap);
        if (box.minHeight) setImp('min-height', box.minHeight);
        const svgEl = btn.querySelector?.('.ag-sidebar-community-icon');
        if (svgEl) {
          svgEl.setAttribute('width', String(box.iconSz));
          svgEl.setAttribute('height', String(box.iconSz));
        }
      }

      if (cssVars.fgValid) btn.style.removeProperty('--ag-cl-nav-active-color');
      else btn.style.setProperty('--ag-cl-nav-active-color', isLight ? '#0a0a0c' : '#f4f4f5');

      if (cssVars.secValid) btn.style.removeProperty('--ag-cl-nav-inactive-color');
      else btn.style.setProperty('--ag-cl-nav-inactive-color', isLight ? '#3f3f46' : '#a1a1aa');

      if (cssVars.hasSbSec) btn.style.removeProperty('--ag-cl-nav-active-bg');
      else btn.style.setProperty('--ag-cl-nav-active-bg', isLight ? 'rgba(10, 10, 12, 0.08)' : 'rgba(255, 255, 255, 0.09)');

      if (cssVars.hasSbMuted) btn.style.removeProperty('--ag-cl-nav-hover-bg');
      else btn.style.setProperty('--ag-cl-nav-hover-bg', isLight ? 'rgba(10, 10, 12, 0.045)' : 'rgba(255, 255, 255, 0.055)');
    }

    function readHostPaletteTokens(isLight) {
      const now = Date.now();
      const themeSig = `${isLight ? '1' : '0'}|${readZeroReflowHostThemeSig()}`;
      if (
        hostPaletteTokensCache.isLight === isLight
        && hostPaletteTokensCache.sig === themeSig
        && (now - hostPaletteTokensCache.ts) < HOST_STYLE_CACHE_TTL_MS
        && hostPaletteTokensCache.tokens
      ) {
        return hostPaletteTokensCache.tokens;
      }

      const meter = doc?.getElementById?.('ag-context-meter') || null;
      const de = doc?.documentElement || null;
      const body = doc?.body || null;
      const getCS = typeof win?.getComputedStyle === 'function'
        ? (el) => { try { return el ? win.getComputedStyle(el) : null; } catch { return null; } }
        : () => null;
      let meterCs;
      let deCs;
      let bodyCs;
      let csReady = false;
      const ensureCs = () => {
        if (csReady) return;
        csReady = true;
        meterCs = getCS(meter);
        deCs = getCS(de);
        bodyCs = getCS(body);
      };

      const readVar = (name) => {
        for (const node of [meter, de, body]) {
          const inlineVal = node?.style?.getPropertyValue?.(name)?.trim() || '';
          if (inlineVal) return inlineVal;
        }
        ensureCs();
        for (const cs of [meterCs, deCs, bodyCs]) {
          const compVal = cs?.getPropertyValue?.(name)?.trim() || '';
          if (compVal) return compVal;
        }
        return '';
      };

      const isVisibleColor = (val) => {
        const s = String(val || '').trim().toLowerCase();
        return Boolean(s && s !== 'transparent' && s !== 'rgba(0, 0, 0, 0)' && s !== 'none');
      };

      const tokenNames = [
        '--ag-host-bg',
        '--ag-host-theme-bg',
        '--ag-host-card',
        '--ag-host-surface',
        '--ag-host-surface-inset',
        '--ag-host-surface-elevated',
        '--ag-host-border',
        '--ag-host-fg',
        '--ag-host-fg-secondary',
        '--ag-host-fg-muted',
        '--ag-host-accent'
      ];
      const result = {};
      for (const name of tokenNames) {
        const v = readVar(name);
        if (v) result[name] = v;
      }

      if (!result['--ag-host-bg']) {
        const customBg = readVar('--ag-custom-panel-bg') || result['--ag-host-theme-bg'];
        if (isVisibleColor(customBg)) {
          result['--ag-host-bg'] = customBg;
        } else {
          const candidates = [
            doc?.querySelector?.('.agy-shell'),
            doc?.querySelector?.('.bg-background'),
            body,
            de
          ].filter(Boolean);
          for (const el of candidates) {
            const bg = getCS(el)?.backgroundColor || '';
            if (isVisibleColor(bg)) {
              const lum = parseCssLuminance(bg);
              const matchesTone = lum == null ? true : (isLight ? lum > 0.45 : lum <= 0.45);
              if (matchesTone) {
                result['--ag-host-bg'] = bg;
                break;
              }
            }
          }
        }
      }
      if (!result['--ag-host-fg']) {
        const candidates = [
          doc?.querySelector?.('.agy-shell'),
          doc?.querySelector?.('.bg-background'),
          body
        ].filter(Boolean);
        for (const el of candidates) {
          const fg = getCS(el)?.color || '';
          if (isVisibleColor(fg)) {
            const lum = parseCssLuminance(fg);
            const matchesTone = lum == null ? true : (isLight ? lum < 0.45 : lum > 0.45);
            if (matchesTone) {
              result['--ag-host-fg'] = fg;
              break;
            }
          }
        }
      }
      hostPaletteTokensCache = { isLight, sig: themeSig, ts: now, tokens: result };
      return result;
    }

    function applyHostPaletteToSurface(surfaceEl, isLight) {
      if (!surfaceEl || !surfaceEl.style) return;
      const nextThemeAttr = isLight ? 'light' : 'dark';
      if (surfaceEl.getAttribute?.('data-ag-theme') !== nextThemeAttr) {
        surfaceEl.setAttribute('data-ag-theme', nextThemeAttr);
      }
      const tokens = readHostPaletteTokens(isLight);
      const tokenNames = [
        '--ag-host-bg',
        '--ag-host-theme-bg',
        '--ag-host-card',
        '--ag-host-surface',
        '--ag-host-surface-inset',
        '--ag-host-surface-elevated',
        '--ag-host-border',
        '--ag-host-fg',
        '--ag-host-fg-secondary',
        '--ag-host-fg-muted',
        '--ag-host-accent'
      ];
      const palSig = `${nextThemeAttr}|` + tokenNames.map((n) => tokens[n] || '').join('|');
      if (surfaceEl._agLastPaletteSig === palSig) return;
      surfaceEl._agLastPaletteSig = palSig;
      for (const name of tokenNames) {
        if (tokens[name]) surfaceEl.style.setProperty(name, tokens[name]);
        else surfaceEl.style.removeProperty(name);
      }
    }

    function syncAllThemes() {
      if (disposed || !doc) return;
      invalidateHostStyleCaches();
      const isLight = resolveLightTheme();
      if (sidebarBtnEl) {
        const anchor = findSidebarCommunityAnchor(doc);
        syncSidebarBtnGeometryAndTheme(sidebarBtnEl, anchor?.referenceBtn || null, isLight);
      }
      if (pageEl) applyHostPaletteToSurface(pageEl, isLight);
      if (floatingEl) applyHostPaletteToSurface(floatingEl, isLight);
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

    function buildCustomCheckbox({ checked = false, label = '', onChange = null, dataAttr = '' }) {
      let cur = Boolean(checked);
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'ag-cl-checkbox';
      btn.setAttribute('role', 'checkbox');
      btn.setAttribute('aria-checked', cur ? 'true' : 'false');
      if (dataAttr) btn.setAttribute('data-checkbox', dataAttr);

      const box = doc.createElement('span');
      box.className = 'ag-cl-checkbox-box';
      box.setAttribute('aria-hidden', 'true');
      box.appendChild(createSvg(doc, 'check', 10));

      const txt = doc.createElement('span');
      txt.textContent = label;

      btn.appendChild(box);
      btn.appendChild(txt);
      btn.addEventListener('click', () => {
        cur = !cur;
        btn.setAttribute('aria-checked', cur ? 'true' : 'false');
        if (typeof onChange === 'function') onChange(cur);
      });
      return {
        el: btn,
        isChecked: () => cur,
        setChecked: (val) => {
          cur = Boolean(val);
          btn.setAttribute('aria-checked', cur ? 'true' : 'false');
        }
      };
    }

    function openMediaLightbox(src, alt = '') {
      if (!isSafeMediaUrl(src)) return;
      if (!storeState.lightboxOpen) {
        lightboxReturnFocusEl = (doc?.activeElement && doc.activeElement !== doc.body) ? doc.activeElement : null;
      }
      storeState.lightboxOpen = true;
      storeState.lightboxSrc = src;
      storeState.lightboxAlt = String(alt || '');
      syncLightboxView();
      try { pageShell?.lightbox?.root?.querySelector?.('[data-action="lightbox-close"]')?.focus?.(); } catch { }
    }

    function closeMediaLightbox(opts = {}) {
      if (!storeState.lightboxOpen) return false;
      storeState.lightboxOpen = false;
      storeState.lightboxSrc = '';
      storeState.lightboxAlt = '';
      syncLightboxView();
      const focusBack = lightboxReturnFocusEl;
      lightboxReturnFocusEl = null;
      if (!disposed && opts?.restoreFocus !== false) {
        restoreFocusSafely(focusBack);
      }
      return true;
    }

    function syncLightboxView() {
      const lb = pageShell?.lightbox;
      if (!lb) return;
      if (!storeState.lightboxOpen || !storeState.lightboxSrc) {
        lb.root.hidden = true;
        lb.img.removeAttribute('src');
        return;
      }
      lb.img.src = storeState.lightboxSrc;
      lb.img.alt = storeState.lightboxAlt;
      lb.cap.textContent = storeState.lightboxAlt || storeState.lightboxSrc;
      lb.root.hidden = false;
    }

    function copyTextToClipboard(text) {
      try {
        if (win?.navigator?.clipboard?.writeText) {
          void win.navigator.clipboard.writeText(String(text || ''));
        }
      } catch { }
    }

    function buildReactionsBar(surfaceEl, { targetType = 'comment', number, commentId = 0, reactions = null }) {
      const targetNum = Number(number || storeState.activeThreadNumber || ISSUE_NUMBER);
      const rMap = normalizeReactionsMap(reactions || {});
      const bar = doc.createElement('div');
      bar.className = 'ag-cl-reactions-bar';
      bar.setAttribute('data-reactions-target', `${targetType}:${targetType === 'comment' ? commentId : targetNum}`);

      const pillsWrap = doc.createElement('span');
      pillsWrap.className = 'ag-cl-reactions-bar';

      const pillNodesMap = new Map();
      const makePillNode = (def) => {
        const pill = doc.createElement('button');
        pill.type = 'button';
        pill.className = 'ag-cl-react-pill';
        pill.setAttribute('data-react-content', def.id);
        pill.setAttribute('data-react-target', `${targetType}:${targetType === 'comment' ? commentId : targetNum}`);
        pill.setAttribute('title', ex(def.labelKey));
        pill.appendChild(createSvg(doc, def.icon, 11));
        const cEl = doc.createElement('span');
        cEl.className = 'ag-cl-react-count';
        pill.appendChild(cEl);
        pill.addEventListener('click', (ev) => {
          ev.stopPropagation();
          void sendReaction({ targetType, number: targetNum, commentId, content: def.id }, surfaceEl);
        });
        pill._countEl = cEl;
        return pill;
      };

      const renderPills = (curMap) => {
        for (const def of REACTION_DEFS) {
          const cnt = Math.max(0, Number(curMap[def.id] || 0) || 0);
          const rKey = `${targetType}:${targetType === 'comment' ? commentId : targetNum}:${def.id}`;
          const reacted = Boolean(storeState.localReactedKeys[rKey]);
          const shouldShow = cnt > 0 || reacted || def.id === '+1';
          let pill = pillNodesMap.get(def.id) || null;
          if (!shouldShow) {
            if (pill && pill.parentElement === pillsWrap) pill.remove();
            continue;
          }
          if (!pill) {
            pill = makePillNode(def);
            pillNodesMap.set(def.id, pill);
          }
          if (pill.parentElement !== pillsWrap) pillsWrap.appendChild(pill);
          pill.classList.toggle('is-reacted', reacted);
          pill.setAttribute('aria-pressed', reacted ? 'true' : 'false');
          if (pill._countEl.textContent !== String(cnt)) pill._countEl.textContent = String(cnt);
        }
      };

      bar._renderPills = renderPills;
      renderPills(rMap);
      bar.appendChild(pillsWrap);

      const picker = doc.createElement('div');
      picker.className = 'ag-cl-react-picker';
      picker.hidden = true;
      for (const def of REACTION_DEFS) {
        const opt = doc.createElement('button');
        opt.type = 'button';
        opt.className = 'ag-cl-react-pick-opt';
        opt.setAttribute('data-react-pick', def.id);
        opt.setAttribute('title', ex(def.labelKey));
        opt.appendChild(createSvg(doc, def.icon, 12));
        opt.addEventListener('click', (ev) => {
          ev.stopPropagation();
          picker.hidden = true;
          void sendReaction({ targetType, number: targetNum, commentId, content: def.id }, surfaceEl);
        });
        picker.appendChild(opt);
      }

      const addBtn = doc.createElement('button');
      addBtn.type = 'button';
      addBtn.className = 'ag-cl-react-add-btn';
      addBtn.setAttribute('data-action', 'toggle-react-picker');
      addBtn.setAttribute('aria-label', ex('reactAddAria'));
      addBtn.setAttribute('title', ex('reactAddAria'));
      addBtn.appendChild(createSvg(doc, 'smilePlus', 11));
      addBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const willOpen = picker.hidden;
        closeOpenDropdown();
        if (willOpen) {
          picker.hidden = false;
          activeDropdownCloser = () => { picker.hidden = true; };
        }
      });

      bar.appendChild(addBtn);
      bar.appendChild(picker);
      return bar;
    }

    function updateReactionsInPlace(surfaceEl, targetType, number, commentId) {
      const targetKey = `${targetType}:${targetType === 'comment' ? commentId : number}`;
      const entry = threadDetailsMap.get(number);
      let nextMap = null;
      if (targetType === 'comment') {
        const match = entry?.comments?.find((c) => Number(c.commentId) === Number(commentId));
        nextMap = match?.reactions || null;
      } else {
        const match = entry?.thread || storeState.threads.find((t) => t.number === number);
        nextMap = match?.reactions || null;
      }
      if (!nextMap) return;
      for (const root of [surfaceEl, pageEl, floatingEl]) {
        if (!root || typeof root.querySelectorAll !== 'function') continue;
        const bars = Array.from(root.querySelectorAll(`[data-reactions-target="${targetKey}"]`));
        for (const b of bars) {
          if (typeof b._renderPills === 'function') b._renderPills(nextMap);
        }
      }
    }

    function makeMagneticSeg(items, activeId, onPick, ariaLabel = '', persist = false) {
      const seg = doc.createElement('div');
      seg.className = 'ag-cl-seg';
      seg.setAttribute('role', 'tablist');
      if (ariaLabel) seg.setAttribute('aria-label', ariaLabel);
      const thumb = doc.createElement('span');
      thumb.className = 'ag-cl-seg-thumb';
      thumb.setAttribute('aria-hidden', 'true');
      seg.appendChild(thumb);
      const btnMap = new Map();
      for (const item of items) {
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = item.id === activeId ? 'ag-cl-seg-btn is-active' : 'ag-cl-seg-btn';
        btn.setAttribute('role', 'tab');
        btn.setAttribute('aria-selected', item.id === activeId ? 'true' : 'false');
        btn.setAttribute('aria-pressed', item.id === activeId ? 'true' : 'false');
        btn.setAttribute('data-filter-tab', item.id);
        if (item.icon) btn.appendChild(createSvg(doc, item.icon, 11));
        const sp = doc.createElement('span');
        sp.className = 'ag-cl-seg-label';
        sp.textContent = item.label;
        btn.appendChild(sp);
        let cntEl = null;
        if (item.count !== undefined) {
          cntEl = doc.createElement('span');
          cntEl.className = 'ag-cl-seg-count';
          cntEl.textContent = String(item.count);
          btn.appendChild(cntEl);
        }
        btn.addEventListener('click', () => onPick(item.id));
        seg.appendChild(btn);
        btnMap.set(item.id, { btn, labelEl: sp, countEl: cntEl });
      }
      const ctrl = bindMagneticSegment(seg, win);
      if (!persist) segDisposers.push(ctrl.dispose);
      seg._agSegApi = {
        setActive: (nextId) => {
          for (const [id, refs] of btnMap.entries()) {
            const act = id === nextId;
            refs.btn.classList.toggle('is-active', act);
            refs.btn.setAttribute('aria-selected', act ? 'true' : 'false');
            refs.btn.setAttribute('aria-pressed', act ? 'true' : 'false');
          }
          ctrl.syncActive();
        },
        updateItems: (nextItems) => {
          for (const it of nextItems) {
            const refs = btnMap.get(it.id);
            if (!refs) continue;
            if (it.label !== undefined && refs.labelEl.textContent !== it.label) refs.labelEl.textContent = it.label;
            if (it.count !== undefined && refs.countEl && refs.countEl.textContent !== String(it.count)) {
              refs.countEl.textContent = String(it.count);
            }
          }
          ctrl.syncActive();
        },
        syncActive: ctrl.syncActive,
        dispose: ctrl.dispose
      };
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
        list = list.filter((t) => {
          const hay = typeof t._searchText === 'string' ? t._searchText : (t._searchText = buildThreadSearchText(t));
          return hay.includes(q);
        });
      }
      return list;
    }

    function buildTickerItems() {
      const items = [];
      const seen = new Set();
      for (const shot of storeState.danmakuShots) {
        if (seen.has(shot.key)) continue;
        seen.add(shot.key);
        items.push(shot);
      }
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
      return items.slice(0, TICKER_LANE_ITEM_LIMIT * 2);
    }

    function applyTickerSpeedToTrack(track, speed) {
      if (!track) return;
      const spd = TICKER_SPEED_OPTIONS.includes(Number(speed)) ? Number(speed) : 1;
      track.style.setProperty('--ag-cl-speed', String(spd));
      track.setAttribute('data-ticker-rate', String(spd));
      try {
        if (typeof track.getAnimations === 'function') {
          const anims = track.getAnimations();
          if (Array.isArray(anims) && anims.length > 0) {
            for (const a of anims) {
              if (a && typeof a.playbackRate === 'number') a.playbackRate = spd;
            }
          }
        }
      } catch { }
    }

    function setTickerSpeed(nextSpeed) {
      const spd = TICKER_SPEED_OPTIONS.includes(Number(nextSpeed)) ? Number(nextSpeed) : 1;
      storeState.tickerSpeed = spd;
      persistTickerSpeed();
      for (const root of [pageEl, floatingEl]) {
        if (!root) continue;
        root.style.setProperty('--ag-cl-speed', String(spd));
        const tracks = Array.from(root.querySelectorAll?.('.ag-cl-marquee-track') || []);
        tracks.forEach((tr) => applyTickerSpeedToTrack(tr, spd));
        const btns = Array.from(root.querySelectorAll?.('[data-ticker-speed]') || []);
        btns.forEach((b) => {
          const match = Number(b.getAttribute('data-ticker-speed')) === spd;
          b.classList.toggle('is-active', match);
          b.setAttribute('aria-pressed', match ? 'true' : 'false');
        });
      }
    }

    function isTickerCloneNode(el) {
      return Boolean(
        el
        && (el.getAttribute?.('data-ag-ticker-clone') === 'true' || el.getAttribute?.('aria-hidden') === 'true')
      );
    }

    function applyCloneAccessibilityIsolation(node, explicitInteractiveNodes = []) {
      if (!node) return;
      node.setAttribute('aria-hidden', 'true');
      node.setAttribute('data-ag-ticker-clone', 'true');
      node.tabIndex = -1;
      node.setAttribute('tabindex', '-1');
      const seen = new Set();
      const markNonFocusable = (el) => {
        if (!el || seen.has(el)) return;
        seen.add(el);
        el.tabIndex = -1;
        el.setAttribute('tabindex', '-1');
      };
      for (const el of explicitInteractiveNodes) markNonFocusable(el);
      const descendants = node.querySelectorAll?.('button, a, input, textarea, select, [tabindex]') || [];
      for (const el of Array.from(descendants)) markNonFocusable(el);
    }

    function makeTickerBubbleNode(item, isClone = false) {
      const bubble = doc.createElement('div');
      const cls = ['ag-cl-b-bubble'];
      if (item.isFresh) cls.push('is-fresh');
      if (item.isDanmakuShot) cls.push('is-danmaku-shot');
      bubble.className = cls.join(' ');
      bubble.setAttribute('data-bubble-thread', String(item.threadNumber));
      if (item.isDanmakuShot) bubble.setAttribute('data-danmaku-shot', 'true');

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
      const xBtn = makePureXIconButton();
      dock.appendChild(extBtn);
      dock.appendChild(xBtn);
      bubble.appendChild(dock);

      bubble.addEventListener('click', () => {
        selectThread(item.threadNumber);
      });
      if (isClone) {
        applyCloneAccessibilityIsolation(bubble, [extBtn, xBtn]);
      }
      return bubble;
    }

    function insertSymmetricDanmakuIntoTrack(track, shotItem, maxPerHalf = TICKER_LANE_ITEM_LIMIT) {
      if (!track || !shotItem) return false;
      const children = Array.from(track.children || []);
      const firstClone = children.find((el) => isTickerCloneNode(el)) || null;
      const origNode = makeTickerBubbleNode(shotItem, false);
      const cloneNode = makeTickerBubbleNode(shotItem, true);

      if (children.length === 0) {
        track.appendChild(origNode);
        track.appendChild(cloneNode);
      } else {
        track.insertBefore(origNode, track.firstChild);
        if (firstClone) {
          track.insertBefore(cloneNode, firstClone);
        } else {
          track.appendChild(cloneNode);
        }
      }

      const updatedChildren = Array.from(track.children || []);
      const origNodes = updatedChildren.filter((el) => !isTickerCloneNode(el));
      const cloneNodes = updatedChildren.filter((el) => isTickerCloneNode(el));
      const cap = Math.max(1, Number(maxPerHalf) || TICKER_LANE_ITEM_LIMIT);
      while (origNodes.length > cap) {
        origNodes.pop()?.remove?.();
      }
      while (cloneNodes.length > cap) {
        cloneNodes.pop()?.remove?.();
      }
      applyTickerSpeedToTrack(track, storeState.tickerSpeed);
      return true;
    }

    function injectLiveDanmakuBubble(shotItem) {
      if (!shotItem) return;
      if (pageShell?.ticker?.stage) {
        const firstTrack = pageShell.ticker.stage.querySelector('.ag-cl-b-lane .ag-cl-marquee-track');
        if (firstTrack) {
          insertSymmetricDanmakuIntoTrack(firstTrack, shotItem, TICKER_LANE_ITEM_LIMIT);
        } else if (viewState.fullPageOpen) {
          syncPersistentTickerStage(true);
        }
      }
      if (viewState.floatingOpen && !viewState.floatingCollapsed && floatingEl) {
        const floatingFirstTrack = floatingEl.querySelector?.('.ag-cl-b-lane .ag-cl-marquee-track') || null;
        if (floatingFirstTrack) {
          insertSymmetricDanmakuIntoTrack(floatingFirstTrack, shotItem, TICKER_LANE_ITEM_LIMIT);
        }
      }
    }

    function buildDualLaneTicker(isCompactCard = false) {
      const pool = buildTickerItems();
      const bWrap = doc.createElement('div');
      bWrap.className = 'ag-cl-b-wrap';
      bWrap.setAttribute('data-ag-ticker-stage', 'true');

      const bMeta = doc.createElement('div');
      bMeta.className = 'ag-cl-b-meta';

      const metaLeft = doc.createElement('div');
      metaLeft.className = 'ag-cl-b-meta-left';
      const bHint = doc.createElement('span');
      bHint.className = 'ag-cl-b-hint';
      bHint.appendChild(createSvg(doc, 'layers', 11));
      const bHintTxt = doc.createElement('span');
      bHintTxt.textContent = ex('tickerHint', { count: pool.length });
      bHint.appendChild(bHintTxt);
      metaLeft.appendChild(bHint);

      if (!isCompactCard) {
        const guideEl = doc.createElement('span');
        guideEl.className = 'ag-cl-b-guide';
        guideEl.setAttribute('data-ag-danmaku-guide', 'true');
        guideEl.textContent = ex('danmakuGuide');
        metaLeft.appendChild(guideEl);
      }
      bMeta.appendChild(metaLeft);

      const metaRight = doc.createElement('div');
      metaRight.className = 'ag-cl-b-meta-right';

      if (!isCompactCard) {
        const speedGroup = doc.createElement('div');
        speedGroup.className = 'ag-cl-speed-group';
        speedGroup.setAttribute('role', 'group');
        speedGroup.setAttribute('data-ag-ticker-speed', 'true');
        speedGroup.setAttribute('aria-label', ex('danmakuSpeedAria'));
        for (const spd of TICKER_SPEED_OPTIONS) {
          const btn = doc.createElement('button');
          btn.type = 'button';
          const isAct = Number(storeState.tickerSpeed) === spd;
          btn.className = isAct ? 'ag-cl-speed-btn is-active' : 'ag-cl-speed-btn';
          btn.setAttribute('data-ticker-speed', String(spd));
          btn.setAttribute('aria-pressed', isAct ? 'true' : 'false');
          btn.textContent = `${spd.toFixed(1)}x`;
          btn.addEventListener('click', () => setTickerSpeed(spd));
          speedGroup.appendChild(btn);
        }
        metaRight.appendChild(speedGroup);
      }

      const pausePill = doc.createElement('span');
      pausePill.className = 'ag-cl-b-pause-pill';
      pausePill.textContent = storeState.paused ? ex('tickerManualPaused') : ex('tickerReadyHint');
      metaRight.appendChild(pausePill);
      bMeta.appendChild(metaRight);
      bWrap.appendChild(bMeta);

      const bStage = doc.createElement('div');
      bStage.className = 'ag-cl-b-stage';

      if (pool.length) {
        const fadeL = doc.createElement('div');
        fadeL.className = 'ag-cl-b-fade-l';
        fadeL.setAttribute('aria-hidden', 'true');
        const fadeR = doc.createElement('div');
        fadeR.className = 'ag-cl-b-fade-r';
        fadeR.setAttribute('aria-hidden', 'true');

        const lane1 = pool.filter((_, i) => i % 2 === 0).slice(0, TICKER_LANE_ITEM_LIMIT);
        const lane2 = pool.filter((_, i) => i % 2 === 1).slice(0, TICKER_LANE_ITEM_LIMIT);
        const safeLane1 = lane1.length ? lane1 : pool.slice(0, TICKER_LANE_ITEM_LIMIT);
        const safeLane2 = lane2.length ? lane2 : safeLane1;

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
          items.forEach((it) => track.appendChild(makeTickerBubbleNode(it, false)));
          items.forEach((it) => track.appendChild(makeTickerBubbleNode(it, true)));
          lane.appendChild(track);
          scheduleTickerTrackRateSync(track, isCompactCard ? 'floating' : 'fullpage');
          return lane;
        };

        bStage.appendChild(makeLane(safeLane1, Math.max(30, safeLane1.length * 6.2), false));
        if (!isCompactCard || viewState.cardWidth >= 560) {
          bStage.appendChild(makeLane(safeLane2, Math.max(38, safeLane2.length * 7.4), true));
        }
        bStage.appendChild(fadeL);
        bStage.appendChild(fadeR);
      }
      bWrap.appendChild(bStage);
      return bWrap;
    }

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

    function createLoadMoreThreadsBtn(shown, total, listEl, countBadgeEl) {
      const moreBtn = doc.createElement('button');
      moreBtn.type = 'button';
      moreBtn.className = 'ag-cl-btn ag-cl-load-more-btn';
      moreBtn.setAttribute('data-action', 'load-more-threads');
      moreBtn.textContent = ex('loadMoreThreads', { shown, total });
      moreBtn.addEventListener('click', () => {
        storeState.renderedThreadLimit += LEFT_LIST_PAGE_SIZE;
        populateThreadListContainer(listEl, countBadgeEl, true, { appendOnly: true, syncAll: true });
      });
      return moreBtn;
    }

    function syncThreadCardSelectionInPlace(listEl) {
      if (!listEl || typeof listEl.querySelectorAll !== 'function') return;
      const targetNum = storeState.rightMode === 'thread' ? String(storeState.activeThreadNumber || '') : '';
      const prevSelected = Array.from(listEl.querySelectorAll('.ag-cl-thread-card.is-selected') || []);
      for (const el of prevSelected) {
        if (el.getAttribute('data-thread-number') !== targetNum) {
          el.classList.remove('is-selected');
          el.setAttribute('aria-pressed', 'false');
        }
      }
      if (targetNum) {
        const nextCard = listEl.querySelector(`.ag-cl-thread-card[data-thread-number="${targetNum}"]`);
        if (nextCard) {
          nextCard.classList.add('is-selected');
          nextCard.setAttribute('aria-pressed', 'true');
        }
      }
    }

    function populateThreadListContainer(listEl, countBadgeEl, forceRebuild = false, listOpts = {}) {
      if (!listEl) return;
      const filtered = getFilteredThreads();
      const nextCountText = ex('leftPaneCount', { count: filtered.length });
      if (countBadgeEl && countBadgeEl.textContent !== nextCountText) countBadgeEl.textContent = nextCountText;

      const targetVisibleCount = Math.min(filtered.length, Math.max(LEFT_LIST_PAGE_SIZE, storeState.renderedThreadLimit));
      const targetSlice = filtered.slice(0, targetVisibleCount);
      const effectiveListSyncFp = filtered.length > 0 ? 'has-threads' : storeState.syncStatus;
      const dataFp = [
        lang,
        effectiveListSyncFp,
        storeState.filterTab,
        storeState.searchQuery,
        filtered.length,
        targetVisibleCount,
        targetSlice.map((t) => `${t.number}:${t.state}:${t.commentsCount}:${t.updatedMs}:${t.title.length}`).join(',')
      ].join('|');
      const fullFp = `${dataFp}|${storeState.rightMode}|${storeState.activeThreadNumber}`;

      if (!forceRebuild && listEl._agListFp === fullFp) return;

      if (!forceRebuild && !listOpts.appendOnly && listEl._agListDataFp === dataFp && listEl._agRenderedCount > 0) {
        listEl._agListFp = fullFp;
        syncThreadCardSelectionInPlace(listEl);
        return;
      }

      const prevScrollTop = listEl.scrollTop || 0;

      if (
        listOpts.appendOnly
        && filtered.length > 0
        && listEl._agRenderedCount > 0
        && listEl._agRenderedCount < targetVisibleCount
        && Array.isArray(listEl._agRenderedNums)
        && listEl._agRenderedNums.length === listEl._agRenderedCount
        && listEl._agRenderedNums.every((n, idx) => filtered[idx] && filtered[idx].number === n)
      ) {
        cancelProgressiveThreadRender();
        const prevShown = listEl._agRenderedCount;
        const oldMoreBtn = listEl.querySelector?.('[data-action="load-more-threads"]') || null;
        const frag = doc.createDocumentFragment();
        for (let i = prevShown; i < targetVisibleCount; i++) {
          frag.appendChild(buildThreadCard(filtered[i]));
        }
        if (oldMoreBtn && oldMoreBtn.parentElement === listEl) {
          listEl.insertBefore(frag, oldMoreBtn);
          if (targetVisibleCount < filtered.length) {
            oldMoreBtn.textContent = ex('loadMoreThreads', { shown: targetVisibleCount, total: filtered.length });
          } else {
            oldMoreBtn.remove();
          }
        } else {
          listEl.appendChild(frag);
          if (targetVisibleCount < filtered.length) {
            listEl.appendChild(createLoadMoreThreadsBtn(targetVisibleCount, filtered.length, listEl, countBadgeEl));
          }
        }
        listEl._agRenderedCount = targetVisibleCount;
        listEl._agRenderedNums = targetSlice.map((t) => t.number);
        listEl._agListDataFp = dataFp;
        listEl._agListFp = fullFp;
        listEl.scrollTop = prevScrollTop;
        return;
      }

      cancelProgressiveThreadRender();
      listEl._agListFp = fullFp;
      listEl._agListDataFp = dataFp;
      listEl._agRenderedCount = 0;
      listEl._agRenderedNums = [];
      if (!storeState.threads.length && storeState.syncStatus === 'error') {
        const cat = storeState.errorCategory || 'network_offline';
        const existingErrCard = listEl.querySelector?.('.ag-cl-state-card[data-state="error"]');
        const existingRetryBtn = existingErrCard?.querySelector?.('[data-action="retry-sync-hub"]');
        if (existingErrCard && existingRetryBtn) {
          existingErrCard.setAttribute('data-error-category', cat);
          const titleSp = existingErrCard.querySelector?.('.ag-cl-state-title > span');
          if (titleSp) {
            titleSp.textContent = cat === 'rate_limited'
              ? ex('rightOfflineRateLimitedTitle')
              : (cat === 'auth_expired' ? ex('rightOfflineAuthTitle') : ex('rightOfflineNetworkTitle'));
          }
          const subNode = existingErrCard.querySelector?.('.ag-cl-state-sub');
          if (subNode) {
            if (cat === 'rate_limited') subNode.setAttribute('data-ag-rate-limit-countdown', 'true');
            else subNode.removeAttribute('data-ag-rate-limit-countdown');
            subNode.textContent = buildResilienceMessageText() || ex('errorIndexSub');
          }
          const retryLabel = existingRetryBtn.querySelector?.('[data-cl-btn-label="true"]') || existingRetryBtn.querySelector?.('span:last-child');
          if (retryLabel) retryLabel.textContent = ex('btnRetry');
          return;
        }
      }

      listEl.replaceChildren();

      if (filtered.length > 0) {
        const useProgressive = !listOpts.syncAll
          && filtered.length > PROGRESSIVE_LIST_THRESHOLD
          && targetVisibleCount > PROGRESSIVE_INITIAL_BATCH;
        const initialCount = useProgressive ? PROGRESSIVE_INITIAL_BATCH : targetVisibleCount;

        const frag = doc.createDocumentFragment();
        for (let i = 0; i < initialCount; i++) {
          frag.appendChild(buildThreadCard(filtered[i]));
        }
        let moreBtn = null;
        if (initialCount < filtered.length) {
          moreBtn = createLoadMoreThreadsBtn(initialCount, filtered.length, listEl, countBadgeEl);
          frag.appendChild(moreBtn);
        }
        listEl.appendChild(frag);
        listEl._agRenderedCount = initialCount;
        listEl._agRenderedNums = filtered.slice(0, initialCount).map((t) => t.number);
        listEl.scrollTop = prevScrollTop;

        if (useProgressive && initialCount < targetVisibleCount) {
          const myToken = progressiveRenderToken;
          const finishRemaining = () => {
            progressiveRenderHandle = null;
            progressiveRenderKind = '';
            if (disposed || myToken !== progressiveRenderToken || !viewState.fullPageOpen) return;
            if (!listEl.isConnected || listEl._agListDataFp !== dataFp) return;
            const curShown = listEl._agRenderedCount || initialCount;
            if (curShown >= targetVisibleCount) return;
            const keepScrollTop = listEl.scrollTop || 0;
            const tailFrag = doc.createDocumentFragment();
            for (let i = curShown; i < targetVisibleCount; i++) {
              tailFrag.appendChild(buildThreadCard(filtered[i]));
            }
            const curMoreBtn = listEl.querySelector?.('[data-action="load-more-threads"]') || moreBtn;
            if (curMoreBtn && curMoreBtn.parentElement === listEl) {
              listEl.insertBefore(tailFrag, curMoreBtn);
              if (targetVisibleCount < filtered.length) {
                curMoreBtn.textContent = ex('loadMoreThreads', { shown: targetVisibleCount, total: filtered.length });
              } else {
                curMoreBtn.remove();
              }
            } else {
              listEl.appendChild(tailFrag);
              if (targetVisibleCount < filtered.length) {
                listEl.appendChild(createLoadMoreThreadsBtn(targetVisibleCount, filtered.length, listEl, countBadgeEl));
              }
            }
            listEl._agRenderedCount = targetVisibleCount;
            listEl._agRenderedNums = targetSlice.map((t) => t.number);
            syncThreadCardSelectionInPlace(listEl);
            listEl.scrollTop = keepScrollTop;
          };

          if (typeof win?.requestIdleCallback === 'function') {
            progressiveRenderKind = 'idle';
            progressiveRenderHandle = win.requestIdleCallback(finishRemaining, { timeout: 40 });
          } else if (typeof win?.requestAnimationFrame === 'function') {
            progressiveRenderKind = 'raf';
            progressiveRenderHandle = win.requestAnimationFrame(finishRemaining);
          } else {
            progressiveRenderKind = 'timeout';
            progressiveRenderHandle = setTimeout(finishRemaining, 0);
          }
        }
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
        const cat = storeState.errorCategory || 'network_offline';
        stateBox.setAttribute('data-state', 'error');
        stateBox.setAttribute('data-error-category', cat);
        const tt = doc.createElement('div');
        tt.className = 'ag-cl-state-title';
        tt.appendChild(createSvg(doc, 'alert', 13));
        const tSp = doc.createElement('span');
        tSp.textContent = cat === 'rate_limited'
          ? ex('rightOfflineRateLimitedTitle')
          : (cat === 'auth_expired' ? ex('rightOfflineAuthTitle') : ex('rightOfflineNetworkTitle'));
        tt.appendChild(tSp);
        stateBox.appendChild(tt);

        const sub = doc.createElement('div');
        sub.className = 'ag-cl-state-sub';
        if (cat === 'rate_limited') sub.setAttribute('data-ag-rate-limit-countdown', 'true');
        sub.textContent = buildResilienceMessageText() || ex('errorIndexSub');
        stateBox.appendChild(sub);

        const ops = doc.createElement('div');
        ops.className = 'ag-cl-state-ops';
        const retry = doc.createElement('button');
        retry.type = 'button';
        retry.className = 'ag-cl-btn is-sm is-primary';
        retry.setAttribute('data-action', 'retry-sync-hub');
        retry.setAttribute('data-cl-action', 'retry-sync');
        mountRefreshIconSlot(retry, 11);
        const rSp = doc.createElement('span');
        rSp.setAttribute('data-cl-btn-label', 'true');
        rSp.textContent = ex('btnRetry');
        retry.appendChild(rSp);
        retry.addEventListener('click', () => {
          void triggerSmoothRefreshButton(retry, () => syncHubIndex({ force: true }));
        });
        ops.appendChild(retry);

        if (cat === 'rate_limited' || cat === 'auth_expired') {
          const authBtn = doc.createElement('button');
          authBtn.type = 'button';
          authBtn.className = 'ag-cl-btn is-sm';
          authBtn.setAttribute('data-action', 'connect-github-from-offline');
          authBtn.textContent = cat === 'auth_expired' ? ex('btnReconnectGithub') : ex('btnConnectGithubHighQuota');
          authBtn.addEventListener('click', () => { void triggerPasswordlessAuth(pageEl); });
          ops.appendChild(authBtn);
        }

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

    function buildCustomDropdown({
      ariaLabel,
      triggerAction,
      selectedId,
      options,
      direction = 'up',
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
        if (activeDropdownCloser === closeSelf) {
          activeDropdownCloser = null;
          dropdownReturnFocusEl = null;
        }
      };

      const openSelf = () => {
        closeOpenDropdown();
        wrap.setAttribute('data-open', 'true');
        trigger.setAttribute('aria-expanded', 'true');
        popover.hidden = false;
        activeDropdownCloser = closeSelf;
        dropdownReturnFocusEl = trigger;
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
        else if (storeState.pendingAction?.type === 'react') msg.textContent = ex('authNeededReact');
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

    function buildNewIssueDrawer(surfaceEl) {
      const frag = doc.createDocumentFragment();

      const head = doc.createElement('div');
      head.className = 'ag-cl-pane-head';
      const headLeft = doc.createElement('div');
      headLeft.className = 'ag-cl-pane-head-left';
      headLeft.appendChild(buildExpandLeftPaneBtn());
      const title = doc.createElement('span');
      title.className = 'ag-cl-pane-title';
      title.appendChild(createSvg(doc, 'issueOpen', 14, 'ag-cl-tone-emerald'));
      const tSp = doc.createElement('span');
      tSp.textContent = ex('newIssueTitle');
      title.appendChild(tSp);
      headLeft.appendChild(title);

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

      head.appendChild(headLeft);
      head.appendChild(backBtn);
      frag.appendChild(head);

      const form = doc.createElement('form');
      form.className = 'ag-cl-drawer-body';
      form.setAttribute('data-ag-new-issue-form', 'true');

      const sub = doc.createElement('div');
      sub.className = 'ag-cl-drawer-sub';
      sub.textContent = ex('newIssueSub');
      form.appendChild(sub);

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
      bindImeEnterGuard(titleInput);
      titleField.appendChild(titleLbl);
      titleField.appendChild(titleInput);
      form.appendChild(titleField);

      const bodyField = doc.createElement('div');
      bodyField.className = 'ag-cl-field';
      const bodyHead = doc.createElement('div');
      bodyHead.className = 'ag-cl-field-head-row';
      const bodyLbl = doc.createElement('label');
      bodyLbl.className = 'ag-cl-field-label';
      bodyLbl.textContent = ex('fieldIssueBodyOptional');
      const bodyMediaOps = doc.createElement('div');
      bodyMediaOps.className = 'ag-cl-drawer-media-ops';
      const bodyArea = doc.createElement('textarea');
      bodyArea.className = 'ag-cl-textarea';
      bodyArea.maxLength = MAX_ISSUE_BODY_LEN;
      bodyArea.setAttribute('data-field', 'issue-body');
      bodyArea.placeholder = ex('fieldIssueBodyPhOptional');
      bodyArea.value = storeState.issueForm.body;
      bodyArea.addEventListener('input', () => {
        storeState.issueForm.body = bodyArea.value;
      });
      const issueMediaBundle = createDrawerImageUploadControls({
        inputEl: bodyArea,
        dropTargetEl: bodyField,
        surfaceEl,
        onSyncDraft: (nextVal) => { storeState.issueForm.body = nextVal; }
      });
      bodyMediaOps.appendChild(issueMediaBundle.pickBtn);
      bodyMediaOps.appendChild(issueMediaBundle.urlToggleBtn);
      bodyHead.appendChild(bodyLbl);
      bodyHead.appendChild(bodyMediaOps);
      bodyField.appendChild(bodyHead);
      bodyField.appendChild(issueMediaBundle.fileInput);
      bodyField.appendChild(issueMediaBundle.urlPop);
      bodyField.appendChild(issueMediaBundle.feedbackBar);
      bodyField.appendChild(bodyArea);
      form.appendChild(bodyField);

      const envRow = doc.createElement('div');
      envRow.className = 'ag-cl-check-row';
      const envCk = buildCustomCheckbox({
        checked: storeState.issueForm.includeEnv,
        label: ex('fieldIncludeEnv'),
        dataAttr: 'issue-include-env',
        onChange: (nextVal) => { storeState.issueForm.includeEnv = nextVal; }
      });

      const envPreview = doc.createElement('span');
      envPreview.className = 'ag-cl-env-preview';
      envPreview.textContent = buildLocalEnvLabel(deps.version, win?.navigator);
      envRow.appendChild(envCk.el);
      envRow.appendChild(envPreview);
      form.appendChild(envRow);

      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        if (storeState.creatingIssue) return;
        const bodyVal = String(bodyArea.value || '').trim();
        const res = await submitNewIssue({
          category: storeState.issueForm.category,
          title: titleInput.value,
          body: bodyVal,
          includeEnv: envCk.isChecked(),
          minimalTitleOnly: !bodyVal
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
        const bodyVal = String(bodyArea.value || '').trim();
        const res = await submitNewIssue({
          category: storeState.issueForm.category,
          title: titleInput.value,
          body: bodyVal,
          includeEnv: envCk.isChecked(),
          minimalTitleOnly: !bodyVal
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

    function buildNewPrDrawer(surfaceEl) {
      const frag = doc.createDocumentFragment();

      const head = doc.createElement('div');
      head.className = 'ag-cl-pane-head';
      const headLeft = doc.createElement('div');
      headLeft.className = 'ag-cl-pane-head-left';
      headLeft.appendChild(buildExpandLeftPaneBtn());
      const title = doc.createElement('span');
      title.className = 'ag-cl-pane-title';
      title.appendChild(createSvg(doc, 'prOpen', 14, 'ag-cl-tone-emerald'));
      const tSp = doc.createElement('span');
      tSp.textContent = ex('newPrTitle');
      title.appendChild(tSp);
      headLeft.appendChild(title);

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

      head.appendChild(headLeft);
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
      bindImeEnterGuard(headInput);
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
      bindImeEnterGuard(baseInput);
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
      bindImeEnterGuard(titleInput);
      titleField.appendChild(titleLbl);
      titleField.appendChild(titleInput);
      form.appendChild(titleField);

      const bodyField = doc.createElement('div');
      bodyField.className = 'ag-cl-field';
      const bodyHead = doc.createElement('div');
      bodyHead.className = 'ag-cl-field-head-row';
      const bodyLbl = doc.createElement('label');
      bodyLbl.className = 'ag-cl-field-label';
      bodyLbl.textContent = ex('fieldPrBody');
      const bodyMediaOps = doc.createElement('div');
      bodyMediaOps.className = 'ag-cl-drawer-media-ops';
      const bodyArea = doc.createElement('textarea');
      bodyArea.className = 'ag-cl-textarea';
      bodyArea.maxLength = MAX_ISSUE_BODY_LEN;
      bodyArea.setAttribute('data-field', 'pr-body');
      bodyArea.placeholder = ex('fieldPrBodyPh');
      bodyArea.value = storeState.prForm.body;
      bodyArea.addEventListener('input', () => { storeState.prForm.body = bodyArea.value; });
      const prMediaBundle = createDrawerImageUploadControls({
        inputEl: bodyArea,
        dropTargetEl: bodyField,
        surfaceEl,
        onSyncDraft: (nextVal) => { storeState.prForm.body = nextVal; }
      });
      bodyMediaOps.appendChild(prMediaBundle.pickBtn);
      bodyMediaOps.appendChild(prMediaBundle.urlToggleBtn);
      bodyHead.appendChild(bodyLbl);
      bodyHead.appendChild(bodyMediaOps);
      bodyField.appendChild(bodyHead);
      bodyField.appendChild(prMediaBundle.fileInput);
      bodyField.appendChild(prMediaBundle.urlPop);
      bodyField.appendChild(prMediaBundle.feedbackBar);
      bodyField.appendChild(bodyArea);
      form.appendChild(bodyField);

      const ckRow = doc.createElement('div');
      ckRow.className = 'ag-cl-check-row';
      const prCk = buildCustomCheckbox({
        checked: storeState.prForm.appendChecklist,
        label: ex('fieldPrChecklist'),
        dataAttr: 'pr-append-checklist',
        onChange: (nextVal) => { storeState.prForm.appendChecklist = nextVal; }
      });
      ckRow.appendChild(prCk.el);
      form.appendChild(ckRow);

      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        if (storeState.creatingPr) return;
        const res = await submitNewPr({
          head: headInput.value,
          base: baseInput.value,
          title: titleInput.value,
          body: bodyArea.value,
          appendChecklist: prCk.isChecked()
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
          appendChecklist: prCk.isChecked()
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

    function setComposerTextAndFocus(surfaceEl, nextText) {
      const num = storeState.activeThreadNumber || ISSUE_NUMBER;
      storeState.draftByThread[num] = nextText;
      storeState.composerMode = 'write';
      const compApi = surfaceEl?._agComposerApi;
      if (compApi && typeof compApi.syncDraftAndFocus === 'function') {
        compApi.syncDraftAndFocus(nextText);
        return;
      }
      const input = surfaceEl?.querySelector?.('.ag-cl-composer .ag-cl-input');
      if (input) {
        input.value = nextText;
        try {
          input.focus();
          const len = input.value.length;
          if (typeof input.setSelectionRange === 'function') input.setSelectionRange(len, len);
        } catch { }
      }
    }

    function focusReplyAt(surfaceEl, author) {
      const num = storeState.activeThreadNumber || ISSUE_NUMBER;
      const mention = `@${author} `;
      const cur = String(storeState.draftByThread[num] || '');
      const next = cur.startsWith(mention) ? cur : `${mention}${cur}`;
      setComposerTextAndFocus(surfaceEl, next);
    }

    function quoteReplyComment(surfaceEl, c) {
      const num = storeState.activeThreadNumber || ISSUE_NUMBER;
      const rawSrc = String(c.markdownBody || c.body || '').trim();
      const firstLine = (rawSrc.split(/\r?\n/).find((l) => l.trim() && !l.trim().startsWith('>')) || c.body || '').trim().slice(0, 140);
      const quoteBlock = `> @${c.author}: ${firstLine}\n\n@${c.author} `;
      const cur = String(storeState.draftByThread[num] || '').trim();
      const next = cur ? `${quoteBlock}${cur}` : quoteBlock;
      setComposerTextAndFocus(surfaceEl, next);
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
      bodyEl.appendChild(renderGfmToElement(doc, c.markdownBody || c.body || '', {
        ex,
        onOpenLink: (u) => openExternalSafe(u, true),
        onOpenLightbox: (src, alt) => openMediaLightbox(src, alt),
        onJumpThread: (num) => selectThread(num, { force: true }),
        onCopyCode: (codeTxt) => copyTextToClipboard(codeTxt)
      }));

      const footer = doc.createElement('div');
      footer.className = 'ag-cl-msg-footer';

      footer.appendChild(buildReactionsBar(surfaceEl, {
        targetType: 'comment',
        number: c.threadNumber,
        commentId: c.commentId,
        reactions: c.reactions || { '+1': c.reactionsCount }
      }));

      const ops = doc.createElement('div');
      ops.className = 'ag-cl-msg-ops';

      if (!isCompact) {
        const quoteBtn = doc.createElement('button');
        quoteBtn.type = 'button';
        quoteBtn.className = 'ag-cl-btn is-ghost';
        quoteBtn.setAttribute('data-action', 'quote-reply');
        quoteBtn.appendChild(createSvg(doc, 'quote', 10));
        const qSp = doc.createElement('span');
        qSp.textContent = ex('btnQuoteReply');
        quoteBtn.appendChild(qSp);
        quoteBtn.addEventListener('click', () => quoteReplyComment(surfaceEl, c));
        ops.appendChild(quoteBtn);
      }

      const repBtn = doc.createElement('button');
      repBtn.type = 'button';
      repBtn.className = 'ag-cl-btn is-ghost';
      repBtn.setAttribute('data-action', 'reply-at-author');
      repBtn.textContent = ex('btnReplyAt', { author: c.author });
      repBtn.addEventListener('click', () => focusReplyAt(surfaceEl, c.author));
      ops.appendChild(repBtn);

      ops.appendChild(makePureXIconButton());
      footer.appendChild(ops);

      content.appendChild(meta);
      content.appendChild(bodyEl);
      content.appendChild(footer);
      main.appendChild(content);
      row.appendChild(main);
      return row;
    }

    let uploadPlaceholderSeq = 0;

    function isLikelyImageFile(file) {
      if (!file || typeof file !== 'object') return false;
      const mime = String(file.type || '').trim().toLowerCase();
      if (mime.startsWith('image/')) return true;
      const name = String(file.name || '').trim();
      return UPLOAD_IMAGE_EXT_RE.test(name);
    }

    function extractImageFilesFromTransfer(transferObj) {
      if (!transferObj) return [];
      const collected = [];
      const items = Array.from(transferObj.items || []);
      for (const item of items) {
        if (!item) continue;
        const mime = String(item.type || '').trim().toLowerCase();
        const isFileKind = !item.kind || item.kind === 'file';
        if (isFileKind && (mime.startsWith('image/') || typeof item.getAsFile === 'function')) {
          const file = typeof item.getAsFile === 'function' ? item.getAsFile() : null;
          if (file && isLikelyImageFile(file)) collected.push(file);
        }
      }
      if (collected.length > 0) return collected;
      const files = Array.from(transferObj.files || []);
      for (const f of files) {
        if (f && isLikelyImageFile(f)) collected.push(f);
      }
      return collected;
    }

    function bytesToBase64(uint8) {
      let binary = '';
      const chunkSize = 0x8000;
      for (let i = 0; i < uint8.length; i += chunkSize) {
        const slice = uint8.subarray(i, i + chunkSize);
        binary += String.fromCharCode.apply(null, slice);
      }
      if (typeof win?.btoa === 'function') return win.btoa(binary);
      if (typeof btoa === 'function') return btoa(binary);
      if (typeof Buffer !== 'undefined') return Buffer.from(uint8).toString('base64');
      return '';
    }

    async function readImageFileAsUploadPayload(file) {
      const safeName = String(file?.name || '').replace(/[\\/]+/g, '/').split('/').pop() || '';
      if (typeof file?.dataUrl === 'string' && file.dataUrl.trim()) {
        return { dataUrl: file.dataUrl.trim(), fileName: safeName };
      }
      if (typeof file?.dataBase64 === 'string' && file.dataBase64.trim()) {
        return { dataBase64: file.dataBase64.trim(), fileName: safeName };
      }
      const FileReaderCtor = win?.FileReader || (typeof FileReader !== 'undefined' ? FileReader : null);
      if (FileReaderCtor && typeof Blob !== 'undefined' && file instanceof Blob) {
        const dataUrl = await new Promise((resolveRead, rejectRead) => {
          const reader = new FileReaderCtor();
          reader.onload = () => resolveRead(String(reader.result || ''));
          reader.onerror = () => rejectRead(new Error('file_read_failed'));
          reader.readAsDataURL(file);
        });
        return { dataUrl, fileName: safeName };
      }
      if (FileReaderCtor && typeof file === 'object') {
        try {
          const dataUrl = await new Promise((resolveRead, rejectRead) => {
            const reader = new FileReaderCtor();
            reader.onload = () => resolveRead(String(reader.result || ''));
            reader.onerror = () => rejectRead(new Error('file_read_failed'));
            reader.readAsDataURL(file);
          });
          if (dataUrl) return { dataUrl, fileName: safeName };
        } catch { }
      }
      if (typeof file?.arrayBuffer === 'function') {
        const ab = await file.arrayBuffer();
        const bytes = new Uint8Array(ab);
        return { dataBase64: bytesToBase64(bytes), fileName: safeName };
      }
      throw new Error('file_read_unsupported');
    }

    function buildUniqueUploadPlaceholder(currentText, rawFileName) {
      uploadPlaceholderSeq += 1;
      const base = String(rawFileName || '')
        .replace(/[\\/]+/g, '/')
        .split('/')
        .pop()
        .replace(/[\r\n\t\0\[\]()<>`]/g, '')
        .trim();
      const label = base || `image-${uploadPlaceholderSeq}.png`;
      let token = `![Uploading ${label}...]()`;
      if (String(currentText || '').includes(token)) {
        token = `![Uploading image-${uploadPlaceholderSeq}-${label}...]()`;
      }
      return { token, label };
    }

    function insertTextAtInputCursor(inputEl, snippet, onSyncDraft) {
      if (!inputEl) return;
      const cur = String(inputEl.value || '');
      const start = typeof inputEl.selectionStart === 'number' ? inputEl.selectionStart : cur.length;
      const end = typeof inputEl.selectionEnd === 'number' ? inputEl.selectionEnd : start;
      const nextVal = cur.slice(0, start) + snippet + cur.slice(end);
      inputEl.value = nextVal;
      if (typeof onSyncDraft === 'function') onSyncDraft(nextVal);
      try {
        inputEl.dispatchEvent(new Event('input', { bubbles: true }));
      } catch { }
      try {
        const caret = start + snippet.length;
        if (typeof inputEl.setSelectionRange === 'function') inputEl.setSelectionRange(caret, caret);
      } catch { }
    }

    function replaceInputTokenPrecisely(inputEl, token, replacement, onSyncDraft) {
      if (!inputEl || !token) return false;
      const cur = String(inputEl.value || '');
      const idx = cur.indexOf(token);
      if (idx < 0) return false;
      const nextVal = cur.slice(0, idx) + replacement + cur.slice(idx + token.length);
      inputEl.value = nextVal;
      if (typeof onSyncDraft === 'function') onSyncDraft(nextVal);
      try {
        inputEl.dispatchEvent(new Event('input', { bubbles: true }));
      } catch { }
      return true;
    }

    function formatUploadErrorText(res) {
      const code = String(res?.errorCode || res?.reason || '').trim();
      if (res?.requiresAuth === true || code === 'auth_required') return ex('uploadAuthNeeded');
      if (code === 'image_too_large') return ex('uploadTooLarge');
      if (code === 'unsupported_image_format') return ex('uploadUnsupportedFormat');
      if (code === 'assets_repo_private') return ex('uploadRepoPrivate');
      return ex('uploadFailed', { msg: String(res?.error || res?.message || 'upload_error') });
    }

    function createUploadFeedbackController(surfaceEl, onOpenUrlFallback) {
      const bar = doc.createElement('div');
      bar.className = 'ag-cl-paste-hint';
      bar.setAttribute('data-ag-upload-feedback', 'true');
      bar.hidden = true;

      const msgEl = doc.createElement('span');
      msgEl.setAttribute('data-ag-upload-feedback-text', 'true');
      const opsEl = doc.createElement('span');
      opsEl.className = 'ag-cl-editor-bottom-right';

      const connectBtn = doc.createElement('button');
      connectBtn.type = 'button';
      connectBtn.className = 'ag-cl-btn is-sm is-primary';
      connectBtn.setAttribute('data-action', 'upload-connect-github');
      connectBtn.appendChild(createSvg(doc, 'key', 10));
      const cSp = doc.createElement('span');
      cSp.textContent = ex('authBtnConnect');
      connectBtn.appendChild(cSp);
      connectBtn.hidden = true;
      connectBtn.addEventListener('click', () => {
        void triggerPasswordlessAuth(surfaceEl);
      });

      const urlFallbackBtn = doc.createElement('button');
      urlFallbackBtn.type = 'button';
      urlFallbackBtn.className = 'ag-cl-btn is-ghost';
      urlFallbackBtn.setAttribute('data-action', 'upload-open-url-fallback');
      urlFallbackBtn.appendChild(createSvg(doc, 'image', 10));
      const uSp = doc.createElement('span');
      uSp.textContent = ex('uploadOpenUrlFallback');
      urlFallbackBtn.appendChild(uSp);
      urlFallbackBtn.addEventListener('click', () => {
        if (typeof onOpenUrlFallback === 'function') onOpenUrlFallback();
      });

      const dismissBtn = doc.createElement('button');
      dismissBtn.type = 'button';
      dismissBtn.className = 'ag-cl-btn is-ghost';
      dismissBtn.setAttribute('data-action', 'dismiss-upload-feedback');
      dismissBtn.appendChild(createSvg(doc, 'close', 10));
      dismissBtn.addEventListener('click', () => {
        bar.hidden = true;
      });

      opsEl.appendChild(connectBtn);
      opsEl.appendChild(urlFallbackBtn);
      opsEl.appendChild(dismissBtn);
      bar.appendChild(msgEl);
      bar.appendChild(opsEl);

      return {
        el: bar,
        show: (message, { requiresAuth = false } = {}) => {
          msgEl.textContent = String(message || '');
          connectBtn.hidden = !requiresAuth;
          bar.hidden = false;
        },
        hide: () => {
          bar.hidden = true;
        }
      };
    }

    function bindImageUploadHandlers({
      inputEl,
      dropTargetEl,
      surfaceEl,
      onSyncDraft,
      onPreviewRefresh,
      feedbackCtrl
    }) {
      const fileInput = doc.createElement('input');
      fileInput.type = 'file';
      fileInput.accept = UPLOAD_IMAGE_ACCEPT;
      fileInput.multiple = true;
      fileInput.className = 'ag-cl-upload-file-input';
      fileInput.setAttribute('data-ag-image-file-input', 'true');

      const uploadSingleImageFile = async (file) => {
        if (!file) return { ok: false, errorCode: 'unsupported_image_format' };
        if (Number.isFinite(Number(file.size)) && Number(file.size) > MAX_UPLOAD_IMAGE_BYTES) {
          const msg = ex('uploadTooLarge');
          feedbackCtrl?.show(msg, { requiresAuth: false });
          if (surfaceEl) showToastOn(surfaceEl, msg);
          return { ok: false, errorCode: 'image_too_large' };
        }
        const { token, label } = buildUniqueUploadPlaceholder(inputEl.value, file.name);
        insertTextAtInputCursor(inputEl, token, onSyncDraft);
        if (typeof onPreviewRefresh === 'function') onPreviewRefresh();
        if (surfaceEl) showToastOn(surfaceEl, ex('uploadUploadingToast', { name: label }));

        let uploadPayload;
        try {
          uploadPayload = await readImageFileAsUploadPayload(file);
        } catch (readErr) {
          replaceInputTokenPrecisely(inputEl, token, '', onSyncDraft);
          if (typeof onPreviewRefresh === 'function') onPreviewRefresh();
          const msg = ex('uploadFailed', { msg: readErr?.message || 'read_failed' });
          feedbackCtrl?.show(msg, { requiresAuth: false });
          if (surfaceEl) showToastOn(surfaceEl, msg);
          return { ok: false, errorCode: 'file_read_failed' };
        }

        const res = await invokeUploadImageBackend({
          ...uploadPayload,
          fileName: uploadPayload.fileName || label,
          altText: label
        });

        if (res && res.ok && typeof res.markdown === 'string' && res.markdown.trim()) {
          const replaced = replaceInputTokenPrecisely(inputEl, token, res.markdown.trim(), onSyncDraft);
          if (!replaced) {
            insertTextAtInputCursor(inputEl, res.markdown.trim(), onSyncDraft);
          }
          feedbackCtrl?.hide();
          if (typeof onPreviewRefresh === 'function') onPreviewRefresh();
          if (surfaceEl) showToastOn(surfaceEl, ex('uploadSuccessToast'));
          return res;
        }

        replaceInputTokenPrecisely(inputEl, token, '', onSyncDraft);
        if (typeof onPreviewRefresh === 'function') onPreviewRefresh();
        const requiresAuth = Boolean(res?.requiresAuth === true || res?.errorCode === 'auth_required');
        const msg = formatUploadErrorText(res);
        feedbackCtrl?.show(msg, { requiresAuth });
        if (surfaceEl) showToastOn(surfaceEl, msg);
        return res || { ok: false, errorCode: 'upload_failed' };
      };

      const uploadFiles = async (files) => {
        const list = Array.from(files || []).filter(Boolean);
        if (!list.length) return [];
        const results = [];
        for (const f of list) {
          results.push(await uploadSingleImageFile(f));
        }
        return results;
      };

      fileInput.addEventListener('change', () => {
        const picked = Array.from(fileInput.files || []);
        fileInput.value = '';
        if (picked.length > 0) {
          void uploadFiles(picked);
        }
      });

      inputEl.addEventListener('paste', (ev) => {
        const imgFiles = extractImageFilesFromTransfer(ev?.clipboardData);
        if (imgFiles.length > 0) {
          if (typeof ev?.preventDefault === 'function') ev.preventDefault();
          void uploadFiles(imgFiles);
        }
      });

      const zone = dropTargetEl || inputEl;
      let dragDepth = 0;
      const hasFilePayload = (dt) => {
        if (!dt) return false;
        const types = Array.from(dt.types || []);
        if (types.includes('Files')) return true;
        return extractImageFilesFromTransfer(dt).length > 0;
      };
      zone.addEventListener('dragenter', (ev) => {
        if (!hasFilePayload(ev?.dataTransfer)) return;
        dragDepth += 1;
        zone.classList.add('is-dragover');
      });
      zone.addEventListener('dragover', (ev) => {
        if (!hasFilePayload(ev?.dataTransfer)) return;
        if (typeof ev?.preventDefault === 'function') ev.preventDefault();
        if (ev?.dataTransfer) {
          try { ev.dataTransfer.dropEffect = 'copy'; } catch { }
        }
        zone.classList.add('is-dragover');
      });
      zone.addEventListener('dragleave', () => {
        dragDepth = Math.max(0, dragDepth - 1);
        if (dragDepth === 0) zone.classList.remove('is-dragover');
      });
      zone.addEventListener('drop', (ev) => {
        dragDepth = 0;
        zone.classList.remove('is-dragover');
        const imgFiles = extractImageFilesFromTransfer(ev?.dataTransfer);
        if (imgFiles.length > 0) {
          if (typeof ev?.preventDefault === 'function') ev.preventDefault();
          void uploadFiles(imgFiles);
        }
      });

      return {
        fileInput,
        uploadFiles,
        triggerFilePick: () => {
          try { fileInput.click(); } catch { }
        }
      };
    }

    function createDrawerImageUploadControls({ inputEl, dropTargetEl, surfaceEl, onSyncDraft }) {
      const urlPop = doc.createElement('div');
      urlPop.className = 'ag-cl-insert-media-pop';
      urlPop.hidden = true;

      const urlInput = doc.createElement('input');
      urlInput.type = 'text';
      urlInput.className = 'ag-cl-media-input';
      urlInput.placeholder = ex('insertImgUrlPh');
      const altInput = doc.createElement('input');
      altInput.type = 'text';
      altInput.className = 'ag-cl-media-input';
      altInput.style.flex = '0 1 140px';
      altInput.placeholder = ex('insertImgAltPh');
      const applyBtn = doc.createElement('button');
      applyBtn.type = 'button';
      applyBtn.className = 'ag-cl-btn is-sm is-primary';
      applyBtn.textContent = ex('insertImgApply');
      const closeBtn = doc.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'ag-cl-btn is-ghost';
      closeBtn.appendChild(createSvg(doc, 'close', 10));

      const applyUrl = () => {
        const u = String(urlInput.value || '').trim();
        if (!isSafeMediaUrl(u)) {
          if (surfaceEl) showToastOn(surfaceEl, ex('insertImgInvalid'));
          return;
        }
        const alt = String(altInput.value || '').replace(/[\[\]\r\n]/g, '').trim();
        insertTextAtInputCursor(inputEl, `![${alt}](${u})`, onSyncDraft);
        urlInput.value = '';
        altInput.value = '';
        urlPop.hidden = true;
      };
      applyBtn.addEventListener('click', applyUrl);
      urlInput.addEventListener('keydown', (ev) => {
        if (ev.key !== 'Enter') return;
        ev.preventDefault();
        if (isImeComposingEvent(ev)) return;
        applyUrl();
      });
      bindImeEnterGuard(altInput);
      closeBtn.addEventListener('click', () => { urlPop.hidden = true; });
      urlPop.appendChild(urlInput);
      urlPop.appendChild(altInput);
      urlPop.appendChild(applyBtn);
      urlPop.appendChild(closeBtn);

      const feedbackCtrl = createUploadFeedbackController(surfaceEl, () => {
        urlPop.hidden = false;
        try { urlInput.focus(); } catch { }
      });

      const uploader = bindImageUploadHandlers({
        inputEl,
        dropTargetEl,
        surfaceEl,
        onSyncDraft,
        feedbackCtrl
      });

      const pickBtn = doc.createElement('button');
      pickBtn.type = 'button';
      pickBtn.className = 'ag-cl-btn is-ghost';
      pickBtn.setAttribute('data-action', 'pick-local-image');
      pickBtn.appendChild(createSvg(doc, 'image', 11));
      const pickTxt = doc.createElement('span');
      pickTxt.textContent = ex('uploadPickLocalBtn');
      pickBtn.appendChild(pickTxt);
      pickBtn.addEventListener('click', () => uploader.triggerFilePick());

      const urlToggleBtn = doc.createElement('button');
      urlToggleBtn.type = 'button';
      urlToggleBtn.className = 'ag-cl-btn is-ghost';
      urlToggleBtn.setAttribute('data-action', 'toggle-drawer-media-url');
      urlToggleBtn.textContent = ex('uploadOpenUrlFallback');
      urlToggleBtn.addEventListener('click', () => {
        urlPop.hidden = !urlPop.hidden;
        if (!urlPop.hidden) {
          try { urlInput.focus(); } catch { }
        }
      });

      return {
        pickBtn,
        urlToggleBtn,
        fileInput: uploader.fileInput,
        urlPop,
        feedbackBar: feedbackCtrl.el
      };
    }

    function applyMarkdownToolbarWrap(textarea, before, after = '', placeholder = '') {
      if (!textarea) return;
      const start = typeof textarea.selectionStart === 'number' ? textarea.selectionStart : textarea.value.length;
      const end = typeof textarea.selectionEnd === 'number' ? textarea.selectionEnd : start;
      const selected = textarea.value.slice(start, end) || placeholder;
      const inserted = `${before}${selected}${after}`;
      const nextVal = textarea.value.slice(0, start) + inserted + textarea.value.slice(end);
      textarea.value = nextVal;
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
      try {
        textarea.focus();
        const cStart = start + before.length;
        const cEnd = cStart + selected.length;
        if (typeof textarea.setSelectionRange === 'function') textarea.setSelectionRange(cStart, cEnd);
      } catch { }
    }

    function buildThreadComposer(surfaceEl, activeThread, isCompact = false) {
      const targetNum = activeThread?.number || storeState.activeThreadNumber || ISSUE_NUMBER;
      const isPr = activeThread?.kind === 'pr';
      const form = doc.createElement('form');
      form.className = isCompact ? 'ag-cl-composer' : 'ag-cl-composer is-rich';

      if (isCompact) {
        const input = doc.createElement('input');
        input.type = 'text';
        input.className = 'ag-cl-input';
        input.maxLength = MAX_BODY_LEN;
        input.setAttribute('data-composer-thread', String(targetNum));
        input.placeholder = formatComposerPlaceholder(targetNum, activeThread?.title, ex, 28);
        input.value = String(storeState.draftByThread[targetNum] || '');
        input.setAttribute('aria-label', tx('communityLounge.composerInputAria'));
        input.addEventListener('input', () => {
          storeState.draftByThread[targetNum] = input.value;
        });
        bindImeEnterGuard(input);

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
          onPick: (pickedNum) => selectThread(Number(pickedNum), { force: true })
        }));
        const compactUploader = bindImageUploadHandlers({
          inputEl: input,
          dropTargetEl: form,
          surfaceEl,
          onSyncDraft: (nextVal) => { storeState.draftByThread[targetNum] = nextVal; }
        });
        const compactPickBtn = doc.createElement('button');
        compactPickBtn.type = 'button';
        compactPickBtn.className = 'ag-cl-tb-btn';
        compactPickBtn.setAttribute('data-action', 'pick-local-image-compact');
        compactPickBtn.setAttribute('title', ex('uploadPickLocalBtn'));
        compactPickBtn.setAttribute('aria-label', ex('uploadPickLocalBtn'));
        compactPickBtn.appendChild(createSvg(doc, 'image', 12));
        compactPickBtn.addEventListener('click', () => compactUploader.triggerFilePick());
        form.appendChild(compactUploader.fileInput);
        form.appendChild(input);
        form.appendChild(compactPickBtn);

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
        form.appendChild(makePureXIconButton());

        form.addEventListener('submit', async (ev) => {
          ev.preventDefault();
          if (storeState.posting) return;
          const res = await postMessage({ number: targetNum, body: input.value }, surfaceEl);
          if (!res.ok && res.message) showToastOn(surfaceEl, res.message);
        });
        return form;
      }

      const resizeGrip = doc.createElement('div');
      resizeGrip.className = 'ag-cl-composer-resize-grip';
      resizeGrip.setAttribute('data-testid', 'ag-cl-composer-resize-grip');
      resizeGrip.setAttribute('role', 'separator');
      resizeGrip.setAttribute('aria-orientation', 'horizontal');
      resizeGrip.setAttribute('tabindex', '0');
      const gripLabel = tx('communityLounge.composerResizeAria');
      resizeGrip.setAttribute('aria-label', gripLabel);
      resizeGrip.setAttribute('title', gripLabel);

      const dotSvgNs = 'http://www.w3.org/2000/svg';
      const mkSvgEl = (tag) => (typeof doc.createElementNS === 'function' ? doc.createElementNS(dotSvgNs, tag) : doc.createElement(tag));
      const dotSvg = mkSvgEl('svg');
      dotSvg.setAttribute('class', 'ag-cl-composer-resize-dots');
      dotSvg.setAttribute('width', '28');
      dotSvg.setAttribute('height', '10');
      dotSvg.setAttribute('viewBox', '0 0 28 10');
      dotSvg.setAttribute('aria-hidden', 'true');
      const dotCols = [4, 9, 14, 19, 24];
      const dotRows = [2.8, 7.2];
      for (const cy of dotRows) {
        for (const cx of dotCols) {
          const c = mkSvgEl('circle');
          c.setAttribute('cx', String(cx));
          c.setAttribute('cy', String(cy));
          c.setAttribute('r', '1.25');
          c.setAttribute('fill', 'currentColor');
          dotSvg.appendChild(c);
        }
      }
      resizeGrip.appendChild(dotSvg);

      const editorTop = doc.createElement('div');
      editorTop.className = 'ag-cl-editor-top';

      const tabsWrap = doc.createElement('div');
      tabsWrap.className = 'ag-cl-editor-tabs';
      tabsWrap.setAttribute('role', 'tablist');

      const writeTabBtn = doc.createElement('button');
      writeTabBtn.type = 'button';
      writeTabBtn.className = storeState.composerMode === 'write' ? 'ag-cl-editor-tab is-active' : 'ag-cl-editor-tab';
      writeTabBtn.setAttribute('role', 'tab');
      writeTabBtn.setAttribute('data-composer-mode', 'write');
      writeTabBtn.setAttribute('aria-selected', storeState.composerMode === 'write' ? 'true' : 'false');
      writeTabBtn.textContent = ex('composerWriteTab');

      const previewTabBtn = doc.createElement('button');
      previewTabBtn.type = 'button';
      previewTabBtn.className = storeState.composerMode === 'preview' ? 'ag-cl-editor-tab is-active' : 'ag-cl-editor-tab';
      previewTabBtn.setAttribute('role', 'tab');
      previewTabBtn.setAttribute('data-composer-mode', 'preview');
      previewTabBtn.setAttribute('aria-selected', storeState.composerMode === 'preview' ? 'true' : 'false');
      previewTabBtn.textContent = ex('composerPreviewTab');

      tabsWrap.appendChild(writeTabBtn);
      tabsWrap.appendChild(previewTabBtn);
      editorTop.appendChild(tabsWrap);

      const toolbar = doc.createElement('div');
      toolbar.className = 'ag-cl-editor-toolbar';

      const textarea = doc.createElement('textarea');
      textarea.className = 'ag-cl-input ag-cl-md-editor';
      textarea.rows = 3;
      textarea.maxLength = MAX_BODY_LEN;
      textarea.setAttribute('data-composer-thread', String(targetNum));
      textarea.placeholder = formatComposerPlaceholder(targetNum, activeThread?.title, ex, 32);
      textarea.value = String(storeState.draftByThread[targetNum] || '');
      textarea.setAttribute('aria-label', tx('communityLounge.composerInputAria'));

      const previewBox = doc.createElement('div');
      previewBox.className = 'ag-cl-md-preview';
      previewBox.setAttribute('data-ag-composer-preview', 'true');
      previewBox.hidden = storeState.composerMode !== 'preview';

      const expandToggleBtn = doc.createElement('button');
      expandToggleBtn.type = 'button';
      expandToggleBtn.className = 'ag-cl-tb-btn ag-cl-tb-expand-btn';
      expandToggleBtn.setAttribute('data-action', 'toggle-composer-expand');
      expandToggleBtn.setAttribute('data-testid', 'ag-cl-composer-expand-toggle');

      const getComposerDynamicMaxHeight = () => {
        let rightColHeight = 0;
        const rightColEl = form.closest?.('.ag-cl-hub-right')
          || form.parentElement?.parentElement
          || surfaceEl?.querySelector?.('.ag-cl-hub-right')
          || null;
        if (rightColEl) {
          const rectH = typeof rightColEl.getBoundingClientRect === 'function'
            ? Number(rightColEl.getBoundingClientRect()?.height) || 0
            : 0;
          rightColHeight = Math.max(rectH, Number(rightColEl.clientHeight) || 0);
        }
        const baseH = rightColHeight > 0 ? rightColHeight : (Number(win?.innerHeight) || 720);
        return Math.max(160, Math.min(520, Math.floor(baseH * 0.65)));
      };

      const syncExpandToggleVisual = (hVal) => {
        const isExpanded = Number(hVal) >= Math.min(180, COMPOSER_EXPANDED_HEIGHT - 12);
        const btnLabel = tx(isExpanded ? 'communityLounge.composerRestoreAria' : 'communityLounge.composerExpandAria');
        expandToggleBtn.classList.toggle('is-expanded', isExpanded);
        expandToggleBtn.setAttribute('aria-pressed', isExpanded ? 'true' : 'false');
        expandToggleBtn.setAttribute('title', btnLabel);
        expandToggleBtn.setAttribute('aria-label', btnLabel);
        expandToggleBtn.replaceChildren(createSvg(doc, isExpanded ? 'collapseDiag' : 'expandDiag', 12));
      };

      const applyComposerHeight = (rawHeight, opts = {}) => {
        const maxBound = opts.useDynamicMax ? getComposerDynamicMaxHeight() : COMPOSER_MAX_HEIGHT;
        const h = Math.max(COMPOSER_MIN_HEIGHT, Math.min(maxBound, Math.round(Number(rawHeight) || COMPOSER_DEFAULT_HEIGHT)));
        storeState.composerEditorHeight = h;
        textarea.style.height = `${h}px`;
        textarea.style.minHeight = `${COMPOSER_MIN_HEIGHT}px`;
        textarea.style.maxHeight = `${COMPOSER_MAX_HEIGHT}px`;
        previewBox.style.minHeight = `${h}px`;
        previewBox.style.maxHeight = `${Math.max(180, h)}px`;
        previewBox.style.overflowY = 'auto';
        syncExpandToggleVisual(h);
        if (opts.clearStorage) clearPersistedComposerHeight();
        else if (opts.persist) persistComposerHeight(h);
        return h;
      };

      applyComposerHeight(storeState.composerEditorHeight, { persist: false });

      let dragActive = false;
      let dragPointerId = null;
      let dragUsePointer = false;
      let dragStartY = 0;
      let dragStartH = storeState.composerEditorHeight;
      let dragLastH = storeState.composerEditorHeight;
      let dragPendingH = null;
      let dragRafId = 0;

      const scheduleHeightFrame = (nextH) => {
        dragPendingH = nextH;
        const reqFrame = typeof win?.requestAnimationFrame === 'function' ? win.requestAnimationFrame.bind(win) : null;
        if (!reqFrame) {
          dragLastH = applyComposerHeight(dragPendingH, { persist: false });
          dragPendingH = null;
          return;
        }
        if (dragRafId) return;
        dragRafId = reqFrame(() => {
          dragRafId = 0;
          if (dragPendingH === null) return;
          const targetH = dragPendingH;
          dragPendingH = null;
          dragLastH = applyComposerHeight(targetH, { persist: false });
        });
      };

      const finishGripDrag = (ev, forceFinish = false) => {
        if (!dragActive) return;
        if (!forceFinish && dragPointerId !== null && ev?.pointerId !== undefined && ev.pointerId !== dragPointerId) return;
        dragActive = false;
        const prevPointerId = dragPointerId;
        const usedPointer = dragUsePointer;
        dragPointerId = null;
        dragUsePointer = false;
        activePointerSessionCleanups.delete(forceFinishGripDrag);
        if (dragRafId && typeof win?.cancelAnimationFrame === 'function') {
          try { win.cancelAnimationFrame(dragRafId); } catch { }
        }
        dragRafId = 0;
        if (dragPendingH !== null) {
          dragLastH = applyComposerHeight(dragPendingH, { persist: false });
          dragPendingH = null;
        }
        form.classList.remove('is-resizing');
        try { doc.body?.classList?.remove('ag-cl-composer-resizing-global'); } catch { }
        if (usedPointer && prevPointerId !== null && typeof resizeGrip.releasePointerCapture === 'function') {
          try { resizeGrip.releasePointerCapture(prevPointerId); } catch { }
        }
        if (usedPointer) {
          win?.removeEventListener?.('pointermove', onGripPointerMove, true);
          win?.removeEventListener?.('pointerup', finishGripDrag, true);
          win?.removeEventListener?.('pointercancel', finishGripDrag, true);
          resizeGrip.removeEventListener?.('lostpointercapture', onGripLostCapture);
        } else {
          win?.removeEventListener?.('mousemove', onGripPointerMove, true);
          win?.removeEventListener?.('mouseup', finishGripDrag, true);
        }
        win?.removeEventListener?.('blur', onGripWindowBlur);
        persistComposerHeight(dragLastH);
      };

      const forceFinishGripDrag = () => {
        finishGripDrag(null, true);
      };

      const onGripWindowBlur = () => {
        finishGripDrag(null, true);
      };

      const onGripLostCapture = (ev) => {
        finishGripDrag(ev, false);
      };

      const onGripPointerMove = (ev) => {
        if (!dragActive) return;
        if (dragPointerId !== null && ev?.pointerId !== undefined && ev.pointerId !== dragPointerId) return;
        if (isMousePrimaryButtonReleased(ev)) {
          finishGripDrag(ev, true);
          return;
        }
        const curY = Number(ev?.clientY);
        if (!Number.isFinite(curY)) return;
        const deltaY = dragStartY - curY;
        const maxH = getComposerDynamicMaxHeight();
        const nextH = Math.max(COMPOSER_MIN_HEIGHT, Math.min(maxH, Math.round(dragStartH + deltaY)));
        scheduleHeightFrame(nextH);
      };

      const startGripDrag = (ev) => {
        if (ev?.button !== undefined && ev.button !== 0) return;
        if (dragActive) finishGripDrag(null, true);
        if (typeof ev?.preventDefault === 'function') ev.preventDefault();
        const usePointer = typeof win?.PointerEvent === 'function' && String(ev?.type || '').startsWith('pointer');
        dragActive = true;
        dragUsePointer = usePointer;
        dragPointerId = usePointer && ev?.pointerId !== undefined ? ev.pointerId : null;
        dragStartY = Number(ev?.clientY) || 0;
        dragStartH = storeState.composerEditorHeight || COMPOSER_DEFAULT_HEIGHT;
        dragLastH = dragStartH;
        dragPendingH = null;
        form.classList.add('is-resizing');
        try { doc.body?.classList?.add('ag-cl-composer-resizing-global'); } catch { }
        if (usePointer && dragPointerId !== null && typeof resizeGrip.setPointerCapture === 'function') {
          try { resizeGrip.setPointerCapture(dragPointerId); } catch { }
        }
        if (usePointer) {
          win?.addEventListener?.('pointermove', onGripPointerMove, true);
          win?.addEventListener?.('pointerup', finishGripDrag, true);
          win?.addEventListener?.('pointercancel', finishGripDrag, true);
          resizeGrip.addEventListener?.('lostpointercapture', onGripLostCapture);
        } else {
          win?.addEventListener?.('mousemove', onGripPointerMove, true);
          win?.addEventListener?.('mouseup', finishGripDrag, true);
        }
        win?.addEventListener?.('blur', onGripWindowBlur);
        activePointerSessionCleanups.add(forceFinishGripDrag);
      };

      resizeGrip.addEventListener('pointerdown', startGripDrag);
      resizeGrip.addEventListener('mousedown', (ev) => {
        if (typeof win?.PointerEvent === 'function') return;
        startGripDrag(ev);
      });
      resizeGrip.addEventListener('dblclick', (ev) => {
        if (typeof ev?.preventDefault === 'function') ev.preventDefault();
        applyComposerHeight(COMPOSER_DEFAULT_HEIGHT, { clearStorage: true });
      });
      resizeGrip.addEventListener('keydown', (ev) => {
        if (ev.key === 'ArrowUp') {
          ev.preventDefault();
          applyComposerHeight((storeState.composerEditorHeight || COMPOSER_DEFAULT_HEIGHT) + 24, { useDynamicMax: true, persist: true });
        } else if (ev.key === 'ArrowDown') {
          ev.preventDefault();
          applyComposerHeight((storeState.composerEditorHeight || COMPOSER_DEFAULT_HEIGHT) - 24, { useDynamicMax: true, persist: true });
        } else if (ev.key === 'Home' || ev.key === 'Enter') {
          ev.preventDefault();
          applyComposerHeight(COMPOSER_DEFAULT_HEIGHT, { clearStorage: true });
        }
      });

      expandToggleBtn.addEventListener('click', () => {
        const isExpanded = (storeState.composerEditorHeight || COMPOSER_DEFAULT_HEIGHT) >= Math.min(180, COMPOSER_EXPANDED_HEIGHT - 12);
        if (isExpanded) {
          applyComposerHeight(COMPOSER_DEFAULT_HEIGHT, { persist: true });
        } else {
          applyComposerHeight(COMPOSER_EXPANDED_HEIGHT, { useDynamicMax: true, persist: true });
        }
      });

      const insertMediaPop = doc.createElement('div');
      insertMediaPop.className = 'ag-cl-insert-media-pop';
      insertMediaPop.setAttribute('data-ag-insert-media-pop', 'true');
      insertMediaPop.hidden = !storeState.insertMediaOpen;

      const localUploadPickBtn = doc.createElement('button');
      localUploadPickBtn.type = 'button';
      localUploadPickBtn.className = 'ag-cl-btn is-sm';
      localUploadPickBtn.setAttribute('data-action', 'pick-local-image');
      localUploadPickBtn.appendChild(createSvg(doc, 'image', 11));
      const localUploadPickTxt = doc.createElement('span');
      localUploadPickTxt.textContent = ex('uploadPickLocalBtn');
      localUploadPickBtn.appendChild(localUploadPickTxt);

      const uploadDivider = doc.createElement('span');
      uploadDivider.className = 'ag-cl-upload-divider';

      const mediaUrlInput = doc.createElement('input');
      mediaUrlInput.type = 'text';
      mediaUrlInput.className = 'ag-cl-media-input';
      mediaUrlInput.setAttribute('data-field', 'insert-media-url');
      mediaUrlInput.placeholder = ex('insertImgUrlPh');

      const mediaAltInput = doc.createElement('input');
      mediaAltInput.type = 'text';
      mediaAltInput.className = 'ag-cl-media-input';
      mediaAltInput.style.flex = '0 1 150px';
      mediaAltInput.setAttribute('data-field', 'insert-media-alt');
      mediaAltInput.placeholder = ex('insertImgAltPh');

      const mediaApplyBtn = doc.createElement('button');
      mediaApplyBtn.type = 'button';
      mediaApplyBtn.className = 'ag-cl-btn is-sm is-primary';
      mediaApplyBtn.setAttribute('data-action', 'apply-insert-media');
      mediaApplyBtn.textContent = ex('insertImgApply');

      const mediaCloseBtn = doc.createElement('button');
      mediaCloseBtn.type = 'button';
      mediaCloseBtn.className = 'ag-cl-btn is-ghost';
      mediaCloseBtn.appendChild(createSvg(doc, 'close', 10));

      const applyMediaInsert = () => {
        const u = String(mediaUrlInput.value || '').trim();
        if (!isSafeMediaUrl(u)) {
          showToastOn(surfaceEl, ex('insertImgInvalid'));
          return;
        }
        const alt = String(mediaAltInput.value || '').replace(/[\[\]\r\n]/g, '').trim();
        const snippet = `![${alt}](${u})`;
        applyMarkdownToolbarWrap(textarea, '', '', snippet);
        mediaUrlInput.value = '';
        mediaAltInput.value = '';
        storeState.insertMediaOpen = false;
        insertMediaPop.hidden = true;
      };
      mediaApplyBtn.addEventListener('click', applyMediaInsert);
      mediaUrlInput.addEventListener('keydown', (ev) => {
        if (ev.key !== 'Enter') return;
        ev.preventDefault();
        if (isImeComposingEvent(ev)) return;
        applyMediaInsert();
      });
      bindImeEnterGuard(mediaAltInput);
      mediaCloseBtn.addEventListener('click', () => {
        storeState.insertMediaOpen = false;
        insertMediaPop.hidden = true;
      });
      insertMediaPop.appendChild(localUploadPickBtn);
      insertMediaPop.appendChild(uploadDivider);
      insertMediaPop.appendChild(mediaUrlInput);
      insertMediaPop.appendChild(mediaAltInput);
      insertMediaPop.appendChild(mediaApplyBtn);
      insertMediaPop.appendChild(mediaCloseBtn);

      const uploadFeedbackCtrl = createUploadFeedbackController(surfaceEl, () => {
        storeState.insertMediaOpen = true;
        insertMediaPop.hidden = false;
        try { mediaUrlInput.focus(); } catch { }
      });
      const pasteHint = uploadFeedbackCtrl.el;

      const syncPreviewContent = () => {
        previewBox.replaceChildren();
        const curVal = String(textarea.value || '').trim();
        if (!curVal) {
          const empty = doc.createElement('div');
          empty.className = 'ag-cl-key-hint';
          empty.textContent = ex('composerPreviewEmpty');
          previewBox.appendChild(empty);
          return;
        }
        previewBox.appendChild(renderGfmToElement(doc, curVal, {
          ex,
          onOpenLink: (u) => openExternalSafe(u, true),
          onOpenLightbox: (src, alt) => openMediaLightbox(src, alt),
          onJumpThread: (num) => selectThread(num, { force: true }),
          onCopyCode: (codeTxt) => copyTextToClipboard(codeTxt)
        }));
      };

      const richUploader = bindImageUploadHandlers({
        inputEl: textarea,
        dropTargetEl: form,
        surfaceEl,
        onSyncDraft: (nextVal) => {
          const curNum = Number(textarea.getAttribute('data-composer-thread')) || storeState.activeThreadNumber || ISSUE_NUMBER;
          storeState.draftByThread[curNum] = nextVal;
        },
        onPreviewRefresh: () => {
          if (storeState.composerMode === 'preview') syncPreviewContent();
        },
        feedbackCtrl: uploadFeedbackCtrl
      });
      localUploadPickBtn.addEventListener('click', () => {
        richUploader.triggerFilePick();
      });
      insertMediaPop.appendChild(richUploader.fileInput);

      const switchEditorMode = (mode) => {
        storeState.composerMode = mode === 'preview' ? 'preview' : 'write';
        const isPreview = storeState.composerMode === 'preview';
        writeTabBtn.classList.toggle('is-active', !isPreview);
        writeTabBtn.setAttribute('aria-selected', !isPreview ? 'true' : 'false');
        previewTabBtn.classList.toggle('is-active', isPreview);
        previewTabBtn.setAttribute('aria-selected', isPreview ? 'true' : 'false');
        textarea.hidden = isPreview;
        previewBox.hidden = !isPreview;
        if (isPreview) syncPreviewContent();
      };

      writeTabBtn.addEventListener('click', () => switchEditorMode('write'));
      previewTabBtn.addEventListener('click', () => switchEditorMode('preview'));

      const mkTbBtn = (action, icon, titleKey, onClick) => {
        const b = doc.createElement('button');
        b.type = 'button';
        b.className = 'ag-cl-tb-btn';
        b.setAttribute('data-action', action);
        b.setAttribute('title', ex(titleKey));
        b.setAttribute('aria-label', ex(titleKey));
        b.appendChild(createSvg(doc, icon, 12));
        b.addEventListener('click', () => {
          switchEditorMode('write');
          onClick(b);
        });
        return b;
      };

      toolbar.appendChild(mkTbBtn('tb-bold', 'bold', 'tbBold', () => applyMarkdownToolbarWrap(textarea, '**', '**', 'bold')));
      toolbar.appendChild(mkTbBtn('tb-italic', 'italic', 'tbItalic', () => applyMarkdownToolbarWrap(textarea, '*', '*', 'italic')));
      toolbar.appendChild(mkTbBtn('tb-code', 'code', 'tbCode', () => {
        const sel = textarea.value.slice(textarea.selectionStart || 0, textarea.selectionEnd || 0);
        if (sel.includes('\n')) applyMarkdownToolbarWrap(textarea, '```\n', '\n```', '');
        else applyMarkdownToolbarWrap(textarea, '`', '`', 'code');
      }));
      toolbar.appendChild(mkTbBtn('tb-quote', 'quote', 'tbQuote', () => applyMarkdownToolbarWrap(textarea, '> ', '', 'quote')));
      toolbar.appendChild(mkTbBtn('tb-list', 'list', 'tbList', () => applyMarkdownToolbarWrap(textarea, '- ', '', 'item')));
      const imgTbBtn = mkTbBtn('toggle-insert-media', 'image', 'tbImage', () => {
        storeState.insertMediaOpen = !storeState.insertMediaOpen;
        insertMediaPop.hidden = !storeState.insertMediaOpen;
        if (storeState.insertMediaOpen) {
          try { mediaUrlInput.focus(); } catch { }
        }
      });
      toolbar.appendChild(imgTbBtn);
      toolbar.appendChild(expandToggleBtn);
      editorTop.appendChild(toolbar);

      textarea.addEventListener('input', () => {
        const curNum = Number(textarea.getAttribute('data-composer-thread')) || storeState.activeThreadNumber || ISSUE_NUMBER;
        storeState.draftByThread[curNum] = textarea.value;
      });
      textarea.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' && !ev.shiftKey && !isImeComposingEvent(ev)) {
          ev.preventDefault();
          form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        }
      });

      const bottomRow = doc.createElement('div');
      bottomRow.className = 'ag-cl-editor-bottom';
      const bottomLeft = doc.createElement('div');
      bottomLeft.className = 'ag-cl-editor-bottom-left';

      const targetPill = doc.createElement('button');
      targetPill.type = 'button';
      targetPill.className = 'ag-cl-target-pill';
      targetPill.setAttribute('data-action', 'scroll-to-op');
      const targetPillIconWrap = doc.createElement('span');
      const targetPillLbl = doc.createElement('span');
      targetPill.appendChild(targetPillIconWrap);
      targetPill.appendChild(targetPillLbl);
      targetPill.addEventListener('click', () => {
        const sc = pageShell?.detailScroll;
        if (sc) sc.scrollTop = 0;
      });
      bottomLeft.appendChild(targetPill);

      const keyHint = doc.createElement('span');
      keyHint.className = 'ag-cl-key-hint';
      keyHint.textContent = ex('composerKeyHint');
      bottomLeft.appendChild(keyHint);

      const bottomRight = doc.createElement('div');
      bottomRight.className = 'ag-cl-editor-bottom-right';

      const authQuickBtn = doc.createElement('button');
      authQuickBtn.type = 'button';
      authQuickBtn.className = 'ag-cl-btn is-sm';
      authQuickBtn.setAttribute('data-action', 'quick-github-auth');
      authQuickBtn.appendChild(createSvg(doc, 'key', 11));
      const aTxt = doc.createElement('span');
      aTxt.textContent = ex('authConnectMini');
      authQuickBtn.appendChild(aTxt);
      authQuickBtn.addEventListener('click', () => { void triggerPasswordlessAuth(surfaceEl); });
      bottomRight.appendChild(authQuickBtn);

      const sendBtn = doc.createElement('button');
      sendBtn.type = 'submit';
      sendBtn.className = 'ag-cl-btn is-sm is-primary';
      sendBtn.setAttribute('data-action', 'submit-post');
      sendBtn.appendChild(createSvg(doc, 'send', 11));
      const sendTxt = doc.createElement('span');
      sendBtn.appendChild(sendTxt);
      bottomRight.appendChild(sendBtn);

      const openBtn = doc.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'ag-cl-btn is-sm';
      openBtn.setAttribute('data-action', 'open-active-thread');
      openBtn.appendChild(createSvg(doc, 'external', 11));
      const oTxt = doc.createElement('span');
      openBtn.appendChild(oTxt);
      openBtn.addEventListener('click', () => {
        const curNum = storeState.activeThreadNumber || ISSUE_NUMBER;
        const curT = getActiveThreadSummary();
        openExternalSafe(curT?.htmlUrl || `${REPO_ISSUES_URL}/${curNum}`);
      });
      bottomRight.appendChild(openBtn);
      bottomRight.appendChild(makePureXIconButton());

      bottomRow.appendChild(bottomLeft);
      bottomRow.appendChild(bottomRight);

      form.appendChild(resizeGrip);
      form.appendChild(editorTop);
      form.appendChild(insertMediaPop);
      form.appendChild(pasteHint);
      form.appendChild(textarea);
      form.appendChild(previewBox);
      form.appendChild(bottomRow);

      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        if (storeState.posting) return;
        const curNum = Number(textarea.getAttribute('data-composer-thread')) || storeState.activeThreadNumber || ISSUE_NUMBER;
        const res = await postMessage({ number: curNum, body: textarea.value }, surfaceEl);
        if (!res.ok && res.message) showToastOn(surfaceEl, res.message);
      });

      const syncThreadMeta = (threadObj, num) => {
        const prevNum = Number(textarea.getAttribute('data-composer-thread')) || 0;
        textarea.setAttribute('data-composer-thread', String(num));
        textarea.placeholder = formatComposerPlaceholder(num, threadObj?.title, ex, 32);
        const desiredDraft = String(storeState.draftByThread[num] || '');
        if (prevNum !== num || (doc.activeElement !== textarea && textarea.value !== desiredDraft)) {
          textarea.value = desiredDraft;
        }
        const im = resolveThreadIconMeta(threadObj || { kind: 'issue', state: 'open' });
        targetPillIconWrap.replaceChildren(createSvg(doc, im.icon, 12, `ag-cl-tone-${im.tone}`));
        targetPillLbl.textContent = ex(threadObj?.kind === 'pr' ? 'replyTargetPr' : 'replyTargetIssue', { number: num });
        authQuickBtn.hidden = !(storeState.authReady === false && !storeState.showAuthPrompt);
        sendBtn.disabled = storeState.posting;
        sendTxt.textContent = storeState.posting ? ex('btnSending') : ex('btnSendReply');
        oTxt.textContent = ex('btnOpenGithubOriginal');
        writeTabBtn.textContent = ex('composerWriteTab');
        previewTabBtn.textContent = ex('composerPreviewTab');
        keyHint.textContent = ex('composerKeyHint');
        const nextGripLabel = tx('communityLounge.composerResizeAria');
        resizeGrip.setAttribute('aria-label', nextGripLabel);
        resizeGrip.setAttribute('title', nextGripLabel);
        applyComposerHeight(storeState.composerEditorHeight, { persist: false });
        if (storeState.composerMode === 'preview') syncPreviewContent();
        else {
          textarea.hidden = false;
          previewBox.hidden = true;
        }
        insertMediaPop.hidden = !storeState.insertMediaOpen;
      };

      syncThreadMeta(activeThread, targetNum);

      const apiObj = {
        syncThreadMeta,
        syncBusy: () => {
          sendBtn.disabled = storeState.posting;
          sendTxt.textContent = storeState.posting ? ex('btnSending') : ex('btnSendReply');
        },
        syncDraftAndFocus: (nextVal) => {
          switchEditorMode('write');
          textarea.value = nextVal;
          try {
            textarea.focus();
            const len = textarea.value.length;
            if (typeof textarea.setSelectionRange === 'function') textarea.setSelectionRange(len, len);
          } catch { }
        }
      };
      form._agComposerApi = apiObj;
      if (surfaceEl) surfaceEl._agComposerApi = apiObj;
      return form;
    }

    function updateComposerBusyState() {
      if (pageShell?.composer?._agComposerApi) {
        pageShell.composer._agComposerApi.syncBusy();
      }
      if (pageShell?.ticker?.danmakuBtn) {
        pageShell.ticker.danmakuBtn.disabled = storeState.posting;
      }
      if (pageShell?.quickTopicCreateBtn) {
        pageShell.quickTopicCreateBtn.disabled = storeState.creatingIssue;
      }
    }

    function createPersistentRefreshThreadBtn() {
      const refBtn = doc.createElement('button');
      refBtn.type = 'button';
      refBtn.className = 'ag-cl-btn is-ghost';
      refBtn.setAttribute('data-action', 'refresh-active-thread');
      refBtn.setAttribute('data-cl-action', 'refresh-thread');
      mountRefreshIconSlot(refBtn, 11);
      const rSp = doc.createElement('span');
      rSp.setAttribute('data-cl-btn-label', 'true');
      rSp.textContent = ex('btnRefreshThread');
      refBtn.appendChild(rSp);
      refBtn.addEventListener('click', () => {
        const curNum = Number(getActiveThreadSummary()?.number || storeState.activeThreadNumber || ISSUE_NUMBER);
        void triggerSmoothRefreshButton(refBtn, () => loadThread(curNum, { force: true }));
      });
      return refBtn;
    }

    function buildOpCardNode(surfaceEl, activeThread, targetNum, existingCard = null, sharedRefreshBtn = null) {
      const canPatchInPlace = Boolean(
        existingCard
        && existingCard.classList?.contains?.('ag-cl-op-card')
        && existingCard.getAttribute?.('data-active-thread-number') === String(targetNum)
      );
      const opCard = canPatchInPlace ? existingCard : doc.createElement('div');
      if (!canPatchInPlace) {
        opCard.className = 'ag-cl-op-card';
        opCard.setAttribute('data-active-thread-number', String(targetNum));
      }

      const iconMeta = resolveThreadIconMeta(activeThread || { kind: 'issue', state: 'open' });

      const populateStatusLeft = (statusLeft) => {
        statusLeft.replaceChildren();
        statusLeft.appendChild(buildExpandLeftPaneBtn());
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
      };

      if (canPatchInPlace) {
        const statusLeft = opCard.querySelector?.('.ag-cl-op-status-left');
        if (statusLeft) populateStatusLeft(statusLeft);
        const refBtn = opCard.querySelector?.('[data-cl-action="refresh-thread"]') || sharedRefreshBtn;
        const refLbl = refBtn?.querySelector?.('[data-cl-btn-label="true"]');
        if (refLbl) refLbl.textContent = ex('btnRefreshThread');
        const openGhBtn = opCard.querySelector?.('[data-action="open-op-github"]');
        const ghLbl = openGhBtn?.querySelector?.('span:last-child');
        if (ghLbl) ghLbl.textContent = ex('btnOpenGithubThread');
      } else {
        const statusRow = doc.createElement('div');
        statusRow.className = 'ag-cl-op-status-row';

        const statusLeft = doc.createElement('div');
        statusLeft.className = 'ag-cl-op-status-left';
        populateStatusLeft(statusLeft);

        const statusRight = doc.createElement('div');
        statusRight.className = 'ag-cl-op-status-right';

        const refBtn = sharedRefreshBtn || createPersistentRefreshThreadBtn();
        const refLbl = refBtn.querySelector?.('[data-cl-btn-label="true"]');
        if (refLbl) refLbl.textContent = ex('btnRefreshThread');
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
          const curActive = getActiveThreadSummary();
          const curTargetNum = curActive?.number || storeState.activeThreadNumber || targetNum;
          openExternalSafe(curActive?.htmlUrl || `${REPO_ISSUES_URL}/${curTargetNum}`);
        });
        statusRight.appendChild(openGhBtn);
        statusRight.appendChild(makePureXIconButton());

        statusRow.appendChild(statusLeft);
        statusRow.appendChild(statusRight);
        opCard.appendChild(statusRow);
      }

      let opTitle = canPatchInPlace ? opCard.querySelector?.('.ag-cl-op-title') : null;
      if (!opTitle) {
        opTitle = doc.createElement('div');
        opTitle.className = 'ag-cl-op-title';
        opCard.appendChild(opTitle);
      }
      opTitle.textContent = activeThread?.title || `#${targetNum}`;

      let authorRow = canPatchInPlace ? opCard.querySelector?.('.ag-cl-op-author-row') : null;
      if (!authorRow) {
        authorRow = doc.createElement('div');
        authorRow.className = 'ag-cl-op-author-row';
        opCard.appendChild(authorRow);
      } else {
        authorRow.replaceChildren();
      }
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

      const bodyMd = activeThread?.markdownBody || activeThread?.body || '';
      let bodyWrap = canPatchInPlace ? opCard.querySelector?.('.ag-cl-op-body-wrap') : null;
      if (!bodyWrap) {
        bodyWrap = doc.createElement('div');
        bodyWrap.className = 'ag-cl-op-body-wrap';
        opCard.appendChild(bodyWrap);
      } else {
        bodyWrap.replaceChildren();
      }
      const isLongOp = bodyMd.length > 260 || bodyMd.split('\n').length > 5;
      const expanded = Boolean(storeState.expandedOpMap[targetNum]);

      const bodyEl = doc.createElement('div');
      bodyEl.className = (isLongOp && !expanded) ? 'ag-cl-op-body is-collapsed' : 'ag-cl-op-body';
      if (bodyMd) {
        bodyEl.appendChild(renderGfmToElement(doc, bodyMd, {
          ex,
          onOpenLink: (u) => openExternalSafe(u, true),
          onOpenLightbox: (src, alt) => openMediaLightbox(src, alt),
          onJumpThread: (num) => selectThread(num, { force: true }),
          onCopyCode: (codeTxt) => copyTextToClipboard(codeTxt)
        }));
      } else {
        bodyEl.textContent = ex('noOpBody');
      }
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
          syncPersistentDetailPane({ forceOp: true });
        });
        bodyWrap.appendChild(toggleBtn);
      }

      let opReactRow = canPatchInPlace ? opCard.querySelector?.('.ag-cl-msg-footer') : null;
      if (activeThread) {
        if (!opReactRow) {
          opReactRow = doc.createElement('div');
          opReactRow.className = 'ag-cl-msg-footer';
          opCard.appendChild(opReactRow);
        } else {
          opReactRow.replaceChildren();
        }
        opReactRow.appendChild(buildReactionsBar(surfaceEl, {
          targetType: 'issue',
          number: targetNum,
          reactions: activeThread.reactions || { '+1': activeThread.reactionsCount }
        }));
      } else if (opReactRow) {
        opReactRow.remove();
      }

      return opCard;
    }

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

    function ensureFullPageShell() {
      const pg = ensureFullPageEl();
      if (!pg) return null;
      if (pageShell && pageShell.pg === pg) return pageShell;

      disposePersistentSegs();

      const head = doc.createElement('header');
      head.className = 'ag-cl-page-head';

      const headLeft = doc.createElement('div');
      headLeft.className = 'ag-cl-page-head-left';

      const titleWrap = doc.createElement('div');
      titleWrap.className = 'ag-cl-page-title';
      titleWrap.appendChild(createSvg(doc, 'bubbles', 16));
      const titleTxt = doc.createElement('span');
      titleWrap.appendChild(titleTxt);
      headLeft.appendChild(titleWrap);

      const helpBtn = doc.createElement('button');
      helpBtn.type = 'button';
      helpBtn.className = 'ag-cl-help-btn';
      helpBtn.setAttribute('data-action', 'toggle-banner');
      helpBtn.appendChild(createSvg(doc, 'help', 12));
      helpBtn.addEventListener('click', () => {
        storeState.bannerDismissed = !storeState.bannerDismissed;
        syncBannerView();
      });
      headLeft.appendChild(helpBtn);

      const syncPill = doc.createElement('button');
      syncPill.type = 'button';
      syncPill.className = 'ag-cl-sync-pill';
      syncPill.setAttribute('data-action', 'open-repo-issues-status');
      syncPill.addEventListener('click', () => openExternalSafe(REPO_ISSUES_URL));
      headLeft.appendChild(syncPill);

      const headActions = doc.createElement('div');
      headActions.className = 'ag-cl-page-actions';

      const newIssueBtn = doc.createElement('button');
      newIssueBtn.type = 'button';
      newIssueBtn.className = 'ag-cl-btn is-primary';
      newIssueBtn.setAttribute('data-action', 'open-new-issue-drawer');
      newIssueBtn.appendChild(createSvg(doc, 'plus', 11));
      const niTxt = doc.createElement('span');
      newIssueBtn.appendChild(niTxt);
      newIssueBtn.addEventListener('click', () => {
        const nextMode = storeState.rightMode === 'new-issue' ? 'thread' : 'new-issue';
        if (nextMode !== 'thread') rightDrawerReturnFocusEl = newIssueBtn;
        storeState.rightMode = nextMode;
        storeState.showAuthPrompt = false;
        renderFullPage();
      });
      headActions.appendChild(newIssueBtn);

      const newPrBtn = doc.createElement('button');
      newPrBtn.type = 'button';
      newPrBtn.className = 'ag-cl-btn';
      newPrBtn.setAttribute('data-action', 'open-new-pr-drawer');
      newPrBtn.appendChild(createSvg(doc, 'prOpen', 11));
      const npTxt = doc.createElement('span');
      newPrBtn.appendChild(npTxt);
      newPrBtn.addEventListener('click', () => {
        const nextMode = storeState.rightMode === 'new-pr' ? 'thread' : 'new-pr';
        if (nextMode !== 'thread') rightDrawerReturnFocusEl = newPrBtn;
        storeState.rightMode = nextMode;
        storeState.showAuthPrompt = false;
        renderFullPage();
      });
      headActions.appendChild(newPrBtn);

      const syncBtn = doc.createElement('button');
      syncBtn.type = 'button';
      syncBtn.className = 'ag-cl-btn';
      syncBtn.setAttribute('data-action', 'sync-hub');
      syncBtn.setAttribute('data-cl-action', 'sync');
      mountRefreshIconSlot(syncBtn, 12);
      const syncTxt = doc.createElement('span');
      syncTxt.setAttribute('data-cl-btn-label', 'true');
      syncBtn.appendChild(syncTxt);
      syncBtn.addEventListener('click', async () => {
        showToastOn(pg, ex('toastSyncStart'));
        const res = await triggerSmoothRefreshButton(syncBtn, () => syncHubIndex({ force: true }));
        if (res && res.message) showToastOn(pg, res.message);
      });
      headActions.appendChild(syncBtn);

      const detachBtn = doc.createElement('button');
      detachBtn.type = 'button';
      detachBtn.className = 'ag-cl-btn';
      detachBtn.setAttribute('data-action', 'detach-floating-card');
      detachBtn.appendChild(createSvg(doc, 'detach', 12));
      const detachTxt = doc.createElement('span');
      detachBtn.appendChild(detachTxt);
      detachBtn.addEventListener('click', () => detachToFloatingCard());
      headActions.appendChild(detachBtn);

      const backBtn = doc.createElement('button');
      backBtn.type = 'button';
      backBtn.className = 'ag-cl-btn';
      backBtn.setAttribute('data-action', 'back-to-chat');
      backBtn.appendChild(createSvg(doc, 'back', 12));
      const backTxt = doc.createElement('span');
      backBtn.appendChild(backTxt);
      backBtn.addEventListener('click', () => closeFullPage({ viaNativeNav: false }));
      headActions.appendChild(backBtn);

      headActions.appendChild(makePureXIconButton());
      head.appendChild(headLeft);
      head.appendChild(headActions);

      const resilienceBar = doc.createElement('div');
      resilienceBar.className = 'ag-cl-resilience-bar';
      resilienceBar.setAttribute('data-testid', 'ag-cl-resilience-bar');
      resilienceBar.setAttribute('role', 'status');
      resilienceBar.hidden = true;
      const resilienceMain = doc.createElement('div');
      resilienceMain.className = 'ag-cl-resilience-main';
      resilienceMain.appendChild(createSvg(doc, 'alert', 13, 'ag-cl-banner-icon'));
      const resilienceMsgTxt = doc.createElement('span');
      resilienceMsgTxt.className = 'ag-cl-resilience-msg';
      resilienceMain.appendChild(resilienceMsgTxt);
      const resilienceCachePill = doc.createElement('span');
      resilienceCachePill.className = 'ag-cl-resilience-cache-pill';
      resilienceCachePill.setAttribute('data-testid', 'ag-cl-resilience-cache-pill');
      resilienceCachePill.hidden = true;
      resilienceMain.appendChild(resilienceCachePill);
      const resilienceActions = doc.createElement('div');
      resilienceActions.className = 'ag-cl-resilience-actions';
      const resilienceConnectBtn = doc.createElement('button');
      resilienceConnectBtn.type = 'button';
      resilienceConnectBtn.className = 'ag-cl-btn is-sm is-primary';
      resilienceConnectBtn.setAttribute('data-action', 'resilience-connect-github');
      const resilienceConnectTxt = doc.createElement('span');
      resilienceConnectBtn.appendChild(resilienceConnectTxt);
      resilienceConnectBtn.addEventListener('click', () => { void triggerPasswordlessAuth(pg); });
      const resilienceRetryBtn = doc.createElement('button');
      resilienceRetryBtn.type = 'button';
      resilienceRetryBtn.className = 'ag-cl-btn is-sm';
      resilienceRetryBtn.setAttribute('data-action', 'resilience-retry-sync');
      resilienceRetryBtn.setAttribute('data-cl-action', 'resilience-retry');
      mountRefreshIconSlot(resilienceRetryBtn, 11);
      const resilienceRetryTxt = doc.createElement('span');
      resilienceRetryTxt.setAttribute('data-cl-btn-label', 'true');
      resilienceRetryBtn.appendChild(resilienceRetryTxt);
      resilienceRetryBtn.addEventListener('click', () => {
        void triggerSmoothRefreshButton(resilienceRetryBtn, () => syncHubIndex({ force: true }));
      });
      resilienceActions.appendChild(resilienceConnectBtn);
      resilienceActions.appendChild(resilienceRetryBtn);
      resilienceBar.appendChild(resilienceMain);
      resilienceBar.appendChild(resilienceActions);

      const banner = doc.createElement('div');
      banner.className = 'ag-cl-banner';
      banner.setAttribute('data-ag-community-banner', 'true');
      const bannerMain = doc.createElement('div');
      bannerMain.className = 'ag-cl-banner-main';
      bannerMain.appendChild(createSvg(doc, 'bubbles', 14, 'ag-cl-banner-icon'));
      const bannerTxt = doc.createElement('span');
      bannerTxt.className = 'ag-cl-banner-text';
      bannerMain.appendChild(bannerTxt);
      const bannerClose = doc.createElement('button');
      bannerClose.type = 'button';
      bannerClose.className = 'ag-cl-banner-close';
      bannerClose.setAttribute('data-action', 'dismiss-banner');
      bannerClose.appendChild(createSvg(doc, 'close', 11));
      bannerClose.addEventListener('click', () => {
        storeState.bannerDismissed = true;
        syncBannerView();
      });
      banner.appendChild(bannerMain);
      banner.appendChild(bannerClose);

      const chBar = doc.createElement('div');
      chBar.className = 'ag-cl-channel-bar';
      const chScroll = doc.createElement('div');
      chScroll.className = 'ag-cl-channel-scroll';
      const initCounts = computeFilterCounts(storeState.threads);
      const filterSeg = makeMagneticSeg(
        FILTER_TABS.map((tb) => ({
          id: tb.id,
          icon: tb.icon,
          label: ex(tb.labelKey),
          count: initCounts[tb.id]
        })),
        storeState.filterTab,
        (nextTab) => {
          const targetTab = (nextTab !== 'all' && storeState.filterTab === nextTab && isSecondClickToggleDismissEnabled())
            ? 'all'
            : nextTab;
          if (storeState.filterTab === targetTab) return;
          storeState.filterTab = targetTab;
          storeState.renderedThreadLimit = LEFT_LIST_PAGE_SIZE;
          filterSeg._agSegApi.setActive(targetTab);
          populateThreadListContainer(threadListEl, leftCountBadge, true);
        },
        tx('communityLounge.navAria'),
        true
      );
      persistentSegDisposers.push(filterSeg._agSegApi.dispose);
      chScroll.appendChild(filterSeg);
      chBar.appendChild(chScroll);

      const chTools = doc.createElement('div');
      chTools.className = 'ag-cl-channel-tools';

      const searchWrap = doc.createElement('div');
      searchWrap.className = 'ag-cl-search-wrap';
      searchWrap.appendChild(createSvg(doc, 'search', 11));
      const searchInput = doc.createElement('input');
      searchInput.type = 'text';
      searchInput.className = 'ag-cl-search-input';
      searchInput.setAttribute('data-action', 'search-threads');
      const searchClearBtn = doc.createElement('button');
      searchClearBtn.type = 'button';
      searchClearBtn.className = 'ag-cl-search-clear';
      searchClearBtn.appendChild(createSvg(doc, 'close', 10));
      searchWrap.appendChild(searchInput);
      searchWrap.appendChild(searchClearBtn);
      chTools.appendChild(searchWrap);

      const pauseBtn = doc.createElement('button');
      pauseBtn.type = 'button';
      pauseBtn.className = 'ag-cl-btn is-ghost';
      pauseBtn.setAttribute('data-action', 'toggle-pause');
      const pauseIconWrap = doc.createElement('span');
      const pauseTxt = doc.createElement('span');
      pauseBtn.appendChild(pauseIconWrap);
      pauseBtn.appendChild(pauseTxt);
      pauseBtn.addEventListener('click', () => {
        storeState.paused = !storeState.paused;
        syncPausedStateView();
      });
      chTools.appendChild(pauseBtn);
      chBar.appendChild(chTools);

      const tickerWrap = doc.createElement('div');
      tickerWrap.className = 'ag-cl-b-wrap';
      tickerWrap.setAttribute('data-ag-ticker-stage', 'true');

      const tickerMeta = doc.createElement('div');
      tickerMeta.className = 'ag-cl-b-meta';
      const tickerMetaLeft = doc.createElement('div');
      tickerMetaLeft.className = 'ag-cl-b-meta-left';
      const tickerHint = doc.createElement('span');
      tickerHint.className = 'ag-cl-b-hint';
      tickerHint.appendChild(createSvg(doc, 'layers', 11));
      const tickerHintTxt = doc.createElement('span');
      tickerHint.appendChild(tickerHintTxt);
      const tickerGuideTxt = doc.createElement('span');
      tickerGuideTxt.className = 'ag-cl-b-guide';
      tickerGuideTxt.setAttribute('data-ag-danmaku-guide', 'true');
      tickerMetaLeft.appendChild(tickerHint);
      tickerMetaLeft.appendChild(tickerGuideTxt);

      const tickerMetaRight = doc.createElement('div');
      tickerMetaRight.className = 'ag-cl-b-meta-right';
      const speedGroup = doc.createElement('div');
      speedGroup.className = 'ag-cl-speed-group';
      speedGroup.setAttribute('role', 'group');
      speedGroup.setAttribute('data-ag-ticker-speed', 'true');
      for (const spd of TICKER_SPEED_OPTIONS) {
        const sBtn = doc.createElement('button');
        sBtn.type = 'button';
        const act = Number(storeState.tickerSpeed) === spd;
        sBtn.className = act ? 'ag-cl-speed-btn is-active' : 'ag-cl-speed-btn';
        sBtn.setAttribute('data-ticker-speed', String(spd));
        sBtn.setAttribute('aria-pressed', act ? 'true' : 'false');
        sBtn.textContent = `${spd.toFixed(1)}x`;
        sBtn.addEventListener('click', () => setTickerSpeed(spd));
        speedGroup.appendChild(sBtn);
      }
      const tickerPausePill = doc.createElement('span');
      tickerPausePill.className = 'ag-cl-b-pause-pill';
      tickerMetaRight.appendChild(speedGroup);
      tickerMetaRight.appendChild(tickerPausePill);
      tickerMeta.appendChild(tickerMetaLeft);
      tickerMeta.appendChild(tickerMetaRight);
      tickerWrap.appendChild(tickerMeta);

      const tickerStage = doc.createElement('div');
      tickerStage.className = 'ag-cl-b-stage';
      const tickerLanesHost = doc.createElement('div');
      tickerLanesHost.style.display = 'flex';
      tickerLanesHost.style.flexDirection = 'column';
      tickerLanesHost.style.gap = '5px';
      const fadeL = doc.createElement('div');
      fadeL.className = 'ag-cl-b-fade-l';
      fadeL.setAttribute('aria-hidden', 'true');
      const fadeR = doc.createElement('div');
      fadeR.className = 'ag-cl-b-fade-r';
      fadeR.setAttribute('aria-hidden', 'true');
      tickerStage.appendChild(tickerLanesHost);
      tickerStage.appendChild(fadeL);
      tickerStage.appendChild(fadeR);
      tickerWrap.appendChild(tickerStage);

      const danmakuForm = doc.createElement('form');
      danmakuForm.className = 'ag-cl-b-send-bar';
      danmakuForm.setAttribute('data-ag-danmaku-bar', 'true');
      const danmakuInput = doc.createElement('input');
      danmakuInput.type = 'text';
      danmakuInput.className = 'ag-cl-b-send-input';
      danmakuInput.maxLength = 240;
      danmakuInput.setAttribute('data-action', 'danmaku-input');
      danmakuInput.value = storeState.danmakuDraft;
      danmakuInput.addEventListener('input', () => { storeState.danmakuDraft = danmakuInput.value; });
      bindImeEnterGuard(danmakuInput);

      const danmakuBtn = doc.createElement('button');
      danmakuBtn.type = 'submit';
      danmakuBtn.className = 'ag-cl-btn ag-cl-b-send-btn';
      danmakuBtn.setAttribute('data-action', 'danmaku-submit');
      danmakuBtn.appendChild(createSvg(doc, 'send', 10));
      const danmakuBtnTxt = doc.createElement('span');
      danmakuBtn.appendChild(danmakuBtnTxt);
      danmakuForm.appendChild(danmakuInput);
      danmakuForm.appendChild(danmakuBtn);
      danmakuForm.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        if (storeState.posting) return;
        const txt = String(danmakuInput.value || '').trim();
        if (!txt) {
          showToastOn(pg, tx('communityLounge.toastEmpty'));
          return;
        }
        storeState.danmakuDraft = txt;
        const res = await postMessage({ number: ISSUE_NUMBER, body: txt, fromDanmaku: true }, pg);
        if (res.ok) {
          danmakuInput.value = '';
          storeState.danmakuDraft = '';
        } else if (res.message) {
          showToastOn(pg, res.message);
        }
      });
      tickerWrap.appendChild(danmakuForm);

      const hubGrid = doc.createElement('div');
      hubGrid.className = storeState.leftPaneCollapsed ? 'ag-cl-hub-grid is-left-collapsed' : 'ag-cl-hub-grid';
      hubGrid.setAttribute('data-left-collapsed', storeState.leftPaneCollapsed ? 'true' : 'false');

      const hubLeft = doc.createElement('div');
      hubLeft.className = 'ag-cl-hub-left';
      const lHead = doc.createElement('div');
      lHead.className = 'ag-cl-pane-head';
      const lTitle = doc.createElement('span');
      lTitle.className = 'ag-cl-pane-title';
      lTitle.appendChild(createSvg(doc, 'layers', 13));
      const lTitleTxt = doc.createElement('span');
      lTitle.appendChild(lTitleTxt);
      const lHeadRight = doc.createElement('div');
      lHeadRight.className = 'ag-cl-pane-head-right';
      const leftCountBadge = doc.createElement('span');
      leftCountBadge.className = 'ag-cl-badge is-blue';
      const collapseLeftBtn = doc.createElement('button');
      collapseLeftBtn.type = 'button';
      collapseLeftBtn.className = 'ag-cl-collapse-left-btn';
      collapseLeftBtn.setAttribute('data-testid', 'ag-cl-collapse-left-btn');
      collapseLeftBtn.setAttribute('data-action', 'collapse-left-pane');
      collapseLeftBtn.setAttribute('aria-label', ux21('collapseTopicList'));
      collapseLeftBtn.setAttribute('title', ux21('collapseTopicList'));
      collapseLeftBtn.appendChild(createSvg(doc, 'sidebarCollapse', 14));
      collapseLeftBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        setLeftPaneCollapsed(true);
      });
      lHeadRight.appendChild(leftCountBadge);
      lHeadRight.appendChild(collapseLeftBtn);
      lHead.appendChild(lTitle);
      lHead.appendChild(lHeadRight);
      hubLeft.appendChild(lHead);

      const quickTopicForm = doc.createElement('form');
      quickTopicForm.className = 'ag-cl-quick-topic-bar';
      quickTopicForm.setAttribute('data-ag-quick-topic-bar', 'true');
      const quickTopicInput = doc.createElement('input');
      quickTopicInput.type = 'text';
      quickTopicInput.className = 'ag-cl-quick-topic-input';
      quickTopicInput.maxLength = MAX_ISSUE_TITLE_LEN;
      quickTopicInput.setAttribute('data-action', 'quick-new-topic-input');
      quickTopicInput.value = storeState.quickTopicDraft;
      quickTopicInput.addEventListener('input', () => { storeState.quickTopicDraft = quickTopicInput.value; });
      bindImeEnterGuard(quickTopicInput);

      const quickTopicCreateBtn = doc.createElement('button');
      quickTopicCreateBtn.type = 'submit';
      quickTopicCreateBtn.className = 'ag-cl-btn is-sm is-primary';
      quickTopicCreateBtn.setAttribute('data-action', 'quick-new-topic-submit');
      const quickTopicCreateTxt = doc.createElement('span');
      quickTopicCreateBtn.appendChild(quickTopicCreateTxt);

      const quickTopicExpandBtn = doc.createElement('button');
      quickTopicExpandBtn.type = 'button';
      quickTopicExpandBtn.className = 'ag-cl-btn is-ghost';
      quickTopicExpandBtn.setAttribute('data-action', 'quick-new-topic-expand');
      const quickTopicExpandTxt = doc.createElement('span');
      quickTopicExpandBtn.appendChild(quickTopicExpandTxt);
      quickTopicExpandBtn.addEventListener('click', () => {
        const draftTitle = String(quickTopicInput.value || '').trim();
        if (draftTitle) storeState.issueForm.title = draftTitle;
        storeState.rightMode = 'new-issue';
        storeState.showAuthPrompt = false;
        renderFullPage();
      });

      quickTopicForm.appendChild(quickTopicInput);
      quickTopicForm.appendChild(quickTopicCreateBtn);
      quickTopicForm.appendChild(quickTopicExpandBtn);
      quickTopicForm.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        if (storeState.creatingIssue) return;
        const titleVal = String(quickTopicInput.value || '').trim();
        const res = await submitNewIssue({
          category: 'discussion',
          title: titleVal,
          body: '',
          includeEnv: false,
          minimalTitleOnly: true
        }, pg);
        if (res.ok) {
          quickTopicInput.value = '';
          storeState.quickTopicDraft = '';
        } else if (res.message) {
          showToastOn(pg, res.message);
        }
      });
      hubLeft.appendChild(quickTopicForm);

      const threadListEl = doc.createElement('div');
      threadListEl.className = 'ag-cl-thread-list';
      threadListEl.addEventListener('scroll', () => {
        const remaining = threadListEl.scrollHeight - threadListEl.scrollTop - threadListEl.clientHeight;
        if (remaining < 240) {
          const totalFiltered = getFilteredThreads().length;
          if ((threadListEl._agRenderedCount || 0) < Math.min(totalFiltered, storeState.renderedThreadLimit)) {
            populateThreadListContainer(threadListEl, leftCountBadge, true, { appendOnly: true, syncAll: true });
          } else if (storeState.renderedThreadLimit < totalFiltered) {
            storeState.renderedThreadLimit += LEFT_LIST_PAGE_SIZE;
            populateThreadListContainer(threadListEl, leftCountBadge, true, { appendOnly: true, syncAll: true });
          }
        }
      });
      hubLeft.appendChild(threadListEl);

      const applySearchQueryNow = (nextVal) => {
        cancelSearchDebounceTimer();
        if (disposed) return;
        const normalized = String(nextVal == null ? '' : nextVal);
        searchClearBtn.hidden = !normalized;
        if (normalized === storeState.searchQuery) return;
        storeState.searchQuery = normalized;
        storeState.renderedThreadLimit = LEFT_LIST_PAGE_SIZE;
        populateThreadListContainer(threadListEl, leftCountBadge, true);
      };

      const scheduleSearchWindow = (hasPendingTrailing) => {
        if (searchDebounceTimer) {
          clearTimeout(searchDebounceTimer);
          searchDebounceTimer = null;
        }
        searchPendingTrailing = Boolean(hasPendingTrailing);
        searchDebounceTimer = setTimeout(() => {
          const shouldFlush = searchPendingTrailing;
          searchDebounceTimer = null;
          searchPendingTrailing = false;
          if (disposed || searchComposing) return;
          if (shouldFlush) {
            applySearchQueryNow(searchInput.value);
          }
        }, SEARCH_INPUT_DEBOUNCE_MS);
      };

      searchInput.addEventListener('compositionstart', () => {
        searchComposing = true;
        cancelSearchDebounceTimer();
      });
      searchInput.addEventListener('compositionend', () => {
        searchComposing = false;
        applySearchQueryNow(searchInput.value);
      });
      searchInput.addEventListener('keydown', (ev) => {
        if (ev?.key === 'Enter' && !searchComposing && !isImeComposingEvent(ev)) {
          ev.preventDefault();
          applySearchQueryNow(searchInput.value);
        }
      });
      searchInput.addEventListener('input', (ev) => {
        const curVal = String(searchInput.value == null ? '' : searchInput.value);
        searchClearBtn.hidden = !curVal;
        if (searchComposing || isImeComposingEvent(ev)) {
          cancelSearchDebounceTimer();
          return;
        }
        if (!curVal) {
          applySearchQueryNow('');
          return;
        }
        if (!searchDebounceTimer) {
          if (curVal !== storeState.searchQuery) {
            storeState.searchQuery = curVal;
            storeState.renderedThreadLimit = LEFT_LIST_PAGE_SIZE;
            populateThreadListContainer(threadListEl, leftCountBadge, true);
          }
          scheduleSearchWindow(false);
          return;
        }
        scheduleSearchWindow(true);
      });
      searchClearBtn.addEventListener('click', () => {
        cancelSearchDebounceTimer();
        if (!storeState.searchQuery && !searchInput.value) return;
        searchInput.value = '';
        applySearchQueryNow('');
        try { searchInput.focus(); } catch { }
      });

      const hubRight = doc.createElement('div');
      hubRight.className = 'ag-cl-hub-right';

      const threadViewEl = doc.createElement('div');
      threadViewEl.className = 'ag-cl-right-view';
      threadViewEl.setAttribute('data-ag-right-view', 'thread');

      const detailScrollWrap = doc.createElement('div');
      detailScrollWrap.className = 'ag-cl-detail-scroll-wrap';

      const detailScroll = doc.createElement('div');
      detailScroll.className = 'ag-cl-detail-scroll ag-cl-stream';
      detailScroll.setAttribute('data-ag-detail-scroll', 'true');

      const jumpBottomPill = doc.createElement('button');
      jumpBottomPill.type = 'button';
      jumpBottomPill.className = 'ag-cl-jump-bottom-pill';
      jumpBottomPill.setAttribute('data-testid', 'ag-cl-jump-bottom-btn');
      jumpBottomPill.setAttribute('data-action', 'jump-to-bottom');
      jumpBottomPill.setAttribute('aria-hidden', 'true');
      jumpBottomPill.setAttribute('aria-label', ux21('jumpToBottomTitle'));
      jumpBottomPill.setAttribute('title', ux21('jumpToBottomTitle'));
      jumpBottomPill.appendChild(createSvg(doc, 'arrowToBottom', 12));
      const jumpBottomPillTxt = doc.createElement('span');
      jumpBottomPillTxt.textContent = ux21('jumpToBottom');
      jumpBottomPill.appendChild(jumpBottomPillTxt);

      const syncDetailScrollBottomPill = () => syncScrollBottomPillVisibility(detailScroll, jumpBottomPill);
      detailScroll.addEventListener('scroll', () => { syncDetailScrollBottomPill(); }, { passive: true });
      jumpBottomPill.addEventListener('click', (ev) => {
        ev.stopPropagation();
        jumpScrollContainerToBottom(detailScroll, jumpBottomPill);
      });

      let detailResizeObserver = null;
      if (typeof win?.ResizeObserver === 'function') {
        try {
          detailResizeObserver = new win.ResizeObserver(() => {
            if (!disposed) syncDetailScrollBottomPill();
          });
          detailResizeObserver.observe(detailScroll);
        } catch {
          detailResizeObserver = null;
        }
      }

      const opCardHost = doc.createElement('div');
      const streamHead = doc.createElement('div');
      streamHead.className = 'ag-cl-stream-head';
      const streamTitle = doc.createElement('span');
      streamTitle.className = 'ag-cl-stream-title';
      streamTitle.appendChild(createSvg(doc, 'comment', 12));
      const streamTitleTxt = doc.createElement('span');
      streamTitle.appendChild(streamTitleTxt);
      streamHead.appendChild(streamTitle);

      const streamHeadRight = doc.createElement('div');
      streamHeadRight.className = 'ag-cl-stream-head-right';

      const sortSeg = makeMagneticSeg([
        { id: 'asc', label: ex('sortAsc') },
        { id: 'desc', label: ex('sortDesc') }
      ], storeState.commentSort, (nextSort) => {
        if (storeState.commentSort === nextSort) return;
        storeState.commentSort = nextSort;
        sortSeg._agSegApi.setActive(nextSort);
        syncPersistentDetailPane({ forceComments: true });
      }, '', true);
      persistentSegDisposers.push(sortSeg._agSegApi.dispose);
      streamHeadRight.appendChild(sortSeg);

      const streamJumpBottomBtn = doc.createElement('button');
      streamJumpBottomBtn.type = 'button';
      streamJumpBottomBtn.className = 'ag-cl-stream-jump-bottom-btn';
      streamJumpBottomBtn.setAttribute('data-testid', 'ag-cl-stream-jump-bottom');
      streamJumpBottomBtn.setAttribute('data-action', 'stream-jump-to-bottom');
      streamJumpBottomBtn.setAttribute('aria-hidden', 'true');
      streamJumpBottomBtn.hidden = true;
      streamJumpBottomBtn.setAttribute('aria-label', ux21('jumpToBottomTitle'));
      streamJumpBottomBtn.setAttribute('title', ux21('jumpToBottomTitle'));
      streamJumpBottomBtn.appendChild(createSvg(doc, 'arrowToBottom', 11));
      const streamJumpBottomTxt = doc.createElement('span');
      streamJumpBottomTxt.textContent = ux21('jumpToBottom');
      streamJumpBottomBtn.appendChild(streamJumpBottomTxt);
      streamJumpBottomBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        jumpScrollContainerToBottom(detailScroll, jumpBottomPill);
      });
      for (const staleBtn of Array.from(streamHeadRight.querySelectorAll?.('[data-testid="ag-cl-stream-jump-bottom"]') || [])) {
        staleBtn.remove();
      }
      streamHeadRight.appendChild(streamJumpBottomBtn);
      streamHead.appendChild(streamHeadRight);

      const commentsListHost = doc.createElement('div');
      commentsListHost.className = 'ag-cl-comments-list';

      detailScroll.appendChild(opCardHost);
      detailScroll.appendChild(streamHead);
      detailScroll.appendChild(commentsListHost);

      detailScrollWrap.appendChild(detailScroll);
      for (const stalePill of Array.from(detailScrollWrap.querySelectorAll?.('[data-testid="ag-cl-jump-bottom-btn"]') || [])) {
        stalePill.remove();
      }
      detailScrollWrap.appendChild(jumpBottomPill);

      const authBarHost = doc.createElement('div');
      const composerEl = buildThreadComposer(pg, getActiveThreadSummary(), false);

      threadViewEl.appendChild(detailScrollWrap);
      threadViewEl.appendChild(authBarHost);
      threadViewEl.appendChild(composerEl);

      const newIssueViewEl = doc.createElement('div');
      newIssueViewEl.className = 'ag-cl-right-view';
      newIssueViewEl.setAttribute('data-ag-right-view', 'new-issue');
      newIssueViewEl.hidden = true;

      const newPrViewEl = doc.createElement('div');
      newPrViewEl.className = 'ag-cl-right-view';
      newPrViewEl.setAttribute('data-ag-right-view', 'new-pr');
      newPrViewEl.hidden = true;

      hubRight.appendChild(threadViewEl);
      hubRight.appendChild(newIssueViewEl);
      hubRight.appendChild(newPrViewEl);

      hubGrid.appendChild(hubLeft);
      hubGrid.appendChild(hubRight);

      const lbRoot = doc.createElement('div');
      lbRoot.className = 'ag-cl-lightbox';
      lbRoot.setAttribute('role', 'dialog');
      lbRoot.setAttribute('aria-modal', 'true');
      lbRoot.setAttribute('data-ag-lightbox', 'true');
      lbRoot.hidden = true;
      const lbImg = doc.createElement('img');
      lbImg.className = 'ag-cl-lightbox-img';
      lbImg.setAttribute('referrerpolicy', 'no-referrer');
      const lbBar = doc.createElement('div');
      lbBar.className = 'ag-cl-lightbox-bar';
      const lbCap = doc.createElement('span');
      lbCap.className = 'ag-cl-lightbox-cap';
      const lbOpenBtn = doc.createElement('button');
      lbOpenBtn.type = 'button';
      lbOpenBtn.className = 'ag-cl-btn is-ghost';
      lbOpenBtn.setAttribute('data-action', 'lightbox-open-original');
      lbOpenBtn.appendChild(createSvg(doc, 'external', 11));
      const lbOpenTxt = doc.createElement('span');
      lbOpenBtn.appendChild(lbOpenTxt);
      lbOpenBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (storeState.lightboxSrc) openExternalSafe(storeState.lightboxSrc, true);
      });
      const lbCloseBtn = doc.createElement('button');
      lbCloseBtn.type = 'button';
      lbCloseBtn.className = 'ag-cl-btn is-ghost';
      lbCloseBtn.setAttribute('data-action', 'lightbox-close');
      lbCloseBtn.appendChild(createSvg(doc, 'close', 11));
      const lbCloseTxt = doc.createElement('span');
      lbCloseBtn.appendChild(lbCloseTxt);
      lbCloseBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        closeMediaLightbox();
      });
      lbBar.appendChild(lbCap);
      lbBar.appendChild(lbOpenBtn);
      lbBar.appendChild(lbCloseBtn);
      lbImg.addEventListener('click', (ev) => ev.stopPropagation());
      lbBar.addEventListener('click', (ev) => ev.stopPropagation());
      lbRoot.addEventListener('click', () => closeMediaLightbox());
      lbRoot.appendChild(lbImg);
      lbRoot.appendChild(lbBar);

      const toast = doc.createElement('div');
      toast.className = 'ag-cl-toast';
      toast.setAttribute('role', 'status');
      toast.setAttribute('aria-live', 'polite');

      pg.replaceChildren(head, resilienceBar, banner, chBar, tickerWrap, hubGrid, lbRoot, toast);

      pageShell = {
        pg,
        titleTxt,
        helpBtn,
        syncPill,
        resilience: {
          bar: resilienceBar,
          msgTxt: resilienceMsgTxt,
          cachePill: resilienceCachePill,
          connectBtn: resilienceConnectBtn,
          connectTxt: resilienceConnectTxt,
          retryBtn: resilienceRetryBtn,
          retryTxt: resilienceRetryTxt
        },
        newIssueBtn,
        niTxt,
        newPrBtn,
        npTxt,
        syncBtn,
        syncTxt,
        refreshThreadBtn: createPersistentRefreshThreadBtn(),
        detachTxt,
        backTxt,
        banner,
        bannerTxt,
        bannerClose,
        filterSeg,
        searchInput,
        searchClearBtn,
        pauseIconWrap,
        pauseTxt,
        ticker: {
          wrap: tickerWrap,
          stage: tickerStage,
          lanesHost: tickerLanesHost,
          hintTxt: tickerHintTxt,
          guideTxt: tickerGuideTxt,
          speedGroup,
          pausePill: tickerPausePill,
          danmakuInput,
          danmakuBtn,
          danmakuBtnTxt,
          lastFp: ''
        },
        hubGrid,
        lTitleTxt,
        leftCountBadge,
        collapseLeftBtn,
        quickTopicInput,
        quickTopicCreateBtn,
        quickTopicCreateTxt,
        quickTopicExpandTxt,
        threadListEl,
        threadViewEl,
        detailScrollWrap,
        detailScroll,
        jumpBottomPill,
        jumpBottomPillTxt,
        streamJumpBottomBtn,
        streamJumpBottomTxt,
        syncDetailScrollBottomPill,
        detailResizeObserver,
        opCardHost,
        streamHead,
        streamTitleTxt,
        sortSeg,
        commentsListHost,
        authBarHost,
        composer: composerEl,
        newIssueViewEl,
        newPrViewEl,
        lightbox: {
          root: lbRoot,
          img: lbImg,
          cap: lbCap,
          openTxt: lbOpenTxt,
          closeTxt: lbCloseTxt
        },
        lastDetailNumber: 0,
        lastOpFp: '',
        lastCommentsFp: '',
        lastAuthFp: '',
        lastDrawerMode: '',
        lastLang: ''
      };
      return pageShell;
    }

    function syncBannerView() {
      if (!pageShell) return;
      pageShell.banner.hidden = Boolean(storeState.bannerDismissed);
      pageShell.bannerTxt.textContent = ex('bannerText');
      pageShell.bannerClose.setAttribute('aria-label', ex('bannerDismissAria'));
      pageShell.helpBtn.setAttribute('title', ex('bannerToggleTitle'));
      pageShell.helpBtn.setAttribute('aria-label', ex('bannerToggleTitle'));
      pageShell.helpBtn.classList.toggle('is-active', !storeState.bannerDismissed);
    }

    function syncPausedStateView() {
      if (!pageShell) return;
      if (storeState.paused) {
        pageShell.pg.setAttribute('data-cl-paused', 'true');
        cancelPendingTickerRafs();
      } else {
        pageShell.pg.removeAttribute('data-cl-paused');
      }
      pageShell.pauseIconWrap.replaceChildren(createSvg(doc, storeState.paused ? 'play' : 'pause', 11));
      pageShell.pauseTxt.textContent = tx(storeState.paused ? 'communityLounge.btnResume' : 'communityLounge.btnPause');
      pageShell.ticker.pausePill.textContent = storeState.paused ? ex('tickerManualPaused') : ex('tickerReadyHint');
      syncAllTickerTracksPlayState();
    }

    function syncPersistentTickerStage(force = false) {
      if (!pageShell) return;
      const tk = pageShell.ticker;
      const pool = buildTickerItems();
      tk.hintTxt.textContent = ex('tickerHint', { count: pool.length });
      tk.guideTxt.textContent = ex('danmakuGuide');
      tk.speedGroup.setAttribute('aria-label', ex('danmakuSpeedAria'));
      tk.danmakuInput.placeholder = ex('danmakuPlaceholder');
      tk.danmakuBtnTxt.textContent = ex('danmakuSubmit');
      tk.pausePill.textContent = storeState.paused ? ex('tickerManualPaused') : ex('tickerReadyHint');

      const fp = `${lang}|${pool.map((p) => `${p.key}:${p.isFresh ? 1 : 0}:${p.text.slice(0, 20)}`).join(',')}`;
      if (!force && tk.lastFp === fp) return;
      tk.lastFp = fp;
      tk.lanesHost.replaceChildren();
      if (!pool.length) return;

      const lane1 = pool.filter((_, i) => i % 2 === 0).slice(0, TICKER_LANE_ITEM_LIMIT);
      const lane2 = pool.filter((_, i) => i % 2 === 1).slice(0, TICKER_LANE_ITEM_LIMIT);
      const safeLane1 = lane1.length ? lane1 : pool.slice(0, TICKER_LANE_ITEM_LIMIT);
      const safeLane2 = lane2.length ? lane2 : safeLane1;

      const makeLane = (items, durSec, isSlow = false) => {
        const lane = doc.createElement('div');
        lane.className = isSlow ? 'ag-cl-b-lane is-slow' : 'ag-cl-b-lane';
        lane.addEventListener('mouseenter', () => {
          tk.wrap.classList.add('is-hover-paused');
          tk.pausePill.textContent = ex('tickerHoverPaused');
        });
        lane.addEventListener('mouseleave', () => {
          tk.wrap.classList.remove('is-hover-paused');
          tk.pausePill.textContent = storeState.paused ? ex('tickerManualPaused') : ex('tickerReadyHint');
        });
        const track = doc.createElement('div');
        track.className = 'ag-cl-marquee-track';
        track.style.setProperty('--ag-cl-dur', `${durSec}s`);
        items.forEach((it) => track.appendChild(makeTickerBubbleNode(it, false)));
        items.forEach((it) => track.appendChild(makeTickerBubbleNode(it, true)));
        lane.appendChild(track);
        scheduleTickerTrackRateSync(track, 'fullpage');
        return lane;
      };

      tk.lanesHost.appendChild(makeLane(safeLane1, Math.max(30, safeLane1.length * 6.2), false));
      tk.lanesHost.appendChild(makeLane(safeLane2, Math.max(38, safeLane2.length * 7.4), true));
    }

    function buildRightOfflineGuideCard(surfaceEl) {
      const cat = storeState.errorCategory || 'network_offline';
      const isLoading = storeState.syncStatus === 'loading';
      const box = doc.createElement('div');
      box.className = 'ag-cl-state-card';
      box.setAttribute('data-testid', 'ag-cl-right-offline-guide');
      box.setAttribute('data-state', isLoading ? 'loading' : 'error');
      if (!isLoading) box.setAttribute('data-error-category', cat);

      const topRow = doc.createElement('div');
      topRow.style.display = 'flex';
      topRow.style.alignItems = 'center';
      topRow.style.justifyContent = 'space-between';
      topRow.style.gap = '8px';
      topRow.appendChild(buildExpandLeftPaneBtn());
      box.appendChild(topRow);

      const tt = doc.createElement('div');
      tt.className = 'ag-cl-state-title';
      tt.appendChild(createSvg(doc, isLoading ? 'refresh' : 'alert', 14, isLoading ? 'ag-cl-sync-spinner' : ''));
      const tSp = doc.createElement('span');
      tSp.textContent = isLoading
        ? ex('rightLoadingTitle')
        : (cat === 'rate_limited'
          ? ex('rightOfflineRateLimitedTitle')
          : (cat === 'auth_expired' ? ex('rightOfflineAuthTitle') : ex('rightOfflineNetworkTitle')));
      tt.appendChild(tSp);
      box.appendChild(tt);

      const sub = doc.createElement('div');
      sub.className = 'ag-cl-state-sub';
      if (!isLoading && cat === 'rate_limited') sub.setAttribute('data-ag-rate-limit-countdown', 'true');
      sub.textContent = isLoading ? ex('rightLoadingSub') : (buildResilienceMessageText() || ex('errorIndexSub'));
      box.appendChild(sub);

      if (isLoading) {
        const sk = doc.createElement('div');
        sk.className = 'ag-cl-skel-lines';
        ['84%', '66%', '52%'].forEach((w) => {
          const b = doc.createElement('div');
          b.className = 'ag-cl-skel-bar';
          b.style.width = w;
          sk.appendChild(b);
        });
        box.appendChild(sk);
        return box;
      }

      const ops = doc.createElement('div');
      ops.className = 'ag-cl-state-ops';

      const retryBtn = doc.createElement('button');
      retryBtn.type = 'button';
      retryBtn.className = 'ag-cl-btn is-sm is-primary';
      retryBtn.setAttribute('data-action', 'right-offline-retry');
      retryBtn.setAttribute('data-cl-action', 'offline-retry');
      mountRefreshIconSlot(retryBtn, 11);
      const rSp = doc.createElement('span');
      rSp.setAttribute('data-cl-btn-label', 'true');
      rSp.textContent = ex('btnRetry');
      retryBtn.appendChild(rSp);
      retryBtn.addEventListener('click', () => {
        void triggerSmoothRefreshButton(retryBtn, () => syncHubIndex({ force: true }));
      });
      ops.appendChild(retryBtn);

      if (cat === 'rate_limited' || cat === 'auth_expired') {
        const authBtn = doc.createElement('button');
        authBtn.type = 'button';
        authBtn.className = 'ag-cl-btn is-sm';
        authBtn.setAttribute('data-action', 'right-offline-connect');
        authBtn.textContent = cat === 'auth_expired' ? ex('btnReconnectGithub') : ex('btnConnectGithubHighQuota');
        authBtn.addEventListener('click', () => { void triggerPasswordlessAuth(surfaceEl); });
        ops.appendChild(authBtn);
      }

      const openRepoBtn = doc.createElement('button');
      openRepoBtn.type = 'button';
      openRepoBtn.className = 'ag-cl-btn is-sm';
      openRepoBtn.appendChild(createSvg(doc, 'external', 11));
      const oSp = doc.createElement('span');
      oSp.textContent = ex('btnOpenRepoIssues');
      openRepoBtn.appendChild(oSp);
      openRepoBtn.addEventListener('click', () => openExternalSafe(REPO_ISSUES_URL));
      ops.appendChild(openRepoBtn);

      box.appendChild(ops);
      return box;
    }

    function buildRightUnselectedGuideCard() {
      const box = doc.createElement('div');
      box.className = 'ag-cl-state-card';
      box.setAttribute('data-testid', 'ag-cl-right-empty-selection');
      box.setAttribute('data-state', 'unselected');

      const topRow = doc.createElement('div');
      topRow.style.display = 'flex';
      topRow.style.alignItems = 'center';
      topRow.style.justifyContent = 'space-between';
      topRow.style.gap = '8px';
      topRow.appendChild(buildExpandLeftPaneBtn());
      box.appendChild(topRow);

      const tt = doc.createElement('div');
      tt.className = 'ag-cl-state-title';
      tt.appendChild(createSvg(doc, 'bubbles', 14));
      const tSp = doc.createElement('span');
      tSp.textContent = ex('noThreadSelectedTitle');
      tt.appendChild(tSp);
      box.appendChild(tt);

      const sub = doc.createElement('div');
      sub.className = 'ag-cl-state-sub';
      sub.textContent = ex('noThreadSelectedSub');
      box.appendChild(sub);

      return box;
    }

    function syncPersistentDetailPane(opts = {}) {
      if (!pageShell) return;
      const shell = pageShell;
      const activeThread = getActiveThreadSummary();
      const comments = getActiveThreadComments();

      if (storeState.activeThreadNumber === null && storeState.threads.length > 0) {
        const unselFp = `unselected|${lang}`;
        if (opts.forceOp || shell.lastOpFp !== unselFp) {
          shell.lastOpFp = unselFp;
          shell.opCardHost.replaceChildren(buildRightUnselectedGuideCard());
        }
        shell.lastDetailNumber = null;
        shell.lastCommentsFp = 'unselected';
        shell.commentsListHost.replaceChildren();
        if (shell.streamHead) shell.streamHead.hidden = true;
        if (shell.composer) shell.composer.hidden = true;
        shell.authBarHost.replaceChildren();
        shell.lastAuthFp = 'unselected';
        shell.syncDetailScrollBottomPill?.();
        return;
      }

      if (!activeThread && storeState.threads.length === 0) {
        const offlineFp = `empty|${lang}|${storeState.syncStatus}|${storeState.errorCategory || ''}|${storeState.rateLimit?.resetEpochSec || 0}`;
        if (opts.forceOp || shell.lastOpFp !== offlineFp) {
          shell.lastOpFp = offlineFp;
          shell.opCardHost.replaceChildren(buildRightOfflineGuideCard(shell.pg));
        }
        shell.lastCommentsFp = 'empty';
        shell.commentsListHost.replaceChildren();
        if (shell.streamHead) shell.streamHead.hidden = true;
        if (shell.composer) shell.composer.hidden = true;
        shell.authBarHost.replaceChildren();
        shell.lastAuthFp = 'empty';
        shell.syncDetailScrollBottomPill?.();
        return;
      }

      if (shell.streamHead) shell.streamHead.hidden = false;
      if (shell.composer) shell.composer.hidden = false;

      const targetNum = activeThread?.number || storeState.activeThreadNumber || ISSUE_NUMBER;
      const totalComments = Math.max(
        comments.length,
        Number(threadDetailsMap.get(targetNum)?.totalComments ?? activeThread?.commentsCount ?? 0) || 0
      );

      const prevScrollTop = shell.detailScroll.scrollTop || 0;
      const switchedThread = shell.lastDetailNumber !== targetNum;
      shell.lastDetailNumber = targetNum;

      const expanded = Boolean(storeState.expandedOpMap[targetNum]);
      const opFp = [
        lang,
        targetNum,
        activeThread?.state || '',
        activeThread?.title || '',
        (activeThread?.markdownBody || activeThread?.body || '').length,
        activeThread?.additions ?? '',
        activeThread?.deletions ?? '',
        activeThread?.changedFiles ?? '',
        activeThread?.headLabel || '',
        expanded ? 1 : 0,
        activeThread?.reactionsCount || 0
      ].join('|');

      if (opts.forceOp || shell.lastOpFp !== opFp) {
        shell.lastOpFp = opFp;
        const curOpCard = shell.opCardHost.firstElementChild || null;
        const nextOpCard = buildOpCardNode(shell.pg, activeThread, targetNum, curOpCard, shell.refreshThreadBtn);
        if (nextOpCard !== curOpCard) {
          shell.opCardHost.replaceChildren(nextOpCard);
        }
      }

      shell.streamTitleTxt.textContent = ex('commentsStreamTitle', { count: totalComments });
      shell.sortSeg._agSegApi.updateItems([
        { id: 'asc', label: ex('sortAsc') },
        { id: 'desc', label: ex('sortDesc') }
      ]);
      shell.sortSeg._agSegApi.setActive(storeState.commentSort);

      const hasRenderedCommentsForSameThread = !switchedThread && Boolean(shell.commentsListHost.querySelector?.('.ag-cl-msg-row'));
      const effectiveCommentStatus = (comments.length > 0 || hasRenderedCommentsForSameThread)
        ? 'synced'
        : storeState.activeThreadStatus;

      const commentsFp = [
        lang,
        targetNum,
        storeState.commentSort,
        effectiveCommentStatus,
        comments.length,
        comments.map((c) => `${c.id}:${c.floor || 0}:${(c.markdownBody || c.body).length}:${c.reactionsCount}:${c.isFresh ? 1 : 0}`).join(',')
      ].join('|');

      if (opts.forceComments || shell.lastCommentsFp !== commentsFp) {
        shell.lastCommentsFp = commentsFp;
        if (comments.length > 0) {
          const frag = doc.createDocumentFragment();
          comments.forEach((c) => frag.appendChild(buildCommentRow(shell.pg, c, false)));
          shell.commentsListHost.replaceChildren(frag);
        } else if (hasRenderedCommentsForSameThread && storeState.activeThreadStatus === 'loading') {
          syncSubtleLoadingSurfaces();
        } else if (storeState.activeThreadStatus === 'loading') {
          shell.commentsListHost.replaceChildren();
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
          shell.commentsListHost.appendChild(box);
        } else {
          shell.commentsListHost.replaceChildren();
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
          shell.commentsListHost.appendChild(box);
        }
      }
      syncSubtleLoadingSurfaces();

      if (switchedThread) {
        shell.detailScroll.scrollTop = 0;
      } else if (opts.scrollToNewComment) {
        shell.detailScroll.scrollTop = storeState.commentSort === 'desc' ? 0 : shell.detailScroll.scrollHeight;
      } else {
        shell.detailScroll.scrollTop = prevScrollTop;
      }
      shell.syncDetailScrollBottomPill?.();
      if (typeof win?.requestAnimationFrame === 'function') {
        win.requestAnimationFrame(() => {
          if (!disposed) shell.syncDetailScrollBottomPill?.();
        });
      }

      const authFp = `${lang}|${storeState.showAuthPrompt ? 1 : 0}|${storeState.authPromptContext}|${storeState.authInProgress ? 1 : 0}|${storeState.authUserCode}|${targetNum}`;
      if (shell.lastAuthFp !== authFp) {
        shell.lastAuthFp = authFp;
        shell.authBarHost.replaceChildren();
        const authBar = buildAuthBannerIfNeeded(shell.pg, 'comment');
        if (authBar) shell.authBarHost.appendChild(authBar);
      }
      shell.composer._agComposerApi.syncThreadMeta(activeThread, targetNum);
    }

    function renderFullPage(opts = {}) {
      if (disposed || !doc || !viewState.fullPageOpen) return;
      ensureStyleInjected(doc);
      const shell = ensureFullPageShell();
      if (!shell) return;
      const pg = shell.pg;
      const langChanged = shell.lastLang !== lang;
      shell.lastLang = lang;

      applyHostPaletteToSurface(pg, resolveLightTheme());
      positionFullPage();
      syncPausedStateView();
      syncBannerView();

      const counts = computeFilterCounts(storeState.threads);

      shell.titleTxt.textContent = ex('hubTitle');
      shell.syncPill.setAttribute('title', ex('statusTooltip'));
      populateSyncPill(shell.syncPill);
      syncResilienceBar();
      shell.newIssueBtn.className = storeState.rightMode === 'new-issue' ? 'ag-cl-btn is-primary is-active-tab' : 'ag-cl-btn is-primary';
      shell.niTxt.textContent = ex('btnNewTopic').replace(/^\+\s*/, '');
      shell.newPrBtn.className = storeState.rightMode === 'new-pr' ? 'ag-cl-btn is-active-tab' : 'ag-cl-btn';
      shell.npTxt.textContent = ex('btnNewPr').replace(/^\+\s*/, '');
      shell.syncTxt.textContent = ex('btnSyncHub');
      shell.detachTxt.textContent = tx('communityLounge.btnDetach');
      shell.backTxt.textContent = tx('communityLounge.btnBack');

      shell.filterSeg._agSegApi.updateItems(FILTER_TABS.map((tb) => ({
        id: tb.id,
        label: ex(tb.labelKey),
        count: counts[tb.id]
      })));
      shell.filterSeg._agSegApi.setActive(storeState.filterTab);

      shell.searchInput.setAttribute('aria-label', ex('searchAria'));
      shell.searchInput.placeholder = ex('searchPlaceholder');
      if (doc.activeElement !== shell.searchInput && shell.searchInput.value !== storeState.searchQuery) {
        shell.searchInput.value = storeState.searchQuery;
      }
      shell.searchClearBtn.setAttribute('aria-label', ex('btnClearSearch'));
      shell.searchClearBtn.hidden = !storeState.searchQuery;

      syncPersistentTickerStage(langChanged);

      shell.lTitleTxt.textContent = ex('leftPaneTitle');
      const collapseTip = ux21('collapseTopicList');
      shell.collapseLeftBtn.setAttribute('aria-label', collapseTip);
      shell.collapseLeftBtn.setAttribute('title', collapseTip);
      const jumpLbl = ux21('jumpToBottom');
      const jumpTip = ux21('jumpToBottomTitle');
      shell.jumpBottomPillTxt.textContent = jumpLbl;
      shell.jumpBottomPill.setAttribute('aria-label', jumpTip);
      shell.jumpBottomPill.setAttribute('title', jumpTip);
      shell.streamJumpBottomTxt.textContent = jumpLbl;
      shell.streamJumpBottomBtn.setAttribute('aria-label', jumpTip);
      shell.streamJumpBottomBtn.setAttribute('title', jumpTip);
      shell.quickTopicInput.placeholder = ex('quickTopicPlaceholder');
      shell.quickTopicCreateTxt.textContent = ex('quickTopicSubmit');
      shell.quickTopicExpandTxt.textContent = ex('quickTopicExpand');
      populateThreadListContainer(shell.threadListEl, shell.leftCountBadge, langChanged);

      const mode = storeState.rightMode;
      shell.threadViewEl.hidden = mode !== 'thread';
      shell.newIssueViewEl.hidden = mode !== 'new-issue';
      shell.newPrViewEl.hidden = mode !== 'new-pr';

      if (mode === 'new-issue') {
        const focusSnap = captureInputFocusState();
        shell.newIssueViewEl.replaceChildren(buildNewIssueDrawer(pg));
        restoreInputFocusState(focusSnap);
      } else if (mode === 'new-pr') {
        const focusSnap = captureInputFocusState();
        shell.newPrViewEl.replaceChildren(buildNewPrDrawer(pg));
        restoreInputFocusState(focusSnap);
      } else {
        syncPersistentDetailPane({
          forceOp: langChanged,
          forceComments: langChanged,
          scrollToNewComment: Boolean(opts.scrollToNewComment)
        });
      }
      syncLeftPaneCollapsedView();

      shell.lightbox.openTxt.textContent = ex('lightboxOpenOriginal');
      shell.lightbox.closeTxt.textContent = ex('lightboxClose');
      syncLightboxView();
    }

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

    function bindFloatingDrag(headEl) {
      if (!headEl || !win || !doc) return;
      let activeEndDrag = null;
      const onStart = (ev) => {
        if (ev.button !== undefined && ev.button !== 0) return;
        if (ev.target?.closest?.('button, input, a, .ag-cl-pulse-pill')) return;
        if (!floatingEl) return;
        if (activeEndDrag) activeEndDrag();
        ev.preventDefault();
        closeOpenDropdown();
        clampFloatingCardGeom();

        const usePointer = typeof win?.PointerEvent === 'function' && String(ev?.type || '').startsWith('pointer');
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
        let hasMovedOnce = false;
        let finished = false;
        const capturedPointerId = usePointer && ev.pointerId !== undefined ? ev.pointerId : null;
        if (usePointer && capturedPointerId !== null && typeof headEl.setPointerCapture === 'function') {
          try { headEl.setPointerCapture(capturedPointerId); } catch { }
        }

        floatingEl.classList.add('is-dragging');
        headEl.classList.add('is-dragging');

        const flushTransform = () => {
          rafId = 0;
          if (!floatingEl) return;
          floatingEl.style.transform = `translate3d(${curDx}px, ${curDy}px, 0px)`;
        };

        const finishDrag = (endEv, forceFinish = false) => {
          if (finished) return;
          if (!forceFinish && capturedPointerId !== null && endEv?.pointerId !== undefined && endEv.pointerId !== capturedPointerId) return;
          finished = true;
          activeEndDrag = null;
          activePointerSessionCleanups.delete(forceFinishDrag);
          if (rafId && typeof win?.cancelAnimationFrame === 'function') {
            win.cancelAnimationFrame(rafId);
            rafId = 0;
          }
          if (usePointer && capturedPointerId !== null && typeof headEl.releasePointerCapture === 'function') {
            try { headEl.releasePointerCapture(capturedPointerId); } catch { }
          }
          if (usePointer) {
            win.removeEventListener('pointermove', onMove, true);
            win.removeEventListener('pointerup', onUp, true);
            win.removeEventListener('pointercancel', onUp, true);
            headEl.removeEventListener?.('lostpointercapture', onLostCapture);
          } else {
            win.removeEventListener('mousemove', onMove, true);
            win.removeEventListener('mouseup', onUp, true);
          }
          win.removeEventListener('blur', onBlur);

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

        const forceFinishDrag = () => finishDrag(null, true);
        const onUp = (upEv) => finishDrag(upEv, false);
        const onLostCapture = (lostEv) => finishDrag(lostEv, false);
        const onBlur = () => finishDrag(null, true);

        const onMove = (mv) => {
          if (finished) return;
          if (capturedPointerId !== null && mv?.pointerId !== undefined && mv.pointerId !== capturedPointerId) return;
          if (isMousePrimaryButtonReleased(mv)) {
            finishDrag(mv, true);
            return;
          }
          curDx = Math.max(minDx, Math.min(maxDx, Math.round(mv.clientX - startX)));
          curDy = Math.max(minDy, Math.min(maxDy, Math.round(mv.clientY - startY)));
          if (!hasMovedOnce || typeof win?.requestAnimationFrame !== 'function') {
            hasMovedOnce = true;
            flushTransform();
          } else if (!rafId) {
            rafId = win.requestAnimationFrame(flushTransform);
          }
        };

        if (usePointer) {
          win.addEventListener('pointermove', onMove, true);
          win.addEventListener('pointerup', onUp, true);
          win.addEventListener('pointercancel', onUp, true);
          headEl.addEventListener?.('lostpointercapture', onLostCapture);
        } else {
          win.addEventListener('mousemove', onMove, true);
          win.addEventListener('mouseup', onUp, true);
        }
        win.addEventListener('blur', onBlur);
        activeEndDrag = forceFinishDrag;
        activePointerSessionCleanups.add(forceFinishDrag);
      };
      headEl.addEventListener('pointerdown', onStart);
      headEl.addEventListener('mousedown', (ev) => {
        if (typeof win?.PointerEvent === 'function') return;
        onStart(ev);
      });
    }

    function bindFloatingResize(handleEl) {
      if (!handleEl || !win || !doc) return;
      let activeEndResize = null;
      const onStart = (ev) => {
        if (ev.button !== undefined && ev.button !== 0) return;
        if (!floatingEl) return;
        if (activeEndResize) activeEndResize();
        ev.preventDefault();
        ev.stopPropagation();
        closeOpenDropdown();
        clampFloatingCardGeom();

        const usePointer = typeof win?.PointerEvent === 'function' && String(ev?.type || '').startsWith('pointer');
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
        let finished = false;
        const capturedPointerId = usePointer && ev.pointerId !== undefined ? ev.pointerId : null;
        if (usePointer && capturedPointerId !== null && typeof handleEl.setPointerCapture === 'function') {
          try { handleEl.setPointerCapture(capturedPointerId); } catch { }
        }

        floatingEl.classList.add('is-dragging');

        const flushSize = () => {
          rafId = 0;
          if (!floatingEl) return;
          floatingEl.style.width = `${nextW}px`;
          floatingEl.style.height = `${nextH}px`;
        };

        const finishResize = (endEv, forceFinish = false) => {
          if (finished) return;
          if (!forceFinish && capturedPointerId !== null && endEv?.pointerId !== undefined && endEv.pointerId !== capturedPointerId) return;
          finished = true;
          activeEndResize = null;
          activePointerSessionCleanups.delete(forceFinishResize);
          if (rafId && typeof win?.cancelAnimationFrame === 'function') {
            win.cancelAnimationFrame(rafId);
            rafId = 0;
          }
          if (usePointer && capturedPointerId !== null && typeof handleEl.releasePointerCapture === 'function') {
            try { handleEl.releasePointerCapture(capturedPointerId); } catch { }
          }
          if (usePointer) {
            win.removeEventListener('pointermove', onMove, true);
            win.removeEventListener('pointerup', onUp, true);
            win.removeEventListener('pointercancel', onUp, true);
            handleEl.removeEventListener?.('lostpointercapture', onLostCapture);
          } else {
            win.removeEventListener('mousemove', onMove, true);
            win.removeEventListener('mouseup', onUp, true);
          }
          win.removeEventListener('blur', onBlur);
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

        const forceFinishResize = () => finishResize(null, true);
        const onUp = (upEv) => finishResize(upEv, false);
        const onLostCapture = (lostEv) => finishResize(lostEv, false);
        const onBlur = () => finishResize(null, true);

        const onMove = (mv) => {
          if (finished) return;
          if (capturedPointerId !== null && mv?.pointerId !== undefined && mv.pointerId !== capturedPointerId) return;
          if (isMousePrimaryButtonReleased(mv)) {
            finishResize(mv, true);
            return;
          }
          nextW = Math.max(340, Math.min(maxW, Math.round(origW + (mv.clientX - startX))));
          nextH = Math.max(340, Math.min(maxH, Math.round(origH + (mv.clientY - startY))));
          if (typeof win?.requestAnimationFrame === 'function') {
            if (!rafId) rafId = win.requestAnimationFrame(flushSize);
          } else {
            flushSize();
          }
        };

        if (usePointer) {
          win.addEventListener('pointermove', onMove, true);
          win.addEventListener('pointerup', onUp, true);
          win.addEventListener('pointercancel', onUp, true);
          handleEl.addEventListener?.('lostpointercapture', onLostCapture);
        } else {
          win.addEventListener('mousemove', onMove, true);
          win.addEventListener('mouseup', onUp, true);
        }
        win.addEventListener('blur', onBlur);
        activeEndResize = forceFinishResize;
        activePointerSessionCleanups.add(forceFinishResize);
      };
      handleEl.addEventListener('pointerdown', onStart);
      handleEl.addEventListener('mousedown', (ev) => {
        if (typeof win?.PointerEvent === 'function') return;
        onStart(ev);
      });
    }

    function renderFloatingCard(opts = {}) {
      if (disposed || !doc || !viewState.floatingOpen) return;
      ensureStyleInjected(doc);
      const fc = ensureFloatingCardEl();
      if (!fc) return;
      const prevStream = fc.querySelector?.('.ag-cl-stream') || null;
      const prevScrollTop = prevStream ? (prevStream.scrollTop || 0) : 0;
      const prevThreadNum = Number(fc.getAttribute?.('data-fc-thread') || 0);
      const curThreadNum = Number(storeState.activeThreadNumber || ISSUE_NUMBER);

      closeOpenDropdown();
      disposeSegs();
      applyHostPaletteToSurface(fc, resolveLightTheme());
      fc.setAttribute('data-fc-thread', String(curThreadNum));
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
          if (isClone) applyCloneAccessibilityIsolation(pill);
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
            selectThread(it.threadNumber, { force: true });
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
        if (viewState.floatingCollapsed) cancelPendingTickerRafs();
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
          const targetFilter = (nextFilter !== 'all' && storeState.floatingFilter === nextFilter && isSecondClickToggleDismissEnabled())
            ? 'all'
            : nextFilter;
          storeState.floatingFilter = targetFilter;
          const filtered = getFilteredThreads(targetFilter, '');
          if (filtered.length && !filtered.some((t) => t.number === storeState.activeThreadNumber)) {
            selectThread(filtered[0].number, { force: true });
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

        const isColdOffline = !activeThread && storeState.threads.length === 0 && storeState.syncStatus === 'error';
        const isUnselected = storeState.activeThreadNumber === null && storeState.threads.length > 0;
        if (!isColdOffline && !isUnselected) {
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
        }

        const streamWrap = doc.createElement('div');
        streamWrap.className = 'ag-cl-detail-scroll-wrap';

        const stream = doc.createElement('div');
        stream.className = 'ag-cl-stream';
        if (isColdOffline) {
          stream.appendChild(buildRightOfflineGuideCard(fc));
        } else if (isUnselected) {
          stream.appendChild(buildRightUnselectedGuideCard());
        } else if (comments.length > 0) {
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

        const fcJumpPill = doc.createElement('button');
        fcJumpPill.type = 'button';
        fcJumpPill.className = 'ag-cl-jump-bottom-pill is-compact';
        fcJumpPill.setAttribute('data-testid', 'ag-cl-fc-jump-bottom-btn');
        fcJumpPill.setAttribute('data-action', 'floating-jump-to-bottom');
        fcJumpPill.setAttribute('aria-hidden', 'true');
        const fcJumpTip = ux21('jumpToBottomTitle');
        fcJumpPill.setAttribute('aria-label', fcJumpTip);
        fcJumpPill.setAttribute('title', fcJumpTip);
        fcJumpPill.appendChild(createSvg(doc, 'arrowToBottom', 11));
        const fcJumpTxt = doc.createElement('span');
        fcJumpTxt.textContent = ux21('jumpToBottom');
        fcJumpPill.appendChild(fcJumpTxt);

        stream.addEventListener('scroll', () => {
          syncScrollBottomPillVisibility(stream, fcJumpPill);
        }, { passive: true });
        fcJumpPill.addEventListener('click', (ev) => {
          ev.stopPropagation();
          jumpScrollContainerToBottom(stream, fcJumpPill);
        });

        streamWrap.appendChild(stream);
        streamWrap.appendChild(fcJumpPill);
        body.appendChild(streamWrap);

        const authBar = isUnselected ? null : buildAuthBannerIfNeeded(fc, 'comment');
        if (authBar) body.appendChild(authBar);
        if (!isColdOffline && !isUnselected) {
          body.appendChild(buildThreadComposer(fc, activeThread, true));
        }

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
      const nextStream = fc.querySelector?.('.ag-cl-stream');
      const nextFcJumpPill = fc.querySelector?.('[data-testid="ag-cl-fc-jump-bottom-btn"]');
      if (nextStream) {
        if (opts.scrollToNewComment) {
          nextStream.scrollTop = storeState.commentSort === 'desc' ? 0 : nextStream.scrollHeight;
        } else if (prevThreadNum === curThreadNum) {
          nextStream.scrollTop = prevScrollTop;
        } else {
          nextStream.scrollTop = 0;
        }
        if (nextFcJumpPill) {
          syncScrollBottomPillVisibility(nextStream, nextFcJumpPill);
          if (typeof win?.requestAnimationFrame === 'function') {
            win.requestAnimationFrame(() => {
              if (!disposed) syncScrollBottomPillVisibility(nextStream, nextFcJumpPill);
            });
          }
        }
      }
      const tracks = Array.from(fc.querySelectorAll?.('.ag-cl-marquee-track') || []);
      tracks.forEach((tr) => {
        applyTickerSpeedToTrack(tr, storeState.tickerSpeed);
        syncTrackWebAnimationsState(tr, shouldSuspendTickerAnimations('floating'));
      });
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
      else if (action === 'quick-new-topic-input') selector = '[data-action="quick-new-topic-input"]';
      else if (action === 'danmaku-input') selector = '[data-action="danmaku-input"]';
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

    function rerenderActiveSurfaces(opts = {}) {
      const focusSnap = captureInputFocusState();
      if (viewState.fullPageOpen) renderFullPage(opts);
      if (viewState.floatingOpen) renderFloatingCard(opts);
      restoreInputFocusState(focusSnap);
    }

    function syncCommunityHiddenAttr() {
      const hiddenNow = isCommunityDocHidden();
      for (const surf of [pageEl, floatingEl]) {
        if (!surf) continue;
        if (hiddenNow) surf.setAttribute('data-cl-page-hidden', 'true');
        else surf.removeAttribute('data-cl-page-hidden');
      }
      if (hiddenNow) {
        stopAutoSyncLoop();
        stopRateLimitCountdownLoop();
        cancelProgressiveThreadRender();
        cancelPendingTickerRafs();
      } else {
        ensureAutoSyncLoop();
        ensureRateLimitCountdownLoop();
      }
      syncAllTickerTracksPlayState();
      return hiddenNow;
    }

    function teardownHiddenTickerTracks(surface) {
      cancelPendingTickerRafs();
      try {
        if (surface === 'fullpage' && pageShell?.ticker?.lanesHost) {
          pageShell.ticker.lanesHost.replaceChildren();
          pageShell.ticker.lastFp = '';
        }
        if (surface === 'floating' && floatingEl) {
          const tracks = Array.from(floatingEl.querySelectorAll?.('.ag-cl-marquee-track') || []);
          for (const tr of tracks) {
            try { tr.remove?.(); } catch { }
          }
        }
      } catch { }
    }

    function openFullPage() {
      if (disposed || !doc) return { active: false };
      ensureGlobalListeners();
      if (viewState.floatingOpen) closeFloatingCard({ restoreFocus: false });
      closeSiblingFullPages();
      ensureStyleInjected(doc);
      const pg = ensureFullPageEl();
      if (!pg) return { active: false };
      if (!viewState.fullPageOpen) {
        const activeEl = doc.activeElement && doc.activeElement !== doc.body ? doc.activeElement : null;
        savedFocusEl = activeEl || sidebarBtnEl || null;
      }
      viewState.fullPageOpen = true;
      muteOtherSidebarItems();
      if (sidebarBtnEl) {
        sidebarBtnEl.setAttribute('data-active', 'true');
        sidebarBtnEl.setAttribute('aria-current', 'page');
      }
      if (storeState.paused) pg.setAttribute('data-cl-paused', 'true');
      else pg.removeAttribute('data-cl-paused');
      renderFullPage();
      pg.hidden = false;
      syncCommunityHiddenAttr();
      syncTitlebarAndFullpageAttrs();
      ensureAutoSyncLoop();
      void syncHubIndex({ force: false, silent: true });
      deps.onRouteChange?.({ route: 'community-lounge', active: true });
      return { active: true };
    }

    function closeFullPage(opts = {}) {
      cancelProgressiveThreadRender();
      closeOpenDropdown();
      teardownHiddenTickerTracks('fullpage');
      if (!viewState.fullPageOpen) {
        if (pageEl) {
          pageEl.hidden = true;
          pageEl.setAttribute('data-cl-paused', 'true');
        }
        if (sidebarBtnEl) {
          sidebarBtnEl.setAttribute('data-active', 'false');
          sidebarBtnEl.setAttribute('aria-current', 'false');
        }
        syncTitlebarAndFullpageAttrs();
        ensureAutoSyncLoop();
        return { active: false };
      }
      viewState.fullPageOpen = false;
      if (pageEl) {
        pageEl.hidden = true;
        pageEl.setAttribute('data-cl-paused', 'true');
      }
      if (sidebarBtnEl) {
        sidebarBtnEl.setAttribute('data-active', 'false');
        sidebarBtnEl.setAttribute('aria-current', 'false');
      }
      restoreMutedSidebarItems(!opts.viaNativeNav);
      const focusBack = savedFocusEl;
      savedFocusEl = null;
      if (!opts.viaNativeNav && !disposed) {
        restoreFocusSafely(focusBack, sidebarBtnEl);
      }
      syncTitlebarAndFullpageAttrs();
      ensureAutoSyncLoop();
      deps.onRouteChange?.({ route: 'conversation', active: false, viaNativeNav: Boolean(opts.viaNativeNav) });
      return { active: false };
    }

    function detachToFloatingCard(opts = {}) {
      if (disposed || !doc) return { open: false };
      ensureGlobalListeners();
      const prevReturnFocus = savedFocusEl || (doc.activeElement && doc.activeElement !== doc.body ? doc.activeElement : null) || sidebarBtnEl;
      if (viewState.fullPageOpen) closeFullPage({ viaNativeNav: false });
      ensureStyleInjected(doc);
      const fc = ensureFloatingCardEl();
      if (!fc) return { open: false };
      if (!viewState.floatingOpen) {
        floatingReturnFocusEl = opts?.triggerEl || prevReturnFocus || sidebarBtnEl || null;
      }
      if (typeof opts.collapsed === 'boolean') viewState.floatingCollapsed = opts.collapsed;
      viewState.floatingOpen = true;
      if (storeState.paused) fc.setAttribute('data-cl-paused', 'true');
      else fc.removeAttribute('data-cl-paused');
      renderFloatingCard();
      fc.hidden = false;
      syncCommunityHiddenAttr();
      persistCardGeom();
      ensureAutoSyncLoop();
      void syncHubIndex({ force: false, silent: true });
      return { open: true, collapsed: viewState.floatingCollapsed };
    }

    function closeFloatingCard(opts = {}) {
      closeOpenDropdown();
      const wasOpen = viewState.floatingOpen;
      viewState.floatingOpen = false;
      teardownHiddenTickerTracks('floating');
      if (floatingEl) {
        floatingEl.hidden = true;
        floatingEl.setAttribute('data-cl-paused', 'true');
      }
      const focusBack = floatingReturnFocusEl;
      floatingReturnFocusEl = null;
      if (wasOpen && !disposed && opts?.restoreFocus !== false) {
        restoreFocusSafely(focusBack, sidebarBtnEl);
      }
      ensureAutoSyncLoop();
      return { open: false };
    }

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

    const onSidebarBtnClick = (ev) => {
      if (disposed) return;
      const owner = sidebarBtnEl?.getAttribute?.('data-ag-cl-owner') || '';
      if (owner && owner !== controllerInstanceId) return;
      if (ev && handledClickEvents) {
        if (handledClickEvents.has(ev)) return;
        handledClickEvents.add(ev);
      }
      ev?.stopImmediatePropagation?.();
      ev?.stopPropagation?.();
      ev?.preventDefault?.();
      if (viewState.fullPageOpen) closeFullPage({ viaNativeNav: false });
      else openFullPage();
    };

    function bindSidebarBtnOwnership(btn) {
      if (!btn) return;
      if (boundClickBtnEl && boundClickBtnEl !== btn) {
        try { boundClickBtnEl.removeEventListener?.('click', onSidebarBtnClick, true); } catch { }
        boundClickBtnEl = null;
      }
      const prevOwner = btn.getAttribute?.('data-ag-cl-owner') || '';
      if (prevOwner !== controllerInstanceId || boundClickBtnEl !== btn) {
        btn.setAttribute?.('data-ag-cl-owner', controllerInstanceId);
        btn.setAttribute?.('data-ag-cl-bound-epoch', controllerInstanceId);
        try { btn.removeEventListener?.('click', onSidebarBtnClick, true); } catch { }
        btn.addEventListener?.('click', onSidebarBtnClick, true);
        boundClickBtnEl = btn;
      }
    }

    const onGlobalClickCapture = (ev) => {
      if (disposed) return;
      const target = ev?.target;
      if (
        adoptedExistingBtn
        && sidebarBtnEl
        && sidebarBtnEl.isConnected !== false
        && sidebarBtnEl.getAttribute?.('data-ag-cl-owner') === controllerInstanceId
        && (target === sidebarBtnEl || sidebarBtnEl.contains?.(target))
      ) {
        onSidebarBtnClick(ev);
        return;
      }
      if (activeDropdownCloser && !target?.closest?.('.ag-cl-ch-dropdown, .ag-cl-reactions-bar')) {
        closeOpenDropdown();
      }
      if (viewState.fullPageOpen && shouldCloseFullPageOnClick(target, ev)) {
        closeFullPage({ viaNativeNav: true });
      }
    };

    const onKeyDown = (ev) => {
      if (disposed) return;
      if (ev?.key === 'Escape' && !isImeComposingEvent(ev)) {
        if (closeMediaLightbox({ restoreFocus: true })) {
          ev.preventDefault?.();
          ev.stopPropagation?.();
          return;
        }
        if (closeOpenDropdown({ restoreFocus: true })) {
          ev.preventDefault?.();
          ev.stopPropagation?.();
          return;
        }
        if (storeState.insertMediaOpen) {
          storeState.insertMediaOpen = false;
          rerenderActiveSurfaces();
          ev.preventDefault?.();
          ev.stopPropagation?.();
          return;
        }
        if (viewState.fullPageOpen && storeState.rightMode !== 'thread') {
          const focusBack = rightDrawerReturnFocusEl;
          rightDrawerReturnFocusEl = null;
          storeState.rightMode = 'thread';
          rerenderActiveSurfaces();
          ev.preventDefault?.();
          ev.stopPropagation?.();
          restoreFocusSafely(focusBack);
          return;
        }
        if (viewState.floatingOpen) {
          ev.preventDefault?.();
          ev.stopPropagation?.();
          closeFloatingCard({ restoreFocus: true });
          return;
        }
        if (viewState.fullPageOpen) {
          ev.preventDefault?.();
          ev.stopPropagation?.();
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
        pageShell?.syncDetailScrollBottomPill?.();
      }
      if (viewState.floatingOpen) applyFloatingCardGeom();
    };

    let blurHiddenTimer = null;
    const onWindowBlurHiddenCheck = () => {
      if (disposed) return;
      syncCommunityHiddenAttr();
      if (blurHiddenTimer) {
        clearTimeout(blurHiddenTimer);
        blurHiddenTimer = null;
      }
      blurHiddenTimer = setTimeout(() => {
        blurHiddenTimer = null;
        if (!disposed) syncCommunityHiddenAttr();
      }, 80);
      if (blurHiddenTimer && typeof blurHiddenTimer.unref === 'function') {
        blurHiddenTimer.unref();
      }
    };

    const onWindowFocusOrVisible = () => {
      if (disposed) return;
      if (blurHiddenTimer) {
        clearTimeout(blurHiddenTimer);
        blurHiddenTimer = null;
      }
      if (syncCommunityHiddenAttr()) return;
      if (!viewState.fullPageOpen && !viewState.floatingOpen) return;
      const nowMs = Date.now();
      if (storeState.errorCategory === 'rate_limited') {
        if (getRateLimitRemainingSec(nowMs) > 0) return;
        if (nowMs - storeState.syncedAt < FOCUS_SYNC_COOLDOWN_MS) return;
        void syncHubIndex({ force: true, silent: true });
        return;
      }
      if (storeState.nextRetryAtMs > nowMs && storeState.retryAttempt > 0) return;
      if (nowMs - storeState.syncedAt < FOCUS_SYNC_COOLDOWN_MS) return;
      void syncHubIndex({ force: false, silent: true });
    };

    let listenersBound = false;
    function ensureGlobalListeners() {
      if (listenersBound || !doc || !win) return;
      listenersBound = true;
      doc.addEventListener('click', onGlobalClickCapture, true);
      doc.addEventListener('keydown', onKeyDown, true);
      doc.addEventListener('visibilitychange', onWindowFocusOrVisible);
      win.addEventListener('resize', onWindowResize);
      win.addEventListener('focus', onWindowFocusOrVisible);
      win.addEventListener('blur', onWindowBlurHiddenCheck);
      win.addEventListener('ag-open-context-details', onSiblingOpenEvent);
      win.addEventListener('ag-open-profile-home', onSiblingOpenEvent);
      win.addEventListener('ag-host-theme-palette-change', syncAllThemes);
    }

    function cancelScheduledSidebarMount() {
      if (sidebarMutationRafId) {
        if (typeof win?.cancelAnimationFrame === 'function') {
          try { win.cancelAnimationFrame(sidebarMutationRafId); } catch { }
        }
        sidebarMutationRafId = 0;
      }
      if (sidebarMutationFallbackTimer) {
        try { clearTimeout(sidebarMutationFallbackTimer); } catch { }
        sidebarMutationFallbackTimer = null;
      }
    }

    function scheduleSidebarMountHeal() {
      if (disposed || isInternalMount) return;
      if (isSupersededInstance()) { destroy(); return; }
      if (sidebarMutationRafId || sidebarMutationFallbackTimer) return;
      const runHeal = () => {
        cancelScheduledSidebarMount();
        if (disposed || isInternalMount) return;
        if (isSupersededInstance()) { destroy(); return; }
        syncMount();
      };
      if (typeof win?.requestAnimationFrame === 'function') {
        sidebarMutationRafId = win.requestAnimationFrame(runHeal);
        sidebarMutationFallbackTimer = setTimeout(runHeal, 50);
      } else {
        sidebarMutationFallbackTimer = setTimeout(runHeal, 16);
      }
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
      if (!sidebarEntryVisible) {
        cancelScheduledSidebarMount();
        try { sidebarObserver?.disconnect?.(); } catch { }
        try { bodyAnchorObserver?.disconnect?.(); } catch { }
        sidebarObserver = null;
        bodyAnchorObserver = null;
        boundSidebarContainer = null;
        return;
      }
      if (boundSidebarContainer && boundSidebarContainer.isConnected === false) {
        try { sidebarObserver?.disconnect?.(); } catch { }
        sidebarObserver = null;
        boundSidebarContainer = null;
      }
      if (!sidebarObserver && boundSidebarContainer && boundSidebarContainer.isConnected !== false) {
        sidebarObserver = new Obs(() => {
          if (disposed || isInternalMount) return;
          if (isSupersededInstance()) { destroy(); return; }
          if (
            sidebarBtnEl
            && sidebarBtnEl.isConnected !== false
            && boundSidebarContainer
            && boundSidebarContainer.isConnected !== false
            && boundSidebarContainer.contains?.(sidebarBtnEl)
          ) {
            return;
          }
          if (!boundSidebarContainer || boundSidebarContainer.isConnected === false) {
            try { sidebarObserver?.disconnect?.(); } catch { }
            sidebarObserver = null;
            boundSidebarContainer = null;
            ensureObservers();
          }
          scheduleSidebarMountHeal();
        });
        sidebarObserver.observe(boundSidebarContainer, { childList: true, subtree: true });
        let ancestor = boundSidebarContainer.parentElement || null;
        let ancestorDepth = 0;
        while (ancestor && ancestor !== boundSidebarContainer && ancestorDepth < 16) {
          try {
            sidebarObserver.observe(ancestor, { childList: true, subtree: false });
          } catch { }
          if (ancestor === doc.body || ancestor === doc.documentElement) break;
          ancestor = ancestor.parentElement || null;
          ancestorDepth += 1;
        }
      }
      const isSidebarBtnMounted = Boolean(
        sidebarBtnEl
        && sidebarBtnEl.isConnected !== false
        && boundSidebarContainer
        && boundSidebarContainer.isConnected !== false
        && boundSidebarContainer.contains?.(sidebarBtnEl)
      );
      if (isSidebarBtnMounted && sidebarObserver) {
        if (bodyAnchorObserver) {
          try { bodyAnchorObserver.disconnect?.(); } catch { }
          bodyAnchorObserver = null;
        }
        return;
      }
      const bodyTarget = doc.body || doc.documentElement || null;
      if (!bodyAnchorObserver && bodyTarget) {
        bodyAnchorObserver = new Obs(() => {
          if (disposed || isInternalMount) return;
          if (isSupersededInstance()) { destroy(); return; }
          if (
            sidebarBtnEl
            && sidebarBtnEl.isConnected !== false
            && boundSidebarContainer
            && boundSidebarContainer.isConnected !== false
            && boundSidebarContainer.contains?.(sidebarBtnEl)
          ) {
            try { bodyAnchorObserver?.disconnect?.(); } catch { }
            bodyAnchorObserver = null;
            return;
          }
          const hasAnchorNow = Boolean(
            doc.getElementById?.('ag-sidebar-insights-btn')
            || doc.querySelector?.('[data-testid="plugins-button"], [data-testid="automations-button"], [data-testid="new-conversation-button"]')
          );
          if (!hasAnchorNow) return;
          scheduleSidebarMountHeal();
        });
        bodyAnchorObserver.observe(bodyTarget, { childList: true, subtree: true });
      }
    }

    function retireLegacySidebarCommunityNode(btn, row) {
      const hiddenCss = 'display:none!important;width:0!important;height:0!important;overflow:hidden!important;pointer-events:none!important;position:absolute!important;';
      try {
        btn.removeAttribute?.('id');
        btn.removeAttribute?.('data-ag-sidebar-community');
        btn.setAttribute?.('data-ag-cl-retired', '1');
        btn.setAttribute?.('aria-hidden', 'true');
        btn.hidden = true;
        if (btn.style) btn.style.cssText = hiddenCss;
      } catch { }
      if (row) {
        try {
          row.removeAttribute?.(SIDEBAR_COMMUNITY_ROW_ATTR);
          row.setAttribute?.('data-ag-cl-retired-row', '1');
          row.setAttribute?.('aria-hidden', 'true');
          row.hidden = true;
          if (row.style) row.style.cssText = hiddenCss;
        } catch { }
      }
    }

    function dedupeSidebarNodes(keepBtn, keepRow) {
      if (!doc || typeof doc.querySelectorAll !== 'function') return;
      for (const n of Array.from(doc.querySelectorAll(`#${SIDEBAR_COMMUNITY_BTN_ID}, [data-ag-sidebar-community="true"]`) || [])) {
        if (n === keepBtn) continue;
        const p = n.parentElement;
        const rowWrap = p && p !== keepRow && p.getAttribute?.(SIDEBAR_COMMUNITY_ROW_ATTR) === 'true' ? p : null;

        if (n.getAttribute?.('data-ag-cl-managed') !== 'v119' && n.isConnected !== false) {
          retireLegacySidebarCommunityNode(n, rowWrap);
          continue;
        }
        try { n.remove(); } catch { }
        if (rowWrap && !rowWrap.children?.length) {
          try { rowWrap.remove(); } catch { }
        }
      }
      for (const row of Array.from(doc.querySelectorAll(`[${SIDEBAR_COMMUNITY_ROW_ATTR}="true"]`) || [])) {
        if (row === keepRow) continue;
        if (!keepBtn || !row.contains?.(keepBtn)) {
          try { row.remove(); } catch { }
        }
      }
    }

    function unmountSidebarEntryOnly() {
      cancelScheduledSidebarMount();
      try { sidebarObserver?.disconnect?.(); } catch { }
      try { bodyAnchorObserver?.disconnect?.(); } catch { }
      sidebarObserver = null;
      bodyAnchorObserver = null;
      if (boundClickBtnEl) {
        try { boundClickBtnEl.removeEventListener?.('click', onSidebarBtnClick, true); } catch { }
        boundClickBtnEl = null;
      }
      adoptedExistingBtn = false;
      try { (sidebarRowEl || sidebarBtnEl)?.remove?.(); } catch { }
      try { sidebarBtnEl?.remove?.(); } catch { }
      dedupeSidebarNodes(null, null);
      sidebarBtnEl = null;
      sidebarRowEl = null;
      boundSidebarContainer = null;
    }

    function syncMount(nextLang) {
      if (disposed || !doc) return false;
      if (isSupersededInstance()) { destroy(); return false; }
      syncMountExecCount += 1;
      const langChanged = Boolean(nextLang && String(nextLang) !== lang);
      if (nextLang) lang = String(nextLang);
      ensureStyleInjected(doc);
      ensureGlobalListeners();
      if (!sidebarEntryVisible) {
        unmountSidebarEntryOnly();
        ensureObservers();
        if (langChanged) rerenderActiveSurfaces();
        return false;
      }

      const anchor = findSidebarCommunityAnchor(doc);
      if (!anchor || !anchor.parent) {
        ensureObservers();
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
          const existingLiveBtn = doc.getElementById?.(SIDEBAR_COMMUNITY_BTN_ID) || null;
          if (
            existingLiveBtn
            && existingLiveBtn.isConnected !== false
            && existingLiveBtn.getAttribute?.('data-ag-cl-retired') !== '1'
            && anchor.parent.contains?.(existingLiveBtn)
          ) {
            sidebarBtnEl = existingLiveBtn;
            const existingRow = existingLiveBtn.closest?.(`[${SIDEBAR_COMMUNITY_ROW_ATTR}="true"]`) || null;
            sidebarRowEl = (existingRow && anchor.parent.contains?.(existingRow)) ? existingRow : existingLiveBtn;
            adoptedExistingBtn = true;
            sidebarBtnEl.setAttribute('data-ag-sidebar-community', 'true');
            sidebarBtnEl.setAttribute('data-ag-cl-managed', 'v119');
            sidebarBtnEl.setAttribute('data-ag-plugin-i18n', 'true');
            sidebarBtnEl.setAttribute('data-active', viewState.fullPageOpen ? 'true' : 'false');
            sidebarBtnEl.setAttribute('aria-current', viewState.fullPageOpen ? 'page' : 'false');
            const nextNavText = tx('communityLounge.navLabel');
            const existingLbl = sidebarBtnEl.querySelector?.('.ag-sidebar-community-label');
            if (existingLbl) {
              if (existingLbl.textContent !== nextNavText) existingLbl.textContent = nextNavText;
            } else {
              const labelSpan = doc.createElement('span');
              labelSpan.className = 'truncate ag-sidebar-community-label';
              labelSpan.textContent = nextNavText;
              sidebarBtnEl.appendChild(labelSpan);
            }
            bindSidebarBtnOwnership(sidebarBtnEl);
          } else {
            adoptedExistingBtn = false;
            dedupeSidebarNodes(null, null);
            const btn = doc.createElement('button');
            btn.id = SIDEBAR_COMMUNITY_BTN_ID;
            btn.type = 'button';
            btn.className = baseCls
              ? `${baseCls} ag-sidebar-community-nav-btn ag-i18n-skip-editor-instance`
              : 'ag-sidebar-community-nav-btn ag-i18n-skip-editor-instance';
            btn.setAttribute('data-ag-sidebar-community', 'true');
            btn.setAttribute('data-ag-cl-managed', 'v119');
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

            sidebarBtnEl = btn;
            bindSidebarBtnOwnership(sidebarBtnEl);
          }
        } else {
          const lbl = sidebarBtnEl.querySelector?.('.ag-sidebar-community-label');
          const nextNavText = tx('communityLounge.navLabel');
          if (lbl && lbl.textContent !== nextNavText) lbl.textContent = nextNavText;
          bindSidebarBtnOwnership(sidebarBtnEl);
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

    function setSidebarEntryVisible(visible) {
      const next = visible !== false;
      sidebarEntryVisible = next;
      if (disposed || !doc) return false;
      if (!next) {
        unmountSidebarEntryOnly();
        ensureObservers();
        return false;
      }
      return syncMount(lang);
    }

    function notifyHostRouteChanged() {
      if (viewState.fullPageOpen) closeFullPage({ viaNativeNav: true });
    }

    function destroy() {
      disposed = true;
      requestSeq += 1;
      activeThreadSelectionEpoch += 1;
      indexSyncSeq += 1;
      threadLoadSeqByNum.clear();
      inFlightThreadLoadByNum.clear();
      threadMutationEpochByNum.clear();
      savedFocusEl = null;
      floatingReturnFocusEl = null;
      lightboxReturnFocusEl = null;
      rightDrawerReturnFocusEl = null;
      dropdownReturnFocusEl = null;
      if (activeSingletonToken && doc && doc.__agCommunityLoungeActiveCtrl === activeSingletonToken) {
        try { doc.__agCommunityLoungeActiveCtrl = null; } catch { }
      }
      cancelProgressiveThreadRender();
      cancelPendingTickerRafs();
      closeMediaLightbox({ restoreFocus: false });
      closeOpenDropdown({ restoreFocus: false });
      for (const cleanupFn of Array.from(activePointerSessionCleanups)) {
        try { cleanupFn(); } catch { }
      }
      activePointerSessionCleanups.clear();
      disposeSegs();
      disposePersistentSegs();
      stopAutoSyncLoop();
      if (blurHiddenTimer) {
        clearTimeout(blurHiddenTimer);
        blurHiddenTimer = null;
      }
      stopRateLimitCountdownLoop();
      if (authPollTimer) {
        clearTimeout(authPollTimer);
        authPollTimer = null;
      }
      for (const tid of postCreateSyncTimers) {
        try { clearTimeout(tid); } catch { }
      }
      postCreateSyncTimers.clear();
      recentlyCreatedThreads.clear();
      for (const tid of activeToastTimers) {
        try { clearTimeout(tid); } catch { }
      }
      activeToastTimers.clear();
      clearAllRefreshTimers();
      activeSubtleIndexSyncCount = 0;
      activeSubtleThreadSyncNums.clear();
      inFlightReactionKeys.clear();
      cancelSearchDebounceTimer();
      searchComposing = false;
      try { closeFullPage({ viaNativeNav: true }); } catch { }
      try { closeFloatingCard({ restoreFocus: false }); } catch { }
      if (listenersBound && doc && win) {
        doc.removeEventListener('click', onGlobalClickCapture, true);
        doc.removeEventListener('keydown', onKeyDown, true);
        doc.removeEventListener('visibilitychange', onWindowFocusOrVisible);
        win.removeEventListener('resize', onWindowResize);
        win.removeEventListener('focus', onWindowFocusOrVisible);
        win.removeEventListener('blur', onWindowBlurHiddenCheck);
        win.removeEventListener('ag-open-context-details', onSiblingOpenEvent);
        win.removeEventListener('ag-open-profile-home', onSiblingOpenEvent);
        win.removeEventListener('ag-host-theme-palette-change', syncAllThemes);
        listenersBound = false;
      }
      cancelScheduledSidebarMount();
      try { themeObserver?.disconnect?.(); } catch { }
      try { sidebarObserver?.disconnect?.(); } catch { }
      try { bodyAnchorObserver?.disconnect?.(); } catch { }
      themeObserver = null;
      sidebarObserver = null;
      bodyAnchorObserver = null;
      if (boundClickBtnEl) {
        try { boundClickBtnEl.removeEventListener?.('click', onSidebarBtnClick, true); } catch { }
        boundClickBtnEl = null;
      }
      adoptedExistingBtn = false;
      try { (sidebarRowEl || sidebarBtnEl)?.remove?.(); } catch { }
      try { sidebarBtnEl?.remove?.(); } catch { }
      dedupeSidebarNodes(null, null);
      try { pageShell?.detailResizeObserver?.disconnect?.(); } catch { }
      try { pageEl?.remove?.(); } catch { }
      try { floatingEl?.remove?.(); } catch { }
      sidebarBtnEl = null;
      sidebarRowEl = null;
      pageEl = null;
      pageShell = null;
      floatingEl = null;
      boundSidebarContainer = null;
    }

    if (doc && typeof doc === 'object') {
      try {
        const prevActive = doc.__agCommunityLoungeActiveCtrl;
        if (prevActive && typeof prevActive.destroy === 'function') {
          prevActive.destroy();
        }
      } catch { }
      activeSingletonToken = { destroy };
      try { doc.__agCommunityLoungeActiveCtrl = activeSingletonToken; } catch { }
    }

    return {
      syncMount,
      setLang,
      setSidebarEntryVisible,
      isSidebarEntryVisible: () => sidebarEntryVisible,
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
      sendReaction,
      showToastOn,
      setTickerSpeed,
      setLeftPaneCollapsed,
      toggleLeftPaneCollapsed,
      openMediaLightbox,
      closeMediaLightbox,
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
        tickerSpeed: storeState.tickerSpeed,
        bannerDismissed: storeState.bannerDismissed,
        leftPaneCollapsed: storeState.leftPaneCollapsed,
        lightboxOpen: storeState.lightboxOpen,
        syncStatus: storeState.syncStatus,
        errorCategory: storeState.errorCategory,
        rateLimit: storeState.rateLimit,
        cachedFallback: storeState.cachedFallback,
        cachedAtMs: storeState.cachedAtMs,
        authExpiredDegraded: storeState.authExpiredDegraded,
        retryAttempt: storeState.retryAttempt,
        nextRetryAtMs: storeState.nextRetryAtMs,
        authReady: storeState.authReady,
        authLogin: storeState.authLogin,
        syncMountCount: syncMountExecCount,
        boundSidebarConnected: Boolean(boundSidebarContainer && boundSidebarContainer.isConnected !== false),
        bodyAnchorObserverActive: Boolean(bodyAnchorObserver),
        sidebarObserverActive: Boolean(sidebarObserver),
        requestSeq,
        activeThreadStatus: storeState.activeThreadStatus,
        activeThreadSelectionEpoch,
        danmakuDraft: storeState.danmakuDraft,
        pendingTickerRafCount: tickerRafIds.size,
        posting: storeState.posting,
        creatingIssue: storeState.creatingIssue,
        creatingPr: storeState.creatingPr,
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
      destroy,
      dispose: destroy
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
    REACTION_DEFS,
    TICKER_SPEED_OPTIONS,
    AUTO_SYNC_BACKOFF_STEPS_MS,
    SAFE_URL_RE,
    SAFE_MEDIA_URL_RE,
    BARE_MEDIA_URL_RE,
    isSafeMediaUrl,
    isBareMediaUrl,
    formatCountdownMmSs,
    formatCachedAtClock,
    formatComposerPlaceholder,
    parseFrontendRateLimitHeaders,
    inferErrorCategoryFromResponse,
    computeAutoSyncBackoffDelayMs,
    sanitizePlainText,
    sanitizeThreadBody,
    sanitizeMarkdownSource,
    renderGfmToElement,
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
