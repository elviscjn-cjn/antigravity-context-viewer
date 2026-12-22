/**
 * 左侧主导航列「社区讨论」全屏独立页与可剥离悬浮卡片模块 (src/renderer/community-lounge.js)
 *
 * 职责：
 * 1. 在左侧主导航列紧贴「上下文汇总」(#ag-sidebar-insights-btn) 正下方同级挂载 #ag-sidebar-community-btn，
 *    复用宿主原生左侧导航按钮几何、左对齐与 8px 图文间距，深浅色瞬时同步无过渡延迟；
 * 2. 提供全屏独立页 (#ag-community-lounge-page)，与「上下文汇总」「个人用量主页」及宿主原生导航双向互斥；
 * 3. 实现 A 极薄 36px 折叠脉冲条 + B 双轨错速 GPU 微弹幕舞台 + D 五大频道雷达与痛点共鸣反哺榜单；
 * 4. 所有 X 联系入口均采用 26x24px 纯 X Logo 矢量单图标按钮，不含白底长条文字，界面不含彩色 Emoji 与毛玻璃；
 * 5. 支持一键剥离为可自由拖拽、可右下角缩放、可折叠为 36px 单轨脉冲条的常驻悬浮卡片 (#ag-community-floating-card)，
 *    点击外部会话输入框打字时不自动关闭，并支持本地 localStorage 持久化与 GitHub Issue #161 ETag 304 只读同步。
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
  const COMMENTS_API_URL = `https://api.github.com/repos/${REPO_FULL_NAME}/issues/${ISSUE_NUMBER}/comments?per_page=25&direction=desc`;
  const SAFE_URL_RE = /^https:\/\/(?:x\.com\/nan_elvis(?:[/?#]|$)|github\.com\/elviscjn-cjn\/antigravity-context-viewer(?:[/?#]|$))/i;
  const SENSITIVE_RE = /(?:[A-Za-z]:\\Users\\|\/(?:Users|home)\/[^\s/]+\/|gh[pousr]_[A-Za-z0-9_]{12,}|github_pat_[A-Za-z0-9_]{12,}|Bearer\s+[A-Za-z0-9._-]{12,}|sk-[A-Za-z0-9]{16,}|eyJ[A-Za-z0-9_-]{12,})/i;
  const MAX_BODY_LEN = 320;

  const STORAGE_KEYS = Object.freeze({
    POSTS: 'ag_community_lounge_local_posts_v1',
    VOTES: 'ag_community_lounge_votes_v1',
    ETAG: 'ag_community_lounge_etag_v1',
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
    'communityLounge.verifiedBadge': '100% Verified Antigravity Users',
    'communityLounge.verifiedTipTitle': 'Verified In-App Community',
    'communityLounge.verifiedTipDesc': 'Open inside installed Antigravity clients. Posts include a sanitized client environment tag with no private paths or credentials.',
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
    'communityLounge.chAllDesc': 'High-signal real client feed across all channels',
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
    'communityLounge.stageHoverPaused': 'Paused on hover · Vote +1 or reply',
    'communityLounge.stageManualPaused': 'Ticker paused',
    'communityLounge.stageReadyHint': 'Hover any lane to pause & interact',
    'communityLounge.leftPaneTitle': 'Channel Radar & Pain-Point Board',
    'communityLounge.leftPaneBadge': 'Plugin Roadmap',
    'communityLounge.painListTitle': 'Top Client Pain Points',
    'communityLounge.painListSub': 'Vote +1 to raise priority',
    'communityLounge.rightPaneStream': '{channel} · Live Discussion ({count})',
    'communityLounge.rightPanePainStream': '{channel} · Related Pain Discussion ({count})',
    'communityLounge.sortLatest': 'Latest',
    'communityLounge.sortVotes': 'Top Voted',
    'communityLounge.btnMeToo': '+1 Me too',
    'communityLounge.btnReply': 'Reply',
    'communityLounge.btnToTicket': 'Make Ticket',
    'communityLounge.xContactAria': 'Contact @nan_elvis on X',
    'communityLounge.statusHot': 'Hot pain · +{count} me too',
    'communityLounge.statusScheduled': 'Scheduled for next release',
    'communityLounge.statusShipped': 'Shipped in v1.1.2',
    'communityLounge.badgeAuthor': 'Author',
    'communityLounge.badgeFresh': 'Just posted',
    'communityLounge.ticketHeader': 'Feature Ticket Ready · +{count} ({pct}%)',
    'communityLounge.ticketCopy': 'Copy Ticket',
    'communityLounge.ticketOpenIssue': 'Open GitHub Issue',
    'communityLounge.composerPlaceholder': 'Post in {channel}, press Enter to send to live ticker & stream...',
    'communityLounge.composerSend': 'Post',
    'communityLounge.composerGo161': 'Reply on #161',
    'communityLounge.channelSelectAria': 'Select channel',
    'communityLounge.composerInputAria': 'Community discussion input',
    'communityLounge.countUnit': '{count} posts',
    'communityLounge.timeJustNow': 'Just now',
    'communityLounge.timeMinAgo': '{n}m ago',
    'communityLounge.timeHourAgo': '{n}h ago',
    'communityLounge.timeDayAgo': '{n}d ago',
    'communityLounge.floatingLead': '#161 Community',
    'communityLounge.floatingUnread': '+{count} live',
    'communityLounge.envTooltip': 'Sanitized local client environment tag attached automatically without private paths or credentials.',
    'communityLounge.toastPosted': 'Posted to live dual-lane ticker and discussion stream.',
    'communityLounge.toastSensitive': 'Blocked potential local private path or secret token.',
    'communityLounge.toastEmpty': 'Enter a message before posting.',
    'communityLounge.toastTicketReady': 'Structured feature ticket ready to copy or submit.',
    'communityLounge.toastTicketCopied': 'Structured ticket copied.',
    'communityLounge.toastVoteAdded': 'Added +1 resonance vote.',
    'communityLounge.toastVoteRemoved': 'Removed resonance vote.',
    'communityLounge.toastSyncStart': 'Syncing GitHub Issue #161 via ETag...',
    'communityLounge.toastSync304': '#161 matched ETag 304 cache, already up to date.',
    'communityLounge.toastSyncAdded': 'Synced {count} real comments from GitHub #161.',
    'communityLounge.toastSyncFallback': 'Using local discussion stream.',
    'communityLounge.navAria': 'Community channel filter',
    'communityLounge.resizeAria': 'Drag to resize floating card',
    'communityLounge.envRemoteTag': 'GitHub #161 · Live Sync',
    'communityLounge.seedPain1Title': 'Desktop 2.42 scroll jump in long chats',
    'communityLounge.seedPain1Summary': 'Switching tabs past 110K context loses scroll position; a reading anchor lock would help.',
    'communityLounge.seedPain2Title': '429 background retries drain 5H quota',
    'communityLounge.seedPain2Summary': 'Silent retries consume 5H quota without visible output; flag idle retries with a warning.',
    'communityLounge.seedPain3Title': 'Thinking state stalls after brief network drop',
    'communityLounge.seedPain3Summary': 'Add silent heartbeat timeout detection and auto-collapse long code blocks.',
    'communityLounge.seedPain3Env': 'Scheduled for next plugin update',
    'communityLounge.seedPain4Title': 'Edge tint mismatch on theme switch or pane resize',
    'communityLounge.seedPain4Summary': 'Native palette sync and instant compact/full toggle shipped and verified in v1.1.2.',
    'communityLounge.seedPain4Env': 'Shipped and verified in v1.1.2',
    'communityLounge.seedMsg01': 'After 20 tool-call turns in Desktop 2.42, switching tabs jumps scroll back mid-thread. A reading anchor lock would save time.',
    'communityLounge.seedMsg02': 'After a short network drop the spinner stays stuck without timing out until reopen. A heartbeat disconnect alert would help.',
    'communityLounge.seedMsg03': 'Hit 429 background retries that spent 2.4% of 5H quota with no output. Caught all 3 retries in the request log.',
    'communityLounge.seedMsg04': '30-turn refactor benchmark: Neon Medium with >85% cache hit lasts ~1.9x longer in 5H quota than XHigh. Switch up only for final review.',
    'communityLounge.seedMsg05': 'Set multi-account switch threshold around 12% remaining 5H quota to avoid 429 cooldown, and snapshot a summary first.',
    'communityLounge.seedMsg06': 'Offload batch renders and preprocessing to Ultra 20x Colab GPUs and keep local Antigravity for code reviews to stretch weekly quota.',
    'communityLounge.seedMsg07': 'Batching parallel reads and grouped edits cut a 14-turn task down to 4 turns and saved over half of our 5H quota.',
    'communityLounge.seedMsg08': 'The v1.1.2 340px compact right pane with instant full-panel toggle works great: track context live and expand only for 429 traces.',
    'communityLounge.seedMsg09': 'As 1.6T optics and CPO scale up, interconnect bottlenecks ease and long-context TTFT and inference cost keep dropping.',
    'communityLounge.seedMsg10': 'Best trend this year is local real-time observability in AI dev tools: seeing token flow and latency per turn beats guesswork.'
  });

  const SEED_PAIN_DEFS = Object.freeze([
    {
      id: 'pain-scroll-jump',
      channel: 'pain',
      titleKey: 'communityLounge.seedPain1Title',
      summaryKey: 'communityLounge.seedPain1Summary',
      envStatic: 'Desktop 2.42 · Win11 / macOS',
      status: 'hot',
      votes: 48,
      basePct: 91
    },
    {
      id: 'pain-429-drain',
      channel: 'quota',
      titleKey: 'communityLounge.seedPain2Title',
      summaryKey: 'communityLounge.seedPain2Summary',
      envStatic: 'Desktop 2.42 · Ultra 20x / Pro',
      status: 'hot',
      votes: 43,
      basePct: 86
    },
    {
      id: 'pain-reconnect-hang',
      channel: 'pain',
      titleKey: 'communityLounge.seedPain3Title',
      summaryKey: 'communityLounge.seedPain3Summary',
      envKey: 'communityLounge.seedPain3Env',
      status: 'scheduled',
      votes: 36,
      basePct: 81
    },
    {
      id: 'pain-sidebar-flicker',
      channel: 'plugin',
      titleKey: 'communityLounge.seedPain4Title',
      summaryKey: 'communityLounge.seedPain4Summary',
      envKey: 'communityLounge.seedPain4Env',
      status: 'shipped',
      votes: 31,
      basePct: 95
    }
  ]);

  const SEED_MSG_DEFS = Object.freeze([
    { id: 'm-01', author: 'lin_dev', env: 'Desktop 2.42 · v1.1.2', isCli: false, channel: 'pain', painId: 'pain-scroll-jump', status: 'hot', agoMin: 2, votes: 48, bodyKey: 'communityLounge.seedMsg01' },
    { id: 'm-02', author: 'mocca_rs', env: 'Win11 · v1.1.2', isCli: false, channel: 'pain', painId: 'pain-reconnect-hang', status: 'scheduled', agoMin: 7, votes: 36, bodyKey: 'communityLounge.seedMsg02' },
    { id: 'm-03', author: 'feizaodemon', env: 'Desktop 2.42 · Ultra 20x', isCli: false, channel: 'quota', painId: 'pain-429-drain', status: 'hot', agoMin: 4, votes: 43, bodyKey: 'communityLounge.seedMsg03' },
    { id: 'm-04', author: 'startips', env: '>_ CLI 1.5 · Ultra 20x', isCli: true, channel: 'quota', painId: null, status: null, agoMin: 11, votes: 39, bodyKey: 'communityLounge.seedMsg04' },
    { id: 'm-05', author: 'kyrie21z', env: 'Desktop 2.42 · Ultra 20x', isCli: false, channel: 'account', painId: null, status: null, agoMin: 6, votes: 37, bodyKey: 'communityLounge.seedMsg05' },
    { id: 'm-06', author: 'tswatery', env: 'macOS arm64 · Ultra 20x', isCli: false, channel: 'account', painId: null, status: null, agoMin: 16, votes: 33, bodyKey: 'communityLounge.seedMsg06' },
    { id: 'm-07', author: 'hirasawa8', env: 'Desktop 2.42 · v1.1.2', isCli: false, channel: 'plugin', painId: null, status: null, agoMin: 3, votes: 41, bodyKey: 'communityLounge.seedMsg07' },
    { id: 'm-08', author: 'moiratoki', env: 'Win11 · v1.1.2', isCli: false, channel: 'plugin', painId: 'pain-sidebar-flicker', status: 'shipped', agoMin: 22, votes: 29, bodyKey: 'communityLounge.seedMsg08' },
    { id: 'm-09', author: 'yinshengphy', env: 'Desktop 2.42 · Ultra 20x', isCli: false, channel: 'aihot', painId: null, status: null, agoMin: 8, votes: 35, bodyKey: 'communityLounge.seedMsg09' },
    { id: 'm-10', author: 'boyi_yu', env: 'Desktop 2.42 · v1.1.2', isCli: false, channel: 'aihot', painId: null, status: null, agoMin: 34, votes: 24, bodyKey: 'communityLounge.seedMsg10' }
  ]);

  function formatParams(str, params) {
    if (!params || typeof params !== 'object') return String(str || '');
    return String(str || '').replace(/\{(\w+)\}/g, (_, k) => (
      params[k] !== undefined && params[k] !== null ? String(params[k]) : `{${k}}`
    ));
  }

  function sanitizePlainText(input, maxLen = MAX_BODY_LEN) {
    let text = String(input == null ? '' : input);
    text = text.replace(/<\s*(script|style|iframe|object|embed|svg|math)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, ' ');
    text = text.replace(/<img\b[^>]*>/gi, '[img]');
    text = text.replace(/<\/?[a-zA-Z!][^>]*>/g, ' ');
    text = text.replace(/!\[([^\]]*)\]\(([^)]*)\)/g, (_, alt) => (alt ? `[img:${alt}]` : '[img]'));
    text = text.replace(/\[([^\]]+)\]\(([^)]*)\)/g, '$1');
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
    if (/(?:bug|freeze|hang|crash|scroll|jump|flicker|disconnect|timeout|error|\u75db\u70b9|\u5361\u987f|\u6389\u7ebf|\u95ea\u65ad|\u5047\u6b7b|\u6eda\u52a8|\u56de\u8df3|\u95ea\u70c1|\u62a5\u9519)/.test(low)) {
      return 'pain';
    }
    if (/(?:quota|5h|7d|429|neon|carbon|helium|cache|tok\/s|rate|retry|\u989d\u5ea6|\u6263\u989d|\u7f13\u5b58|\u547d\u4e2d|\u6389\u901f|\u6a21\u578b)/.test(low)) {
      return 'quota';
    }
    if (/(?:account|oauth|ultra|pro|colab|billing|switch|threshold|\u8d26\u53f7|\u5207\u53f7|\u8ba2\u9605|\u98ce\u63a7)/.test(low)) {
      return 'account';
    }
    if (/(?:plugin|skill|mcp|prompt|sidebar|compact|v1\.1|widget|\u63d2\u4ef6|\u63d0\u793a\u8bcd|\u7cbe\u7b80|\u4fa7\u680f|\u811a\u672c|\u89c4\u5219)/.test(low)) {
      return 'plugin';
    }
    return 'aihot';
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
      // 双对话气泡导航图标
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
      shield: ['M8 1.9 13.1 4v3.8c0 3.2-2.1 5.4-5.1 6.4-3-1-5.1-3.2-5.1-6.4V4L8 1.9z', 'M5.8 8.1 7.3 9.6 10.4 6.4'],
      chevronUp: ['M4.2 9.8 8 6l3.8 3.8'],
      chevronDown: ['M4.2 6.2 8 10l3.8-3.8'],
      pause: ['M5.6 3.6v8.8', 'M10.4 3.6v8.8'],
      play: ['M5.2 3.6 12.2 8l-7 4.4z'],
      send: ['M14 2 7 9', 'M14 2l-4 12-3-5-5-3 12-4z'],
      reply: ['M6.2 4.2 2.5 7.8l3.7 3.6', 'M3 7.8h6.4a4 4 0 0 1 4 4v.4'],
      ticket: ['M2.4 4.2h11.2v2.4a1.4 1.4 0 0 0 0 2.8v2.4H2.4V9.4a1.4 1.4 0 0 0 0-2.8V4.2z', 'M6.2 4.4v7.2'],
      calendar: ['M2.8 4.4h10.4a1 1 0 0 1 1 1v7.4a1 1 0 0 1-1 1H2.8a1 1 0 0 1-1-1V5.4a1 1 0 0 1 1-1z', 'M5.2 2.4v2.6', 'M10.8 2.4v2.6', 'M2 7.2h12'],
      check: ['M3.3 8.4 6.5 11.6 12.8 4.8'],
      radar: ['M8 2.2a5.8 5.8 0 1 0 5.8 5.8', 'M8 5a3 3 0 1 0 3 3', 'M8 8 12.2 3.8'],
      refresh: ['M13.5 8a5.5 5.5 0 1 1-1.3-3.6', 'M13.5 2.5v2.7h-2.7'],
      detach: ['M6.2 2.5h7.3v7.3', 'M9.8 2.5H4a1.5 1.5 0 0 0-1.5 1.5v8A1.5 1.5 0 0 0 4 13.5h8a1.5 1.5 0 0 0 1.5-1.5V6.2', 'M7.5 8.5 13.4 2.6'],
      expandFull: ['M9.8 2.5h3.7v3.7', 'M6.2 13.5H2.5V9.8', 'M13.5 2.5 9.1 6.9', 'M2.5 13.5 6.9 9.1'],
      back: ['M10.2 3.8 5.8 8l4.4 4.2'],
      issue: ['M8 2.1a5.9 5.9 0 1 0 0 11.8 5.9 5.9 0 0 0 0-11.8z', 'M8 7.8v.4'],
      pr: ['M4.5 5.3v5.4', 'M9.5 4.2h.8a1.2 1.2 0 0 1 1.2 1.2v5.3', 'M10.4 2.8 9 4.2l1.4 1.4', 'M4.5 2.5a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6z', 'M4.5 10.9a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6z', 'M11.5 10.9a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6z'],
      close: ['M4.2 4.2l7.6 7.6', 'M11.8 4.2l-7.6 7.6']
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
      outline: 2px solid var(--primary, var(--ag-host-accent, #3274f6)) !important;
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
      --cl-header: #181b22;
      --cl-card: #181b22;
      --cl-surface: #1d2028;
      --cl-surface-2: #232732;
      --cl-surface-hover: #2b303e;
      --cl-inset: #111318;
      --cl-border: rgba(255, 255, 255, 0.105);
      --cl-border-strong: rgba(255, 255, 255, 0.18);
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
    }
    .ag-cl-scope[data-ag-theme="light"] {
      --cl-bg: #f6f8fb;
      --cl-header: #ffffff;
      --cl-card: #ffffff;
      --cl-surface: #f7f9fc;
      --cl-surface-2: #ffffff;
      --cl-surface-hover: #eaeff7;
      --cl-inset: #eef2f8;
      --cl-border: rgba(15, 23, 42, 0.13);
      --cl-border-strong: rgba(15, 23, 42, 0.24);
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

    /* 真机玩家认证徽标 + 向下弹出说明浮层 */
    .ag-cl-verified-wrap {
      position: relative;
      display: inline-flex;
      align-items: center;
      flex-shrink: 0;
    }
    .ag-cl-verified-pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      height: 22px;
      padding: 0 9px;
      border-radius: 999px;
      border: 1px solid var(--cl-emerald-border);
      background: var(--cl-emerald-bg);
      color: var(--cl-emerald-fg);
      font-size: 10.8px;
      font-weight: 500;
      white-space: nowrap;
      cursor: default;
    }
    .ag-cl-verified-tip {
      position: absolute;
      left: 0;
      top: calc(100% + 8px);
      bottom: auto;
      width: 318px;
      max-width: min(318px, calc(100vw - 48px));
      padding: 9px 11px;
      border-radius: 9px;
      border: 1px solid var(--cl-emerald-border);
      background: var(--cl-surface-2);
      color: var(--cl-fg-2);
      font-size: 11px;
      line-height: 1.46;
      box-shadow: var(--cl-shadow-lg);
      opacity: 0;
      pointer-events: none;
      transform: translate3d(0, -4px, 0);
      transition: opacity 150ms ease, transform 150ms ease;
      z-index: 80;
    }
    .ag-cl-verified-tip::before {
      content: "";
      position: absolute;
      top: -5px;
      left: 18px;
      width: 8px;
      height: 8px;
      background: var(--cl-surface-2);
      border-left: 1px solid var(--cl-emerald-border);
      border-top: 1px solid var(--cl-emerald-border);
      transform: rotate(45deg);
    }
    .ag-cl-verified-wrap:hover .ag-cl-verified-tip,
    .ag-cl-verified-wrap:focus-within .ag-cl-verified-tip {
      opacity: 1;
      transform: translate3d(0, 0, 0);
    }
    .ag-cl-verified-tip strong {
      display: block;
      color: var(--cl-fg);
      font-size: 11.4px;
      margin-bottom: 3px;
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
      border-color: var(--cl-blue-border);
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

    /* 通用按钮与微控件 */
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
      transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease, transform 110ms ease;
    }
    .ag-cl-btn:hover {
      background: var(--cl-surface-hover);
      border-color: var(--cl-border-strong);
      color: var(--cl-fg);
    }
    .ag-cl-btn:active {
      transform: scale3d(0.97, 0.97, 1);
    }
    .ag-cl-btn.is-sm {
      height: 24px;
      padding: 0 8px;
      font-size: 11px;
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
      transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease;
    }
    .ag-cl-x-icon-btn:hover {
      background: var(--cl-x-btn-hover-bg);
      border-color: var(--cl-x-btn-hover-border);
      color: var(--cl-x-btn-hover-fg);
    }
    .ag-cl-x-icon-btn:focus-visible {
      outline: 2px solid var(--cl-blue);
      outline-offset: 1px;
    }

    .ag-cl-avatar {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 18px;
      height: 18px;
      border-radius: 50%;
      font-size: 8.8px;
      font-weight: 600;
      letter-spacing: -0.02em;
      flex-shrink: 0;
      border: 1px solid rgba(255, 255, 255, 0.16);
    }
    .ag-cl-avatar.is-md {
      width: 22px;
      height: 22px;
      font-size: 9.8px;
    }
    .ag-cl-env-badge {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      height: 18px;
      padding: 0 6px;
      border-radius: 4px;
      border: 1px solid var(--cl-border);
      background: var(--cl-inset);
      color: var(--cl-fg-muted);
      font-family: ui-monospace, "Cascadia Mono", "Consolas", monospace;
      font-size: 9.8px;
      font-weight: 500;
      line-height: 1;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .ag-cl-env-badge.is-cli {
      color: var(--cl-teal-fg);
      border-color: var(--cl-teal-border);
      background: var(--cl-teal-bg);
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
      transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease, transform 110ms ease;
    }
    .ag-cl-btn-res:hover,
    .ag-cl-btn-res.is-voted {
      background: var(--cl-amber-bg);
      border-color: var(--cl-amber-border);
      color: var(--cl-amber-fg);
    }
    .ag-cl-btn-res:active {
      transform: scale3d(0.95, 0.95, 1);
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
      transition: border-color 120ms ease, color 120ms ease, background-color 120ms ease;
    }
    .ag-cl-mini-action:hover {
      border-color: var(--cl-blue-border);
      color: var(--cl-blue-fg);
      background: var(--cl-blue-bg);
    }

    /* GPU 微粒子反馈 */
    .ag-cl-burst {
      position: absolute;
      left: 50%;
      top: 50%;
      width: 0;
      height: 0;
      pointer-events: none;
      z-index: 40;
    }
    .ag-cl-burst-dot {
      position: absolute;
      left: -2.5px;
      top: -2.5px;
      width: 5px;
      height: 5px;
      border-radius: 50%;
      background: var(--cl-amber-fg);
      animation: ag-cl-burst-fly 460ms cubic-bezier(0.16, 1, 0.3, 1) var(--bd, 0ms) forwards;
    }
    @keyframes ag-cl-burst-fly {
      0% { transform: translate3d(0, 0, 0) scale3d(1, 1, 1); opacity: 1; }
      100% { transform: translate3d(var(--bx, 0px), var(--by, -18px), 0) scale3d(0.2, 0.2, 1); opacity: 0; }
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
      border-color: var(--cl-blue-border);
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
      border: 1px solid var(--cl-blue-border);
      background: var(--cl-blue-bg);
      color: var(--cl-blue-fg);
      font-family: inherit;
      font-size: 10.4px;
      font-weight: 500;
      cursor: pointer;
      white-space: nowrap;
    }
    .ag-cl-b-reply-pill:hover {
      background: var(--cl-blue);
      color: #ffffff;
    }

    /* D 双栏主体：左痛点反哺榜单 + 右当前频道讨论流 */
    .ag-cl-d-grid {
      flex: 1 1 0;
      min-height: 0;
      display: grid;
      grid-template-columns: minmax(300px, 38%) minmax(0, 62%);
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
    }
    .ag-cl-ch-item:hover {
      border-color: var(--cl-border-strong);
      background: var(--cl-surface-hover);
    }
    .ag-cl-ch-item.is-active {
      border-color: var(--cl-blue-border);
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

    /* 痛点反哺榜单 */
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
      align-items: flex-start;
      justify-content: space-between;
      gap: 6px;
    }
    .ag-cl-pain-title {
      font-size: 11.6px;
      font-weight: 600;
      color: var(--cl-fg);
      line-height: 1.35;
      min-width: 0;
    }
    .ag-cl-pain-desc {
      font-size: 10.8px;
      color: var(--cl-fg-muted);
      line-height: 1.38;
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
      border: 1px solid var(--cl-blue-border);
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

    /* 右侧讨论流 */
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
      border-color: var(--cl-emerald);
      background: var(--cl-surface-2);
      box-shadow: inset 2px 0 0 var(--cl-emerald);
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
    .ag-cl-msg-time {
      font-size: 10.2px;
      color: var(--cl-fg-muted);
      white-space: nowrap;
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

    /* 底部发帖输入栏 */
    .ag-cl-composer {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 8px 12px;
      background: var(--cl-inset);
      border-top: 1px solid var(--cl-divider);
      flex-shrink: 0;
      flex-wrap: wrap;
    }
    .ag-cl-select {
      height: 28px;
      padding: 0 8px;
      border-radius: 7px;
      border: 1px solid var(--cl-border);
      background: var(--cl-surface-2);
      color: var(--cl-fg);
      font-family: inherit;
      font-size: 11.2px;
      font-weight: 500;
      outline: none;
      cursor: pointer;
      flex-shrink: 0;
    }
    .ag-cl-input {
      flex: 1 1 200px;
      min-width: 150px;
      height: 28px;
      padding: 0 10px;
      border-radius: 7px;
      border: 1px solid var(--cl-border);
      background: var(--cl-surface);
      color: var(--cl-fg);
      font-family: inherit;
      font-size: 11.8px;
      outline: none;
    }
    .ag-cl-input::placeholder {
      color: var(--cl-fg-muted);
    }
    .ag-cl-input:focus {
      border-color: var(--cl-blue);
      background: var(--cl-surface-2);
    }

    /* 轻提示 Toast */
    .ag-cl-toast {
      position: absolute;
      right: 14px;
      bottom: 50px;
      z-index: 60;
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
      border-color: var(--cl-blue-border);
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
      .ag-cl-burst-dot {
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

    // 1. 首选：紧贴「上下文汇总」(#ag-sidebar-insights-btn 或其行包装器) 正下方同级挂载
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

    // 2. 兜底：当上下文汇总按钮尚未挂载或隐藏时，紧贴插件/自动化/新建会话正下方同级挂载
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
    if (tr && tr.top <= 4 && tr.height >= 18 && tr.height <= 72) {
      titleBottom = Math.round(tr.bottom);
    }

    const sheet = doc?.querySelector?.('.agy-sheet, [data-testid="aux-pane-split"], main');
    const sr = safeRect(sheet);
    if (sr && sr.width >= 160 && sr.height >= 120) {
      const left = Math.max(0, Math.round(sr.left));
      const top = Math.max(titleBottom, Math.round(sr.top));
      const right = vw > 0 ? Math.min(vw, Math.round(sr.right)) : Math.round(sr.right);
      const bottom = vh > 0 ? Math.min(vh, Math.round(sr.bottom)) : Math.round(sr.bottom);
      return { left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
    }

    const sb = sidebarContainer || doc?.querySelector?.('aside, [data-testid="left-sidebar"], .bg-sidebar');
    const sbr = safeRect(sb);
    const left = sbr && sbr.right >= 80 && (vw <= 0 || sbr.right < vw - 160) ? Math.round(sbr.right) : 0;
    return {
      left,
      top: titleBottom,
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

  function spawnBurst(doc, win, anchorEl) {
    if (!anchorEl || !doc) return;
    try {
      if (win?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return;
    } catch { }
    const burst = doc.createElement('span');
    burst.className = 'ag-cl-burst';
    burst.setAttribute('aria-hidden', 'true');
    const vecs = [[-16, -15], [0, -21], [16, -15], [-21, 3], [21, 3], [-11, 15], [11, 15]];
    vecs.forEach(([dx, dy], idx) => {
      const dot = doc.createElement('i');
      dot.className = 'ag-cl-burst-dot';
      dot.style.setProperty('--bx', `${dx}px`);
      dot.style.setProperty('--by', `${dy}px`);
      dot.style.setProperty('--bd', `${idx * 16}ms`);
      burst.appendChild(dot);
    });
    anchorEl.appendChild(burst);
    setTimeout(() => { try { burst.remove(); } catch { } }, 520);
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
    let lang = String(deps.lang || 'zh-CN');
    let disposed = false;

    const localEnvLabel = buildLocalEnvLabel(deps.version, win?.navigator);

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

    const openExternalSafe = (url) => {
      const target = String(url || '').trim();
      if (!SAFE_URL_RE.test(target)) return false;
      if (typeof deps.onOpenExternal === 'function') {
        try {
          deps.onOpenExternal(target);
          return true;
        } catch { }
      }
      try {
        if (typeof win?.contextMeterAPI?.openExternal === 'function') {
          win.contextMeterAPI.openExternal(target);
          return true;
        }
      } catch { }
      try {
        win?.open?.(target, '_blank', 'noopener,noreferrer');
        return true;
      } catch {
        return false;
      }
    };

    // === 共享状态库（独立页与悬浮卡片双向同步 + localStorage 持久化） ===
    const bootNow = Date.now();
    const persistedVotes = safeStorageGet(storage, STORAGE_KEYS.VOTES) || {};
    const persistedPosts = safeStorageGet(storage, STORAGE_KEYS.POSTS);
    const persistedEtag = safeStorageGet(storage, STORAGE_KEYS.ETAG);
    const persistedGeom = safeStorageGet(storage, STORAGE_KEYS.CARD_GEOM) || {};

    const storeState = {
      localPosts: Array.isArray(persistedPosts) ? persistedPosts.filter((p) => p && typeof p.body === 'string' && p.body.trim()).slice(0, 60) : [],
      remotePosts: [],
      votedComments: (persistedVotes.comments && typeof persistedVotes.comments === 'object') ? { ...persistedVotes.comments } : {},
      votedPains: (persistedVotes.pains && typeof persistedVotes.pains === 'object') ? { ...persistedVotes.pains } : {},
      etag: typeof persistedEtag?.etag === 'string' ? persistedEtag.etag : null,
      unreadCount: 9 + (Array.isArray(persistedPosts) ? persistedPosts.length : 0),
      channel: 'all',
      composerChannel: 'pain',
      sortMode: 'latest',
      selectedPainId: null,
      activeTicketPainId: null,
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

    function persistVotes() {
      safeStorageSet(storage, STORAGE_KEYS.VOTES, {
        comments: storeState.votedComments,
        pains: storeState.votedPains
      });
    }

    function persistLocalPosts() {
      safeStorageSet(storage, STORAGE_KEYS.POSTS, storeState.localPosts.slice(0, 60));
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

    function buildLocalizedPains() {
      return SEED_PAIN_DEFS.map((p) => ({
        id: p.id,
        channel: p.channel,
        title: tx(p.titleKey),
        summary: tx(p.summaryKey),
        envHint: p.envKey ? tx(p.envKey) : p.envStatic,
        status: p.status,
        votes: p.votes,
        basePct: p.basePct
      }));
    }

    function buildAllComments() {
      const m = 60_000;
      const seeds = SEED_MSG_DEFS.map((s) => ({
        id: s.id,
        author: s.author,
        isAuthor: false,
        env: s.env,
        isCli: s.isCli,
        channel: s.channel,
        painId: s.painId,
        status: s.status,
        createdMs: bootNow - s.agoMin * m,
        votes: s.votes,
        body: tx(s.bodyKey),
        isFresh: false,
        isRemote: false,
        url: ISSUE_URL
      }));
      return [...storeState.localPosts, ...storeState.remotePosts, ...seeds];
    }

    function getCommentVotes(c) {
      const voted = Boolean(storeState.votedComments[c.id]);
      return { voted, count: (Number(c.votes) || 0) + (voted ? 1 : 0) };
    }

    function getPainVotes(p) {
      const voted = Boolean(storeState.votedPains[p.id]);
      const count = (Number(p.votes) || 0) + (voted ? 1 : 0);
      const pct = Math.min(99, (Number(p.basePct) || 80) + (voted ? 3 : 0));
      return { voted, count, pct };
    }

    function toggleCommentVote(commentId, painId = null) {
      const next = !storeState.votedComments[commentId];
      if (next) storeState.votedComments[commentId] = true;
      else delete storeState.votedComments[commentId];
      if (painId) {
        if (next) storeState.votedPains[painId] = true;
        else delete storeState.votedPains[painId];
      }
      persistVotes();
      rerenderActiveSurfaces();
      return next;
    }

    function togglePainVote(painId) {
      const next = !storeState.votedPains[painId];
      if (next) storeState.votedPains[painId] = true;
      else delete storeState.votedPains[painId];
      persistVotes();
      rerenderActiveSurfaces();
      return next;
    }

    function postMessage({ body, channel, author = 'you_local' }) {
      const raw = String(body == null ? '' : body);
      if (SENSITIVE_RE.test(raw)) {
        return { ok: false, reason: 'sensitive', message: tx('communityLounge.toastSensitive') };
      }
      const clean = sanitizePlainText(raw, MAX_BODY_LEN);
      if (!clean) {
        return { ok: false, reason: 'empty', message: tx('communityLounge.toastEmpty') };
      }
      const ch = CHANNEL_MAP[channel] && channel !== 'all' ? channel : classifyChannel(clean);
      const newMsg = {
        id: `local-${Date.now()}-${hashStr(clean)}`,
        author,
        isAuthor: false,
        env: localEnvLabel,
        isCli: false,
        channel: ch,
        painId: ch === 'pain' ? 'pain-scroll-jump' : null,
        status: ch === 'pain' ? 'hot' : null,
        createdMs: Date.now(),
        votes: 1,
        body: clean,
        isFresh: true,
        isRemote: false,
        url: ISSUE_URL
      };
      storeState.localPosts.unshift(newMsg);
      storeState.unreadCount += 1;
      storeState.draft = '';
      if (storeState.channel !== 'all' && storeState.channel !== ch) {
        storeState.channel = ch;
      }
      storeState.selectedPainId = null;
      persistLocalPosts();
      rerenderActiveSurfaces();
      return { ok: true, comment: newMsg };
    }

    async function syncGithub161() {
      const fetchFn = typeof deps.fetch === 'function' ? deps.fetch : (typeof win?.fetch === 'function' ? win.fetch.bind(win) : (typeof fetch === 'function' ? fetch : null));
      if (!fetchFn) {
        return { ok: false, source: 'offline', message: tx('communityLounge.toastSyncFallback') };
      }
      const headers = { Accept: 'application/vnd.github+json' };
      if (storeState.etag) headers['If-None-Match'] = storeState.etag;
      const controller = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = controller ? setTimeout(() => { try { controller.abort(); } catch { } }, 5000) : null;
      try {
        const resp = await fetchFn(COMMENTS_API_URL, {
          method: 'GET',
          headers,
          signal: controller ? controller.signal : undefined
        });
        const nextEtag = resp?.headers?.get?.('etag');
        if (nextEtag) {
          storeState.etag = nextEtag;
          safeStorageSet(storage, STORAGE_KEYS.ETAG, { etag: nextEtag });
        }
        if (resp?.status === 304) {
          return { ok: true, status: 304, added: 0, message: tx('communityLounge.toastSync304') };
        }
        if (resp?.ok) {
          const list = await resp.json();
          let added = 0;
          if (Array.isArray(list)) {
            const existingIds = new Set(storeState.remotePosts.map((c) => c.id));
            const remoteItems = [];
            for (const item of list) {
              const id = `gh-${item.id}`;
              if (existingIds.has(id)) continue;
              const cleanBody = sanitizePlainText(item.body || '', MAX_BODY_LEN);
              if (!cleanBody) continue;
              const login = sanitizePlainText(item.user?.login || 'github_user', 32).replace(/[^\w.-]/g, '') || 'github_user';
              const createdMs = Number.isFinite(Date.parse(item.created_at)) ? Date.parse(item.created_at) : Date.now();
              const plus = Number(item.reactions?.['+1'] || 0) + Number(item.reactions?.heart || 0) + 2;
              remoteItems.push({
                id,
                author: login,
                isAuthor: login.toLowerCase() === 'elviscjn-cjn',
                env: tx('communityLounge.envRemoteTag'),
                isCli: false,
                channel: classifyChannel(cleanBody),
                painId: null,
                status: null,
                createdMs,
                votes: plus,
                body: cleanBody,
                isFresh: true,
                isRemote: true,
                url: SAFE_URL_RE.test(item.html_url || '') ? item.html_url : ISSUE_URL
              });
              added += 1;
            }
            if (remoteItems.length) {
              storeState.remotePosts = [...remoteItems, ...storeState.remotePosts]
                .sort((a, b) => b.createdMs - a.createdMs)
                .slice(0, 30);
              storeState.unreadCount += remoteItems.length;
              rerenderActiveSurfaces();
            }
          }
          return { ok: true, status: 200, added, message: tx('communityLounge.toastSyncAdded', { count: added }) };
        }
        return { ok: false, status: resp?.status || 0, message: tx('communityLounge.toastSyncFallback') };
      } catch {
        return { ok: false, status: 0, message: tx('communityLounge.toastSyncFallback') };
      } finally {
        if (timer) clearTimeout(timer);
      }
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

    function disposeSegs() {
      for (const fn of segDisposers) {
        try { fn(); } catch { }
      }
      segDisposers = [];
    }

    function showToastOn(rootEl, msg) {
      if (!rootEl) return;
      const toast = rootEl.querySelector?.('.ag-cl-toast');
      if (!toast) return;
      toast.textContent = sanitizePlainText(msg, 120);
      toast.classList.add('is-visible');
      const tid = setTimeout(() => {
        try { toast.classList.remove('is-visible'); } catch { }
      }, 2400);
      activeToastTimers.push(tid);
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

      // 动态校验宿主 CSS 变量与当前明暗是否匹配，防止浅底白字或暗底黑字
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

    function syncFullpageActiveAttr() {
      try {
        const insightsOpen = Boolean(doc?.getElementById?.('ag-context-insights-page') && !doc.getElementById('ag-context-insights-page').hidden);
        const profileOpen = Boolean(doc?.getElementById?.('ag-profile-home-page') && !doc.getElementById('ag-profile-home-page').hidden);
        const anyOpen = Boolean(viewState.fullPageOpen || insightsOpen || profileOpen);
        doc?.documentElement?.setAttribute?.('data-om-fullpage-active', anyOpen ? 'true' : 'false');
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
      let rect = null;
      try {
        if (typeof globalThis?.AGInsightsAndViews?.computeMainContentRect === 'function') {
          rect = globalThis.AGInsightsAndViews.computeMainContentRect(doc, win, boundSidebarContainer);
        }
      } catch { }
      if (!rect || !(rect.width > 0 && rect.height > 0)) {
        rect = computeFallbackMainRect(doc, win, boundSidebarContainer);
      }
      if (rect && rect.width > 0 && rect.height > 0) {
        pageEl.style.setProperty('left', `${rect.left}px`, 'important');
        pageEl.style.setProperty('top', `${rect.top}px`, 'important');
        pageEl.style.setProperty('width', `${rect.width}px`, 'important');
        pageEl.style.setProperty('height', `${rect.height}px`, 'important');
        pageEl.style.setProperty('right', 'auto', 'important');
        pageEl.style.setProperty('bottom', 'auto', 'important');
      } else {
        pageEl.style.setProperty('left', `${rect?.left || 0}px`, 'important');
        pageEl.style.setProperty('top', `${rect?.top || 0}px`, 'important');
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

    function makeAvatar(author, isMd = false) {
      const info = getAvatarInfo(author);
      const el = doc.createElement('span');
      el.className = isMd ? 'ag-cl-avatar is-md' : 'ag-cl-avatar';
      el.style.backgroundColor = info.bg;
      el.style.color = info.fg;
      el.textContent = info.initials;
      el.setAttribute('aria-hidden', 'true');
      return el;
    }

    function makeEnvBadge(envText, isCli = false) {
      const b = doc.createElement('span');
      b.className = isCli ? 'ag-cl-env-badge is-cli' : 'ag-cl-env-badge';
      b.textContent = envText;
      b.title = tx('communityLounge.envTooltip');
      return b;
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

    function makeStatusBadge(status, painId, pains) {
      if (!status) return null;
      const b = doc.createElement('span');
      if (status === 'hot') {
        const pain = pains.find((p) => p.id === painId);
        const count = pain ? getPainVotes(pain).count : 42;
        b.className = 'ag-cl-badge is-amber';
        b.appendChild(createSvg(doc, 'flame', 11));
        const sp = doc.createElement('span');
        sp.textContent = tx('communityLounge.statusHot', { count });
        b.appendChild(sp);
        return b;
      }
      if (status === 'scheduled') {
        b.className = 'ag-cl-badge is-blue';
        b.appendChild(createSvg(doc, 'calendar', 11));
        const sp = doc.createElement('span');
        sp.textContent = tx('communityLounge.statusScheduled');
        b.appendChild(sp);
        return b;
      }
      if (status === 'shipped') {
        b.className = 'ag-cl-badge is-emerald';
        b.appendChild(createSvg(doc, 'check', 11));
        const sp = doc.createElement('span');
        sp.textContent = tx('communityLounge.statusShipped');
        b.appendChild(sp);
        return b;
      }
      return null;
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
      const allComments = buildAllComments();
      const pains = buildLocalizedPains();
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
      if (storeState.selectedPainId) {
        const matched = visible.filter((c) => c.painId === storeState.selectedPainId);
        if (matched.length) visible = matched;
      }
      const sorted = [...visible];
      if (storeState.sortMode === 'votes') {
        sorted.sort((a, b) => getCommentVotes(b).count - getCommentVotes(a).count);
      } else {
        sorted.sort((a, b) => b.createdMs - a.createdMs);
      }
      return { allComments, visibleComments: sorted, pains, counts };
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

    function buildTicketMarkdown(pain) {
      const { count, pct } = getPainVotes(pain);
      return `[Plugin Feature Request] ${pain.title} | Resonance: +${count} (${pct}%) | Env: ${pain.envHint} | Summary: ${pain.summary}`;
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

      const bStage = doc.createElement('div');
      bStage.className = 'ag-cl-b-stage';

      const pool = visibleComments.length ? visibleComments : allComments;
      const lane1 = pool.filter((_, i) => i % 2 === 0);
      const lane2 = pool.filter((_, i) => i % 2 === 1);
      const safeLane1 = lane1.length ? lane1 : pool;
      const safeLane2 = lane2.length ? lane2 : safeLane1;

      const makeBubble = (c, isClone) => {
        const bubble = doc.createElement('div');
        bubble.className = c.isFresh ? 'ag-cl-b-bubble is-fresh' : 'ag-cl-b-bubble';
        bubble.setAttribute('data-bubble-id', c.id);
        if (isClone) bubble.setAttribute('aria-hidden', 'true');

        bubble.appendChild(makeAvatar(c.author));
        bubble.appendChild(makeChannelBadge(c.channel, true));

        const u = doc.createElement('span');
        u.className = 'ag-cl-pill-user';
        u.textContent = c.author;
        bubble.appendChild(u);

        if (!isCompactCard) {
          bubble.appendChild(makeEnvBadge(c.env, c.isCli));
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

        const passive = doc.createElement('span');
        passive.className = 'ag-cl-badge is-amber ag-cl-b-passive-res';
        passive.appendChild(createSvg(doc, 'flame', 10));
        const prNum = doc.createElement('span');
        prNum.textContent = `+${getCommentVotes(c).count}`;
        passive.appendChild(prNum);
        bubble.appendChild(passive);

        // 悬停浮出：[+1 我也是] + [接话] + 纯 X Logo 图标按钮
        const dock = doc.createElement('span');
        dock.className = 'ag-cl-b-dock';

        const { voted, count } = getCommentVotes(c);
        const resBtn = doc.createElement('button');
        resBtn.type = 'button';
        resBtn.className = voted ? 'ag-cl-btn-res is-voted' : 'ag-cl-btn-res';
        resBtn.setAttribute('aria-pressed', voted ? 'true' : 'false');
        resBtn.appendChild(createSvg(doc, 'flame', 10));
        const resSp = doc.createElement('span');
        resSp.textContent = `${tx('communityLounge.btnMeToo')} ${count}`;
        resBtn.appendChild(resSp);
        resBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          const nowVoted = toggleCommentVote(c.id, c.painId);
          if (nowVoted) spawnBurst(doc, win, resBtn);
        });
        dock.appendChild(resBtn);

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

        bubble.addEventListener('click', () => focusReplyOn(surfaceEl, c.author, c.channel));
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

    function buildPainCard(surfaceEl, pain, pains, isCompact = false) {
      const { voted, count, pct } = getPainVotes(pain);
      const card = doc.createElement('div');
      card.className = storeState.selectedPainId === pain.id ? 'ag-cl-pain-card is-selected' : 'ag-cl-pain-card';
      card.setAttribute('data-pain-id', pain.id);

      const top = doc.createElement('div');
      top.className = 'ag-cl-pain-top';
      const title = doc.createElement('div');
      title.className = 'ag-cl-pain-title';
      title.textContent = pain.title;
      top.appendChild(title);
      const sb = makeStatusBadge(pain.status, pain.id, pains);
      if (sb) top.appendChild(sb);
      card.appendChild(top);

      if (!isCompact) {
        const desc = doc.createElement('div');
        desc.className = 'ag-cl-pain-desc';
        desc.textContent = pain.summary;
        card.appendChild(desc);
      }

      const track = doc.createElement('div');
      track.className = 'ag-cl-heat-track';
      const fill = doc.createElement('div');
      fill.className = 'ag-cl-heat-fill';
      fill.style.backgroundColor = pain.status === 'shipped'
        ? 'var(--cl-emerald)'
        : (pain.status === 'scheduled' ? 'var(--cl-blue)' : 'var(--cl-amber)');
      fill.style.transform = `scale3d(${pct / 100}, 1, 1)`;
      track.appendChild(fill);
      card.appendChild(track);

      const ops = doc.createElement('div');
      ops.className = 'ag-cl-pain-ops';

      const voteBtn = doc.createElement('button');
      voteBtn.type = 'button';
      voteBtn.className = voted ? 'ag-cl-btn-res is-voted' : 'ag-cl-btn-res';
      voteBtn.setAttribute('data-pain-vote', pain.id);
      voteBtn.setAttribute('aria-pressed', voted ? 'true' : 'false');
      voteBtn.appendChild(createSvg(doc, 'flame', 11));
      const vSp = doc.createElement('span');
      vSp.textContent = `${tx('communityLounge.btnMeToo')} · ${count}`;
      voteBtn.appendChild(vSp);
      voteBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const nowVoted = togglePainVote(pain.id);
        if (nowVoted) spawnBurst(doc, win, voteBtn);
        showToastOn(surfaceEl, nowVoted ? tx('communityLounge.toastVoteAdded') : tx('communityLounge.toastVoteRemoved'));
      });
      ops.appendChild(voteBtn);

      if (!isCompact) {
        const ticketBtn = doc.createElement('button');
        ticketBtn.type = 'button';
        ticketBtn.className = 'ag-cl-mini-action';
        ticketBtn.setAttribute('data-pain-ticket', pain.id);
        ticketBtn.appendChild(createSvg(doc, 'ticket', 11));
        const tSp = doc.createElement('span');
        tSp.textContent = tx('communityLounge.btnToTicket');
        ticketBtn.appendChild(tSp);
        ticketBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          storeState.activeTicketPainId = storeState.activeTicketPainId === pain.id ? null : pain.id;
          rerenderActiveSurfaces();
          if (storeState.activeTicketPainId) {
            showToastOn(surfaceEl, tx('communityLounge.toastTicketReady'));
          }
        });
        ops.appendChild(ticketBtn);
      }

      // 严格采用纯 X Logo 矢量单图标按钮（26x24px，无白底长文字）
      ops.appendChild(makePureXIconButton());
      card.appendChild(ops);

      card.addEventListener('click', () => {
        storeState.selectedPainId = storeState.selectedPainId === pain.id ? null : pain.id;
        if (storeState.selectedPainId) storeState.channel = pain.channel;
        rerenderActiveSurfaces();
      });

      return card;
    }

    function buildStreamRow(surfaceEl, c, pains, isCompact = false) {
      const row = doc.createElement('div');
      row.className = c.isFresh ? 'ag-cl-msg-row is-fresh' : 'ag-cl-msg-row';
      row.setAttribute('data-msg-id', c.id);

      const main = doc.createElement('div');
      main.className = 'ag-cl-msg-main';
      main.appendChild(makeAvatar(c.author, !isCompact));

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
        authBadge.className = 'ag-cl-badge is-emerald';
        authBadge.textContent = tx('communityLounge.badgeAuthor');
        meta.appendChild(authBadge);
      }
      meta.appendChild(makeEnvBadge(c.env, c.isCli));
      meta.appendChild(makeChannelBadge(c.channel, true));

      if (c.status && !isCompact) {
        const sb = makeStatusBadge(c.status, c.painId, pains);
        if (sb) meta.appendChild(sb);
      }
      if (c.isFresh) {
        const fTag = doc.createElement('span');
        fTag.className = 'ag-cl-badge is-emerald';
        fTag.textContent = tx('communityLounge.badgeFresh');
        meta.appendChild(fTag);
      }
      const tm = doc.createElement('span');
      tm.className = 'ag-cl-msg-time';
      tm.textContent = formatRelativeTime(c.createdMs);
      meta.appendChild(tm);

      const bodyEl = doc.createElement('div');
      bodyEl.className = 'ag-cl-msg-body';
      bodyEl.textContent = c.body;

      content.appendChild(meta);
      content.appendChild(bodyEl);
      main.appendChild(content);

      const ops = doc.createElement('div');
      ops.className = 'ag-cl-msg-ops';

      const { voted, count } = getCommentVotes(c);
      const resBtn = doc.createElement('button');
      resBtn.type = 'button';
      resBtn.className = voted ? 'ag-cl-btn-res is-voted' : 'ag-cl-btn-res';
      resBtn.setAttribute('data-res-comment', c.id);
      resBtn.setAttribute('aria-pressed', voted ? 'true' : 'false');
      resBtn.appendChild(createSvg(doc, 'flame', 11));
      const rNum = doc.createElement('span');
      rNum.textContent = `${tx('communityLounge.btnMeToo')} · ${count}`;
      resBtn.appendChild(rNum);
      resBtn.addEventListener('click', () => {
        const nowVoted = toggleCommentVote(c.id, c.painId);
        if (nowVoted) spawnBurst(doc, win, resBtn);
      });
      ops.appendChild(resBtn);

      const repBtn = doc.createElement('button');
      repBtn.type = 'button';
      repBtn.className = 'ag-cl-btn is-ghost';
      repBtn.textContent = tx('communityLounge.btnReply');
      repBtn.addEventListener('click', () => focusReplyOn(surfaceEl, c.author, c.channel));
      ops.appendChild(repBtn);

      if (c.painId && !isCompact) {
        const tkBtn = doc.createElement('button');
        tkBtn.type = 'button';
        tkBtn.className = 'ag-cl-mini-action';
        tkBtn.title = tx('communityLounge.btnToTicket');
        tkBtn.setAttribute('aria-label', tx('communityLounge.btnToTicket'));
        tkBtn.appendChild(createSvg(doc, 'ticket', 11));
        tkBtn.addEventListener('click', () => {
          storeState.activeTicketPainId = storeState.activeTicketPainId === c.painId ? null : c.painId;
          rerenderActiveSurfaces();
          if (storeState.activeTicketPainId) showToastOn(surfaceEl, tx('communityLounge.toastTicketReady'));
        });
        ops.appendChild(tkBtn);
      }

      // 讨论项 X 联系按钮同样采用纯 X Logo 矢量单图标按钮
      ops.appendChild(makePureXIconButton());

      row.appendChild(main);
      row.appendChild(ops);
      return row;
    }

    function buildComposerForm(surfaceEl, isCompact = false) {
      const form = doc.createElement('form');
      form.className = 'ag-cl-composer';

      const select = doc.createElement('select');
      select.className = 'ag-cl-select';
      select.setAttribute('aria-label', tx('communityLounge.channelSelectAria'));
      CHANNELS.filter((c) => c.id !== 'all').forEach((ch) => {
        const opt = doc.createElement('option');
        opt.value = ch.id;
        opt.textContent = tx(isCompact ? ch.shortKey : ch.labelKey);
        if (ch.id === storeState.composerChannel) opt.selected = true;
        select.appendChild(opt);
      });
      select.addEventListener('change', () => {
        storeState.composerChannel = select.value;
      });
      form.appendChild(select);

      if (!isCompact) {
        form.appendChild(makeEnvBadge(localEnvLabel, false));
      }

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
      form.appendChild(input);

      const sendBtn = doc.createElement('button');
      sendBtn.type = 'submit';
      sendBtn.className = 'ag-cl-btn is-sm is-primary';
      sendBtn.setAttribute('data-action', 'submit-post');
      sendBtn.appendChild(createSvg(doc, 'send', 11));
      const sendTxt = doc.createElement('span');
      sendTxt.textContent = tx('communityLounge.composerSend');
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

      form.addEventListener('submit', (ev) => {
        ev.preventDefault();
        const res = postMessage({ body: input.value, channel: select.value });
        if (!res.ok) {
          showToastOn(surfaceEl, res.message);
          return;
        }
        showToastOn(surfaceEl, tx('communityLounge.toastPosted'));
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
      disposeSegs();
      pg.setAttribute('data-ag-theme', resolveLightTheme() ? 'light' : 'dark');
      if (storeState.paused) pg.setAttribute('data-cl-paused', 'true');
      else pg.removeAttribute('data-cl-paused');
      positionFullPage();

      const { allComments, visibleComments, pains, counts } = getFilteredData();
      const activeCh = CHANNEL_MAP[storeState.channel] || CHANNEL_MAP.all;

      // 1. 顶部栏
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
      const liveDot = doc.createElement('span');
      liveDot.className = 'ag-cl-live-dot';
      liveDot.setAttribute('aria-hidden', 'true');
      titleWrap.appendChild(liveDot);
      headLeft.appendChild(titleWrap);

      // 真机玩家认证徽标（悬停向下弹出，不遮挡顶栏）
      const vWrap = doc.createElement('div');
      vWrap.className = 'ag-cl-verified-wrap';
      const vPill = doc.createElement('span');
      vPill.className = 'ag-cl-verified-pill';
      vPill.setAttribute('tabindex', '0');
      vPill.appendChild(createSvg(doc, 'shield', 12));
      const vTxt = doc.createElement('span');
      vTxt.textContent = tx('communityLounge.verifiedBadge');
      vPill.appendChild(vTxt);

      const vTip = doc.createElement('div');
      vTip.className = 'ag-cl-verified-tip';
      const vStrong = doc.createElement('strong');
      vStrong.textContent = tx('communityLounge.verifiedTipTitle');
      const vDesc = doc.createElement('span');
      vDesc.textContent = tx('communityLounge.verifiedTipDesc');
      vTip.appendChild(vStrong);
      vTip.appendChild(vDesc);
      vWrap.appendChild(vPill);
      vWrap.appendChild(vTip);
      headLeft.appendChild(vWrap);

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
        const res = await syncGithub161();
        showToastOn(pg, res.message);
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
          storeState.selectedPainId = null;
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

      // 4. D 双栏区（左痛点反哺榜 + 右当前频道讨论流）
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
      lBadge.className = 'ag-cl-badge is-emerald';
      lBadge.textContent = tx('communityLounge.leftPaneBadge');
      lHead.appendChild(lTitle);
      lHead.appendChild(lBadge);
      dLeft.appendChild(lHead);

      // 5 大频道热度雷达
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
        const ratio = ch.id === 'all' ? 1 : Math.max(0.28, (counts[ch.id] || 0) / maxChCount);
        fill.style.transform = `scale3d(${ratio}, 1, 1)`;
        track.appendChild(fill);

        item.appendChild(top);
        item.appendChild(track);
        item.addEventListener('click', () => {
          storeState.channel = ch.id;
          storeState.selectedPainId = null;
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
      const sortedPains = [...pains].sort((a, b) => getPainVotes(b).count - getPainVotes(a).count);
      sortedPains.forEach((pain) => pList.appendChild(buildPainCard(pg, pain, pains, false)));
      dLeft.appendChild(pList);

      // 内联结构化插件需求单预览
      const ticketBox = doc.createElement('div');
      ticketBox.className = 'ag-cl-ticket-box';
      const ticketPain = pains.find((p) => p.id === storeState.activeTicketPainId);
      ticketBox.hidden = !ticketPain;
      if (ticketPain) {
        const { count, pct } = getPainVotes(ticketPain);
        const th = doc.createElement('div');
        th.className = 'ag-cl-ticket-head';
        const thLeft = doc.createElement('span');
        thLeft.style.display = 'inline-flex';
        thLeft.style.alignItems = 'center';
        thLeft.style.gap = '5px';
        thLeft.appendChild(createSvg(doc, 'ticket', 12));
        const thTitle = doc.createElement('span');
        thTitle.textContent = tx('communityLounge.ticketHeader', { count, pct });
        thLeft.appendChild(thTitle);

        const closeTk = doc.createElement('button');
        closeTk.type = 'button';
        closeTk.className = 'ag-cl-mini-action';
        closeTk.setAttribute('aria-label', tx('communityLounge.btnClose'));
        closeTk.appendChild(createSvg(doc, 'close', 10));
        closeTk.addEventListener('click', () => {
          storeState.activeTicketPainId = null;
          rerenderActiveSurfaces();
        });
        th.appendChild(thLeft);
        th.appendChild(closeTk);
        ticketBox.appendChild(th);

        const tm = doc.createElement('div');
        tm.className = 'ag-cl-ticket-meta';
        tm.textContent = `${ticketPain.title} · ${ticketPain.envHint} · ${ticketPain.summary}`;
        ticketBox.appendChild(tm);

        const to = doc.createElement('div');
        to.className = 'ag-cl-ticket-ops';

        const copyBtn = doc.createElement('button');
        copyBtn.type = 'button';
        copyBtn.className = 'ag-cl-btn is-sm is-primary';
        copyBtn.textContent = tx('communityLounge.ticketCopy');
        copyBtn.addEventListener('click', async () => {
          const md = buildTicketMarkdown(ticketPain);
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
          const q = `?title=${encodeURIComponent(`[Feature] ${ticketPain.title}`)}&body=${encodeURIComponent(buildTicketMarkdown(ticketPain))}`;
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
      rTitleTxt.textContent = tx(
        storeState.selectedPainId ? 'communityLounge.rightPanePainStream' : 'communityLounge.rightPaneStream',
        { channel: tx(activeCh.labelKey), count: visibleComments.length }
      );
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
      visibleComments.forEach((c) => stream.appendChild(buildStreamRow(pg, c, pains, false)));
      dRight.appendChild(stream);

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

    function bindFloatingDrag(headEl) {
      if (!headEl || !win || !doc) return;
      const onStart = (ev) => {
        if (ev.button !== undefined && ev.button !== 0) return;
        if (ev.target?.closest?.('button, input, select, a, .ag-cl-pulse-pill')) return;
        ev.preventDefault();
        const startX = ev.clientX;
        const startY = ev.clientY;
        const origLeft = viewState.cardLeft ?? 24;
        const origTop = viewState.cardTop ?? 24;
        headEl.classList.add('is-dragging');

        const onMove = (mv) => {
          viewState.cardLeft = origLeft + (mv.clientX - startX);
          viewState.cardTop = origTop + (mv.clientY - startY);
          applyFloatingCardGeom();
        };
        const onUp = () => {
          headEl.classList.remove('is-dragging');
          win.removeEventListener('pointermove', onMove, true);
          win.removeEventListener('pointerup', onUp, true);
          win.removeEventListener('pointercancel', onUp, true);
          win.removeEventListener('mousemove', onMove, true);
          win.removeEventListener('mouseup', onUp, true);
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
        ev.preventDefault();
        ev.stopPropagation();
        const startX = ev.clientX;
        const startY = ev.clientY;
        const origW = viewState.cardWidth;
        const origH = viewState.cardHeight;

        const onMove = (mv) => {
          viewState.cardWidth = origW + (mv.clientX - startX);
          viewState.cardHeight = origH + (mv.clientY - startY);
          applyFloatingCardGeom();
        };
        const onUp = () => {
          win.removeEventListener('pointermove', onMove, true);
          win.removeEventListener('pointerup', onUp, true);
          win.removeEventListener('pointercancel', onUp, true);
          win.removeEventListener('mousemove', onMove, true);
          win.removeEventListener('mouseup', onUp, true);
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
      disposeSegs();
      fc.setAttribute('data-ag-theme', resolveLightTheme() ? 'light' : 'dark');
      if (storeState.paused) fc.setAttribute('data-cl-paused', 'true');
      else fc.removeAttribute('data-cl-paused');
      applyFloatingCardGeom();

      const { allComments, visibleComments, pains, counts } = getFilteredData();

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
        unread.textContent = tx('communityLounge.floatingUnread', { count: storeState.unreadCount });
        lead.appendChild(unread);
      }
      head.appendChild(lead);

      if (viewState.floatingCollapsed) {
        // 方案 A 36px 单轨实时滚动脉冲条
        const vp = doc.createElement('div');
        vp.className = 'ag-cl-pulse-vp';
        vp.setAttribute('data-ag-pulse-strip', 'true');
        const track = doc.createElement('div');
        track.className = 'ag-cl-marquee-track';
        const source = (visibleComments.length ? visibleComments : allComments).slice(0, 8);
        track.style.setProperty('--ag-cl-dur', `${Math.max(28, source.length * 4.5)}s`);

        const makePill = (c, isClone) => {
          const pill = doc.createElement('div');
          pill.className = 'ag-cl-pulse-pill';
          if (isClone) pill.setAttribute('aria-hidden', 'true');
          pill.appendChild(makeAvatar(c.author));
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
        source.forEach((c) => track.appendChild(makePill(c, false)));
        source.forEach((c) => track.appendChild(makePill(c, true)));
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
        // 频道筛选磁吸滑块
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
            storeState.selectedPainId = null;
            if (nextCh !== 'all') storeState.composerChannel = nextCh;
            rerenderActiveSurfaces();
          },
          tx('communityLounge.navAria')
        ));
        chBar.appendChild(chScroll);
        body.appendChild(chBar);

        // GPU 弹幕舞台
        body.appendChild(buildDualLaneTicker(fc, visibleComments, allComments, true));

        // 高共鸣痛点快览（前 2 项）
        const painWrap = doc.createElement('div');
        painWrap.className = 'ag-cl-fc-pains';
        const topPains = [...pains].sort((a, b) => getPainVotes(b).count - getPainVotes(a).count).slice(0, 2);
        topPains.forEach((p) => painWrap.appendChild(buildPainCard(fc, p, pains, true)));
        body.appendChild(painWrap);

        // 实时讨论流
        const stream = doc.createElement('div');
        stream.className = 'ag-cl-stream';
        visibleComments.slice(0, 12).forEach((c) => stream.appendChild(buildStreamRow(fc, c, pains, true)));
        body.appendChild(stream);

        // 底部发帖输入栏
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
      syncFullpageActiveAttr();
      deps.onRouteChange?.({ route: 'community-lounge', active: true });
      return { active: true };
    }

    function closeFullPage(opts = {}) {
      if (!viewState.fullPageOpen) {
        if (pageEl) pageEl.hidden = true;
        if (sidebarBtnEl) {
          sidebarBtnEl.setAttribute('data-active', 'false');
          sidebarBtnEl.setAttribute('aria-current', 'false');
        }
        syncFullpageActiveAttr();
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
      syncFullpageActiveAttr();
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
      return { open: true, collapsed: viewState.floatingCollapsed };
    }

    function closeFloatingCard() {
      viewState.floatingOpen = false;
      if (floatingEl) floatingEl.hidden = true;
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
      if (disposed || !viewState.fullPageOpen) return;
      if (shouldCloseFullPageOnClick(ev?.target, ev)) {
        closeFullPage({ viaNativeNav: true });
      }
    };

    const onKeyDown = (ev) => {
      if (disposed || !viewState.fullPageOpen) return;
      if (ev?.key === 'Escape' && !ev?.isComposing) {
        closeFullPage({ viaNativeNav: false });
      }
    };

    const onSiblingOpenEvent = () => {
      if (disposed || !viewState.fullPageOpen) return;
      closeFullPage({ viaNativeNav: true });
    };

    const onWindowResize = () => {
      if (disposed) return;
      if (viewState.fullPageOpen) positionFullPage();
      if (viewState.floatingOpen) applyFloatingCardGeom();
    };

    let listenersBound = false;
    function ensureGlobalListeners() {
      if (listenersBound || !doc || !win) return;
      listenersBound = true;
      doc.addEventListener('click', onGlobalClickCapture, true);
      doc.addEventListener('keydown', onKeyDown);
      win.addEventListener('resize', onWindowResize);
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
          // 按钮仍在侧栏内连接完好时直接短路返回，严禁在微任务中重复触发 syncMount 造成微任务饥饿死循环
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
      disposeSegs();
      for (const tid of activeToastTimers) {
        try { clearTimeout(tid); } catch { }
      }
      activeToastTimers = [];
      try { closeFullPage({ viaNativeNav: true }); } catch { }
      try { closeFloatingCard(); } catch { }
      if (listenersBound && doc && win) {
        doc.removeEventListener('click', onGlobalClickCapture, true);
        doc.removeEventListener('keydown', onKeyDown);
        win.removeEventListener('resize', onWindowResize);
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
        unreadCount: storeState.unreadCount,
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
    sanitizePlainText,
    classifyChannel,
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
