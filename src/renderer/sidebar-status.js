(function (rootScope) {
  'use strict';

  const SIDEBAR_STATUS_I18N = {
    'zh-CN': {
      needsAttention: '待我处理',
      filterBannerPrefix: '已按状态筛选',
      filterCountSummary: '显示 {visible}/{total}',
      filterHiddenNote: '另有 {hidden} 条在折叠或未加载分组中',
      clearFilter: '清除',
      filterBarAria: '按会话状态筛选',
      statusBadgeTitle: '会话状态：{label}',
      recentLimitChip: '最近 {n} 条',
      recentLimitChipAria: '仅显示最近 {n} 条匹配会话'
    },
    'zh-TW': {
      needsAttention: '待我處理',
      filterBannerPrefix: '已依狀態篩選',
      filterCountSummary: '顯示 {visible}/{total}',
      filterHiddenNote: '另有 {hidden} 條在摺疊或未載入分組中',
      clearFilter: '清除',
      filterBarAria: '依工作階段狀態篩選',
      statusBadgeTitle: '工作階段狀態：{label}',
      recentLimitChip: '最近 {n} 條',
      recentLimitChipAria: '僅顯示最近 {n} 條符合的工作階段'
    },
    en: {
      needsAttention: 'Needs attention',
      filterBannerPrefix: 'Filtered by status',
      filterCountSummary: 'Showing {visible}/{total}',
      filterHiddenNote: '{hidden} more in collapsed or unloaded groups',
      clearFilter: 'Clear',
      filterBarAria: 'Filter conversations by status',
      statusBadgeTitle: 'Session status: {label}',
      recentLimitChip: 'Recent {n}',
      recentLimitChipAria: 'Show only the latest {n} matching sessions'
    }
  };

  const STYLE_ID = 'ag-sidebar-status-styles';
  const ROW_SELECTOR = '[data-testid="conversation-row-sidebar"]';
  const ICON_ATTR = 'data-ag-sidebar-status';
  const FILTER_ATTR = 'data-ag-sidebar-filter';
  const ROW_SIG_ATTR = 'data-ag-sb-st-sig';
  const ROW_SIG_DATA_KEY = 'agSbStSig';
  const STORAGE_KEY_DEFAULT = 'ag_session_status_map_v1';
  const MINIMIZED_SCREEN_COORD_THRESHOLD = -30000;

  function isWindowMinimizedOffscreen(winObj) {
    if (!winObj) return false;
    try {
      const sx = winObj.screenX;
      if (sx !== undefined && sx !== null && sx !== '') {
        const n = Number(sx);
        if (Number.isFinite(n) && n <= MINIMIZED_SCREEN_COORD_THRESHOLD) return true;
      }
      const sy = winObj.screenY;
      if (sy !== undefined && sy !== null && sy !== '') {
        const n = Number(sy);
        if (Number.isFinite(n) && n <= MINIMIZED_SCREEN_COORD_THRESHOLD) return true;
      }
    } catch { }
    return false;
  }

  function readNodeData(el, dataKey, attrName) {
    if (!el) return '';
    try {
      if (el.dataset && typeof el.dataset === 'object' && Object.prototype.hasOwnProperty.call(el.dataset, dataKey)) {
        return String(el.dataset[dataKey] || '');
      }
    } catch { }
    return String(el.getAttribute?.(attrName) || '');
  }

  function writeNodeData(el, dataKey, attrName, value) {
    if (!el) return;
    const strVal = String(value ?? '');
    try {
      if (el.dataset && typeof el.dataset === 'object') {
        el.dataset[dataKey] = strVal;
        if (typeof el.getAttribute === 'function' && el.getAttribute(attrName) !== strVal) {
          el.setAttribute?.(attrName, strVal);
        }
        return;
      }
    } catch { }
    try { el.setAttribute?.(attrName, strVal); } catch { }
  }

  function clearNodeData(el, dataKey, attrName) {
    if (!el) return;
    try {
      if (el.dataset && typeof el.dataset === 'object') {
        delete el.dataset[dataKey];
      }
    } catch { }
    try { el.removeAttribute?.(attrName); } catch { }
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

  const FILTER_STORAGE_KEY = 'ag_sidebar_status_filter_v1';
  const NEEDS_ATTENTION_STATUSES = Object.freeze(['in_review', 'blocked']);
  const DEFAULT_STATUS_ORDER = Object.freeze([
    'draft', 'todo', 'in_progress', 'in_review', 'completed', 'shipped', 'canceled', 'paused', 'blocked'
  ]);
  const VALID_AUTO_STATUS_REASONS = new Set([
    'running', 'awaiting_user_action', 'bg_completed_unread', 'completed', 'error_blocked', 'user_canceled', 'paused_resume'
  ]);
  const STATUS_TONE_TIER_MAP = Object.freeze({
    blocked: 'danger',
    in_review: 'warning',
    paused: 'warning',
    in_progress: 'active',
    completed: 'positive',
    shipped: 'positive',
    draft: 'neutral',
    todo: 'neutral',
    canceled: 'neutral'
  });
  const UUID_KEY_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  function resolveSidebarStatusTone(status) {
    if (!status) return 'none';
    return STATUS_TONE_TIER_MAP[status] || 'neutral';
  }

  function resolveSidebarAttentionTone(counts) {
    if (!counts || typeof counts !== 'object') return 'none';
    if ((counts.blocked || 0) > 0) return 'critical';
    if ((counts.in_review || 0) > 0) return 'review';
    return 'none';
  }

  function buildSidebarStatusSnapshotSig(spec = {}) {
    const counts = spec.counts || {};
    const order = Array.isArray(spec.order) && spec.order.length ? spec.order : DEFAULT_STATUS_ORDER;
    const countsCompact = order.map((st) => `${st}:${counts[st] || 0}:${resolveSidebarStatusTone(st)}`).join(',');
    const activeKey = Array.isArray(spec.activeStatuses)
      ? spec.activeStatuses.slice().sort().join(',')
      : String(spec.activeKey || '');
    const attentionTone = spec.attentionTone || resolveSidebarAttentionTone(counts);
    return [
      `cfg:${spec.iconEnabled ? 1 : 0}${spec.reserveEmptySpace ? 1 : 0}${spec.filterBarEnabled ? 1 : 0}`,
      `th:${spec.theme || 'dark'}`,
      `lg:${spec.lang || 'zh-CN'}`,
      `hd:${spec.pageHidden ? 1 : 0}`,
      `mt:${spec.motionAllowed ? 1 : 0}`,
      `tn:${attentionTone}`,
      `att:${Number(spec.needsAttention || 0)}`,
      `tot:${Number(spec.totalTagged || 0)}`,
      `cnt:${countsCompact}`,
      `act:${activeKey}`,
      `ov:${spec.useOverlay ? 1 : 0}`,
      `rt:${spec.activeRouteNorm || ''}`,
      `rl:${Number(spec.recentLimit || 5)}:${spec.recentTruncateActive ? 1 : 0}:${spec.recentSortBy || 'last_active'}`,
      `rw:${spec.rowsCompact || ''}`,
      `om:${spec.overlayCompact || ''}`
    ].join('|');
  }

  function clampRecentLimitSafe(raw) {
    if (raw === null || raw === undefined || raw === '') return 5;
    const n = Number(raw);
    if (!Number.isFinite(n)) return 5;
    return Math.max(1, Math.min(30, Math.round(n)));
  }

  function normalizeRecentSortBySafe(raw) {
    const s = String(raw || '').trim().toLowerCase();
    return (s === 'last_user_prompt' || s === 'last_active' || s === 'created_at' || s === 'status_priority')
      ? s
      : 'last_user_prompt';
  }

  function parseTimestampMs(raw) {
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

  const RELATIVE_TIME_NOW_RE = /^(?:now|just\s+now|刚刚|剛剛|刚才|剛才)$/i;
  const RELATIVE_TIME_UNIT_RE = /^(\d+)\s*(s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days|w|wk|wks|week|weeks|mo|mon|month|months|y|yr|yrs|year|years|秒|分|分钟|分鐘|小时|小時|天|周|週|月|年)$/i;

  function parseRelativeTimeToMs(text, nowMs = Date.now()) {
    const s = String(text || '').trim();
    if (!s || s.length > 24) return 0;
    if (RELATIVE_TIME_NOW_RE.test(s)) return nowMs;
    const m = RELATIVE_TIME_UNIT_RE.exec(s);
    if (!m) return 0;
    const qty = Number(m[1]);
    if (!Number.isFinite(qty) || qty < 0) return 0;
    const u = m[2].toLowerCase();
    let unitMs = 0;
    if (u === 's' || u.startsWith('sec') || u === '秒') unitMs = 1000;
    else if (u === 'm' || u.startsWith('min') || u === '分' || u === '分钟' || u === '分鐘') unitMs = 60 * 1000;
    else if (u === 'h' || u.startsWith('hr') || u.startsWith('hour') || u === '小时' || u === '小時') unitMs = 3600 * 1000;
    else if (u === 'd' || u.startsWith('day') || u === '天') unitMs = 86400 * 1000;
    else if (u === 'w' || u.startsWith('wk') || u.startsWith('week') || u === '周' || u === '週') unitMs = 7 * 86400 * 1000;
    else if (u === 'mo' || u.startsWith('mon') || u === '月') unitMs = 30 * 86400 * 1000;
    else if (u === 'y' || u.startsWith('yr') || u.startsWith('year') || u === '年') unitMs = 365 * 86400 * 1000;
    return unitMs > 0 ? Math.max(1, nowMs - qty * unitMs) : 0;
  }

  function normalizeWorkspaceKey(raw) {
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

  function extractWorkspaceUrisList(raw) {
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

  function extractRawSearchStringFromLocation(routerLoc, win) {
    if (routerLoc && typeof routerLoc.searchStr === 'string' && routerLoc.searchStr) {
      return routerLoc.searchStr;
    }
    if (routerLoc && typeof routerLoc.href === 'string') {
      const qIdx = routerLoc.href.indexOf('?');
      if (qIdx >= 0) {
        const tail = routerLoc.href.slice(qIdx);
        const hIdx = tail.indexOf('#');
        return hIdx >= 0 ? tail.slice(0, hIdx) : tail;
      }
    }
    if (routerLoc && routerLoc.search && typeof routerLoc.search === 'object') {
      try {
        const params = new URLSearchParams();
        for (const [k, v] of Object.entries(routerLoc.search)) {
          if (v === undefined || v === null) continue;
          params.set(k, typeof v === 'string' ? unwrapRouteSearchParam(v) : String(v));
        }
        const qs = params.toString();
        return qs ? `?${qs}` : '';
      } catch { }
    }
    if (typeof win?.location?.search === 'string' && win.location.search) {
      return win.location.search;
    }
    if (typeof win?.location?.href === 'string') {
      const qIdx = win.location.href.indexOf('?');
      if (qIdx >= 0) {
        const tail = win.location.href.slice(qIdx);
        const hIdx = tail.indexOf('#');
        return hIdx >= 0 ? tail.slice(0, hIdx) : tail;
      }
    }
    return '';
  }

  const SHORTCUT_BADGE_SELECTOR = '[data-testid="sidebar-row-shortcut-badge"], .agy-row-shortcut-badge, .agy-shortcut-keycap';
  const SHORTCUT_BADGE_TEXT_RE = /^(?:(?:ctrl|cmd|meta|alt|opt|option|shift|win|super|mod|⌘|⌃|⌥|⇧|⊞)\s*[+-]?\s*)*(?:[0-9]|f(?:1[0-2]|[1-9])|[a-z]|esc|escape|tab|enter|return|space|del|delete|backspace|ins|insert|home|end|pgup|pgdn|up|down|left|right|[↑↓←→↩⌫⇥⎋+\-=/\\[\].,;`'])$/i;
  const SHORTCUT_HEAL_STATE_KEY = '__AG_SHORTCUT_HEAL_STATE__';
  const SHORTCUT_HEAL_SCAN_DEDUP_MS = 32;
  const SHORTCUT_HEAL_COOLDOWN_MS = 220;

  function isPlaceholderSessionToken(rawId) {
    const token = String(rawId || '').trim().toLowerCase();
    return !token || token === '_new';
  }

  function findFocusedConversationPaneIndex(doc, panes) {
    if (!doc || !Array.isArray(panes) || panes.length <= 1) return -1;
    let views = [];
    try {
      if (typeof doc.querySelectorAll === 'function') {
        views = Array.from(doc.querySelectorAll('[data-testid="conversation-view"]') || []);
      } else if (typeof doc.querySelector === 'function') {
        const one = doc.querySelector('[data-testid="conversation-view"]');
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

  function resolveSidebarShortcutScopeRoot(doc, scopeRoot = null) {
    if (scopeRoot && scopeRoot.isConnected !== false && typeof scopeRoot.querySelectorAll === 'function') {
      return scopeRoot;
    }
    if (!doc || typeof doc.querySelector !== 'function') return doc;
    try {
      const listEl = doc.querySelector('[data-testid="conversation-list-sidebar"]') || null;
      if (listEl && listEl.isConnected !== false) {
        const outer = typeof listEl.closest === 'function'
          ? listEl.closest('[data-testid="left-sidebar"], aside, [role="navigation"]')
          : null;
        if (outer && outer.isConnected !== false && outer !== doc.body && outer !== doc.documentElement) {
          return outer;
        }
        return listEl;
      }
      const leftEl = doc.querySelector('[data-testid="left-sidebar"]') || null;
      if (leftEl && leftEl.isConnected !== false) return leftEl;
    } catch { }
    return doc;
  }

  function isShortcutBadgeCandidateEl(el) {
    if (!el || el.hidden === true || el.isConnected === false) return false;
    if (el.getAttribute?.('aria-hidden') === 'true') return false;
    if (el.style?.display === 'none' || el.style?.visibility === 'hidden' || el.style?.opacity === '0') return false;
    if (el.offsetParent === null && el.style?.position !== 'fixed') return false;
    const rawText = String(el.textContent || '').trim();
    if (rawText.length > 24) return false;
    if (rawText.length > 0) return SHORTCUT_BADGE_TEXT_RE.test(rawText);
    return el.getAttribute?.('data-testid') === 'sidebar-row-shortcut-badge';
  }

  function getSharedShortcutHealState(win, doc) {
    const host = (win && typeof win === 'object') ? win : ((doc && typeof doc === 'object') ? doc : null);
    if (!host) return null;
    try {
      let state = host[SHORTCUT_HEAL_STATE_KEY];
      if (!state || typeof state !== 'object') {
        state = { lastEvent: null, lastEventType: '', lastScanAt: 0, lastHealAt: 0 };
        host[SHORTCUT_HEAL_STATE_KEY] = state;
      }
      return state;
    } catch {
      return null;
    }
  }

  function parseSplitPaneRouteIds(pathname) {
    const m = String(pathname || '').match(/\/c\/([^/?#]+)/i);
    if (!m || !m[1]) return [];
    const rawSeg = m[1];
    let rawParts;
    if (rawSeg.includes('+')) {
      rawParts = rawSeg.split('+').map((part) => {
        try { return decodeURIComponent(part).trim(); } catch { return String(part || '').trim(); }
      });
    } else {
      let decoded = rawSeg;
      try { decoded = decodeURIComponent(rawSeg); } catch { }
      rawParts = decoded.includes('+')
        ? decoded.split('+').map((part) => part.trim())
        : [decoded.trim()];
    }
    return rawParts.filter(Boolean);
  }

  function resolveSplitPaneNavigationTarget(win, sessionId, extraRouter = null, doc = null) {
    const sid = String(sessionId || '').trim();
    const normSid = normalizeSessionIdKey(sid);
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
      const routerLoc = readLiveRouterLocation(win, extraRouter);
      const pathname = String(
        (routerLoc && typeof routerLoc.pathname === 'string' && routerLoc.pathname)
          ? routerLoc.pathname
          : (win?.location?.pathname || '')
      );
      const panes = parseSplitPaneRouteIds(pathname);
      if (panes.length <= 1) return fallbackSingle;

      const focusedRaw = extractFocusedSessionFromSearch(routerLoc?.search)
        || extractFocusedSessionFromSearch(routerLoc?.searchStr)
        || extractFocusedSessionFromSearch(routerLoc?.href)
        || extractFocusedSessionFromSearch(win?.location?.search)
        || extractFocusedSessionFromSearch(win?.location?.href);
      let decodedFocused = focusedRaw;
      if (decodedFocused) {
        try { decodedFocused = decodeURIComponent(decodedFocused); } catch { }
      }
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
          const domDoc = doc || win?.document || null;
          replaceIdx = findFocusedConversationPaneIndex(domDoc, panes);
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
      const rawSearchStr = extractRawSearchStringFromLocation(routerLoc, win);
      const cleanQs = rawSearchStr.startsWith('?') ? rawSearchStr.slice(1) : rawSearchStr;
      const params = new URLSearchParams(cleanQs);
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

  function navigateToConversation(doc, win, sessionId, hostCtx = null) {
    const sid = String(sessionId || '').trim();
    const normSid = normalizeSessionIdKey(sid);
    if (!sid || isPlaceholderSessionToken(sid)) return false;
    let router = null;
    try {
      router = hostCtx?.router
        || extractHostSidebarContext(doc)?.router
        || (win?.__TSR_ROUTER__ && typeof win.__TSR_ROUTER__.navigate === 'function' ? win.__TSR_ROUTER__ : null);
    } catch { }
    const navTarget = resolveSplitPaneNavigationTarget(win, sid, router, doc);
    if (!navTarget.inSplit) {
      try {
        const sidebarList = doc?.querySelector?.('[data-testid="conversation-list-sidebar"]');
        if (sidebarList && typeof sidebarList.querySelectorAll === 'function') {
          const domRows = Array.from(sidebarList.querySelectorAll(ROW_SELECTOR) || []);
          const matchedRow = domRows.find((r) => normalizeSessionIdKey(extractRowSessionId(r)) === normSid);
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
          const curPath = String(win.location?.pathname || '');
          const curSearch = String(win.location?.search || '');
          const curFull = `${curPath}${curSearch}`;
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

  const FORBIDDEN_SESSION_ID_KEYS = new Set(['__proto__', 'constructor', 'prototype', 'tostring', 'valueof']);

  function normalizeSessionIdKey(rawId) {
    const sid = String(rawId || '').trim();
    if (!sid || sid.length > 160) return '';
    if (/[\u0000-\u001f\u007f]/.test(sid)) return '';
    if (FORBIDDEN_SESSION_ID_KEYS.has(sid.toLowerCase())) return '';
    return UUID_KEY_RE.test(sid) ? sid.toLowerCase() : sid;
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

  function unwrapRouteSearchParam(raw) {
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
  }

  function readLiveRouterLocation(win, extraRouter = null) {
    try {
      const routers = [];
      if (extraRouter && typeof extraRouter === 'object') routers.push(extraRouter);
      if (win?.__TSR_ROUTER__ && typeof win.__TSR_ROUTER__ === 'object' && win.__TSR_ROUTER__ !== extraRouter) {
        routers.push(win.__TSR_ROUTER__);
      }
      for (const router of routers) {
        const st = (router.state && typeof router.state === 'object') ? router.state : null;
        const candidates = [
          router.pendingBuiltLocation,
          st?.pendingBuiltLocation,
          st?.pendingLocation,
          st?.location,
          st?.resolvedLocation
        ];
        for (const loc of candidates) {
          if (loc && typeof loc === 'object') return loc;
        }
      }
      return null;
    } catch {
      return null;
    }
  }

  function extractFocusedSessionFromSearch(searchSource) {
    if (searchSource == null) return '';
    if (typeof searchSource === 'string') {
      const str = searchSource.trim();
      if (!str) return '';
      const qIdx = str.indexOf('?');
      const rawQs = qIdx >= 0 ? str.slice(qIdx + 1) : str;
      const hashIdx = rawQs.indexOf('#');
      const cleanQs = hashIdx >= 0 ? rawQs.slice(0, hashIdx) : rawQs;
      if (!cleanQs) return '';
      try {
        const params = new URLSearchParams(cleanQs);
        return unwrapRouteSearchParam(params.get('focused'));
      } catch {
        return '';
      }
    }
    if (typeof searchSource === 'object') {
      return unwrapRouteSearchParam(searchSource.focused);
    }
    return '';
  }

  function resolveActiveRouteSessionId(win, doc = null) {
    try {
      const routerLoc = readLiveRouterLocation(win);
      const focusedRaw = extractFocusedSessionFromSearch(routerLoc?.search)
        || extractFocusedSessionFromSearch(routerLoc?.searchStr)
        || extractFocusedSessionFromSearch(routerLoc?.href)
        || extractFocusedSessionFromSearch(win?.location?.search)
        || extractFocusedSessionFromSearch(win?.location?.href);
      if (focusedRaw) {
        let decodedFocused = focusedRaw;
        try { decodedFocused = decodeURIComponent(focusedRaw); } catch { }
        if (isPlaceholderSessionToken(decodedFocused)) return '';
        return normalizeSessionIdKey(decodedFocused);
      }
      const pathname = String(
        (routerLoc && typeof routerLoc.pathname === 'string' && routerLoc.pathname)
          ? routerLoc.pathname
          : (win?.location?.pathname || '')
      );
      const panes = parseSplitPaneRouteIds(pathname);
      if (panes.length === 0) return '';
      if (panes.length === 1) {
        return isPlaceholderSessionToken(panes[0]) ? '' : normalizeSessionIdKey(panes[0]);
      }
      const domDoc = doc || win?.document || null;
      const focusedPaneIdx = findFocusedConversationPaneIndex(domDoc, panes);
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

  function getSidebarStatusCopy(lang) {
    const norm = String(lang || 'zh-CN');
    if (typeof __AG_LOCALIZE_DICT__ === 'function') {
      return __AG_LOCALIZE_DICT__(norm, SIDEBAR_STATUS_I18N, 'sidebarStatus');
    }
    return SIDEBAR_STATUS_I18N[norm] || SIDEBAR_STATUS_I18N.en;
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

  function getStatusOrder() {
    return (typeof AGStatusPill !== 'undefined' && Array.isArray(AGStatusPill.STATUS_ORDER))
      ? AGStatusPill.STATUS_ORDER
      : DEFAULT_STATUS_ORDER;
  }

  function getStatusLabelSafe(status, lang) {
    if (typeof AGStatusPill !== 'undefined' && typeof AGStatusPill.getStatusLabel === 'function') {
      return AGStatusPill.getStatusLabel(status, lang);
    }
    return String(status || '');
  }

  function buildSvgSafe(size) {
    if (typeof AGStatusPill !== 'undefined' && typeof AGStatusPill.buildFaceSvgInner === 'function') {
      return AGStatusPill.buildFaceSvgInner(size);
    }
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8" fill="currentColor"/></svg>`;
  }

  function getStorageKey() {
    return (typeof AGStatusPill !== 'undefined' && AGStatusPill.STATUS_STORAGE_KEY)
      ? AGStatusPill.STATUS_STORAGE_KEY
      : STORAGE_KEY_DEFAULT;
  }

  function readStatusMapFromStorage(storage) {
    try {
      const store = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
      if (!store) return {};
      const raw = store.getItem(getStorageKey());
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : {};
    } catch {
      return {};
    }
  }

  function writeStatusMapToStorage(mapObj, storage) {
    try {
      const store = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
      if (!store || !mapObj || typeof mapObj !== 'object') return;
      const validSet = new Set(getStatusOrder());
      const deduped = new Map();
      for (const [k, v] of Object.entries(mapObj)) {
        const normKey = normalizeSessionIdKey(k);
        if (!normKey || !v) continue;
        const st = typeof v === 'string' ? v.trim() : String(v.status || '').trim();
        if (!st || !validSet.has(st)) continue;
        const updatedAt = (typeof v === 'object' && Number.isFinite(Number(v.updatedAt))) ? Math.round(Number(v.updatedAt)) : 0;
        const rawSrc = (typeof v === 'object' && typeof v.source === 'string') ? v.source.trim().toLowerCase() : '';
        const source = (rawSrc === 'auto' || rawSrc === 'manual') ? rawSrc : '';
        const rawReason = (source === 'auto' && typeof v === 'object' && typeof v.reason === 'string') ? v.reason.trim().toLowerCase() : '';
        const reason = VALID_AUTO_STATUS_REASONS.has(rawReason) ? rawReason : '';
        const rec = source
          ? (reason ? { status: st, updatedAt, source, reason } : { status: st, updatedAt, source })
          : { status: st, updatedAt };
        const prev = deduped.get(normKey);
        const prevTs = prev ? Number(prev.updatedAt || 0) : -1;
        if (
          !prev
          || updatedAt > prevTs
          || (updatedAt === prevTs && source === 'manual' && prev.source !== 'manual')
        ) {
          deduped.set(normKey, rec);
        }
      }
      const entries = Array.from(deduped.entries());
      if (entries.length > 1000) {
        entries.sort((a, b) => Number(a[1]?.updatedAt || 0) - Number(b[1]?.updatedAt || 0));
      }
      store.setItem(getStorageKey(), JSON.stringify(Object.fromEntries(entries.slice(-1000))));
    } catch { }
  }

  function getExplicitStatusEntryFromMap(statusMap, sessionId) {
    const rawSid = String(sessionId || '').trim();
    const normSid = normalizeSessionIdKey(rawSid);
    if (!normSid || !statusMap || typeof statusMap !== 'object') return null;
    let rec = Object.prototype.hasOwnProperty.call(statusMap, normSid)
      ? statusMap[normSid]
      : (Object.prototype.hasOwnProperty.call(statusMap, rawSid) ? statusMap[rawSid] : null);
    if (!rec) {
      let bestTs = -1;
      for (const [k, v] of Object.entries(statusMap)) {
        if (normalizeSessionIdKey(k) !== normSid || !v) continue;
        const ts = (typeof v === 'object' && Number.isFinite(Number(v.updatedAt))) ? Number(v.updatedAt) : 0;
        if (!rec || ts >= bestTs) {
          rec = v;
          bestTs = ts;
        }
      }
    }
    if (!rec) return null;
    const raw = typeof rec === 'string' ? rec : rec.status;
    if (!getStatusOrder().includes(raw)) return null;
    const updatedAt = (typeof rec === 'object' && Number.isFinite(Number(rec.updatedAt))) ? Number(rec.updatedAt) : 0;
    const source = (typeof rec === 'object' && (rec.source === 'auto' || rec.source === 'manual')) ? rec.source : '';
    const rawReason = (source === 'auto' && typeof rec === 'object' && typeof rec.reason === 'string') ? rec.reason.trim().toLowerCase() : '';
    const reason = VALID_AUTO_STATUS_REASONS.has(rawReason) ? rawReason : '';
    return reason ? { status: raw, updatedAt, source, reason } : { status: raw, updatedAt, source };
  }

  function getExplicitStatusFromMap(statusMap, sessionId) {
    const entry = getExplicitStatusEntryFromMap(statusMap, sessionId);
    return entry ? entry.status : null;
  }

  function computeStatusCounts(statusMap, options = {}) {
    const order = getStatusOrder();
    const counts = {};
    for (const st of order) counts[st] = 0;

    const archivedSet = new Set(
      Array.isArray(options.archivedSessionIds)
        ? options.archivedSessionIds.map((x) => String(x || '').trim().toLowerCase()).filter(Boolean)
        : []
    );
    const knownUnarchived = Array.isArray(options.knownUnarchivedIds) && options.knownUnarchivedIds.length > 0
      ? new Set(options.knownUnarchivedIds.map((x) => String(x || '').trim()).filter(Boolean))
      : null;

    let totalTagged = 0;
    const seen = new Set();

    const registerSid = (sid) => {
      const cleanSid = String(sid || '').trim();
      const lowerSid = cleanSid.toLowerCase();
      if (!cleanSid || seen.has(lowerSid) || archivedSet.has(lowerSid)) return;
      seen.add(lowerSid);
      const st = getExplicitStatusFromMap(statusMap, cleanSid);
      if (st && Object.prototype.hasOwnProperty.call(counts, st)) {
        counts[st] += 1;
        totalTagged += 1;
      }
    };

    const hasKnownHostSource = options.hasHostSource === true || knownUnarchived !== null;

    if (knownUnarchived) {
      for (const sid of knownUnarchived) registerSid(sid);
    }
    if (Array.isArray(options.domSessionIds)) {
      for (const sid of options.domSessionIds) registerSid(sid);
    }
    if (!hasKnownHostSource && statusMap && typeof statusMap === 'object') {
      for (const sid of Object.keys(statusMap)) {
        registerSid(sid);
      }
    }

    const needsAttention = (counts.in_review || 0) + (counts.blocked || 0);
    return { counts, totalTagged, needsAttention };
  }

  function extractRowSessionId(row) {
    if (!row) return '';
    const direct = String(row.getAttribute?.('data-cascade-id') || '').trim();
    if (direct) return isPlaceholderSessionToken(direct) ? '' : direct;
    const link = row.querySelector?.('a[href*="/c/"]');
    const href = String(link?.getAttribute?.('href') || '');
    const m = href.match(/\/c\/([a-zA-Z0-9_-]+)/);
    return (m && !isPlaceholderSessionToken(m[1])) ? m[1] : '';
  }

  const HOST_SIDEBAR_CTX_CACHE_TTL_MS = 16;
  const hostSidebarContextCache = new WeakMap();
  const hostSidebarContextStats = { hits: 0, misses: 0, invalidations: 0 };

  function invalidateHostSidebarContextCache(doc) {
    if (doc && typeof doc === 'object') {
      if (hostSidebarContextCache.delete(doc)) {
        hostSidebarContextStats.invalidations += 1;
      }
    }
  }

  function getHostSidebarContextCacheStats() {
    return { ...hostSidebarContextStats };
  }

  function extractHostSidebarContext(doc, opts = null) {
    try {
      if (!doc || typeof doc !== 'object') return null;
      const sb = doc.querySelector?.('[data-testid="conversation-list-sidebar"]');
      if (!sb) {
        hostSidebarContextCache.delete(doc);
        return null;
      }
      const fiberKey = Object.keys(sb).find((k) => k.startsWith('__reactFiber') || k.startsWith('__reactInternalInstance'));
      if (!fiberKey || !sb[fiberKey]) {
        hostSidebarContextCache.delete(doc);
        return null;
      }

      const fiberNode = sb[fiberKey];
      const domRows = Array.from(sb.querySelectorAll?.(ROW_SELECTOR) || []);
      const rowCount = domRows.length;
      const firstRow = rowCount > 0 ? domRows[0] : null;
      const lastRow = rowCount > 0 ? domRows[rowCount - 1] : null;
      const nowMs = Date.now();
      const forceRefresh = Boolean(opts && opts.forceRefresh === true);

      if (!forceRefresh) {
        const cached = hostSidebarContextCache.get(doc);
        if (
          cached
          && cached.sb === sb
          && sb.isConnected !== false
          && cached.fiberKey === fiberKey
          && cached.fiberRef === fiberNode
          && cached.fiberPropsRef === fiberNode.memoizedProps
          && cached.rowCount === rowCount
          && cached.firstRow === firstRow
          && cached.lastRow === lastRow
        ) {
          const elapsed = nowMs - cached.cachedAt;
          if (elapsed >= 0 && elapsed <= HOST_SIDEBAR_CTX_CACHE_TTL_MS) {
            let storeStateMatch = true;
            if (cached.reduxStore && typeof cached.reduxStore.getState === 'function') {
              try {
                const curState = cached.reduxStore.getState();
                const curSummaries = curState?.trajectorySummaries?.summaries || null;
                storeStateMatch = curState === cached.storeStateRef && curSummaries === cached.summariesRef;
              } catch {
                storeStateMatch = false;
              }
            }
            if (storeStateMatch) {
              hostSidebarContextStats.hits += 1;
              return cached.result;
            }
          }
        }
      }

      hostSidebarContextStats.misses += 1;

      let groups = null;
      let flatItems = null;
      let reduxStore = null;
      let router = null;
      let cachedStoreStateRef = null;
      let cachedSummariesRef = null;
      const inspectProvider = (node) => {
        if (!node || typeof node !== 'object') return;
        const ctxVal = node.memoizedProps?.value;
        if (!reduxStore) {
          const storeCand = ctxVal?.store || (typeof ctxVal?.getState === 'function' ? ctxVal : null) || node.memoizedProps?.store || null;
          if (storeCand && typeof storeCand.getState === 'function') {
            try {
              const stObj = storeCand.getState();
              if (stObj && stObj.trajectorySummaries && typeof stObj.trajectorySummaries === 'object') {
                reduxStore = storeCand;
              }
            } catch { }
          }
        }
        if (!router && ctxVal && typeof ctxVal.navigate === 'function' && typeof ctxVal.buildLocation === 'function') {
          router = ctxVal;
        }
      };

      let f = fiberNode;
      for (let d = 0; d < 512 && f; d += 1, f = f.return) {
        const p = f.memoizedProps;
        if (!flatItems && p && Array.isArray(p.items) && p.items.length > 0 && p.items[0] && typeof p.items[0] === 'object' && 'type' in p.items[0]) {
          flatItems = p.items;
        }
        if (d < 48 && !groups) {
          let st = f.memoizedState;
          for (let h = 0; h < 30 && st; h += 1, st = st.next) {
            const v = st.memoizedState;
            if (Array.isArray(v) && v.length > 0 && v[0] && typeof v[0] === 'object' && Array.isArray(v[0].conversationIds)) {
              groups = v;
              break;
            }
          }
        }
        inspectProvider(f);
        if (groups && flatItems && reduxStore && router) break;
      }

      if (!reduxStore || !router) {
        const rootEl = doc.getElementById?.('root') || doc.body;
        if (rootEl) {
          const containerKey = Object.keys(rootEl).find((k) => k.startsWith('__reactContainer'));
          const rootFiber = containerKey ? rootEl[containerKey] : null;
          if (rootFiber) {
            const queue = [rootFiber];
            let visited = 0;
            while (queue.length > 0 && visited < 160 && (!reduxStore || !router)) {
              const node = queue.shift();
              visited += 1;
              inspectProvider(node);
              if (node.child) queue.push(node.child);
              if (node.sibling) queue.push(node.sibling);
            }
          }
        }
      }

      if (!groups && !flatItems && !reduxStore) {
        hostSidebarContextCache.delete(doc);
        return null;
      }

      const unarchivedMap = new Map();
      const projectGroups = [];
      const groupLabelById = new Map();
      const titleById = new Map();
      const archivedByStore = new Set();
      const summaryUnarchivedIds = [];
      const metaById = new Map();
      const pinnedSet = new Set();
      let activeWorkspace = null;
      let orderCounter = 0;

      const ensureMeta = (rawId) => {
        const clean = String(rawId || '').trim();
        const norm = normalizeSessionIdKey(clean);
        if (!norm) return null;
        let rec = metaById.get(norm);
        if (!rec) {
          rec = {
            id: clean,
            normId: norm,
            title: '',
            groupLabel: '',
            groupId: '',
            workspaceUri: '',
            workspaceUris: [],
            lastActiveMs: 0,
            lastUserPromptMs: 0,
            createdAtMs: 0,
            pinned: false,
            isSubagent: false,
            orderIndex: orderCounter++
          };
          metaById.set(norm, rec);
        } else if (!rec.id && clean) {
          rec.id = clean;
        }
        return rec;
      };

      const isPinnedGroupLike = (g) => {
        if (!g || typeof g !== 'object') return false;
        const kind = String(g.kind || '').trim().toLowerCase();
        const gid = String(g.id || '').trim().toLowerCase();
        return kind === 'pinned' || gid === 'pinned' || gid === 'pinned-conversations';
      };

      if (reduxStore) {
        try {
          const storeState = reduxStore.getState();
          cachedStoreStateRef = storeState;
          const summaries = storeState?.trajectorySummaries?.summaries;
          cachedSummariesRef = summaries || null;
          if (summaries && typeof summaries === 'object') {
            for (const [rawId, info] of Object.entries(summaries)) {
              const normId = normalizeSessionIdKey(rawId);
              if (!normId || !info) continue;
              if (info.annotations?.archived === true || info.archived === true || info.isArchived === true) {
                archivedByStore.add(normId);
                continue;
              }
              const isSubagent = Boolean(
                info.parentConversationId
                || info.parent_conversation_id
                || Number(info.nestingDepth ?? info.nesting_depth ?? 0) > 0
              );
              if (!isSubagent) {
                summaryUnarchivedIds.push(String(rawId).trim());
              }
              const annTitle = String(info.annotations?.title || '').trim();
              const sumTitle = String(info.summary || '').trim();
              const bestTitle = annTitle || sumTitle;
              if (bestTitle) titleById.set(normId, bestTitle);
              const rec = ensureMeta(rawId);
              if (rec) {
                if (isSubagent) rec.isSubagent = true;
                if (bestTitle && !rec.title) rec.title = bestTitle;
                const lastActive = parseTimestampMs(
                  info.lastModifiedTime
                  ?? info.lastActivityTime
                  ?? info.updatedAt
                  ?? info.lastActiveAt
                  ?? info.annotations?.lastModifiedTime
                  ?? info.annotations?.updatedAt
                );
                const lastUserPrompt = parseTimestampMs(
                  info.lastUserInputTime
                  ?? info.last_user_input_time
                  ?? info.lastUserPromptTime
                  ?? info.lastUserPromptAt
                  ?? info.lastUserMessageTime
                  ?? info.lastUserInputAt
                  ?? info.annotations?.lastUserInputTime
                  ?? info.annotations?.last_user_input_time
                );
                const created = parseTimestampMs(
                  info.createdTime
                  ?? info.creationTime
                  ?? info.createdAt
                  ?? info.startTime
                  ?? info.annotations?.createdTime
                  ?? info.annotations?.createdAt
                );
                if (lastActive > rec.lastActiveMs) rec.lastActiveMs = lastActive;
                if (lastUserPrompt > rec.lastUserPromptMs) rec.lastUserPromptMs = lastUserPrompt;
                if (created > 0 && (rec.createdAtMs === 0 || created < rec.createdAtMs)) rec.createdAtMs = created;
                if (info.annotations?.pinned === true || info.pinned === true) {
                  rec.pinned = true;
                  pinnedSet.add(normId);
                }
                const wsList = extractWorkspaceUrisList([
                  info.workspaces,
                  info.workspaceUris,
                  info.workspace_uris,
                  info.workspaceUri,
                  info.workspacePath,
                  info.projectPath,
                  info.cwd
                ]);
                if (wsList.length > 0) {
                  rec.workspaceUris = extractWorkspaceUrisList([...(rec.workspaceUris || []), ...wsList]);
                  if (!rec.workspaceUri) rec.workspaceUri = rec.workspaceUris[0] || '';
                }
              }
            }
          }
          const storeWsUri = String(
            storeState?.workspace?.activeWorkspaceUri
            || storeState?.workspace?.currentWorkspaceUri
            || storeState?.workspaces?.activeWorkspaceUri
            || storeState?.activeWorkspace?.uri
            || storeState?.activeWorkspace?.path
            || ''
          ).trim();
          const storeWsLabel = String(
            storeState?.workspace?.activeWorkspaceName
            || storeState?.activeWorkspace?.name
            || storeState?.activeWorkspace?.label
            || ''
          ).trim();
          if (storeWsUri || storeWsLabel) {
            activeWorkspace = { uri: storeWsUri, label: storeWsLabel, groupId: '' };
          }
        } catch { }
      }

      const addUnarchivedId = (rawId, groupLabel = '', groupMeta = null) => {
        const clean = String(rawId || '').trim();
        const norm = normalizeSessionIdKey(clean);
        if (!norm || archivedByStore.has(norm)) return;
        if (!unarchivedMap.has(norm)) unarchivedMap.set(norm, clean);
        const rec = ensureMeta(clean);
        if (rec) rec.isSubagent = false;
        const isPinGrp = Boolean(groupMeta && groupMeta.isPinnedGroup);
        if (isPinGrp && rec) {
          rec.pinned = true;
          pinnedSet.add(norm);
        }
        if (groupLabel) {
          if (!groupLabelById.has(norm) || (!isPinGrp && groupMeta?.preferProjectLabel)) {
            groupLabelById.set(norm, groupLabel);
          }
          if (rec && (!rec.groupLabel || !isPinGrp)) {
            rec.groupLabel = groupLabel;
          }
        }
        if (rec && groupMeta) {
          if (groupMeta.id && (!rec.groupId || !isPinGrp)) rec.groupId = groupMeta.id;
          if (groupMeta.workspaceUri) {
            rec.workspaceUris = extractWorkspaceUrisList([...(rec.workspaceUris || []), groupMeta.workspaceUri]);
            if (!rec.workspaceUri) rec.workspaceUri = rec.workspaceUris[0] || groupMeta.workspaceUri;
          }
        }
      };

      if (Array.isArray(groups)) {
        for (const g of groups) {
          if (!g || !Array.isArray(g.conversationIds)) continue;
          const label = String(g.label || '').trim();
          const gid = String(g.id || '').trim();
          const gKind = String(g.kind || '').trim();
          const gWsUri = String(g.workspaceUri || g.workspacePath || g.uri || '').trim();
          const pinGrp = isPinnedGroupLike(g);
          const ids = g.conversationIds.map((x) => String(x || '').trim()).filter(Boolean);
          for (const id of ids) {
            addUnarchivedId(id, label, {
              id: gid,
              workspaceUri: gWsUri,
              isPinnedGroup: pinGrp,
              preferProjectLabel: !pinGrp
            });
          }
          projectGroups.push({
            id: gid,
            label,
            kind: gKind,
            workspaceUri: gWsUri,
            conversationIds: ids
          });
        }
      }
      if (Array.isArray(flatItems)) {
        const folderLabelMap = new Map();
        const folderPinnedSet = new Set();
        const folderWsMap = new Map();
        for (const it of flatItems) {
          if (it && it.type === 'header' && it.id) {
            const fid = String(it.id).startsWith('header-') ? String(it.id).slice(7) : String(it.id);
            const lbl = String(it.label || it.title || '').trim();
            if (fid && lbl) folderLabelMap.set(fid, lbl);
            if (fid && (String(it.kind || '').toLowerCase() === 'pinned' || fid.toLowerCase() === 'pinned')) {
              folderPinnedSet.add(fid);
            }
            const fws = String(it.workspaceUri || it.workspacePath || '').trim();
            if (fid && fws) folderWsMap.set(fid, fws);
          }
        }
        for (const it of flatItems) {
          if (!it || it.type !== 'row') continue;
          const cid = String(it.cascadeId || it.id || '').trim();
          if (!cid) continue;
          const fid = String(it.folderId || it.groupId || '');
          const lbl = folderLabelMap.get(fid) || '';
          const pinGrp = folderPinnedSet.has(fid) || it.pinned === true || it.isPinned === true;
          addUnarchivedId(cid, lbl, {
            id: fid,
            workspaceUri: String(it.workspaceUri || it.workspacePath || folderWsMap.get(fid) || '').trim(),
            isPinnedGroup: pinGrp,
            preferProjectLabel: !folderPinnedSet.has(fid)
          });
          const itemTitle = String(it.title || it.summary || '').trim();
          const norm = normalizeSessionIdKey(cid);
          const rec = ensureMeta(cid);
          if (itemTitle && norm) {
            if (!titleById.has(norm)) titleById.set(norm, itemTitle);
            if (rec && !rec.title) rec.title = itemTitle;
          }
          if (rec) {
            const lastActive = parseTimestampMs(it.lastModifiedTime ?? it.lastActivityTime ?? it.updatedAt ?? it.lastActiveAt);
            const lastUserPrompt = parseTimestampMs(
              it.lastUserInputTime
              ?? it.last_user_input_time
              ?? it.lastUserPromptTime
              ?? it.lastUserPromptAt
              ?? it.lastUserMessageTime
            );
            const created = parseTimestampMs(it.createdTime ?? it.creationTime ?? it.createdAt);
            if (lastActive > rec.lastActiveMs) rec.lastActiveMs = lastActive;
            if (lastUserPrompt > rec.lastUserPromptMs) rec.lastUserPromptMs = lastUserPrompt;
            if (created > 0 && (rec.createdAtMs === 0 || created < rec.createdAtMs)) rec.createdAtMs = created;
          }
        }
      }
      if (!Array.isArray(groups) && !Array.isArray(flatItems) && summaryUnarchivedIds.length > 0) {
        for (const cid of summaryUnarchivedIds) addUnarchivedId(cid, '');
      }

      for (const row of domRows) {
        const cid = extractRowSessionId(row);
        const norm = normalizeSessionIdKey(cid);
        if (!norm) continue;
        const rec = ensureMeta(cid);
        const titleEl = row.querySelector?.('[data-testid="conversation-title"], span.truncate, .truncate');
        const txt = String(titleEl?.textContent || '').replace(/\s+/g, ' ').trim();
        if (txt) {
          if (!titleById.has(norm)) titleById.set(norm, txt);
          if (rec && !rec.title) rec.title = txt;
        }
        if (rec) {
          if (String(row.getAttribute?.('data-pinned') || '').toLowerCase() === 'true') {
            rec.pinned = true;
            pinnedSet.add(norm);
          }
          if (!rec.lastUserPromptMs) {
            const domPromptAttr = parseTimestampMs(
              row.getAttribute?.('data-last-user-input-time')
              || row.getAttribute?.('data-last-user-prompt-ms')
            );
            if (domPromptAttr > 0) rec.lastUserPromptMs = domPromptAttr;
          }
          if (!rec.lastActiveMs) {
            const timeEl = row.querySelector?.('[data-ag-row-time="true"], .agy-row-status, time');
            const approxTs = parseRelativeTimeToMs(timeEl?.textContent || '', nowMs);
            if (approxTs > 0) {
              rec.lastActiveMs = approxTs;
              if (!cachedSummariesRef && !rec.lastUserPromptMs) {
                rec.lastUserPromptMs = approxTs;
              }
            }
          }
        }
      }

      const hasHostSource = Boolean(
        unarchivedMap.size > 0
        || Array.isArray(groups)
        || Array.isArray(flatItems)
      );

      const result = {
        unarchivedIds: Array.from(unarchivedMap.values()),
        projectGroups,
        groupLabelById,
        titleById,
        archivedIds: Array.from(archivedByStore),
        metaById,
        pinnedIds: Array.from(pinnedSet),
        activeWorkspace,
        router,
        reduxStore,
        hasHostSource
      };

      hostSidebarContextCache.set(doc, {
        sb,
        fiberKey,
        fiberRef: fiberNode,
        fiberPropsRef: fiberNode.memoizedProps,
        reduxStore,
        storeStateRef: cachedStoreStateRef,
        summariesRef: cachedSummariesRef,
        rowCount,
        firstRow,
        lastRow,
        cachedAt: nowMs,
        result
      });

      return result;
    } catch {
      return null;
    }
  }

  function buildSidebarStylesCss() {
    const tokenCss = (typeof AGStatusPill !== 'undefined' && AGStatusPill.SHARED_STATUS_TOKEN_CSS)
      ? AGStatusPill.SHARED_STATUS_TOKEN_CSS
      : '';
    const animCss = (typeof AGStatusPill !== 'undefined' && AGStatusPill.SHARED_STATUS_ANIMATION_CSS)
      ? AGStatusPill.SHARED_STATUS_ANIMATION_CSS
      : '';
    return `
      ${tokenCss}
      ${animCss}
      ${ROW_SELECTOR} .agy-row-status,
      ${ROW_SELECTOR} .agy-row-shortcut-badge,
      ${ROW_SELECTOR} [data-testid="sidebar-row-shortcut-badge"] {
        flex-shrink: 0;
        white-space: nowrap;
      }
      .ag-sb-status-icon {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 14px;
        height: 14px;
        margin-right: 6px;
        flex-shrink: 0;
        vertical-align: middle;
        contain: layout style;
        isolation: isolate;
        transform: translateZ(0);
        backface-visibility: hidden;
        pointer-events: none;
      }
      .ag-sb-status-icon .ag-status-pill-svg {
        width: 14px;
        height: 14px;
        display: block;
        transform: translateZ(0);
        shape-rendering: geometricPrecision;
      }
      html.ag-dynbg-active.ag-dynbg-full-immersive .ag-sb-status-icon,
      html.ag-dynbg-active.ag-dynbg-full-immersive .ag-sb-status-icon .ag-status-pill-svg {
        transform: none;
        backface-visibility: visible;
        isolation: auto;
      }
      .ag-sb-status-spacer {
        display: inline-block;
        width: 14px;
        height: 14px;
        margin-right: 6px;
        flex-shrink: 0;
        pointer-events: none;
      }
      ${ROW_SELECTOR}[data-ag-sb-filtered-out="true"],
      [data-ag-sb-group-empty="true"] {
        display: none !important;
      }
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
      [data-ag-sb-covered="true"] {
        position: absolute !important;
        inset: 0 !important;
        width: 100% !important;
        height: 100% !important;
        visibility: hidden !important;
        pointer-events: none !important;
        opacity: 0 !important;
        z-index: 0 !important;
      }
      [data-ag-sb-covered-child="true"] {
        display: none !important;
      }
      .ag-sb-filter-results {
        flex: 1 1 0%;
        min-height: 0;
        overflow-y: auto;
        padding: 2px 8px 12px;
        display: flex;
        flex-direction: column;
        gap: 2px;
        position: relative;
        z-index: 3;
        background: transparent;
      }
      .ag-sb-filter-results[hidden] {
        display: none !important;
      }
      .ag-sb-result-row {
        display: flex;
        align-items: center;
        gap: 6px;
        width: 100%;
        min-height: 32px;
        padding: 6px 8px;
        border: 0;
        border-radius: 7px;
        background: transparent;
        color: var(--foreground, #e4e4e7);
        font-family: inherit;
        font-size: 13px;
        line-height: 1.3;
        text-align: left;
        cursor: pointer;
        user-select: none;
        outline: none;
        backface-visibility: hidden;
        transform: scale(1);
        transition:
          transform 130ms cubic-bezier(0.22, 1, 0.36, 1),
          background-color 140ms ease,
          color 140ms ease,
          box-shadow 140ms ease;
      }
      .ag-sb-result-row:hover {
        background: var(--sidebar-muted, rgba(255, 255, 255, 0.07));
      }
      .ag-sb-result-row:active {
        transform: scale(0.985);
      }
      .ag-sb-result-row:focus-visible {
        outline: 2px solid var(--ring, #60a5fa);
        outline-offset: -2px;
        box-shadow: 0 0 0 3px rgba(96, 165, 250, 0.18);
      }
      .ag-sb-result-row[data-selected="true"] {
        background: var(--sidebar-secondary, rgba(255, 255, 255, 0.11));
        font-weight: 400;
      }
      .ag-sb-result-row[data-ag-batch-selected="true"] {
        background: color-mix(in srgb, var(--ag-host-accent, var(--primary, #3274f6)) 14%, transparent);
        box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ag-host-accent, var(--primary, #3274f6)) 34%, transparent);
      }
      .ag-sb-result-row .ag-sbm-row-checkbox {
        margin-right: 0;
      }
      .ag-sb-filter-results[data-theme="light"] .ag-sb-result-row {
        color: var(--foreground, #18181b);
      }
      .ag-sb-filter-results[data-theme="light"] .ag-sb-result-row:hover {
        background: var(--sidebar-muted, rgba(15, 23, 42, 0.05));
      }
      .ag-sb-filter-results[data-theme="light"] .ag-sb-result-row[data-selected="true"] {
        background: var(--sidebar-secondary, rgba(15, 23, 42, 0.09));
      }
      .ag-sb-filter-results[data-theme="light"] .ag-sb-result-row[data-ag-batch-selected="true"] {
        background: color-mix(in srgb, var(--ag-host-accent, var(--primary, #3274f6)) 12%, transparent);
        box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ag-host-accent, var(--primary, #3274f6)) 30%, transparent);
      }
      .ag-sb-result-main {
        flex: 1 1 auto;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 1px;
      }
      .ag-sb-result-title {
        display: block;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .ag-sb-result-group {
        display: block;
        font-size: 11px;
        line-height: 1.2;
        color: var(--muted-foreground, rgba(161, 161, 170, 0.82));
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .ag-sb-filter-results[data-theme="light"] .ag-sb-result-group {
        color: var(--muted-foreground, rgba(82, 82, 91, 0.78));
      }
      .ag-sb-filter-wrap {
        padding: 4px 8px 6px;
        display: flex;
        flex-direction: column;
        gap: 5px;
        flex-shrink: 0;
        position: relative;
        z-index: 4;
        contain: layout style;
        user-select: none;
      }
      .ag-sb-filter-wrap[hidden] {
        display: none !important;
      }
      .ag-sb-filter-strip {
        display: flex;
        align-items: center;
        gap: 5px;
        flex-wrap: nowrap;
        overflow-x: auto;
        overflow-y: hidden;
        scroll-behavior: auto;
        padding: 1px 0 5px;
        box-sizing: border-box;
      }
      .ag-sb-filter-strip[data-native-scrollbar="true"]::-webkit-scrollbar {
        display: block !important;
        width: 4px !important;
        height: 4px !important;
      }
      .ag-sb-filter-strip[data-native-scrollbar="true"]::-webkit-scrollbar-button {
        display: none !important;
        width: 0 !important;
        height: 0 !important;
      }
      .ag-sb-filter-strip[data-native-scrollbar="true"]::-webkit-scrollbar-track,
      .ag-sb-filter-strip[data-native-scrollbar="true"]::-webkit-scrollbar-corner {
        background: transparent !important;
      }
      .ag-sb-filter-strip[data-native-scrollbar="true"]::-webkit-scrollbar-thumb {
        background: var(--ag-scrollbar-thumb, rgba(255, 255, 255, 0.30)) !important;
        border-radius: 999px !important;
      }
      .ag-sb-filter-strip[data-native-scrollbar="true"]::-webkit-scrollbar-thumb:hover {
        background: var(--ag-scrollbar-hover, rgba(255, 255, 255, 0.50)) !important;
      }
      .ag-sb-filter-wrap[data-theme="light"] .ag-sb-filter-strip[data-native-scrollbar="true"]::-webkit-scrollbar-thumb {
        background: rgba(15, 23, 42, 0.28) !important;
      }
      .ag-sb-filter-wrap[data-theme="light"] .ag-sb-filter-strip[data-native-scrollbar="true"]::-webkit-scrollbar-thumb:hover {
        background: rgba(15, 23, 42, 0.48) !important;
      }
      .ag-sb-filter-chip {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        height: 22px;
        padding: 0 7px;
        border-radius: 999px;
        border: 1px solid var(--ag-status-pill-border, rgba(255, 255, 255, 0.12));
        background: var(--ag-status-pill-bg, rgba(255, 255, 255, 0.06));
        color: var(--ag-status-pill-text, #d4d4d8);
        font-size: 11px;
        font-weight: 400;
        line-height: 1;
        white-space: nowrap;
        flex-shrink: 0;
        cursor: pointer;
        backface-visibility: hidden;
        transform: scale(1);
        transition:
          transform 150ms cubic-bezier(0.22, 1, 0.36, 1),
          border-color 150ms ease,
          box-shadow 150ms ease,
          background-color 150ms ease,
          color 150ms ease,
          opacity 150ms ease;
      }
      .ag-sb-filter-chip:hover {
        filter: brightness(1.08);
      }
      .ag-sb-filter-wrap[data-theme="light"] .ag-sb-filter-chip {
        border-color: var(--ag-status-pill-border, var(--ag-host-control-border, rgba(24, 24, 27, 0.16)));
        background: var(--ag-status-pill-bg, var(--ag-panel-row-bg, color-mix(in srgb, var(--ag-host-fg, #18181b) 6%, var(--ag-host-bg, #f4f4f5))));
        color: var(--ag-status-pill-text, var(--ag-host-fg, #18181b));
      }
      .ag-sb-filter-wrap[data-theme="light"] .ag-sb-filter-chip:hover {
        filter: brightness(0.96);
      }
      .ag-sb-filter-chip:active {
        transform: scale(0.94);
      }
      .ag-sb-filter-chip:focus-visible {
        outline: 2px solid var(--ag-status-pill-accent, #60a5fa);
        outline-offset: 2px;
        box-shadow: 0 0 0 3px rgba(96, 165, 250, 0.24);
      }
      .ag-sb-filter-chip[aria-pressed="true"] {
        border-color: var(--ag-status-pill-accent, #60a5fa);
        box-shadow: 0 0 0 1px var(--ag-status-pill-accent, #60a5fa);
        font-weight: 450;
      }
      html.ag-dynbg-active.ag-dynbg-thinking .ag-sb-filter-chip {
        background-color: color-mix(in srgb, var(--ag-status-pill-bg, rgba(255, 255, 255, 0.08)) 48%, rgba(255, 255, 255, 0.06)) !important;
        border-color: color-mix(in srgb, var(--ag-status-pill-border, rgba(255, 255, 255, 0.14)) 68%, rgba(255, 255, 255, 0.16)) !important;
        box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08);
      }
      html.ag-dynbg-active.ag-dynbg-thinking.ag-dynbg-light .ag-sb-filter-chip {
        background-color: color-mix(in srgb, var(--ag-status-pill-bg, rgba(255, 255, 255, 0.56)) 52%, rgba(255, 255, 255, 0.42)) !important;
        border-color: color-mix(in srgb, var(--ag-status-pill-border, rgba(15, 23, 42, 0.10)) 70%, rgba(15, 23, 42, 0.08)) !important;
        box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.72);
      }
      .ag-sb-filter-chip.is-attention {
        border-color: rgba(239, 68, 68, 0.42);
        background: linear-gradient(135deg, rgba(239, 68, 68, 0.18), rgba(96, 165, 250, 0.16));
        color: #fca5a5;
        font-weight: 450;
      }
      .ag-sb-filter-wrap[data-theme="light"] .ag-sb-filter-chip.is-attention {
        border-color: rgba(220, 38, 38, 0.34);
        background: linear-gradient(135deg, rgba(254, 226, 226, 0.92), rgba(219, 234, 254, 0.92));
        color: #b91c1c;
      }
      .ag-sb-filter-chip.is-attention[aria-pressed="true"] {
        border-color: #ef4444;
        box-shadow: 0 0 0 1px #ef4444;
      }
      .ag-sb-filter-chip-ico {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 13px;
        height: 13px;
        flex-shrink: 0;
      }
      .ag-sb-filter-chip-count {
        font-variant-numeric: tabular-nums;
        opacity: 0.92;
      }
      .ag-sb-filter-banner {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        padding: 4px 8px;
        border-radius: 7px;
        font-size: 11px;
        line-height: 1.3;
        background: rgba(59, 130, 246, 0.13);
        border: 1px solid rgba(59, 130, 246, 0.28);
        color: #bfdbfe;
      }
      .ag-sb-filter-wrap[data-theme="light"] .ag-sb-filter-banner {
        background: rgba(37, 99, 235, 0.08);
        border-color: rgba(37, 99, 235, 0.22);
        color: #1e40af;
      }
      .ag-sb-filter-banner[hidden] { display: none !important; }
      .ag-sb-filter-banner-text {
        min-width: 0;
        flex: 1 1 auto;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .ag-sb-filter-banner-actions {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        flex-shrink: 0;
      }
      .ag-sb-filter-recent-chip {
        border: 1px solid rgba(59, 130, 246, 0.34);
        border-radius: 999px;
        padding: 1px 6px;
        background: rgba(255, 255, 255, 0.08);
        color: inherit;
        font-size: 10.5px;
        font-weight: 450;
        line-height: 1.4;
        white-space: nowrap;
        cursor: pointer;
        flex-shrink: 0;
        backface-visibility: hidden;
        transform: scale(1);
        transition:
          transform 130ms cubic-bezier(0.22, 1, 0.36, 1),
          background-color 140ms ease,
          border-color 140ms ease,
          box-shadow 140ms ease;
      }
      .ag-sb-filter-recent-chip[aria-pressed="true"] {
        background: rgba(59, 130, 246, 0.30);
        border-color: rgba(96, 165, 250, 0.72);
        box-shadow: inset 0 0 0 1px rgba(147, 197, 253, 0.28);
      }
      .ag-sb-filter-wrap[data-theme="light"] .ag-sb-filter-recent-chip {
        background: rgba(37, 99, 235, 0.07);
        border-color: rgba(37, 99, 235, 0.28);
      }
      .ag-sb-filter-wrap[data-theme="light"] .ag-sb-filter-recent-chip[aria-pressed="true"] {
        background: rgba(37, 99, 235, 0.18);
        border-color: rgba(37, 99, 235, 0.56);
      }
      .ag-sb-filter-recent-chip:hover {
        filter: brightness(1.1);
      }
      .ag-sb-filter-recent-chip:active {
        transform: scale(0.94);
      }
      .ag-sb-filter-recent-chip:focus-visible {
        outline: 2px solid var(--ag-status-pill-accent, #60a5fa);
        outline-offset: 2px;
        box-shadow: 0 0 0 3px rgba(96, 165, 250, 0.24);
      }
      .ag-sb-filter-clear {
        border: 0;
        border-radius: 5px;
        padding: 2px 6px;
        background: rgba(255, 255, 255, 0.12);
        color: inherit;
        font-size: 11px;
        font-weight: 450;
        cursor: pointer;
        flex-shrink: 0;
        backface-visibility: hidden;
        transform: scale(1);
        transition:
          transform 130ms cubic-bezier(0.22, 1, 0.36, 1),
          background-color 140ms ease,
          box-shadow 140ms ease;
      }
      .ag-sb-filter-wrap[data-theme="light"] .ag-sb-filter-clear {
        background: rgba(37, 99, 235, 0.12);
      }
      .ag-sb-filter-clear:hover {
        filter: brightness(1.12);
      }
      .ag-sb-filter-clear:active {
        transform: scale(0.94);
      }
      .ag-sb-filter-clear:focus-visible {
        outline: 2px solid var(--ag-status-pill-accent, #60a5fa);
        outline-offset: 2px;
        box-shadow: 0 0 0 3px rgba(96, 165, 250, 0.24);
      }
      html.ag-theme-switching .ag-sb-filter-wrap,
      html.ag-theme-switching .ag-sb-filter-wrap *,
      html.ag-theme-switching .ag-sb-filter-results,
      html.ag-theme-switching .ag-sb-filter-results * {
        transition: none !important;
      }
      html[data-ag-lite-mode="true"] .ag-sb-status-icon,
      html[data-ag-lite-mode="true"] .ag-sb-status-icon *,
      html[data-ag-lite-mode="true"] .ag-sb-filter-chip,
      html[data-ag-lite-mode="true"] .ag-sb-filter-recent-chip,
      html[data-ag-lite-mode="true"] .ag-sb-filter-clear,
      html[data-ag-lite-mode="true"] .ag-sb-result-row,
      body[data-ag-lite-mode="true"] .ag-sb-status-icon,
      body[data-ag-lite-mode="true"] .ag-sb-status-icon *,
      body[data-ag-lite-mode="true"] .ag-sb-filter-chip,
      body[data-ag-lite-mode="true"] .ag-sb-filter-recent-chip,
      body[data-ag-lite-mode="true"] .ag-sb-filter-clear,
      body[data-ag-lite-mode="true"] .ag-sb-result-row {
        animation: none !important;
        transition: none !important;
      }
      @media (prefers-reduced-motion: reduce) {
        .ag-sb-status-icon,
        .ag-sb-status-icon *,
        .ag-sb-filter-chip,
        .ag-sb-filter-recent-chip,
        .ag-sb-filter-clear,
        .ag-sb-result-row {
          animation: none !important;
          transition: none !important;
        }
        .ag-sb-filter-chip:active,
        .ag-sb-filter-recent-chip:active,
        .ag-sb-filter-clear:active,
        .ag-sb-result-row:active {
          transform: none !important;
        }
      }
    `;
  }

  function ensureStyles(doc) {
    if (!doc || !doc.head) return;
    if (doc.getElementById(STYLE_ID)) return;
    const style = doc.createElement('style');
    style.id = STYLE_ID;
    style.textContent = buildSidebarStylesCss();
    doc.head.appendChild(style);
  }

  function removeStyles(doc) {
    try { doc?.getElementById?.(STYLE_ID)?.remove?.(); } catch { }
  }

  function resolveRowTitleInsertionPoint(row) {
    if (!row || typeof row.querySelector !== 'function') return null;
    const titleCandidates = Array.from(row.querySelectorAll?.('[data-testid="conversation-title"], span.truncate, .truncate') || []);
    const titleEl = titleCandidates.find((el) => {
      if (!el || el.getAttribute?.(ICON_ATTR)) return false;
      if (typeof el.closest === 'function' && el.closest('.agy-row-actions, .agy-shortcut-keycap')) return false;
      return true;
    }) || null;
    if (titleEl && titleEl.parentElement) {
      return { parent: titleEl.parentElement, beforeNode: titleEl };
    }
    const fallbackWrap = Array.from(row.children || []).find((ch) => {
      if (!ch || ch.tagName === 'A' || ch.getAttribute?.(ICON_ATTR)) return false;
      const cls = String(ch.className || '');
      if (cls.includes('agy-row-actions') || cls.includes('agy-shortcut-keycap')) return false;
      return true;
    }) || row;
    return { parent: fallbackWrap, beforeNode: fallbackWrap.firstChild || null };
  }

  function findFilterBarAnchor(doc) {
    if (!doc) return null;
    const sidebarList = doc.querySelector?.('[data-testid="conversation-list-sidebar"]');
    if (sidebarList) {
      if (sidebarList.parentElement && sidebarList.parentElement !== doc.body && sidebarList.parentElement !== doc.documentElement) {
        return { parent: sidebarList.parentElement, beforeNode: sidebarList, sidebarList, externalToScroll: true };
      }
      const firstReal = Array.from(sidebarList.children || []).find(
        (ch) => ch.getAttribute?.(FILTER_ATTR) !== 'bar' && ch.getAttribute?.(FILTER_ATTR) !== 'results'
      ) || null;
      return { parent: sidebarList, beforeNode: firstReal, sidebarList, externalToScroll: false };
    }
    const explicit = doc.querySelector?.('[data-testid="pinned-section-header"], [data-testid="section-header"][data-section-id="pinned"], [data-testid="sidebar-pinned-section"], [data-testid="pinned-conversations-section"]');
    if (explicit && explicit.parentElement) {
      return { parent: explicit.parentElement, beforeNode: explicit, sidebarList: null, externalToScroll: false };
    }
    const firstRow = doc.querySelector?.(ROW_SELECTOR);
    if (!firstRow) return null;
    return firstRow.parentElement ? { parent: firstRow.parentElement, beforeNode: firstRow, sidebarList: null, externalToScroll: false } : null;
  }

  function shouldUseOverlayFilterResults(doc, hostCtx) {
    const sidebarList = doc?.querySelector?.('[data-testid="conversation-list-sidebar"]');
    if (!sidebarList) return false;
    if (hostCtx?.hasHostSource) return true;
    try {
      if (sidebarList.querySelector?.('[data-index]')) return true;
    } catch { }
    return false;
  }

  function syncEmptyGroupVisibility(doc, rows, hasActiveFilter) {
    if (!doc) return;
    if (!hasActiveFilter || !rows.length) {
      for (const el of Array.from(doc.querySelectorAll?.('[data-ag-sb-group-empty="true"]') || [])) {
        el.removeAttribute('data-ag-sb-group-empty');
      }
      return;
    }

    const groupContainers = new Set();
    for (const row of rows) {
      let parent = row.parentElement;
      for (let d = 0; d < 4 && parent && parent !== doc.body; d += 1, parent = parent.parentElement) {
        const isGroup = parent.getAttribute?.('data-testid')?.includes('section')
          || parent.getAttribute?.('data-testid')?.includes('group')
          || parent.getAttribute?.('data-ag-sidebar-group') === 'true'
          || (parent.children && parent.children.length >= 1 && parent.querySelectorAll?.(ROW_SELECTOR)?.length < rows.length);
        if (isGroup) {
          groupContainers.add(parent);
          break;
        }
      }
    }

    const nextEmptyGroups = new Set();
    for (const group of groupContainers) {
      const groupRows = Array.from(group.querySelectorAll?.(ROW_SELECTOR) || []);
      if (groupRows.length === 0) continue;
      const anyVisible = groupRows.some((r) => r.getAttribute('data-ag-sb-filtered-out') !== 'true');
      if (!anyVisible) {
        nextEmptyGroups.add(group);
      }
    }

    for (const el of Array.from(doc.querySelectorAll?.('[data-ag-sb-group-empty="true"]') || [])) {
      if (!nextEmptyGroups.has(el)) {
        el.removeAttribute('data-ag-sb-group-empty');
      }
    }
    for (const group of nextEmptyGroups) {
      setAttrIfChanged(group, 'data-ag-sb-group-empty', 'true');
    }
  }

  function createSidebarStatusController(options = {}) {
    const doc = options.document || (typeof document !== 'undefined' ? document : null);
    const win = options.window || doc?.defaultView || (typeof window !== 'undefined' ? window : null);
    const storage = options.storage || (typeof localStorage !== 'undefined' ? localStorage : null);

    let iconEnabled = options.iconEnabled !== false;
    let reserveEmptySpace = options.reserveEmptySpace === true;
    let filterBarEnabled = options.filterBarEnabled !== false;
    let rememberFilter = options.rememberFilter === true;
    let recentEnabled = options.recentEnabled === true;
    let recentLimit = clampRecentLimitSafe(options.recentLimit);
    let recentSyncFilterLimit = options.recentSyncFilterLimit === true;
    let recentSortBy = normalizeRecentSortBySafe(options.recentSortBy);
    let recentFilterTruncateActive = false;
    let lastFilterBroadcastActive = false;
    let lastNonOverlayFilterBroadcastSig = '';
    let currentLang = options.lang || 'zh-CN';
    let currentTheme = options.theme === 'light' ? 'light' : 'dark';
    let started = false;
    let disposed = false;

    let activeStatuses = new Set();
    let activeFilterHadMatches = false;
    let filterWrapEl = null;
    let resultsPanelEl = null;
    let lastFilterRenderSig = '';
    let lastResultsRenderSig = '';
    let lastSidebarSnapshotSig = '';
    let lastSnapshotVisibleCount = 0;
    let hasRenderedAnyNode = false;
    let unsubscribeQuickPin = null;
    let fallbackObserver = null;
    const cachedConvViews = new Set();
    let cachedConvViewsScanAt = 0;
    let cachedSidebarEl = null;
    let cachedSidebarScanAt = 0;
    let observerSuspendedForHidden = false;
    let fallbackScanTimer = null;
    let syncRafId = null;
    let hiddenResumeRafId = null;
    let hiddenResumeTimerId = null;
    let pendingHiddenSync = false;
    let pendingFullSync = false;
    const pendingRows = new Set();
    const rowIconCache = new WeakMap();
    const rowSidCache = new WeakMap();
    const filterExpandTimers = new Set();
    const perfStats = {
      fastSkipCount: 0,
      snapshotSkipCount: 0,
      iconWriteCount: 0,
      batchFlushCount: 0,
      fullSyncCount: 0,
      hiddenDeferCount: 0,
      hiddenResumeFlushCount: 0
    };

    const setTimeoutFn = (cb, ms) => (win?.setTimeout || setTimeout)(cb, ms);
    const clearTimeoutFn = (id) => (win?.clearTimeout || clearTimeout)(id);
    const requestRafFn = () => win?.requestAnimationFrame || (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null);
    const cancelRafFn = (id) => (win?.cancelAnimationFrame || cancelAnimationFrame)(id);

    function extractRowSessionIdCached(row) {
      if (!row) return '';
      const direct = String(row.getAttribute?.('data-cascade-id') || '').trim();
      if (direct) return direct;
      if (readNodeData(row, ROW_SIG_DATA_KEY, ROW_SIG_ATTR) && rowSidCache.has(row)) {
        return rowSidCache.get(row) || '';
      }
      const sid = extractRowSessionId(row);
      if (sid) rowSidCache.set(row, sid);
      return sid;
    }

    function cancelScheduledBatchSync() {
      if (syncRafId !== null) {
        try { cancelRafFn(syncRafId); } catch { }
        syncRafId = null;
      }
      if (fallbackScanTimer !== null) {
        try { clearTimeoutFn(fallbackScanTimer); } catch { }
        fallbackScanTimer = null;
      }
    }

    function cancelHiddenResumeFlush() {
      if (hiddenResumeRafId !== null) {
        try { cancelRafFn(hiddenResumeRafId); } catch { }
        hiddenResumeRafId = null;
      }
      if (hiddenResumeTimerId !== null) {
        try { clearTimeoutFn(hiddenResumeTimerId); } catch { }
        hiddenResumeTimerId = null;
      }
    }

    function clearFilterExpandTimers() {
      for (const tid of Array.from(filterExpandTimers)) {
        try { clearTimeoutFn(tid); } catch { }
      }
      filterExpandTimers.clear();
    }

    function suspendObserverAndTimersForHidden() {
      cancelScheduledBatchSync();
      cancelHiddenResumeFlush();
      clearFilterExpandTimers();
      if (fallbackObserver && !observerSuspendedForHidden) {
        try { fallbackObserver.disconnect(); } catch { }
        observerSuspendedForHidden = true;
      }
    }

    function resumeObserverFromHidden() {
      if (observerSuspendedForHidden && fallbackObserver && doc?.body) {
        try { fallbackObserver.observe(doc.body, { childList: true, subtree: true }); } catch { }
        observerSuspendedForHidden = false;
      }
    }

    function scheduleHiddenResumeFlush() {
      if (disposed || !started || isPageHiddenNow()) return;
      if (hiddenResumeRafId !== null || hiddenResumeTimerId !== null) return;
      const rafFn = requestRafFn();
      const flushOnce = () => {
        hiddenResumeRafId = null;
        hiddenResumeTimerId = null;
        if (disposed || !started || isPageHiddenNow()) return;
        pendingHiddenSync = false;
        pendingFullSync = false;
        pendingRows.clear();
        perfStats.hiddenResumeFlushCount += 1;
        syncAll();
      };
      if (typeof rafFn === 'function') {
        hiddenResumeRafId = rafFn(flushOnce);
        return;
      }
      hiddenResumeTimerId = setTimeoutFn(flushOnce, 16);
    }

    function refreshCachedSidebarEl(force = false) {
      if (cachedSidebarEl && cachedSidebarEl.isConnected !== false) return cachedSidebarEl;
      const wasDisconnected = Boolean(cachedSidebarEl);
      cachedSidebarEl = null;
      const now = Date.now();
      if (!force && !wasDisconnected && (now - cachedSidebarScanAt) < 400) return null;
      cachedSidebarScanAt = now;
      if (!doc || typeof doc.querySelector !== 'function') return null;
      try {
        const listEl = doc.querySelector('[data-testid="conversation-list-sidebar"]') || null;
        if (listEl && listEl.isConnected !== false) {
          const outer = typeof listEl.closest === 'function'
            ? listEl.closest('[data-testid="left-sidebar"], aside, [role="navigation"]')
            : null;
          cachedSidebarEl = (outer && outer.isConnected !== false && outer !== doc.body && outer !== doc.documentElement)
            ? outer
            : listEl;
          return cachedSidebarEl;
        }
        const leftEl = doc.querySelector('[data-testid="left-sidebar"]') || null;
        if (leftEl && leftEl.isConnected !== false) {
          cachedSidebarEl = leftEl;
          return cachedSidebarEl;
        }
      } catch { }
      return null;
    }

    function resolveCurrentActiveRouteId() {
      return resolveActiveRouteSessionId(win, doc);
    }

    function navigateToFilteredConversation(sessionId, hostCtx) {
      return navigateToConversation(doc, win, sessionId, hostCtx);
    }

    function hasVisibleRecentSectionInParent(parentEl) {
      if (!parentEl || typeof parentEl.querySelector !== 'function') return false;
      const recentEl = parentEl.querySelector('[data-testid="ag-sidebar-recent-section"]');
      if (recentEl && recentEl.isConnected !== false && (recentEl.hidden !== true || recentEl.getAttribute?.('data-yielded-by-filter') === 'true')) return true;
      const scrollSlotEl = parentEl.querySelector('[data-testid="ag-sidebar-recent-scroll-slot"]');
      if (scrollSlotEl && scrollSlotEl.isConnected !== false && scrollSlotEl.hidden !== true) return true;
      const stickyEl = parentEl.querySelector('[data-testid="ag-sidebar-recent-sticky-bar"]');
      return Boolean(stickyEl && stickyEl.isConnected !== false && stickyEl.hidden !== true);
    }

    function clearHostOverlayLayoutMarks() {
      if (!doc) return;
      for (const el of Array.from(doc.querySelectorAll?.('[data-ag-sb-host-wrap="true"]') || [])) {
        if (hasVisibleRecentSectionInParent(el)) continue;
        el?.removeAttribute?.('data-ag-sb-host-wrap');
        for (const sc of Array.from(el?.querySelectorAll?.('[data-ag-sb-host-scroll="true"]') || [])) {
          sc?.removeAttribute?.('data-ag-sb-host-scroll');
        }
      }
      for (const el of Array.from(doc.querySelectorAll?.('[data-ag-sb-host-scroll="true"]') || [])) {
        if (el?.parentElement && hasVisibleRecentSectionInParent(el.parentElement)) continue;
        el?.removeAttribute?.('data-ag-sb-host-scroll');
      }
    }

    function notifyFilterResultsUpdated(detail = {}) {
      const isActive = Boolean(detail && detail.active === true);
      lastFilterBroadcastActive = isActive;
      if (!isActive) {
        lastNonOverlayFilterBroadcastSig = '';
      }
      if (typeof options.onFilterResultsUpdated === 'function') {
        try { options.onFilterResultsUpdated(detail); } catch { }
      }
      try {
        const target = win || doc;
        if (target && typeof target.dispatchEvent === 'function') {
          const EvtCtor = (win && typeof win.CustomEvent === 'function')
            ? win.CustomEvent
            : (typeof CustomEvent === 'function' ? CustomEvent : null);
          const evt = EvtCtor
            ? new EvtCtor('ag-sidebar-filter-rendered', { detail })
            : { type: 'ag-sidebar-filter-rendered', detail };
          target.dispatchEvent(evt);
        }
      } catch { }
    }

    function clearOverlayResultsPanel({ clearHostMarks = false, forceEmitInactive = false } = {}) {
      const wasVisible = Boolean(resultsPanelEl && resultsPanelEl.hidden !== true);
      if (resultsPanelEl && resultsPanelEl.hidden !== true) {
        resultsPanelEl.hidden = true;
        if (typeof resultsPanelEl.replaceChildren === 'function') {
          resultsPanelEl.replaceChildren();
        } else {
          resultsPanelEl.innerHTML = '';
        }
      }
      lastResultsRenderSig = '';
      lastSidebarSnapshotSig = '';
      const shouldEmitInactive = (activeStatuses.size === 0 || forceEmitInactive)
        && (wasVisible || lastFilterBroadcastActive || lastNonOverlayFilterBroadcastSig !== '');
      if (!doc) {
        if (shouldEmitInactive) {
          notifyFilterResultsUpdated({ active: false, count: 0, matchedTotal: 0, recentTruncated: false, recentLimit });
        }
        return;
      }
      for (const el of Array.from(doc.querySelectorAll?.('[data-ag-sb-covered="true"]') || [])) {
        el.removeAttribute('data-ag-sb-covered');
      }
      for (const el of Array.from(doc.querySelectorAll?.('[data-ag-sb-covered-child="true"]') || [])) {
        el.removeAttribute('data-ag-sb-covered-child');
      }
      if (clearHostMarks) {
        clearHostOverlayLayoutMarks();
      }
      if (activeStatuses.size === 0 && filterWrapEl) {
        const bannerNow = filterWrapEl.querySelector?.('[data-testid="ag-sb-filter-banner"]');
        if (bannerNow) bannerNow.hidden = true;
      }
      if (shouldEmitInactive) {
        notifyFilterResultsUpdated({ active: false, count: 0, matchedTotal: 0, recentTruncated: false, recentLimit });
      }
    }

    function removeOverlayResultsPanel({ forceEmitInactive = false } = {}) {
      clearOverlayResultsPanel({ clearHostMarks: true, forceEmitInactive });
      if (resultsPanelEl) {
        try { resultsPanelEl.remove(); } catch { }
        resultsPanelEl = null;
      }
    }

    function syncOverlayFilterResults(rows, statusMap, hostCtx, archivedSet, pageHidden, motionAllowed) {
      const hasFilter = filterBarEnabled && activeStatuses.size > 0;
      if (!hasFilter) {
        clearOverlayResultsPanel();
        return { visibleCount: rows.length, totalCount: rows.length, matchedTotal: 0 };
      }

      const anchor = findFilterBarAnchor(doc);
      if (!anchor || !anchor.parent) {
        clearOverlayResultsPanel();
        return { visibleCount: 0, totalCount: 0, matchedTotal: 0 };
      }

      const domTitleById = new Map();
      const candidateOrder = [];
      const seenNorm = new Set();

      const addCandidate = (rawId) => {
        const clean = String(rawId || '').trim();
        const norm = normalizeSessionIdKey(clean);
        if (!norm || seenNorm.has(norm) || archivedSet.has(norm)) return;
        seenNorm.add(norm);
        candidateOrder.push({ rawId: clean, normId: norm });
      };

      for (const row of rows) {
        const cid = extractRowSessionId(row);
        const norm = normalizeSessionIdKey(cid);
        if (norm && !domTitleById.has(norm)) {
          const titleEl = row.querySelector?.('[data-testid="conversation-title"], span.truncate, .truncate');
          const txt = String(titleEl?.textContent || '').replace(/\s+/g, ' ').trim();
          if (txt) domTitleById.set(norm, txt);
        }
        addCandidate(cid);
      }
      const externalUnarchived = typeof options.getKnownUnarchivedSessionIds === 'function'
        ? options.getKnownUnarchivedSessionIds()
        : null;
      if (Array.isArray(externalUnarchived)) {
        for (const sid of externalUnarchived) addCandidate(sid);
      } else if (hostCtx?.hasHostSource && Array.isArray(hostCtx.unarchivedIds)) {
        for (const sid of hostCtx.unarchivedIds) addCandidate(sid);
      }

      const collectorMetaMap = typeof options.getCollectorSessionMeta === 'function'
        ? options.getCollectorSessionMeta()
        : null;
      const matchedItems = [];
      for (let ci = 0; ci < candidateOrder.length; ci += 1) {
        const cand = candidateOrder[ci];
        const entry = getExplicitStatusEntryFromMap(statusMap, cand.rawId);
        if (!entry || !activeStatuses.has(entry.status)) continue;
        const hostMeta = hostCtx?.metaById?.get?.(cand.normId) || null;
        const colMeta = collectorMetaMap instanceof Map
          ? collectorMetaMap.get(cand.normId)
          : (collectorMetaMap && typeof collectorMetaMap === 'object' ? collectorMetaMap[cand.normId] : null);
        const title = hostCtx?.titleById?.get?.(cand.normId)
          || domTitleById.get(cand.normId)
          || colMeta?.title
          || cand.rawId.slice(0, 8);
        const groupLabel = hostCtx?.groupLabelById?.get?.(cand.normId) || colMeta?.projectName || colMeta?.project || colMeta?.workspaceTag || '';
        const hostLastActiveMs = Number(hostMeta?.lastActiveMs || 0);
        const lastActiveMs = hostLastActiveMs > 0
          ? hostLastActiveMs
          : Math.max(
            parseTimestampMs(colMeta?.updatedAt || colMeta?.lastActiveMs || 0),
            Number(entry.updatedAt || 0)
          );
        const hostLastUserPromptMs = Number(hostMeta?.lastUserPromptMs || 0);
        const lastUserPromptMs = hostLastUserPromptMs > 0
          ? hostLastUserPromptMs
          : parseTimestampMs(colMeta?.lastUserPromptMs || colMeta?.lastUserInputTime || 0);
        const createdAtMs = parseTimestampMs(hostMeta?.createdAtMs || colMeta?.createdAt || colMeta?.firstTimestamp || 0);
        matchedItems.push({
          id: cand.rawId,
          normId: cand.normId,
          status: entry.status,
          updatedAt: entry.updatedAt || 0,
          lastActiveMs,
          lastUserPromptMs,
          createdAtMs,
          orderIndex: ci,
          title,
          groupLabel
        });
      }
      if (recentFilterTruncateActive) {
        const statusPriorityRank = (st) => (st === 'blocked' ? 3 : (st === 'in_review' ? 2 : (st === 'in_progress' ? 1 : 0)));
        matchedItems.sort((a, b) => {
          if (recentSortBy === 'status_priority') {
            const pDiff = statusPriorityRank(b.status) - statusPriorityRank(a.status);
            if (pDiff !== 0) return pDiff;
            const uDiff = resolveEffectiveLastPromptMs(b) - resolveEffectiveLastPromptMs(a);
            if (uDiff !== 0) return uDiff;
            const cDiff = Number(b.createdAtMs || 0) - Number(a.createdAtMs || 0);
            if (cDiff !== 0) return cDiff;
          } else if (recentSortBy === 'created_at') {
            const cDiff = Number(b.createdAtMs || 0) - Number(a.createdAtMs || 0);
            if (cDiff !== 0) return cDiff;
            const uDiff = resolveEffectiveLastPromptMs(b) - resolveEffectiveLastPromptMs(a);
            if (uDiff !== 0) return uDiff;
          } else if (recentSortBy === 'last_active') {
            const tDiff = Number(b.lastActiveMs || 0) - Number(a.lastActiveMs || 0);
            if (tDiff !== 0) return tDiff;
            const cDiff = Number(b.createdAtMs || 0) - Number(a.createdAtMs || 0);
            if (cDiff !== 0) return cDiff;
          } else {
            const uDiff = resolveEffectiveLastPromptMs(b) - resolveEffectiveLastPromptMs(a);
            if (uDiff !== 0) return uDiff;
            const cDiff = Number(b.createdAtMs || 0) - Number(a.createdAtMs || 0);
            if (cDiff !== 0) return cDiff;
          }
          return a.orderIndex - b.orderIndex;
        });
      } else {
        matchedItems.sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0));
      }
      const matchedTotalAll = matchedItems.length;
      const displayItems = recentFilterTruncateActive ? matchedItems.slice(0, recentLimit) : matchedItems;

      if (!resultsPanelEl || !resultsPanelEl.isConnected) {
        resultsPanelEl = doc.createElement('div');
        resultsPanelEl.className = 'ag-sb-filter-results';
        resultsPanelEl.setAttribute(FILTER_ATTR, 'results');
        resultsPanelEl.setAttribute('data-testid', 'ag-sidebar-status-filter-results');
        resultsPanelEl.setAttribute('data-ag-ws-owned', 'true');
        resultsPanelEl.setAttribute('role', 'list');
        lastResultsRenderSig = '';
      }

      const insertRef = (filterWrapEl && filterWrapEl.parentElement === anchor.parent)
        ? (filterWrapEl.nextElementSibling || null)
        : anchor.beforeNode;
      if (resultsPanelEl.parentElement !== anchor.parent || resultsPanelEl.nextElementSibling !== insertRef) {
        if (insertRef && insertRef !== resultsPanelEl) {
          anchor.parent.insertBefore(resultsPanelEl, insertRef);
        } else if (resultsPanelEl.parentElement !== anchor.parent) {
          anchor.parent.appendChild(resultsPanelEl);
        }
      }

      if (anchor.sidebarList) {
        if (anchor.externalToScroll) {
          setAttrIfChanged(anchor.parent, 'data-ag-sb-host-wrap', 'true');
          setAttrIfChanged(anchor.sidebarList, 'data-ag-sb-host-scroll', 'true');
          setAttrIfChanged(anchor.sidebarList, 'data-ag-sb-covered', 'true');
        } else {
          for (const ch of Array.from(anchor.sidebarList.children || [])) {
            if (ch === filterWrapEl || ch === resultsPanelEl) continue;
            setAttrIfChanged(ch, 'data-ag-sb-covered-child', 'true');
          }
        }
      }

      const wasHidden = Boolean(!resultsPanelEl || resultsPanelEl.hidden !== false);
      if (resultsPanelEl.hidden !== false) resultsPanelEl.hidden = false;
      setAttrIfChanged(resultsPanelEl, 'data-theme', currentTheme);

      const activeRouteNorm = resolveCurrentActiveRouteId();
      const resSig = displayItems.map((it) => `${it.normId}:${it.status}:${it.title}:${it.groupLabel}`).join('|')
        + `|route:${activeRouteNorm}|rl:${recentFilterTruncateActive ? recentLimit : 0}|${currentTheme}|${currentLang}|${pageHidden ? '1' : '0'}|${motionAllowed ? '1' : '0'}`;
      let resultsRebuilt = false;
      if (resSig !== lastResultsRenderSig) {
        lastResultsRenderSig = resSig;
        resultsRebuilt = true;
        const copy = getSidebarStatusCopy(currentLang);
        const nodes = [];
        for (const it of displayItems) {
          const btn = doc.createElement('button');
          btn.type = 'button';
          btn.className = 'ag-sb-result-row';
          btn.setAttribute('data-ag-sb-result-row', 'true');
          btn.setAttribute('data-cascade-id', it.id);
          btn.setAttribute('data-status', it.status);
          btn.setAttribute('data-selected', activeRouteNorm && it.normId === activeRouteNorm ? 'true' : 'false');
          btn.title = it.groupLabel ? `${it.title} · ${it.groupLabel}` : it.title;

          const ico = doc.createElement('span');
          ico.className = 'ag-sb-status-icon ag-status-pill-scope';
          ico.setAttribute(ICON_ATTR, 'icon');
          ico.setAttribute('data-status', it.status);
          ico.setAttribute('data-theme', currentTheme);
          ico.setAttribute('data-animated', motionAllowed ? 'true' : 'false');
          ico.setAttribute('data-page-hidden', pageHidden ? 'true' : 'false');
          const stLabel = getStatusLabelSafe(it.status, currentLang);
          ico.setAttribute('aria-label', formatStr(copy.statusBadgeTitle, { label: stLabel }));
          ico.innerHTML = buildSvgSafe(14);
          try {
            const spinOffsetSec = ((Date.now() % 3400) / 1000).toFixed(3);
            ico.style?.setProperty?.('--ag-sb-spin-offset', `-${spinOffsetSec}s`);
          } catch { }

          const mainWrap = doc.createElement('span');
          mainWrap.className = 'ag-sb-result-main';

          const titleEl = doc.createElement('span');
          titleEl.className = 'ag-sb-result-title';
          titleEl.setAttribute('data-testid', 'conversation-title');
          titleEl.textContent = it.title;
          mainWrap.appendChild(titleEl);

          if (it.groupLabel) {
            const grpEl = doc.createElement('span');
            grpEl.className = 'ag-sb-result-group';
            grpEl.textContent = it.groupLabel;
            mainWrap.appendChild(grpEl);
          }

          btn.appendChild(ico);
          btn.appendChild(mainWrap);
          btn.addEventListener('click', (ev) => {
            if (doc?.querySelector?.('[data-ag-batch-mode="true"]')) {
              return;
            }
            ev.stopPropagation?.();
            navigateToFilteredConversation(it.id, hostCtx);
            const tid = setTimeoutFn(() => {
              filterExpandTimers.delete(tid);
              if (!disposed && started) syncAll();
            }, 60);
            filterExpandTimers.add(tid);
          });
          nodes.push(btn);
        }
        if (typeof resultsPanelEl.replaceChildren === 'function') {
          resultsPanelEl.replaceChildren(...nodes);
        } else {
          resultsPanelEl.innerHTML = '';
          for (const n of nodes) resultsPanelEl.appendChild(n);
        }
      }

      if (wasHidden || resultsRebuilt) {
        notifyFilterResultsUpdated({
          active: true,
          count: displayItems.length,
          matchedTotal: matchedTotalAll,
          recentTruncated: recentFilterTruncateActive,
          recentLimit
        });
      }

      return {
        visibleCount: displayItems.length,
        totalCount: candidateOrder.length,
        matchedTotal: matchedTotalAll
      };
    }

    function restoreSavedFilterIfEnabled() {
      activeStatuses.clear();
      if (!rememberFilter) return;
      const valid = new Set(getStatusOrder());
      if (Array.isArray(options.initialSelectedStatuses) && options.initialSelectedStatuses.length > 0) {
        for (const st of options.initialSelectedStatuses) {
          if (valid.has(st)) activeStatuses.add(st);
        }
        if (activeStatuses.size > 0) return;
      }
      if (!storage) return;
      try {
        const raw = storage.getItem(FILTER_STORAGE_KEY);
        if (!raw) return;
        const arr = JSON.parse(raw);
        if (Array.isArray(arr)) {
          for (const st of arr) {
            if (valid.has(st)) activeStatuses.add(st);
          }
        }
      } catch { }
      if (activeStatuses.size > 0 && recentSyncFilterLimit) {
        recentFilterTruncateActive = true;
      }
    }

    function persistFilterIfEnabled(opts = {}) {
      const nextList = (rememberFilter && activeStatuses.size > 0) ? Array.from(activeStatuses) : [];
      if (storage) {
        try {
          if (nextList.length > 0) {
            storage.setItem(FILTER_STORAGE_KEY, JSON.stringify(nextList));
          } else {
            storage.removeItem(FILTER_STORAGE_KEY);
          }
        } catch { }
      }
      if (opts.notify !== false && typeof options.onFilterChange === 'function') {
        try { options.onFilterChange(nextList); } catch { }
      }
    }

    function setSelectedStatuses(statuses, opts = {}) {
      activeStatuses.clear();
      activeFilterHadMatches = false;
      const valid = new Set(getStatusOrder());
      if (Array.isArray(statuses)) {
        for (const st of statuses) {
          if (valid.has(st)) activeStatuses.add(st);
        }
      }
      if (activeStatuses.size > 0) {
        recentFilterTruncateActive = recentSyncFilterLimit;
      } else {
        recentFilterTruncateActive = false;
      }
      persistFilterIfEnabled({ notify: Boolean(opts.persist) });
      if (started && !disposed) {
        if (activeStatuses.size === 0) {
          clearOverlayResultsPanel();
        }
        syncAll();
      }
    }

    function getStatusMap() {
      if (typeof options.readStatusMap === 'function') {
        try { return options.readStatusMap() || {}; } catch { }
      }
      return readStatusMapFromStorage(storage);
    }

    function isPageHiddenNow() {
      try {
        if (doc && (doc.hidden === true || doc.visibilityState === 'hidden')) return true;
        const targetWin = win || doc?.defaultView || (typeof window !== 'undefined' ? window : null);
        if (isWindowMinimizedOffscreen(targetWin)) return true;
        return false;
      } catch {
        return false;
      }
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

    function syncRowIcon(row, statusMap, pageHidden, motionAllowed) {
      if (!row || !doc) return;

      if (!iconEnabled) {
        const cachedOff = rowIconCache.get(row);
        const hadSig = Boolean(readNodeData(row, ROW_SIG_DATA_KEY, ROW_SIG_ATTR));
        if (!cachedOff && !hadSig) {
          perfStats.fastSkipCount += 1;
          return;
        }
        if (cachedOff?.el) {
          try { cachedOff.el.remove(); } catch { }
        } else {
          const existingOff = row.querySelector?.(`[${ICON_ATTR}]`) || null;
          if (existingOff) existingOff.remove();
        }
        rowIconCache.delete(row);
        clearNodeData(row, ROW_SIG_DATA_KEY, ROW_SIG_ATTR);
        return;
      }

      const sid = extractRowSessionId(row);
      const status = getExplicitStatusFromMap(statusMap, sid);
      const mode = status ? `icon:${status}` : (reserveEmptySpace ? 'spacer' : 'none');
      const sig = `${mode}|${currentTheme}|${currentLang}|${pageHidden ? '1' : '0'}|${motionAllowed ? '1' : '0'}`;

      const prevSig = readNodeData(row, ROW_SIG_DATA_KEY, ROW_SIG_ATTR);
      const cached = rowIconCache.get(row);
      if (prevSig === sig) {
        if (mode === 'none' && !cached) {
          perfStats.fastSkipCount += 1;
          return;
        }
        if (
          mode !== 'none'
          && cached
          && cached.el
          && cached.el.isConnected !== false
          && cached.el.parentElement
          && (typeof row.contains !== 'function' || row.contains(cached.el))
        ) {
          perfStats.fastSkipCount += 1;
          return;
        }
      }

      const allExistingIcons = typeof row.querySelectorAll === 'function'
        ? Array.from(row.querySelectorAll(`[${ICON_ATTR}]`) || [])
        : [];
      const existingIcon = (cached?.el && cached.el.isConnected !== false && (typeof row.contains !== 'function' || row.contains(cached.el)))
        ? cached.el
        : (allExistingIcons[0] || row.querySelector?.(`[${ICON_ATTR}]`) || null);
      if (allExistingIcons.length > 1) {
        for (const dup of allExistingIcons) {
          if (dup && dup !== existingIcon) {
            try { dup.remove(); } catch { }
          }
        }
      }

      if (prevSig === sig && ((mode === 'none' && !existingIcon) || (mode !== 'none' && existingIcon))) {
        if (existingIcon) rowIconCache.set(row, { el: existingIcon, kind: existingIcon.getAttribute?.(ICON_ATTR) || '' });
        perfStats.fastSkipCount += 1;
        return;
      }

      perfStats.iconWriteCount += 1;
      writeNodeData(row, ROW_SIG_DATA_KEY, ROW_SIG_ATTR, sig);

      if (mode === 'none') {
        if (existingIcon) existingIcon.remove();
        rowIconCache.delete(row);
        return;
      }

      const insertion = resolveRowTitleInsertionPoint(row);
      if (!insertion || !insertion.parent) return;

      if (mode === 'spacer') {
        if (existingIcon && existingIcon.getAttribute(ICON_ATTR) === 'spacer') {
          rowIconCache.set(row, { el: existingIcon, kind: 'spacer' });
          return;
        }
        if (existingIcon) existingIcon.remove();
        const spacer = doc.createElement('span');
        spacer.className = 'ag-sb-status-spacer';
        spacer.setAttribute(ICON_ATTR, 'spacer');
        spacer.setAttribute('aria-hidden', 'true');
        insertion.parent.insertBefore(spacer, insertion.beforeNode);
        rowIconCache.set(row, { el: spacer, kind: 'spacer' });
        return;
      }

      let badge = (existingIcon && existingIcon.getAttribute(ICON_ATTR) === 'icon') ? existingIcon : null;
      if (!badge) {
        if (existingIcon) existingIcon.remove();
        badge = doc.createElement('span');
        badge.className = 'ag-sb-status-icon ag-status-pill-scope';
        badge.setAttribute(ICON_ATTR, 'icon');
        badge.setAttribute('data-testid', 'ag-sidebar-status-icon');
        if (typeof markPluginOwnedNode === 'function') markPluginOwnedNode(badge);
        else if (typeof globalThis.__AG_MARK_PLUGIN_NODE__ === 'function') globalThis.__AG_MARK_PLUGIN_NODE__(badge);
        else {
          try { badge.setAttribute('data-ag-plugin-i18n', 'true'); } catch { }
          try { badge.classList?.add?.('ag-i18n-skip-editor-instance'); } catch { }
        }
        badge.innerHTML = buildSvgSafe(14);
        try {
          const spinOffsetSec = ((Date.now() % 3400) / 1000).toFixed(3);
          badge.style?.setProperty?.('--ag-sb-spin-offset', `-${spinOffsetSec}s`);
        } catch { }
        insertion.parent.insertBefore(badge, insertion.beforeNode);
      }

      const copy = getSidebarStatusCopy(currentLang);
      const label = getStatusLabelSafe(status, currentLang);
      badge.setAttribute('data-status', status);
      badge.setAttribute('data-theme', currentTheme);
      badge.setAttribute('data-animated', motionAllowed ? 'true' : 'false');
      badge.setAttribute('data-page-hidden', pageHidden ? 'true' : 'false');
      badge.setAttribute('title', formatStr(copy.statusBadgeTitle, { label }));
      badge.setAttribute('aria-label', formatStr(copy.statusBadgeTitle, { label }));
      rowIconCache.set(row, { el: badge, kind: 'icon' });
    }

    function computeNonOverlayFilterSelection(rows, statusMap, hostCtx = null) {
      const matchedRaw = [];
      for (let idx = 0; idx < rows.length; idx += 1) {
        const row = rows[idx];
        const sid = extractRowSessionIdCached(row);
        const entry = getExplicitStatusEntryFromMap(statusMap, sid);
        if (entry && activeStatuses.has(entry.status)) {
          matchedRaw.push({ row, sid, entry, idx });
        }
      }

      const needsRecentTruncate = recentFilterTruncateActive && matchedRaw.length > recentLimit;
      if (!needsRecentTruncate) {
        const matchedEntries = matchedRaw.map((m) => ({
          row: m.row,
          sid: m.sid,
          status: m.entry.status,
          updatedAt: m.entry.updatedAt || 0,
          lastActiveMs: Number(m.entry.updatedAt || 0),
          createdAtMs: Number(m.entry.updatedAt || 0),
          idx: m.idx
        }));
        return { matchedEntries, allowedRows: null };
      }

      const collectorMetaMap = typeof options.getCollectorSessionMeta === 'function'
        ? options.getCollectorSessionMeta()
        : null;
      const nowMs = Date.now();
      const matchedEntries = matchedRaw.map((m) => {
        const normSid = normalizeSessionIdKey(m.sid);
        const hostMeta = hostCtx?.metaById?.get?.(normSid) || null;
        const colMeta = collectorMetaMap instanceof Map
          ? collectorMetaMap.get(normSid)
          : (collectorMetaMap && typeof collectorMetaMap === 'object' ? collectorMetaMap[normSid] : null);
        const timeEl = m.row.querySelector?.('[data-ag-row-time="true"], .agy-row-status, time');
        const domRelTs = parseRelativeTimeToMs(timeEl?.textContent || '', nowMs);
        const hostLastActiveMs = Number(hostMeta?.lastActiveMs || 0);
        const lastActiveMs = hostLastActiveMs > 0
          ? hostLastActiveMs
          : Math.max(
            parseTimestampMs(colMeta?.updatedAt || colMeta?.lastActiveMs || 0),
            domRelTs,
            Number(m.entry.updatedAt || 0)
          );
        const hostLastUserPromptMs = Number(hostMeta?.lastUserPromptMs || 0);
        const lastUserPromptMs = hostLastUserPromptMs > 0
          ? hostLastUserPromptMs
          : parseTimestampMs(colMeta?.lastUserPromptMs || colMeta?.lastUserInputTime || 0);
        const createdAtMs = parseTimestampMs(hostMeta?.createdAtMs || colMeta?.createdAt || colMeta?.firstTimestamp || 0);
        return {
          row: m.row,
          sid: m.sid,
          status: m.entry.status,
          updatedAt: m.entry.updatedAt || 0,
          lastActiveMs,
          lastUserPromptMs,
          createdAtMs,
          idx: m.idx
        };
      });

      const statusPriorityRank = (st) => (st === 'blocked' ? 3 : (st === 'in_review' ? 2 : (st === 'in_progress' ? 1 : 0)));
      const sortedMatched = matchedEntries.slice().sort((a, b) => {
        if (recentSortBy === 'status_priority') {
          const pDiff = statusPriorityRank(b.status) - statusPriorityRank(a.status);
          if (pDiff !== 0) return pDiff;
          const uDiff = resolveEffectiveLastPromptMs(b) - resolveEffectiveLastPromptMs(a);
          if (uDiff !== 0) return uDiff;
          const cDiff = Number(b.createdAtMs || 0) - Number(a.createdAtMs || 0);
          if (cDiff !== 0) return cDiff;
        } else if (recentSortBy === 'created_at') {
          const cDiff = Number(b.createdAtMs || 0) - Number(a.createdAtMs || 0);
          if (cDiff !== 0) return cDiff;
          const uDiff = resolveEffectiveLastPromptMs(b) - resolveEffectiveLastPromptMs(a);
          if (uDiff !== 0) return uDiff;
        } else if (recentSortBy === 'last_active') {
          const tDiff = Number(b.lastActiveMs || 0) - Number(a.lastActiveMs || 0);
          if (tDiff !== 0) return tDiff;
          const cDiff = Number(b.createdAtMs || 0) - Number(a.createdAtMs || 0);
          if (cDiff !== 0) return cDiff;
        } else {
          const uDiff = resolveEffectiveLastPromptMs(b) - resolveEffectiveLastPromptMs(a);
          if (uDiff !== 0) return uDiff;
          const cDiff = Number(b.createdAtMs || 0) - Number(a.createdAtMs || 0);
          if (cDiff !== 0) return cDiff;
        }
        return a.idx - b.idx;
      });
      const allowedRows = new Set(sortedMatched.slice(0, recentLimit).map((m) => m.row));
      return { matchedEntries, allowedRows };
    }

    function applyFilterToRows(rows, statusMap, hostCtx = null, precomputedSelection = null) {
      const hasFilter = filterBarEnabled && activeStatuses.size > 0;
      let visibleCount = 0;
      if (!hasFilter) {
        for (const row of rows) {
          if (row.getAttribute?.('data-ag-sb-filtered-out') === 'true') {
            row.removeAttribute('data-ag-sb-filtered-out');
          }
          visibleCount += 1;
        }
        syncEmptyGroupVisibility(doc, rows, false);
        if (lastFilterBroadcastActive || lastNonOverlayFilterBroadcastSig !== '') {
          notifyFilterResultsUpdated({
            active: false,
            count: visibleCount,
            matchedTotal: 0,
            recentTruncated: false,
            recentLimit
          });
        }
        return { visibleCount, totalCount: rows.length };
      }

      const selection = precomputedSelection || computeNonOverlayFilterSelection(rows, statusMap, hostCtx);
      const matchedEntries = selection.matchedEntries;
      const allowedRows = selection.allowedRows;
      const matchedRowSet = new Set(matchedEntries.map((m) => m.row));

      for (let idx = 0; idx < rows.length; idx += 1) {
        const row = rows[idx];
        if (!matchedRowSet.has(row) && row.getAttribute?.('data-ag-sb-filtered-out') !== 'true') {
          row.setAttribute('data-ag-sb-filtered-out', 'true');
        }
      }

      const visibleIds = [];
      for (const m of matchedEntries) {
        const keep = !allowedRows || allowedRows.has(m.row);
        if (keep) {
          if (m.row.getAttribute?.('data-ag-sb-filtered-out') === 'true') {
            m.row.removeAttribute('data-ag-sb-filtered-out');
          }
          visibleCount += 1;
          visibleIds.push(normalizeSessionIdKey(m.sid) || String(m.idx));
        } else if (m.row.getAttribute?.('data-ag-sb-filtered-out') !== 'true') {
          m.row.setAttribute('data-ag-sb-filtered-out', 'true');
        }
      }

      syncEmptyGroupVisibility(doc, rows, true);
      const nextBroadcastSig = JSON.stringify({
        active: true,
        statuses: Array.from(activeStatuses).sort(),
        visibleCount,
        matchedTotal: matchedEntries.length,
        recentTruncated: Boolean(recentFilterTruncateActive),
        recentLimit,
        recentSortBy,
        visibleIds
      });
      if (!lastFilterBroadcastActive || nextBroadcastSig !== lastNonOverlayFilterBroadcastSig) {
        lastNonOverlayFilterBroadcastSig = nextBroadcastSig;
        notifyFilterResultsUpdated({
          active: true,
          count: visibleCount,
          matchedTotal: matchedEntries.length,
          recentTruncated: recentFilterTruncateActive,
          recentLimit
        });
      }
      return { visibleCount, totalCount: rows.length, matchedTotal: matchedEntries.length };
    }

    function toggleRecentFilterTruncate() {
      recentFilterTruncateActive = !recentFilterTruncateActive;
      lastSidebarSnapshotSig = '';
      lastResultsRenderSig = '';
      lastFilterRenderSig = '';
      if (started && !disposed) syncAll();
      return recentFilterTruncateActive;
    }

    function toggleStatusSelection(statusOrGroup, multiSelect) {
      const wasActive = activeStatuses.size > 0;
      const targets = statusOrGroup === '__needs_attention__'
        ? NEEDS_ATTENTION_STATUSES
        : [statusOrGroup];

      if (multiSelect) {
        const allSelected = targets.every((s) => activeStatuses.has(s));
        if (allSelected) {
          for (const s of targets) activeStatuses.delete(s);
        } else {
          for (const s of targets) activeStatuses.add(s);
        }
      } else {
        const exactSame = activeStatuses.size === targets.length && targets.every((s) => activeStatuses.has(s));
        activeStatuses.clear();
        if (!exactSame) {
          for (const s of targets) activeStatuses.add(s);
        }
      }
      activeFilterHadMatches = false;
      if (activeStatuses.size === 0) {
        recentFilterTruncateActive = false;
      } else if (!wasActive) {
        recentFilterTruncateActive = recentSyncFilterLimit;
      }
      persistFilterIfEnabled();
      if (activeStatuses.size === 0) {
        clearOverlayResultsPanel();
      }
      syncAll();
    }

    function clearFilter() {
      const hadActive = activeStatuses.size > 0;
      const hadBroadcast = lastFilterBroadcastActive || lastNonOverlayFilterBroadcastSig !== '';
      if (!hadActive && !hadBroadcast) return;
      activeStatuses.clear();
      activeFilterHadMatches = false;
      recentFilterTruncateActive = false;
      persistFilterIfEnabled();
      clearOverlayResultsPanel({ forceEmitInactive: true });
      if (lastFilterBroadcastActive || lastNonOverlayFilterBroadcastSig !== '') {
        notifyFilterResultsUpdated({ active: false, count: 0, matchedTotal: 0, recentTruncated: false, recentLimit });
      }
      syncAll();
    }

    function removeFilterBar() {
      if (filterWrapEl) {
        try { filterWrapEl.querySelector?.('.ag-sb-filter-strip')?.__agHStripWheelDispose?.(); } catch { }
        try { filterWrapEl.remove(); } catch { }
        filterWrapEl = null;
      }
      removeOverlayResultsPanel({ forceEmitInactive: true });
      lastFilterRenderSig = '';
      lastSidebarSnapshotSig = '';
      if (lastFilterBroadcastActive || lastNonOverlayFilterBroadcastSig !== '') {
        notifyFilterResultsUpdated({ active: false, count: 0, matchedTotal: 0, recentTruncated: false, recentLimit });
      }
    }

    function syncFilterBar(rows, statusMap, filterStats, pageHidden, motionAllowed, hostCtx = null, precomputedCounts = null) {
      if (!doc || !filterBarEnabled) {
        removeFilterBar();
        return;
      }
      const domSessionIds = rows.map(extractRowSessionId).filter(Boolean);
      const externalUnarchived = typeof options.getKnownUnarchivedSessionIds === 'function'
        ? options.getKnownUnarchivedSessionIds()
        : null;
      const hasExternalUnarchived = Array.isArray(externalUnarchived);
      const knownUnarchivedIds = hasExternalUnarchived
        ? externalUnarchived
        : (hostCtx?.hasHostSource ? hostCtx.unarchivedIds : null);
      const hasHostSource = hasExternalUnarchived || Boolean(hostCtx?.hasHostSource);
      const archivedSessionIds = typeof options.getArchivedSessionIds === 'function'
        ? options.getArchivedSessionIds()
        : null;
      const combinedArchivedIds = [
        ...(Array.isArray(archivedSessionIds) ? archivedSessionIds : []),
        ...(Array.isArray(hostCtx?.archivedIds) ? hostCtx.archivedIds : [])
      ];

      const { counts, totalTagged, needsAttention } = precomputedCounts || computeStatusCounts(statusMap, {
        domSessionIds,
        knownUnarchivedIds,
        archivedSessionIds: combinedArchivedIds,
        hasHostSource
      });

      const hasFilter = activeStatuses.size > 0;
      if (totalTagged === 0 && !hasFilter) {
        if (filterWrapEl && filterWrapEl.hidden !== true) filterWrapEl.hidden = true;
        clearOverlayResultsPanel({ clearHostMarks: true });
        return;
      }

      const anchor = findFilterBarAnchor(doc);
      if (!anchor || !anchor.parent) return;

      if (anchor.sidebarList && anchor.externalToScroll) {
        setAttrIfChanged(anchor.parent, 'data-ag-sb-host-wrap', 'true');
        setAttrIfChanged(anchor.sidebarList, 'data-ag-sb-host-scroll', 'true');
      }

      const recentSectionEl = doc.querySelector?.('[data-testid="ag-sidebar-recent-section"]') || null;
      const recentStickyEl = doc.querySelector?.('[data-testid="ag-sidebar-recent-sticky-bar"]') || null;
      const recentScrollSlotEl = doc.querySelector?.('[data-testid="ag-sidebar-recent-scroll-slot"]') || null;
      const targetBefore = (recentSectionEl && recentSectionEl.parentElement === anchor.parent)
        ? recentSectionEl
        : ((recentStickyEl && recentStickyEl.parentElement === anchor.parent)
          ? recentStickyEl
          : ((recentScrollSlotEl && recentScrollSlotEl.parentElement === anchor.parent)
            ? recentScrollSlotEl
            : ((resultsPanelEl && resultsPanelEl.parentElement === anchor.parent)
              ? resultsPanelEl
              : anchor.beforeNode)));
      if (!filterWrapEl || !filterWrapEl.isConnected) {
        filterWrapEl = doc.createElement('div');
        filterWrapEl.className = 'ag-sb-filter-wrap';
        filterWrapEl.setAttribute(FILTER_ATTR, 'bar');
        filterWrapEl.setAttribute('data-testid', 'ag-sidebar-status-filter-bar');
        filterWrapEl.setAttribute('data-ag-ws-owned', 'true');
        anchor.parent.insertBefore(filterWrapEl, targetBefore);
        lastFilterRenderSig = '';
      } else if (filterWrapEl.parentElement !== anchor.parent || (targetBefore && filterWrapEl.nextElementSibling !== targetBefore)) {
        anchor.parent.insertBefore(filterWrapEl, targetBefore);
      }
      if (filterWrapEl.hidden !== false) filterWrapEl.hidden = false;
      setAttrIfChanged(filterWrapEl, 'data-theme', currentTheme);

      const activeKey = Array.from(activeStatuses).sort().join(',');
      const countsKey = getStatusOrder().map((k) => `${k}:${counts[k] || 0}`).join(',');
      const selectedTotalCount = hasFilter
        ? Array.from(activeStatuses).reduce((sum, s) => sum + (counts[s] || 0), 0)
        : 0;
      const hiddenMatchedCount = hasFilter && !recentFilterTruncateActive
        ? Math.max(0, selectedTotalCount - Number(filterStats.visibleCount || 0))
        : 0;
      const sig = `${countsKey}|att:${needsAttention}|act:${activeKey}|v:${filterStats.visibleCount}/${filterStats.totalCount}|h:${hiddenMatchedCount}|rl:${recentLimit}:${recentFilterTruncateActive ? 1 : 0}|${currentTheme}|${currentLang}|${pageHidden ? '1' : '0'}|${motionAllowed ? '1' : '0'}`;
      if (sig === lastFilterRenderSig) return;
      lastFilterRenderSig = sig;

      const copy = getSidebarStatusCopy(currentLang);
      const prevStrip = filterWrapEl?.querySelector?.('.ag-sb-filter-strip') || null;
      const prevScrollLeft = Number(prevStrip?.scrollLeft || 0);
      try { prevStrip?.__agHStripWheelDispose?.(); } catch { }
      const strip = doc.createElement('div');
      strip.className = 'ag-sb-filter-strip';
      strip.setAttribute('data-native-scrollbar', 'true');
      strip.setAttribute('role', 'toolbar');
      strip.setAttribute('aria-label', copy.filterBarAria);
      if (typeof globalThis?.AGHStripNav?.bindHorizontalWheelScroll === 'function') {
        globalThis.AGHStripNav.bindHorizontalWheelScroll(strip);
      } else {
        const onStripWheel = (e) => {
          if (!e || e.ctrlKey || e.metaKey) return;
          const maxScroll = Math.max(0, Math.round(Number(strip.scrollWidth || 0) - Number(strip.clientWidth || 0)));
          if (maxScroll <= 1) return;
          const dx = Number(e.deltaX || 0);
          const dy = Number(e.deltaY || 0);
          if (dy === 0 || Math.abs(dy) < Math.abs(dx)) return;
          const cur = Number(strip.scrollLeft || 0);
          if ((dy > 0 && cur >= maxScroll - 1) || (dy < 0 && cur <= 1)) return;
          e.preventDefault?.();
          e.stopPropagation?.();
          strip.scrollLeft = Math.max(0, Math.min(maxScroll, cur + dy));
        };
        strip.addEventListener('wheel', onStripWheel, { passive: false });
        strip.__agHStripWheelDispose = () => { try { strip.removeEventListener('wheel', onStripWheel); } catch { } };
      }

      const onStripKeyDown = (ev) => {
        if (!ev) return;
        const key = ev.key;
        if (key !== 'ArrowLeft' && key !== 'ArrowRight' && key !== 'Home' && key !== 'End') return;
        const chips = Array.from(strip.children || []).filter(
          (el) => el && el.tagName === 'BUTTON' && !el.disabled && !el.hidden
        );
        if (chips.length === 0) return;
        const targetEl = ev.target && typeof ev.target.closest === 'function'
          ? ev.target.closest('button')
          : ev.target;
        let idx = chips.indexOf(targetEl);
        if (idx < 0 && doc?.activeElement) {
          idx = chips.indexOf(doc.activeElement);
        }
        let nextIdx = 0;
        if (key === 'Home') {
          nextIdx = 0;
        } else if (key === 'End') {
          nextIdx = chips.length - 1;
        } else if (key === 'ArrowRight') {
          nextIdx = idx < 0 ? 0 : (idx + 1) % chips.length;
        } else {
          nextIdx = idx < 0 ? chips.length - 1 : (idx - 1 + chips.length) % chips.length;
        }
        ev.preventDefault?.();
        ev.stopPropagation?.();
        const nextChip = chips[nextIdx];
        if (nextChip) {
          try { nextChip.focus?.(); } catch { }
          try { nextChip.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }); } catch { }
        }
      };
      strip.addEventListener('keydown', onStripKeyDown);
      const prevWheelDispose = strip.__agHStripWheelDispose;
      strip.__agHStripWheelDispose = () => {
        try { strip.removeEventListener('keydown', onStripKeyDown); } catch { }
        if (typeof prevWheelDispose === 'function') {
          try { prevWheelDispose(); } catch { }
        }
      };

      const isAttentionActive = NEEDS_ATTENTION_STATUSES.every((s) => activeStatuses.has(s));

      if (needsAttention > 0 || isAttentionActive) {
        const attBtn = doc.createElement('button');
        attBtn.type = 'button';
        attBtn.className = 'ag-sb-filter-chip is-attention';
        attBtn.setAttribute('data-filter-key', '__needs_attention__');
        attBtn.setAttribute('data-testid', 'ag-sb-filter-needs-attention');
        attBtn.setAttribute('aria-pressed', isAttentionActive ? 'true' : 'false');
        const attLbl = doc.createElement('span');
        attLbl.className = 'ag-sb-filter-chip-lbl';
        attLbl.textContent = copy.needsAttention;
        const attCnt = doc.createElement('span');
        attCnt.className = 'ag-sb-filter-chip-count';
        attCnt.textContent = String(needsAttention);
        attBtn.appendChild(attLbl);
        attBtn.appendChild(attCnt);
        attBtn.addEventListener('click', (ev) => {
          ev.stopPropagation?.();
          toggleStatusSelection('__needs_attention__', Boolean(ev.ctrlKey || ev.metaKey));
        });
        strip.appendChild(attBtn);
      }

      for (const st of getStatusOrder()) {
        const cnt = counts[st] || 0;
        const selected = activeStatuses.has(st);
        if (cnt <= 0 && !selected) continue;

        const chip = doc.createElement('button');
        chip.type = 'button';
        chip.className = 'ag-sb-filter-chip ag-status-pill-scope';
        chip.setAttribute('data-filter-key', st);
        chip.setAttribute('data-status', st);
        chip.setAttribute('data-theme', currentTheme);
        chip.setAttribute('data-animated', motionAllowed ? 'true' : 'false');
        chip.setAttribute('data-page-hidden', pageHidden ? 'true' : 'false');
        chip.setAttribute('data-testid', `ag-sb-filter-chip-${st}`);
        chip.setAttribute('aria-pressed', selected ? 'true' : 'false');
        const label = getStatusLabelSafe(st, currentLang);
        chip.title = `${label} (${cnt})`;

        const ico = doc.createElement('span');
        ico.className = 'ag-sb-filter-chip-ico';
        ico.setAttribute('aria-hidden', 'true');
        ico.innerHTML = buildSvgSafe(13);

        const cntEl = doc.createElement('span');
        cntEl.className = 'ag-sb-filter-chip-count';
        cntEl.textContent = String(cnt);

        chip.appendChild(ico);
        chip.appendChild(cntEl);
        chip.addEventListener('click', (ev) => {
          ev.stopPropagation?.();
          toggleStatusSelection(st, Boolean(ev.ctrlKey || ev.metaKey));
        });
        strip.appendChild(chip);
      }

      const banner = doc.createElement('div');
      banner.className = 'ag-sb-filter-banner';
      banner.setAttribute('data-testid', 'ag-sb-filter-banner');
      banner.hidden = !hasFilter;
      if (hasFilter) {
        const selectedLabels = Array.from(activeStatuses).map((s) => getStatusLabelSafe(s, currentLang)).join(' + ');
        const summary = formatStr(copy.filterCountSummary, {
          visible: filterStats.visibleCount,
          total: filterStats.totalCount
        });
        const hiddenNote = hiddenMatchedCount > 0 && copy.filterHiddenNote
          ? ` · ${formatStr(copy.filterHiddenNote, { hidden: hiddenMatchedCount })}`
          : '';
        const txtSpan = doc.createElement('span');
        txtSpan.className = 'ag-sb-filter-banner-text';
        txtSpan.textContent = `${copy.filterBannerPrefix}: ${selectedLabels} · ${summary}${hiddenNote}`;
        txtSpan.title = txtSpan.textContent;

        const actionsWrap = doc.createElement('span');
        actionsWrap.className = 'ag-sb-filter-banner-actions';

        const recentChip = doc.createElement('button');
        recentChip.type = 'button';
        recentChip.className = 'ag-sb-filter-recent-chip';
        recentChip.setAttribute('data-testid', 'ag-sb-filter-recent-limit');
        recentChip.setAttribute('aria-pressed', recentFilterTruncateActive ? 'true' : 'false');
        const chipLabel = formatStr(copy.recentLimitChip || 'Recent {n}', { n: recentLimit });
        recentChip.textContent = chipLabel;
        recentChip.title = formatStr(copy.recentLimitChipAria || chipLabel, { n: recentLimit });
        recentChip.setAttribute('aria-label', recentChip.title);
        recentChip.addEventListener('click', (ev) => {
          ev.stopPropagation?.();
          toggleRecentFilterTruncate();
        });

        const clrBtn = doc.createElement('button');
        clrBtn.type = 'button';
        clrBtn.className = 'ag-sb-filter-clear';
        clrBtn.setAttribute('data-testid', 'ag-sb-filter-clear');
        clrBtn.textContent = copy.clearFilter;
        clrBtn.addEventListener('click', (ev) => {
          ev.stopPropagation?.();
          clearFilter();
        });

        actionsWrap.appendChild(recentChip);
        actionsWrap.appendChild(clrBtn);
        banner.appendChild(txtSpan);
        banner.appendChild(actionsWrap);
      }

      if (typeof filterWrapEl.replaceChildren === 'function') {
        filterWrapEl.replaceChildren(strip, banner);
      } else {
        filterWrapEl.innerHTML = '';
        filterWrapEl.appendChild(strip);
        filterWrapEl.appendChild(banner);
      }
      if (prevScrollLeft !== 0) {
        try { strip.scrollLeft = prevScrollLeft; } catch { }
      }
    }

    function syncAll(rowsOverride = null) {
      if (disposed || !started || !doc) return { rowCount: 0 };
      if (isPageHiddenNow()) {
        pendingHiddenSync = true;
        perfStats.hiddenDeferCount += 1;
        suspendObserverAndTimersForHidden();
        return {
          rowCount: 0,
          visibleCount: 0,
          activeStatuses: Array.from(activeStatuses),
          deferredHidden: true
        };
      }
      resumeObserverFromHidden();
      cancelHiddenResumeFlush();
      pendingHiddenSync = false;

      perfStats.fullSyncCount += 1;
      const rows = Array.isArray(rowsOverride)
        ? rowsOverride
        : Array.from(doc.querySelectorAll?.(ROW_SELECTOR) || []);
      const statusMap = getStatusMap();
      const hasAnyMapEntry = statusMap && typeof statusMap === 'object' && Object.keys(statusMap).length > 0;
      if (rows.length === 0 && !filterWrapEl && activeStatuses.size === 0 && !hasAnyMapEntry) {
        lastSidebarSnapshotSig = '';
        lastSnapshotVisibleCount = 0;
        return { rowCount: 0, visibleCount: 0, activeStatuses: [] };
      }
      const needsStyle = (iconEnabled && (hasAnyMapEntry || reserveEmptySpace))
        || (filterBarEnabled && (hasAnyMapEntry || activeStatuses.size > 0));
      if (needsStyle) {
        ensureStyles(doc);
        hasRenderedAnyNode = true;
      } else {
        if (hasRenderedAnyNode) {
          removeAllInjectedNodes();
          hasRenderedAnyNode = false;
        }
        lastSidebarSnapshotSig = '';
        lastSnapshotVisibleCount = rows.length;
        return { rowCount: rows.length, visibleCount: rows.length, activeStatuses: [] };
      }
      const hostCtx = extractHostSidebarContext(doc);
      const pageHidden = false;
      const motionAllowed = !isReducedMotionNow();

      const domSessionIds = rows.map(extractRowSessionIdCached).filter(Boolean);
      const externalUnarchived = typeof options.getKnownUnarchivedSessionIds === 'function'
        ? options.getKnownUnarchivedSessionIds()
        : null;
      const hasExternalUnarchived = Array.isArray(externalUnarchived);
      const knownUnarchivedIds = hasExternalUnarchived
        ? externalUnarchived
        : (hostCtx?.hasHostSource ? hostCtx.unarchivedIds : null);
      const hasHostSource = hasExternalUnarchived || Boolean(hostCtx?.hasHostSource);
      const archivedSessionIds = typeof options.getArchivedSessionIds === 'function'
        ? options.getArchivedSessionIds()
        : null;
      const combinedArchivedIds = [
        ...(Array.isArray(archivedSessionIds) ? archivedSessionIds : []),
        ...(Array.isArray(hostCtx?.archivedIds) ? hostCtx.archivedIds : [])
      ];
      const archivedSet = new Set(combinedArchivedIds.map((x) => normalizeSessionIdKey(x)).filter(Boolean));

      const countRes = computeStatusCounts(statusMap, {
        domSessionIds,
        knownUnarchivedIds,
        archivedSessionIds: combinedArchivedIds,
        hasHostSource
      });

      if (activeStatuses.size > 0) {
        const selectedCountNow = Array.from(activeStatuses).reduce((sum, s) => sum + (countRes.counts[s] || 0), 0);
        if (selectedCountNow > 0) {
          activeFilterHadMatches = true;
        } else if (activeFilterHadMatches) {
          activeStatuses.clear();
          activeFilterHadMatches = false;
          persistFilterIfEnabled({ notify: false });
          clearOverlayResultsPanel();
        }
      } else {
        activeFilterHadMatches = false;
      }

      const useOverlay = shouldUseOverlayFilterResults(doc, hostCtx);
      const hasFilter = filterBarEnabled && activeStatuses.size > 0;
      const activeRouteNorm = (useOverlay && hasFilter) ? resolveCurrentActiveRouteId() : '';
      const nonOverlayFilterSelection = (!useOverlay && hasFilter)
        ? computeNonOverlayFilterSelection(rows, statusMap, hostCtx)
        : null;
      const nonOverlayAllowedRows = nonOverlayFilterSelection ? nonOverlayFilterSelection.allowedRows : null;

      let allRowsClean = true;
      const rowParts = new Array(rows.length);
      for (let i = 0; i < rows.length; i += 1) {
        const row = rows[i];
        const sid = extractRowSessionIdCached(row);
        const st = getExplicitStatusFromMap(statusMap, sid);
        const tone = resolveSidebarStatusTone(st);
        rowParts[i] = `${sid}:${st || '_'}:${tone}`;
        if (!allRowsClean) continue;
        const prevSig = readNodeData(row, ROW_SIG_DATA_KEY, ROW_SIG_ATTR);
        const cached = rowIconCache.get(row);
        if (!iconEnabled) {
          if (cached || prevSig) allRowsClean = false;
        } else {
          const mode = st ? `icon:${st}` : (reserveEmptySpace ? 'spacer' : 'none');
          const expectedRowSig = `${mode}|${currentTheme}|${currentLang}|0|${motionAllowed ? '1' : '0'}`;
          if (prevSig !== expectedRowSig) {
            allRowsClean = false;
          } else if (mode === 'none') {
            if (cached) allRowsClean = false;
          } else if (!cached?.el || cached.el.isConnected === false || !cached.el.parentElement) {
            allRowsClean = false;
          }
        }
        if (allRowsClean) {
          const isFilteredOut = row.getAttribute?.('data-ag-sb-filtered-out') === 'true';
          if (useOverlay || !hasFilter) {
            if (isFilteredOut) allRowsClean = false;
          } else {
            const matched = Boolean(st && activeStatuses.has(st));
            const expectedFilteredOut = !matched || Boolean(nonOverlayAllowedRows && !nonOverlayAllowedRows.has(row));
            if (isFilteredOut !== expectedFilteredOut) allRowsClean = false;
          }
        }
      }

      let overlayCompact = '';
      if (useOverlay && hasFilter && statusMap && typeof statusMap === 'object') {
        const ovParts = [];
        for (const rawKey of Object.keys(statusMap)) {
          const normKey = normalizeSessionIdKey(rawKey);
          if (!normKey || archivedSet.has(normKey)) continue;
          const entry = getExplicitStatusEntryFromMap(statusMap, rawKey);
          if (!entry || !activeStatuses.has(entry.status)) continue;
          const t = hostCtx?.titleById?.get?.(normKey) || '';
          const g = hostCtx?.groupLabelById?.get?.(normKey) || '';
          ovParts.push(`${normKey}:${entry.status}:${entry.updatedAt || 0}:${t}:${g}`);
        }
        ovParts.sort();
        overlayCompact = ovParts.join(';');
      }

      const nextSnapshotSig = buildSidebarStatusSnapshotSig({
        order: getStatusOrder(),
        iconEnabled,
        reserveEmptySpace,
        filterBarEnabled,
        theme: currentTheme,
        lang: currentLang,
        pageHidden,
        motionAllowed,
        counts: countRes.counts,
        needsAttention: countRes.needsAttention,
        totalTagged: countRes.totalTagged,
        activeStatuses: Array.from(activeStatuses),
        useOverlay,
        activeRouteNorm,
        recentLimit,
        recentTruncateActive: recentFilterTruncateActive,
        recentSortBy,
        rowsCompact: rowParts.join(';'),
        overlayCompact
      });

      const expectFilterBarVisible = filterBarEnabled && (countRes.totalTagged > 0 || hasFilter);
      const filterBarClean = !filterBarEnabled
        ? !filterWrapEl
        : (expectFilterBarVisible
          ? Boolean(filterWrapEl && filterWrapEl.isConnected !== false && filterWrapEl.hidden === false && filterWrapEl.getAttribute?.('data-theme') === currentTheme)
          : (!filterWrapEl || filterWrapEl.hidden === true));
      const overlayClean = (useOverlay && hasFilter)
        ? Boolean(resultsPanelEl && resultsPanelEl.isConnected !== false && resultsPanelEl.hidden === false && resultsPanelEl.getAttribute?.('data-theme') === currentTheme)
        : (!resultsPanelEl || resultsPanelEl.hidden === true);

      if (lastSidebarSnapshotSig && nextSnapshotSig === lastSidebarSnapshotSig && allRowsClean && filterBarClean && overlayClean) {
        perfStats.snapshotSkipCount += 1;
        perfStats.fastSkipCount += rows.length;
        return {
          rowCount: rows.length,
          visibleCount: lastSnapshotVisibleCount,
          activeStatuses: Array.from(activeStatuses),
          skippedBySnapshot: true
        };
      }

      for (const row of rows) {
        syncRowIcon(row, statusMap, pageHidden, motionAllowed);
      }

      let filterStats;
      if (useOverlay) {
        for (const row of rows) {
          if (row.getAttribute?.('data-ag-sb-filtered-out') === 'true') {
            row.removeAttribute('data-ag-sb-filtered-out');
          }
        }
        filterStats = syncOverlayFilterResults(rows, statusMap, hostCtx, archivedSet, pageHidden, motionAllowed);
        syncFilterBar(rows, statusMap, filterStats, pageHidden, motionAllowed, hostCtx, countRes);
      } else {
        clearOverlayResultsPanel({ clearHostMarks: true });
        filterStats = applyFilterToRows(rows, statusMap, hostCtx, nonOverlayFilterSelection);
        syncFilterBar(rows, statusMap, filterStats, pageHidden, motionAllowed, hostCtx, countRes);
      }
      lastSidebarSnapshotSig = nextSnapshotSig;
      lastSnapshotVisibleCount = filterStats.visibleCount;
      return {
        rowCount: rows.length,
        visibleCount: filterStats.visibleCount,
        activeStatuses: Array.from(activeStatuses)
      };
    }

    function flushIncrementalBatch() {
      syncRafId = null;
      fallbackScanTimer = null;
      if (disposed || !started || !doc) return;
      if (isPageHiddenNow()) {
        pendingHiddenSync = true;
        perfStats.hiddenDeferCount += 1;
        suspendObserverAndTimersForHidden();
        return;
      }
      perfStats.batchFlushCount += 1;

      const doFull = pendingFullSync || activeStatuses.size > 0;
      pendingFullSync = false;
      const batchRows = Array.from(pendingRows);
      pendingRows.clear();

      if (doFull) {
        syncAll();
        return;
      }
      if (batchRows.length === 0) return;

      const statusMap = getStatusMap();
      const hasAnyMapEntry = statusMap && typeof statusMap === 'object' && Object.keys(statusMap).length > 0;
      if (!iconEnabled && !filterBarEnabled) {
        return;
      }
      if (!hasAnyMapEntry && !reserveEmptySpace) {
        return;
      }
      if (iconEnabled || filterBarEnabled) {
        ensureStyles(doc);
        hasRenderedAnyNode = true;
      }
      const pageHidden = false;
      const motionAllowed = !isReducedMotionNow();
      let anyTaggedRow = false;
      for (const row of batchRows) {
        if (!row || row.isConnected === false) continue;
        syncRowIcon(row, statusMap, pageHidden, motionAllowed);
        if (!anyTaggedRow && filterBarEnabled) {
          const sid = extractRowSessionIdCached(row);
          if (sid && getExplicitStatusFromMap(statusMap, sid)) anyTaggedRow = true;
        }
      }
      lastSidebarSnapshotSig = '';
      if (filterBarEnabled && (anyTaggedRow || (!filterWrapEl && hasAnyMapEntry))) {
        const allRows = Array.from(doc.querySelectorAll?.(ROW_SELECTOR) || []);
        const hostCtx = extractHostSidebarContext(doc);
        syncFilterBar(allRows, statusMap, { visibleCount: allRows.length, totalCount: allRows.length }, pageHidden, motionAllowed, hostCtx, null);
      }
    }

    function scheduleBatchSync() {
      if (disposed || !started) return;
      if (isPageHiddenNow()) {
        pendingHiddenSync = true;
        perfStats.hiddenDeferCount += 1;
        suspendObserverAndTimersForHidden();
        return;
      }
      if (syncRafId !== null || fallbackScanTimer !== null) return;
      const rafFn = requestRafFn();
      if (typeof rafFn === 'function') {
        syncRafId = rafFn(() => {
          flushIncrementalBatch();
        });
        return;
      }
      fallbackScanTimer = setTimeoutFn(() => {
        flushIncrementalBatch();
      }, 16);
    }

    function onVisibilityChange() {
      if (disposed || !started) return;
      if (isPageHiddenNow()) {
        pendingHiddenSync = true;
        pendingRows.clear();
        pendingFullSync = false;
        suspendObserverAndTimersForHidden();
        return;
      }
      resumeObserverFromHidden();
      if (pendingHiddenSync || pendingFullSync || pendingRows.size > 0) {
        scheduleHiddenResumeFlush();
      }
    }

    function onStorageEvent(ev) {
      if (!ev || ev.key === getStorageKey()) {
        if (!disposed && started) syncAll();
      }
    }

    function onCustomStatusChanged() {
      if (!disposed && started) syncAll();
    }

    function onWindowFocus(ev) {
      if (!disposed && started) {
        if (isPageHiddenNow()) {
          if (pendingHiddenSync || pendingFullSync || pendingRows.size > 0) {
            pendingHiddenSync = true;
          }
          suspendObserverAndTimersForHidden();
        } else {
          resumeObserverFromHidden();
          if (pendingHiddenSync) {
            pendingHiddenSync = false;
            pendingFullSync = false;
            pendingRows.clear();
            perfStats.hiddenResumeFlushCount += 1;
          }
          syncAll();
        }
        healStuckShortcutBadgesIfNeeded(true, ev || null, 'focus');
      }
    }

    const DIRECT_SIDEBAR_ARCHIVE_TESTIDS = new Set([
      'conversation-archive-button',
      'conversation-archive-menu-item',
      'conversation-unarchive-menu-item',
      'conversation-delete-menu-item'
    ]);
    const HOST_CONVERSATION_MENU_CLUE_RE = /\u7f6e\u9876|\u7f6e\u9802|\bpin\b|unpin|\u91cd\u547d\u540d|\u91cd\u65b0\u547d\u540d|\brename\b|\u590d\u5236\u4f1a\u8bdd|\u8907\u88fd\u5de5\u4f5c\u968e\u6bb5|\u5bfc\u51fa|\u532f\u51fa|\bexport\b/i;

    function isHostConversationMenuContainer(menuEl) {
      if (!menuEl || typeof menuEl.querySelector !== 'function') return false;
      if (menuEl.closest?.(`[${FILTER_ATTR}], #ag-context-meter, [data-ag-ws-owned="true"], [data-testid="ag-sidebar-recent-submenu"]`)) {
        return false;
      }
      if (menuEl.closest?.('[role="dialog"], [data-testid="settings-dialog"], [data-testid="settings-page"]')) {
        return false;
      }
      if (menuEl.querySelector('[data-testid^="conversation-"]')) return true;
      const items = Array.from(menuEl.querySelectorAll?.('[role="menuitem"], [role="option"]') || []);
      if (items.length < 2) return false;
      return items.some((item) => {
        const t = `${item.textContent || ''} ${item.getAttribute?.('aria-label') || ''} ${item.getAttribute?.('title') || ''}`;
        return HOST_CONVERSATION_MENU_CLUE_RE.test(t);
      });
    }

    function isArchiveClickInSidebarOrHostMenu(btn, ev) {
      if (!btn || typeof btn.closest !== 'function') return false;
      if (btn.closest(`[${FILTER_ATTR}], #ag-context-meter, [data-ag-ws-owned="true"], [data-testid="ag-sidebar-recent-submenu"]`)) {
        return false;
      }
      const tid = String(btn.getAttribute?.('data-testid') || '').trim();
      if (DIRECT_SIDEBAR_ARCHIVE_TESTIDS.has(tid)) return true;
      if (btn.closest('[data-testid="conversation-list-sidebar"], [data-testid="conversation-row-sidebar"], [data-testid="ag-sidebar-recent-section"]')) {
        return true;
      }
      const menuEl = btn.closest('[role="menu"], [data-radix-menu-content], [data-slot="dropdown-menu-content"]');
      if (menuEl && isHostConversationMenuContainer(menuEl)) {
        return true;
      }
      if (ev?.isTrusted !== true && btn.isConnected === false && !btn.parentElement) {
        return true;
      }
      return false;
    }

    function onDocArchiveActionClick(ev) {
      if (disposed || !started) return;
      const target = ev?.target;
      if (!target || typeof target.closest !== 'function') return;
      const btn = target.closest('button, [role="menuitem"], [role="option"]');
      if (!btn || !isArchiveClickInSidebarOrHostMenu(btn, ev)) return;
      const tid = String(btn.getAttribute?.('data-testid') || '').trim();
      const txt = `${btn.textContent || ''} ${btn.getAttribute?.('aria-label') || ''} ${btn.getAttribute?.('title') || ''}`;
      if (DIRECT_SIDEBAR_ARCHIVE_TESTIDS.has(tid) || /归档|歸檔|archive|删除|刪除|delete/i.test(txt)) {
        if (isPageHiddenNow()) {
          pendingHiddenSync = true;
          perfStats.hiddenDeferCount += 1;
          return;
        }
        invalidateHostSidebarContextCache(doc);
        const tidTimer = setTimeoutFn(() => {
          filterExpandTimers.delete(tidTimer);
          if (!disposed && started) syncAll();
        }, 360);
        filterExpandTimers.add(tidTimer);
      }
    }

    function attachSidebarObserver() {
      const quickPinCtrl = typeof options.getQuickPinController === 'function'
        ? options.getQuickPinController()
        : options.quickPinController;
      if (quickPinCtrl && typeof quickPinCtrl.addMutationListener === 'function') {
        unsubscribeQuickPin = quickPinCtrl.addMutationListener((rows, meta) => {
          if (disposed || !started) return;
          if (isPageHiddenNow()) {
            pendingHiddenSync = true;
            perfStats.hiddenDeferCount += 1;
            suspendObserverAndTimersForHidden();
            return;
          }
          if (meta && meta.incremental && Array.isArray(meta.changedRows) && activeStatuses.size === 0) {
            for (const r of meta.changedRows) {
              if (r && r.isConnected !== false) pendingRows.add(r);
            }
            scheduleBatchSync();
            return;
          }
          syncAll(rows);
        });
        return;
      }
      const MO = win?.MutationObserver || (typeof MutationObserver === 'function' ? MutationObserver : null);
      if (MO && doc?.body) {
        const CHAT_CONTAINER_TESTIDS = new Set([
          'conversation-view',
          'message-list',
          'agent-response',
          'user-message',
          'user-input-step',
          'cascade-message',
          'assistant-message',
          'autoscroll-viewport'
        ]);
        const IGNORED_NON_SIDEBAR_TESTIDS = new Set([
          'conversation-view',
          'pdf-text-layer',
          'pdf-viewport',
          'page-container'
        ]);
        const pruneDisconnectedConvViews = () => {
          let pruned = false;
          for (const view of cachedConvViews) {
            if (!view || view.isConnected === false) {
              cachedConvViews.delete(view);
              pruned = true;
            }
          }
          return pruned;
        };
        const absorbConvViewsFromMutations = (mutations) => {
          if (!mutations) return;
          for (let i = 0; i < mutations.length; i += 1) {
            if (mutations[i]?.target?.getAttribute?.('data-testid') === 'message-list') continue;
            const added = mutations[i]?.addedNodes;
            if (!added) continue;
            for (let j = 0; j < added.length; j += 1) {
              const n = added[j];
              if (n && n.nodeType === 1 && n.isConnected !== false && n.getAttribute?.('data-testid') === 'conversation-view') {
                cachedConvViews.add(n);
                cachedConvViewsScanAt = Date.now();
              }
            }
          }
        };
        const refreshCachedConvViews = (force = false, mutations = null) => {
          pruneDisconnectedConvViews();
          if (mutations) absorbConvViewsFromMutations(mutations);
          const now = Date.now();
          const shouldScan = force || (cachedConvViews.size === 0 && (cachedConvViewsScanAt === 0 || (now - cachedConvViewsScanAt) >= 400));
          if (shouldScan && doc) {
            cachedConvViewsScanAt = now;
            try {
              if (typeof doc.querySelectorAll === 'function') {
                const list = doc.querySelectorAll('[data-testid="conversation-view"]') || [];
                for (const view of list) {
                  if (view && view.isConnected !== false) cachedConvViews.add(view);
                }
              } else if (typeof doc.querySelector === 'function') {
                const one = doc.querySelector('[data-testid="conversation-view"]');
                if (one && one.isConnected !== false) cachedConvViews.add(one);
              }
            } catch { }
          }
          return cachedConvViews;
        };
        const isIgnoredNonSidebarTargetFast = (node) => {
          if (!node) return false;
          const el = node.nodeType === 1 ? node : (node.parentElement || node.parentNode);
          if (!el || el.nodeType !== 1) return false;
          if (el === doc?.body || el === doc?.documentElement) return false;
          for (const view of cachedConvViews) {
            if (!view || view.isConnected === false) {
              cachedConvViews.delete(view);
              continue;
            }
            if (el === view || (typeof view.contains === 'function' && view.contains(el))) return true;
          }
          const sidebarEl = refreshCachedSidebarEl();
          if (sidebarEl && sidebarEl.isConnected !== false && typeof sidebarEl.contains === 'function') {
            if (el === sidebarEl || sidebarEl.contains(el)) {
              if (el.id === 'ag-context-meter' || el.getAttribute?.('data-ag-ws-owned') === 'true') return true;
              return false;
            }
            if (typeof el.contains === 'function' && el.contains(sidebarEl)) {
              return false;
            }
            const directTid = el.getAttribute?.('data-testid');
            if (
              directTid !== 'conversation-list-sidebar'
              && directTid !== 'conversation-row-sidebar'
              && directTid !== 'left-sidebar'
              && directTid !== 'ag-sidebar-recent-section'
            ) {
              return true;
            }
          }
          let cur = el;
          for (let step = 0; step < 32 && cur && cur.nodeType === 1; step += 1) {
            if (cur === doc?.body || cur === doc?.documentElement) return false;
            if (cur.id === 'ag-context-meter') return true;
            if (cur.getAttribute?.('data-ag-ws-owned') === 'true') return true;
            const tid = cur.getAttribute?.('data-testid');
            if (tid === 'conversation-list-sidebar' || tid === 'conversation-row-sidebar' || tid === 'left-sidebar') return false;
            if (tid && IGNORED_NON_SIDEBAR_TESTIDS.has(tid)) {
              if (tid === 'conversation-view' && cur.isConnected !== false) cachedConvViews.add(cur);
              return true;
            }
            const cl = cur.classList;
            if (cl && (cl.contains?.('textLayer') || cl.contains?.('pdf-viewport') || cl.contains?.('annotationLayer') || cl.contains?.('page-container'))) {
              return true;
            }
            cur = cur.parentElement;
          }
          return false;
        };
        const isChatContainerNodeFast = (node) => {
          if (!node || node.nodeType !== 1) return false;
          const tid = node.getAttribute?.('data-testid');
          if (tid && CHAT_CONTAINER_TESTIDS.has(tid)) {
            if (tid === 'conversation-view' && node.isConnected !== false) cachedConvViews.add(node);
            return true;
          }
          return false;
        };
        const isSelfOwnedNode = (n) => Boolean(
          n && typeof n.getAttribute === 'function' && (
            n.getAttribute(ICON_ATTR)
            || n.getAttribute(FILTER_ATTR)
            || n.getAttribute('data-ag-ws-owned') === 'true'
          )
        );
        const findSidebarRowAncestorFast = (node) => {
          let cur = node && node.nodeType === 1 ? node : (node?.parentElement || null);
          for (let step = 0; step < 12 && cur && cur.nodeType === 1; step += 1) {
            if (cur.getAttribute?.('data-testid') === 'conversation-row-sidebar') return cur;
            if (cur.getAttribute?.('data-testid') === 'conversation-list-sidebar' || cur === doc?.body) return null;
            cur = cur.parentElement;
          }
          return null;
        };

        refreshCachedConvViews();
        fallbackObserver = new MO((mutations) => {
          if (disposed || !started || !mutations || mutations.length === 0) return;
          refreshCachedConvViews(false, mutations);
          refreshCachedSidebarEl();
          if (isPageHiddenNow()) {
            let hasNonChat = false;
            for (let i = 0; i < mutations.length; i += 1) {
              const m = mutations[i];
              if (m && !isIgnoredNonSidebarTargetFast(m.target)) {
                hasNonChat = true;
                break;
              }
            }
            if (hasNonChat) {
              pendingHiddenSync = true;
              perfStats.hiddenDeferCount += 1;
              suspendObserverAndTimersForHidden();
            }
            return;
          }
          let needsSchedule = false;
          for (let i = 0; i < mutations.length; i += 1) {
            const m = mutations[i];
            if (!m || m.type !== 'childList') continue;
            if (isIgnoredNonSidebarTargetFast(m.target)) continue;

            const added = m.addedNodes;
            const removed = m.removedNodes;
            const addedLen = added ? added.length : 0;
            const removedLen = removed ? removed.length : 0;
            let onlySelfOrChat = true;

            for (let j = 0; j < addedLen; j += 1) {
              const n = added[j];
              if (!n || isSelfOwnedNode(n)) continue;
              if (n.nodeType !== 1) {
                onlySelfOrChat = false;
                continue;
              }
              if (isChatContainerNodeFast(n)) continue;
              onlySelfOrChat = false;
              if (n.getAttribute?.('data-testid') === 'conversation-row-sidebar') {
                pendingRows.add(n);
                needsSchedule = true;
              } else if (n.childElementCount > 0 && typeof n.querySelectorAll === 'function') {
                if (n.childElementCount === 1 && isChatContainerNodeFast(n.firstElementChild)) continue;
                const nested = n.querySelectorAll(ROW_SELECTOR);
                if (nested && nested.length > 0) {
                  for (let rIdx = 0; rIdx < nested.length; rIdx += 1) pendingRows.add(nested[rIdx]);
                  needsSchedule = true;
                }
              }
            }
            for (let j = 0; j < removedLen; j += 1) {
              const n = removed[j];
              if (!n || isSelfOwnedNode(n)) continue;
              if (n.nodeType !== 1) {
                onlySelfOrChat = false;
                continue;
              }
              if (isChatContainerNodeFast(n)) continue;
              onlySelfOrChat = false;
              if (n.getAttribute?.('data-testid') === 'conversation-row-sidebar') {
                pendingFullSync = true;
                needsSchedule = true;
              } else if (n.childElementCount > 0 && typeof n.querySelector === 'function') {
                if (n.childElementCount === 1 && isChatContainerNodeFast(n.firstElementChild)) continue;
                if (n.querySelector(ROW_SELECTOR)) {
                  pendingFullSync = true;
                  needsSchedule = true;
                }
              }
            }
            if (onlySelfOrChat) continue;

            const targetRow = findSidebarRowAncestorFast(m.target);
            if (targetRow) {
              clearNodeData(targetRow, ROW_SIG_DATA_KEY, ROW_SIG_ATTR);
              rowSidCache.delete(targetRow);
              pendingRows.add(targetRow);
              needsSchedule = true;
            }
          }
          if (needsSchedule) scheduleBatchSync();
        });
        if (!isPageHiddenNow()) {
          try { fallbackObserver.observe(doc.body, { childList: true, subtree: true }); } catch { }
          observerSuspendedForHidden = false;
        } else {
          observerSuspendedForHidden = true;
        }
      }
    }

    let lastShortcutHealAt = 0;

    function isModifierKeyReleaseEvent(ev) {
      if (!ev) return false;
      const key = String(ev.key || '');
      if (key === 'Control' || key === 'Meta' || key === 'Alt') return true;
      const code = String(ev.code || '');
      return /^(?:Control|Meta|Alt)(?:Left|Right)?$/.test(code);
    }

    function healStuckShortcutBadgesIfNeeded(force = false, ev = null, eventType = '') {
      if (disposed || !started || !doc || !win) return false;
      const g = typeof globalThis !== 'undefined' ? globalThis : null;
      if (g && g.__AG_SHORTCUT_HEAL_IN_FLIGHT__) return false;
      const now = Date.now();
      const resolvedEventType = String(eventType || ev?.type || '');
      const sharedState = getSharedShortcutHealState(win, doc);
      if (sharedState) {
        if (ev && sharedState.lastEvent === ev) return false;
        if (!force && resolvedEventType && sharedState.lastEventType === resolvedEventType && (now - sharedState.lastScanAt) < SHORTCUT_HEAL_SCAN_DEDUP_MS) {
          return false;
        }
        if (!force && sharedState.lastHealAt > 0 && (now - sharedState.lastHealAt) < SHORTCUT_HEAL_COOLDOWN_MS) {
          return false;
        }
      }
      if (!force && (now - lastShortcutHealAt) < SHORTCUT_HEAL_COOLDOWN_MS) return false;
      const scopeRoot = refreshCachedSidebarEl(false);
      try {
        const qp = (typeof globalThis !== 'undefined' ? globalThis.AGSidebarQuickPin : null)
          || (win ? win.AGSidebarQuickPin : null);
        if (qp && typeof qp.healStuckSidebarShortcutBadges === 'function') {
          const healed = qp.healStuckSidebarShortcutBadges(doc, win, {
            scopeRoot,
            event: ev || null,
            eventType: resolvedEventType,
            force: Boolean(force)
          });
          if (healed) lastShortcutHealAt = now;
          return healed;
        }
        if (sharedState) {
          if (ev) sharedState.lastEvent = ev;
          if (resolvedEventType) sharedState.lastEventType = resolvedEventType;
          sharedState.lastScanAt = now;
        }
        const queryRoot = resolveSidebarShortcutScopeRoot(doc, scopeRoot);
        const badges = Array.from(queryRoot?.querySelectorAll?.(SHORTCUT_BADGE_SELECTOR) || []);
        let visible = false;
        for (let i = 0; i < badges.length; i += 1) {
          const el = badges[i];
          if (!isShortcutBadgeCandidateEl(el)) continue;
          if (typeof win.getComputedStyle === 'function') {
            try {
              const cs = win.getComputedStyle(el);
              if (cs && (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0')) continue;
            } catch { }
          }
          visible = true;
          break;
        }
        if (!visible || typeof win.dispatchEvent !== 'function') return false;
        const KeyEventCtor = win.KeyboardEvent || (typeof KeyboardEvent === 'function' ? KeyboardEvent : null);
        const keyEv = typeof KeyEventCtor === 'function'
          ? new KeyEventCtor('keyup', { key: 'Control', code: 'ControlLeft', bubbles: true, cancelable: true })
          : { type: 'keyup', key: 'Control', code: 'ControlLeft', bubbles: true, cancelable: true };
        if (g) g.__AG_SHORTCUT_HEAL_IN_FLIGHT__ = true;
        try {
          win.dispatchEvent(keyEv);
        } finally {
          if (g) g.__AG_SHORTCUT_HEAL_IN_FLIGHT__ = false;
        }
        lastShortcutHealAt = now;
        if (sharedState) sharedState.lastHealAt = now;
        return true;
      } catch {
        return false;
      }
    }

    function onWindowBlurShortcutGuard(ev) {
      healStuckShortcutBadgesIfNeeded(true, ev || null, 'blur');
    }

    function onModifierKeyUpShortcutGuard(ev) {
      if (!ev || ev.ctrlKey || ev.metaKey) return;
      if (!isModifierKeyReleaseEvent(ev)) return;
      healStuckShortcutBadgesIfNeeded(false, ev, 'keyup');
    }

    function onLiteModeChange() {
      if (disposed || !started) return;
      const motionAllowed = !isReducedMotionNow();
      try {
        if (doc && typeof doc.querySelectorAll === 'function') {
          for (const badge of Array.from(doc.querySelectorAll(`[${ICON_ATTR}="icon"]`) || [])) {
            if (badge?.closest?.('[data-testid="ag-sidebar-recent-section"]')) continue;
            setAttrIfChanged(badge, 'data-animated', motionAllowed ? 'true' : 'false');
          }
        }
      } catch { }
      lastResultsRenderSig = '';
      if (!isPageHiddenNow()) syncAll();
    }

    function start() {
      if (started || !doc) return;
      disposed = false;
      started = true;
      restoreSavedFilterIfEnabled();
      refreshCachedSidebarEl(true);
      attachSidebarObserver();
      try { doc.addEventListener?.('visibilitychange', onVisibilityChange); } catch { }
      try { doc.addEventListener?.('click', onDocArchiveActionClick, true); } catch { }
      try { doc.addEventListener?.('ag-lite-mode-change', onLiteModeChange); } catch { }
      try { win?.addEventListener?.('focus', onWindowFocus); } catch { }
      try { win?.addEventListener?.('blur', onWindowBlurShortcutGuard); } catch { }
      try { win?.addEventListener?.('keyup', onModifierKeyUpShortcutGuard); } catch { }
      try { win?.addEventListener?.('storage', onStorageEvent); } catch { }
      try { win?.addEventListener?.('ag-session-status-changed', onCustomStatusChanged); } catch { }
      try { win?.addEventListener?.('ag-lite-mode-change', onLiteModeChange); } catch { }
      if (isPageHiddenNow()) {
        pendingHiddenSync = true;
        perfStats.hiddenDeferCount += 1;
        suspendObserverAndTimersForHidden();
        return;
      }
      syncAll();
    }

    function setConfig(patch = {}) {
      let changed = false;
      if (typeof patch.iconEnabled === 'boolean' && patch.iconEnabled !== iconEnabled) {
        iconEnabled = patch.iconEnabled;
        changed = true;
      }
      if (typeof patch.reserveEmptySpace === 'boolean' && patch.reserveEmptySpace !== reserveEmptySpace) {
        reserveEmptySpace = patch.reserveEmptySpace;
        changed = true;
      }
      if (typeof patch.filterBarEnabled === 'boolean' && patch.filterBarEnabled !== filterBarEnabled) {
        filterBarEnabled = patch.filterBarEnabled;
        if (!filterBarEnabled) {
          activeStatuses.clear();
          persistFilterIfEnabled();
          clearOverlayResultsPanel();
        }
        changed = true;
      }
      if (typeof patch.rememberFilter === 'boolean' && patch.rememberFilter !== rememberFilter) {
        rememberFilter = patch.rememberFilter;
        persistFilterIfEnabled();
        changed = true;
      }
      if (typeof patch.recentEnabled === 'boolean' && patch.recentEnabled !== recentEnabled) {
        recentEnabled = patch.recentEnabled;
        changed = true;
      }
      if (patch.recentLimit !== undefined) {
        const nextLimit = clampRecentLimitSafe(patch.recentLimit);
        if (nextLimit !== recentLimit) {
          recentLimit = nextLimit;
          lastFilterRenderSig = '';
          lastResultsRenderSig = '';
          changed = true;
        }
      }
      if (typeof patch.recentSyncFilterLimit === 'boolean' && patch.recentSyncFilterLimit !== recentSyncFilterLimit) {
        recentSyncFilterLimit = patch.recentSyncFilterLimit;
        if (activeStatuses.size > 0) {
          recentFilterTruncateActive = recentSyncFilterLimit;
          lastFilterRenderSig = '';
          lastResultsRenderSig = '';
        }
        changed = true;
      }
      if (typeof patch.recentSortBy === 'string') {
        const nextSort = normalizeRecentSortBySafe(patch.recentSortBy);
        if (nextSort !== recentSortBy) {
          recentSortBy = nextSort;
          lastResultsRenderSig = '';
          changed = true;
        }
      }
      if (changed && started && !disposed) {
        if (!iconEnabled && !filterBarEnabled) {
          removeAllInjectedNodes();
          removeStyles(doc);
        } else {
          if (isPageHiddenNow()) {
            pendingHiddenSync = true;
            perfStats.hiddenDeferCount += 1;
            suspendObserverAndTimersForHidden();
            return;
          }
          ensureStyles(doc);
          syncAll();
        }
      }
    }

    function setLang(nextLang) {
      if (!nextLang || nextLang === currentLang) return;
      currentLang = String(nextLang);
      if (started && !disposed) syncAll();
    }

    let pendingThemeSyncAll = false;

    function setTheme(nextTheme, opts = {}) {
      if (nextTheme !== 'light' && nextTheme !== 'dark') return;
      const changed = nextTheme !== currentTheme;
      const lightOnly = Boolean(opts && opts.lightOnly);
      currentTheme = nextTheme;
      if (!started || disposed) return;
      try {
        if (filterWrapEl && filterWrapEl.isConnected !== false) {
          setAttrIfChanged(filterWrapEl, 'data-theme', currentTheme);
          for (const chip of Array.from(filterWrapEl.querySelectorAll?.('.ag-sb-filter-chip') || [])) {
            setAttrIfChanged(chip, 'data-theme', currentTheme);
          }
        }
        if (resultsPanelEl && resultsPanelEl.isConnected !== false) {
          setAttrIfChanged(resultsPanelEl, 'data-theme', currentTheme);
        }
        if (doc && typeof doc.querySelectorAll === 'function') {
          for (const badge of Array.from(doc.querySelectorAll(`[${ICON_ATTR}="icon"]`) || [])) {
            setAttrIfChanged(badge, 'data-theme', currentTheme);
          }
        }
      } catch { }
      if (lightOnly) {
        if (changed) pendingThemeSyncAll = true;
        return;
      }
      if (changed || pendingThemeSyncAll) {
        pendingThemeSyncAll = false;
        syncAll();
      }
    }

    function removeAllInjectedNodes() {
      if (!doc) return;
      for (const el of Array.from(doc.querySelectorAll?.(`[${ICON_ATTR}]`) || [])) {
        if (el?.closest?.('[data-testid="ag-sidebar-recent-section"]')) continue;
        try { el.remove(); } catch { }
      }
      for (const row of Array.from(doc.querySelectorAll?.(ROW_SELECTOR) || [])) {
        clearNodeData(row, ROW_SIG_DATA_KEY, ROW_SIG_ATTR);
        rowIconCache.delete(row);
        rowSidCache.delete(row);
        row.removeAttribute?.('data-ag-sb-filtered-out');
      }
      for (const grp of Array.from(doc.querySelectorAll?.('[data-ag-sb-group-empty="true"]') || [])) {
        grp.removeAttribute?.('data-ag-sb-group-empty');
      }
      for (const it of Array.from(doc.querySelectorAll?.('[data-ag-sb-filtered-item="true"]') || [])) {
        it.removeAttribute?.('data-ag-sb-filtered-item');
      }
      for (const v of Array.from(doc.querySelectorAll?.('[data-ag-sb-filtering="true"]') || [])) {
        v.removeAttribute?.('data-ag-sb-filtering');
      }
      removeFilterBar();
      if (lastFilterBroadcastActive || lastNonOverlayFilterBroadcastSig !== '') {
        notifyFilterResultsUpdated({ active: false, count: 0, matchedTotal: 0, recentTruncated: false, recentLimit });
      }
      lastSidebarSnapshotSig = '';
      lastSnapshotVisibleCount = 0;
    }

    function dispose() {
      if (disposed && !started) return;
      disposed = true;
      started = false;
      activeStatuses.clear();
      pendingHiddenSync = false;
      pendingFullSync = false;
      observerSuspendedForHidden = false;
      pendingRows.clear();
      clearFilterExpandTimers();
      cancelScheduledBatchSync();
      cancelHiddenResumeFlush();
      if (typeof unsubscribeQuickPin === 'function') {
        try { unsubscribeQuickPin(); } catch { }
        unsubscribeQuickPin = null;
      }
      if (fallbackObserver) {
        try { fallbackObserver.disconnect(); } catch { }
        fallbackObserver = null;
      }
      cachedConvViews.clear();
      cachedConvViewsScanAt = 0;
      cachedSidebarEl = null;
      cachedSidebarScanAt = 0;
      lastFilterBroadcastActive = false;
      lastNonOverlayFilterBroadcastSig = '';
      try { doc?.removeEventListener?.('visibilitychange', onVisibilityChange); } catch { }
      try { doc?.removeEventListener?.('click', onDocArchiveActionClick, true); } catch { }
      try { doc?.removeEventListener?.('ag-lite-mode-change', onLiteModeChange); } catch { }
      try { win?.removeEventListener?.('focus', onWindowFocus); } catch { }
      try { win?.removeEventListener?.('blur', onWindowBlurShortcutGuard); } catch { }
      try { win?.removeEventListener?.('keyup', onModifierKeyUpShortcutGuard); } catch { }
      try { win?.removeEventListener?.('storage', onStorageEvent); } catch { }
      try { win?.removeEventListener?.('ag-session-status-changed', onCustomStatusChanged); } catch { }
      try { win?.removeEventListener?.('ag-lite-mode-change', onLiteModeChange); } catch { }
      removeAllInjectedNodes();
      removeStyles(doc);
    }

    return {
      start,
      syncAll,
      refresh: () => syncAll(),
      setConfig,
      setLang,
      setTheme,
      toggleStatusSelection,
      toggleRecentFilterTruncate,
      clearFilter,
      setSelectedStatuses,
      isFilterActive: () => filterBarEnabled && activeStatuses.size > 0,
      isRecentFilterTruncateActive: () => recentFilterTruncateActive,
      getActiveFilterStatuses: () => Array.from(activeStatuses),
      getFilterBarEl: () => filterWrapEl,
      getFilterResultsEl: () => resultsPanelEl,
      getPerfStats: () => ({
        ...perfStats,
        pendingCount: pendingRows.size,
        pendingHiddenSync,
        observerSuspended: observerSuspendedForHidden,
        rafScheduled: syncRafId !== null || hiddenResumeRafId !== null || hiddenResumeTimerId !== null
      }),
      dispose
    };
  }

  const exported = {
    SIDEBAR_STATUS_I18N,
    NEEDS_ATTENTION_STATUSES,
    STATUS_TONE_TIER_MAP,
    STYLE_ID,
    FILTER_STORAGE_KEY,
    normalizeSessionIdKey,
    resolveEffectiveLastPromptMs,
    resolveSidebarStatusTone,
    resolveSidebarAttentionTone,
    buildSidebarStatusSnapshotSig,
    getSidebarStatusCopy,
    readStatusMapFromStorage,
    writeStatusMapToStorage,
    getExplicitStatusEntryFromMap,
    getExplicitStatusFromMap,
    computeStatusCounts,
    extractRowSessionId,
    extractHostSidebarContext,
    invalidateHostSidebarContextCache,
    getHostSidebarContextCacheStats,
    resolveActiveRouteSessionId,
    parseTimestampMs,
    parseRelativeTimeToMs,
    normalizeWorkspaceKey,
    extractWorkspaceUrisList,
    resolveSplitPaneNavigationTarget,
    navigateToConversation,
    createSidebarStatusController
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  if (rootScope && typeof rootScope === 'object') {
    rootScope.AGSidebarStatus = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
